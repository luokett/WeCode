import { createFileSystemError, type FileSystemPort } from "@zcode/contracts";

/**
 * 路径分隔符 + 盘符归一化。
 * 背景：测试里手写 mock 键时惯用 POSIX 风格（`/workspace/project/README.md`、`${root}/MEMORY.md`），
 * 而运行时在 Windows 上会：
 *   1. `path.join` 产出 `\`；2. `path.resolve("/workspace/project", "README.md")` 为 POSIX 绝对路径
 *      **补上当前盘符**（变成 `D:\workspace\project\README.md`）。
 * 真实文件系统不在意这些差异，内存 mock 却按字面键查表 —— 于是同一份代码在 macOS/Linux 上
 * 测试通过、在 Windows 上"文件不存在"。这类失败会伪装成产品 bug（实测踩到："持久记忆索引
 * 读不到""子智能体写的记忆文件读不到""子智能体 Read 失败导致工具结果没镜像"）。
 *
 * 做法：`files` 包成键归一化的 Proxy，**任何**按字符串键的读写/存在性判断都先归一化；
 * 产品代码（走 FileSystemPort）与测试里对 `files[...]` 的直接读写因此共用同一套键。
 */
const normalizePathKey = (path: string): string =>
  String(path)
    .replace(/\\/g, "/")
    .replace(/^[A-Za-z]:\//, "/");

function createNormalizedFileMap(initial: Record<string, string>): Record<string, string> {
  const backing: Record<string, string> = {};
  for (const [key, value] of Object.entries(initial)) backing[normalizePathKey(key)] = value;
  return new Proxy(backing, {
    get: (target, key) =>
      typeof key === "string" ? target[normalizePathKey(key)] : Reflect.get(target, key),
    set: (target, key, value) => {
      if (typeof key !== "string") return Reflect.set(target, key, value);
      target[normalizePathKey(key)] = value as string;
      return true;
    },
    has: (target, key) => (typeof key === "string" ? normalizePathKey(key) in target : Reflect.has(target, key)),
    deleteProperty: (target, key) => {
      if (typeof key !== "string") return Reflect.deleteProperty(target, key);
      delete target[normalizePathKey(key)];
      return true;
    },
    ownKeys: (target) => Reflect.ownKeys(target),
    getOwnPropertyDescriptor: (target, key) =>
      Reflect.getOwnPropertyDescriptor(target, typeof key === "string" ? normalizePathKey(key) : key),
  });
}

export class MemoryFileSystem implements FileSystemPort {
  readonly createdDirectories = new Set<string>();
  readonly readRequests: Array<{ maxBytes?: number; path: string }> = [];
  readonly searchFileRequests: Array<{ maxResults?: number; path: string; pattern: string }> = [];
  /** 分隔符无关的文件表：产品代码与测试都用同一套键（见 normalizePathKey 注释） */
  readonly files: Record<string, string>;

  constructor(
    initialFiles: Record<string, string>,
    private readonly fileMtimes: Readonly<Record<string, number>> = {},
  ) {
    this.files = createNormalizedFileMap(initialFiles);
  }

  private contentAt(path: string): string | undefined {
    return this.files[normalizePathKey(path)];
  }

  async createDirectory(request: { path: string }) {
    this.createdDirectories.add(request.path);
    return { path: request.path };
  }

  async stat(request: { path: string }) {
    if (this.createdDirectories.has(request.path)) {
      return { kind: "directory" as const, path: request.path, sizeBytes: 0 };
    }
    const content = this.contentAt(request.path);
    if (content === undefined) throw missingFile(request.path);
    return {
      kind: "file" as const,
      path: request.path,
      sizeBytes: Buffer.byteLength(content),
      mtimeMs: this.fileMtimes[request.path],
    };
  }

  async readTextFile(request: { path: string; encoding?: BufferEncoding; maxBytes?: number }) {
    this.readRequests.push({ maxBytes: request.maxBytes, path: request.path });
    const content = this.contentAt(request.path);
    if (content === undefined) throw missingFile(request.path);
    const sizeBytes = Buffer.byteLength(content, "utf8");
    const maxBytes = request.maxBytes ?? sizeBytes;
    const truncated = sizeBytes > maxBytes;
    const returned = truncated ? content.slice(0, maxBytes) : content;
    return {
      bytesRead: Buffer.byteLength(returned, "utf8"),
      content: returned,
      encoding: request.encoding ?? "utf8",
      path: request.path,
      sizeBytes,
      truncated,
    };
  }

  async readBinaryFile(request: { path: string; maxBytes?: number }) {
    this.readRequests.push({ maxBytes: request.maxBytes, path: request.path });
    const content = this.contentAt(request.path);
    if (content === undefined) throw missingFile(request.path);
    const buffer = Buffer.from(content, "utf8");
    if (request.maxBytes !== undefined && buffer.byteLength > request.maxBytes) {
      throw createFileSystemError({
        code: "too_large",
        path: request.path,
        message: `File content (${buffer.byteLength}B) exceeds maximum allowed size (${request.maxBytes}B).`,
      });
    }
    return {
      bytesRead: buffer.byteLength,
      content: buffer,
      path: request.path,
      sizeBytes: buffer.byteLength,
    };
  }

  async readTextFileRange(request: {
    path: string;
    encoding?: BufferEncoding;
    offsetLine?: number;
    limitLines?: number;
    maxBytes?: number;
  }) {
    this.readRequests.push({ maxBytes: request.maxBytes, path: request.path });
    const content = this.contentAt(request.path);
    if (content === undefined) throw missingFile(request.path);
    const sizeBytes = Buffer.byteLength(content, "utf8");
    if (request.maxBytes !== undefined && sizeBytes > request.maxBytes) {
      throw createFileSystemError({
        code: "too_large",
        path: request.path,
        message: `File content (${sizeBytes}B) exceeds maximum allowed size (${request.maxBytes}B). Use offset and limit parameters to read specific portions of the file, or search for specific content instead of reading the whole file.`,
      });
    }
    const lines = content.length === 0 ? [] : content.split(/\r?\n/);
    const offsetLine = Math.max(0, Math.trunc(request.offsetLine ?? 0));
    const limitLines =
      request.limitLines === undefined ? undefined : Math.max(0, Math.trunc(request.limitLines));
    const selected =
      limitLines === undefined
        ? lines.slice(offsetLine)
        : lines.slice(offsetLine, offsetLine + limitLines);
    return {
      bytesRead: sizeBytes,
      content: selected.join("\n"),
      encoding: request.encoding ?? "utf8",
      lineCount: selected.length,
      path: request.path,
      sizeBytes,
      startLine: offsetLine + 1,
      totalLines: lines.length,
      truncated: false,
    };
  }

  async writeTextFile(request: { content: string; path: string }) {
    // files 是归一化 Proxy：写入与读取自动落在同一个键上，分隔符差异不会造出"两个文件"
    this.files[request.path] = request.content;
    return { bytesWritten: Buffer.byteLength(request.content, "utf8"), path: request.path };
  }

  async removeFile(request: { missingOk?: boolean; path: string }) {
    const existed = this.files[request.path] !== undefined;
    if (!existed && request.missingOk !== true) throw missingFile(request.path);
    delete this.files[request.path];
    return { path: request.path, removed: existed };
  }

  async listDirectory(request: { path: string }) {
    const prefix = `${normalizePathKey(request.path).replace(/\/+$/, "")}/`;
    const seen = new Set<string>();
    const entries = Object.keys(this.files).flatMap((rawPath) => {
      const path = normalizePathKey(rawPath);
      if (!path.startsWith(prefix)) return [];
      const rest = path.slice(prefix.length);
      const [name] = rest.split("/");
      if (!name || seen.has(name)) return [];
      seen.add(name);
      const isDirectory = rest.includes("/");
      return [
        {
          kind: isDirectory ? ("directory" as const) : ("file" as const),
          name,
          path: `${prefix}${name}`,
        },
      ];
    });
    return {
      durationMs: 0,
      entries,
      numEntries: entries.length,
      path: request.path,
    };
  }

  async searchFiles(request: { maxResults?: number; path: string; pattern: string }) {
    this.searchFileRequests.push({
      maxResults: request.maxResults,
      path: request.path,
      pattern: request.pattern,
    });
    const prefix = `${normalizePathKey(request.path).replace(/\/+$/, "")}/`;
    const files = Object.keys(this.files)
      .filter((rawPath) => normalizePathKey(rawPath).startsWith(prefix))
      .filter((rawPath) => !normalizePathKey(rawPath).slice(prefix.length).includes("/"))
      .filter((rawPath) => (request.pattern === "*.md" ? rawPath.endsWith(".md") : true))
      .slice(0, request.maxResults);
    return {
      durationMs: 0,
      files,
      numFiles: files.length,
      path: request.path,
      pattern: request.pattern,
      truncated: false,
    };
  }

  async searchText(request: {
    outputMode?: "content" | "files_with_matches" | "count";
    path: string;
    pattern: string;
  }) {
    return {
      durationMs: 0,
      entries: [],
      files: [],
      mode: request.outputMode ?? "files_with_matches",
      numMatches: 0,
      path: request.path,
      pattern: request.pattern,
      truncated: false,
    };
  }
}

function missingFile(path: string): Error {
  return createFileSystemError({ code: "not_found", message: `missing: ${path}`, path });
}

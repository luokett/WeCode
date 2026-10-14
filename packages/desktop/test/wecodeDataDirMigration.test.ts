import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { migrateLegacyNestedDataDir } from "../src/main/wecodeDataDirMigration.js";

const made: string[] = [];
function sandbox(): string {
  const dir = mkdtempSync(join(tmpdir(), "wecode-migrate-"));
  made.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of made.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("migrateLegacyNestedDataDir", () => {
  it("把旧布局 ~/.wecode/.zcode/* 搬到 ~/.wecode/*", () => {
    const root = sandbox();
    const legacyCli = join(root, ".zcode", "cli", "db");
    mkdirSync(legacyCli, { recursive: true });
    writeFileSync(join(legacyCli, "db.sqlite"), "session-data");
    writeFileSync(join(root, ".zcode", "v2", "..", "placeholder"), "");
    mkdirSync(join(root, ".zcode", "v2"), { recursive: true });
    writeFileSync(join(root, ".zcode", "v2", "setting.json"), "{}");

    expect(migrateLegacyNestedDataDir(root)).toBe(true);

    // 内容搬到新位置
    expect(readFileSync(join(root, "cli", "db", "db.sqlite"), "utf8")).toBe("session-data");
    expect(readFileSync(join(root, "v2", "setting.json"), "utf8")).toBe("{}");
    // 旧根清掉，不会再被重复扫描
    expect(existsSync(join(root, ".zcode"))).toBe(false);
  });

  it("目标已存在时保留新版本数据，不覆盖", () => {
    const root = sandbox();
    mkdirSync(join(root, ".zcode", "v2"), { recursive: true });
    writeFileSync(join(root, ".zcode", "v2", "setting.json"), "OLD");
    mkdirSync(join(root, "v2"), { recursive: true });
    writeFileSync(join(root, "v2", "setting.json"), "NEW");

    migrateLegacyNestedDataDir(root);

    expect(readFileSync(join(root, "v2", "setting.json"), "utf8")).toBe("NEW");
  });

  it("同名目录递归合并：只补目标缺失的条目", () => {
    const root = sandbox();
    mkdirSync(join(root, ".zcode", "cli"), { recursive: true });
    writeFileSync(join(root, ".zcode", "cli", "config.json"), "OLD-CONFIG");
    writeFileSync(join(root, ".zcode", "cli", "rollout.jsonl"), "OLD-ROLLOUT");
    mkdirSync(join(root, "cli"), { recursive: true });
    writeFileSync(join(root, "cli", "config.json"), "NEW-CONFIG");

    migrateLegacyNestedDataDir(root);

    // 目标已有 config.json 保持新版本；旧布局独有的 rollout.jsonl 被补进来
    expect(readFileSync(join(root, "cli", "config.json"), "utf8")).toBe("NEW-CONFIG");
    expect(readFileSync(join(root, "cli", "rollout.jsonl"), "utf8")).toBe("OLD-ROLLOUT");
  });

  it("没有旧布局时是空操作", () => {
    const root = sandbox();
    expect(migrateLegacyNestedDataDir(root)).toBe(false);
    expect(existsSync(join(root, ".zcode"))).toBe(false);
  });

  it("把 setting.json 里指向旧根的路径改成新根", () => {
    const root = sandbox();
    const legacyWorkspace = join(root, ".zcode", "workspace", "default");
    const legacyCli = join(root, ".zcode", "cli", "log");
    mkdirSync(join(root, ".zcode", "v2"), { recursive: true });
    writeFileSync(
      join(root, ".zcode", "v2", "setting.json"),
      JSON.stringify({
        lastWorkspaceSession: [{ kind: "local", workspacePath: legacyWorkspace }],
        recentProjects: [legacyWorkspace, legacyCli, "D:\\other"],
      }),
    );

    expect(migrateLegacyNestedDataDir(root)).toBe(true);

    const settings = JSON.parse(readFileSync(join(root, "v2", "setting.json"), "utf8"));
    expect(settings.lastWorkspaceSession[0].workspacePath).toBe(join(root, "workspace", "default"));
    expect(settings.recentProjects[0]).toBe(join(root, "workspace", "default"));
    expect(settings.recentProjects[1]).toBe(join(root, "cli", "log"));
    // 不是旧根下的路径不能被误伤
    expect(settings.recentProjects[2]).toBe("D:\\other");
  });

  it("旧目录早搬走了也修配置，且重复执行不再改动", () => {
    const root = sandbox();
    const stale = join(root, ".zcode", "workspace", "default");
    mkdirSync(join(root, "v2"), { recursive: true });
    const settingsFile = join(root, "v2", "setting.json");
    writeFileSync(
      settingsFile,
      JSON.stringify({ lastWorkspaceSession: [{ kind: "local", workspacePath: stale }] }),
    );

    // 没有旧目录：不搬文件，但配置里的旧路径仍要被改掉
    expect(migrateLegacyNestedDataDir(root)).toBe(false);
    const rewritten = readFileSync(settingsFile, "utf8");
    expect(JSON.parse(rewritten).lastWorkspaceSession[0].workspacePath).toBe(
      join(root, "workspace", "default"),
    );

    // 幂等：再跑一次内容不变
    migrateLegacyNestedDataDir(root);
    expect(readFileSync(settingsFile, "utf8")).toBe(rewritten);
  });
});

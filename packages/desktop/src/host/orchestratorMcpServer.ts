/**
 * moni 编排器 MCP server（host 内置，Streamable HTTP）。
 *
 * 只挂到应用自有的 moni 工作区会话上；普通会话拿不到这组工具。
 * 工具只做“读状态 / 发消息 / 等回复 / 接管”，不提供删除、归档、改权限等破坏性操作。
 *
 * 通信：agent runtime 作为 MCP client 连到 127.0.0.1 的随机端口，使用一次性 token；
 * 工具直接调用 host 里的 window Controller 与 task service，不经过渲染层。
 */
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import type { WindowHostControllerTaskRow } from "@zcode/shared/zcode-protocol-v4";
import type { ZCodeAgentMcpServer } from "@zcode/shared";
import type { IWindowControllerService, IZCodeTaskService } from "@zcode/services";
import { isMoniWorkspacePath, setOrchestratorMcpServer } from "@zcode/services";
import { z } from "zod";
import {
  appendMoniActivity,
  findMoniAdoption,
  MAX_ADOPTED_SESSIONS,
  readMoniAdoptions,
  updateMoniAdoptionOutput,
  writeMoniAdoptions,
  writeMoniAskStatus,
  type MoniAdoptionRecord,
} from "./moniOrchestratorStore.js";

const TOOL_PREFIX = "moni";
const DEFAULT_ASK_TIMEOUT_SECONDS = 180;
const MAX_ASK_TIMEOUT_SECONDS = 600;
const POLL_INTERVAL_MS = 2000;

export interface OrchestratorMcpRuntime {
  listProjectedTasks(): readonly WindowHostControllerTaskRow[];
  resolveTaskService(params: {
    workspacePath: string;
    workspaceIdentity?: string;
  }): { taskService: IZCodeTaskService } | null;
  service: IWindowControllerService;
}

const registryDir = join(homedir(), ".wecode", "orchestrator");

function findTaskRow(
  runtime: OrchestratorMcpRuntime,
  taskId: string,
): WindowHostControllerTaskRow | undefined {
  return runtime.listProjectedTasks().find((row) => row.address.taskId === taskId);
}

function taskSummary(row: WindowHostControllerTaskRow): Record<string, unknown> {
  const adopted = findMoniAdoption(row.address.taskId) !== undefined;
  return {
    session_id: row.address.taskId,
    title: row.meta.title,
    status: row.liveStatus,
    phase: row.activity?.phase ?? "",
    workspace: basename(row.address.workspacePath),
    workspace_path: row.address.workspacePath,
    updated_at: row.meta.updatedAt,
    adopted,
  };
}

function textResult(value: unknown): { content: Array<{ type: "text"; text: string }> } {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function errorResult(message: string): {
  content: Array<{ type: "text"; text: string }>;
  isError: true;
} {
  return { content: [{ type: "text", text: JSON.stringify({ error: message }) }], isError: true };
}

function lastAssistantReply(
  snapshot: Awaited<ReturnType<IZCodeTaskService["getTaskSnapshot"]>>,
  since: number,
): string | null {
  const assistant = snapshot?.messages
    .slice()
    .reverse()
    .find(
      (message) =>
        message.role === "assistant" &&
        message.content.trim().length > 0 &&
        message.timestamp >= since - 5000 &&
        message.checkpointState === undefined,
    );
  return assistant?.content ?? null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function requireAdopted(
  runtime: OrchestratorMcpRuntime,
  taskId: string,
): { row: WindowHostControllerTaskRow; record: MoniAdoptionRecord } | { error: string } {
  const row = findTaskRow(runtime, taskId);
  if (!row) return { error: `找不到会话 ${taskId}` };
  if (isMoniWorkspacePath(row.address.workspacePath)) {
    return { error: "不能指挥moni 自己的会话" };
  }
  const record = findMoniAdoption(taskId);
  if (!record) {
    return { error: "该会话尚未被moni 接管，请先调用 session_adopt" };
  }
  return { row, record };
}

async function readSnapshot(
  runtime: OrchestratorMcpRuntime,
  row: WindowHostControllerTaskRow,
): Promise<Awaited<ReturnType<IZCodeTaskService["getTaskSnapshot"]>> | null> {
  const resolved = runtime.resolveTaskService({
    workspacePath: row.address.workspacePath,
    ...(row.address.workspaceIdentity
      ? { workspaceIdentity: row.address.workspaceIdentity }
      : {}),
  });
  if (!resolved) return null;
  const read = () =>
    resolved.taskService.getTaskSnapshot({
      taskId: row.address.taskId,
      workspacePath: row.address.workspacePath,
      ...(row.address.workspaceIdentity
        ? { workspaceIdentity: row.address.workspaceIdentity }
        : {}),
      messageLimit: 20,
      byteBudget: 120_000,
    });
  try {
    return await read();
  } catch {
    // host 重启后会话可能未加载：恢复一次再读快照。
    try {
      await resolved.taskService.resumeTask({
        taskId: row.address.taskId,
        workspacePath: row.address.workspacePath,
        ...(row.address.workspaceIdentity
          ? { workspaceIdentity: row.address.workspaceIdentity }
          : {}),
      });
      return await read();
    } catch {
      return null;
    }
  }
}

/** 接管时抓一次最后输出存进接管记录，面板之后只读记录，不再反复 resume 旧会话。 */
async function rememberLastOutput(
  runtime: OrchestratorMcpRuntime,
  row: WindowHostControllerTaskRow,
  taskId: string,
): Promise<void> {
  try {
    const snapshot = await readSnapshot(runtime, row);
    const reply = lastAssistantReply(snapshot, 0);
    if (reply) updateMoniAdoptionOutput(taskId, reply);
  } catch {
    // 读不到输出不影响接管。
  }
}

async function sendMessage(
  runtime: OrchestratorMcpRuntime,
  row: WindowHostControllerTaskRow,
  content: string,
  label: string,
): Promise<void> {
  const address = {
    taskId: row.address.taskId,
    workspacePath: row.address.workspacePath,
    ...(row.address.workspaceIdentity
      ? { workspaceIdentity: row.address.workspaceIdentity }
      : {}),
    ...(row.address.remoteSessionId
      ? { remoteSessionId: row.address.remoteSessionId }
      : {}),
  };
  // 所有从 moni 发往普通会话的消息都带统一前缀，目标会话能一眼看出不是主人本人。
  const trimmed = content.trimStart();
  const labeled = /^moni[：:]/i.test(trimmed) ? content : `moni：${content}`;
  const send = () =>
    runtime.service.mutateTask({
      address,
      mutation: { kind: "send-prompt", content: labeled, clientLabel: label },
    });
  try {
    await send();
  } catch (error) {
    // 旧会话在 host 重启后可能未加载：恢复会话再重试一次。
    if (!/sessionNotFound/i.test(String(error))) throw error;
    const resolved = runtime.resolveTaskService({
      workspacePath: row.address.workspacePath,
      ...(row.address.workspaceIdentity
        ? { workspaceIdentity: row.address.workspaceIdentity }
        : {}),
    });
    if (!resolved) throw error;
    await resolved.taskService.resumeTask({
      taskId: row.address.taskId,
      workspacePath: row.address.workspacePath,
      ...(row.address.workspaceIdentity
        ? { workspaceIdentity: row.address.workspaceIdentity }
        : {}),
    });
    await send();
  }
}

/**
 * SDK 的类型期望它自己嵌套的 zod 版本；仓库根依赖是 zod v4，类型层面不兼容，
 * 运行期 SDK 同时支持 v3/v4 schema。这里用一次受控转换消除类型噪声。
 */
function registerTool(
  server: McpServer,
  name: string,
  description: string,
  shape: Record<string, unknown>,
  handler: (args: any) => any,
): void {
  const register = server.registerTool.bind(server) as unknown as (
    toolName: string,
    config: { description: string; inputSchema: unknown },
    callback: (args: any) => any,
  ) => void;
  register(name, { description, inputSchema: z.object(shape as any) }, handler);
}

function registerTools(server: McpServer, runtime: OrchestratorMcpRuntime): void {
  registerTool(
    server,
    `${TOOL_PREFIX}_session_list`,
    [
      "列出当前应用里的普通会话（不含moni 自己的会话），用于寻找要指挥的对象。",
      "返回 session_id、标题、状态、阶段、工作区、是否已被moni 接管。",
      "可以先不带参数列出全部；query 可按标题过滤。",
    ].join("\n"),
    {
      query: z.string().optional().describe("按标题包含的关键词过滤"),
    },
    async ({ query }) => {
      const adopted = new Set(readMoniAdoptions().map((record) => record.taskId));
      const needle = query?.trim().toLowerCase() ?? "";
      const rows = runtime
        .listProjectedTasks()
        .filter(
          (row) =>
            !isMoniWorkspacePath(row.address.workspacePath) &&
            !row.membership.archived &&
            (needle.length === 0 || row.meta.title.toLowerCase().includes(needle)),
        )
        .slice(0, 40)
        .map((row) => ({
          session_id: row.address.taskId,
          title: row.meta.title,
          status: row.liveStatus,
          phase: row.activity?.phase ?? "",
          workspace: basename(row.address.workspacePath),
          workspace_path: row.address.workspacePath,
          updated_at: row.meta.updatedAt,
          adopted: adopted.has(row.address.taskId),
        }));
      return textResult({ sessions: rows });
    },
  );

  registerTool(
    server,
    `${TOOL_PREFIX}_session_adopt`,
    [
      "把moni 的管辖范围扩展到某个普通会话。接管后才能给它发消息、追问和督促。",
      "普通会话仍是独立会话，不会被改成子智能体。",
    ].join("\n"),
    { session_id: z.string().describe("session_list 返回的 session_id") },
    async ({ session_id }) => {
      const row = findTaskRow(runtime, session_id);
      if (!row) return errorResult(`找不到会话 ${session_id}`);
      if (isMoniWorkspacePath(row.address.workspacePath)) {
        return errorResult("不能接管moni 自己的会话");
      }
      if (row.membership.archived) return errorResult("会话已归档，先取消归档再接管");
      const existing = readMoniAdoptions();
      if (
        !existing.some((record) => record.taskId === session_id) &&
        existing.length >= MAX_ADOPTED_SESSIONS
      ) {
        return errorResult(`最多同时接管 ${MAX_ADOPTED_SESSIONS} 个会话，请先用 session_release 释放一个`);
      }
      const records = existing.filter((record) => record.taskId !== session_id);
      records.push({
        taskId: session_id,
        workspacePath: row.address.workspacePath,
        ...(row.address.workspaceIdentity
          ? { workspaceIdentity: row.address.workspaceIdentity }
          : {}),
        title: row.meta.title,
        adoptedAt: Date.now(),
      });
      writeMoniAdoptions(records);
      appendMoniActivity({
        at: Date.now(),
        kind: "adopt",
        sessionId: session_id,
        title: row.meta.title,
        text: `接管「${row.meta.title}」`,
      });
      void rememberLastOutput(runtime, row, session_id);
      return textResult({ adopted: true, session: taskSummary(row) });
    },
  );

  registerTool(
    server,
    `${TOOL_PREFIX}_session_release`,
    "把某个会话移出moni 的管辖范围。",
    { session_id: z.string() },
    async ({ session_id }) => {
      const records = readMoniAdoptions();
      const next = records.filter((record) => record.taskId !== session_id);
      if (next.length === records.length) {
        return textResult({ released: false, note: "该会话本来就不在moni 管辖中" });
      }
      writeMoniAdoptions(next);
      const released = records.find((record) => record.taskId === session_id);
      appendMoniActivity({
        at: Date.now(),
        kind: "release",
        sessionId: session_id,
        ...(released ? { title: released.title } : {}),
        text: `释放「${released?.title ?? session_id}」`,
      });
      return textResult({ released: true, session_id });
    },
  );

  registerTool(
    server,
    `${TOOL_PREFIX}_session_status`,
    "读取某个普通会话的实时状态：阶段、是否在等主人确认、最近活动、最后错误。",
    { session_id: z.string() },
    async ({ session_id }) => {
      const row = findTaskRow(runtime, session_id);
      if (!row) return errorResult(`找不到会话 ${session_id}`);
      const snapshot = await readSnapshot(runtime, row);
      const pending =
        (snapshot?.runtime?.pendingPermissions?.length ?? 0) > 0 ||
        (snapshot?.runtime?.pendingElicitations?.length ?? 0) > 0 ||
        row.activity?.pendingInteractions != null;
      return textResult({
        ...taskSummary(row),
        pending_user: pending,
        meta_status: snapshot?.meta.status ?? row.meta.status,
        last_error: snapshot?.meta.lastError?.message ?? null,
        last_activity_at: row.activity?.lastActivityAt ?? row.meta.updatedAt,
      });
    },
  );

  registerTool(
    server,
    `${TOOL_PREFIX}_session_send`,
    [
      "给moni 已接管的普通会话发一条消息，不等待回复（适合长任务）。",
      "消息会作为用户消息进入对方会话；请明确说明是“moni 编排器”的要求。",
      "之后用 session_status / session_reply 查看进展。",
    ].join("\n"),
    {
      session_id: z.string(),
      message: z.string().describe("要发给该会话的完整消息"),
    },
    async ({ session_id, message }) => {
      const target = requireAdopted(runtime, session_id);
      if ("error" in target) return errorResult(target.error);
      try {
        await sendMessage(runtime, target.row, message, "moni-orchestrator");
        appendMoniActivity({
          at: Date.now(),
          kind: "send",
          sessionId: session_id,
          title: target.row.meta.title,
          text: `给「${target.row.meta.title}」发了消息`,
        });
        return textResult({ accepted: true, session_id });
      } catch (error) {
        return errorResult(`发送失败：${String(error).slice(0, 200)}`);
      }
    },
  );

  registerTool(
    server,
    `${TOOL_PREFIX}_session_ask`,
    [
      "给moni 已接管的普通会话发消息，并等待它完成本轮，返回它的最后回复。",
      "这是与普通会话双向对话的主要工具：发任务、追问、要报告都用它。",
      "如果对方在等主人确认/选择，会立即返回 status=needs_user，不会代主人批准。",
      "长任务请改用 session_send，避免工具调用超时。",
    ].join("\n"),
    {
      session_id: z.string(),
      message: z.string().describe("要发给该会话的完整消息"),
      timeout_seconds: z
        .number()
        .int()
        .min(10)
        .max(MAX_ASK_TIMEOUT_SECONDS)
        .optional()
        .describe(`等待本轮结束的秒数，默认 ${DEFAULT_ASK_TIMEOUT_SECONDS}`),
    },
    async ({ session_id, message, timeout_seconds }) => {
      const target = requireAdopted(runtime, session_id);
      if ("error" in target) return errorResult(target.error);
      const timeoutMs = (timeout_seconds ?? DEFAULT_ASK_TIMEOUT_SECONDS) * 1000;
      const sentAt = Date.now();
      try {
        await sendMessage(runtime, target.row, message, "moni-orchestrator");
      } catch (error) {
        return errorResult(`发送失败：${String(error).slice(0, 200)}`);
      }
      const title = target.row.meta.title;
      writeMoniAskStatus({ status: "talking", sessionId: session_id, title, at: Date.now() });
      appendMoniActivity({
        at: Date.now(),
        kind: "ask",
        sessionId: session_id,
        title,
        text: `正在和「${title}」对话`,
      });
      let outcome = "超时，仍在运行";
      let finalReply: string | null = null;
      try {
        const deadline = sentAt + timeoutMs;
        let lastReply: string | null = null;
        while (Date.now() < deadline) {
          await sleep(POLL_INTERVAL_MS);
          const row = findTaskRow(runtime, session_id);
          if (!row) continue;
          const snapshot = await readSnapshot(runtime, row);
          if (!snapshot) continue;
          const pending =
            (snapshot.runtime?.pendingPermissions?.length ?? 0) > 0 ||
            (snapshot.runtime?.pendingElicitations?.length ?? 0) > 0 ||
            row.activity?.pendingInteractions != null;
          if (pending) {
            outcome = "在等主人确认";
            return textResult({
              status: "needs_user",
              session: taskSummary(row),
              note: "该会话在等主人确认或选择，请打开会话处理；moni 不会代替主人批准。",
            });
          }
          lastReply = lastAssistantReply(snapshot, sentAt);
          if (snapshot.meta.status === "error") {
            outcome = "报告了错误";
            finalReply = lastReply;
            return textResult({
              status: "error",
              session: taskSummary(row),
              reply: lastReply,
              error: snapshot.meta.lastError?.message ?? null,
            });
          }
          if (snapshot.meta.status === "completed" && lastReply !== null) {
            outcome = "已回复";
            finalReply = lastReply;
            return textResult({
              status: "completed",
              session: taskSummary(row),
              reply: lastReply.slice(0, 6000),
            });
          }
        }
        return textResult({
          status: "timeout",
          session: taskSummary(target.row),
          note: "本轮超过等待时间，仍在运行；可稍后用 session_reply 读取最后回复。",
          reply: lastReply,
        });
      } finally {
        writeMoniAskStatus(null);
        if (finalReply) updateMoniAdoptionOutput(session_id, finalReply);
        appendMoniActivity({
          at: Date.now(),
          kind: "reply",
          sessionId: session_id,
          title,
          text: `「${title}」${outcome}`,
        });
      }
    },
  );

  registerTool(
    server,
    `${TOOL_PREFIX}_session_reply`,
    "读取某个普通会话的最后一条助手回复（可指定 since 时间戳，只看新回复）。",
    {
      session_id: z.string(),
      since: z.number().optional().describe("毫秒时间戳；只接受该时间之后的回复"),
    },
    async ({ session_id, since }) => {
      const row = findTaskRow(runtime, session_id);
      if (!row) return errorResult(`找不到会话 ${session_id}`);
      const snapshot = await readSnapshot(runtime, row);
      const reply = lastAssistantReply(snapshot, since ?? 0);
      if (reply) updateMoniAdoptionOutput(session_id, reply);
      return textResult({
        session: taskSummary(row),
        reply,
        meta_status: snapshot?.meta.status ?? row.meta.status,
      });
    },
  );

  registerTool(
    server,
    `${TOOL_PREFIX}_session_nudge`,
    [
      "给moni 已接管的会话发一条“编排器提醒”，用于未达标或中断后的督促。",
      "消息会明确标注来自moni 编排器，不是主人本人。",
    ].join("\n"),
    {
      session_id: z.string(),
      message: z.string().optional().describe("补充说明；省略则使用默认提醒"),
    },
    async ({ session_id, message }) => {
      const target = requireAdopted(runtime, session_id);
      if ("error" in target) return errorResult(target.error);
      const content = [
        "[MONI ORCHESTRATOR] 这不是主人本人，而是moni 编排器。",
        message?.trim() ||
          "请检查当前进度：若已完成请给出结果与验证；若被阻塞请说明需要什么；若中断请从失败处继续。",
        "完成后请用一句话报告结果与仍然存在的风险。",
      ].join("\n");
      try {
        await sendMessage(runtime, target.row, content, "moni-orchestrator");
        appendMoniActivity({
          at: Date.now(),
          kind: "nudge",
          sessionId: session_id,
          title: target.row.meta.title,
          text: `督促「${target.row.meta.title}」`,
        });
        return textResult({ accepted: true, session_id });
      } catch (error) {
        return errorResult(`督促失败：${String(error).slice(0, 200)}`);
      }
    },
  );
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** 编排器 token 持久化：跨 host 重启保持稳定，旧的moni 会话才能继续连上。 */
function readOrCreateToken(): string {
  const tokenFile = join(registryDir, "token");
  try {
    const existing = readFileSync(tokenFile, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch {
    // create below
  }
  const token = randomBytes(24).toString("hex");
  mkdirSync(registryDir, { recursive: true });
  writeFileSync(tokenFile, token);
  return token;
}

/** 把 Web 标准 handler 的 Request/Response 接到 Node http 上（含 SSE 流式响应）。 */
async function serveNodeRequest(
  handler: { fetch(request: Request): Promise<Response> },
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) value.forEach((item) => headers.append(name, item));
    else if (value !== undefined) headers.set(name, value);
  }
  const method = req.method ?? "GET";
  const body =
    method === "POST" || method === "PUT" || method === "PATCH" ? await readBody(req) : undefined;
  const request = new Request(url.toString(), {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    ...(method === "POST" ? { duplex: "half" } : {}),
  } as RequestInit);
  const response = await handler.fetch(request);
  res.statusCode = response.status;
  response.headers.forEach((value, key) => res.setHeader(key, value));
  if (!response.body) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(Buffer.from(value));
  }
  res.end();
}

/**
 * 启动编排器 MCP HTTP server。返回 dispose 用于 host 退出时清理。
 * 启动成功后会把配置写入 services 的单例，moni 工作区的 createTask 自动挂载。
 */
export async function startOrchestratorMcpServer(
  runtime: OrchestratorMcpRuntime,
  logger: { info(message: string): void; warn(message: string): void },
): Promise<{ dispose(): void }> {
  // v2 handler：每次请求创建独立 McpServer，自带 modern/legacy 路由，和 agent 侧 2.0 客户端同版本。
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "moni-orchestrator", version: "1.0.0" });
    registerTools(server, runtime);
    return server;
  });

  const token = readOrCreateToken();
  const httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const authPresent = typeof req.headers.authorization === "string";
      logger.info(`[orchestrator-mcp] ${req.method} ${req.url ?? ""} auth=${authPresent ? "present" : "missing"}`);
      res.on("finish", () => {
        logger.info(`[orchestrator-mcp] ${req.method} ${req.url ?? ""} -> ${res.statusCode ?? 0}`);
      });
      if (!req.url || !req.url.startsWith("/mcp")) {
        res.writeHead(404).end();
        return;
      }
      if (req.headers.authorization !== `Bearer ${token}`) {
        logger.warn("[orchestrator-mcp] unauthorized request");
        res.writeHead(401).end();
        return;
      }
      try {
        await serveNodeRequest(handler, req, res);
      } catch (error) {
        logger.warn(`[orchestrator-mcp] request failed: ${String(error).slice(0, 200)}`);
        if (!res.headersSent) res.writeHead(500).end();
      }
    })();
  });

  // 固定端口 + 持久 token：agent 侧会话的 MCP 配置跨重启仍然有效。
  const PREFERRED_PORT = 49321;
  const listenAt = (port: number) =>
    new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => {
        httpServer.removeListener("listening", onListening);
        reject(error);
      };
      const onListening = () => {
        httpServer.removeListener("error", onError);
        resolve();
      };
      httpServer.once("error", onError);
      httpServer.once("listening", onListening);
      httpServer.listen(port, "127.0.0.1");
    });
  try {
    await listenAt(PREFERRED_PORT);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
    await listenAt(0);
  }

  const port = (httpServer.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${port}/mcp`;
  const config: ZCodeAgentMcpServer = {
    name: "moni-orchestrator",
    type: "http",
    url,
    headers: [{ name: "Authorization", value: `Bearer ${token}` }],
    isolation: "workspace",
    timeoutMs: (MAX_ASK_TIMEOUT_SECONDS + 60) * 1000,
  };
  setOrchestratorMcpServer(config);
  logger.info(`[orchestrator-mcp] listening on ${url}`);

  let disposed = false;
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      setOrchestratorMcpServer(null);
      httpServer.close();
      void handler.close().catch(() => undefined);
    },
  };
}

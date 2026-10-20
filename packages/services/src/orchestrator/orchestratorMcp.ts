/**
 * moni 编排器的 MCP server 配置（host 内置 HTTP MCP）。
 *
 * host 启动时把本进程内的 MCP 端点写进这里；`createTask` 只有在 workspace 是
 * 应用自有的 moni 工作区时才自动挂载，普通会话不会获得编排权限。
 */
import type { ZCodeAgentMcpServer } from "@zcode/shared";

/**
 * moni 是指挥器：所有会派生执行体的工具都从它的工具面隐藏。
 * Agent 是直接子智能体；下面几个 workflow 工具会创建/恢复 workflow child，
 * 本质上是另一条子代理通道，也一并禁用。只读的 workflow 查询工具保留。
 */
export const MONI_DISALLOWED_TOOLS = [
  "Agent",
  "CreateWorkflow",
  "AmendWorkflow",
  "SaveWorkflow",
  "ResumeWorkflowRun",
  "FillWorkflowHole",
] as const;

let orchestratorServer: ZCodeAgentMcpServer | null = null;

export function setOrchestratorMcpServer(server: ZCodeAgentMcpServer | null): void {
  orchestratorServer = server;
}

export function getOrchestratorMcpServer(): ZCodeAgentMcpServer | null {
  return orchestratorServer;
}

export function isMoniWorkspacePath(workspacePath: string): boolean {
  // moni 是新名字；xiaow 是重命名前的旧工作区，仍按“moni 会话”处理。
  const normalized = workspacePath.trim().replaceAll("\\", "/").toLowerCase();
  return (
    normalized.endsWith("/.wecode/workspace/moni") ||
    normalized.endsWith("/.wecode/workspace/xiaow")
  );
}

/** 普通项目保持原样；moni 工作区追加（或复用同名）编排器 MCP server。 */
export function appendOrchestratorMcpServer(
  workspacePath: string,
  servers: ZCodeAgentMcpServer[] | undefined,
): ZCodeAgentMcpServer[] | undefined {
  const orchestrator = orchestratorServer;
  if (!orchestrator || !isMoniWorkspacePath(workspacePath)) return servers;
  if ((servers ?? []).some((server) => server.name === orchestrator.name)) return servers;
  return [...(servers ?? []), orchestrator];
}

/**
 * 小w 编排器的 MCP server 配置（host 内置 HTTP MCP）。
 *
 * host 启动时把本进程内的 MCP 端点写进这里；`createTask` 只有在 workspace 是
 * 应用自有的 xiaow 工作区时才自动挂载，普通会话不会获得编排权限。
 */
import type { ZCodeAgentMcpServer } from "@zcode/shared";

let orchestratorServer: ZCodeAgentMcpServer | null = null;

export function setOrchestratorMcpServer(server: ZCodeAgentMcpServer | null): void {
  orchestratorServer = server;
}

export function getOrchestratorMcpServer(): ZCodeAgentMcpServer | null {
  return orchestratorServer;
}

export function isXiaowWorkspacePath(workspacePath: string): boolean {
  return /[\\/]\.wecode[\\/]workspace[\\/]xiaow[\\/]?$/i.test(workspacePath.trim());
}

/** 普通项目保持原样；xiaow 工作区追加（或复用同名）编排器 MCP server。 */
export function appendOrchestratorMcpServer(
  workspacePath: string,
  servers: ZCodeAgentMcpServer[] | undefined,
): ZCodeAgentMcpServer[] | undefined {
  const orchestrator = orchestratorServer;
  if (!orchestrator || !isXiaowWorkspacePath(workspacePath)) return servers;
  if ((servers ?? []).some((server) => server.name === orchestrator.name)) return servers;
  return [...(servers ?? []), orchestrator];
}

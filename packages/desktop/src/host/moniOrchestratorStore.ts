/**
 * moni 编排器的持久状态（host 与 MCP server 共用）。
 *
 * 三份文件都在 ~/.wecode/orchestrator：
 * - adopted.json：moni 已接管的会话（上限 4）
 * - activity.json：最近动作日志（面板展示 moni 在做什么）
 * - status.json：一次 ask 的实时状态（正在和哪个会话对话）
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const MAX_ADOPTED_SESSIONS = 4;
const MAX_ACTIVITY_ENTRIES = 30;
const ASK_STATUS_TTL_MS = 10 * 60_000;

export interface MoniAdoptionRecord {
  taskId: string;
  workspacePath: string;
  workspaceIdentity?: string;
  title: string;
  adoptedAt: number;
  /** 接管时/最近一次追问得到的最后助手输出，面板直接读取，避免轮询唤醒旧会话。 */
  lastOutput?: string;
  outputAt?: number;
}

export interface MoniActivityEntry {
  at: number;
  kind: "adopt" | "release" | "send" | "ask" | "reply" | "nudge";
  sessionId?: string;
  title?: string;
  text: string;
}

export interface MoniAskStatus {
  status: "talking";
  sessionId: string;
  title: string;
  at: number;
}

const storeDir = join(homedir(), ".wecode", "orchestrator");
const adoptionFile = join(storeDir, "adopted.json");
const activityFile = join(storeDir, "activity.json");
const statusFile = join(storeDir, "status.json");

function readJsonArray(file: string): unknown[] {
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeJson(file: string, value: unknown): void {
  mkdirSync(storeDir, { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2));
}

export function readMoniAdoptions(): MoniAdoptionRecord[] {
  return readJsonArray(adoptionFile).filter(
    (entry): entry is MoniAdoptionRecord =>
      Boolean(entry) &&
      typeof entry === "object" &&
      typeof (entry as MoniAdoptionRecord).taskId === "string" &&
      typeof (entry as MoniAdoptionRecord).workspacePath === "string",
  );
}

export function writeMoniAdoptions(records: MoniAdoptionRecord[]): void {
  writeJson(adoptionFile, records);
}

export function findMoniAdoption(taskId: string): MoniAdoptionRecord | undefined {
  return readMoniAdoptions().find((record) => record.taskId === taskId);
}

export function updateMoniAdoptionOutput(taskId: string, text: string): void {
  const normalized = text.replace(/\s+/g, " ").trim().slice(0, 400);
  if (!normalized) return;
  const records = readMoniAdoptions();
  const index = records.findIndex((record) => record.taskId === taskId);
  if (index < 0) return;
  records[index] = {
    ...records[index]!,
    lastOutput: normalized,
    outputAt: Date.now(),
  };
  writeMoniAdoptions(records);
}

export function readMoniActivity(): MoniActivityEntry[] {
  return readJsonArray(activityFile)
    .filter(
      (entry): entry is MoniActivityEntry =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as MoniActivityEntry).at === "number" &&
        typeof (entry as MoniActivityEntry).text === "string",
    )
    .slice(0, MAX_ACTIVITY_ENTRIES);
}

export function appendMoniActivity(entry: MoniActivityEntry): void {
  const next = [entry, ...readMoniActivity()].slice(0, MAX_ACTIVITY_ENTRIES);
  writeJson(activityFile, next);
}

export function readMoniAskStatus(): MoniAskStatus | null {
  try {
    const raw = JSON.parse(readFileSync(statusFile, "utf8")) as unknown;
    if (!raw || typeof raw !== "object") return null;
    const status = raw as MoniAskStatus;
    if (status.status !== "talking" || typeof status.at !== "number") return null;
    if (Date.now() - status.at > ASK_STATUS_TTL_MS) return null;
    return status;
  } catch {
    return null;
  }
}

export function writeMoniAskStatus(status: MoniAskStatus | null): void {
  if (!status) {
    if (existsSync(statusFile)) writeJson(statusFile, null);
    return;
  }
  writeJson(statusFile, status);
}

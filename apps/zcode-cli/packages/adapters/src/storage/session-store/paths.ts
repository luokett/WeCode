import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { maybeThrowStorageFsFault } from "../fs-fault-injection.js";
import { resolveCliStorageRoot } from "../cli-storage-root.js";

export function getDefaultSessionDbPath(): string {
  return join(resolveCliStorageRoot(), "db", "db.sqlite");
}

export function ensureParentDir(filePath: string): void {
  const parent = dirname(filePath);
  if (!existsSync(parent)) {
    maybeThrowStorageFsFault({ operation: "mkdir", path: parent });
    mkdirSync(parent, { recursive: true });
  }
}

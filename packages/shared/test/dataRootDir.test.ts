import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_ZCODE_DATA_ROOT_DIR_NAME,
  ZCODE_DATA_ROOT_DIR_NAME_ENV,
  joinZCodeDataRoot,
  resolveZCodeDataRootDirName,
} from "../src/data-root-dir.js";

describe("resolveZCodeDataRootDirName", () => {
  it("未设置环境变量时保持官方默认 .zcode", () => {
    expect(resolveZCodeDataRootDirName({})).toBe(DEFAULT_ZCODE_DATA_ROOT_DIR_NAME);
    expect(resolveZCodeDataRootDirName({})).toBe(".zcode");
  });

  it("读取 WeCode 注入的目录名", () => {
    expect(resolveZCodeDataRootDirName({ [ZCODE_DATA_ROOT_DIR_NAME_ENV]: ".wecode" })).toBe(
      ".wecode",
    );
  });

  it("去除首尾空白", () => {
    expect(resolveZCodeDataRootDirName({ [ZCODE_DATA_ROOT_DIR_NAME_ENV]: "  .wecode  " })).toBe(
      ".wecode",
    );
  });

  it("空字符串表示不再额外加一层目录", () => {
    expect(resolveZCodeDataRootDirName({ [ZCODE_DATA_ROOT_DIR_NAME_ENV]: "" })).toBe("");
  });
});

describe("joinZCodeDataRoot", () => {
  it("默认形态与官方 join(base, '.zcode', ...) 等价", () => {
    // 这是最关键的兼容约束：不设环境变量时，输出必须与官方硬编码一致。
    expect(joinZCodeDataRoot("/home/u")).toBe(join("/home/u", ".zcode"));
    expect(joinZCodeDataRoot("/home/u", "v2", "setting.json")).toBe(
      join("/home/u", ".zcode", "v2", "setting.json"),
    );
  });

  it("WeCode 形态落在 ~/.wecode，不再嵌套 .zcode", () => {
    const previous = process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV];
    process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV] = ".wecode";
    try {
      expect(joinZCodeDataRoot(homedir())).toBe(join(homedir(), ".wecode"));
      expect(joinZCodeDataRoot(homedir(), "cli", "db", "db.sqlite")).toBe(
        join(homedir(), ".wecode", "cli", "db", "db.sqlite"),
      );
      // 回归护栏：结果里不允许再出现官方目录名。
      expect(joinZCodeDataRoot(homedir(), "v2")).not.toContain(".zcode");
    } finally {
      if (previous === undefined) {
        delete process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV];
      } else {
        process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV] = previous;
      }
    }
  });

  it("空段名时不加层级", () => {
    const previous = process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV];
    process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV] = "";
    try {
      expect(joinZCodeDataRoot("/data", "v2")).toBe(join("/data", "v2"));
    } finally {
      if (previous === undefined) {
        delete process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV];
      } else {
        process.env[ZCODE_DATA_ROOT_DIR_NAME_ENV] = previous;
      }
    }
  });
});

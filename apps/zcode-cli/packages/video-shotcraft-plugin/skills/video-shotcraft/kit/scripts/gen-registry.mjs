#!/usr/bin/env node
/**
 * 生成镜头组件索引（registry）。
 *
 * 为什么需要它：`demos/` 里有近 160 个可运行的镜头组件，但散在 226 个文件里、没有清单，
 * agent 只能"读卡片手写"，不会"挑组件来装"。这个脚本把它们变成机器可读的索引：
 *
 *   kit/registry.json          数据索引：id / 类别 / 卡片 / 一句话 / 时长 / 组件名 / 文件
 *   kit/generated/registry.gen.tsx  TypeScript 注册表：id → 组件 + 时长（装配器按 id 取用）
 *
 * 扫描规则（与上游约定一致）：
 *   - 每个 `demos/<类别>/<卡片名>/<File>.tsx` 是一个镜头实现
 *   - 时长导出声明的形如 `export const NAME_DURATION = 123`
 *   - 组件为该文件里 PascalCase 的 `export const/function`
 *   - 对应镜头卡：`references/shots/<类别>/<卡片名>.md`（读它的 frontmatter 取"一句话/时长"）
 *
 * 用法：node kit/scripts/gen-registry.mjs [--skill-root <技能根>] [--include-legacy]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const skillRoot = resolve(flag("skill-root", resolve(import.meta.dirname, "..", "..")));
const includeLegacy = args.includes("--include-legacy");

const demosDir = join(skillRoot, "demos");
const shotsDir = join(skillRoot, "references", "shots");
const outDir = join(skillRoot, "kit");
if (!existsSync(demosDir)) {
  console.error(`[registry] 找不到 demos/：${demosDir}`);
  process.exit(2);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "_legacy" && !includeLegacy) continue;
      walk(full, out);
    } else if (entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

/** 读镜头卡 frontmatter：一句话 / 时长 / 标签 */
function readCard(category, cardName) {
  const file = join(shotsDir, category, `${cardName}.md`);
  if (!existsSync(file)) return null;
  const text = readFileSync(file, "utf-8");
  const fm = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? "";
  const pick = (key) => {
    const m = new RegExp(`^${key}:\\s*(.+)$`, "m").exec(fm);
    return m ? m[1].trim().replace(/^["']|["']$/g, "") : undefined;
  };
  return { file: relative(skillRoot, file).split(sep).join("/"), summary: pick("一句话"), energy: pick("能量"), tags: pick("标签") };
}

const entries = [];
for (const file of walk(demosDir)) {
  const rel = relative(demosDir, file).split(sep).join("/");
  const parts = rel.split("/");
  if (parts.length !== 3) continue; // 只认 demos/<类别>/<卡片名>/<File>.tsx
  const [category, cardName] = parts;
  if (category.startsWith("_")) continue;
  const source = readFileSync(file, "utf-8");

  const durMatch = /export const ([A-Z0-9_]+)_(?:DURATION|DUR)\s*(?::[^=]+)?=\s*([0-9.]+)/.exec(source);
  if (!durMatch) continue; // 没有时长导出的不是可独立调的镜头
  const durationInFrames = Number(durMatch[2]);

  const componentMatches = [...source.matchAll(/export (?:const|function) ([A-Z][A-Za-z0-9_]*)/g)]
    .map((m) => m[1])
    .filter((name) => !name.endsWith("_DURATION") && !name.endsWith("_DUR"));
  if (componentMatches.length === 0) continue;
  // 取与文件同名的组件（上游约定），否则取最后一个导出
  const fileBase = parts[2].replace(/\.tsx$/, "");
  const component = componentMatches.includes(fileBase) ? fileBase : componentMatches[componentMatches.length - 1];

  const card = readCard(category, cardName);
  entries.push({
    id: `${category}/${cardName}/${component}`,
    category,
    cardId: cardName,
    summary: card?.summary ?? null,
    energy: card?.energy ?? null,
    tags: card?.tags ?? null,
    durationInFrames,
    component,
    componentFile: relative(skillRoot, file).split(sep).join("/"),
    cardFile: card?.file ?? null,
  });
}

entries.sort((a, b) => a.category.localeCompare(b.category) || a.cardId.localeCompare(b.cardId) || a.component.localeCompare(b.component));

// 扫描 kit/wrapped/：这些是"可换内容"的包装版（props 化），单独标 wrapped: true 便于优先选用。
const wrappedDir = join(outDir, "wrapped");
const wrappedEntries = [];
if (existsSync(wrappedDir)) {
  for (const name of readdirSync(wrappedDir)) {
    if (!name.endsWith(".tsx")) continue;
    const source = readFileSync(join(wrappedDir, name), "utf-8");
    const durMatch = /export const ([A-Z0-9_]+)_(?:DURATION|DUR)\s*(?::[^=]+)?=\s*([0-9.]+)/.exec(source);
    const comps = [...source.matchAll(/export const ([A-Z][A-Za-z0-9_]*)\s*(?::[^=]+)?=/g)]
      .map((m) => m[1])
      .filter((n) => !n.endsWith("_DURATION") && !n.endsWith("_DUR"));
    if (!durMatch || comps.length === 0) continue;
    const component = comps[comps.length - 1];
    // 从 props 类型里抽字段名，作为"可换内容"的清单写进索引
    const propsType = /export type \w+Props = \{([\s\S]*?)\n\};/.exec(source)?.[1] ?? "";
    const propNames = [...propsType.matchAll(/^\s*\/?\*?\s*([a-zA-Z][A-Za-z0-9_]*)\??:/gm)].map((m) => m[1]);
    wrappedEntries.push({
      id: `wrapped/${name.replace(/\.tsx$/, "")}/${component}`,
      category: "wrapped",
      cardId: null,
      wrapped: true,
      summary: `可换内容的包装版（改 props 即换文案）｜可换字段：${propNames.join(", ") || "见源码"}`,
      energy: null,
      tags: null,
      durationInFrames: Number(durMatch[2]),
      component,
      componentFile: `kit/wrapped/${name}`,
      cardFile: null,
    });
  }
}
const allEntries = [...wrappedEntries, ...entries];
allEntries.sort((a, b) => a.category.localeCompare(b.category) || String(a.cardId).localeCompare(String(b.cardId)) || a.component.localeCompare(b.component));

mkdirSync(join(outDir, "generated"), { recursive: true });
writeFileSync(
  join(outDir, "registry.json"),
  `${JSON.stringify({ generatedFrom: "demos/ + kit/wrapped/", count: allEntries.length, wrappedCount: wrappedEntries.length, shots: allEntries }, null, 2)}\n`,
  "utf-8",
);

// 生成 TS 注册表：装配器按 id 取组件与时长（demos 用 ../../，kit/wrapped 用 ../）
const importLines = allEntries.map((e, i) => {
  const base = e.componentFile.replace(/\.tsx$/, "");
  const spec = base.startsWith("kit/") ? `../${base.slice("kit/".length)}` : `../../${base}`;
  return `import { ${e.component} as Shot${i} } from ${JSON.stringify(spec)};`;
});
const mapLines = allEntries.map((e, i) => `  ${JSON.stringify(e.id)}: { Component: Shot${i}, durationInFrames: ${e.durationInFrames}, wrapped: ${e.wrapped === true} },`);
const genFile = `// 本文件由 kit/scripts/gen-registry.mjs 生成，请勿手改。
import type { FC } from "react";
${importLines.join("\n")}

export type ShotEntry = { Component: FC<Record<string, unknown>>; durationInFrames: number; wrapped?: boolean };

export const SHOTS: Record<string, ShotEntry> = {
${mapLines.join("\n")}
};

export const SHOT_IDS = Object.keys(SHOTS);
`;
writeFileSync(join(outDir, "generated", "registry.gen.tsx"), genFile, "utf-8");

const byCategory = allEntries.reduce((acc, e) => ((acc[e.category] = (acc[e.category] ?? 0) + 1), acc), {});
console.log(`[registry] 收录 ${allEntries.length} 个镜头组件（含时长导出）`);
for (const [category, count] of Object.entries(byCategory).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${category.padEnd(14)} ${count}`);
}
const withCard = allEntries.filter((e) => e.cardFile).length;
console.log(`[registry] 其中 ${withCard} 个能对上镜头卡（有 frontmatter 摘要）`);
console.log(`[registry] 写出 kit/registry.json 与 kit/generated/registry.gen.tsx`);
void statSync;
void dirname;

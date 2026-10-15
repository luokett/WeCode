#!/usr/bin/env node
/**
 * 批量出片：一份 jobs.json → N 支片（同模板同设计系统，只有数据不同）。
 *
 * 用法：
 *   node scripts/batch.mjs jobs.json [--composition Main] [--crf 16] [--qa]
 *
 * jobs.json：
 *   {
 *     "composition": "Main",
 *     "jobs": [
 *       { "props": "props/a.json", "out": "out/a.mp4" },
 *       { "props": "props/b.json", "out": "out/b.mp4", "composition": "Main" }
 *     ]
 *   }
 *
 * 说明：
 * - 默认**串行**渲染：Remotion 会吃满 CPU，并行只会互相拖慢（除非显式 --concurrency 调低每支的并发）。
 * - 加 --qa 会在每支渲完后跑 scripts/qa.mjs（工程闸门），不达标直接非零退出。
 * - 批量前请先用一支把模板和 props 结构验通，再铺量。
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2);
const jobsPath = args.find((a) => !a.startsWith("--"));
if (!jobsPath) {
  console.error("用法: node scripts/batch.mjs jobs.json [--composition Main] [--crf 16] [--qa]");
  process.exit(2);
}
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
};
const withQa = args.includes("--qa");
const crf = flag("crf", "16");
const rootComposition = flag("composition", "Main");

const spec = JSON.parse(readFileSync(jobsPath, "utf-8"));
const jobs = spec.jobs ?? [];
if (jobs.length === 0) {
  console.error("jobs.json 里没有 jobs");
  process.exit(2);
}

const started = Date.now();
const results = [];
for (const [index, job] of jobs.entries()) {
  const composition = job.composition ?? spec.composition ?? rootComposition;
  const out = resolve(job.out);
  mkdirSync(dirname(out), { recursive: true });
  if (!existsSync(resolve(job.props))) {
    console.error(`[batch] (${index + 1}/${jobs.length}) props 不存在：${job.props}`);
    process.exit(1);
  }
  const t0 = Date.now();
  console.log(`[batch] (${index + 1}/${jobs.length}) ${composition} → ${job.out}`);
  const render = spawnSync(
    "npx",
    ["remotion", "render", "src/index.ts", composition, out, `--props=${resolve(job.props)}`, `--crf=${crf}`],
    { stdio: "inherit", shell: process.platform === "win32" },
  );
  if (render.status !== 0) {
    console.error(`[batch] 渲染失败：${job.out}`);
    process.exit(1);
  }
  let qaOk = null;
  if (withQa) {
    const qa = spawnSync("node", ["scripts/qa.mjs", out], { stdio: "inherit" });
    qaOk = qa.status === 0;
    if (!qaOk) {
      console.error(`[batch] 工程闸门未通过：${job.out}`);
      process.exit(1);
    }
  }
  results.push({ out: job.out, seconds: ((Date.now() - t0) / 1000).toFixed(1), qa: qaOk });
}

console.log("\n[batch] 汇总");
for (const r of results) {
  console.log(`  ${r.out}  ${r.seconds}s${r.qa === null ? "" : r.qa ? "  QA✓" : "  QA✗"}`);
}
console.log(`[batch] 共 ${results.length} 支，总耗时 ${((Date.now() - started) / 1000).toFixed(1)}s`);

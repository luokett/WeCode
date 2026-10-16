#!/usr/bin/env node
/**
 * 轻时间线视图（复用 WeCode 的 Gen UI / HTML 能力，不做独立工作台界面）。
 *
 * 输入 timeline.json（+ 可选 plan.json），输出**自包含 HTML**：时间标尺 + 轨道行 + 剪辑块
 * + 转场重叠带 + 字幕/增益/淡入淡出/变速/定格/图片标记 + 计划告警。只读预览，不依赖外部资源。
 *
 * 关键：**给了 plan.json 就用计划里的落点**。时间线里省略 at 的片段是按顺序自动接的，
 * 用了转场还要重叠，直接读 timeline 会把位置全画错。
 *
 * 用法：
 *   node kit/edit/timeline-html.mjs timeline.json [--plan plan.json] [--out timeline.html] [--width 1100]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";

const KIND_COLOR = {
  video: { bg: "#2b6cb0", fg: "#eaf2ff" },
  overlay: { bg: "#6b46c1", fg: "#f3ecff" },
  audio: { bg: "#2f855a", fg: "#eaffef" },
  subtitle: { bg: "#b7791f", fg: "#fff8e6" },
  title: { bg: "#9c4221", fg: "#ffece0" },
  draw: { bg: "#4a5568", fg: "#e8eefc" },
};

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const sec = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const s3 = (v) => (v / 1000).toFixed(3);

/** 把一条时间线片段摊成"带落点"的块（优先用 plan 算好的时刻） */
function blocksFor(track, plan, mainTrack) {
  const fromTimeline = (clips) =>
    clips.map((c) => {
      const atMs = sec(c.at) * 1000;
      const durMs = c.duration !== undefined ? sec(c.duration) * 1000 : Math.max(200, (sec(c.out) - sec(c.in)) * 1000);
      return { id: c.id ?? basename(String(c.src ?? "")), atMs, durMs, marks: [], src: c.src, kind: track.kind };
    });
  if (!plan) return fromTimeline(([]).concat(track.clips ?? []));
  if (track.kind === "video" && track.id === mainTrack) {
    return (plan.videoSegments ?? []).map((s) => {
      const marks = [];
      if (s.speed && s.speed !== 1) marks.push(`x${s.speed}`);
      if (s.image) marks.push(s.kenburns ? "图片+推拉" : "图片");
      if (s.reverse) marks.push("倒放");
      if (s.freezeAtMs !== null && s.freezeAtMs !== undefined) marks.push(`定格 ${s.freezeDurMs}ms`);
      if (s.crop) marks.push("裁切");
      if (s.grade) marks.push(`grade ${s.grade}`);
      if (s.zoom) marks.push("放大镜");
      return { id: s.clipId, atMs: s.atMs, durMs: s.durMs, marks, transition: s.transition, kind: "video", src: s.src };
    });
  }
  if (track.kind === "video") {
    return (plan.overlays ?? [])
      .filter((o) => o.track === track.id)
      .map((o) => ({
        id: o.clipId,
        atMs: o.atMs,
        durMs: o.durMs,
        marks: [o.height ? `${o.width}×${o.height}` : `w${o.width}`, Number(o.opacity ?? 1) < 1 ? `α${o.opacity}` : "", o.image ? "图片叠加" : ""].filter(Boolean),
        kind: "overlay",
        src: o.src,
      }));
  }
  if (track.kind === "audio") {
    return (plan.audio ?? [])
      .filter((a) => a.from === "音频轨")
      .map((a) => ({
        id: a.clipId,
        atMs: a.atMs,
        durMs: a.durMs,
        marks: [`gain ${a.gain}`, a.duck ? "duck" : "", a.loop ? "loop" : "", a.speed && a.speed !== 1 ? `x${a.speed}` : ""].filter(Boolean),
        kind: "audio",
        src: a.src,
      }));
  }
  if (track.kind === "title") {
    return (plan.titles ?? []).map((t) => ({
      id: t.clipId,
      atMs: t.atMs,
      durMs: t.durationMs,
      marks: [`size ${t.size}`, t.mono ? "mono" : "", t.box ? "box" : "", t.anim ? `anim ${t.anim}` : "", t.stagger ? `stagger ${t.stagger}s` : ""].filter(Boolean),
      label: String(t.text).replace(/\n/g, " / "),
      kind: "title",
    }));
  }
  if (track.kind === "subtitle") {
    return (plan.subtitles ?? []).map((s) => ({
      id: s.clipId,
      atMs: s.atMs,
      durMs: s.durationMs,
      marks: [`${String(s.text).replace(/\s/g, "").length} 字`],
      label: s.text,
      kind: "subtitle",
    }));
  }
  if (track.kind === "draw") {
    return (plan.draws ?? []).map((d) => ({
      id: d.clipId,
      atMs: d.atMs,
      durMs: d.durationMs,
      marks: [d.shape, d.grow ? "grow" : "", `${d.w ?? "?"}×${d.thickness}`].filter(Boolean),
      kind: "draw",
    }));
  }
  return [];
}

export function renderTimelineHtml(timeline, plan, options = {}) {
  const width = Number(options.width ?? 1100);
  const output = { ...(timeline.output ?? {}) };
  const fps = output.fps ?? 30;
  const trackById = new Map((timeline.tracks ?? []).map((t) => [t.id, t]));
  const mainTrack = timeline.mainVideoTrack ?? "v1";

  // 每条轨的块：按 track.kind 从 plan 取（没有 plan 就退回读时间线本身）
  const rowsData = (timeline.tracks ?? []).map((track) => {
    const blocks = blocksFor(
      { ...track, clips: (timeline.clips ?? []).filter((c) => c.track === track.id) },
      plan,
      mainTrack,
    );
    return { track, blocks };
  });

  const allBlocks = rowsData.flatMap((r) => r.blocks);
  const durationMs = Math.max(
    plan?.durationMs ?? 0,
    ...allBlocks.map((b) => b.atMs + b.durMs),
    1000,
  );
  const pxPerSec = width / (durationMs / 1000);

  const rows = rowsData.map(({ track, blocks }) => {
    const laneH = track.kind === "subtitle" || track.kind === "draw" ? 30 : 42;
    const html = blocks
      .map((b) => {
        const palette = KIND_COLOR[b.kind] ?? KIND_COLOR.video;
        const left = (b.atMs / 1000) * pxPerSec;
        const w = Math.max(40, (b.durMs / 1000) * pxPerSec);
        const label = b.label ?? `${b.id}  ${(b.durMs / 1000).toFixed(2)}s`;
        const title = `${s3(b.atMs)}–${s3(b.atMs + b.durMs)}s${b.src ? ` ｜ ${b.src}` : ""}${b.marks.length ? " ｜ " + b.marks.join(" ｜ ") : ""}`;
        const band =
          b.transition && b.transition.durationMs > 0
            ? `<span class="xband" style="width:${((b.transition.durationMs / 1000) * pxPerSec).toFixed(1)}px">${esc(b.transition.type)}</span>`
            : "";
        return `<div class="clip" style="left:${left.toFixed(1)}px;width:${w.toFixed(1)}px;background:${palette.bg};color:${palette.fg}" title="${esc(title)}">
  <span class="clip-label">${esc(label)}</span>
  ${b.marks.length ? `<span class="clip-marks">${esc(b.marks.join(" · "))}</span>` : ""}
  ${band}
</div>`;
      })
      .join("\n");
    return `<div class="track">
  <div class="track-head"><span class="track-kind ${track.kind}">${esc(track.kind)}</span><span class="track-id">${esc(track.id)}</span></div>
  <div class="lane" style="height:${laneH}px">${html}</div>
</div>`;
  });

  const tickCount = Math.min(24, Math.max(4, Math.round(durationMs / 1000 / 2)));
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const t = (durationMs / 1000) * (i / tickCount);
    return `<span class="tick"><i></i>${t.toFixed(1)}s</span>`;
  }).join("");

  const warnings = plan?.warnings ?? [];
  const f = plan?.finish ?? {};
  const meta = [
    `${output.width ?? 1920}×${output.height ?? 1080} @${fps}fps`,
    output.crf !== undefined ? `crf ${output.crf}` : "",
    plan?.grade && plan.grade !== "none" ? `调色 ${plan.grade}` : "",
    f.vignette ? `暗角 ${f.vignette}` : "",
    f.grain ? `颗粒 ${f.grain}` : "",
    f.bloom ? `泛光 ${f.bloom}` : "",
    plan?.loudness ? `响度 ${plan.loudness.target} LUFS` : "",
    timeline._beats ? `节拍吸附 ${timeline._beats.snapped ?? 0} 处` : "",
    plan ? `计划 v${plan.version}` : "",
  ].filter(Boolean);
  const xfades = (plan?.videoSegments ?? []).filter((s) => s.transition).length;

  return `<!-- 时间线预览：由 kit/edit/timeline-html.mjs 生成（只读） -->
<div class="tl-wrap">
<style>
  .tl-wrap{font-family:system-ui,"Segoe UI","Microsoft YaHei",sans-serif;background:#0e1420;color:#e8eefc;border:1px solid #24314a;border-radius:14px;padding:16px 18px}
  .tl-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:10px}
  .tl-title{font-weight:650;font-size:15px}
  .tl-meta{font-size:12px;color:#9fb0cc;text-align:right}
  .tl-grid{position:relative}
  .tl-ruler{display:flex;justify-content:space-between;font-size:11px;color:#8ba0c0;margin-left:132px;margin-bottom:6px}
  .tick{display:flex;flex-direction:column;align-items:center;gap:3px}
  .tick i{display:block;width:1px;height:6px;background:#33425e}
  .track{display:flex;align-items:center;gap:10px;border-top:1px dashed #1d2941;padding:6px 0}
  .track-head{width:122px;flex:0 0 122px;display:flex;align-items:center;gap:6px;font-size:11px;color:#9fb0cc}
  .track-kind{padding:1px 6px;border-radius:999px;font-size:10px;text-transform:uppercase;letter-spacing:.04em}
  .track-kind.video{background:#1c3a63;color:#cfe3ff}
  .track-kind.audio{background:#1c4634;color:#cdf3df}
  .track-kind.subtitle{background:#4a3a12;color:#ffedbd}
  .track-kind.title{background:#4a2318;color:#ffd9c4}
  .track-kind.draw{background:#2c3547;color:#dbe4f2}
  .lane{position:relative;flex:1 1 auto;background:linear-gradient(#131c2c,#101828);border-radius:8px;overflow:hidden}
  .clip{position:absolute;top:2px;bottom:2px;border-radius:6px;display:flex;flex-direction:column;justify-content:center;padding:0 8px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
  .clip-label{font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .clip-marks{font-size:10px;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .xband{position:absolute;right:0;top:0;bottom:0;background:repeating-linear-gradient(45deg,rgba(255,255,255,.34) 0 4px,rgba(255,255,255,.08) 4px 8px);color:#0e1420;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;letter-spacing:.02em}
  .tl-warn{margin-top:10px;font-size:12px;color:#ffd79a}
  .tl-foot{margin-top:8px;font-size:11px;color:#7f92b0}
</style>
  <div class="tl-head">
    <div class="tl-title">时间线预览（${allBlocks.length} 个剪辑 · ${(timeline.tracks ?? []).length} 条轨${xfades ? ` · ${xfades} 处转场` : ""}）</div>
    <div class="tl-meta">时长 ${(durationMs / 1000).toFixed(2)}s<br>${esc(meta.join(" ｜ "))}</div>
  </div>
  <div class="tl-ruler">${ticks}</div>
  <div class="tl-grid">
${rows.join("\n")}
  </div>
  ${warnings.length ? `<div class="tl-warn">⚠ ${warnings.map(esc).join("<br>⚠ ")}</div>` : ""}
  <div class="tl-foot">只读预览：改时间线请编辑 timeline.json 后重新 compile + render；斜纹带是转场重叠区间（两段画面同时在）。本视图不写文件、不触发渲染。</div>
</div>
`;
}

const isCli = process.argv[1] && resolve(process.argv[1]).endsWith("timeline-html.mjs");
if (isCli) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("用法: node kit/edit/timeline-html.mjs <timeline.json> [--plan plan.json] [--out timeline.html]");
    process.exit(2);
  }
  const flag = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : fallback;
  };
  const timeline = JSON.parse(readFileSync(resolve(file), "utf-8"));
  const planPath = flag("plan", "");
  const plan = planPath && existsSync(resolve(planPath)) ? JSON.parse(readFileSync(resolve(planPath), "utf-8")) : null;
  const html = renderTimelineHtml(timeline, plan, { width: Number(flag("width", 1100)) });
  const out = flag("out", "");
  if (out) {
    writeFileSync(resolve(out), html, "utf-8");
    console.log(`[timeline-html] 写出 ${resolve(out)}`);
  } else {
    process.stdout.write(html);
  }
}

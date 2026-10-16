#!/usr/bin/env node
/**
 * 轻时间线视图（复用 WeCode 的 Gen UI / HTML 能力，不做独立工作台界面）。
 *
 * 输入 timeline.json（+ 可选 plan.json），输出**自包含 HTML**：时间标尺 + 轨道行 + 剪辑块
 * + 字幕/增益/淡入淡出标记 + 计划告警。只读预览，不依赖任何外部资源（可直接在对话里渲染）。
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
};

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const sec = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

export function renderTimelineHtml(timeline, plan, options = {}) {
  const width = Number(options.width ?? 1100);
  const output = { ...(timeline.output ?? {}) };
  const fps = output.fps ?? 30;
  // 片长：优先用计划算出来的，否则用时间线里最右端
  const trackById = new Map((timeline.tracks ?? []).map((t) => [t.id, t]));
  const mainTrack = timeline.mainVideoTrack ?? "v1";
  const clips = (timeline.clips ?? []).map((c) => {
    const kind = (trackById.get(c.track)?.kind ?? "video") === "video" && c.track !== mainTrack ? "overlay" : trackById.get(c.track)?.kind ?? "video";
    return { ...c, kind };
  });
  const estimatedMs = clips.reduce((max, c) => Math.max(max, (sec(c.at) + (c.duration !== undefined ? sec(c.duration) : sec(c.out) - sec(c.in))) * 1000), 0);
  const durationMs = Math.max(plan?.durationMs ?? 0, estimatedMs, 1000);
  const pxPerSec = width / (durationMs / 1000);

  const rows = (timeline.tracks ?? []).map((track) => {
    const rowClips = clips.filter((c) => c.track === track.id);
    const blocks = rowClips
      .map((clip) => {
        const atSec = sec(clip.at);
        const durSec = clip.duration !== undefined ? sec(clip.duration) : Math.max(0.2, sec(clip.out) - sec(clip.in));
        const left = atSec * pxPerSec;
        const w = Math.max(46, durSec * pxPerSec);
        const palette = KIND_COLOR[clip.kind] ?? KIND_COLOR.video;
        const label = clip.kind === "subtitle" ? clip.text : `${clip.id ?? basename(String(clip.src ?? ""))}  ${durSec.toFixed(2)}s`;
        const sub = clip.kind === "subtitle" ? `${atSec.toFixed(2)}–${(atSec + durSec).toFixed(2)}s` : String(clip.src ?? "");
        const marks = [];
        if (clip.gain !== undefined) marks.push(`gain ${clip.gain}`);
        if (clip.mute === true) marks.push("mute");
        if (clip.fadeIn) marks.push(`in ${clip.fadeIn}s`);
        if (clip.fadeOut) marks.push(`out ${clip.fadeOut}s`);
        if (clip.loop) marks.push("loop");
        if (clip.fit) marks.push(`fit ${clip.fit}`);
        return `<div class="clip" style="left:${left.toFixed(1)}px;width:${w.toFixed(1)}px;background:${palette.bg};color:${palette.fg}" title="${esc(sub)}${marks.length ? " ｜ " + esc(marks.join(" ｜ ")) : ""}">
  <span class="clip-label">${esc(label)}</span>
  ${marks.length ? `<span class="clip-marks">${esc(marks.join(" · "))}</span>` : ""}
</div>`;
      })
      .join("\n");
    const laneHeight = track.kind === "subtitle" ? 34 : 44;
    return `<div class="track">
  <div class="track-head"><span class="track-kind ${track.kind}">${esc(track.kind)}</span><span class="track-id">${esc(track.id)}</span></div>
  <div class="lane" style="height:${laneHeight}px">${blocks}</div>
</div>`;
  });

  const tickCount = Math.min(24, Math.max(4, Math.round(durationMs / 1000 / 2)));
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const t = (durationMs / 1000) * (i / tickCount);
    return `<span class="tick"><i></i>${t.toFixed(1)}s</span>`;
  }).join("");

  const warnings = plan?.warnings ?? [];
  return `<!-- 时间线预览：由 kit/edit/timeline-html.mjs 生成（只读） -->
<div class="tl-wrap">
<style>
  .tl-wrap{font-family:system-ui,"Segoe UI","Microsoft YaHei",sans-serif;background:#0e1420;color:#e8eefc;border:1px solid #24314a;border-radius:14px;padding:16px 18px}
  .tl-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:10px}
  .tl-title{font-weight:650;font-size:15px}
  .tl-meta{font-size:12px;color:#9fb0cc}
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
  .lane{position:relative;flex:1 1 auto;background:linear-gradient(#131c2c,#101828);border-radius:8px;overflow:hidden}
  .clip{position:absolute;top:2px;bottom:2px;border-radius:6px;display:flex;flex-direction:column;justify-content:center;padding:0 8px;overflow:hidden;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
  .clip-label{font-size:11px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .clip-marks{font-size:10px;opacity:.8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .tl-warn{margin-top:10px;font-size:12px;color:#ffd79a}
  .tl-foot{margin-top:8px;font-size:11px;color:#7f92b0}
</style>
  <div class="tl-head">
    <div class="tl-title">时间线预览（${clips.length} 个剪辑 · ${(timeline.tracks ?? []).length} 条轨）</div>
    <div class="tl-meta">时长 ${(durationMs / 1000).toFixed(2)}s ｜ ${output.width ?? 1920}×${output.height ?? 1080} @${fps}fps${output.crf !== undefined ? ` ｜ crf ${output.crf}` : ""}${plan ? ` ｜ 计划 v${plan.version}` : ""}</div>
  </div>
  <div class="tl-ruler">${ticks}</div>
  <div class="tl-grid">
${rows.join("\n")}
  </div>
  ${warnings.length ? `<div class="tl-warn">⚠ ${warnings.map(esc).join("<br>⚠ ")}</div>` : ""}
  <div class="tl-foot">只读预览：改时间线请编辑 timeline.json 后重新 compile + render；本视图不写文件、不触发渲染。</div>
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

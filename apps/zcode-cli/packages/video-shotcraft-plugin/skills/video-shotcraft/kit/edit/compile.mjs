#!/usr/bin/env node
/**
 * 时间线编译：timeline.json → **版本化语义渲染计划**（只读、纯函数、可单测）。
 *
 * 为什么要有这一层（照 Seal 的最小剪辑模型）：把"怎么剪"（时间线）和"怎么渲"（ffmpeg 命令）
 * 解耦。计划是 JSON，能被人审、被 diff、被 agent 改；渲染器只认计划。这样：
 *   - 校验（素材是否存在、同轨是否重叠、in/out 是否越界）都发生在编译期，报错早、可读
 *   - 想换渲染后端（ffmpeg / Remotion / 云端）时，只换 render.mjs，计划不变
 *
 * 用法：
 *   node kit/edit/compile.mjs timeline.json                 # 打印计划 JSON
 *   node kit/edit/compile.mjs timeline.json --out plan.json # 落盘
 */
import { existsSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { probeMedia } from "./probe.mjs";

export const PLAN_VERSION = 1;

const DEFAULT_OUTPUT = { width: 1920, height: 1080, fps: 30, crf: 16, sampleRate: 48000, channels: 2 };
const SUPPORTED_FIT = new Set(["cover", "contain", "stretch"]);
const KNOWN_KINDS = new Set(["video", "audio", "subtitle", "title", "draw"]);
/** xfade 支持的转场名（ffmpeg 内置）；写别的会当场报错，不做静默回退 */
const XFADE_TRANSITIONS = new Set([
  "fade", "fadeblack", "fadewhite", "distance", "wipeleft", "wiperight", "wipeup", "wipedown",
  "slideleft", "slideright", "slideup", "slidedown", "smoothleft", "smoothright", "smoothup", "smoothdown",
  "circleopen", "circleclose", "circlecrop", "rectcrop", "vertopen", "vertclose", "horzopen", "horzclose",
  "dissolve", "pixelize", "radial", "hlslice", "hrslice", "vuslice", "vdslice", "squeezev", "squeezeh", "zoomin",
]);
/** 调色预设：乡野主题偏暖、抬阴影、略降饱和，出"黄昏胶片"味 */
const GRADE_PRESETS = {
  none: "",
  warmfilm: "colorbalance=rs=.07:rm=.03:bs=-.07:bm=-.03,eq=contrast=1.06:saturation=1.1:brightness=0.012,curves=preset=medium_contrast",
  golden: "colorbalance=rs=.1:rm=.05:bs=-.1:bm=-.04,eq=contrast=1.05:saturation=1.16:gamma=1.03",
  bleach: "eq=contrast=1.18:saturation=0.62:brightness=0.02",
  cool: "colorbalance=bs=.07:bm=.03:rs=-.05,eq=contrast=1.08:saturation=0.95",
  muted: "eq=contrast=1.03:saturation=0.86:brightness=0.01,curves=preset=vintage",
};

const sec = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** 偶数化：h264 的 crop/scale 要偶数边长，奇数会直接报错 */
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/**
 * 放大镜参数规整：crop 落到源片像素网格内、边长取偶。
 * w/h 缺省取源宽的 1/3（16:9 下比例自然），越界则整块平移回画面内。
 */
function normalizeZoom(raw, source) {
  const w = even(Number(raw?.w ?? source.width / 3));
  const h = even(Number(raw?.h ?? (w * source.height) / source.width));
  const x = Math.max(0, Math.min(Math.round(Number(raw?.x ?? (source.width - w) / 2)), source.width - w));
  const y = Math.max(0, Math.min(Math.round(Number(raw?.y ?? (source.height - h) / 2)), source.height - h));
  return {
    atMs: Math.round(sec(raw?.at, 0) * 1000),
    durationMs: Math.round(sec(raw?.duration, 2) * 1000),
    w: Math.min(w, source.width),
    h: Math.min(h, source.height),
    x,
    y,
    outW: raw?.outW === undefined ? null : even(Number(raw.outW)),
    atX: raw?.atX ?? null,
    atY: raw?.atY ?? null,
    border: raw?.border ?? null,
  };
}

/**
 * @param timeline 时间线对象（见 timeline.schema.json）
 * @param options.baseDir 相对素材路径的基准目录（默认 timeline 所在目录）
 * @returns { plan, errors, warnings }
 */
export function compileTimeline(timeline, options = {}) {
  const errors = [];
  const warnings = [];
  const baseDir = options.baseDir ?? process.cwd();
  const output = { ...DEFAULT_OUTPUT, ...(timeline?.output ?? {}) };
  const gradeName = timeline?.grade ?? "none";
  if (!(gradeName in GRADE_PRESETS)) {
    errors.push(`未知调色预设：${gradeName}（可选：${Object.keys(GRADE_PRESETS).join(" / ")}）`);
  }

  const tracks = new Map();
  for (const track of timeline?.tracks ?? []) {
    if (!track?.id) {
      errors.push("track 缺少 id");
      continue;
    }
    if (!KNOWN_KINDS.has(track.kind)) errors.push(`track ${track.id} 的 kind 非法：${track.kind}（video/audio/subtitle）`);
    tracks.set(track.id, track);
  }
  if (tracks.size === 0) errors.push("时间线没有任何 track");

  const probeCache = new Map();
  const probed = (absPath) => {
    if (!probeCache.has(absPath)) probeCache.set(absPath, probeMedia(absPath));
    return probeCache.get(absPath);
  };

  const videoSegments = [];
  const overlays = [];
  // 主轨游标：clip 省略 at 时，顺序接在前一段之后（顺序剪辑是常态，不用手算时间点）
  let mainCursorMs = 0;
  const audioClips = [];
  const subtitles = [];
  const titles = [];
  const draws = [];

  for (const raw of timeline?.clips ?? []) {
    const clipId = raw?.id ?? "(未命名)";
    const track = tracks.get(raw?.track);
    if (!track) {
      errors.push(`clip ${clipId} 指向不存在的 track：${raw?.track}`);
      continue;
    }
    const wantsMainTrack = track.kind === "video" && track.id === (timeline.mainVideoTrack ?? "v1");
    const atMs = raw.at === undefined && wantsMainTrack ? mainCursorMs : Math.round(sec(raw.at, 0) * 1000);

    if (track.kind === "title") {
      // 标题/标注卡：烧在画面上（ffmpeg drawtext），用于章节卡、标注、来源行
      const text = String(raw.text ?? "").trim();
      if (!text) {
        errors.push(`标题 clip ${clipId} 没有 text`);
        continue;
      }
      const durationMs = Math.round(sec(raw.duration, 2) * 1000);
      titles.push({
        clipId, text, atMs, durationMs,
        size: raw.size ?? 64,
        x: raw.x ?? null, y: raw.y ?? null,
        color: raw.color ?? "#f2f6fb",
        box: raw.box === true,
        border: raw.border ?? 0,
        mono: raw.mono === true,
        // 入场动画：slideUp/slideDown/slideLeft/rise/fade + 逐行错峰
        anim: raw.anim ?? null,
        stagger: raw.stagger === undefined ? 0 : Number(raw.stagger),
        tracking: raw.tracking ?? null,
      });
      continue;
    }
    if (track.kind === "draw") {
      // 图形层：细线/色块（章节分隔线、进度条、HUD 条），可随 t 生长
      const durationMs = Math.round(sec(raw.duration, 1) * 1000);
      if (durationMs <= 0) {
        errors.push(`图形 clip ${clipId} 的 duration 必须 > 0`);
        continue;
      }
      draws.push({
        clipId,
        shape: raw.shape ?? "line",
        atMs,
        durationMs,
        x: raw.x ?? 0,
        y: raw.y ?? null,
        w: raw.w ?? null,
        h: raw.h ?? null,
        thickness: raw.thickness ?? raw.h ?? 4,
        color: raw.color ?? "#e8d9b8",
        opacity: raw.opacity ?? 0.9,
        grow: raw.grow === true,
        fade: raw.fade === true,
      });
      continue;
    }
    if (track.kind === "subtitle") {
      const text = String(raw.text ?? "").trim();
      if (!text) {
        errors.push(`字幕 clip ${clipId} 没有 text`);
        continue;
      }
      const durationMs = Math.round(sec(raw.duration, 2) * 1000);
      if (durationMs <= 0) errors.push(`字幕 clip ${clipId} 的 duration 必须 > 0`);
      subtitles.push({ clipId, text, atMs, durationMs, size: raw.size ?? null });
      continue;
    }

    const srcRaw = raw?.src;
    if (!srcRaw) {
      errors.push(`clip ${clipId} 缺少 src`);
      continue;
    }
    const absPath = resolve(baseDir, srcRaw);
    if (!existsSync(absPath)) {
      errors.push(`clip ${clipId} 的素材不存在：${srcRaw}（相对 ${baseDir}）`);
      continue;
    }
    const info = probed(absPath);
    if (!info.ok) {
      errors.push(`clip ${clipId} 的素材不可解析：${srcRaw}`);
      continue;
    }

    const sourceMs = track.kind === "audio" && !info.video && info.audio ? info.durationMs : info.durationMs;
    const inMs = Math.round(sec(raw.in, 0) * 1000);
    let outMs = raw.out === undefined ? sourceMs : Math.round(sec(raw.out, sourceMs / 1000) * 1000);
    if (inMs >= sourceMs) {
      errors.push(`clip ${clipId} 的 in=${inMs / 1000}s 超出素材时长 ${(sourceMs / 1000).toFixed(3)}s`);
      continue;
    }
    if (outMs > sourceMs) {
      warnings.push(`clip ${clipId} 的 out 越界，已收窄到素材末尾 ${(sourceMs / 1000).toFixed(3)}s`);
      outMs = sourceMs;
    }
    if (outMs <= inMs) {
      errors.push(`clip ${clipId} 的 out 必须大于 in`);
      continue;
    }
    const explicitDurationMs = raw.duration === undefined ? null : Math.round(sec(raw.duration, 0) * 1000);
    const durMs = explicitDurationMs ?? outMs - inMs;

    if (track.kind === "video") {
      if (!info.video) {
        errors.push(`clip ${clipId} 放在视频轨上，但素材没有视频流：${srcRaw}`);
        continue;
      }
      const fit = raw.fit ?? "cover";
      const speed = Number(raw.speed ?? 1);
      if (!Number.isFinite(speed) || speed <= 0) errors.push(`clip ${clipId} 的 speed 非法：${raw.speed}`);
      if (!SUPPORTED_FIT.has(fit)) errors.push(`clip ${clipId} 的 fit 非法：${fit}`);
      // 转场：本段**入场**时的 xfade（与前一段重叠）
      let transition = null;
      if (raw.transition) {
        const type = String(raw.transition.type ?? "fade");
        if (!XFADE_TRANSITIONS.has(type)) {
          errors.push(`clip ${clipId} 的转场类型不支持：${type}`);
        } else {
          transition = { type, durationMs: Math.round(sec(raw.transition.duration, 0.5) * 1000) };
          if (transition.durationMs <= 0) errors.push(`clip ${clipId} 的转场时长必须 > 0`);
        }
      }
      const usedSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
      const entry = {
        clipId,
        src: srcRaw,
        absPath,
        track: track.id,
        inMs,
        outMs,
        atMs,
        // 变速后画面上占的时长 = 源时长 / speed
        durMs: explicitDurationMs ?? Math.round((outMs - inMs) / usedSpeed),
        speed: usedSpeed,
        zoom: raw.zoom ? normalizeZoom(raw.zoom, info.video) : null,
        transition,
        explicitAtMs: raw.at === undefined ? null : Math.round(sec(raw.at, 0) * 1000),
        fit,
        source: { width: info.video.width, height: info.video.height, fps: info.video.fps, durationMs: info.durationMs },
      };
      // 放大镜窗口必须落在这一段**在屏幕上的**时长里，否则观众看不到
      if (entry.zoom && entry.zoom.atMs + entry.zoom.durationMs > entry.durMs + 100) {
        warnings.push(
          `clip ${clipId} 的放大镜窗口（${entry.zoom.atMs}-${entry.zoom.atMs + entry.zoom.durationMs}ms）超出该段屏幕时长 ${entry.durMs}ms，超出部分不可见`,
        );
      }
      if (wantsMainTrack) {
        videoSegments.push(entry);
        mainCursorMs = entry.atMs + entry.durMs;
      } else {
        overlays.push({
          ...entry,
          x: raw.x ?? null,
          y: raw.y ?? null,
          width: raw.width ?? null,
          // 给了 height 就按"精确框 + cover 裁切"放（分屏网格要方正的格子）
          height: raw.height ?? null,
          // opacity < 1：半透明叠影（双重曝光就是两段各半透明压在一起）
          opacity: raw.opacity ?? 1,
        });
      }
      // 视频自带的音轨：默认保留（mute: true 则不混入）；变速段的原声在渲染期用 atempo 跟着变速
      if (info.audio && raw.mute !== true) {
        audioClips.push({
          clipId: `${clipId}:src-audio`,
          src: srcRaw,
          absPath,
          inMs,
          outMs,
          atMs,
          durMs,
          speed: usedSpeed,
          gain: raw.gain ?? 1,
          fadeInMs: Math.round(sec(raw.fadeIn, 0) * 1000),
          fadeOutMs: Math.round(sec(raw.fadeOut, 0) * 1000),
          loop: false,
          from: `${clipId} 自带音轨`,
        });
      }
      continue;
    }

    // audio 轨
    if (!info.audio) {
      errors.push(`clip ${clipId} 放在音频轨上，但素材没有音轨：${srcRaw}`);
      continue;
    }
    audioClips.push({
      clipId,
      src: srcRaw,
      absPath,
      inMs,
      outMs,
      atMs,
      durMs,
      gain: raw.gain ?? 1,
      fadeInMs: Math.round(sec(raw.fadeIn, 0) * 1000),
      fadeOutMs: Math.round(sec(raw.fadeOut, 0) * 1000),
      loop: raw.loop === true,
      from: "音频轨",
    });
  }

  // 主轨：同轨不能重叠；未写 at 的按顺序接在前一个之后
  videoSegments.sort((a, b) => a.atMs - b.atMs);
  for (let i = 0; i < videoSegments.length; i += 1) {
    const prev = videoSegments[i - 1];
    const cur = videoSegments[i];
    if (prev && cur.atMs < prev.atMs + prev.durMs) {
      errors.push(
        `主轨重叠：${prev.clipId} 占 ${prev.atMs}-${prev.atMs + prev.durMs}ms，${cur.clipId} 从 ${cur.atMs}ms 开始（同轨不允许重叠，改用叠加轨）`,
      );
    }
  }

  // 转场（xfade）会让相邻两段重叠：落点必须重算，否则后面的字幕/标题卡会整体错位。
  // 一旦用了转场，主轨就按顺序装配（显式 at 会被重算覆盖，差异会告警）。
  if (videoSegments.some((s) => s.transition)) {
    for (let i = 0; i < videoSegments.length; i += 1) {
      const seg = videoSegments[i];
      if (i === 0) continue;
      const prev = videoSegments[i - 1];
      const x = seg.transition ? seg.transition.durationMs : 0;
      if (x >= seg.durMs || x >= prev.durMs) {
        errors.push(`clip ${seg.clipId} 的转场 ${x}ms 不小于相邻片段时长（前 ${prev.durMs}ms / 本 ${seg.durMs}ms）`);
      }
      const cursor = prev.atMs + prev.durMs - x;
      if (seg.explicitAtMs !== null && Math.abs(seg.explicitAtMs - cursor) > 1) {
        warnings.push(`clip ${seg.clipId} 的 at=${seg.explicitAtMs}ms 被转场时间轴重算为 ${cursor}ms`);
      }
      seg.atMs = cursor;
    }
  }

  const videoEndMs = videoSegments.length
    ? Math.max(...videoSegments.map((s) => s.atMs + s.durMs))
    : 0;
  const overlayEndMs = overlays.length ? Math.max(...overlays.map((o) => o.atMs + o.durMs)) : 0;
  const audioEndMs = audioClips.length ? Math.max(...audioClips.map((a) => a.atMs + a.durMs)) : 0;
  const subtitleEndMs = subtitles.length ? Math.max(...subtitles.map((s) => s.atMs + s.durationMs)) : 0;
  const titleEndMs = titles.length ? Math.max(...titles.map((t) => t.atMs + t.durationMs)) : 0;
  const drawEndMs = draws.length ? Math.max(...draws.map((d) => d.atMs + d.durationMs)) : 0;
  // 片长由**画面**决定（视频轨/叠加/字幕），音频不算——铺底 BGM 往往是整首歌，
  // 让它决定片长会把成片拉到几分钟。超出片长的音频由渲染期 `-t` 裁掉。
  const explicitDurationMs = timeline.duration === undefined ? 0 : Math.round(sec(timeline.duration, 0) * 1000);
  const durationMs = Math.max(videoEndMs, overlayEndMs, subtitleEndMs, titleEndMs, drawEndMs, explicitDurationMs);
  if (videoEndMs === 0 && audioEndMs > 0) {
    warnings.push("没有视频片段，片长按音频算（纯音频时间线）");
  } else if (audioEndMs > 0 && durationMs > videoEndMs + 200) {
    warnings.push(`片长（${(durationMs / 1000).toFixed(3)}s）比视频轨（${(videoEndMs / 1000).toFixed(3)}s）长：末尾没有画面，请补视频或设 timeline.duration`);
  } else if (audioEndMs > durationMs) {
    warnings.push(`音频总长 ${(audioEndMs / 1000).toFixed(3)}s 超出片长 ${(durationMs / 1000).toFixed(3)}s，超出部分会被裁掉`);
  }

  if (durationMs === 0) errors.push("时间线算出来时长为 0：至少要有 1 个主轨视频片段或设 timeline.duration");
  const effectiveDurationMs = durationMs === 0 && audioEndMs > 0 ? audioEndMs : durationMs;
  for (const track of tracks.values()) {
    const used = (timeline.clips ?? []).some((c) => c?.track === track.id);
    if (!used) warnings.push(`track ${track.id} 没有任何 clip`);
  }

  const plan = {
    version: PLAN_VERSION,
    compiledAt: new Date().toISOString(),
    output,
    durationMs: effectiveDurationMs,
    mainVideoTrack: timeline.mainVideoTrack ?? "v1",
    // 画面淡入/淡出：片尾卡要压在黑底上才读得清，淡出必须发生在文字层**之前**
    fade: {
      inMs: Math.round(sec(timeline.fadeIn, 0) * 1000),
      outAtMs: timeline.fadeOut === undefined ? 0 : Math.round(sec(timeline.fadeOut?.at, 0) * 1000),
      outDurMs: timeline.fadeOut === undefined ? 0 : Math.round(sec(timeline.fadeOut?.duration, 0) * 1000),
    },
    // 调色 + 画面包装（暗角/颗粒/泛光）：整片统一，不逐段做，避免段间跳色
    grade: gradeName,
    gradeFilter: GRADE_PRESETS[gradeName] ?? "",
    finish: {
      vignette: timeline.finish?.vignette ?? 0,
      grain: timeline.finish?.grain ?? 0,
      bloom: timeline.finish?.bloom ?? 0,
    },
    videoSegments: videoSegments.map(({ source, explicitAtMs, ...rest }) => ({ ...rest, sourceSummary: `${source.width}x${source.height}@${source.fps}` })),
    overlays,
    audio: audioClips,
    subtitles,
    titles,
    draws,
    warnings,
  };
  return { plan, errors, warnings };
}

const isCli = process.argv[1] && resolve(process.argv[1]).endsWith("compile.mjs");
if (isCli) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--"));
  if (!file) {
    console.error("用法: node kit/edit/compile.mjs <timeline.json> [--out plan.json]");
    process.exit(2);
  }
  const path = resolve(file);
  if (!existsSync(path)) {
    console.error(`找不到时间线：${path}`);
    process.exit(2);
  }
  const { readFileSync } = await import("node:fs");
  const timeline = JSON.parse(readFileSync(path, "utf-8"));
  const { plan, errors, warnings } = compileTimeline(timeline, { baseDir: dirname(path) });
  for (const w of warnings) console.warn(`⚠ ${w}`);
  for (const e of errors) console.error(`✗ ${e}`);
  const idx = args.indexOf("--out");
  const text = `${JSON.stringify(plan, null, 2)}\n`;
  if (idx >= 0 && args[idx + 1]) writeFileSync(resolve(args[idx + 1]), text, "utf-8");
  if (errors.length) {
    console.error(`[compile] 失败：${errors.length} 个错误`);
    process.exit(1);
  }
  console.log(`[compile] 计划就绪：时长 ${(plan.durationMs / 1000).toFixed(3)}s｜主轨 ${plan.videoSegments.length} 段｜叠加 ${plan.overlays.length}｜音频 ${plan.audio.length}｜字幕 ${plan.subtitles.length}`);
  process.stdout.write(text);
}

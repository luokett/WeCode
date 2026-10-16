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
import { GRADE_PRESETS, XFADE_TRANSITIONS } from "./presets.mjs";

export const PLAN_VERSION = 1;

const DEFAULT_OUTPUT = { width: 1920, height: 1080, fps: 30, crf: 16, sampleRate: 48000, channels: 2 };
const SUPPORTED_FIT = new Set(["cover", "contain", "stretch"]);
const KNOWN_KINDS = new Set(["video", "audio", "subtitle", "title", "draw"]);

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

    // 图片素材：没有自身时长，长度必须由片段给（duration），in/out 无意义
    const isImage = info.image === true;
    if (isImage && track.kind !== "video") {
      errors.push(`clip ${clipId} 是图片，只能放在视频轨上`);
      continue;
    }
    const imageDurMs = isImage ? Math.round(sec(raw.duration, 0) * 1000) : 0;
    if (isImage && imageDurMs <= 0) {
      errors.push(`clip ${clipId} 是图片素材，必须给 duration（秒）`);
      continue;
    }
    const sourceMs = isImage ? imageDurMs : info.durationMs;
    const inMs = isImage ? 0 : Math.round(sec(raw.in, 0) * 1000);
    let outMs = isImage ? imageDurMs : raw.out === undefined ? sourceMs : Math.round(sec(raw.out, sourceMs / 1000) * 1000);
    if (!isImage && inMs >= sourceMs) {
      errors.push(`clip ${clipId} 的 in=${inMs / 1000}s 超出素材时长 ${(sourceMs / 1000).toFixed(3)}s`);
      continue;
    }
    if (!isImage && outMs > sourceMs) {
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
      // 每段调色覆盖（整片调色是 timeline.grade，这里给单段例外，比如回忆段单独走冷调）
      const clipGrade = raw.grade ?? null;
      if (clipGrade !== null && !(clipGrade in GRADE_PRESETS)) {
        errors.push(`clip ${clipId} 的 grade 非法：${clipGrade}（可选：${Object.keys(GRADE_PRESETS).join(" / ")}）`);
      }
      // 定格：在第 freezeAt 秒处把画面停住 freezeDuration 秒（强调某个瞬间）
      const freezeAtMs = raw.freeze?.at === undefined ? null : Math.round(sec(raw.freeze.at, 0) * 1000);
      const freezeDurMs = raw.freeze === undefined ? 0 : Math.round(sec(raw.freeze.duration, 0) * 1000);
      if (raw.freeze && (freezeAtMs === null || freezeDurMs <= 0)) {
        errors.push(`clip ${clipId} 的 freeze 需要 at（段内秒）与 duration（秒）`);
      }
      if (freezeAtMs !== null && freezeAtMs >= durMs) {
        errors.push(`clip ${clipId} 的 freeze.at=${freezeAtMs}ms 超出该段时长 ${durMs}ms`);
      }
      if (raw.reverse === true && durMs > 12000) {
        warnings.push(`clip ${clipId} 倒放且超过 12s，内存占用高（reverse 要缓存整段帧）`);
      }
      const entry = {
        clipId,
        src: srcRaw,
        absPath,
        track: track.id,
        inMs,
        outMs,
        atMs,
        // 变速后画面上占的时长 = 源时长 / speed（定格额外占 freezeDur）
        durMs: (explicitDurationMs ?? Math.round((outMs - inMs) / usedSpeed)) + (freezeAtMs !== null ? freezeDurMs : 0),
        speed: usedSpeed,
        image: isImage,
        kenburns: isImage ? (raw.kenburns ?? null) : null,
        crop: raw.crop ?? null,
        reverse: raw.reverse === true,
        freezeAtMs,
        freezeDurMs,
        grade: clipGrade,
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
          duck: raw.duck === true,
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
      duck: raw.duck === true,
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

  // 排版 lint：文字撞车 / 字幕读不完 / 叠加压字 / 图形越界
  lintLayout({ titles, subtitles, draws, overlays }, output, warnings);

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
    // 交付响度：true 走 -14 LUFS 默认，也可给 { target, truePeak }
    loudness: timeline.loudness === true ? { target: -14, truePeak: -1.5 } : (timeline.loudness ?? null),
    // 人声闪避参数（默认值在 render.mjs，实测压 8.1dB）
    ducking: timeline.ducking ?? null,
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

/**
 * 编译期 lint：把"只有看到画面才会发现"的三类排版事故脚本化。
 * 这些都是实测踩过的坑（乡野片里章节卡和字幕同屏撞在一起、叠影把字洗掉），
 * 编译期能算出来的就别留给眼睛。
 */
function lintLayout({ titles, subtitles, draws, overlays }, output, warnings) {
  const { width, height } = output;
  const lineH = (size) => Math.round(size * 1.3);
  const subSize = Math.round(height * 0.05);
  const subMarginV = Math.round(height * 0.06);

  // 统一成"文字块"：时间窗 + 垂直区间
  const blocks = [
    ...titles.map((t) => {
      const lines = String(t.text).split("\n").length;
      const lh = lineH(t.size);
      const top = t.y === null || t.y === undefined ? Math.round((height - lines * lh) / 2) : Math.round(t.y);
      return { id: t.clipId, atMs: t.atMs, endMs: t.atMs + t.durationMs, top, bottom: top + lines * lh, kind: "字卡" };
    }),
    ...subtitles.map((s) => {
      const lines = String(s.text).split("\n").length;
      const lh = lineH(s.size ?? subSize);
      const top = height - subMarginV - lines * lh;
      return { id: s.clipId, atMs: s.atMs, endMs: s.atMs + s.durationMs, top, bottom: height - subMarginV, kind: "字幕" };
    }),
  ];

  // ① 文字层互相撞：时间重叠 + 垂直区间相交
  for (let i = 0; i < blocks.length; i += 1) {
    for (let j = i + 1; j < blocks.length; j += 1) {
      const a = blocks[i];
      const b = blocks[j];
      const timeOverlap = a.atMs < b.endMs && b.atMs < a.endMs;
      const bandOverlap = a.top < b.bottom && b.top < a.bottom;
      if (timeOverlap && bandOverlap) {
        warnings.push(
          `文字撞车：${a.kind} ${a.id}（${a.atMs}-${a.endMs}ms, y ${a.top}-${a.bottom}）与 ${b.kind} ${b.id}（${b.atMs}-${b.endMs}ms, y ${b.top}-${b.bottom}）同屏同区，会互相压字`,
        );
      }
    }
  }

  // ② 字幕阅读速度：中文舒适区约 4–6 字/秒，超过 8 字/秒基本读不完
  for (const s of subtitles) {
    const chars = String(s.text).replace(/\s/g, "").length;
    const cps = chars / Math.max(0.1, s.durationMs / 1000);
    if (cps > 8) warnings.push(`字幕 ${s.clipId} 太快：${chars} 字 / ${(s.durationMs / 1000).toFixed(2)}s = ${cps.toFixed(1)} 字每秒（建议 ≤8，或加时长/拆行）`);
    if (s.durationMs < 800) warnings.push(`字幕 ${s.clipId} 只有 ${s.durationMs}ms，太短来不及读`);
  }

  // ③ 叠加层（分屏格/画中画）压住文字：不透明叠加才有问题，整幅半透明叠影是故意的
  for (const ov of overlays) {
    const alpha = Number(ov.opacity ?? 1);
    if (alpha < 0.7) continue;
    const w = ov.width ?? Math.round(width / 4);
    const h = ov.height ?? Math.round((w * (ov.source?.height ?? 9)) / (ov.source?.width ?? 16));
    const x = ov.x ?? width - w - 48;
    const y = ov.y ?? height - h - 48;
    for (const b of blocks) {
      const timeOverlap = ov.atMs < b.endMs && b.atMs < ov.atMs + ov.durMs;
      const rectOverlap = x < width && y < b.bottom && b.top < y + h && x + w > 0;
      if (timeOverlap && rectOverlap) {
        warnings.push(`叠加层 ${ov.clipId}（x${x} y${y} ${w}×${h}）在 ${ov.atMs}-${ov.atMs + ov.durMs}ms 压住${b.kind} ${b.id} 的文字带（y ${b.top}-${b.bottom}）`);
      }
    }
  }

  // ④ 图形层越界（细线/色块画到画面外就白写了）
  for (const d of draws) {
    const x = d.x ?? 0;
    const w = d.w ?? Math.round(width * 0.28);
    if (x < 0 || x + w > width) warnings.push(`图形 ${d.clipId} 横向越界：x=${x} w=${w}（画布宽 ${width}）`);
    if ((d.y ?? 0) < 0 || (d.y ?? 0) > height) warnings.push(`图形 ${d.clipId} 的 y=${d.y} 在画布外（高 ${height}）`);
  }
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

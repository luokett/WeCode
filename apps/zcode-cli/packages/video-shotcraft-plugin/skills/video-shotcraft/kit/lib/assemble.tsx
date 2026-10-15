import type { FC } from "react";
import { AbsoluteFill, Audio, Sequence, staticFile } from "remotion";
import { SHOTS } from "../generated/registry.gen";

/**
 * 声明式装配：一份 film.json → 一支片。
 *
 * 关键点：段落里写的是**注册表里的组件 id**（kit/registry.json），不是新写的代码——
 * 这样"用哪支镜头"变成可检索、可复用、可替换的装配动作，而不是每次现场重写。
 */
export type FilmSegment = {
  /** 注册表 id，如 `camera/crash-zoom-punch/CrashZoomReal` */
  shot: string;
  /** 覆盖组件自带的时长（帧）；不写就用组件导出的 _DURATION */
  durationInFrames?: number;
  /** 该段底部字幕（可选） */
  caption?: string;
  /** 传给组件的内容参数（组件支持什么就传什么，见 registry.json 的 summary/cardFile） */
  props?: Record<string, unknown>;
};

export type FilmSpec = {
  fps?: number;
  width?: number;
  height?: number;
  /** 背景色（组件没铺满时的兜底） */
  background?: string;
  segments: FilmSegment[];
  /** 音轨，src 相对 public/（如 "audio/sfx/whoosh-big.mp3"） */
  audio?: { src: string; volume?: number; from?: number }[];
};

export const DEFAULT_FPS = 30;

export const segmentDuration = (segment: FilmSegment): number =>
  segment.durationInFrames ?? SHOTS[segment.shot]?.durationInFrames ?? 90;

export const filmDuration = (film: FilmSpec): number =>
  film.segments.reduce((total, segment) => total + segmentDuration(segment), 0);

export const filmFps = (film: FilmSpec): number => film.fps ?? DEFAULT_FPS;

/** 装配好的成片：段落按顺序首尾相接，字幕与音轨可选。 */
export const Film: FC<{ film: FilmSpec }> = ({ film }) => {
  let cursor = 0;
  return (
    <AbsoluteFill style={{ background: film.background ?? "#070a10" }}>
      {film.segments.map((segment, index) => {
        const entry = SHOTS[segment.shot];
        const duration = segmentDuration(segment);
        const from = cursor;
        cursor += duration;
        const Shot: FC<Record<string, unknown>> | undefined = entry?.Component;
        return (
          <Sequence key={`${segment.shot}-${index}`} from={from} durationInFrames={duration}>
            {Shot ? (
              <Shot {...(segment.props ?? {})} />
            ) : (
              <AbsoluteFill
                style={{
                  alignItems: "center",
                  justifyContent: "center",
                  color: "#ff5a5a",
                  fontSize: 42,
                  fontFamily: "Consolas, monospace",
                }}
              >
                {`缺少组件：${segment.shot}（查 kit/registry.json）`}
              </AbsoluteFill>
            )}
            {segment.caption ? (
              <AbsoluteFill
                style={{
                  alignItems: "center",
                  justifyContent: "flex-end",
                  paddingBottom: 96,
                  pointerEvents: "none",
                }}
              >
                <div
                  style={{
                    color: "#f4f1e8",
                    fontSize: 62,
                    fontFamily: '"Microsoft YaHei", "Segoe UI", sans-serif',
                    textShadow: "0 2px 18px rgba(0,0,0,.65)",
                  }}
                >
                  {segment.caption}
                </div>
              </AbsoluteFill>
            ) : null}
          </Sequence>
        );
      })}
      {film.audio?.map((track, index) => (
        <Sequence key={`audio-${index}`} from={track.from ?? 0}>
          <Audio src={staticFile(track.src)} volume={track.volume ?? 1} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};

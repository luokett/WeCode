import type { FC } from "react";
import { Composition } from "remotion";
import { Film, filmDuration, filmFps, segmentDuration, type FilmSpec } from "./assemble";
import { SHOTS } from "../generated/registry.gen";
import { EXAMPLES } from "../examples/index";

/** 组成分片 id 用的安全名（注册表 id 里有 `/`，不能直接当 Composition id）。
 *  注意：Remotion 的 Composition id 只允许 a-z A-Z 0-9 CJK 和 `-`，**下划线也非法**。 */
export const shotCompositionId = (shotId: string): string => `shot-${shotId.replace(/[^A-Za-z0-9]+/g, "-")}`;

const EMPTY_FILM: FilmSpec = { segments: [] };

/** 成片的 props **就是** film.json 本身（不套一层 { film }），这样 `--props=film.json` 最自然。 */
const FilmFromProps: FC<Partial<FilmSpec>> = (props) => <Film film={{ ...EMPTY_FILM, ...props, segments: props.segments ?? [] }} />;

/**
 * 注册两类 Composition：
 *   Film            成片（props 即 film.json）
 *   shot-<id>       每个镜头组件单独一条，便于预览与冒烟渲染
 */
export const FilmRoot: FC = () => (
  <>
    <Composition
      id="Film"
      component={FilmFromProps}
      durationInFrames={900}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={EMPTY_FILM}
      calculateMetadata={({ props }) => {
        const spec = { ...EMPTY_FILM, ...(props as Partial<FilmSpec>), segments: (props as Partial<FilmSpec>)?.segments ?? [] };
        return {
          durationInFrames: Math.max(1, filmDuration(spec)),
          fps: filmFps(spec),
          width: spec.width ?? 1920,
          height: spec.height ?? 1080,
        };
      }}
    />
    {EXAMPLES.map((example) => (
      <Composition
        key={example.id}
        id={`example-${example.id}`}
        component={example.Component}
        durationInFrames={example.durationInFrames}
        fps={30}
        width={1920}
        height={1080}
      />
    ))}
    {Object.entries(SHOTS).map(([id, entry]) => (
      <Composition
        key={id}
        id={shotCompositionId(id)}
        component={entry.Component}
        durationInFrames={entry.durationInFrames}
        fps={30}
        width={1920}
        height={1080}
      />
    ))}
  </>
);

void segmentDuration;

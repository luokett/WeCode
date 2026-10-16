import type { FC } from "react";
import { Composition } from "remotion";
import { PlaneWindow, PlaneWindowFull, PLANE_WINDOW_DURATION } from "./PlaneWindow";

/**
 * 本片自己的 Root（不去改共享的 kit/lib/FilmRoot.tsx：多人/多 agent 并行时容易互相踩）。
 * 渲染：
 *   npx remotion render <project>/src/index.ts plane-window-full out/plane-window.mp4
 */
export const PlaneWindowRoot: FC = () => (
  <>
    <Composition
      id="plane-window"
      component={PlaneWindow}
      durationInFrames={PLANE_WINDOW_DURATION}
      fps={30}
      width={1920}
      height={1080}
    />
    <Composition
      id="plane-window-full"
      component={PlaneWindowFull}
      durationInFrames={PLANE_WINDOW_DURATION}
      fps={30}
      width={1920}
      height={1080}
    />
  </>
);

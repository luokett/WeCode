import type { FC } from "react";
import { Composition } from "remotion";
import { PlaneWindow, PlaneWindowFull, PLANE_WINDOW_DURATION } from "./PlaneWindow";
import { PlaneWindowV5, PLANE_WINDOW_V5_DURATION } from "./PlaneWindowV5";

/** 本片自己的 Root（不动共享 FilmRoot：多 agent 并行时避免互相踩）。 */
export const PlaneWindowRoot: FC = () => (
  <>
    <Composition id="plane-window" component={PlaneWindow} durationInFrames={PLANE_WINDOW_DURATION} fps={30} width={1920} height={1080} />
    <Composition id="plane-window-full" component={PlaneWindowFull} durationInFrames={PLANE_WINDOW_DURATION} fps={30} width={1920} height={1080} />
    <Composition id="plane-window-v5" component={PlaneWindowV5} durationInFrames={PLANE_WINDOW_V5_DURATION} fps={30} width={1920} height={1080} />
  </>
);

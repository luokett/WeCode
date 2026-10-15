import type { FC } from "react";
import { AbsoluteFill, Composition } from "remotion";
import { COLORS, FONT } from "./theme";

/**
 * 脚手架骨架：每支片一个 Composition；批量渲染用 --props 传数据。
 * 把 Placeholder 换成你的分镜组件，durationInFrames 按实际时长改。
 */
const Placeholder: FC<{ title?: string }> = ({ title = "把这里换成你的分镜" }) => (
  <AbsoluteFill
    style={{
      background: COLORS.bg,
      color: COLORS.ink,
      fontFamily: FONT.sans,
      alignItems: "center",
      justifyContent: "center",
      fontSize: 64,
    }}
  >
    {title}
  </AbsoluteFill>
);

export const RemotionRoot: FC = () => (
  <>
    <Composition
      id="Main"
      component={Placeholder}
      durationInFrames={900}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={{ title: "把这里换成你的分镜" }}
    />
  </>
);

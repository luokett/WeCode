/**
 * 剪辑内核的共享常量表：转场白名单 + 调色预设。
 * 编译期（compile.mjs）用它校验与解析，渲染期（render.mjs）用它出滤镜串——
 * 一处定义两处用，避免"改了预设但只生效一半"。
 */

/** xfade 支持的转场名（ffmpeg 内置）；写别的会当场报错，不做静默回退 */
export const XFADE_TRANSITIONS = new Set([
  "fade", "fadeblack", "fadewhite", "distance", "wipeleft", "wiperight", "wipeup", "wipedown",
  "slideleft", "slideright", "slideup", "slidedown", "smoothleft", "smoothright", "smoothup", "smoothdown",
  "circleopen", "circleclose", "circlecrop", "rectcrop", "vertopen", "vertclose", "horzopen", "horzclose",
  "dissolve", "pixelize", "radial", "hlslice", "hrslice", "vuslice", "vdslice", "squeezev", "squeezeh", "zoomin",
]);

/**
 * 调色预设（滤镜串）。
 * none 之外都按"先修正曝光与白平衡、再压对比、最后动饱和"的顺序排，
 * 避免出现"先调饱和再改色温"这种把颜色算脏的顺序。
 */
export const GRADE_PRESETS = {
  none: "",
  warmfilm: "colorbalance=rs=.07:rm=.03:bs=-.07:bm=-.03,eq=contrast=1.06:saturation=1.1:brightness=0.012,curves=preset=medium_contrast",
  golden: "colorbalance=rs=.1:rm=.05:bs=-.1:bm=-.04,eq=contrast=1.05:saturation=1.16:gamma=1.03",
  bleach: "eq=contrast=1.18:saturation=0.62:brightness=0.02",
  cool: "colorbalance=bs=.07:bm=.03:rs=-.05,eq=contrast=1.08:saturation=0.95",
  muted: "eq=contrast=1.03:saturation=0.86:brightness=0.01,curves=preset=vintage",
  night: "colorbalance=bs=.12:bm=.05:rs=-.08:rm=-.03,eq=contrast=1.12:saturation=0.8:brightness=-0.02",
};

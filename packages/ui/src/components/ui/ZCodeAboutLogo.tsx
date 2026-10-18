import { cn } from "@/components/lib/utils.js";
import wecodeWUrl from "@/assets/wecode-w-light.png";

/**
 * WeCode 品牌标志（自有实现；移植官方更新时不要被覆盖）。
 *
 * 素材直接取自主人的应用图标（抠出的渐变丝带 W），保证与图标完全一致。
 * 使用场景：欢迎屏/引导页的深色圆角壳内部 —— 壳为深色，用浅色 W。
 * 官方原版是 Z.ai 的 "Z" 字标 SVG，品牌改造时替换。
 */
export function ZCodeAboutLogo({ className }: { className?: string }) {
  return (
    <img
      src={wecodeWUrl}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn("shrink-0 select-none", className)}
    />
  );
}

/**
 * 新版 WeCode 图标 W：圆角折叠造型，与应用图标一致。
 * 用作背景/胶囊水印；比旧字标里的细长 W 更宽、更厚。
 */
export function WecodeWMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 256 218"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0 text-current", className)}
      aria-hidden="true"
      focusable="false"
    >
      <path opacity="0.3" d="M128 96 L166 190 L128 190 Z" fill="currentColor" />
      <path
        d="M40 30 L92 190 L128 96 L164 190 L216 30"
        fill="none"
        stroke="currentColor"
        strokeWidth="46"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ZCodeWordmarkLogo({ className }: { className?: string }) {
  return (
    <svg
      width="244"
      height="54"
      viewBox="0 0 244 54"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn("shrink-0 text-current", className)}
      aria-hidden="true"
      focusable="false"
    >
      {/* WeCode 字标：W 用与图标同构的圆角折线造型，其余字母沿用几何方块风 */}
      <path
        d="M6 4 L15 44 L24 22 L33 44 L42 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="10"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d="M64 10 H95 V52 H64 Z M73 19 H86 V27 H73 Z M73 36 H95 V45 H73 Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <path
        d="M131 20 L131 0 L100 0 L100 52 L131 52 L131 32 L122 32 L122 43 L109 43 L109 9 L122 9 L122 20 Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <path
        d="M136 10 H168 V52 H136 Z M145 19 H159 V43 H145 Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <path
        d="M173 10 H198 V52 H173 Z M182 19 H194 V43 H182 Z M198 0 H207 V52 H198 Z"
        fill="currentColor"
        fillRule="evenodd"
      />
      <path
        d="M212 10 H243 V52 H212 Z M221 19 H234 V27 H221 Z M221 36 H243 V45 H221 Z"
        fill="currentColor"
        fillRule="evenodd"
      />
    </svg>
  );
}

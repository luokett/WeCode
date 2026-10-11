import { cn } from "@/components/lib/utils.js";

/**
 * WeCode 品牌标志（自有实现；移植官方更新时不要被覆盖）。
 *
 * 官方原版是 Z.ai 的 "Z" 字标，品牌改造时替换为 WeCode 的 W。
 * 造型对齐应用图标：圆润立体折叠 W —— 三条粗笔画（左斜、中折、右斜）+
 * 折叠处暗面，端头圆角，使用 currentColor 以便跟随主题与深色底。
 */
export function ZCodeAboutLogo({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="118"
      height="100"
      fill="none"
      viewBox="0 0 256 218"
      className={cn("shrink-0 text-current", className)}
      aria-hidden="true"
      focusable="false"
    >
      {/* 折叠暗面：中笔画压在右笔画上的阴影，营造折纸层次 */}
      <path
        fill="currentColor"
        opacity="0.3"
        d="M128 96 L166 190 L128 190 Z"
      />
      {/* W 主笔画：圆角折线。折点上抬到 y=96、笔画 46，保证小尺寸下中折清晰可辨 */}
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="46"
        strokeLinejoin="round"
        strokeLinecap="round"
        d="M40 30 L92 190 L128 96 L164 190 L216 30"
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

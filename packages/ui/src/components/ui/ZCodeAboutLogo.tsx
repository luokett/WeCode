import { cn } from "@/components/lib/utils.js";
import wecodeLogoUrl from "@/assets/wecode-logo.png";

// 组件名保留旧内部标识以兼容调用方；展示资产与品牌均为 WeCode。
export function ZCodeAboutLogo({ className }: { className?: string }) {
  return (
    <img
      src={wecodeLogoUrl}
      alt="WeCode"
      className={cn("shrink-0 rounded-[22%] object-cover", className)}
      draggable={false}
    />
  );
}

export function ZCodeWordmarkLogo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-2 font-semibold tracking-tight",
        className,
      )}
      aria-label="WeCode"
    >
      <img
        src={wecodeLogoUrl}
        alt=""
        className="size-8 rounded-[22%] object-cover"
        draggable={false}
      />
      <span>WeCode</span>
    </span>
  );
}

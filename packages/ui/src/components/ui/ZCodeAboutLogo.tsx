import { cn } from "@/components/lib/utils.js";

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
      <path fill="currentColor" d="M38 12 L82 12 L114 206 L68 206 Z" />
      <path
        fill="currentColor"
        d="M106 60 L150 60 L186 206 L142 206 L128 149.22 L114 206 L70 206 Z"
      />
      <path fill="currentColor" d="M174 12 L218 12 L188 206 L142 206 Z" />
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
      <path
        d="M0 0 L11 0 L18.39 32.01 L23.5 16 L34.5 16 L39.61 32.01 L47 0 L58 0 L46 52 L35 52 L29 33.22 L23 52 L12 52 Z"
        fill="currentColor"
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

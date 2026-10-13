// @vitest-environment jsdom

import { createElement } from "react";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import darkEmptyStateLogoUrl from "@/assets/wecode-w-light.png";
import lightEmptyStateLogoUrl from "@/assets/wecode-w-dark.png";
import { ZCodeIntlProvider } from "@/i18n/IntlProvider.js";
import { ConversationDraftEmptyState } from "@/v4/ConversationDraftEmptyState.js";

afterEach(() => {
  cleanup();
});

describe("ConversationDraftEmptyState logo", () => {
  // WeCode 品牌水印：深浅两版都用应用图标抠出的丝带 W（深色主题用浅色 W、浅色主题用深色 W），
  // 两张都套同一层渐隐遮罩。官方原版是浅色主题用内联 Z 线框 SVG、深色主题用 Z.svg。
  it("uses the WeCode W assets with the fade mask in both themes", () => {
    const { container } = render(
      createElement(
        ZCodeIntlProvider,
        { initialLocale: "zh-CN" },
        createElement(ConversationDraftEmptyState),
      ),
    );

    const lightLogo = container.querySelector<HTMLImageElement>("img:not([data-v4-draft-logo])");
    const darkLogo = container.querySelector<HTMLImageElement>('[data-v4-draft-logo="dark"]');
    const lightLogoClassName = lightLogo?.getAttribute("class") ?? "";
    const darkLogoClassName = darkLogo?.getAttribute("class") ?? "";
    const lightLogoStyle = lightLogo?.getAttribute("style") ?? "";
    const darkLogoStyle = darkLogo?.getAttribute("style") ?? "";

    expect(lightLogo).not.toBeNull();
    expect(lightLogo?.getAttribute("src")).toBe(lightEmptyStateLogoUrl);
    expect(lightLogoClassName).toContain("dark:hidden");
    expect(lightLogoClassName).toContain("opacity-70");
    expect(lightLogoStyle).toContain("linear-gradient");

    expect(darkLogo).not.toBeNull();
    expect(darkLogo?.getAttribute("src")).toBe(darkEmptyStateLogoUrl);
    expect(darkLogoClassName).toContain("hidden");
    expect(darkLogoClassName).toContain("dark:block");
    expect(darkLogoStyle).toContain("linear-gradient");
  });
});

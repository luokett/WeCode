/**
 * 品牌重命名层（WeCode）。
 *
 * 为什么用运行时替换而不是直接改语言包：
 * 官方每次发版都会改 i18n 语言包（加功能就加文案），直接改会导致
 * 每次合并都冲突。这里在语言包**加载时**做一次替换，官方文件保持原样，
 * 官方更新时新文案也会被自动替换，无需人工介入。
 *
 * 注意：只替换品牌词 "ZCode"（大写 Z + Code），不动以下内容：
 *  - 小写 `zcode`：内部标识符、路径（.zcode/）、协议（zcode://）、
 *    HTTP 头（x-zcode-bot-secret）、i18n key 名
 *  - 与后端约定的错误匹配串（如 "ZCode agent transport closed"）
 */

/** 品牌名：官方 → 我们的 */
const BRAND_FROM = "ZCode";
const BRAND_TO = "WeCode";

/**
 * 官方站点链接。
 *
 * 分享类文案（高速卡分享、邀请领取）会被用户复制后发到社交平台，
 * 里面带着官方站点地址等于替官方导流。这里整段剥掉，不保留悬空后缀。
 *
 * 只匹配官方站点主机名；`cdn-zcode.z.ai`（图标资源）与 `api.luonew.fun`
 * （自有网关）不在此列，不受影响。
 */
const OFFICIAL_SITE_URL_PATTERN =
  /\s*https?:\/\/(?:www\.)?(?:zcode|chat|docs|z)\.z\.ai(?:\/[^\s"'）)]*)?/gi;

/**
 * 替换文案中的品牌名。
 *
 * 规则：只替换独立的 "ZCode" 词（前后不是字母/数字/下划线），
 * 避免误伤 "ZCodeXxx" 这类标识符。
 */
export function rebrandText(text: string): string {
  if (!text) return text;
  let out = text;
  if (out.includes("z.ai")) {
    out = out.replace(OFFICIAL_SITE_URL_PATTERN, "");
  }
  if (out.includes(BRAND_FROM)) {
    out = out.replace(/(?<![A-Za-z0-9_])ZCode(?![A-Za-z0-9_])/g, BRAND_TO);
  }
  return out;
}

/**
 * 对整个语言包做品牌替换。
 *
 * 在 IntlProvider 加载语言包时调用一次，之后所有 formatMessage
 * 拿到的都是替换后的文案。
 */
export function rebrandMessages(messages: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(messages)) {
    out[key] = typeof value === "string" ? rebrandText(value) : value;
  }
  return out;
}

export const REBRAND_BRAND_NAME = BRAND_TO;

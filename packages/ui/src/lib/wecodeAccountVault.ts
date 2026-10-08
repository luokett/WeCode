/**
 * WeCode 多账号凭据保险库（自有文件；移植官方更新时不要被覆盖）。
 *
 * 背景：官方 OAuth 凭据是「每 provider 单槽位」（oauth:zai:access_token 等），
 * 且 Start Plan（免费额度）鉴权用全局单个 zcodejwttoken，架构天然只支持一个账号。
 *
 * 做法：把「当前登录账号」的凭据快照另存到自有 key 下，形成账号列表；
 * 切换账号时把目标快照写回官方槽位。官方 OAuth 逻辑零改动。
 *
 * 存储（同在 credentials.json 内，key 只要求非空字符串）：
 *   wecode:vault:index                → ["<accountId>", ...]
 *   wecode:vault:account:<accountId>  → VaultAccount（JSON）
 */

/** 保险库账号快照 */
export interface VaultAccount {
  /** 账号 id（官方 user_info.id，天然唯一） */
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string;
  /** 官方槽位 oauth:<provider>:access_token */
  accessToken: string;
  /** 官方槽位 oauth:<provider>:refresh_token（Z.ai 通常没有） */
  refreshToken?: string;
  /** 官方槽位 zcodejwttoken —— Start Plan 免费额度的鉴权凭据 */
  zcodeJwtToken: string;
  /**
   * oauth:zai:user_info 的**原始 JSON 文本**。
   * Z.ai 存的是后端 data.user 原文（user_id/name/email/avatar 等），
   * 原样保留才能在切换时无损写回，不丢 email 等字段。
   */
  rawUserInfo?: string;
  /** 记录时间（毫秒） */
  savedAt: number;
}

/** 只依赖 load/save/delete，避免耦合 ICredentialService 全量类型 */
export interface VaultCredentialStore {
  load(key: string): Promise<string | null>;
  save(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

const VAULT_INDEX_KEY = "wecode:vault:index";
const VAULT_ACCOUNT_PREFIX = "wecode:vault:account:";

/** 官方槽位 key（与 oauthCredentialRepo.ts 保持一致） */
const OAUTH_ACCESS_TOKEN_KEY = "oauth:zai:access_token";
const OAUTH_REFRESH_TOKEN_KEY = "oauth:zai:refresh_token";
const OAUTH_USER_INFO_KEY = "oauth:zai:user_info";
const OAUTH_ACTIVE_PROVIDER_KEY = "oauth:active_provider";
const ZCODE_JWT_TOKEN_KEY = "zcodejwttoken";

function accountKey(accountId: string): string {
  return `${VAULT_ACCOUNT_PREFIX}${accountId}`;
}

async function readIndex(store: VaultCredentialStore): Promise<string[]> {
  const raw = await store.load(VAULT_INDEX_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is string => typeof item === "string" && item.trim() !== "");
  } catch {
    // 索引损坏时按空处理；账号快照本身仍在，重新添加会重建索引。
    return [];
  }
}

async function writeIndex(store: VaultCredentialStore, ids: readonly string[]): Promise<void> {
  await store.save(VAULT_INDEX_KEY, JSON.stringify([...new Set(ids)]));
}

function parseAccount(raw: string | null): VaultAccount | null {
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<VaultAccount>;
    if (typeof parsed.id !== "string" || !parsed.id.trim()) {
      return null;
    }
    return {
      id: parsed.id,
      username: typeof parsed.username === "string" ? parsed.username : parsed.id,
      displayName:
        typeof parsed.displayName === "string" && parsed.displayName.trim()
          ? parsed.displayName
          : (parsed.username ?? parsed.id),
      ...(typeof parsed.avatarUrl === "string" && parsed.avatarUrl
        ? { avatarUrl: parsed.avatarUrl }
        : {}),
      accessToken: typeof parsed.accessToken === "string" ? parsed.accessToken : "",
      ...(typeof parsed.refreshToken === "string" && parsed.refreshToken
        ? { refreshToken: parsed.refreshToken }
        : {}),
      zcodeJwtToken: typeof parsed.zcodeJwtToken === "string" ? parsed.zcodeJwtToken : "",
      ...(typeof parsed.rawUserInfo === "string" && parsed.rawUserInfo
        ? { rawUserInfo: parsed.rawUserInfo }
        : {}),
      savedAt: typeof parsed.savedAt === "number" ? parsed.savedAt : 0,
    };
  } catch {
    return null;
  }
}

/** 列出保险库里全部账号（按加入顺序）。 */
export async function listVaultAccounts(
  store: VaultCredentialStore,
): Promise<VaultAccount[]> {
  const ids = await readIndex(store);
  const accounts = await Promise.all(
    ids.map(async (id) => parseAccount(await store.load(accountKey(id)))),
  );
  return accounts.filter((account): account is VaultAccount => account !== null);
}

/** 把一份账号快照写入保险库（已存在则覆盖），并维护索引。 */
export async function upsertVaultAccount(
  store: VaultCredentialStore,
  account: VaultAccount,
): Promise<void> {
  await store.save(accountKey(account.id), JSON.stringify(account));
  const ids = await readIndex(store);
  if (!ids.includes(account.id)) {
    await writeIndex(store, [...ids, account.id]);
  }
}

/** 从保险库删除账号快照。不会影响官方槽位。 */
export async function removeVaultAccount(
  store: VaultCredentialStore,
  accountId: string,
): Promise<void> {
  await store.delete(accountKey(accountId));
  const ids = await readIndex(store);
  await writeIndex(
    store,
    ids.filter((id) => id !== accountId),
  );
}

/**
 * 读取官方当前槽位的账号快照。
 *
 * 与 oauthCredentialRepo 的 key 约定一致；user_info 在 Z.ai 下按后端 data.user
 * 原样持久化（user_id/name/avatar），这里兼容两种形态。
 */
export async function readActiveAccount(
  store: VaultCredentialStore,
): Promise<VaultAccount | null> {
  const [accessToken, zcodeJwtToken, rawUserInfo, refreshToken] = await Promise.all([
    store.load(OAUTH_ACCESS_TOKEN_KEY),
    store.load(ZCODE_JWT_TOKEN_KEY),
    store.load(OAUTH_USER_INFO_KEY),
    store.load(OAUTH_REFRESH_TOKEN_KEY),
  ]);
  if (!rawUserInfo) {
    return null;
  }
  let userInfo: Record<string, unknown>;
  try {
    userInfo = JSON.parse(rawUserInfo) as Record<string, unknown>;
  } catch {
    return null;
  }
  const id = typeof userInfo.user_id === "string" ? userInfo.user_id : userInfo.id;
  if (typeof id !== "string" || !id.trim()) {
    return null;
  }
  const name = typeof userInfo.name === "string" ? userInfo.name.trim() : "";
  const email = typeof userInfo.email === "string" ? userInfo.email : "";
  const username =
    (typeof userInfo.username === "string" ? userInfo.username.trim() : "") ||
    name ||
    email ||
    id;
  const avatar = typeof userInfo.avatar === "string" ? userInfo.avatar : userInfo.avatarUrl;

  return {
    id,
    username,
    displayName: username,
    ...(typeof avatar === "string" && avatar ? { avatarUrl: avatar } : {}),
    accessToken: accessToken?.trim() ?? "",
    ...(refreshToken?.trim() ? { refreshToken: refreshToken.trim() } : {}),
    zcodeJwtToken: zcodeJwtToken?.trim() ?? "",
    rawUserInfo,
    savedAt: Date.now(),
  };
}

/** 官方槽位里当前账号的 id（用于在列表里标记「使用中」）。 */
export async function readActiveAccountId(
  store: VaultCredentialStore,
): Promise<string | null> {
  const active = await readActiveAccount(store);
  return active?.id ?? null;
}

/**
 * 把指定账号写回官方槽位（即切换账号）。
 *
 * 官方槽位只认 provider 级单槽位，所以这里是「覆盖」而非「新增」。
 * 写完后模型请求会读到新账号的凭据（请求期现读，非缓存）。
 */
export async function activateVaultAccount(
  store: VaultCredentialStore,
  account: VaultAccount,
): Promise<void> {
  await store.save(OAUTH_ACCESS_TOKEN_KEY, account.accessToken);
  if (account.refreshToken) {
    await store.save(OAUTH_REFRESH_TOKEN_KEY, account.refreshToken);
  } else {
    await store.delete(OAUTH_REFRESH_TOKEN_KEY);
  }
  await store.save(ZCODE_JWT_TOKEN_KEY, account.zcodeJwtToken);
  // user_info 优先原样写回（保留 email 等原始字段）；缺失时用展示字段兜底。
  const userInfo =
    account.rawUserInfo ??
    JSON.stringify({
      user_id: account.id,
      name: account.displayName,
      ...(account.avatarUrl ? { avatar: account.avatarUrl } : {}),
    });
  await store.save(OAUTH_USER_INFO_KEY, userInfo);
  await store.save(OAUTH_ACTIVE_PROVIDER_KEY, "zai");
}

/** 把官方当前账号快照进保险库（添加/切换前调用，避免丢失未保存的账号）。 */
export async function snapshotActiveAccount(
  store: VaultCredentialStore,
): Promise<VaultAccount | null> {
  const active = await readActiveAccount(store);
  if (!active) {
    return null;
  }
  await upsertVaultAccount(store, active);
  return active;
}

export const WECODE_VAULT_KEYS = {
  index: VAULT_INDEX_KEY,
  accountPrefix: VAULT_ACCOUNT_PREFIX,
  activeProvider: OAUTH_ACTIVE_PROVIDER_KEY,
} as const;

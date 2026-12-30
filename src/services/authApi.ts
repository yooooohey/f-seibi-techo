import type { StaffMember } from '../types';

export type AuthMode = 'env' | 'claimed' | 'setup-required';
export type AccessMode = 'developer' | 'admin' | 'user';

export interface AuthSessionUser {
  authType: 'staff' | 'passcode';
  accessMode: AccessMode;
  staffId?: string;
  employeeNumber?: string;
  lastName?: string;
  firstName?: string;
  lastNameKana?: string;
  firstNameKana?: string;
  department?: string;
  role?: string;
  authority?: string;
  responsibility?: string;
  displayName: string;
}

export function isDeveloperUser(user: AuthSessionUser | null | undefined): boolean {
  return user?.accessMode === 'developer';
}

export function isAdminUser(user: AuthSessionUser | null | undefined): boolean {
  return user?.accessMode === 'admin';
}

export function isAdminOrDeveloperUser(user: AuthSessionUser | null | undefined): boolean {
  return user?.accessMode === 'developer' || user?.accessMode === 'admin';
}

export function getAccessModeLabel(mode: AccessMode | undefined): string {
  if (mode === 'developer') return '開発者モード';
  if (mode === 'admin') return '管理者モード';
  return '一般モード';
}

export function getAccessModeShortLabel(mode: AccessMode | undefined): string {
  if (mode === 'developer') return '開発者';
  if (mode === 'admin') return '管理者';
  return '一般';
}

export interface AuthStatusResponse {
  ok: boolean;
  mode: AuthMode;
  staffAuthCount?: number;
  gasConnected?: boolean;
  error?: string;
}

export interface AuthActionResponse {
  ok: boolean;
  setupRequired?: boolean;
  unconfigured?: boolean;
  token?: string;
  user?: AuthSessionUser;
  error?: string;
}

// Keep optional Bearer token strictly in JS memory (never localStorage/sessionStorage).
// Persistent per-device auto-login is handled solely by a server-issued HttpOnly cookie.
let inMemoryAuthToken: string | null = null;
let hasServerCookieSession = false;

export function getAuthSessionToken(): string | null {
  return inMemoryAuthToken;
}

export function setAuthSessionToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function clearAuthSession(): void {
  inMemoryAuthToken = null;
  hasServerCookieSession = false;
}

function authHeaders(includeJsonContentType = true): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'SeibiApp',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryAuthToken) {
    headers.Authorization = `Bearer ${inMemoryAuthToken}`;
  }
  return headers;
}

export async function fetchCurrentSession(): Promise<{
  ok: boolean;
  user?: AuthSessionUser;
}> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: authHeaders(false),
      cache: 'no-store',
    });
    if (!res.ok) {
      hasServerCookieSession = false;
      return { ok: false };
    }
    const json = await res.json().catch(() => ({}));
    if (!json.ok || !json.user) {
      hasServerCookieSession = false;
      return { ok: false };
    }
    hasServerCookieSession = true;
    return { ok: true, user: json.user as AuthSessionUser };
  } catch {
    return { ok: false };
  }
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  try {
    const res = await fetch('/api/auth/status', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, mode: 'env', error: '認証状態の確認に失敗しました。' };
    }
    const json = await res.json();
    return {
      ok: Boolean(json.ok),
      mode: json.mode || 'env',
      staffAuthCount: typeof json.staffAuthCount === 'number' ? json.staffAuthCount : 0,
      gasConnected: Boolean(json.gasConnected),
    };
  } catch {
    return {
      ok: false,
      mode: 'env',
      error: 'サーバーに接続できませんでした。ネットワーク接続を確認してください。',
    };
  }
}

export async function loginWithEmployeeCredentials(
  employeeNumber: string,
  password: string
): Promise<AuthActionResponse> {
  try {
    const res = await fetch('/api/auth/staff-login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SeibiApp',
      },
      cache: 'no-store',
      body: JSON.stringify({ employeeNumber, password }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok || !json.user) {
      return {
        ok: false,
        error: json.error || '社員番号またはパスワードが正しくありません。',
      };
    }
    if (typeof json.token === 'string') {
      inMemoryAuthToken = json.token;
    }
    hasServerCookieSession = true;
    return { ok: true, token: json.token, user: json.user as AuthSessionUser };
  } catch {
    return {
      ok: false,
      error: 'サーバーに接続できないためログインできませんでした。',
    };
  }
}

export async function logoutSession(): Promise<void> {
  const headers = authHeaders(false);
  inMemoryAuthToken = null;
  hasServerCookieSession = false;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      cache: 'no-store',
    });
  } catch {
    // Ignore network errors on logout
  }
}

export async function hashStaffPassword(
  password: string
): Promise<{ ok: boolean; hash?: string; error?: string }> {
  try {
    const res = await fetch('/api/auth/hash-password', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders(true),
      cache: 'no-store',
      body: JSON.stringify({ password }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok || typeof json.hash !== 'string') {
      return {
        ok: false,
        error: json.error || 'パスワードの暗号化処理に失敗しました。',
      };
    }
    return { ok: true, hash: json.hash };
  } catch {
    return {
      ok: false,
      error: 'サーバーに接続できないためパスワードを設定できませんでした。',
    };
  }
}

export async function syncStaffDirectoryToServer(staffList: StaffMember[]): Promise<void> {
  if (!inMemoryAuthToken && !hasServerCookieSession) return;
  const payload = staffList
    .filter((s) => Boolean(s.employeeNumber?.trim() && s.password?.trim()))
    .map((s) => ({
      id: s.id,
      employeeNumber: s.employeeNumber!.trim(),
      employmentStatus: s.employmentStatus,
      lastName: s.lastName,
      firstName: s.firstName,
      lastNameKana: s.lastNameKana || '',
      firstNameKana: s.firstNameKana || '',
      department: s.department || '',
      role: s.role || '',
      authority: s.authority || '',
      responsibility: s.responsibility || '',
      password: s.password!.trim(),
    }));
  try {
    await fetch('/api/auth/staff-sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders(true),
      cache: 'no-store',
      body: JSON.stringify({ staff: payload }),
    });
  } catch {
    // Ignore offline sync errors
  }
}

export async function setupInitialPasscode(passcode: string): Promise<AuthActionResponse> {
  try {
    const res = await fetch('/api/auth/setup', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SeibiApp',
      },
      cache: 'no-store',
      body: JSON.stringify({ passcode }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        error: json.error || 'パスワードの初期設定に失敗しました。',
      };
    }
    if (typeof json.token === 'string') {
      inMemoryAuthToken = json.token;
    }
    hasServerCookieSession = true;
    return { ok: true, token: json.token, user: json.user as AuthSessionUser | undefined };
  } catch {
    return {
      ok: false,
      error: '通信エラーが発生しました。接続状態を確認してください。',
    };
  }
}

export async function verifyPasscode(passcode: string): Promise<AuthActionResponse> {
  try {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'SeibiApp',
      },
      cache: 'no-store',
      body: JSON.stringify({ passcode }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        setupRequired: Boolean(json.setupRequired),
        error: json.error || 'パスワードが正しくありません。',
      };
    }
    if (typeof json.token === 'string') {
      inMemoryAuthToken = json.token;
    }
    hasServerCookieSession = true;
    return { ok: true, token: json.token, user: json.user as AuthSessionUser | undefined };
  } catch {
    return {
      ok: false,
      error: 'サーバーに接続できないため確認できませんでした。',
    };
  }
}

export async function verifyGasCopyPasscode(passcode: string): Promise<AuthActionResponse> {
  try {
    const res = await fetch('/api/auth/gas-copy/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders(true),
      cache: 'no-store',
      body: JSON.stringify({ passcode }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        unconfigured: Boolean(json.unconfigured),
        error: json.error || 'パスワードが正しくありません。',
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'サーバーに接続できないため確認できませんでした。',
    };
  }
}

export interface ServerCachedGasLoadResponse {
  ok: boolean;
  exists?: boolean;
  data?: unknown;
  existingSheets?: Record<string, boolean>;
  fromCache?: boolean;
  stale?: boolean;
  cacheAgeMs?: number;
  unconfigured?: boolean;
  unauthorized?: boolean;
  error?: string;
}

export async function pullDatabaseFromServerCache(options?: {
  refresh?: boolean;
}): Promise<ServerCachedGasLoadResponse> {
  try {
    const qs = options?.refresh ? '?refresh=1' : '';
    const res = await fetch(`/api/gas/load${qs}`, {
      method: 'GET',
      credentials: 'same-origin',
      headers: authHeaders(false),
      cache: 'no-store',
    });
    if (res.status === 401) {
      return { ok: false, unauthorized: true };
    }
    const json = (await res.json().catch(() => ({}))) as ServerCachedGasLoadResponse;
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        unconfigured: Boolean(json.unconfigured),
        error: json.error || `読込失敗 (HTTP ${res.status})`,
      };
    }
    return json;
  } catch {
    return { ok: false, error: 'サーバーキャッシュ読込エラー' };
  }
}

export async function invalidateServerGasCache(): Promise<void> {
  try {
    await fetch('/api/gas/cache-invalidate', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders(true),
      cache: 'no-store',
      body: '{}',
    });
  } catch {
    // Non-fatal cache invalidation error
  }
}

export type SyncedSortDirection = 'asc' | 'desc';

export interface SyncedTableSortState {
  columnId: string;
  direction: SyncedSortDirection;
}

export interface SyncedTablePrefsEntry {
  order?: string[];
  widths?: Record<string, number>;
  sort?: SyncedTableSortState | null;
  updatedAt?: string;
}

export type UserTablePrefsMap = Record<string, SyncedTablePrefsEntry>;

export async function fetchUserTablePrefsFromServer(): Promise<{
  ok: boolean;
  prefs?: UserTablePrefsMap;
}> {
  if (!inMemoryAuthToken && !hasServerCookieSession) {
    return { ok: false };
  }
  try {
    const res = await fetch('/api/user/table-prefs', {
      method: 'GET',
      credentials: 'same-origin',
      headers: authHeaders(false),
      cache: 'no-store',
    });
    if (!res.ok) return { ok: false };
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      prefs?: UserTablePrefsMap;
    };
    if (!json.ok || !json.prefs || typeof json.prefs !== 'object') {
      return { ok: false };
    }
    return { ok: true, prefs: json.prefs };
  } catch {
    return { ok: false };
  }
}

export async function saveUserTablePrefsToServer(prefs: UserTablePrefsMap): Promise<{
  ok: boolean;
  prefs?: UserTablePrefsMap;
}> {
  if (!inMemoryAuthToken && !hasServerCookieSession) {
    return { ok: false };
  }
  try {
    const res = await fetch('/api/user/table-prefs', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: authHeaders(true),
      cache: 'no-store',
      body: JSON.stringify({ prefs }),
    });
    if (!res.ok) return { ok: false };
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      prefs?: UserTablePrefsMap;
    };
    if (!json.ok) return { ok: false };
    return { ok: true, prefs: json.prefs };
  } catch {
    return { ok: false };
  }
}



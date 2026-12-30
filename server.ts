import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// One-time in-memory fallback hash when APP_PASSCODE secret is not yet set.
// A configured process.env.APP_PASSCODE always takes precedence over this.
interface ClaimedHash {
  salt: Buffer;
  hash: Buffer;
}

let claimedPasscodeHash: ClaimedHash | null = null;

// Sliding-window rate limit for failed verification attempts per client IP
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 10;
const failedAttemptsByIp = new Map<string, number[]>();

export type AccessMode = 'developer' | 'admin' | 'user';

const DEVELOPER_EMPLOYEE_NUMBER = '54775';
const SESSION_COOKIE_NAME = 'seibi_session';
const SESSION_STORE_PATH = path.join(__dirname, '.seibi-sessions.json');

// Server-side authenticated session store (persisted as SHA-256 token hashes only)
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

interface AuthSessionRecord {
  tokenHash: string;
  user: AuthSessionUser;
  createdAt: number;
  expiresAt: number;
}

interface CreatedAuthSession {
  token: string;
  record: AuthSessionRecord;
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days for persistent device auto-login
const MAX_ACTIVE_SESSIONS = 500;
const activeSessionsByHash = new Map<string, AuthSessionRecord>();

type StaffAuthorityServer = '開発者' | '管理者' | '一般' | '';

function normalizeStaffAuthorityServer(raw?: unknown): StaffAuthorityServer {
  if (typeof raw !== 'string') return '';
  const clean = raw.replace(/\s+/g, '').trim();
  if (!clean) return '';
  if (clean === '開発者' || clean === '開発者モード' || clean.toLowerCase() === 'developer') {
    return '開発者';
  }
  if (clean === '管理者' || clean === '管理者モード' || clean.toLowerCase() === 'admin') {
    return '管理者';
  }
  if (
    clean === '一般' ||
    clean === '一般モード' ||
    clean === '利用者' ||
    clean === '利用者モード' ||
    clean.toLowerCase() === 'user' ||
    clean.toLowerCase() === 'general'
  ) {
    return '一般';
  }
  return '';
}

function hasAdminAccessRole(role?: string): boolean {
  if (typeof role !== 'string' || !role.trim()) return false;
  return role
    .split(/[,、，]/)
    .map((part) => part.replace(/\s+/g, '').trim())
    .filter(Boolean)
    .some((token) => token.includes('管理者') || token.includes('正社員'));
}

function resolveAccessModeForStaff(
  employeeNumber: string,
  role?: string,
  authority?: string
): AccessMode {
  const normalizedAuth = normalizeStaffAuthorityServer(authority);
  if (normalizedAuth === '開発者') return 'developer';
  if (normalizedAuth === '管理者') return 'admin';
  if (normalizedAuth === '一般') return 'user';
  if (normalizeEmployeeNumberKey(employeeNumber) === DEVELOPER_EMPLOYEE_NUMBER) {
    return 'developer';
  }
  if (hasAdminAccessRole(role)) {
    return 'admin';
  }
  return 'user';
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

// Server-side staff auth directory (persisted locally with scrypt hashes only, never plaintext)
interface StaffAuthRecord {
  id: string;
  employeeNumber: string;
  employmentStatus: string;
  lastName: string;
  firstName: string;
  lastNameKana: string;
  firstNameKana: string;
  department: string;
  role: string;
  authority: StaffAuthorityServer;
  responsibility: string;
  passwordHash: string;
}

const STAFF_AUTH_STORE_PATH = path.join(__dirname, '.seibi-staff-auth.json');
const localStaffAuthStore = new Map<string, StaffAuthRecord>();

interface StoredTablePrefsServerEntry {
  order?: string[];
  widths?: Record<string, number>;
  sort?: { columnId: string; direction: 'asc' | 'desc' } | null;
  updatedAt?: string;
}

type UserTablePrefsServerMap = Record<string, StoredTablePrefsServerEntry>;

const USER_TABLE_PREFS_STORE_PATH = path.join(__dirname, '.seibi-user-prefs.json');
const userTablePrefsStore = new Map<string, UserTablePrefsServerMap>();

function resolveSessionPrefsKey(user: AuthSessionUser): string {
  if (user.authType === 'passcode') return 'passcode';
  if (user.employeeNumber && user.employeeNumber.trim()) {
    return `staff:${normalizeEmployeeNumberKey(user.employeeNumber)}`;
  }
  if (user.staffId && user.staffId.trim()) {
    return `id:${user.staffId.trim()}`;
  }
  return `user:${(user.displayName || 'guest').trim().toLowerCase()}`;
}

function sanitizeServerTablePrefsMap(raw: unknown): UserTablePrefsServerMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: UserTablePrefsServerMap = {};
  let tableCount = 0;
  for (const [tableId, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (tableCount >= 50) break;
    const key = tableId.trim();
    if (!key || key.length > 80 || !entry || typeof entry !== 'object' || Array.isArray(entry)) {
      continue;
    }
    const src = entry as Record<string, unknown>;
    const clean: StoredTablePrefsServerEntry = {};
    if (Array.isArray(src.order)) {
      const order: string[] = [];
      const seen = new Set<string>();
      for (const item of src.order) {
        if (typeof item !== 'string') continue;
        const c = item.trim();
        if (!c || c.length > 64 || seen.has(c)) continue;
        seen.add(c);
        order.push(c);
        if (order.length >= 60) break;
      }
      if (order.length > 0) clean.order = order;
    }
    if (src.widths && typeof src.widths === 'object' && !Array.isArray(src.widths)) {
      const widths: Record<string, number> = {};
      let wCount = 0;
      for (const [colId, val] of Object.entries(src.widths as Record<string, unknown>)) {
        if (wCount >= 60) break;
        const ck = colId.trim();
        if (!ck || ck.length > 64) continue;
        const num = typeof val === 'number' ? val : Number(val);
        if (!Number.isFinite(num)) continue;
        widths[ck] = Math.max(40, Math.min(1200, Math.round(num)));
        wCount += 1;
      }
      if (Object.keys(widths).length > 0) clean.widths = widths;
    }
    if (src.sort === null) {
      clean.sort = null;
    } else if (src.sort && typeof src.sort === 'object' && !Array.isArray(src.sort)) {
      const sObj = src.sort as Record<string, unknown>;
      const colId = typeof sObj.columnId === 'string' ? sObj.columnId.trim() : '';
      const dir = sObj.direction === 'desc' ? 'desc' : sObj.direction === 'asc' ? 'asc' : null;
      if (colId && colId.length <= 64 && dir) {
        clean.sort = { columnId: colId, direction: dir };
      }
    }
    if (typeof src.updatedAt === 'string' && src.updatedAt.trim() && src.updatedAt.length <= 64) {
      clean.updatedAt = src.updatedAt.trim();
    }
    result[key] = clean;
    tableCount += 1;
  }
  return result;
}

function mergeServerTablePrefsMaps(
  base: UserTablePrefsServerMap,
  incoming: UserTablePrefsServerMap
): UserTablePrefsServerMap {
  const merged: UserTablePrefsServerMap = { ...base };
  for (const [tableId, inc] of Object.entries(incoming)) {
    const cur = merged[tableId];
    if (!cur) {
      merged[tableId] = inc;
      continue;
    }
    const curTs = cur.updatedAt ? Date.parse(cur.updatedAt) || 0 : 0;
    const incTs = inc.updatedAt ? Date.parse(inc.updatedAt) || 0 : 0;
    if (incTs >= curTs) {
      merged[tableId] = inc;
    }
  }
  return merged;
}

function loadUserTablePrefsStore(): void {
  try {
    if (!fs.existsSync(USER_TABLE_PREFS_STORE_PATH)) return;
    const raw = fs.readFileSync(USER_TABLE_PREFS_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
    userTablePrefsStore.clear();
    for (const [userKey, prefs] of Object.entries(parsed as Record<string, unknown>)) {
      const key = userKey.trim();
      if (!key || key.length > 128) continue;
      userTablePrefsStore.set(key, sanitizeServerTablePrefsMap(prefs));
    }
  } catch {
    // Ignore corrupt or unavailable local store
  }
}

function persistUserTablePrefsStore(): void {
  try {
    const obj: Record<string, UserTablePrefsServerMap> = {};
    for (const [k, v] of userTablePrefsStore.entries()) {
      obj[k] = v;
    }
    fs.writeFileSync(USER_TABLE_PREFS_STORE_PATH, JSON.stringify(obj, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore write failures in read-only runtimes
  }
}

loadUserTablePrefsStore();

const SCRYPT_HASH_REGEX = /^scrypt\$([0-9a-f]{32})\$([0-9a-f]{128})$/;

function isScryptHashString(value: string): boolean {
  return SCRYPT_HASH_REGEX.test(value);
}

function hashPasswordScryptString(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

function verifyStoredPassword(candidate: string, stored: string): boolean {
  const trimmedStored = (stored || '').trim();
  if (!trimmedStored) return false;
  const match = SCRYPT_HASH_REGEX.exec(trimmedStored);
  if (match) {
    const salt = Buffer.from(match[1], 'hex');
    const expected = Buffer.from(match[2], 'hex');
    const derived = crypto.scryptSync(candidate, salt, 64);
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  // Support credentials entered directly into the Google Spreadsheet by an administrator
  return constantTimeStringMatch(candidate, trimmedStored);
}

function normalizeEmployeeNumberKey(employeeNumber: string): string {
  return employeeNumber.trim().toLowerCase();
}

function loadLocalStaffAuthStore(): void {
  try {
    if (!fs.existsSync(STAFF_AUTH_STORE_PATH)) return;
    const raw = fs.readFileSync(STAFF_AUTH_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    localStaffAuthStore.clear();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const empNo = typeof item.employeeNumber === 'string' ? item.employeeNumber.trim() : '';
      const hash = typeof item.passwordHash === 'string' ? item.passwordHash.trim() : '';
      if (!empNo || !isScryptHashString(hash)) continue;
      localStaffAuthStore.set(normalizeEmployeeNumberKey(empNo), {
        id: typeof item.id === 'string' ? item.id : '',
        employeeNumber: empNo,
        employmentStatus: typeof item.employmentStatus === 'string' ? item.employmentStatus : '在籍',
        lastName: typeof item.lastName === 'string' ? item.lastName : '',
        firstName: typeof item.firstName === 'string' ? item.firstName : '',
        lastNameKana: typeof item.lastNameKana === 'string' ? item.lastNameKana : '',
        firstNameKana: typeof item.firstNameKana === 'string' ? item.firstNameKana : '',
        department: typeof item.department === 'string' ? item.department : '',
        role: typeof item.role === 'string' ? item.role : '',
        authority: normalizeStaffAuthorityServer(item.authority),
        responsibility: typeof item.responsibility === 'string' ? item.responsibility : '',
        passwordHash: hash,
      });
    }
  } catch {
    // Ignore corrupt or unavailable local store
  }
}

function persistLocalStaffAuthStore(): void {
  try {
    const records = Array.from(localStaffAuthStore.values()).filter((r) =>
      isScryptHashString(r.passwordHash)
    );
    fs.writeFileSync(STAFF_AUTH_STORE_PATH, JSON.stringify(records, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore write failures in read-only runtimes
  }
}

loadLocalStaffAuthStore();

function loadPersistedSessions(): void {
  try {
    if (!fs.existsSync(SESSION_STORE_PATH)) return;
    const raw = fs.readFileSync(SESSION_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const now = Date.now();
    activeSessionsByHash.clear();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const tokenHash = typeof item.tokenHash === 'string' ? item.tokenHash.trim() : '';
      const expiresAt = typeof item.expiresAt === 'number' ? item.expiresAt : 0;
      const createdAt = typeof item.createdAt === 'number' ? item.createdAt : now;
      const rawUser = item.user;
      if (!/^[0-9a-f]{64}$/i.test(tokenHash) || expiresAt <= now || !rawUser || typeof rawUser !== 'object') {
        continue;
      }
      const authType: 'staff' | 'passcode' = rawUser.authType === 'passcode' ? 'passcode' : 'staff';
      const empNo = typeof rawUser.employeeNumber === 'string' ? rawUser.employeeNumber.trim() : undefined;
      const storedStaff = empNo ? localStaffAuthStore.get(normalizeEmployeeNumberKey(empNo)) : undefined;
      const effectiveRole =
        storedStaff?.role || (typeof rawUser.role === 'string' ? rawUser.role : undefined);
      const effectiveAuthority =
        storedStaff?.authority || normalizeStaffAuthorityServer(rawUser.authority);
      const effectiveDepartment =
        storedStaff?.department ||
        (typeof rawUser.department === 'string' ? rawUser.department : undefined);
      const accessMode: AccessMode =
        authType === 'passcode'
          ? 'developer'
          : resolveAccessModeForStaff(empNo || '', effectiveRole, effectiveAuthority);
      const user: AuthSessionUser = {
        authType,
        accessMode,
        staffId: typeof rawUser.staffId === 'string' ? rawUser.staffId : undefined,
        employeeNumber: empNo,
        lastName: typeof rawUser.lastName === 'string' ? rawUser.lastName : undefined,
        firstName: typeof rawUser.firstName === 'string' ? rawUser.firstName : undefined,
        lastNameKana: typeof rawUser.lastNameKana === 'string' ? rawUser.lastNameKana : undefined,
        firstNameKana: typeof rawUser.firstNameKana === 'string' ? rawUser.firstNameKana : undefined,
        department: effectiveDepartment,
        role: effectiveRole,
        authority: effectiveAuthority || undefined,
        responsibility: typeof rawUser.responsibility === 'string' ? rawUser.responsibility : undefined,
        displayName:
          typeof rawUser.displayName === 'string' && rawUser.displayName.trim()
            ? rawUser.displayName.trim()
            : empNo
              ? `社員 ${empNo}`
              : '利用者',
      };
      activeSessionsByHash.set(tokenHash, { tokenHash, user, createdAt, expiresAt });
    }
  } catch {
    // Ignore corrupt or unavailable persisted session file
  }
}

function persistSessions(): void {
  try {
    const now = Date.now();
    const list = Array.from(activeSessionsByHash.values()).filter((s) => s.expiresAt > now);
    fs.writeFileSync(SESSION_STORE_PATH, JSON.stringify(list, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
  } catch {
    // Ignore write failures in read-only runtimes
  }
}

loadPersistedSessions();

function pruneExpiredSessions(now = Date.now()): boolean {
  let changed = false;
  for (const [tokenHash, session] of activeSessionsByHash.entries()) {
    if (session.expiresAt <= now) {
      activeSessionsByHash.delete(tokenHash);
      changed = true;
    }
  }
  while (activeSessionsByHash.size > MAX_ACTIVE_SESSIONS) {
    const oldestKey = activeSessionsByHash.keys().next().value;
    if (!oldestKey) break;
    activeSessionsByHash.delete(oldestKey);
    changed = true;
  }
  return changed;
}

function createSession(user: AuthSessionUser): CreatedAuthSession {
  const now = Date.now();
  pruneExpiredSessions(now);
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const record: AuthSessionRecord = {
    tokenHash,
    user,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  };
  activeSessionsByHash.set(tokenHash, record);
  persistSessions();
  return { token, record };
}

function isSecureRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return false;
}

function setSessionCookie(req: Request, res: Response, rawToken: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${rawToken}`,
    'Path=/',
    `Max-Age=${maxAgeSec}`,
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    secure ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (secure) {
    parts.push('Secure', 'Partitioned');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getCookieValue(req: Request, name: string): string | null {
  const header = req.headers.cookie;
  if (typeof header !== 'string' || !header) return null;
  const parts = header.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    const val = part.slice(idx + 1).trim();
    if (/^[0-9a-f]{64}$/i.test(val)) {
      return val;
    }
  }
  return null;
}

function getBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+([0-9a-f]{64})$/i.exec(authHeader.trim());
  return match ? match[1] : null;
}

function passesSameOriginCsrfCheck(req: Request): boolean {
  const customHeader = req.headers['x-requested-with'];
  if (typeof customHeader === 'string' && customHeader.trim() === 'SeibiApp') {
    return true;
  }
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost =
      typeof req.headers['x-forwarded-host'] === 'string'
        ? req.headers['x-forwarded-host'].split(',')[0].trim().toLowerCase()
        : '';
    const directHost = typeof req.headers.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
    return (Boolean(forwardedHost) && originHost === forwardedHost) || (Boolean(directHost) && originHost === directHost);
  } catch {
    return false;
  }
}

function getValidSession(req: Request): { session: AuthSessionRecord; viaCookie: boolean } | null {
  const bearerToken = getBearerToken(req);
  const cookieToken = bearerToken ? null : getCookieValue(req, SESSION_COOKIE_NAME);
  const rawToken = bearerToken || cookieToken;
  if (!rawToken) return null;

  const tokenHash = hashSessionToken(rawToken);
  const session = activeSessionsByHash.get(tokenHash);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    activeSessionsByHash.delete(tokenHash);
    persistSessions();
    return null;
  }
  return { session, viaCookie: !bearerToken };
}

function requireSession(req: Request, res: Response): AuthSessionRecord | null {
  const resolved = getValidSession(req);
  if (!resolved) {
    setNoStore(res);
    res.status(401).json({
      ok: false,
      error: '認証セッションが無効です。再度ログインしてください。',
    });
    return null;
  }
  const method = req.method.toUpperCase();
  if (
    resolved.viaCookie &&
    (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') &&
    !passesSameOriginCsrfCheck(req)
  ) {
    setNoStore(res);
    res.status(403).json({
      ok: false,
      error: '不正なリクエスト元が検出されました。',
    });
    return null;
  }
  return resolved.session;
}

function getEnvPasscode(): string {
  return (process.env.APP_PASSCODE || '').trim();
}

function getGasCopyPasscode(): string {
  return (process.env.GAS_COPY_PASSCODE || '').trim();
}

function getConfiguredGasUrl(): URL | null {
  const raw = (process.env.GAS_WEB_APP_URL || process.env.VITE_GAS_WEB_APP_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host === 'script.google.com' || host === 'script.googleusercontent.com') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

interface GasStaffRecord {
  id: string;
  employeeNumber: string;
  employmentStatus: string;
  lastName: string;
  firstName: string;
  lastNameKana: string;
  firstNameKana: string;
  department: string;
  role: string;
  authority: StaffAuthorityServer;
  responsibility: string;
  password: string;
}

let cachedGasStaff: { fetchedAt: number; records: GasStaffRecord[] } | null = null;
const GAS_STAFF_CACHE_TTL_MS = 60 * 1000;

interface GasDbSnapshotPayload {
  ok: true;
  exists: boolean;
  data: Record<string, unknown> | null;
  existingSheets?: Record<string, boolean>;
}

interface GasDbSnapshotCache {
  fetchedAt: number;
  payload: GasDbSnapshotPayload;
}

let cachedGasDbSnapshot: GasDbSnapshotCache | null = null;
let gasDbFetchInFlight: Promise<GasDbSnapshotCache | null> | null = null;
const GAS_DB_FRESH_TTL_MS = 30 * 1000;
const GAS_DB_STALE_TTL_MS = 10 * 60 * 1000;

function extractSpreadsheetIdServer(urlOrId: string): string {
  const trimmed = (urlOrId || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

function extractDriveFolderIdServer(urlOrId: string): string {
  const trimmed = (urlOrId || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
  return match ? match[1] : trimmed;
}

function getConfiguredGasTargetParams(): {
  baseUrl: URL;
  spreadsheetUrl: string;
  spreadsheetId: string;
  folderId: string;
} | null {
  const baseUrl = getConfiguredGasUrl();
  if (!baseUrl) return null;
  const spreadsheetUrl = (
    process.env.SPREADSHEET_URL ||
    process.env.VITE_SPREADSHEET_URL ||
    ''
  ).trim();
  const folderId = extractDriveFolderIdServer(
    process.env.DRIVE_FOLDER_ID || process.env.VITE_DRIVE_FOLDER_ID || ''
  );
  return {
    baseUrl,
    spreadsheetUrl,
    spreadsheetId: extractSpreadsheetIdServer(spreadsheetUrl),
    folderId,
  };
}

function parseRawGasStaffArray(rawList: Array<Record<string, unknown>>): GasStaffRecord[] {
  const records: GasStaffRecord[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const empNo = String(raw.employeeNumber || raw['社員番号'] || '').trim();
    const password = String(raw.password || raw['パスワード'] || '').trim();
    if (!empNo || !password) continue;
    const rawAuthority = String(raw.authority || raw['権限'] || '').trim();
    const parsedAuthority = normalizeStaffAuthorityServer(rawAuthority);
    const rawRole = String(raw.role || raw['区分'] || '').trim();
    const fallbackLegacyRole = !rawRole && rawAuthority && !parsedAuthority ? rawAuthority : '';
    records.push({
      id: String(raw.id || '').trim(),
      employeeNumber: empNo,
      employmentStatus: String(raw.employmentStatus || raw['在籍状況'] || '在籍').trim(),
      lastName: String(raw.lastName || raw['姓'] || '').trim(),
      firstName: String(raw.firstName || raw['名'] || '').trim(),
      lastNameKana: String(raw.lastNameKana || raw['姓の読み仮名'] || '').trim(),
      firstNameKana: String(raw.firstNameKana || raw['名の読み仮名'] || '').trim(),
      department: String(raw.department || raw['所属'] || '').trim(),
      role: rawRole || fallbackLegacyRole,
      authority: parsedAuthority,
      responsibility: String(raw.responsibility || raw['担当'] || raw['職責'] || '').trim(),
      password,
    });
  }
  return records;
}

async function fetchGasDatabaseSnapshot(forceRefresh = false): Promise<GasDbSnapshotCache | null> {
  const target = getConfiguredGasTargetParams();
  if (!target) return null;

  const now = Date.now();
  if (
    !forceRefresh &&
    cachedGasDbSnapshot &&
    now - cachedGasDbSnapshot.fetchedAt < GAS_DB_FRESH_TTL_MS
  ) {
    return cachedGasDbSnapshot;
  }

  if (gasDbFetchInFlight && !forceRefresh) {
    return gasDbFetchInFlight;
  }

  const runFetch = async (): Promise<GasDbSnapshotCache | null> => {
    const url = new URL(target.baseUrl.toString());
    url.searchParams.set('action', 'load');
    if (target.spreadsheetUrl) url.searchParams.set('spreadsheetUrl', target.spreadsheetUrl);
    if (target.spreadsheetId) url.searchParams.set('spreadsheetId', target.spreadsheetId);
    if (target.folderId) url.searchParams.set('folderId', target.folderId);
    if (forceRefresh) url.searchParams.set('nocache', '1');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 22000);
    try {
      const res = await fetch(url.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        ok?: boolean;
        exists?: boolean;
        data?: Record<string, unknown> | null;
        existingSheets?: Record<string, boolean>;
      };
      if (!json || !json.ok) return null;

      const fetchedAt = Date.now();
      const snapshot: GasDbSnapshotCache = {
        fetchedAt,
        payload: {
          ok: true,
          exists: Boolean(json.exists && json.data),
          data: json.exists && json.data ? json.data : null,
          existingSheets:
            json.existingSheets && typeof json.existingSheets === 'object'
              ? json.existingSheets
              : undefined,
        },
      };
      cachedGasDbSnapshot = snapshot;

      const rawStaff = (json.data as { staff?: Array<Record<string, unknown>> } | null)?.staff;
      if (Array.isArray(rawStaff)) {
        cachedGasStaff = { fetchedAt, records: parseRawGasStaffArray(rawStaff) };
      }

      return snapshot;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const promise = runFetch().finally(() => {
    if (gasDbFetchInFlight === promise) {
      gasDbFetchInFlight = null;
    }
  });
  gasDbFetchInFlight = promise;
  return promise;
}

function warmGasDatabaseCacheInBackground(forceRefresh = false): void {
  if (!getConfiguredGasUrl()) return;
  const now = Date.now();
  if (
    !forceRefresh &&
    cachedGasDbSnapshot &&
    now - cachedGasDbSnapshot.fetchedAt < GAS_DB_FRESH_TTL_MS
  ) {
    return;
  }
  if (gasDbFetchInFlight && !forceRefresh) return;
  void fetchGasDatabaseSnapshot(forceRefresh).catch(() => {});
}

async function fetchStaffFromConfiguredGas(forceRefresh = false): Promise<GasStaffRecord[]> {
  const baseUrl = getConfiguredGasUrl();
  if (!baseUrl) return [];

  const now = Date.now();
  if (!forceRefresh && cachedGasStaff && now - cachedGasStaff.fetchedAt < GAS_STAFF_CACHE_TTL_MS) {
    return cachedGasStaff.records;
  }

  const spreadsheetUrl = (
    process.env.SPREADSHEET_URL ||
    process.env.VITE_SPREADSHEET_URL ||
    ''
  ).trim();
  const folderId = (
    process.env.DRIVE_FOLDER_ID ||
    process.env.VITE_DRIVE_FOLDER_ID ||
    ''
  ).trim();

  const tryFetchAction = async (actionName: 'loadStaff' | 'load'): Promise<GasStaffRecord[] | null> => {
    const url = new URL(baseUrl.toString());
    url.searchParams.set('action', actionName);
    if (spreadsheetUrl) url.searchParams.set('spreadsheetUrl', spreadsheetUrl);
    if (folderId) url.searchParams.set('folderId', folderId);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), actionName === 'loadStaff' ? 6000 : 12000);
    try {
      const res = await fetch(url.toString(), {
        method: 'GET',
        redirect: 'follow',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        ok?: boolean;
        staff?: Array<Record<string, unknown>>;
        data?: { staff?: Array<Record<string, unknown>> };
      };
      if (!json?.ok) return null;
      const rawStaff = Array.isArray(json.staff)
        ? json.staff
        : Array.isArray(json.data?.staff)
          ? json.data.staff
          : null;
      if (!rawStaff) return null;
      return parseRawGasStaffArray(rawStaff);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  // Prefer fast single-sheet staff endpoint first; fall back to full load for older GAS deployments
  const fastRecords = await tryFetchAction('loadStaff');
  if (fastRecords) {
    cachedGasStaff = { fetchedAt: now, records: fastRecords };
    return fastRecords;
  }

  const fullRecords = await tryFetchAction('load');
  if (fullRecords) {
    cachedGasStaff = { fetchedAt: now, records: fullRecords };
    return fullRecords;
  }

  return cachedGasStaff?.records || [];
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function isRateLimited(ip: string, now: number): boolean {
  const timestamps = failedAttemptsByIp.get(ip);
  if (!timestamps) return false;
  const recent = timestamps.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length === 0) {
    failedAttemptsByIp.delete(ip);
    return false;
  }
  failedAttemptsByIp.set(ip, recent);
  return recent.length >= RATE_LIMIT_MAX_ATTEMPTS;
}

function recordFailedAttempt(ip: string, now: number): void {
  const recent = (failedAttemptsByIp.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  recent.push(now);
  failedAttemptsByIp.set(ip, recent);
}

function clearFailedAttempts(ip: string): void {
  failedAttemptsByIp.delete(ip);
}

function constantTimeStringMatch(candidate: string, expected: string): boolean {
  // Compare fixed-length SHA-256 digests so timing does not leak passcode length
  const a = crypto.createHash('sha256').update(candidate, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

function hashPasscodeScrypt(passcode: string): ClaimedHash {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(passcode, salt, 64);
  return { salt, hash };
}

function verifyPasscodeScrypt(candidate: string, stored: ClaimedHash): boolean {
  const derived = crypto.scryptSync(candidate, stored.salt, 64);
  if (derived.length !== stored.hash.length) return false;
  return crypto.timingSafeEqual(derived, stored.hash);
}

function setNoStore(res: Response): void {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
}

function buildStaffSessionUser(record: {
  id: string;
  employeeNumber: string;
  lastName: string;
  firstName: string;
  lastNameKana: string;
  firstNameKana: string;
  department: string;
  role: string;
  authority?: string;
  responsibility: string;
}): AuthSessionUser {
  const fullName = `${record.lastName} ${record.firstName}`.trim();
  const normalizedAuth = normalizeStaffAuthorityServer(record.authority);
  return {
    authType: 'staff',
    accessMode: resolveAccessModeForStaff(record.employeeNumber, record.role, normalizedAuth),
    staffId: record.id || undefined,
    employeeNumber: record.employeeNumber,
    lastName: record.lastName,
    firstName: record.firstName,
    lastNameKana: record.lastNameKana,
    firstNameKana: record.firstNameKana,
    department: record.department,
    role: record.role,
    authority: normalizedAuth || undefined,
    responsibility: record.responsibility,
    displayName: fullName || `社員 ${record.employeeNumber}`,
  };
}

const ALLOWED_MEDIA_HOSTS = new Set([
  'drive.google.com',
  'drive.usercontent.google.com',
  'docs.google.com',
  'lh3.googleusercontent.com',
  'lh4.googleusercontent.com',
  'lh5.googleusercontent.com',
  'lh6.googleusercontent.com',
]);

function isAllowedMediaUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_MEDIA_HOSTS.has(host) || host.endsWith('.googleusercontent.com')) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchAllowedImage(targetUrl: URL, redirectsLeft = 4): Promise<globalThis.Response> {
  const upstream = await fetch(targetUrl.toString(), {
    method: 'GET',
    redirect: 'manual',
    headers: {
      'User-Agent': 'SeibiLogbookMediaProxy/1.0',
      Accept: 'image/*,*/*;q=0.8',
    },
  });

  if (upstream.status >= 300 && upstream.status < 400) {
    const location = upstream.headers.get('location');
    if (!location || redirectsLeft <= 0) {
      throw new Error('Too many redirects');
    }
    const nextUrl = isAllowedMediaUrl(new URL(location, targetUrl).toString());
    if (!nextUrl) {
      throw new Error('Redirect to disallowed host');
    }
    return fetchAllowedImage(nextUrl, redirectsLeft - 1);
  }

  return upstream;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use('/api/auth/staff-sync', express.json({ limit: '256kb' }));
  app.use('/api/user/table-prefs', express.json({ limit: '64kb' }));
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/config/runtime', (_req: Request, res: Response) => {
    setNoStore(res);
    res.json({
      ok: true,
      gasWebAppUrl: (process.env.GAS_WEB_APP_URL || process.env.VITE_GAS_WEB_APP_URL || '').trim(),
      spreadsheetUrl: (process.env.SPREADSHEET_URL || process.env.VITE_SPREADSHEET_URL || '').trim(),
      driveFolderId: (process.env.DRIVE_FOLDER_ID || process.env.VITE_DRIVE_FOLDER_ID || '').trim(),
      mediaFolderId: (process.env.MEDIA_FOLDER_ID || process.env.VITE_MEDIA_FOLDER_ID || '').trim(),
    });
  });

  app.get('/api/media/proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    const parsed = isAllowedMediaUrl(rawUrl);
    if (!parsed) {
      res.status(400).json({ ok: false, error: 'Unsupported media URL' });
      return;
    }

    try {
      const upstream = await fetchAllowedImage(parsed);
      if (!upstream.ok) {
        res.status(502).json({ ok: false, error: `Upstream returned ${upstream.status}` });
        return;
      }

      const contentType = upstream.headers.get('content-type') || '';
      if (!contentType.toLowerCase().startsWith('image/')) {
        res.status(415).json({ ok: false, error: 'Upstream response is not an image' });
        return;
      }

      const contentLength = Number(upstream.headers.get('content-length') || '0');
      const MAX_BYTES = 20 * 1024 * 1024;
      if (contentLength > MAX_BYTES) {
        res.status(413).json({ ok: false, error: 'Image too large' });
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > MAX_BYTES) {
        res.status(413).json({ ok: false, error: 'Image too large' });
        return;
      }

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(Buffer.from(arrayBuf));
    } catch {
      res.status(502).json({ ok: false, error: 'Failed to proxy image' });
    }
  });

  app.get('/api/gas/load', async (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    setNoStore(res);

    if (!getConfiguredGasUrl()) {
      res.status(503).json({
        ok: false,
        unconfigured: true,
        error: 'GAS URLがサーバーに設定されていません。',
      });
      return;
    }

    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const now = Date.now();

    if (!forceRefresh && cachedGasDbSnapshot) {
      const ageMs = now - cachedGasDbSnapshot.fetchedAt;
      if (ageMs < GAS_DB_FRESH_TTL_MS) {
        res.json({
          ...cachedGasDbSnapshot.payload,
          fromCache: true,
          stale: false,
          cacheAgeMs: ageMs,
        });
        return;
      }
      if (ageMs < GAS_DB_STALE_TTL_MS) {
        // Stale-while-revalidate: respond instantaneously and refresh cache in background
        warmGasDatabaseCacheInBackground(true);
        res.json({
          ...cachedGasDbSnapshot.payload,
          fromCache: true,
          stale: true,
          cacheAgeMs: ageMs,
        });
        return;
      }
    }

    const fresh = await fetchGasDatabaseSnapshot(forceRefresh);
    if (fresh) {
      res.json({
        ...fresh.payload,
        fromCache: false,
        stale: false,
        cacheAgeMs: 0,
      });
      return;
    }

    if (cachedGasDbSnapshot) {
      res.json({
        ...cachedGasDbSnapshot.payload,
        fromCache: true,
        stale: true,
        cacheAgeMs: Math.max(0, Date.now() - cachedGasDbSnapshot.fetchedAt),
      });
      return;
    }

    res.status(502).json({
      ok: false,
      error: 'スプレッドシートの読み込みに失敗しました。',
    });
  });

  app.post('/api/gas/cache-invalidate', (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    setNoStore(res);

    // Clear cached snapshots lazily without triggering a competing full 14-sheet GAS load
    // immediately after a write (prevents SpreadsheetApp lock contention during rapid edits).
    cachedGasDbSnapshot = null;
    cachedGasStaff = null;
    res.json({ ok: true });
  });

  app.get('/api/user/table-prefs', (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    setNoStore(res);

    const userKey = resolveSessionPrefsKey(session.user);
    const prefs = userTablePrefsStore.get(userKey) || {};
    res.json({ ok: true, prefs });
  });

  app.put('/api/user/table-prefs', (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    setNoStore(res);

    const rawPrefs = req.body?.prefs;
    if (!rawPrefs || typeof rawPrefs !== 'object' || Array.isArray(rawPrefs)) {
      res.status(400).json({ ok: false, error: '表設定の形式が正しくありません。' });
      return;
    }

    const userKey = resolveSessionPrefsKey(session.user);
    const sanitized = sanitizeServerTablePrefsMap(rawPrefs);
    const existing = userTablePrefsStore.get(userKey) || {};
    const merged = mergeServerTablePrefsMaps(existing, sanitized);
    userTablePrefsStore.set(userKey, merged);
    persistUserTablePrefsStore();
    res.json({ ok: true, prefs: merged });
  });

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    setNoStore(res);
    // Pre-warm GAS spreadsheet & staff cache in background while the user is on the login screen
    warmGasDatabaseCacheInBackground(false);
    const envPasscode = getEnvPasscode();
    const mode = envPasscode ? 'env' : claimedPasscodeHash ? 'claimed' : 'setup-required';
    res.json({
      ok: true,
      mode,
      staffAuthCount: localStaffAuthStore.size,
      gasConnected: Boolean(getConfiguredGasUrl()),
    });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    setNoStore(res);
    if (session.user.authType === 'staff' && session.user.employeeNumber) {
      const latest = localStaffAuthStore.get(
        normalizeEmployeeNumberKey(session.user.employeeNumber)
      );
      if (latest) {
        const nextMode = resolveAccessModeForStaff(
          latest.employeeNumber,
          latest.role,
          latest.authority
        );
        if (
          session.user.accessMode !== nextMode ||
          session.user.role !== latest.role ||
          session.user.authority !== (latest.authority || undefined) ||
          session.user.department !== latest.department
        ) {
          session.user = {
            ...session.user,
            role: latest.role,
            authority: latest.authority || undefined,
            department: latest.department,
            accessMode: nextMode,
          };
          persistSessions();
        }
      }
    }
    res.json({ ok: true, user: session.user });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    setNoStore(res);
    const bearer = getBearerToken(req);
    const cookieToken = getCookieValue(req, SESSION_COOKIE_NAME);
    if (!bearer && cookieToken && !passesSameOriginCsrfCheck(req)) {
      res.status(403).json({ ok: false, error: '不正なリクエスト元が検出されました。' });
      return;
    }
    let removed = false;
    if (bearer) {
      removed = activeSessionsByHash.delete(hashSessionToken(bearer)) || removed;
    }
    if (cookieToken) {
      removed = activeSessionsByHash.delete(hashSessionToken(cookieToken)) || removed;
    }
    if (removed) {
      persistSessions();
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/hash-password', (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    setNoStore(res);

    const raw = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (raw.length < 4 || raw.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'パスワードは4〜128文字で入力してください。',
      });
      return;
    }

    const hash = hashPasswordScryptString(raw);
    res.json({ ok: true, hash });
  });

  app.post('/api/auth/staff-sync', (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    setNoStore(res);

    const rawList = req.body?.staff;
    if (!Array.isArray(rawList) || rawList.length > 2000) {
      res.status(400).json({ ok: false, error: 'スタッフ一覧の形式が正しくありません。' });
      return;
    }

    const nextMap = new Map<string, StaffAuthRecord>();
    for (const entry of rawList) {
      if (!entry || typeof entry !== 'object') continue;
      const empNo = typeof entry.employeeNumber === 'string' ? entry.employeeNumber.trim() : '';
      const rawPw = typeof entry.password === 'string' ? entry.password.trim() : '';
      if (!empNo || empNo.length > 64 || !rawPw || rawPw.length > 256) continue;

      const key = normalizeEmployeeNumberKey(empNo);
      const existing = localStaffAuthStore.get(key);
      let passwordHash: string;
      if (isScryptHashString(rawPw)) {
        passwordHash = rawPw;
      } else if (existing && verifyStoredPassword(rawPw, existing.passwordHash)) {
        passwordHash = existing.passwordHash;
      } else {
        passwordHash = hashPasswordScryptString(rawPw);
      }

      const requestedAuthority = normalizeStaffAuthorityServer(entry.authority);
      // Prevent non-developer sessions from escalating an account to developer authority
      const safeAuthority: StaffAuthorityServer =
        requestedAuthority === '開発者' &&
        session.user.accessMode !== 'developer' &&
        existing?.authority !== '開発者'
          ? existing?.authority || '管理者'
          : requestedAuthority;

      nextMap.set(key, {
        id: typeof entry.id === 'string' ? entry.id.slice(0, 128) : '',
        employeeNumber: empNo,
        employmentStatus:
          typeof entry.employmentStatus === 'string'
            ? entry.employmentStatus.slice(0, 32)
            : '在籍',
        lastName: typeof entry.lastName === 'string' ? entry.lastName.slice(0, 64) : '',
        firstName: typeof entry.firstName === 'string' ? entry.firstName.slice(0, 64) : '',
        lastNameKana: typeof entry.lastNameKana === 'string' ? entry.lastNameKana.slice(0, 64) : '',
        firstNameKana:
          typeof entry.firstNameKana === 'string' ? entry.firstNameKana.slice(0, 64) : '',
        department: typeof entry.department === 'string' ? entry.department.slice(0, 128) : '',
        role: typeof entry.role === 'string' ? entry.role.slice(0, 64) : '',
        authority: safeAuthority,
        responsibility:
          typeof entry.responsibility === 'string' ? entry.responsibility.slice(0, 256) : '',
        passwordHash,
      });
    }

    localStaffAuthStore.clear();
    for (const [k, v] of nextMap.entries()) {
      localStaffAuthStore.set(k, v);
    }
    persistLocalStaffAuthStore();
    cachedGasStaff = null;

    let sessionsUpdated = false;
    for (const active of activeSessionsByHash.values()) {
      if (active.user.authType !== 'staff' || !active.user.employeeNumber) continue;
      const updated = localStaffAuthStore.get(
        normalizeEmployeeNumberKey(active.user.employeeNumber)
      );
      if (!updated) continue;
      const nextMode = resolveAccessModeForStaff(
        updated.employeeNumber,
        updated.role,
        updated.authority
      );
      if (
        active.user.accessMode !== nextMode ||
        active.user.role !== updated.role ||
        active.user.authority !== (updated.authority || undefined) ||
        active.user.department !== updated.department
      ) {
        active.user = {
          ...active.user,
          role: updated.role,
          authority: updated.authority || undefined,
          department: updated.department,
          accessMode: nextMode,
        };
        sessionsUpdated = true;
      }
    }
    if (sessionsUpdated) {
      persistSessions();
    }

    res.json({ ok: true, count: localStaffAuthStore.size });
  });

  app.post('/api/auth/staff-login', async (req: Request, res: Response) => {
    setNoStore(res);
    const rateKey = `staff:${getClientIp(req)}`;
    const now = Date.now();

    if (isRateLimited(rateKey, now)) {
      res.status(429).json({
        ok: false,
        error: 'ログイン試行回数が上限に達しました。しばらくしてから再試行してください。',
      });
      return;
    }

    const employeeNumber =
      typeof req.body?.employeeNumber === 'string' ? req.body.employeeNumber.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    if (!employeeNumber || employeeNumber.length > 64 || !password || password.length > 128) {
      res.status(400).json({
        ok: false,
        error: '社員番号とパスワードを入力してください。',
      });
      return;
    }

    const lookupKey = normalizeEmployeeNumberKey(employeeNumber);

    // 1. Check live Google Spreadsheet (via configured GAS URL) first when available
    let matchedGas: GasStaffRecord | undefined;
    if (getConfiguredGasUrl()) {
      const gasStaff = await fetchStaffFromConfiguredGas(false);
      matchedGas = gasStaff.find((s) => normalizeEmployeeNumberKey(s.employeeNumber) === lookupKey);
      if (!matchedGas || !verifyStoredPassword(password, matchedGas.password)) {
        const refreshed = await fetchStaffFromConfiguredGas(true);
        matchedGas = refreshed.find(
          (s) => normalizeEmployeeNumberKey(s.employeeNumber) === lookupKey
        );
      }
      if (
        matchedGas &&
        matchedGas.employmentStatus !== '退職' &&
        verifyStoredPassword(password, matchedGas.password)
      ) {
        clearFailedAttempts(rateKey);
        const created = createSession(buildStaffSessionUser(matchedGas));
        setSessionCookie(req, res, created.token);
        res.json({ ok: true, token: created.token, user: created.record.user });
        return;
      }
    }

    // 2. Check server-side staff auth store (populated via authenticated staff-sync)
    const localMatch = localStaffAuthStore.get(lookupKey);
    if (
      localMatch &&
      localMatch.employmentStatus !== '退職' &&
      verifyStoredPassword(password, localMatch.passwordHash)
    ) {
      clearFailedAttempts(rateKey);
      const created = createSession(buildStaffSessionUser(localMatch));
      setSessionCookie(req, res, created.token);
      res.json({ ok: true, token: created.token, user: created.record.user });
      return;
    }

    recordFailedAttempt(rateKey, now);
    res.status(401).json({
      ok: false,
      error: '社員番号またはパスワードが正しくありません。',
    });
  });

  app.post('/api/auth/setup', (req: Request, res: Response) => {
    setNoStore(res);
    if (getEnvPasscode() || claimedPasscodeHash) {
      res.status(409).json({
        ok: false,
        error: 'パスワードは既に設定されています。',
      });
      return;
    }

    const raw = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (raw.length < 4 || raw.length > 64) {
      res.status(400).json({
        ok: false,
        error: 'パスワードは4〜64文字で設定してください。',
      });
      return;
    }

    claimedPasscodeHash = hashPasscodeScrypt(raw);
    const created = createSession({
      authType: 'passcode',
      accessMode: 'developer',
      role: '管理者',
      displayName: '管理者（パスコード）',
    });
    setSessionCookie(req, res, created.token);
    res.json({ ok: true, mode: 'claimed', token: created.token, user: created.record.user });
  });

  app.post('/api/auth/verify', (req: Request, res: Response) => {
    setNoStore(res);
    const ip = getClientIp(req);
    const now = Date.now();

    if (isRateLimited(ip, now)) {
      res.status(429).json({
        ok: false,
        error: '試行回数が上限に達しました。しばらくしてから再試行してください。',
      });
      return;
    }

    const candidate = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!candidate || candidate.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'パスワードを入力してください。',
      });
      return;
    }

    const envPasscode = getEnvPasscode();
    if (envPasscode) {
      if (constantTimeStringMatch(candidate, envPasscode)) {
        clearFailedAttempts(ip);
        const created = createSession({
          authType: 'passcode',
          accessMode: 'developer',
          role: '管理者',
          displayName: '管理者（パスコード）',
        });
        setSessionCookie(req, res, created.token);
        res.json({ ok: true, token: created.token, user: created.record.user });
        return;
      }
      recordFailedAttempt(ip, now);
      res.status(401).json({
        ok: false,
        error: 'パスワードが正しくありません。',
      });
      return;
    }

    if (claimedPasscodeHash) {
      if (verifyPasscodeScrypt(candidate, claimedPasscodeHash)) {
        clearFailedAttempts(ip);
        const created = createSession({
          authType: 'passcode',
          accessMode: 'developer',
          role: '管理者',
          displayName: '管理者（パスコード）',
        });
        setSessionCookie(req, res, created.token);
        res.json({ ok: true, token: created.token, user: created.record.user });
        return;
      }
      recordFailedAttempt(ip, now);
      res.status(401).json({
        ok: false,
        error: 'パスワードが正しくありません。',
      });
      return;
    }

    res.status(400).json({
      ok: false,
      setupRequired: true,
      error: 'パスワードが未設定です。初回設定を行ってください。',
    });
  });

  app.get('/api/auth/gas-copy/status', (_req: Request, res: Response) => {
    setNoStore(res);
    res.json({ ok: true, configured: Boolean(getGasCopyPasscode()) });
  });

  app.post('/api/auth/gas-copy/verify', (req: Request, res: Response) => {
    const session = requireSession(req, res);
    if (!session) return;
    setNoStore(res);

    if (session.user.accessMode !== 'developer') {
      res.status(403).json({
        ok: false,
        error: '開発者モードでのみ実行できます。',
      });
      return;
    }

    const rateKey = `gas:${getClientIp(req)}`;
    const now = Date.now();

    if (isRateLimited(rateKey, now)) {
      res.status(429).json({
        ok: false,
        error: '試行回数が上限に達しました。しばらくしてから再試行してください。',
      });
      return;
    }

    const expected = getGasCopyPasscode();
    if (!expected) {
      res.status(503).json({
        ok: false,
        unconfigured: true,
        error: 'GASコピー用パスワード（GAS_COPY_PASSCODE）がシークレットに未設定です。',
      });
      return;
    }

    const candidate = typeof req.body?.passcode === 'string' ? req.body.passcode.trim() : '';
    if (!candidate || candidate.length > 128) {
      res.status(400).json({
        ok: false,
        error: 'パスワードを入力してください。',
      });
      return;
    }

    if (constantTimeStringMatch(candidate, expected)) {
      clearFailedAttempts(rateKey);
      res.json({ ok: true });
      return;
    }

    recordFailedAttempt(rateKey, now);
    res.status(401).json({
      ok: false,
      error: 'パスワードが正しくありません。',
    });
  });

  const httpServer = http.createServer(app);

  if (!IS_PROD) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: disableHmr ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ ok: false, error: 'Not found' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
    // Warm the GAS spreadsheet snapshot right at server startup so first browser load is instant
    warmGasDatabaseCacheInBackground(false);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

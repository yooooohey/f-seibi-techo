import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AuthSessionUser,
  fetchUserTablePrefsFromServer,
  saveUserTablePrefsToServer,
  SyncedTablePrefsEntry,
  UserTablePrefsMap,
} from '../services/authApi';
import { StaffMember } from '../types';

export type StoredTablePrefs = SyncedTablePrefsEntry;

const STORAGE_PREFIX_V2 = 'seibi_table_prefs_v2:';
const MAX_TABLES = 50;
const MAX_COLUMNS_PER_TABLE = 60;
const MIN_COL_WIDTH = 40;
const MAX_COL_WIDTH = 1200;

export function resolveUserPrefsKey(user: AuthSessionUser | null | undefined): string {
  if (!user) return 'guest';
  if (user.authType === 'passcode') return 'passcode';
  if (user.employeeNumber && user.employeeNumber.trim()) {
    return `staff:${user.employeeNumber.trim().toLowerCase()}`;
  }
  if (user.staffId && user.staffId.trim()) {
    return `id:${user.staffId.trim()}`;
  }
  return `user:${(user.displayName || 'guest').trim().toLowerCase()}`;
}

export function sanitizeTablePrefsEntry(raw: unknown): StoredTablePrefs | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const out: StoredTablePrefs = {};

  if (Array.isArray(src.order)) {
    const order: string[] = [];
    const seen = new Set<string>();
    for (const item of src.order) {
      if (typeof item !== 'string') continue;
      const trimmed = item.trim();
      if (!trimmed || trimmed.length > 64 || seen.has(trimmed)) continue;
      seen.add(trimmed);
      order.push(trimmed);
      if (order.length >= MAX_COLUMNS_PER_TABLE) break;
    }
    if (order.length > 0) {
      out.order = order;
    }
  }

  if (src.widths && typeof src.widths === 'object' && !Array.isArray(src.widths)) {
    const widths: Record<string, number> = {};
    let count = 0;
    for (const [colId, val] of Object.entries(src.widths as Record<string, unknown>)) {
      if (count >= MAX_COLUMNS_PER_TABLE) break;
      const key = colId.trim();
      if (!key || key.length > 64) continue;
      const num = typeof val === 'number' ? val : Number(val);
      if (!Number.isFinite(num)) continue;
      widths[key] = Math.max(MIN_COL_WIDTH, Math.min(MAX_COL_WIDTH, Math.round(num)));
      count += 1;
    }
    if (Object.keys(widths).length > 0) {
      out.widths = widths;
    }
  }

  if (src.sort === null) {
    out.sort = null;
  } else if (src.sort && typeof src.sort === 'object' && !Array.isArray(src.sort)) {
    const sortObj = src.sort as Record<string, unknown>;
    const columnId = typeof sortObj.columnId === 'string' ? sortObj.columnId.trim() : '';
    const direction = sortObj.direction === 'desc' ? 'desc' : sortObj.direction === 'asc' ? 'asc' : null;
    if (columnId && columnId.length <= 64 && direction) {
      out.sort = { columnId, direction };
    }
  }

  if (typeof src.updatedAt === 'string' && src.updatedAt.trim().length > 0 && src.updatedAt.length <= 64) {
    out.updatedAt = src.updatedAt.trim();
  }

  return out;
}

export function sanitizeTablePrefsMap(raw: unknown): UserTablePrefsMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: UserTablePrefsMap = {};
  let count = 0;
  for (const [tableId, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_TABLES) break;
    const key = tableId.trim();
    if (!key || key.length > 80) continue;
    const sanitized = sanitizeTablePrefsEntry(entry);
    if (sanitized) {
      result[key] = sanitized;
      count += 1;
    }
  }
  return result;
}

export function parseTablePrefsJson(raw?: string): UserTablePrefsMap {
  if (!raw || !raw.trim()) return {};
  try {
    return sanitizeTablePrefsMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function getEntryTimestamp(entry?: StoredTablePrefs): number {
  if (!entry?.updatedAt) return 0;
  const parsed = Date.parse(entry.updatedAt);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function mergeTablePrefsMaps(
  base: UserTablePrefsMap,
  incoming: UserTablePrefsMap
): UserTablePrefsMap {
  const merged: UserTablePrefsMap = { ...base };
  for (const [tableId, incEntry] of Object.entries(incoming)) {
    const baseEntry = merged[tableId];
    if (!baseEntry) {
      merged[tableId] = incEntry;
      continue;
    }
    const baseTs = getEntryTimestamp(baseEntry);
    const incTs = getEntryTimestamp(incEntry);
    if (incTs > baseTs) {
      merged[tableId] = incEntry;
    } else if (incTs === baseTs && incTs === 0) {
      // Neither has a timestamp; prefer incoming if it has more data
      const baseHasData = Boolean(baseEntry.order?.length || baseEntry.widths || baseEntry.sort);
      if (!baseHasData) {
        merged[tableId] = incEntry;
      }
    }
  }
  return merged;
}

export function serializeTablePrefsMap(map: UserTablePrefsMap): string {
  const keys = Object.keys(map).sort();
  if (keys.length === 0) return '';
  const ordered: UserTablePrefsMap = {};
  for (const k of keys) {
    ordered[k] = map[k];
  }
  return JSON.stringify(ordered);
}

function loadLocalUserPrefs(userKey: string): UserTablePrefsMap {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX_V2}${userKey}`);
    if (!raw) return {};
    return sanitizeTablePrefsMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function saveLocalUserPrefs(userKey: string, map: UserTablePrefsMap): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX_V2}${userKey}`, JSON.stringify(map));
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

function findMatchingStaffMember(
  user: AuthSessionUser | null | undefined,
  staffList: StaffMember[]
): StaffMember | undefined {
  if (!user || user.authType !== 'staff') return undefined;
  const empKey = (user.employeeNumber || '').trim().toLowerCase();
  if (empKey) {
    const byEmp = staffList.find(
      (s) => (s.employeeNumber || '').trim().toLowerCase() === empKey
    );
    if (byEmp) return byEmp;
  }
  if (user.staffId) {
    return staffList.find((s) => s.id === user.staffId);
  }
  return undefined;
}

interface TablePrefsContextValue {
  userKey: string;
  getTablePrefs: (tableId: string) => StoredTablePrefs;
  setTablePrefs: (
    tableId: string,
    updater: (prev: StoredTablePrefs) => StoredTablePrefs
  ) => void;
}

const TablePrefsContext = createContext<TablePrefsContextValue | null>(null);

interface TablePrefsProviderProps {
  currentUser: AuthSessionUser | null;
  staffList: StaffMember[];
  onPersistStaffTablePrefs?: (staffId: string, serializedPrefs: string) => void;
  children: React.ReactNode;
}

export const TablePrefsProvider: React.FC<TablePrefsProviderProps> = ({
  currentUser,
  staffList,
  onPersistStaffTablePrefs,
  children,
}) => {
  const userKey = useMemo(() => resolveUserPrefsKey(currentUser), [currentUser]);
  const matchedStaff = useMemo(
    () => findMatchingStaffMember(currentUser, staffList),
    [currentUser, staffList]
  );
  const matchedStaffId = matchedStaff?.id;
  const matchedStaffPrefsRaw = matchedStaff?.tablePrefs || '';

  const [prefsMap, setPrefsMap] = useState<UserTablePrefsMap>(() => {
    const local = loadLocalUserPrefs(userKey);
    const fromStaff = parseTablePrefsJson(matchedStaffPrefsRaw);
    return mergeTablePrefsMaps(local, fromStaff);
  });

  const prefsMapRef = useRef<UserTablePrefsMap>(prefsMap);
  prefsMapRef.current = prefsMap;

  const userKeyRef = useRef<string>(userKey);
  const serverSaveTimerRef = useRef<number | null>(null);
  const staffSaveTimerRef = useRef<number | null>(null);

  const scheduleServerSync = useCallback((nextMap: UserTablePrefsMap) => {
    if (serverSaveTimerRef.current) {
      window.clearTimeout(serverSaveTimerRef.current);
    }
    serverSaveTimerRef.current = window.setTimeout(() => {
      serverSaveTimerRef.current = null;
      saveUserTablePrefsToServer(nextMap).catch(() => {});
    }, 350);
  }, []);

  const scheduleStaffSheetSync = useCallback(
    (staffId: string | undefined, nextMap: UserTablePrefsMap, currentSheetRaw: string) => {
      if (!staffId || !onPersistStaffTablePrefs) return;
      const serialized = serializeTablePrefsMap(nextMap);
      if (serialized === currentSheetRaw) return;
      if (staffSaveTimerRef.current) {
        window.clearTimeout(staffSaveTimerRef.current);
      }
      staffSaveTimerRef.current = window.setTimeout(() => {
        staffSaveTimerRef.current = null;
        onPersistStaffTablePrefs(staffId, serialized);
      }, 900);
    },
    [onPersistStaffTablePrefs]
  );

  // Switch active preferences cleanly when logged-in user changes and fetch from server
  useEffect(() => {
    userKeyRef.current = userKey;
    if (serverSaveTimerRef.current) {
      window.clearTimeout(serverSaveTimerRef.current);
      serverSaveTimerRef.current = null;
    }
    if (staffSaveTimerRef.current) {
      window.clearTimeout(staffSaveTimerRef.current);
      staffSaveTimerRef.current = null;
    }

    const local = loadLocalUserPrefs(userKey);
    const fromStaff = parseTablePrefsJson(matchedStaffPrefsRaw);
    const initialMerged = mergeTablePrefsMaps(local, fromStaff);
    prefsMapRef.current = initialMerged;
    setPrefsMap(initialMerged);
    saveLocalUserPrefs(userKey, initialMerged);

    if (!currentUser) return;

    let cancelled = false;
    fetchUserTablePrefsFromServer().then((res) => {
      if (cancelled || userKeyRef.current !== userKey) return;
      if (!res.ok || !res.prefs) {
        // If server has no record yet but we have local/staff prefs, push them up
        if (Object.keys(prefsMapRef.current).length > 0) {
          saveUserTablePrefsToServer(prefsMapRef.current).catch(() => {});
        }
        return;
      }

      const serverPrefs = sanitizeTablePrefsMap(res.prefs);
      const current = prefsMapRef.current;
      const merged = mergeTablePrefsMaps(current, serverPrefs);
      const mergedSig = serializeTablePrefsMap(merged);
      const currentSig = serializeTablePrefsMap(current);
      const serverSig = serializeTablePrefsMap(serverPrefs);

      if (mergedSig !== currentSig) {
        prefsMapRef.current = merged;
        setPrefsMap(merged);
        saveLocalUserPrefs(userKey, merged);
      }

      if (mergedSig !== serverSig && Object.keys(merged).length > 0) {
        saveUserTablePrefsToServer(merged).catch(() => {});
      }

      if (matchedStaffId && mergedSig !== matchedStaffPrefsRaw && mergedSig.length > 0) {
        scheduleStaffSheetSync(matchedStaffId, merged, matchedStaffPrefsRaw);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [userKey, currentUser]);

  // Merge updates pulled from Google Sheets (スタッフシート) into the logged-in user's preferences
  useEffect(() => {
    if (!currentUser || !matchedStaffPrefsRaw) return;
    const fromStaff = parseTablePrefsJson(matchedStaffPrefsRaw);
    if (Object.keys(fromStaff).length === 0) return;

    const current = prefsMapRef.current;
    const merged = mergeTablePrefsMaps(current, fromStaff);
    const mergedSig = serializeTablePrefsMap(merged);
    const currentSig = serializeTablePrefsMap(current);

    if (mergedSig !== currentSig) {
      prefsMapRef.current = merged;
      setPrefsMap(merged);
      saveLocalUserPrefs(userKey, merged);
      scheduleServerSync(merged);
    }
  }, [currentUser, userKey, matchedStaffPrefsRaw, scheduleServerSync]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (serverSaveTimerRef.current) window.clearTimeout(serverSaveTimerRef.current);
      if (staffSaveTimerRef.current) window.clearTimeout(staffSaveTimerRef.current);
    };
  }, []);

  const getTablePrefs = useCallback(
    (tableId: string): StoredTablePrefs => {
      return prefsMap[tableId] || {};
    },
    [prefsMap]
  );

  const setTablePrefs = useCallback(
    (tableId: string, updater: (prev: StoredTablePrefs) => StoredTablePrefs) => {
      const prevEntry = prefsMapRef.current[tableId] || {};
      const updatedRaw = updater(prevEntry);
      const sanitizedEntry = sanitizeTablePrefsEntry({
        ...updatedRaw,
        updatedAt: new Date().toISOString(),
      }) || { updatedAt: new Date().toISOString() };

      const nextMap: UserTablePrefsMap = {
        ...prefsMapRef.current,
        [tableId]: sanitizedEntry,
      };
      prefsMapRef.current = nextMap;
      setPrefsMap(nextMap);
      saveLocalUserPrefs(userKey, nextMap);

      if (currentUser) {
        scheduleServerSync(nextMap);
        scheduleStaffSheetSync(matchedStaffId, nextMap, matchedStaffPrefsRaw);
      }
    },
    [
      userKey,
      currentUser,
      matchedStaffId,
      matchedStaffPrefsRaw,
      scheduleServerSync,
      scheduleStaffSheetSync,
    ]
  );

  const value = useMemo<TablePrefsContextValue>(
    () => ({
      userKey,
      getTablePrefs,
      setTablePrefs,
    }),
    [userKey, getTablePrefs, setTablePrefs]
  );

  return <TablePrefsContext.Provider value={value}>{children}</TablePrefsContext.Provider>;
};

export function useTablePrefsContext(): TablePrefsContextValue | null {
  return useContext(TablePrefsContext);
}

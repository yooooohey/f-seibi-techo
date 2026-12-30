import { getStaffFullName, StaffMember } from '../types';
import { buildIdLookup, normalizeIdKey } from './idLookup';

export const RECREATION_DEPARTMENT_NAME = 'レクリエーション課';
export const DEFAULT_REVIEWER_NAME = '松井 としえ';

export function resolveDefaultReviewer(staff: StaffMember[]): {
  staffId: string;
  name: string;
} {
  const targetCompact = DEFAULT_REVIEWER_NAME.replace(/\s+/g, '');
  const matched =
    staff.find((s) => {
      if (s.hidden || s.employmentStatus === '退職') return false;
      const full = getStaffFullName(s).replace(/\s+/g, '');
      return full === targetCompact;
    }) ||
    staff.find((s) => {
      const full = getStaffFullName(s).replace(/\s+/g, '');
      return full === targetCompact;
    });

  if (matched) {
    return {
      staffId: matched.id,
      name: getStaffFullName(matched) || DEFAULT_REVIEWER_NAME,
    };
  }
  return {
    staffId: '',
    name: DEFAULT_REVIEWER_NAME,
  };
}

export function isActiveStaff(staff: Pick<StaffMember, 'employmentStatus' | 'hidden'>): boolean {
  return !staff.hidden && staff.employmentStatus === '在籍';
}

export function isRecreationDepartment(staff: Pick<StaffMember, 'department'>): boolean {
  const dept = (staff.department || '').replace(/\s+/g, '').trim();
  return dept.includes(RECREATION_DEPARTMENT_NAME);
}

export function isAdminOrFullTimeRole(role?: string): boolean {
  return parseCommaTokens(role).some((tok) => {
    const normalized = tok.replace(/\s+/g, '').trim();
    return normalized.includes('管理者') || normalized.includes('正社員');
  });
}

/** 担当者候補: 在籍中 かつ レクリエーション課（非表示除外） */
export function isEligibleAssignee(
  staff: Pick<StaffMember, 'employmentStatus' | 'department' | 'hidden'>
): boolean {
  return isActiveStaff(staff) && isRecreationDepartment(staff);
}

/** 確認者候補: 在籍中 かつ レクリエーション課 かつ 権限が管理者または正社員（非表示除外） */
export function isEligibleReviewer(
  staff: Pick<StaffMember, 'employmentStatus' | 'department' | 'role' | 'hidden'>
): boolean {
  return isActiveStaff(staff) && isRecreationDepartment(staff) && isAdminOrFullTimeRole(staff.role);
}

export function filterAssigneeCandidates(
  staff: StaffMember[],
  selectedIds?: Iterable<string>
): StaffMember[] {
  const selectedKeySet = new Set<string>();
  if (selectedIds) {
    for (const id of selectedIds) {
      const k = normalizeIdKey(id);
      if (k) selectedKeySet.add(k);
    }
  }
  return staff.filter(
    (s) => isEligibleAssignee(s) || selectedKeySet.has(normalizeIdKey(s.id))
  );
}

export function filterReviewerCandidates(
  staff: StaffMember[],
  selectedStaffId?: string,
  selectedName?: string
): StaffMember[] {
  const selIdKey = normalizeIdKey(selectedStaffId || '');
  const selNameKey = normalizeIdKey(selectedName || '');
  return staff.filter((s) => {
    if (isEligibleReviewer(s)) return true;
    if (selIdKey && normalizeIdKey(s.id) === selIdKey) return true;
    if (selNameKey) {
      const fullKey = normalizeIdKey(getStaffFullName(s));
      const compactKey = normalizeIdKey(`${s.lastName || ''}${s.firstName || ''}`);
      if (fullKey === selNameKey || compactKey === selNameKey) return true;
    }
    return false;
  });
}

/**
 * Split a comma-separated string (ASCII comma, Japanese ideographic comma, or full-width comma)
 * into trimmed, deduplicated tokens preserving original order.
 */
export function parseCommaTokens(raw?: string): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  raw
    .split(/[,、，]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((token) => {
      const key = normalizeIdKey(token);
      if (key && !seen.has(key)) {
        seen.add(key);
        out.push(token);
      }
    });
  return out;
}

export function formatCommaIds(ids: string[]): string | undefined {
  const cleaned = parseCommaTokens(ids.join(','));
  return cleaned.length > 0 ? cleaned.join(',') : undefined;
}

export function formatCommaNames(names: string[]): string | undefined {
  const cleaned = parseCommaTokens(names.join(','));
  return cleaned.length > 0 ? cleaned.join(', ') : undefined;
}

export function buildStaffLookup(staff: StaffMember[]): (raw: string) => StaffMember | undefined {
  return buildIdLookup(
    staff,
    (s) => s.id,
    (s) => {
      const full = getStaffFullName(s);
      const compact = `${s.lastName || ''}${s.firstName || ''}`.trim();
      return [full, compact, s.qrCode || ''].filter(Boolean);
    }
  );
}

export interface ParsedMultiStaffSelection {
  selectedIds: string[];
  customNames: string[];
}

/**
 * Resolve comma-separated staff IDs and/or display names into matched staff IDs
 * plus any remaining custom/unlisted assignee names.
 */
export function parseMultiStaffSelection(
  staff: StaffMember[],
  rawStaffIds?: string,
  rawFallbackNames?: string
): ParsedMultiStaffSelection {
  const lookup = buildStaffLookup(staff);
  const selectedIds: string[] = [];
  const selectedKeySet = new Set<string>();
  const customNames: string[] = [];
  const customKeySet = new Set<string>();

  const pushStaff = (member: StaffMember) => {
    const k = normalizeIdKey(member.id);
    if (!selectedKeySet.has(k)) {
      selectedKeySet.add(k);
      selectedIds.push(member.id);
    }
  };

  const pushCustom = (name: string) => {
    const k = normalizeIdKey(name);
    if (k && !customKeySet.has(k)) {
      customKeySet.add(k);
      customNames.push(name);
    }
  };

  const idTokens = parseCommaTokens(rawStaffIds);
  idTokens.forEach((token) => {
    const matched = lookup(token);
    if (matched) {
      pushStaff(matched);
    }
  });

  const nameTokens = parseCommaTokens(rawFallbackNames);
  nameTokens.forEach((token) => {
    const matched = lookup(token);
    if (matched) {
      pushStaff(matched);
    } else {
      pushCustom(token);
    }
  });

  return { selectedIds, customNames };
}

/**
 * Format comma-separated staff IDs and/or fallback names into a live display string
 * ("佐藤 健, 鈴木 一郎"). Unmatched raw staff IDs are never leaked to the UI.
 */
export function resolveMultiStaffLabel(
  staff: StaffMember[],
  rawStaffIds?: string,
  rawFallbackNames?: string
): string {
  const { selectedIds, customNames } = parseMultiStaffSelection(
    staff,
    rawStaffIds,
    rawFallbackNames
  );
  const byId = new Map<string, StaffMember>();
  staff.forEach((s) => byId.set(s.id, s));

  const labels: string[] = [];
  const seen = new Set<string>();

  selectedIds.forEach((id) => {
    const member = byId.get(id);
    const full = member ? getStaffFullName(member) : '';
    const key = normalizeIdKey(full);
    if (full && key && !seen.has(key)) {
      seen.add(key);
      labels.push(full);
    }
  });

  customNames.forEach((name) => {
    const key = normalizeIdKey(name);
    if (key && !seen.has(key)) {
      seen.add(key);
      labels.push(name);
    }
  });

  return labels.join(', ');
}

/**
 * Serialize selected staff IDs + optional free-text comma-separated names into
 * comma-separated IDs (for relational linking) and comma-separated display names.
 */
export function serializeMultiStaff(
  staff: StaffMember[],
  selectedIds: string[],
  customText: string
): { staffIds?: string; displayNames?: string } {
  const lookup = buildStaffLookup(staff);
  const byId = new Map<string, StaffMember>();
  staff.forEach((s) => byId.set(s.id, s));

  const finalIds: string[] = [];
  const seenIds = new Set<string>();
  const customNames: string[] = [];
  const seenCustom = new Set<string>();

  selectedIds.forEach((id) => {
    const member = byId.get(id) || lookup(id);
    if (member) {
      const k = normalizeIdKey(member.id);
      if (!seenIds.has(k)) {
        seenIds.add(k);
        finalIds.push(member.id);
      }
    }
  });

  parseCommaTokens(customText).forEach((token) => {
    const matched = lookup(token);
    if (matched) {
      const k = normalizeIdKey(matched.id);
      if (!seenIds.has(k)) {
        seenIds.add(k);
        finalIds.push(matched.id);
      }
    } else {
      const k = normalizeIdKey(token);
      if (k && !seenCustom.has(k)) {
        seenCustom.add(k);
        customNames.push(token);
      }
    }
  });

  const displayList: string[] = [];
  const seenNames = new Set<string>();
  finalIds.forEach((id) => {
    const member = byId.get(id);
    const name = member ? getStaffFullName(member) : '';
    const k = normalizeIdKey(name);
    if (name && k && !seenNames.has(k)) {
      seenNames.add(k);
      displayList.push(name);
    }
  });
  customNames.forEach((name) => {
    const k = normalizeIdKey(name);
    if (k && !seenNames.has(k)) {
      seenNames.add(k);
      displayList.push(name);
    }
  });

  return {
    staffIds: finalIds.length > 0 ? finalIds.join(',') : undefined,
    displayNames: displayList.length > 0 ? displayList.join(', ') : undefined,
  };
}

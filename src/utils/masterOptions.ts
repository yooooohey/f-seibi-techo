import {
  MASTER_OPTION_GROUPS,
  MasterOptionGroup,
  MasterOptionGroupMeta,
  MasterOptionItem,
  SeibiDatabase,
} from '../types';
import { parseCommaTokens } from './staffList';

const GROUP_META_MAP = new Map<MasterOptionGroup, MasterOptionGroupMeta>(
  MASTER_OPTION_GROUPS.map((meta) => [meta.group, meta])
);

const SHEET_LABEL_TO_GROUP: Record<string, MasterOptionGroup> = {
  // staff_responsibility
  staff_responsibility: 'staff_responsibility',
  'スタッフ担当': 'staff_responsibility',
  'スタッフ一覧 担当': 'staff_responsibility',
  'スタッフ：担当': 'staff_responsibility',
  'スタッフ:担当': 'staff_responsibility',
  '担当': 'staff_responsibility',
  'スタッフ職責': 'staff_responsibility',
  'スタッフ一覧 職責': 'staff_responsibility',
  'スタッフ：職責': 'staff_responsibility',
  'スタッフ:職責': 'staff_responsibility',
  '職責': 'staff_responsibility',
  // inspection_timing
  inspection_timing: 'inspection_timing',
  '点検タイミング': 'inspection_timing',
  '点検項目一覧 タイミング': 'inspection_timing',
  '点検項目：タイミング': 'inspection_timing',
  '点検項目:タイミング': 'inspection_timing',
  'タイミング': 'inspection_timing',
  // inspection_category
  inspection_category: 'inspection_category',
  '点検区分': 'inspection_category',
  '点検項目一覧 区分': 'inspection_category',
  '点検項目：区分': 'inspection_category',
  '点検項目:区分': 'inspection_category',
  // facility_category
  facility_category: 'facility_category',
  '施設区分': 'facility_category',
  '施設一覧 区分': 'facility_category',
  '施設：区分': 'facility_category',
  '施設:区分': 'facility_category',
  // fixture_category
  fixture_category: 'fixture_category',
  '什器区分': 'fixture_category',
  '什器一覧 区分': 'fixture_category',
  '什器：区分': 'fixture_category',
  '什器:区分': 'fixture_category',
  // fixture_location
  fixture_location: 'fixture_location',
  '什器場所': 'fixture_location',
  '什器一覧 場所': 'fixture_location',
  '什器：場所': 'fixture_location',
  '什器:場所': 'fixture_location',
  // other_category
  other_category: 'other_category',
  '他区分': 'other_category',
  '他一覧 区分': 'other_category',
  '他：区分': 'other_category',
  '他:区分': 'other_category',
  // other_location
  other_location: 'other_location',
  '他場所': 'other_location',
  '他一覧 場所': 'other_location',
  '他：場所': 'other_location',
  '他:場所': 'other_location',
};

export function getMasterOptionGroupMeta(group: MasterOptionGroup): MasterOptionGroupMeta {
  return GROUP_META_MAP.get(group) || MASTER_OPTION_GROUPS[0];
}

export function normalizeMasterOptionGroup(raw: string | undefined | null): MasterOptionGroup | null {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;
  if (SHEET_LABEL_TO_GROUP[cleaned]) return SHEET_LABEL_TO_GROUP[cleaned];
  const lower = cleaned.toLowerCase();
  if (SHEET_LABEL_TO_GROUP[lower]) return SHEET_LABEL_TO_GROUP[lower];
  return null;
}

export function buildDefaultMasterOptions(nowIso = new Date().toISOString()): MasterOptionItem[] {
  const out: MasterOptionItem[] = [];
  MASTER_OPTION_GROUPS.forEach((meta) => {
    meta.defaultValues.forEach((label, idx) => {
      out.push({
        id: `mopt-${meta.group}-${String(idx + 1).padStart(2, '0')}`,
        group: meta.group,
        label,
        remarks: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });
  });
  return out;
}

export function getOptionsForGroup(
  masterOptions: MasterOptionItem[] | undefined,
  group: MasterOptionGroup,
  extraExistingValues: Array<string | undefined | null> = []
): string[] {
  const allForGroup = (masterOptions || []).filter((item) => item.group === group);
  const managedVisible = allForGroup
    .filter((item) => !item.hidden && item.label.trim())
    .map((item) => item.label.trim());

  const baseList =
    allForGroup.length > 0
      ? managedVisible
      : getMasterOptionGroupMeta(group).defaultValues;

  const seen = new Set<string>();
  const result: string[] = [];
  const pushUnique = (val: string | undefined | null) => {
    const trimmed = String(val || '').trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(trimmed);
  };

  baseList.forEach(pushUnique);
  extraExistingValues.forEach(pushUnique);
  return result;
}

export function collectMissingMasterOptionsFromDatabase(
  db: Pick<SeibiDatabase, 'staff' | 'inspections' | 'facilities' | 'fixtures' | 'otherItems' | 'masterOptions'>,
  targetGroup?: MasterOptionGroup
): MasterOptionItem[] {
  const nowIso = new Date().toISOString();
  const current = db.masterOptions || [];
  const existingKeys = new Set(
    current.map((m) => `${m.group}::${m.label.trim().toLowerCase()}`)
  );

  const candidatesByGroup: Record<MasterOptionGroup, string[]> = {
    staff_responsibility: [],
    inspection_timing: [],
    inspection_category: [],
    facility_category: [],
    fixture_category: [],
    fixture_location: [],
    other_category: [],
    other_location: [],
  };

  // Seed default suggestions first if that group currently has zero managed rows
  MASTER_OPTION_GROUPS.forEach((meta) => {
    const hasAnyForGroup = current.some((m) => m.group === meta.group);
    if (!hasAnyForGroup) {
      candidatesByGroup[meta.group].push(...meta.defaultValues);
    }
  });

  (db.staff || []).forEach((s) => {
    if (s.hidden) return;
    parseCommaTokens(s.responsibility).forEach((tok) => {
      candidatesByGroup.staff_responsibility.push(tok);
    });
  });

  (db.inspections || []).forEach((it) => {
    if (it.hidden) return;
    if (it.timing?.trim()) candidatesByGroup.inspection_timing.push(it.timing.trim());
    if (it.category?.trim()) candidatesByGroup.inspection_category.push(it.category.trim());
  });

  (db.facilities || []).forEach((f) => {
    if (f.hidden) return;
    if (f.category?.trim()) candidatesByGroup.facility_category.push(f.category.trim());
  });

  (db.fixtures || []).forEach((fx) => {
    if (fx.hidden) return;
    if (fx.category?.trim()) candidatesByGroup.fixture_category.push(fx.category.trim());
    if (fx.location?.trim()) candidatesByGroup.fixture_location.push(fx.location.trim());
  });

  (db.otherItems || []).forEach((o) => {
    if (o.hidden) return;
    if (o.category?.trim()) candidatesByGroup.other_category.push(o.category.trim());
    if (o.location?.trim()) candidatesByGroup.other_location.push(o.location.trim());
  });

  const groupsToScan: MasterOptionGroup[] = targetGroup
    ? [targetGroup]
    : MASTER_OPTION_GROUPS.map((m) => m.group);

  const additions: MasterOptionItem[] = [];
  groupsToScan.forEach((group) => {
    candidatesByGroup[group].forEach((raw) => {
      const label = raw.trim();
      if (!label) return;
      const key = `${group}::${label.toLowerCase()}`;
      if (existingKeys.has(key)) return;
      existingKeys.add(key);
      additions.push({
        id: `mopt-${group}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        group,
        label,
        remarks: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    });
  });

  return additions;
}

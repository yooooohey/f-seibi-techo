import {
  FacilityItem,
  FixtureItem,
  getAssetCallName,
  MaintenanceAsset,
  OtherEquipmentItem,
  SeibiDatabase,
} from '../types';
import { buildIdLookup, idsEqual, normalizeIdKey, numericCanonicalKey } from './idLookup';

export type TargetCategory = '施設' | '什器' | '車両' | '船舶' | '他';

export const TARGET_CATEGORIES: TargetCategory[] = ['施設', '什器', '車両', '船舶', '他'];

export interface SelectableTarget {
  id: string;
  category: TargetCategory;
  name: string;
  sublabel?: string;
  searchAliases?: string[];
  hidden?: boolean;
  thumbnailMediaId?: string;
  thumbnailUrl?: string;
  asset?: MaintenanceAsset;
}

export interface AllTargetSources {
  assets?: MaintenanceAsset[];
  facilities?: FacilityItem[];
  fixtures?: FixtureItem[];
  otherItems?: OtherEquipmentItem[];
}

export function buildAllTargets(sources: AllTargetSources): SelectableTarget[] {
  const out: SelectableTarget[] = [];

  (sources.facilities || []).forEach((f) => {
    out.push({
      id: f.id,
      category: '施設',
      name: f.name,
      sublabel: [f.category, f.location].filter(Boolean).join(' · ') || undefined,
      searchAliases: [f.category, f.location].filter(Boolean),
      hidden: f.hidden,
      thumbnailMediaId: f.thumbnailMediaId,
      thumbnailUrl: f.thumbnailUrl,
    });
  });

  (sources.fixtures || []).forEach((fx) => {
    out.push({
      id: fx.id,
      category: '什器',
      name: fx.name,
      sublabel: [fx.category, fx.location].filter(Boolean).join(' · ') || undefined,
      searchAliases: [fx.category, fx.location, fx.spec].filter(Boolean),
      hidden: fx.hidden,
      thumbnailMediaId: fx.thumbnailMediaId,
      thumbnailUrl: fx.thumbnailUrl,
    });
  });

  (sources.assets || [])
    .filter((a) => a.category === '車両')
    .forEach((a) => {
      out.push({
        id: a.id,
        category: '車両',
        name: a.name,
        sublabel: [a.nickname, a.registrationNo].filter(Boolean).join(' · ') || undefined,
        searchAliases: [a.nickname || '', a.registrationNo || '', a.model || ''].filter(Boolean),
        hidden: a.hidden,
        thumbnailMediaId: a.thumbnailMediaId,
        thumbnailUrl: a.thumbnailUrl,
        asset: a,
      });
    });

  (sources.assets || [])
    .filter((a) => a.category === '船舶')
    .forEach((a) => {
      out.push({
        id: a.id,
        category: '船舶',
        name: a.name,
        sublabel: [a.nickname, a.registrationNo].filter(Boolean).join(' · ') || undefined,
        searchAliases: [a.nickname || '', a.registrationNo || '', a.model || ''].filter(Boolean),
        hidden: a.hidden,
        thumbnailMediaId: a.thumbnailMediaId,
        thumbnailUrl: a.thumbnailUrl,
        asset: a,
      });
    });

  (sources.otherItems || []).forEach((o) => {
    out.push({
      id: o.id,
      category: '他',
      name: o.name,
      sublabel: [o.category, o.location].filter(Boolean).join(' · ') || undefined,
      searchAliases: [o.category, o.location].filter(Boolean),
      hidden: o.hidden,
      thumbnailMediaId: o.thumbnailMediaId,
      thumbnailUrl: o.thumbnailUrl,
    });
  });

  return out;
}

export function buildTargetLookup(
  targets: SelectableTarget[]
): (ref?: string) => SelectableTarget | undefined {
  const lookup = buildIdLookup(
    targets,
    (t) => t.id,
    (t) => [t.name, ...(t.searchAliases || [])].filter(Boolean)
  );
  return (ref?: string) => (ref ? lookup(ref) : undefined);
}

export function findTargetByIdOrName(
  targets: SelectableTarget[],
  lookup: (ref?: string) => SelectableTarget | undefined,
  targetId?: string,
  targetName?: string
): SelectableTarget | undefined {
  if (targetId) {
    const exact = targets.find((t) => idsEqual(t.id, targetId));
    if (exact) return exact;
    const byLookup = lookup(targetId);
    if (byLookup) return byLookup;
  }
  if (targetName) {
    const clean = targetName.trim().toLowerCase();
    if (clean) {
      const byName = targets.find((t) => t.name.trim().toLowerCase() === clean);
      if (byName) return byName;
      const byLookup = lookup(targetName);
      if (byLookup) return byLookup;
    }
  }
  return undefined;
}

export function matchesTargetReference(
  targetId: string,
  targets: SelectableTarget[],
  lookup: (ref?: string) => SelectableTarget | undefined,
  refId?: string,
  refName?: string
): boolean {
  const matched = findTargetByIdOrName(targets, lookup, refId, refName);
  return Boolean(matched && idsEqual(matched.id, targetId));
}

export function groupTargetsByCategory(
  targets: SelectableTarget[],
  includeId?: string
): Array<{ category: TargetCategory; items: SelectableTarget[] }> {
  return TARGET_CATEGORIES.map((category) => ({
    category,
    items: targets.filter(
      (t) =>
        t.category === category &&
        (!t.hidden || (includeId ? idsEqual(t.id, includeId) : false))
    ),
  })).filter((g) => g.items.length > 0);
}

export function getTargetListLabel(target?: SelectableTarget): string {
  if (!target) return '';
  if (target.asset) {
    return getAssetCallName(target.asset);
  }
  return target.name;
}

export function formatTargetOptionLabel(target: SelectableTarget): string {
  const suffix = target.hidden ? ' (非表示)' : '';
  if (target.asset?.nickname) {
    return `${target.asset.nickname} / ${target.name}${suffix}`;
  }
  return `${target.name}${suffix}`;
}

export interface TargetNameRepairSummary {
  db: SeibiDatabase;
  inspectionLogsChanged: boolean;
  adhocMaintenancesChanged: boolean;
  repairedInspectionLogNames: number;
  repairedAdhocNames: number;
  totalRepairedNames: number;
  signature: string;
}

export function createStrictTargetResolver(
  targets: SelectableTarget[]
): (assetId?: string, assetName?: string) => SelectableTarget | undefined {
  const byExactId = new Map<string, SelectableTarget>();
  const byNumericId = new Map<string, SelectableTarget>();
  const byExactName = new Map<string, SelectableTarget | null>();

  for (const t of targets) {
    const cleanName = (t.name || '').trim();
    if (!cleanName) continue;
    const idKey = normalizeIdKey(t.id);
    if (idKey && !byExactId.has(idKey)) {
      byExactId.set(idKey, t);
    }
    const numKey = numericCanonicalKey(t.id);
    if (numKey && !byNumericId.has(numKey)) {
      byNumericId.set(numKey, t);
    }
    const nameKey = normalizeIdKey(cleanName);
    if (nameKey) {
      if (!byExactName.has(nameKey)) {
        byExactName.set(nameKey, t);
      } else if (byExactName.get(nameKey)?.id !== t.id) {
        // Ambiguous duplicate name across targets: skip name-only matching
        byExactName.set(nameKey, null);
      }
    }
  }

  const matchById = (raw: string): SelectableTarget | undefined => {
    const k = normalizeIdKey(raw);
    if (!k) return undefined;
    const exact = byExactId.get(k);
    if (exact) return exact;
    const nk = numericCanonicalKey(raw);
    if (nk) {
      return byNumericId.get(nk);
    }
    return undefined;
  };

  const matchByName = (raw: string): SelectableTarget | undefined => {
    const k = normalizeIdKey(raw);
    if (!k) return undefined;
    const hit = byExactName.get(k);
    return hit || undefined;
  };

  return (assetId?: string, assetName?: string): SelectableTarget | undefined => {
    const rawId = (assetId || '').trim();
    const rawName = (assetName || '').trim();
    if (rawId) {
      const byId = matchById(rawId);
      if (byId) return byId;
    }
    if (rawName) {
      const nameIsId = matchById(rawName);
      if (nameIsId) return nameIsId;
      const byName = matchByName(rawName);
      if (byName) return byName;
    }
    if (rawId) {
      const idIsName = matchByName(rawId);
      if (idIsName) return idIsName;
    }
    return undefined;
  };
}

/**
 * 点検・整備レコードの「対象」列（assetName）がIDのままになっている行、
 * または assetId と紐づく対象名（name）が一致していない行を、
 * 紐づいている対象の正式名称と正規IDへ書き換えます。
 */
export function repairTargetNamesInDatabase(db: SeibiDatabase): TargetNameRepairSummary {
  const targets = buildAllTargets({
    assets: db.assets || [],
    facilities: db.facilities || [],
    fixtures: db.fixtures || [],
    otherItems: db.otherItems || [],
  });
  const resolveTarget = createStrictTargetResolver(targets);

  let inspectionLogsChanged = false;
  let repairedInspectionLogNames = 0;
  const changedKeys: string[] = [];

  const nextInspectionLogs = (db.inspectionLogs || []).map((log) => {
    const matched = resolveTarget(log.assetId, log.assetName);
    if (!matched) return log;
    const targetName = matched.name.trim();
    if (!targetName) return log;
    const prevId = (log.assetId || '').trim();
    const prevName = (log.assetName || '').trim();
    const nextId = matched.id;
    const nextName = targetName;
    if (prevId === nextId && prevName === nextName) return log;
    inspectionLogsChanged = true;
    if (prevName !== nextName) {
      repairedInspectionLogNames += 1;
      changedKeys.push(`log:${log.id}:${prevName}->${nextName}`);
    } else {
      changedKeys.push(`logId:${log.id}:${prevId}->${nextId}`);
    }
    return {
      ...log,
      assetId: nextId,
      assetName: nextName,
    };
  });

  let adhocMaintenancesChanged = false;
  let repairedAdhocNames = 0;

  const nextAdhocMaintenances = (db.adhocMaintenances || []).map((item) => {
    const matched = resolveTarget(item.assetId, item.assetName);
    if (!matched) return item;
    const targetName = matched.name.trim();
    if (!targetName) return item;
    const prevId = (item.assetId || '').trim();
    const prevName = (item.assetName || '').trim();
    const nextId = matched.id;
    const nextName = targetName;
    if (prevId === nextId && prevName === nextName) return item;
    adhocMaintenancesChanged = true;
    if (prevName !== nextName) {
      repairedAdhocNames += 1;
      changedKeys.push(`adhoc:${item.id}:${prevName}->${nextName}`);
    } else {
      changedKeys.push(`adhocId:${item.id}:${prevId}->${nextId}`);
    }
    return {
      ...item,
      assetId: nextId,
      assetName: nextName,
    };
  });

  const nextDb: SeibiDatabase =
    inspectionLogsChanged || adhocMaintenancesChanged
      ? {
          ...db,
          inspectionLogs: inspectionLogsChanged ? nextInspectionLogs : db.inspectionLogs,
          adhocMaintenances: adhocMaintenancesChanged
            ? nextAdhocMaintenances
            : db.adhocMaintenances,
        }
      : db;

  return {
    db: nextDb,
    inspectionLogsChanged,
    adhocMaintenancesChanged,
    repairedInspectionLogNames,
    repairedAdhocNames,
    totalRepairedNames: repairedInspectionLogNames + repairedAdhocNames,
    signature: changedKeys.join('|'),
  };
}

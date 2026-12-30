import { AdhocMaintenanceProcess } from '../types';

const MS_PER_DAY = 86_400_000;

export function parseIsoDayIndexStrict(iso?: string): number | null {
  if (!iso) return null;
  const trimmed = iso.trim();
  const m = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return Math.floor(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

export function dayIndexToIsoStrict(dayIndex: number): string {
  const d = new Date(dayIndex * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function shiftIsoDateByDays(iso: string | undefined, deltaDays: number): string {
  if (!iso) return '';
  if (!deltaDays) return iso;
  const idx = parseIsoDayIndexStrict(iso);
  if (idx === null) return iso;
  return dayIndexToIsoStrict(idx + deltaDays);
}

/**
 * Normalizes raw linkedProcessIds from IndexedDB, GAS, or UI into a deduplicated string array.
 */
export function parseLinkedProcessIds(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,、;\n]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function formatLinkedProcessIds(ids?: string[] | null): string {
  const normalized = parseLinkedProcessIds(ids);
  return normalized.join(',');
}

/**
 * Returns active predecessor IDs for a process that actually exist among its active siblings.
 */
export function getActivePredecessorIds(
  proc: AdhocMaintenanceProcess,
  siblingProcesses: AdhocMaintenanceProcess[]
): string[] {
  const activeSiblingIds = new Set(
    siblingProcesses
      .filter((p) => !p.hidden && p.id !== proc.id && p.adhocMaintenanceId === proc.adhocMaintenanceId)
      .map((p) => p.id)
  );
  return parseLinkedProcessIds(proc.linkedProcessIds).filter((id) => activeSiblingIds.has(id));
}

/**
 * Builds a directed adjacency map: predecessorId -> list of direct successor process IDs
 * scoped to active sibling processes within the same adhocMaintenanceId.
 */
export function buildDownstreamMap(
  processes: AdhocMaintenanceProcess[],
  adhocMaintenanceId: string
): Map<string, string[]> {
  const activeSiblings = processes.filter(
    (p) => !p.hidden && p.adhocMaintenanceId === adhocMaintenanceId
  );
  const validIds = new Set(activeSiblings.map((p) => p.id));
  const map = new Map<string, string[]>();

  for (const proc of activeSiblings) {
    const preds = parseLinkedProcessIds(proc.linkedProcessIds);
    for (const predId of preds) {
      if (predId === proc.id || !validIds.has(predId)) continue;
      const list = map.get(predId) || [];
      if (!list.includes(proc.id)) {
        list.push(proc.id);
        map.set(predId, list);
      }
    }
  }
  return map;
}

/**
 * Finds all transitive downstream process IDs that depend on `sourceProcessId` (BFS, cycle-safe).
 */
export function getDownstreamLinkedProcessIds(
  processes: AdhocMaintenanceProcess[],
  sourceProcessId: string,
  adhocMaintenanceId?: string
): string[] {
  const source = processes.find((p) => p.id === sourceProcessId);
  const scopeAdhocId = adhocMaintenanceId || source?.adhocMaintenanceId;
  if (!scopeAdhocId) return [];

  const downstreamMap = buildDownstreamMap(processes, scopeAdhocId);
  const visited = new Set<string>([sourceProcessId]);
  const queue: string[] = [sourceProcessId];
  const result: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    const children = downstreamMap.get(current) || [];
    for (const childId of children) {
      if (visited.has(childId)) continue;
      visited.add(childId);
      result.push(childId);
      queue.push(childId);
    }
  }
  return result;
}

/**
 * Checks whether adding link `candidatePredecessorId -> targetProcessId` would form a cycle.
 * A cycle occurs if candidatePredecessorId === targetProcessId OR candidatePredecessorId is
 * already downstream of targetProcessId.
 */
export function wouldCreateProcessLinkCycle(
  siblingProcesses: AdhocMaintenanceProcess[],
  targetProcessId: string,
  candidatePredecessorId: string
): boolean {
  if (!targetProcessId || !candidatePredecessorId) return false;
  if (targetProcessId === candidatePredecessorId) return true;
  const target = siblingProcesses.find((p) => p.id === targetProcessId);
  const candidate = siblingProcesses.find((p) => p.id === candidatePredecessorId);
  const scopeId = target?.adhocMaintenanceId || candidate?.adhocMaintenanceId;
  if (!scopeId) return false;
  const downstreamOfTarget = getDownstreamLinkedProcessIds(siblingProcesses, targetProcessId, scopeId);
  return downstreamOfTarget.includes(candidatePredecessorId);
}

/**
 * Computes the date shift delta (in days) that should cascade to downstream linked processes
 * when a process transitions from (prevStart, prevEnd) to (nextStart, nextEnd).
 *
 * - Whole bar move (start & end both move by Δ): returns Δ.
 * - End-date change (end moves by ΔEnd): returns ΔEnd.
 * - Start-date-only resize where end stays fixed: returns 0 (Finish-to-Start lag unaffected).
 */
export function computeCascadeShiftDeltaDays(
  prevStartDate?: string,
  prevEndDate?: string,
  nextStartDate?: string,
  nextEndDate?: string
): number {
  const prevS = parseIsoDayIndexStrict(prevStartDate);
  const prevE = parseIsoDayIndexStrict(prevEndDate || prevStartDate);
  const nextS = parseIsoDayIndexStrict(nextStartDate);
  const nextE = parseIsoDayIndexStrict(nextEndDate || nextStartDate);

  if (prevE !== null && nextE !== null) {
    const endDelta = nextE - prevE;
    if (endDelta !== 0) return endDelta;
    // End didn't change — do not shift downstream on start-only resize
    return 0;
  }

  if (prevS !== null && nextS !== null) {
    return nextS - prevS;
  }

  return 0;
}

/**
 * Computes live shifted date previews for all downstream linked processes while dragging a bar.
 */
export function computeLinkedDragPreview(
  siblingProcesses: AdhocMaintenanceProcess[],
  draggedProcess: AdhocMaintenanceProcess,
  previewStartDate: string,
  previewEndDate: string
): Map<string, { startDate: string; endDate: string; deltaDays: number }> {
  const map = new Map<string, { startDate: string; endDate: string; deltaDays: number }>();
  const deltaDays = computeCascadeShiftDeltaDays(
    draggedProcess.startDate,
    draggedProcess.endDate || draggedProcess.startDate,
    previewStartDate,
    previewEndDate
  );
  if (deltaDays === 0) return map;

  const downstreamIds = getDownstreamLinkedProcessIds(
    siblingProcesses,
    draggedProcess.id,
    draggedProcess.adhocMaintenanceId
  );
  if (downstreamIds.length === 0) return map;

  const byId = new Map(siblingProcesses.map((p) => [p.id, p]));
  for (const id of downstreamIds) {
    const proc = byId.get(id);
    if (!proc || !proc.startDate) continue;
    const origStart = proc.startDate;
    const origEnd = proc.endDate && proc.endDate >= origStart ? proc.endDate : origStart;
    map.set(id, {
      startDate: shiftIsoDateByDays(origStart, deltaDays),
      endDate: shiftIsoDateByDays(origEnd, deltaDays),
      deltaDays,
    });
  }
  return map;
}

/**
 * Applies a process save (create or update) and atomically cascades any date shift
 * to all transitive downstream linked sibling processes.
 */
export function applyProcessSaveWithLinkCascade(
  allProcesses: AdhocMaintenanceProcess[],
  saved: AdhocMaintenanceProcess,
  isNew: boolean
): {
  nextProcesses: AdhocMaintenanceProcess[];
  shiftedProcessIds: string[];
  deltaDays: number;
} {
  const normalizedSaved: AdhocMaintenanceProcess = {
    ...saved,
    linkedProcessIds: (() => {
      const cleaned = parseLinkedProcessIds(saved.linkedProcessIds).filter((id) => id !== saved.id);
      return cleaned.length > 0 ? cleaned : undefined;
    })(),
  };

  if (isNew) {
    return {
      nextProcesses: [...allProcesses, normalizedSaved],
      shiftedProcessIds: [],
      deltaDays: 0,
    };
  }

  const prevProc = allProcesses.find((p) => p.id === normalizedSaved.id);
  const replaced = allProcesses.map((p) => (p.id === normalizedSaved.id ? normalizedSaved : p));

  if (!prevProc) {
    return {
      nextProcesses: replaced,
      shiftedProcessIds: [],
      deltaDays: 0,
    };
  }

  const deltaDays = computeCascadeShiftDeltaDays(
    prevProc.startDate,
    prevProc.endDate || prevProc.startDate,
    normalizedSaved.startDate,
    normalizedSaved.endDate || normalizedSaved.startDate
  );

  if (deltaDays === 0) {
    return {
      nextProcesses: replaced,
      shiftedProcessIds: [],
      deltaDays: 0,
    };
  }

  const downstreamIds = getDownstreamLinkedProcessIds(
    replaced,
    normalizedSaved.id,
    normalizedSaved.adhocMaintenanceId
  );

  if (downstreamIds.length === 0) {
    return {
      nextProcesses: replaced,
      shiftedProcessIds: [],
      deltaDays,
    };
  }

  const downstreamSet = new Set(downstreamIds);
  const nowIso = normalizedSaved.updatedAt || new Date().toISOString();
  const actuallyShifted: string[] = [];

  const cascaded = replaced.map((proc) => {
    if (!downstreamSet.has(proc.id)) return proc;
    const origStartIdx = parseIsoDayIndexStrict(proc.startDate);
    if (origStartIdx === null) return proc;
    const rawEndIdx = parseIsoDayIndexStrict(proc.endDate || proc.startDate);
    const origEndIdx = rawEndIdx !== null ? Math.max(origStartIdx, rawEndIdx) : origStartIdx;
    actuallyShifted.push(proc.id);
    return {
      ...proc,
      startDate: dayIndexToIsoStrict(origStartIdx + deltaDays),
      endDate: dayIndexToIsoStrict(origEndIdx + deltaDays),
      updatedAt: nowIso,
    };
  });

  return {
    nextProcesses: cascaded,
    shiftedProcessIds: actuallyShifted,
    deltaDays,
  };
}

/**
 * Builds an orthogonal SVG elbow path + arrowhead polygon from a predecessor bar's right edge
 * to a successor bar's left edge, hugging row gridlines when routing backwards.
 */
export function buildGanttLinkPath(
  sourceRightX: number,
  sourceCenterY: number,
  targetLeftX: number,
  targetCenterY: number,
  rowHeight: number
): { path: string; arrowPoints: string } {
  const arrowLen = 5;
  const arrowHalfH = 3.2;
  const endX = targetLeftX - arrowLen;

  let path: string;
  if (targetLeftX >= sourceRightX + 14) {
    const elbowX = Math.min(sourceRightX + 12, (sourceRightX + targetLeftX) / 2);
    path = `M ${sourceRightX} ${sourceCenterY} H ${elbowX} V ${targetCenterY} H ${endX}`;
  } else {
    const stubX = sourceRightX + 8;
    const entryX = Math.max(2, targetLeftX - 10);
    const halfRow = Math.max(12, Math.round(rowHeight / 2));
    const midY =
      sourceCenterY === targetCenterY
        ? sourceCenterY - halfRow
        : sourceCenterY + (targetCenterY > sourceCenterY ? halfRow : -halfRow);
    path = `M ${sourceRightX} ${sourceCenterY} H ${stubX} V ${midY} H ${entryX} V ${targetCenterY} H ${endX}`;
  }

  const arrowPoints = `${endX},${targetCenterY - arrowHalfH} ${targetLeftX},${targetCenterY} ${endX},${targetCenterY + arrowHalfH}`;
  return { path, arrowPoints };
}


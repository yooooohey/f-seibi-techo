import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, RotateCcw } from 'lucide-react';
import { StoredTablePrefs, useTablePrefsContext } from '../contexts/TablePrefsContext';

export type SortDirection = 'asc' | 'desc';

export interface TableSortState {
  columnId: string;
  direction: SortDirection;
}

export interface InteractiveTableColumn<T> {
  id: string;
  label: React.ReactNode;
  ariaLabel?: string;
  defaultWidth: number;
  minWidth?: number;
  maxWidth?: number;
  align?: 'left' | 'center' | 'right';
  sortable?: boolean;
  sortValue?: (row: T) => string | number | null | undefined;
  cellClassName?: string;
  renderCell: (row: T) => React.ReactNode;
  onCellClick?: (e: React.MouseEvent<HTMLTableCellElement>, row: T) => void;
}

const STORAGE_PREFIX = 'seibi_table_prefs_v1:';
const COL_DRAG_MIME = 'application/x-seibi-table-col';

function loadTablePrefs(tableId: string): StoredTablePrefs {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${tableId}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as StoredTablePrefs;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveTablePrefs(tableId: string, prefs: StoredTablePrefs): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${tableId}`, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

function compareSortValues(
  rawA: string | number | null | undefined,
  rawB: string | number | null | undefined,
  direction: SortDirection
): number {
  const isEmpty = (v: string | number | null | undefined): boolean =>
    v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

  const emptyA = isEmpty(rawA);
  const emptyB = isEmpty(rawB);
  if (emptyA && emptyB) return 0;
  // Always push empty cells to the bottom regardless of sort direction
  if (emptyA) return 1;
  if (emptyB) return -1;

  let cmp = 0;
  if (typeof rawA === 'number' && typeof rawB === 'number') {
    cmp = rawA - rawB;
  } else {
    const strA = String(rawA).trim();
    const strB = String(rawB).trim();
    cmp = strA.localeCompare(strB, 'ja', { numeric: true, sensitivity: 'base' });
  }
  return direction === 'asc' ? cmp : -cmp;
}

function reconcileOrder(savedOrder: string[] | undefined, columnIds: string[]): string[] {
  const validSet = new Set(columnIds);
  const result: string[] = [];
  if (Array.isArray(savedOrder)) {
    for (const id of savedOrder) {
      if (validSet.has(id) && !result.includes(id)) {
        result.push(id);
      }
    }
  }
  for (const id of columnIds) {
    if (!result.includes(id)) {
      result.push(id);
    }
  }
  return result;
}

export interface InteractiveTableProps<T> {
  tableId: string;
  rows: T[];
  getRowKey: (row: T) => string;
  columns: InteractiveTableColumn<T>[];
  renderTrailingHeader?: () => React.ReactNode;
  renderTrailingCell?: (row: T) => React.ReactNode;
  trailingWidth?: number;
  trailingAriaLabel?: string;
  getRowProps?: (
    row: T,
    isSorted: boolean
  ) => React.HTMLAttributes<HTMLTableRowElement> | undefined;
  tableClassName?: string;
  headerRowClassName?: string;
  bodyClassName?: string;
  onSortChange?: (sort: TableSortState | null) => void;
}

export function InteractiveTable<T>({
  tableId,
  rows,
  getRowKey,
  columns,
  renderTrailingHeader,
  renderTrailingCell,
  trailingWidth = 44,
  trailingAriaLabel = '操作',
  getRowProps,
  tableClassName = 'text-left border-collapse',
  headerRowClassName = 'border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] text-[11px] font-medium text-[#7C818A] dark:text-[#8E95A0]',
  bodyClassName = 'divide-y divide-[#ECECE8] dark:divide-[#262A31] text-xs align-top',
  onSortChange,
}: InteractiveTableProps<T>) {
  const columnIdsKey = columns.map((c) => c.id).join('|');
  const columnIds = useMemo(() => columns.map((c) => c.id), [columnIdsKey]);
  const columnMap = useMemo(() => {
    const map = new Map<string, InteractiveTableColumn<T>>();
    for (const col of columns) {
      map.set(col.id, col);
    }
    return map;
  }, [columns]);

  const tablePrefsCtx = useTablePrefsContext();
  const [fallbackPrefs, setFallbackPrefs] = useState<StoredTablePrefs>(() =>
    tablePrefsCtx ? {} : loadTablePrefs(tableId)
  );
  const [liveResizeWidth, setLiveResizeWidth] = useState<{ colId: string; width: number } | null>(
    null
  );

  // Reload fallback preferences when tableId changes (only used if outside TablePrefsProvider)
  useEffect(() => {
    if (!tablePrefsCtx) {
      setFallbackPrefs(loadTablePrefs(tableId));
    }
    setLiveResizeWidth(null);
  }, [tableId, tablePrefsCtx]);

  const prefs: StoredTablePrefs = tablePrefsCtx
    ? tablePrefsCtx.getTablePrefs(tableId)
    : fallbackPrefs;

  const updatePrefs = useCallback(
    (updater: (prev: StoredTablePrefs) => StoredTablePrefs) => {
      if (tablePrefsCtx) {
        tablePrefsCtx.setTablePrefs(tableId, updater);
        return;
      }
      setFallbackPrefs((prev) => {
        const next = updater(prev);
        saveTablePrefs(tableId, next);
        return next;
      });
    },
    [tableId, tablePrefsCtx]
  );

  const orderedColumnIds = useMemo(
    () => reconcileOrder(prefs.order, columnIds),
    [prefs.order, columnIds]
  );

  const orderedColumns = useMemo(
    () =>
      orderedColumnIds
        .map((id) => columnMap.get(id))
        .filter((col): col is InteractiveTableColumn<T> => Boolean(col)),
    [orderedColumnIds, columnMap]
  );

  const activeSort = useMemo<TableSortState | null>(() => {
    if (!prefs.sort) return null;
    const col = columnMap.get(prefs.sort.columnId);
    if (!col || col.sortable === false || !col.sortValue) return null;
    return prefs.sort;
  }, [prefs.sort, columnMap]);

  useEffect(() => {
    onSortChange?.(activeSort);
  }, [activeSort, onSortChange]);

  const sortedRows = useMemo(() => {
    if (!activeSort) return rows;
    const col = columnMap.get(activeSort.columnId);
    if (!col || !col.sortValue) return rows;
    const getter = col.sortValue;
    return rows
      .map((row, index) => ({ row, index, val: getter(row) }))
      .sort((a, b) => {
        const cmp = compareSortValues(a.val, b.val, activeSort.direction);
        return cmp !== 0 ? cmp : a.index - b.index;
      })
      .map((entry) => entry.row);
  }, [rows, activeSort, columnMap]);

  const getColumnWidth = useCallback(
    (col: InteractiveTableColumn<T>): number => {
      if (liveResizeWidth && liveResizeWidth.colId === col.id) {
        return liveResizeWidth.width;
      }
      const saved = prefs.widths?.[col.id];
      const minW = col.minWidth ?? 68;
      const maxW = col.maxWidth ?? 640;
      if (typeof saved === 'number' && Number.isFinite(saved)) {
        return Math.max(minW, Math.min(maxW, Math.round(saved)));
      }
      return col.defaultWidth;
    },
    [prefs.widths, liveResizeWidth]
  );

  // Column drag-and-drop state
  const [draggingColId, setDraggingColId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<{ id: string; side: 'left' | 'right' } | null>(
    null
  );
  const draggingColRef = useRef<string | null>(null);

  // Column resize state
  const [resizingColId, setResizingColId] = useState<string | null>(null);
  const suppressSortClickRef = useRef<number>(0);

  const handleToggleSort = useCallback(
    (col: InteractiveTableColumn<T>) => {
      if (col.sortable === false || !col.sortValue) return;
      if (Date.now() - suppressSortClickRef.current < 260) return;

      updatePrefs((prev) => {
        const cur = prev.sort;
        let nextSort: TableSortState | null;
        if (!cur || cur.columnId !== col.id) {
          nextSort = { columnId: col.id, direction: 'asc' };
        } else if (cur.direction === 'asc') {
          nextSort = { columnId: col.id, direction: 'desc' };
        } else {
          nextSort = null;
        }
        return { ...prev, sort: nextSort };
      });
    },
    [updatePrefs]
  );

  const handleResizePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>, col: InteractiveTableColumn<T>) => {
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startWidth = getColumnWidth(col);
      const minW = col.minWidth ?? 68;
      const maxW = col.maxWidth ?? 640;

      setResizingColId(col.id);
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const handlePointerMove = (moveEvt: PointerEvent) => {
        const delta = moveEvt.clientX - startX;
        const nextWidth = Math.max(minW, Math.min(maxW, Math.round(startWidth + delta)));
        setLiveResizeWidth({ colId: col.id, width: nextWidth });
      };

      const handlePointerUp = (upEvt: PointerEvent) => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerUp);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setResizingColId(null);
        setLiveResizeWidth(null);
        suppressSortClickRef.current = Date.now();

        const delta = upEvt.clientX - startX;
        const finalWidth = Math.max(minW, Math.min(maxW, Math.round(startWidth + delta)));
        updatePrefs((prev) => ({
          ...prev,
          widths: {
            ...(prev.widths || {}),
            [col.id]: finalWidth,
          },
        }));
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerUp);
    },
    [getColumnWidth, updatePrefs]
  );

  const handleResetSingleColumnWidth = useCallback(
    (e: React.MouseEvent, colId: string) => {
      e.preventDefault();
      e.stopPropagation();
      suppressSortClickRef.current = Date.now();
      updatePrefs((prev) => {
        if (!prev.widths || !(colId in prev.widths)) return prev;
        const nextWidths = { ...prev.widths };
        delete nextWidths[colId];
        return {
          ...prev,
          widths: Object.keys(nextWidths).length > 0 ? nextWidths : undefined,
        };
      });
    },
    [updatePrefs]
  );

  const handleColDragStart = useCallback((e: React.DragEvent<HTMLTableCellElement>, colId: string) => {
    if (resizingColId) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    draggingColRef.current = colId;
    setDraggingColId(colId);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData(COL_DRAG_MIME, colId);
      e.dataTransfer.setData('text/plain', colId);
    } catch {
      // Ignore browser dataTransfer restrictions
    }
  }, [resizingColId]);

  const handleColDragOver = useCallback(
    (e: React.DragEvent<HTMLTableCellElement>, targetColId: string) => {
      if (!draggingColRef.current && !e.dataTransfer.types.includes(COL_DRAG_MIME)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      const sourceId = draggingColRef.current;
      if (!sourceId || sourceId === targetColId) {
        setDragOverCol(null);
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const side: 'left' | 'right' = e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
      setDragOverCol((prev) =>
        prev && prev.id === targetColId && prev.side === side ? prev : { id: targetColId, side }
      );
    },
    []
  );

  const handleColDrop = useCallback(
    (e: React.DragEvent<HTMLTableCellElement>, targetColId: string) => {
      const sourceId =
        draggingColRef.current || e.dataTransfer.getData(COL_DRAG_MIME) || '';
      if (!sourceId) return;
      e.preventDefault();
      e.stopPropagation();

      const rect = e.currentTarget.getBoundingClientRect();
      const side: 'left' | 'right' = e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';

      if (sourceId !== targetColId) {
        updatePrefs((prev) => {
          const currentOrder = reconcileOrder(prev.order, columnIds);
          const fromIdx = currentOrder.indexOf(sourceId);
          if (fromIdx === -1) return prev;
          const withoutSource = currentOrder.filter((id) => id !== sourceId);
          const targetIdx = withoutSource.indexOf(targetColId);
          if (targetIdx === -1) return prev;
          const insertIdx = side === 'left' ? targetIdx : targetIdx + 1;
          withoutSource.splice(insertIdx, 0, sourceId);
          return { ...prev, order: withoutSource };
        });
        suppressSortClickRef.current = Date.now();
      }

      draggingColRef.current = null;
      setDraggingColId(null);
      setDragOverCol(null);
    },
    [columnIds, updatePrefs]
  );

  const handleColDragEnd = useCallback(() => {
    draggingColRef.current = null;
    setDraggingColId(null);
    setDragOverCol(null);
  }, []);

  const isCustomized = useMemo(() => {
    const hasCustomSort = Boolean(activeSort);
    const hasCustomWidths = Boolean(prefs.widths && Object.keys(prefs.widths).length > 0);
    const hasCustomOrder =
      orderedColumnIds.length === columnIds.length &&
      orderedColumnIds.some((id, idx) => id !== columnIds[idx]);
    return hasCustomSort || hasCustomWidths || hasCustomOrder;
  }, [activeSort, prefs.widths, orderedColumnIds, columnIds]);

  const handleResetAll = useCallback(() => {
    updatePrefs(() => ({}));
  }, [updatePrefs]);

  const hasTrailing = Boolean(renderTrailingCell);
  const totalWidth = useMemo(() => {
    const colsSum = orderedColumns.reduce((sum, col) => sum + getColumnWidth(col), 0);
    return colsSum + (hasTrailing ? trailingWidth : 0);
  }, [orderedColumns, getColumnWidth, hasTrailing, trailingWidth]);

  return (
    <div className="relative">
      {isCustomized && (
        <div className="flex items-center justify-end gap-2 px-2.5 py-1 border-b border-[#ECECE8] dark:border-[#262A31] bg-[#F7F7F4]/80 dark:bg-[#16181C] text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
          {activeSort && (
            <span className="truncate">
              並び替え中:{' '}
              <strong className="font-semibold text-[#2D5A7B] dark:text-[#70A6CE]">
                {columnMap.get(activeSort.columnId)?.ariaLabel ||
                  (typeof columnMap.get(activeSort.columnId)?.label === 'string'
                    ? columnMap.get(activeSort.columnId)?.label
                    : activeSort.columnId)}{' '}
                ({activeSort.direction === 'asc' ? '昇順' : '降順'})
              </strong>
            </span>
          )}
          <button
            type="button"
            onClick={handleResetAll}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] transition-colors shrink-0"
            title="列順・列幅・並び替えを初期状態に戻す"
          >
            <RotateCcw className="w-3 h-3" />
            <span>列・並び順をリセット</span>
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table
          className={`table-fixed w-full ${tableClassName}`}
          style={{ minWidth: `${totalWidth}px` }}
        >
          <colgroup>
            {orderedColumns.map((col) => (
              <col key={col.id} style={{ width: `${getColumnWidth(col)}px` }} />
            ))}
            {hasTrailing && <col style={{ width: `${trailingWidth}px` }} />}
          </colgroup>
          <thead>
            <tr className={headerRowClassName}>
              {orderedColumns.map((col) => {
                const isSortable = col.sortable !== false && Boolean(col.sortValue);
                const isSorted = activeSort?.columnId === col.id;
                const isDragging = draggingColId === col.id;
                const isOverLeft = dragOverCol?.id === col.id && dragOverCol.side === 'left';
                const isOverRight = dragOverCol?.id === col.id && dragOverCol.side === 'right';
                const isResizing = resizingColId === col.id;
                const alignClass =
                  col.align === 'right'
                    ? 'justify-end text-right'
                    : col.align === 'center'
                      ? 'justify-center text-center'
                      : 'justify-start text-left';

                return (
                  <th
                    key={col.id}
                    draggable={!isResizing}
                    onDragStart={(e) => handleColDragStart(e, col.id)}
                    onDragOver={(e) => handleColDragOver(e, col.id)}
                    onDrop={(e) => handleColDrop(e, col.id)}
                    onDragEnd={handleColDragEnd}
                    onClick={() => handleToggleSort(col)}
                    aria-sort={
                      isSorted
                        ? activeSort.direction === 'asc'
                          ? 'ascending'
                          : 'descending'
                        : isSortable
                          ? 'none'
                          : undefined
                    }
                    title={
                      isSortable
                        ? 'クリックで昇順/降順切替・ドラッグで列順変更・右端ドラッグで列幅変更'
                        : 'ドラッグで列順変更・右端ドラッグで列幅変更'
                    }
                    className={`group relative select-none py-2 px-2.5 transition-colors ${
                      isSortable ? 'cursor-pointer hover:bg-[#EFEFEA] dark:hover:bg-[#22252C]' : 'cursor-grab'
                    } ${isDragging ? 'opacity-45 bg-[#EAEAE6] dark:bg-[#24272C]' : ''} ${
                      isOverLeft
                        ? 'shadow-[inset_2px_0_0_0_#2D5A7B] dark:shadow-[inset_2px_0_0_0_#5B96C2] bg-[#2D5A7B]/8 dark:bg-[#5B96C2]/12'
                        : isOverRight
                          ? 'shadow-[inset_-2px_0_0_0_#2D5A7B] dark:shadow-[inset_-2px_0_0_0_#5B96C2] bg-[#2D5A7B]/8 dark:bg-[#5B96C2]/12'
                          : ''
                    }`}
                  >
                    <div className={`flex items-center gap-1 min-w-0 pr-1.5 ${alignClass}`}>
                      <span
                        className={`truncate ${
                          isSorted ? 'text-[#2D5A7B] dark:text-[#70A6CE] font-semibold' : ''
                        }`}
                      >
                        {col.label}
                      </span>
                      {isSortable && (
                        <span className="shrink-0 inline-flex items-center">
                          {isSorted ? (
                            activeSort.direction === 'asc' ? (
                              <ArrowUp className="w-3 h-3 text-[#2D5A7B] dark:text-[#70A6CE]" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-[#2D5A7B] dark:text-[#70A6CE]" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 opacity-0 group-hover:opacity-55 transition-opacity" />
                          )}
                        </span>
                      )}
                    </div>

                    {/* Right-edge column width resize handle */}
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      aria-label={`${col.ariaLabel || col.id}の列幅を変更`}
                      draggable={false}
                      onDragStart={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onClick={(e) => e.stopPropagation()}
                      onDoubleClick={(e) => handleResetSingleColumnWidth(e, col.id)}
                      onPointerDown={(e) => handleResizePointerDown(e, col)}
                      title="ドラッグで列幅変更（ダブルクリックで初期幅に戻す）"
                      className="absolute top-0 right-0 bottom-0 w-2.5 cursor-col-resize z-10 flex items-center justify-end pr-[1px] group/resize"
                    >
                      <span
                        className={`w-[2px] h-4 rounded-full transition-colors ${
                          isResizing
                            ? 'bg-[#2D5A7B] dark:bg-[#5B96C2] h-full'
                            : 'bg-[#E0E0DB]/80 dark:bg-[#2D3138]/90 group-hover/resize:bg-[#2D5A7B] dark:group-hover/resize:bg-[#5B96C2] group-hover/resize:h-5'
                        }`}
                      />
                    </div>
                  </th>
                );
              })}
              {hasTrailing && (
                <th
                  className="py-2 px-2 text-right select-none"
                  aria-label={trailingAriaLabel}
                >
                  {renderTrailingHeader ? renderTrailingHeader() : null}
                </th>
              )}
            </tr>
          </thead>
          <tbody className={bodyClassName}>
            {sortedRows.map((row) => {
              const rowProps = getRowProps ? getRowProps(row, Boolean(activeSort)) : undefined;
              return (
                <tr key={getRowKey(row)} {...rowProps}>
                  {orderedColumns.map((col) => {
                    const alignClass =
                      col.align === 'right'
                        ? 'text-right'
                        : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';
                    return (
                      <td
                        key={col.id}
                        onClick={col.onCellClick ? (e) => col.onCellClick?.(e, row) : undefined}
                        className={`overflow-hidden ${alignClass} ${col.cellClassName || 'py-2.5 px-2.5'}`}
                      >
                        {col.renderCell(row)}
                      </td>
                    );
                  })}
                  {hasTrailing && (
                    <td className="py-2.5 px-2 text-right whitespace-nowrap">
                      {renderTrailingCell ? renderTrailingCell(row) : null}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

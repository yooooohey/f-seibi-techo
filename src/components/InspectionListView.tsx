import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardCheck,
  Edit3,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { InspectionItem, parseInspectionAssetIds } from '../types';
import { idsEqual } from '../utils/idLookup';
import { useResolvedMediaUrl } from '../utils/statusStyles';
import {
  buildTargetLookup,
  formatTargetOptionLabel,
  getTargetListLabel,
  groupTargetsByCategory,
  SelectableTarget,
} from '../utils/targets';
import { InteractiveTable, InteractiveTableColumn } from './InteractiveTable';

interface InspectionListViewProps {
  inspections: InspectionItem[];
  targets: SelectableTarget[];
  managedTimingOptions?: string[];
  managedCategoryOptions?: string[];
  sheetTabName?: string;
  canViewHidden?: boolean;
  onAddInspection: (defaultAssetId?: string) => void;
  onEditInspection: (item: InspectionItem) => void;
  onReorderInspections?: (fromId: string, toId: string) => void;
}

interface LightboxState {
  title: string;
  label: string;
  url: string;
}

const InspectionThumb: React.FC<{
  mediaId?: string;
  url?: string;
  label: string;
  title: string;
  onPreview: (lightbox: LightboxState) => void;
}> = ({ mediaId, url, label, title, onPreview }) => {
  const resolved = useResolvedMediaUrl(mediaId, url);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  if (!resolved || failed) {
    return <span className="text-[11px] text-[#A0A5AE] dark:text-[#666C77]">-</span>;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onPreview({ title, label, url: resolved });
      }}
      title={`${label}を拡大表示`}
      className="group relative w-12 h-12 aspect-square rounded-lg overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] shrink-0 focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]"
    >
      <img
        src={resolved}
        alt={`${title} - ${label}`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
      />
    </button>
  );
};

export const InspectionListView: React.FC<InspectionListViewProps> = ({
  inspections,
  targets,
  managedTimingOptions = [],
  managedCategoryOptions = [],
  sheetTabName,
  canViewHidden = false,
  onAddInspection,
  onEditInspection,
  onReorderInspections,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [timingFilter, setTimingFilter] = useState('ALL');
  const [assetFilter, setAssetFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [showHidden, setShowHidden] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

  const includeHidden = canViewHidden && showHidden;
  const hiddenCount = useMemo(() => inspections.filter((it) => it.hidden).length, [inspections]);
  const visibleInspections = useMemo(
    () => inspections.filter((it) => !it.hidden || includeHidden),
    [inspections, includeHidden]
  );

  const findTargetById = useMemo(() => buildTargetLookup(targets), [targets]);

  const timingOptions = useMemo(() => {
    const set = new Set<string>();
    managedTimingOptions.forEach((opt) => {
      if (opt.trim()) set.add(opt.trim());
    });
    inspections.forEach((it) => {
      if (it.timing) set.add(it.timing);
    });
    return Array.from(set);
  }, [inspections, managedTimingOptions]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    managedCategoryOptions.forEach((opt) => {
      if (opt.trim()) set.add(opt.trim());
    });
    inspections.forEach((it) => {
      if (it.category) set.add(it.category);
    });
    return Array.from(set);
  }, [inspections, managedCategoryOptions]);

  const groupedFilterTargets = useMemo(() => groupTargetsByCategory(targets), [targets]);

  const extraFilterTargets = useMemo(() => {
    const visibleTargets = targets.filter((t) => !t.hidden);
    const extras: Array<{ id: string; label: string }> = [];
    inspections.forEach((it) => {
      parseInspectionAssetIds(it.assetId).forEach((id) => {
        const alreadyVisible = visibleTargets.some((t) => idsEqual(t.id, id));
        const alreadyExtra = extras.some((e) => idsEqual(e.id, id));
        if (!alreadyVisible && !alreadyExtra) {
          const matched = findTargetById(id);
          if (matched?.hidden) return;
          extras.push({
            id: matched ? matched.id : id,
            label: matched ? `[${matched.category}] ${matched.name}` : '未登録の対象',
          });
        }
      });
    });
    return extras;
  }, [targets, inspections, findTargetById]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return visibleInspections.filter((it) => {
      const targetIds = parseInspectionAssetIds(it.assetId);
      if (timingFilter !== 'ALL' && it.timing !== timingFilter) return false;
      if (categoryFilter !== 'ALL' && it.category !== categoryFilter) return false;
      if (assetFilter === 'COMMON') {
        if (targetIds.length > 0) return false;
      } else if (assetFilter !== 'ALL' && !targetIds.some((id) => idsEqual(id, assetFilter))) {
        return false;
      }
      if (!q) return true;
      const matchesTarget = targetIds.some((id) => {
        const t = findTargetById(id);
        if (t?.hidden) return false;
        return (
          id.toLowerCase().includes(q) ||
          (t?.name || '').toLowerCase().includes(q) ||
          (t?.category || '').toLowerCase().includes(q) ||
          (t?.sublabel || '').toLowerCase().includes(q)
        );
      });
      return (
        it.title.toLowerCase().includes(q) ||
        it.content.toLowerCase().includes(q) ||
        it.checkPoint.toLowerCase().includes(q) ||
        it.remarks.toLowerCase().includes(q) ||
        it.timing.toLowerCase().includes(q) ||
        it.category.toLowerCase().includes(q) ||
        (it.assetId || '').toLowerCase().includes(q) ||
        matchesTarget
      );
    });
  }, [visibleInspections, timingFilter, categoryFilter, assetFilter, searchQuery, findTargetById]);

  const itemReorder = useLongPressReorder({
    enabled: Boolean(onReorderInspections) && filteredItems.length > 1,
    onReorder: (fromId, toId) => onReorderInspections?.(fromId, toId),
  });

  const withImageCount = useMemo(
    () =>
      inspections.filter(
        (it) =>
          !it.hidden &&
          Boolean(it.diagramMediaId || it.diagramUrl || it.referenceMediaId || it.referenceUrl)
      ).length,
    [inspections]
  );

  const nonHiddenFilteredCount = useMemo(
    () => filteredItems.filter((it) => !it.hidden).length,
    [filteredItems]
  );

  const nonHiddenTotalCount = useMemo(
    () => inspections.filter((it) => !it.hidden).length,
    [inspections]
  );

  const hasActiveFilters =
    Boolean(searchQuery) ||
    timingFilter !== 'ALL' ||
    assetFilter !== 'ALL' ||
    categoryFilter !== 'ALL';

  const getResolvedTargets = (
    assetId?: string
  ): { isCommon: boolean; items: Array<{ id: string; text: string }> } => {
    const ids = parseInspectionAssetIds(assetId);
    if (ids.length === 0) return { isCommon: true, items: [] };
    const visibleItems: Array<{ id: string; text: string }> = [];
    for (const id of ids) {
      const found = findTargetById(id);
      if (found?.hidden) continue;
      visibleItems.push({
        id,
        text: found ? getTargetListLabel(found) : '未登録の対象',
      });
    }
    return { isCommon: false, items: visibleItems };
  };

  return (
    <main className="flex-1 min-h-0 min-w-0 w-full overflow-y-auto md:overflow-visible overflow-x-hidden overscroll-y-contain md:overscroll-auto pb-4">
      <div className="w-full px-2.5 sm:px-3 lg:px-4 py-2.5 sm:py-3 space-y-3">
        {/* Summary Header */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 pb-2.5 border-b border-[#E0E0DB] dark:border-[#2D3138]">
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11px] font-medium text-[#7C818A] dark:text-[#8E95A0]">
              点検基準・手順（スプレッドシート「{sheetTabName?.trim() || '点検項目一覧'}」シート連携）
            </div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#1C1E21] dark:text-[#ECEEF0] leading-snug">
              点検項目一覧
            </h1>
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3.5 shrink-0">
            <div className="flex items-center gap-3.5 text-xs">
              <div>
                <div className="text-[10px] text-[#7C818A]">表示件数</div>
                <div className="font-mono text-sm font-semibold tabular-nums text-[#2D5A7B] dark:text-[#70A6CE]">
                  {nonHiddenFilteredCount}
                  <span className="text-[11px] font-normal text-[#7C818A] ml-0.5">
                    /{nonHiddenTotalCount}件
                  </span>
                </div>
              </div>
              <div className="w-px h-6 bg-[#E0E0DB] dark:bg-[#2D3138]" />
              <div>
                <div className="text-[10px] text-[#7C818A]">画像付き</div>
                <div className="font-mono text-sm font-semibold tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                  {withImageCount}
                  <span className="text-[11px] font-normal text-[#7C818A] ml-0.5">件</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                onAddInspection(
                  assetFilter !== 'ALL' && assetFilter !== 'COMMON' ? assetFilter : ''
                )
              }
              className="h-9 px-3.5 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>点検項目を追加</span>
            </button>
          </div>
        </section>

        {/* Search & Filters */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2">
          <div className="relative flex-1 lg:max-w-md">
            <Search className="w-3.5 h-3.5 text-[#7C818A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="点検名・内容・ポイント・備考・対象で検索..."
              className="w-full h-9 pl-8 pr-8 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="検索をクリア"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
            {canViewHidden && hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowHidden((v) => !v)}
                className={`col-span-2 sm:col-span-1 h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                  showHidden
                    ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EDF3F7] dark:bg-[#1E2B36] text-[#2D5A7B] dark:text-[#70A6CE]'
                    : 'border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] text-[#5A5E66] dark:text-[#A6ACB5]'
                }`}
              >
                <EyeOff className="w-3.5 h-3.5" />
                <span>非表示 ({hiddenCount})</span>
              </button>
            )}
            <select
              value={assetFilter}
              onChange={(e) => setAssetFilter(e.target.value)}
              aria-label="対象で絞り込み"
              className="col-span-2 sm:col-span-1 w-full min-w-0 max-w-full sm:w-auto sm:max-w-[220px] h-9 px-2 sm:px-2.5 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            >
              <option value="ALL">すべての対象</option>
              <option value="COMMON">共通のみ</option>
              {groupedFilterTargets.map((group) => (
                <optgroup key={group.category} label={group.category}>
                  {group.items.map((t) => (
                    <option key={t.id} value={t.id}>
                      {formatTargetOptionLabel(t)}
                    </option>
                  ))}
                </optgroup>
              ))}
              {extraFilterTargets.length > 0 && (
                <optgroup label="その他">
                  {extraFilterTargets.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>

            <select
              value={timingFilter}
              onChange={(e) => setTimingFilter(e.target.value)}
              aria-label="タイミングで絞り込み"
              className="w-full min-w-0 max-w-full sm:w-auto sm:max-w-[180px] h-9 px-2 sm:px-2.5 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            >
              <option value="ALL">すべてのタイミング</option>
              {timingOptions.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="区分で絞り込み"
              className="w-full min-w-0 max-w-full sm:w-auto sm:max-w-[180px] h-9 px-2 sm:px-2.5 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            >
              <option value="ALL">すべての区分</option>
              {categoryOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setTimingFilter('ALL');
                  setAssetFilter('ALL');
                  setCategoryFilter('ALL');
                }}
                className="col-span-2 sm:col-span-1 h-9 px-2.5 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white"
              >
                リセット
              </button>
            )}
          </div>
        </div>

        {/* Inspection Table / Mobile Cards */}
        <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
          {filteredItems.length === 0 ? (
            <div className="py-12 px-4 text-center space-y-2.5">
              <ClipboardCheck className="w-7 h-7 mx-auto text-[#8E95A0]" />
              <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                {hasActiveFilters
                  ? '条件に一致する点検項目がありません。'
                  : 'まだ点検項目が登録されていません。'}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setTimingFilter('ALL');
                    setAssetFilter('ALL');
                    setCategoryFilter('ALL');
                  }}
                  className="h-8 px-3 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                >
                  絞り込みを解除
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddInspection()}
                  className="h-8 px-3.5 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-medium inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>最初の点検項目を登録</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Desktop High-Density Table */}
              <div className="hidden md:block">
                <InteractiveTable<InspectionItem>
                  tableId="inspection-items"
                  rows={filteredItems}
                  getRowKey={(item) => item.id}
                  trailingWidth={40}
                  trailingAriaLabel="操作"
                  columns={
                    [
                      {
                        id: 'timing',
                        label: 'タイミング',
                        ariaLabel: 'タイミング',
                        defaultWidth: 118,
                        minWidth: 80,
                        sortValue: (item) => item.timing,
                        cellClassName:
                          'py-2.5 px-3 font-medium text-[#2D5A7B] dark:text-[#70A6CE] whitespace-nowrap',
                        renderCell: (item) => (
                          <span className="inline-flex items-center gap-1.5 min-w-0 max-w-full">
                            {onReorderInspections && filteredItems.length > 1 && (
                              <GripVertical className="w-3.5 h-3.5 text-[#A0A5AE] dark:text-[#555B66] shrink-0" />
                            )}
                            <span className="truncate">{item.timing || '-'}</span>
                          </span>
                        ),
                      },
                      {
                        id: 'target',
                        label: '対象',
                        ariaLabel: '対象',
                        defaultWidth: 160,
                        minWidth: 96,
                        sortValue: (item) => {
                          const resolved = getResolvedTargets(item.assetId);
                          if (resolved.isCommon) return '共通';
                          return resolved.items.map((t) => t.text).join(', ');
                        },
                        cellClassName: 'py-2.5 px-3',
                        renderCell: (item) => {
                          const resolved = getResolvedTargets(item.assetId);
                          if (resolved.isCommon) {
                            return (
                              <div className="flex flex-wrap gap-1">
                                <span className="inline-block px-1.5 py-0.5 rounded border border-[#E0E0DB] dark:border-[#323740] bg-[#F4F4F2] dark:bg-[#24272C] text-[11px] text-[#1C1E21] dark:text-[#ECEEF0] leading-tight">
                                  共通
                                </span>
                              </div>
                            );
                          }
                          if (resolved.items.length === 0) {
                            return <span className="text-[#A0A5AE] dark:text-[#666C77]">-</span>;
                          }
                          return (
                            <div className="flex flex-wrap gap-1">
                              {resolved.items.map((target) => (
                                <span
                                  key={target.id}
                                  className="inline-block px-1.5 py-0.5 rounded border border-[#E0E0DB] dark:border-[#323740] bg-[#F4F4F2] dark:bg-[#24272C] text-[11px] text-[#1C1E21] dark:text-[#ECEEF0] leading-tight"
                                >
                                  {target.text}
                                </span>
                              ))}
                            </div>
                          );
                        },
                      },
                      {
                        id: 'category',
                        label: '区分',
                        ariaLabel: '区分',
                        defaultWidth: 112,
                        minWidth: 76,
                        sortValue: (item) => item.category,
                        cellClassName: 'py-2.5 px-3 text-[#5A5E66] dark:text-[#A6ACB5]',
                        renderCell: (item) => <span className="truncate block">{item.category || '-'}</span>,
                      },
                      {
                        id: 'title',
                        label: '点検名・内容',
                        ariaLabel: '点検名・内容',
                        defaultWidth: 240,
                        minWidth: 140,
                        sortValue: (item) => item.title,
                        cellClassName: 'py-2.5 px-3',
                        renderCell: (item) => (
                          <>
                            <div className="font-semibold text-[#1C1E21] dark:text-[#ECEEF0] break-words">
                              {item.title}
                            </div>
                            {item.content && (
                              <p className="mt-0.5 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap leading-relaxed line-clamp-3 break-words">
                                {item.content}
                              </p>
                            )}
                          </>
                        ),
                      },
                      {
                        id: 'checkPoint',
                        label: 'ポイント',
                        ariaLabel: 'ポイント',
                        defaultWidth: 195,
                        minWidth: 110,
                        sortValue: (item) => item.checkPoint,
                        cellClassName: 'py-2.5 px-3',
                        renderCell: (item) =>
                          item.checkPoint ? (
                            <p className="text-[11px] text-[#9C6615] dark:text-[#D9A14A] whitespace-pre-wrap leading-relaxed line-clamp-3 break-words">
                              {item.checkPoint}
                            </p>
                          ) : (
                            <span className="text-[#A0A5AE]">-</span>
                          ),
                      },
                      {
                        id: 'diagram',
                        label: '図説',
                        ariaLabel: '図説',
                        defaultWidth: 78,
                        minWidth: 68,
                        align: 'center',
                        sortValue: (item) => (item.diagramMediaId || item.diagramUrl ? '1' : ''),
                        cellClassName: 'py-2 px-2',
                        renderCell: (item) => (
                          <div className="flex justify-center">
                            <InspectionThumb
                              mediaId={item.diagramMediaId}
                              url={item.diagramUrl}
                              label="図説画像"
                              title={item.title}
                              onPreview={setLightbox}
                            />
                          </div>
                        ),
                      },
                      {
                        id: 'reference',
                        label: 'イメージ',
                        ariaLabel: 'イメージ',
                        defaultWidth: 84,
                        minWidth: 68,
                        align: 'center',
                        sortValue: (item) => (item.referenceMediaId || item.referenceUrl ? '1' : ''),
                        cellClassName: 'py-2 px-2',
                        renderCell: (item) => (
                          <div className="flex justify-center">
                            <InspectionThumb
                              mediaId={item.referenceMediaId}
                              url={item.referenceUrl}
                              label="イメージ画像"
                              title={item.title}
                              onPreview={setLightbox}
                            />
                          </div>
                        ),
                      },
                      {
                        id: 'remarks',
                        label: '備考',
                        ariaLabel: '備考',
                        defaultWidth: 165,
                        minWidth: 96,
                        sortValue: (item) => item.remarks,
                        cellClassName: 'py-2.5 px-3 text-[11px] text-[#7C818A] dark:text-[#8E95A0]',
                        renderCell: (item) =>
                          item.remarks ? (
                            <p className="whitespace-pre-wrap leading-relaxed line-clamp-3 break-words">
                              {item.remarks}
                            </p>
                          ) : (
                            '-'
                          ),
                      },
                    ] as InteractiveTableColumn<InspectionItem>[]
                  }
                  getRowProps={(item, isSorted) => {
                    const isDragging = !isSorted && itemReorder.draggingId === item.id;
                    const isDragOver =
                      !isSorted &&
                      itemReorder.dragOverId === item.id &&
                      itemReorder.draggingId !== item.id;
                    return {
                      ...(isSorted ? {} : itemReorder.getItemProps(item.id)),
                      style: isSorted ? undefined : itemReorder.getDragStyle(item.id),
                      onClick: () => {
                        if (!isSorted && itemReorder.shouldSuppressClick()) return;
                        onEditInspection(item);
                      },
                      className: `cursor-pointer transition-colors select-none ${
                        !isSorted && itemReorder.isTouchDragging && isDragging
                          ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                          : isDragOver
                            ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                            : 'hover:bg-[#F7F7F4] dark:hover:bg-[#22252B]'
                      }`,
                    };
                  }}
                  renderTrailingCell={(item) => (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditInspection(item);
                      }}
                      aria-label={`${item.title}を編集`}
                      className="p-1 rounded text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                />
              </div>

              {/* Mobile Stacked Cards */}
              <div className="md:hidden divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                {filteredItems.map((item) => {
                  const resolvedTargets = getResolvedTargets(item.assetId);
                  const targetSummary = resolvedTargets.isCommon
                    ? '共通'
                    : resolvedTargets.items.map((t) => t.text).join(', ');
                  const hasAnyImg = Boolean(
                    item.diagramMediaId ||
                      item.diagramUrl ||
                      item.referenceMediaId ||
                      item.referenceUrl
                  );
                  const isDragging = itemReorder.draggingId === item.id;
                  const isDragOver =
                    itemReorder.dragOverId === item.id && itemReorder.draggingId !== item.id;
                  return (
                    <div
                      key={item.id}
                      {...itemReorder.getItemProps(item.id)}
                      style={itemReorder.getDragStyle(item.id)}
                      onClick={() => {
                        if (itemReorder.shouldSuppressClick()) return;
                        onEditInspection(item);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onEditInspection(item);
                        }
                      }}
                      className={`p-3 cursor-pointer space-y-1.5 select-none transition-colors ${
                        itemReorder.isTouchDragging && isDragging
                          ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2] rounded-md'
                          : isDragOver
                            ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                            : 'hover:bg-[#F7F7F4] dark:hover:bg-[#22252B]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0 text-[#7C818A] dark:text-[#8E95A0]">
                          {item.timing && (
                            <span className="font-medium text-[#2D5A7B] dark:text-[#70A6CE]">
                              {item.timing}
                            </span>
                          )}
                          {item.timing && item.category && <span aria-hidden="true">·</span>}
                          {item.category && <span>{item.category}</span>}
                          {targetSummary && (
                            <>
                              {(item.timing || item.category) && <span aria-hidden="true">·</span>}
                              <span className="text-[#1C1E21] dark:text-[#ECEEF0] font-medium">
                                {targetSummary}
                              </span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                        {item.title}
                      </div>

                      {item.content && (
                        <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] leading-snug line-clamp-3">
                          {item.content}
                        </p>
                      )}

                      {item.checkPoint && (
                        <p className="text-[11px] text-[#9C6615] dark:text-[#D9A14A] leading-snug">
                          ポイント: {item.checkPoint}
                        </p>
                      )}

                      {item.remarks && (
                        <p className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] leading-snug">
                          備考: {item.remarks}
                        </p>
                      )}

                      {hasAnyImg && (
                        <div className="pt-1 flex items-center gap-2.5">
                          {(item.diagramMediaId || item.diagramUrl) && (
                            <div className="inline-flex items-center gap-1.5">
                              <InspectionThumb
                                mediaId={item.diagramMediaId}
                                url={item.diagramUrl}
                                label="図説画像"
                                title={item.title}
                                onPreview={setLightbox}
                              />
                              <span className="text-[10px] text-[#7C818A]">図説</span>
                            </div>
                          )}
                          {(item.referenceMediaId || item.referenceUrl) && (
                            <div className="inline-flex items-center gap-1.5">
                              <InspectionThumb
                                mediaId={item.referenceMediaId}
                                url={item.referenceUrl}
                                label="イメージ画像"
                                title={item.title}
                                onPreview={setLightbox}
                              />
                              <span className="text-[10px] text-[#7C818A]">イメージ</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Image Lightbox Modal */}
      {lightbox && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div
            className="fixed inset-0"
            onClick={() => setLightbox(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-3xl max-h-[90dvh] flex flex-col rounded-2xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-[#E0E0DB] dark:border-[#2D3138] shrink-0">
              <div className="min-w-0 flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                    {lightbox.title}
                  </div>
                  <div className="text-[11px] text-[#7C818A]">{lightbox.label}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="閉じる"
                className="p-1.5 rounded-lg text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#F4F4F2] dark:hover:bg-[#24272C]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3 flex items-center justify-center bg-[#F4F4F2] dark:bg-[#141517]">
              <img
                src={lightbox.url}
                alt={`${lightbox.title} - ${lightbox.label}`}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[75vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

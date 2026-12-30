import React, { useEffect, useMemo, useState } from 'react';
import {
  Car,
  ChevronRight,
  EyeOff,
  GripVertical,
  Paperclip,
  Plus,
  Search,
  Ship,
  X,
} from 'lucide-react';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import {
  AdhocMaintenance,
  AdhocMaintenanceDetail,
  AdhocMaintenanceProcess,
  AssetCategory,
  AttachmentItem,
  getAssetCallName,
  getInspectionLabel,
  getMeterUnit,
  InspectionItem,
  InspectionLog,
  InspectionLogDetail,
  MaintenanceAsset,
  StaffMember,
} from '../types';
import { idsEqual } from '../utils/idLookup';
import { diffDays, formatShortDate, getTodayIso } from '../utils/statusStyles';
import {
  buildAllTargets,
  buildTargetLookup,
  findTargetByIdOrName,
  SelectableTarget,
} from '../utils/targets';
import { AssetThumbnailIcon } from './AssetThumbnailIcon';
import { TargetDetailView } from './TargetDetailView';

interface AssetMaintenanceViewProps {
  category: AssetCategory;
  assets: MaintenanceAsset[];
  adhocMaintenances: AdhocMaintenance[];
  adhocMaintenanceDetails?: AdhocMaintenanceDetail[];
  adhocMaintenanceProcesses?: AdhocMaintenanceProcess[];
  inspectionLogs?: InspectionLog[];
  inspectionLogDetails?: InspectionLogDetail[];
  inspections?: InspectionItem[];
  staff?: StaffMember[];
  allTargets?: SelectableTarget[];
  selectedAssetId: string;
  sheetTabName?: string;
  canViewHidden?: boolean;
  onSelectAsset: (assetId: string) => void;
  onAddAsset: () => void;
  onEditAsset: (asset: MaintenanceAsset) => void;
  onQuickAddAssetFiles?: (assetId: string, files: File[]) => Promise<void> | void;
  onSetAssetThumbnail?: (assetId: string, item: AttachmentItem) => void;
  onSaveEditedAssetImage?: (
    assetId: string,
    item: AttachmentItem,
    blob: Blob,
    nextName: string
  ) => Promise<void> | void;
  onReorderAssets?: (fromId: string, toId: string) => void;
  onOpenAdhoc: (item: AdhocMaintenance) => void;
  onCreateAdhocForTarget?: (targetId: string) => void;
  onSaveAdhocItem?: (item: AdhocMaintenance, isNew: boolean) => void;
  onSaveAdhocDetail?: (detail: AdhocMaintenanceDetail, isNew: boolean) => void;
  onBulkAddAdhocDetails?: (details: AdhocMaintenanceDetail[]) => void;
  onDeleteAdhocDetail?: (detailId: string) => void;
  onSaveAdhocProcess?: (process: AdhocMaintenanceProcess, isNew: boolean) => void;
  onDeleteAdhocProcess?: (processId: string) => void;
  onOpenAllAdhoc?: () => void;
  onOpenInspectionLog?: (log: InspectionLog) => void;
  onCreateInspectionForTarget?: (targetId: string) => void;
  onSaveInspectionDetail?: (detail: InspectionLogDetail, isNew: boolean) => void;
  onDeleteInspectionDetail?: (detailId: string) => void;
  onOpenAllInspectionLogs?: () => void;
  onAddInspectionItem?: (targetId: string) => void;
  onEditInspectionItem?: (item: InspectionItem) => void;
}

function formatMeter(val: number | undefined, unit: string): string {
  if (val === undefined || Number.isNaN(val)) return '-';
  return `${val.toLocaleString('ja-JP')} ${unit}`;
}

function getInspectionStatus(
  isoDate: string | undefined,
  today: string
): { label: string; textClass: string; urgent: boolean } | null {
  if (!isoDate) return null;
  const days = diffDays(today, isoDate);
  if (days < 0) {
    return {
      label: `${Math.abs(days)}日超過`,
      textClass: 'text-[#C43E3E] dark:text-[#E06C6C] font-semibold',
      urgent: true,
    };
  }
  if (days <= 60) {
    return {
      label: `あと${days}日`,
      textClass: 'text-[#9C6615] dark:text-[#D9A14A] font-semibold',
      urgent: true,
    };
  }
  return {
    label: `あと${days}日`,
    textClass: 'text-[#2B6B4B] dark:text-[#5FB085]',
    urgent: false,
  };
}

export const AssetMaintenanceView: React.FC<AssetMaintenanceViewProps> = ({
  category,
  assets,
  adhocMaintenances,
  adhocMaintenanceDetails = [],
  adhocMaintenanceProcesses = [],
  inspectionLogs = [],
  inspectionLogDetails = [],
  inspections = [],
  staff = [],
  allTargets,
  selectedAssetId,
  sheetTabName,
  canViewHidden = false,
  onSelectAsset,
  onAddAsset,
  onEditAsset,
  onQuickAddAssetFiles,
  onSetAssetThumbnail,
  onSaveEditedAssetImage,
  onReorderAssets,
  onOpenAdhoc,
  onCreateAdhocForTarget,
  onSaveAdhocItem,
  onSaveAdhocDetail,
  onBulkAddAdhocDetails,
  onDeleteAdhocDetail,
  onSaveAdhocProcess,
  onDeleteAdhocProcess,
  onOpenInspectionLog,
  onCreateInspectionForTarget,
  onSaveInspectionDetail,
  onDeleteInspectionDetail,
  onAddInspectionItem,
  onEditInspectionItem,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [dueFilter, setDueFilter] = useState<'ALL' | 'URGENT' | 'HAS_DUE'>('ALL');
  const [showHidden, setShowHidden] = useState(false);

  const effectiveShowHidden = Boolean(canViewHidden && showHidden);

  useEffect(() => {
    setSearchQuery('');
    setDueFilter('ALL');
  }, [category]);

  useEffect(() => {
    if (!canViewHidden && showHidden) {
      setShowHidden(false);
    }
  }, [canViewHidden, showHidden]);

  const today = getTodayIso();
  const isVessel = category === '船舶';
  const unit = getMeterUnit(category);
  const inspectionLabel = getInspectionLabel(category);
  const CategoryIcon = isVessel ? Ship : Car;
  const countUnit = isVessel ? '隻' : '台';
  const displayTabName = sheetTabName?.trim() || `${category}マスタ`;
  const targetKind = isVessel ? 'vessels' : 'vehicles';

  const categoryAssets = useMemo(
    () => assets.filter((a) => a.category === category),
    [assets, category]
  );

  const hiddenCount = useMemo(
    () => (canViewHidden ? categoryAssets.filter((a) => Boolean(a.hidden)).length : 0),
    [canViewHidden, categoryAssets]
  );

  const activeAsset = useMemo(() => {
    if (!selectedAssetId || selectedAssetId === 'ALL') return null;
    const found = categoryAssets.find((a) => idsEqual(a.id, selectedAssetId));
    if (!found || (!canViewHidden && found.hidden)) return null;
    return found;
  }, [selectedAssetId, categoryAssets, canViewHidden]);

  const effectiveTargets = useMemo(
    () => (allTargets && allTargets.length > 0 ? allTargets : buildAllTargets({ assets })),
    [allTargets, assets]
  );

  const targetLookup = useMemo(() => buildTargetLookup(effectiveTargets), [effectiveTargets]);

  const linkedCountMap = useMemo(() => {
    const map = new Map<string, { inspections: number; maintenance: number }>();
    categoryAssets.forEach((asset) => {
      map.set(asset.id, { inspections: 0, maintenance: 0 });
    });
    inspectionLogs.forEach((log) => {
      if (log.hidden) return;
      const matched = findTargetByIdOrName(
        effectiveTargets,
        targetLookup,
        log.assetId,
        log.assetName
      );
      if (!matched) return;
      const entry = map.get(matched.id);
      if (entry) entry.inspections += 1;
    });
    adhocMaintenances.forEach((item) => {
      if (item.hidden) return;
      const matched = findTargetByIdOrName(
        effectiveTargets,
        targetLookup,
        item.assetId,
        item.assetName
      );
      if (!matched) return;
      const entry = map.get(matched.id);
      if (entry) entry.maintenance += 1;
    });
    return map;
  }, [categoryAssets, inspectionLogs, adhocMaintenances, effectiveTargets, targetLookup]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return categoryAssets.filter((asset) => {
      if (!effectiveShowHidden && asset.hidden) return false;
      if (dueFilter === 'HAS_DUE' && !asset.nextInspectionDate) return false;
      if (dueFilter === 'URGENT') {
        const st = getInspectionStatus(asset.nextInspectionDate, today);
        if (!st || !st.urgent) return false;
      }
      if (!q) return true;
      return (
        asset.name.toLowerCase().includes(q) ||
        (asset.nickname || '').toLowerCase().includes(q) ||
        (asset.registrationNo || '').toLowerCase().includes(q) ||
        (asset.model || '').toLowerCase().includes(q) ||
        (asset.memo || '').toLowerCase().includes(q)
      );
    });
  }, [categoryAssets, effectiveShowHidden, dueFilter, searchQuery, today]);

  const desktopActiveAsset = useMemo(
    () => activeAsset || filteredAssets[0] || null,
    [activeAsset, filteredAssets]
  );

  const assetReorder = useLongPressReorder({
    enabled: Boolean(onReorderAssets) && filteredAssets.length > 1,
    onReorder: (fromId, toId) => onReorderAssets?.(fromId, toId),
  });

  const totalCount = useMemo(
    () => categoryAssets.filter((a) => !a.hidden).length,
    [categoryAssets]
  );

  const visibleCount = useMemo(
    () => filteredAssets.filter((a) => !a.hidden).length,
    [filteredAssets]
  );

  const urgentCount = useMemo(
    () =>
      categoryAssets.filter((a) => {
        if (a.hidden) return false;
        const st = getInspectionStatus(a.nextInspectionDate, today);
        return Boolean(st?.urgent);
      }).length,
    [categoryAssets, today]
  );

  const hasActiveFilters = Boolean(searchQuery) || dueFilter !== 'ALL';

  return (
    <>
      <main className="flex-1 lg:flex-none min-h-0 min-w-0 w-full flex flex-col lg:flex-row lg:h-[calc(100dvh-48px)] lg:max-h-[calc(100dvh-48px)] overflow-hidden md:overflow-visible lg:overflow-hidden">
        {/* LEFT PANE (PC): Search + List / FULL SCREEN (Mobile): Search + List */}
        <section className="flex-1 min-h-0 min-w-0 w-full flex flex-col lg:flex-none lg:w-[370px] xl:w-[410px] lg:h-full lg:border-r border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] overflow-hidden md:overflow-visible lg:overflow-hidden">
          {/* Pinned Header + Search + Filters */}
          <div className="shrink-0 bg-white dark:bg-[#1C1E22] border-b border-[#E0E0DB] dark:border-[#2D3138] p-2.5 sm:p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-bold tracking-tight text-[#1C1E21] dark:text-[#ECEEF0] leading-snug inline-flex items-center gap-1.5">
                  <CategoryIcon className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                  <span className="truncate">{category}一覧</span>
                </h1>
                <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                  <span className="font-semibold text-[#2D5A7B] dark:text-[#70A6CE]">
                    {visibleCount}/{totalCount}
                    {countUnit}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={urgentCount > 0 ? 'text-[#9C6615] dark:text-[#D9A14A] font-semibold' : ''}>
                    {inspectionLabel}間近 {urgentCount}
                    {countUnit}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={onAddAsset}
                title={`スプレッドシート「${displayTabName}」へ追加`}
                className="h-9 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{category}を追加</span>
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#7C818A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  isVessel
                    ? '呼称・船名・船舶番号・船種・メモで検索...'
                    : '呼称・車両名・ナンバー・車種・メモで検索...'
                }
                className="w-full h-9 pl-8 pr-8 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] focus:bg-white dark:focus:bg-[#1C1E22]"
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

            {/* Filter Select + Hidden Toggle + Reset */}
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              <select
                value={dueFilter}
                onChange={(e) => setDueFilter(e.target.value as 'ALL' | 'URGENT' | 'HAS_DUE')}
                aria-label={`${inspectionLabel}で絞り込み`}
                className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              >
                <option value="ALL">すべての{category}</option>
                <option value="URGENT">{inspectionLabel}超過・60日以内</option>
                <option value="HAS_DUE">{inspectionLabel}設定あり</option>
              </select>

              {canViewHidden && hiddenCount > 0 && (
                <label className="h-8 px-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] inline-flex items-center gap-1.5 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={effectiveShowHidden}
                    onChange={(e) => setShowHidden(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[#2D5A7B]"
                  />
                  <span>非表示 ({hiddenCount})</span>
                </label>
              )}

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setDueFilter('ALL');
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white shrink-0"
                >
                  リセット
                </button>
              )}
            </div>
          </div>

          {/* Scrollable List */}
          <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible lg:overflow-y-auto overflow-x-hidden overscroll-y-contain md:overscroll-auto pb-4 lg:pb-6">
            {filteredAssets.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2.5">
                <CategoryIcon className="w-7 h-7 mx-auto text-[#8E95A0]" />
                <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                  {hasActiveFilters
                    ? `条件に一致する${category}がありません。`
                    : `まだ${category}が登録されていません。`}
                </p>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setDueFilter('ALL');
                    }}
                    className="h-8 px-3 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                  >
                    絞り込みを解除
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onAddAsset}
                    className="h-8 px-3.5 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-medium inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>最初の{category}を登録</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31] bg-white dark:bg-[#1C1E22] lg:bg-transparent lg:dark:bg-transparent">
                {filteredAssets.map((asset) => {
                  const callName = getAssetCallName(asset);
                  const isDragging = assetReorder.draggingId === asset.id;
                  const isDragOver =
                    assetReorder.dragOverId === asset.id && assetReorder.draggingId !== asset.id;
                  const counts = linkedCountMap.get(asset.id) || {
                    inspections: 0,
                    maintenance: 0,
                  };
                  const dueSt = getInspectionStatus(asset.nextInspectionDate, today);
                  const isDesktopSelected =
                    desktopActiveAsset !== null && idsEqual(desktopActiveAsset.id, asset.id);

                  return (
                    <div
                      key={asset.id}
                      {...assetReorder.getItemProps(asset.id)}
                      style={assetReorder.getDragStyle(asset.id)}
                      onClick={() => {
                        if (assetReorder.shouldSuppressClick()) return;
                        onSelectAsset(asset.id);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectAsset(asset.id);
                        }
                      }}
                      className={`p-3 cursor-pointer space-y-1.5 select-none transition-colors ${
                        assetReorder.isTouchDragging && isDragging
                          ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                          : isDragOver
                            ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                            : isDesktopSelected
                              ? 'lg:bg-[#EDF3F7] lg:dark:bg-[#1E2B36] lg:ring-1 lg:ring-inset lg:ring-[#2D5A7B]/35 lg:dark:ring-[#5B96C2]/40 hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] lg:hover:bg-[#EDF3F7] lg:dark:hover:bg-[#1E2B36]'
                              : 'hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] lg:hover:bg-white lg:dark:hover:bg-[#22252B]'
                      } ${asset.hidden ? 'opacity-60' : ''}`}
                    >
                      <div className="flex items-start gap-2.5">
                        {onReorderAssets && filteredAssets.length > 1 && (
                          <GripVertical className="hidden lg:block w-3.5 h-3.5 mt-3 text-[#B5B9C0] dark:text-[#4D535E] shrink-0" />
                        )}
                        <AssetThumbnailIcon
                          asset={asset}
                          category={asset.category}
                          size="lg"
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{callName}</span>
                              {(asset.attachments || []).length > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-normal text-[#2D5A7B] dark:text-[#70A6CE] shrink-0 tabular-nums">
                                  <Paperclip className="w-3 h-3" />
                                  <span>{(asset.attachments || []).length}</span>
                                </span>
                              )}
                              {asset.hidden && (
                                <EyeOff className="w-3 h-3 text-[#8E95A0] shrink-0" />
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <ChevronRight className="w-4 h-4 text-[#A0A5AE] dark:text-[#555B66] lg:hidden" />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                            {[
                              asset.registrationNo,
                              asset.model,
                              asset.meterValue !== undefined
                                ? formatMeter(asset.meterValue, unit)
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || '-'}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                            <span>点検 {counts.inspections}</span>
                            <span aria-hidden="true">·</span>
                            <span>整備 {counts.maintenance}</span>
                            {asset.nextInspectionDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {inspectionLabel} {formatShortDate(asset.nextInspectionDate)}
                                </span>
                                {dueSt && <span className={dueSt.textClass}>{dueSt.label}</span>}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT PANE (PC): Target Detail View (詳細・点検・整備) */}
        <section className="hidden lg:flex lg:flex-1 lg:min-w-0 lg:min-h-0 lg:h-full lg:flex-col lg:overflow-hidden bg-[#F4F4F2] dark:bg-[#141517]">
          {desktopActiveAsset ? (
            <TargetDetailView
              mode="panel"
              target={{
                kind: targetKind,
                item: desktopActiveAsset,
              }}
              adhocMaintenances={adhocMaintenances}
              adhocMaintenanceDetails={adhocMaintenanceDetails}
              adhocMaintenanceProcesses={adhocMaintenanceProcesses}
              inspectionLogs={inspectionLogs}
              inspectionLogDetails={inspectionLogDetails}
              inspections={inspections}
              staff={staff}
              allTargets={effectiveTargets}
              canViewHidden={canViewHidden}
              onEdit={() => onEditAsset(desktopActiveAsset)}
              onOpenAdhoc={onOpenAdhoc}
              onCreateAdhoc={onCreateAdhocForTarget}
              onSaveAdhocItem={onSaveAdhocItem}
              onSaveAdhocDetail={onSaveAdhocDetail}
              onBulkAddAdhocDetails={onBulkAddAdhocDetails}
              onDeleteAdhocDetail={onDeleteAdhocDetail}
              onSaveAdhocProcess={onSaveAdhocProcess}
              onDeleteAdhocProcess={onDeleteAdhocProcess}
              onOpenInspectionLog={(log) => onOpenInspectionLog?.(log)}
              onCreateInspectionLog={onCreateInspectionForTarget}
              onSaveInspectionDetail={onSaveInspectionDetail}
              onDeleteInspectionDetail={onDeleteInspectionDetail}
              onAddInspectionItem={onAddInspectionItem}
              onEditInspectionItem={onEditInspectionItem}
              onQuickAddFiles={
                onQuickAddAssetFiles
                  ? (files) => onQuickAddAssetFiles(desktopActiveAsset.id, files)
                  : undefined
              }
              onSetThumbnail={
                onSetAssetThumbnail
                  ? (item) => onSetAssetThumbnail(desktopActiveAsset.id, item)
                  : undefined
              }
              onSaveEditedImage={
                onSaveEditedAssetImage
                  ? (item, blob, nextName) =>
                      onSaveEditedAssetImage(desktopActiveAsset.id, item, blob, nextName)
                  : undefined
              }
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2.5">
              <CategoryIcon className="w-8 h-8 text-[#8E95A0]" />
              <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                左の一覧から{category}を選択すると、詳細・点検・整備が表示されます。
              </p>
            </div>
          )}
        </section>
      </main>

      {/* MOBILE / TABLET SINGLE MODAL: 詳細・点検・整備 */}
      {activeAsset && (
        <div className="lg:hidden">
          <TargetDetailView
            mode="modal"
            target={{
              kind: targetKind,
              item: activeAsset,
            }}
            adhocMaintenances={adhocMaintenances}
            adhocMaintenanceDetails={adhocMaintenanceDetails}
            adhocMaintenanceProcesses={adhocMaintenanceProcesses}
            inspectionLogs={inspectionLogs}
            inspectionLogDetails={inspectionLogDetails}
            inspections={inspections}
            staff={staff}
            allTargets={effectiveTargets}
            canViewHidden={canViewHidden}
            onClose={() => onSelectAsset('')}
            onEdit={() => onEditAsset(activeAsset)}
            onOpenAdhoc={onOpenAdhoc}
            onCreateAdhoc={onCreateAdhocForTarget}
            onSaveAdhocItem={onSaveAdhocItem}
            onSaveAdhocDetail={onSaveAdhocDetail}
            onBulkAddAdhocDetails={onBulkAddAdhocDetails}
            onDeleteAdhocDetail={onDeleteAdhocDetail}
            onSaveAdhocProcess={onSaveAdhocProcess}
            onDeleteAdhocProcess={onDeleteAdhocProcess}
            onOpenInspectionLog={(log) => onOpenInspectionLog?.(log)}
            onCreateInspectionLog={onCreateInspectionForTarget}
            onSaveInspectionDetail={onSaveInspectionDetail}
            onDeleteInspectionDetail={onDeleteInspectionDetail}
            onAddInspectionItem={onAddInspectionItem}
            onEditInspectionItem={onEditInspectionItem}
            onQuickAddFiles={
              onQuickAddAssetFiles
                ? (files) => onQuickAddAssetFiles(activeAsset.id, files)
                : undefined
            }
            onSetThumbnail={
              onSetAssetThumbnail
                ? (item) => onSetAssetThumbnail(activeAsset.id, item)
                : undefined
            }
            onSaveEditedImage={
              onSaveEditedAssetImage
                ? (item, blob, nextName) =>
                    onSaveEditedAssetImage(activeAsset.id, item, blob, nextName)
                : undefined
            }
          />
        </div>
      )}
    </>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BarChart3,
  Calendar,
  Edit3,
  GripVertical,
  Link2,
  List,
  Plus,
  StickyNote,
  X,
} from 'lucide-react';
import {
  ADHOC_PROCESS_STATUS_SUGGESTIONS,
  AdhocMaintenance,
  AdhocMaintenanceProcess,
  AdhocProcessStatus,
  StaffMember,
} from '../types';
import {
  buildGanttLinkPath,
  computeLinkedDragPreview,
  getActivePredecessorIds,
  getDownstreamLinkedProcessIds,
  parseLinkedProcessIds,
  wouldCreateProcessLinkCycle,
} from '../utils/processLinks';
import {
  parseMultiStaffSelection,
  resolveMultiStaffLabel,
  serializeMultiStaff,
} from '../utils/staffList';
import { ModalActionFooter, ModalActionHeader } from './ModalActionHeader';
import { MultiStaffSelector } from './MultiStaffSelector';

const MS_PER_DAY = 86_400_000;
const PROCESS_ROW_HEIGHT = 58;
const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'] as const;

function parseIsoDayIndex(iso?: string): number | null {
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

function dayIndexToIso(dayIndex: number): string {
  const d = new Date(dayIndex * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function dayIndexToParts(dayIndex: number): {
  year: number;
  month: number;
  day: number;
  dow: number;
  iso: string;
} {
  const d = new Date(dayIndex * MS_PER_DAY);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const dow = d.getUTCDay();
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return { year, month, day, dow, iso };
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysToIso(iso: string, deltaDays: number): string {
  const idx = parseIsoDayIndex(iso);
  if (idx === null) return iso;
  return dayIndexToIso(idx + deltaDays);
}

function computeInclusiveDays(startIso?: string, endIso?: string): number | null {
  const s = parseIsoDayIndex(startIso);
  const e = parseIsoDayIndex(endIso || startIso);
  if (s === null || e === null) return null;
  return Math.max(1, e - s + 1);
}

function formatShortDate(iso?: string): string {
  const idx = parseIsoDayIndex(iso);
  if (idx === null) return '';
  const { month, day } = dayIndexToParts(idx);
  return `${month}/${day}`;
}

function formatDateRangeShort(startIso?: string, endIso?: string): string {
  const s = formatShortDate(startIso);
  const e = formatShortDate(endIso || startIso);
  if (!s && !e) return '日程未設定';
  if (!e || s === e) return s;
  return `${s}〜${e}`;
}

function normalizeProcessStatus(raw?: string): AdhocProcessStatus {
  if (raw === '進行中' || raw === '完了' || raw === '保留') return raw;
  return '未着手';
}

function getProcessStatusStyles(rawStatus?: string): {
  barBg: string;
  barText: string;
  swatch: string;
  textColor: string;
} {
  const status = normalizeProcessStatus(rawStatus);
  switch (status) {
    case '進行中':
      return {
        barBg: 'bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE]',
        barText: 'text-white dark:text-[#141517]',
        swatch: 'bg-[#2D5A7B] dark:bg-[#5B96C2]',
        textColor: 'text-[#2D5A7B] dark:text-[#70A6CE]',
      };
    case '完了':
      return {
        barBg: 'bg-[#2B7A50] hover:bg-[#226240] dark:bg-[#49A574] dark:hover:bg-[#5CB886]',
        barText: 'text-white dark:text-[#141517]',
        swatch: 'bg-[#2B7A50] dark:bg-[#49A574]',
        textColor: 'text-[#2B7A50] dark:text-[#57B583]',
      };
    case '保留':
      return {
        barBg: 'bg-[#B7791F] hover:bg-[#976316] dark:bg-[#D69E2E] dark:hover:bg-[#E0AF4B]',
        barText: 'text-white dark:text-[#141517]',
        swatch: 'bg-[#B7791F] dark:bg-[#D69E2E]',
        textColor: 'text-[#9C6515] dark:text-[#E2B44F]',
      };
    case '未着手':
    default:
      return {
        barBg: 'bg-[#7A8490] hover:bg-[#646E7A] dark:bg-[#6A7480] dark:hover:bg-[#7D8896]',
        barText: 'text-white dark:text-[#F4F5F6]',
        swatch: 'bg-[#7A8490] dark:bg-[#6A7480]',
        textColor: 'text-[#5A5E66] dark:text-[#A6ACB5]',
      };
  }
}

const NEXT_STATUS_CYCLE: Record<AdhocProcessStatus, AdhocProcessStatus> = {
  未着手: '進行中',
  進行中: '完了',
  完了: '保留',
  保留: '未着手',
};

function sortProcesses(list: AdhocMaintenanceProcess[]): AdhocMaintenanceProcess[] {
  return [...list].sort((a, b) => {
    const orderA = Number.isFinite(a.displayOrder) ? a.displayOrder : 9999;
    const orderB = Number.isFinite(b.displayOrder) ? b.displayOrder : 9999;
    if (orderA !== orderB) return orderA - orderB;
    const dateCompare = (a.startDate || '').localeCompare(b.startDate || '');
    if (dateCompare !== 0) return dateCompare;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}

interface AdhocProcessModalProps {
  isOpen: boolean;
  parentItem: AdhocMaintenance;
  process: AdhocMaintenanceProcess | null;
  siblingProcesses?: AdhocMaintenanceProcess[];
  nextOrder: number;
  suggestedStartDate: string;
  staff: StaffMember[];
  canViewHidden?: boolean;
  onClose: () => void;
  onSave: (saved: AdhocMaintenanceProcess, isNew: boolean) => void;
  onDelete?: (processId: string) => void;
}

export const AdhocProcessModal: React.FC<AdhocProcessModalProps> = ({
  isOpen,
  parentItem,
  process,
  siblingProcesses = [],
  nextOrder,
  suggestedStartDate,
  staff,
  canViewHidden = false,
  onClose,
  onSave,
  onDelete,
}) => {
  const [workContent, setWorkContent] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [status, setStatus] = useState<AdhocProcessStatus>('未着手');
  const [displayOrder, setDisplayOrder] = useState<number>(1);
  const [assigneeStaffIds, setAssigneeStaffIds] = useState<string[]>([]);
  const [assigneeCustom, setAssigneeCustom] = useState('');
  const [linkedProcessIds, setLinkedProcessIds] = useState<string[]>([]);
  const [memo, setMemo] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (process) {
      setWorkContent(process.workContent || '');
      setStartDate(process.startDate || '');
      setEndDate(process.endDate || process.startDate || '');
      setStatus(normalizeProcessStatus(process.status));
      setDisplayOrder(process.displayOrder || nextOrder);
      const parsed = parseMultiStaffSelection(staff, process.assigneeStaffId, process.assignee);
      setAssigneeStaffIds(parsed.selectedIds);
      setAssigneeCustom(parsed.customNames.join(', '));
      setLinkedProcessIds(parseLinkedProcessIds(process.linkedProcessIds));
      setMemo(process.memo || '');
    } else {
      setWorkContent('');
      const baseStart = suggestedStartDate || getTodayIso();
      setStartDate(baseStart);
      setEndDate(baseStart);
      setStatus('未着手');
      setDisplayOrder(nextOrder);
      const parentParsed = parseMultiStaffSelection(
        staff,
        parentItem.assigneeStaffId,
        parentItem.assignee
      );
      setAssigneeStaffIds(parentParsed.selectedIds);
      setAssigneeCustom(parentParsed.customNames.join(', '));
      setLinkedProcessIds([]);
      setMemo('');
    }
  }, [isOpen, process, nextOrder, suggestedStartDate, staff, parentItem.assigneeStaffId, parentItem.assignee]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const durationDays = computeInclusiveDays(startDate, endDate);

  const handleStartDateChange = (nextStart: string) => {
    setStartDate(nextStart);
    const sIdx = parseIsoDayIndex(nextStart);
    const eIdx = parseIsoDayIndex(endDate);
    if (sIdx !== null && (eIdx === null || eIdx < sIdx)) {
      setEndDate(nextStart);
    }
  };

  const handleEndDateChange = (nextEnd: string) => {
    setEndDate(nextEnd);
    const sIdx = parseIsoDayIndex(startDate);
    const eIdx = parseIsoDayIndex(nextEnd);
    if (eIdx !== null && sIdx === null) {
      setStartDate(nextEnd);
    }
  };

  const applyDurationDays = (days: number) => {
    const base = startDate || suggestedStartDate || getTodayIso();
    setStartDate(base);
    setEndDate(addDaysToIso(base, Math.max(0, days - 1)));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedContent = workContent.trim();
    if (!trimmedContent) return;

    const normalizedStart = startDate.trim();
    let normalizedEnd = endDate.trim() || normalizedStart;
    const sIdx = parseIsoDayIndex(normalizedStart);
    const eIdx = parseIsoDayIndex(normalizedEnd);
    if (sIdx !== null && eIdx !== null && eIdx < sIdx) {
      normalizedEnd = normalizedStart;
    }

    const serializedStaff = serializeMultiStaff(staff, assigneeStaffIds, assigneeCustom);
    const now = new Date().toISOString();
    const isNew = !process;

    const cleanedLinks = linkedProcessIds.filter((id) => id && id !== process?.id);

    const saved: AdhocMaintenanceProcess = {
      id:
        process?.id ||
        `adhp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      adhocMaintenanceId: parentItem.id,
      displayOrder: Math.max(1, Math.round(Number(displayOrder) || nextOrder)),
      workContent: trimmedContent,
      startDate: normalizedStart,
      endDate: normalizedEnd,
      status,
      assigneeStaffId: serializedStaff.staffIds,
      assignee: serializedStaff.displayNames,
      linkedProcessIds: cleanedLinks.length > 0 ? cleanedLinks : undefined,
      memo: memo.trim(),
      hidden: process?.hidden ?? false,
      createdAt: process?.createdAt || now,
      updatedAt: now,
    };

    onSave(saved, isNew);
    onClose();
  };

  const handleRestore = () => {
    if (!process) return;
    onSave(
      {
        ...process,
        hidden: false,
        updatedAt: new Date().toISOString(),
      },
      false
    );
    onClose();
  };

  const canSubmit = workContent.trim().length > 0;

  return (
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/50 p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#1C1E22] rounded-xl border border-[#E0E0DB] dark:border-[#2D3138] shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        <ModalActionHeader
          title={process ? '整備工程を編集' : '整備工程を追加'}
          subtitle={
            parentItem.workContent ||
            parentItem.findings ||
            parentItem.location ||
            '整備記録の工程スケジュール'
          }
          icon={<BarChart3 className="w-4 h-4 text-[#2D5A7B] dark:text-[#5B96C2]" />}
          isHidden={Boolean(process?.hidden)}
          onClose={onClose}
        />

        <form
          id="adhoc-process-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 p-4 sm:p-5 space-y-4 overflow-y-auto"
        >
          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              作業内容 <span className="text-[#C43E3E] dark:text-[#E06C6C]">*</span>
            </label>
            <input
              type="text"
              required
              autoFocus
              value={workContent}
              onChange={(e) => setWorkContent(e.target.value)}
              placeholder="例: 交換部品の手配・納品待ち / 分解・清掃作業 / 組付・試運転"
              className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
                実施期間（開始日・終了日）
              </span>
              {durationDays !== null && (
                <span className="text-xs font-mono tabular-nums text-[#2D5A7B] dark:text-[#70A6CE] font-medium">
                  計 {durationDays}日間
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-[#7C818A] dark:text-[#8E95A0] mb-1">
                  開始日
                </label>
                <input
                  type="date"
                  value={startDate}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#7C818A] dark:text-[#8E95A0] mb-1">
                  終了日
                </label>
                <input
                  type="date"
                  value={endDate}
                  min={startDate || undefined}
                  onChange={(e) => handleEndDateChange(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2]"
                />
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] mr-0.5">
                期間クイック設定:
              </span>
              {[1, 2, 3, 5, 7].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => applyDurationDays(days)}
                  className={`h-7 px-2 rounded-md border text-[11px] font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                    durationDays === days
                      ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EDF3F7] dark:bg-[#1E2B36] text-[#2D5A7B] dark:text-[#70A6CE] font-semibold'
                      : 'border-[#E0E0DB] dark:border-[#323740] bg-white dark:bg-[#24272C] text-[#5A5E66] dark:text-[#A6ACB5] hover:border-[#2D5A7B]/60'
                  }`}
                >
                  {days}日
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_104px] gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                進捗状況
              </label>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740]">
                {ADHOC_PROCESS_STATUS_SUGGESTIONS.map((opt) => {
                  const active = status === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setStatus(opt)}
                      className={`h-8 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] shadow-xs border border-[#D4D4CE] dark:border-[#3A3F47]'
                          : 'text-[#5A5E66] dark:text-[#8E95A0] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                表示順序
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={displayOrder}
                onChange={(e) => setDisplayOrder(Math.max(1, Number(e.target.value) || 1))}
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2]"
              />
            </div>
          </div>

          <MultiStaffSelector
            label="担当"
            staff={staff}
            selectedStaffIds={assigneeStaffIds}
            customText={assigneeCustom}
            onChangeStaffIds={setAssigneeStaffIds}
            onChangeCustomText={setAssigneeCustom}
            compact
          />

          {(() => {
            const activeSiblings = sortProcesses(
              siblingProcesses.filter((p) => !p.hidden && p.id !== process?.id)
            );
            const downstreamNames = process
              ? getDownstreamLinkedProcessIds(siblingProcesses, process.id, parentItem.id)
                  .map((id) => siblingProcesses.find((p) => p.id === id))
                  .filter((p): p is AdhocMaintenanceProcess => Boolean(p && !p.hidden))
                  .map((p) => p.workContent || '工程')
              : [];

            if (activeSiblings.length === 0) return null;

            return (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#5B96C2]" />
                    <span>先行工程リンク（日付連動）</span>
                  </label>
                  {linkedProcessIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setLinkedProcessIds([])}
                      className="text-[11px] text-[#7C818A] hover:text-[#C43E3E] dark:hover:text-[#E88787] transition-colors"
                    >
                      すべて解除
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                  選択した先行工程の日付をずらすと、この工程も連動して移動します。
                </p>
                <div className="max-h-36 overflow-y-auto rounded-lg border border-[#E0E0DB] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#24272C] divide-y divide-[#EAEAE5] dark:divide-[#2D3138]">
                  {activeSiblings.map((cand) => {
                    const checked = linkedProcessIds.includes(cand.id);
                    const causesCycle = Boolean(
                      process &&
                        !checked &&
                        wouldCreateProcessLinkCycle(siblingProcesses, process.id, cand.id)
                    );
                    return (
                      <label
                        key={cand.id}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 text-xs transition-colors ${
                          causesCycle
                            ? 'opacity-50 cursor-not-allowed'
                            : 'cursor-pointer hover:bg-[#F1F3F5] dark:hover:bg-[#2A2F37]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={causesCycle}
                            onChange={() => {
                              setLinkedProcessIds((prev) =>
                                prev.includes(cand.id)
                                  ? prev.filter((id) => id !== cand.id)
                                  : [...prev, cand.id]
                              );
                            }}
                            className="w-3.5 h-3.5 rounded border-[#C8C8C2] text-[#2D5A7B] focus:ring-[#2D5A7B] shrink-0"
                          />
                          <span className="font-mono tabular-nums text-[10px] text-[#8E95A0] shrink-0">
                            #{cand.displayOrder}
                          </span>
                          <span className="text-[#1C1E21] dark:text-[#ECEEF0] font-medium truncate">
                            {cand.workContent || '名称未設定'}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0] shrink-0">
                          {causesCycle
                            ? '循環不可'
                            : formatDateRangeShort(cand.startDate, cand.endDate)}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {downstreamNames.length > 0 && (
                  <div className="text-[11px] text-[#2D5A7B] dark:text-[#70A6CE]">
                    連動する後続工程: {downstreamNames.join('、')}（この工程の日付変更に追従）
                  </div>
                )}
              </div>
            );
          })()}

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              メモ・作業詳細
            </label>
            <textarea
              rows={3}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="部品型番・業者連絡・注意点・申し送り事項など"
              className="w-full px-3 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2] resize-y"
            />
          </div>
        </form>

        <ModalActionFooter
          formId="adhoc-process-form"
          onCancel={onClose}
          saveLabel={process ? '更新する' : '追加する'}
          saveDisabled={!canSubmit}
          canDelete={Boolean(process && onDelete)}
          isHidden={Boolean(process?.hidden)}
          canRestore={Boolean(process?.hidden && canViewHidden)}
          onRestore={handleRestore}
          deleteConfirmMessage="この工程を非表示にします（一覧・ガントチャートから除外されます）。よろしいですか？"
          onConfirmDelete={
            process && onDelete
              ? () => {
                  onDelete(process.id);
                  onClose();
                }
              : undefined
          }
          resetKey={process?.id || 'new'}
        />
      </div>
    </div>
  );
};

interface MaintenanceGanttSectionProps {
  parentItem: AdhocMaintenance;
  processes: AdhocMaintenanceProcess[];
  staff: StaffMember[];
  canViewHidden?: boolean;
  onSaveProcess?: (process: AdhocMaintenanceProcess, isNew: boolean) => void;
  onDeleteProcess?: (processId: string) => void;
  onModalOpenChange?: (open: boolean) => void;
}

export const MaintenanceGanttSection: React.FC<MaintenanceGanttSectionProps> = ({
  parentItem,
  processes,
  staff,
  canViewHidden = false,
  onSaveProcess,
  onDeleteProcess,
  onModalOpenChange,
}) => {
  const [viewMode, setViewMode] = useState<'gantt' | 'list'>('gantt');
  const [sortMode, setSortMode] = useState<'manual' | 'startDate' | 'assignee' | 'status'>('manual');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProcess, setEditingProcess] = useState<AdhocMaintenanceProcess | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Horizontal bar drag / resize state
  const [barDrag, setBarDrag] = useState<{
    procId: string;
    mode: 'move' | 'resize-start' | 'resize-end';
    originStartIdx: number;
    originEndIdx: number;
    previewStartIdx: number;
    previewEndIdx: number;
    hasMoved: boolean;
    proc: AdhocMaintenanceProcess;
  } | null>(null);
  const barDragRef = useRef<typeof barDrag>(null);
  const suppressBarClickUntilRef = useRef<number>(0);

  // Row vertical drag-and-drop reorder state
  const [draggingRowId, setDraggingRowId] = useState<string | null>(null);
  const [dragOverRow, setDragOverRow] = useState<{
    id: string;
    position: 'above' | 'below';
  } | null>(null);

  // Interactive quick-link mode & hover highlighting
  const [linkingSourceId, setLinkingSourceId] = useState<string | null>(null);
  const [hoveredProcId, setHoveredProcId] = useState<string | null>(null);

  useEffect(() => {
    onModalOpenChange?.(modalOpen);
    return () => {
      if (modalOpen) onModalOpenChange?.(false);
    };
  }, [modalOpen, onModalOpenChange]);

  useEffect(() => {
    if (!linkingSourceId || modalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setLinkingSourceId(null);
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => window.removeEventListener('keydown', handleKey, true);
  }, [linkingSourceId, modalOpen]);

  const itemProcesses = useMemo(() => {
    const filtered = processes.filter(
      (p) => p.adhocMaintenanceId === parentItem.id && (canViewHidden || !p.hidden)
    );
    const base = sortProcesses(filtered);
    if (sortMode === 'manual') return base;
    return [...base].sort((a, b) => {
      if (sortMode === 'startDate') {
        const sc = (a.startDate || '\uffff').localeCompare(b.startDate || '\uffff');
        if (sc !== 0) return sc;
      } else if (sortMode === 'assignee') {
        const la = resolveMultiStaffLabel(staff, a.assigneeStaffId, a.assignee).trim() || '\uffff';
        const lb = resolveMultiStaffLabel(staff, b.assigneeStaffId, b.assignee).trim() || '\uffff';
        const ac = la.localeCompare(lb, 'ja');
        if (ac !== 0) return ac;
      } else if (sortMode === 'status') {
        const order: Record<AdhocProcessStatus, number> = {
          進行中: 0,
          未着手: 1,
          保留: 2,
          完了: 3,
        };
        const stc = order[normalizeProcessStatus(a.status)] - order[normalizeProcessStatus(b.status)];
        if (stc !== 0) return stc;
      }
      return (a.displayOrder || 9999) - (b.displayOrder || 9999);
    });
  }, [processes, parentItem.id, canViewHidden, sortMode, staff]);

  const activeProcesses = useMemo(
    () => itemProcesses.filter((p) => !p.hidden),
    [itemProcesses]
  );

  const summaryStats = useMemo(() => {
    const total = activeProcesses.length;
    const completed = activeProcesses.filter((p) => p.status === '完了').length;
    let minDay: number | null = null;
    let maxDay: number | null = null;
    for (const p of activeProcesses) {
      const s = parseIsoDayIndex(p.startDate);
      const e = parseIsoDayIndex(p.endDate || p.startDate);
      if (s !== null) {
        minDay = minDay === null ? s : Math.min(minDay, s);
      }
      if (e !== null) {
        maxDay = maxDay === null ? e : Math.max(maxDay, e);
      } else if (s !== null) {
        maxDay = maxDay === null ? s : Math.max(maxDay, s);
      }
    }
    const spanDays = minDay !== null && maxDay !== null ? Math.max(1, maxDay - minDay + 1) : null;
    return {
      total,
      completed,
      minIso: minDay !== null ? dayIndexToIso(minDay) : '',
      maxIso: maxDay !== null ? dayIndexToIso(maxDay) : '',
      spanDays,
    };
  }, [activeProcesses]);

  const todayIdx = useMemo(() => parseIsoDayIndex(getTodayIso()), []);

  const parentStartIdx = useMemo(
    () => parseIsoDayIndex(parentItem.maintenanceStartDate),
    [parentItem.maintenanceStartDate]
  );
  const parentEndIdx = useMemo(
    () =>
      parseIsoDayIndex(parentItem.maintenanceEndDate) ??
      (parentStartIdx !== null && parentItem.plannedWorkDays && parentItem.plannedWorkDays > 0
        ? parentStartIdx + Math.max(0, Math.round(parentItem.plannedWorkDays) - 1)
        : parentStartIdx),
    [parentItem.maintenanceEndDate, parentStartIdx, parentItem.plannedWorkDays]
  );

  const timeline = useMemo(() => {
    const dayIndices: number[] = [];
    for (const p of itemProcesses) {
      const s = parseIsoDayIndex(p.startDate);
      const e = parseIsoDayIndex(p.endDate || p.startDate);
      if (s !== null) dayIndices.push(s);
      if (e !== null) dayIndices.push(e);
    }
    if (parentStartIdx !== null) dayIndices.push(parentStartIdx);
    if (parentEndIdx !== null) dayIndices.push(parentEndIdx);

    const fallbackAnchor = todayIdx ?? Math.floor(Date.now() / MS_PER_DAY);
    let rangeStart = dayIndices.length > 0 ? Math.min(...dayIndices) - 1 : fallbackAnchor - 1;
    let rangeEnd = dayIndices.length > 0 ? Math.max(...dayIndices) + 1 : fallbackAnchor + 8;

    // Ensure at least 10 days so the Gantt grid looks well-proportioned
    const minSpan = 10;
    if (rangeEnd - rangeStart + 1 < minSpan) {
      rangeEnd = rangeStart + minSpan - 1;
    }

    // Cap extreme spans at 180 days around the earliest process so DOM stays responsive
    const maxSpan = 180;
    if (rangeEnd - rangeStart + 1 > maxSpan) {
      rangeEnd = rangeStart + maxSpan - 1;
    }

    const totalDays = rangeEnd - rangeStart + 1;
    const days = Array.from({ length: totalDays }, (_, i) => dayIndexToParts(rangeStart + i));

    // Group consecutive days by Year-Month for top header row
    const monthGroups: { key: string; label: string; count: number }[] = [];
    for (const d of days) {
      const key = `${d.year}-${d.month}`;
      const last = monthGroups[monthGroups.length - 1];
      if (last && last.key === key) {
        last.count += 1;
      } else {
        monthGroups.push({
          key,
          label: `${d.year}年${d.month}月`,
          count: 1,
        });
      }
    }

    const dayWidth = totalDays > 45 ? 28 : 34;
    const todayOffset =
      todayIdx !== null && todayIdx >= rangeStart && todayIdx <= rangeEnd
        ? todayIdx - rangeStart
        : null;

    return {
      rangeStart,
      rangeEnd,
      totalDays,
      days,
      monthGroups,
      dayWidth,
      totalWidth: totalDays * dayWidth,
      todayOffset,
    };
  }, [itemProcesses, parentStartIdx, parentEndIdx, todayIdx]);

  const nextOrder = useMemo(() => {
    const maxOrd = itemProcesses.reduce(
      (max, p) => Math.max(max, Number.isFinite(p.displayOrder) ? p.displayOrder : 0),
      0
    );
    return maxOrd + 1;
  }, [itemProcesses]);

  const suggestedStartDate = useMemo(() => {
    let latestEnd: number | null = null;
    for (const p of activeProcesses) {
      const e = parseIsoDayIndex(p.endDate || p.startDate);
      if (e !== null) {
        latestEnd = latestEnd === null ? e : Math.max(latestEnd, e);
      }
    }
    if (latestEnd !== null) return dayIndexToIso(latestEnd + 1);
    if (parentItem.maintenanceStartDate) return parentItem.maintenanceStartDate;
    return getTodayIso();
  }, [activeProcesses, parentItem.maintenanceStartDate]);

  const openAddModal = () => {
    setEditingProcess(null);
    setModalOpen(true);
  };

  const openEditModal = (proc: AdhocMaintenanceProcess) => {
    setEditingProcess(proc);
    setModalOpen(true);
  };

  const handleQuickStatusCycle = (proc: AdhocMaintenanceProcess) => {
    if (!onSaveProcess) return;
    const currentStatus = normalizeProcessStatus(proc.status);
    const nextStatus = NEXT_STATUS_CYCLE[currentStatus] || '進行中';
    onSaveProcess(
      {
        ...proc,
        status: nextStatus,
        updatedAt: new Date().toISOString(),
      },
      false
    );
  };

  const canEdit = Boolean(onSaveProcess);

  const linkingSourceProc = useMemo(
    () => (linkingSourceId ? activeProcesses.find((p) => p.id === linkingSourceId) || null : null),
    [linkingSourceId, activeProcesses]
  );

  useEffect(() => {
    if (linkingSourceId && !linkingSourceProc) {
      setLinkingSourceId(null);
    }
  }, [linkingSourceId, linkingSourceProc]);

  const handleToggleProcessLink = useCallback(
    (predecessorId: string, targetProc: AdhocMaintenanceProcess) => {
      if (!onSaveProcess || predecessorId === targetProc.id) return;
      const existing = parseLinkedProcessIds(targetProc.linkedProcessIds);
      const isAlreadyLinked = existing.includes(predecessorId);
      if (!isAlreadyLinked && wouldCreateProcessLinkCycle(activeProcesses, targetProc.id, predecessorId)) {
        return;
      }
      const nextLinks = isAlreadyLinked
        ? existing.filter((id) => id !== predecessorId)
        : [...existing, predecessorId];
      onSaveProcess(
        {
          ...targetProc,
          linkedProcessIds: nextLinks.length > 0 ? nextLinks : undefined,
          updatedAt: new Date().toISOString(),
        },
        false
      );
    },
    [activeProcesses, onSaveProcess]
  );

  const dragPreviewMap = useMemo(() => {
    if (!barDrag || !barDrag.hasMoved) {
      return new Map<string, { startDate: string; endDate: string; deltaDays: number }>();
    }
    return computeLinkedDragPreview(
      activeProcesses,
      barDrag.proc,
      dayIndexToIso(barDrag.previewStartIdx),
      dayIndexToIso(barDrag.previewEndIdx)
    );
  }, [barDrag, activeProcesses]);

  const processById = useMemo(
    () => new Map(itemProcesses.map((p) => [p.id, p])),
    [itemProcesses]
  );

  const ganttLayoutByProcId = useMemo(() => {
    const map = new Map<
      string,
      {
        rowIndex: number;
        sIdx: number | null;
        eIdx: number | null;
        leftPx: number;
        widthPx: number;
        rightPx: number;
        centerY: number;
      }
    >();
    itemProcesses.forEach((proc, rowIndex) => {
      const originSIdx = parseIsoDayIndex(proc.startDate);
      const rawEnd = parseIsoDayIndex(proc.endDate || proc.startDate);
      const originEIdx =
        originSIdx !== null && rawEnd !== null ? Math.max(originSIdx, rawEnd) : originSIdx;
      const isDraggingThisBar = barDrag?.procId === proc.id && barDrag.hasMoved;
      const linkedPreview = !isDraggingThisBar ? dragPreviewMap.get(proc.id) : undefined;
      const sIdx = isDraggingThisBar
        ? barDrag!.previewStartIdx
        : linkedPreview
          ? parseIsoDayIndex(linkedPreview.startDate)
          : originSIdx;
      const eIdx = isDraggingThisBar
        ? barDrag!.previewEndIdx
        : linkedPreview
          ? parseIsoDayIndex(linkedPreview.endDate)
          : originEIdx;

      if (sIdx !== null && eIdx !== null) {
        const clampedStart = Math.max(sIdx, timeline.rangeStart);
        const clampedEnd = Math.min(eIdx, timeline.rangeEnd);
        if (clampedEnd >= clampedStart) {
          const leftPx = (clampedStart - timeline.rangeStart) * timeline.dayWidth + 2;
          const widthPx = Math.max(
            timeline.dayWidth - 4,
            (clampedEnd - clampedStart + 1) * timeline.dayWidth - 4
          );
          map.set(proc.id, {
            rowIndex,
            sIdx,
            eIdx,
            leftPx,
            widthPx,
            rightPx: leftPx + widthPx,
            centerY: rowIndex * PROCESS_ROW_HEIGHT + PROCESS_ROW_HEIGHT / 2,
          });
        }
      }
    });
    return map;
  }, [itemProcesses, barDrag, dragPreviewMap, timeline.rangeStart, timeline.rangeEnd, timeline.dayWidth]);

  const ganttDependencyLines = useMemo(() => {
    const lines: Array<{
      key: string;
      fromId: string;
      toId: string;
      path: string;
      arrowPoints: string;
      isHighlighted: boolean;
    }> = [];
    for (const proc of itemProcesses) {
      if (proc.hidden) continue;
      const targetGeom = ganttLayoutByProcId.get(proc.id);
      if (!targetGeom) continue;
      const predIds = getActivePredecessorIds(proc, activeProcesses);
      for (const predId of predIds) {
        const sourceGeom = ganttLayoutByProcId.get(predId);
        if (!sourceGeom) continue;
        const { path, arrowPoints } = buildGanttLinkPath(
          sourceGeom.rightPx,
          sourceGeom.centerY,
          targetGeom.leftPx,
          targetGeom.centerY,
          PROCESS_ROW_HEIGHT
        );
        const isHighlighted =
          hoveredProcId === proc.id ||
          hoveredProcId === predId ||
          linkingSourceId === predId ||
          (barDrag?.hasMoved &&
            (barDrag.procId === predId ||
              barDrag.procId === proc.id ||
              dragPreviewMap.has(proc.id)));
        lines.push({
          key: `${predId}->${proc.id}`,
          fromId: predId,
          toId: proc.id,
          path,
          arrowPoints,
          isHighlighted: Boolean(isHighlighted),
        });
      }
    }
    return lines;
  }, [itemProcesses, activeProcesses, ganttLayoutByProcId, hoveredProcId, linkingSourceId, barDrag, dragPreviewMap]);

  const reorderProcessRows = useCallback(
    (sourceId: string, targetId: string, position: 'above' | 'below') => {
      if (!onSaveProcess || sourceId === targetId) return;
      const source = itemProcesses.find((p) => p.id === sourceId);
      if (!source || !itemProcesses.some((p) => p.id === targetId)) return;

      const withoutSource = itemProcesses.filter((p) => p.id !== sourceId);
      const targetIdx = withoutSource.findIndex((p) => p.id === targetId);
      if (targetIdx === -1) return;
      withoutSource.splice(position === 'below' ? targetIdx + 1 : targetIdx, 0, source);

      const nowIso = new Date().toISOString();
      withoutSource.forEach((proc, index) => {
        const nextOrder = index + 1;
        if (proc.displayOrder !== nextOrder) {
          onSaveProcess({ ...proc, displayOrder: nextOrder, updatedAt: nowIso }, false);
        }
      });
      setSortMode('manual');
    },
    [itemProcesses, onSaveProcess]
  );

  const startProcessBarDrag = useCallback(
    (
      e: React.PointerEvent,
      proc: AdhocMaintenanceProcess,
      mode: 'move' | 'resize-start' | 'resize-end',
      originStartIdx: number,
      originEndIdx: number
    ) => {
      if (!onSaveProcess) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      e.stopPropagation();
      const startX = e.clientX;
      const dayWidth = timeline.dayWidth;

      const initial = {
        procId: proc.id,
        mode,
        originStartIdx,
        originEndIdx,
        previewStartIdx: originStartIdx,
        previewEndIdx: originEndIdx,
        hasMoved: false,
        proc,
      };
      barDragRef.current = initial;

      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const cur = barDragRef.current;
        if (!cur) return;
        const dx = moveEvent.clientX - startX;
        if (!cur.hasMoved && Math.abs(dx) < 5) return;

        if (!cur.hasMoved) {
          document.body.style.userSelect = 'none';
          document.body.style.cursor = cur.mode === 'move' ? 'grabbing' : 'ew-resize';
        }

        const deltaDays = Math.round(dx / dayWidth);
        let nextStart = cur.originStartIdx;
        let nextEnd = cur.originEndIdx;

        if (cur.mode === 'move') {
          nextStart = cur.originStartIdx + deltaDays;
          nextEnd = cur.originEndIdx + deltaDays;
        } else if (cur.mode === 'resize-start') {
          nextStart = Math.min(cur.originEndIdx, cur.originStartIdx + deltaDays);
        } else {
          nextEnd = Math.max(cur.originStartIdx, cur.originEndIdx + deltaDays);
        }

        if (cur.hasMoved && cur.previewStartIdx === nextStart && cur.previewEndIdx === nextEnd) {
          return;
        }

        const updated = {
          ...cur,
          hasMoved: true,
          previewStartIdx: nextStart,
          previewEndIdx: nextEnd,
        };
        barDragRef.current = updated;
        setBarDrag(updated);
      };

      const finish = (commit: boolean) => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handleUp);
        window.removeEventListener('pointercancel', handleCancel);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;

        const finalDrag = barDragRef.current;
        barDragRef.current = null;
        setBarDrag(null);

        if (!finalDrag || !finalDrag.hasMoved) return;
        suppressBarClickUntilRef.current = Date.now() + 260;

        if (!commit) return;
        if (
          finalDrag.previewStartIdx === finalDrag.originStartIdx &&
          finalDrag.previewEndIdx === finalDrag.originEndIdx
        ) {
          return;
        }

        onSaveProcess(
          {
            ...finalDrag.proc,
            startDate: dayIndexToIso(finalDrag.previewStartIdx),
            endDate: dayIndexToIso(finalDrag.previewEndIdx),
            updatedAt: new Date().toISOString(),
          },
          false
        );
      };

      const handleUp = () => finish(true);
      const handleCancel = () => finish(false);

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handleUp);
      window.addEventListener('pointercancel', handleCancel);
    },
    [onSaveProcess, timeline.dayWidth]
  );

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-[#E8E8E4] dark:border-[#2B2F36]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="text-xs font-semibold tracking-wider text-[#5A5E66] dark:text-[#9AA0A8] inline-flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#5B96C2]" />
              <span>整備工程</span>
              <span className="font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                ({activeProcesses.length}件)
              </span>
            </h3>
            {summaryStats.total > 0 && (
              <span className="text-[11px] font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                {summaryStats.minIso && (
                  <>
                    {formatDateRangeShort(summaryStats.minIso, summaryStats.maxIso)}
                    {summaryStats.spanDays ? ` (${summaryStats.spanDays}日間)` : ''}
                    {' · '}
                  </>
                )}
                完了 {summaryStats.completed}/{summaryStats.total}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {itemProcesses.length > 1 && (
            <div className="relative inline-flex items-center">
              <ArrowUpDown className="w-3 h-3 text-[#7C818A] absolute left-2 pointer-events-none" />
              <select
                value={sortMode}
                onChange={(e) =>
                  setSortMode(e.target.value as 'manual' | 'startDate' | 'assignee' | 'status')
                }
                aria-label="工程の並び順"
                className="h-8 pl-6 pr-2 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-white dark:bg-[#1C1E22] text-[11px] font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
              >
                <option value="manual">表示順（手動）</option>
                <option value="startDate">開始日順</option>
                <option value="assignee">担当順</option>
                <option value="status">ステータス順</option>
              </select>
            </div>
          )}

          {itemProcesses.length > 0 && (
            <div className="inline-flex items-center rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-[#F4F4F2] dark:bg-[#24272C] p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('gantt')}
                className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                  viewMode === 'gantt'
                    ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] shadow-xs'
                    : 'text-[#5A5E66] dark:text-[#8E95A0] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]'
                }`}
              >
                <BarChart3 className="w-3 h-3" />
                <span>ガント</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`h-7 px-2 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                  viewMode === 'list'
                    ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] shadow-xs'
                    : 'text-[#5A5E66] dark:text-[#8E95A0] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]'
                }`}
              >
                <List className="w-3 h-3" />
                <span>一覧</span>
              </button>
            </div>
          )}

          {canEdit && (
            <button
              type="button"
              onClick={openAddModal}
              className="h-8 px-2.5 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>工程を追加</span>
            </button>
          )}
        </div>
      </div>

      {itemProcesses.length === 0 ? (
        <div className="rounded-lg border border-dashed border-[#D4D4CE] dark:border-[#363B44] bg-[#FAFAF8] dark:bg-[#181A1E] px-4 py-6 text-center space-y-2.5">
          <div className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
            工程はまだ登録されていません。開始日・終了日・作業内容を登録するとガントチャートで進捗を管理できます。
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={openAddModal}
              className="h-8 px-3 rounded-md border border-[#2D5A7B]/40 dark:border-[#5B96C2]/50 bg-white dark:bg-[#24272C] hover:bg-[#EDF3F7] dark:hover:bg-[#1E2B36] text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>最初の工程を追加</span>
            </button>
          )}
        </div>
      ) : viewMode === 'gantt' ? (
        <div className="space-y-2">
          {linkingSourceProc && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#2D5A7B]/40 dark:border-[#5B96C2]/50 bg-[#EDF3F7] dark:bg-[#1E2B36] text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
              <div className="flex items-center gap-2 min-w-0">
                <Link2 className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                <span className="truncate">
                  リンク設定中: <strong className="font-semibold">「{linkingSourceProc.workContent || '工程'}」</strong>
                  <span className="text-[#5A5E66] dark:text-[#A6ACB5]">
                    {' '}→ 連動させる後続工程をクリックしてリンク作成／解除
                  </span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLinkingSourceId(null)}
                className="h-6 px-2 rounded border border-[#2D5A7B]/40 dark:border-[#5B96C2]/50 bg-white dark:bg-[#1C1E22] text-[11px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#F4F4F2] dark:hover:bg-[#24272C] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
              >
                <X className="w-3 h-3" />
                <span>完了</span>
              </button>
            </div>
          )}

          <div className="rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] overflow-hidden">
            <div ref={scrollContainerRef} className="overflow-x-auto">
              <div
                style={{
                  minWidth: `${176 + timeline.totalWidth}px`,
                }}
              >
                {/* Header: Month row + Day row */}
                <div className="flex border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#F8F8F6] dark:bg-[#181A1E]">
                  <div className="sticky left-0 z-20 w-44 sm:w-56 shrink-0 border-r border-[#E0E0DB] dark:border-[#2D3138] bg-[#F8F8F6] dark:bg-[#181A1E] px-3 py-2 flex flex-col justify-end">
                    <span className="text-[11px] font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                      工程・作業内容
                    </span>
                  </div>

                  <div className="shrink-0" style={{ width: `${timeline.totalWidth}px` }}>
                    {/* Month band */}
                    <div className="flex border-b border-[#EAEAE5] dark:border-[#272B31]">
                      {timeline.monthGroups.map((mg) => (
                        <div
                          key={mg.key}
                          style={{ width: `${mg.count * timeline.dayWidth}px` }}
                          className="px-2 py-1 text-[10px] font-semibold font-mono tabular-nums text-[#5A5E66] dark:text-[#9AA0A8] border-r border-[#E0E0DB] dark:border-[#2D3138] last:border-r-0 truncate"
                        >
                          {mg.label}
                        </div>
                      ))}
                    </div>

                    {/* Day band */}
                    <div className="flex">
                      {timeline.days.map((d, idx) => {
                        const isToday = timeline.todayOffset === idx;
                        const isSun = d.dow === 0;
                        const isSat = d.dow === 6;
                        return (
                          <div
                            key={d.iso}
                            style={{ width: `${timeline.dayWidth}px` }}
                            className={`py-1 text-center border-r border-[#EAEAE5] dark:border-[#272B31] last:border-r-0 select-none ${
                              isToday
                                ? 'bg-[#2D5A7B]/12 dark:bg-[#5B96C2]/18 font-semibold'
                                : isSun || isSat
                                  ? 'bg-[#F1F1EE]/80 dark:bg-[#15171A]'
                                  : ''
                            }`}
                          >
                            <div
                              className={`text-[11px] leading-tight font-mono tabular-nums ${
                                isToday
                                  ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                  : isSun
                                    ? 'text-[#B43D3D] dark:text-[#E88787]'
                                    : isSat
                                      ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                      : 'text-[#1C1E21] dark:text-[#ECEEF0]'
                              }`}
                            >
                              {d.day}
                            </div>
                            <div
                              className={`text-[9px] leading-tight ${
                                isToday
                                  ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                  : isSun
                                    ? 'text-[#B43D3D]/85 dark:text-[#E88787]/85'
                                    : isSat
                                      ? 'text-[#2D5A7B]/85 dark:text-[#70A6CE]/85'
                                      : 'text-[#8E95A0]'
                              }`}
                            >
                              {WEEKDAYS_JA[d.dow]}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Body rows + Today marker */}
                <div className="relative">
                  {/* Optional parent planned schedule reference bar */}
                  {parentStartIdx !== null && parentEndIdx !== null && (
                    <div className="flex border-b border-[#EAEAE5] dark:border-[#272B31] bg-[#FAFAF8] dark:bg-[#191B1F]">
                      <div className="sticky left-0 z-10 w-44 sm:w-56 shrink-0 border-r border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#191B1F] px-3 py-1.5 flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1 truncate">
                          <Calendar className="w-3 h-3 shrink-0" />
                          <span>整備予定期間</span>
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-[#8E95A0] shrink-0">
                          {formatDateRangeShort(
                            dayIndexToIso(parentStartIdx),
                            dayIndexToIso(parentEndIdx)
                          )}
                        </span>
                      </div>
                      <div
                        className="relative shrink-0 h-7 flex items-center"
                        style={{ width: `${timeline.totalWidth}px` }}
                      >
                        {/* Day gridlines */}
                        <div className="absolute inset-0 flex pointer-events-none">
                          {timeline.days.map((d) => (
                            <div
                              key={d.iso}
                              style={{ width: `${timeline.dayWidth}px` }}
                              className={`h-full border-r border-[#F0F0EC] dark:border-[#24282E] last:border-r-0 ${
                                d.dow === 0 || d.dow === 6
                                  ? 'bg-[#F4F4F1]/60 dark:bg-[#16181C]/60'
                                  : ''
                              }`}
                            />
                          ))}
                        </div>
                        {(() => {
                          const clampedStart = Math.max(parentStartIdx, timeline.rangeStart);
                          const clampedEnd = Math.min(parentEndIdx, timeline.rangeEnd);
                          if (clampedEnd < clampedStart) return null;
                          const leftPx = (clampedStart - timeline.rangeStart) * timeline.dayWidth + 2;
                          const widthPx = Math.max(
                            timeline.dayWidth - 4,
                            (clampedEnd - clampedStart + 1) * timeline.dayWidth - 4
                          );
                          return (
                            <div
                              style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                              className="absolute h-3.5 rounded-sm border border-dashed border-[#2D5A7B]/45 dark:border-[#5B96C2]/55 bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15"
                              title={`整備予定: ${formatDateRangeShort(
                                dayIndexToIso(parentStartIdx),
                                dayIndexToIso(parentEndIdx)
                              )}`}
                            />
                          );
                        })()}
                      </div>
                    </div>
                  )}

                  {/* Process rows + SVG dependency connectors */}
                  <div className="relative">
                    {ganttDependencyLines.length > 0 && (
                      <svg
                        aria-hidden="true"
                        width={timeline.totalWidth}
                        height={itemProcesses.length * PROCESS_ROW_HEIGHT}
                        className="pointer-events-none absolute top-0 left-44 sm:left-56 z-[4] overflow-visible"
                      >
                        {ganttDependencyLines.map((line) => (
                          <g
                            key={line.key}
                            className={
                              line.isHighlighted
                                ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                : 'text-[#5A7A94]/65 dark:text-[#7BA4C4]/60'
                            }
                          >
                            <path
                              d={line.path}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth={line.isHighlighted ? 2 : 1.4}
                              strokeLinejoin="round"
                            />
                            <polygon points={line.arrowPoints} fill="currentColor" />
                          </g>
                        ))}
                      </svg>
                    )}

                    {itemProcesses.map((proc, index) => {
                      const originSIdx = parseIsoDayIndex(proc.startDate);
                      const rawEnd = parseIsoDayIndex(proc.endDate || proc.startDate);
                      const originEIdx =
                        originSIdx !== null && rawEnd !== null
                          ? Math.max(originSIdx, rawEnd)
                          : originSIdx;
                      const isDraggingThisBar =
                        barDrag?.procId === proc.id && barDrag.hasMoved;
                      const linkedPreview = !isDraggingThisBar
                        ? dragPreviewMap.get(proc.id)
                        : undefined;
                      const isCascadingPreview = Boolean(linkedPreview);
                      const sIdx = isDraggingThisBar
                        ? barDrag!.previewStartIdx
                        : linkedPreview
                          ? parseIsoDayIndex(linkedPreview.startDate)
                          : originSIdx;
                      const eIdx = isDraggingThisBar
                        ? barDrag!.previewEndIdx
                        : linkedPreview
                          ? parseIsoDayIndex(linkedPreview.endDate)
                          : originEIdx;
                      const displayStartIso =
                        sIdx !== null ? dayIndexToIso(sIdx) : proc.startDate;
                      const displayEndIso =
                        eIdx !== null ? dayIndexToIso(eIdx) : proc.endDate || proc.startDate;
                      const daysCount =
                        sIdx !== null && eIdx !== null
                          ? Math.max(1, eIdx - sIdx + 1)
                          : computeInclusiveDays(proc.startDate, proc.endDate);
                      const statusStyle = getProcessStatusStyles(proc.status);
                      const assigneeLabel = resolveMultiStaffLabel(
                        staff,
                        proc.assigneeStaffId,
                        proc.assignee
                      );
                      const activePredIds = getActivePredecessorIds(proc, activeProcesses);
                      const predLabels = activePredIds
                        .map((id) => processById.get(id))
                        .filter((p): p is AdhocMaintenanceProcess => Boolean(p))
                        .map((p) => p.workContent || `#${p.displayOrder}`);
                      const isLinkSource = linkingSourceId === proc.id;
                      const isLinkedFromActiveSource = Boolean(
                        linkingSourceId && activePredIds.includes(linkingSourceId)
                      );
                      const wouldCycleFromSource = Boolean(
                        linkingSourceId &&
                          linkingSourceId !== proc.id &&
                          !isLinkedFromActiveSource &&
                          wouldCreateProcessLinkCycle(activeProcesses, proc.id, linkingSourceId)
                      );
                      const isLinkTargetMode = Boolean(
                        linkingSourceId && !proc.hidden && linkingSourceId !== proc.id
                      );

                      const tooltipLines = [
                        `${proc.workContent || '工程'} [${proc.status}]`,
                        `期間: ${displayStartIso || '未設定'} 〜 ${displayEndIso || displayStartIso || '未設定'}${daysCount ? ` (${daysCount}日間)` : ''}`,
                        assigneeLabel ? `担当: ${assigneeLabel}` : '',
                        predLabels.length > 0 ? `リンク元（先行工程）: ${predLabels.join('、')}` : '',
                        proc.memo ? `メモ: ${proc.memo}` : '',
                        canEdit ? 'ドラッグで移動 / 左右の端をドラッグで期間伸縮' : '',
                      ]
                        .filter(Boolean)
                        .join('\n');

                      const layoutGeom = ganttLayoutByProcId.get(proc.id);
                      const barGeometry = layoutGeom
                        ? { leftPx: layoutGeom.leftPx, widthPx: layoutGeom.widthPx }
                        : null;

                      const isRowBeingDragged = draggingRowId === proc.id;
                      const isDropAbove =
                        dragOverRow?.id === proc.id && dragOverRow.position === 'above';
                      const isDropBelow =
                        dragOverRow?.id === proc.id && dragOverRow.position === 'below';

                      return (
                        <div
                          key={proc.id}
                          style={{ height: `${PROCESS_ROW_HEIGHT}px` }}
                          onMouseEnter={() => setHoveredProcId(proc.id)}
                          onMouseLeave={() =>
                            setHoveredProcId((cur) => (cur === proc.id ? null : cur))
                          }
                          onDragOver={(e) => {
                            if (!draggingRowId || draggingRowId === proc.id) return;
                            e.preventDefault();
                            e.dataTransfer.dropEffect = 'move';
                            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                            const position: 'above' | 'below' =
                              e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
                            if (
                              !dragOverRow ||
                              dragOverRow.id !== proc.id ||
                              dragOverRow.position !== position
                            ) {
                              setDragOverRow({ id: proc.id, position });
                            }
                          }}
                          onDrop={(e) => {
                            if (!draggingRowId) return;
                            e.preventDefault();
                            const pos =
                              dragOverRow && dragOverRow.id === proc.id
                                ? dragOverRow.position
                                : 'above';
                            reorderProcessRows(draggingRowId, proc.id, pos);
                            setDraggingRowId(null);
                            setDragOverRow(null);
                          }}
                          className={`flex border-b border-[#EAEAE5] dark:border-[#272B31] last:border-b-0 group transition-colors ${
                            proc.hidden
                              ? 'opacity-60'
                              : isLinkSource
                                ? 'bg-[#EDF3F7]/85 dark:bg-[#1E2B36]/85'
                                : isLinkTargetMode && !wouldCycleFromSource
                                  ? 'hover:bg-[#EDF3F7]/70 dark:hover:bg-[#1E2B36]/70'
                                  : 'hover:bg-[#FAFAF8] dark:hover:bg-[#202328]'
                          } ${isRowBeingDragged ? 'opacity-45' : ''} ${
                            isDropAbove
                              ? 'shadow-[inset_0_2px_0_0_#2D5A7B] dark:shadow-[inset_0_2px_0_0_#5B96C2]'
                              : isDropBelow
                                ? 'shadow-[inset_0_-2px_0_0_#2D5A7B] dark:shadow-[inset_0_-2px_0_0_#5B96C2]'
                                : ''
                          }`}
                        >
                          {/* Sticky task info cell */}
                          <div
                            className={`sticky left-0 z-10 w-44 sm:w-56 shrink-0 border-r border-[#E0E0DB] dark:border-[#2D3138] pl-1.5 pr-2 py-1.5 flex items-center gap-1 transition-colors overflow-hidden ${
                              isLinkSource
                                ? 'bg-[#EDF3F7] dark:bg-[#1E2B36]'
                                : 'bg-white dark:bg-[#1C1E22] group-hover:bg-[#FAFAF8] dark:group-hover:bg-[#202328]'
                            }`}
                          >
                            {canEdit && itemProcesses.length > 1 && (
                              <div
                                draggable
                                onDragStart={(e) => {
                                  setDraggingRowId(proc.id);
                                  e.dataTransfer.effectAllowed = 'move';
                                  try {
                                    e.dataTransfer.setData('text/plain', proc.id);
                                  } catch {
                                    // ignore
                                  }
                                }}
                                onDragEnd={() => {
                                  setDraggingRowId(null);
                                  setDragOverRow(null);
                                }}
                                title="ドラッグして工程を並べ替え"
                                aria-label="ドラッグして並べ替え"
                                className="w-4 h-5 flex items-center justify-center rounded text-[#A0A5AE] hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#2C3038] cursor-grab active:cursor-grabbing shrink-0"
                              >
                                <GripVertical className="w-3.5 h-3.5" />
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                if (!canEdit) return;
                                if (isLinkTargetMode && linkingSourceId) {
                                  if (!wouldCycleFromSource) {
                                    handleToggleProcessLink(linkingSourceId, proc);
                                  }
                                  return;
                                }
                                openEditModal(proc);
                              }}
                              disabled={!canEdit || wouldCycleFromSource}
                              title={tooltipLines}
                              className={`min-w-0 flex-1 text-left ${
                                wouldCycleFromSource ? 'opacity-45 cursor-not-allowed' : ''
                              }`}
                            >
                              <div className="flex items-baseline gap-1 min-w-0">
                                <span className="text-[10px] font-mono tabular-nums text-[#8E95A0] shrink-0">
                                  {proc.displayOrder || index + 1}.
                                </span>
                                <span className="text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                                  {proc.workContent || '名称未設定'}
                                </span>
                                {proc.hidden && (
                                  <span className="text-[10px] font-semibold text-[#A32D2D] dark:text-[#E88787] shrink-0">
                                    [非表示]
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1 text-[10px] text-[#7C818A] dark:text-[#8E95A0] truncate">
                                <span
                                  className={`font-mono tabular-nums ${
                                    isDraggingThisBar || isCascadingPreview
                                      ? 'font-bold text-[#2D5A7B] dark:text-[#70A6CE]'
                                      : ''
                                  }`}
                                >
                                  {formatDateRangeShort(displayStartIso, displayEndIso)}
                                </span>
                                {daysCount !== null && (
                                  <span className="font-mono tabular-nums">· {daysCount}日</span>
                                )}
                                <span className={`font-medium ${statusStyle.textColor}`}>
                                  · {proc.status}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-[#8E95A0] truncate">
                                {isLinkTargetMode ? (
                                  <span
                                    className={`font-medium ${
                                      wouldCycleFromSource
                                        ? 'text-[#A0A5AE]'
                                        : isLinkedFromActiveSource
                                          ? 'text-[#C43E3E] dark:text-[#E88787]'
                                          : 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                    }`}
                                  >
                                    {wouldCycleFromSource
                                      ? '循環リンク不可'
                                      : isLinkedFromActiveSource
                                        ? '連動中（クリックで解除）'
                                        : 'クリックでリンク'}
                                  </span>
                                ) : (
                                  <>
                                    {predLabels.length > 0 && (
                                      <span className="inline-flex items-center gap-0.5 text-[#2D5A7B] dark:text-[#70A6CE] font-medium truncate">
                                        <Link2 className="w-2.5 h-2.5 shrink-0" />
                                        <span className="truncate">
                                          {predLabels.length === 1
                                            ? predLabels[0]
                                            : `${predLabels[0]} 他${predLabels.length - 1}`}
                                        </span>
                                      </span>
                                    )}
                                    {predLabels.length > 0 && assigneeLabel && <span>·</span>}
                                    {assigneeLabel && <span className="truncate">{assigneeLabel}</span>}
                                  </>
                                )}
                              </div>
                            </button>

                            {canEdit && !proc.hidden && activeProcesses.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setLinkingSourceId((cur) => (cur === proc.id ? null : proc.id));
                                }}
                                title={
                                  isLinkSource
                                    ? 'リンク設定を終了'
                                    : 'この工程を先行工程として他工程にリンク'
                                }
                                aria-label="工程リンク設定"
                                className={`w-6 h-6 rounded flex items-center justify-center shrink-0 transition-colors ${
                                  isLinkSource
                                    ? 'bg-[#2D5A7B] text-white dark:bg-[#5B96C2] dark:text-[#141517]'
                                    : predLabels.length > 0
                                      ? 'text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EDF3F7] dark:hover:bg-[#1E2B36]'
                                      : 'text-[#9AA0A8] opacity-70 group-hover:opacity-100 hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#2C3038]'
                                }`}
                              >
                                <Link2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          {/* Timeline bar track */}
                          <div
                            className="relative shrink-0 flex items-center"
                            style={{ width: `${timeline.totalWidth}px` }}
                          >
                            {/* Background gridlines */}
                            <div className="absolute inset-0 flex pointer-events-none">
                              {timeline.days.map((d, dayPos) => {
                                const isToday = timeline.todayOffset === dayPos;
                                return (
                                  <div
                                    key={d.iso}
                                    style={{ width: `${timeline.dayWidth}px` }}
                                    className={`h-full border-r border-[#F0F0EC] dark:border-[#24282E] last:border-r-0 ${
                                      isToday
                                        ? 'bg-[#2D5A7B]/5 dark:bg-[#5B96C2]/8'
                                        : d.dow === 0 || d.dow === 6
                                          ? 'bg-[#F4F4F1]/75 dark:bg-[#16181C]/70'
                                          : ''
                                    }`}
                                  />
                                );
                              })}
                            </div>

                            {/* Gantt bar */}
                            {barGeometry && originSIdx !== null && originEIdx !== null ? (
                              <div
                                role="button"
                                tabIndex={canEdit ? 0 : -1}
                                onPointerDown={(e) => {
                                  if (!canEdit || linkingSourceId) return;
                                  startProcessBarDrag(e, proc, 'move', originSIdx, originEIdx);
                                }}
                                onClick={() => {
                                  if (Date.now() < suppressBarClickUntilRef.current) return;
                                  if (!canEdit) return;
                                  if (isLinkTargetMode && linkingSourceId) {
                                    if (!wouldCycleFromSource) {
                                      handleToggleProcessLink(linkingSourceId, proc);
                                    }
                                    return;
                                  }
                                  openEditModal(proc);
                                }}
                                onKeyDown={(e) => {
                                  if (canEdit && (e.key === 'Enter' || e.key === ' ')) {
                                    e.preventDefault();
                                    if (isLinkTargetMode && linkingSourceId) {
                                      if (!wouldCycleFromSource) {
                                        handleToggleProcessLink(linkingSourceId, proc);
                                      }
                                      return;
                                    }
                                    openEditModal(proc);
                                  }
                                }}
                                title={tooltipLines}
                                style={{
                                  left: `${barGeometry.leftPx}px`,
                                  width: `${barGeometry.widthPx}px`,
                                }}
                                className={`group/bar relative h-7 rounded flex items-center select-none touch-none transition-shadow ${
                                  isDraggingThisBar
                                    ? 'z-[15] ring-2 ring-[#1C1E21]/40 dark:ring-white/60 shadow-md'
                                    : isCascadingPreview
                                      ? 'z-[12] ring-2 ring-[#2D5A7B]/70 dark:ring-[#70A6CE]/80 shadow-sm'
                                      : isLinkSource
                                        ? 'z-[10] ring-2 ring-[#2D5A7B] dark:ring-[#70A6CE]'
                                        : 'z-[2]'
                                } ${statusStyle.barBg} ${statusStyle.barText} ${
                                  isLinkTargetMode
                                    ? wouldCycleFromSource
                                      ? 'cursor-not-allowed opacity-50'
                                      : 'cursor-pointer ring-1 ring-dashed ring-[#2D5A7B]/60 dark:ring-[#70A6CE]/70'
                                    : canEdit
                                      ? 'cursor-grab active:cursor-grabbing'
                                      : 'cursor-default'
                                }`}
                              >
                                {isDraggingThisBar && (
                                  <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-[#1C1E21] dark:bg-[#ECEEF0] text-white dark:text-[#141517] text-[10px] font-mono tabular-nums font-semibold whitespace-nowrap shadow z-30">
                                    {formatDateRangeShort(displayStartIso, displayEndIso)}
                                    {daysCount && daysCount > 1 ? ` (${daysCount}日)` : ''}
                                    {dragPreviewMap.size > 0 ? ` · 連動${dragPreviewMap.size}件` : ''}
                                  </div>
                                )}

                                {canEdit && !linkingSourceId && (
                                  <div
                                    onPointerDown={(e) =>
                                      startProcessBarDrag(
                                        e,
                                        proc,
                                        'resize-start',
                                        originSIdx,
                                        originEIdx
                                      )
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    title="開始日をドラッグで変更"
                                    className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-10 flex items-center justify-center rounded-l hover:bg-black/15 dark:hover:bg-white/20"
                                  >
                                    <span className="w-0.5 h-3 rounded-full bg-current opacity-0 group-hover/bar:opacity-80 transition-opacity" />
                                  </div>
                                )}

                                <div className="flex-1 min-w-0 px-2 flex items-center justify-center gap-1 overflow-hidden pointer-events-none">
                                  <span className="flex-1 min-w-0 text-center text-[11px] font-semibold truncate">
                                    {barGeometry.widthPx >= 110
                                      ? `${proc.workContent} (${proc.status})`
                                      : barGeometry.widthPx >= 56
                                        ? proc.status
                                        : daysCount !== null
                                          ? `${daysCount}d`
                                          : proc.status}
                                  </span>
                                </div>

                                {canEdit && !linkingSourceId && (
                                  <div
                                    onPointerDown={(e) =>
                                      startProcessBarDrag(
                                        e,
                                        proc,
                                        'resize-end',
                                        originSIdx,
                                        originEIdx
                                      )
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    title="終了日をドラッグで変更"
                                    className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-10 flex items-center justify-center rounded-r hover:bg-black/15 dark:hover:bg-white/20"
                                  >
                                    <span className="w-0.5 h-3 rounded-full bg-current opacity-0 group-hover/bar:opacity-80 transition-opacity" />
                                  </div>
                                )}
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => canEdit && openEditModal(proc)}
                                disabled={!canEdit}
                                className="relative z-[2] ml-3 text-[11px] text-[#8E95A0] hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] underline-offset-2 hover:underline"
                              >
                                日程未設定（クリックして設定）
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Today vertical indicator line */}
                  {timeline.todayOffset !== null && (
                    <div
                      aria-hidden="true"
                      style={{
                        left: `calc(11rem + ${timeline.todayOffset * timeline.dayWidth + Math.floor(timeline.dayWidth / 2)}px)`,
                      }}
                      className="hidden max-sm:block pointer-events-none absolute top-0 bottom-0 z-[5] border-l border-dashed border-[#C43E3E]/70 dark:border-[#E06C6C]/70"
                    />
                  )}
                  {timeline.todayOffset !== null && (
                    <div
                      aria-hidden="true"
                      style={{
                        left: `calc(14rem + ${timeline.todayOffset * timeline.dayWidth + Math.floor(timeline.dayWidth / 2)}px)`,
                      }}
                      className="hidden sm:block pointer-events-none absolute top-0 bottom-0 z-[5] border-l border-dashed border-[#C43E3E]/70 dark:border-[#E06C6C]/70"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Compact unboxed status legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#7C818A] dark:text-[#8E95A0] px-0.5">
            <div className="flex flex-wrap items-center gap-3">
              {ADHOC_PROCESS_STATUS_SUGGESTIONS.map((st) => {
                const style = getProcessStatusStyles(st);
                return (
                  <span key={st} className="inline-flex items-center gap-1.5">
                    <span className={`w-2.5 h-2.5 rounded-[2px] ${style.swatch}`} />
                    <span>{st}</span>
                  </span>
                );
              })}
              {timeline.todayOffset !== null && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 border-t border-dashed border-[#C43E3E] dark:border-[#E06C6C]" />
                  <span>今日</span>
                </span>
              )}
            </div>
            {canEdit && (
              <span>バーのドラッグで期間編集 · リンクアイコンで工程連動 · クリックで詳細編集</span>
            )}
          </div>
        </div>
      ) : (
        /* List view (shows full memos + quick status toggle) */
        <div className="rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] divide-y divide-[#EAEAE5] dark:divide-[#272B31]">
          {itemProcesses.map((proc, index) => {
            const daysCount = computeInclusiveDays(proc.startDate, proc.endDate);
            const statusStyle = getProcessStatusStyles(proc.status);
            const assigneeLabel = resolveMultiStaffLabel(
              staff,
              proc.assigneeStaffId,
              proc.assignee
            );
            const listPredNames = getActivePredecessorIds(proc, activeProcesses)
              .map((id) => processById.get(id))
              .filter((p): p is AdhocMaintenanceProcess => Boolean(p))
              .map((p) => p.workContent || `#${p.displayOrder}`);
            return (
              <div
                key={proc.id}
                className={`p-3 sm:px-4 flex items-start justify-between gap-3 ${
                  proc.hidden ? 'opacity-60' : ''
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-mono tabular-nums text-[#8E95A0]">
                      #{proc.displayOrder || index + 1}
                    </span>
                    <span className="text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                      {proc.workContent || '名称未設定'}
                    </span>
                    {proc.hidden && (
                      <span className="text-[11px] font-semibold text-[#A32D2D] dark:text-[#E88787]">
                        [非表示中]
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
                    <span className="font-mono tabular-nums">
                      {proc.startDate || '開始未設定'} 〜 {proc.endDate || proc.startDate || '終了未設定'}
                    </span>
                    {daysCount !== null && (
                      <span className="font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                        ({daysCount}日間)
                      </span>
                    )}
                    {assigneeLabel && (
                      <span className="text-[#7C818A] dark:text-[#8E95A0]">
                        · 担当: {assigneeLabel}
                      </span>
                    )}
                    {listPredNames.length > 0 && (
                      <span className="inline-flex items-center gap-1 text-[#2D5A7B] dark:text-[#70A6CE]">
                        <Link2 className="w-3 h-3 shrink-0" />
                        <span>先行: {listPredNames.join('、')}</span>
                      </span>
                    )}
                  </div>

                  {proc.memo && (
                    <div className="pt-0.5 flex items-start gap-1.5 text-xs text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap leading-relaxed">
                      <StickyNote className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#8E95A0]" />
                      <span>{proc.memo}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {canEdit ? (
                    <button
                      type="button"
                      onClick={() => handleQuickStatusCycle(proc)}
                      title="クリックで進捗状況を切替"
                      className={`h-7 px-2.5 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#24272C] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${statusStyle.textColor}`}
                    >
                      <span className={`w-2 h-2 rounded-[2px] ${statusStyle.swatch}`} />
                      <span>{proc.status}</span>
                    </button>
                  ) : (
                    <span
                      className={`text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${statusStyle.textColor}`}
                    >
                      <span className={`w-2 h-2 rounded-[2px] ${statusStyle.swatch}`} />
                      <span>{proc.status}</span>
                    </span>
                  )}

                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEditModal(proc)}
                      aria-label="工程を編集"
                      className="h-7 w-7 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-white dark:bg-[#24272C] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] inline-flex items-center justify-center transition-colors shrink-0"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AdhocProcessModal
        isOpen={modalOpen}
        parentItem={parentItem}
        process={editingProcess}
        siblingProcesses={itemProcesses}
        nextOrder={nextOrder}
        suggestedStartDate={suggestedStartDate}
        staff={staff}
        canViewHidden={canViewHidden}
        onClose={() => setModalOpen(false)}
        onSave={(saved, isNew) => {
          onSaveProcess?.(saved, isNew);
        }}
        onDelete={onDeleteProcess}
      />
    </section>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ClipboardCheck,
  ClipboardList,
  Edit3,
  EyeOff,
  FileText,
  Film,
  GripVertical,
  Image as ImageIcon,
  ListPlus,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { deleteMediaBlob, saveMediaBlob } from '../services/storage';
import { CameraCaptureButton } from './CameraCaptureButton';
import {
  getStaffFullName,
  INSPECTION_CONDITION_SUGGESTIONS,
  INSPECTION_LOG_SETS,
  INSPECTION_RESULT_SUGGESTIONS,
  INSPECTION_WORK_SUGGESTIONS,
  InspectionItem,
  InspectionLog,
  InspectionLogDetail,
  InspectionLogSet,
  parseInspectionAssetIds,
  StaffMember,
} from '../types';
import { buildIdLookup, idsEqual } from '../utils/idLookup';
import {
  parseMultiStaffSelection,
  resolveMultiStaffLabel,
  serializeMultiStaff,
} from '../utils/staffList';
import { formatShortDate, getTodayIso, useResolvedMediaUrl } from '../utils/statusStyles';
import {
  buildTargetLookup,
  createStrictTargetResolver,
  findTargetByIdOrName,
  formatTargetOptionLabel,
  getTargetListLabel,
  groupTargetsByCategory,
  SelectableTarget,
  TargetCategory,
} from '../utils/targets';
import { InteractiveTable, InteractiveTableColumn } from './InteractiveTable';
import { MobileDetailModal } from './MobileDetailModal';
import { ModalActionFooter, ModalActionHeader } from './ModalActionHeader';
import { MultiStaffSelector } from './MultiStaffSelector';
import { StaffChips } from './StaffChips';
import { TargetAvatar } from './TargetAvatar';

interface InspectionLogsViewProps {
  logs: InspectionLog[];
  details: InspectionLogDetail[];
  targets: SelectableTarget[];
  defaultTargetCategory?: TargetCategory;
  staff: StaffMember[];
  inspections: InspectionItem[];
  canViewHidden?: boolean;
  focusLogId?: string | null;
  focusNonce?: number;
  createNonce?: number;
  createTargetId?: string | null;
  onSaveLog: (log: InspectionLog, isNew: boolean) => void;
  onDeleteLog: (logId: string) => void;
  onReorderLogs?: (fromId: string, toId: string) => void;
  onSaveDetail: (detail: InspectionLogDetail, isNew: boolean) => void;
  onBulkAddDetails: (details: InspectionLogDetail[]) => void;
  onReorderDetails?: (fromId: string, toId: string) => void;
  onDeleteDetail: (detailId: string) => void;
  sheetTabNames?: { logs?: string; details?: string };
}

function getResultColorClass(result: string): string {
  const v = result.trim();
  if (v === '良好' || v === '正常' || v === '合格' || v === 'OK') {
    return 'font-semibold text-[#2B6B4B] dark:text-[#5FB085]';
  }
  if (v === '要経過観察' || v === '注意' || v === '経過観察') {
    return 'font-semibold text-[#9C6615] dark:text-[#D9A14A]';
  }
  if (v === '要整備' || v === '異常あり' || v === '異常' || v === '不良' || v === 'NG') {
    return 'font-semibold text-[#C43E3E] dark:text-[#E06C6C]';
  }
  if (v === '対象外') {
    return 'text-[#7C818A] dark:text-[#8E95A0]';
  }
  return 'text-[#1C1E21] dark:text-[#ECEEF0]';
}

function suggestNextLogId(logs: InspectionLog[]): string {
  const existing = new Set(logs.map((l) => (l.id || '').trim().toLowerCase()).filter(Boolean));
  let maxNum = 0;
  let padLen = 3;
  let prefix = 'CHK-';
  for (const log of logs) {
    const m = (log.id || '').trim().match(/^(.*?)(\d+)$/);
    if (!m) continue;
    const n = Number(m[2]);
    if (Number.isFinite(n) && n >= maxNum) {
      maxNum = n;
      prefix = m[1] || 'CHK-';
      padLen = Math.max(padLen, m[2].length);
    }
  }
  let nextNum = maxNum + 1;
  let candidate = `${prefix}${String(nextNum).padStart(padLen, '0')}`;
  while (existing.has(candidate.toLowerCase())) {
    nextNum += 1;
    candidate = `${prefix}${String(nextNum).padStart(padLen, '0')}`;
  }
  return candidate;
}

const DetailPhotoThumb: React.FC<{
  mediaId?: string;
  url?: string;
  title: string;
  onPreview: (src: string, title: string) => void;
}> = ({ mediaId, url, title, onPreview }) => {
  const resolved = useResolvedMediaUrl(mediaId, url);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [resolved]);

  if (!resolved || broken) {
    return <span className="text-[11px] text-[#A0A5AE] dark:text-[#666C77]">-</span>;
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onPreview(resolved, title);
      }}
      title="クリックで拡大表示"
      className="group relative block w-10 h-10 rounded-lg overflow-hidden border border-[#E0E0DB] dark:border-[#323740] bg-[#F4F4F2] dark:bg-[#24272C] shrink-0"
    >
      <img
        src={resolved}
        alt={title}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
      />
    </button>
  );
};

const LogListThumb: React.FC<{
  mediaId?: string;
  url?: string;
  alt: string;
  photoCount?: number;
}> = ({ mediaId, url, alt, photoCount = 0 }) => {
  const resolved = useResolvedMediaUrl(mediaId, url);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [resolved]);

  if (!resolved || broken) {
    return (
      <div className="w-11 h-11 rounded-md shrink-0 bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-center text-[#A0A5AE] dark:text-[#555B66]">
        <ClipboardCheck className="w-4 h-4" />
      </div>
    );
  }

  return (
    <div className="relative w-11 h-11 rounded-md shrink-0 overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138]">
      <img
        src={resolved}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="w-full h-full object-cover"
      />
      {photoCount > 1 && (
        <span className="absolute bottom-0.5 right-0.5 px-1 py-0.5 rounded bg-black/70 text-white text-[9px] font-mono tabular-nums leading-none">
          +{photoCount - 1}
        </span>
      )}
    </div>
  );
};

/* ---------------- Inspection Log Modal (点検) ---------------- */

export const InspectionLogModal: React.FC<{
  isOpen: boolean;
  log: InspectionLog | null;
  existingLogs: InspectionLog[];
  targets: SelectableTarget[];
  defaultTargetCategory?: TargetCategory;
  defaultTargetId?: string | null;
  staff: StaffMember[];
  linkedDetailCount: number;
  canManageHidden?: boolean;
  onClose: () => void;
  onSave: (log: InspectionLog, isNew: boolean) => void;
  onDelete: (logId: string) => void;
}> = ({
  isOpen,
  log,
  existingLogs,
  targets,
  defaultTargetCategory,
  defaultTargetId,
  staff,
  linkedDetailCount,
  canManageHidden = false,
  onClose,
  onSave,
  onDelete,
}) => {
  const isNew = !log;
  const [id, setId] = useState('');
  const [date, setDate] = useState('');
  const [setType, setSetType] = useState<InspectionLogSet>('日常点検');
  const [assetId, setAssetId] = useState('');
  const [assetName, setAssetName] = useState('');
  const [selectedStaffIds, setSelectedStaffIds] = useState<string[]>([]);
  const [customAssigneeText, setCustomAssigneeText] = useState('');
  const [remarks, setRemarks] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (log) {
      setId(log.id);
      setDate(log.date || getTodayIso());
      setSetType(log.setType === '定期点検' ? '定期点検' : '日常点検');
      const resolvedTarget = createStrictTargetResolver(targets)(log.assetId, log.assetName);
      setAssetId(resolvedTarget?.id || log.assetId || '');
      setAssetName(resolvedTarget?.name || log.assetName || '');
      const parsed = parseMultiStaffSelection(staff, log.staffId, log.assignee);
      setSelectedStaffIds(parsed.selectedIds);
      setCustomAssigneeText(parsed.customNames.join(', '));
      setRemarks(log.remarks || '');
    } else {
      setId(suggestNextLogId(existingLogs));
      setDate(getTodayIso());
      setSetType('日常点検');
      const visible = targets.filter((t) => !t.hidden);
      const explicitTarget = defaultTargetId
        ? targets.find((t) => idsEqual(t.id, defaultTargetId))
        : undefined;
      const preferred =
        explicitTarget ||
        (defaultTargetCategory
          ? visible.find((t) => t.category === defaultTargetCategory)
          : undefined) ||
        visible[0];
      setAssetId(preferred?.id || '');
      setAssetName(preferred?.name || '');
      setSelectedStaffIds([]);
      setCustomAssigneeText('');
      setRemarks('');
    }
  }, [isOpen, log, existingLogs, targets, defaultTargetCategory, defaultTargetId, staff]);

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen,
    stopPropagation: true,
    onSwipeRight: onClose,
  });

  if (!isOpen) return null;

  const groupedTargets = groupTargetsByCategory(targets, assetId);

  const handleTargetSelect = (nextTargetId: string) => {
    setAssetId(nextTargetId);
    const matched = targets.find((t) => idsEqual(t.id, nextTargetId));
    setAssetName(matched ? matched.name : '');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nowIso = new Date().toISOString();
    const rawId = id.trim();
    const hasCollision =
      isNew &&
      Boolean(rawId) &&
      existingLogs.some((l) => idsEqual(l.id, rawId));
    const cleanId = !rawId || hasCollision ? suggestNextLogId(existingLogs) : rawId;
    const matchedTarget = assetId ? targets.find((t) => idsEqual(t.id, assetId)) : undefined;
    const serialized = serializeMultiStaff(staff, selectedStaffIds, customAssigneeText);

    onSave(
      {
        id: cleanId,
        date: date || getTodayIso(),
        setType,
        assetId: matchedTarget?.id || assetId.trim() || undefined,
        assetName: matchedTarget?.name || assetName.trim() || undefined,
        staffId: serialized.staffIds,
        assignee: serialized.displayNames,
        remarks: remarks.trim(),
        hidden: log?.hidden,
        createdAt: log?.createdAt || nowIso,
        updatedAt: nowIso,
      },
      isNew
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4"
      {...modalSwipe}
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-lg max-h-[90dvh] flex flex-col rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
        {/* Top-Pinned Modal Header */}
        <ModalActionHeader
          title={isNew ? '点検を登録' : '点検を編集'}
          isHidden={Boolean(log?.hidden)}
          onClose={onClose}
        />

        <form
          id="inspection-log-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                点検日 <span className="text-[#C43E3E]">*</span>
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                セット <span className="text-[#C43E3E]">*</span>
              </label>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C]">
                {INSPECTION_LOG_SETS.map((opt) => {
                  const active = setType === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setSetType(opt)}
                      className={`h-8 rounded-md text-xs font-medium transition-colors ${
                        active
                          ? 'bg-white dark:bg-[#1C1E22] text-[#2D5A7B] dark:text-[#70A6CE] font-semibold'
                          : 'text-[#5A5E66] dark:text-[#A6ACB5]'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              対象
            </label>
            <select
              value={assetId}
              onChange={(e) => handleTargetSelect(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            >
              <option value="">（対象を選択）</option>
              {groupedTargets.map((group) => (
                <optgroup key={group.category} label={group.category}>
                  {group.items.map((t) => (
                    <option key={t.id} value={t.id}>
                      {formatTargetOptionLabel(t)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            {!assetId && (
              <input
                type="text"
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                placeholder="マスタにない場合は対象名を直接入力（任意）"
                className="mt-1.5 w-full h-9 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            )}
          </div>

          <MultiStaffSelector
            label="担当者"
            staff={staff}
            selectedStaffIds={selectedStaffIds}
            customText={customAssigneeText}
            onChangeStaffIds={setSelectedStaffIds}
            onChangeCustomText={setCustomAssigneeText}
            placeholder="マスタ外の担当者（複数時はカンマ区切り・任意）"
            compact
          />

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              備考
            </label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="天候・特記事項・引き継ぎ内容など"
              className="w-full px-3 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] resize-y"
            />
          </div>

        </form>

        <ModalActionFooter
          formId="inspection-log-form"
          onCancel={onClose}
          saveLabel={isNew ? '登録する' : '保存する'}
          canDelete={!isNew && Boolean(log)}
          isHidden={Boolean(log?.hidden)}
          canRestore={canManageHidden}
          onRestore={
            log
              ? () => {
                  onSave({ ...log, hidden: false, updatedAt: new Date().toISOString() }, false);
                  onClose();
                }
              : undefined
          }
          deleteConfirmMessage={`この点検記録${linkedDetailCount > 0 ? `（詳細 ${linkedDetailCount}件）` : ''}を非表示にしますか？（開発者以外からは見えなくなります）`}
          onConfirmDelete={
            log
              ? () => {
                  onDelete(log.id);
                  onClose();
                }
              : undefined
          }
          resetKey={`${isOpen}-${log?.id || 'new'}`}
        />
      </div>
    </div>
  );
};

/* ---------------- Inspection Log Detail Modal (点検詳細) ---------------- */

export const InspectionLogDetailModal: React.FC<{
  isOpen: boolean;
  parentLog: InspectionLog | null;
  detail: InspectionLogDetail | null;
  inspections: InspectionItem[];
  canManageHidden?: boolean;
  onClose: () => void;
  onSave: (detail: InspectionLogDetail, isNew: boolean) => void;
  onDelete: (detailId: string) => void;
  onPreviewPhoto: (src: string, title: string) => void;
}> = ({
  isOpen,
  parentLog,
  detail,
  inspections,
  canManageHidden = false,
  onClose,
  onSave,
  onDelete,
  onPreviewPhoto,
}) => {
  const isNew = !detail;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inspectionItemId, setInspectionItemId] = useState('');
  const [title, setTitle] = useState('');
  const [freeTitleMode, setFreeTitleMode] = useState(false);
  const [result, setResult] = useState('');
  const [condition, setCondition] = useState('');
  const [work, setWork] = useState('');
  const [photoMediaId, setPhotoMediaId] = useState<string | undefined>(undefined);
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoMimeType, setPhotoMimeType] = useState<string | undefined>(undefined);
  const [photoFileName, setPhotoFileName] = useState<string | undefined>(undefined);
  const [plannedMaintenanceDate, setPlannedMaintenanceDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const resolvedPhoto = useResolvedMediaUrl(photoMediaId, photoUrl || undefined);
  const [photoBroken, setPhotoBroken] = useState(false);

  useEffect(() => {
    setPhotoBroken(false);
  }, [resolvedPhoto]);

  useEffect(() => {
    if (!isOpen) return;
    if (detail) {
      setInspectionItemId(detail.inspectionItemId || '');
      setTitle(detail.title || '');
      setFreeTitleMode(!detail.inspectionItemId && Boolean(detail.title));
      setResult(detail.result || '');
      setCondition(detail.condition || '');
      setWork(detail.work || '');
      setPhotoMediaId(detail.photoMediaId);
      setPhotoUrl(detail.photoUrl || '');
      setPhotoMimeType(undefined);
      setPhotoFileName(undefined);
      setPlannedMaintenanceDate(detail.plannedMaintenanceDate || '');
      setRemarks(detail.remarks || '');
    } else {
      setInspectionItemId('');
      setTitle('');
      setFreeTitleMode(inspections.length === 0);
      setResult('良好');
      setCondition('正常');
      setWork('点検のみ');
      setPhotoMediaId(undefined);
      setPhotoUrl('');
      setPhotoMimeType(undefined);
      setPhotoFileName(undefined);
      setPlannedMaintenanceDate('');
      setRemarks('');
    }
    setUploadError(null);
  }, [isOpen, detail, inspections.length]);

  const sortedInspections = useMemo(() => {
    if (!parentLog?.assetId) return inspections;
    const matched: InspectionItem[] = [];
    const others: InspectionItem[] = [];
    inspections.forEach((it) => {
      const targetIds = parseInspectionAssetIds(it.assetId);
      if (targetIds.length === 0 || targetIds.some((id) => idsEqual(id, parentLog.assetId!))) {
        matched.push(it);
      } else {
        others.push(it);
      }
    });
    return [...matched, ...others];
  }, [inspections, parentLog?.assetId]);

  const applyPhotoFile = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const nextMediaId = `chkd-photo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      await saveMediaBlob({
        id: nextMediaId,
        name: file.name || 'inspection-detail.jpg',
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        blob: file,
        createdAt: new Date().toISOString(),
      });
      if (photoMediaId && photoMediaId !== detail?.photoMediaId) {
        deleteMediaBlob(photoMediaId).catch(() => {});
      }
      setPhotoMediaId(nextMediaId);
      setPhotoMimeType(file.type || 'application/octet-stream');
      setPhotoFileName(file.name || 'inspection-detail');
      setPhotoUrl('');
    } catch {
      setUploadError('メディアの保存に失敗しました。ファイルサイズや空き容量を確認してください。');
    } finally {
      setUploading(false);
    }
  };

  const photoDrop = useFileDropZone({
    accept: 'image/*,video/*,application/pdf',
    multiple: false,
    disabled: !isOpen || !parentLog || uploading,
    onDropFiles: async (files) => {
      if (files[0]) await applyPhotoFile(files[0]);
    },
  });

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen && Boolean(parentLog),
    stopPropagation: true,
    onSwipeRight: onClose,
  });

  if (!isOpen || !parentLog) return null;

  const handleSelectMasterItem = (nextId: string) => {
    setInspectionItemId(nextId);
    const matched = inspections.find((it) => idsEqual(it.id, nextId));
    if (matched) {
      setTitle(matched.title);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await applyPhotoFile(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const nowIso = new Date().toISOString();

    onSave(
      {
        id:
          detail?.id ||
          `chkd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        inspectionLogId: parentLog.id,
        inspectionItemId: freeTitleMode ? undefined : inspectionItemId || undefined,
        title: cleanTitle,
        result: result.trim(),
        condition: condition.trim(),
        work: work.trim(),
        photoMediaId: photoMediaId || undefined,
        photoUrl: photoUrl.trim() || undefined,
        plannedMaintenanceDate: plannedMaintenanceDate || '',
        remarks: remarks.trim(),
        hidden: detail?.hidden,
        createdAt: detail?.createdAt || nowIso,
        updatedAt: nowIso,
      },
      isNew
    );
    onClose();
  };

  const previewIsVideo = Boolean(
    photoMimeType?.toLowerCase().startsWith('video/') ||
      /\.(mp4|mov|webm|m4v|ogv)(\?.*)?$/i.test(photoFileName || photoUrl || '')
  );
  const previewIsPdfOrOther = Boolean(
    !previewIsVideo &&
      ((photoMimeType && !photoMimeType.toLowerCase().startsWith('image/')) ||
        /\.pdf(\?.*)?$/i.test(photoFileName || photoUrl || ''))
  );

  return (
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/45 p-3 sm:p-4"
      {...modalSwipe}
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-xl max-h-[90dvh] flex flex-col rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
        {/* Top-Pinned Modal Header */}
        <ModalActionHeader
          title={isNew ? '点検詳細を追加' : '点検詳細を編集'}
          isHidden={Boolean(detail?.hidden)}
          onClose={onClose}
        />

        <form
          id="inspection-detail-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4"
        >
          {/* 点検名 */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
                点検名 <span className="text-[#C43E3E]">*</span>
              </label>
              {inspections.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFreeTitleMode((prev) => !prev);
                    if (!freeTitleMode) setInspectionItemId('');
                  }}
                  className="text-[11px] text-[#2D5A7B] dark:text-[#70A6CE] hover:underline"
                >
                  {freeTitleMode ? '点検項目一覧から選ぶ' : '自由入力に切替'}
                </button>
              )}
            </div>

            {freeTitleMode ? (
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例: 海水ストレーナー目視・冷却水吐出確認"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            ) : (
              <select
                required
                value={inspectionItemId}
                onChange={(e) => handleSelectMasterItem(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              >
                <option value="">（点検項目一覧から選択）</option>
                {sortedInspections.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                    {item.timing ? `（${item.timing}）` : ''}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* 点検結果 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
              点検結果
            </label>
            <input
              type="text"
              value={result}
              onChange={(e) => setResult(e.target.value)}
              placeholder="良好 / 要経過観察 / 要整備 / 異常あり"
              className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
            <div className="flex flex-wrap gap-1">
              {INSPECTION_RESULT_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setResult(s)}
                  className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                    result.trim() === s
                      ? 'bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] border-transparent font-medium'
                      : 'bg-[#FAFAF8] dark:bg-[#181A1E] text-[#5A5E66] dark:text-[#A6ACB5] border-[#E0E0DB] dark:border-[#2D3138]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* 状態 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
              状態
            </label>
            <input
              type="text"
              value={condition}
              onChange={(e) => setCondition(e.target.value)}
              placeholder="正常 / 汚れ・詰まり / 摩耗・劣化 / 漏れ・滲み"
              className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
            <div className="flex flex-wrap gap-1">
              {INSPECTION_CONDITION_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setCondition(s)}
                  className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                    condition.trim() === s
                      ? 'bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] border-transparent font-medium'
                      : 'bg-[#FAFAF8] dark:bg-[#181A1E] text-[#5A5E66] dark:text-[#A6ACB5] border-[#E0E0DB] dark:border-[#2D3138]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* 作業 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
              作業
            </label>
            <input
              type="text"
              value={work}
              onChange={(e) => setWork(e.target.value)}
              placeholder="点検のみ / 清掃 / 増し締め / 部品交換"
              className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
            <div className="flex flex-wrap gap-1">
              {INSPECTION_WORK_SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setWork(s)}
                  className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                    work.trim() === s
                      ? 'bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] border-transparent font-medium'
                      : 'bg-[#FAFAF8] dark:bg-[#181A1E] text-[#5A5E66] dark:text-[#A6ACB5] border-[#E0E0DB] dark:border-[#2D3138]'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* 写真・メディア */}
          <div className="space-y-1.5">
            <label className="flex items-center gap-1.5 text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
              <span>写真・メディア（写真・動画・PDF）</span>
              <span className="hidden md:inline text-[10px] font-normal text-[#8E95A0]">
                · ドラッグ＆ドロップ可
              </span>
            </label>
            <div
              {...photoDrop.dropZoneProps}
              className={`flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${
                photoDrop.isDragging
                  ? 'bg-[#EDF3F7] dark:bg-[#1E2B36] border-dashed border-[#2D5A7B] dark:border-[#5B96C2] ring-1 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                  : 'bg-[#FAFAF8] dark:bg-[#181A1E] border-[#E0E0DB] dark:border-[#2D3138]'
              }`}
            >
              {resolvedPhoto && previewIsVideo ? (
                <button
                  type="button"
                  onClick={() => onPreviewPhoto(resolvedPhoto, title || '点検動画')}
                  className="w-16 h-16 rounded-lg overflow-hidden border border-[#E0E0DB] dark:border-[#323740] bg-[#1C1E22] flex flex-col items-center justify-center gap-0.5 text-white shrink-0"
                  title="動画を確認"
                >
                  <Film className="w-5 h-5 text-[#70A6CE]" />
                  <span className="text-[9px] text-white/80">動画</span>
                </button>
              ) : resolvedPhoto && previewIsPdfOrOther ? (
                <a
                  href={resolvedPhoto}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-16 h-16 rounded-lg border border-[#E0E0DB] dark:border-[#323740] bg-[#F4F4F2] dark:bg-[#24272C] flex flex-col items-center justify-center gap-0.5 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0"
                  title="ファイルを開く"
                >
                  <FileText className="w-5 h-5" />
                  <span className="text-[9px]">ファイル</span>
                </a>
              ) : resolvedPhoto && !photoBroken ? (
                <button
                  type="button"
                  onClick={() => onPreviewPhoto(resolvedPhoto, title || '点検写真')}
                  className="w-16 h-16 rounded-lg overflow-hidden border border-[#E0E0DB] dark:border-[#323740] bg-[#F4F4F2] dark:bg-[#24272C] shrink-0"
                  title="クリックで拡大表示"
                >
                  <img
                    src={resolvedPhoto}
                    alt={title || '点検写真'}
                    referrerPolicy="no-referrer"
                    onError={() => setPhotoBroken(true)}
                    className="w-full h-full object-cover"
                  />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-16 h-16 rounded-lg border border-dashed border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#202329] hover:border-[#2D5A7B] flex items-center justify-center text-[#8E95A0] shrink-0 transition-colors"
                  title="クリックまたはドラッグ＆ドロップで写真・動画・PDFを選択"
                >
                  <ImageIcon className="w-5 h-5" />
                </button>
              )}

              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,video/*,application/pdf"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                  <CameraCaptureButton
                    onCapture={applyPhotoFile}
                    disabled={uploading}
                    label={uploading ? '保存中...' : '写真を撮影'}
                    fileNamePrefix="inspection_photo"
                    className="h-8 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#F4F4F2] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                    iconClassName="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]"
                  />
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#F4F4F2] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                    <span>{uploading ? '保存中...' : '写真・メディアを選択'}</span>
                  </button>
                  {(photoMediaId || photoUrl.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setPhotoMediaId(undefined);
                        setPhotoUrl('');
                        setPhotoMimeType(undefined);
                        setPhotoFileName(undefined);
                      }}
                      className="h-8 px-2 text-xs text-[#C43E3E] dark:text-[#E06C6C] hover:underline"
                    >
                      削除
                    </button>
                  )}
                </div>
                {photoFileName && (
                  <div className="text-[11px] text-[#7C818A] truncate">{photoFileName}</div>
                )}
                <input
                  type="text"
                  inputMode="url"
                  value={photoUrl}
                  onChange={(e) => {
                    setPhotoUrl(e.target.value);
                    if (e.target.value.trim()) {
                      setPhotoMediaId(undefined);
                      setPhotoMimeType(undefined);
                      setPhotoFileName(undefined);
                    }
                  }}
                  placeholder={
                    photoMediaId
                      ? 'メディアを保存済み（同期時にドライブへ自動保存）'
                      : 'またはメディアURLを貼り付け（任意）'
                  }
                  className="w-full h-8 px-2.5 rounded-md bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                />
                {uploadError && (
                  <p className="text-[11px] text-[#C43E3E] dark:text-[#E06C6C]">{uploadError}</p>
                )}
              </div>
            </div>
          </div>

          {/* 整備予定 */}
          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              整備予定
            </label>
            <input
              type="date"
              value={plannedMaintenanceDate}
              onChange={(e) => setPlannedMaintenanceDate(e.target.value)}
              className="w-full sm:w-52 h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
          </div>

          {/* 備考 */}
          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              備考
            </label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="測定値・交換部品メモ・次回確認事項など"
              className="w-full px-3 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] resize-y"
            />
          </div>

        </form>

        <ModalActionFooter
          formId="inspection-detail-form"
          onCancel={onClose}
          saveLabel={isNew ? '追加する' : '保存する'}
          canDelete={!isNew && Boolean(detail)}
          isHidden={Boolean(detail?.hidden)}
          canRestore={canManageHidden}
          onRestore={
            detail
              ? () => {
                  onSave({ ...detail, hidden: false, updatedAt: new Date().toISOString() }, false);
                  onClose();
                }
              : undefined
          }
          deleteConfirmMessage="この点検詳細を非表示にしますか？（開発者以外からは見えなくなります）"
          onConfirmDelete={
            detail
              ? () => {
                  onDelete(detail.id);
                  onClose();
                }
              : undefined
          }
          resetKey={`${isOpen}-${detail?.id || 'new'}`}
        />
      </div>
    </div>
  );
};

/* ---------------- Main Inspection Logs & Details View ---------------- */

export const InspectionLogsView: React.FC<InspectionLogsViewProps> = ({
  logs,
  details,
  targets,
  defaultTargetCategory,
  staff,
  inspections,
  canViewHidden = false,
  focusLogId,
  focusNonce,
  createNonce,
  createTargetId,
  onSaveLog,
  onDeleteLog,
  onReorderLogs,
  onSaveDetail,
  onBulkAddDetails,
  onReorderDetails,
  onDeleteDetail,
  sheetTabNames,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [setFilter, setSetFilter] = useState<'ALL' | InspectionLogSet>('ALL');
  const [assetFilter, setAssetFilter] = useState('ALL');
  const [showHidden, setShowHidden] = useState(false);
  const [selectedLogId, setSelectedLogId] = useState<string>(focusLogId || '');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(focusLogId));

  useEffect(() => {
    if (!focusLogId) return;
    if (logs.some((l) => l.id === focusLogId)) {
      setSearchQuery('');
      setSetFilter('ALL');
      setAssetFilter('ALL');
      setSelectedLogId(focusLogId);
      setMobileDetailOpen(true);
    }
  }, [focusLogId, focusNonce, logs]);

  const [logModalOpen, setLogModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<InspectionLog | null>(null);
  const [pendingCreateTargetId, setPendingCreateTargetId] = useState<string | null>(null);
  const lastHandledCreateNonceRef = useRef<number>(createNonce || 0);

  useEffect(() => {
    if (createNonce && createNonce !== lastHandledCreateNonceRef.current) {
      lastHandledCreateNonceRef.current = createNonce;
      setEditingLog(null);
      setPendingCreateTargetId(createTargetId || null);
      setLogModalOpen(true);
    }
  }, [createNonce, createTargetId]);

  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [editingDetail, setEditingDetail] = useState<InspectionLogDetail | null>(null);

  const [previewPhoto, setPreviewPhoto] = useState<{ src: string; title: string } | null>(null);
  const [previewMasterItem, setPreviewMasterItem] = useState<InspectionItem | null>(null);

  const previewMasterSwipe = useHorizontalSwipe({
    enabled: Boolean(previewMasterItem),
    stopPropagation: true,
    onSwipeRight: () => setPreviewMasterItem(null),
  });

  const previewPhotoSwipe = useHorizontalSwipe({
    enabled: Boolean(previewPhoto),
    stopPropagation: true,
    onSwipeRight: () => setPreviewPhoto(null),
  });

  const targetLookup = useMemo(() => buildTargetLookup(targets), [targets]);

  const groupedFilterTargets = useMemo(() => groupTargetsByCategory(targets), [targets]);

  const findStaff = useMemo(
    () =>
      buildIdLookup(
        staff,
        (s) => s.id,
        (s) => [getStaffFullName(s), `${s.lastName}${s.firstName}`, s.qrCode || ''].filter(Boolean)
      ),
    [staff]
  );

  const findInspection = useMemo(
    () =>
      buildIdLookup(
        inspections,
        (i) => i.id,
        (i) => [i.title]
      ),
    [inspections]
  );

  const resolveTarget = (log: InspectionLog): SelectableTarget | undefined =>
    findTargetByIdOrName(targets, targetLookup, log.assetId, log.assetName);

  const resolveTargetLabel = (log: InspectionLog): string => {
    const matched = resolveTarget(log);
    if (matched) return getTargetListLabel(matched);
    return log.assetName || '未指定';
  };

  const resolveAssigneeLabel = (log: InspectionLog): string => {
    const label = resolveMultiStaffLabel(staff, log.staffId, log.assignee);
    return label || log.assignee || '-';
  };

  const includeHidden = canViewHidden && showHidden;
  const hiddenLogsCount = useMemo(
    () => logs.filter((l) => l.hidden).length + details.filter((d) => d.hidden).length,
    [logs, details]
  );

  const detailsByLogId = useMemo(() => {
    const map = new Map<string, InspectionLogDetail[]>();
    details.forEach((d) => {
      if (d.hidden && !includeHidden) return;
      const key = (d.inspectionLogId || '').trim().toLowerCase();
      if (!key) return;
      const arr = map.get(key) || [];
      arr.push(d);
      map.set(key, arr);
    });
    return map;
  }, [details, includeHidden]);

  const getDetailsForLog = (logId: string): InspectionLogDetail[] =>
    detailsByLogId.get(logId.trim().toLowerCase()) || [];

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...logs]
      .filter((log) => {
        if (log.hidden && !includeHidden) return false;
        if (setFilter !== 'ALL' && log.setType !== setFilter) return false;
        if (assetFilter !== 'ALL') {
          const matched = resolveTarget(log);
          const resolvedId = matched?.id || log.assetId || '';
          if (!idsEqual(resolvedId, assetFilter)) return false;
        }
        if (!q) return true;
        const matchedTargetForSearch = resolveTarget(log);
        const targetLabel = resolveTargetLabel(log).toLowerCase();
        const targetFullName = (matchedTargetForSearch?.name || '').toLowerCase();
        const targetCat = (matchedTargetForSearch?.category || '').toLowerCase();
        const person = resolveAssigneeLabel(log).toLowerCase();
        if (
          log.id.toLowerCase().includes(q) ||
          log.date.toLowerCase().includes(q) ||
          log.setType.toLowerCase().includes(q) ||
          targetLabel.includes(q) ||
          targetFullName.includes(q) ||
          targetCat.includes(q) ||
          person.includes(q) ||
          log.remarks.toLowerCase().includes(q)
        ) {
          return true;
        }
        return getDetailsForLog(log.id).some(
          (d) =>
            d.title.toLowerCase().includes(q) ||
            d.result.toLowerCase().includes(q) ||
            d.condition.toLowerCase().includes(q) ||
            d.work.toLowerCase().includes(q) ||
            d.remarks.toLowerCase().includes(q)
        );
      });
  }, [logs, includeHidden, setFilter, assetFilter, searchQuery, targets, targetLookup, findStaff, detailsByLogId]);

  useEffect(() => {
    if (filteredLogs.length === 0) {
      setSelectedLogId('');
      return;
    }
    if (!filteredLogs.some((l) => l.id === selectedLogId)) {
      setSelectedLogId(filteredLogs[0].id);
    }
  }, [filteredLogs, selectedLogId]);

  const activeLog = useMemo(
    () => filteredLogs.find((l) => l.id === selectedLogId) || filteredLogs[0] || null,
    [filteredLogs, selectedLogId]
  );

  const activeDetails = useMemo(
    () => (activeLog ? getDetailsForLog(activeLog.id) : []),
    [activeLog, detailsByLogId]
  );

  const logReorder = useLongPressReorder({
    enabled: Boolean(onReorderLogs) && filteredLogs.length > 1,
    onReorder: (fromId, toId) => onReorderLogs?.(fromId, toId),
  });

  const detailReorder = useLongPressReorder({
    enabled: Boolean(onReorderDetails) && activeDetails.length > 1,
    onReorder: (fromId, toId) => onReorderDetails?.(fromId, toId),
  });

  const candidateBulkItems = useMemo(() => {
    if (!activeLog) return [];
    const existingItemIds = new Set(
      activeDetails.map((d) => (d.inspectionItemId || '').trim().toLowerCase()).filter(Boolean)
    );
    const existingTitles = new Set(activeDetails.map((d) => d.title.trim().toLowerCase()));
    return inspections.filter((item) => {
      if (existingItemIds.has(item.id.trim().toLowerCase())) return false;
      if (existingTitles.has(item.title.trim().toLowerCase())) return false;
      const targets = parseInspectionAssetIds(item.assetId);
      if (targets.length === 0 || !activeLog.assetId) return true;
      return targets.some((tid) => idsEqual(tid, activeLog.assetId!));
    });
  }, [activeLog, activeDetails, inspections]);

  const handleBulkAddFromMaster = () => {
    if (!activeLog || candidateBulkItems.length === 0) return;
    const nowIso = new Date().toISOString();
    const batch: InspectionLogDetail[] = candidateBulkItems.map((item, idx) => ({
      id: `chkd-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      inspectionLogId: activeLog.id,
      inspectionItemId: item.id,
      title: item.title,
      result: '良好',
      condition: '正常',
      work: '点検のみ',
      plannedMaintenanceDate: '',
      remarks: '',
      createdAt: nowIso,
      updatedAt: nowIso,
    }));
    onBulkAddDetails(batch);
  };

  return (
    <main className="flex-1 min-h-0 min-w-0 w-full overflow-y-auto md:overflow-visible overflow-x-hidden overscroll-y-contain md:overscroll-auto pb-4">
      <div className="w-full px-2.5 sm:px-3 lg:px-4 py-2.5 sm:py-3 space-y-3">
        {/* Header */}
        <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 pb-2.5 border-b border-[#E0E0DB] dark:border-[#2D3138]">
          <div className="min-w-0 space-y-0.5">
            <div className="text-[11px] font-medium text-[#7C818A] dark:text-[#8E95A0]">
              スプレッドシート「{sheetTabNames?.logs || '点検'}」「{sheetTabNames?.details || '点検詳細'}」シート連動（定期点検・日常点検の実施記録）
            </div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-[#1C1E21] dark:text-[#ECEEF0] leading-snug">
              点検・点検詳細
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setEditingLog(null);
                setLogModalOpen(true);
              }}
              className="h-9 px-3.5 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>点検を登録</span>
            </button>
          </div>
        </section>

        {/* Filter Bar */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 min-w-0">
          <div className="relative w-full sm:flex-1 sm:min-w-[180px] sm:max-w-sm">
            <Search className="w-3.5 h-3.5 text-[#7C818A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="対象・担当者・点検名・備考で検索..."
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

          <div className="grid grid-cols-2 sm:contents gap-1.5 min-w-0">
          <select
            value={setFilter}
            onChange={(e) => setSetFilter(e.target.value as 'ALL' | InspectionLogSet)}
            aria-label="セットで絞り込み"
            className="w-full min-w-0 max-w-full sm:w-auto h-9 px-2 sm:px-2.5 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
          >
            <option value="ALL">すべてのセット</option>
            {INSPECTION_LOG_SETS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={assetFilter}
            onChange={(e) => setAssetFilter(e.target.value)}
            aria-label="対象で絞り込み"
            className="w-full min-w-0 max-w-full sm:w-auto sm:max-w-[220px] h-9 px-2 sm:px-2.5 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
          >
            <option value="ALL">すべての対象</option>
            {groupedFilterTargets.map((group) => (
              <optgroup key={group.category} label={group.category}>
                {group.items.map((t) => (
                  <option key={t.id} value={t.id}>
                    {formatTargetOptionLabel(t)}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          </div>

          {canViewHidden && hiddenLogsCount > 0 && (
            <button
              type="button"
              onClick={() => setShowHidden((v) => !v)}
              className={`h-9 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                showHidden
                  ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EDF3F7] dark:bg-[#1E2B36] text-[#2D5A7B] dark:text-[#70A6CE]'
                  : 'border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] text-[#5A5E66] dark:text-[#A6ACB5]'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>非表示 ({hiddenLogsCount})</span>
            </button>
          )}

          <div className="text-[11px] font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0] ml-auto">
            点検 {filteredLogs.filter((l) => !l.hidden).length}件 · 詳細{' '}
            {details.filter((d) => !d.hidden).length}件
          </div>
        </div>

        {/* Master-Detail Workspace */}
        {filteredLogs.length === 0 ? (
          <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] py-12 px-4 text-center space-y-2.5">
            <ClipboardList className="w-8 h-8 mx-auto text-[#8E95A0]" />
            <p className="text-sm font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
              {searchQuery || setFilter !== 'ALL' || assetFilter !== 'ALL'
                ? '条件に一致する点検記録がありません'
                : 'まだ点検記録がありません'}
            </p>
            {!searchQuery && setFilter === 'ALL' && assetFilter === 'ALL' && (
              <button
                type="button"
                onClick={() => {
                  setEditingLog(null);
                  setLogModalOpen(true);
                }}
                className="h-9 px-4 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>最初の点検を登録</span>
              </button>
            )}
          </section>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            {/* Left: 点検一覧 */}
            <section className="lg:col-span-4 rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
              <div className="px-3 py-2 border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                  点検一覧（{filteredLogs.filter((l) => !l.hidden).length}件）
                </span>
                <span className="text-[10px] text-[#8E95A0]">タップで点検詳細を表示</span>
              </div>

              <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31] lg:max-h-[72vh] lg:overflow-y-auto">
                {filteredLogs.map((log, idx) => {
                  const selected = activeLog?.id === log.id;
                  const rows = getDetailsForLog(log.id).filter((r) => !r.hidden);
                  const photoRows = rows.filter((r) => Boolean(r.photoMediaId || r.photoUrl));
                  const firstPhotoRow = photoRows[0];
                  const alertCount = rows.filter(
                    (r) => r.result === '要整備' || r.result === '異常あり'
                  ).length;
                  const watchCount = rows.filter((r) => r.result === '要経過観察').length;
                  const isLogDragging = logReorder.draggingId === log.id;
                  const isLogDragOver =
                    logReorder.dragOverId === log.id && logReorder.draggingId !== log.id;

                  return (
                    <div
                      key={`${log.id}__${idx}`}
                      {...logReorder.getItemProps(log.id)}
                      style={logReorder.getDragStyle(log.id)}
                      onClick={() => {
                        if (logReorder.shouldSuppressClick()) return;
                        setSelectedLogId(log.id);
                        setMobileDetailOpen(true);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedLogId(log.id);
                          setMobileDetailOpen(true);
                        }
                      }}
                      className={`p-3 cursor-pointer transition-colors border-l-2 select-none ${
                        logReorder.isTouchDragging && isLogDragging
                          ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2] border-l-[#2D5A7B]'
                          : isLogDragOver
                            ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2] border-l-[#2D5A7B]'
                            : selected
                              ? 'bg-[#F0F5F9] dark:bg-[#202933] border-l-[#2D5A7B] dark:border-l-[#5B96C2]'
                              : 'border-l-transparent hover:bg-[#F7F7F4] dark:hover:bg-[#22252B]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <LogListThumb
                            mediaId={firstPhotoRow?.photoMediaId}
                            url={firstPhotoRow?.photoUrl}
                            alt={`${formatShortDate(log.date)} ${resolveTargetLabel(log)}`}
                            photoCount={photoRows.length}
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                              <span className="font-mono tabular-nums font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
                                {formatShortDate(log.date)}
                              </span>
                              <span
                                className={
                                  log.setType === '定期点検'
                                    ? 'font-semibold text-[#2D5A7B] dark:text-[#70A6CE]'
                                    : 'font-medium text-[#5A5E66] dark:text-[#A6ACB5]'
                                }
                              >
                                {log.setType}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0] min-w-0">
                              <TargetAvatar target={resolveTarget(log)} size="xs" />
                              <span className="truncate">{resolveTargetLabel(log)}</span>
                            </div>
                            <div className="text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] flex flex-wrap items-center gap-x-2 gap-y-1">
                              <StaffChips
                                staff={staff}
                                staffId={log.staffId}
                                names={log.assignee}
                                variant="assignee"
                                size="xs"
                                empty={<span className="text-[#8E95A0]">担当未設定</span>}
                              />
                              <span className="font-mono tabular-nums text-[#7C818A]">
                                詳細 {rows.length}件
                              </span>
                              {alertCount > 0 && (
                                <span className="font-semibold text-[#C43E3E] dark:text-[#E06C6C]">
                                  要整備・異常 {alertCount}
                                </span>
                              )}
                              {watchCount > 0 && (
                                <span className="font-semibold text-[#9C6615] dark:text-[#D9A14A]">
                                  経過観察 {watchCount}
                                </span>
                              )}
                            </div>
                            {log.remarks && (
                              <p className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] truncate pt-0.5">
                                {log.remarks}
                              </p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingLog(log);
                            setLogModalOpen(true);
                          }}
                          aria-label="この点検を編集"
                          className="p-1.5 rounded-md text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Right: 選択中の点検 + 点検詳細テーブル (Desktop inline; Smartphone/Tablet opens in MobileDetailModal) */}
            {activeLog && (() => {
              const activeLogDetailSection = (
                <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
                {/* Active Inspection Header */}
                <div className="p-3.5 sm:p-4 border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                        <span className="font-mono tabular-nums text-[#5A5E66] dark:text-[#A6ACB5]">
                          {formatShortDate(activeLog.date)}
                        </span>
                        <span aria-hidden="true" className="text-[#C5C5BE] dark:text-[#3A3F49]">·</span>
                        <span
                          className={
                            activeLog.setType === '定期点検'
                              ? 'font-semibold text-[#2D5A7B] dark:text-[#70A6CE]'
                              : 'font-medium text-[#1C1E21] dark:text-[#ECEEF0]'
                          }
                        >
                          {activeLog.setType}
                        </span>
                        <span aria-hidden="true" className="text-[#C5C5BE] dark:text-[#3A3F49]">·</span>
                        <StaffChips
                          staff={staff}
                          staffId={activeLog.staffId}
                          names={activeLog.assignee}
                          variant="assignee"
                          size="xs"
                          rolePrefix="担当"
                          empty={<span className="text-[#8E95A0]">担当未設定</span>}
                        />
                      </div>
                      <h2 className="text-base font-bold text-[#1C1E21] dark:text-[#ECEEF0] flex items-center gap-2">
                        <TargetAvatar target={resolveTarget(activeLog)} size="sm" />
                        <span>{resolveTargetLabel(activeLog)} の点検詳細</span>
                      </h2>
                      {activeLog.remarks && (
                        <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] leading-relaxed">
                          {activeLog.remarks}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingLog(activeLog);
                          setLogModalOpen(true);
                        }}
                        className="h-8 px-2.5 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#F4F4F2] dark:hover:bg-[#2E323A] text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>点検を編集</span>
                      </button>
                      {candidateBulkItems.length > 0 && (
                        <button
                          type="button"
                          onClick={handleBulkAddFromMaster}
                          className="h-8 px-2.5 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#F4F4F2] dark:hover:bg-[#2E323A] text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] inline-flex items-center gap-1 whitespace-nowrap"
                          title="対象の点検項目一覧をまとめて追加します"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                          <span>点検項目を一括追加 ({candidateBulkItems.length})</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDetail(null);
                          setDetailModalOpen(true);
                        }}
                        className="h-8 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>点検詳細を追加</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Details Grid / Mobile Cards */}
                {activeDetails.length === 0 ? (
                  <div className="py-10 px-4 text-center space-y-2.5">
                    <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                      この点検に紐づく点検詳細はまだ登録されていません。
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingDetail(null);
                          setDetailModalOpen(true);
                        }}
                        className="h-8 px-3.5 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>点検詳細を追加</span>
                      </button>
                      {candidateBulkItems.length > 0 && (
                        <button
                          type="button"
                          onClick={handleBulkAddFromMaster}
                          className="h-8 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] inline-flex items-center gap-1"
                        >
                          <ListPlus className="w-3.5 h-3.5" />
                          <span>点検項目一覧から一括追加 ({candidateBulkItems.length}件)</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Desktop Table */}
                    <div className="hidden md:block">
                      <InteractiveTable<InspectionLogDetail>
                        tableId="inspection-log-details"
                        rows={activeDetails}
                        getRowKey={(d) => d.id}
                        trailingWidth={36}
                        trailingAriaLabel="操作"
                        columns={
                          [
                            {
                              id: 'title',
                              label: '点検名',
                              ariaLabel: '点検名',
                              defaultWidth: 205,
                              minWidth: 120,
                              sortValue: (d) => {
                                const masterItem =
                                  (d.inspectionItemId && findInspection(d.inspectionItemId)) ||
                                  findInspection(d.title);
                                return d.title || masterItem?.title || '';
                              },
                              cellClassName: 'py-2.5 px-3',
                              renderCell: (d) => {
                                const masterItem =
                                  (d.inspectionItemId && findInspection(d.inspectionItemId)) ||
                                  findInspection(d.title);
                                return (
                                  <div className="flex items-start gap-1.5 min-w-0">
                                    {onReorderDetails && activeDetails.length > 1 && (
                                      <GripVertical className="w-3.5 h-3.5 text-[#A0A5AE] dark:text-[#555B66] shrink-0 mt-0.5" />
                                    )}
                                    {masterItem ? (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setPreviewMasterItem(masterItem);
                                        }}
                                        className="text-left font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:underline leading-snug break-words"
                                        title="点検項目の内容・ポイントを表示"
                                      >
                                        {d.title || masterItem.title}
                                      </button>
                                    ) : (
                                      <span className="font-medium text-[#1C1E21] dark:text-[#ECEEF0] leading-snug break-words">
                                        {d.title || '-'}
                                      </span>
                                    )}
                                  </div>
                                );
                              },
                            },
                            {
                              id: 'result',
                              label: '点検結果',
                              ariaLabel: '点検結果',
                              defaultWidth: 96,
                              minWidth: 72,
                              sortValue: (d) => d.result,
                              cellClassName: 'py-2.5 px-3 whitespace-nowrap',
                              renderCell: (d) => (
                                <span className={getResultColorClass(d.result)}>
                                  {d.result || '-'}
                                </span>
                              ),
                            },
                            {
                              id: 'condition',
                              label: '状態',
                              ariaLabel: '状態',
                              defaultWidth: 96,
                              minWidth: 72,
                              sortValue: (d) => d.condition,
                              cellClassName:
                                'py-2.5 px-3 whitespace-nowrap text-[#1C1E21] dark:text-[#ECEEF0]',
                              renderCell: (d) => (
                                <span className="truncate block">{d.condition || '-'}</span>
                              ),
                            },
                            {
                              id: 'work',
                              label: '作業',
                              ariaLabel: '作業',
                              defaultWidth: 105,
                              minWidth: 72,
                              sortValue: (d) => d.work,
                              cellClassName:
                                'py-2.5 px-3 whitespace-nowrap text-[#1C1E21] dark:text-[#ECEEF0]',
                              renderCell: (d) => (
                                <span className="truncate block">{d.work || '-'}</span>
                              ),
                            },
                            {
                              id: 'photo',
                              label: '写真',
                              ariaLabel: '写真',
                              defaultWidth: 78,
                              minWidth: 68,
                              align: 'center',
                              sortValue: (d) => (d.photoMediaId || d.photoUrl ? '1' : ''),
                              cellClassName: 'py-2 px-2',
                              renderCell: (d) => (
                                <div className="flex justify-center">
                                  <DetailPhotoThumb
                                    mediaId={d.photoMediaId}
                                    url={d.photoUrl}
                                    title={d.title || '点検写真'}
                                    onPreview={(src, title) => setPreviewPhoto({ src, title })}
                                  />
                                </div>
                              ),
                            },
                            {
                              id: 'plannedMaintenanceDate',
                              label: '整備予定',
                              ariaLabel: '整備予定',
                              defaultWidth: 108,
                              minWidth: 84,
                              sortValue: (d) => d.plannedMaintenanceDate,
                              cellClassName:
                                'py-2.5 px-3 font-mono tabular-nums whitespace-nowrap text-[#5A5E66] dark:text-[#A6ACB5]',
                              renderCell: (d) =>
                                d.plannedMaintenanceDate
                                  ? formatShortDate(d.plannedMaintenanceDate)
                                  : '-',
                            },
                            {
                              id: 'remarks',
                              label: '備考',
                              ariaLabel: '備考',
                              defaultWidth: 185,
                              minWidth: 96,
                              sortValue: (d) => d.remarks,
                              cellClassName: 'py-2.5 px-3 text-[#5A5E66] dark:text-[#A6ACB5]',
                              renderCell: (d) => (
                                <span className="whitespace-pre-wrap line-clamp-2 leading-relaxed break-words">
                                  {d.remarks || '-'}
                                </span>
                              ),
                            },
                          ] as InteractiveTableColumn<InspectionLogDetail>[]
                        }
                        getRowProps={(d, isSorted) => {
                          const isDetDragging = !isSorted && detailReorder.draggingId === d.id;
                          const isDetDragOver =
                            !isSorted &&
                            detailReorder.dragOverId === d.id &&
                            detailReorder.draggingId !== d.id;
                          return {
                            ...(isSorted ? {} : detailReorder.getItemProps(d.id)),
                            style: isSorted ? undefined : detailReorder.getDragStyle(d.id),
                            onClick: () => {
                              if (!isSorted && detailReorder.shouldSuppressClick()) return;
                              setEditingDetail(d);
                              setDetailModalOpen(true);
                            },
                            className: `cursor-pointer transition-colors select-none ${
                              !isSorted && detailReorder.isTouchDragging && isDetDragging
                                ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                                : isDetDragOver
                                  ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                                  : 'hover:bg-[#F7F7F4] dark:hover:bg-[#22252B]'
                            }`,
                          };
                        }}
                        renderTrailingCell={() => (
                          <Edit3 className="w-3.5 h-3.5 text-[#7C818A] inline" />
                        )}
                      />
                    </div>

                    {/* Mobile Cards */}
                    <div className="md:hidden divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                      {activeDetails.map((d) => {
                        const isDetDragging = detailReorder.draggingId === d.id;
                        const isDetDragOver =
                          detailReorder.dragOverId === d.id && detailReorder.draggingId !== d.id;
                        return (
                          <div
                            key={d.id}
                            {...detailReorder.getItemProps(d.id)}
                            style={detailReorder.getDragStyle(d.id)}
                            onClick={() => {
                              if (detailReorder.shouldSuppressClick()) return;
                              setEditingDetail(d);
                              setDetailModalOpen(true);
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setEditingDetail(d);
                                setDetailModalOpen(true);
                              }
                            }}
                            className={`p-3 cursor-pointer space-y-1.5 select-none transition-colors ${
                              detailReorder.isTouchDragging && isDetDragging
                                ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2] rounded-md'
                                : isDetDragOver
                                  ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                                  : 'hover:bg-[#F7F7F4] dark:hover:bg-[#22252B]'
                            }`}
                          >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] leading-snug">
                                {d.title || '-'}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] mt-0.5">
                                <span className={getResultColorClass(d.result)}>
                                  {d.result || '未入力'}
                                </span>
                                {d.condition && (
                                  <span className="text-[#5A5E66] dark:text-[#A6ACB5]">
                                    状態: {d.condition}
                                  </span>
                                )}
                                {d.work && (
                                  <span className="text-[#5A5E66] dark:text-[#A6ACB5]">
                                    作業: {d.work}
                                  </span>
                                )}
                              </div>
                            </div>
                            <DetailPhotoThumb
                              mediaId={d.photoMediaId}
                              url={d.photoUrl}
                              title={d.title || '点検写真'}
                              onPreview={(src, title) => setPreviewPhoto({ src, title })}
                            />
                          </div>
                          {(d.plannedMaintenanceDate || d.remarks) && (
                            <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] space-y-0.5">
                              {d.plannedMaintenanceDate && (
                                <div className="font-mono tabular-nums">
                                  整備予定: {formatShortDate(d.plannedMaintenanceDate)}
                                </div>
                              )}
                              {d.remarks && <p className="leading-relaxed">{d.remarks}</p>}
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  </>
                )}
                </section>
              );

              const activeIdx = filteredLogs.findIndex((l) => l.id === activeLog.id);
              const indexSuffix =
                activeIdx >= 0 && filteredLogs.length > 1
                  ? ` (${activeIdx + 1}/${filteredLogs.length})`
                  : '';

              return (
                <>
                  <div className="hidden lg:block lg:col-span-8">{activeLogDetailSection}</div>
                  <MobileDetailModal
                    breakpoint="lg"
                    isOpen={mobileDetailOpen}
                    title={`${resolveTargetLabel(activeLog)} の点検詳細`}
                    subtitle={`${formatShortDate(activeLog.date)} · ${activeLog.setType}${indexSuffix}`}
                    icon={<TargetAvatar target={resolveTarget(activeLog)} size="xs" />}
                    onClose={() => setMobileDetailOpen(false)}
                    onSwipeBack={() => {
                      if (activeIdx > 0) {
                        setSelectedLogId(filteredLogs[activeIdx - 1].id);
                      } else {
                        setMobileDetailOpen(false);
                      }
                    }}
                    onSwipeForward={
                      activeIdx >= 0 && activeIdx < filteredLogs.length - 1
                        ? () => setSelectedLogId(filteredLogs[activeIdx + 1].id)
                        : undefined
                    }
                  >
                    <div className="p-2 sm:p-3">{activeLogDetailSection}</div>
                  </MobileDetailModal>
                </>
              );
            })()}
          </div>
        )}
      </div>

      {/* Inspection Log Modal */}
      <InspectionLogModal
        isOpen={logModalOpen}
        log={editingLog}
        existingLogs={logs}
        targets={targets}
        defaultTargetCategory={defaultTargetCategory}
        defaultTargetId={pendingCreateTargetId}
        staff={staff}
        linkedDetailCount={editingLog ? getDetailsForLog(editingLog.id).length : 0}
        canManageHidden={canViewHidden}
        onClose={() => {
          setLogModalOpen(false);
          setEditingLog(null);
          setPendingCreateTargetId(null);
        }}
        onSave={(saved, isNew) => {
          onSaveLog(saved, isNew);
          if (isNew) setSelectedLogId(saved.id);
        }}
        onDelete={(logId) => {
          onDeleteLog(logId);
          if (selectedLogId === logId) setMobileDetailOpen(false);
        }}
      />

      {/* Inspection Log Detail Modal */}
      <InspectionLogDetailModal
        isOpen={detailModalOpen}
        parentLog={activeLog}
        detail={editingDetail}
        inspections={inspections}
        canManageHidden={canViewHidden}
        onClose={() => {
          setDetailModalOpen(false);
          setEditingDetail(null);
        }}
        onSave={onSaveDetail}
        onDelete={onDeleteDetail}
        onPreviewPhoto={(src, title) => setPreviewPhoto({ src, title })}
      />

      {/* Master Inspection Item Quick Preview Modal */}
      {previewMasterItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
          {...previewMasterSwipe}
        >
          <div
            className="fixed inset-0"
            onClick={() => setPreviewMasterItem(null)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full max-w-lg rounded-2xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E]">
              <div className="flex items-center gap-2 min-w-0">
                <ClipboardCheck className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                <span className="text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                  点検項目マスタ確認
                </span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewMasterItem(null)}
                className="h-8 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                閉じる
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <div className="text-[11px] font-mono text-[#7C818A]">
                  {[previewMasterItem.timing, previewMasterItem.category]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
                <h3 className="text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0] mt-0.5">
                  {previewMasterItem.title}
                </h3>
              </div>
              {previewMasterItem.content && (
                <div>
                  <div className="text-[11px] font-medium text-[#7C818A]">内容</div>
                  <p className="text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                    {previewMasterItem.content}
                  </p>
                </div>
              )}
              {previewMasterItem.checkPoint && (
                <div>
                  <div className="text-[11px] font-medium text-[#7C818A]">ポイント</div>
                  <p className="text-[#9C6615] dark:text-[#D9A14A] whitespace-pre-wrap leading-relaxed">
                    {previewMasterItem.checkPoint}
                  </p>
                </div>
              )}
              {previewMasterItem.remarks && (
                <div>
                  <div className="text-[11px] font-medium text-[#7C818A]">備考</div>
                  <p className="text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap leading-relaxed">
                    {previewMasterItem.remarks}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Photo Lightbox Modal */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-3 sm:p-4"
          {...previewPhotoSwipe}
        >
          <div className="fixed inset-0" onClick={() => setPreviewPhoto(null)} aria-hidden="true" />
          <div className="relative z-10 max-w-4xl w-full max-h-[90dvh] flex flex-col rounded-2xl bg-[#141517] border border-[#2D3138] overflow-hidden">
            <div className="px-4 py-2.5 flex items-center justify-between gap-2 border-b border-[#2D3138] shrink-0">
              <span className="text-xs font-medium text-[#ECEEF0] truncate">
                {previewPhoto.title}
              </span>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="h-8 px-3 rounded-lg bg-[#24272C] hover:bg-[#323740] text-xs font-medium text-[#ECEEF0]"
              >
                閉じる
              </button>
            </div>
            <div className="flex-1 overflow-auto p-3 flex items-center justify-center">
              <img
                src={previewPhoto.src}
                alt={previewPhoto.title}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[78vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </main>
  );
};

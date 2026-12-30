import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calendar,
  Camera,
  Car,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Edit3,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  MapPin,
  MoreHorizontal,
  Package,
  Paperclip,
  Plus,
  Search,
  Ship,
  Star,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { CameraCaptureButton } from './CameraCaptureButton';
import {
  ADHOC_STATUS_SUGGESTIONS,
  AdhocMaintenance,
  AdhocMaintenanceDetail,
  AdhocMaintenanceProcess,
  AttachmentItem,
  FacilityItem,
  FixtureItem,
  getAssetCallName,
  getInspectionLabel,
  getMeterUnit,
  InspectionItem,
  InspectionLog,
  InspectionLogDetail,
  MaintenanceAsset,
  OtherEquipmentItem,
  parseInspectionAssetIds,
  StaffMember,
} from '../types';
import { saveMediaBlob } from '../services/storage';
import { idsEqual } from '../utils/idLookup';
import { resolveMultiStaffLabel } from '../utils/staffList';
import {
  diffDays,
  formatShortDate,
  getTodayIso,
  useResolvedMediaUrl,
} from '../utils/statusStyles';
import {
  buildAllTargets,
  buildTargetLookup,
  matchesTargetReference,
  SelectableTarget,
} from '../utils/targets';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import { AdhocDetailModal } from './AdhocMaintenanceView';
import { InspectionLogDetailModal } from './InspectionLogsView';
import { MaintenanceGanttSection } from './MaintenanceGanttSection';
import { ProjectAttachmentsPanel } from './ProjectAttachmentsPanel';
import { StaffChips } from './StaffChips';

export type UnifiedTarget =
  | { kind: 'facilities'; item: FacilityItem }
  | { kind: 'fixtures'; item: FixtureItem }
  | { kind: 'other'; item: OtherEquipmentItem }
  | { kind: 'vehicles'; item: MaintenanceAsset }
  | { kind: 'vessels'; item: MaintenanceAsset };

export type TargetDetailTab = 'detail' | 'inspection' | 'maintenance';

interface TargetDetailViewProps {
  target: UnifiedTarget;
  /** 'panel' = PC右ペイン表示, 'modal' = スマホ・タブレット単一モーダル表示 */
  mode?: 'panel' | 'modal';
  adhocMaintenances: AdhocMaintenance[];
  adhocMaintenanceDetails?: AdhocMaintenanceDetail[];
  adhocMaintenanceProcesses?: AdhocMaintenanceProcess[];
  inspectionLogs: InspectionLog[];
  inspectionLogDetails: InspectionLogDetail[];
  inspections: InspectionItem[];
  staff: StaffMember[];
  allTargets?: SelectableTarget[];
  canViewHidden?: boolean;
  onClose?: () => void;
  onEdit: () => void;
  onOpenAdhoc: (item: AdhocMaintenance) => void;
  onCreateAdhoc?: (targetId: string) => void;
  onSaveAdhocItem?: (item: AdhocMaintenance, isNew: boolean) => void;
  onSaveAdhocDetail?: (detail: AdhocMaintenanceDetail, isNew: boolean) => void;
  onBulkAddAdhocDetails?: (details: AdhocMaintenanceDetail[]) => void;
  onDeleteAdhocDetail?: (detailId: string) => void;
  onSaveAdhocProcess?: (process: AdhocMaintenanceProcess, isNew: boolean) => void;
  onDeleteAdhocProcess?: (processId: string) => void;
  onOpenInspectionLog: (log: InspectionLog) => void;
  onCreateInspectionLog?: (targetId: string) => void;
  onSaveInspectionDetail?: (detail: InspectionLogDetail, isNew: boolean) => void;
  onDeleteInspectionDetail?: (detailId: string) => void;
  onAddInspectionItem?: (targetId: string) => void;
  onEditInspectionItem?: (item: InspectionItem) => void;
  onQuickAddFiles?: (files: File[]) => Promise<void> | void;
  onSetThumbnail?: (item: AttachmentItem) => void;
  onSaveEditedImage?: (
    item: AttachmentItem,
    blob: Blob,
    nextName: string
  ) => Promise<void> | void;
}

function getStatusTextClass(value: string): string {
  const s = value.trim();
  if (!s) return 'text-[#7C818A] dark:text-[#8E95A0]';
  if (s.includes('稼働') || s.includes('良好') || s.includes('正常') || s.includes('完了')) {
    return 'text-[#2B6B4B] dark:text-[#5FB085]';
  }
  if (
    s.includes('点検') ||
    s.includes('確認') ||
    s.includes('補修') ||
    s.includes('修繕') ||
    s.includes('修理') ||
    s.includes('注意') ||
    s.includes('経過観察')
  ) {
    return 'text-[#9C6615] dark:text-[#D9A14A]';
  }
  if (
    s.includes('休止') ||
    s.includes('停止') ||
    s.includes('破損') ||
    s.includes('廃棄') ||
    s.includes('不良') ||
    s.includes('異常') ||
    s.includes('異状')
  ) {
    return 'text-[#C43E3E] dark:text-[#E06C6C]';
  }
  return 'text-[#2D5A7B] dark:text-[#70A6CE]';
}

function getAdhocStatusColor(status: string): string {
  const s = status.trim();
  if (s === '完了' || s === '整備完了' || s === '対応済') {
    return 'font-semibold text-[#2B6B4B] dark:text-[#5FB085]';
  }
  if (s === '整備中' || s === '作業中' || s === '対応中') {
    return 'font-semibold text-[#2D5A7B] dark:text-[#70A6CE]';
  }
  if (s === '部品手配中' || s === '日程調整中' || s === '確認待ち' || s === '経過観察') {
    return 'font-semibold text-[#9C6615] dark:text-[#D9A14A]';
  }
  if (s === '異状確認' || s === '異状報告済' || s === '緊急' || s === '要対応' || s === '未対応') {
    return 'font-semibold text-[#C43E3E] dark:text-[#E06C6C]';
  }
  return 'font-medium text-[#5A5E66] dark:text-[#A6ACB5]';
}

function getInspectionResultColor(result: string): string {
  const v = result.trim();
  if (v === '異常なし' || v === '正常' || v === '良好' || v === 'OK') {
    return 'font-semibold text-[#2B6B4B] dark:text-[#5FB085]';
  }
  if (v === '要経過観察' || v === '注意' || v === '経過観察') {
    return 'font-semibold text-[#9C6615] dark:text-[#D9A14A]';
  }
  if (v === '要整備' || v === '異常あり' || v === '異常' || v === '不良' || v === 'NG') {
    return 'font-semibold text-[#C43E3E] dark:text-[#E06C6C]';
  }
  return 'text-[#5A5E66] dark:text-[#A6ACB5]';
}

function formatMeter(val: number | undefined, unit: string): string {
  if (val === undefined || Number.isNaN(val)) return '-';
  return `${val.toLocaleString('ja-JP')} ${unit}`;
}

function getDueStatus(
  isoDate: string | undefined,
  today: string
): { label: string; textClass: string } | null {
  if (!isoDate) return null;
  const days = diffDays(today, isoDate);
  if (days < 0) {
    return {
      label: `${Math.abs(days)}日超過`,
      textClass: 'text-[#C43E3E] dark:text-[#E06C6C] font-semibold',
    };
  }
  if (days <= 60) {
    return {
      label: `あと${days}日`,
      textClass: 'text-[#9C6615] dark:text-[#D9A14A] font-semibold',
    };
  }
  return {
    label: `あと${days}日`,
    textClass: 'text-[#2B6B4B] dark:text-[#5FB085]',
  };
}

function getCategoryLabel(kind: UnifiedTarget['kind']): string {
  switch (kind) {
    case 'facilities':
      return '施設';
    case 'fixtures':
      return '什器';
    case 'vehicles':
      return '車両';
    case 'vessels':
      return '船舶';
    case 'other':
      return '他';
  }
}

function getCategoryIcon(kind: UnifiedTarget['kind']) {
  switch (kind) {
    case 'facilities':
      return Building2;
    case 'fixtures':
      return Package;
    case 'vehicles':
      return Car;
    case 'vessels':
      return Ship;
    case 'other':
      return MoreHorizontal;
  }
}

const TargetDetailThumb: React.FC<{
  kind: UnifiedTarget['kind'];
  mediaId?: string;
  url?: string;
  title: string;
}> = ({ kind, mediaId, url, title }) => {
  const resolved = useResolvedMediaUrl(mediaId, url);
  const [failed, setFailed] = useState(false);
  const FallbackIcon = getCategoryIcon(kind);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  if (!resolved || failed) {
    return (
      <div className="w-11 h-11 sm:w-12 sm:h-12 aspect-square rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] shrink-0 flex items-center justify-center text-[#7C818A] dark:text-[#8E95A0] border border-[#E0E0DB] dark:border-[#2D3138]">
        <FallbackIcon className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={resolved}
      alt={title}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className="w-11 h-11 sm:w-12 sm:h-12 aspect-square rounded-lg object-cover shrink-0 bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138]"
    />
  );
};

function isVideoMedia(mimeType?: string, url?: string, name?: string): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith('video/')) return true;
  const target = `${name || ''} ${url || ''}`.toLowerCase();
  return /\.(mp4|mov|webm|m4v|ogg)(\?|$|#)/.test(target);
}

function isImageMedia(mimeType?: string, url?: string, name?: string): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith('image/')) return true;
  if (isVideoMedia(mimeType, url, name)) return false;
  if (!url && !name) return false;
  const target = `${name || ''} ${url || ''}`.toLowerCase();
  if (/drive\.google\.com\/thumbnail/.test(target)) return true;
  if (/^blob:|^data:image\//.test(target)) return true;
  if (/\.(jpe?g|png|gif|webp|bmp|avif|heic|svg)(\?|$|#)/.test(target)) return true;
  if (mimeType && !mimeType.startsWith('image/')) return false;
  return Boolean(url);
}

function resolveAdhocThumbnailSource(
  item: AdhocMaintenance,
  details: AdhocMaintenanceDetail[]
): { mediaId?: string; url?: string; mimeType?: string; name?: string } {
  if (item.beforePhotoMediaId || item.beforePhotoUrl) {
    return {
      mediaId: item.beforePhotoMediaId,
      url: item.beforePhotoUrl,
    };
  }
  const firstImage = details.find(
    (d) =>
      (d.mediaId || d.mediaUrl) &&
      !isVideoMedia(d.mediaMimeType, d.mediaUrl, d.mediaName) &&
      (isImageMedia(d.mediaMimeType, d.mediaUrl, d.mediaName) ||
        Boolean(d.mediaId && !d.mediaMimeType))
  );
  if (firstImage) {
    return {
      mediaId: firstImage.mediaId,
      url: firstImage.mediaUrl,
      mimeType: firstImage.mediaMimeType,
      name: firstImage.mediaName,
    };
  }
  const firstMedia = details.find((d) => d.mediaId || d.mediaUrl);
  if (firstMedia) {
    return {
      mediaId: firstMedia.mediaId,
      url: firstMedia.mediaUrl,
      mimeType: firstMedia.mediaMimeType,
      name: firstMedia.mediaName,
    };
  }
  return {};
}

const RecordMediaThumb: React.FC<{
  mediaId?: string;
  url?: string;
  mimeType?: string;
  name?: string;
  alt: string;
  fallback: 'inspection' | 'maintenance';
  badgeCount?: number;
  size?: 'sm' | 'md' | 'lg';
  onOpen?: (resolvedUrl: string, isVideo: boolean) => void;
}> = ({
  mediaId,
  url,
  mimeType,
  name,
  alt,
  fallback,
  badgeCount,
  size = 'sm',
  onOpen,
}) => {
  const resolved = useResolvedMediaUrl(mediaId, url);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const sizeClass =
    size === 'lg'
      ? 'w-24 h-20 sm:w-28 sm:h-20 rounded-lg'
      : size === 'md'
        ? 'w-14 h-14 rounded-lg'
        : 'w-12 h-12 rounded-lg';

  const FallbackIcon = fallback === 'inspection' ? ClipboardCheck : ImageIcon;

  if (!resolved) {
    return (
      <div
        className={`${sizeClass} shrink-0 bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-center text-[#A0A5AE] dark:text-[#555B66]`}
      >
        <FallbackIcon className={size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'} />
      </div>
    );
  }

  const video = isVideoMedia(mimeType, resolved, name || url);
  const img = !video && !failed && isImageMedia(mimeType, resolved, name || url);

  const badge =
    badgeCount && badgeCount > 1 ? (
      <span className="absolute bottom-0.5 right-0.5 px-1 py-0.5 rounded bg-black/70 text-white text-[9px] font-mono tabular-nums leading-none">
        +{badgeCount - 1}
      </span>
    ) : null;

  if (video) {
    const inner = (
      <>
        <Film className="w-4 h-4 text-[#70A6CE]" />
        <span className="mt-0.5 text-[9px] text-white/85 leading-none">動画</span>
        {badge}
      </>
    );
    if (onOpen) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(resolved, true);
          }}
          title="動画を再生"
          className={`${sizeClass} shrink-0 relative overflow-hidden bg-[#1C1E22] border border-[#2D3138] flex flex-col items-center justify-center hover:opacity-90 transition-opacity`}
        >
          {inner}
        </button>
      );
    }
    return (
      <div
        className={`${sizeClass} shrink-0 relative overflow-hidden bg-[#1C1E22] border border-[#2D3138] flex flex-col items-center justify-center`}
      >
        {inner}
      </div>
    );
  }

  if (img) {
    const inner = (
      <>
        <img
          src={resolved}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
        {badge}
      </>
    );
    if (onOpen) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(resolved, false);
          }}
          title="クリックで拡大表示"
          className={`${sizeClass} shrink-0 relative overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] hover:opacity-90 transition-opacity`}
        >
          {inner}
        </button>
      );
    }
    return (
      <div
        className={`${sizeClass} shrink-0 relative overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138]`}
      >
        {inner}
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} shrink-0 relative overflow-hidden bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] flex flex-col items-center justify-center text-[#2D5A7B] dark:text-[#70A6CE]`}
    >
      <FileText className="w-4 h-4" />
      {badge}
    </div>
  );
};

const AdhocDetailMediaTile: React.FC<{
  detail: AdhocMaintenanceDetail;
  isCurrentThumb?: boolean;
  onPreview: (url: string, isVideo: boolean, caption: string) => void;
  onSetThumbnail?: (detail: AdhocMaintenanceDetail) => void;
  onEdit?: (detail: AdhocMaintenanceDetail) => void;
}> = ({ detail, isCurrentThumb = false, onPreview, onSetThumbnail, onEdit }) => {
  const resolved = useResolvedMediaUrl(detail.mediaId, detail.mediaUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const video = Boolean(
    resolved && isVideoMedia(detail.mediaMimeType, resolved, detail.mediaName || detail.mediaUrl)
  );
  const img = Boolean(
    resolved &&
      !video &&
      !failed &&
      isImageMedia(detail.mediaMimeType, resolved, detail.mediaName || detail.mediaUrl)
  );
  const caption = `#${detail.displayOrder} ${detail.timing || '整備詳細'}${
    detail.remarks ? ` — ${detail.remarks}` : ''
  }`;

  return (
    <div className="rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden flex flex-col">
      {img && resolved ? (
        <button
          type="button"
          onClick={() => onPreview(resolved, false, caption)}
          className="aspect-[4/3] w-full bg-[#EAEAE6] dark:bg-[#24272C] overflow-hidden relative group"
          title="クリックで拡大表示"
        >
          <img
            src={resolved}
            alt={detail.timing || `整備詳細 #${detail.displayOrder}`}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform"
          />
          {isCurrentThumb && (
            <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-[#2D5A7B]/90 text-white text-[10px] font-semibold inline-flex items-center gap-0.5">
              <Star className="w-2.5 h-2.5 fill-current" />
              <span>サムネ</span>
            </span>
          )}
        </button>
      ) : video && resolved ? (
        <button
          type="button"
          onClick={() => onPreview(resolved, true, caption)}
          className="aspect-[4/3] w-full bg-[#1C1E22] flex flex-col items-center justify-center gap-1 text-white hover:opacity-90 transition-opacity"
          title="動画を再生"
        >
          <Film className="w-6 h-6 text-[#70A6CE]" />
          <span className="text-[11px] text-white/85">動画を再生</span>
        </button>
      ) : resolved ? (
        <a
          href={resolved}
          target="_blank"
          rel="noopener noreferrer"
          className="aspect-[4/3] w-full bg-[#F4F4F2] dark:bg-[#24272C] flex flex-col items-center justify-center gap-1 text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#2B3038] transition-colors px-2"
        >
          <FileText className="w-5 h-5" />
          <span className="text-[11px] inline-flex items-center gap-0.5 truncate max-w-full">
            <span>ファイルを開く</span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </span>
        </a>
      ) : (
        <button
          type="button"
          onClick={() => onEdit?.(detail)}
          disabled={!onEdit}
          className="aspect-[4/3] w-full bg-[#F4F4F2] dark:bg-[#24272C] flex flex-col items-center justify-center gap-1 text-[#A0A5AE] dark:text-[#555B66] hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] transition-colors disabled:cursor-default"
          title={onEdit ? 'メディアを登録' : undefined}
        >
          <ImageIcon className="w-5 h-5" />
          {onEdit && <span className="text-[10px]">メディアを追加</span>}
        </button>
      )}

      <div className="p-2 space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-1 min-w-0">
          <div className="flex items-center gap-1 font-semibold text-[#1C1E21] dark:text-[#ECEEF0] min-w-0">
            <span className="font-mono text-[10px] text-[#7C818A] tabular-nums shrink-0">
              #{detail.displayOrder}
            </span>
            <span className="truncate">{detail.timing || '詳細'}</span>
          </div>
          {(onEdit || (img && onSetThumbnail)) && (
            <div className="flex items-center gap-0.5 shrink-0">
              {img && onSetThumbnail && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onSetThumbnail(detail);
                  }}
                  title={isCurrentThumb ? '現在のサムネイル' : 'サムネイルに設定'}
                  aria-label={isCurrentThumb ? '現在のサムネイル' : 'サムネイルに設定'}
                  className={`w-6 h-6 rounded flex items-center justify-center transition-colors ${
                    isCurrentThumb
                      ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                      : 'text-[#8E95A0] hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] hover:bg-[#F4F4F2] dark:hover:bg-[#24272C]'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${isCurrentThumb ? 'fill-current' : ''}`} />
                </button>
              )}
              {onEdit && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(detail);
                  }}
                  title="整備詳細・メディアを編集"
                  aria-label="整備詳細・メディアを編集"
                  className="w-6 h-6 rounded flex items-center justify-center text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] hover:bg-[#F4F4F2] dark:hover:bg-[#24272C] transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
        {detail.remarks && (
          <p className="text-[#5A5E66] dark:text-[#A6ACB5] line-clamp-2 leading-snug whitespace-pre-wrap">
            {detail.remarks}
          </p>
        )}
        {!detail.remarks && detail.mediaName && (
          <p className="text-[#7C818A] dark:text-[#8E95A0] truncate">{detail.mediaName}</p>
        )}
      </div>
    </div>
  );
};

export const TargetDetailView: React.FC<TargetDetailViewProps> = ({
  target,
  mode = 'panel',
  adhocMaintenances,
  adhocMaintenanceDetails = [],
  adhocMaintenanceProcesses = [],
  inspectionLogs,
  inspectionLogDetails,
  inspections,
  staff,
  allTargets,
  canViewHidden = false,
  onClose,
  onEdit,
  onOpenAdhoc,
  onCreateAdhoc,
  onSaveAdhocItem,
  onSaveAdhocDetail,
  onBulkAddAdhocDetails,
  onDeleteAdhocDetail,
  onSaveAdhocProcess,
  onDeleteAdhocProcess,
  onOpenInspectionLog,
  onCreateInspectionLog,
  onSaveInspectionDetail,
  onDeleteInspectionDetail,
  onAddInspectionItem,
  onEditInspectionItem,
  onQuickAddFiles,
  onSetThumbnail,
  onSaveEditedImage,
}) => {
  const [activeTab, setActiveTab] = useState<TargetDetailTab>('detail');
  const [adhocSearch, setAdhocSearch] = useState('');
  const [adhocStatusFilter, setAdhocStatusFilter] = useState('ALL');
  const [inspectionSearch, setInspectionSearch] = useState('');
  const [selectedInspectionLogId, setSelectedInspectionLogId] = useState<string | null>(null);
  const [selectedAdhocId, setSelectedAdhocId] = useState<string | null>(null);
  const [isInspectionDetailModalOpen, setIsInspectionDetailModalOpen] = useState(false);
  const [editingInspectionDetail, setEditingInspectionDetail] =
    useState<InspectionLogDetail | null>(null);
  const [isAdhocDetailModalOpen, setIsAdhocDetailModalOpen] = useState(false);
  const [editingAdhocDetail, setEditingAdhocDetail] = useState<AdhocMaintenanceDetail | null>(null);
  const [isAdhocProcessModalOpen, setIsAdhocProcessModalOpen] = useState(false);
  const [adhocBulkUploading, setAdhocBulkUploading] = useState(false);
  const [quickInspectionUploadingId, setQuickInspectionUploadingId] = useState<string | null>(null);
  const adhocBulkFileInputRef = useRef<HTMLInputElement | null>(null);
  const quickInspectionFileInputRef = useRef<HTMLInputElement | null>(null);
  const quickInspectionTargetDetailRef = useRef<InspectionLogDetail | null>(null);
  const [lightbox, setLightbox] = useState<{
    url: string;
    isVideo: boolean;
    caption: string;
  } | null>(null);

  const targetId = target.item.id;
  const categoryLabel = getCategoryLabel(target.kind);
  const today = getTodayIso();

  useEffect(() => {
    setActiveTab('detail');
    setAdhocSearch('');
    setAdhocStatusFilter('ALL');
    setInspectionSearch('');
    setSelectedInspectionLogId(null);
    setSelectedAdhocId(null);
    setIsInspectionDetailModalOpen(false);
    setEditingInspectionDetail(null);
    setIsAdhocDetailModalOpen(false);
    setEditingAdhocDetail(null);
    setIsAdhocProcessModalOpen(false);
    setLightbox(null);
  }, [targetId, target.kind]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (lightbox) {
        setLightbox(null);
        return;
      }
      if (isAdhocProcessModalOpen) {
        return;
      }
      if (isInspectionDetailModalOpen) {
        setIsInspectionDetailModalOpen(false);
        setEditingInspectionDetail(null);
        return;
      }
      if (isAdhocDetailModalOpen) {
        setIsAdhocDetailModalOpen(false);
        setEditingAdhocDetail(null);
        return;
      }
      if (selectedInspectionLogId) {
        setSelectedInspectionLogId(null);
        return;
      }
      if (selectedAdhocId) {
        setSelectedAdhocId(null);
        return;
      }
      if (mode === 'modal' && onClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    mode,
    onClose,
    lightbox,
    isAdhocProcessModalOpen,
    isInspectionDetailModalOpen,
    isAdhocDetailModalOpen,
    selectedInspectionLogId,
    selectedAdhocId,
  ]);

  const isAsset = target.kind === 'vehicles' || target.kind === 'vessels';
  const primaryTitle = isAsset ? getAssetCallName(target.item) : target.item.name;
  const secondaryTitle =
    isAsset && target.item.nickname && target.item.nickname.trim() !== target.item.name.trim()
      ? target.item.name
      : '';

  const effectiveTargets = useMemo<SelectableTarget[]>(() => {
    if (allTargets && allTargets.length > 0) return allTargets;
    if (target.kind === 'vehicles' || target.kind === 'vessels') {
      return buildAllTargets({ assets: [target.item] });
    }
    if (target.kind === 'facilities') {
      return buildAllTargets({ facilities: [target.item] });
    }
    if (target.kind === 'fixtures') {
      return buildAllTargets({ fixtures: [target.item] });
    }
    return buildAllTargets({ otherItems: [target.item] });
  }, [allTargets, target]);

  const targetLookup = useMemo(() => buildTargetLookup(effectiveTargets), [effectiveTargets]);

  // Strictly match ONLY the currently displayed target using the shared ID/name/nickname lookup
  const matchTargetRef = (refAssetId?: string, refAssetName?: string): boolean => {
    return matchesTargetReference(targetId, effectiveTargets, targetLookup, refAssetId, refAssetName);
  };

  // Linked Adhoc Maintenances for this specific target ONLY
  const linkedAdhoc = useMemo(() => {
    return adhocMaintenances
      .filter((item) => {
        if (!canViewHidden && item.hidden) return false;
        return matchTargetRef(item.assetId, item.assetName);
      })
      .sort((a, b) =>
        (b.maintenanceStartDate || b.foundDate || '').localeCompare(
          a.maintenanceStartDate || a.foundDate || ''
        )
      );
  }, [adhocMaintenances, canViewHidden, targetId, effectiveTargets, targetLookup]);

  const adhocDetailsById = useMemo(() => {
    const map = new Map<string, AdhocMaintenanceDetail[]>();
    adhocMaintenanceDetails.forEach((det) => {
      if (!canViewHidden && det.hidden) return;
      const key = (det.adhocMaintenanceId || '').trim().toLowerCase();
      if (!key) return;
      const arr = map.get(key) || [];
      arr.push(det);
      map.set(key, arr);
    });
    map.forEach((arr, key) => {
      arr.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
      map.set(key, arr);
    });
    return map;
  }, [adhocMaintenanceDetails, canViewHidden]);

  const getAdhocDetails = (itemId: string): AdhocMaintenanceDetail[] =>
    adhocDetailsById.get(itemId.trim().toLowerCase()) || [];

  const adhocStatusOptions = useMemo(() => {
    const set = new Set<string>(ADHOC_STATUS_SUGGESTIONS);
    linkedAdhoc.forEach((it) => {
      if (it.status.trim()) set.add(it.status.trim());
    });
    return Array.from(set);
  }, [linkedAdhoc]);

  const filteredAdhoc = useMemo(() => {
    const q = adhocSearch.trim().toLowerCase();
    return linkedAdhoc.filter((it) => {
      if (adhocStatusFilter !== 'ALL' && it.status.trim() !== adhocStatusFilter) return false;
      if (!q) return true;
      const assigneeDisplay =
        resolveMultiStaffLabel(staff, it.assigneeStaffId, it.assignee) || it.assignee || '';
      const reviewerDisplay =
        resolveMultiStaffLabel(staff, it.reviewerStaffId, it.reviewer) || it.reviewer || '';
      return (
        it.location.toLowerCase().includes(q) ||
        it.condition.toLowerCase().includes(q) ||
        it.findings.toLowerCase().includes(q) ||
        it.workContent.toLowerCase().includes(q) ||
        it.status.toLowerCase().includes(q) ||
        assigneeDisplay.toLowerCase().includes(q) ||
        reviewerDisplay.toLowerCase().includes(q)
      );
    });
  }, [linkedAdhoc, adhocStatusFilter, adhocSearch, staff]);

  // Linked Inspection Logs for this specific target ONLY
  const linkedInspectionLogs = useMemo(() => {
    return inspectionLogs
      .filter((log) => {
        if (!canViewHidden && log.hidden) return false;
        return matchTargetRef(log.assetId, log.assetName);
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [inspectionLogs, canViewHidden, targetId, effectiveTargets, targetLookup]);

  const detailsByLogId = useMemo(() => {
    const map = new Map<string, InspectionLogDetail[]>();
    inspectionLogDetails.forEach((det) => {
      if (!canViewHidden && det.hidden) return;
      const key = (det.inspectionLogId || '').trim().toLowerCase();
      if (!key) return;
      const arr = map.get(key) || [];
      arr.push(det);
      map.set(key, arr);
    });
    return map;
  }, [inspectionLogDetails, canViewHidden]);

  const getLogDetails = (logId: string): InspectionLogDetail[] =>
    detailsByLogId.get(logId.trim().toLowerCase()) || [];

  const filteredInspectionLogs = useMemo(() => {
    const q = inspectionSearch.trim().toLowerCase();
    if (!q) return linkedInspectionLogs;
    return linkedInspectionLogs.filter((log) => {
      const assigneeDisplay =
        resolveMultiStaffLabel(staff, log.staffId, log.assignee) || log.assignee || '';
      const dets = getLogDetails(log.id);
      return (
        log.date.toLowerCase().includes(q) ||
        log.setType.toLowerCase().includes(q) ||
        log.remarks.toLowerCase().includes(q) ||
        assigneeDisplay.toLowerCase().includes(q) ||
        dets.some(
          (d) =>
            d.title.toLowerCase().includes(q) ||
            d.result.toLowerCase().includes(q) ||
            d.remarks.toLowerCase().includes(q)
        )
      );
    });
  }, [linkedInspectionLogs, inspectionSearch, staff, detailsByLogId]);

  const activeInspectionLogModal = useMemo(
    () =>
      selectedInspectionLogId
        ? linkedInspectionLogs.find((l) => l.id === selectedInspectionLogId) || null
        : null,
    [selectedInspectionLogId, linkedInspectionLogs]
  );

  const activeAdhocModal = useMemo(
    () =>
      selectedAdhocId ? linkedAdhoc.find((it) => it.id === selectedAdhocId) || null : null,
    [selectedAdhocId, linkedAdhoc]
  );

  const activeInspectionIndex = useMemo(
    () =>
      selectedInspectionLogId
        ? filteredInspectionLogs.findIndex((l) => l.id === selectedInspectionLogId)
        : -1,
    [selectedInspectionLogId, filteredInspectionLogs]
  );

  const activeAdhocIndex = useMemo(
    () =>
      selectedAdhocId ? filteredAdhoc.findIndex((it) => it.id === selectedAdhocId) : -1,
    [selectedAdhocId, filteredAdhoc]
  );

  const activeAdhocDetails = useMemo(
    () => (activeAdhocModal ? getAdhocDetails(activeAdhocModal.id) : []),
    [activeAdhocModal, adhocDetailsById]
  );

  const nextAdhocDetailOrder = useMemo(() => {
    if (activeAdhocDetails.length === 0) return 1;
    return Math.max(...activeAdhocDetails.map((d) => d.displayOrder || 0)) + 1;
  }, [activeAdhocDetails]);

  const handleAdhocBulkMediaFiles = async (files: File[]) => {
    if (!activeAdhocModal || files.length === 0 || !onBulkAddAdhocDetails) return;
    setAdhocBulkUploading(true);
    try {
      const nowIso = new Date().toISOString();
      const created: AdhocMaintenanceDetail[] = [];
      let order = nextAdhocDetailOrder;
      for (const file of files) {
        const mediaId = `adhoc-det-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await saveMediaBlob({
          id: mediaId,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          blob: file,
          createdAt: nowIso,
        });
        created.push({
          id: `adhd-${Date.now().toString(36)}-${order}-${Math.random().toString(36).slice(2, 5)}`,
          adhocMaintenanceId: activeAdhocModal.id,
          mediaId,
          mediaName: file.name,
          mediaMimeType: file.type || 'application/octet-stream',
          displayOrder: order,
          timing: '整備中',
          remarks: '',
          createdAt: nowIso,
          updatedAt: nowIso,
        });
        order += 1;
      }
      onBulkAddAdhocDetails(created);
    } finally {
      setAdhocBulkUploading(false);
    }
  };

  const handleAdhocBulkFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await handleAdhocBulkMediaFiles(files);
  };

  const saveQuickInspectionMediaFile = async (
    targetDetail: InspectionLogDetail,
    file: File
  ) => {
    if (!onSaveInspectionDetail) return;
    setQuickInspectionUploadingId(targetDetail.id);
    try {
      const nowIso = new Date().toISOString();
      const nextMediaId = `chkd-photo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      await saveMediaBlob({
        id: nextMediaId,
        name: file.name || 'inspection-detail',
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        blob: file,
        createdAt: nowIso,
      });
      onSaveInspectionDetail(
        {
          ...targetDetail,
          photoMediaId: nextMediaId,
          photoUrl: undefined,
          updatedAt: nowIso,
        },
        false
      );
    } finally {
      setQuickInspectionUploadingId(null);
    }
  };

  const handleQuickInspectionMediaChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const targetDetail = quickInspectionTargetDetailRef.current;
    quickInspectionTargetDetailRef.current = null;
    if (!file || !targetDetail) return;
    await saveQuickInspectionMediaFile(targetDetail, file);
  };

  const adhocMediaDrop = useFileDropZone({
    accept: 'image/*,video/*,application/pdf',
    multiple: true,
    disabled: !activeAdhocModal || adhocBulkUploading || !onBulkAddAdhocDetails,
    onDropFiles: handleAdhocBulkMediaFiles,
  });

  const targetModalSwipe = useHorizontalSwipe({
    enabled:
      mode === 'modal' &&
      !activeInspectionLogModal &&
      !activeAdhocModal &&
      !isInspectionDetailModalOpen &&
      !isAdhocDetailModalOpen &&
      !isAdhocProcessModalOpen &&
      !lightbox,
    stopPropagation: true,
    onSwipeLeft: () => {
      setActiveTab((prev) =>
        prev === 'detail' ? 'inspection' : prev === 'inspection' ? 'maintenance' : prev
      );
    },
    onSwipeRight: () => {
      if (activeTab === 'maintenance') {
        setActiveTab('inspection');
      } else if (activeTab === 'inspection') {
        setActiveTab('detail');
      } else {
        onClose?.();
      }
    },
  });

  const inspectionModalSwipe = useHorizontalSwipe({
    enabled: Boolean(activeInspectionLogModal) && !isInspectionDetailModalOpen && !lightbox,
    stopPropagation: true,
    onSwipeLeft: () => {
      if (
        activeInspectionIndex >= 0 &&
        activeInspectionIndex < filteredInspectionLogs.length - 1
      ) {
        setSelectedInspectionLogId(filteredInspectionLogs[activeInspectionIndex + 1].id);
      }
    },
    onSwipeRight: () => {
      if (activeInspectionIndex > 0) {
        setSelectedInspectionLogId(filteredInspectionLogs[activeInspectionIndex - 1].id);
      } else {
        setSelectedInspectionLogId(null);
      }
    },
  });

  const adhocModalSwipe = useHorizontalSwipe({
    enabled:
      Boolean(activeAdhocModal) &&
      !isAdhocDetailModalOpen &&
      !isAdhocProcessModalOpen &&
      !lightbox,
    stopPropagation: true,
    onSwipeLeft: () => {
      if (activeAdhocIndex >= 0 && activeAdhocIndex < filteredAdhoc.length - 1) {
        setSelectedAdhocId(filteredAdhoc[activeAdhocIndex + 1].id);
      }
    },
    onSwipeRight: () => {
      if (activeAdhocIndex > 0) {
        setSelectedAdhocId(filteredAdhoc[activeAdhocIndex - 1].id);
      } else {
        setSelectedAdhocId(null);
      }
    },
  });

  const lightboxSwipe = useHorizontalSwipe({
    enabled: Boolean(lightbox),
    stopPropagation: true,
    onSwipeRight: () => setLightbox(null),
  });

  // Linked Inspection Master Items for this specific target ONLY
  const linkedInspectionMasterItems = useMemo(() => {
    return inspections.filter((item) => {
      if (!canViewHidden && item.hidden) return false;
      const ids = parseInspectionAssetIds(item.assetId);
      if (ids.length === 0) return false;
      return ids.some(
        (id) => idsEqual(id, targetId) || matchTargetRef(id, id)
      );
    });
  }, [inspections, canViewHidden, targetId, effectiveTargets, targetLookup]);

  const visibleAdhocCount = useMemo(
    () => linkedAdhoc.filter((it) => !it.hidden).length,
    [linkedAdhoc]
  );
  const visibleInspectionLogCount = useMemo(
    () => linkedInspectionLogs.filter((log) => !log.hidden).length,
    [linkedInspectionLogs]
  );

  // Header metadata segments (unboxed, separated by ·)
  const headerMetaParts: string[] = [];
  if (target.kind === 'facilities' || target.kind === 'other') {
    if (target.item.category) headerMetaParts.push(target.item.category);
    if (target.item.location) headerMetaParts.push(target.item.location);
  } else if (target.kind === 'fixtures') {
    if (target.item.category) headerMetaParts.push(target.item.category);
    if (target.item.quantity !== undefined) headerMetaParts.push(`${target.item.quantity}点`);
    if (target.item.location) headerMetaParts.push(target.item.location);
  } else {
    if (target.item.registrationNo) headerMetaParts.push(target.item.registrationNo);
    if (target.item.model) headerMetaParts.push(target.item.model);
  }

  const content = (
    <div
      className={
        mode === 'modal'
          ? 'relative z-10 w-full max-w-2xl h-[88dvh] rounded-2xl bg-[#F4F4F2] dark:bg-[#141517] border border-[#E0E0DB] dark:border-[#2D3138] shadow-2xl flex flex-col overflow-hidden'
          : 'flex-1 min-h-0 min-w-0 h-full flex flex-col overflow-hidden bg-[#F4F4F2] dark:bg-[#141517]'
      }
    >

      {/* Pinned Header: Identity + Edit + Close (modal) + Unified 3-Tab Switcher */}
      <header className="shrink-0 bg-white dark:bg-[#1C1E22] border-b border-[#E0E0DB] dark:border-[#2D3138] px-3.5 sm:px-5 pt-3 pb-2.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2.5 min-w-0">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={onEdit}
              title={`${primaryTitle}を編集（サムネイル変更）`}
              className="group relative shrink-0 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2D5A7B]"
            >
              <TargetDetailThumb
                kind={target.kind}
                mediaId={target.item.thumbnailMediaId}
                url={target.item.thumbnailUrl}
                title={primaryTitle}
              />
              <span className="absolute inset-0 rounded-lg bg-black/0 group-hover:bg-black/35 transition-colors flex items-center justify-center">
                <Camera className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
              </span>
            </button>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                <span className="font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
                  {categoryLabel}
                </span>
                {headerMetaParts.map((part, idx) => (
                  <React.Fragment key={idx}>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{part}</span>
                  </React.Fragment>
                ))}
                {target.item.hidden && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#9C6615] dark:text-[#D9A14A]">非表示</span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <h2 className="text-base sm:text-lg font-bold tracking-tight text-[#1C1E21] dark:text-[#ECEEF0] leading-snug break-words">
                  {primaryTitle}
                </h2>
                {secondaryTitle && (
                  <span className="text-xs text-[#7C818A] dark:text-[#8E95A0] break-words">
                    {secondaryTitle}
                  </span>
                )}
              </div>

              {/* Quick status / key metric inline line */}
              {(target.kind === 'facilities' || target.kind === 'other') && target.item.status && (
                <div className="text-xs">
                  <span className={`font-semibold ${getStatusTextClass(target.item.status)}`}>
                    {target.item.status}
                  </span>
                </div>
              )}
              {target.kind === 'fixtures' && target.item.condition && (
                <div className="text-xs">
                  <span className={`font-semibold ${getStatusTextClass(target.item.condition)}`}>
                    {target.item.condition}
                  </span>
                </div>
              )}
              {isAsset && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                  <span className="font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                    <span className="text-[11px] font-sans text-[#7C818A] mr-1">
                      {target.kind === 'vessels' ? 'アワー' : '走行距離'}
                    </span>
                    {formatMeter(target.item.meterValue, getMeterUnit(target.item.category))}
                  </span>
                  {target.item.nextInspectionDate && (
                    <span className="font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-baseline gap-1">
                      <span className="text-[11px] font-sans text-[#7C818A]">
                        {getInspectionLabel(target.item.category)}
                      </span>
                      <span>{formatShortDate(target.item.nextInspectionDate)}</span>
                      {(() => {
                        const due = getDueStatus(target.item.nextInspectionDate, today);
                        return due ? (
                          <span className={`text-[11px] ${due.textClass}`}>{due.label}</span>
                        ) : null;
                      })()}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {mode === 'modal' && onClose && (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onClose}
                aria-label="閉じる"
                className="min-h-[40px] min-w-[40px] -mr-1 rounded-lg flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] hover:text-[#1C1E21] dark:hover:text-white transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          )}
        </div>

        {/* Unified 3-Tab Switcher: 詳細 / 点検 / 整備 */}
        <div
          role="tablist"
          aria-label="対象情報切替"
          className="grid grid-cols-3 sm:inline-flex items-center p-1 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] w-full sm:w-auto"
        >
          {(
            [
              { id: 'detail', label: '詳細', count: undefined, Icon: FileText },
              {
                id: 'inspection',
                label: '点検',
                count: visibleInspectionLogCount,
                Icon: ClipboardCheck,
              },
              { id: 'maintenance', label: '整備', count: visibleAdhocCount, Icon: Wrench },
            ] as const
          ).map(({ id, label, count, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(id)}
                className={`h-9 sm:h-8 px-2 sm:px-4 rounded-md text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] font-semibold shadow-xs'
                    : 'text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
                {count !== undefined && (
                  <span className="font-mono text-[11px] tabular-nums opacity-75">{count}</span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain lg:overscroll-auto p-3 sm:p-4 space-y-3">
        {/* TAB 1: 詳細 */}
        {activeTab === 'detail' && (
          <div className="space-y-3">
            <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
              <div className="px-3.5 py-2.5 bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                  基本情報
                </h3>
                <button
                  type="button"
                  onClick={onEdit}
                  aria-label="編集"
                  title="編集"
                  className="p-1 -mr-1 rounded-md text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] inline-flex items-center justify-center transition-colors"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
              </div>

              {(target.kind === 'facilities' || target.kind === 'other') && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px bg-[#ECECE8] dark:bg-[#262A31]">
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      {target.kind === 'other' ? '名称' : '施設名'}
                    </dt>
                    <dd className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.name}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">区分</dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.category || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">場所</dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.location || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">状態</dt>
                    <dd className={`text-xs font-semibold ${getStatusTextClass(target.item.status)}`}>
                      {target.item.status || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">管理担当</dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
                      <StaffChips
                        staff={staff}
                        names={target.item.manager}
                        variant="manager"
                        size="xs"
                        empty={<span>-</span>}
                      />
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      前回点検 / 次回予定
                    </dt>
                    <dd className="text-xs font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                      <span>
                        {target.item.lastCheckedDate
                          ? formatShortDate(target.item.lastCheckedDate)
                          : '-'}
                      </span>
                      <span className="mx-1.5 text-[#7C818A]">/</span>
                      <span className="text-[#2D5A7B] dark:text-[#70A6CE]">
                        {target.item.nextCheckDate
                          ? formatShortDate(target.item.nextCheckDate)
                          : '-'}
                      </span>
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] sm:col-span-2 xl:col-span-3 space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">備考</dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                      {target.item.remarks || '-'}
                    </dd>
                  </div>
                </dl>
              )}

              {target.kind === 'fixtures' && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px bg-[#ECECE8] dark:bg-[#262A31]">
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">品名</dt>
                    <dd className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.name}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">区分</dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.category || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">数量</dt>
                    <dd className="text-xs font-mono tabular-nums font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.quantity !== undefined
                        ? target.item.quantity.toLocaleString('ja-JP')
                        : '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      設置・保管場所
                    </dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.location || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">状態</dt>
                    <dd
                      className={`text-xs font-semibold ${getStatusTextClass(target.item.condition)}`}
                    >
                      {target.item.condition || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">型番・仕様</dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.spec || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">最終点検日</dt>
                    <dd className="text-xs font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.lastCheckedDate
                        ? formatShortDate(target.item.lastCheckedDate)
                        : '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] sm:col-span-2 xl:col-span-2 space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">備考</dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                      {target.item.remarks || '-'}
                    </dd>
                  </div>
                </dl>
              )}

              {isAsset && (
                <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 divide-y sm:divide-y-0 sm:gap-px bg-[#ECECE8] dark:bg-[#262A31]">
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      {target.kind === 'vessels' ? '呼称 / 船名' : '呼称 / 車両名'}
                    </dt>
                    <dd className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                      {getAssetCallName(target.item)}
                      {target.item.nickname &&
                        target.item.nickname.trim() !== target.item.name.trim() && (
                          <span className="ml-1.5 font-normal text-[#7C818A]">
                            （{target.item.name}）
                          </span>
                        )}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      {target.kind === 'vessels' ? '船舶番号' : 'ナンバー'}
                    </dt>
                    <dd className="text-xs font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.registrationNo || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      {target.kind === 'vessels' ? '船種・型式' : '車種・型式'}
                    </dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.model || '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      {target.kind === 'vessels' ? '現在アワー' : '現在走行距離'}
                    </dt>
                    <dd className="text-xs font-mono tabular-nums font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                      {formatMeter(target.item.meterValue, getMeterUnit(target.item.category))}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      {getInspectionLabel(target.item.category)}
                    </dt>
                    <dd className="text-xs font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] flex items-baseline gap-1.5">
                      <span>
                        {target.item.nextInspectionDate
                          ? formatShortDate(target.item.nextInspectionDate)
                          : '-'}
                      </span>
                      {(() => {
                        const due = getDueStatus(target.item.nextInspectionDate, today);
                        return due ? (
                          <span className={`text-[11px] ${due.textClass}`}>{due.label}</span>
                        ) : null;
                      })()}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">登録日</dt>
                    <dd className="text-xs font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                      {target.item.registeredDate
                        ? formatShortDate(target.item.registeredDate)
                        : '-'}
                    </dd>
                  </div>
                  <div className="p-3 bg-white dark:bg-[#1C1E22] sm:col-span-2 xl:col-span-3 space-y-0.5">
                    <dt className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">メモ・備考</dt>
                    <dd className="text-xs text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                      {target.item.memo || '-'}
                    </dd>
                  </div>
                </dl>
              )}
            </section>

            {/* Unified Multi-Media & Attachments Panel */}
            <ProjectAttachmentsPanel
              title={`${primaryTitle} の添付ファイル・メディア`}
              emptyText="写真・動画・取扱説明書PDF・図面などを複数登録できます（写真はサムネイル設定や編集が可能）"
              attachments={target.item.attachments || []}
              thumbnailMediaId={target.item.thumbnailMediaId}
              thumbnailUrl={target.item.thumbnailUrl}
              onManageAttachments={onEdit}
              onQuickAddFiles={onQuickAddFiles}
              onSetThumbnail={onSetThumbnail}
              onSaveEditedImage={onSaveEditedImage}
            />
          </div>
        )}

        {/* TAB 2: 点検（表示中の対象のみ） */}
        {activeTab === 'inspection' && (
          <div className="space-y-3">
            {/* Scoped Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#7C818A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={inspectionSearch}
                  onChange={(e) => setInspectionSearch(e.target.value)}
                  placeholder={`${primaryTitle}の点検記録を検索...`}
                  className="w-full h-9 pl-8 pr-8 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                />
                {inspectionSearch && (
                  <button
                    type="button"
                    onClick={() => setInspectionSearch('')}
                    aria-label="検索をクリア"
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {onCreateInspectionLog && (
                <button
                  type="button"
                  onClick={() => onCreateInspectionLog(targetId)}
                  className="h-9 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>点検を記録</span>
                </button>
              )}
            </div>

            {/* Target-Only Inspection Logs (Expandable inline inside modal/panel) */}
            <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
              {filteredInspectionLogs.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-2.5">
                  <ClipboardCheck className="w-7 h-7 mx-auto text-[#8E95A0]" />
                  <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                    {inspectionSearch
                      ? '条件に一致する点検記録がありません。'
                      : `${primaryTitle}の点検記録はまだ登録されていません。`}
                  </p>
                  {inspectionSearch ? (
                    <button
                      type="button"
                      onClick={() => setInspectionSearch('')}
                      className="h-8 px-3 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                    >
                      検索をクリア
                    </button>
                  ) : (
                    onCreateInspectionLog && (
                      <button
                        type="button"
                        onClick={() => onCreateInspectionLog(targetId)}
                        className="h-8 px-3.5 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>最初の点検を記録</span>
                      </button>
                    )
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                  {filteredInspectionLogs.map((log, idx) => {
                    const logDetails = getLogDetails(log.id);
                    const photoDetails = logDetails.filter(
                      (d) => Boolean(d.photoMediaId || d.photoUrl)
                    );
                    const firstPhoto = photoDetails[0];
                    const ngCount = logDetails.filter((d) =>
                      ['要整備', '異常あり', '異常', '不良', 'NG'].includes(d.result.trim())
                    ).length;
                    const warnCount = logDetails.filter((d) =>
                      ['要経過観察', '注意', '経過観察'].includes(d.result.trim())
                    ).length;

                    return (
                      <div
                        key={`${log.id}__${idx}`}
                        onClick={() => setSelectedInspectionLogId(log.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedInspectionLogId(log.id);
                          }
                        }}
                        className={`w-full px-3 sm:px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-left hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] transition-colors cursor-pointer ${
                          log.hidden ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <RecordMediaThumb
                            mediaId={firstPhoto?.photoMediaId}
                            url={firstPhoto?.photoUrl}
                            alt={`${log.date ? formatShortDate(log.date) : ''} ${log.setType || '点検'}`}
                            fallback="inspection"
                            badgeCount={photoDetails.length}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                              <span className="font-mono tabular-nums font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                                {log.date ? formatShortDate(log.date) : '-'}
                              </span>
                              <span aria-hidden="true" className="text-[#C5C7CC] dark:text-[#434954]">
                                ·
                              </span>
                              <span className="font-semibold text-[#2D5A7B] dark:text-[#70A6CE]">
                                {log.setType || '点検'}
                              </span>
                              <span aria-hidden="true" className="text-[#C5C7CC] dark:text-[#434954]">
                                ·
                              </span>
                              <span className="text-[11px] font-mono tabular-nums text-[#5A5E66] dark:text-[#A6ACB5]">
                                明細 {logDetails.length}件
                              </span>
                              {ngCount > 0 && (
                                <span className="text-[11px] font-semibold text-[#C43E3E] dark:text-[#E06C6C] font-mono tabular-nums">
                                  要対応 {ngCount}
                                </span>
                              )}
                              {warnCount > 0 && (
                                <span className="text-[11px] font-semibold text-[#9C6615] dark:text-[#D9A14A] font-mono tabular-nums">
                                  経過観察 {warnCount}
                                </span>
                              )}
                            </div>

                            {(log.staffId || log.assignee) && (
                              <div className="flex items-center">
                                <StaffChips
                                  staff={staff}
                                  staffId={log.staffId}
                                  names={log.assignee}
                                  variant="assignee"
                                  size="xs"
                                />
                              </div>
                            )}

                            {log.remarks && (
                              <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] line-clamp-2 leading-snug">
                                {log.remarks}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 pt-0.5">
                          <ChevronRight className="w-4 h-4 text-[#A0A5AE] dark:text-[#666C77]" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Target-Only Inspection Master Items */}
            <section className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1.5">
                  <ClipboardList className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                  <span>
                    {primaryTitle}の点検項目 ({linkedInspectionMasterItems.length})
                  </span>
                </h3>
                {onAddInspectionItem && (
                  <button
                    type="button"
                    onClick={() => onAddInspectionItem(targetId)}
                    className="text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>点検項目を追加</span>
                  </button>
                )}
              </div>

              {linkedInspectionMasterItems.length === 0 ? (
                <div className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] px-4 py-4 text-center text-xs text-[#7C818A]">
                  この対象に紐づく点検項目マスタはまだありません。
                </div>
              ) : (
                <div className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                  {linkedInspectionMasterItems.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => onEditInspectionItem?.(it)}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                          {it.title}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                          {it.timing && <span>{it.timing}</span>}
                          {it.timing && it.category && <span aria-hidden="true">·</span>}
                          {it.category && <span>{it.category}</span>}
                          {(it.checkPoint || it.content) && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="truncate">{it.checkPoint || it.content}</span>
                            </>
                          )}
                        </div>
                      </div>
                      <Edit3 className="w-3.5 h-3.5 text-[#7C818A] shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 3: 整備（表示中の対象のみ） */}
        {activeTab === 'maintenance' && (
          <div className="space-y-3">
            {/* Scoped Toolbar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-3.5 h-3.5 text-[#7C818A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={adhocSearch}
                    onChange={(e) => setAdhocSearch(e.target.value)}
                    placeholder={`${primaryTitle}の整備を検索...`}
                    className="w-full h-9 pl-8 pr-8 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                  />
                  {adhocSearch && (
                    <button
                      type="button"
                      onClick={() => setAdhocSearch('')}
                      aria-label="検索をクリア"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <select
                  value={adhocStatusFilter}
                  onChange={(e) => setAdhocStatusFilter(e.target.value)}
                  aria-label="現在状況で絞り込み"
                  className="w-full min-w-0 max-w-full sm:w-auto h-9 px-2.5 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                >
                  <option value="ALL">すべての状況</option>
                  {adhocStatusOptions.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              {onCreateAdhoc && (
                <button
                  type="button"
                  onClick={() => onCreateAdhoc(targetId)}
                  className="h-9 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>整備を登録</span>
                </button>
              )}
            </div>

            {/* Target-Only Maintenance Records (Expandable inline inside modal/panel) */}
            <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
              {filteredAdhoc.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-2.5">
                  <Wrench className="w-7 h-7 mx-auto text-[#8E95A0]" />
                  <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                    {adhocSearch || adhocStatusFilter !== 'ALL'
                      ? '条件に一致する整備がありません。'
                      : `${primaryTitle}の整備はまだ登録されていません。`}
                  </p>
                  {adhocSearch || adhocStatusFilter !== 'ALL' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAdhocSearch('');
                        setAdhocStatusFilter('ALL');
                      }}
                      className="h-8 px-3 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                    >
                      絞り込みを解除
                    </button>
                  ) : (
                    onCreateAdhoc && (
                      <button
                        type="button"
                        onClick={() => onCreateAdhoc(targetId)}
                        className="h-8 px-3.5 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>最初の整備を登録</span>
                      </button>
                    )
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                  {filteredAdhoc.map((item) => {
                    const itemDetails = getAdhocDetails(item.id);
                    const thumbSource = resolveAdhocThumbnailSource(item, itemDetails);
                    const mediaDetailsCount = itemDetails.filter((d) =>
                      Boolean(d.mediaId || d.mediaUrl)
                    ).length;
                    const scheduleLabel =
                      item.maintenanceStartDate && item.maintenanceEndDate
                        ? item.maintenanceStartDate === item.maintenanceEndDate
                          ? formatShortDate(item.maintenanceStartDate)
                          : `${formatShortDate(item.maintenanceStartDate)}〜${formatShortDate(item.maintenanceEndDate)}`
                        : item.maintenanceStartDate
                          ? formatShortDate(item.maintenanceStartDate)
                          : item.maintenanceSchedule || '';

                    return (
                      <div
                        key={item.id}
                        onClick={() => setSelectedAdhocId(item.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedAdhocId(item.id);
                          }
                        }}
                        className={`w-full px-3 sm:px-3.5 py-2.5 flex items-start justify-between gap-2.5 text-left hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] transition-colors cursor-pointer ${
                          item.hidden ? 'opacity-60' : ''
                        }`}
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <RecordMediaThumb
                            mediaId={thumbSource.mediaId}
                            url={thumbSource.url}
                            mimeType={thumbSource.mimeType}
                            name={thumbSource.name}
                            alt={item.location || primaryTitle}
                            fallback="maintenance"
                            badgeCount={mediaDetailsCount}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                              <span className={getAdhocStatusColor(item.status)}>
                                {item.status || '未設定'}
                              </span>
                              <span aria-hidden="true" className="text-[#C5C7CC] dark:text-[#434954]">
                                ·
                              </span>
                              <span className="font-mono tabular-nums text-[#5A5E66] dark:text-[#A6ACB5]">
                                発見 {item.foundDate ? formatShortDate(item.foundDate) : '-'}
                              </span>
                              {scheduleLabel && (
                                <>
                                  <span
                                    aria-hidden="true"
                                    className="text-[#C5C7CC] dark:text-[#434954]"
                                  >
                                    ·
                                  </span>
                                  <span className="font-mono tabular-nums text-[#2D5A7B] dark:text-[#70A6CE]">
                                    予定 {scheduleLabel}
                                  </span>
                                </>
                              )}
                              {itemDetails.length > 0 && (
                                <>
                                  <span
                                    aria-hidden="true"
                                    className="text-[#C5C7CC] dark:text-[#434954]"
                                  >
                                    ·
                                  </span>
                                  <span className="inline-flex items-center gap-0.5 text-[#5A5E66] dark:text-[#A6ACB5] font-mono tabular-nums">
                                    <ImageIcon className="w-3 h-3" />
                                    <span>{itemDetails.length}</span>
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] break-words">
                              {item.location || item.condition || '（整備箇所未入力）'}
                            </div>

                            {(item.workContent || item.condition) && (
                              <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] line-clamp-2 leading-snug break-words">
                                {item.workContent || item.condition}
                              </p>
                            )}

                            {(item.assignee ||
                              item.assigneeStaffId ||
                              item.reviewer ||
                              item.reviewerStaffId) && (
                              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                                {(item.assignee || item.assigneeStaffId) && (
                                  <StaffChips
                                    staff={staff}
                                    staffId={item.assigneeStaffId}
                                    names={item.assignee}
                                    variant="assignee"
                                    size="xs"
                                  />
                                )}
                                {(item.reviewer || item.reviewerStaffId) && (
                                  <StaffChips
                                    staff={staff}
                                    staffId={item.reviewerStaffId}
                                    names={item.reviewer}
                                    variant="reviewer"
                                    size="xs"
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0 pt-0.5">
                          <ChevronRight className="w-4 h-4 text-[#A0A5AE] dark:text-[#666C77]" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );

  const detailModals = (
    <>
      {/* Inspection Detail Modal */}
      {activeInspectionLogModal && (() => {
        const log = activeInspectionLogModal;
        const logDetails = getLogDetails(log.id);
        const ngCount = logDetails.filter((d) =>
          ['要整備', '異常あり', '異常', '不良', 'NG'].includes(d.result.trim())
        ).length;
        const warnCount = logDetails.filter((d) =>
          ['要経過観察', '注意', '経過観察'].includes(d.result.trim())
        ).length;

        return (
          <div
            {...inspectionModalSwipe}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`${primaryTitle}の点検詳細`}
          >
            <div
              className="fixed inset-0"
              onClick={() => setSelectedInspectionLogId(null)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-full max-w-2xl max-h-[86dvh] rounded-2xl bg-[#F4F4F2] dark:bg-[#141517] border border-[#E0E0DB] dark:border-[#2D3138] shadow-2xl flex flex-col overflow-hidden">
              <div className="shrink-0 px-4 py-3 bg-white dark:bg-[#1C1E22] border-b border-[#E0E0DB] dark:border-[#2D3138] flex items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
                    <span className="font-mono tabular-nums font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                      {log.date ? formatShortDate(log.date) : '-'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-[#2D5A7B] dark:text-[#70A6CE]">
                      {log.setType || '点検'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{primaryTitle}</span>
                    {activeInspectionIndex >= 0 && filteredInspectionLogs.length > 1 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                          {activeInspectionIndex + 1}/{filteredInspectionLogs.length}
                        </span>
                      </>
                    )}
                    {log.hidden && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#9C6615] dark:text-[#D9A14A]">
                          非表示
                        </span>
                      </>
                    )}
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-[#1C1E21] dark:text-[#ECEEF0] leading-snug">
                    点検詳細
                  </h3>
                  {(log.staffId || log.assignee) && (
                    <div className="pt-0.5">
                      <StaffChips
                        staff={staff}
                        staffId={log.staffId}
                        names={log.assignee}
                        variant="assignee"
                        size="xs"
                        rolePrefix="担当"
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedInspectionLogId(null);
                      onOpenInspectionLog(log);
                    }}
                    className="h-8 px-2.5 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                    <span>編集</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedInspectionLogId(null)}
                    aria-label="閉じる"
                    className="min-h-[36px] min-w-[36px] -mr-1 rounded-lg flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] hover:text-[#1C1E21] dark:hover:text-white transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-3">
                {log.remarks && (
                  <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] p-3 space-y-1">
                    <div className="text-[11px] font-medium text-[#7C818A] dark:text-[#8E95A0]">
                      備考
                    </div>
                    <p className="text-xs text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                      {log.remarks}
                    </p>
                  </section>
                )}

                <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
                  <div className="px-3.5 py-2.5 bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1.5">
                        <ClipboardCheck className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                        <span>点検明細 ({logDetails.length}件)</span>
                      </span>
                      <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums">
                        {ngCount > 0 && (
                          <span className="font-semibold text-[#C43E3E] dark:text-[#E06C6C]">
                            要対応 {ngCount}
                          </span>
                        )}
                        {warnCount > 0 && (
                          <span className="font-semibold text-[#9C6615] dark:text-[#D9A14A]">
                            経過観察 {warnCount}
                          </span>
                        )}
                      </div>
                    </div>
                    {onSaveInspectionDetail && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingInspectionDetail(null);
                          setIsInspectionDetailModalOpen(true);
                        }}
                        className="h-7 px-2.5 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>明細・メディア追加</span>
                      </button>
                    )}
                  </div>

                  {logDetails.length === 0 ? (
                    <div className="py-7 px-4 text-center space-y-2.5">
                      <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                        点検明細はまだ登録されていません。
                      </p>
                      {onSaveInspectionDetail && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingInspectionDetail(null);
                            setIsInspectionDetailModalOpen(true);
                          }}
                          className="h-8 px-3 rounded-lg border border-dashed border-[#2D5A7B]/60 dark:border-[#5B96C2]/60 text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EDF3F7] dark:hover:bg-[#1E2B36] inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>点検明細・写真を登録する</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                      {logDetails.map((det) => {
                        const isUploadingThisRow = quickInspectionUploadingId === det.id;
                        return (
                          <div
                            key={det.id}
                            className="p-3 sm:px-3.5 flex items-start gap-3 text-xs"
                          >
                            {(det.photoMediaId || det.photoUrl) && (
                              <RecordMediaThumb
                                mediaId={det.photoMediaId}
                                url={det.photoUrl}
                                alt={det.title || '点検写真'}
                                fallback="inspection"
                                size="md"
                                onOpen={(url, isVideo) =>
                                  setLightbox({
                                    url,
                                    isVideo,
                                    caption: `${log.date ? formatShortDate(log.date) : ''} · ${
                                      det.title || '点検写真'
                                    }`,
                                  })
                                }
                              />
                            )}
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-semibold text-[#1C1E21] dark:text-[#ECEEF0] break-words leading-snug">
                                  {det.title || '（項目名なし）'}
                                </span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span
                                    className={`text-[11px] whitespace-nowrap ${getInspectionResultColor(det.result)}`}
                                  >
                                    {det.result || '-'}
                                  </span>
                                  {onSaveInspectionDetail && (
                                    <>
                                      <CameraCaptureButton
                                        onCapture={(file) => saveQuickInspectionMediaFile(det, file)}
                                        disabled={isUploadingThisRow}
                                        iconOnly
                                        label="写真を撮影"
                                        title="写真を撮影して登録"
                                        ariaLabel="写真を撮影して登録"
                                        fileNamePrefix="inspection_photo"
                                        className="w-7 h-7 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#24272C] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] text-[#2D5A7B] dark:text-[#70A6CE] flex items-center justify-center transition-colors disabled:opacity-50"
                                      />
                                      <button
                                        type="button"
                                        disabled={isUploadingThisRow}
                                        onClick={() => {
                                          quickInspectionTargetDetailRef.current = det;
                                          quickInspectionFileInputRef.current?.click();
                                        }}
                                        title={
                                          det.photoMediaId || det.photoUrl
                                            ? 'ファイルを選択してメディアを変更'
                                            : 'ファイルを選択してメディアを登録'
                                        }
                                        aria-label={
                                          det.photoMediaId || det.photoUrl
                                            ? 'ファイルを選択してメディアを変更'
                                            : 'ファイルを選択してメディアを登録'
                                        }
                                        className="w-7 h-7 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#24272C] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] text-[#5A5E66] dark:text-[#A6ACB5] flex items-center justify-center transition-colors disabled:opacity-50"
                                      >
                                        <Upload className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingInspectionDetail(det);
                                          setIsInspectionDetailModalOpen(true);
                                        }}
                                        title="点検明細を編集"
                                        aria-label="点検明細を編集"
                                        className="w-7 h-7 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#24272C] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] text-[#5A5E66] dark:text-[#A6ACB5] flex items-center justify-center transition-colors"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>

                              {(det.condition || det.work || det.plannedMaintenanceDate) && (
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
                                  {det.condition && <span>状態: {det.condition}</span>}
                                  {det.work && <span>作業: {det.work}</span>}
                                  {det.plannedMaintenanceDate && (
                                    <span className="font-mono tabular-nums text-[#2D5A7B] dark:text-[#70A6CE]">
                                      整備予定: {formatShortDate(det.plannedMaintenanceDate)}
                                    </span>
                                  )}
                                </div>
                              )}

                              {det.remarks && (
                                <p className="text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap leading-relaxed">
                                  {det.remarks}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Maintenance Detail Modal */}
      {activeAdhocModal && (() => {
        const item = activeAdhocModal;
        const itemDetails = getAdhocDetails(item.id);
        const thumbSource = resolveAdhocThumbnailSource(item, itemDetails);
        const hasThumb = Boolean(thumbSource.mediaId || thumbSource.url);
        const scheduleText =
          item.maintenanceStartDate && item.maintenanceEndDate
            ? item.maintenanceStartDate === item.maintenanceEndDate
              ? formatShortDate(item.maintenanceStartDate)
              : `${formatShortDate(item.maintenanceStartDate)}〜${formatShortDate(item.maintenanceEndDate)}`
            : item.maintenanceStartDate
              ? formatShortDate(item.maintenanceStartDate)
              : item.maintenanceSchedule || '';

        return (
          <div
            {...adhocModalSwipe}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`${primaryTitle}の整備詳細`}
          >
            <div
              className="fixed inset-0"
              onClick={() => setSelectedAdhocId(null)}
              aria-hidden="true"
            />
            <div className="relative z-10 w-full max-w-3xl max-h-[88dvh] rounded-2xl bg-[#F4F4F2] dark:bg-[#141517] border border-[#E0E0DB] dark:border-[#2D3138] shadow-2xl flex flex-col overflow-hidden">
              <div className="shrink-0 px-4 py-3 bg-white dark:bg-[#1C1E22] border-b border-[#E0E0DB] dark:border-[#2D3138] flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  {hasThumb && (
                    <RecordMediaThumb
                      mediaId={thumbSource.mediaId}
                      url={thumbSource.url}
                      mimeType={thumbSource.mimeType}
                      name={thumbSource.name}
                      alt={item.location || primaryTitle}
                      fallback="maintenance"
                      size="md"
                      onOpen={(url, isVideo) =>
                        setLightbox({
                          url,
                          isVideo,
                          caption: `${primaryTitle} · ${item.location || 'サムネイル'}`,
                        })
                      }
                    />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
                      <span className="font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                        {primaryTitle}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className={getAdhocStatusColor(item.status)}>
                        {item.status || '状況未設定'}
                      </span>
                      {activeAdhocIndex >= 0 && filteredAdhoc.length > 1 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                            {activeAdhocIndex + 1}/{filteredAdhoc.length}
                          </span>
                        </>
                      )}
                      {item.hidden && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#9C6615] dark:text-[#D9A14A]">
                            非表示
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-[#1C1E21] dark:text-[#ECEEF0] leading-snug break-words">
                      {item.location || '（整備箇所未設定）'}
                    </h3>
                    {item.oneWord && (
                      <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] break-words">
                        一言: {item.oneWord}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAdhocId(null);
                      onOpenAdhoc(item);
                    }}
                    className="h-8 px-2.5 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                    <span>編集</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedAdhocId(null)}
                    aria-label="閉じる"
                    className="min-h-[36px] min-w-[36px] -mr-1 rounded-lg flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] hover:text-[#1C1E21] dark:hover:text-white transition-colors"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-4 space-y-3.5">
                {/* Structured Maintenance Fields */}
                <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] divide-y divide-[#ECECE8] dark:divide-[#262A31] text-xs">
                  {/* Block 1: 発見・異状報告 */}
                  <div className="p-3.5 space-y-2.5">
                    <div className="text-[11px] font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                      発見・異状報告
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">発見日</div>
                        <div className="mt-0.5 font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                          {item.foundDate ? formatShortDate(item.foundDate) : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">発見者</div>
                        <div className="mt-0.5">
                          <StaffChips
                            staff={staff}
                            staffId={item.discovererStaffId}
                            names={item.discoverer}
                            variant="discoverer"
                            size="xs"
                            empty={<span className="text-[#A0A5AE]">—</span>}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                          異状メール
                        </div>
                        <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                          {item.abnormalityEmail || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                          現在状況
                        </div>
                        <div className={`mt-0.5 ${getAdhocStatusColor(item.status)}`}>
                          {item.status || '—'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">状態</div>
                        <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                          {item.condition || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">所見</div>
                        <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                          {item.findings || '—'}
                        </div>
                      </div>
                    </div>

                    {item.abnormalityReport && (
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                          異状報告
                        </div>
                        <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                          {item.abnormalityReport}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Block 2: 整備日程・実施内容 */}
                  <div className="p-3.5 space-y-2.5">
                    <div className="text-[11px] font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                      整備日程・実施内容
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          <span>整備日程</span>
                        </div>
                        <div className="mt-0.5 font-mono tabular-nums text-[#2D5A7B] dark:text-[#70A6CE]">
                          {scheduleText || '—'}
                          {item.plannedWorkDays !== undefined && (
                            <span className="ml-1 text-[#5A5E66] dark:text-[#A6ACB5]">
                              ({item.plannedWorkDays}日)
                            </span>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          <span>整備場所</span>
                        </div>
                        <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                          {item.maintenancePlace || '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>完了日</span>
                        </div>
                        <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#2B6B4B] dark:text-[#5FB085]">
                          {item.completedDate ? formatShortDate(item.completedDate) : '—'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">担当</div>
                        <div className="mt-0.5">
                          <StaffChips
                            staff={staff}
                            staffId={item.assigneeStaffId}
                            names={item.assignee}
                            variant="assignee"
                            size="xs"
                            empty={<span className="text-[#A0A5AE]">—</span>}
                          />
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">確認者</div>
                        <div className="mt-0.5">
                          <StaffChips
                            staff={staff}
                            staffId={item.reviewerStaffId}
                            names={item.reviewer}
                            variant="reviewer"
                            size="xs"
                            empty={<span className="text-[#A0A5AE]">—</span>}
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">整備内容</div>
                      <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                        {item.workContent || '—'}
                      </div>
                    </div>
                  </div>

                  {/* Block 3: 整備報告・備考 */}
                  {(item.maintenanceEmail ||
                    item.maintenanceReport ||
                    item.remarks ||
                    item.oneWord) && (
                    <div className="p-3.5 space-y-2.5">
                      <div className="text-[11px] font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                        整備報告・備考
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                            整備メール
                          </div>
                          <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                            {item.maintenanceEmail || '—'}
                          </div>
                        </div>
                        <div className="sm:col-span-2">
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                            整備報告
                          </div>
                          <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap">
                            {item.maintenanceReport || '—'}
                          </div>
                        </div>
                      </div>
                      {item.remarks && (
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">備考</div>
                          <div className="mt-0.5 text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap leading-relaxed">
                            {item.remarks}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Child Sheet Section: 整備工程（ガントチャート） */}
                <MaintenanceGanttSection
                  parentItem={item}
                  processes={adhocMaintenanceProcesses}
                  staff={staff}
                  canViewHidden={canViewHidden}
                  onSaveProcess={onSaveAdhocProcess}
                  onDeleteProcess={onDeleteAdhocProcess}
                  onModalOpenChange={setIsAdhocProcessModalOpen}
                />

                {/* Maintenance Details / Photos Gallery */}
                <section
                  {...adhocMediaDrop.dropZoneProps}
                  className={`space-y-2 rounded-xl transition-colors ${
                    adhocMediaDrop.isDragging
                      ? 'p-2.5 -m-2.5 bg-[#EDF3F7]/85 dark:bg-[#1E2B36]/85 ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                      : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <h4 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1.5">
                        <Paperclip className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                        <span>整備詳細・写真 ({itemDetails.length}件)</span>
                      </h4>
                      {(item.beforePhotoMediaId || item.beforePhotoUrl) && (
                        <span className="text-[10px] text-[#7C818A] inline-flex items-center gap-1">
                          <Star className="w-3 h-3 text-[#2D5A7B] dark:text-[#70A6CE]" />
                          <span>サムネ済</span>
                        </span>
                      )}
                    </div>

                    {(onBulkAddAdhocDetails || onSaveAdhocDetail) && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onBulkAddAdhocDetails && (
                          <>
                            <CameraCaptureButton
                              onCapture={(file) => handleAdhocBulkMediaFiles([file])}
                              disabled={adhocBulkUploading}
                              label={adhocBulkUploading ? '追加中...' : '写真を撮影'}
                              fileNamePrefix="maintenance_photo"
                              className="h-7 px-2.5 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50 transition-colors"
                            />
                            <button
                              type="button"
                              disabled={adhocBulkUploading}
                              onClick={() => adhocBulkFileInputRef.current?.click()}
                              className="h-7 px-2.5 rounded-md bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-[#1C1E21] dark:text-[#ECEEF0] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap disabled:opacity-50 transition-colors"
                            >
                              <Upload className="w-3.5 h-3.5" />
                              <span>{adhocBulkUploading ? '追加中...' : 'メディア追加'}</span>
                            </button>
                          </>
                        )}
                        {onSaveAdhocDetail && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAdhocDetail(null);
                              setIsAdhocDetailModalOpen(true);
                            }}
                            className="h-7 px-2.5 rounded-md border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-[11px] font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                            <span>詳細追加</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {adhocMediaDrop.isDragging && (
                    <div className="py-1.5 px-3 rounded-md bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 text-[11px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] text-center">
                      ここにドロップして写真・動画・PDFを追加
                    </div>
                  )}

                  {itemDetails.length === 0 ? (
                    onBulkAddAdhocDetails ? (
                      <button
                        type="button"
                        disabled={adhocBulkUploading}
                        onClick={() => adhocBulkFileInputRef.current?.click()}
                        className="w-full rounded-xl bg-white dark:bg-[#1C1E22] border border-dashed border-[#D4D4CE] dark:border-[#363B44] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] py-6 px-4 text-center text-xs text-[#7C818A] dark:text-[#8E95A0] hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] flex flex-col items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                      >
                        <Camera className="w-5 h-5" />
                        <span>
                          {adhocBulkUploading
                            ? 'メディアを保存中...'
                            : 'クリックまたはドラッグ＆ドロップで写真・動画・PDFを追加'}
                        </span>
                      </button>
                    ) : (
                      <div className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] py-6 px-4 text-center text-xs text-[#7C818A] dark:text-[#8E95A0]">
                        整備詳細・写真はまだ登録されていません。
                      </div>
                    )
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {itemDetails.map((det) => {
                        const isThumb = Boolean(
                          (item.beforePhotoMediaId &&
                            det.mediaId &&
                            item.beforePhotoMediaId === det.mediaId) ||
                            (item.beforePhotoUrl &&
                              det.mediaUrl &&
                              item.beforePhotoUrl === det.mediaUrl)
                        );
                        return (
                          <AdhocDetailMediaTile
                            key={det.id}
                            detail={det}
                            isCurrentThumb={isThumb}
                            onPreview={(url, isVideo, caption) =>
                              setLightbox({ url, isVideo, caption })
                            }
                            onSetThumbnail={
                              onSaveAdhocItem
                                ? (targetDet) =>
                                    onSaveAdhocItem(
                                      {
                                        ...item,
                                        beforePhotoMediaId: targetDet.mediaId,
                                        beforePhotoUrl: targetDet.mediaUrl || undefined,
                                        updatedAt: new Date().toISOString(),
                                      },
                                      false
                                    )
                                : undefined
                            }
                            onEdit={
                              onSaveAdhocDetail
                                ? (targetDet) => {
                                    setEditingAdhocDetail(targetDet);
                                    setIsAdhocDetailModalOpen(true);
                                  }
                                : undefined
                            }
                          />
                        );
                      })}
                    </div>
                  )}
                </section>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Hidden file inputs for quick media registration in Inspection & Maintenance Detail Modals */}
      <input
        ref={adhocBulkFileInputRef}
        type="file"
        accept="image/*,video/*,application/pdf"
        multiple
        onChange={handleAdhocBulkFileInputChange}
        className="hidden"
      />
      <input
        ref={quickInspectionFileInputRef}
        type="file"
        accept="image/*,video/*,application/pdf"
        onChange={handleQuickInspectionMediaChange}
        className="hidden"
      />

      {/* Inspection Log Detail Add/Edit Modal */}
      {activeInspectionLogModal && onSaveInspectionDetail && (
        <InspectionLogDetailModal
          isOpen={isInspectionDetailModalOpen}
          parentLog={activeInspectionLogModal}
          detail={editingInspectionDetail}
          inspections={inspections}
          canManageHidden={canViewHidden}
          onClose={() => {
            setIsInspectionDetailModalOpen(false);
            setEditingInspectionDetail(null);
          }}
          onSave={(saved, isNew) => {
            onSaveInspectionDetail(saved, isNew);
            setIsInspectionDetailModalOpen(false);
            setEditingInspectionDetail(null);
          }}
          onDelete={(detailId) => {
            onDeleteInspectionDetail?.(detailId);
            setIsInspectionDetailModalOpen(false);
            setEditingInspectionDetail(null);
          }}
          onPreviewPhoto={(src, title) =>
            setLightbox({
              url: src,
              isVideo: isVideoMedia(undefined, src, title),
              caption: title,
            })
          }
        />
      )}

      {/* Adhoc Maintenance Detail Add/Edit Modal */}
      {activeAdhocModal && onSaveAdhocDetail && (
        <AdhocDetailModal
          isOpen={isAdhocDetailModalOpen}
          detail={editingAdhocDetail}
          parentId={activeAdhocModal.id}
          nextDisplayOrder={nextAdhocDetailOrder}
          canManageHidden={canViewHidden}
          onClose={() => {
            setIsAdhocDetailModalOpen(false);
            setEditingAdhocDetail(null);
          }}
          onSave={(saved, isNew) => {
            onSaveAdhocDetail(saved, isNew);
            setIsAdhocDetailModalOpen(false);
            setEditingAdhocDetail(null);
          }}
          onDelete={
            onDeleteAdhocDetail
              ? (detailId) => {
                  onDeleteAdhocDetail(detailId);
                  setIsAdhocDetailModalOpen(false);
                  setEditingAdhocDetail(null);
                }
              : undefined
          }
        />
      )}

      {/* Full-Screen Media Lightbox */}
      {lightbox && (
        <div
          {...lightboxSwipe}
          className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-3 sm:p-6"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label="メディア拡大表示"
        >
          <div
            className="relative max-w-4xl w-full max-h-[88dvh] bg-[#181A1E] rounded-xl overflow-hidden border border-[#2D3138] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-[#2D3138] shrink-0">
              <span className="text-xs font-medium text-white truncate">{lightbox.caption}</span>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                className="h-7 px-2.5 rounded-md bg-[#24272C] hover:bg-[#323740] text-xs font-medium text-[#ECEEF0] shrink-0"
              >
                閉じる
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-auto p-3 flex items-center justify-center bg-black/40">
              {lightbox.isVideo ? (
                <video
                  src={lightbox.url}
                  controls
                  autoPlay
                  playsInline
                  className="max-w-full max-h-[78vh] rounded-lg"
                />
              ) : (
                <img
                  src={lightbox.url}
                  alt={lightbox.caption}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[78vh] object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (mode === 'modal') {
    return (
      <>
        <div
          {...targetModalSwipe}
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${primaryTitle}の詳細`}
        >
          <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
          {content}
        </div>
        {detailModals}
      </>
    );
  }

  return (
    <>
      {content}
      {detailModals}
    </>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Camera,
  Check,
  Clock,
  Crop,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Film,
  GripVertical,
  Image as ImageIcon,
  Mail,
  MapPin,
  Paperclip,
  Plus,
  Search,
  Star,
  Upload,
  Wrench,
  X,
} from 'lucide-react';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import { useLongPressReorder } from '../hooks/useLongPressReorder';
import { deleteMediaBlob, saveMediaBlob } from '../services/storage';
import { CameraCaptureButton } from './CameraCaptureButton';
import {
  ADHOC_DETAIL_TIMING_SUGGESTIONS,
  ADHOC_STATUS_SUGGESTIONS,
  AdhocMaintenance,
  AdhocMaintenanceDetail,
  AdhocMaintenanceProcess,
  getStaffFullName,
  StaffMember,
} from '../types';
import { idsEqual } from '../utils/idLookup';
import {
  parseMultiStaffSelection,
  resolveDefaultReviewer,
  resolveMultiStaffLabel,
  serializeMultiStaff,
} from '../utils/staffList';
import {
  diffDays,
  formatShortDate,
  getTodayIso,
  useResolvedMediaUrl,
} from '../utils/statusStyles';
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
import { DateRangeSlider } from './DateRangeSlider';
import { ImageEditorModal } from './ImageEditorModal';
import { MaintenanceGanttSection } from './MaintenanceGanttSection';
import { MobileDetailModal } from './MobileDetailModal';
import { ModalActionFooter, ModalActionHeader } from './ModalActionHeader';
import { MultiStaffSelector } from './MultiStaffSelector';
import { ReviewerSelector } from './ReviewerSelector';
import { StaffChips } from './StaffChips';
import { TargetAvatar } from './TargetAvatar';

interface AdhocMaintenanceViewProps {
  items: AdhocMaintenance[];
  details: AdhocMaintenanceDetail[];
  processes?: AdhocMaintenanceProcess[];
  targets: SelectableTarget[];
  defaultTargetCategory?: TargetCategory;
  staff: StaffMember[];
  canViewHidden?: boolean;
  focusItemId?: string | null;
  focusNonce?: number;
  createNonce?: number;
  createTargetId?: string | null;
  onSaveItem: (item: AdhocMaintenance, isNew: boolean) => void;
  onDeleteItem: (itemId: string) => void;
  onReorderItems?: (fromId: string, toId: string) => void;
  onSaveDetail: (detail: AdhocMaintenanceDetail, isNew: boolean) => void;
  onBulkAddDetails: (newDetails: AdhocMaintenanceDetail[]) => void;
  onReorderDetails?: (parentId: string, fromId: string, toId: string) => void;
  onSaveEditedDetailImage?: (
    detail: AdhocMaintenanceDetail,
    blob: Blob,
    nextName: string
  ) => Promise<void> | void;
  onDeleteDetail: (detailId: string) => void;
  onSaveProcess?: (process: AdhocMaintenanceProcess, isNew: boolean) => void;
  onDeleteProcess?: (processId: string) => void;
}

function getStatusColorClass(status: string): string {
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

function isDetailImageCandidate(det: AdhocMaintenanceDetail): boolean {
  if (!det.mediaId && !det.mediaUrl) return false;
  if (isVideoMedia(det.mediaMimeType, det.mediaUrl, det.mediaName)) return false;
  if (isImageMedia(det.mediaMimeType, det.mediaUrl, det.mediaName)) return true;
  return Boolean(det.mediaId && !det.mediaMimeType);
}

function isDetailMatchingThumbnail(
  thumbMediaId: string | undefined,
  thumbUrl: string | undefined,
  det: AdhocMaintenanceDetail
): boolean {
  if (thumbMediaId && det.mediaId && thumbMediaId === det.mediaId) return true;
  const cleanThumb = (thumbUrl || '').trim();
  const cleanDet = (det.mediaUrl || '').trim();
  if (cleanThumb && cleanDet && cleanThumb === cleanDet) return true;
  return false;
}

function suggestNextAdhocId(items: AdhocMaintenance[]): string {
  let maxNum = 0;
  let padLen = 3;
  let prefix = 'ADH-';
  for (const item of items) {
    const m = (item.id || '').trim().match(/^(.*?)(\d+)$/);
    if (!m) continue;
    const n = Number(m[2]);
    if (Number.isFinite(n) && n >= maxNum) {
      maxNum = n;
      padLen = Math.max(3, m[2].length);
      if (m[1]) prefix = m[1];
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(padLen, '0')}`;
}

function isEmailChecked(val?: string): boolean {
  const raw = (val || '').trim();
  if (!raw) return false;
  const lower = raw.toLowerCase();
  if (
    lower === '未送信' ||
    lower === '未' ||
    lower === '不要' ||
    lower === 'false' ||
    lower === '0' ||
    lower === 'なし' ||
    lower === '無' ||
    lower === '×' ||
    lower === '-' ||
    lower === '—'
  ) {
    return false;
  }
  return true;
}

function getEmailExtraNote(val?: string): string {
  const raw = (val || '').trim();
  if (!raw) return '';
  const lower = raw.toLowerCase();
  if (
    [
      '送信済',
      '送信済み',
      '済',
      '未送信',
      '未',
      '不要',
      'true',
      'false',
      '1',
      '0',
      '✓',
      '☑',
    ].includes(lower)
  ) {
    return '';
  }
  return raw;
}

function parseLegacyScheduleDates(schedule?: string): { startDate?: string; endDate?: string } {
  const raw = (schedule || '').trim();
  if (!raw) return {};
  const matches: string[] = [];
  const fullRe = /\b(\d{4})[-/](\d{1,2})[-/](\d{1,2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = fullRe.exec(raw)) !== null) {
    matches.push(`${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
  }
  if (matches.length === 0) {
    const shortRe = /\b(\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/g;
    while ((m = shortRe.exec(raw)) !== null) {
      matches.push(`20${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`);
    }
  }
  if (matches.length === 0) return {};
  const startDate = matches[0];
  const endDate = matches[1] && matches[1] >= startDate ? matches[1] : startDate;
  return { startDate, endDate };
}

function formatScheduleSummary(
  startDate?: string,
  endDate?: string,
  plannedWorkDays?: number
): string {
  if (!startDate && !endDate) {
    return plannedWorkDays !== undefined ? `予定 ${plannedWorkDays}日` : '';
  }
  const s = startDate ? formatShortDate(startDate) : '';
  const e = endDate ? formatShortDate(endDate) : '';
  const rangePart = s && e && s !== e ? `${s}〜${e}` : s || e;
  return plannedWorkDays !== undefined ? `${rangePart} (${plannedWorkDays}日)` : rangePart;
}

const MediaThumbnail: React.FC<{
  mediaId?: string;
  url?: string;
  mimeType?: string;
  name?: string;
  alt: string;
  size?: 'sm' | 'md' | 'lg';
  onOpen?: (resolvedUrl: string, isVideo: boolean) => void;
}> = ({ mediaId, url, mimeType, name, alt, size = 'sm', onOpen }) => {
  const resolved = useResolvedMediaUrl(mediaId, url);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const sizeClass =
    size === 'lg'
      ? 'w-28 h-20 sm:w-36 sm:h-24 rounded-lg'
      : size === 'md'
        ? 'w-20 h-16 rounded-lg'
        : 'w-11 h-11 rounded-md';

  if (!resolved) {
    return (
      <div
        className={`${sizeClass} shrink-0 bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-center text-[#7C818A]`}
      >
        <ImageIcon className={size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'} />
      </div>
    );
  }

  const video = isVideoMedia(mimeType, resolved, name || url);
  const img = !video && isImageMedia(mimeType, resolved, name || url);

  if (video) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onOpen?.(resolved, true);
        }}
        className={`${sizeClass} shrink-0 relative overflow-hidden bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] flex flex-col items-center justify-center text-white hover:opacity-90 transition-opacity`}
        title="動画を再生"
      >
        <Film className="w-5 h-5" />
        <span className="mt-0.5 text-[10px]">動画</span>
      </button>
    );
  }

  if (img && !failed) {
    const content = (
      <img
        src={resolved}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    );
    if (onOpen) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(resolved, false);
          }}
          className={`${sizeClass} shrink-0 overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] hover:opacity-90 transition-opacity`}
          title="画像を拡大表示"
        >
          {content}
        </button>
      );
    }
    return (
      <div
        className={`${sizeClass} shrink-0 overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138]`}
      >
        {content}
      </div>
    );
  }

  return (
    <a
      href={resolved}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`${sizeClass} shrink-0 bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] flex flex-col items-center justify-center gap-0.5 text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#E0E0DB] dark:hover:bg-[#2B3038] transition-colors px-1`}
      title={name || resolved}
    >
      <FileText className="w-4 h-4" />
      <span className="text-[10px] truncate max-w-full">開く</span>
    </a>
  );
};

const DetailThumbnailChoiceTile: React.FC<{
  detail: AdhocMaintenanceDetail;
  selected: boolean;
  onSelect: (detail: AdhocMaintenanceDetail) => void;
}> = ({ detail, selected, onSelect }) => {
  const resolved = useResolvedMediaUrl(detail.mediaId, detail.mediaUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  return (
    <button
      type="button"
      onClick={() => onSelect(detail)}
      className={`group relative text-left rounded-md overflow-hidden border transition-all ${
        selected
          ? 'border-[#2D5A7B] dark:border-[#5B96C2] ring-2 ring-[#2D5A7B]/40 dark:ring-[#5B96C2]/40'
          : 'border-[#E0E0DB] dark:border-[#32363F] hover:border-[#2D5A7B]/60 dark:hover:border-[#5B96C2]/60'
      } bg-[#F4F4F2] dark:bg-[#24272C]`}
      title={`#${detail.displayOrder} ${detail.timing || ''} をサムネイルに設定`}
    >
      <div className="aspect-[4/3] w-full bg-[#EAEAE6] dark:bg-[#181A1E] overflow-hidden relative">
        {resolved && !failed ? (
          <img
            src={resolved}
            alt={detail.timing || `詳細 #${detail.displayOrder}`}
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#7C818A]">
            <ImageIcon className="w-4 h-4" />
          </div>
        )}
        {selected && (
          <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[#2D5A7B] text-white flex items-center justify-center shadow-xs">
            <Check className="w-3 h-3" />
          </span>
        )}
      </div>
      <div className="px-1.5 py-1 flex items-center justify-between gap-1 text-[10px] text-[#5A5E66] dark:text-[#A6ACB5]">
        <span className="truncate font-medium">
          #{detail.displayOrder} {detail.timing || '写真'}
        </span>
        {selected && (
          <span className="text-[#2D5A7B] dark:text-[#70A6CE] font-semibold shrink-0">選択中</span>
        )}
      </div>
    </button>
  );
};

interface AdhocDetailCardProps {
  detail: AdhocMaintenanceDetail;
  isCurrentThumb: boolean;
  canBeThumb: boolean;
  isDragging: boolean;
  isTouchDragging: boolean;
  isDragOver: boolean;
  reorderProps: Record<string, unknown>;
  dragStyle?: React.CSSProperties;
  shouldSuppressClick: () => boolean;
  onPreview: (detail: AdhocMaintenanceDetail, resolvedUrl: string, isVideo: boolean) => void;
  onSetThumbnail: (detail: AdhocMaintenanceDetail) => void;
  onEditImage?: (detail: AdhocMaintenanceDetail, resolvedUrl: string) => void;
  onEditDetail: (detail: AdhocMaintenanceDetail) => void;
}

const AdhocDetailCard: React.FC<AdhocDetailCardProps> = ({
  detail,
  isCurrentThumb,
  canBeThumb,
  isDragging,
  isTouchDragging,
  isDragOver,
  reorderProps,
  dragStyle,
  shouldSuppressClick,
  onPreview,
  onSetThumbnail,
  onEditImage,
  onEditDetail,
}) => {
  const resolvedUrl = useResolvedMediaUrl(detail.mediaId, detail.mediaUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedUrl]);

  const isVideo = Boolean(
    resolvedUrl && isVideoMedia(detail.mediaMimeType, resolvedUrl, detail.mediaName || detail.mediaUrl)
  );
  const isImage = Boolean(
    resolvedUrl &&
      !isVideo &&
      !imgFailed &&
      isImageMedia(detail.mediaMimeType, resolvedUrl, detail.mediaName || detail.mediaUrl)
  );
  const hasMedia = Boolean(resolvedUrl);

  const handleCardActivate = () => {
    if (shouldSuppressClick()) return;
    if (resolvedUrl && (isImage || isVideo)) {
      onPreview(detail, resolvedUrl, isVideo);
    } else {
      onEditDetail(detail);
    }
  };

  return (
    <div
      {...reorderProps}
      style={dragStyle}
      className={`group flex flex-col gap-1.5 p-2 rounded-lg bg-white dark:bg-[#1C1E22] border transition-colors select-none ${
        isTouchDragging && isDragging
          ? 'shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2] border-[#2D5A7B] dark:border-[#5B96C2] opacity-95'
          : isDragOver
            ? 'border-[#2D5A7B] dark:border-[#5B96C2] ring-2 ring-[#2D5A7B]/40 dark:ring-[#5B96C2]/40'
            : isCurrentThumb
              ? 'border-[#2D5A7B] dark:border-[#5B96C2]'
              : 'border-[#E0E0DB] dark:border-[#2D3138] hover:border-[#2D5A7B]/60 dark:hover:border-[#5B96C2]/60'
      } ${detail.hidden ? 'opacity-65' : ''}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <div
          role="button"
          tabIndex={0}
          onClick={handleCardActivate}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleCardActivate();
            }
          }}
          className="flex items-start gap-2.5 text-left min-w-0 flex-1 cursor-pointer focus:outline-none"
        >
          {isImage && resolvedUrl ? (
            <div className="relative w-14 h-14 aspect-square rounded-md overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] shrink-0 border border-[#E0E0DB] dark:border-[#2D3138]">
              <img
                src={resolvedUrl}
                alt={detail.timing || `詳細 #${detail.displayOrder}`}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
              {isCurrentThumb && (
                <span
                  title="サムネイルに設定中"
                  className="absolute top-0.5 left-0.5 w-4 h-4 rounded-sm bg-[#2D5A7B] text-white flex items-center justify-center"
                >
                  <Star className="w-2.5 h-2.5 fill-current" />
                </span>
              )}
            </div>
          ) : isVideo && resolvedUrl ? (
            <div className="w-14 h-14 aspect-square rounded-md bg-[#1F242B] text-white shrink-0 flex flex-col items-center justify-center border border-[#2D3138]">
              <Film className="w-5 h-5 text-[#70A6CE]" />
              <span className="mt-0.5 text-[9px] text-white/80">動画</span>
            </div>
          ) : (
            <div className="w-14 h-14 aspect-square rounded-md bg-[#F4F4F2] dark:bg-[#24272C] text-[#5A5E66] dark:text-[#A6ACB5] shrink-0 flex flex-col items-center justify-center border border-[#E0E0DB] dark:border-[#2D3138]">
              {hasMedia ? <FileText className="w-5 h-5" /> : <ImageIcon className="w-4 h-4 opacity-60" />}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1">
              <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate flex items-center gap-1 min-w-0">
                <span className="font-mono text-[11px] text-[#7C818A] tabular-nums shrink-0">
                  #{detail.displayOrder}
                </span>
                <span className="truncate">{detail.timing || '（タイミング未設定）'}</span>
              </div>
              <GripVertical className="w-3.5 h-3.5 text-[#A0A5AE] dark:text-[#555B66] shrink-0 opacity-60 group-hover:opacity-100" />
            </div>

            {detail.remarks ? (
              <p className="mt-0.5 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] line-clamp-2 leading-snug">
                {detail.remarks}
              </p>
            ) : detail.mediaName ? (
              <p className="mt-0.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0] truncate">
                {detail.mediaName}
              </p>
            ) : (
              <p className="mt-0.5 text-[11px] text-[#A0A5AE] dark:text-[#555B66]">備考なし</p>
            )}

            <div className="mt-1 flex items-center gap-1.5 text-[10px] text-[#7C818A] dark:text-[#8E95A0] tabular-nums">
              <span>{isImage ? '写真' : isVideo ? '動画' : hasMedia ? 'ファイル' : 'メモ'}</span>
              {detail.hidden && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-[#9C6615] dark:text-[#D9A14A]">非表示</span>
                </>
              )}
              {isCurrentThumb && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#2D5A7B] dark:text-[#70A6CE] font-semibold">サムネイル</span>
                </>
              )}
            </div>
          </div>
        </div>

        {resolvedUrl && (
          <a
            href={resolvedUrl}
            download={detail.mediaName || `adhoc-detail-${detail.displayOrder}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            aria-label="開く・ダウンロード"
            title="開く・ダウンロード"
            className="p-1 rounded-md text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white hover:bg-[#F4F4F2] dark:hover:bg-[#24272C] shrink-0"
          >
            {detail.mediaUrl && !detail.mediaId ? (
              <ExternalLink className="w-3.5 h-3.5" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
          </a>
        )}
      </div>

      {/* Bottom Action Bar (matching ProjectAttachmentsPanel) */}
      <div className="pt-1.5 border-t border-[#ECECE8] dark:border-[#262A31] flex items-center gap-1.5">
        {canBeThumb && (
          <button
            type="button"
            onClick={() => onSetThumbnail(detail)}
            disabled={isCurrentThumb}
            className={`flex-1 h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
              isCurrentThumb
                ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 text-[#2D5A7B] dark:text-[#70A6CE] cursor-default'
                : 'bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2D3138] text-[#1C1E21] dark:text-[#ECEEF0]'
            }`}
          >
            <Star className={`w-3 h-3 shrink-0 ${isCurrentThumb ? 'fill-current' : ''}`} />
            <span>{isCurrentThumb ? 'サムネ設定中' : 'サムネに設定'}</span>
          </button>
        )}
        {isImage && resolvedUrl && onEditImage && (
          <button
            type="button"
            onClick={() => onEditImage(detail, resolvedUrl)}
            title="トリミング・回転・注釈"
            aria-label="写真を編集"
            className="h-7 px-2 rounded-md bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2D3138] text-[11px] font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Crop className="w-3 h-3" />
            <span>加工</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => onEditDetail(detail)}
          title="詳細を編集"
          aria-label="詳細を編集"
          className={`${
            canBeThumb ? 'shrink-0' : 'flex-1 justify-center'
          } h-7 px-2 rounded-md bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2D3138] text-[11px] font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1 whitespace-nowrap`}
        >
          <Edit3 className="w-3 h-3" />
          <span>編集</span>
        </button>
      </div>
    </div>
  );
};

interface AdhocMaintenanceModalProps {
  isOpen: boolean;
  item: AdhocMaintenance | null;
  itemDetails: AdhocMaintenanceDetail[];
  existingItems: AdhocMaintenance[];
  targets: SelectableTarget[];
  defaultTargetCategory?: TargetCategory;
  defaultTargetId?: string | null;
  staff: StaffMember[];
  canManageHidden?: boolean;
  onClose: () => void;
  onSave: (item: AdhocMaintenance, isNew: boolean) => void;
  onDelete?: (itemId: string) => void;
}

export const AdhocMaintenanceModal: React.FC<AdhocMaintenanceModalProps> = ({
  isOpen,
  item,
  itemDetails,
  existingItems,
  targets,
  defaultTargetCategory,
  defaultTargetId,
  staff,
  canManageHidden = false,
  onClose,
  onSave,
  onDelete,
}) => {
  const isNew = !item;
  const [id, setId] = useState('');
  const [status, setStatus] = useState('異状確認');
  const [assetId, setAssetId] = useState('');
  const [assetName, setAssetName] = useState('');
  const [beforePhotoMediaId, setBeforePhotoMediaId] = useState<string | undefined>(undefined);
  const [beforePhotoUrl, setBeforePhotoUrl] = useState('');
  const [location, setLocation] = useState('');
  const [condition, setCondition] = useState('');
  const [findings, setFindings] = useState('');
  const [foundDate, setFoundDate] = useState(getTodayIso());
  const [discovererStaffId, setDiscovererStaffId] = useState('');
  const [discoverer, setDiscoverer] = useState('');
  const [abnormalityEmailChecked, setAbnormalityEmailChecked] = useState(false);
  const [abnormalityEmailRaw, setAbnormalityEmailRaw] = useState('');
  const [abnormalityReport, setAbnormalityReport] = useState('');
  const [hasSchedule, setHasSchedule] = useState(false);
  const [maintenanceStartDate, setMaintenanceStartDate] = useState(getTodayIso());
  const [maintenanceEndDate, setMaintenanceEndDate] = useState(getTodayIso());
  const [plannedWorkDays, setPlannedWorkDays] = useState(1);
  const [isWorkDaysCustom, setIsWorkDaysCustom] = useState(false);
  const [maintenanceScheduleNote, setMaintenanceScheduleNote] = useState('');
  const [maintenancePlace, setMaintenancePlace] = useState('');
  const [selectedAssigneeStaffIds, setSelectedAssigneeStaffIds] = useState<string[]>([]);
  const [customAssigneeText, setCustomAssigneeText] = useState('');
  const [workContent, setWorkContent] = useState('');
  const [reviewerStaffId, setReviewerStaffId] = useState('');
  const [reviewer, setReviewer] = useState('');
  const [completedDate, setCompletedDate] = useState('');
  const [remarks, setRemarks] = useState('');
  const [maintenanceEmailChecked, setMaintenanceEmailChecked] = useState(false);
  const [maintenanceEmailRaw, setMaintenanceEmailRaw] = useState('');
  const [maintenanceReport, setMaintenanceReport] = useState('');
  const [oneWord, setOneWord] = useState('');

  const groupedTargets = useMemo(
    () => groupTargetsByCategory(targets, assetId),
    [targets, assetId]
  );

  const defaultTarget = useMemo(() => {
    if (defaultTargetId) {
      const explicit = targets.find((t) => idsEqual(t.id, defaultTargetId));
      if (explicit) return explicit;
    }
    const visible = targets.filter((t) => !t.hidden);
    if (defaultTargetCategory) {
      const preferred = visible.find((t) => t.category === defaultTargetCategory);
      if (preferred) return preferred;
    }
    return visible[0];
  }, [targets, defaultTargetCategory, defaultTargetId]);

  const activeStaff = useMemo(
    () => staff.filter((s) => !s.hidden && s.employmentStatus !== '退職'),
    [staff]
  );

  const selectableDetailPhotos = useMemo(
    () => itemDetails.filter((d) => !d.hidden && isDetailImageCandidate(d)),
    [itemDetails]
  );

  useEffect(() => {
    if (!isOpen) return;
    const today = getTodayIso();
    if (item) {
      setId(item.id);
      setStatus(item.status || '異状確認');
      const resolvedTarget = createStrictTargetResolver(targets)(item.assetId, item.assetName);
      setAssetId(resolvedTarget?.id || item.assetId || '');
      setAssetName(resolvedTarget?.name || item.assetName || '');
      setBeforePhotoMediaId(item.beforePhotoMediaId);
      setBeforePhotoUrl(item.beforePhotoUrl || '');
      setLocation(item.location || '');
      setCondition(item.condition || '');
      setFindings(item.findings || '');
      setFoundDate(item.foundDate || '');
      setDiscovererStaffId(item.discovererStaffId || '');
      setDiscoverer(item.discoverer || '');
      setAbnormalityEmailChecked(isEmailChecked(item.abnormalityEmail));
      setAbnormalityEmailRaw(item.abnormalityEmail || '');
      setAbnormalityReport(item.abnormalityReport || '');

      const legacy = parseLegacyScheduleDates(item.maintenanceSchedule);
      const initStart = item.maintenanceStartDate || legacy.startDate || '';
      const initEnd =
        item.maintenanceEndDate ||
        legacy.endDate ||
        (initStart ? initStart : '');
      const hasAnySchedule = Boolean(
        initStart || initEnd || (item.plannedWorkDays !== undefined && item.plannedWorkDays > 0)
      );
      setHasSchedule(hasAnySchedule);
      const safeStart = initStart || today;
      const safeEnd = initEnd && initEnd >= safeStart ? initEnd : safeStart;
      const span = Math.max(1, diffDays(safeStart, safeEnd) + 1);
      setMaintenanceStartDate(safeStart);
      setMaintenanceEndDate(safeEnd);
      if (item.plannedWorkDays !== undefined && Number.isFinite(item.plannedWorkDays) && item.plannedWorkDays > 0) {
        setPlannedWorkDays(item.plannedWorkDays);
        setIsWorkDaysCustom(item.plannedWorkDays !== span);
      } else {
        setPlannedWorkDays(span);
        setIsWorkDaysCustom(false);
      }
      setMaintenanceScheduleNote(hasAnySchedule ? '' : item.maintenanceSchedule || '');

      setMaintenancePlace(item.maintenancePlace || '');
      const parsedAssignee = parseMultiStaffSelection(staff, item.assigneeStaffId, item.assignee);
      setSelectedAssigneeStaffIds(parsedAssignee.selectedIds);
      setCustomAssigneeText(parsedAssignee.customNames.join(', '));
      setWorkContent(item.workContent || '');
      setReviewerStaffId(item.reviewerStaffId || '');
      setReviewer(item.reviewer || '');
      setCompletedDate(item.completedDate || '');
      setRemarks(item.remarks || '');
      setMaintenanceEmailChecked(isEmailChecked(item.maintenanceEmail));
      setMaintenanceEmailRaw(item.maintenanceEmail || '');
      setMaintenanceReport(item.maintenanceReport || '');
      setOneWord(item.oneWord || '');
    } else {
      setId(suggestNextAdhocId(existingItems));
      setStatus('異状確認');
      setAssetId(defaultTarget?.id || '');
      setAssetName(defaultTarget?.name || '');
      setBeforePhotoMediaId(undefined);
      setBeforePhotoUrl('');
      setLocation('');
      setCondition('');
      setFindings('');
      setFoundDate(today);
      setDiscovererStaffId('');
      setDiscoverer('');
      setAbnormalityEmailChecked(false);
      setAbnormalityEmailRaw('');
      setAbnormalityReport('');
      setHasSchedule(false);
      setMaintenanceStartDate(today);
      setMaintenanceEndDate(today);
      setPlannedWorkDays(1);
      setIsWorkDaysCustom(false);
      setMaintenanceScheduleNote('');
      setMaintenancePlace('');
      setSelectedAssigneeStaffIds([]);
      setCustomAssigneeText('');
      setWorkContent('');
      const defaultRev = resolveDefaultReviewer(staff);
      setReviewerStaffId(defaultRev.staffId);
      setReviewer(defaultRev.name);
      setCompletedDate('');
      setRemarks('');
      setMaintenanceEmailChecked(false);
      setMaintenanceEmailRaw('');
      setMaintenanceReport('');
      setOneWord('');
    }
  }, [isOpen, item, existingItems, defaultTarget, staff]);

  const previewBeforePhoto = useResolvedMediaUrl(beforePhotoMediaId, beforePhotoUrl);

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen,
    stopPropagation: true,
    onSwipeRight: onClose,
  });

  if (!isOpen) return null;

  const scheduleSpanDays = Math.max(
    1,
    diffDays(
      maintenanceStartDate || getTodayIso(),
      maintenanceEndDate && maintenanceEndDate >= (maintenanceStartDate || getTodayIso())
        ? maintenanceEndDate
        : maintenanceStartDate || getTodayIso()
    ) + 1
  );

  const handleScheduleRangeChange = (nextStart: string, nextEnd: string) => {
    const safeEnd = nextEnd >= nextStart ? nextEnd : nextStart;
    setMaintenanceStartDate(nextStart);
    setMaintenanceEndDate(safeEnd);
    setHasSchedule(true);
    const nextSpan = Math.max(1, diffDays(nextStart, safeEnd) + 1);
    if (!isWorkDaysCustom) {
      setPlannedWorkDays(nextSpan);
    }
  };

  const handleStaffSelect = (
    selectedId: string,
    setStaffIdFn: (v: string) => void,
    setNameFn: (v: string) => void
  ) => {
    setStaffIdFn(selectedId);
    if (selectedId) {
      const matched = staff.find((s) => s.id === selectedId);
      if (matched) setNameFn(getStaffFullName(matched));
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nowIso = new Date().toISOString();
    const finalId = id.trim() || suggestNextAdhocId(existingItems);
    const matchedTarget = assetId ? targets.find((t) => idsEqual(t.id, assetId)) : undefined;
    const matchedDiscoverer = discovererStaffId
      ? staff.find((s) => s.id === discovererStaffId)
      : undefined;
    const serializedAssignee = serializeMultiStaff(
      staff,
      selectedAssigneeStaffIds,
      customAssigneeText
    );
    const matchedReviewer = reviewerStaffId
      ? staff.find((s) => s.id === reviewerStaffId)
      : undefined;

    const resolvedStart = hasSchedule ? maintenanceStartDate : undefined;
    const resolvedEnd =
      hasSchedule && maintenanceStartDate
        ? maintenanceEndDate >= maintenanceStartDate
          ? maintenanceEndDate
          : maintenanceStartDate
        : undefined;
    const resolvedWorkDays = hasSchedule
      ? Math.max(0.5, Number(plannedWorkDays) || scheduleSpanDays)
      : undefined;
    const resolvedScheduleSummary = hasSchedule
      ? formatScheduleSummary(resolvedStart, resolvedEnd, resolvedWorkDays)
      : maintenanceScheduleNote.trim();

    const finalAbnormalityEmail = abnormalityEmailChecked
      ? getEmailExtraNote(abnormalityEmailRaw) || '送信済'
      : '未送信';
    const finalMaintenanceEmail = maintenanceEmailChecked
      ? getEmailExtraNote(maintenanceEmailRaw) || '送信済'
      : '未送信';

    const payload: AdhocMaintenance = {
      id: finalId,
      status: status.trim() || '異状確認',
      assetId: matchedTarget?.id || assetId || undefined,
      assetName: (matchedTarget?.name || assetName.trim()) || undefined,
      beforePhotoMediaId,
      beforePhotoUrl: beforePhotoUrl.trim() || undefined,
      location: location.trim(),
      condition: condition.trim(),
      findings: findings.trim(),
      foundDate: foundDate.trim(),
      discovererStaffId: discovererStaffId || undefined,
      discoverer:
        (matchedDiscoverer ? getStaffFullName(matchedDiscoverer) : discoverer.trim()) || undefined,
      abnormalityEmail: finalAbnormalityEmail,
      abnormalityReport: abnormalityReport.trim(),
      maintenanceSchedule: resolvedScheduleSummary,
      maintenanceStartDate: resolvedStart,
      maintenanceEndDate: resolvedEnd,
      plannedWorkDays: resolvedWorkDays,
      maintenancePlace: maintenancePlace.trim(),
      assigneeStaffId: serializedAssignee.staffIds,
      assignee: serializedAssignee.displayNames,
      workContent: workContent.trim(),
      reviewerStaffId: reviewerStaffId || undefined,
      reviewer:
        (matchedReviewer ? getStaffFullName(matchedReviewer) : reviewer.trim()) || undefined,
      completedDate: completedDate.trim(),
      remarks: remarks.trim(),
      maintenanceEmail: finalMaintenanceEmail,
      maintenanceReport: maintenanceReport.trim(),
      oneWord: oneWord.trim(),
      hidden: item?.hidden,
      createdAt: item?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    onSave(payload, isNew);
  };

  const inputClass =
    'w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#32363F] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2]';
  const textareaClass =
    'w-full px-2.5 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#32363F] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2] resize-y';
  const labelClass = 'block text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? '整備を登録' : '整備を編集'}
      {...modalSwipe}
    >
      <form
        id="adhoc-maintenance-form"
        onSubmit={handleSubmit}
        className="w-full max-w-3xl max-h-[92dvh] flex flex-col rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden"
      >
        <ModalActionHeader
          title={isNew ? '整備を登録' : '整備を編集'}
          subtitle="スプレッドシート「整備」シートの項目"
          icon={<Wrench className="w-4 h-4" />}
          isHidden={Boolean(item?.hidden)}
          onClose={onClose}
        />

        {/* Scrollable body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-5">
          {/* Section 1: 基本・発見・異状報告 */}
          <div className="space-y-3">
            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] pb-1.5 border-b border-[#E0E0DB] dark:border-[#2D3138]">
              1. 状況・発見・異状報告
            </div>

            {/* 現在状況 */}
            <div>
              <label className={labelClass}>現在状況</label>
              <div className="flex flex-wrap gap-1.5 mb-1.5">
                {ADHOC_STATUS_SUGGESTIONS.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setStatus(opt)}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                      status === opt
                        ? 'bg-[#2D5A7B] text-white border-[#2D5A7B]'
                        : 'bg-[#F4F4F2] dark:bg-[#24272C] text-[#5A5E66] dark:text-[#A6ACB5] border-[#E0E0DB] dark:border-[#32363F] hover:text-[#1C1E21] dark:hover:text-white'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                placeholder="現在状況を入力または選択"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* 対象 */}
              <div>
                <label className={labelClass}>対象</label>
                <select
                  value={assetId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setAssetId(nextId);
                    const matched = targets.find((t) => idsEqual(t.id, nextId));
                    if (matched) setAssetName(matched.name);
                  }}
                  className={inputClass}
                >
                  <option value="">-- 自由入力 / 未選択 --</option>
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
                    placeholder="対象名を手入力（施設・什器・車両・船舶・他）"
                    className={`${inputClass} mt-1.5`}
                  />
                )}
              </div>

              {/* 整備箇所 */}
              <div>
                <label className={labelClass}>整備箇所</label>
                <input
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="例: 主機海水ポンプ周辺、舵機、プロペラ"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>状態</label>
                <textarea
                  rows={2}
                  value={condition}
                  onChange={(e) => setCondition(e.target.value)}
                  placeholder="発見時の状態・症状"
                  className={textareaClass}
                />
              </div>
              <div>
                <label className={labelClass}>所見</label>
                <textarea
                  rows={2}
                  value={findings}
                  onChange={(e) => setFindings(e.target.value)}
                  placeholder="原因推測・所見・対応方針"
                  className={textareaClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelClass}>発見日</label>
                <input
                  type="date"
                  value={foundDate}
                  onChange={(e) => setFoundDate(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>

              <div>
                <label className={labelClass}>発見者</label>
                <select
                  value={discovererStaffId}
                  onChange={(e) =>
                    handleStaffSelect(e.target.value, setDiscovererStaffId, setDiscoverer)
                  }
                  className={inputClass}
                >
                  <option value="">-- 自由入力 / 未選択 --</option>
                  {activeStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {getStaffFullName(s)}
                    </option>
                  ))}
                </select>
                {!discovererStaffId && (
                  <input
                    type="text"
                    value={discoverer}
                    onChange={(e) => setDiscoverer(e.target.value)}
                    placeholder="発見者氏名"
                    className={`${inputClass} mt-1.5`}
                  />
                )}
              </div>

              <div>
                <label className={labelClass}>異状メール</label>
                <label
                  className={`h-9 px-2.5 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors select-none ${
                    abnormalityEmailChecked
                      ? 'bg-[#ECF5F0] dark:bg-[#1B2C23] border-[#B7D8C5] dark:border-[#2E523F] text-[#22583D] dark:text-[#7AC69C]'
                      : 'bg-[#F4F4F2] dark:bg-[#24272C] border-[#E0E0DB] dark:border-[#32363F] text-[#5A5E66] dark:text-[#A6ACB5]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={abnormalityEmailChecked}
                    onChange={(e) => setAbnormalityEmailChecked(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#2B6B4B] cursor-pointer shrink-0"
                  />
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-xs font-medium">
                    {abnormalityEmailChecked ? '送信済' : '未送信'}
                  </span>
                </label>
              </div>
            </div>

            <div>
              <label className={labelClass}>異状報告</label>
              <textarea
                rows={2}
                value={abnormalityReport}
                onChange={(e) => setAbnormalityReport(e.target.value)}
                placeholder="異状報告の内容・共有事項"
                className={textareaClass}
              />
            </div>
          </div>

          {/* Section 2: 整備計画・作業内容 */}
          <div className="space-y-3">
            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] pb-1.5 border-b border-[#E0E0DB] dark:border-[#2D3138]">
              2. 整備日程・実施内容
            </div>

            {/* 整備日程: 開始予定日・終了予定日・作業日数予定（スライダー入力） */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>整備日程（開始予定日・終了予定日・作業日数予定）</span>
                </label>
                {hasSchedule ? (
                  <button
                    type="button"
                    onClick={() => {
                      setHasSchedule(false);
                      setMaintenanceScheduleNote('');
                    }}
                    className="text-[11px] text-[#7C818A] hover:text-[#C43E3E] dark:hover:text-[#E06C6C] hover:underline whitespace-nowrap"
                  >
                    未定に戻す
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      const today = getTodayIso();
                      setMaintenanceStartDate(today);
                      setMaintenanceEndDate(today);
                      setPlannedWorkDays(1);
                      setIsWorkDaysCustom(false);
                      setHasSchedule(true);
                    }}
                    className="text-[11px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:underline whitespace-nowrap"
                  >
                    スライダーで設定する
                  </button>
                )}
              </div>

              {hasSchedule ? (
                <div className="space-y-2">
                  <DateRangeSlider
                    startDate={maintenanceStartDate}
                    endDate={maintenanceEndDate}
                    onChange={handleScheduleRangeChange}
                    startLabel="開始予定日"
                    endLabel="終了予定日"
                  />

                  <div className="rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] px-3 py-2.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
                        <Clock className="w-3.5 h-3.5" />
                        <span>作業日数予定</span>
                      </span>
                      <div className="flex items-center gap-2">
                        {isWorkDaysCustom && plannedWorkDays !== scheduleSpanDays && (
                          <button
                            type="button"
                            onClick={() => {
                              setPlannedWorkDays(scheduleSpanDays);
                              setIsWorkDaysCustom(false);
                            }}
                            className="text-[11px] text-[#2D5A7B] dark:text-[#70A6CE] hover:underline whitespace-nowrap"
                          >
                            期間に合わせる ({scheduleSpanDays}日)
                          </button>
                        )}
                        <span className="font-mono text-xs font-semibold text-[#2D5A7B] dark:text-[#70A6CE] tabular-nums">
                          {plannedWorkDays}日
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min="0.5"
                        max={String(Math.max(14, scheduleSpanDays, Math.ceil(plannedWorkDays)))}
                        step="0.5"
                        value={plannedWorkDays}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          setPlannedWorkDays(v);
                          setIsWorkDaysCustom(v !== scheduleSpanDays);
                        }}
                        aria-label="作業日数予定スライダー"
                        className="flex-1 h-2 accent-[#2D5A7B] dark:accent-[#5B96C2] cursor-pointer"
                      />
                      <div className="flex items-center gap-1 shrink-0">
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={plannedWorkDays}
                          onChange={(e) => {
                            const v = Math.max(0.5, Number(e.target.value) || 0.5);
                            setPlannedWorkDays(v);
                            setIsWorkDaysCustom(v !== scheduleSpanDays);
                          }}
                          aria-label="作業日数予定（数値）"
                          className="w-16 h-8 px-2 rounded bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#323740] font-mono text-xs text-right tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                        />
                        <span className="text-xs text-[#7C818A]">日</span>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    const today = getTodayIso();
                    setMaintenanceStartDate(today);
                    setMaintenanceEndDate(today);
                    setPlannedWorkDays(1);
                    setIsWorkDaysCustom(false);
                    setHasSchedule(true);
                  }}
                  className="w-full px-3 py-2.5 rounded-lg border border-dashed border-[#D0D0C8] dark:border-[#363B44] bg-[#FAFAF8] dark:bg-[#1E2025] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] text-left flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="inline-flex items-center gap-2 text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
                    <Calendar className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />
                    <span>
                      {maintenanceScheduleNote
                        ? `未設定（メモ: ${maintenanceScheduleNote}）— タップしてスライダーで日程設定`
                        : '整備日程は未定です — タップして開始予定日・終了予定日・作業日数予定をスライダーで設定'}
                    </span>
                  </span>
                  <span className="text-[11px] font-semibold text-[#2D5A7B] dark:text-[#70A6CE] shrink-0">
                    設定する
                  </span>
                </button>
              )}
            </div>

            <div>
              <label className={labelClass}>整備場所</label>
              <input
                type="text"
                value={maintenancePlace}
                onChange={(e) => setMaintenancePlace(e.target.value)}
                placeholder="例: 第2係留桟橋、○○造船所"
                className={inputClass}
              />
            </div>

            <MultiStaffSelector
              label="担当"
              staff={staff}
              selectedStaffIds={selectedAssigneeStaffIds}
              customText={customAssigneeText}
              onChangeStaffIds={setSelectedAssigneeStaffIds}
              onChangeCustomText={setCustomAssigneeText}
              placeholder="スタッフ一覧にない担当者・外注先（複数時はカンマ区切り・任意）"
              compact
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <ReviewerSelector
                label="確認者"
                staff={staff}
                staffId={reviewerStaffId}
                value={reviewer}
                compact
                onChange={({ staffId: nextId, name: nextName }) => {
                  setReviewerStaffId(nextId);
                  setReviewer(nextName);
                }}
              />

              <div>
                <label className={labelClass}>完了日</label>
                <input
                  type="date"
                  value={completedDate}
                  onChange={(e) => setCompletedDate(e.target.value)}
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>内容</label>
              <textarea
                rows={3}
                value={workContent}
                onChange={(e) => setWorkContent(e.target.value)}
                placeholder="実施した整備内容・交換部品・試運転結果など"
                className={textareaClass}
              />
            </div>
          </div>

          {/* Section 3: 完了報告・備考・一言 */}
          <div className="space-y-3">
            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] pb-1.5 border-b border-[#E0E0DB] dark:border-[#2D3138]">
              3. 整備報告・備考・一言
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={labelClass}>整備メール</label>
                <label
                  className={`h-9 px-2.5 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors select-none ${
                    maintenanceEmailChecked
                      ? 'bg-[#ECF5F0] dark:bg-[#1B2C23] border-[#B7D8C5] dark:border-[#2E523F] text-[#22583D] dark:text-[#7AC69C]'
                      : 'bg-[#F4F4F2] dark:bg-[#24272C] border-[#E0E0DB] dark:border-[#32363F] text-[#5A5E66] dark:text-[#A6ACB5]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={maintenanceEmailChecked}
                    onChange={(e) => setMaintenanceEmailChecked(e.target.checked)}
                    className="h-4 w-4 rounded accent-[#2B6B4B] cursor-pointer shrink-0"
                  />
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-xs font-medium">
                    {maintenanceEmailChecked ? '送信済' : '未送信'}
                  </span>
                </label>
              </div>

              <div>
                <label className={labelClass}>一言</label>
                <input
                  type="text"
                  value={oneWord}
                  onChange={(e) => setOneWord(e.target.value)}
                  placeholder="申し送り・気づきの一言"
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>整備報告</label>
              <textarea
                rows={2}
                value={maintenanceReport}
                onChange={(e) => setMaintenanceReport(e.target.value)}
                placeholder="整備完了報告の内容・URLなど"
                className={textareaClass}
              />
            </div>

            <div>
              <label className={labelClass}>備考</label>
              <textarea
                rows={2}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="特記事項・部品在庫メモなど"
                className={textareaClass}
              />
            </div>
          </div>

          {/* Section 4: サムネイル（整備詳細の写真から選択・整備前写真項目は廃止） */}
          <div className="space-y-3">
            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] pb-1.5 border-b border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5">
                <ImageIcon className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                <span>4. サムネイル（整備詳細から選択）</span>
              </span>
              {(beforePhotoMediaId || beforePhotoUrl) && (
                <button
                  type="button"
                  onClick={() => {
                    setBeforePhotoMediaId(undefined);
                    setBeforePhotoUrl('');
                  }}
                  className="text-[11px] font-medium text-[#7C818A] hover:text-[#C43E3E] dark:hover:text-[#E06C6C] hover:underline whitespace-nowrap"
                >
                  サムネイルを解除
                </button>
              )}
            </div>

            {previewBeforePhoto && (
              <div className="flex items-center gap-3">
                <div className="relative w-28 h-20 rounded-lg overflow-hidden border border-[#E0E0DB] dark:border-[#2D3138] bg-[#EAEAE6] dark:bg-[#24272C] shrink-0">
                  <img
                    src={previewBeforePhoto}
                    alt="サムネイル"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setBeforePhotoMediaId(undefined);
                      setBeforePhotoUrl('');
                    }}
                    aria-label="サムネイルを解除"
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/80"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] leading-relaxed">
                  現在のサムネイルです。下の「整備詳細」の写真一覧から切り替えできます。
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] flex items-center justify-between">
                <span>整備詳細の写真から選択</span>
                {selectableDetailPhotos.length > 0 && (
                  <span className="font-mono text-[10px] text-[#7C818A] tabular-nums">
                    {selectableDetailPhotos.length}枚
                  </span>
                )}
              </div>
              {selectableDetailPhotos.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2">
                  {selectableDetailPhotos.map((det) => {
                    const isSelected = isDetailMatchingThumbnail(
                      beforePhotoMediaId,
                      beforePhotoUrl,
                      det
                    );
                    return (
                      <DetailThumbnailChoiceTile
                        key={det.id}
                        detail={det}
                        selected={isSelected}
                        onSelect={(chosen) => {
                          setBeforePhotoMediaId(chosen.mediaId);
                          setBeforePhotoUrl(chosen.mediaUrl || '');
                        }}
                      />
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-[#D8D8D2] dark:border-[#32363F] bg-[#FAFAF8] dark:bg-[#1E2025] px-3 py-2.5 text-[11px] text-[#7C818A]">
                  {isNew
                    ? '整備を登録後、「整備詳細」に写真を追加するとここからサムネイルを選択できます。'
                    : '「整備詳細」に写真が登録されていません。先に「整備詳細」へ写真を追加するとサムネイルを選択できます。'}
                </div>
              )}
            </div>
          </div>
        </div>

        <ModalActionFooter
          formId="adhoc-maintenance-form"
          onCancel={onClose}
          saveLabel={isNew ? '登録する' : '保存する'}
          canDelete={!isNew && Boolean(onDelete)}
          isHidden={Boolean(item?.hidden)}
          canRestore={Boolean(canManageHidden && item?.hidden)}
          onRestore={
            item
              ? () =>
                  onSave(
                    {
                      ...item,
                      hidden: false,
                      updatedAt: new Date().toISOString(),
                    },
                    false
                  )
              : undefined
          }
          deleteConfirmMessage="この整備を非表示にします（開発者以外からは見えなくなります）。よろしいですか？"
          onConfirmDelete={() => item && onDelete?.(item.id)}
          resetKey={item?.id || 'new'}
        />
      </form>
    </div>
  );
};

interface AdhocDetailModalProps {
  isOpen: boolean;
  detail: AdhocMaintenanceDetail | null;
  parentId: string;
  nextDisplayOrder: number;
  canManageHidden?: boolean;
  onClose: () => void;
  onSave: (detail: AdhocMaintenanceDetail, isNew: boolean) => void;
  onDelete?: (detailId: string) => void;
}

export const AdhocDetailModal: React.FC<AdhocDetailModalProps> = ({
  isOpen,
  detail,
  parentId,
  nextDisplayOrder,
  canManageHidden = false,
  onClose,
  onSave,
  onDelete,
}) => {
  const isNew = !detail;
  const [mediaId, setMediaId] = useState<string | undefined>(undefined);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaName, setMediaName] = useState<string | undefined>(undefined);
  const [mediaMimeType, setMediaMimeType] = useState<string | undefined>(undefined);
  const [displayOrder, setDisplayOrder] = useState(1);
  const [timing, setTiming] = useState('整備中');
  const [remarks, setRemarks] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (detail) {
      setMediaId(detail.mediaId);
      setMediaUrl(detail.mediaUrl || '');
      setMediaName(detail.mediaName);
      setMediaMimeType(detail.mediaMimeType);
      setDisplayOrder(detail.displayOrder || 1);
      setTiming(detail.timing || '');
      setRemarks(detail.remarks || '');
    } else {
      setMediaId(undefined);
      setMediaUrl('');
      setMediaName(undefined);
      setMediaMimeType(undefined);
      setDisplayOrder(nextDisplayOrder);
      setTiming('整備中');
      setRemarks('');
    }
    setUploadError(null);
  }, [isOpen, detail, nextDisplayOrder]);

  const resolvedPreview = useResolvedMediaUrl(mediaId, mediaUrl);

  const applyMediaFile = async (file: File) => {
    setUploading(true);
    setUploadError(null);
    try {
      const nextId = `adhoc-det-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await saveMediaBlob({
        id: nextId,
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        blob: file,
        createdAt: new Date().toISOString(),
      });
      if (mediaId && mediaId !== detail?.mediaId) {
        deleteMediaBlob(mediaId).catch(() => {});
      }
      setMediaId(nextId);
      setMediaName(file.name);
      setMediaMimeType(file.type || 'application/octet-stream');
      setMediaUrl('');
    } catch {
      setUploadError('メディアの保存に失敗しました。ファイルサイズや空き容量を確認してください。');
    } finally {
      setUploading(false);
    }
  };

  const mediaDrop = useFileDropZone({
    accept: 'image/*,video/*,application/pdf',
    multiple: false,
    disabled: !isOpen || uploading,
    onDropFiles: async (files) => {
      if (files[0]) await applyMediaFile(files[0]);
    },
  });

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen,
    stopPropagation: true,
    onSwipeRight: onClose,
  });

  if (!isOpen) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await applyMediaFile(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nowIso = new Date().toISOString();
    const safeOrder = Number.isFinite(displayOrder) && displayOrder > 0 ? Math.round(displayOrder) : 1;
    const payload: AdhocMaintenanceDetail = {
      id: detail?.id || `adhd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      adhocMaintenanceId: detail?.adhocMaintenanceId || parentId,
      mediaId,
      mediaUrl: mediaUrl.trim() || undefined,
      mediaName,
      mediaMimeType,
      displayOrder: safeOrder,
      timing: timing.trim(),
      remarks: remarks.trim(),
      hidden: detail?.hidden,
      createdAt: detail?.createdAt || nowIso,
      updatedAt: nowIso,
    };
    onSave(payload, isNew);
  };

  const inputClass =
    'w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#32363F] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2]';
  const labelClass = 'block text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1';
  const previewIsVideo = isVideoMedia(mediaMimeType, resolvedPreview || undefined, mediaName || mediaUrl);
  const previewIsImage = !previewIsVideo && isImageMedia(mediaMimeType, resolvedPreview || undefined, mediaName || mediaUrl);

  return (
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/45 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isNew ? '整備詳細を追加' : '整備詳細を編集'}
      {...modalSwipe}
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <form
        id="adhoc-detail-form"
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-lg max-h-[90dvh] flex flex-col rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden"
      >
        <ModalActionHeader
          title={isNew ? '整備詳細を追加' : '整備詳細を編集'}
          subtitle="スプレッドシート「整備詳細」シートの項目"
          icon={<Camera className="w-4 h-4" />}
          isHidden={Boolean(detail?.hidden)}
          onClose={onClose}
        />

        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-4">
          {/* メディア */}
          <div
            {...mediaDrop.dropZoneProps}
            className={`rounded-xl transition-colors ${
              mediaDrop.isDragging
                ? 'p-2.5 -m-2.5 bg-[#EDF3F7] dark:bg-[#1E2B36] ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                : ''
            }`}
          >
            <label className={labelClass}>
              <span>メディア（写真・動画・ファイル）</span>
              <span className="hidden md:inline font-normal text-[10px] text-[#8E95A0] ml-1.5">
                · ドラッグ＆ドロップ可
              </span>
            </label>
            {mediaDrop.isDragging && (
              <div className="mb-2 py-2 px-3 rounded-lg border border-dashed border-[#2D5A7B] dark:border-[#5B96C2] bg-white/80 dark:bg-[#181A1E]/80 text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] text-center">
                ここにドロップしてメディアを登録
              </div>
            )}
            {resolvedPreview && (
              <div className="mb-2.5 relative rounded-lg overflow-hidden border border-[#E0E0DB] dark:border-[#2D3138] bg-[#F4F4F2] dark:bg-[#24272C]">
                {previewIsVideo ? (
                  <video
                    src={resolvedPreview}
                    controls
                    className="w-full max-h-52 bg-black"
                  />
                ) : previewIsImage ? (
                  <img
                    src={resolvedPreview}
                    alt={mediaName || 'メディア'}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-52 object-contain bg-[#EAEAE6] dark:bg-[#141517]"
                  />
                ) : (
                  <div className="p-3 flex items-center gap-2 text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
                    <FileText className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />
                    <span className="truncate">{mediaName || resolvedPreview}</span>
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMediaId(undefined);
                    setMediaUrl('');
                    setMediaName(undefined);
                    setMediaMimeType(undefined);
                  }}
                  aria-label="メディアをクリア"
                  className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center hover:bg-black/80"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mb-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,video/*,application/pdf"
                onChange={handleFileChange}
                className="hidden"
              />
              <CameraCaptureButton
                onCapture={applyMediaFile}
                disabled={uploading}
                label={uploading ? '読込中...' : '写真を撮影'}
                fileNamePrefix="maintenance_photo"
                className="h-9 px-3 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] hover:bg-[#E0E0DB] dark:hover:bg-[#2D3138] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] hover:bg-[#E0E0DB] dark:hover:bg-[#2D3138] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploading ? '読込中...' : '写真・動画を選択'}</span>
              </button>
              {mediaName && (
                <span className="text-[11px] text-[#7C818A] truncate">{mediaName}</span>
              )}
            </div>

            <input
              type="text"
              inputMode="url"
              value={mediaUrl}
              onChange={(e) => {
                const nextVal = e.target.value;
                setMediaUrl(nextVal);
                if (nextVal.trim()) {
                  setMediaId(undefined);
                  setMediaName(undefined);
                  setMediaMimeType(undefined);
                }
              }}
              placeholder={
                mediaId
                  ? 'メディアを保存済み（同期時にドライブへ自動保存）'
                  : 'またはメディアURL（Drive同期時に自動設定）'
              }
              className={inputClass}
            />
            {uploadError && (
              <p className="mt-1.5 text-[11px] text-[#C43E3E] dark:text-[#E06C6C]">{uploadError}</p>
            )}
          </div>

          {/* 表示順序 & タイミング */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>表示順序</label>
              <input
                type="number"
                min={1}
                step={1}
                value={displayOrder}
                onChange={(e) => setDisplayOrder(Number(e.target.value) || 1)}
                className={`${inputClass} font-mono tabular-nums`}
              />
            </div>

            <div className="sm:col-span-2">
              <label className={labelClass}>タイミング</label>
              <input
                type="text"
                value={timing}
                onChange={(e) => setTiming(e.target.value)}
                placeholder="例: 整備前、整備中、整備後"
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 -mt-1">
            {ADHOC_DETAIL_TIMING_SUGGESTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setTiming(opt)}
                className={`h-7 px-2.5 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  timing === opt
                    ? 'bg-[#2D5A7B] text-white border-[#2D5A7B]'
                    : 'bg-[#F4F4F2] dark:bg-[#24272C] text-[#5A5E66] dark:text-[#A6ACB5] border-[#E0E0DB] dark:border-[#32363F] hover:text-[#1C1E21] dark:hover:text-white'
                }`}
              >
                {opt}
              </button>
            ))}
          </div>

          {/* 備考 */}
          <div>
            <label className={labelClass}>備考</label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="写真・動画の説明、気づき、測定値など"
              className="w-full px-2.5 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#32363F] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] dark:focus:border-[#5B96C2] resize-y"
            />
          </div>
        </div>

        <ModalActionFooter
          formId="adhoc-detail-form"
          onCancel={onClose}
          saveLabel={isNew ? '追加する' : '保存する'}
          canDelete={!isNew && Boolean(onDelete)}
          isHidden={Boolean(detail?.hidden)}
          canRestore={Boolean(canManageHidden && detail?.hidden)}
          onRestore={
            detail
              ? () =>
                  onSave(
                    {
                      ...detail,
                      hidden: false,
                      updatedAt: new Date().toISOString(),
                    },
                    false
                  )
              : undefined
          }
          deleteConfirmMessage="この整備詳細を非表示にします（開発者以外からは見えなくなります）。"
          onConfirmDelete={() => detail && onDelete?.(detail.id)}
          resetKey={detail?.id || 'new'}
        />
      </form>
    </div>
  );
};

export const AdhocMaintenanceView: React.FC<AdhocMaintenanceViewProps> = ({
  items,
  details,
  processes = [],
  targets,
  defaultTargetCategory,
  staff,
  canViewHidden = false,
  focusItemId,
  focusNonce,
  createNonce,
  createTargetId,
  onSaveItem,
  onDeleteItem,
  onReorderItems,
  onSaveDetail,
  onBulkAddDetails,
  onReorderDetails,
  onSaveEditedDetailImage,
  onDeleteDetail,
  onSaveProcess,
  onDeleteProcess,
}) => {
  const [selectedId, setSelectedId] = useState<string>(focusItemId || items[0]?.id || '');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(Boolean(focusItemId));
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [assetFilter, setAssetFilter] = useState<string>('ALL');
  const [showHidden, setShowHidden] = useState(false);

  const effectiveShowHidden = Boolean(canViewHidden && showHidden);

  useEffect(() => {
    if (!focusItemId) return;
    if (items.some((it) => it.id === focusItemId)) {
      setSearchQuery('');
      setStatusFilter('ALL');
      setAssetFilter('ALL');
      setSelectedId(focusItemId);
      setMobileDetailOpen(true);
    }
  }, [focusItemId, focusNonce, items]);

  useEffect(() => {
    if (!canViewHidden && showHidden) {
      setShowHidden(false);
    }
  }, [canViewHidden, showHidden]);

  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AdhocMaintenance | null>(null);
  const [pendingCreateTargetId, setPendingCreateTargetId] = useState<string | null>(null);
  const lastHandledCreateNonceRef = useRef<number>(createNonce || 0);

  useEffect(() => {
    if (createNonce && createNonce !== lastHandledCreateNonceRef.current) {
      lastHandledCreateNonceRef.current = createNonce;
      setEditingItem(null);
      setPendingCreateTargetId(createTargetId || null);
      setIsItemModalOpen(true);
    }
  }, [createNonce, createTargetId]);

  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [editingDetail, setEditingDetail] = useState<AdhocMaintenanceDetail | null>(null);

  const [lightbox, setLightbox] = useState<{
    url: string;
    isVideo: boolean;
    caption: string;
    detail?: AdhocMaintenanceDetail;
  } | null>(null);

  const [editingImage, setEditingImage] = useState<{
    detail: AdhocMaintenanceDetail;
    url: string;
  } | null>(null);

  const lightboxSwipe = useHorizontalSwipe({
    enabled: Boolean(lightbox) && !editingImage,
    stopPropagation: true,
    onSwipeRight: () => setLightbox(null),
  });

  const bulkMediaInputRef = useRef<HTMLInputElement | null>(null);
  const [bulkUploading, setBulkUploading] = useState(false);

  const targetLookup = useMemo(() => buildTargetLookup(targets), [targets]);

  const groupedFilterTargets = useMemo(() => groupTargetsByCategory(targets), [targets]);

  const resolveTarget = (item: AdhocMaintenance): SelectableTarget | undefined =>
    findTargetByIdOrName(targets, targetLookup, item.assetId, item.assetName);

  const resolveTargetLabel = (item: AdhocMaintenance): string => {
    const matched = resolveTarget(item);
    return matched ? getTargetListLabel(matched) : item.assetName || '未指定';
  };

  const resolveStaffLabel = (staffId?: string, fallbackName?: string): string => {
    return resolveMultiStaffLabel(staff, staffId, fallbackName);
  };

  const hiddenCount = useMemo(() => {
    if (!canViewHidden) return 0;
    return (
      items.filter((it) => Boolean(it.hidden)).length +
      details.filter((d) => Boolean(d.hidden)).length
    );
  }, [canViewHidden, items, details]);

  const visibleItems = useMemo(
    () => (effectiveShowHidden ? items : items.filter((it) => !it.hidden)),
    [items, effectiveShowHidden]
  );

  const detailsByItemId = useMemo(() => {
    const map = new Map<string, AdhocMaintenanceDetail[]>();
    details.forEach((d) => {
      if (!effectiveShowHidden && d.hidden) return;
      const key = (d.adhocMaintenanceId || '').trim().toLowerCase();
      if (!key) return;
      const arr = map.get(key) || [];
      arr.push(d);
      map.set(key, arr);
    });
    map.forEach((arr, k) => {
      arr.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
      map.set(k, arr);
    });
    return map;
  }, [details, effectiveShowHidden]);

  const getDetailsForItem = (itemId: string): AdhocMaintenanceDetail[] =>
    detailsByItemId.get(itemId.trim().toLowerCase()) || [];

  const statusOptions = useMemo(() => {
    const set = new Set<string>(ADHOC_STATUS_SUGGESTIONS);
    visibleItems.forEach((it) => {
      if (it.status.trim()) set.add(it.status.trim());
    });
    return Array.from(set);
  }, [visibleItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...visibleItems]
      .filter((item) => {
        if (statusFilter !== 'ALL' && item.status.trim() !== statusFilter) return false;
        if (assetFilter !== 'ALL') {
          const matched = resolveTarget(item);
          const resolvedId = matched?.id || item.assetId || '';
          if (!idsEqual(resolvedId, assetFilter)) return false;
        }
        if (!q) return true;
        const matchedTargetForSearch = resolveTarget(item);
        const targetLabel = resolveTargetLabel(item).toLowerCase();
        const targetFullName = (matchedTargetForSearch?.name || '').toLowerCase();
        const targetCat = (matchedTargetForSearch?.category || '').toLowerCase();
        const discovererLabel = resolveStaffLabel(item.discovererStaffId, item.discoverer).toLowerCase();
        const assigneeLabel = resolveStaffLabel(item.assigneeStaffId, item.assignee).toLowerCase();
        const reviewerLabel = resolveStaffLabel(item.reviewerStaffId, item.reviewer).toLowerCase();
        if (
          item.id.toLowerCase().includes(q) ||
          item.status.toLowerCase().includes(q) ||
          targetLabel.includes(q) ||
          targetFullName.includes(q) ||
          targetCat.includes(q) ||
          item.location.toLowerCase().includes(q) ||
          item.condition.toLowerCase().includes(q) ||
          item.findings.toLowerCase().includes(q) ||
          item.foundDate.toLowerCase().includes(q) ||
          discovererLabel.includes(q) ||
          item.maintenancePlace.toLowerCase().includes(q) ||
          assigneeLabel.includes(q) ||
          item.workContent.toLowerCase().includes(q) ||
          reviewerLabel.includes(q) ||
          item.remarks.toLowerCase().includes(q) ||
          item.oneWord.toLowerCase().includes(q)
        ) {
          return true;
        }
        return getDetailsForItem(item.id).some(
          (d) =>
            d.timing.toLowerCase().includes(q) ||
            d.remarks.toLowerCase().includes(q) ||
            (d.mediaName || '').toLowerCase().includes(q)
        );
      });
  }, [visibleItems, detailsByItemId, searchQuery, statusFilter, assetFilter, targets, targetLookup, staff]);

  useEffect(() => {
    if (filteredItems.length === 0) {
      setSelectedId('');
      return;
    }
    if (!filteredItems.some((it) => it.id === selectedId)) {
      setSelectedId(filteredItems[0].id);
    }
  }, [filteredItems, selectedId]);

  const activeItem = useMemo(
    () => filteredItems.find((it) => it.id === selectedId) || null,
    [filteredItems, selectedId]
  );

  const activeDetails = useMemo(
    () => (activeItem ? getDetailsForItem(activeItem.id) : []),
    [activeItem, detailsByItemId]
  );

  const itemReorder = useLongPressReorder({
    enabled: Boolean(onReorderItems) && filteredItems.length > 1,
    onReorder: (fromId, toId) => onReorderItems?.(fromId, toId),
  });

  const detailReorder = useLongPressReorder({
    enabled: Boolean(onReorderDetails && activeItem) && activeDetails.length > 1,
    axis: 'both',
    onReorder: (fromId, toId) => {
      if (activeItem) onReorderDetails?.(activeItem.id, fromId, toId);
    },
  });

  const nextDisplayOrder = useMemo(() => {
    if (activeDetails.length === 0) return 1;
    return Math.max(...activeDetails.map((d) => d.displayOrder || 0)) + 1;
  }, [activeDetails]);

  const addBulkMediaFiles = async (files: File[]) => {
    if (!activeItem || files.length === 0) return;
    setBulkUploading(true);
    try {
      const nowIso = new Date().toISOString();
      const created: AdhocMaintenanceDetail[] = [];
      let order = nextDisplayOrder;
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
          adhocMaintenanceId: activeItem.id,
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
      onBulkAddDetails(created);
    } finally {
      setBulkUploading(false);
    }
  };

  const handleBulkMediaFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await addBulkMediaFiles(files);
  };

  const bulkMediaDrop = useFileDropZone({
    accept: 'image/*,video/*,application/pdf',
    multiple: true,
    disabled: bulkUploading || !activeItem,
    onDropFiles: addBulkMediaFiles,
  });

  const renderFieldCell = (label: string, value: string, mono = false) => (
    <div className="min-w-0">
      <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">{label}</div>
      <div
        className={`mt-0.5 text-xs text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap break-words ${
          mono ? 'font-mono tabular-nums' : ''
        }`}
      >
        {value.trim() ? value : <span className="text-[#A0A5AE] dark:text-[#555B66]">—</span>}
      </div>
    </div>
  );

  return (
    <div className="flex-1 md:flex-none flex flex-col md:flex-row min-h-0 min-w-0 w-full md:h-[calc(100dvh-48px)] md:max-h-[calc(100dvh-48px)] overflow-hidden bg-[#F4F4F2] dark:bg-[#141517]">
      {/* Shared hidden file input for bulk adding ad-hoc detail media */}
      <input
        ref={bulkMediaInputRef}
        type="file"
        accept="image/*,video/*,application/pdf"
        multiple
        onChange={handleBulkMediaFiles}
        className="hidden"
      />

      {/* Left Master List: 整備 */}
      <aside className="flex-1 md:flex-none w-full md:w-[320px] lg:w-[352px] md:h-full shrink-0 bg-[#FAFAF8] dark:bg-[#181A1E] md:border-r border-[#E0E0DB] dark:border-[#2D3138] flex flex-col min-h-0 min-w-0 overflow-hidden">
        <div className="px-3 py-2.5 border-b border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
              整備
            </h1>
            <div className="text-[11px] text-[#7C818A] font-mono tabular-nums">
              {filteredItems.filter((it) => !it.hidden).length} /{' '}
              {items.filter((it) => !it.hidden).length} 件
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {canViewHidden && hiddenCount > 0 && (
              <button
                type="button"
                onClick={() => setShowHidden((prev) => !prev)}
                className={`h-8 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 ${
                  effectiveShowHidden
                    ? 'bg-[#2D5A7B] border-[#2D5A7B] text-white'
                    : 'bg-white dark:bg-[#1C1E22] border-[#E0E0DB] dark:border-[#2D3138] text-[#5A5E66] dark:text-[#A6ACB5]'
                }`}
                title="非表示データを切り替え"
              >
                {effectiveShowHidden ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                <span>非表示 ({hiddenCount})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setEditingItem(null);
                setIsItemModalOpen(true);
              }}
              className="h-9 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#244A66] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新規登録</span>
            </button>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="p-2.5 space-y-2 border-b border-[#E0E0DB] dark:border-[#2D3138]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#7C818A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="対象・整備箇所・状態・担当で検索..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
          </div>
          <div className="grid grid-cols-2 gap-1.5 min-w-0">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="現在状況で絞り込み"
              className="w-full min-w-0 max-w-full h-8 px-2 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-[11px] text-[#1C1E21] dark:text-[#ECEEF0]"
            >
              <option value="ALL">すべての状況</option>
              {statusOptions.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <select
              value={assetFilter}
              onChange={(e) => setAssetFilter(e.target.value)}
              aria-label="対象で絞り込み"
              className="w-full min-w-0 max-w-full h-8 px-2 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-[11px] text-[#1C1E21] dark:text-[#ECEEF0]"
            >
              <option value="ALL">すべての対象</option>
              {groupedFilterTargets.map((group) => (
                <optgroup key={group.category} label={group.category}>
                  {group.items.map((t) => (
                    <option key={t.id} value={t.id}>
                      {getTargetListLabel(t)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        </div>

        {/* Item rows */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-y-contain md:overscroll-auto divide-y divide-[#EAEAE6] dark:divide-[#24272C]">
          {filteredItems.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-xs text-[#7C818A]">該当する整備がありません</p>
              <button
                type="button"
                onClick={() => {
                  setEditingItem(null);
                  setIsItemModalOpen(true);
                }}
                className="h-8 px-3 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
              >
                最初の整備を登録
              </button>
            </div>
          ) : (
            filteredItems.map((it) => {
              const active = it.id === selectedId;
              const matchedTarget = resolveTarget(it);
              const targetLabel = matchedTarget
                ? getTargetListLabel(matchedTarget)
                : it.assetName || '未指定';
              const assigneeLabel = resolveStaffLabel(it.assigneeStaffId, it.assignee);
              const itemDetails = getDetailsForItem(it.id).filter((d) => !d.hidden);
              const detailCount = itemDetails.length;
              const fallbackThumbDetail =
                !it.beforePhotoMediaId && !it.beforePhotoUrl
                  ? itemDetails.find((d) => isDetailImageCandidate(d)) ||
                    itemDetails.find((d) => Boolean(d.mediaId || d.mediaUrl))
                  : undefined;
              const isItemDragging = itemReorder.draggingId === it.id;
              const isItemDragOver =
                itemReorder.dragOverId === it.id && itemReorder.draggingId !== it.id;

              return (
                <div
                  key={it.id}
                  {...itemReorder.getItemProps(it.id)}
                  style={itemReorder.getDragStyle(it.id)}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    if (itemReorder.shouldSuppressClick()) return;
                    setSelectedId(it.id);
                    setMobileDetailOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(it.id);
                      setMobileDetailOpen(true);
                    }
                  }}
                  className={`group w-full text-left px-3 py-2.5 transition-colors flex items-start gap-2 cursor-pointer select-none ${
                    itemReorder.isTouchDragging && isItemDragging
                      ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2] rounded-md'
                      : isItemDragOver
                        ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                        : active
                          ? 'bg-[#EAEAE6] dark:bg-[#24272C]'
                          : 'hover:bg-[#F4F4F2] dark:hover:bg-[#202329]'
                  } ${it.hidden ? 'opacity-65' : ''}`}
                >
                  <MediaThumbnail
                    mediaId={it.beforePhotoMediaId || fallbackThumbDetail?.mediaId}
                    url={it.beforePhotoUrl || fallbackThumbDetail?.mediaUrl}
                    mimeType={
                      it.beforePhotoMediaId || it.beforePhotoUrl
                        ? undefined
                        : fallbackThumbDetail?.mediaMimeType
                    }
                    name={
                      it.beforePhotoMediaId || it.beforePhotoUrl
                        ? undefined
                        : fallbackThumbDetail?.mediaName
                    }
                    alt={it.location || targetLabel}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#5A5E66] dark:text-[#A6ACB5] min-w-0">
                        <TargetAvatar target={matchedTarget} size="xs" />
                        <span className="truncate">{targetLabel}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        <span className={getStatusColorClass(it.status)}>
                          {it.status || '未設定'}
                        </span>
                        {onReorderItems && filteredItems.length > 1 && (
                          <GripVertical className="w-3 h-3 text-[#A0A5AE] dark:text-[#555B66] opacity-50 group-hover:opacity-100" />
                        )}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] flex items-center gap-1.5">
                      <span className="truncate">{it.location || it.condition || '（整備箇所未入力）'}</span>
                      {it.hidden && (
                        <span className="text-[10px] font-medium text-[#9C6615] dark:text-[#D9A14A] shrink-0">
                          非表示
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#7C818A] font-mono tabular-nums">
                      <span>発見 {it.foundDate ? formatShortDate(it.foundDate) : '—'}</span>
                      {(it.maintenanceStartDate || it.maintenanceEndDate) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#2D5A7B] dark:text-[#70A6CE]">
                            予定 {formatScheduleSummary(it.maintenanceStartDate, it.maintenanceEndDate, it.plannedWorkDays)}
                          </span>
                        </>
                      )}
                      {it.completedDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>完了 {formatShortDate(it.completedDate)}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span>詳細 {detailCount}</span>
                    </div>
                    {assigneeLabel && (
                      <div className="mt-1">
                        <StaffChips
                          staff={staff}
                          staffId={it.assigneeStaffId}
                          names={it.assignee}
                          variant="assignee"
                          size="xs"
                        />
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Right Detail Viewport (Desktop inline; Smartphone opens in MobileDetailModal) */}
      {(() => {
        const detailBody = activeItem ? (
          <div className="max-w-5xl mx-auto px-3 sm:px-5 py-3.5 sm:py-4 space-y-5">
            {/* Header Bar (relocated サムネイル to dedicated right slot alongside actions) */}
            <section className="pb-3.5 border-b border-[#E0E0DB] dark:border-[#2D3138] flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                    <TargetAvatar target={resolveTarget(activeItem)} size="xs" />
                    <span>{resolveTargetLabel(activeItem)}</span>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={getStatusColorClass(activeItem.status)}>
                    {activeItem.status || '状況未設定'}
                  </span>
                  {activeItem.hidden && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[11px] font-semibold text-[#9C6615] dark:text-[#D9A14A]">
                        非表示
                      </span>
                    </>
                  )}
                </div>

                <h2 className="text-lg sm:text-xl font-bold tracking-tight text-[#1C1E21] dark:text-[#ECEEF0] leading-snug">
                  {activeItem.location || '（整備箇所未設定）'}
                </h2>

                {activeItem.oneWord && (
                  <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
                    一言: {activeItem.oneWord}
                  </p>
                )}
              </div>

              <div className="flex items-start gap-2.5 shrink-0">
                {(activeItem.beforePhotoMediaId || activeItem.beforePhotoUrl) && (
                  <div className="flex flex-col items-end gap-1">
                    <MediaThumbnail
                      mediaId={activeItem.beforePhotoMediaId}
                      url={activeItem.beforePhotoUrl}
                      alt={`${resolveTargetLabel(activeItem)} サムネイル`}
                      size="lg"
                      onOpen={(url, isVideo) =>
                        setLightbox({
                          url,
                          isVideo,
                          caption: `サムネイル · ${resolveTargetLabel(activeItem)} / ${activeItem.location || ''}`,
                        })
                      }
                    />
                    <span className="text-[10px] text-[#7C818A] inline-flex items-center gap-1">
                      <Star className="w-2.5 h-2.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                      <span>サムネイル</span>
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(activeItem);
                    setIsItemModalOpen(true);
                  }}
                  className="h-9 px-3 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>編集</span>
                </button>
              </div>
            </section>

            {/* All Fields in clean flat surface (3 structured blocks divided by hairlines) */}
            <section className="rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] divide-y divide-[#EAEAE6] dark:divide-[#262A31]">
              {/* Block 1: 発見・異状報告 */}
              <div className="p-3 space-y-2.5">
                <div className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                  発見・異状報告
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {renderFieldCell(
                    '発見日',
                    activeItem.foundDate ? formatShortDate(activeItem.foundDate) : '',
                    true
                  )}
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">発見者</div>
                    <div className="mt-1">
                      <StaffChips
                        staff={staff}
                        staffId={activeItem.discovererStaffId}
                        names={activeItem.discoverer}
                        variant="discoverer"
                        size="sm"
                        empty={<span className="text-xs text-[#A0A5AE] dark:text-[#555B66]">—</span>}
                      />
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">異状メール</div>
                    <label className="mt-1 inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isEmailChecked(activeItem.abnormalityEmail)}
                        onChange={(e) =>
                          onSaveItem(
                            {
                              ...activeItem,
                              abnormalityEmail: e.target.checked ? '送信済' : '未送信',
                              updatedAt: new Date().toISOString(),
                            },
                            false
                          )
                        }
                        className="h-4 w-4 rounded accent-[#2B6B4B] cursor-pointer"
                      />
                      <span
                        className={`text-xs font-medium ${
                          isEmailChecked(activeItem.abnormalityEmail)
                            ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                            : 'text-[#7C818A] dark:text-[#8E95A0]'
                        }`}
                      >
                        {isEmailChecked(activeItem.abnormalityEmail) ? '送信済' : '未送信'}
                      </span>
                      {getEmailExtraNote(activeItem.abnormalityEmail) && (
                        <span className="text-[11px] text-[#7C818A] truncate max-w-[100px]">
                          ({getEmailExtraNote(activeItem.abnormalityEmail)})
                        </span>
                      )}
                    </label>
                  </div>
                  {renderFieldCell('現在状況', activeItem.status)}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                  {renderFieldCell('状態', activeItem.condition)}
                  {renderFieldCell('所見', activeItem.findings)}
                </div>
                {renderFieldCell('異状報告', activeItem.abnormalityReport)}
              </div>

              {/* Block 2: 整備計画・実施 */}
              <div className="p-3 space-y-2.5">
                <div className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                  整備日程・実施内容
                </div>
                {(() => {
                  const legacy = parseLegacyScheduleDates(activeItem.maintenanceSchedule);
                  const dispStart = activeItem.maintenanceStartDate || legacy.startDate || '';
                  const dispEnd = activeItem.maintenanceEndDate || legacy.endDate || '';
                  const dispDays =
                    activeItem.plannedWorkDays !== undefined
                      ? `${activeItem.plannedWorkDays}日`
                      : dispStart && dispEnd
                        ? `${Math.max(1, diffDays(dispStart, dispEnd) + 1)}日`
                        : '';
                  return (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          <span>開始予定日</span>
                        </div>
                        <div className="mt-0.5 text-xs font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                          {dispStart ? (
                            formatShortDate(dispStart)
                          ) : activeItem.maintenanceSchedule ? (
                            <span className="font-sans">{activeItem.maintenanceSchedule}</span>
                          ) : (
                            <span className="text-[#A0A5AE] dark:text-[#555B66]">—</span>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          <span>終了予定日</span>
                        </div>
                        <div className="mt-0.5 text-xs font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                          {dispEnd ? (
                            formatShortDate(dispEnd)
                          ) : (
                            <span className="text-[#A0A5AE] dark:text-[#555B66]">—</span>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          <span>作業日数予定</span>
                        </div>
                        <div className="mt-0.5 text-xs font-mono tabular-nums font-semibold text-[#2D5A7B] dark:text-[#70A6CE]">
                          {dispDays || (
                            <span className="font-normal text-[#A0A5AE] dark:text-[#555B66]">—</span>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3" />
                          <span>整備場所</span>
                        </div>
                        <div className="mt-0.5 text-xs text-[#1C1E21] dark:text-[#ECEEF0] break-words">
                          {activeItem.maintenancePlace.trim() ? (
                            activeItem.maintenancePlace
                          ) : (
                            <span className="text-[#A0A5AE] dark:text-[#555B66]">—</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-0.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">担当</div>
                    <div className="mt-1">
                      <StaffChips
                        staff={staff}
                        staffId={activeItem.assigneeStaffId}
                        names={activeItem.assignee}
                        variant="assignee"
                        size="sm"
                        empty={<span className="text-xs text-[#A0A5AE] dark:text-[#555B66]">—</span>}
                      />
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">確認者</div>
                    <div className="mt-1">
                      <StaffChips
                        staff={staff}
                        staffId={activeItem.reviewerStaffId}
                        names={activeItem.reviewer}
                        variant="reviewer"
                        size="sm"
                        empty={<span className="text-xs text-[#A0A5AE] dark:text-[#555B66]">—</span>}
                      />
                    </div>
                  </div>
                  {renderFieldCell(
                    '完了日',
                    activeItem.completedDate ? formatShortDate(activeItem.completedDate) : '',
                    true
                  )}
                </div>
                <div className="pt-0.5">{renderFieldCell('内容', activeItem.workContent)}</div>
              </div>

              {/* Block 3: 整備報告・備考・一言 */}
              <div className="p-3 space-y-2.5">
                <div className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                  整備報告・備考・一言
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="min-w-0">
                    <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">整備メール</div>
                    <label className="mt-1 inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={isEmailChecked(activeItem.maintenanceEmail)}
                        onChange={(e) =>
                          onSaveItem(
                            {
                              ...activeItem,
                              maintenanceEmail: e.target.checked ? '送信済' : '未送信',
                              updatedAt: new Date().toISOString(),
                            },
                            false
                          )
                        }
                        className="h-4 w-4 rounded accent-[#2B6B4B] cursor-pointer"
                      />
                      <span
                        className={`text-xs font-medium ${
                          isEmailChecked(activeItem.maintenanceEmail)
                            ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                            : 'text-[#7C818A] dark:text-[#8E95A0]'
                        }`}
                      >
                        {isEmailChecked(activeItem.maintenanceEmail) ? '送信済' : '未送信'}
                      </span>
                      {getEmailExtraNote(activeItem.maintenanceEmail) && (
                        <span className="text-[11px] text-[#7C818A] truncate max-w-[100px]">
                          ({getEmailExtraNote(activeItem.maintenanceEmail)})
                        </span>
                      )}
                    </label>
                  </div>
                  {renderFieldCell('整備報告', activeItem.maintenanceReport)}
                  {renderFieldCell('一言', activeItem.oneWord)}
                </div>
                {renderFieldCell('備考', activeItem.remarks)}
              </div>
            </section>

            {/* Child Sheet Section: 整備工程（ガントチャート） */}
            <MaintenanceGanttSection
              parentItem={activeItem}
              processes={processes}
              staff={staff}
              canViewHidden={canViewHidden}
              onSaveProcess={onSaveProcess}
              onDeleteProcess={onDeleteProcess}
            />

            {/* Child Sheet Section: 整備詳細 */}
            <section
              {...bulkMediaDrop.dropZoneProps}
              className={`space-y-2 rounded-lg transition-colors ${
                bulkMediaDrop.isDragging
                  ? 'p-2.5 -m-2.5 bg-[#EDF3F7]/80 dark:bg-[#1E2B36]/80 ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                  : ''
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Paperclip className="w-3.5 h-3.5 text-[#7C818A] shrink-0" />
                  <h3 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                    整備詳細 ({activeDetails.filter((d) => !d.hidden).length})
                  </h3>
                  <span className="text-[10px] text-[#8E95A0] hidden md:inline">
                    · ファイルはドラッグ＆ドロップで追加可
                  </span>
                  {activeDetails.length > 1 && onReorderDetails && (
                    <span className="text-[10px] text-[#8E95A0] hidden sm:inline">
                      · 長押し／ドラッグで並べ替え
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <CameraCaptureButton
                    onCapture={(file) => addBulkMediaFiles([file])}
                    disabled={bulkUploading}
                    label={bulkUploading ? '追加中...' : '写真を撮影'}
                    fileNamePrefix="maintenance_photo"
                    className="text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:underline inline-flex items-center gap-1 disabled:opacity-50 whitespace-nowrap"
                  />
                  <button
                    type="button"
                    disabled={bulkUploading}
                    onClick={() => bulkMediaInputRef.current?.click()}
                    className="text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:underline inline-flex items-center gap-1 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{bulkUploading ? '追加中...' : 'ファイル追加'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDetail(null);
                      setIsDetailModalOpen(true);
                    }}
                    className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>詳細を追加</span>
                  </button>
                </div>
              </div>

              {bulkMediaDrop.isDragging && (
                <div className="py-1.5 px-3 rounded-md bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 text-[11px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] text-center">
                  ここにドロップして写真・動画・PDFを一括追加
                </div>
              )}

              {activeDetails.length === 0 ? (
                <button
                  type="button"
                  onClick={() => bulkMediaInputRef.current?.click()}
                  className={`w-full py-3.5 px-4 rounded-lg border border-dashed text-xs transition-colors flex items-center justify-center gap-1.5 ${
                    bulkMediaDrop.isDragging
                      ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EDF3F7] dark:bg-[#1E2B36] text-[#2D5A7B] dark:text-[#70A6CE]'
                      : 'border-[#D4D4CE] dark:border-[#32363E] text-[#7C818A] dark:text-[#8E95A0] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] hover:text-[#2D5A7B] dark:hover:text-[#70A6CE]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>
                    写真・動画・資料をドラッグ＆ドロップまたはクリックで追加（写真はサムネイル選択や長押しで並べ替え可能）
                  </span>
                </button>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
                  {activeDetails.map((det) => {
                    const canBeThumb = isDetailImageCandidate(det);
                    const isCurrentThumb =
                      canBeThumb &&
                      isDetailMatchingThumbnail(
                        activeItem.beforePhotoMediaId,
                        activeItem.beforePhotoUrl,
                        det
                      );

                    return (
                      <AdhocDetailCard
                        key={det.id}
                        detail={det}
                        canBeThumb={canBeThumb}
                        isCurrentThumb={isCurrentThumb}
                        isDragging={detailReorder.draggingId === det.id}
                        isTouchDragging={detailReorder.isTouchDragging}
                        isDragOver={
                          detailReorder.dragOverId === det.id &&
                          detailReorder.draggingId !== det.id
                        }
                        reorderProps={detailReorder.getItemProps(det.id)}
                        dragStyle={detailReorder.getDragStyle(det.id)}
                        shouldSuppressClick={detailReorder.shouldSuppressClick}
                        onPreview={(targetDet, url, isVideo) =>
                          setLightbox({
                            url,
                            isVideo,
                            detail: targetDet,
                            caption: `#${targetDet.displayOrder} · ${targetDet.timing || 'タイミング未設定'}${
                              targetDet.remarks ? ` — ${targetDet.remarks}` : ''
                            }`,
                          })
                        }
                        onSetThumbnail={(targetDet) =>
                          onSaveItem(
                            {
                              ...activeItem,
                              beforePhotoMediaId: targetDet.mediaId,
                              beforePhotoUrl: targetDet.mediaUrl || undefined,
                              updatedAt: new Date().toISOString(),
                            },
                            false
                          )
                        }
                        onEditImage={
                          onSaveEditedDetailImage
                            ? (targetDet, url) => setEditingImage({ detail: targetDet, url })
                            : undefined
                        }
                        onEditDetail={(targetDet) => {
                          setEditingDetail(targetDet);
                          setIsDetailModalOpen(true);
                        }}
                      />
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : null;

        return (
          <>
            <main className="hidden md:block flex-1 min-w-0 md:h-full md:min-h-0 overflow-y-auto">
              {!activeItem ? (
                <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-3">
                  <Wrench className="w-8 h-8 text-[#A0A5AE] dark:text-[#555B66]" />
                  <p className="text-sm font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
                    整備を選択するか、新しく登録してください
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingItem(null);
                      setIsItemModalOpen(true);
                    }}
                    className="h-9 px-4 rounded-lg bg-[#2D5A7B] hover:bg-[#244A66] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>整備を登録</span>
                  </button>
                </div>
              ) : (
                detailBody
              )}
            </main>

            {(() => {
              const activeIdx = activeItem
                ? filteredItems.findIndex((it) => it.id === activeItem.id)
                : -1;
              const indexSuffix =
                activeIdx >= 0 && filteredItems.length > 1
                  ? ` (${activeIdx + 1}/${filteredItems.length})`
                  : '';
              return (
                <MobileDetailModal
                  isOpen={mobileDetailOpen && Boolean(activeItem)}
                  title={activeItem?.location || '（整備箇所未設定）'}
                  subtitle={
                    activeItem
                      ? `${resolveTargetLabel(activeItem)} · ${activeItem.status || '状況未設定'}${indexSuffix}`
                      : undefined
                  }
                  icon={
                    activeItem ? (
                      <TargetAvatar target={resolveTarget(activeItem)} size="xs" />
                    ) : (
                      <Wrench className="w-4 h-4" />
                    )
                  }
                  onClose={() => setMobileDetailOpen(false)}
                  onSwipeBack={() => {
                    if (activeIdx > 0) {
                      setSelectedId(filteredItems[activeIdx - 1].id);
                    } else {
                      setMobileDetailOpen(false);
                    }
                  }}
                  onSwipeForward={
                    activeIdx >= 0 && activeIdx < filteredItems.length - 1
                      ? () => setSelectedId(filteredItems[activeIdx + 1].id)
                      : undefined
                  }
                >
                  {detailBody}
                </MobileDetailModal>
              );
            })()}
          </>
        );
      })()}

      {/* Modals */}
      <AdhocMaintenanceModal
        isOpen={isItemModalOpen}
        item={editingItem}
        itemDetails={editingItem ? getDetailsForItem(editingItem.id) : []}
        existingItems={items}
        targets={targets}
        defaultTargetCategory={defaultTargetCategory}
        defaultTargetId={pendingCreateTargetId}
        staff={staff}
        canManageHidden={canViewHidden}
        onClose={() => {
          setIsItemModalOpen(false);
          setEditingItem(null);
          setPendingCreateTargetId(null);
        }}
        onSave={(saved, isNew) => {
          onSaveItem(saved, isNew);
          setSelectedId(saved.id);
          setIsItemModalOpen(false);
          setEditingItem(null);
          setPendingCreateTargetId(null);
        }}
        onDelete={(itemId) => {
          onDeleteItem(itemId);
          setIsItemModalOpen(false);
          setEditingItem(null);
          setPendingCreateTargetId(null);
          if (selectedId === itemId) setMobileDetailOpen(false);
        }}
      />

      {activeItem && (
        <AdhocDetailModal
          isOpen={isDetailModalOpen}
          detail={editingDetail}
          parentId={activeItem.id}
          nextDisplayOrder={nextDisplayOrder}
          canManageHidden={canViewHidden}
          onClose={() => {
            setIsDetailModalOpen(false);
            setEditingDetail(null);
          }}
          onSave={(saved, isNew) => {
            onSaveDetail(saved, isNew);
            setIsDetailModalOpen(false);
            setEditingDetail(null);
          }}
          onDelete={(detailId) => {
            onDeleteDetail(detailId);
            setIsDetailModalOpen(false);
            setEditingDetail(null);
          }}
        />
      )}

      {/* Lightbox (matching ProjectAttachmentsPanel) */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-3 sm:p-6"
          onClick={() => setLightbox(null)}
          role="dialog"
          aria-modal="true"
          aria-label="メディア拡大表示"
          {...lightboxSwipe}
        >
          <div
            className="relative max-w-4xl w-full bg-[#181A1E] rounded-xl overflow-hidden border border-[#2D3138]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-[#2D3138]">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-medium text-white truncate">{lightbox.caption}</div>
                {lightbox.detail?.mediaName && (
                  <div className="text-[11px] text-[#A6ACB5] truncate">
                    {lightbox.detail.mediaName}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {lightbox.detail &&
                  activeItem &&
                  !lightbox.isVideo &&
                  isDetailImageCandidate(lightbox.detail) && (
                    <>
                      {(() => {
                        const isThumb = isDetailMatchingThumbnail(
                          activeItem.beforePhotoMediaId,
                          activeItem.beforePhotoUrl,
                          lightbox.detail
                        );
                        return (
                          <button
                            type="button"
                            disabled={isThumb}
                            onClick={() => {
                              if (!lightbox.detail) return;
                              onSaveItem(
                                {
                                  ...activeItem,
                                  beforePhotoMediaId: lightbox.detail.mediaId,
                                  beforePhotoUrl: lightbox.detail.mediaUrl || undefined,
                                  updatedAt: new Date().toISOString(),
                                },
                                false
                              );
                            }}
                            className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap ${
                              isThumb
                                ? 'bg-[#5B96C2]/25 text-[#9CC7E8] cursor-default'
                                : 'bg-[#2D5A7B] hover:bg-[#234763] text-white'
                            }`}
                          >
                            <Star className={`w-3.5 h-3.5 ${isThumb ? 'fill-current' : ''}`} />
                            <span>{isThumb ? 'サムネイル中' : 'サムネに設定'}</span>
                          </button>
                        );
                      })()}
                      {onSaveEditedDetailImage && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!lightbox.detail) return;
                            const target = { detail: lightbox.detail, url: lightbox.url };
                            setLightbox(null);
                            setEditingImage(target);
                          }}
                          className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Crop className="w-3.5 h-3.5" />
                          <span>写真を加工</span>
                        </button>
                      )}
                    </>
                  )}
                {lightbox.detail && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!lightbox.detail) return;
                      const d = lightbox.detail;
                      setLightbox(null);
                      setEditingDetail(d);
                      setIsDetailModalOpen(true);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>詳細編集</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setLightbox(null)}
                  aria-label="閉じる"
                  className="p-1.5 rounded-lg text-[#A6ACB5] hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-3 flex items-center justify-center bg-black/50 max-h-[78vh]">
              {lightbox.isVideo ? (
                <video
                  src={lightbox.url}
                  controls
                  autoPlay
                  className="max-w-full max-h-[74vh] rounded-lg bg-black"
                />
              ) : (
                <img
                  src={lightbox.url}
                  alt={lightbox.caption}
                  referrerPolicy="no-referrer"
                  className="max-w-full max-h-[74vh] object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Image Editor Modal */}
      {editingImage && onSaveEditedDetailImage && (
        <ImageEditorModal
          isOpen
          mediaId={editingImage.detail.mediaId}
          fallbackUrl={editingImage.detail.mediaUrl || editingImage.url}
          fileName={editingImage.detail.mediaName || `adhoc-detail-${editingImage.detail.displayOrder}.jpg`}
          onClose={() => setEditingImage(null)}
          onSave={async (blob, nextName) => {
            await onSaveEditedDetailImage(editingImage.detail, blob, nextName);
            setEditingImage(null);
          }}
        />
      )}
    </div>
  );
};

import React, { useRef, useState } from 'react';
import {
  Crop,
  Download,
  ExternalLink,
  FileText,
  Film,
  ImagePlus,
  Paperclip,
  Plus,
  Star,
  X,
} from 'lucide-react';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { getMediaBlob } from '../services/storage';
import { AttachmentItem } from '../types';
import { formatFileSize, isImageAttachment, useResolvedMediaUrl } from '../utils/statusStyles';
import { CameraCaptureButton } from './CameraCaptureButton';
import { ImageEditorModal } from './ImageEditorModal';

interface ProjectAttachmentsPanelProps {
  title?: string;
  emptyText?: string;
  attachments: AttachmentItem[];
  thumbnailMediaId?: string;
  thumbnailUrl?: string;
  onManageAttachments?: () => void;
  onQuickAddFiles?: (files: File[]) => Promise<void> | void;
  onSetThumbnail?: (item: AttachmentItem) => void;
  onSaveEditedImage?: (item: AttachmentItem, blob: Blob, nextFileName: string) => Promise<void> | void;
}

const AttachmentCard: React.FC<{
  item: AttachmentItem;
  isThumbnail: boolean;
  onPreview: (item: AttachmentItem, url: string | null) => void;
  onSetThumbnail?: (item: AttachmentItem) => void;
  onEdit?: (item: AttachmentItem) => void;
}> = ({ item, isThumbnail, onPreview, onSetThumbnail, onEdit }) => {
  const mediaUrl = useResolvedMediaUrl(
    item.staticUrl ? undefined : item.id,
    item.staticUrl || item.driveUrl
  );
  const isImg = isImageAttachment(item);

  const handleDownload = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const rec = await getMediaBlob(item.id);
    if (rec?.blob) {
      const url = URL.createObjectURL(rec.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = item.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else if (mediaUrl) {
      const a = document.createElement('a');
      a.href = mediaUrl;
      a.download = item.name;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.click();
    }
  };

  return (
    <div
      onClick={() => onPreview(item, mediaUrl)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onPreview(item, mediaUrl);
        }
      }}
      className="group flex flex-col gap-2 p-2 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] hover:border-[#C5C5BD] dark:hover:border-[#3F4550] transition-colors cursor-pointer text-left"
    >
      <div className="flex items-start gap-2.5">
        <div className="w-14 h-14 aspect-square rounded-md bg-[#EAEAE6] dark:bg-[#24272C] shrink-0 overflow-hidden flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] border border-[#E0E0DB] dark:border-[#2D3138]">
          {isImg && mediaUrl ? (
            <img
              src={mediaUrl}
              alt={item.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : item.kind === 'video' ? (
            <Film className="w-5 h-5" />
          ) : (
            <FileText className="w-5 h-5" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-1.5">
            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
              {item.name}
            </div>
            <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
              {item.driveUrl && (
                <a
                  href={item.driveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Googleドライブで開く"
                  className="p-1 rounded text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={handleDownload}
                aria-label="ダウンロード"
                className="p-1 rounded text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-white"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {item.description ? (
            <p className="mt-0.5 text-xs text-[#5A5E66] dark:text-[#A6ACB5] line-clamp-2 leading-snug">
              {item.description}
            </p>
          ) : (
            <p className="mt-0.5 text-[11px] text-[#8E939B]">説明なし</p>
          )}

          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
            <span className="font-mono tabular-nums">{formatFileSize(item.size)}</span>
            <span aria-hidden="true">·</span>
            <span>{item.synced ? 'Drive同期済' : '端末保存'}</span>
          </div>
        </div>
      </div>

      {/* Explicit quick actions for images */}
      {isImg && (onSetThumbnail || onEdit) && (
        <div
          className="flex items-center gap-1.5 pt-1.5 border-t border-[#ECECE8] dark:border-[#262A31]"
          onClick={(e) => e.stopPropagation()}
        >
          {onSetThumbnail && (
            <button
              type="button"
              onClick={() => onSetThumbnail(item)}
              className={`flex-1 h-7 px-2 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                isThumbnail
                  ? 'bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517]'
                  : 'bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-[#5A5E66] dark:text-[#A6ACB5]'
              }`}
            >
              <Star className={`w-3 h-3 ${isThumbnail ? 'fill-current' : ''}`} />
              <span>{isThumbnail ? 'サムネ設定中' : 'サムネに設定'}</span>
            </button>
          )}
          {onEdit && (
            <button
              type="button"
              onClick={() => onEdit(item)}
              className="h-7 px-2.5 rounded-md bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-[11px] font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center justify-center gap-1 transition-colors"
            >
              <Crop className="w-3 h-3" />
              <span>編集</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export const ProjectAttachmentsPanel: React.FC<ProjectAttachmentsPanelProps> = ({
  title = 'メディア・関連ファイル',
  emptyText = '写真・動画・PDF等の関連ファイルを添付（写真はサムネイル選択やトリミング・回転・矢印・丸印の編集が可能）',
  attachments,
  thumbnailMediaId,
  thumbnailUrl,
  onManageAttachments,
  onQuickAddFiles,
  onSetThumbnail,
  onSaveEditedImage,
}) => {
  const [preview, setPreview] = useState<{ item: AttachmentItem; url: string | null } | null>(null);
  const [editingItem, setEditingItem] = useState<AttachmentItem | null>(null);
  const quickInputRef = useRef<HTMLInputElement>(null);

  const isAttachmentThumbnail = (item: AttachmentItem): boolean => {
    if (item.staticUrl) {
      return !thumbnailMediaId && thumbnailUrl === item.staticUrl;
    }
    if (thumbnailMediaId && thumbnailMediaId === item.id) return true;
    if (!thumbnailMediaId && item.driveUrl && thumbnailUrl === item.driveUrl) return true;
    return false;
  };

  const handleQuickFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !onQuickAddFiles) return;
    await onQuickAddFiles(files);
  };

  const { isDragging, dropZoneProps } = useFileDropZone({
    accept: 'image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv',
    multiple: true,
    disabled: !onQuickAddFiles,
    onDropFiles: async (files) => {
      if (onQuickAddFiles && files.length > 0) {
        await onQuickAddFiles(files);
      }
    },
  });

  return (
    <section
      {...dropZoneProps}
      className={`space-y-2 rounded-lg transition-colors ${
        isDragging
          ? 'p-2.5 -m-2.5 bg-[#EDF3F7]/80 dark:bg-[#1E2B36]/80 ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
          : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
          <span>{title}</span>
          <span className="text-[#7C818A] tabular-nums">({attachments.length})</span>
          {onQuickAddFiles && (
            <span className="hidden md:inline font-normal text-[10px] text-[#8E95A0]">
              · ドラッグ＆ドロップで追加可
            </span>
          )}
        </h2>

        <div className="flex items-center gap-1">
          {onQuickAddFiles && (
            <>
              <CameraCaptureButton
                onCapture={async (file) => {
                  await onQuickAddFiles([file]);
                }}
                label="写真を撮影"
                fileNamePrefix="attachment_photo"
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] transition-colors whitespace-nowrap"
              />
              <button
                type="button"
                onClick={() => quickInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] transition-colors whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>ファイル追加</span>
              </button>
              <input
                ref={quickInputRef}
                type="file"
                multiple
                accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
                onChange={handleQuickFileChange}
                className="hidden"
              />
            </>
          )}

          {onManageAttachments && (
            <button
              type="button"
              onClick={onManageAttachments}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>管理</span>
            </button>
          )}
        </div>
      </div>

      {isDragging && (
        <div className="py-1.5 px-3 rounded-md bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 text-[11px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] text-center">
          ここにドロップしてファイルを追加
        </div>
      )}

      {attachments.length === 0 ? (
        <button
          type="button"
          onClick={() => (onQuickAddFiles ? quickInputRef.current?.click() : onManageAttachments?.())}
          className={`w-full py-2.5 px-3 rounded-lg border border-dashed text-xs transition-colors text-center ${
            isDragging
              ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EDF3F7] dark:bg-[#1E2B36] text-[#2D5A7B] dark:text-[#70A6CE]'
              : 'border-[#D4D4CE] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#181A1E] hover:bg-[#F0F0EC] dark:hover:bg-[#202329] text-[#7C818A] dark:text-[#8E95A0]'
          }`}
        >
          {emptyText}
          {onQuickAddFiles && (
            <span className="hidden md:inline">（ドラッグ＆ドロップ対応）</span>
          )}
        </button>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
          {attachments.map((att) => (
            <AttachmentCard
              key={att.id}
              item={att}
              isThumbnail={isAttachmentThumbnail(att)}
              onPreview={(item, url) => setPreview({ item, url })}
              onSetThumbnail={onSetThumbnail}
              onEdit={onSaveEditedImage ? (item) => setEditingItem(item) : undefined}
            />
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {preview && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setPreview(null)}
        >
          <div
            className="max-w-3xl w-full bg-[#1C1E22] rounded-xl overflow-hidden border border-[#2D3138]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 flex items-center justify-between gap-3 border-b border-[#2D3138] text-[#ECEEF0]">
              <span className="text-xs font-medium truncate">{preview.item.name}</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {isImageAttachment(preview.item) && onSetThumbnail && (
                  <button
                    type="button"
                    onClick={() => onSetThumbnail(preview.item)}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      isAttachmentThumbnail(preview.item)
                        ? 'bg-[#2D5A7B] text-white'
                        : 'bg-[#24272C] hover:bg-[#2E323A] text-[#D4D8DF]'
                    }`}
                  >
                    <Star
                      className={`w-3.5 h-3.5 ${
                        isAttachmentThumbnail(preview.item) ? 'fill-current' : ''
                      }`}
                    />
                    <span>
                      {isAttachmentThumbnail(preview.item) ? 'サムネイル中' : 'サムネに設定'}
                    </span>
                  </button>
                )}
                {isImageAttachment(preview.item) && onSaveEditedImage && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = preview.item;
                      setPreview(null);
                      setEditingItem(target);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#5B96C2] hover:bg-[#70A6CE] text-xs font-semibold text-[#141517] inline-flex items-center gap-1.5"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    <span>写真を編集</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="p-1.5 rounded-lg hover:bg-[#2E323A]"
                  aria-label="プレビューを閉じる"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 flex items-center justify-center bg-[#141517] min-h-[240px] max-h-[68vh]">
              {isImageAttachment(preview.item) && preview.url ? (
                <img
                  src={preview.url}
                  alt={preview.item.name}
                  referrerPolicy="no-referrer"
                  className="max-h-[62vh] w-auto object-contain rounded"
                />
              ) : preview.item.kind === 'video' && preview.url ? (
                <video
                  src={preview.url}
                  controls
                  playsInline
                  className="max-h-[62vh] w-full rounded"
                />
              ) : (
                <div className="text-center py-8 text-[#A6ACB5] text-xs space-y-3">
                  <FileText className="w-10 h-10 mx-auto text-[#7C818A]" />
                  <p>このファイル形式はダウンロードまたはGoogleドライブから確認できます。</p>
                </div>
              )}
            </div>
            {preview.item.description && (
              <div className="px-4 py-3 border-t border-[#2D3138] text-xs text-[#D4D8DF] whitespace-pre-wrap leading-relaxed">
                {preview.item.description}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Photo Editor Modal */}
      {editingItem && onSaveEditedImage && (
        <ImageEditorModal
          isOpen={Boolean(editingItem)}
          mediaId={editingItem.staticUrl ? undefined : editingItem.id}
          fallbackUrl={editingItem.staticUrl || editingItem.driveUrl}
          fileName={editingItem.name}
          onClose={() => setEditingItem(null)}
          onSave={async (blob, nextFileName) => {
            await onSaveEditedImage(editingItem, blob, nextFileName);
            setEditingItem(null);
          }}
        />
      )}
    </section>
  );
};

import React, { useRef, useState } from 'react';
import {
  Crop,
  Download,
  ExternalLink,
  FileText,
  Film,
  Paperclip,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { getMediaBlob, saveMediaBlob } from '../services/storage';
import { AttachmentItem } from '../types';
import { formatFileSize, isImageAttachment, useResolvedMediaUrl } from '../utils/statusStyles';
import { CameraCaptureButton } from './CameraCaptureButton';
import { ImageEditorModal } from './ImageEditorModal';

interface EntityAttachmentsEditorProps {
  idPrefix: string;
  attachments: AttachmentItem[];
  thumbnailMediaId?: string;
  thumbnailUrl?: string;
  onChangeAttachments: (next: AttachmentItem[]) => void;
  onSelectThumbnail?: (mediaId: string | undefined, url: string | undefined) => void;
  onTrackTempMediaId?: (mediaId: string) => void;
  onQueueDeleteMediaId?: (mediaId: string) => void;
}

const AttachmentEditorRow: React.FC<{
  item: AttachmentItem;
  isThumbnail: boolean;
  onPreview: (item: AttachmentItem, url: string | null) => void;
  onUpdateDescription: (id: string, description: string) => void;
  onSetThumbnail?: (item: AttachmentItem) => void;
  onEditImage: (item: AttachmentItem) => void;
  onRemove: (item: AttachmentItem) => void;
}> = ({
  item,
  isThumbnail,
  onPreview,
  onUpdateDescription,
  onSetThumbnail,
  onEditImage,
  onRemove,
}) => {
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
    <div className="p-2 rounded-lg bg-[#FAFAF8] dark:bg-[#181A1E] border border-[#E0E0DB] dark:border-[#2D3138] space-y-1.5">
      <div className="flex items-start gap-2">
        <button
          type="button"
          onClick={() => onPreview(item, mediaUrl)}
          className="w-11 h-11 aspect-square rounded-md overflow-hidden shrink-0 bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] hover:opacity-90"
          title="プレビュー"
        >
          {isImg && mediaUrl ? (
            <img
              src={mediaUrl}
              alt={item.name}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          ) : item.kind === 'video' ? (
            <Film className="w-4 h-4" />
          ) : (
            <FileText className="w-4 h-4" />
          )}
        </button>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => onPreview(item, mediaUrl)}
              className="text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] truncate hover:underline text-left"
            >
              {item.name}
            </button>
            <div className="flex items-center gap-0.5 shrink-0">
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
              <button
                type="button"
                onClick={() => onRemove(item)}
                aria-label={`${item.name}を削除`}
                className="p-1 rounded text-[#7C818A] hover:text-[#C43E3E] dark:hover:text-[#E06C6C]"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
            <span className="tabular-nums">{formatFileSize(item.size)}</span>
            <span aria-hidden="true">·</span>
            <span>{item.synced ? 'Drive同期済' : '端末保存'}</span>
            {isImg && onSetThumbnail && (
              <button
                type="button"
                onClick={() => onSetThumbnail(item)}
                className={`ml-auto h-6 px-1.5 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
                  isThumbnail
                    ? 'bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517]'
                    : 'bg-[#EAEAE6] dark:bg-[#24272C] text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white'
                }`}
              >
                <Star className={`w-3 h-3 ${isThumbnail ? 'fill-current' : ''}`} />
                <span>{isThumbnail ? 'サムネ中' : 'サムネに設定'}</span>
              </button>
            )}
            {isImg && (
              <button
                type="button"
                onClick={() => onEditImage(item)}
                className="h-6 px-1.5 rounded bg-[#EAEAE6] dark:bg-[#24272C] text-[11px] font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#DFDFDA] dark:hover:bg-[#2F343D] inline-flex items-center gap-1 transition-colors"
              >
                <Crop className="w-3 h-3" />
                <span>編集</span>
              </button>
            )}
          </div>
        </div>
      </div>

      <input
        type="text"
        value={item.description || ''}
        onChange={(e) => onUpdateDescription(item.id, e.target.value)}
        placeholder="ファイルの説明・メモ（任意）"
        className="w-full h-7 px-2 rounded bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
      />
    </div>
  );
};

export const EntityAttachmentsEditor: React.FC<EntityAttachmentsEditorProps> = ({
  idPrefix,
  attachments,
  thumbnailMediaId,
  thumbnailUrl,
  onChangeAttachments,
  onSelectThumbnail,
  onTrackTempMediaId,
  onQueueDeleteMediaId,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ item: AttachmentItem; url: string | null } | null>(null);
  const [editingItem, setEditingItem] = useState<AttachmentItem | null>(null);

  const isThumb = (item: AttachmentItem): boolean => {
    if (item.staticUrl) return !thumbnailMediaId && thumbnailUrl === item.staticUrl;
    if (thumbnailMediaId && thumbnailMediaId === item.id) return true;
    if (!thumbnailMediaId && item.driveUrl && thumbnailUrl === item.driveUrl) return true;
    return false;
  };

  const addFiles = async (files: File[]) => {
    if (files.length === 0) return;

    const added: AttachmentItem[] = [];
    for (const file of files) {
      const id = `${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const mime = file.type || 'application/octet-stream';
      const kind: AttachmentItem['kind'] = mime.startsWith('image/')
        ? 'image'
        : mime.startsWith('video/')
          ? 'video'
          : 'file';

      await saveMediaBlob({
        id,
        name: file.name,
        mimeType: mime,
        size: file.size,
        blob: file,
        createdAt: new Date().toISOString(),
      });
      onTrackTempMediaId?.(id);

      added.push({
        id,
        name: file.name,
        description: '',
        mimeType: mime,
        size: file.size,
        kind,
        createdAt: new Date().toISOString(),
        synced: false,
      });
    }

    const next = [...attachments, ...added];
    onChangeAttachments(next);

    // If no thumbnail is set yet, auto-set the first newly uploaded image as thumbnail
    if (!thumbnailMediaId && !thumbnailUrl && onSelectThumbnail) {
      const firstImg = added.find((item) => isImageAttachment(item));
      if (firstImg) {
        onSelectThumbnail(firstImg.id, undefined);
      }
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    await addFiles(files);
  };

  const { isDragging, dropZoneProps } = useFileDropZone({
    accept: 'image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv',
    multiple: true,
    onDropFiles: addFiles,
  });

  const handleSetThumbnail = (item: AttachmentItem) => {
    if (!onSelectThumbnail) return;
    if (item.staticUrl) {
      onSelectThumbnail(undefined, item.staticUrl);
    } else {
      onSelectThumbnail(item.id, item.driveUrl);
    }
  };

  const handleSaveEditedImage = async (item: AttachmentItem, blob: Blob, nextFileName: string) => {
    const newId = `${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const nowIso = new Date().toISOString();
    await saveMediaBlob({
      id: newId,
      name: nextFileName,
      mimeType: blob.type || 'image/jpeg',
      size: blob.size,
      blob,
      createdAt: nowIso,
    });
    onTrackTempMediaId?.(newId);

    const wasThumb = isThumb(item);
    if (!item.staticUrl) {
      onQueueDeleteMediaId?.(item.id);
    }

    const next = attachments.map((att) =>
      att.id === item.id
        ? {
            ...att,
            id: newId,
            name: nextFileName,
            mimeType: blob.type || 'image/jpeg',
            size: blob.size,
            kind: 'image' as const,
            staticUrl: undefined,
            driveFileId: undefined,
            driveUrl: undefined,
            synced: false,
            createdAt: nowIso,
          }
        : att
    );
    onChangeAttachments(next);

    if (wasThumb && onSelectThumbnail) {
      onSelectThumbnail(newId, undefined);
    }
    setEditingItem(null);
  };

  const handleRemove = (item: AttachmentItem) => {
    const wasThumb = isThumb(item);
    if (!item.staticUrl) {
      onQueueDeleteMediaId?.(item.id);
    }
    const next = attachments.filter((att) => att.id !== item.id);
    onChangeAttachments(next);
    if (wasThumb && onSelectThumbnail) {
      const fallbackImg = next.find((att) => isImageAttachment(att));
      if (fallbackImg) {
        onSelectThumbnail(
          fallbackImg.staticUrl ? undefined : fallbackImg.id,
          fallbackImg.staticUrl || fallbackImg.driveUrl
        );
      } else {
        onSelectThumbnail(undefined, undefined);
      }
    }
  };

  return (
    <div
      {...dropZoneProps}
      className={`space-y-2 rounded-lg transition-colors ${
        isDragging
          ? 'p-2 -m-2 bg-[#EDF3F7]/80 dark:bg-[#1E2B36]/80 ring-2 ring-dashed ring-[#2D5A7B] dark:ring-[#5B96C2]'
          : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1.5">
          <Paperclip className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
          <span>添付ファイル・メディア</span>
          <span className="text-[11px] text-[#7C818A] tabular-nums">({attachments.length}件)</span>
          <span className="hidden md:inline text-[10px] text-[#8E95A0]">
            · ドラッグ＆ドロップ可
          </span>
        </label>
        <div className="flex items-center gap-1.5 shrink-0">
          <CameraCaptureButton
            onCapture={(file) => addFiles([file])}
            label="写真を撮影"
            fileNamePrefix={idPrefix}
            className="h-7 px-2.5 rounded-md bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="h-7 px-2.5 rounded-md bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>ファイル追加</span>
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv"
          onChange={handleFilesSelected}
          className="hidden"
        />
      </div>

      {isDragging && (
        <div className="py-1.5 px-3 rounded-md bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 text-[11px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] text-center">
          ここにドロップしてファイルを追加
        </div>
      )}

      {attachments.length === 0 ? (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className={`w-full py-2.5 px-3 rounded-lg border border-dashed text-xs transition-colors text-center ${
            isDragging
              ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EDF3F7] dark:bg-[#1E2B36] text-[#2D5A7B] dark:text-[#70A6CE]'
              : 'border-[#D4D4CE] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#181A1E] hover:bg-[#F0F0EC] dark:hover:bg-[#202329] text-[#7C818A] dark:text-[#8E95A0]'
          }`}
        >
          写真・動画・PDF・資料をドラッグ＆ドロップまたはクリックで複数登録できます
        </button>
      ) : (
        <div className="space-y-1.5">
          {attachments.map((att) => (
            <AttachmentEditorRow
              key={att.id}
              item={att}
              isThumbnail={isThumb(att)}
              onPreview={(item, url) => setPreview({ item, url })}
              onUpdateDescription={(id, description) =>
                onChangeAttachments(
                  attachments.map((a) => (a.id === id ? { ...a, description } : a))
                )
              }
              onSetThumbnail={onSelectThumbnail ? handleSetThumbnail : undefined}
              onEditImage={(item) => setEditingItem(item)}
              onRemove={handleRemove}
            />
          ))}
        </div>
      )}

      {preview && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-3"
          onClick={() => setPreview(null)}
        >
          <div
            className="max-w-3xl w-full bg-[#1C1E22] rounded-lg overflow-hidden border border-[#2D3138]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-3 py-2 flex items-center justify-between gap-2 border-b border-[#2D3138] text-[#ECEEF0]">
              <span className="text-xs font-medium truncate">{preview.item.name}</span>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="p-1 rounded hover:bg-[#2E323A]"
                aria-label="閉じる"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 flex items-center justify-center bg-[#141517] min-h-[220px] max-h-[68vh]">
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
                <div className="text-center py-6 text-[#A6ACB5] text-xs space-y-2">
                  <FileText className="w-9 h-9 mx-auto text-[#7C818A]" />
                  <p>このファイル形式はダウンロードまたはGoogleドライブから確認できます。</p>
                </div>
              )}
            </div>
            {preview.item.description && (
              <div className="px-3 py-2 border-t border-[#2D3138] text-xs text-[#D4D8DF] whitespace-pre-wrap">
                {preview.item.description}
              </div>
            )}
          </div>
        </div>
      )}

      {editingItem && (
        <ImageEditorModal
          isOpen={Boolean(editingItem)}
          mediaId={editingItem.staticUrl ? undefined : editingItem.id}
          fallbackUrl={editingItem.staticUrl || editingItem.driveUrl}
          fileName={editingItem.name}
          onClose={() => setEditingItem(null)}
          onSave={async (blob, nextFileName) => {
            await handleSaveEditedImage(editingItem, blob, nextFileName);
          }}
        />
      )}
    </div>
  );
};

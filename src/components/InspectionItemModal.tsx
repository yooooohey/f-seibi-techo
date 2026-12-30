import React, { useEffect, useRef, useState } from 'react';
import { Crop, Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import { deleteMediaBlob, saveMediaBlob } from '../services/storage';
import {
  formatInspectionAssetIds,
  INSPECTION_CATEGORY_SUGGESTIONS,
  INSPECTION_TIMING_SUGGESTIONS,
  InspectionItem,
  parseInspectionAssetIds,
} from '../types';
import { isUnresolvedDriveRef } from '../utils/driveUrl';
import { useResolvedMediaUrl } from '../utils/statusStyles';
import {
  SelectableTarget,
  TARGET_CATEGORIES,
} from '../utils/targets';
import { CameraCaptureButton } from './CameraCaptureButton';
import { ImageEditorModal } from './ImageEditorModal';
import { ModalActionFooter, ModalActionHeader } from './ModalActionHeader';
import { TargetAvatar } from './TargetAvatar';

interface InspectionItemModalProps {
  isOpen: boolean;
  item: InspectionItem | null;
  targets: SelectableTarget[];
  defaultAssetId?: string;
  timingOptions?: string[];
  categoryOptions?: string[];
  canManageHidden?: boolean;
  onClose: () => void;
  onSave: (item: InspectionItem, isNew: boolean) => void;
  onDelete: (itemId: string) => void;
}

type ImageSlot = 'diagram' | 'reference';

const ImageSlotBox: React.FC<{
  label: string;
  helper: string;
  mediaId?: string;
  url?: string;
  onPickFile: (file: File) => void;
  onEdit: () => void;
  onClear: () => void;
}> = ({ label, helper, mediaId, url, onPickFile, onEdit, onClear }) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const resolved = useResolvedMediaUrl(mediaId, url);
  const [failed, setFailed] = useState(false);
  const hasImage = Boolean(mediaId || url);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const { isDragging, dropZoneProps } = useFileDropZone({
    accept: 'image/*',
    multiple: false,
    onDropFiles: (files) => {
      if (files[0]) onPickFile(files[0]);
    },
  });

  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">{label}</label>
      <div
        {...dropZoneProps}
        className={`p-2.5 rounded-xl border space-y-2 transition-colors ${
          isDragging
            ? 'bg-[#EDF3F7] dark:bg-[#1E2B36] border-[#2D5A7B] dark:border-[#5B96C2] ring-1 ring-[#2D5A7B] dark:ring-[#5B96C2]'
            : 'bg-[#FAFAF8] dark:bg-[#181A1E] border-[#E0E0DB] dark:border-[#2D3138]'
        }`}
      >
        <div
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`w-full aspect-[4/3] rounded-lg overflow-hidden border flex items-center justify-center text-[#7C818A] cursor-pointer transition-colors ${
            isDragging
              ? 'bg-[#EDF3F7] dark:bg-[#1E2B36] border-dashed border-[#2D5A7B] dark:border-[#5B96C2]'
              : 'bg-[#EAEAE6] dark:bg-[#24272C] border-[#E0E0DB] dark:border-[#323740]'
          }`}
        >
          {resolved && !failed ? (
            <img
              src={resolved}
              alt={label}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="w-full h-full object-contain bg-white dark:bg-[#141517]"
            />
          ) : (
            <div className="flex flex-col items-center gap-1 px-2 text-center">
              <ImageIcon className="w-6 h-6" />
              <span className="text-[11px]">
                {isDragging ? 'ここにドロップして登録' : helper}
              </span>
              <span className="hidden md:inline text-[10px] text-[#8E95A0]">
                ドラッグ＆ドロップまたはクリックで選択
              </span>
              {url && isUnresolvedDriveRef(url) && (
                <span className="text-[10px] font-mono text-[#9C6615] dark:text-[#D9A14A] break-all line-clamp-2">
                  ドライブ照合待ち: {url}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <CameraCaptureButton
            onCapture={onPickFile}
            label="写真を撮影"
            fileNamePrefix="inspection_item"
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] inline-flex items-center gap-1 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{hasImage ? '変更' : '画像を選択'}</span>
          </button>
          {hasImage && (
            <>
              <button
                type="button"
                onClick={onEdit}
                className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] inline-flex items-center gap-1 transition-colors"
              >
                <Crop className="w-3.5 h-3.5" />
                <span>編集</span>
              </button>
              <button
                type="button"
                onClick={onClear}
                aria-label={`${label}を解除`}
                className="h-8 px-2 rounded-lg text-xs text-[#7C818A] hover:text-[#C43E3E] hover:bg-[#FDF2F2] dark:hover:bg-[#2B1D1F] inline-flex items-center gap-1 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>解除</span>
              </button>
            </>
          )}
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) onPickFile(file);
            }}
            className="hidden"
          />
        </div>
      </div>
    </div>
  );
};

export const InspectionItemModal: React.FC<InspectionItemModalProps> = ({
  isOpen,
  item,
  targets,
  defaultAssetId = '',
  timingOptions,
  categoryOptions,
  canManageHidden = false,
  onClose,
  onSave,
  onDelete,
}) => {
  const effectiveTimingOptions =
    timingOptions && timingOptions.length > 0 ? timingOptions : INSPECTION_TIMING_SUGGESTIONS;
  const effectiveCategoryOptions =
    categoryOptions && categoryOptions.length > 0
      ? categoryOptions
      : INSPECTION_CATEGORY_SUGGESTIONS;
  const isNew = !item;

  const [timing, setTiming] = useState('');
  const [selectedAssetIds, setSelectedAssetIds] = useState<string[]>([]);
  const [category, setCategory] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [checkPoint, setCheckPoint] = useState('');
  const [diagramMediaId, setDiagramMediaId] = useState<string | undefined>(undefined);
  const [diagramUrl, setDiagramUrl] = useState<string | undefined>(undefined);
  const [referenceMediaId, setReferenceMediaId] = useState<string | undefined>(undefined);
  const [referenceUrl, setReferenceUrl] = useState<string | undefined>(undefined);
  const [remarks, setRemarks] = useState('');
  const [editingSlot, setEditingSlot] = useState<ImageSlot | null>(null);

  const sessionTempMediaIdsRef = useRef<string[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setEditingSlot(null);
    sessionTempMediaIdsRef.current = [];

    if (item) {
      setTiming(item.timing || '');
      setSelectedAssetIds(parseInspectionAssetIds(item.assetId));
      setCategory(item.category || '');
      setTitle(item.title || '');
      setContent(item.content || '');
      setCheckPoint(item.checkPoint || '');
      setDiagramMediaId(item.diagramMediaId);
      setDiagramUrl(item.diagramUrl);
      setReferenceMediaId(item.referenceMediaId);
      setReferenceUrl(item.referenceUrl);
      setRemarks(item.remarks || '');
    } else {
      setTiming('出航前（毎日）');
      setSelectedAssetIds(parseInspectionAssetIds(defaultAssetId));
      setCategory('');
      setTitle('');
      setContent('');
      setCheckPoint('');
      setDiagramMediaId(undefined);
      setDiagramUrl(undefined);
      setReferenceMediaId(undefined);
      setReferenceUrl(undefined);
      setRemarks('');
    }
  }, [isOpen, item, defaultAssetId]);

  const cleanupTempBlobs = (keepIds: Array<string | undefined>) => {
    const keep = new Set(keepIds.filter(Boolean) as string[]);
    const ids = sessionTempMediaIdsRef.current;
    sessionTempMediaIdsRef.current = [];
    ids.forEach((id) => {
      if (!keep.has(id)) {
        deleteMediaBlob(id).catch(() => {});
      }
    });
  };

  const handleClose = () => {
    cleanupTempBlobs([item?.diagramMediaId, item?.referenceMediaId]);
    onClose();
  };

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen && !editingSlot,
    stopPropagation: true,
    onSwipeRight: handleClose,
  });

  if (!isOpen) return null;

  const selectedSet = new Set(selectedAssetIds);
  const knownTargetIds = new Set(targets.map((t) => t.id));
  const categoryGroups = TARGET_CATEGORIES.map((category) => {
    const items = targets.filter(
      (t) => t.category === category && (!t.hidden || selectedSet.has(t.id))
    );
    const visibleIds = items.filter((t) => !t.hidden).map((t) => t.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
    return { category, items, visibleIds, allSelected };
  }).filter((g) => g.items.length > 0);
  const unknownTargetIds = selectedAssetIds.filter((id) => !knownTargetIds.has(id));

  const toggleTargetId = (id: string) => {
    setSelectedAssetIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id]
    );
  };

  const toggleCategoryTargets = (visibleIds: string[]) => {
    if (visibleIds.length === 0) return;
    const allSelected = visibleIds.every((id) => selectedSet.has(id));
    setSelectedAssetIds((prev) => {
      if (allSelected) {
        const removeSet = new Set(visibleIds);
        return prev.filter((id) => !removeSet.has(id));
      }
      const next = [...prev];
      visibleIds.forEach((id) => {
        if (!next.includes(id)) next.push(id);
      });
      return next;
    });
  };


  const handleUploadSlot = async (slot: ImageSlot, file: File) => {
    const newId = `insp-${slot}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: file.name,
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      blob: file,
      createdAt: new Date().toISOString(),
    });
    sessionTempMediaIdsRef.current.push(newId);
    if (slot === 'diagram') {
      setDiagramMediaId(newId);
      setDiagramUrl(undefined);
    } else {
      setReferenceMediaId(newId);
      setReferenceUrl(undefined);
    }
  };

  const handleSaveEditedSlot = async (blob: Blob, nextFileName: string) => {
    if (!editingSlot) return;
    const newId = `insp-${editingSlot}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: nextFileName,
      mimeType: blob.type || 'image/jpeg',
      size: blob.size,
      blob,
      createdAt: new Date().toISOString(),
    });
    sessionTempMediaIdsRef.current.push(newId);
    if (editingSlot === 'diagram') {
      setDiagramMediaId(newId);
      setDiagramUrl(undefined);
    } else {
      setReferenceMediaId(newId);
      setReferenceUrl(undefined);
    }
    setEditingSlot(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;

    const nowIso = new Date().toISOString();
    cleanupTempBlobs([diagramMediaId, referenceMediaId]);
    if (item?.diagramMediaId && item.diagramMediaId !== diagramMediaId) {
      deleteMediaBlob(item.diagramMediaId).catch(() => {});
    }
    if (item?.referenceMediaId && item.referenceMediaId !== referenceMediaId) {
      deleteMediaBlob(item.referenceMediaId).catch(() => {});
    }

    onSave(
      {
        id: item?.id || `insp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timing: timing.trim(),
        assetId: formatInspectionAssetIds(selectedAssetIds),
        category: category.trim(),
        title: cleanTitle,
        content: content.trim(),
        checkPoint: checkPoint.trim(),
        diagramMediaId,
        diagramUrl,
        referenceMediaId,
        referenceUrl,
        remarks: remarks.trim(),
        hidden: item?.hidden,
        createdAt: item?.createdAt || nowIso,
        updatedAt: nowIso,
      },
      isNew
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4"
      {...modalSwipe}
    >
      <div className="fixed inset-0" onClick={handleClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-2xl max-h-[90dvh] flex flex-col rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
        {/* Pinned Top Header */}
        <ModalActionHeader
          title={isNew ? '点検項目を新規登録' : '点検項目を編集'}
          isHidden={Boolean(item?.hidden)}
          onClose={handleClose}
        />

        <form
          id="inspection-item-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5"
        >
          {/* Timing & Category */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                タイミング
              </label>
              <input
                type="text"
                list="inspection-timing-options"
                value={timing}
                onChange={(e) => setTiming(e.target.value)}
                placeholder="例: 出航前（毎日） / 100h毎 / 月次点検"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
              <datalist id="inspection-timing-options">
                {effectiveTimingOptions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
              {effectiveTimingOptions.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {effectiveTimingOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setTiming(opt)}
                      className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                        timing === opt
                          ? 'border-[#2D5A7B] bg-[#2D5A7B] text-white'
                          : 'border-[#DCDCD6] dark:border-[#343943] bg-[#F6F6F3] dark:bg-[#22262D] text-[#525760] dark:text-[#AEB4BF] hover:bg-[#EAEAE5] dark:hover:bg-[#2B303A]'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                区分
              </label>
              <input
                type="text"
                list="inspection-category-options"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="例: 冷却系 / 機関・エンジン / 車両"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
              <datalist id="inspection-category-options">
                {effectiveCategoryOptions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
              {effectiveCategoryOptions.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {effectiveCategoryOptions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setCategory(opt)}
                      className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                        category === opt
                          ? 'border-[#2D5A7B] bg-[#2D5A7B] text-white'
                          : 'border-[#DCDCD6] dark:border-[#343943] bg-[#F6F6F3] dark:bg-[#22262D] text-[#525760] dark:text-[#AEB4BF] hover:bg-[#EAEAE5] dark:hover:bg-[#2B303A]'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Target IDs across all 5 categories (Multi-select, stored comma-separated) */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
                対象（複数選択可）
              </label>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                  {selectedAssetIds.length === 0
                    ? '指定なし（共通）'
                    : `${selectedAssetIds.length}件選択中`}
                </span>
                {categoryGroups.map((group) =>
                  group.visibleIds.length > 0 ? (
                    <button
                      key={group.category}
                      type="button"
                      onClick={() => toggleCategoryTargets(group.visibleIds)}
                      className="text-[#2D5A7B] dark:text-[#70A6CE] hover:underline whitespace-nowrap"
                    >
                      {group.allSelected
                        ? `${group.category}を全解除`
                        : `${group.category}を全選択`}
                    </button>
                  ) : null
                )}
                {selectedAssetIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelectedAssetIds([])}
                    className="text-[#7C818A] hover:text-[#C43E3E] dark:hover:text-[#E06C6C] hover:underline whitespace-nowrap"
                  >
                    すべて解除（共通）
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] p-2.5 max-h-56 overflow-y-auto space-y-2.5">
              {categoryGroups.length === 0 && unknownTargetIds.length === 0 ? (
                <div className="text-xs text-[#7C818A] py-1">
                  登録済みの対象がありません（空欄で共通項目として登録されます）
                </div>
              ) : (
                <>
                  {categoryGroups.map((group) => (
                    <div key={group.category} className="space-y-1">
                      <div className="text-[11px] font-medium text-[#7C818A] dark:text-[#8E95A0]">
                        {group.category}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                        {group.items.map((t) => {
                          const checked = selectedSet.has(t.id);
                          return (
                            <label
                              key={t.id}
                              className={`flex items-start gap-2 px-2 py-1.5 rounded-md cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0]'
                                  : 'hover:bg-white/70 dark:hover:bg-[#1C1E22]/60 text-[#5A5E66] dark:text-[#A6ACB5]'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleTargetId(t.id)}
                                className="mt-0.5 h-3.5 w-3.5 rounded accent-[#2D5A7B] shrink-0"
                              />
                              <TargetAvatar target={t} size="xs" className="mt-0.5" />
                              <span className="min-w-0 leading-tight">
                                <span className="block text-xs font-medium truncate">
                                  {t.name}
                                  {t.asset?.nickname ? ` / ${t.asset.nickname}` : ''}
                                  {t.hidden ? ' (非表示)' : ''}
                                </span>
                                {t.sublabel && (
                                  <span className="block text-[10px] font-mono text-[#7C818A] dark:text-[#8E95A0] truncate">
                                    {t.sublabel}
                                  </span>
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}

                  {unknownTargetIds.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-medium text-[#9C6615] dark:text-[#D9A14A]">
                        マスタ未登録の対象
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                        {unknownTargetIds.map((uid, idx) => (
                          <label
                            key={uid}
                            className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-white dark:bg-[#1C1E22] cursor-pointer text-xs text-[#1C1E21] dark:text-[#ECEEF0]"
                          >
                            <input
                              type="checkbox"
                              checked
                              onChange={() => toggleTargetId(uid)}
                              className="h-3.5 w-3.5 rounded accent-[#2D5A7B] shrink-0"
                            />
                            <span className="truncate">未登録対象 {idx + 1}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Inspection Name */}
          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              点検名 <span className="text-[#C43E3E]">*</span>
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="例: 海水ストレーナー目視・冷却水吐出確認"
              className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
          </div>

          {/* Content */}
          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              内容
            </label>
            <textarea
              rows={3}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="具体的な点検手順・確認対象を記入..."
              className="w-full px-3 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] resize-y"
            />
          </div>

          {/* Check Point */}
          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              ポイント
            </label>
            <textarea
              rows={2}
              value={checkPoint}
              onChange={(e) => setCheckPoint(e.target.value)}
              placeholder="合否判定基準、規定値、異常時の判断ポイントなど..."
              className="w-full px-3 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] resize-y"
            />
          </div>

          {/* Diagram Image & Reference Image */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <ImageSlotBox
              label="図説画像"
              helper="箇所図・矢印付き説明図など"
              mediaId={diagramMediaId}
              url={diagramUrl}
              onPickFile={(f) => handleUploadSlot('diagram', f)}
              onEdit={() => setEditingSlot('diagram')}
              onClear={() => {
                setDiagramMediaId(undefined);
                setDiagramUrl(undefined);
              }}
            />
            <ImageSlotBox
              label="イメージ画像"
              helper="正常状態の参考写真など"
              mediaId={referenceMediaId}
              url={referenceUrl}
              onPickFile={(f) => handleUploadSlot('reference', f)}
              onEdit={() => setEditingSlot('reference')}
              onClear={() => {
                setReferenceMediaId(undefined);
                setReferenceUrl(undefined);
              }}
            />
          </div>

          {/* Remarks */}
          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              備考
            </label>
            <textarea
              rows={2}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="使用工具、交換部品品番、季節ごとの注意点など..."
              className="w-full px-3 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] resize-y"
            />
          </div>

        </form>

        <ModalActionFooter
          formId="inspection-item-form"
          onCancel={handleClose}
          saveLabel={isNew ? '登録する' : '保存する'}
          canDelete={!isNew && Boolean(item)}
          isHidden={Boolean(item?.hidden)}
          canRestore={canManageHidden}
          onRestore={
            item
              ? () => onSave({ ...item, hidden: false, updatedAt: new Date().toISOString() }, false)
              : undefined
          }
          deleteConfirmMessage="この点検項目を非表示にしますか？（開発者以外からは見えなくなります）"
          onConfirmDelete={
            item
              ? () => {
                  cleanupTempBlobs([]);
                  onDelete(item.id);
                }
              : undefined
          }
          resetKey={`${isOpen}-${item?.id || 'new'}`}
        />
      </div>

      {editingSlot && (
        <ImageEditorModal
          isOpen={Boolean(editingSlot)}
          mediaId={editingSlot === 'diagram' ? diagramMediaId : referenceMediaId}
          fallbackUrl={editingSlot === 'diagram' ? diagramUrl : referenceUrl}
          fileName={`${title.trim() || 'inspection'}_${editingSlot}.jpg`}
          initialTool={editingSlot === 'diagram' ? 'arrow' : 'crop'}
          initialAspect="free"
          onClose={() => setEditingSlot(null)}
          onSave={handleSaveEditedSlot}
        />
      )}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Calendar, Car, Crop, EyeOff, FileText, Gauge, Hash, Ship, Tag, Trash2, Upload } from 'lucide-react';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import { deleteMediaBlob, saveMediaBlob } from '../services/storage';
import {
  AssetCategory,
  AttachmentItem,
  getInspectionLabel,
  getMeterLabel,
  MaintenanceAsset,
} from '../types';
import { getTodayIso, useResolvedMediaUrl } from '../utils/statusStyles';
import { CameraCaptureButton } from './CameraCaptureButton';
import { EntityAttachmentsEditor } from './EntityAttachmentsEditor';
import { ImageEditorModal } from './ImageEditorModal';
import { ModalActionFooter, ModalActionHeader } from './ModalActionHeader';

interface AssetModalProps {
  isOpen: boolean;
  defaultCategory: AssetCategory;
  asset: MaintenanceAsset | null;
  canManageHidden?: boolean;
  onClose: () => void;
  onSave: (asset: MaintenanceAsset, isNew: boolean) => void;
  onDelete: (assetId: string) => void;
}

export const AssetModal: React.FC<AssetModalProps> = ({
  isOpen,
  defaultCategory,
  asset,
  canManageHidden = false,
  onClose,
  onSave,
  onDelete,
}) => {
  const isNew = !asset;

  const [category, setCategory] = useState<AssetCategory>(defaultCategory);
  const [name, setName] = useState('');
  const [nickname, setNickname] = useState('');
  const [registrationNo, setRegistrationNo] = useState('');
  const [model, setModel] = useState('');
  const [meterValue, setMeterValue] = useState('');
  const [nextInspectionDate, setNextInspectionDate] = useState('');
  const [registeredDate, setRegisteredDate] = useState('');
  const [hidden, setHidden] = useState(false);
  const [thumbnailMediaId, setThumbnailMediaId] = useState<string | undefined>(undefined);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | undefined>(undefined);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [thumbLoadFailed, setThumbLoadFailed] = useState(false);
  const [isEditingThumb, setIsEditingThumb] = useState(false);
  const [memo, setMemo] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const sessionTempMediaIdsRef = useRef<string[]>([]);
  const pendingDeleteMediaIdsRef = useRef<string[]>([]);

  const resolvedThumbUrl = useResolvedMediaUrl(thumbnailMediaId, thumbnailUrl);

  useEffect(() => {
    setThumbLoadFailed(false);
  }, [resolvedThumbUrl]);

  useEffect(() => {
    if (!isOpen) return;
    setIsEditingThumb(false);
    sessionTempMediaIdsRef.current = [];
    pendingDeleteMediaIdsRef.current = [];
    if (asset) {
      setCategory(asset.category);
      setName(asset.name);
      setNickname(asset.nickname || '');
      setRegistrationNo(asset.registrationNo || '');
      setModel(asset.model || '');
      setMeterValue(
        asset.meterValue !== undefined && !Number.isNaN(asset.meterValue)
          ? String(asset.meterValue)
          : ''
      );
      setNextInspectionDate(asset.nextInspectionDate || '');
      setRegisteredDate(
        asset.registeredDate || (asset.createdAt ? asset.createdAt.slice(0, 10) : '')
      );
      setHidden(Boolean(asset.hidden));
      setThumbnailMediaId(asset.thumbnailMediaId);
      setThumbnailUrl(asset.thumbnailUrl);
      setAttachments(asset.attachments ? [...asset.attachments] : []);
      setMemo(asset.memo || '');
    } else {
      setCategory(defaultCategory);
      setName('');
      setNickname('');
      setRegistrationNo('');
      setModel('');
      setMeterValue('');
      setNextInspectionDate('');
      setRegisteredDate(getTodayIso());
      setHidden(false);
      setThumbnailMediaId(undefined);
      setThumbnailUrl(undefined);
      setAttachments([]);
      setMemo('');
    }
  }, [isOpen, asset, defaultCategory]);

  const applyThumbnailFile = async (file: File) => {
    const newId = `asset-thumb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const mime = file.type || 'image/jpeg';

    await saveMediaBlob({
      id: newId,
      name: file.name,
      mimeType: mime,
      size: file.size,
      blob: file,
      createdAt: new Date().toISOString(),
    });

    sessionTempMediaIdsRef.current.push(newId);
    setThumbnailMediaId(newId);
    setThumbnailUrl(undefined);
  };

  const thumbDrop = useFileDropZone({
    accept: 'image/*',
    multiple: false,
    disabled: !isOpen,
    onDropFiles: async (files) => {
      if (files[0]) await applyThumbnailFile(files[0]);
    },
  });

  const cleanupTempBlobs = (keepMediaIds: Set<string>) => {
    const ids = sessionTempMediaIdsRef.current;
    sessionTempMediaIdsRef.current = [];
    ids.forEach((id) => {
      if (!keepMediaIds.has(id)) {
        deleteMediaBlob(id).catch(() => {});
      }
    });
  };

  const handleClose = () => {
    const keep = new Set<string>();
    if (asset?.thumbnailMediaId) keep.add(asset.thumbnailMediaId);
    (asset?.attachments || []).forEach((a) => keep.add(a.id));
    cleanupTempBlobs(keep);
    pendingDeleteMediaIdsRef.current = [];
    onClose();
  };

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen && !isEditingThumb,
    stopPropagation: true,
    onSwipeRight: handleClose,
  });

  if (!isOpen) return null;

  const isVessel = category === '船舶';
  const CategoryIcon = isVessel ? Ship : Car;
  const hasThumbnail = Boolean(thumbnailMediaId || thumbnailUrl);

  const handleSelectThumbnailFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await applyThumbnailFile(file);
  };

  const handleSaveEditedThumbnail = async (blob: Blob, nextFileName: string) => {
    const newId = `asset-thumb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: nextFileName,
      mimeType: blob.type || 'image/jpeg',
      size: blob.size,
      blob,
      createdAt: new Date().toISOString(),
    });

    sessionTempMediaIdsRef.current.push(newId);
    setThumbnailMediaId(newId);
    setThumbnailUrl(undefined);
    setIsEditingThumb(false);
  };

  const handleClearThumbnail = () => {
    setThumbnailMediaId(undefined);
    setThumbnailUrl(undefined);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    const nowIso = new Date().toISOString();
    const parsedMeter =
      meterValue.trim() !== '' && !Number.isNaN(Number(meterValue))
        ? Math.max(0, Number(meterValue))
        : undefined;

    // Clean up unused temporary blobs and replaced previous blobs
    const keep = new Set<string>();
    if (thumbnailMediaId) keep.add(thumbnailMediaId);
    attachments.forEach((a) => keep.add(a.id));
    cleanupTempBlobs(keep);
    if (asset?.thumbnailMediaId && !keep.has(asset.thumbnailMediaId)) {
      deleteMediaBlob(asset.thumbnailMediaId).catch(() => {});
    }
    pendingDeleteMediaIdsRef.current.forEach((id) => {
      if (!keep.has(id)) {
        deleteMediaBlob(id).catch(() => {});
      }
    });
    pendingDeleteMediaIdsRef.current = [];

    onSave(
      {
        id:
          asset?.id ||
          `asset-${isVessel ? 'ves' : 'veh'}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category,
        name: cleanName,
        nickname: nickname.trim() || undefined,
        registrationNo: registrationNo.trim(),
        model: model.trim(),
        meterValue: parsedMeter,
        nextInspectionDate: nextInspectionDate.trim() || undefined,
        registeredDate: registeredDate.trim() || undefined,
        hidden,
        thumbnailMediaId,
        thumbnailUrl,
        attachments,
        memo: memo.trim(),
        createdAt: asset?.createdAt || nowIso,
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
      <div className="relative z-10 w-full max-w-lg max-h-[90dvh] flex flex-col rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
        <ModalActionHeader
          title={isNew ? `${category}を新規登録` : `${category}情報を編集`}
          icon={<CategoryIcon className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />}
          isHidden={Boolean(asset?.hidden)}
          onClose={handleClose}
        />

        <form
          id="asset-modal-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3"
        >
          {isNew && (
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                区分
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(['船舶', '車両'] as AssetCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`h-9 rounded-lg text-xs font-medium transition-colors ${
                      category === cat
                        ? 'bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517]'
                        : 'bg-[#F4F4F2] dark:bg-[#24272C] text-[#5A5E66] dark:text-[#A6ACB5]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Thumbnail Photo Section */}
          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1.5">
              サムネイル写真
            </label>
            <div
              {...thumbDrop.dropZoneProps}
              className={`flex items-center gap-3.5 p-2.5 rounded-xl border transition-colors ${
                thumbDrop.isDragging
                  ? 'bg-[#EDF3F7] dark:bg-[#1E2B36] border-dashed border-[#2D5A7B] dark:border-[#5B96C2] ring-1 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                  : 'bg-[#FAFAF8] dark:bg-[#181A1E] border-[#E0E0DB] dark:border-[#2D3138]'
              }`}
            >
              <div className="w-20 h-20 aspect-square rounded-lg overflow-hidden shrink-0 bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] flex items-center justify-center text-[#7C818A]">
                {resolvedThumbUrl && !thumbLoadFailed ? (
                  <img
                    src={resolvedThumbUrl}
                    alt={`${name || category}のサムネイル`}
                    referrerPolicy="no-referrer"
                    onError={() => setThumbLoadFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <CategoryIcon className="w-7 h-7" />
                )}
              </div>

              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] leading-snug">
                  {thumbDrop.isDragging
                    ? 'ここに画像をドロップしてサムネイルに登録'
                    : '一覧やヘッダーに表示される写真です。トリミング・回転・注釈の編集もできます。'}
                  {!thumbDrop.isDragging && (
                    <span className="hidden md:inline">（ドラッグ＆ドロップ対応）</span>
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <CameraCaptureButton
                    onCapture={applyThumbnailFile}
                    label="写真を撮影"
                    fileNamePrefix="asset_photo"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{hasThumbnail ? '写真を変更' : '写真を選択'}</span>
                  </button>
                  {hasThumbnail && (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsEditingThumb(true)}
                        className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] inline-flex items-center gap-1.5 transition-colors"
                      >
                        <Crop className="w-3.5 h-3.5" />
                        <span>編集</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleClearThumbnail}
                        aria-label="サムネイル写真を削除"
                        className="h-8 px-2 rounded-lg text-xs text-[#7C818A] hover:text-[#C43E3E] hover:bg-[#FDF2F2] dark:hover:bg-[#2B1D1F] inline-flex items-center gap-1 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>解除</span>
                      </button>
                    </>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleSelectThumbnailFile}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 inline-flex items-center gap-1">
                <CategoryIcon className="w-3 h-3 opacity-75" />
                <span>{isVessel ? '船名' : '車両名'}</span>
                <span className="text-[#C43E3E]">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                placeholder={isVessel ? '例: 第一さくら丸' : '例: ハイエース 4WD 作業車'}
                className="w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 inline-flex items-center gap-1">
                <Tag className="w-3 h-3 opacity-75" />
                <span>呼称</span>
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder={isVessel ? '例: さくら1号 / 1号艇' : '例: 白ハイエース / 作業車A'}
                className="w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 inline-flex items-center gap-1">
                <Hash className="w-3 h-3 opacity-75" />
                <span>{isVessel ? '船舶番号・登録番号' : 'ナンバープレート'}</span>
              </label>
              <input
                type="text"
                value={registrationNo}
                onChange={(e) => setRegistrationNo(e.target.value)}
                placeholder={isVessel ? '例: 240-51824' : '例: 横浜 400 あ 12-34'}
                className="w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 inline-flex items-center gap-1">
                <Tag className="w-3 h-3 opacity-75" />
                <span>{isVessel ? '船型・主機型式' : '車種・型式'}</span>
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder={isVessel ? '例: ヤマハ UF-28 / 4LH-UTZ' : '例: トヨタ GDH206V'}
                className="w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 inline-flex items-center gap-1">
                <Gauge className="w-3 h-3 opacity-75" />
                <span>現在の{getMeterLabel(category)}</span>
              </label>
              <input
                type="number"
                min="0"
                step={isVessel ? '0.1' : '1'}
                value={meterValue}
                onChange={(e) => setMeterValue(e.target.value)}
                placeholder={isVessel ? '例: 1280' : '例: 64200'}
                className="w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 inline-flex items-center gap-1">
                <Calendar className="w-3 h-3 opacity-75" />
                <span>{getInspectionLabel(category)}</span>
              </label>
              <input
                type="date"
                value={nextInspectionDate}
                onChange={(e) => setNextInspectionDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 inline-flex items-center gap-1">
                <Calendar className="w-3 h-3 opacity-75" />
                <span>登録日</span>
              </label>
              <input
                type="date"
                value={registeredDate}
                onChange={(e) => setRegisteredDate(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>

            {canManageHidden && (
              <div className="flex flex-col justify-end">
                <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                  表示設定
                </label>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hidden}
                  onClick={() => setHidden((prev) => !prev)}
                  className={`w-full h-10 px-3 rounded-lg border flex items-center justify-between gap-2 text-xs font-medium transition-colors ${
                    hidden
                      ? 'bg-[#FDF4E7] dark:bg-[#2C2418] border-[#E6C596] dark:border-[#6A512B] text-[#9C6615] dark:text-[#D9A14A]'
                      : 'bg-[#F4F4F2] dark:bg-[#24272C] border-[#E0E0DB] dark:border-[#323740] text-[#5A5E66] dark:text-[#A6ACB5]'
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5">
                    <EyeOff className="w-3.5 h-3.5 shrink-0" />
                    <span>非表示フラグ</span>
                  </span>
                  <span
                    className={`w-9 h-5 rounded-full relative transition-colors shrink-0 ${
                      hidden
                        ? 'bg-[#B7791F] dark:bg-[#D9A14A]'
                        : 'bg-[#C8C8C2] dark:bg-[#444954]'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                        hidden ? 'translate-x-4 left-0.5' : 'translate-x-0 left-0.5'
                      }`}
                    />
                  </span>
                </button>
              </div>
            )}
          </div>

          {canManageHidden && hidden && (
            <p className="text-[11px] text-[#9C6615] dark:text-[#D9A14A] leading-snug -mt-1">
              非表示オンにすると、{category}一覧や新規登録時の選択候補から隠れます（開発者モードの一覧下部「非表示を表示」からいつでも再表示できます）。
            </p>
          )}

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1 inline-flex items-center gap-1">
              <FileText className="w-3 h-3 opacity-75" />
              <span>仕様・特記事項メモ</span>
            </label>
            <textarea
              rows={2}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder={
                isVessel
                  ? '係留場所、使用オイル規格、交換サイクル、法定備品メモなど...'
                  : 'タイヤサイズ、使用オイル粘度、交換サイクル、特記事項など...'
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] resize-y"
            />
          </div>

          <EntityAttachmentsEditor
            idPrefix={`asset-att-${isVessel ? 'ves' : 'veh'}`}
            attachments={attachments}
            thumbnailMediaId={thumbnailMediaId}
            thumbnailUrl={thumbnailUrl}
            onChangeAttachments={setAttachments}
            onSelectThumbnail={(mediaId, url) => {
              setThumbnailMediaId(mediaId);
              setThumbnailUrl(url);
            }}
            onTrackTempMediaId={(id) => sessionTempMediaIdsRef.current.push(id)}
            onQueueDeleteMediaId={(id) => pendingDeleteMediaIdsRef.current.push(id)}
          />

        </form>

        <ModalActionFooter
          formId="asset-modal-form"
          onCancel={handleClose}
          saveLabel={isNew ? '登録する' : '保存する'}
          canDelete={!isNew && Boolean(asset)}
          isHidden={Boolean(asset?.hidden)}
          canRestore={canManageHidden}
          onRestore={
            asset
              ? () => {
                  setHidden(false);
                  onSave({ ...asset, hidden: false, updatedAt: new Date().toISOString() }, false);
                }
              : undefined
          }
          deleteConfirmMessage={`「${asset?.name || category}」を非表示にしますか？（開発者以外からは見えなくなります）`}
          onConfirmDelete={
            asset
              ? () => {
                  cleanupTempBlobs(new Set());
                  pendingDeleteMediaIdsRef.current = [];
                  onDelete(asset.id);
                }
              : undefined
          }
          resetKey={`${isOpen}-${asset?.id || 'new'}`}
        />
      </div>

      {isEditingThumb && hasThumbnail && (
        <ImageEditorModal
          isOpen={isEditingThumb}
          mediaId={thumbnailMediaId}
          fallbackUrl={thumbnailUrl}
          fileName={`${name.trim() || category}_thumbnail.jpg`}
          initialTool="crop"
          initialAspect="1:1"
          onClose={() => setIsEditingThumb(false)}
          onSave={handleSaveEditedThumbnail}
        />
      )}
    </div>
  );
};

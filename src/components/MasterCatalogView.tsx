import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  ChevronRight,
  Crop,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Package,
  Paperclip,
  Plus,
  Search,
  Trash2,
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
  AdhocMaintenance,
  AdhocMaintenanceDetail,
  AdhocMaintenanceProcess,
  AttachmentItem,
  FACILITY_CATEGORY_SUGGESTIONS,
  FACILITY_STATUS_SUGGESTIONS,
  FacilityItem,
  FIXTURE_CATEGORY_SUGGESTIONS,
  FIXTURE_CONDITION_SUGGESTIONS,
  FIXTURE_LOCATION_SUGGESTIONS,
  FixtureItem,
  InspectionItem,
  InspectionLog,
  InspectionLogDetail,
  OTHER_EQUIPMENT_CATEGORY_SUGGESTIONS,
  OTHER_EQUIPMENT_LOCATION_SUGGESTIONS,
  OTHER_EQUIPMENT_STATUS_SUGGESTIONS,
  OtherEquipmentItem,
  StaffMember,
} from '../types';
import { idsEqual } from '../utils/idLookup';
import { formatShortDate, useResolvedMediaUrl } from '../utils/statusStyles';
import {
  buildAllTargets,
  buildTargetLookup,
  findTargetByIdOrName,
  SelectableTarget,
} from '../utils/targets';
import { EntityAttachmentsEditor } from './EntityAttachmentsEditor';
import { ImageEditorModal } from './ImageEditorModal';
import { ModalActionFooter, ModalActionHeader } from './ModalActionHeader';
import { StaffChips } from './StaffChips';
import { TargetDetailView, UnifiedTarget } from './TargetDetailView';

interface MasterCatalogViewProps {
  kind: 'facilities' | 'fixtures' | 'other';
  facilities: FacilityItem[];
  fixtures: FixtureItem[];
  otherItems?: OtherEquipmentItem[];
  adhocMaintenances?: AdhocMaintenance[];
  adhocMaintenanceDetails?: AdhocMaintenanceDetail[];
  adhocMaintenanceProcesses?: AdhocMaintenanceProcess[];
  inspectionLogs?: InspectionLog[];
  inspectionLogDetails?: InspectionLogDetail[];
  inspections?: InspectionItem[];
  staff?: StaffMember[];
  allTargets?: SelectableTarget[];
  selectedTargetId?: string;
  onSelectTarget?: (targetId: string) => void;
  sheetTabName?: string;
  canViewHidden?: boolean;
  facilityCategoryOptions?: string[];
  fixtureCategoryOptions?: string[];
  fixtureLocationOptions?: string[];
  otherCategoryOptions?: string[];
  otherLocationOptions?: string[];
  onSaveFacility: (item: FacilityItem, isNew: boolean) => void;
  onDeleteFacility: (id: string) => void;
  onReorderFacilities?: (fromId: string, toId: string) => void;
  onSaveFixture: (item: FixtureItem, isNew: boolean) => void;
  onDeleteFixture: (id: string) => void;
  onReorderFixtures?: (fromId: string, toId: string) => void;
  onSaveOtherItem?: (item: OtherEquipmentItem, isNew: boolean) => void;
  onDeleteOtherItem?: (id: string) => void;
  onReorderOtherItems?: (fromId: string, toId: string) => void;
  onOpenAdhoc?: (item: AdhocMaintenance) => void;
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
  onQuickAddFiles?: (
    kind: 'facilities' | 'fixtures' | 'other',
    targetId: string,
    files: File[]
  ) => Promise<void> | void;
  onSetThumbnail?: (
    kind: 'facilities' | 'fixtures' | 'other',
    targetId: string,
    item: AttachmentItem
  ) => void;
  onSaveEditedImage?: (
    kind: 'facilities' | 'fixtures' | 'other',
    targetId: string,
    item: AttachmentItem,
    blob: Blob,
    nextName: string
  ) => Promise<void> | void;
}

interface LightboxState {
  title: string;
  url: string;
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
    s.includes('注意')
  ) {
    return 'text-[#9C6615] dark:text-[#D9A14A]';
  }
  if (s.includes('休止') || s.includes('停止') || s.includes('破損') || s.includes('廃棄') || s.includes('不良')) {
    return 'text-[#C43E3E] dark:text-[#E06C6C]';
  }
  return 'text-[#2D5A7B] dark:text-[#70A6CE]';
}

const CatalogThumb: React.FC<{
  kind: 'facilities' | 'fixtures' | 'other';
  mediaId?: string;
  url?: string;
  title: string;
  size?: 'sm' | 'md';
  onPreview?: (lightbox: LightboxState) => void;
}> = ({ kind, mediaId, url, title, size = 'md', onPreview }) => {
  const resolved = useResolvedMediaUrl(mediaId, url);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [resolved]);

  const boxClass = size === 'sm' ? 'w-8 h-8 rounded-md' : 'w-11 h-11 rounded-lg';
  const iconClass = size === 'sm' ? 'w-4 h-4' : 'w-5 h-5';
  const FallbackIcon = kind === 'facilities' ? Building2 : kind === 'other' ? Wrench : Package;

  if (!resolved || failed) {
    return (
      <span
        className={`${boxClass} inline-flex items-center justify-center shrink-0 border border-[#DFE2E7] dark:border-[#343841] bg-[#EEF0F3] dark:bg-[#232730] text-[#5C616B] dark:text-[#9AA0A9]`}
      >
        <FallbackIcon className={iconClass} />
      </span>
    );
  }

  if (onPreview) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onPreview({ title, url: resolved });
        }}
        title={`${title}の写真を拡大`}
        className={`${boxClass} relative overflow-hidden shrink-0 border border-[#DFE2E7] dark:border-[#343841] bg-[#EAEAE6] dark:bg-[#24272C] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]`}
      >
        <img
          src={resolved}
          alt={title}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      </button>
    );
  }

  return (
    <span
      className={`${boxClass} relative inline-block overflow-hidden shrink-0 border border-[#DFE2E7] dark:border-[#343841] bg-[#EAEAE6] dark:bg-[#24272C]`}
    >
      <img
        src={resolved}
        alt={title}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </span>
  );
};

interface FacilityModalProps {
  variant?: 'facilities' | 'other';
  isOpen: boolean;
  item: FacilityItem | null;
  categoryOptions?: string[];
  locationOptions?: string[];
  canManageHidden?: boolean;
  onClose: () => void;
  onSave: (item: FacilityItem, isNew: boolean) => void;
  onDelete: (id: string) => void;
}

const FacilityModal: React.FC<FacilityModalProps> = ({
  variant = 'facilities',
  isOpen,
  item,
  categoryOptions,
  locationOptions,
  canManageHidden = false,
  onClose,
  onSave,
  onDelete,
}) => {
  const isOther = variant === 'other';
  const entityNoun = isOther ? '他設備' : '施設';
  const idPrefix = isOther ? 'oth' : 'fac';
  const categorySuggestions =
    categoryOptions && categoryOptions.length > 0
      ? categoryOptions
      : isOther
        ? OTHER_EQUIPMENT_CATEGORY_SUGGESTIONS
        : FACILITY_CATEGORY_SUGGESTIONS;
  const locationSuggestions =
    locationOptions && locationOptions.length > 0
      ? locationOptions
      : isOther
        ? OTHER_EQUIPMENT_LOCATION_SUGGESTIONS
        : [];
  const statusSuggestions = isOther
    ? OTHER_EQUIPMENT_STATUS_SUGGESTIONS
    : FACILITY_STATUS_SUGGESTIONS;
  const isNew = !item;
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [status, setStatus] = useState('良好');
  const [manager, setManager] = useState('');
  const [lastCheckedDate, setLastCheckedDate] = useState('');
  const [nextCheckDate, setNextCheckDate] = useState('');
  const [hidden, setHidden] = useState(false);
  const [thumbnailMediaId, setThumbnailMediaId] = useState<string | undefined>(undefined);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | undefined>(undefined);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [remarks, setRemarks] = useState('');
  const [editingImage, setEditingImage] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const tempMediaIdsRef = useRef<string[]>([]);
  const pendingDeleteIdsRef = useRef<string[]>([]);
  const resolvedPreview = useResolvedMediaUrl(thumbnailMediaId, thumbnailUrl);
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    setPreviewFailed(false);
  }, [resolvedPreview]);

  useEffect(() => {
    if (!isOpen) return;
    setEditingImage(false);
    tempMediaIdsRef.current = [];
    pendingDeleteIdsRef.current = [];
    if (item) {
      setName(item.name || '');
      setCategory(item.category || '');
      setLocation(item.location || '');
      setStatus(item.status || '良好');
      setManager(item.manager || '');
      setLastCheckedDate(item.lastCheckedDate || '');
      setNextCheckDate(item.nextCheckDate || '');
      setHidden(Boolean(item.hidden));
      setThumbnailMediaId(item.thumbnailMediaId);
      setThumbnailUrl(item.thumbnailUrl);
      setAttachments(item.attachments ? [...item.attachments] : []);
      setRemarks(item.remarks || '');
    } else {
      setName('');
      setCategory('');
      setLocation('');
      setStatus('良好');
      setManager('');
      setLastCheckedDate('');
      setNextCheckDate('');
      setHidden(false);
      setThumbnailMediaId(undefined);
      setThumbnailUrl(undefined);
      setAttachments([]);
      setRemarks('');
    }
  }, [isOpen, item]);

  const handleFileChange = async (file: File) => {
    const newId = `${idPrefix}-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: file.name,
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      blob: file,
      createdAt: new Date().toISOString(),
    });
    tempMediaIdsRef.current.push(newId);
    setThumbnailMediaId(newId);
    setThumbnailUrl(undefined);
  };

  const photoDrop = useFileDropZone({
    accept: 'image/*',
    multiple: false,
    disabled: !isOpen,
    onDropFiles: async (files) => {
      if (files[0]) await handleFileChange(files[0]);
    },
  });

  const cleanupTemps = (keepIds: Set<string>) => {
    const ids = tempMediaIdsRef.current;
    tempMediaIdsRef.current = [];
    ids.forEach((id) => {
      if (!keepIds.has(id)) deleteMediaBlob(id).catch(() => {});
    });
  };

  const handleClose = () => {
    const keep = new Set<string>();
    if (item?.thumbnailMediaId) keep.add(item.thumbnailMediaId);
    (item?.attachments || []).forEach((a) => keep.add(a.id));
    cleanupTemps(keep);
    pendingDeleteIdsRef.current = [];
    onClose();
  };

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen && !editingImage,
    stopPropagation: true,
    onSwipeRight: handleClose,
  });

  if (!isOpen) return null;

  const handleSaveEdited = async (blob: Blob, nextFileName: string) => {
    const newId = `${idPrefix}-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: nextFileName,
      mimeType: blob.type || 'image/jpeg',
      size: blob.size,
      blob,
      createdAt: new Date().toISOString(),
    });
    tempMediaIdsRef.current.push(newId);
    setThumbnailMediaId(newId);
    setThumbnailUrl(undefined);
    setEditingImage(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    const nowIso = new Date().toISOString();
    const keep = new Set<string>();
    if (thumbnailMediaId) keep.add(thumbnailMediaId);
    attachments.forEach((a) => keep.add(a.id));
    cleanupTemps(keep);
    if (item?.thumbnailMediaId && !keep.has(item.thumbnailMediaId)) {
      deleteMediaBlob(item.thumbnailMediaId).catch(() => {});
    }
    pendingDeleteIdsRef.current.forEach((id) => {
      if (!keep.has(id)) deleteMediaBlob(id).catch(() => {});
    });
    pendingDeleteIdsRef.current = [];
    onSave(
      {
        id: item?.id || `${idPrefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        category: category.trim(),
        location: location.trim(),
        status: status.trim() || '良好',
        manager: manager.trim(),
        lastCheckedDate: lastCheckedDate.trim(),
        nextCheckDate: nextCheckDate.trim(),
        hidden,
        thumbnailMediaId,
        thumbnailUrl,
        attachments,
        remarks: remarks.trim(),
        createdAt: item?.createdAt || nowIso,
        updatedAt: nowIso,
      },
      isNew
    );
  };

  const hasPhoto = Boolean(thumbnailMediaId || thumbnailUrl);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4"
      {...modalSwipe}
    >
      <div className="fixed inset-0" onClick={handleClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-xl max-h-[90dvh] flex flex-col rounded-2xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
        <ModalActionHeader
          title={isNew ? `${entityNoun}を新規登録` : `${entityNoun}情報を編集`}
          isHidden={Boolean(item?.hidden)}
          onClose={handleClose}
        />

        <form
          id="facility-item-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5"
        >
          {/* Photo */}
          <div
            {...photoDrop.dropZoneProps}
            className={`flex items-center gap-3.5 p-3 rounded-xl border transition-colors ${
              photoDrop.isDragging
                ? 'bg-[#EDF3F7] dark:bg-[#1E2B36] border-dashed border-[#2D5A7B] dark:border-[#5B96C2] ring-1 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                : 'bg-[#FAFAF8] dark:bg-[#181A1E] border-[#E0E0DB] dark:border-[#2D3138]'
            }`}
          >
            <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] flex items-center justify-center text-[#7C818A] shrink-0">
              {resolvedPreview && !previewFailed ? (
                <img
                  src={resolvedPreview}
                  alt={name || `${entityNoun}写真`}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : isOther ? (
                <Wrench className="w-6 h-6" />
              ) : (
                <Building2 className="w-6 h-6" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] flex items-center gap-1.5 flex-wrap">
                <span>
                  {photoDrop.isDragging ? 'ここに画像をドロップして登録' : `${entityNoun}写真`}
                </span>
                {!photoDrop.isDragging && (
                  <span className="hidden md:inline text-[10px] font-normal text-[#8E95A0]">
                    · ドラッグ＆ドロップ可
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <CameraCaptureButton
                  onCapture={handleFileChange}
                  label="写真を撮影"
                  fileNamePrefix={isOther ? 'other_photo' : 'facility_photo'}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] inline-flex items-center gap-1"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{hasPhoto ? '変更' : '写真を選択'}</span>
                </button>
                {hasPhoto && (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditingImage(true)}
                      className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>編集</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setThumbnailMediaId(undefined);
                        setThumbnailUrl(undefined);
                      }}
                      className="h-8 px-2 rounded-lg text-xs text-[#7C818A] hover:text-[#C43E3E] inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>解除</span>
                    </button>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleFileChange(f);
                  }}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              {isOther ? '名称（設備・機材名）' : '施設名'} <span className="text-[#C43E3E]">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                isOther
                  ? '例: 高圧洗浄機 / ポータブル発電機 / エアーコンプレッサー'
                  : '例: 第2係留桟橋 / 整備倉庫・部品庫'
              }
              className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                区分
              </label>
              <input
                type="text"
                list={`${idPrefix}-category-options`}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder={
                  isOther ? '例: 洗浄・高圧機器 / 発電・電源機器' : '例: 桟橋・係留設備 / 艇庫・倉庫'
                }
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
              <datalist id={`${idPrefix}-category-options`}>
                {categorySuggestions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
              {categorySuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {categorySuggestions.map((opt) => (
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

            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                状態
              </label>
              <input
                type="text"
                list={`${idPrefix}-status-options`}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                placeholder="例: 良好 / 要修繕"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
              <datalist id={`${idPrefix}-status-options`}>
                {statusSuggestions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                場所
              </label>
              <input
                type="text"
                list={locationSuggestions.length > 0 ? `${idPrefix}-location-options` : undefined}
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="例: 本港エリア 南側"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
              {locationSuggestions.length > 0 && (
                <>
                  <datalist id={`${idPrefix}-location-options`}>
                    {locationSuggestions.map((opt) => (
                      <option key={opt} value={opt} />
                    ))}
                  </datalist>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {locationSuggestions.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => setLocation(opt)}
                        className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                          location === opt
                            ? 'border-[#2D5A7B] bg-[#2D5A7B] text-white'
                            : 'border-[#DCDCD6] dark:border-[#343943] bg-[#F6F6F3] dark:bg-[#22262D] text-[#525760] dark:text-[#AEB4BF] hover:bg-[#EAEAE5] dark:hover:bg-[#2B303A]'
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                管理担当
              </label>
              <input
                type="text"
                value={manager}
                onChange={(e) => setManager(e.target.value)}
                placeholder="例: 高橋 誠"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                前回点検日
              </label>
              <input
                type="date"
                value={lastCheckedDate}
                onChange={(e) => setLastCheckedDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                次回点検予定
              </label>
              <input
                type="date"
                value={nextCheckDate}
                onChange={(e) => setNextCheckDate(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              備考
            </label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="設備仕様、注意点、補修履歴など..."
              className="w-full px-3 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] resize-y"
            />
          </div>

          <EntityAttachmentsEditor
            idPrefix={`${idPrefix}-att`}
            attachments={attachments}
            thumbnailMediaId={thumbnailMediaId}
            thumbnailUrl={thumbnailUrl}
            onChangeAttachments={setAttachments}
            onSelectThumbnail={(mediaId, url) => {
              setThumbnailMediaId(mediaId);
              setThumbnailUrl(url);
            }}
            onTrackTempMediaId={(id) => tempMediaIdsRef.current.push(id)}
            onQueueDeleteMediaId={(id) => pendingDeleteIdsRef.current.push(id)}
          />

          {canManageHidden && (
            <label className="flex items-center gap-2 text-xs text-[#5A5E66] dark:text-[#A6ACB5] cursor-pointer">
              <input
                type="checkbox"
                checked={hidden}
                onChange={(e) => setHidden(e.target.checked)}
                className="h-4 w-4 rounded accent-[#2D5A7B]"
              />
              <span>一覧から非表示にする（廃止・使用終了など）</span>
            </label>
          )}

        </form>

        <ModalActionFooter
          formId="facility-item-form"
          onCancel={handleClose}
          saveLabel={isNew ? '登録する' : '保存する'}
          canDelete={!isNew && Boolean(item)}
          isHidden={Boolean(item?.hidden)}
          canRestore={canManageHidden}
          onRestore={
            item
              ? () => {
                  setHidden(false);
                  onSave({ ...item, hidden: false, updatedAt: new Date().toISOString() }, false);
                }
              : undefined
          }
          deleteConfirmMessage={`「${item?.name || `この${entityNoun}`}」を非表示にしますか？（開発者以外からは見えなくなります）`}
          onConfirmDelete={
            item
              ? () => {
                  cleanupTemps(new Set());
                  onDelete(item.id);
                }
              : undefined
          }
          resetKey={`${isOpen}-${item?.id || 'new'}-${variant}`}
        />
      </div>

      {editingImage && (
        <ImageEditorModal
          isOpen={editingImage}
          mediaId={thumbnailMediaId}
          fallbackUrl={thumbnailUrl}
          fileName={`${name.trim() || 'facility'}.jpg`}
          initialTool="crop"
          initialAspect="1:1"
          onClose={() => setEditingImage(false)}
          onSave={handleSaveEdited}
        />
      )}
    </div>
  );
};

interface FixtureModalProps {
  isOpen: boolean;
  item: FixtureItem | null;
  categoryOptions?: string[];
  locationOptions?: string[];
  canManageHidden?: boolean;
  onClose: () => void;
  onSave: (item: FixtureItem, isNew: boolean) => void;
  onDelete: (id: string) => void;
}

const FixtureModal: React.FC<FixtureModalProps> = ({
  isOpen,
  item,
  categoryOptions,
  locationOptions,
  canManageHidden = false,
  onClose,
  onSave,
  onDelete,
}) => {
  const categorySuggestions =
    categoryOptions && categoryOptions.length > 0
      ? categoryOptions
      : FIXTURE_CATEGORY_SUGGESTIONS;
  const locationSuggestions =
    locationOptions && locationOptions.length > 0
      ? locationOptions
      : FIXTURE_LOCATION_SUGGESTIONS;
  const isNew = !item;
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [quantity, setQuantity] = useState('');
  const [location, setLocation] = useState('');
  const [condition, setCondition] = useState('良好');
  const [spec, setSpec] = useState('');
  const [lastCheckedDate, setLastCheckedDate] = useState('');
  const [hidden, setHidden] = useState(false);
  const [thumbnailMediaId, setThumbnailMediaId] = useState<string | undefined>(undefined);
  const [thumbnailUrl, setThumbnailUrl] = useState<string | undefined>(undefined);
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [remarks, setRemarks] = useState('');
  const [editingImage, setEditingImage] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const tempMediaIdsRef = useRef<string[]>([]);
  const pendingDeleteIdsRef = useRef<string[]>([]);
  const resolvedPreview = useResolvedMediaUrl(thumbnailMediaId, thumbnailUrl);
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    setPreviewFailed(false);
  }, [resolvedPreview]);

  useEffect(() => {
    if (!isOpen) return;
    setEditingImage(false);
    tempMediaIdsRef.current = [];
    pendingDeleteIdsRef.current = [];
    if (item) {
      setName(item.name || '');
      setCategory(item.category || '');
      setQuantity(item.quantity !== undefined ? String(item.quantity) : '');
      setLocation(item.location || '');
      setCondition(item.condition || '良好');
      setSpec(item.spec || '');
      setLastCheckedDate(item.lastCheckedDate || '');
      setHidden(Boolean(item.hidden));
      setThumbnailMediaId(item.thumbnailMediaId);
      setThumbnailUrl(item.thumbnailUrl);
      setAttachments(item.attachments ? [...item.attachments] : []);
      setRemarks(item.remarks || '');
    } else {
      setName('');
      setCategory('');
      setQuantity('');
      setLocation('');
      setCondition('良好');
      setSpec('');
      setLastCheckedDate('');
      setHidden(false);
      setThumbnailMediaId(undefined);
      setThumbnailUrl(undefined);
      setAttachments([]);
      setRemarks('');
    }
  }, [isOpen, item]);

  const handleFileChange = async (file: File) => {
    const newId = `fix-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: file.name,
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      blob: file,
      createdAt: new Date().toISOString(),
    });
    tempMediaIdsRef.current.push(newId);
    setThumbnailMediaId(newId);
    setThumbnailUrl(undefined);
  };

  const photoDrop = useFileDropZone({
    accept: 'image/*',
    multiple: false,
    disabled: !isOpen,
    onDropFiles: async (files) => {
      if (files[0]) await handleFileChange(files[0]);
    },
  });

  const cleanupTemps = (keepIds: Set<string>) => {
    const ids = tempMediaIdsRef.current;
    tempMediaIdsRef.current = [];
    ids.forEach((id) => {
      if (!keepIds.has(id)) deleteMediaBlob(id).catch(() => {});
    });
  };

  const handleClose = () => {
    const keep = new Set<string>();
    if (item?.thumbnailMediaId) keep.add(item.thumbnailMediaId);
    (item?.attachments || []).forEach((a) => keep.add(a.id));
    cleanupTemps(keep);
    pendingDeleteIdsRef.current = [];
    onClose();
  };

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen && !editingImage,
    stopPropagation: true,
    onSwipeRight: handleClose,
  });

  if (!isOpen) return null;

  const handleSaveEdited = async (blob: Blob, nextFileName: string) => {
    const newId = `fix-img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: nextFileName,
      mimeType: blob.type || 'image/jpeg',
      size: blob.size,
      blob,
      createdAt: new Date().toISOString(),
    });
    tempMediaIdsRef.current.push(newId);
    setThumbnailMediaId(newId);
    setThumbnailUrl(undefined);
    setEditingImage(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return;
    const parsedQty = quantity.trim() !== '' ? Number(quantity) : undefined;
    const nowIso = new Date().toISOString();
    const keep = new Set<string>();
    if (thumbnailMediaId) keep.add(thumbnailMediaId);
    attachments.forEach((a) => keep.add(a.id));
    cleanupTemps(keep);
    if (item?.thumbnailMediaId && !keep.has(item.thumbnailMediaId)) {
      deleteMediaBlob(item.thumbnailMediaId).catch(() => {});
    }
    pendingDeleteIdsRef.current.forEach((id) => {
      if (!keep.has(id)) deleteMediaBlob(id).catch(() => {});
    });
    pendingDeleteIdsRef.current = [];
    onSave(
      {
        id: item?.id || `fix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        category: category.trim(),
        quantity: parsedQty !== undefined && Number.isFinite(parsedQty) ? parsedQty : undefined,
        location: location.trim(),
        condition: condition.trim() || '良好',
        spec: spec.trim(),
        lastCheckedDate: lastCheckedDate.trim(),
        hidden,
        thumbnailMediaId,
        thumbnailUrl,
        attachments,
        remarks: remarks.trim(),
        createdAt: item?.createdAt || nowIso,
        updatedAt: nowIso,
      },
      isNew
    );
  };

  const hasPhoto = Boolean(thumbnailMediaId || thumbnailUrl);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3 sm:p-4"
      {...modalSwipe}
    >
      <div className="fixed inset-0" onClick={handleClose} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-xl max-h-[90dvh] flex flex-col rounded-2xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
        <ModalActionHeader
          title={isNew ? '什器を新規登録' : '什器情報を編集'}
          isHidden={Boolean(item?.hidden)}
          onClose={handleClose}
        />

        <form
          id="fixture-item-form"
          onSubmit={handleSubmit}
          className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3.5"
        >
          {/* Photo */}
          <div
            {...photoDrop.dropZoneProps}
            className={`flex items-center gap-3.5 p-3 rounded-xl border transition-colors ${
              photoDrop.isDragging
                ? 'bg-[#EDF3F7] dark:bg-[#1E2B36] border-dashed border-[#2D5A7B] dark:border-[#5B96C2] ring-1 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                : 'bg-[#FAFAF8] dark:bg-[#181A1E] border-[#E0E0DB] dark:border-[#2D3138]'
            }`}
          >
            <div className="w-16 h-16 rounded-xl overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] flex items-center justify-center text-[#7C818A] shrink-0">
              {resolvedPreview && !previewFailed ? (
                <img
                  src={resolvedPreview}
                  alt={name || '什器写真'}
                  referrerPolicy="no-referrer"
                  onError={() => setPreviewFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Package className="w-6 h-6" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] flex items-center gap-1.5 flex-wrap">
                <span>
                  {photoDrop.isDragging ? 'ここに画像をドロップして登録' : '什器写真'}
                </span>
                {!photoDrop.isDragging && (
                  <span className="hidden md:inline text-[10px] font-normal text-[#8E95A0]">
                    · ドラッグ＆ドロップ可
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <CameraCaptureButton
                  onCapture={handleFileChange}
                  label="写真を撮影"
                  fileNamePrefix="fixture_photo"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] inline-flex items-center gap-1"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{hasPhoto ? '変更' : '写真を選択'}</span>
                </button>
                {hasPhoto && (
                  <>
                    <button
                      type="button"
                      onClick={() => setEditingImage(true)}
                      className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>編集</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setThumbnailMediaId(undefined);
                        setThumbnailUrl(undefined);
                      }}
                      className="h-8 px-2 rounded-lg text-xs text-[#7C818A] hover:text-[#C43E3E] inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>解除</span>
                    </button>
                  </>
                )}
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) handleFileChange(f);
                  }}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              品名 <span className="text-[#C43E3E]">*</span>
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例: 待合室木製ベンチ / 業務用製氷機"
              className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                区分
              </label>
              <input
                type="text"
                list="fixture-category-options"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="例: 椅子・ベンチ / 厨房・家電"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
              <datalist id="fixture-category-options">
                {categorySuggestions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
              {categorySuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {categorySuggestions.map((opt) => (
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

            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                数量
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="例: 6"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                状態
              </label>
              <input
                type="text"
                list="fixture-condition-options"
                value={condition}
                onChange={(e) => setCondition(e.target.value)}
                placeholder="例: 良好 / 要修理"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
              <datalist id="fixture-condition-options">
                {FIXTURE_CONDITION_SUGGESTIONS.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
                設置・保管場所
              </label>
              <input
                type="text"
                list="fixture-location-options"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="例: 待合所 1F ロビー"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
              <datalist id="fixture-location-options">
                {locationSuggestions.map((opt) => (
                  <option key={opt} value={opt} />
                ))}
              </datalist>
              {locationSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {locationSuggestions.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setLocation(opt)}
                      className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                        location === opt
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
                型番・仕様
              </label>
              <input
                type="text"
                value={spec}
                onChange={(e) => setSpec(e.target.value)}
                placeholder="例: メーカー・型番・サイズなど"
                className="w-full h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              最終点検日
            </label>
            <input
              type="date"
              value={lastCheckedDate}
              onChange={(e) => setLastCheckedDate(e.target.value)}
              className="w-full sm:w-56 h-10 px-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm font-mono text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] mb-1">
              備考
            </label>
            <textarea
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="不具合・修理依頼先・保守上の注意点など..."
              className="w-full px-3 py-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B] resize-y"
            />
          </div>

          <EntityAttachmentsEditor
            idPrefix="fix-att"
            attachments={attachments}
            thumbnailMediaId={thumbnailMediaId}
            thumbnailUrl={thumbnailUrl}
            onChangeAttachments={setAttachments}
            onSelectThumbnail={(mediaId, url) => {
              setThumbnailMediaId(mediaId);
              setThumbnailUrl(url);
            }}
            onTrackTempMediaId={(id) => tempMediaIdsRef.current.push(id)}
            onQueueDeleteMediaId={(id) => pendingDeleteIdsRef.current.push(id)}
          />

          {canManageHidden && (
            <label className="flex items-center gap-2 text-xs text-[#5A5E66] dark:text-[#A6ACB5] cursor-pointer">
              <input
                type="checkbox"
                checked={hidden}
                onChange={(e) => setHidden(e.target.checked)}
                className="h-4 w-4 rounded accent-[#2D5A7B]"
              />
              <span>一覧から非表示にする（廃棄・撤去済みなど）</span>
            </label>
          )}

        </form>

        <ModalActionFooter
          formId="fixture-item-form"
          onCancel={handleClose}
          saveLabel={isNew ? '登録する' : '保存する'}
          canDelete={!isNew && Boolean(item)}
          isHidden={Boolean(item?.hidden)}
          canRestore={canManageHidden}
          onRestore={
            item
              ? () => {
                  setHidden(false);
                  onSave({ ...item, hidden: false, updatedAt: new Date().toISOString() }, false);
                }
              : undefined
          }
          deleteConfirmMessage={`「${item?.name || 'この什器'}」を非表示にしますか？（開発者以外からは見えなくなります）`}
          onConfirmDelete={
            item
              ? () => {
                  cleanupTemps(new Set());
                  onDelete(item.id);
                }
              : undefined
          }
          resetKey={`${isOpen}-${item?.id || 'new'}`}
        />
      </div>

      {editingImage && (
        <ImageEditorModal
          isOpen={editingImage}
          mediaId={thumbnailMediaId}
          fallbackUrl={thumbnailUrl}
          fileName={`${name.trim() || 'fixture'}.jpg`}
          initialTool="crop"
          initialAspect="1:1"
          onClose={() => setEditingImage(false)}
          onSave={handleSaveEdited}
        />
      )}
    </div>
  );
};

export const MasterCatalogView: React.FC<MasterCatalogViewProps> = ({
  kind,
  facilities,
  fixtures,
  otherItems = [],
  adhocMaintenances = [],
  adhocMaintenanceDetails = [],
  adhocMaintenanceProcesses = [],
  inspectionLogs = [],
  inspectionLogDetails = [],
  inspections = [],
  staff = [],
  allTargets,
  selectedTargetId,
  onSelectTarget,
  sheetTabName,
  canViewHidden = false,
  facilityCategoryOptions = [],
  fixtureCategoryOptions = [],
  fixtureLocationOptions = [],
  otherCategoryOptions = [],
  otherLocationOptions = [],
  onSaveFacility,
  onDeleteFacility,
  onReorderFacilities,
  onSaveFixture,
  onDeleteFixture,
  onReorderFixtures,
  onSaveOtherItem,
  onDeleteOtherItem,
  onReorderOtherItems,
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
  onQuickAddFiles,
  onSetThumbnail,
  onSaveEditedImage,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showHidden, setShowHidden] = useState(false);
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [internalSelectedId, setInternalSelectedId] = useState('');

  const lightboxSwipe = useHorizontalSwipe({
    enabled: Boolean(lightbox),
    stopPropagation: true,
    onSwipeRight: () => setLightbox(null),
  });

  const [facilityModalOpen, setFacilityModalOpen] = useState(false);
  const [editingFacility, setEditingFacility] = useState<FacilityItem | null>(null);
  const [fixtureModalOpen, setFixtureModalOpen] = useState(false);
  const [editingFixture, setEditingFixture] = useState<FixtureItem | null>(null);

  const effectiveShowHidden = Boolean(canViewHidden && showHidden);
  const activeSelectedId = selectedTargetId !== undefined ? selectedTargetId : internalSelectedId;
  const setSelectedTarget = (id: string) => {
    if (onSelectTarget) {
      onSelectTarget(id);
    } else {
      setInternalSelectedId(id);
    }
  };

  useEffect(() => {
    if (!canViewHidden && showHidden) {
      setShowHidden(false);
    }
  }, [canViewHidden, showHidden]);

  useEffect(() => {
    setSearchQuery('');
    setCategoryFilter('ALL');
    setStatusFilter('ALL');
    if (selectedTargetId === undefined) {
      setInternalSelectedId('');
    }
  }, [kind]);

  const isFacility = kind === 'facilities';
  const isOther = kind === 'other';
  const isFacilityLike = isFacility || isOther;
  const activeFacilityLikeItems: FacilityItem[] = isOther ? otherItems : facilities;
  const activeFacilityLikeReorderHandler = isOther ? onReorderOtherItems : onReorderFacilities;
  const defaultTabLabel = isFacility ? '施設一覧' : isOther ? '他（項目外設備）' : '什器一覧';
  const nounLabel = isFacility ? '施設' : isOther ? '設備' : '什器';
  const displayTabName = sheetTabName?.trim() || (isOther ? '他' : defaultTabLabel);

  const selectedTarget: UnifiedTarget | null = useMemo(() => {
    if (!activeSelectedId) return null;
    if (isFacilityLike) {
      const found = activeFacilityLikeItems.find((f) => idsEqual(f.id, activeSelectedId));
      if (!found || (!canViewHidden && found.hidden)) return null;
      return isOther
        ? { kind: 'other', item: found }
        : { kind: 'facilities', item: found };
    }
    const found = fixtures.find((fx) => idsEqual(fx.id, activeSelectedId));
    if (!found || (!canViewHidden && found.hidden)) return null;
    return { kind: 'fixtures', item: found };
  }, [activeSelectedId, isFacilityLike, isOther, activeFacilityLikeItems, fixtures, canViewHidden]);

  const effectiveTargets = useMemo(
    () =>
      allTargets && allTargets.length > 0
        ? allTargets
        : buildAllTargets({ facilities, fixtures, otherItems }),
    [allTargets, facilities, fixtures, otherItems]
  );

  const targetLookup = useMemo(() => buildTargetLookup(effectiveTargets), [effectiveTargets]);

  const linkedCountMap = useMemo(() => {
    const map = new Map<string, { inspections: number; maintenance: number }>();
    const ids = isFacilityLike
      ? activeFacilityLikeItems.map((f) => f.id)
      : fixtures.map((fx) => fx.id);
    ids.forEach((id) => {
      map.set(id, { inspections: 0, maintenance: 0 });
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
  }, [
    isFacilityLike,
    activeFacilityLikeItems,
    fixtures,
    inspectionLogs,
    adhocMaintenances,
    effectiveTargets,
    targetLookup,
  ]);

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    const managed = isOther
      ? otherCategoryOptions
      : isFacility
        ? facilityCategoryOptions
        : fixtureCategoryOptions;
    managed.forEach((opt) => {
      if (opt.trim()) set.add(opt.trim());
    });
    if (isFacilityLike) {
      activeFacilityLikeItems.forEach((f) => {
        if (!effectiveShowHidden && f.hidden) return;
        if (f.category) set.add(f.category);
      });
    } else {
      fixtures.forEach((item) => {
        if (!effectiveShowHidden && item.hidden) return;
        if (item.category) set.add(item.category);
      });
    }
    return Array.from(set);
  }, [
    isFacilityLike,
    isFacility,
    isOther,
    facilityCategoryOptions,
    fixtureCategoryOptions,
    otherCategoryOptions,
    activeFacilityLikeItems,
    fixtures,
    effectiveShowHidden,
  ]);

  const statusOptions = useMemo(() => {
    const set = new Set<string>();
    if (isFacilityLike) {
      activeFacilityLikeItems.forEach((f) => {
        if (!effectiveShowHidden && f.hidden) return;
        if (f.status) set.add(f.status);
      });
    } else {
      fixtures.forEach((item) => {
        if (!effectiveShowHidden && item.hidden) return;
        if (item.condition) set.add(item.condition);
      });
    }
    return Array.from(set);
  }, [isFacilityLike, activeFacilityLikeItems, fixtures, effectiveShowHidden]);

  const hiddenCount = useMemo(
    () =>
      canViewHidden
        ? isFacilityLike
          ? activeFacilityLikeItems.filter((f) => f.hidden).length
          : fixtures.filter((item) => item.hidden).length
        : 0,
    [canViewHidden, isFacilityLike, activeFacilityLikeItems, fixtures]
  );

  const filteredFacilities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeFacilityLikeItems.filter((f) => {
      if (!effectiveShowHidden && f.hidden) return false;
      if (categoryFilter !== 'ALL' && f.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.location.toLowerCase().includes(q) ||
        f.status.toLowerCase().includes(q) ||
        f.manager.toLowerCase().includes(q) ||
        f.remarks.toLowerCase().includes(q)
      );
    });
  }, [activeFacilityLikeItems, effectiveShowHidden, categoryFilter, statusFilter, searchQuery]);

  const filteredFixtures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return fixtures.filter((item) => {
      if (!effectiveShowHidden && item.hidden) return false;
      if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
      if (statusFilter !== 'ALL' && item.condition !== statusFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.location.toLowerCase().includes(q) ||
        item.condition.toLowerCase().includes(q) ||
        item.spec.toLowerCase().includes(q) ||
        item.remarks.toLowerCase().includes(q)
      );
    });
  }, [fixtures, effectiveShowHidden, categoryFilter, statusFilter, searchQuery]);

  const facilityReorder = useLongPressReorder({
    enabled:
      isFacilityLike && Boolean(activeFacilityLikeReorderHandler) && filteredFacilities.length > 1,
    onReorder: (fromId, toId) => activeFacilityLikeReorderHandler?.(fromId, toId),
  });

  const fixtureReorder = useLongPressReorder({
    enabled: !isFacilityLike && Boolean(onReorderFixtures) && filteredFixtures.length > 1,
    onReorder: (fromId, toId) => onReorderFixtures?.(fromId, toId),
  });

  const totalCount = isFacilityLike
    ? activeFacilityLikeItems.filter((f) => !f.hidden).length
    : fixtures.filter((item) => !item.hidden).length;
  const visibleCount = isFacilityLike
    ? filteredFacilities.filter((f) => !f.hidden).length
    : filteredFixtures.filter((item) => !item.hidden).length;

  const secondaryMetric = useMemo(() => {
    if (isFacilityLike) {
      const needsCare = activeFacilityLikeItems.filter(
        (f) =>
          !f.hidden &&
          (f.status.includes('修繕') ||
            f.status.includes('補修') ||
            f.status.includes('観察') ||
            f.status.includes('休止'))
      ).length;
      return { label: '要確認・修繕', value: `${needsCare}`, unit: '件' };
    }
    const totalQty = filteredFixtures
      .filter((item) => !item.hidden)
      .reduce((acc, item) => acc + (item.quantity || 0), 0);
    return { label: '表示合計数量', value: `${totalQty.toLocaleString()}`, unit: '点' };
  }, [isFacilityLike, activeFacilityLikeItems, filteredFixtures]);

  const hasActiveFilters =
    Boolean(searchQuery) || categoryFilter !== 'ALL' || statusFilter !== 'ALL';

  const handleOpenNew = () => {
    if (isFacilityLike) {
      setEditingFacility(null);
      setFacilityModalOpen(true);
    } else {
      setEditingFixture(null);
      setFixtureModalOpen(true);
    }
  };

  const EmptyIcon = isFacility ? Building2 : isOther ? Wrench : Package;

  const desktopActiveTarget: UnifiedTarget | null = useMemo(() => {
    if (selectedTarget) return selectedTarget;
    if (isFacilityLike) {
      const first = filteredFacilities[0];
      if (!first) return null;
      return isOther ? { kind: 'other', item: first } : { kind: 'facilities', item: first };
    }
    const first = filteredFixtures[0];
    return first ? { kind: 'fixtures', item: first } : null;
  }, [selectedTarget, isFacilityLike, isOther, filteredFacilities, filteredFixtures]);

  const handleEditTarget = (target: UnifiedTarget) => {
    if (target.kind === 'fixtures') {
      setEditingFixture(target.item);
      setFixtureModalOpen(true);
    } else if (target.kind === 'facilities' || target.kind === 'other') {
      setEditingFacility(target.item);
      setFacilityModalOpen(true);
    }
  };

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
                  <EmptyIcon className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                  <span className="truncate">{defaultTabLabel}</span>
                </h1>
                <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                  <span className="font-semibold text-[#2D5A7B] dark:text-[#70A6CE]">
                    {visibleCount}/{totalCount}件
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {secondaryMetric.label} {secondaryMetric.value}
                    {secondaryMetric.unit}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleOpenNew}
                title={`スプレッドシート「${displayTabName}」へ追加`}
                className="h-9 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isFacility ? '施設を追加' : isOther ? '追加' : '什器を追加'}</span>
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
                  isFacility
                    ? '施設名・区分・場所・管理担当・備考で検索...'
                    : isOther
                      ? '設備名・区分・場所・管理担当・備考で検索...'
                      : '品名・区分・設置場所・型番仕様・備考で検索...'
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

            {/* Filter Selects */}
            <div className="grid grid-cols-2 gap-1.5 min-w-0">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="区分で絞り込み"
                className="w-full min-w-0 h-8 px-2 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              >
                <option value="ALL">すべての区分</option>
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label="状態で絞り込み"
                className="w-full min-w-0 h-8 px-2 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              >
                <option value="ALL">すべての状態</option>
                {statusOptions.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {((canViewHidden && hiddenCount > 0) || hasActiveFilters) && (
              <div className="flex items-center justify-between gap-2">
                {canViewHidden && hiddenCount > 0 ? (
                  <label className="h-7 px-2 rounded-md bg-[#F4F4F2] dark:bg-[#24272C] inline-flex items-center gap-1.5 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={effectiveShowHidden}
                      onChange={(e) => setShowHidden(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-[#2D5A7B]"
                    />
                    <span>非表示 ({hiddenCount})</span>
                  </label>
                ) : (
                  <span />
                )}

                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('ALL');
                      setStatusFilter('ALL');
                    }}
                    className="h-7 px-2.5 rounded-md bg-[#EAEAE6] dark:bg-[#24272C] text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white"
                  >
                    リセット
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Scrollable List */}
          <div className="flex-1 min-h-0 overflow-y-auto md:overflow-visible lg:overflow-y-auto overflow-x-hidden overscroll-y-contain md:overscroll-auto pb-4 lg:pb-6">
            {visibleCount === 0 ? (
              <div className="py-12 px-4 text-center space-y-2.5">
                <EmptyIcon className="w-7 h-7 mx-auto text-[#8E95A0]" />
                <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                  {hasActiveFilters
                    ? `条件に一致する${nounLabel}がありません。`
                    : `まだ${nounLabel}が登録されていません。`}
                </p>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCategoryFilter('ALL');
                      setStatusFilter('ALL');
                    }}
                    className="h-8 px-3 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                  >
                    絞り込みを解除
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleOpenNew}
                    className="h-8 px-3.5 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-medium inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{`最初の${nounLabel}を登録`}</span>
                  </button>
                )}
              </div>
            ) : isFacilityLike ? (
              <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31] bg-white dark:bg-[#1C1E22] lg:bg-transparent lg:dark:bg-transparent">
                {filteredFacilities.map((f) => {
                  const isDragging = facilityReorder.draggingId === f.id;
                  const isDragOver =
                    facilityReorder.dragOverId === f.id && facilityReorder.draggingId !== f.id;
                  const counts = linkedCountMap.get(f.id) || { inspections: 0, maintenance: 0 };
                  const isDesktopSelected =
                    desktopActiveTarget !== null && idsEqual(desktopActiveTarget.item.id, f.id);
                  return (
                    <div
                      key={f.id}
                      {...facilityReorder.getItemProps(f.id)}
                      style={facilityReorder.getDragStyle(f.id)}
                      onClick={() => {
                        if (facilityReorder.shouldSuppressClick()) return;
                        setSelectedTarget(f.id);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedTarget(f.id);
                        }
                      }}
                      className={`p-3 cursor-pointer space-y-1.5 select-none transition-colors ${
                        facilityReorder.isTouchDragging && isDragging
                          ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                          : isDragOver
                            ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                            : isDesktopSelected
                              ? 'lg:bg-[#EDF3F7] lg:dark:bg-[#1E2B36] lg:ring-1 lg:ring-inset lg:ring-[#2D5A7B]/35 lg:dark:ring-[#5B96C2]/40 hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] lg:hover:bg-[#EDF3F7] lg:dark:hover:bg-[#1E2B36]'
                              : 'hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] lg:hover:bg-white lg:dark:hover:bg-[#22252B]'
                      } ${f.hidden ? 'opacity-60' : ''}`}
                    >
                      <div className="flex items-start gap-2.5">
                        {activeFacilityLikeReorderHandler && filteredFacilities.length > 1 && (
                          <GripVertical className="hidden lg:block w-3.5 h-3.5 mt-3 text-[#B5B9C0] dark:text-[#4D535E] shrink-0" />
                        )}
                        <CatalogThumb
                          kind={isOther ? 'other' : 'facilities'}
                          mediaId={f.thumbnailMediaId}
                          url={f.thumbnailUrl}
                          title={f.name}
                          onPreview={setLightbox}
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{f.name}</span>
                              {(f.attachments || []).length > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-normal text-[#2D5A7B] dark:text-[#70A6CE] shrink-0 tabular-nums">
                                  <Paperclip className="w-3 h-3" />
                                  <span>{(f.attachments || []).length}</span>
                                </span>
                              )}
                              {f.hidden && (
                                <EyeOff className="w-3 h-3 text-[#8E95A0] shrink-0" />
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <ChevronRight className="w-4 h-4 text-[#A0A5AE] dark:text-[#555B66] lg:hidden" />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                            {f.status && (
                              <span className={`font-medium ${getStatusTextClass(f.status)}`}>
                                {f.status}
                              </span>
                            )}
                            {f.status && (f.category || f.location) && (
                              <span aria-hidden="true">·</span>
                            )}
                            {(f.category || f.location) && (
                              <span className="truncate">
                                {[f.category, f.location].filter(Boolean).join(' · ')}
                              </span>
                            )}
                            {f.manager && (
                              <StaffChips names={f.manager} variant="manager" size="xs" />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                            <span>点検 {counts.inspections}</span>
                            <span aria-hidden="true">·</span>
                            <span>整備 {counts.maintenance}</span>
                            {(f.lastCheckedDate || f.nextCheckDate) && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {f.nextCheckDate
                                    ? `次回 ${formatShortDate(f.nextCheckDate)}`
                                    : `前回 ${formatShortDate(f.lastCheckedDate || '')}`}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31] bg-white dark:bg-[#1C1E22] lg:bg-transparent lg:dark:bg-transparent">
                {filteredFixtures.map((item) => {
                  const isDragging = fixtureReorder.draggingId === item.id;
                  const isDragOver =
                    fixtureReorder.dragOverId === item.id &&
                    fixtureReorder.draggingId !== item.id;
                  const counts = linkedCountMap.get(item.id) || {
                    inspections: 0,
                    maintenance: 0,
                  };
                  const isDesktopSelected =
                    desktopActiveTarget !== null && idsEqual(desktopActiveTarget.item.id, item.id);
                  return (
                    <div
                      key={item.id}
                      {...fixtureReorder.getItemProps(item.id)}
                      style={fixtureReorder.getDragStyle(item.id)}
                      onClick={() => {
                        if (fixtureReorder.shouldSuppressClick()) return;
                        setSelectedTarget(item.id);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedTarget(item.id);
                        }
                      }}
                      className={`p-3 cursor-pointer space-y-1.5 select-none transition-colors ${
                        fixtureReorder.isTouchDragging && isDragging
                          ? 'bg-[#EAEAE6] dark:bg-[#24272C] shadow-lg ring-2 ring-[#2D5A7B] dark:ring-[#5B96C2]'
                          : isDragOver
                            ? 'bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 ring-1 ring-inset ring-[#2D5A7B] dark:ring-[#5B96C2]'
                            : isDesktopSelected
                              ? 'lg:bg-[#EDF3F7] lg:dark:bg-[#1E2B36] lg:ring-1 lg:ring-inset lg:ring-[#2D5A7B]/35 lg:dark:ring-[#5B96C2]/40 hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] lg:hover:bg-[#EDF3F7] lg:dark:hover:bg-[#1E2B36]'
                              : 'hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] lg:hover:bg-white lg:dark:hover:bg-[#22252B]'
                      } ${item.hidden ? 'opacity-60' : ''}`}
                    >
                      <div className="flex items-start gap-2.5">
                        {onReorderFixtures && filteredFixtures.length > 1 && (
                          <GripVertical className="hidden lg:block w-3.5 h-3.5 mt-3 text-[#B5B9C0] dark:text-[#4D535E] shrink-0" />
                        )}
                        <CatalogThumb
                          kind="fixtures"
                          mediaId={item.thumbnailMediaId}
                          url={item.thumbnailUrl}
                          title={item.name}
                          onPreview={setLightbox}
                        />
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{item.name}</span>
                              {(item.attachments || []).length > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-[11px] font-normal text-[#2D5A7B] dark:text-[#70A6CE] shrink-0 tabular-nums">
                                  <Paperclip className="w-3 h-3" />
                                  <span>{(item.attachments || []).length}</span>
                                </span>
                              )}
                              {item.hidden && (
                                <EyeOff className="w-3 h-3 text-[#8E95A0] shrink-0" />
                              )}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <ChevronRight className="w-4 h-4 text-[#A0A5AE] dark:text-[#555B66] lg:hidden" />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                            {item.condition && (
                              <span className={`font-medium ${getStatusTextClass(item.condition)}`}>
                                {item.condition}
                              </span>
                            )}
                            {item.condition &&
                              (item.category || item.location || item.quantity !== undefined) && (
                                <span aria-hidden="true">·</span>
                              )}
                            <span className="truncate">
                              {[
                                item.category,
                                item.quantity !== undefined ? `${item.quantity}点` : '',
                                item.location,
                              ]
                                .filter(Boolean)
                                .join(' · ') || '-'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                            <span>点検 {counts.inspections}</span>
                            <span aria-hidden="true">·</span>
                            <span>整備 {counts.maintenance}</span>
                            {item.lastCheckedDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>点検 {formatShortDate(item.lastCheckedDate)}</span>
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
          {desktopActiveTarget ? (
            <TargetDetailView
              mode="panel"
              target={desktopActiveTarget}
              adhocMaintenances={adhocMaintenances}
              adhocMaintenanceDetails={adhocMaintenanceDetails}
              adhocMaintenanceProcesses={adhocMaintenanceProcesses}
              inspectionLogs={inspectionLogs}
              inspectionLogDetails={inspectionLogDetails}
              inspections={inspections}
              staff={staff}
              allTargets={effectiveTargets}
              canViewHidden={canViewHidden}
              onEdit={() => handleEditTarget(desktopActiveTarget)}
              onOpenAdhoc={(item) => onOpenAdhoc?.(item)}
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
                onQuickAddFiles
                  ? (files) => onQuickAddFiles(kind, desktopActiveTarget.item.id, files)
                  : undefined
              }
              onSetThumbnail={
                onSetThumbnail
                  ? (att) => onSetThumbnail(kind, desktopActiveTarget.item.id, att)
                  : undefined
              }
              onSaveEditedImage={
                onSaveEditedImage
                  ? (att, blob, nextName) =>
                      onSaveEditedImage(kind, desktopActiveTarget.item.id, att, blob, nextName)
                  : undefined
              }
            />
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2.5">
              <EmptyIcon className="w-8 h-8 text-[#8E95A0]" />
              <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                左の一覧から{nounLabel}を選択すると、詳細・点検・整備が表示されます。
              </p>
            </div>
          )}
        </section>
      </main>

      {/* MOBILE / TABLET SINGLE MODAL: 詳細・点検・整備 */}
      {selectedTarget && (
        <div className="lg:hidden">
          <TargetDetailView
            mode="modal"
            target={selectedTarget}
            adhocMaintenances={adhocMaintenances}
            adhocMaintenanceDetails={adhocMaintenanceDetails}
            adhocMaintenanceProcesses={adhocMaintenanceProcesses}
            inspectionLogs={inspectionLogs}
            inspectionLogDetails={inspectionLogDetails}
            inspections={inspections}
            staff={staff}
            allTargets={effectiveTargets}
            canViewHidden={canViewHidden}
            onClose={() => setSelectedTarget('')}
            onEdit={() => handleEditTarget(selectedTarget)}
            onOpenAdhoc={(item) => onOpenAdhoc?.(item)}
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
              onQuickAddFiles
                ? (files) => onQuickAddFiles(kind, selectedTarget.item.id, files)
                : undefined
            }
            onSetThumbnail={
              onSetThumbnail
                ? (att) => onSetThumbnail(kind, selectedTarget.item.id, att)
                : undefined
            }
            onSaveEditedImage={
              onSaveEditedImage
                ? (att, blob, nextName) =>
                    onSaveEditedImage(kind, selectedTarget.item.id, att, blob, nextName)
                : undefined
            }
          />
        </div>
      )}

      {/* Modals */}
      <FacilityModal
        variant={isOther ? 'other' : 'facilities'}
        isOpen={facilityModalOpen}
        item={editingFacility}
        categoryOptions={isOther ? otherCategoryOptions : facilityCategoryOptions}
        locationOptions={isOther ? otherLocationOptions : undefined}
        canManageHidden={Boolean(canViewHidden)}
        onClose={() => {
          setFacilityModalOpen(false);
          setEditingFacility(null);
        }}
        onSave={(saved, isNew) => {
          if (isOther) {
            onSaveOtherItem?.(saved, isNew);
          } else {
            onSaveFacility(saved, isNew);
          }
          setFacilityModalOpen(false);
          setEditingFacility(null);
        }}
        onDelete={(id) => {
          if (isOther) {
            onDeleteOtherItem?.(id);
          } else {
            onDeleteFacility(id);
          }
          setFacilityModalOpen(false);
          setEditingFacility(null);
        }}
      />

      <FixtureModal
        isOpen={fixtureModalOpen}
        item={editingFixture}
        categoryOptions={fixtureCategoryOptions}
        locationOptions={fixtureLocationOptions}
        canManageHidden={Boolean(canViewHidden)}
        onClose={() => {
          setFixtureModalOpen(false);
          setEditingFixture(null);
        }}
        onSave={(saved, isNew) => {
          onSaveFixture(saved, isNew);
          setFixtureModalOpen(false);
          setEditingFixture(null);
        }}
        onDelete={(id) => {
          onDeleteFixture(id);
          setFixtureModalOpen(false);
          setEditingFixture(null);
        }}
      />

      {/* Lightbox */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4"
          {...lightboxSwipe}
        >
          <div className="fixed inset-0" onClick={() => setLightbox(null)} aria-hidden="true" />
          <div className="relative z-10 w-full max-w-3xl max-h-[90dvh] flex flex-col rounded-2xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-[#E0E0DB] dark:border-[#2D3138] shrink-0">
              <div className="min-w-0 flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                  {lightbox.title}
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
                alt={lightbox.title}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[75vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
};

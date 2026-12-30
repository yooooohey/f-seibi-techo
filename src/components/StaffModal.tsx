import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  MessageCircle,
  QrCode,
  Sparkles,
  Upload,
  User,
} from 'lucide-react';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import { hashStaffPassword } from '../services/authApi';
import { deleteMediaBlob, saveMediaBlob } from '../services/storage';
import {
  getStaffFullName,
  normalizeStaffAuthority,
  STAFF_AUTHORITIES,
  STAFF_DEPARTMENT_SUGGESTIONS,
  STAFF_EMPLOYMENT_STATUSES,
  STAFF_RESPONSIBILITY_SUGGESTIONS,
  STAFF_ROLE_SUGGESTIONS,
  StaffAuthority,
  StaffEmploymentStatus,
  StaffMember,
} from '../types';
import { inferFirstNameKana, inferLastNameKana, toHiragana } from '../utils/japaneseKana';
import { formatCommaNames, parseCommaTokens } from '../utils/staffList';
import { useResolvedMediaUrl } from '../utils/statusStyles';
import { CameraCaptureButton } from './CameraCaptureButton';
import { ImageEditorModal } from './ImageEditorModal';
import { ModalActionFooter, ModalActionHeader } from './ModalActionHeader';

interface StaffModalProps {
  isOpen: boolean;
  staff: StaffMember | null;
  existingStaff?: StaffMember[];
  responsibilityOptions?: string[];
  canManageHidden?: boolean;
  canAssignDeveloper?: boolean;
  canDeleteStaff?: boolean;
  canEditAuthority?: boolean;
  onClose: () => void;
  onSave: (staff: StaffMember, isNew: boolean) => void;
  onDelete: (staffId: string) => void;
}

export const StaffModal: React.FC<StaffModalProps> = ({
  isOpen,
  staff,
  existingStaff = [],
  responsibilityOptions,
  canManageHidden = false,
  canAssignDeveloper = false,
  canDeleteStaff = true,
  canEditAuthority = true,
  onClose,
  onSave,
  onDelete,
}) => {
  const isNew = !staff;

  const [employmentStatus, setEmploymentStatus] = useState<StaffEmploymentStatus>('在籍');
  const [lastName, setLastName] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastNameKana, setLastNameKana] = useState('');
  const [firstNameKana, setFirstNameKana] = useState('');
  const [kanaManuallyEdited, setKanaManuallyEdited] = useState({ last: false, first: false });
  const [department, setDepartment] = useState('');
  const [employeeNumber, setEmployeeNumber] = useState('');
  const [existingPassword, setExistingPassword] = useState<string | undefined>(undefined);
  const [newPassword, setNewPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [role, setRole] = useState('');
  const [authority, setAuthority] = useState<StaffAuthority | ''>('一般');
  const [selectedResponsibilities, setSelectedResponsibilities] = useState<string[]>([]);
  const [customResponsibilityInput, setCustomResponsibilityInput] = useState('');
  const [qrCode, setQrCode] = useState('');
  const [photoMediaId, setPhotoMediaId] = useState<string | undefined>(undefined);
  const [photoUrl, setPhotoUrl] = useState<string | undefined>(undefined);
  const [email, setEmail] = useState('');
  const [lineId, setLineId] = useState('');

  const [isAnnotatorOpen, setIsAnnotatorOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tempBlobIdsRef = useRef<string[]>([]);

  const departmentSuggestions = useMemo(() => {
    const set = new Set<string>(STAFF_DEPARTMENT_SUGGESTIONS);
    existingStaff.forEach((s) => {
      if (s.department?.trim()) set.add(s.department.trim());
    });
    return Array.from(set);
  }, [existingStaff]);

  const responsibilityPresets = useMemo(() => {
    const base =
      responsibilityOptions && responsibilityOptions.length > 0
        ? responsibilityOptions
        : STAFF_RESPONSIBILITY_SUGGESTIONS;
    const set = new Set<string>(base);
    existingStaff.forEach((s) => {
      parseCommaTokens(s.responsibility).forEach((t) => set.add(t));
    });
    return Array.from(set);
  }, [existingStaff, responsibilityOptions]);

  useEffect(() => {
    if (!isOpen) return;
    tempBlobIdsRef.current = [];
    if (staff) {
      setEmploymentStatus(staff.employmentStatus || '在籍');
      setLastName(staff.lastName || '');
      setFirstName(staff.firstName || '');
      const initLastKana = (staff.lastNameKana || '').trim() || inferLastNameKana(staff.lastName || '');
      const initFirstKana =
        (staff.firstNameKana || '').trim() || inferFirstNameKana(staff.firstName || '');
      setLastNameKana(initLastKana);
      setFirstNameKana(initFirstKana);
      setKanaManuallyEdited({
        last: Boolean(staff.lastNameKana?.trim()),
        first: Boolean(staff.firstNameKana?.trim()),
      });
      setDepartment(staff.department || '');
      setEmployeeNumber(staff.employeeNumber || '');
      setExistingPassword(staff.password);
      setNewPassword('');
      setClearPassword(false);
      setShowPassword(false);
      setPasswordError(null);
      setSaving(false);
      setRole(staff.role || '');
      setAuthority(normalizeStaffAuthority(staff.authority));

      const tokens = parseCommaTokens(staff.responsibility);
      const basePresets =
        responsibilityOptions && responsibilityOptions.length > 0
          ? responsibilityOptions
          : STAFF_RESPONSIBILITY_SUGGESTIONS;
      const presetSet = new Set<string>(basePresets);
      existingStaff.forEach((s) => {
        parseCommaTokens(s.responsibility).forEach((t) => presetSet.add(t));
      });
      const matched: string[] = [];
      const custom: string[] = [];
      tokens.forEach((tok) => {
        if (presetSet.has(tok)) matched.push(tok);
        else custom.push(tok);
      });
      setSelectedResponsibilities(matched);
      setCustomResponsibilityInput(custom.join(', '));

      setQrCode(staff.qrCode || '');
      setPhotoMediaId(staff.photoMediaId);
      setPhotoUrl(staff.photoUrl);
      setEmail(staff.email || '');
      setLineId(staff.lineId || '');
    } else {
      setEmploymentStatus('在籍');
      setLastName('');
      setFirstName('');
      setLastNameKana('');
      setFirstNameKana('');
      setKanaManuallyEdited({ last: false, first: false });
      setDepartment('');
      setEmployeeNumber('');
      setExistingPassword(undefined);
      setNewPassword('');
      setClearPassword(false);
      setShowPassword(false);
      setPasswordError(null);
      setSaving(false);
      setRole('整備担当');
      setAuthority('一般');
      setSelectedResponsibilities([]);
      setCustomResponsibilityInput('');
      setQrCode('');
      setPhotoMediaId(undefined);
      setPhotoUrl(undefined);
      setEmail('');
      setLineId('');
    }
  }, [isOpen, staff, existingStaff]);

  const resolvedPhotoUrl = useResolvedMediaUrl(photoMediaId, photoUrl);
  const displayName = getStaffFullName({ lastName, firstName }) || 'スタッフ';

  const combinedResponsibilities = useMemo(() => {
    const merged = [
      ...selectedResponsibilities,
      ...parseCommaTokens(customResponsibilityInput),
    ];
    return formatCommaNames(merged);
  }, [selectedResponsibilities, customResponsibilityInput]);

  const duplicateEmployeeNumber = useMemo(() => {
    const trimmed = employeeNumber.trim().toLowerCase();
    if (!trimmed) return false;
    return existingStaff.some(
      (s) => s.id !== staff?.id && (s.employeeNumber || '').trim().toLowerCase() === trimmed
    );
  }, [employeeNumber, existingStaff, staff]);

  const applyPhotoFile = async (file: File) => {
    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|gif|webp|bmp|heic|heif)$/i.test(file.name)) {
      return;
    }
    const newId = `staff-photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: file.name || 'staff_photo.jpg',
      mimeType: file.type || 'image/jpeg',
      size: file.size,
      blob: file,
      createdAt: new Date().toISOString(),
    });
    tempBlobIdsRef.current.push(newId);
    setPhotoMediaId(newId);
    setPhotoUrl(undefined);
  };

  const photoDrop = useFileDropZone({
    accept: 'image/*',
    multiple: false,
    disabled: !isOpen,
    onDropFiles: async (files) => {
      if (files[0]) await applyPhotoFile(files[0]);
    },
  });

  const cleanupTempBlobs = (keepId?: string) => {
    tempBlobIdsRef.current.forEach((id) => {
      if (id !== keepId) {
        deleteMediaBlob(id).catch(() => {});
      }
    });
    tempBlobIdsRef.current = [];
  };

  const handleCancel = () => {
    cleanupTempBlobs(staff?.photoMediaId);
    onClose();
  };

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen && !isAnnotatorOpen,
    stopPropagation: true,
    onSwipeRight: handleCancel,
  });

  if (!isOpen) return null;

  const handleLastNameChange = (val: string) => {
    setLastName(val);
    if (!kanaManuallyEdited.last) {
      setLastNameKana(inferLastNameKana(val));
    }
  };

  const handleFirstNameChange = (val: string) => {
    setFirstName(val);
    if (!kanaManuallyEdited.first) {
      setFirstNameKana(inferFirstNameKana(val));
    }
  };

  const handleInferKanaNow = () => {
    const inferredLast = inferLastNameKana(lastName);
    const inferredFirst = inferFirstNameKana(firstName);
    if (inferredLast) setLastNameKana(inferredLast);
    if (inferredFirst) setFirstNameKana(inferredFirst);
    setKanaManuallyEdited({ last: false, first: false });
  };

  const toggleResponsibility = (item: string) => {
    setSelectedResponsibilities((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await applyPhotoFile(file);
  };

  const handleAnnotatedPhoto = async (blob: Blob, fileName: string) => {
    const newId = `staff-photo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    await saveMediaBlob({
      id: newId,
      name: fileName,
      mimeType: blob.type || 'image/jpeg',
      size: blob.size,
      blob,
      createdAt: new Date().toISOString(),
    });
    tempBlobIdsRef.current.push(newId);
    setPhotoMediaId(newId);
    setPhotoUrl(undefined);
    setIsAnnotatorOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lastName.trim() && !firstName.trim()) return;
    if (duplicateEmployeeNumber) return;

    setPasswordError(null);
    let finalPassword = clearPassword ? undefined : existingPassword;

    const trimmedNewPw = newPassword.trim();
    if (trimmedNewPw) {
      if (trimmedNewPw.length < 4 || trimmedNewPw.length > 128) {
        setPasswordError('パスワードは4〜128文字で入力してください。');
        return;
      }
      setSaving(true);
      const hashed = await hashStaffPassword(trimmedNewPw);
      setSaving(false);
      if (!hashed.ok || !hashed.hash) {
        setPasswordError(hashed.error || 'パスワードの設定に失敗しました。');
        return;
      }
      finalPassword = hashed.hash;
    }

    const nowIso = new Date().toISOString();
    cleanupTempBlobs(photoMediaId);
    if (staff?.photoMediaId && staff.photoMediaId !== photoMediaId) {
      deleteMediaBlob(staff.photoMediaId).catch(() => {});
    }

    const resolvedLastKana =
      toHiragana(lastNameKana).trim() || inferLastNameKana(lastName.trim());
    const resolvedFirstKana =
      toHiragana(firstNameKana).trim() || inferFirstNameKana(firstName.trim());

    onSave(
      {
        id: staff?.id || `staff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        employmentStatus,
        lastName: lastName.trim(),
        firstName: firstName.trim(),
        lastNameKana: resolvedLastKana,
        firstNameKana: resolvedFirstKana,
        department: department.trim(),
        employeeNumber: employeeNumber.trim(),
        password: finalPassword,
        role: role.trim(),
        authority: canEditAuthority
          ? authority || ''
          : normalizeStaffAuthority(staff?.authority) || '',
        responsibility: combinedResponsibilities || '',
        qrCode: qrCode.trim() || undefined,
        photoMediaId,
        photoUrl: photoUrl?.trim() || undefined,
        email: email.trim(),
        lineId: lineId.trim(),
        hidden: staff?.hidden,
        tablePrefs: staff?.tablePrefs,
        createdAt: staff?.createdAt || nowIso,
        updatedAt: nowIso,
      },
      isNew
    );
  };

  const hasPasswordConfigured = Boolean(existingPassword && !clearPassword);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
      {...modalSwipe}
    >
      <div className="fixed inset-0" onClick={handleCancel} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-xl bg-white dark:bg-[#1C1E22] rounded-xl border border-[#E0E0DB] dark:border-[#2D3138] shadow-xl overflow-hidden flex flex-col max-h-[92dvh]">
        {/* Top-Pinned Header */}
        <ModalActionHeader
          title={isNew ? 'スタッフを新規登録' : 'スタッフ情報の編集'}
          icon={<User className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />}
          isHidden={Boolean(staff?.hidden)}
          onClose={handleCancel}
        />

        {/* Form */}
        <form id="staff-modal-form" onSubmit={handleSubmit} className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {/* Top Profile Row: Photo + Employment Status */}
          <div
            {...photoDrop.dropZoneProps}
            className={`flex flex-col sm:flex-row sm:items-center gap-3 pb-3 border-b transition-colors ${
              photoDrop.isDragging
                ? 'p-2.5 -mx-2.5 rounded-xl bg-[#EDF3F7] dark:bg-[#1E2B36] border border-dashed border-[#2D5A7B] dark:border-[#5B96C2]'
                : 'border-[#ECECE8] dark:border-[#2B3038]'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="w-16 h-16 aspect-square rounded-lg overflow-hidden bg-[#EAEAE6] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#2D3138] shrink-0 flex items-center justify-center">
                {resolvedPhotoUrl ? (
                  <img
                    src={resolvedPhotoUrl}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <User className="w-7 h-7 text-[#7C818A]" />
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] flex items-center gap-1.5 flex-wrap">
                  <span>{photoDrop.isDragging ? 'ここに画像をドロップして登録' : '写真'}</span>
                  {!photoDrop.isDragging && (
                    <span className="hidden md:inline text-[10px] font-normal text-[#8E95A0]">
                      · ドラッグ＆ドロップ可
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <CameraCaptureButton
                    onCapture={applyPhotoFile}
                    label="写真を撮影"
                    fileNamePrefix="staff_photo"
                    className="h-8 px-2.5 rounded-md border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2F343D] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-2.5 rounded-md border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2F343D] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>写真を選択</span>
                  </button>
                  {resolvedPhotoUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() => setIsAnnotatorOpen(true)}
                        className="h-8 px-2.5 rounded-md border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2F343D] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                      >
                        編集
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoMediaId(undefined);
                          setPhotoUrl(undefined);
                        }}
                        className="h-8 px-2 rounded-md text-xs text-[#C43E3E] dark:text-[#E06C6C] hover:bg-[#FCEAEA] dark:hover:bg-[#3A2022]"
                      >
                        削除
                      </button>
                    </>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFilePick}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          {/* 在籍状況 */}
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
              在籍状況
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {STAFF_EMPLOYMENT_STATUSES.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setEmploymentStatus(st)}
                  className={`h-9 rounded-lg text-xs font-medium border transition-colors ${
                    employmentStatus === st
                      ? st === '在籍'
                        ? 'bg-[#2B6B4B] dark:bg-[#3C8B63] text-white border-transparent'
                        : st === '休職'
                          ? 'bg-[#B76E1D] dark:bg-[#D48A34] text-white border-transparent'
                          : 'bg-[#5A5E66] dark:bg-[#494E58] text-white border-transparent'
                      : 'bg-[#F4F4F2] dark:bg-[#24272C] border-[#E0E0DB] dark:border-[#2D3138] text-[#5A5E66] dark:text-[#A6ACB5]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {/* 姓 / 名 */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="staff-last-name"
                className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                姓 <span className="text-[#C43E3E]">*</span>
              </label>
              <input
                id="staff-last-name"
                type="text"
                required
                value={lastName}
                onChange={(e) => handleLastNameChange(e.target.value)}
                placeholder="例: 山田"
                className="w-full h-10 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="staff-first-name"
                className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                名 <span className="text-[#C43E3E]">*</span>
              </label>
              <input
                id="staff-first-name"
                type="text"
                required
                value={firstName}
                onChange={(e) => handleFirstNameChange(e.target.value)}
                placeholder="例: 太郎"
                className="w-full h-10 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
              />
            </div>
          </div>

          {/* 姓の読み仮名 / 名の読み仮名 */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
                読み仮名（ひらがな）
              </span>
              <button
                type="button"
                onClick={handleInferKanaNow}
                disabled={!lastName.trim() && !firstName.trim()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] disabled:opacity-40 transition-colors"
              >
                <Sparkles className="w-3 h-3" />
                <span>姓名から推測</span>
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="staff-last-name-kana"
                  className="block text-[11px] text-[#7C818A] dark:text-[#8E95A0]"
                >
                  姓の読み仮名
                </label>
                <input
                  id="staff-last-name-kana"
                  type="text"
                  value={lastNameKana}
                  onChange={(e) => {
                    setLastNameKana(e.target.value);
                    setKanaManuallyEdited((prev) => ({ ...prev, last: true }));
                  }}
                  placeholder="例: やまだ"
                  className="w-full h-9 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="staff-first-name-kana"
                  className="block text-[11px] text-[#7C818A] dark:text-[#8E95A0]"
                >
                  名の読み仮名
                </label>
                <input
                  id="staff-first-name-kana"
                  type="text"
                  value={firstNameKana}
                  onChange={(e) => {
                    setFirstNameKana(e.target.value);
                    setKanaManuallyEdited((prev) => ({ ...prev, first: true }));
                  }}
                  placeholder="例: たろう"
                  className="w-full h-9 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
                />
              </div>
            </div>
          </div>

          {/* 所属 / 社員番号 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="staff-department"
                className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                所属
              </label>
              <input
                id="staff-department"
                type="text"
                list="staff-department-options"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="例: 船舶整備課"
                className="w-full h-10 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
              />
              <datalist id="staff-department-options">
                {departmentSuggestions.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="staff-employee-number"
                className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                社員番号（ログインID）
              </label>
              <input
                id="staff-employee-number"
                type="text"
                value={employeeNumber}
                onChange={(e) => setEmployeeNumber(e.target.value)}
                placeholder="例: 0001"
                className={`w-full h-10 px-3 rounded-lg border bg-[#FAFAF8] dark:bg-[#141517] font-mono text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 ${
                  duplicateEmployeeNumber
                    ? 'border-[#C43E3E] dark:border-[#E06C6C] focus:ring-[#C43E3E]/40'
                    : 'border-[#E0E0DB] dark:border-[#2D3138] focus:ring-[#2D5A7B]/40'
                }`}
              />
              {duplicateEmployeeNumber && (
                <p className="text-[11px] text-[#C43E3E] dark:text-[#E06C6C]">
                  この社員番号は他のスタッフと重複しています。
                </p>
              )}
            </div>
          </div>

          {/* パスワード */}
          <div className="space-y-1.5 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] p-3">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="staff-password"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>ログインパスワード</span>
              </label>
              <div className="flex items-center gap-2">
                <span
                  className={`text-[11px] font-medium ${
                    hasPasswordConfigured
                      ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                      : 'text-[#7C818A] dark:text-[#8E95A0]'
                  }`}
                >
                  {hasPasswordConfigured ? '設定済み' : '未設定'}
                </span>
                {hasPasswordConfigured && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearPassword(true);
                      setNewPassword('');
                    }}
                    className="text-[11px] text-[#C43E3E] dark:text-[#E06C6C] hover:underline"
                  >
                    解除
                  </button>
                )}
              </div>
            </div>
            <div className="relative">
              <input
                id="staff-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (clearPassword) setClearPassword(false);
                  if (passwordError) setPasswordError(null);
                }}
                placeholder={
                  hasPasswordConfigured
                    ? '変更する場合のみ新しいパスワードを入力（4文字以上）'
                    : 'ログイン用パスワードを入力（4文字以上）'
                }
                className="w-full h-9 pl-3 pr-10 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'パスワードを隠す' : 'パスワードを表示'}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {passwordError && (
              <p className="text-[11px] text-[#C43E3E] dark:text-[#E06C6C]">{passwordError}</p>
            )}
            <p className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
              社員番号とパスワードを設定すると、ログイン画面から認証できます（サーバー側で安全にハッシュ化して保存されます）。
            </p>
          </div>

          {/* 区分 / 権限 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="staff-role"
                className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                区分
              </label>
              <input
                id="staff-role"
                type="text"
                list="staff-role-options"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="例: 正社員 / 確認者 / 整備担当"
                className="w-full h-10 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
              />
              <datalist id="staff-role-options">
                {STAFF_ROLE_SUGGESTIONS.map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>

            <div className="space-y-1">
              <span className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
                権限（アプリ操作レベル）
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {STAFF_AUTHORITIES.map((opt) => {
                  const active = authority === opt;
                  const disabledOpt =
                    !canEditAuthority ||
                    (opt === '開発者' && !canAssignDeveloper && staff?.authority !== '開発者');
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={disabledOpt}
                      onClick={() => setAuthority(opt)}
                      title={
                        !canEditAuthority
                          ? '権限の変更は管理者または開発者のみ可能です'
                          : disabledOpt
                            ? '開発者権限は開発者のみ設定できます'
                            : undefined
                      }
                      className={`h-10 rounded-lg border text-xs font-semibold transition-colors ${
                        active
                          ? opt === '開発者'
                            ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#2D5A7B]/12 dark:bg-[#5B96C2]/20 text-[#2D5A7B] dark:text-[#8BC1E8]'
                            : opt === '管理者'
                              ? 'border-[#2B6B4B] dark:border-[#5FB085] bg-[#2B6B4B]/12 dark:bg-[#5FB085]/20 text-[#2B6B4B] dark:text-[#7AD0A2]'
                              : 'border-[#5A5E66] dark:border-[#8E95A0] bg-[#EAEAE6] dark:bg-[#2A2E35] text-[#1C1E21] dark:text-[#ECEEF0]'
                          : 'border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C]'
                      } disabled:opacity-40 disabled:cursor-not-allowed`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 担当（カンマ区切りで複数登録可能） */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="staff-responsibility-custom"
                className="block text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                担当（複数選択・カンマ区切り入力可）
              </label>
              {combinedResponsibilities && (
                <span className="text-[11px] text-[#2D5A7B] dark:text-[#70A6CE]">
                  {parseCommaTokens(combinedResponsibilities).length}件選択
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {responsibilityPresets.map((item) => {
                const checked = selectedResponsibilities.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleResponsibility(item)}
                    className={`min-h-[34px] px-2.5 py-1.5 rounded-lg border text-left text-xs transition-colors flex items-center gap-1.5 ${
                      checked
                        ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#2D5A7B]/10 dark:bg-[#5B96C2]/15 text-[#1C1E21] dark:text-[#ECEEF0] font-medium'
                        : 'border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C]'
                    }`}
                  >
                    <span
                      className={`w-3.5 h-3.5 rounded-sm border shrink-0 flex items-center justify-center ${
                        checked
                          ? 'bg-[#2D5A7B] dark:bg-[#5B96C2] border-transparent text-white dark:text-[#141517]'
                          : 'border-[#C5C7CC] dark:border-[#4A505B]'
                      }`}
                    >
                      {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                    </span>
                    <span className="truncate">{item}</span>
                  </button>
                );
              })}
            </div>

            <input
              id="staff-responsibility-custom"
              type="text"
              value={customResponsibilityInput}
              onChange={(e) => setCustomResponsibilityInput(e.target.value)}
              placeholder="その他の担当を追加（カンマ区切りで複数可: 例 船長, 安全管理者）"
              className="w-full h-9 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
            />
            {combinedResponsibilities && (
              <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] truncate">
                登録内容: <span className="text-[#1C1E21] dark:text-[#ECEEF0]">{combinedResponsibilities}</span>
              </div>
            )}
          </div>

          {/* メール / ラインID */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="staff-email"
                className="flex items-center gap-1 text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>メール</span>
              </label>
              <input
                id="staff-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.jp"
                className="w-full h-10 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="staff-line-id"
                className="flex items-center gap-1 text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>ラインID</span>
              </label>
              <input
                id="staff-line-id"
                type="text"
                value={lineId}
                onChange={(e) => setLineId(e.target.value)}
                placeholder="例: taro_seibi"
                className="w-full h-10 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
              />
            </div>
          </div>

          {/* QRコード */}
          <div className="space-y-1">
            <label
              htmlFor="staff-qr-code"
              className="flex items-center gap-1 text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5]"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>QRコード（スタッフ識別コード・URL等）</span>
            </label>
            <input
              id="staff-qr-code"
              type="text"
              value={qrCode}
              onChange={(e) => setQrCode(e.target.value)}
              placeholder="例: STAFF-001"
              className="w-full h-10 px-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#141517] font-mono text-sm text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:ring-2 focus:ring-[#2D5A7B]/40"
            />
          </div>

        </form>

        <ModalActionFooter
          formId="staff-modal-form"
          onCancel={handleCancel}
          saveLabel={saving ? '保存中...' : isNew ? '登録する' : '保存する'}
          saveDisabled={saving || duplicateEmployeeNumber || (!lastName.trim() && !firstName.trim())}
          canDelete={canDeleteStaff && !isNew && Boolean(staff)}
          isHidden={Boolean(staff?.hidden)}
          canRestore={canManageHidden}
          onRestore={
            staff
              ? () => onSave({ ...staff, hidden: false, updatedAt: new Date().toISOString() }, false)
              : undefined
          }
          deleteConfirmMessage="このスタッフを非表示にしますか？（開発者以外からは見えなくなります）"
          onConfirmDelete={
            staff
              ? () => {
                  cleanupTempBlobs();
                  onDelete(staff.id);
                }
              : undefined
          }
          resetKey={`${isOpen}-${staff?.id || 'new'}`}
        />
      </div>

      {/* Image Editor */}
      {isAnnotatorOpen && resolvedPhotoUrl && (
        <ImageEditorModal
          isOpen={isAnnotatorOpen}
          mediaId={photoMediaId}
          fallbackUrl={photoUrl}
          fileName={`${displayName}_photo.jpg`}
          initialAspect="1:1"
          onClose={() => setIsAnnotatorOpen(false)}
          onSave={handleAnnotatedPhoto}
        />
      )}
    </div>
  );
};

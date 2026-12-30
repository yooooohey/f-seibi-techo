import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Cloud,
  Code2,
  Columns3,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  Link2,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  Sheet,
  Sun,
  Tags,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  sanitizeSheetHeaderOverrides,
  SPREADSHEET_SCHEMA,
  SPREADSHEET_SCHEMA_BY_KEY,
} from '../config/spreadsheetSchema';
import {
  DEFAULT_SPREADSHEET_URL,
  extractOptionalDriveFolderId,
} from '../data/initialData';
import {
  AccessMode,
  AuthSessionUser,
  getAccessModeLabel,
  isAdminUser,
  isDeveloperUser,
} from '../services/authApi';
import { GAS_SCRIPT_TEMPLATE } from '../services/gasSync';
import {
  AppSettings,
  DEFAULT_SHEET_NAMES,
  formatVersion,
  MaintenanceAsset,
  resolveSheetNames,
  SHEET_NAME_FIELDS,
  SheetHeaderOverridesConfig,
  SheetNameKey,
  SheetNamesConfig,
  TextSize,
  ThemeMode,
} from '../types';
import { DRIVE_MEDIA_FOLDERS } from '../utils/driveUrl';
import { formatDateTime } from '../utils/statusStyles';
import { PWAInstallButton } from './PWAInstallButton';

export type MenuListView =
  | 'calendar'
  | 'facilities'
  | 'fixtures'
  | 'vehicles'
  | 'vessels'
  | 'other'
  | 'inspectionMaster'
  | 'staff'
  | 'masterOptions';

interface SettingsDrawerProps {
  isOpen: boolean;
  activeView: string;
  currentUser?: AuthSessionUser | null;
  availableViewModes?: AccessMode[];
  activeViewMode?: AccessMode;
  isPreviewingViewMode?: boolean;
  onChangeViewMode?: (mode: AccessMode) => void;
  assets: MaintenanceAsset[];
  facilityCount: number;
  fixtureCount: number;
  otherCount: number;
  inspectionCount: number;
  staffCount: number;
  masterOptionsCount?: number;
  settings: AppSettings;
  mediaFolderId?: string;
  isSyncing?: boolean;
  onClose: () => void;
  onLogout?: () => void;
  onNavigateView: (view: MenuListView) => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onPullFromSheet?: () => Promise<{ ok: boolean; message: string }>;
  onResolveDriveMedia?: () => Promise<{ ok: boolean; message: string }>;
  onRenameSheetTabs?: (nextNames: SheetNamesConfig) => Promise<{ ok: boolean; message: string }>;
  onOpenSpreadsheetImport?: () => void;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below for iframe / permission restrictions
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  isOpen,
  activeView,
  currentUser,
  availableViewModes = [],
  activeViewMode = 'user',
  isPreviewingViewMode = false,
  onChangeViewMode,
  inspectionCount,
  staffCount,
  masterOptionsCount = 0,
  settings,
  mediaFolderId,
  isSyncing = false,
  onClose,
  onLogout,
  onNavigateView,
  onUpdateSettings,
  onPullFromSheet,
  onResolveDriveMedia,
  onRenameSheetTabs,
  onOpenSpreadsheetImport,
}) => {
  const [gasCopyStatus, setGasCopyStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [pulling, setPulling] = useState(false);
  const [pullFeedback, setPullFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [resolvingMedia, setResolvingMedia] = useState(false);
  const [resolveFeedback, setResolveFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );

  const [showTabNamesEditor, setShowTabNamesEditor] = useState(false);
  const [draftTabNames, setDraftTabNames] = useState<SheetNamesConfig>(() =>
    resolveSheetNames(settings.sheetNames)
  );
  const [renamingTabs, setRenamingTabs] = useState(false);
  const [renameFeedback, setRenameFeedback] = useState<{ ok: boolean; message: string } | null>(
    null
  );

  const [showColumnMappingEditor, setShowColumnMappingEditor] = useState(false);
  const [selectedSchemaKey, setSelectedSchemaKey] = useState<SheetNameKey>('adhocMaintenances');
  const [showSystemColumns, setShowSystemColumns] = useState(false);
  const [draftHeaderOverrides, setDraftHeaderOverrides] = useState<SheetHeaderOverridesConfig>(() =>
    sanitizeSheetHeaderOverrides(settings.sheetHeaderOverrides)
  );
  const [headerSaveFeedback, setHeaderSaveFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const currentSheetNames = useMemo(
    () => resolveSheetNames(settings.sheetNames),
    [settings.sheetNames]
  );

  const currentHeaderOverrides = useMemo(
    () => sanitizeSheetHeaderOverrides(settings.sheetHeaderOverrides),
    [settings.sheetHeaderOverrides]
  );

  useEffect(() => {
    if (isOpen) {
      setDraftTabNames(resolveSheetNames(settings.sheetNames));
      setDraftHeaderOverrides(sanitizeSheetHeaderOverrides(settings.sheetHeaderOverrides));
    } else {
      setGasCopyStatus('idle');
      setPulling(false);
      setPullFeedback(null);
      setResolvingMedia(false);
      setResolveFeedback(null);
      setShowTabNamesEditor(false);
      setRenamingTabs(false);
      setRenameFeedback(null);
      setShowColumnMappingEditor(false);
      setShowSystemColumns(false);
      setHeaderSaveFeedback(null);
    }
  }, [isOpen, settings.sheetNames, settings.sheetHeaderOverrides]);

  if (!isOpen) return null;

  const tabNameValidationError = (() => {
    const seen = new Map<string, string>();
    for (const field of SHEET_NAME_FIELDS) {
      const val = (draftTabNames[field.key] || '').trim();
      if (!val) return `「${field.label}」のタブ名を入力してください。`;
      if (/[\\/?*[\]:]/.test(val)) {
        return `「${field.label}」にスプレッドシートで使用できない記号が含まれています。`;
      }
      const lower = val.toLowerCase();
      if (seen.has(lower)) {
        return `タブ名「${val}」が「${seen.get(lower)}」と重複しています。`;
      }
      seen.set(lower, field.label);
    }
    return null;
  })();

  const hasTabNameChanges = SHEET_NAME_FIELDS.some(
    (f) => (draftTabNames[f.key] || '').trim() !== currentSheetNames[f.key]
  );

  const handleRenameTabsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRenameSheetTabs || renamingTabs || isSyncing || tabNameValidationError) return;
    const cleaned = resolveSheetNames(draftTabNames);
    setRenamingTabs(true);
    setRenameFeedback(null);
    try {
      const res = await onRenameSheetTabs(cleaned);
      setRenameFeedback(res);
    } finally {
      setRenamingTabs(false);
    }
  };

  const handleDraftTabNameChange = (key: SheetNameKey, value: string) => {
    setDraftTabNames((prev) => ({ ...prev, [key]: value }));
    setRenameFeedback(null);
  };

  const selectedTableSchema = SPREADSHEET_SCHEMA_BY_KEY[selectedSchemaKey];
  const visibleSchemaColumns = selectedTableSchema
    ? selectedTableSchema.columns.filter((col) => showSystemColumns || !col.isSystem)
    : [];

  const sanitizedDraftHeaderOverrides = sanitizeSheetHeaderOverrides(draftHeaderOverrides);
  const hasHeaderOverrideChanges =
    JSON.stringify(sanitizedDraftHeaderOverrides) !== JSON.stringify(currentHeaderOverrides);

  const handleHeaderOverrideChange = (tableKey: SheetNameKey, field: string, value: string) => {
    setDraftHeaderOverrides((prev) => {
      const nextTable = { ...(prev[tableKey] || {}) };
      if (value.trim()) {
        nextTable[field] = value;
      } else {
        delete nextTable[field];
      }
      const next = { ...prev };
      if (Object.keys(nextTable).length > 0) {
        next[tableKey] = nextTable;
      } else {
        delete next[tableKey];
      }
      return next;
    });
    setHeaderSaveFeedback(null);
  };

  const handleResetTableHeaderOverrides = (tableKey: SheetNameKey) => {
    setDraftHeaderOverrides((prev) => {
      const next = { ...prev };
      delete next[tableKey];
      return next;
    });
    setHeaderSaveFeedback(null);
  };

  const handleSaveHeaderOverrides = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeSheetHeaderOverrides(draftHeaderOverrides);
    onUpdateSettings({ sheetHeaderOverrides: cleaned });
    setDraftHeaderOverrides(cleaned);
    setHeaderSaveFeedback({
      ok: true,
      message: '項目名の対応設定を保存しました。次回同期および読込から反映されます。',
    });
  };

  const handlePullClick = async () => {
    if (!onPullFromSheet || pulling || isSyncing) return;
    setPulling(true);
    setPullFeedback(null);
    try {
      const res = await onPullFromSheet();
      setPullFeedback(res);
    } finally {
      setPulling(false);
    }
  };

  const handleResolveDriveMediaClick = async () => {
    if (!onResolveDriveMedia || resolvingMedia || isSyncing) return;
    setResolvingMedia(true);
    setResolveFeedback(null);
    try {
      const res = await onResolveDriveMedia();
      setResolveFeedback(res);
    } finally {
      setResolvingMedia(false);
    }
  };

  const mediaFolderIdClean = extractOptionalDriveFolderId(mediaFolderId || '');
  const mediaFolderHref = mediaFolderIdClean
    ? `https://drive.google.com/drive/folders/${mediaFolderIdClean}`
    : null;
  const spreadsheetHref = settings.spreadsheetUrl?.trim() || DEFAULT_SPREADSHEET_URL;

  const handleCopyGasCode = async () => {
    const ok = await copyTextToClipboard(GAS_SCRIPT_TEMPLATE);
    setGasCopyStatus(ok ? 'copied' : 'error');
    window.setTimeout(() => {
      setGasCopyStatus('idle');
    }, 2600);
  };

  const handleNavigate = (view: MenuListView) => {
    onNavigateView(view);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-start bg-black/45">
      <aside className="relative z-10 w-full max-w-[380px] h-full bg-white dark:bg-[#1C1E22] border-r border-[#E0E0DB] dark:border-[#2D3138] flex flex-col">
        {/* Drawer Header */}
        <div className="h-14 px-5 flex items-center justify-between border-b border-[#E0E0DB] dark:border-[#2D3138] shrink-0">
          <div className="flex items-baseline gap-2">
            <h2 className="text-base font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
              メニュー・設定
            </h2>
            <span className="font-mono text-xs text-[#7C818A]">
              Ｆ整備手帳α {formatVersion(settings.versionTenths)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="メニューを閉じる"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#F4F4F2] dark:hover:bg-[#24272C]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 divide-y divide-[#ECECE8] dark:divide-[#262A31]">
          {/* Logged-in Account Banner + Developer View Switcher */}
          {currentUser && (
            <section className="pb-4 space-y-3">
              <div className="p-3 rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#202329] flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                      isDeveloperUser(currentUser)
                        ? 'bg-[#2D5A7B]/12 dark:bg-[#5B96C2]/18 text-[#2D5A7B] dark:text-[#70A6CE]'
                        : isAdminUser(currentUser)
                          ? 'bg-[#2B6B4B]/12 dark:bg-[#3C8B63]/20 text-[#2B6B4B] dark:text-[#5FB085]'
                          : 'bg-[#EAEAE6] dark:bg-[#2A2E35] text-[#5A5E66] dark:text-[#A6ACB5]'
                    }`}
                  >
                    <UserCheck className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-xs font-bold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                        {currentUser.displayName}
                      </span>
                      <span
                        className={`text-[10px] font-semibold shrink-0 ${
                          isDeveloperUser(currentUser)
                            ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                            : isAdminUser(currentUser)
                              ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                              : 'text-[#7C818A] dark:text-[#8E95A0]'
                        }`}
                      >
                        {isPreviewingViewMode
                          ? activeViewMode === 'admin'
                            ? '管理者ビュー'
                            : '利用者ビュー'
                          : getAccessModeLabel(currentUser.accessMode)}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] truncate">
                      {[
                        currentUser.employeeNumber ? `No.${currentUser.employeeNumber}` : '',
                        currentUser.department,
                        currentUser.role,
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'ログイン中'}
                    </div>
                  </div>
                </div>
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="h-8 px-2.5 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-white dark:bg-[#1C1E22] hover:bg-[#FCEAEA] dark:hover:bg-[#3A2022] hover:text-[#C43E3E] dark:hover:text-[#F09292] hover:border-transparent text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1 shrink-0 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>ログアウト</span>
                  </button>
                )}
              </div>

              {availableViewModes.length > 1 && onChangeViewMode && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                      <span>
                        {availableViewModes.includes('developer')
                          ? '表示ビュー切替（開発者専用）'
                          : '表示ビュー切替（管理者専用）'}
                      </span>
                    </span>
                  </div>
                  <div
                    className={`grid gap-1 p-1 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] ${
                      availableViewModes.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
                    }`}
                  >
                    {availableViewModes.map((id) => {
                      const label =
                        id === 'developer' ? '開発者' : id === 'admin' ? '管理者' : '利用者';
                      const active = activeViewMode === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onChangeViewMode(id)}
                          className={`h-8 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] font-semibold'
                              : 'text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] leading-snug text-[#7C818A] dark:text-[#8E95A0]">
                    {activeViewMode === 'developer'
                      ? '開発者ビュー：全機能・非表示項目・選択肢マスタ・スプレッドシート／ドライブ設定を表示します。'
                      : activeViewMode === 'admin'
                        ? '管理者ビュー：スタッフ全員の編集・削除など管理者向けの画面を表示します（選択肢マスタ・スプレッドシート／ドライブ・開発機能は非表示）。'
                        : '利用者ビュー：一般利用者向けの画面を表示します（スタッフ編集は自分のみ・削除不可）。'}
                  </p>
                </div>
              )}
            </section>
          )}

          {/* Calendar Shortcut & Master Management */}
          <section className={`${currentUser ? 'pt-4' : ''} pb-5 space-y-2.5`}>
            <button
              type="button"
              onClick={() => handleNavigate('calendar')}
              className={`w-full px-3 py-2.5 rounded-lg border text-left flex items-center justify-between gap-2.5 transition-colors ${
                activeView === 'calendar'
                  ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#F0F5F9] dark:bg-[#202933] text-[#1C1E21] dark:text-[#ECEEF0]'
                  : 'border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#202329] hover:bg-[#F0F0EC] dark:hover:bg-[#262A32] text-[#1C1E21] dark:text-[#ECEEF0]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-7 h-7 rounded-md inline-flex items-center justify-center shrink-0 border border-[#DFE2E7] dark:border-[#343841] bg-[#EEF0F3] dark:bg-[#232730] text-[#2D5A7B] dark:text-[#70A6CE]">
                  <CalendarDays className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold truncate">カレンダー</div>
                  <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] truncate">
                    整備予定・点検・担当を確認
                  </div>
                </div>
              </div>
              <ChevronRight className="w-4 h-4 text-[#8E95A0] shrink-0" />
            </button>

            <div className="space-y-1.5 pt-1">
              <h3 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                マスタ管理
              </h3>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleNavigate('inspectionMaster')}
                  className={`px-2.5 py-2 rounded-lg border text-left flex items-center gap-2 transition-colors ${
                    activeView === 'inspectionMaster'
                      ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#F0F5F9] dark:bg-[#202933]'
                      : 'border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#202329] hover:bg-[#F0F0EC] dark:hover:bg-[#262A32]'
                  }`}
                >
                  <ClipboardCheck className="w-3.5 h-3.5 text-[#5C616B] dark:text-[#9AA0A9] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold truncate text-[#1C1E21] dark:text-[#ECEEF0]">
                      点検項目
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-[#7C818A]">
                      {inspectionCount}件
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('staff')}
                  className={`px-2.5 py-2 rounded-lg border text-left flex items-center gap-2 transition-colors ${
                    activeView === 'staff'
                      ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#F0F5F9] dark:bg-[#202933]'
                      : 'border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#202329] hover:bg-[#F0F0EC] dark:hover:bg-[#262A32]'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-[#5C616B] dark:text-[#9AA0A9] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold truncate text-[#1C1E21] dark:text-[#ECEEF0]">
                      スタッフ
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-[#7C818A]">
                      {staffCount}名
                    </div>
                  </div>
                </button>
              </div>
              {isDeveloperUser(currentUser) && (
                <button
                  type="button"
                  onClick={() => handleNavigate('masterOptions')}
                  className={`w-full px-3 py-2 rounded-lg border text-left flex items-center justify-between gap-2 transition-colors ${
                    activeView === 'masterOptions'
                      ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#F0F5F9] dark:bg-[#202933] text-[#1C1E21] dark:text-[#ECEEF0]'
                      : 'border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#202329] hover:bg-[#F0F0EC] dark:hover:bg-[#262A32] text-[#1C1E21] dark:text-[#ECEEF0]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Tags className="w-3.5 h-3.5 text-[#5C616B] dark:text-[#9AA0A9] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold truncate text-[#1C1E21] dark:text-[#ECEEF0]">
                        選択肢マスタ（担当・区分・場所）
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-[#7C818A]">
                        {masterOptionsCount}項目
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#8E95A0] shrink-0" />
                </button>
              )}
            </div>
          </section>

          {/* Appearance: Theme & Text Size */}
          <section className="py-5 space-y-4">
            <h3 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">表示設定</h3>

            <div>
              <span className="block text-xs text-[#7C818A] dark:text-[#8E95A0] mb-1.5">
                カラーテーマ（初期値: ライト）
              </span>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C]">
                {(
                  [
                    { id: 'light', label: 'ライトモード', Icon: Sun },
                    { id: 'dark', label: 'ダークモード', Icon: Moon },
                  ] as { id: ThemeMode; label: string; Icon: React.FC<{ className?: string }> }[]
                ).map(({ id, label, Icon }) => {
                  const active = settings.theme === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdateSettings({ theme: id })}
                      className={`h-9 rounded-md flex items-center justify-center gap-1.5 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0]'
                          : 'text-[#5A5E66] dark:text-[#A6ACB5]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <span className="block text-xs text-[#7C818A] dark:text-[#8E95A0] mb-1.5">
                テキストサイズ
              </span>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C]">
                {(
                  [
                    { id: 'sm', label: '小' },
                    { id: 'md', label: '中' },
                    { id: 'lg', label: '大' },
                  ] as { id: TextSize; label: string }[]
                ).map(({ id, label }) => {
                  const active = settings.textSize === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdateSettings({ textSize: id })}
                      className={`h-9 rounded-md text-xs font-medium transition-colors ${
                        active
                          ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0]'
                          : 'text-[#5A5E66] dark:text-[#A6ACB5]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Google Spreadsheet & Media Shortcuts (Developer only) */}
          {isDeveloperUser(currentUser) && (
          <section className="py-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5] flex items-center gap-1.5">
                <Cloud className="w-3.5 h-3.5" />
                スプレッドシート・ドライブ
              </h3>

              {isDeveloperUser(currentUser) && (
                <button
                  type="button"
                  onClick={handleCopyGasCode}
                  aria-label="GASコードをコピー"
                  title="GASコードをコピー（開発者モード）"
                  className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors ${
                    gasCopyStatus === 'copied'
                      ? 'text-[#2B6B4B] dark:text-[#5FB085] bg-[#EAF3EE] dark:bg-[#1E2E26]'
                      : 'text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] hover:bg-[#F4F4F2] dark:hover:bg-[#24272C]'
                  }`}
                >
                  {gasCopyStatus === 'copied' ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Code2 className="w-4 h-4" />
                  )}
                </button>
              )}
            </div>

            {gasCopyStatus === 'copied' && (
              <p className="text-[11px] text-[#2B6B4B] dark:text-[#5FB085]">
                最新のGASコードをクリップボードにコピーしました
              </p>
            )}
            {gasCopyStatus === 'error' && (
              <p className="text-[11px] text-[#C43E3E] dark:text-[#E06C6C]">
                クリップボードへのコピーに失敗しました
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              {mediaFolderHref ? (
                <a
                  href={mediaFolderHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-10 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>メディアを開く</span>
                  <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  title="シークレットに MEDIA_FOLDER_ID を設定してください"
                  className="h-10 px-3 rounded-lg border border-dashed border-[#D4D4CE] dark:border-[#363B44] bg-[#F4F4F2]/60 dark:bg-[#24272C]/60 text-xs font-medium text-[#7C818A] inline-flex items-center justify-center gap-1.5 cursor-not-allowed whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>メディアを開く</span>
                </button>
              )}

              <a
                href={spreadsheetHref}
                target="_blank"
                rel="noopener noreferrer"
                className="h-10 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Sheet className="w-3.5 h-3.5 shrink-0" />
                <span>シートを開く</span>
                <ExternalLink className="w-3 h-3 opacity-60 shrink-0" />
              </a>
            </div>

            {onPullFromSheet && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={handlePullClick}
                  disabled={pulling || isSyncing}
                  className="w-full h-10 px-3 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] disabled:opacity-55 text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {pulling || isSyncing ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{pulling ? '取り込み中...' : 'シートの情報を取り込み'}</span>
                </button>
                {pullFeedback && (
                  <p
                    className={`text-[11px] leading-snug ${
                      pullFeedback.ok
                        ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                        : 'text-[#C43E3E] dark:text-[#E06C6C]'
                    }`}
                  >
                    {pullFeedback.message}
                  </p>
                )}
              </div>
            )}

            {isDeveloperUser(currentUser) && onResolveDriveMedia && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={handleResolveDriveMediaClick}
                  disabled={resolvingMedia || isSyncing}
                  className="w-full h-10 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-[#F4F4F2] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] disabled:opacity-55 text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  {resolvingMedia ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0 text-[#2D5A7B] dark:text-[#70A6CE]" />
                  ) : (
                    <Link2 className="w-3.5 h-3.5 shrink-0 text-[#2D5A7B] dark:text-[#70A6CE]" />
                  )}
                  <span>
                    {resolvingMedia
                      ? 'ドライブ照合・URL書き換え中...'
                      : 'ドライブ写真をリンク・完全URLへ書き換え'}
                  </span>
                </button>
                {resolveFeedback && (
                  <p
                    className={`text-[11px] leading-snug ${
                      resolveFeedback.ok
                        ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                        : 'text-[#C43E3E] dark:text-[#E06C6C]'
                    }`}
                  >
                    {resolveFeedback.message}
                  </p>
                )}
              </div>
            )}

            {isDeveloperUser(currentUser) && onOpenSpreadsheetImport && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSpreadsheetImport();
                }}
                className="w-full h-10 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] hover:bg-[#F4F4F2] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                <span>別シートを分析して取り込み</span>
              </button>
            )}

            {/* Collapsible Spreadsheet Tab Names Editor (Developer Mode only) */}
            {isDeveloperUser(currentUser) && onRenameSheetTabs && (
              <div className="rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowTabNamesEditor((prev) => !prev)}
                  className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#F0F0EC] dark:hover:bg-[#22252B] transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Tags className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                    <span className="truncate">スプレッドシートのタブ名設定</span>
                  </span>
                  {showTabNamesEditor ? (
                    <ChevronDown className="w-4 h-4 text-[#8E95A0] shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#8E95A0] shrink-0" />
                  )}
                </button>

                {showTabNamesEditor && (
                  <form
                    onSubmit={handleRenameTabsSubmit}
                    className="px-3 pb-3 pt-2 border-t border-[#E0E0DB] dark:border-[#2D3138] space-y-2.5"
                  >
                    <p className="text-[11px] leading-relaxed text-[#7C818A] dark:text-[#8E95A0]">
                      ファイルID・シート固有ID（GID）・見出し照合で同期するため、ファイル名変更・タブ名変更・タブ順変更・列順変更を行っても継続して同期できます。
                    </p>

                    {settings.spreadsheetName && (
                      <div className="px-2.5 py-1.5 rounded-md bg-[#F2F2EE] dark:bg-[#22252B] border border-[#E0E0DB] dark:border-[#30353E] text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] flex items-center justify-between gap-2">
                        <span className="shrink-0 text-[#7C818A] dark:text-[#8E95A0]">接続ファイル名</span>
                        <span className="font-medium text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                          {settings.spreadsheetName}
                        </span>
                      </div>
                    )}

                    <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                      {SHEET_NAME_FIELDS.map((field) => {
                        const linkedGid = settings.sheetIds?.[field.key];
                        return (
                          <div key={field.key} className="space-y-0.5">
                            <div className="flex items-center justify-between gap-2">
                              <label className="block text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
                                {field.label}
                              </label>
                              {typeof linkedGid === 'number' && Number.isFinite(linkedGid) && (
                                <span className="text-[10px] font-mono text-[#7C818A] dark:text-[#8E95A0]">
                                  GID: {linkedGid}
                                </span>
                              )}
                            </div>
                            <input
                              type="text"
                              value={draftTabNames[field.key]}
                              onChange={(e) => handleDraftTabNameChange(field.key, e.target.value)}
                              placeholder={field.defaultName}
                              className="w-full h-8 px-2.5 rounded-md bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                            />
                          </div>
                        );
                      })}
                    </div>

                    {tabNameValidationError && (
                      <p className="text-[11px] text-[#C43E3E] dark:text-[#E06C6C]">
                        {tabNameValidationError}
                      </p>
                    )}

                    {renameFeedback && (
                      <p
                        className={`text-[11px] leading-snug ${
                          renameFeedback.ok
                            ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                            : 'text-[#C43E3E] dark:text-[#E06C6C]'
                        }`}
                      >
                        {renameFeedback.message}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDraftTabNames({ ...DEFAULT_SHEET_NAMES });
                          setRenameFeedback(null);
                        }}
                        className="h-8 px-2.5 rounded-md border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>初期名に戻す</span>
                      </button>

                      <button
                        type="submit"
                        disabled={
                          renamingTabs ||
                          isSyncing ||
                          !hasTabNameChanges ||
                          Boolean(tabNameValidationError)
                        }
                        className="h-8 px-3 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] disabled:opacity-45 text-white dark:text-[#141517] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        {renamingTabs && <RefreshCw className="w-3 h-3 animate-spin" />}
                        <span>{renamingTabs ? '変更中...' : 'タブ名を変更して反映'}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Collapsible Column Header Mapping Editor (Developer Mode only) */}
            {isDeveloperUser(currentUser) && (
              <div className="rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowColumnMappingEditor((prev) => !prev)}
                  className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#F0F0EC] dark:hover:bg-[#22252B] transition-colors"
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <Columns3 className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                    <span className="truncate">項目名（列見出し）の対応設定</span>
                  </span>
                  {showColumnMappingEditor ? (
                    <ChevronDown className="w-4 h-4 text-[#8E95A0] shrink-0" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-[#8E95A0] shrink-0" />
                  )}
                </button>

                {showColumnMappingEditor && selectedTableSchema && (
                  <form
                    onSubmit={handleSaveHeaderOverrides}
                    className="px-3 pb-3 pt-2 border-t border-[#E0E0DB] dark:border-[#2D3138] space-y-2.5"
                  >
                    <p className="text-[11px] leading-relaxed text-[#7C818A] dark:text-[#8E95A0]">
                      スプレッドシートの列順を変更したり、独自の列見出し名に変更した場合にここで対応名を指定できます。未入力の項目は標準見出し・別名候補で自動認識します。
                    </p>

                    <div className="space-y-1.5">
                      <select
                        value={selectedSchemaKey}
                        onChange={(e) => {
                          setSelectedSchemaKey(e.target.value as SheetNameKey);
                          setHeaderSaveFeedback(null);
                        }}
                        className="w-full h-8 px-2.5 rounded-md bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                      >
                        {SPREADSHEET_SCHEMA.map((table) => {
                          const overrideCount = Object.keys(
                            draftHeaderOverrides[table.key] || {}
                          ).length;
                          return (
                            <option key={table.key} value={table.key}>
                              {table.label}（{currentSheetNames[table.key]}）
                              {overrideCount > 0 ? ` ・カスタム${overrideCount}件` : ''}
                            </option>
                          );
                        })}
                      </select>

                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showSystemColumns}
                          onChange={(e) => setShowSystemColumns(e.target.checked)}
                          className="rounded border-[#D4D4CE] dark:border-[#363B44] accent-[#2D5A7B]"
                        />
                        <span>システム管理列（ID・更新日時など）も表示</span>
                      </label>
                    </div>

                    <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
                      {visibleSchemaColumns.map((col) => {
                        const overrideVal =
                          draftHeaderOverrides[selectedSchemaKey]?.[col.field] || '';
                        const aliasHint =
                          col.aliases && col.aliases.length > 0
                            ? col.aliases.slice(0, 3).join(' / ')
                            : '';
                        return (
                          <div key={col.field} className="space-y-0.5">
                            <div className="flex items-baseline justify-between gap-2">
                              <label className="text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] truncate">
                                {col.label}
                              </label>
                              <span className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] shrink-0">
                                標準: {col.header}
                              </span>
                            </div>
                            <input
                              type="text"
                              value={overrideVal}
                              onChange={(e) =>
                                handleHeaderOverrideChange(
                                  selectedSchemaKey,
                                  col.field,
                                  e.target.value
                                )
                              }
                              placeholder={col.header}
                              className="w-full h-8 px-2.5 rounded-md bg-white dark:bg-[#24272C] border border-[#D4D4CE] dark:border-[#363B44] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                            />
                            {aliasHint && (
                              <div className="text-[10px] text-[#8E95A0] truncate">
                                自動認識の別名: {aliasHint}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {headerSaveFeedback && (
                      <p
                        className={`text-[11px] leading-snug ${
                          headerSaveFeedback.ok
                            ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                            : 'text-[#C43E3E] dark:text-[#E06C6C]'
                        }`}
                      >
                        {headerSaveFeedback.message}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleResetTableHeaderOverrides(selectedSchemaKey)}
                        disabled={!draftHeaderOverrides[selectedSchemaKey]}
                        className="h-8 px-2.5 rounded-md border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] disabled:opacity-45 text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>このシートを初期値へ</span>
                      </button>

                      <button
                        type="submit"
                        disabled={!hasHeaderOverrideChanges}
                        className="h-8 px-3 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] disabled:opacity-45 text-white dark:text-[#141517] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <span>項目名設定を保存</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Linked Drive folders for 整備 / 整備詳細 / 船舶車両マスタ / 点検項目 */}
            <div className="pt-1 space-y-1">
              <div className="text-[11px] font-medium text-[#7C818A] dark:text-[#8E95A0]">
                連携ドライブフォルダ（自動URL変換対象）
              </div>
              <div className="divide-y divide-[#ECECE8] dark:divide-[#2B3038] rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E]">
                {(
                  [
                    DRIVE_MEDIA_FOLDERS.adhocBeforePhoto,
                    DRIVE_MEDIA_FOLDERS.adhocDetailMedia,
                    DRIVE_MEDIA_FOLDERS.assetMedia,
                    DRIVE_MEDIA_FOLDERS.inspectionMedia,
                  ] as const
                ).map((folder) => (
                  <a
                    key={folder.id}
                    href={folder.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2.5 py-2 flex items-center justify-between gap-2 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] transition-colors"
                  >
                    <span className="inline-flex items-center gap-1.5 min-w-0">
                      <FolderOpen className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      <span className="truncate">{folder.label}</span>
                    </span>
                    <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                  </a>
                ))}
              </div>
            </div>

            {!mediaFolderHref && (
              <p className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                シークレットに <span className="font-mono">MEDIA_FOLDER_ID</span> を設定するとメディアフォルダを開けます
              </p>
            )}

            {settings.lastSyncedAt && (
              <p className="text-[11px] font-mono text-[#7C818A] tabular-nums">
                最終同期: {formatDateTime(settings.lastSyncedAt)}
              </p>
            )}
          </section>
          )}

          {/* PWA Install */}
          <section className="pt-5 space-y-3">
            <h3 className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
              アプリインストール (PWA)
            </h3>
            <PWAInstallButton fullWidth />
          </section>
        </div>
      </aside>

      <div className="flex-1" onClick={onClose} aria-hidden="true" />
    </div>
  );
};

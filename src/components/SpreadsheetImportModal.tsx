import React, { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Layers,
  LogOut,
  RefreshCw,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { useHorizontalSwipe } from '../hooks/useHorizontalSwipe';
import {
  clearSheetsAccessToken,
  getSheetsAccessToken,
  getSignedInSheetsUser,
  initSheetsAuth,
  signInWithGoogleSheets,
  signOutGoogleSheets,
} from '../services/googleSheetsAuth';
import {
  AnalyzedSheetTab,
  AnalyzedSpreadsheet,
  buildImportedDataset,
  ColumnValueKind,
  fetchAndAnalyzeSpreadsheet,
  IMPORT_ENTITY_META,
  ImportedDatasetBundle,
  ImportMergeMode,
  ImportTargetEntity,
  reanalyzeTabWithHeaderRow,
  SheetsApiAuthError,
  suggestMappingForTarget,
  TabImportConfig,
  TARGET_FIELDS,
} from '../services/spreadsheetImporter';
import {
  AssetCategory,
  InspectionItem,
  MaintenanceAsset,
  StaffMember,
} from '../types';

export interface SpreadsheetImportCommitResult {
  added: number;
  updated: number;
  breakdown: Array<{ label: string; added: number; updated: number }>;
}

interface SpreadsheetImportModalProps {
  isOpen: boolean;
  existingAssets: MaintenanceAsset[];
  existingInspections?: InspectionItem[];
  existingStaff?: StaffMember[];
  onClose: () => void;
  onCommitImport: (
    bundle: ImportedDatasetBundle,
    mode: ImportMergeMode
  ) => SpreadsheetImportCommitResult;
}

const KIND_LABELS: Record<ColumnValueKind, string> = {
  date: '日付',
  number: '数値',
  url: 'URL',
  email: 'メール',
  boolean: 'チェック',
  text: 'テキスト',
  empty: '空列',
};

const TARGET_ORDER: ImportTargetEntity[] = [
  'adhoc_maintenances',
  'adhoc_maintenance_details',
  'inspection_logs',
  'inspection_log_details',
  'inspections',
  'vessels',
  'vehicles',
  'facilities',
  'fixtures',
  'other_items',
  'staff',
  'skip',
];

const GoogleLogoSvg: React.FC = () => (
  <svg
    version="1.1"
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 48 48"
    className="w-4 h-4 shrink-0"
    aria-hidden="true"
  >
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
    <path fill="none" d="M0 0h48v48H0z" />
  </svg>
);

export const SpreadsheetImportModal: React.FC<SpreadsheetImportModalProps> = ({
  isOpen,
  existingAssets,
  existingInspections = [],
  existingStaff = [],
  onClose,
  onCommitImport,
}) => {
  const [authUser, setAuthUser] = useState<User | null>(() => getSignedInSheetsUser());
  const [accessToken, setAccessToken] = useState<string | null>(() => getSheetsAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [urlInput, setUrlInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [analyzed, setAnalyzed] = useState<AnalyzedSpreadsheet | null>(null);
  const [configs, setConfigs] = useState<Record<number, TabImportConfig>>({});
  const [activeSheetId, setActiveSheetId] = useState<number | null>(null);
  const [detailMode, setDetailMode] = useState<'mapping' | 'preview'>('mapping');
  const [mergeMode, setMergeMode] = useState<ImportMergeMode>('merge');
  const [confirmingImport, setConfirmingImport] = useState(false);
  const [importResult, setImportResult] = useState<SpreadsheetImportCommitResult | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const unsub = initSheetsAuth(
      (user, token) => {
        setAuthUser(user);
        setAccessToken(token);
      },
      () => {
        setAuthUser(null);
        setAccessToken(null);
      }
    );
    return () => unsub();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      setErrorMessage(null);
      setConfirmingImport(false);
      setImportResult(null);
    }
  }, [isOpen]);

  const activeTab: AnalyzedSheetTab | null = useMemo(() => {
    if (!analyzed || activeSheetId === null) return null;
    return analyzed.tabs.find((t) => t.sheetId === activeSheetId) || analyzed.tabs[0] || null;
  }, [analyzed, activeSheetId]);

  const activeConfig: TabImportConfig | null = useMemo(() => {
    if (!activeTab) return null;
    return configs[activeTab.sheetId] || null;
  }, [activeTab, configs]);

  const previewBundle = useMemo(() => {
    if (!analyzed) return null;
    return buildImportedDataset(
      analyzed,
      configs,
      existingAssets,
      existingInspections,
      existingStaff
    );
  }, [
    analyzed,
    configs,
    existingAssets,
    existingInspections,
    existingStaff,
  ]);

  const totalImportRows = useMemo(() => {
    if (!previewBundle) return 0;
    return (
      previewBundle.assets.length +
      previewBundle.facilities.length +
      previewBundle.fixtures.length +
      previewBundle.otherItems.length +
      previewBundle.staff.length +
      previewBundle.inspections.length +
      previewBundle.inspectionLogs.length +
      previewBundle.inspectionLogDetails.length +
      previewBundle.adhocMaintenances.length +
      previewBundle.adhocMaintenanceDetails.length
    );
  }, [previewBundle]);

  const canCommitImport = totalImportRows > 0;

  const enabledTabCount = useMemo(
    () =>
      Object.values(configs).filter((c) => c.enabled && c.target !== 'skip').length,
    [configs]
  );

  const modalSwipe = useHorizontalSwipe({
    enabled: isOpen,
    stopPropagation: true,
    onSwipeRight: onClose,
  });

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setErrorMessage(null);
    try {
      const res = await signInWithGoogleSheets();
      setAuthUser(res.user);
      setAccessToken(res.accessToken);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Googleサインインに失敗しました。';
      setErrorMessage(msg);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogleSheets();
    setAuthUser(null);
    setAccessToken(null);
    setConfirmingImport(false);
  };

  const handleAnalyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const targetUrl = urlInput.trim();
    if (!targetUrl) {
      setErrorMessage('分析するGoogleスプレッドシートのURLを入力してください。');
      return;
    }

    let token = accessToken || getSheetsAccessToken();
    if (!token) {
      setIsLoggingIn(true);
      setErrorMessage(null);
      try {
        const res = await signInWithGoogleSheets();
        setAuthUser(res.user);
        setAccessToken(res.accessToken);
        token = res.accessToken;
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : 'Googleアカウントでサインインしてから分析を実行してください。'
        );
        setIsLoggingIn(false);
        return;
      } finally {
        setIsLoggingIn(false);
      }
    }

    setAnalyzing(true);
    setErrorMessage(null);
    setConfirmingImport(false);
    setImportResult(null);

    try {
      const result = await fetchAndAnalyzeSpreadsheet(targetUrl, token);
      const initialConfigs: Record<number, TabImportConfig> = {};
      result.tabs.forEach((tab) => {
        const hasContent = tab.columns.length > 0 && (tab.dataRowCount > 0 || tab.totalRows > 0);
        const target: ImportTargetEntity = tab.suggestedTarget;
        const autoEnabled = target !== 'skip' && hasContent;
        initialConfigs[tab.sheetId] = {
          sheetId: tab.sheetId,
          enabled: autoEnabled,
          target,
          headerRowIndex: tab.headerRowIndex,
          mapping: { ...tab.suggestedMapping },
          defaultAssetCategory: tab.suggestedDefaultAssetCategory,
        };
      });

      const preferredTab =
        result.tabs.find((t) => t.isUrlGidMatch) ||
        result.tabs.find((t) => initialConfigs[t.sheetId]?.enabled) ||
        result.tabs[0] ||
        null;

      setAnalyzed(result);
      setConfigs(initialConfigs);
      setActiveSheetId(preferredTab ? preferredTab.sheetId : null);
      setDetailMode('mapping');
    } catch (err) {
      if (err instanceof SheetsApiAuthError) {
        clearSheetsAccessToken();
        setAccessToken(null);
      }
      setErrorMessage(
        err instanceof Error ? err.message : 'スプレッドシートの分析に失敗しました。'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const updateTabConfig = (sheetId: number, updater: (prev: TabImportConfig) => TabImportConfig) => {
    setConfirmingImport(false);
    setConfigs((prev) => {
      const current = prev[sheetId];
      if (!current) return prev;
      return { ...prev, [sheetId]: updater(current) };
    });
  };

  const handleChangeTabTarget = (tab: AnalyzedSheetTab, nextTarget: ImportTargetEntity) => {
    const nextMapping = suggestMappingForTarget(tab.columns, nextTarget);
    updateTabConfig(tab.sheetId, (prev) => ({
      ...prev,
      target: nextTarget,
      enabled: nextTarget !== 'skip',
      mapping: nextMapping,
    }));
  };

  const handleChangeHeaderRow = (tab: AnalyzedSheetTab, nextRowIndex: number) => {
    if (!analyzed) return;
    const currentCfg = configs[tab.sheetId];
    const targetToKeep =
      currentCfg?.target && currentCfg.target !== 'skip' ? currentCfg.target : undefined;
    const updatedTab = reanalyzeTabWithHeaderRow(tab, nextRowIndex, targetToKeep);

    setAnalyzed((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tabs: prev.tabs.map((t) => (t.sheetId === tab.sheetId ? updatedTab : t)),
      };
    });

    updateTabConfig(tab.sheetId, (prev) => ({
      ...prev,
      headerRowIndex: updatedTab.headerRowIndex,
      target: targetToKeep ?? updatedTab.suggestedTarget,
      mapping: { ...updatedTab.suggestedMapping },
    }));
  };

  const handleSetAllTabsEnabled = (enabled: boolean) => {
    if (!analyzed) return;
    setConfirmingImport(false);
    setConfigs((prev) => {
      const next = { ...prev };
      analyzed.tabs.forEach((tab) => {
        const cfg = next[tab.sheetId];
        if (!cfg) return;
        if (enabled && cfg.target !== 'skip' && tab.totalRows > 0) {
          next[tab.sheetId] = { ...cfg, enabled: true };
        } else if (!enabled) {
          next[tab.sheetId] = { ...cfg, enabled: false };
        }
      });
      return next;
    });
  };

  const handleExecuteImport = () => {
    if (!previewBundle || !canCommitImport) return;
    const res = onCommitImport(previewBundle, mergeMode);
    setImportResult(res);
    setConfirmingImport(false);
  };

  const activeFields =
    activeConfig && activeConfig.target !== 'skip' ? TARGET_FIELDS[activeConfig.target] : [];

  const maxHeaderChoices = activeTab ? Math.min(10, Math.max(1, activeTab.rawRows.length)) : 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
      {...modalSwipe}
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      <div className="relative z-10 w-full max-w-6xl max-h-[92dvh] flex flex-col rounded-2xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] overflow-hidden">
        {/* Top-Pinned Header Bar */}
        <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-2 border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileSpreadsheet className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
            <h2 className="text-sm sm:text-base font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
              スプレッドシート分析・複数タブ取込
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-8 h-8 rounded-md hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Auth + URL Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] space-y-2.5 shrink-0">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
            <div className="text-xs text-[#5A5E66] dark:text-[#A6ACB5]">
              任意のGoogleスプレッドシートのURLを入力すると、全タブの構造・項目を自動分析し、複数タブからまとめて取り込めます。
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {accessToken && authUser ? (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[#2B6B4B] dark:text-[#5FB085] font-medium truncate max-w-[200px]">
                    {authUser.email || authUser.displayName || 'Google接続済み'}
                  </span>
                  <button
                    type="button"
                    onClick={handleGoogleSignOut}
                    className="h-8 px-2.5 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-[#F4F4F2] dark:bg-[#24272C] text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>切替</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={isLoggingIn}
                  className="h-9 px-3.5 rounded-lg border border-[#DADCE0] dark:border-[#3C4043] bg-white dark:bg-[#202124] hover:bg-[#F8F9FA] dark:hover:bg-[#2A2D32] text-xs font-medium text-[#3C4043] dark:text-[#E8EAED] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                >
                  <GoogleLogoSvg />
                  <span>{isLoggingIn ? '接続中...' : 'Sign in with Google'}</span>
                </button>
              )}
            </div>
          </div>

          <form onSubmit={handleAnalyze} className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#7C818A] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setErrorMessage(null);
                }}
                placeholder="https://docs.google.com/spreadsheets/d/... またはスプレッドシートID"
                className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs font-mono text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
              />
            </div>

            <button
              type="submit"
              disabled={analyzing || isLoggingIn || !urlInput.trim()}
              className="h-10 px-4 rounded-lg bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] disabled:opacity-50 text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} />
              <span>{analyzing ? '分析中...' : 'スプレッドシートを分析'}</span>
            </button>
          </form>

          {errorMessage && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-[#FDF2F2] dark:bg-[#2B1D1F] border border-[#F2CACA] dark:border-[#522D31] text-xs text-[#A32D2D] dark:text-[#E88787]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-snug">{errorMessage}</span>
            </div>
          )}
        </div>

        {/* Main Workspace Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {importResult ? (
            <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center text-center space-y-4">
              <CheckCircle2 className="w-10 h-10 text-[#2B6B4B] dark:text-[#5FB085]" />
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                  インポートが完了しました
                </h3>
                <p className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] font-mono tabular-nums">
                  新規追加 {importResult.added}件 · 更新 {importResult.updated}件
                </p>
              </div>
              {importResult.breakdown.length > 0 && (
                <div className="w-full max-w-md rounded-xl border border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] divide-y divide-[#ECECE8] dark:divide-[#262A31] text-left">
                  {importResult.breakdown.map((row) => (
                    <div
                      key={row.label}
                      className="px-4 py-2.5 flex items-center justify-between text-xs"
                    >
                      <span className="font-medium text-[#1C1E21] dark:text-[#ECEEF0] truncate pr-2">
                        {row.label}
                      </span>
                      <span className="font-mono tabular-nums text-[#5A5E66] dark:text-[#A6ACB5] shrink-0">
                        追加 {row.added} · 更新 {row.updated}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportResult(null)}
                  className="h-9 px-3.5 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                >
                  続けて別のタブを調整
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-9 px-4 rounded-lg bg-[#2D5A7B] dark:bg-[#5B96C2] text-white dark:text-[#141517] text-xs font-semibold"
                >
                  一覧へ戻る
                </button>
              </div>
            </div>
          ) : !analyzed ? (
            <div className="flex-1 overflow-y-auto p-6 flex flex-col items-center justify-center text-center space-y-3">
              <Layers className="w-8 h-8 text-[#8E95A0]" />
              <div className="max-w-lg space-y-1.5">
                <p className="text-sm font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
                  スプレッドシートURLを入力して分析を開始してください
                </p>
                <p className="text-xs text-[#7C818A] dark:text-[#8E95A0] leading-relaxed">
                  すべてのタブ（シート）の項目名・データ件数・型を自動検出し、施設・什器・車両・船舶・他・整備・点検・点検項目一覧・スタッフへ振り分けて一括取り込みできます。
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Confirmation Banner */}
              {confirmingImport && previewBundle && (
                <div className="px-4 sm:px-5 py-3 border-b border-[#E0E0DB] dark:border-[#2D3138] bg-[#F2F6FA] dark:bg-[#1B2530] shrink-0 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0]">
                        以下の内容でアプリへ取り込みますか？（{enabledTabCount}タブ · 合計{' '}
                        <span className="font-mono tabular-nums">{totalImportRows}</span>件）
                      </div>
                      <div className="text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
                        {previewBundle.tabSummaries
                          .map(
                            (s) =>
                              `${s.sheetTitle} → ${IMPORT_ENTITY_META[s.target].shortLabel} (${s.rowCount}件)`
                          )
                          .join(' / ')}
                        {previewBundle.skippedRows > 0
                          ? ` · 必須項目が空の行 ${previewBundle.skippedRows}件は除外`
                          : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmingImport(false)}
                        className="h-8 px-3 rounded-lg border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] whitespace-nowrap"
                      >
                        戻って修正
                      </button>
                      <button
                        type="button"
                        onClick={handleExecuteImport}
                        className="h-8 px-4 rounded-lg bg-[#2B6B4B] hover:bg-[#21553B] dark:bg-[#4FA076] dark:hover:bg-[#5FB085] text-white dark:text-[#141517] text-xs font-semibold whitespace-nowrap"
                      >
                        インポートを実行
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Two-Pane Analysis & Mapping Area */}
              <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
                {/* Left Pane: Tab List */}
                <aside className="w-full md:w-72 lg:w-80 border-b md:border-b-0 md:border-r border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] flex flex-col max-h-48 md:max-h-none shrink-0">
                  <div className="px-3.5 py-2.5 border-b border-[#E0E0DB] dark:border-[#2D3138] space-y-1.5">
                    <div
                      className="text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate"
                      title={analyzed.title}
                    >
                      {analyzed.title}
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      <span className="font-mono tabular-nums">
                        全{analyzed.tabs.length}タブ · 取込 {enabledTabCount}件
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSetAllTabsEnabled(true)}
                          className="text-[#2D5A7B] dark:text-[#70A6CE] hover:underline"
                        >
                          全選択
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSetAllTabsEnabled(false)}
                          className="hover:underline"
                        >
                          全解除
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 overflow-y-auto divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                    {analyzed.tabs.map((tab) => {
                      const cfg = configs[tab.sheetId];
                      const isSelected = activeTab?.sheetId === tab.sheetId;
                      const isEnabled = Boolean(cfg?.enabled && cfg.target !== 'skip');
                      return (
                        <div
                          key={tab.sheetId}
                          onClick={() => setActiveSheetId(tab.sheetId)}
                          className={`px-3.5 py-2.5 flex items-start gap-2.5 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-white dark:bg-[#22262D]'
                              : 'hover:bg-white/60 dark:hover:bg-[#1F2228]'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            disabled={cfg?.target === 'skip'}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => {
                              const nextChecked = e.target.checked;
                              updateTabConfig(tab.sheetId, (prev) => ({
                                ...prev,
                                enabled: nextChecked,
                              }));
                            }}
                            aria-label={`${tab.title}を取り込み対象に含める`}
                            className="mt-0.5 h-3.5 w-3.5 rounded accent-[#2D5A7B] shrink-0"
                          />
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`text-xs truncate ${
                                  isSelected
                                    ? 'font-semibold text-[#1C1E21] dark:text-[#ECEEF0]'
                                    : 'font-medium text-[#3A3E46] dark:text-[#C5CAD3]'
                                }`}
                              >
                                {tab.title}
                              </span>
                              {tab.isUrlGidMatch && (
                                <span className="text-[10px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] shrink-0">
                                  指定タブ
                                </span>
                              )}
                              {tab.hidden && (
                                <span className="text-[10px] text-[#7C818A] shrink-0">非表示</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] font-mono tabular-nums truncate">
                              {tab.dataRowCount}行 · {tab.totalCols}列 ·{' '}
                              <span
                                className={
                                  isEnabled
                                    ? 'font-sans font-medium text-[#2D5A7B] dark:text-[#70A6CE]'
                                    : 'font-sans'
                                }
                              >
                                {IMPORT_ENTITY_META[cfg?.target || 'skip'].shortLabel}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </aside>

                {/* Right Pane: Selected Tab Configuration & Mapping */}
                <section className="flex-1 min-w-0 flex flex-col overflow-hidden bg-white dark:bg-[#1C1E22]">
                  {activeTab && activeConfig ? (
                    <>
                      {/* Tab Config Header */}
                      <div className="px-4 py-3 border-b border-[#E0E0DB] dark:border-[#2D3138] space-y-2.5 shrink-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                              {activeTab.title}
                            </h3>
                            <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0] font-mono tabular-nums">
                              データ {activeTab.dataRowCount}行 · 検出列 {activeTab.columns.length}列
                              {activeTab.suggestedTarget !== 'skip' &&
                                ` · 自動判定: ${IMPORT_ENTITY_META[activeTab.suggestedTarget].label}`}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#EAEAE6] dark:bg-[#24272C] shrink-0">
                            <button
                              type="button"
                              onClick={() => setDetailMode('mapping')}
                              className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                                detailMode === 'mapping'
                                  ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0]'
                                  : 'text-[#5A5E66] dark:text-[#A6ACB5]'
                              }`}
                            >
                              項目マッピング
                            </button>
                            <button
                              type="button"
                              onClick={() => setDetailMode('preview')}
                              className={`h-7 px-2.5 rounded-md text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                                detailMode === 'preview'
                                  ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0]'
                                  : 'text-[#5A5E66] dark:text-[#A6ACB5]'
                              }`}
                            >
                              <Table2 className="w-3 h-3" />
                              <span>元データ確認</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <label className="flex items-center gap-1.5 text-xs">
                            <span className="text-[#5A5E66] dark:text-[#A6ACB5] shrink-0">
                              取込先:
                            </span>
                            <select
                              value={activeConfig.target}
                              onChange={(e) =>
                                handleChangeTabTarget(
                                  activeTab,
                                  e.target.value as ImportTargetEntity
                                )
                              }
                              className="h-8 px-2.5 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                            >
                              {TARGET_ORDER.map((t) => (
                                <option key={t} value={t}>
                                  {IMPORT_ENTITY_META[t].label}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="flex items-center gap-1.5 text-xs">
                            <span className="text-[#5A5E66] dark:text-[#A6ACB5] shrink-0">
                              見出し行:
                            </span>
                            <select
                              value={activeConfig.headerRowIndex}
                              onChange={(e) =>
                                handleChangeHeaderRow(activeTab, Number(e.target.value))
                              }
                              className="h-8 px-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                            >
                              {Array.from({ length: maxHeaderChoices }, (_, i) => (
                                <option key={i} value={i}>
                                  {i + 1}行目
                                </option>
                              ))}
                            </select>
                          </label>

                        </div>
                      </div>

                      {/* Scrollable Mapping, New Table Schema Designer, or Raw Preview */}
                      <div className="flex-1 overflow-y-auto p-4">
                        {detailMode === 'mapping' ? (
                          activeConfig.target === 'skip' ? (
                            <div className="py-10 text-center space-y-2">
                              <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                                このタブは現在「取り込まない」に設定されています。
                              </p>
                              <p className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                                上の「取込先」から対象のテーブルを選択するとマッピング設定が表示されます。
                              </p>
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                                {IMPORT_ENTITY_META[activeConfig.target].description}
                              </div>

                              <div className="border border-[#E0E0DB] dark:border-[#2D3138] rounded-xl overflow-hidden">
                                <table className="w-full text-left border-collapse text-xs">
                                  <thead>
                                    <tr className="bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] text-[11px] font-medium text-[#7C818A] dark:text-[#8E95A0]">
                                      <th className="py-2 px-3 w-[30%]">アプリ側項目</th>
                                      <th className="py-2 px-3 w-[38%]">スプレッドシート列</th>
                                      <th className="py-2 px-3">サンプル値</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                                    {activeFields.map((field) => {
                                      const mappedIdx = activeConfig.mapping[field.key];
                                      const mappedCol =
                                        mappedIdx !== null && mappedIdx !== undefined
                                          ? activeTab.columns.find((c) => c.index === mappedIdx)
                                          : undefined;
                                      return (
                                        <tr key={field.key}>
                                          <td className="py-2 px-3 align-middle">
                                            <div className="font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
                                              {field.label}
                                              {field.required && (
                                                <span className="text-[#C43E3E] ml-0.5">*</span>
                                              )}
                                            </div>
                                            {field.hint && (
                                              <div className="text-[10px] text-[#7C818A]">
                                                {field.hint}
                                              </div>
                                            )}
                                          </td>
                                          <td className="py-2 px-3 align-middle">
                                            <select
                                              value={
                                                mappedIdx === null || mappedIdx === undefined
                                                  ? ''
                                                  : String(mappedIdx)
                                              }
                                              onChange={(e) => {
                                                const val =
                                                  e.target.value === ''
                                                    ? null
                                                    : Number(e.target.value);
                                                updateTabConfig(activeTab.sheetId, (prev) => ({
                                                  ...prev,
                                                  mapping: {
                                                    ...prev.mapping,
                                                    [field.key]: val,
                                                  },
                                                }));
                                              }}
                                              className="w-full h-8 px-2 rounded-lg bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] text-xs text-[#1C1E21] dark:text-[#ECEEF0] focus:outline-none focus:border-[#2D5A7B]"
                                            >
                                              <option value="">（割り当てない）</option>
                                              {activeTab.columns.map((col) => (
                                                <option key={col.index} value={col.index}>
                                                  {col.letter}: {col.header} (
                                                  {KIND_LABELS[col.inferredKind]} ·{' '}
                                                  {col.nonEmptyCount}件)
                                                </option>
                                              ))}
                                            </select>
                                          </td>
                                          <td className="py-2 px-3 align-middle text-[11px] text-[#5A5E66] dark:text-[#A6ACB5] max-w-[240px]">
                                            {mappedCol && mappedCol.samples.length > 0 ? (
                                              <div className="truncate">
                                                {mappedCol.samples.slice(0, 2).join(' / ')}
                                              </div>
                                            ) : (
                                              <span className="text-[#A0A5AE]">-</span>
                                            )}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          )
                        ) : (
                          <div className="space-y-3">
                            <div className="text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                              先頭12行の元データプレビュー（背景強調が見出し行：
                              {activeConfig.headerRowIndex + 1}行目）
                            </div>
                            <div className="overflow-x-auto border border-[#E0E0DB] dark:border-[#2D3138] rounded-xl">
                              <table className="w-full text-left border-collapse text-[11px]">
                                <thead>
                                  <tr className="bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] font-mono text-[#7C818A]">
                                    <th className="py-1.5 px-2.5 w-10 text-right">#</th>
                                    {activeTab.columns.map((col) => (
                                      <th
                                        key={col.index}
                                        className="py-1.5 px-2.5 whitespace-nowrap"
                                      >
                                        {col.letter}{' '}
                                        <span className="font-sans font-normal opacity-75">
                                          ({KIND_LABELS[col.inferredKind]})
                                        </span>
                                      </th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                                  {activeTab.rawRows.slice(0, 12).map((row, rIdx) => {
                                    const isHeader = rIdx === activeConfig.headerRowIndex;
                                    return (
                                      <tr
                                        key={rIdx}
                                        className={
                                          isHeader
                                            ? 'bg-[#EAF1F7] dark:bg-[#1E2C3A] font-semibold text-[#1C1E21] dark:text-[#ECEEF0]'
                                            : 'text-[#5A5E66] dark:text-[#A6ACB5]'
                                        }
                                      >
                                        <td className="py-1.5 px-2.5 text-right font-mono tabular-nums text-[#7C818A]">
                                          {rIdx + 1}
                                        </td>
                                        {activeTab.columns.map((col) => (
                                          <td
                                            key={col.index}
                                            className="py-1.5 px-2.5 max-w-[200px] truncate"
                                            title={row[col.index] || ''}
                                          >
                                            {row[col.index] || ''}
                                          </td>
                                        ))}
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>
                    </>
                  ) : null}
                </section>
              </div>

              {/* Bottom Summary & Merge Mode Bar */}
              <div className="px-4 sm:px-5 py-2.5 border-t border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-[#5A5E66] dark:text-[#A6ACB5] font-medium">反映方法:</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#1C1E21] dark:text-[#ECEEF0]">
                    <input
                      type="radio"
                      name="import-merge-mode"
                      checked={mergeMode === 'merge'}
                      onChange={() => setMergeMode('merge')}
                      className="accent-[#2D5A7B]"
                    />
                    <span>既存データとマージ（重複は更新）</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[#1C1E21] dark:text-[#ECEEF0]">
                    <input
                      type="radio"
                      name="import-merge-mode"
                      checked={mergeMode === 'append'}
                      onChange={() => setMergeMode('append')}
                      className="accent-[#2D5A7B]"
                    />
                    <span>すべて新規として追加</span>
                  </label>
                </div>

                <div className="text-[11px] font-mono tabular-nums text-[#5A5E66] dark:text-[#A6ACB5]">
                  {enabledTabCount}タブ選択中 · 取込予定 {totalImportRows}件
                </div>
              </div>
            </>
          )}
        </div>

        {/* Bottom-Pinned Action Footer */}
        <div className="px-4 sm:px-5 py-2.5 sm:py-3 border-t border-[#E0E0DB] dark:border-[#2D3138] bg-[#FAFAF8] dark:bg-[#181A1E] flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-md border border-[#D4D4CE] dark:border-[#363B44] bg-white dark:bg-[#24272C] text-xs font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] whitespace-nowrap transition-colors"
          >
            {importResult ? '閉じる' : 'キャンセル'}
          </button>

          {analyzed && !importResult && (
            <button
              type="button"
              disabled={!canCommitImport}
              onClick={() => setConfirmingImport(true)}
              className="h-9 px-4 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] disabled:opacity-45 text-white dark:text-[#141517] text-xs font-semibold transition-colors whitespace-nowrap"
            >
              取り込み内容を確認 ({totalImportRows}件)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

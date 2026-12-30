import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CalendarDays,
  Car,
  Check,
  ClipboardCheck,
  ClipboardList,
  CloudCheck,
  Code2,
  LayoutList,
  Menu,
  MoreHorizontal,
  Package,
  RefreshCw,
  Ship,
  Tags,
  Users,
  Wrench,
} from 'lucide-react';
import { AdhocMaintenanceModal, AdhocMaintenanceView } from './components/AdhocMaintenanceView';
import { AssetMaintenanceView } from './components/AssetMaintenanceView';
import { AssetModal } from './components/AssetModal';
import { CalendarHomeView, CalendarRescheduleRequest } from './components/CalendarHomeView';
import { InspectionItemModal } from './components/InspectionItemModal';
import { InspectionListView } from './components/InspectionListView';
import { InspectionLogModal, InspectionLogsView } from './components/InspectionLogsView';
import { MasterCatalogView } from './components/MasterCatalogView';
import { MasterOptionsView } from './components/MasterOptionsView';
import { PasscodeLock } from './components/PasscodeLock';
import { OfflineIndicator } from './components/PWAInstallButton';
import { MenuListView, SettingsDrawer } from './components/SettingsDrawer';
import {
  SpreadsheetImportCommitResult,
  SpreadsheetImportModal,
} from './components/SpreadsheetImportModal';
import { StaffManagementView } from './components/StaffManagementView';
import { StaffModal } from './components/StaffModal';
import {
  sanitizeSheetHeaderOverrides,
  sanitizeSheetIds,
} from './config/spreadsheetSchema';
import { TablePrefsProvider } from './contexts/TablePrefsContext';
import {
  APP_VERSION_TENTHS,
  createInitialDatabase,
  DEFAULT_DRIVE_FOLDER_ID,
  DEFAULT_SPREADSHEET_URL,
  extractOptionalDriveFolderId,
  SECRET_ENV_CONFIG,
} from './data/initialData';
import { useHorizontalSwipe } from './hooks/useHorizontalSwipe';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import {
  AccessMode,
  AuthSessionUser,
  fetchCurrentSession,
  getAccessModeLabel,
  getAccessModeShortLabel,
  invalidateServerGasCache,
  isAdminOrDeveloperUser,
  isAdminUser,
  isDeveloperUser,
  logoutSession,
  pullDatabaseFromServerCache,
  syncStaffDirectoryToServer,
} from './services/authApi';
import {
  ExistingSheetsMap,
  GAS_SCRIPT_TEMPLATE,
  hasPendingIncrementalChanges,
  mergeSyncedMediaMetadata,
  pullDatabaseFromGas,
  pushDatabaseToGas,
  recordSyncedDatabaseSnapshot,
  renameSheetsInGas,
  resolveDriveMediaInGas,
} from './services/gasSync';
import { ImportedDatasetBundle, ImportMergeMode } from './services/spreadsheetImporter';
import {
  deleteMediaBlob,
  loadBootPrefs,
  loadDatabase,
  saveDatabase,
  saveMediaBlob,
} from './services/storage';
import {
  AdhocMaintenance,
  AdhocMaintenanceDetail,
  AdhocMaintenanceProcess,
  AdhocProcessStatus,
  AppSettings,
  AssetCategory,
  AttachmentItem,
  FacilityItem,
  FixtureItem,
  formatInspectionAssetIds,
  formatVersion,
  InspectionItem,
  InspectionLog,
  InspectionLogDetail,
  InspectionLogSet,
  MaintenanceAsset,
  MasterOptionGroup,
  MasterOptionItem,
  normalizeStaffAuthority,
  OtherEquipmentItem,
  parseInspectionAssetIds,
  resolveSheetNames,
  SeibiDatabase,
  SheetNamesConfig,
  StaffMember,
  SyncState,
} from './types';
import { migrateAdhocBeforePhotosToDetails } from './utils/adhocMigration';
import { isUnresolvedDriveRef, normalizePartialDriveUrl } from './utils/driveUrl';
import { fillMissingStaffKana } from './utils/japaneseKana';
import {
  buildDefaultMasterOptions,
  collectMissingMasterOptionsFromDatabase,
  getOptionsForGroup,
  normalizeMasterOptionGroup,
} from './utils/masterOptions';
import { applyProcessSaveWithLinkCascade } from './utils/processLinks';
import { formatCommaIds, parseCommaTokens } from './utils/staffList';
import {
  buildAllTargets,
  buildTargetLookup,
  findTargetByIdOrName,
  repairTargetNamesInDatabase,
  TARGET_CATEGORIES,
  TargetCategory,
} from './utils/targets';

type WorkspaceView =
  | 'calendar'
  | 'facilities'
  | 'fixtures'
  | 'vehicles'
  | 'vessels'
  | 'other'
  | 'maintenance'
  | 'inspectionMaster'
  | 'staff'
  | 'masterOptions';
type CategorySubTab = 'list' | 'inspection' | 'adhoc' | 'inspectionMaster';

const CATEGORY_TO_SECTION: Record<
  TargetCategory,
  'facilities' | 'fixtures' | 'vehicles' | 'vessels' | 'other'
> = {
  施設: 'facilities',
  什器: 'fixtures',
  車両: 'vehicles',
  船舶: 'vessels',
  他: 'other',
};

function normalizePulledInspection(raw: InspectionItem): InspectionItem {
  return {
    ...raw,
    timing: typeof raw.timing === 'string' ? raw.timing.trim() : '',
    assetId:
      typeof raw.assetId === 'string'
        ? formatInspectionAssetIds(parseInspectionAssetIds(raw.assetId))
        : undefined,
    category: typeof raw.category === 'string' ? raw.category.trim() : '',
    title: typeof raw.title === 'string' ? raw.title.trim() : '',
    content: typeof raw.content === 'string' ? raw.content : '',
    checkPoint: typeof raw.checkPoint === 'string' ? raw.checkPoint : '',
    diagramMediaId:
      typeof raw.diagramMediaId === 'string' && raw.diagramMediaId.trim()
        ? raw.diagramMediaId.trim()
        : undefined,
    diagramUrl:
      typeof raw.diagramUrl === 'string' && raw.diagramUrl.trim()
        ? normalizePartialDriveUrl(raw.diagramUrl, { preferThumbnail: true }) ||
          raw.diagramUrl.trim()
        : undefined,
    referenceMediaId:
      typeof raw.referenceMediaId === 'string' && raw.referenceMediaId.trim()
        ? raw.referenceMediaId.trim()
        : undefined,
    referenceUrl:
      typeof raw.referenceUrl === 'string' && raw.referenceUrl.trim()
        ? normalizePartialDriveUrl(raw.referenceUrl, { preferThumbnail: true }) ||
          raw.referenceUrl.trim()
        : undefined,
    remarks: typeof raw.remarks === 'string' ? raw.remarks : '',
    hidden: Boolean(raw.hidden),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

const DRIVE_RESOLVE_ATTEMPTED_SESSION_KEY = 'seibi_drive_resolve_sig_v1';

function getUnresolvedDriveMediaSignature(database: SeibiDatabase): string {
  const refs: string[] = [];
  for (const a of database.assets || []) {
    if (isUnresolvedDriveRef(a.thumbnailUrl) && a.thumbnailUrl) refs.push(`a:${a.id}:${a.thumbnailUrl}`);
  }
  for (const a of database.adhocMaintenances || []) {
    if (isUnresolvedDriveRef(a.beforePhotoUrl) && a.beforePhotoUrl) refs.push(`m:${a.id}:${a.beforePhotoUrl}`);
  }
  for (const d of database.adhocMaintenanceDetails || []) {
    if (isUnresolvedDriveRef(d.mediaUrl) && d.mediaUrl) refs.push(`md:${d.id}:${d.mediaUrl}`);
  }
  for (const it of database.inspections || []) {
    if (isUnresolvedDriveRef(it.diagramUrl) && it.diagramUrl) refs.push(`id:${it.id}:${it.diagramUrl}`);
    if (isUnresolvedDriveRef(it.referenceUrl) && it.referenceUrl) refs.push(`ir:${it.id}:${it.referenceUrl}`);
  }
  if (refs.length === 0) return '';
  refs.sort();
  return refs.join('|');
}

function applyResolvedDriveUrlsToDb(
  prev: SeibiDatabase,
  resolvedUrls?: {
    assets?: Record<string, string>;
    adhocMaintenances?: Record<string, string>;
    adhocMaintenanceDetails?: Record<string, string>;
    inspectionDiagrams?: Record<string, string>;
    inspectionReferences?: Record<string, string>;
  }
): { next: SeibiDatabase; changed: boolean } {
  if (!resolvedUrls) return { next: prev, changed: false };
  const assetMapRes = resolvedUrls.assets || {};
  const adhocMapRes = resolvedUrls.adhocMaintenances || {};
  const detailMapRes = resolvedUrls.adhocMaintenanceDetails || {};
  const inspDiagMapRes = resolvedUrls.inspectionDiagrams || {};
  const inspRefMapRes = resolvedUrls.inspectionReferences || {};
  const hasResolved =
    Object.keys(assetMapRes).length > 0 ||
    Object.keys(adhocMapRes).length > 0 ||
    Object.keys(detailMapRes).length > 0 ||
    Object.keys(inspDiagMapRes).length > 0 ||
    Object.keys(inspRefMapRes).length > 0;
  if (!hasResolved) return { next: prev, changed: false };

  const next: SeibiDatabase = {
    ...prev,
    assets: (prev.assets || []).map((a) =>
      assetMapRes[a.id] ? { ...a, thumbnailUrl: assetMapRes[a.id] } : a
    ),
    adhocMaintenances: (prev.adhocMaintenances || []).map((a) =>
      adhocMapRes[a.id] ? { ...a, beforePhotoUrl: adhocMapRes[a.id] } : a
    ),
    adhocMaintenanceDetails: (prev.adhocMaintenanceDetails || []).map((d) =>
      detailMapRes[d.id] ? { ...d, mediaUrl: detailMapRes[d.id] } : d
    ),
    inspections: (prev.inspections || []).map((it) => {
      const nextDiagram = inspDiagMapRes[it.id];
      const nextReference = inspRefMapRes[it.id];
      if (!nextDiagram && !nextReference) return it;
      return {
        ...it,
        diagramUrl: nextDiagram || it.diagramUrl,
        referenceUrl: nextReference || it.referenceUrl,
      };
    }),
  };
  return { next, changed: true };
}

function normalizePulledInspectionLog(raw: InspectionLog): InspectionLog {
  const setType: InspectionLogSet =
    raw.setType === '定期点検' ? '定期点検' : '日常点検';
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id.trim() : '',
    date: typeof raw.date === 'string' ? raw.date.trim() : '',
    setType,
    assetId:
      typeof raw.assetId === 'string' && raw.assetId.trim() ? raw.assetId.trim() : undefined,
    assetName:
      typeof raw.assetName === 'string' && raw.assetName.trim()
        ? raw.assetName.trim()
        : undefined,
    staffId:
      typeof raw.staffId === 'string' && raw.staffId.trim()
        ? formatCommaIds(parseCommaTokens(raw.staffId))
        : undefined,
    assignee:
      typeof raw.assignee === 'string' && raw.assignee.trim() ? raw.assignee.trim() : undefined,
    remarks: typeof raw.remarks === 'string' ? raw.remarks : '',
    hidden: Boolean(raw.hidden),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizePulledInspectionLogDetail(raw: InspectionLogDetail): InspectionLogDetail {
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id.trim() : '',
    inspectionLogId:
      typeof raw.inspectionLogId === 'string' ? raw.inspectionLogId.trim() : '',
    inspectionItemId:
      typeof raw.inspectionItemId === 'string' && raw.inspectionItemId.trim()
        ? raw.inspectionItemId.trim()
        : undefined,
    title: typeof raw.title === 'string' ? raw.title.trim() : '',
    result: typeof raw.result === 'string' ? raw.result.trim() : '',
    condition: typeof raw.condition === 'string' ? raw.condition : '',
    work: typeof raw.work === 'string' ? raw.work : '',
    photoMediaId:
      typeof raw.photoMediaId === 'string' && raw.photoMediaId.trim()
        ? raw.photoMediaId.trim()
        : undefined,
    photoUrl:
      typeof raw.photoUrl === 'string' && raw.photoUrl.trim() ? raw.photoUrl.trim() : undefined,
    plannedMaintenanceDate:
      typeof raw.plannedMaintenanceDate === 'string' && raw.plannedMaintenanceDate.trim()
        ? raw.plannedMaintenanceDate.trim()
        : undefined,
    remarks: typeof raw.remarks === 'string' ? raw.remarks : '',
    hidden: Boolean(raw.hidden),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizePulledAdhocMaintenance(raw: AdhocMaintenance): AdhocMaintenance {
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id.trim() : '',
    status: typeof raw.status === 'string' ? raw.status.trim() : '',
    assetId:
      typeof raw.assetId === 'string' && raw.assetId.trim() ? raw.assetId.trim() : undefined,
    assetName:
      typeof raw.assetName === 'string' && raw.assetName.trim()
        ? raw.assetName.trim()
        : undefined,
    beforePhotoMediaId:
      typeof raw.beforePhotoMediaId === 'string' && raw.beforePhotoMediaId.trim()
        ? raw.beforePhotoMediaId.trim()
        : undefined,
    beforePhotoUrl:
      typeof raw.beforePhotoUrl === 'string' && raw.beforePhotoUrl.trim()
        ? normalizePartialDriveUrl(raw.beforePhotoUrl, { preferThumbnail: true }) || undefined
        : undefined,
    location: typeof raw.location === 'string' ? raw.location.trim() : '',
    condition: typeof raw.condition === 'string' ? raw.condition : '',
    findings: typeof raw.findings === 'string' ? raw.findings : '',
    foundDate: typeof raw.foundDate === 'string' ? raw.foundDate.trim() : '',
    discovererStaffId:
      typeof raw.discovererStaffId === 'string' && raw.discovererStaffId.trim()
        ? raw.discovererStaffId.trim()
        : undefined,
    discoverer:
      typeof raw.discoverer === 'string' && raw.discoverer.trim()
        ? raw.discoverer.trim()
        : undefined,
    abnormalityEmail: typeof raw.abnormalityEmail === 'string' ? raw.abnormalityEmail : '',
    abnormalityReport: typeof raw.abnormalityReport === 'string' ? raw.abnormalityReport : '',
    maintenanceSchedule:
      typeof raw.maintenanceSchedule === 'string' ? raw.maintenanceSchedule : '',
    maintenanceStartDate:
      typeof raw.maintenanceStartDate === 'string' && raw.maintenanceStartDate.trim()
        ? raw.maintenanceStartDate.trim()
        : undefined,
    maintenanceEndDate:
      typeof raw.maintenanceEndDate === 'string' && raw.maintenanceEndDate.trim()
        ? raw.maintenanceEndDate.trim()
        : undefined,
    plannedWorkDays:
      raw.plannedWorkDays !== undefined &&
      raw.plannedWorkDays !== null &&
      String(raw.plannedWorkDays).trim() !== '' &&
      Number.isFinite(Number(raw.plannedWorkDays))
        ? Number(raw.plannedWorkDays)
        : undefined,
    maintenancePlace: typeof raw.maintenancePlace === 'string' ? raw.maintenancePlace : '',
    assigneeStaffId:
      typeof raw.assigneeStaffId === 'string' && raw.assigneeStaffId.trim()
        ? formatCommaIds(parseCommaTokens(raw.assigneeStaffId))
        : undefined,
    assignee:
      typeof raw.assignee === 'string' && raw.assignee.trim() ? raw.assignee.trim() : undefined,
    workContent: typeof raw.workContent === 'string' ? raw.workContent : '',
    reviewerStaffId:
      typeof raw.reviewerStaffId === 'string' && raw.reviewerStaffId.trim()
        ? raw.reviewerStaffId.trim()
        : undefined,
    reviewer:
      typeof raw.reviewer === 'string' && raw.reviewer.trim() ? raw.reviewer.trim() : undefined,
    completedDate: typeof raw.completedDate === 'string' ? raw.completedDate.trim() : '',
    remarks: typeof raw.remarks === 'string' ? raw.remarks : '',
    maintenanceEmail: typeof raw.maintenanceEmail === 'string' ? raw.maintenanceEmail : '',
    maintenanceReport: typeof raw.maintenanceReport === 'string' ? raw.maintenanceReport : '',
    oneWord: typeof raw.oneWord === 'string' ? raw.oneWord : '',
    hidden: Boolean(raw.hidden),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizePulledAdhocMaintenanceDetail(
  raw: AdhocMaintenanceDetail,
  idx: number
): AdhocMaintenanceDetail {
  const ord = Number(raw.displayOrder);
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id.trim() : '',
    adhocMaintenanceId:
      typeof raw.adhocMaintenanceId === 'string' ? raw.adhocMaintenanceId.trim() : '',
    mediaId:
      typeof raw.mediaId === 'string' && raw.mediaId.trim() ? raw.mediaId.trim() : undefined,
    mediaUrl:
      typeof raw.mediaUrl === 'string' && raw.mediaUrl.trim()
        ? normalizePartialDriveUrl(raw.mediaUrl, { mimeType: raw.mediaMimeType }) || undefined
        : undefined,
    mediaName:
      typeof raw.mediaName === 'string' && raw.mediaName.trim()
        ? raw.mediaName.trim()
        : undefined,
    mediaMimeType:
      typeof raw.mediaMimeType === 'string' && raw.mediaMimeType.trim()
        ? raw.mediaMimeType.trim()
        : undefined,
    displayOrder: Number.isFinite(ord) && ord > 0 ? ord : idx + 1,
    timing: typeof raw.timing === 'string' ? raw.timing.trim() : '',
    remarks: typeof raw.remarks === 'string' ? raw.remarks : '',
    hidden: Boolean(raw.hidden),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizePulledAdhocMaintenanceProcess(
  raw: AdhocMaintenanceProcess,
  idx: number
): AdhocMaintenanceProcess {
  const ord = Number(raw.displayOrder);
  const statusVal: AdhocProcessStatus =
    raw.status === '進行中' || raw.status === '完了' || raw.status === '保留'
      ? raw.status
      : '未着手';
  const startDate = typeof raw.startDate === 'string' ? raw.startDate.trim() : '';
  const endDate = typeof raw.endDate === 'string' ? raw.endDate.trim() : startDate;
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id.trim() : '',
    adhocMaintenanceId:
      typeof raw.adhocMaintenanceId === 'string' ? raw.adhocMaintenanceId.trim() : '',
    displayOrder: Number.isFinite(ord) && ord > 0 ? ord : idx + 1,
    workContent: typeof raw.workContent === 'string' ? raw.workContent.trim() : '',
    startDate,
    endDate: endDate || startDate,
    status: statusVal,
    assigneeStaffId:
      typeof raw.assigneeStaffId === 'string' && raw.assigneeStaffId.trim()
        ? raw.assigneeStaffId.trim()
        : undefined,
    assignee:
      typeof raw.assignee === 'string' && raw.assignee.trim() ? raw.assignee.trim() : undefined,
    memo: typeof raw.memo === 'string' ? raw.memo : '',
    hidden: Boolean(raw.hidden),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizePulledStaff(raw: StaffMember): StaffMember {
  const status =
    raw.employmentStatus === '休職' || raw.employmentStatus === '退職'
      ? raw.employmentStatus
      : '在籍';
  return fillMissingStaffKana({
    ...raw,
    employmentStatus: status,
    lastName: typeof raw.lastName === 'string' ? raw.lastName.trim() : '',
    firstName: typeof raw.firstName === 'string' ? raw.firstName.trim() : '',
    lastNameKana: typeof raw.lastNameKana === 'string' ? raw.lastNameKana.trim() : '',
    firstNameKana: typeof raw.firstNameKana === 'string' ? raw.firstNameKana.trim() : '',
    department: typeof raw.department === 'string' ? raw.department.trim() : '',
    employeeNumber: typeof raw.employeeNumber === 'string' ? raw.employeeNumber.trim() : '',
    password:
      typeof raw.password === 'string' && raw.password.trim() ? raw.password.trim() : undefined,
    role: typeof raw.role === 'string' ? raw.role.trim() : '',
    authority: normalizeStaffAuthority(raw.authority),
    responsibility: typeof raw.responsibility === 'string' ? raw.responsibility.trim() : '',
    qrCode: typeof raw.qrCode === 'string' && raw.qrCode.trim() ? raw.qrCode.trim() : undefined,
    photoMediaId:
      typeof raw.photoMediaId === 'string' && raw.photoMediaId.trim()
        ? raw.photoMediaId.trim()
        : undefined,
    photoUrl:
      typeof raw.photoUrl === 'string' && raw.photoUrl.trim() ? raw.photoUrl.trim() : undefined,
    email: typeof raw.email === 'string' ? raw.email.trim() : '',
    lineId: typeof raw.lineId === 'string' ? raw.lineId.trim() : '',
    hidden: Boolean(raw.hidden),
    tablePrefs:
      typeof raw.tablePrefs === 'string' && raw.tablePrefs.trim()
        ? raw.tablePrefs.trim()
        : undefined,
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  });
}

function normalizePulledAsset(raw: MaintenanceAsset): MaintenanceAsset {
  return {
    ...raw,
    nickname:
      typeof raw.nickname === 'string' && raw.nickname.trim()
        ? raw.nickname.trim()
        : undefined,
    registeredDate:
      typeof raw.registeredDate === 'string' && raw.registeredDate.trim()
        ? raw.registeredDate.trim()
        : undefined,
    hidden: Boolean(raw.hidden),
    thumbnailMediaId:
      typeof raw.thumbnailMediaId === 'string' && raw.thumbnailMediaId.trim()
        ? raw.thumbnailMediaId.trim()
        : undefined,
    thumbnailUrl:
      typeof raw.thumbnailUrl === 'string' && raw.thumbnailUrl.trim()
        ? normalizePartialDriveUrl(raw.thumbnailUrl, { preferThumbnail: true }) || undefined
        : undefined,
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
  };
}

function normalizePulledFacility(raw: FacilityItem): FacilityItem {
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id.trim() : '',
    name: typeof raw.name === 'string' ? raw.name.trim() : '',
    category: typeof raw.category === 'string' ? raw.category.trim() : '',
    location: typeof raw.location === 'string' ? raw.location.trim() : '',
    status: typeof raw.status === 'string' ? raw.status.trim() : '',
    manager: typeof raw.manager === 'string' ? raw.manager.trim() : '',
    lastCheckedDate: typeof raw.lastCheckedDate === 'string' ? raw.lastCheckedDate.trim() : '',
    nextCheckDate: typeof raw.nextCheckDate === 'string' ? raw.nextCheckDate.trim() : '',
    hidden: Boolean(raw.hidden),
    thumbnailMediaId:
      typeof raw.thumbnailMediaId === 'string' && raw.thumbnailMediaId.trim()
        ? raw.thumbnailMediaId.trim()
        : undefined,
    thumbnailUrl:
      typeof raw.thumbnailUrl === 'string' && raw.thumbnailUrl.trim()
        ? normalizePartialDriveUrl(raw.thumbnailUrl, { preferThumbnail: true }) || undefined
        : undefined,
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    remarks: typeof raw.remarks === 'string' ? raw.remarks : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizePulledFixture(raw: FixtureItem): FixtureItem {
  const qty = Number(raw.quantity);
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id.trim() : '',
    name: typeof raw.name === 'string' ? raw.name.trim() : '',
    category: typeof raw.category === 'string' ? raw.category.trim() : '',
    quantity: Number.isFinite(qty) && qty >= 0 ? qty : undefined,
    location: typeof raw.location === 'string' ? raw.location.trim() : '',
    condition: typeof raw.condition === 'string' ? raw.condition.trim() : '',
    spec: typeof raw.spec === 'string' ? raw.spec.trim() : '',
    lastCheckedDate: typeof raw.lastCheckedDate === 'string' ? raw.lastCheckedDate.trim() : '',
    hidden: Boolean(raw.hidden),
    thumbnailMediaId:
      typeof raw.thumbnailMediaId === 'string' && raw.thumbnailMediaId.trim()
        ? raw.thumbnailMediaId.trim()
        : undefined,
    thumbnailUrl:
      typeof raw.thumbnailUrl === 'string' && raw.thumbnailUrl.trim()
        ? normalizePartialDriveUrl(raw.thumbnailUrl, { preferThumbnail: true }) || undefined
        : undefined,
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    remarks: typeof raw.remarks === 'string' ? raw.remarks : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizePulledOtherItem(raw: OtherEquipmentItem): OtherEquipmentItem {
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id.trim() : '',
    name: typeof raw.name === 'string' ? raw.name.trim() : '',
    category: typeof raw.category === 'string' ? raw.category.trim() : '',
    location: typeof raw.location === 'string' ? raw.location.trim() : '',
    status: typeof raw.status === 'string' ? raw.status.trim() : '',
    manager: typeof raw.manager === 'string' ? raw.manager.trim() : '',
    lastCheckedDate: typeof raw.lastCheckedDate === 'string' ? raw.lastCheckedDate.trim() : '',
    nextCheckDate: typeof raw.nextCheckDate === 'string' ? raw.nextCheckDate.trim() : '',
    hidden: Boolean(raw.hidden),
    thumbnailMediaId:
      typeof raw.thumbnailMediaId === 'string' && raw.thumbnailMediaId.trim()
        ? raw.thumbnailMediaId.trim()
        : undefined,
    thumbnailUrl:
      typeof raw.thumbnailUrl === 'string' && raw.thumbnailUrl.trim()
        ? normalizePartialDriveUrl(raw.thumbnailUrl, { preferThumbnail: true }) || undefined
        : undefined,
    attachments: Array.isArray(raw.attachments) ? raw.attachments : [],
    remarks: typeof raw.remarks === 'string' ? raw.remarks : '',
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function normalizePulledMasterOption(raw: MasterOptionItem, idx: number): MasterOptionItem {
  const normalizedGroup = normalizeMasterOptionGroup(raw.group) || 'staff_responsibility';
  return {
    id:
      typeof raw.id === 'string' && raw.id.trim()
        ? raw.id.trim()
        : `mopt-${normalizedGroup}-${idx + 1}`,
    group: normalizedGroup,
    label: typeof raw.label === 'string' ? raw.label.trim() : '',
    remarks: typeof raw.remarks === 'string' ? raw.remarks.trim() : '',
    hidden: Boolean(raw.hidden),
    createdAt: raw.createdAt || new Date().toISOString(),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

function reorderById<T extends { id: string }>(items: T[], fromId: string, toId: string): T[] {
  const fromIdx = items.findIndex((item) => item.id === fromId);
  const toIdx = items.findIndex((item) => item.id === toId);
  if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return items;
  const next = [...items];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);
  return next;
}

export default function App() {
  const [db, setDb] = useState<SeibiDatabase | null>(null);
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [isUnlocked, setIsUnlocked] = useState<boolean>(false);
  const [currentUser, setCurrentUser] = useState<AuthSessionUser | null>(null);
  const [previewViewMode, setPreviewViewMode] = useState<AccessMode | null>(null);
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('calendar');
  const [facilitySubTab, setFacilitySubTab] = useState<CategorySubTab>('list');
  const [fixtureSubTab, setFixtureSubTab] = useState<CategorySubTab>('list');
  const [vehicleSubTab, setVehicleSubTab] = useState<CategorySubTab>('list');
  const [vesselSubTab, setVesselSubTab] = useState<CategorySubTab>('list');
  const [otherSubTab, setOtherSubTab] = useState<CategorySubTab>('list');
  const [selectedFacilityId, setSelectedFacilityId] = useState<string>('');
  const [selectedFixtureId, setSelectedFixtureId] = useState<string>('');
  const [selectedOtherId, setSelectedOtherId] = useState<string>('');
  const [selectedVesselId, setSelectedVesselId] = useState<string>('');
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('');
  const [focusAdhocTarget, setFocusAdhocTarget] = useState<{ id: string; nonce: number } | null>(null);
  const [createAdhocNonce, setCreateAdhocNonce] = useState<number>(0);
  const [createAdhocTargetId, setCreateAdhocTargetId] = useState<string | null>(null);
  const [focusInspectionLogTarget, setFocusInspectionLogTarget] = useState<{
    id: string;
    nonce: number;
  } | null>(null);
  const [createInspectionLogNonce, setCreateInspectionLogNonce] = useState<number>(0);
  const [createInspectionLogTargetId, setCreateInspectionLogTargetId] = useState<string | null>(null);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const [editingAsset, setEditingAsset] = useState<MaintenanceAsset | null>(null);
  const [assetModalCategory, setAssetModalCategory] = useState<AssetCategory>('船舶');
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);

  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [isStaffModalOpen, setIsStaffModalOpen] = useState(false);

  const [editingInspection, setEditingInspection] = useState<InspectionItem | null>(null);
  const [inspectionDefaultAssetId, setInspectionDefaultAssetId] = useState('');
  const [isInspectionModalOpen, setIsInspectionModalOpen] = useState(false);
  const [isQuickInspectionLogModalOpen, setIsQuickInspectionLogModalOpen] = useState(false);
  const [editingQuickInspectionLog, setEditingQuickInspectionLog] = useState<InspectionLog | null>(
    null
  );
  const [quickInspectionLogTargetId, setQuickInspectionLogTargetId] = useState<string | null>(null);
  const [quickInspectionLogCategory, setQuickInspectionLogCategory] = useState<
    TargetCategory | undefined
  >(undefined);
  const [isQuickAdhocModalOpen, setIsQuickAdhocModalOpen] = useState(false);
  const [editingQuickAdhoc, setEditingQuickAdhoc] = useState<AdhocMaintenance | null>(null);
  const [quickAdhocTargetId, setQuickAdhocTargetId] = useState<string | null>(null);
  const [quickAdhocCategory, setQuickAdhocCategory] = useState<TargetCategory | undefined>(
    undefined
  );
  const [isSpreadsheetImportOpen, setIsSpreadsheetImportOpen] = useState(false);

  const bottomNavButtonRefs = useRef<Partial<Record<WorkspaceView, HTMLButtonElement | null>>>({});

  useEffect(() => {
    const activeBtn = bottomNavButtonRefs.current[workspaceView];
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [workspaceView]);

  const [syncState, setSyncState] = useState<SyncState>('idle');
  const [toast, setToast] = useState<string | null>(null);
  const [runtimeConfig, setRuntimeConfig] = useState({
    gasWebAppUrl: SECRET_ENV_CONFIG.gasWebAppUrl.trim(),
    spreadsheetUrl: SECRET_ENV_CONFIG.spreadsheetUrl.trim(),
    driveFolderId: extractOptionalDriveFolderId(SECRET_ENV_CONFIG.driveFolderId),
    mediaFolderId: extractOptionalDriveFolderId(SECRET_ENV_CONFIG.mediaFolderId),
  });

  const isOnline = useOnlineStatus();
  const autoSyncTimerRef = useRef<number | null>(null);
  const syncInFlightRef = useRef<boolean>(false);
  const pendingAutoSyncRef = useRef<boolean>(false);
  const hasPulledFromGasRef = useRef<boolean>(false);
  const localMutationCounterRef = useRef<number>(0);
  const driveResolveInFlightRef = useRef<boolean>(false);
  const targetNameRepairSigRef = useRef<string>('');
  const latestDbRef = useRef<SeibiDatabase | null>(null);
  const runtimeConfigRef = useRef(runtimeConfig);

  useEffect(() => {
    latestDbRef.current = db;
  }, [db]);

  useEffect(() => {
    runtimeConfigRef.current = runtimeConfig;
  }, [runtimeConfig]);

  const [gasCodeCopied, setGasCodeCopied] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2800);
  }, []);

  const handleCopyGasCode = useCallback(async () => {
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(GAS_SCRIPT_TEMPLATE);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = GAS_SCRIPT_TEMPLATE;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        ok = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setGasCodeCopied(true);
      showToast('GASコードをクリップボードにコピーしました');
      window.setTimeout(() => setGasCodeCopied(false), 2400);
    } else {
      showToast('GASコードのコピーに失敗しました');
    }
  }, [showToast]);

  // Apply fast boot preferences before IndexedDB finishes
  useEffect(() => {
    const boot = loadBootPrefs();
    if (boot.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    if (boot.textSize === 'sm' || boot.textSize === 'md' || boot.textSize === 'lg') {
      document.documentElement.setAttribute('data-text-size', boot.textSize);
    }
  }, []);

  const mergePulledDatabase = useCallback(
    (
      base: SeibiDatabase,
      pulledData: SeibiDatabase,
      existingSheets: ExistingSheetsMap | undefined,
      effectiveCfg: {
        gasWebAppUrl: string;
        spreadsheetUrl: string;
        driveFolderId: string;
        mediaFolderId: string;
      },
      gasUrl: string,
      spreadsheetUrl: string,
      folderId: string,
      useCurrentTimeForLastSync: boolean
    ): {
      merged: SeibiDatabase;
      syncedTables: ExistingSheetsMap;
      hasLocalSyncedState: boolean;
      targetNameRepair: {
        needsSync: boolean;
        totalRepairedNames: number;
        signature: string;
      };
    } => {
      const sheetSettings = pulledData.settings || ({} as Partial<AppSettings>);
      const hasLocalSyncedState = Boolean(
        base.settings.lastSyncedAt || base.settings.versionTenths > APP_VERSION_TENTHS
      );
      const syncedTables: ExistingSheetsMap = {};
      const resolvePulledList = <T,>(
        tableKey: keyof ExistingSheetsMap,
        pulledList: T[] | undefined,
        localList: T[] | undefined,
        normalize: (item: T, idx: number) => T
      ): T[] => {
        const isProvided = Array.isArray(pulledList);
        const sheetExists = existingSheets ? existingSheets[tableKey] !== false : true;
        if (isProvided && (pulledList.length > 0 || sheetExists)) {
          syncedTables[tableKey] = true;
          return pulledList.map(normalize);
        }
        syncedTables[tableKey] = false;
        if (hasLocalSyncedState) {
          return localList || [];
        }
        return isProvided ? pulledList.map(normalize) : localList || [];
      };

      const mergedVersion = Math.max(
        APP_VERSION_TENTHS,
        Number(sheetSettings.versionTenths || 0),
        Number(base.settings.versionTenths || APP_VERSION_TENTHS)
      );
      const rawAdhoc = resolvePulledList(
        'adhocMaintenances',
        pulledData.adhocMaintenances,
        base.adhocMaintenances,
        normalizePulledAdhocMaintenance
      );
      const rawAdhocDetails = resolvePulledList(
        'adhocMaintenanceDetails',
        pulledData.adhocMaintenanceDetails,
        base.adhocMaintenanceDetails,
        normalizePulledAdhocMaintenanceDetail
      );
      const migratedAdhoc = migrateAdhocBeforePhotosToDetails(rawAdhoc, rawAdhocDetails);

      const rawMerged: SeibiDatabase = {
        ...pulledData,
        assets: resolvePulledList('assets', pulledData.assets, base.assets, normalizePulledAsset),
        staff: resolvePulledList('staff', pulledData.staff, base.staff, normalizePulledStaff),
        inspections: resolvePulledList(
          'inspections',
          pulledData.inspections,
          base.inspections,
          normalizePulledInspection
        ),
        inspectionLogs: resolvePulledList(
          'inspectionLogs',
          pulledData.inspectionLogs,
          base.inspectionLogs,
          normalizePulledInspectionLog
        ),
        inspectionLogDetails: resolvePulledList(
          'inspectionLogDetails',
          pulledData.inspectionLogDetails,
          base.inspectionLogDetails,
          normalizePulledInspectionLogDetail
        ),
        adhocMaintenances: migratedAdhoc.items,
        adhocMaintenanceDetails: migratedAdhoc.details,
        adhocMaintenanceProcesses: resolvePulledList(
          'adhocMaintenanceProcesses',
          pulledData.adhocMaintenanceProcesses,
          base.adhocMaintenanceProcesses,
          normalizePulledAdhocMaintenanceProcess
        ),
        facilities: resolvePulledList(
          'facilities',
          pulledData.facilities,
          base.facilities,
          normalizePulledFacility
        ),
        fixtures: resolvePulledList(
          'fixtures',
          pulledData.fixtures,
          base.fixtures,
          normalizePulledFixture
        ),
        otherItems: resolvePulledList(
          'otherItems',
          pulledData.otherItems,
          base.otherItems,
          normalizePulledOtherItem
        ),
        masterOptions: (() => {
          const resolved = resolvePulledList(
            'masterOptions',
            pulledData.masterOptions,
            base.masterOptions && base.masterOptions.length > 0
              ? base.masterOptions
              : buildDefaultMasterOptions(),
            normalizePulledMasterOption
          ).filter((m) => Boolean(m.label));
          if (resolved.length === 0 && syncedTables.masterOptions === false) {
            return buildDefaultMasterOptions();
          }
          return resolved;
        })(),
        settings: {
          ...base.settings,
          ...sheetSettings,
          sheetNames: resolveSheetNames(sheetSettings.sheetNames || base.settings.sheetNames),
          sheetIds: {
            ...sanitizeSheetIds(base.settings.sheetIds),
            ...sanitizeSheetIds(sheetSettings.sheetIds),
          },
          sheetHeaderOverrides: sanitizeSheetHeaderOverrides(
            sheetSettings.sheetHeaderOverrides || base.settings.sheetHeaderOverrides
          ),
          spreadsheetName:
            typeof sheetSettings.spreadsheetName === 'string' &&
            sheetSettings.spreadsheetName.trim()
              ? sheetSettings.spreadsheetName.trim()
              : base.settings.spreadsheetName,
          versionTenths: mergedVersion,
          gasWebAppUrl: effectiveCfg.gasWebAppUrl || sheetSettings.gasWebAppUrl?.trim() || gasUrl,
          spreadsheetUrl:
            effectiveCfg.spreadsheetUrl ||
            sheetSettings.spreadsheetUrl?.trim() ||
            spreadsheetUrl,
          driveFolderId:
            effectiveCfg.driveFolderId || sheetSettings.driveFolderId?.trim() || folderId,
          lastSyncedAt: useCurrentTimeForLastSync
            ? new Date().toISOString()
            : sheetSettings.lastSyncedAt || new Date().toISOString(),
        },
      };

      const repair = repairTargetNamesInDatabase(rawMerged);
      const merged = repair.db;
      const needsLogSync =
        repair.inspectionLogsChanged && syncedTables.inspectionLogs === true;
      const needsAdhocSync =
        repair.adhocMaintenancesChanged && syncedTables.adhocMaintenances === true;
      if (needsLogSync) {
        syncedTables.inspectionLogs = false;
      }
      if (needsAdhocSync) {
        syncedTables.adhocMaintenances = false;
      }

      return {
        merged,
        syncedTables,
        hasLocalSyncedState,
        targetNameRepair: {
          needsSync: needsLogSync || needsAdhocSync,
          totalRepairedNames: repair.totalRepairedNames,
          signature: repair.signature,
        },
      };
    },
    []
  );

  const scheduleTargetNameBackfillPush = useCallback(
    (
      repairedDb: SeibiDatabase,
      repairInfo: { needsSync: boolean; totalRepairedNames: number; signature: string }
    ) => {
      if (!repairInfo.needsSync || !navigator.onLine) return;
      const gasUrl = repairedDb.settings.gasWebAppUrl.trim();
      if (!gasUrl) return;
      if (repairInfo.signature && targetNameRepairSigRef.current === repairInfo.signature) {
        return;
      }
      targetNameRepairSigRef.current = repairInfo.signature || String(Date.now());
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
      }
      autoSyncTimerRef.current = window.setTimeout(() => {
        if (syncInFlightRef.current) return;
        syncInFlightRef.current = true;
        pushDatabaseToGas(
          gasUrl,
          repairedDb.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL,
          repairedDb.settings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID,
          repairedDb,
          runtimeConfigRef.current.mediaFolderId,
          { forceFull: false }
        )
          .then((res) => {
            if (res.ok && !res.skipped) {
              invalidateServerGasCache().catch(() => {});
              if (repairInfo.totalRepairedNames > 0) {
                showToast(
                  `点検・整備の対象列（${repairInfo.totalRepairedNames}件）を名称へ書き換えました`
                );
              }
            }
          })
          .catch(() => {})
          .finally(() => {
            syncInFlightRef.current = false;
          });
      }, 450);
    },
    [showToast]
  );

  const scheduleBackgroundDriveMediaResolve = useCallback(
    (
      targetDb: SeibiDatabase,
      gasUrl: string,
      spreadsheetUrl: string,
      folderId: string,
      syncedTables: ExistingSheetsMap
    ) => {
      if (driveResolveInFlightRef.current || !gasUrl || !navigator.onLine) return;
      const sig = getUnresolvedDriveMediaSignature(targetDb);
      if (!sig) return;
      try {
        if (sessionStorage.getItem(DRIVE_RESOLVE_ATTEMPTED_SESSION_KEY) === sig) {
          return;
        }
        sessionStorage.setItem(DRIVE_RESOLVE_ATTEMPTED_SESSION_KEY, sig);
      } catch {
        // Ignore sessionStorage restrictions
      }

      driveResolveInFlightRef.current = true;
      window.setTimeout(() => {
        resolveDriveMediaInGas(gasUrl, spreadsheetUrl, folderId, targetDb)
          .then((resolvedRes) => {
            if (!resolvedRes.ok || !resolvedRes.resolvedUrls) return;
            setDb((curr) => {
              const source = curr || targetDb;
              const applied = applyResolvedDriveUrlsToDb(source, resolvedRes.resolvedUrls);
              if (!applied.changed) return curr;
              recordSyncedDatabaseSnapshot(
                applied.next,
                applied.next.settings.spreadsheetUrl,
                syncedTables
              );
              saveDatabase(applied.next).catch(() => {});
              return applied.next;
            });
            if (resolvedRes.rewrittenCount > 0) {
              invalidateServerGasCache().catch(() => {});
            }
          })
          .catch(() => {})
          .finally(() => {
            driveResolveInFlightRef.current = false;
          });
      }, 1500);
    },
    []
  );

  const pullDatabaseFast = useCallback(
    async (
      gasUrl: string,
      spreadsheetUrl: string,
      folderId: string,
      effectiveCfg: {
        gasWebAppUrl: string;
        spreadsheetUrl: string;
        driveFolderId: string;
        mediaFolderId: string;
      },
      options?: { forceRefresh?: boolean }
    ): Promise<{
      ok: boolean;
      exists?: boolean;
      data?: SeibiDatabase;
      existingSheets?: ExistingSheetsMap;
      stale?: boolean;
      fromServerCache?: boolean;
      message: string;
    }> => {
      const usesConfiguredServerGas =
        Boolean(effectiveCfg.gasWebAppUrl) &&
        gasUrl.trim() === effectiveCfg.gasWebAppUrl.trim() &&
        (!effectiveCfg.spreadsheetUrl ||
          spreadsheetUrl.trim() === effectiveCfg.spreadsheetUrl.trim());

      if (usesConfiguredServerGas) {
        const cachedRes = await pullDatabaseFromServerCache({
          refresh: Boolean(options?.forceRefresh),
        });
        if (cachedRes.ok) {
          return {
            ok: true,
            exists: Boolean(cachedRes.exists && cachedRes.data),
            data: (cachedRes.exists && cachedRes.data
              ? (cachedRes.data as SeibiDatabase)
              : undefined),
            existingSheets: cachedRes.existingSheets as ExistingSheetsMap | undefined,
            stale: Boolean(cachedRes.stale),
            fromServerCache: Boolean(cachedRes.fromCache),
            message: 'スプレッドシートから最新データと設定を読み込みました。',
          };
        }
        if (cachedRes.unauthorized) {
          return { ok: false, message: '認証が必要です' };
        }
      }

      const direct = await pullDatabaseFromGas(
        gasUrl,
        spreadsheetUrl,
        folderId,
        latestDbRef.current?.settings.sheetNames,
        {
          sheetIds: latestDbRef.current?.settings.sheetIds,
          sheetHeaderOverrides: latestDbRef.current?.settings.sheetHeaderOverrides,
        }
      );
      return {
        ...direct,
        stale: false,
        fromServerCache: false,
      };
    },
    []
  );

  const scheduleSilentStaleRevalidation = useCallback(
    (
      effectiveCfg: {
        gasWebAppUrl: string;
        spreadsheetUrl: string;
        driveFolderId: string;
        mediaFolderId: string;
      },
      gasUrl: string,
      spreadsheetUrl: string,
      folderId: string
    ) => {
      const mutationSnapshot = localMutationCounterRef.current;
      pullDatabaseFromServerCache({ refresh: true })
        .then((fresh) => {
          if (!fresh.ok || !fresh.exists || !fresh.data) return;
          if (localMutationCounterRef.current !== mutationSnapshot) return;
          const current = latestDbRef.current;
          if (!current) return;
          const { merged, syncedTables, targetNameRepair } = mergePulledDatabase(
            current,
            fresh.data as SeibiDatabase,
            fresh.existingSheets as ExistingSheetsMap | undefined,
            effectiveCfg,
            gasUrl,
            spreadsheetUrl,
            folderId,
            false
          );
          setDb(merged);
          recordSyncedDatabaseSnapshot(merged, merged.settings.spreadsheetUrl, syncedTables);
          saveDatabase(merged).catch(() => {});
          scheduleBackgroundDriveMediaResolve(merged, gasUrl, spreadsheetUrl, folderId, syncedTables);
          scheduleTargetNameBackfillPush(merged, targetNameRepair);
        })
        .catch(() => {});
    },
    [mergePulledDatabase, scheduleBackgroundDriveMediaResolve, scheduleTargetNameBackfillPush]
  );

  // Load runtime secret config, local cache & persistent per-device unlock flag, then sync with Google Spreadsheet
  useEffect(() => {
    let active = true;
    const fetchRuntimeConfig = async () => {
      try {
        const res = await fetch('/api/config/runtime', { cache: 'no-store' });
        if (!res.ok) return null;
        const json = await res.json();
        if (!json || !json.ok) return null;
        return {
          gasWebAppUrl: typeof json.gasWebAppUrl === 'string' ? json.gasWebAppUrl.trim() : '',
          spreadsheetUrl: typeof json.spreadsheetUrl === 'string' ? json.spreadsheetUrl.trim() : '',
          driveFolderId: extractOptionalDriveFolderId(
            typeof json.driveFolderId === 'string' ? json.driveFolderId : ''
          ),
          mediaFolderId: extractOptionalDriveFolderId(
            typeof json.mediaFolderId === 'string' ? json.mediaFolderId : ''
          ),
        };
      } catch {
        return null;
      }
    };

    Promise.all([loadDatabase(), fetchRuntimeConfig(), fetchCurrentSession()]).then(
      async ([loadedRaw, liveCfg, existingSession]) => {
        if (!active) return;

        const isAuthenticatedAtBoot = Boolean(existingSession.ok && existingSession.user);
        if (isAuthenticatedAtBoot && existingSession.user) {
          setCurrentUser(existingSession.user);
          setIsUnlocked(true);
        }
        setAuthChecked(true);

        const effectiveCfg = {
          gasWebAppUrl: liveCfg?.gasWebAppUrl || SECRET_ENV_CONFIG.gasWebAppUrl.trim(),
          spreadsheetUrl: liveCfg?.spreadsheetUrl || SECRET_ENV_CONFIG.spreadsheetUrl.trim(),
          driveFolderId:
            liveCfg?.driveFolderId || extractOptionalDriveFolderId(SECRET_ENV_CONFIG.driveFolderId),
          mediaFolderId:
            liveCfg?.mediaFolderId || extractOptionalDriveFolderId(SECRET_ENV_CONFIG.mediaFolderId),
        };
        setRuntimeConfig(effectiveCfg);
        runtimeConfigRef.current = effectiveCfg;

        const loaded: SeibiDatabase = repairTargetNamesInDatabase({
          ...loadedRaw,
          settings: {
            ...loadedRaw.settings,
            gasWebAppUrl: effectiveCfg.gasWebAppUrl || loadedRaw.settings.gasWebAppUrl,
            spreadsheetUrl:
              effectiveCfg.spreadsheetUrl ||
              loadedRaw.settings.spreadsheetUrl ||
              DEFAULT_SPREADSHEET_URL,
            driveFolderId:
              effectiveCfg.driveFolderId ||
              loadedRaw.settings.driveFolderId ||
              DEFAULT_DRIVE_FOLDER_ID,
          },
        }).db;

        setDb(loaded);

        const gasUrl = loaded.settings.gasWebAppUrl.trim();
        // When not yet logged in, defer data pull until unlock (the server pre-warms the cache while on the login screen)
        if (isAuthenticatedAtBoot && gasUrl && navigator.onLine && !syncInFlightRef.current) {
          syncInFlightRef.current = true;
          setSyncState('syncing');
          let shouldBackfillMissingSheets = false;
          let backfillSnapshot: SeibiDatabase | null = null;
          let pendingTargetNameRepair: {
            db: SeibiDatabase;
            info: { needsSync: boolean; totalRepairedNames: number; signature: string };
          } | null = null;
          try {
            const spreadsheetUrl = loaded.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL;
            const folderId = loaded.settings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
            const pulled = await pullDatabaseFast(
              gasUrl,
              spreadsheetUrl,
              folderId,
              effectiveCfg,
              { forceRefresh: false }
            );
            if (!active) return;
            if (pulled.ok && pulled.exists && pulled.data) {
              const { merged, syncedTables, hasLocalSyncedState, targetNameRepair } =
                mergePulledDatabase(
                  loaded,
                  pulled.data,
                  pulled.existingSheets,
                  effectiveCfg,
                  gasUrl,
                  spreadsheetUrl,
                  folderId,
                  false
                );
              setDb(merged);
              hasPulledFromGasRef.current = true;
              recordSyncedDatabaseSnapshot(merged, merged.settings.spreadsheetUrl, syncedTables);
              saveDatabase(merged).catch(() => {});

              if (
                hasLocalSyncedState &&
                merged.settings.autoSync &&
                ((syncedTables.facilities === false && (merged.facilities?.length || 0) > 0) ||
                  (syncedTables.fixtures === false && (merged.fixtures?.length || 0) > 0) ||
                  (syncedTables.otherItems === false && (merged.otherItems?.length || 0) > 0) ||
                  (syncedTables.masterOptions === false &&
                    (merged.masterOptions?.length || 0) > 0))
              ) {
                shouldBackfillMissingSheets = true;
                backfillSnapshot = merged;
              }

              if (!pulled.stale && targetNameRepair.needsSync) {
                pendingTargetNameRepair = { db: merged, info: targetNameRepair };
              }

              setSyncState('success');

              // Detached background Drive media resolution (never blocks startup UI or sync spinner)
              scheduleBackgroundDriveMediaResolve(
                merged,
                gasUrl,
                spreadsheetUrl,
                folderId,
                syncedTables
              );

              // If served from stale server cache, silently refresh in background
              if (pulled.stale) {
                scheduleSilentStaleRevalidation(effectiveCfg, gasUrl, spreadsheetUrl, folderId);
              }
            } else if (pulled.ok && !pulled.exists) {
              // Initialize empty spreadsheet with current data
              const pushed = await pushDatabaseToGas(
                gasUrl,
                spreadsheetUrl,
                folderId,
                loaded,
                effectiveCfg.mediaFolderId,
                { forceFull: true }
              );
              if (!active) return;
              if (pushed.ok && pushed.updatedDb) {
                hasPulledFromGasRef.current = true;
                setDb(pushed.updatedDb);
                saveDatabase(pushed.updatedDb).catch(() => {});
                invalidateServerGasCache().catch(() => {});
                setSyncState('success');
              } else {
                setSyncState('error');
              }
            } else {
              setSyncState('error');
            }
          } finally {
            syncInFlightRef.current = false;
            if (active && pendingTargetNameRepair) {
              scheduleTargetNameBackfillPush(
                pendingTargetNameRepair.db,
                pendingTargetNameRepair.info
              );
            } else if (active && shouldBackfillMissingSheets && backfillSnapshot) {
              if (autoSyncTimerRef.current) {
                window.clearTimeout(autoSyncTimerRef.current);
              }
              const toPush = backfillSnapshot;
              autoSyncTimerRef.current = window.setTimeout(() => {
                pushDatabaseToGas(
                  toPush.settings.gasWebAppUrl,
                  toPush.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL,
                  toPush.settings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID,
                  toPush,
                  runtimeConfigRef.current.mediaFolderId,
                  { forceFull: false }
                )
                  .then((res) => {
                    if (res.ok && !res.skipped) {
                      invalidateServerGasCache().catch(() => {});
                    }
                  })
                  .catch(() => {});
              }, 800);
            }
          }
        }
      }
    );
    return () => {
      active = false;
    };
  }, [
    mergePulledDatabase,
    pullDatabaseFast,
    scheduleBackgroundDriveMediaResolve,
    scheduleSilentStaleRevalidation,
    scheduleTargetNameBackfillPush,
  ]);

  // Sync theme, meta theme-color, and text size to <html>
  useEffect(() => {
    if (!db) return;
    const isDark = db.settings.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    document.documentElement.setAttribute('data-text-size', db.settings.textSize);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#141517' : '#F4F4F2');
    }
  }, [db?.settings.theme, db?.settings.textSize]);

  const runAutoSyncPush = useCallback(
    async (fallbackSnapshot?: SeibiDatabase, pushOptions?: { keepalive?: boolean }) => {
      if (syncInFlightRef.current) {
        pendingAutoSyncRef.current = true;
        return;
      }
      const snapshot = latestDbRef.current || fallbackSnapshot;
      if (!snapshot || !snapshot.settings.gasWebAppUrl.trim() || !navigator.onLine) return;

      syncInFlightRef.current = true;
      pendingAutoSyncRef.current = false;
      setSyncState('syncing');
      try {
        const res = await pushDatabaseToGas(
          snapshot.settings.gasWebAppUrl,
          snapshot.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL,
          snapshot.settings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID,
          snapshot,
          runtimeConfigRef.current.mediaFolderId,
          { forceFull: false, keepalive: pushOptions?.keepalive }
        );
        if (res.ok && res.updatedDb) {
          if (res.skipped) {
            setSyncState('success');
          } else {
            const syncedAt = res.syncedAt || new Date().toISOString();
            const syncedDb = res.updatedDb;
            setSyncState('success');
            setDb((curr) => {
              if (!curr) return curr;
              const merged = mergeSyncedMediaMetadata(curr, syncedDb, syncedAt);
              saveDatabase(merged).catch(() => {});
              return merged;
            });
            invalidateServerGasCache().catch(() => {});
          }
        } else {
          setSyncState('error');
        }
      } finally {
        syncInFlightRef.current = false;
        if (pendingAutoSyncRef.current) {
          pendingAutoSyncRef.current = false;
          if (autoSyncTimerRef.current) {
            window.clearTimeout(autoSyncTimerRef.current);
          }
          autoSyncTimerRef.current = window.setTimeout(() => {
            autoSyncTimerRef.current = null;
            runAutoSyncPush();
          }, 100);
        }
      }
    },
    []
  );

  // Flush any debounced auto-sync immediately when switching tabs or closing the page
  useEffect(() => {
    const flushPendingSync = () => {
      if (!autoSyncTimerRef.current) return;
      window.clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
      const latest = latestDbRef.current;
      if (latest && latest.settings.autoSync && latest.settings.gasWebAppUrl.trim() && navigator.onLine) {
        void runAutoSyncPush(latest, { keepalive: true });
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingSync();
      }
    };
    window.addEventListener('pagehide', flushPendingSync);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushPendingSync);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [runAutoSyncPush]);

  // Persist changes locally + schedule fast incremental GAS auto-sync
  const commitDatabase = useCallback(
    (updater: (prev: SeibiDatabase) => SeibiDatabase, bumpVersion = false) => {
      localMutationCounterRef.current += 1;
      setDb((prev) => {
        const base = prev || createInitialDatabase();
        let next = updater(base);
        const nowIso = new Date().toISOString();
        next = {
          ...next,
          updatedAt: nowIso,
          settings: {
            ...next.settings,
            versionTenths: bumpVersion
              ? next.settings.versionTenths + 1
              : next.settings.versionTenths,
          },
        };

        saveDatabase(next).catch(() => {});

        // Schedule fast debounced incremental GAS auto-sync when configured and online
        if (next.settings.autoSync && next.settings.gasWebAppUrl.trim() && navigator.onLine) {
          if (autoSyncTimerRef.current) {
            window.clearTimeout(autoSyncTimerRef.current);
          }
          autoSyncTimerRef.current = window.setTimeout(() => {
            autoSyncTimerRef.current = null;
            runAutoSyncPush(next);
          }, 250);
        }

        return next;
      });
    },
    [runAutoSyncPush]
  );

  useEffect(() => {
    if (!isUnlocked || !db?.staff) return;
    syncStaffDirectoryToServer(db.staff.filter((s) => !s.hidden)).catch(() => {});
  }, [isUnlocked, db?.staff]);

  const handleUnlock = useCallback((user: AuthSessionUser) => {
    setCurrentUser(user);
    setPreviewViewMode(null);
    setIsUnlocked(true);
    const staffList = latestDbRef.current?.staff;
    if (staffList && staffList.length > 0) {
      syncStaffDirectoryToServer(staffList.filter((s) => !s.hidden)).catch(() => {});
    }
  }, []);

  const handleLogout = useCallback(async () => {
    await logoutSession();
    setIsSettingsOpen(false);
    setCurrentUser(null);
    setPreviewViewMode(null);
    setIsUnlocked(false);
  }, []);

  const handlePersistStaffTablePrefs = useCallback(
    (staffId: string, serializedPrefs: string) => {
      if (!staffId) return;
      const normalized = serializedPrefs.trim() || undefined;
      const existing = (latestDbRef.current?.staff || []).find((s) => s.id === staffId);
      if (!existing || (existing.tablePrefs || undefined) === normalized) return;
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          staff: (prev.staff || []).map((s) =>
            s.id === staffId ? { ...s, tablePrefs: normalized, updatedAt: nowIso } : s
          ),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleUpdateSettings = useCallback(
    (partial: Partial<AppSettings>) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          settings: {
            ...prev.settings,
            ...partial,
          },
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleManualPushSync = useCallback(async () => {
    const current = latestDbRef.current || db;
    if (!current) return;
    if (!current.settings.gasWebAppUrl.trim()) {
      showToast('GASウェブアプリURLがシークレットに設定されていません');
      return;
    }
    if (!isOnline) {
      showToast('オフラインのため同期できません');
      return;
    }
    if (syncInFlightRef.current) return;
    if (autoSyncTimerRef.current) {
      window.clearTimeout(autoSyncTimerRef.current);
      autoSyncTimerRef.current = null;
    }
    syncInFlightRef.current = true;
    setSyncState('syncing');
    try {
      const repaired = repairTargetNamesInDatabase(current);
      const targetSheetUrl = repaired.db.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL;
      const shouldForceFull = !hasPendingIncrementalChanges(repaired.db, targetSheetUrl);
      const res = await pushDatabaseToGas(
        repaired.db.settings.gasWebAppUrl,
        targetSheetUrl,
        repaired.db.settings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID,
        repaired.db,
        runtimeConfigRef.current.mediaFolderId,
        { forceFull: shouldForceFull }
      );
      if (res.ok && res.updatedDb) {
        const syncedAt = res.syncedAt || new Date().toISOString();
        const syncedDb = res.updatedDb;
        setSyncState('success');
        setDb((curr) => {
          const merged = curr
            ? repairTargetNamesInDatabase(mergeSyncedMediaMetadata(curr, syncedDb, syncedAt)).db
            : syncedDb;
          saveDatabase(merged).catch(() => {});
          return merged;
        });
        invalidateServerGasCache().catch(() => {});
        showToast(
          repaired.totalRepairedNames > 0
            ? `スプレッドシートへ同期しました（対象名 ${repaired.totalRepairedNames}件を書き換え）`
            : 'スプレッドシートへ同期しました'
        );
      } else {
        setSyncState('error');
        showToast(res.message);
      }
    } finally {
      syncInFlightRef.current = false;
    }
  }, [db, isOnline, showToast]);

  const executePullFromSpreadsheet = useCallback(
    async (options: {
      silent: boolean;
      forceRefresh: boolean;
    }): Promise<{
      ok: boolean;
      message: string;
    }> => {
      const current = latestDbRef.current || db;
      if (!current) {
        return { ok: false, message: 'データベースの読み込み中です' };
      }
      const gasUrl = current.settings.gasWebAppUrl.trim();
      if (!gasUrl) {
        const msg = 'GASウェブアプリURLがシークレットに設定されていません';
        if (!options.silent) showToast(msg);
        return { ok: false, message: msg };
      }
      if (!isOnline) {
        const msg = 'オフラインのため取り込みできません';
        if (!options.silent) showToast(msg);
        return { ok: false, message: msg };
      }
      if (syncInFlightRef.current) {
        return { ok: false, message: '他の同期処理を実行中です。少しお待ちください。' };
      }
      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }

      syncInFlightRef.current = true;
      setSyncState('syncing');
      let pendingTargetNameRepair: {
        db: SeibiDatabase;
        info: { needsSync: boolean; totalRepairedNames: number; signature: string };
      } | null = null;
      try {
        const effectiveCfg = runtimeConfigRef.current;
        const spreadsheetUrl =
          effectiveCfg.spreadsheetUrl || current.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL;
        const folderId =
          effectiveCfg.driveFolderId || current.settings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
        const pulled = await pullDatabaseFast(gasUrl, spreadsheetUrl, folderId, effectiveCfg, {
          forceRefresh: options.forceRefresh,
        });

        if (!pulled.ok) {
          setSyncState('error');
          if (!options.silent) showToast(pulled.message);
          return { ok: false, message: pulled.message };
        }

        if (!pulled.exists || !pulled.data) {
          setSyncState('idle');
          const msg = pulled.message || 'スプレッドシートにデータが見つかりませんでした';
          if (!options.silent) showToast(msg);
          return { ok: false, message: msg };
        }

        const { merged, syncedTables, targetNameRepair } = mergePulledDatabase(
          current,
          pulled.data,
          pulled.existingSheets,
          effectiveCfg,
          gasUrl,
          spreadsheetUrl,
          folderId,
          !options.silent
        );

        setDb(merged);
        hasPulledFromGasRef.current = true;
        recordSyncedDatabaseSnapshot(merged, merged.settings.spreadsheetUrl, syncedTables);
        saveDatabase(merged).catch(() => {});
        setSyncState('success');

        if (!pulled.stale && targetNameRepair.needsSync) {
          pendingTargetNameRepair = { db: merged, info: targetNameRepair };
        }

        // Run slow Drive media resolution asynchronously so pull completes immediately
        scheduleBackgroundDriveMediaResolve(merged, gasUrl, spreadsheetUrl, folderId, syncedTables);

        if (pulled.stale) {
          scheduleSilentStaleRevalidation(effectiveCfg, gasUrl, spreadsheetUrl, folderId);
        }

        const finalMsg = 'スプレッドシートの情報を取り込みました';
        if (!options.silent) showToast(finalMsg);
        return { ok: true, message: finalMsg };
      } catch {
        setSyncState('error');
        const msg = 'シートの取り込みに失敗しました';
        if (!options.silent) showToast(msg);
        return { ok: false, message: msg };
      } finally {
        syncInFlightRef.current = false;
        if (pendingTargetNameRepair) {
          scheduleTargetNameBackfillPush(
            pendingTargetNameRepair.db,
            pendingTargetNameRepair.info
          );
        }
      }
    },
    [
      db,
      isOnline,
      mergePulledDatabase,
      pullDatabaseFast,
      scheduleBackgroundDriveMediaResolve,
      scheduleSilentStaleRevalidation,
      scheduleTargetNameBackfillPush,
      showToast,
    ]
  );

  const handlePullFromSpreadsheet = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    return executePullFromSpreadsheet({ silent: false, forceRefresh: true });
  }, [executePullFromSpreadsheet]);

  // Pull spreadsheet data right after login (uses warm server cache for near-instant hydration)
  useEffect(() => {
    if (!isUnlocked || !isOnline || hasPulledFromGasRef.current || syncInFlightRef.current) return;
    const current = latestDbRef.current;
    if (!current || !current.settings.gasWebAppUrl.trim()) return;
    executePullFromSpreadsheet({ silent: true, forceRefresh: false }).catch(() => {});
  }, [isUnlocked, isOnline, executePullFromSpreadsheet]);

  const handleResolveDriveMedia = useCallback(async (): Promise<{
    ok: boolean;
    message: string;
  }> => {
    const current = latestDbRef.current || db;
    if (!current) {
      return { ok: false, message: 'データベースの読み込み中です' };
    }
    const gasUrl = current.settings.gasWebAppUrl.trim();
    if (!gasUrl) {
      const msg = 'GASウェブアプリURLがシークレットに設定されていません';
      showToast(msg);
      return { ok: false, message: msg };
    }
    if (!isOnline) {
      const msg = 'オフラインのためドライブ照合を実行できません';
      showToast(msg);
      return { ok: false, message: msg };
    }
    if (syncInFlightRef.current) {
      return { ok: false, message: '他の同期処理を実行中です。少しお待ちください。' };
    }
    syncInFlightRef.current = true;
    setSyncState('syncing');
    try {
      const effectiveCfg = runtimeConfigRef.current;
      const spreadsheetUrl =
        effectiveCfg.spreadsheetUrl || current.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL;
      const folderId =
        effectiveCfg.driveFolderId || current.settings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
      const res = await resolveDriveMediaInGas(gasUrl, spreadsheetUrl, folderId, current);
      if (!res.ok) {
        setSyncState('error');
        showToast(res.message);
        return { ok: false, message: res.message };
      }
      if (res.resolvedUrls) {
        setDb((prev) => {
          if (!prev) return prev;
          const applied = applyResolvedDriveUrlsToDb(prev, res.resolvedUrls);
          if (!applied.changed) return prev;
          recordSyncedDatabaseSnapshot(applied.next, applied.next.settings.spreadsheetUrl);
          saveDatabase(applied.next).catch(() => {});
          return applied.next;
        });
      }
      setSyncState('success');
      showToast(res.message);
      return { ok: true, message: res.message };
    } finally {
      syncInFlightRef.current = false;
    }
  }, [db, isOnline, showToast]);

  const handleRenameSheetTabs = useCallback(
    async (nextNames: SheetNamesConfig): Promise<{ ok: boolean; message: string }> => {
      const current = latestDbRef.current || db;
      if (!current) {
        return { ok: false, message: 'データベースの読み込み中です' };
      }
      const prevSheetNames = resolveSheetNames(current.settings.sheetNames);
      const resolvedNext = resolveSheetNames(nextNames);
      const nowIso = new Date().toISOString();

      const updatedSettings: AppSettings = {
        ...current.settings,
        sheetNames: resolvedNext,
      };
      const updatedDb: SeibiDatabase = {
        ...current,
        updatedAt: nowIso,
        settings: updatedSettings,
      };

      setDb(updatedDb);
      latestDbRef.current = updatedDb;
      saveDatabase(updatedDb).catch(() => {});

      const gasUrl = current.settings.gasWebAppUrl.trim();
      if (!gasUrl || !isOnline) {
        const msg = 'タブ名設定をローカルに保存しました。オンライン時にスプレッドシートへ反映されます。';
        showToast('タブ名設定を保存しました');
        return { ok: true, message: msg };
      }

      if (syncInFlightRef.current) {
        return {
          ok: true,
          message: 'タブ名設定を保存しました。実行中の同期が完了してから反映してください。',
        };
      }

      if (autoSyncTimerRef.current) {
        window.clearTimeout(autoSyncTimerRef.current);
        autoSyncTimerRef.current = null;
      }

      syncInFlightRef.current = true;
      setSyncState('syncing');
      try {
        const effectiveCfg = runtimeConfigRef.current;
        const spreadsheetUrl =
          effectiveCfg.spreadsheetUrl || current.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL;
        const folderId =
          effectiveCfg.driveFolderId || current.settings.driveFolderId || DEFAULT_DRIVE_FOLDER_ID;
        const res = await renameSheetsInGas(
          gasUrl,
          spreadsheetUrl,
          folderId,
          prevSheetNames,
          resolvedNext,
          updatedSettings
        );
        if (res.ok) {
          const learnedSheetIds = sanitizeSheetIds(res.sheetIds);
          const learnedSheetNames = res.sheetNames ? resolveSheetNames(res.sheetNames) : resolvedNext;
          const learnedSpreadsheetName = res.spreadsheetName || updatedSettings.spreadsheetName;
          setDb((curr) => {
            if (!curr) return curr;
            const nextDb: SeibiDatabase = {
              ...curr,
              settings: {
                ...curr.settings,
                sheetNames: learnedSheetNames,
                sheetIds: {
                  ...sanitizeSheetIds(curr.settings.sheetIds),
                  ...learnedSheetIds,
                },
                spreadsheetName: learnedSpreadsheetName,
              },
            };
            latestDbRef.current = nextDb;
            saveDatabase(nextDb).catch(() => {});
            return nextDb;
          });
          setSyncState('success');
          showToast(res.message);
          return { ok: true, message: res.message };
        }
        setSyncState('error');
        showToast(res.message);
        return { ok: false, message: res.message };
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [db, isOnline, showToast]
  );

  const handleReorderAssets = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          assets: reorderById(prev.assets || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderStaff = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          staff: reorderById(prev.staff || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderInspections = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          inspections: reorderById(prev.inspections || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderInspectionLogs = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          inspectionLogs: reorderById(prev.inspectionLogs || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderInspectionLogDetails = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          inspectionLogDetails: reorderById(prev.inspectionLogDetails || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderAdhocMaintenances = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          adhocMaintenances: reorderById(prev.adhocMaintenances || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderAdhocMaintenanceDetails = useCallback(
    (parentId: string, fromId: string, toId: string) => {
      if (fromId === toId) return;
      const nowIso = new Date().toISOString();
      const parentKey = parentId.trim().toLowerCase();
      commitDatabase(
        (prev) => {
          const all = prev.adhocMaintenanceDetails || [];
          const siblings = all
            .filter((d) => (d.adhocMaintenanceId || '').trim().toLowerCase() === parentKey)
            .sort((a, b) => a.displayOrder - b.displayOrder || a.createdAt.localeCompare(b.createdAt));
          const reordered = reorderById(siblings, fromId, toId);
          const orderMap = new Map<string, number>();
          reordered.forEach((d, idx) => {
            orderMap.set(d.id, idx + 1);
          });
          const others = all.filter(
            (d) => (d.adhocMaintenanceId || '').trim().toLowerCase() !== parentKey
          );
          const updatedSiblings = reordered.map((d) => {
            const nextOrder = orderMap.get(d.id) ?? d.displayOrder;
            return nextOrder !== d.displayOrder
              ? { ...d, displayOrder: nextOrder, updatedAt: nowIso }
              : d;
          });
          return {
            ...prev,
            adhocMaintenanceDetails: [...others, ...updatedSiblings],
          };
        },
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderFacilities = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          facilities: reorderById(prev.facilities || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderFixtures = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          fixtures: reorderById(prev.fixtures || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleReorderOtherItems = useCallback(
    (fromId: string, toId: string) => {
      if (fromId === toId) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          otherItems: reorderById(prev.otherItems || [], fromId, toId),
        }),
        false
      );
    },
    [commitDatabase]
  );

  const handleSaveAsset = useCallback(
    (saved: MaintenanceAsset, isNew: boolean) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          assets: isNew
            ? [...(prev.assets || []), saved]
            : (prev.assets || []).map((a) => (a.id === saved.id ? saved : a)),
        }),
        true
      );
      if (isNew) {
        if (saved.category === '船舶') {
          setSelectedVesselId(saved.id);
        } else {
          setSelectedVehicleId(saved.id);
        }
      }
      setIsAssetModalOpen(false);
      setEditingAsset(null);
      showToast(isNew ? `${saved.category}を登録しました` : `${saved.category}情報を更新しました`);
    },
    [commitDatabase, showToast]
  );

  const handleDeleteAsset = useCallback(
    (assetId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          assets: (prev.assets || []).map((a) =>
            a.id === assetId ? { ...a, hidden: true, updatedAt: nowIso } : a
          ),
        }),
        true
      );
      setSelectedVesselId((prev) => (prev === assetId ? 'ALL' : prev));
      setSelectedVehicleId((prev) => (prev === assetId ? 'ALL' : prev));
      setIsAssetModalOpen(false);
      setEditingAsset(null);
      showToast('対象を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSetAssetThumbnail = useCallback(
    (assetId: string, item: AttachmentItem) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          assets: (prev.assets || []).map((a) => {
            if (a.id !== assetId) return a;
            return {
              ...a,
              thumbnailMediaId: item.staticUrl ? undefined : item.id,
              thumbnailUrl: item.staticUrl || item.driveUrl,
              updatedAt: nowIso,
            };
          }),
        }),
        true
      );
      showToast('サムネイルを更新しました');
    },
    [commitDatabase, showToast]
  );

  const handleQuickAddAssetFiles = useCallback(
    async (assetId: string, files: File[]) => {
      if (files.length === 0) return;
      const nowIso = new Date().toISOString();
      const added: AttachmentItem[] = [];

      for (const file of files) {
        const id = `asset-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const mime = file.type || 'application/octet-stream';
        const fileKind: AttachmentItem['kind'] =
          mime.startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp|avif)$/i.test(file.name)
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
          createdAt: nowIso,
        });

        added.push({
          id,
          name: file.name,
          description: '',
          mimeType: mime,
          size: file.size,
          kind: fileKind,
          createdAt: nowIso,
          synced: false,
        });
      }

      const firstImage = added.find((a) => a.kind === 'image') || null;
      commitDatabase(
        (prev) => ({
          ...prev,
          assets: (prev.assets || []).map((a) => {
            if (a.id !== assetId) return a;
            const shouldSetThumb = Boolean(firstImage) && !a.thumbnailMediaId && !a.thumbnailUrl;
            return {
              ...a,
              attachments: [...(a.attachments || []), ...added],
              thumbnailMediaId: shouldSetThumb && firstImage ? firstImage.id : a.thumbnailMediaId,
              thumbnailUrl: shouldSetThumb && firstImage ? undefined : a.thumbnailUrl,
              updatedAt: nowIso,
            };
          }),
        }),
        true
      );
      showToast(`${added.length}件のファイルを追加しました`);
    },
    [commitDatabase, showToast]
  );

  const handleSaveEditedAssetImage = useCallback(
    async (assetId: string, oldItem: AttachmentItem, blob: Blob, nextFileName: string) => {
      const nowIso = new Date().toISOString();
      const newId = `asset-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const mimeType = blob.type || 'image/jpeg';

      await saveMediaBlob({
        id: newId,
        name: nextFileName,
        mimeType,
        size: blob.size,
        blob,
        createdAt: nowIso,
      });

      commitDatabase(
        (prev) => ({
          ...prev,
          assets: (prev.assets || []).map((a) => {
            if (a.id !== assetId) return a;
            const wasThumb = Boolean(
              (oldItem.staticUrl && a.thumbnailUrl === oldItem.staticUrl && !a.thumbnailMediaId) ||
                (a.thumbnailMediaId && a.thumbnailMediaId === oldItem.id) ||
                (oldItem.driveUrl && a.thumbnailUrl === oldItem.driveUrl)
            );
            const nextAttachments = (a.attachments || []).map((att) =>
              att.id === oldItem.id
                ? {
                    ...att,
                    id: newId,
                    name: nextFileName,
                    mimeType,
                    size: blob.size,
                    staticUrl: undefined,
                    driveFileId: undefined,
                    driveUrl: undefined,
                    synced: false,
                    createdAt: nowIso,
                  }
                : att
            );
            return {
              ...a,
              attachments: nextAttachments,
              thumbnailMediaId: wasThumb ? newId : a.thumbnailMediaId,
              thumbnailUrl: wasThumb ? undefined : a.thumbnailUrl,
              updatedAt: nowIso,
            };
          }),
        }),
        true
      );

      if (!oldItem.staticUrl) {
        deleteMediaBlob(oldItem.id).catch(() => {});
      }
      showToast('編集した写真を保存しました');
    },
    [commitDatabase, showToast]
  );

  const handleSetCatalogThumbnail = useCallback(
    (kind: 'facilities' | 'fixtures' | 'other', targetId: string, item: AttachmentItem) => {
      const nowIso = new Date().toISOString();
      const applyThumb = <
        T extends { id: string; thumbnailMediaId?: string; thumbnailUrl?: string; updatedAt: string },
      >(
        list: T[]
      ): T[] =>
        list.map((entry) => {
          if (entry.id !== targetId) return entry;
          if (item.staticUrl) {
            return {
              ...entry,
              thumbnailMediaId: undefined,
              thumbnailUrl: item.staticUrl,
              updatedAt: nowIso,
            };
          }
          return {
            ...entry,
            thumbnailMediaId: item.id,
            thumbnailUrl: item.driveUrl || undefined,
            updatedAt: nowIso,
          };
        });

      commitDatabase(
        (prev) =>
          kind === 'facilities'
            ? { ...prev, facilities: applyThumb(prev.facilities || []) }
            : kind === 'fixtures'
              ? { ...prev, fixtures: applyThumb(prev.fixtures || []) }
              : { ...prev, otherItems: applyThumb(prev.otherItems || []) },
        true
      );
      showToast('サムネイルを更新しました');
    },
    [commitDatabase, showToast]
  );

  const handleQuickAddCatalogFiles = useCallback(
    async (kind: 'facilities' | 'fixtures' | 'other', targetId: string, files: File[]) => {
      if (files.length === 0) return;
      const nowIso = new Date().toISOString();
      const added: AttachmentItem[] = [];
      const prefix = kind === 'facilities' ? 'fac' : kind === 'fixtures' ? 'fix' : 'oth';

      for (const file of files) {
        const id = `${prefix}-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const mime = file.type || 'application/octet-stream';
        const fileKind: AttachmentItem['kind'] =
          mime.startsWith('image/') || /\.(jpe?g|png|gif|webp|bmp|avif)$/i.test(file.name)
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
          createdAt: nowIso,
        });

        added.push({
          id,
          name: file.name,
          description: '',
          mimeType: mime,
          size: file.size,
          kind: fileKind,
          createdAt: nowIso,
          synced: false,
        });
      }

      const firstImage = added.find((a) => a.kind === 'image') || null;
      const applyAdd = <
        T extends {
          id: string;
          attachments?: AttachmentItem[];
          thumbnailMediaId?: string;
          thumbnailUrl?: string;
          updatedAt: string;
        },
      >(
        list: T[]
      ): T[] =>
        list.map((entry) => {
          if (entry.id !== targetId) return entry;
          const shouldSetThumb = Boolean(firstImage) && !entry.thumbnailMediaId && !entry.thumbnailUrl;
          return {
            ...entry,
            attachments: [...(entry.attachments || []), ...added],
            thumbnailMediaId: shouldSetThumb && firstImage ? firstImage.id : entry.thumbnailMediaId,
            thumbnailUrl: shouldSetThumb && firstImage ? undefined : entry.thumbnailUrl,
            updatedAt: nowIso,
          };
        });

      commitDatabase(
        (prev) =>
          kind === 'facilities'
            ? { ...prev, facilities: applyAdd(prev.facilities || []) }
            : kind === 'fixtures'
              ? { ...prev, fixtures: applyAdd(prev.fixtures || []) }
              : { ...prev, otherItems: applyAdd(prev.otherItems || []) },
        true
      );
      showToast(`${added.length}件のファイルを追加しました`);
    },
    [commitDatabase, showToast]
  );

  const handleSaveEditedCatalogImage = useCallback(
    async (
      kind: 'facilities' | 'fixtures' | 'other',
      targetId: string,
      oldItem: AttachmentItem,
      blob: Blob,
      nextFileName: string
    ) => {
      const nowIso = new Date().toISOString();
      const prefix = kind === 'facilities' ? 'fac' : kind === 'fixtures' ? 'fix' : 'oth';
      const newId = `${prefix}-att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const mimeType = blob.type || 'image/jpeg';

      await saveMediaBlob({
        id: newId,
        name: nextFileName,
        mimeType,
        size: blob.size,
        blob,
        createdAt: nowIso,
      });

      const applyEdited = <
        T extends {
          id: string;
          attachments?: AttachmentItem[];
          thumbnailMediaId?: string;
          thumbnailUrl?: string;
          updatedAt: string;
        },
      >(
        list: T[]
      ): T[] =>
        list.map((entry) => {
          if (entry.id !== targetId) return entry;
          const wasThumb = Boolean(
            (oldItem.staticUrl &&
              entry.thumbnailUrl === oldItem.staticUrl &&
              !entry.thumbnailMediaId) ||
              (entry.thumbnailMediaId && entry.thumbnailMediaId === oldItem.id) ||
              (oldItem.driveUrl && entry.thumbnailUrl === oldItem.driveUrl)
          );
          const nextAttachments = (entry.attachments || []).map((att) =>
            att.id === oldItem.id
              ? {
                  ...att,
                  id: newId,
                  name: nextFileName,
                  mimeType,
                  size: blob.size,
                  staticUrl: undefined,
                  driveFileId: undefined,
                  driveUrl: undefined,
                  synced: false,
                  createdAt: nowIso,
                }
              : att
          );
          return {
            ...entry,
            attachments: nextAttachments,
            thumbnailMediaId: wasThumb ? newId : entry.thumbnailMediaId,
            thumbnailUrl: wasThumb ? undefined : entry.thumbnailUrl,
            updatedAt: nowIso,
          };
        });

      commitDatabase(
        (prev) =>
          kind === 'facilities'
            ? { ...prev, facilities: applyEdited(prev.facilities || []) }
            : kind === 'fixtures'
              ? { ...prev, fixtures: applyEdited(prev.fixtures || []) }
              : { ...prev, otherItems: applyEdited(prev.otherItems || []) },
        true
      );

      if (!oldItem.staticUrl) {
        deleteMediaBlob(oldItem.id).catch(() => {});
      }
      showToast('編集した写真を保存しました');
    },
    [commitDatabase, showToast]
  );



  const actualIsDeveloper = isDeveloperUser(currentUser);
  const actualIsAdmin = isAdminUser(currentUser);
  const availableViewModes = useMemo<AccessMode[]>(() => {
    if (actualIsDeveloper) return ['developer', 'admin', 'user'];
    if (actualIsAdmin) return ['admin', 'user'];
    return [];
  }, [actualIsDeveloper, actualIsAdmin]);
  const activeViewMode: AccessMode =
    previewViewMode && availableViewModes.includes(previewViewMode)
      ? previewViewMode
      : currentUser?.accessMode || 'user';
  const isPreviewingViewMode = Boolean(
    currentUser && availableViewModes.length > 1 && activeViewMode !== currentUser.accessMode
  );
  const effectiveUser = useMemo<AuthSessionUser | null>(() => {
    if (!currentUser) return null;
    if (!isPreviewingViewMode) return currentUser;
    return { ...currentUser, accessMode: activeViewMode };
  }, [currentUser, isPreviewingViewMode, activeViewMode]);
  const isDeveloper = isDeveloperUser(effectiveUser);
  const isAdminOrDeveloper = isAdminOrDeveloperUser(effectiveUser);

  const isOwnStaffMember = useCallback(
    (member: StaffMember): boolean => {
      if (!effectiveUser) return false;
      if (effectiveUser.staffId && member.id === effectiveUser.staffId) return true;
      const userEmpNo = effectiveUser.employeeNumber?.trim();
      const memberEmpNo = member.employeeNumber?.trim();
      if (userEmpNo && memberEmpNo && userEmpNo === memberEmpNo) return true;
      return false;
    },
    [effectiveUser]
  );

  const canEditStaffMember = useCallback(
    (member: StaffMember): boolean => {
      if (isAdminOrDeveloper) return true;
      return isOwnStaffMember(member);
    },
    [isAdminOrDeveloper, isOwnStaffMember]
  );

  useEffect(() => {
    if (workspaceView === 'masterOptions' && !isDeveloper) {
      setWorkspaceView('calendar');
    }
  }, [workspaceView, isDeveloper]);

  const handleSaveStaff = useCallback(
    (saved: StaffMember, isNew: boolean) => {
      if (isNew && !isAdminOrDeveloper) return;
      if (!isNew && !canEditStaffMember(saved)) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          staff: isNew
            ? [...(prev.staff || []), saved]
            : (prev.staff || []).map((s) => {
                if (s.id !== saved.id) return s;
                if (!isAdminOrDeveloper) {
                  return {
                    ...saved,
                    authority: s.authority,
                    hidden: s.hidden,
                  };
                }
                return saved;
              }),
        }),
        true
      );
      setIsStaffModalOpen(false);
      setEditingStaff(null);
      showToast(isNew ? 'スタッフを登録しました' : 'スタッフ情報を更新しました');
    },
    [commitDatabase, showToast, isAdminOrDeveloper, canEditStaffMember]
  );

  const handleDeleteStaff = useCallback(
    (staffId: string) => {
      if (!isAdminOrDeveloper) return;
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          staff: (prev.staff || []).map((s) =>
            s.id === staffId ? { ...s, hidden: true, updatedAt: nowIso } : s
          ),
        }),
        true
      );
      setIsStaffModalOpen(false);
      setEditingStaff(null);
      showToast('スタッフを非表示にしました（削除）');
    },
    [commitDatabase, showToast, isAdminOrDeveloper]
  );

  const handleSaveInspection = useCallback(
    (saved: InspectionItem, isNew: boolean) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          inspections: isNew
            ? [...(prev.inspections || []), saved]
            : (prev.inspections || []).map((it) => (it.id === saved.id ? saved : it)),
        }),
        true
      );
      setIsInspectionModalOpen(false);
      setEditingInspection(null);
      showToast(isNew ? '点検項目を登録しました' : '点検項目を更新しました');
    },
    [commitDatabase, showToast]
  );

  const handleDeleteInspection = useCallback(
    (itemId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          inspections: (prev.inspections || []).map((it) =>
            it.id === itemId ? { ...it, hidden: true, updatedAt: nowIso } : it
          ),
        }),
        true
      );
      setIsInspectionModalOpen(false);
      setEditingInspection(null);
      showToast('点検項目を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveInspectionLog = useCallback(
    (saved: InspectionLog, isNew: boolean) => {
      commitDatabase(
        (prev) => {
          const currentLogs = prev.inspectionLogs || [];
          if (!isNew) {
            return {
              ...prev,
              inspectionLogs: currentLogs.map((l) => (l.id === saved.id ? saved : l)),
            };
          }
          const existingIds = new Set(currentLogs.map((l) => (l.id || '').trim().toLowerCase()));
          let finalSaved = saved;
          if (existingIds.has((saved.id || '').trim().toLowerCase())) {
            let suffix = 2;
            while (existingIds.has(`${saved.id}-${suffix}`.toLowerCase())) {
              suffix += 1;
            }
            finalSaved = { ...saved, id: `${saved.id}-${suffix}` };
          }
          return {
            ...prev,
            inspectionLogs: [finalSaved, ...currentLogs],
          };
        },
        true
      );
      const currentDb = latestDbRef.current;
      if (
        currentDb &&
        (workspaceView === 'facilities' ||
          workspaceView === 'fixtures' ||
          workspaceView === 'vehicles' ||
          workspaceView === 'vessels' ||
          workspaceView === 'other')
      ) {
        const targets = buildAllTargets({
          assets: currentDb.assets || [],
          facilities: currentDb.facilities || [],
          fixtures: currentDb.fixtures || [],
          otherItems: currentDb.otherItems || [],
        });
        const matched = findTargetByIdOrName(
          targets,
          buildTargetLookup(targets),
          saved.assetId,
          saved.assetName
        );
        const targetSection = matched ? CATEGORY_TO_SECTION[matched.category] : 'other';
        if (targetSection !== workspaceView) {
          setFocusInspectionLogTarget({ id: saved.id, nonce: Date.now() });
          setWorkspaceView(targetSection);
          if (targetSection === 'facilities') setFacilitySubTab('inspection');
          else if (targetSection === 'fixtures') setFixtureSubTab('inspection');
          else if (targetSection === 'vehicles') setVehicleSubTab('inspection');
          else if (targetSection === 'vessels') setVesselSubTab('inspection');
          else setOtherSubTab('inspection');
        }
      }
      showToast(isNew ? '点検を登録しました' : '点検を更新しました');
    },
    [commitDatabase, showToast, workspaceView]
  );

  const handleDeleteInspectionLog = useCallback(
    (logId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          inspectionLogs: (prev.inspectionLogs || []).map((l) =>
            l.id === logId ? { ...l, hidden: true, updatedAt: nowIso } : l
          ),
        }),
        true
      );
      showToast('点検を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveInspectionLogDetail = useCallback(
    (saved: InspectionLogDetail, isNew: boolean) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          inspectionLogDetails: isNew
            ? [...(prev.inspectionLogDetails || []), saved]
            : (prev.inspectionLogDetails || []).map((d) => (d.id === saved.id ? saved : d)),
        }),
        true
      );
      showToast(isNew ? '点検詳細を追加しました' : '点検詳細を更新しました');
    },
    [commitDatabase, showToast]
  );

  const handleBulkAddInspectionLogDetails = useCallback(
    (newDetails: InspectionLogDetail[]) => {
      if (newDetails.length === 0) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          inspectionLogDetails: [...(prev.inspectionLogDetails || []), ...newDetails],
        }),
        true
      );
      showToast(`${newDetails.length}件の点検詳細を追加しました`);
    },
    [commitDatabase, showToast]
  );

  const handleDeleteInspectionLogDetail = useCallback(
    (detailId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          inspectionLogDetails: (prev.inspectionLogDetails || []).map((d) =>
            d.id === detailId ? { ...d, hidden: true, updatedAt: nowIso } : d
          ),
        }),
        true
      );
      showToast('点検詳細を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveAdhocMaintenance = useCallback(
    (saved: AdhocMaintenance, isNew: boolean) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          adhocMaintenances: isNew
            ? [saved, ...(prev.adhocMaintenances || [])]
            : (prev.adhocMaintenances || []).map((a) => (a.id === saved.id ? saved : a)),
        }),
        true
      );
      const currentDb = latestDbRef.current;
      if (
        currentDb &&
        (workspaceView === 'facilities' ||
          workspaceView === 'fixtures' ||
          workspaceView === 'vehicles' ||
          workspaceView === 'vessels' ||
          workspaceView === 'other')
      ) {
        const targets = buildAllTargets({
          assets: currentDb.assets || [],
          facilities: currentDb.facilities || [],
          fixtures: currentDb.fixtures || [],
          otherItems: currentDb.otherItems || [],
        });
        const matched = findTargetByIdOrName(
          targets,
          buildTargetLookup(targets),
          saved.assetId,
          saved.assetName
        );
        const targetSection = matched ? CATEGORY_TO_SECTION[matched.category] : 'other';
        if (targetSection !== workspaceView) {
          setFocusAdhocTarget({ id: saved.id, nonce: Date.now() });
          setWorkspaceView(targetSection);
          if (targetSection === 'facilities') setFacilitySubTab('adhoc');
          else if (targetSection === 'fixtures') setFixtureSubTab('adhoc');
          else if (targetSection === 'vehicles') setVehicleSubTab('adhoc');
          else if (targetSection === 'vessels') setVesselSubTab('adhoc');
          else setOtherSubTab('adhoc');
        }
      }
      showToast(isNew ? '整備を登録しました' : '整備を更新しました');
    },
    [commitDatabase, showToast, workspaceView]
  );

  const handleDeleteAdhocMaintenance = useCallback(
    (itemId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          adhocMaintenances: (prev.adhocMaintenances || []).map((a) =>
            a.id === itemId ? { ...a, hidden: true, updatedAt: nowIso } : a
          ),
        }),
        true
      );
      showToast('整備を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveAdhocMaintenanceDetail = useCallback(
    (saved: AdhocMaintenanceDetail, isNew: boolean) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          adhocMaintenanceDetails: isNew
            ? [...(prev.adhocMaintenanceDetails || []), saved]
            : (prev.adhocMaintenanceDetails || []).map((d) => (d.id === saved.id ? saved : d)),
        }),
        true
      );
      showToast(isNew ? '整備詳細を追加しました' : '整備詳細を更新しました');
    },
    [commitDatabase, showToast]
  );

  const handleBulkAddAdhocMaintenanceDetails = useCallback(
    (newDetails: AdhocMaintenanceDetail[]) => {
      if (newDetails.length === 0) return;
      commitDatabase(
        (prev) => ({
          ...prev,
          adhocMaintenanceDetails: [...(prev.adhocMaintenanceDetails || []), ...newDetails],
        }),
        true
      );
      showToast(`${newDetails.length}件のメディアを追加しました`);
    },
    [commitDatabase, showToast]
  );

  const handleSaveEditedAdhocDetailImage = useCallback(
    async (oldDetail: AdhocMaintenanceDetail, blob: Blob, nextFileName: string) => {
      const nowIso = new Date().toISOString();
      const newId = `adhoc-det-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const mimeType = blob.type || oldDetail.mediaMimeType || 'image/jpeg';

      await saveMediaBlob({
        id: newId,
        name: nextFileName,
        mimeType,
        size: blob.size,
        blob,
        createdAt: nowIso,
      });

      commitDatabase(
        (prev) => {
          const nextDetails = (prev.adhocMaintenanceDetails || []).map((d) =>
            d.id === oldDetail.id
              ? {
                  ...d,
                  mediaId: newId,
                  mediaName: nextFileName,
                  mediaMimeType: mimeType,
                  mediaUrl: undefined,
                  updatedAt: nowIso,
                }
              : d
          );
          const nextItems = (prev.adhocMaintenances || []).map((item) => {
            if (item.id !== oldDetail.adhocMaintenanceId) return item;
            const matchedById = Boolean(
              item.beforePhotoMediaId &&
                oldDetail.mediaId &&
                item.beforePhotoMediaId === oldDetail.mediaId
            );
            const matchedByUrl = Boolean(
              item.beforePhotoUrl &&
                oldDetail.mediaUrl &&
                item.beforePhotoUrl.trim() === oldDetail.mediaUrl.trim()
            );
            if (!matchedById && !matchedByUrl) return item;
            return {
              ...item,
              beforePhotoMediaId: newId,
              beforePhotoUrl: undefined,
              updatedAt: nowIso,
            };
          });
          return {
            ...prev,
            adhocMaintenances: nextItems,
            adhocMaintenanceDetails: nextDetails,
          };
        },
        true
      );

      if (oldDetail.mediaId) {
        deleteMediaBlob(oldDetail.mediaId).catch(() => {});
      }
      showToast('編集した写真を保存しました');
    },
    [commitDatabase, showToast]
  );

  const handleDeleteAdhocMaintenanceDetail = useCallback(
    (detailId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          adhocMaintenanceDetails: (prev.adhocMaintenanceDetails || []).map((d) =>
            d.id === detailId ? { ...d, hidden: true, updatedAt: nowIso } : d
          ),
        }),
        true
      );
      showToast('整備詳細を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveAdhocMaintenanceProcess = useCallback(
    (saved: AdhocMaintenanceProcess, isNew: boolean) => {
      const previewCascade = !isNew
        ? applyProcessSaveWithLinkCascade(
            latestDbRef.current?.adhocMaintenanceProcesses || [],
            saved,
            false
          )
        : null;

      commitDatabase(
        (prev) => {
          const { nextProcesses } = applyProcessSaveWithLinkCascade(
            prev.adhocMaintenanceProcesses || [],
            saved,
            isNew
          );
          return {
            ...prev,
            adhocMaintenanceProcesses: nextProcesses,
          };
        },
        true
      );

      if (isNew) {
        showToast('整備工程を追加しました');
      } else if (previewCascade && previewCascade.shiftedProcessIds.length > 0 && previewCascade.deltaDays !== 0) {
        const sign = previewCascade.deltaDays > 0 ? '+' : '';
        showToast(
          `整備工程を更新しました（リンク連動 ${previewCascade.shiftedProcessIds.length}件も ${sign}${previewCascade.deltaDays}日移動）`
        );
      } else {
        showToast('整備工程を更新しました');
      }
    },
    [commitDatabase, showToast]
  );

  const handleDeleteAdhocMaintenanceProcess = useCallback(
    (processId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          adhocMaintenanceProcesses: (prev.adhocMaintenanceProcesses || []).map((p) =>
            p.id === processId ? { ...p, hidden: true, updatedAt: nowIso } : p
          ),
        }),
        true
      );
      showToast('整備工程を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveFacility = useCallback(
    (saved: FacilityItem, isNew: boolean) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          facilities: isNew
            ? [...(prev.facilities || []), saved]
            : (prev.facilities || []).map((f) => (f.id === saved.id ? saved : f)),
        }),
        true
      );
      showToast(isNew ? '施設を登録しました' : '施設情報を更新しました');
    },
    [commitDatabase, showToast]
  );

  const handleDeleteFacility = useCallback(
    (facilityId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          facilities: (prev.facilities || []).map((f) =>
            f.id === facilityId ? { ...f, hidden: true, updatedAt: nowIso } : f
          ),
        }),
        true
      );
      showToast('施設を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveFixture = useCallback(
    (saved: FixtureItem, isNew: boolean) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          fixtures: isNew
            ? [...(prev.fixtures || []), saved]
            : (prev.fixtures || []).map((item) => (item.id === saved.id ? saved : item)),
        }),
        true
      );
      showToast(isNew ? '什器を登録しました' : '什器情報を更新しました');
    },
    [commitDatabase, showToast]
  );

  const handleDeleteFixture = useCallback(
    (fixtureId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          fixtures: (prev.fixtures || []).map((item) =>
            item.id === fixtureId ? { ...item, hidden: true, updatedAt: nowIso } : item
          ),
        }),
        true
      );
      showToast('什器を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveOtherItem = useCallback(
    (saved: OtherEquipmentItem, isNew: boolean) => {
      commitDatabase(
        (prev) => ({
          ...prev,
          otherItems: isNew
            ? [...(prev.otherItems || []), saved]
            : (prev.otherItems || []).map((item) => (item.id === saved.id ? saved : item)),
        }),
        true
      );
      showToast(isNew ? '他設備を登録しました' : '他設備情報を更新しました');
    },
    [commitDatabase, showToast]
  );

  const handleDeleteOtherItem = useCallback(
    (itemId: string) => {
      const nowIso = new Date().toISOString();
      commitDatabase(
        (prev) => ({
          ...prev,
          otherItems: (prev.otherItems || []).map((item) =>
            item.id === itemId ? { ...item, hidden: true, updatedAt: nowIso } : item
          ),
        }),
        true
      );
      showToast('他設備を非表示にしました（削除）');
    },
    [commitDatabase, showToast]
  );

  const handleSaveMasterOption = useCallback(
    (saved: MasterOptionItem, isNew: boolean) => {
      commitDatabase(
        (prev) => {
          const baseList =
            prev.masterOptions && prev.masterOptions.length > 0
              ? prev.masterOptions
              : buildDefaultMasterOptions();
          return {
            ...prev,
            masterOptions: isNew
              ? [...baseList, saved]
              : baseList.map((item) => (item.id === saved.id ? saved : item)),
          };
        },
        true
      );
    },
    [commitDatabase]
  );

  const handleDeleteMasterOption = useCallback(
    (optionId: string) => {
      commitDatabase(
        (prev) => {
          const baseList =
            prev.masterOptions && prev.masterOptions.length > 0
              ? prev.masterOptions
              : buildDefaultMasterOptions();
          return {
            ...prev,
            masterOptions: baseList.filter((item) => item.id !== optionId),
          };
        },
        true
      );
    },
    [commitDatabase]
  );

  const handleReorderMasterOptions = useCallback(
    (group: MasterOptionGroup, orderedIds: string[]) => {
      commitDatabase(
        (prev) => {
          const baseList =
            prev.masterOptions && prev.masterOptions.length > 0
              ? prev.masterOptions
              : buildDefaultMasterOptions();
          const groupMap = new Map(
            baseList.filter((item) => item.group === group).map((item) => [item.id, item])
          );
          const orderedGroupItems = orderedIds
            .map((id) => groupMap.get(id))
            .filter((item): item is MasterOptionItem => Boolean(item));
          baseList.forEach((item) => {
            if (item.group === group && !orderedIds.includes(item.id)) {
              orderedGroupItems.push(item);
            }
          });
          let groupCursor = 0;
          const next = baseList.map((item) => {
            if (item.group !== group) return item;
            const replacement = orderedGroupItems[groupCursor++];
            return replacement || item;
          });
          return {
            ...prev,
            masterOptions: next,
          };
        },
        true
      );
    },
    [commitDatabase]
  );

  const handleImportMissingMasterOptions = useCallback(
    (targetGroup?: MasterOptionGroup): number => {
      const current = latestDbRef.current;
      if (!current) return 0;
      const baseList =
        current.masterOptions && current.masterOptions.length > 0
          ? current.masterOptions
          : buildDefaultMasterOptions();
      const additions = collectMissingMasterOptionsFromDatabase(
        {
          staff: current.staff,
          inspections: current.inspections,
          facilities: current.facilities,
          fixtures: current.fixtures,
          otherItems: current.otherItems,
          masterOptions: baseList,
        },
        targetGroup
      );
      if (additions.length === 0) {
        if (!current.masterOptions || current.masterOptions.length === 0) {
          commitDatabase((prev) => ({ ...prev, masterOptions: baseList }), true);
        }
        return 0;
      }
      commitDatabase(
        (prev) => {
          const prevBase =
            prev.masterOptions && prev.masterOptions.length > 0
              ? prev.masterOptions
              : buildDefaultMasterOptions();
          return {
            ...prev,
            masterOptions: [...prevBase, ...additions],
          };
        },
        true
      );
      showToast(`既存データから ${additions.length}件 の選択肢を取り込みました`);
      return additions.length;
    },
    [commitDatabase, showToast]
  );

  const handleCommitSpreadsheetImport = useCallback(
    (bundle: ImportedDatasetBundle, mode: ImportMergeMode): SpreadsheetImportCommitResult => {
      const current = latestDbRef.current;
      if (!current) {
        return { added: 0, updated: 0, breakdown: [] };
      }

      const mergeList = <T extends { id: string }>(
        existing: T[],
        incoming: T[],
        getNaturalKey: (item: T) => string,
        mergeExisting: (prevItem: T, nextItem: T) => T,
        idPrefix: string
      ): { next: T[]; added: number; updated: number; idRemap: Map<string, string> } => {
        const idRemap = new Map<string, string>();
        if (incoming.length === 0) {
          return { next: existing, added: 0, updated: 0, idRemap };
        }
        const next = [...existing];
        const byId = new Map<string, number>();
        const byNatural = new Map<string, number>();
        next.forEach((item, idx) => {
          byId.set(item.id.trim().toLowerCase(), idx);
          const nk = getNaturalKey(item);
          if (nk) byNatural.set(nk, idx);
        });

        let added = 0;
        let updated = 0;

        incoming.forEach((rawItem, idx) => {
          const rawIdKey = rawItem.id.trim().toLowerCase();
          if (mode === 'merge') {
            const nk = getNaturalKey(rawItem);
            const matchedById = byId.has(rawIdKey);
            const matchIdx = matchedById
              ? byId.get(rawIdKey)!
              : nk && byNatural.has(nk)
                ? byNatural.get(nk)!
                : -1;
            if (matchIdx >= 0) {
              const prevItem = next[matchIdx];
              const isExplicitIncomingId =
                Boolean(rawItem.id.trim()) && !rawItem.id.startsWith(`${idPrefix}-`);
              const shouldAdoptIncomingId =
                !matchedById && isExplicitIncomingId && !byId.has(rawIdKey);
              const nextId = shouldAdoptIncomingId ? rawItem.id.trim() : prevItem.id;
              if (shouldAdoptIncomingId && prevItem.id !== nextId) {
                byId.delete(prevItem.id.trim().toLowerCase());
                byId.set(nextId.toLowerCase(), matchIdx);
                idRemap.set(prevItem.id, nextId);
              }
              const merged = mergeExisting(prevItem, { ...rawItem, id: nextId });
              next[matchIdx] = merged;
              updated++;
              return;
            }
          }

          let finalId = rawItem.id.trim();
          if (!finalId || byId.has(finalId.toLowerCase())) {
            finalId = `${idPrefix}-${Date.now().toString(36)}-${idx}-${Math.random()
              .toString(36)
              .slice(2, 5)}`;
          }
          const created = { ...rawItem, id: finalId };
          const newIdx = next.length;
          next.push(created);
          byId.set(finalId.toLowerCase(), newIdx);
          const nk = getNaturalKey(created);
          if (nk) byNatural.set(nk, newIdx);
          added++;
        });

        return { next, added, updated, idRemap };
      };

      const assetsRes = mergeList<MaintenanceAsset>(
        current.assets || [],
        bundle.assets,
        (a) => (a.name ? `${a.category}::${a.name.trim().toLowerCase()}` : ''),
        (prev, inc) => ({
          ...prev,
          ...inc,
          thumbnailMediaId: prev.thumbnailMediaId,
          thumbnailUrl: inc.thumbnailUrl || prev.thumbnailUrl,
          createdAt: prev.createdAt,
        }),
        'asset-imp'
      );

      const staffRes = mergeList<StaffMember>(
        current.staff || [],
        bundle.staff,
        (s) =>
          s.employeeNumber
            ? `emp::${s.employeeNumber.trim().toLowerCase()}`
            : s.email
              ? `email::${s.email.trim().toLowerCase()}`
              : s.lastName || s.firstName
                ? `name::${s.lastName.trim()}::${s.firstName.trim()}`
                : '',
        (prev, inc) =>
          fillMissingStaffKana({
            ...prev,
            ...inc,
            lastNameKana: inc.lastNameKana || prev.lastNameKana || '',
            firstNameKana: inc.firstNameKana || prev.firstNameKana || '',
            department: inc.department || prev.department || '',
            employeeNumber: inc.employeeNumber || prev.employeeNumber || '',
            password: inc.password || prev.password,
            photoMediaId: prev.photoMediaId,
            photoUrl: inc.photoUrl || prev.photoUrl,
            createdAt: prev.createdAt,
          }),
        'staff-imp'
      );



      const inspectionsRes = mergeList<InspectionItem>(
        current.inspections || [],
        bundle.inspections,
        (it) =>
          it.title
            ? `${it.timing.trim()}::${it.category.trim()}::${it.title.trim().toLowerCase()}`
            : '',
        (prev, inc) => ({
          ...prev,
          ...inc,
          diagramMediaId: prev.diagramMediaId,
          diagramUrl: inc.diagramUrl || prev.diagramUrl,
          referenceMediaId: prev.referenceMediaId,
          referenceUrl: inc.referenceUrl || prev.referenceUrl,
          createdAt: prev.createdAt,
        }),
        'insp-imp'
      );

      const inspectionLogsRes = mergeList<InspectionLog>(
        current.inspectionLogs || [],
        bundle.inspectionLogs || [],
        (l) =>
          l.date || l.assetName || l.assetId
            ? `${l.date.trim()}::${l.setType}::${(l.assetId || l.assetName || '').trim().toLowerCase()}::${(l.staffId || l.assignee || '').trim().toLowerCase()}`
            : '',
        (prev, inc) => ({
          ...prev,
          ...inc,
          createdAt: prev.createdAt,
        }),
        'chk-imp'
      );

      const inspectionLogDetailsRes = mergeList<InspectionLogDetail>(
        current.inspectionLogDetails || [],
        bundle.inspectionLogDetails || [],
        (d) =>
          d.title
            ? `${d.inspectionLogId.trim().toLowerCase()}::${d.title.trim().toLowerCase()}`
            : '',
        (prev, inc) => ({
          ...prev,
          ...inc,
          photoMediaId: prev.photoMediaId,
          photoUrl: inc.photoUrl || prev.photoUrl,
          createdAt: prev.createdAt,
        }),
        'chkd-imp'
      );

      const adhocMaintenancesRes = mergeList<AdhocMaintenance>(
        current.adhocMaintenances || [],
        bundle.adhocMaintenances || [],
        (a) =>
          a.foundDate || a.location || a.assetName
            ? `${a.foundDate.trim()}::${(a.assetId || a.assetName || '').trim().toLowerCase()}::${a.location.trim().toLowerCase()}`
            : '',
        (prev, inc) => ({
          ...prev,
          ...inc,
          beforePhotoMediaId: prev.beforePhotoMediaId,
          beforePhotoUrl: inc.beforePhotoUrl || prev.beforePhotoUrl,
          createdAt: prev.createdAt,
        }),
        'adh-imp'
      );

      const adhocMaintenanceDetailsRes = mergeList<AdhocMaintenanceDetail>(
        current.adhocMaintenanceDetails || [],
        bundle.adhocMaintenanceDetails || [],
        (d) =>
          d.adhocMaintenanceId
            ? `${d.adhocMaintenanceId.trim().toLowerCase()}::${d.displayOrder}::${d.timing.trim().toLowerCase()}::${(d.mediaUrl || '').trim()}`
            : '',
        (prev, inc) => ({
          ...prev,
          ...inc,
          mediaId: prev.mediaId,
          mediaUrl: inc.mediaUrl || prev.mediaUrl,
          createdAt: prev.createdAt,
        }),
        'adhd-imp'
      );

      const facilitiesRes = mergeList<FacilityItem>(
        current.facilities || [],
        bundle.facilities || [],
        (f) => (f.name ? `${f.category.trim()}::${f.name.trim().toLowerCase()}` : ''),
        (prev, inc) => ({
          ...prev,
          ...inc,
          thumbnailMediaId: prev.thumbnailMediaId,
          thumbnailUrl: inc.thumbnailUrl || prev.thumbnailUrl,
          createdAt: prev.createdAt,
        }),
        'fac-imp'
      );

      const fixturesRes = mergeList<FixtureItem>(
        current.fixtures || [],
        bundle.fixtures || [],
        (item) =>
          item.name ? `${item.category.trim()}::${item.name.trim().toLowerCase()}` : '',
        (prev, inc) => ({
          ...prev,
          ...inc,
          thumbnailMediaId: prev.thumbnailMediaId,
          thumbnailUrl: inc.thumbnailUrl || prev.thumbnailUrl,
          createdAt: prev.createdAt,
        }),
        'fix-imp'
      );



      const otherItemsRes = mergeList<OtherEquipmentItem>(
        current.otherItems || [],
        bundle.otherItems || [],
        (item) =>
          item.name ? `${item.category.trim()}::${item.name.trim().toLowerCase()}` : '',
        (prev, inc) => ({
          ...prev,
          ...inc,
          thumbnailMediaId: prev.thumbnailMediaId,
          thumbnailUrl: inc.thumbnailUrl || prev.thumbnailUrl,
          createdAt: prev.createdAt,
        }),
        'oth-imp'
      );

      const remapSingleAssetId = (id?: string) =>
        id && assetsRes.idRemap.has(id) ? assetsRes.idRemap.get(id)! : id;

      const finalInspections =
        assetsRes.idRemap.size > 0
          ? inspectionsRes.next.map((it) => {
              if (!it.assetId) return it;
              const remapped = it.assetId
                .split(/[,、，]/)
                .map((tok) => remapSingleAssetId(tok.trim()) || tok.trim())
                .filter(Boolean)
                .join(',');
              return remapped !== it.assetId ? { ...it, assetId: remapped } : it;
            })
          : inspectionsRes.next;

      const finalInspectionLogs =
        assetsRes.idRemap.size > 0 || staffRes.idRemap.size > 0
          ? inspectionLogsRes.next.map((l) => {
              const nextAssetId =
                l.assetId && assetsRes.idRemap.has(l.assetId)
                  ? assetsRes.idRemap.get(l.assetId)!
                  : l.assetId;
              const nextStaffId =
                l.staffId && staffRes.idRemap.has(l.staffId)
                  ? staffRes.idRemap.get(l.staffId)!
                  : l.staffId;
              if (nextAssetId !== l.assetId || nextStaffId !== l.staffId) {
                return { ...l, assetId: nextAssetId, staffId: nextStaffId };
              }
              return l;
            })
          : inspectionLogsRes.next;

      const finalInspectionLogDetails =
        inspectionLogsRes.idRemap.size > 0 || inspectionsRes.idRemap.size > 0
          ? inspectionLogDetailsRes.next.map((d) => {
              const nextLogId = inspectionLogsRes.idRemap.has(d.inspectionLogId)
                ? inspectionLogsRes.idRemap.get(d.inspectionLogId)!
                : d.inspectionLogId;
              const nextItemId =
                d.inspectionItemId && inspectionsRes.idRemap.has(d.inspectionItemId)
                  ? inspectionsRes.idRemap.get(d.inspectionItemId)!
                  : d.inspectionItemId;
              if (nextLogId !== d.inspectionLogId || nextItemId !== d.inspectionItemId) {
                return {
                  ...d,
                  inspectionLogId: nextLogId,
                  inspectionItemId: nextItemId,
                };
              }
              return d;
            })
          : inspectionLogDetailsRes.next;

      const finalAdhocMaintenances =
        assetsRes.idRemap.size > 0 || staffRes.idRemap.size > 0
          ? adhocMaintenancesRes.next.map((a) => {
              const nextAssetId =
                a.assetId && assetsRes.idRemap.has(a.assetId)
                  ? assetsRes.idRemap.get(a.assetId)!
                  : a.assetId;
              const nextDiscId =
                a.discovererStaffId && staffRes.idRemap.has(a.discovererStaffId)
                  ? staffRes.idRemap.get(a.discovererStaffId)!
                  : a.discovererStaffId;
              const nextAssignId = a.assigneeStaffId
                ? formatCommaIds(
                    parseCommaTokens(a.assigneeStaffId).map((tok) =>
                      staffRes.idRemap.has(tok) ? staffRes.idRemap.get(tok)! : tok
                    )
                  )
                : a.assigneeStaffId;
              const nextRevId =
                a.reviewerStaffId && staffRes.idRemap.has(a.reviewerStaffId)
                  ? staffRes.idRemap.get(a.reviewerStaffId)!
                  : a.reviewerStaffId;
              if (
                nextAssetId !== a.assetId ||
                nextDiscId !== a.discovererStaffId ||
                nextAssignId !== a.assigneeStaffId ||
                nextRevId !== a.reviewerStaffId
              ) {
                return {
                  ...a,
                  assetId: nextAssetId,
                  discovererStaffId: nextDiscId,
                  assigneeStaffId: nextAssignId,
                  reviewerStaffId: nextRevId,
                };
              }
              return a;
            })
          : adhocMaintenancesRes.next;

      const finalAdhocMaintenanceDetails =
        adhocMaintenancesRes.idRemap.size > 0
          ? adhocMaintenanceDetailsRes.next.map((d) =>
              adhocMaintenancesRes.idRemap.has(d.adhocMaintenanceId)
                ? {
                    ...d,
                    adhocMaintenanceId: adhocMaintenancesRes.idRemap.get(d.adhocMaintenanceId)!,
                  }
                : d
            )
          : adhocMaintenanceDetailsRes.next;

      const migratedAdhoc = migrateAdhocBeforePhotosToDetails(
        finalAdhocMaintenances,
        finalAdhocMaintenanceDetails
      );

      commitDatabase(
        (prev) => ({
          ...prev,
          assets: assetsRes.next,
          staff: staffRes.next,
          inspections: finalInspections,
          inspectionLogs: finalInspectionLogs,
          inspectionLogDetails: finalInspectionLogDetails,
          adhocMaintenances: migratedAdhoc.items,
          adhocMaintenanceDetails: migratedAdhoc.details,
          facilities: facilitiesRes.next,
          fixtures: fixturesRes.next,
          otherItems: otherItemsRes.next,
        }),
        true
      );

      const breakdown: Array<{ label: string; added: number; updated: number }> = [
        { label: '船舶・車両マスタ', added: assetsRes.added, updated: assetsRes.updated },
        { label: '施設一覧', added: facilitiesRes.added, updated: facilitiesRes.updated },
        { label: '什器一覧', added: fixturesRes.added, updated: fixturesRes.updated },
        { label: '他（項目外設備）', added: otherItemsRes.added, updated: otherItemsRes.updated },
        { label: 'スタッフ', added: staffRes.added, updated: staffRes.updated },
        { label: '点検項目一覧', added: inspectionsRes.added, updated: inspectionsRes.updated },
        { label: '点検記録', added: inspectionLogsRes.added, updated: inspectionLogsRes.updated },
        {
          label: '点検詳細',
          added: inspectionLogDetailsRes.added,
          updated: inspectionLogDetailsRes.updated,
        },
        {
          label: '整備',
          added: adhocMaintenancesRes.added,
          updated: adhocMaintenancesRes.updated,
        },
        {
          label: '整備詳細',
          added: adhocMaintenanceDetailsRes.added,
          updated: adhocMaintenanceDetailsRes.updated,
        },
      ].filter((b) => b.added > 0 || b.updated > 0);

      const added = breakdown.reduce((sum, b) => sum + b.added, 0);
      const updated = breakdown.reduce((sum, b) => sum + b.updated, 0);
      showToast(`スプレッドシートから取り込みました（追加 ${added}件・更新 ${updated}件）`);

      const hasUnresolvedDriveMedia =
        bundle.assets.some((a) => isUnresolvedDriveRef(a.thumbnailUrl)) ||
        (bundle.adhocMaintenances || []).some((a) => isUnresolvedDriveRef(a.beforePhotoUrl)) ||
        (bundle.adhocMaintenanceDetails || []).some((d) => isUnresolvedDriveRef(d.mediaUrl)) ||
        (bundle.inspections || []).some(
          (it) => isUnresolvedDriveRef(it.diagramUrl) || isUnresolvedDriveRef(it.referenceUrl)
        );
      if (hasUnresolvedDriveMedia && current.settings.gasWebAppUrl.trim() && navigator.onLine) {
        window.setTimeout(() => {
          handleResolveDriveMedia().catch(() => {});
        }, 400);
      }

      return { added, updated, breakdown };
    },
    [commitDatabase, handleResolveDriveMedia, showToast]
  );

  const allTargetsForLookup = useMemo(
    () =>
      buildAllTargets({
        assets: db?.assets || [],
        facilities: db?.facilities || [],
        fixtures: db?.fixtures || [],
        otherItems: db?.otherItems || [],
      }),
    [db?.assets, db?.facilities, db?.fixtures, db?.otherItems]
  );

  const targetLookup = useMemo(
    () => buildTargetLookup(allTargetsForLookup),
    [allTargetsForLookup]
  );

  const navigateToSection = useCallback((section: WorkspaceView, subTab?: string) => {
    setWorkspaceView(section);
    const normalizedSubTab: CategorySubTab | undefined =
      subTab === 'maintenance'
        ? 'adhoc'
        : subTab === 'list' ||
            subTab === 'inspection' ||
            subTab === 'adhoc' ||
            subTab === 'inspectionMaster'
          ? subTab
          : undefined;
    if (!normalizedSubTab) {
      if (section === 'facilities') {
        setSelectedFacilityId('');
        setFacilitySubTab('list');
      } else if (section === 'fixtures') {
        setSelectedFixtureId('');
        setFixtureSubTab('list');
      } else if (section === 'vehicles') {
        setSelectedVehicleId('');
        setVehicleSubTab('list');
      } else if (section === 'vessels') {
        setSelectedVesselId('');
        setVesselSubTab('list');
      } else if (section === 'other') {
        setSelectedOtherId('');
        setOtherSubTab('list');
      }
      return;
    }
    if (section === 'facilities') {
      setFacilitySubTab(normalizedSubTab);
    } else if (section === 'fixtures') {
      setFixtureSubTab(normalizedSubTab);
    } else if (section === 'vehicles') {
      setVehicleSubTab(normalizedSubTab);
    } else if (section === 'vessels') {
      setVesselSubTab(normalizedSubTab);
    } else if (section === 'other') {
      setOtherSubTab(normalizedSubTab);
    }
  }, []);

  const MOBILE_CATEGORY_ORDER = [
    'facilities',
    'fixtures',
    'vehicles',
    'vessels',
    'other',
  ] as const;

  const activeCategoryIndex = MOBILE_CATEGORY_ORDER.indexOf(
    workspaceView as (typeof MOBILE_CATEGORY_ORDER)[number]
  );

  const isOnCategoryTargetList =
    (workspaceView === 'facilities' && facilitySubTab === 'list' && !selectedFacilityId) ||
    (workspaceView === 'fixtures' && fixtureSubTab === 'list' && !selectedFixtureId) ||
    (workspaceView === 'vehicles' && vehicleSubTab === 'list' && !selectedVehicleId) ||
    (workspaceView === 'vessels' && vesselSubTab === 'list' && !selectedVesselId) ||
    (workspaceView === 'other' && otherSubTab === 'list' && !selectedOtherId);

  const hasTopLevelModalOpen =
    isSettingsOpen ||
    isAssetModalOpen ||
    isInspectionModalOpen ||
    isQuickInspectionLogModalOpen ||
    isQuickAdhocModalOpen ||
    isStaffModalOpen ||
    isSpreadsheetImportOpen;

  const categoryListSwipe = useHorizontalSwipe({
    enabled:
      isUnlocked &&
      Boolean(db) &&
      activeCategoryIndex >= 0 &&
      isOnCategoryTargetList &&
      !hasTopLevelModalOpen,
    maxViewportWidth: 1024,
    onSwipeLeft: () => {
      if (activeCategoryIndex >= 0 && activeCategoryIndex < MOBILE_CATEGORY_ORDER.length - 1) {
        navigateToSection(MOBILE_CATEGORY_ORDER[activeCategoryIndex + 1]);
      }
    },
    onSwipeRight: () => {
      if (activeCategoryIndex > 0) {
        navigateToSection(MOBILE_CATEGORY_ORDER[activeCategoryIndex - 1]);
      }
    },
  });

  const handleDrawerNavigate = useCallback(
    (view: MenuListView) => {
      if (view === 'masterOptions' && !isDeveloper) return;
      navigateToSection(view);
    },
    [navigateToSection, isDeveloper]
  );

  const handleOpenAdhocItem = useCallback(
    (item: AdhocMaintenance) => {
      const matched = findTargetByIdOrName(
        allTargetsForLookup,
        targetLookup,
        item.assetId,
        item.assetName
      );
      setFocusAdhocTarget({ id: item.id, nonce: Date.now() });
      const targetSection = matched ? CATEGORY_TO_SECTION[matched.category] : 'other';
      navigateToSection(targetSection, 'adhoc');
    },
    [allTargetsForLookup, targetLookup, navigateToSection]
  );

  const handleOpenNewMaintenance = useCallback(() => {
    setEditingQuickAdhoc(null);
    setQuickAdhocCategory(undefined);
    setQuickAdhocTargetId(null);
    setIsQuickAdhocModalOpen(true);
  }, []);

  const handleEditAdhocInModal = useCallback(
    (item: AdhocMaintenance) => {
      const matched = findTargetByIdOrName(
        allTargetsForLookup,
        targetLookup,
        item.assetId,
        item.assetName
      );
      setEditingQuickAdhoc(item);
      setQuickAdhocCategory(matched?.category);
      setQuickAdhocTargetId(matched?.id || item.assetId || null);
      setIsQuickAdhocModalOpen(true);
    },
    [allTargetsForLookup, targetLookup]
  );

  const handleCreateAdhocForTarget = useCallback(
    (section: 'facilities' | 'fixtures' | 'vehicles' | 'vessels' | 'other', targetId: string) => {
      const categoryMap: Record<typeof section, TargetCategory> = {
        facilities: '施設',
        fixtures: '什器',
        vehicles: '車両',
        vessels: '船舶',
        other: '他',
      };
      setEditingQuickAdhoc(null);
      setQuickAdhocCategory(categoryMap[section]);
      setQuickAdhocTargetId(targetId);
      setIsQuickAdhocModalOpen(true);
    },
    []
  );

  const handleEditInspectionLogInModal = useCallback(
    (log: InspectionLog) => {
      const matched = findTargetByIdOrName(
        allTargetsForLookup,
        targetLookup,
        log.assetId,
        log.assetName
      );
      setEditingQuickInspectionLog(log);
      setQuickInspectionLogCategory(matched?.category);
      setQuickInspectionLogTargetId(matched?.id || log.assetId || null);
      setIsQuickInspectionLogModalOpen(true);
    },
    [allTargetsForLookup, targetLookup]
  );

  const handleCreateInspectionForTarget = useCallback(
    (section: 'facilities' | 'fixtures' | 'vehicles' | 'vessels' | 'other', targetId: string) => {
      const categoryMap: Record<typeof section, TargetCategory> = {
        facilities: '施設',
        fixtures: '什器',
        vehicles: '車両',
        vessels: '船舶',
        other: '他',
      };
      setEditingQuickInspectionLog(null);
      setQuickInspectionLogCategory(categoryMap[section]);
      setQuickInspectionLogTargetId(targetId);
      setIsQuickInspectionLogModalOpen(true);
    },
    []
  );

  const handleOpenInspectionLog = useCallback(
    (log: InspectionLog) => {
      const matched = findTargetByIdOrName(
        allTargetsForLookup,
        targetLookup,
        log.assetId,
        log.assetName
      );
      setFocusInspectionLogTarget({ id: log.id, nonce: Date.now() });
      const targetSection = matched ? CATEGORY_TO_SECTION[matched.category] : 'other';
      navigateToSection(targetSection, 'inspection');
    },
    [allTargetsForLookup, targetLookup, navigateToSection]
  );

  const handleRescheduleCalendarEvent = useCallback(
    (req: CalendarRescheduleRequest) => {
      const isIso = (val?: string): val is string =>
        Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val.trim()));
      const shiftIso = (iso: string, days: number): string => {
        const [y, m, d] = iso.split('-').map(Number);
        const dt = new Date(y, m - 1, d + days);
        const yyyy = String(dt.getFullYear()).padStart(4, '0');
        const mm = String(dt.getMonth() + 1).padStart(2, '0');
        const dd = String(dt.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
      };
      const inclusiveDays = (startIso: string, endIso: string): number => {
        const [sy, sm, sd] = startIso.split('-').map(Number);
        const [ey, em, ed] = endIso.split('-').map(Number);
        const diff = Math.round(
          (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000
        );
        return Math.max(1, diff + 1);
      };
      const nowIso = new Date().toISOString();
      const targetStart = isIso(req.newStartDate) ? req.newStartDate : req.targetDate;
      const targetEnd = isIso(req.newEndDate) ? req.newEndDate : targetStart;

      commitDatabase((prev) => {
        switch (req.sourceType) {
          case 'adhoc': {
            const nextAdhoc = (prev.adhocMaintenances || []).map((item) => {
              if (item.id !== req.recordId) return item;
              if (isIso(req.newStartDate) && isIso(req.newEndDate)) {
                const spanDays = inclusiveDays(req.newStartDate, req.newEndDate);
                return {
                  ...item,
                  maintenanceStartDate: req.newStartDate,
                  maintenanceEndDate: req.newEndDate,
                  ...(typeof item.plannedWorkDays === 'number' && item.plannedWorkDays > 0
                    ? { plannedWorkDays: spanDays }
                    : {}),
                  updatedAt: nowIso,
                };
              }
              if (isIso(item.maintenanceStartDate)) {
                const nextStart = shiftIso(item.maintenanceStartDate, req.deltaDays);
                const nextEnd = isIso(item.maintenanceEndDate)
                  ? shiftIso(item.maintenanceEndDate, req.deltaDays)
                  : item.maintenanceEndDate;
                return {
                  ...item,
                  maintenanceStartDate: nextStart,
                  maintenanceEndDate: nextEnd,
                  updatedAt: nowIso,
                };
              }
              if (isIso(item.foundDate)) {
                return {
                  ...item,
                  foundDate: shiftIso(item.foundDate, req.deltaDays),
                  maintenanceEndDate: isIso(item.maintenanceEndDate)
                    ? shiftIso(item.maintenanceEndDate, req.deltaDays)
                    : item.maintenanceEndDate,
                  updatedAt: nowIso,
                };
              }
              if (isIso(item.completedDate)) {
                return {
                  ...item,
                  completedDate: shiftIso(item.completedDate, req.deltaDays),
                  updatedAt: nowIso,
                };
              }
              return {
                ...item,
                maintenanceStartDate: targetStart,
                maintenanceEndDate: targetEnd,
                updatedAt: nowIso,
              };
            });

            // When moving an adhoc event as a whole, shift its child processes by the same deltaDays
            const shouldShiftChildren = req.mode === 'move' && req.deltaDays !== 0;
            const nextProcesses = shouldShiftChildren
              ? (prev.adhocMaintenanceProcesses || []).map((proc) => {
                  if (proc.adhocMaintenanceId !== req.recordId || proc.hidden) return proc;
                  if (!isIso(proc.startDate)) return proc;
                  return {
                    ...proc,
                    startDate: shiftIso(proc.startDate, req.deltaDays),
                    endDate: isIso(proc.endDate)
                      ? shiftIso(proc.endDate, req.deltaDays)
                      : shiftIso(proc.startDate, req.deltaDays),
                    updatedAt: nowIso,
                  };
                })
              : prev.adhocMaintenanceProcesses;

            return {
              ...prev,
              adhocMaintenances: nextAdhoc,
              adhocMaintenanceProcesses: nextProcesses,
            };
          }
          case 'inspectionLog':
            return {
              ...prev,
              inspectionLogs: (prev.inspectionLogs || []).map((log) =>
                log.id === req.recordId ? { ...log, date: targetStart, updatedAt: nowIso } : log
              ),
            };
          case 'inspectionLogDetail':
            return {
              ...prev,
              inspectionLogDetails: (prev.inspectionLogDetails || []).map((det) =>
                det.id === req.recordId
                  ? { ...det, plannedMaintenanceDate: targetStart, updatedAt: nowIso }
                  : det
              ),
            };
          case 'assetDue':
            return {
              ...prev,
              assets: (prev.assets || []).map((asset) =>
                asset.id === req.recordId
                  ? { ...asset, nextInspectionDate: targetStart, updatedAt: nowIso }
                  : asset
              ),
            };
          case 'facilityCheck':
            return {
              ...prev,
              facilities: (prev.facilities || []).map((fac) =>
                fac.id === req.recordId
                  ? { ...fac, nextCheckDate: targetStart, updatedAt: nowIso }
                  : fac
              ),
            };
          case 'fixtureCheck':
            return {
              ...prev,
              fixtures: (prev.fixtures || []).map((fx) =>
                fx.id === req.recordId
                  ? { ...fx, lastCheckedDate: targetStart, updatedAt: nowIso }
                  : fx
              ),
            };
          case 'otherNextCheck':
            return {
              ...prev,
              otherItems: (prev.otherItems || []).map((o) =>
                o.id === req.recordId
                  ? { ...o, nextCheckDate: targetStart, updatedAt: nowIso }
                  : o
              ),
            };
          case 'otherLastCheck':
            return {
              ...prev,
              otherItems: (prev.otherItems || []).map((o) =>
                o.id === req.recordId
                  ? { ...o, lastCheckedDate: targetStart, updatedAt: nowIso }
                  : o
              ),
            };
          default:
            return prev;
        }
      }, true);

      const [, m1, d1] = targetStart.split('-');
      if (targetEnd && targetEnd !== targetStart) {
        const [, m2, d2] = targetEnd.split('-');
        showToast(`「${req.title}」の期間を ${Number(m1)}/${Number(d1)}〜${Number(m2)}/${Number(d2)} に変更しました`);
      } else {
        showToast(`「${req.title}」を ${Number(m1)}/${Number(d1)} へ移動しました`);
      }
    },
    [commitDatabase, showToast]
  );

  const hiddenTargetIds = useMemo(() => {
    const set = new Set<string>();
    (db?.assets || []).forEach((a) => {
      if (a.hidden) set.add(a.id);
    });
    (db?.facilities || []).forEach((f) => {
      if (f.hidden) set.add(f.id);
    });
    (db?.fixtures || []).forEach((fx) => {
      if (fx.hidden) set.add(fx.id);
    });
    (db?.otherItems || []).forEach((o) => {
      if (o.hidden) set.add(o.id);
    });
    return set;
  }, [db?.assets, db?.facilities, db?.fixtures, db?.otherItems]);

  if (!db || !authChecked) {
    return (
      <div className="min-h-[100dvh] w-full max-w-full flex items-center justify-center bg-[#F4F4F2] dark:bg-[#141517] text-xs text-[#7C818A]">
        読み込み中...
      </div>
    );
  }

  if (!isUnlocked) {
    return (
      <PasscodeLock
        versionTenths={db.settings.versionTenths}
        onUnlock={handleUnlock}
      />
    );
  }

  const allAssets = db.assets || [];
  const accessibleAssets = isDeveloper ? allAssets : allAssets.filter((a) => !a.hidden);
  const accessibleFacilities = isDeveloper
    ? db.facilities || []
    : (db.facilities || []).filter((f) => !f.hidden);
  const accessibleFixtures = isDeveloper
    ? db.fixtures || []
    : (db.fixtures || []).filter((item) => !item.hidden);
  const accessibleOtherItems = isDeveloper
    ? db.otherItems || []
    : (db.otherItems || []).filter((item) => !item.hidden);
  const allSelectableTargets = isDeveloper
    ? allTargetsForLookup
    : allTargetsForLookup.filter((t) => !t.hidden);

  const accessibleStaff = isDeveloper
    ? db.staff || []
    : (db.staff || []).filter((s) => !s.hidden);

  const isInspectionHiddenByTargets = (it: InspectionItem) => {
    const ids = parseInspectionAssetIds(it.assetId);
    if (ids.length === 0) return false;
    return ids.every((id) => hiddenTargetIds.has(id));
  };

  const accessibleInspections = isDeveloper
    ? db.inspections || []
    : (db.inspections || []).filter(
        (i) => !i.hidden && !isInspectionHiddenByTargets(i)
      );
  const activeInspectionsForLogs = (db.inspections || []).filter(
    (i) => !i.hidden && (isDeveloper || !isInspectionHiddenByTargets(i))
  );
  const accessibleInspectionLogs = isDeveloper
    ? db.inspectionLogs || []
    : (db.inspectionLogs || []).filter(
        (l) => !l.hidden && (!l.assetId || !hiddenTargetIds.has(l.assetId))
      );
  const accessibleInspectionLogDetails = isDeveloper
    ? db.inspectionLogDetails || []
    : (db.inspectionLogDetails || []).filter((d) => !d.hidden);
  const accessibleAdhocMaintenances = isDeveloper
    ? db.adhocMaintenances || []
    : (db.adhocMaintenances || []).filter(
        (a) => !a.hidden && (!a.assetId || !hiddenTargetIds.has(a.assetId))
      );
  const accessibleAdhocMaintenanceDetails = isDeveloper
    ? db.adhocMaintenanceDetails || []
    : (db.adhocMaintenanceDetails || []).filter((d) => !d.hidden);
  const accessibleAdhocMaintenanceProcesses = isDeveloper
    ? db.adhocMaintenanceProcesses || []
    : (db.adhocMaintenanceProcesses || []).filter((p) => !p.hidden);
  const accessibleFacilitiesCount = accessibleFacilities.filter((f) => !f.hidden).length;
  const accessibleFixturesCount = accessibleFixtures.filter((item) => !item.hidden).length;
  const accessibleOtherItemsCount = accessibleOtherItems.filter((item) => !item.hidden).length;
  const accessibleInspectionsCount = accessibleInspections.filter(
    (i) => !i.hidden && !isInspectionHiddenByTargets(i)
  ).length;
  const accessibleStaffCount = accessibleStaff.filter((s) => !s.hidden).length;
  const effectiveMasterOptions =
    db.masterOptions && db.masterOptions.length > 0
      ? db.masterOptions
      : buildDefaultMasterOptions();
  const accessibleMasterOptionsCount = effectiveMasterOptions.filter((m) => !m.hidden).length;
  const staffResponsibilityOptions = getOptionsForGroup(
    effectiveMasterOptions,
    'staff_responsibility'
  );
  const inspectionTimingOptions = getOptionsForGroup(effectiveMasterOptions, 'inspection_timing');
  const inspectionCategoryOptions = getOptionsForGroup(
    effectiveMasterOptions,
    'inspection_category'
  );
  const facilityCategoryOptions = getOptionsForGroup(effectiveMasterOptions, 'facility_category');
  const fixtureCategoryOptions = getOptionsForGroup(effectiveMasterOptions, 'fixture_category');
  const fixtureLocationOptions = getOptionsForGroup(effectiveMasterOptions, 'fixture_location');
  const otherCategoryOptions = getOptionsForGroup(effectiveMasterOptions, 'other_category');
  const otherLocationOptions = getOptionsForGroup(effectiveMasterOptions, 'other_location');
  const visibleAdhocCount = accessibleAdhocMaintenances.filter(
    (a) => !a.hidden && (!a.assetId || !hiddenTargetIds.has(a.assetId))
  ).length;

  // Unified category-scoped datasets across all 5 categories (施設・什器・車両・船舶・他)
  const scopeForTargetCategory = (cat: TargetCategory) => {
    const catTargets = allSelectableTargets.filter((t) => t.category === cat);
    const belongsToCategory = (targetId?: string, targetName?: string) => {
      const matched = findTargetByIdOrName(
        allTargetsForLookup,
        targetLookup,
        targetId,
        targetName
      );
      if (matched) return matched.category === cat;
      return cat === '他';
    };
    const matchesInspectionItem = (it: InspectionItem) => {
      const ids = parseInspectionAssetIds(it.assetId);
      if (ids.length === 0) {
        const otherCats = TARGET_CATEGORIES.filter((c) => c !== cat && c !== '他');
        return !otherCats.some((oc) => it.category.includes(oc));
      }
      return ids.some((id) => {
        const matched = findTargetByIdOrName(allTargetsForLookup, targetLookup, id);
        return matched ? matched.category === cat : cat === '他';
      });
    };
    const adhoc = accessibleAdhocMaintenances.filter((a) =>
      belongsToCategory(a.assetId, a.assetName)
    );
    const inspectionLogs = accessibleInspectionLogs.filter((l) =>
      belongsToCategory(l.assetId, l.assetName)
    );
    const inspections = accessibleInspections.filter(matchesInspectionItem);
    return {
      targets: catTargets,
      adhoc,
      inspectionLogs,
      inspections,
      visibleCounts: {
        targets: catTargets.filter((t) => !t.hidden).length,
        adhoc: adhoc.filter((a) => !a.hidden && (!a.assetId || !hiddenTargetIds.has(a.assetId)))
          .length,
        inspectionLogs: inspectionLogs.filter(
          (l) => !l.hidden && (!l.assetId || !hiddenTargetIds.has(l.assetId))
        ).length,
        inspections: inspections.filter((i) => !i.hidden && !isInspectionHiddenByTargets(i)).length,
      },
    };
  };

  const facilityScope = scopeForTargetCategory('施設');
  const fixtureScope = scopeForTargetCategory('什器');
  const vehicleScope = scopeForTargetCategory('車両');
  const vesselScope = scopeForTargetCategory('船舶');
  const otherScope = scopeForTargetCategory('他');

  const visibleFacilitiesForCalendar = accessibleFacilities;
  const visibleFixturesForCalendar = accessibleFixtures;
  const visibleOtherItemsForCalendar = accessibleOtherItems;

  const resolvedSheetNames = resolveSheetNames(db.settings.sheetNames);

  const buildCategorySubTabBar = (
    label: string,
    Icon: React.FC<{ className?: string }>,
    listCount: number,
    scope: ReturnType<typeof scopeForTargetCategory>,
    activeSubTab: CategorySubTab,
    onChangeSubTab: (next: CategorySubTab) => void,
    onResetSelectedTarget: () => void
  ) => ({
    label,
    Icon,
    tabs: [
      {
        id: 'list',
        label: '一覧',
        count: listCount,
        Icon: LayoutList,
        active: activeSubTab === 'list',
        onSelect: () => {
          onResetSelectedTarget();
          onChangeSubTab('list');
        },
      },
      {
        id: 'inspection',
        label: '点検',
        count: scope.visibleCounts.inspectionLogs,
        Icon: ClipboardCheck,
        active: activeSubTab === 'inspection',
        onSelect: () => onChangeSubTab('inspection'),
      },
      {
        id: 'adhoc',
        label: '整備',
        count: scope.visibleCounts.adhoc,
        Icon: Wrench,
        active: activeSubTab === 'adhoc',
        onSelect: () => onChangeSubTab('adhoc'),
      },
      {
        id: 'inspectionMaster',
        label: '点検項目',
        count: scope.visibleCounts.inspections,
        Icon: ClipboardList,
        active: activeSubTab === 'inspectionMaster',
        onSelect: () => onChangeSubTab('inspectionMaster'),
      },
    ],
  });

  const subTabBarConfig: {
    label: string;
    Icon: React.FC<{ className?: string }>;
    tabs: {
      id: string;
      label: string;
      count?: number;
      Icon: React.FC<{ className?: string }>;
      active: boolean;
      onSelect: () => void;
    }[];
  } | null =
    workspaceView === 'facilities'
      ? buildCategorySubTabBar(
          '施設',
          Building2,
          accessibleFacilitiesCount,
          facilityScope,
          facilitySubTab,
          setFacilitySubTab,
          () => setSelectedFacilityId('')
        )
      : workspaceView === 'fixtures'
        ? buildCategorySubTabBar(
            '什器',
            Package,
            accessibleFixturesCount,
            fixtureScope,
            fixtureSubTab,
            setFixtureSubTab,
            () => setSelectedFixtureId('')
          )
        : workspaceView === 'vehicles'
          ? buildCategorySubTabBar(
              '車両',
              Car,
              vehicleScope.visibleCounts.targets,
              vehicleScope,
              vehicleSubTab,
              setVehicleSubTab,
              () => setSelectedVehicleId('')
            )
          : workspaceView === 'vessels'
            ? buildCategorySubTabBar(
                '船舶',
                Ship,
                vesselScope.visibleCounts.targets,
                vesselScope,
                vesselSubTab,
                setVesselSubTab,
                () => setSelectedVesselId('')
              )
            : workspaceView === 'other'
              ? buildCategorySubTabBar(
                  '他',
                  MoreHorizontal,
                  accessibleOtherItemsCount,
                  otherScope,
                  otherSubTab,
                  setOtherSubTab,
                  () => setSelectedOtherId('')
                )
              : workspaceView === 'maintenance'
                ? {
                    label: '整備',
                    Icon: Wrench,
                    tabs: [
                      {
                        id: 'all',
                        label: 'すべての整備',
                        count: visibleAdhocCount,
                        Icon: Wrench,
                        active: true,
                        onSelect: () => {},
                      },
                    ],
                  }
                : workspaceView === 'inspectionMaster' ||
                    workspaceView === 'staff' ||
                    workspaceView === 'masterOptions'
                  ? {
                      label: 'マスタ管理',
                      Icon:
                        workspaceView === 'staff'
                          ? Users
                          : workspaceView === 'masterOptions'
                            ? Tags
                            : ClipboardList,
                      tabs: [
                        {
                          id: 'inspectionMaster',
                          label: '点検項目',
                          count: accessibleInspectionsCount,
                          Icon: ClipboardList,
                          active: workspaceView === 'inspectionMaster',
                          onSelect: () => setWorkspaceView('inspectionMaster'),
                        },
                        {
                          id: 'staff',
                          label: 'スタッフ',
                          count: accessibleStaffCount,
                          Icon: Users,
                          active: workspaceView === 'staff',
                          onSelect: () => setWorkspaceView('staff'),
                        },
                        ...(isDeveloper
                          ? [
                              {
                                id: 'masterOptions',
                                label: '選択肢マスタ',
                                count: accessibleMasterOptionsCount,
                                Icon: Tags,
                                active: workspaceView === 'masterOptions',
                                onSelect: () => setWorkspaceView('masterOptions'),
                              },
                            ]
                          : []),
                      ],
                    }
                  : null;

  return (
    <TablePrefsProvider
      currentUser={currentUser}
      staffList={db.staff || []}
      onPersistStaffTablePrefs={handlePersistStaffTablePrefs}
    >
    <div className="h-[100dvh] md:h-auto md:min-h-screen w-full max-w-[100vw] overflow-hidden md:overflow-visible flex flex-col bg-[#F4F4F2] dark:bg-[#141517] text-[#1C1E21] dark:text-[#ECEEF0]">
      {/* Top Bar: Compact matte header (3-zone contract, Pixel 6a 412px fit) */}
      <header className="shrink-0 md:sticky top-0 z-30 w-full max-w-full overflow-hidden h-[48px] px-2 md:px-3 bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] flex items-center justify-between gap-1.5 md:gap-3">
        {/* Zone 1: Hamburger + Brand & Version (click brand -> Calendar top screen) */}
        <div className="flex items-center gap-1 min-w-0 flex-1 md:flex-none">
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            aria-label="メニュー・設定を開く"
            className="min-h-[38px] min-w-[38px] -ml-1 flex items-center justify-center rounded-lg text-[#1C1E21] dark:text-[#ECEEF0] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] transition-colors shrink-0"
          >
            <Menu className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => navigateToSection('calendar')}
            title="カレンダートップへ戻る"
            className="flex items-baseline gap-1 min-w-0 rounded-md px-1 py-0.5 hover:bg-[#EAEAE6]/70 dark:hover:bg-[#24272C] transition-colors"
          >
            <span className="text-sm sm:text-base font-bold tracking-tight truncate">
              Ｆ整備手帳α
            </span>
            <span
              className="font-mono text-[11px] font-medium text-[#5A5E66] dark:text-[#9AA1AC] tabular-nums shrink-0"
              title={`バージョン ${formatVersion(db.settings.versionTenths)}`}
            >
              {formatVersion(db.settings.versionTenths)}
            </span>
          </button>
        </div>

        {/* Zone 2: Unified Primary Navigation (Desktop/Tablet): カレンダー + 施設・什器・車両・船舶・他 */}
        <nav
          aria-label="カテゴリ切替"
          className="hidden md:flex items-center gap-4 lg:gap-5 h-full"
        >
          {(
            [
              { id: 'calendar', label: 'カレンダー', Icon: CalendarDays },
              { id: 'facilities', label: '施設', Icon: Building2 },
              { id: 'fixtures', label: '什器', Icon: Package },
              { id: 'vehicles', label: '車両', Icon: Car },
              { id: 'vessels', label: '船舶', Icon: Ship },
              { id: 'other', label: '他', Icon: MoreHorizontal },
            ] as { id: WorkspaceView; label: string; Icon: React.FC<{ className?: string }> }[]
          ).map(({ id, label, Icon }) => {
            const active = workspaceView === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigateToSection(id)}
                className={`h-full px-1 inline-flex items-center gap-1.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#2D5A7B] dark:border-[#5B96C2] text-[#1C1E21] dark:text-[#ECEEF0] font-semibold'
                    : 'border-transparent text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Current User + Sync Icon */}
        <div className="flex items-center gap-1 shrink-0">
          {effectiveUser && (
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              title={
                isPreviewingViewMode
                  ? `ログイン中: ${effectiveUser.displayName}（${actualIsDeveloper ? '開発者' : '管理者'} / ${
                      activeViewMode === 'admin' ? '管理者ビュー' : '利用者ビュー'
                    }表示中）`
                  : `ログイン中: ${effectiveUser.displayName}（${getAccessModeLabel(effectiveUser.accessMode)}）`
              }
              className="hidden lg:inline-flex items-center gap-1.5 h-8 px-2 rounded-lg text-[11px] font-medium text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] transition-colors whitespace-nowrap"
            >
              <span className="max-w-[120px] truncate">{effectiveUser.displayName}</span>
              <span
                className={`text-[10px] font-semibold ${
                  isDeveloper
                    ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                    : isAdminUser(effectiveUser)
                      ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                      : 'text-[#8E95A0] dark:text-[#7B818C]'
                }`}
              >
                {isPreviewingViewMode
                  ? activeViewMode === 'admin'
                    ? '管理者ビュー'
                    : '利用者ビュー'
                  : getAccessModeShortLabel(effectiveUser.accessMode)}
              </span>
            </button>
          )}
          {isDeveloper && (
            <button
              type="button"
              onClick={handleCopyGasCode}
              title={
                gasCodeCopied
                  ? 'GASコードをコピーしました'
                  : 'GASコードをコピー（開発者モード）'
              }
              aria-label="GASコードをコピー"
              className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] transition-colors focus-visible:outline-2 focus-visible:outline-[#2D5A7B] ${
                gasCodeCopied
                  ? 'text-[#2B6B4B] dark:text-[#5FB085] bg-[#EAF3EE] dark:bg-[#1E2E26]'
                  : 'text-[#5A5E66] dark:text-[#A6ACB5]'
              }`}
            >
              {gasCodeCopied ? (
                <Check className="w-[17px] h-[17px]" />
              ) : (
                <Code2 className="w-[17px] h-[17px]" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleManualPushSync}
            disabled={syncState === 'syncing'}
            title={
              syncState === 'syncing'
                ? '同期中...'
                : syncState === 'success'
                  ? '同期完了（クリックで同期）'
                  : syncState === 'error'
                    ? '同期エラー（クリックで再試行）'
                    : 'スプレッドシートへ同期'
            }
            aria-label={
              syncState === 'syncing'
                ? '同期中'
                : syncState === 'success'
                  ? '同期完了・再同期'
                  : '同期を開始'
            }
            className={`min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] disabled:opacity-70 transition-colors focus-visible:outline-2 focus-visible:outline-[#2D5A7B] ${
              syncState === 'syncing'
                ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                : syncState === 'success'
                  ? 'text-[#2B6B4B] dark:text-[#5FB085]'
                  : syncState === 'error'
                    ? 'text-[#C43E3E] dark:text-[#E06C6C]'
                    : 'text-[#5A5E66] dark:text-[#A6ACB5]'
            }`}
          >
            {syncState === 'success' ? (
              <CloudCheck className="w-[18px] h-[18px]" />
            ) : (
              <RefreshCw
                className={`w-[17px] h-[17px] ${syncState === 'syncing' ? 'animate-spin' : ''}`}
              />
            )}
          </button>
        </div>
      </header>


      {/* Main Responsive Shell: inner scroll container on mobile so top/bottom bars remain strictly pinned */}
      <div
        className="flex-1 min-h-0 min-w-0 w-full flex flex-col overflow-hidden md:overflow-visible"
        {...categoryListSwipe}
      >
      {workspaceView === 'calendar' ? (
        <CalendarHomeView
          adhocMaintenances={accessibleAdhocMaintenances}
          adhocMaintenanceProcesses={accessibleAdhocMaintenanceProcesses}
          inspectionLogs={accessibleInspectionLogs}
          inspectionLogDetails={accessibleInspectionLogDetails}
          assets={accessibleAssets}
          facilities={visibleFacilitiesForCalendar}
          fixtures={visibleFixturesForCalendar}
          otherItems={visibleOtherItemsForCalendar}
          staff={accessibleStaff}
          canViewHidden={isDeveloper}
          onSelectAdhoc={handleOpenAdhocItem}
          onSelectInspectionLog={handleOpenInspectionLog}
          onSelectAsset={(asset) => {
            if (asset.category === '船舶') {
              setSelectedVesselId(asset.id);
              navigateToSection('vessels', 'list');
            } else {
              setSelectedVehicleId(asset.id);
              navigateToSection('vehicles', 'list');
            }
          }}
          onSelectFacility={(fac) => {
            setSelectedFacilityId(fac.id);
            navigateToSection('facilities', 'list');
          }}
          onSelectFixture={(fx) => {
            setSelectedFixtureId(fx.id);
            navigateToSection('fixtures', 'list');
          }}
          onSelectOtherItem={(item) => {
            setSelectedOtherId(item.id);
            navigateToSection('other', 'list');
          }}
          onEditAdhoc={handleEditAdhocInModal}
          onEditInspectionLog={handleEditInspectionLogInModal}
          onEditAsset={(asset) => {
            setAssetModalCategory(asset.category);
            setEditingAsset(asset);
            setIsAssetModalOpen(true);
          }}
          onSaveAdhocProcess={handleSaveAdhocMaintenanceProcess}
          onDeleteAdhocProcess={handleDeleteAdhocMaintenanceProcess}
          onRescheduleEvent={handleRescheduleCalendarEvent}
          onNewMaintenance={handleOpenNewMaintenance}
          onOpenSection={(section, subTab) => navigateToSection(section, subTab)}
        />
      ) : workspaceView === 'facilities' ? (
        facilitySubTab === 'list' ? (
          <MasterCatalogView
            kind="facilities"
            facilities={db.facilities || []}
            fixtures={db.fixtures || []}
            otherItems={db.otherItems || []}
            adhocMaintenances={accessibleAdhocMaintenances}
            adhocMaintenanceDetails={accessibleAdhocMaintenanceDetails}
            adhocMaintenanceProcesses={accessibleAdhocMaintenanceProcesses}
            inspectionLogs={accessibleInspectionLogs}
            inspectionLogDetails={accessibleInspectionLogDetails}
            inspections={accessibleInspections}
            staff={accessibleStaff}
            allTargets={allTargetsForLookup}
            selectedTargetId={selectedFacilityId}
            onSelectTarget={setSelectedFacilityId}
            sheetTabName={resolvedSheetNames.facilities}
            canViewHidden={isDeveloper}
            facilityCategoryOptions={facilityCategoryOptions}
            fixtureCategoryOptions={fixtureCategoryOptions}
            fixtureLocationOptions={fixtureLocationOptions}
            otherCategoryOptions={otherCategoryOptions}
            otherLocationOptions={otherLocationOptions}
            onSaveFacility={handleSaveFacility}
            onDeleteFacility={handleDeleteFacility}
            onReorderFacilities={handleReorderFacilities}
            onSaveFixture={handleSaveFixture}
            onDeleteFixture={handleDeleteFixture}
            onReorderFixtures={handleReorderFixtures}
            onSaveOtherItem={handleSaveOtherItem}
            onDeleteOtherItem={handleDeleteOtherItem}
            onReorderOtherItems={handleReorderOtherItems}
            onOpenAdhoc={handleEditAdhocInModal}
            onCreateAdhocForTarget={(targetId) => handleCreateAdhocForTarget('facilities', targetId)}
            onSaveAdhocItem={handleSaveAdhocMaintenance}
            onSaveAdhocDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddAdhocDetails={handleBulkAddAdhocMaintenanceDetails}
            onDeleteAdhocDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveAdhocProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteAdhocProcess={handleDeleteAdhocMaintenanceProcess}
            onOpenAllAdhoc={() => setFacilitySubTab('adhoc')}
            onOpenInspectionLog={handleEditInspectionLogInModal}
            onCreateInspectionForTarget={(targetId) =>
              handleCreateInspectionForTarget('facilities', targetId)
            }
            onSaveInspectionDetail={handleSaveInspectionLogDetail}
            onDeleteInspectionDetail={handleDeleteInspectionLogDetail}
            onOpenAllInspectionLogs={() => setFacilitySubTab('inspection')}
            onAddInspectionItem={(targetId) => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(targetId);
              setIsInspectionModalOpen(true);
            }}
            onEditInspectionItem={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
            onQuickAddFiles={handleQuickAddCatalogFiles}
            onSetThumbnail={handleSetCatalogThumbnail}
            onSaveEditedImage={handleSaveEditedCatalogImage}
          />
        ) : facilitySubTab === 'inspection' ? (
          <InspectionLogsView
            logs={facilityScope.inspectionLogs}
            details={accessibleInspectionLogDetails}
            targets={allSelectableTargets}
            defaultTargetCategory="施設"
            staff={accessibleStaff}
            inspections={activeInspectionsForLogs}
            focusLogId={focusInspectionLogTarget?.id}
            focusNonce={focusInspectionLogTarget?.nonce}
            createNonce={createInspectionLogNonce}
            createTargetId={createInspectionLogTargetId}
            sheetTabNames={{
              logs: resolvedSheetNames.inspectionLogs,
              details: resolvedSheetNames.inspectionLogDetails,
            }}
            canViewHidden={isDeveloper}
            onSaveLog={handleSaveInspectionLog}
            onDeleteLog={handleDeleteInspectionLog}
            onReorderLogs={handleReorderInspectionLogs}
            onSaveDetail={handleSaveInspectionLogDetail}
            onBulkAddDetails={handleBulkAddInspectionLogDetails}
            onReorderDetails={handleReorderInspectionLogDetails}
            onDeleteDetail={handleDeleteInspectionLogDetail}
          />
        ) : facilitySubTab === 'adhoc' ? (
          <AdhocMaintenanceView
            items={facilityScope.adhoc}
            details={accessibleAdhocMaintenanceDetails}
            processes={accessibleAdhocMaintenanceProcesses}
            targets={allSelectableTargets}
            defaultTargetCategory="施設"
            staff={accessibleStaff}
            focusItemId={focusAdhocTarget?.id}
            focusNonce={focusAdhocTarget?.nonce}
            createNonce={createAdhocNonce}
            createTargetId={createAdhocTargetId}
            canViewHidden={isDeveloper}
            onSaveItem={handleSaveAdhocMaintenance}
            onDeleteItem={handleDeleteAdhocMaintenance}
            onReorderItems={handleReorderAdhocMaintenances}
            onSaveDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddDetails={handleBulkAddAdhocMaintenanceDetails}
            onReorderDetails={handleReorderAdhocMaintenanceDetails}
            onSaveEditedDetailImage={handleSaveEditedAdhocDetailImage}
            onDeleteDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteProcess={handleDeleteAdhocMaintenanceProcess}
          />
        ) : (
          <InspectionListView
            inspections={facilityScope.inspections}
            targets={allSelectableTargets}
            managedTimingOptions={inspectionTimingOptions}
            managedCategoryOptions={inspectionCategoryOptions}
            sheetTabName={resolvedSheetNames.inspections}
            canViewHidden={isDeveloper}
            onAddInspection={(defaultAssetId = '') => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(defaultAssetId || facilityScope.targets[0]?.id || '');
              setIsInspectionModalOpen(true);
            }}
            onEditInspection={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
            onReorderInspections={handleReorderInspections}
          />
        )
      ) : workspaceView === 'fixtures' ? (
        fixtureSubTab === 'list' ? (
          <MasterCatalogView
            kind="fixtures"
            facilities={db.facilities || []}
            fixtures={db.fixtures || []}
            otherItems={db.otherItems || []}
            adhocMaintenances={accessibleAdhocMaintenances}
            adhocMaintenanceDetails={accessibleAdhocMaintenanceDetails}
            adhocMaintenanceProcesses={accessibleAdhocMaintenanceProcesses}
            inspectionLogs={accessibleInspectionLogs}
            inspectionLogDetails={accessibleInspectionLogDetails}
            inspections={accessibleInspections}
            staff={accessibleStaff}
            allTargets={allTargetsForLookup}
            selectedTargetId={selectedFixtureId}
            onSelectTarget={setSelectedFixtureId}
            sheetTabName={resolvedSheetNames.fixtures}
            canViewHidden={isDeveloper}
            facilityCategoryOptions={facilityCategoryOptions}
            fixtureCategoryOptions={fixtureCategoryOptions}
            fixtureLocationOptions={fixtureLocationOptions}
            otherCategoryOptions={otherCategoryOptions}
            otherLocationOptions={otherLocationOptions}
            onSaveFacility={handleSaveFacility}
            onDeleteFacility={handleDeleteFacility}
            onReorderFacilities={handleReorderFacilities}
            onSaveFixture={handleSaveFixture}
            onDeleteFixture={handleDeleteFixture}
            onReorderFixtures={handleReorderFixtures}
            onSaveOtherItem={handleSaveOtherItem}
            onDeleteOtherItem={handleDeleteOtherItem}
            onReorderOtherItems={handleReorderOtherItems}
            onOpenAdhoc={handleEditAdhocInModal}
            onCreateAdhocForTarget={(targetId) => handleCreateAdhocForTarget('fixtures', targetId)}
            onSaveAdhocItem={handleSaveAdhocMaintenance}
            onSaveAdhocDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddAdhocDetails={handleBulkAddAdhocMaintenanceDetails}
            onDeleteAdhocDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveAdhocProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteAdhocProcess={handleDeleteAdhocMaintenanceProcess}
            onOpenAllAdhoc={() => setFixtureSubTab('adhoc')}
            onOpenInspectionLog={handleEditInspectionLogInModal}
            onCreateInspectionForTarget={(targetId) =>
              handleCreateInspectionForTarget('fixtures', targetId)
            }
            onSaveInspectionDetail={handleSaveInspectionLogDetail}
            onDeleteInspectionDetail={handleDeleteInspectionLogDetail}
            onOpenAllInspectionLogs={() => setFixtureSubTab('inspection')}
            onAddInspectionItem={(targetId) => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(targetId);
              setIsInspectionModalOpen(true);
            }}
            onEditInspectionItem={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
            onQuickAddFiles={handleQuickAddCatalogFiles}
            onSetThumbnail={handleSetCatalogThumbnail}
            onSaveEditedImage={handleSaveEditedCatalogImage}
          />
        ) : fixtureSubTab === 'inspection' ? (
          <InspectionLogsView
            logs={fixtureScope.inspectionLogs}
            details={accessibleInspectionLogDetails}
            targets={allSelectableTargets}
            defaultTargetCategory="什器"
            staff={accessibleStaff}
            inspections={activeInspectionsForLogs}
            focusLogId={focusInspectionLogTarget?.id}
            focusNonce={focusInspectionLogTarget?.nonce}
            createNonce={createInspectionLogNonce}
            createTargetId={createInspectionLogTargetId}
            sheetTabNames={{
              logs: resolvedSheetNames.inspectionLogs,
              details: resolvedSheetNames.inspectionLogDetails,
            }}
            canViewHidden={isDeveloper}
            onSaveLog={handleSaveInspectionLog}
            onDeleteLog={handleDeleteInspectionLog}
            onReorderLogs={handleReorderInspectionLogs}
            onSaveDetail={handleSaveInspectionLogDetail}
            onBulkAddDetails={handleBulkAddInspectionLogDetails}
            onReorderDetails={handleReorderInspectionLogDetails}
            onDeleteDetail={handleDeleteInspectionLogDetail}
          />
        ) : fixtureSubTab === 'adhoc' ? (
          <AdhocMaintenanceView
            items={fixtureScope.adhoc}
            details={accessibleAdhocMaintenanceDetails}
            processes={accessibleAdhocMaintenanceProcesses}
            targets={allSelectableTargets}
            defaultTargetCategory="什器"
            staff={accessibleStaff}
            focusItemId={focusAdhocTarget?.id}
            focusNonce={focusAdhocTarget?.nonce}
            createNonce={createAdhocNonce}
            createTargetId={createAdhocTargetId}
            canViewHidden={isDeveloper}
            onSaveItem={handleSaveAdhocMaintenance}
            onDeleteItem={handleDeleteAdhocMaintenance}
            onReorderItems={handleReorderAdhocMaintenances}
            onSaveDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddDetails={handleBulkAddAdhocMaintenanceDetails}
            onReorderDetails={handleReorderAdhocMaintenanceDetails}
            onSaveEditedDetailImage={handleSaveEditedAdhocDetailImage}
            onDeleteDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteProcess={handleDeleteAdhocMaintenanceProcess}
          />
        ) : (
          <InspectionListView
            inspections={fixtureScope.inspections}
            targets={allSelectableTargets}
            managedTimingOptions={inspectionTimingOptions}
            managedCategoryOptions={inspectionCategoryOptions}
            sheetTabName={resolvedSheetNames.inspections}
            canViewHidden={isDeveloper}
            onAddInspection={(defaultAssetId = '') => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(defaultAssetId || fixtureScope.targets[0]?.id || '');
              setIsInspectionModalOpen(true);
            }}
            onEditInspection={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
            onReorderInspections={handleReorderInspections}
          />
        )
      ) : workspaceView === 'vehicles' ? (
        vehicleSubTab === 'list' ? (
          <AssetMaintenanceView
            category="車両"
            assets={accessibleAssets}
            adhocMaintenances={accessibleAdhocMaintenances}
            adhocMaintenanceDetails={accessibleAdhocMaintenanceDetails}
            adhocMaintenanceProcesses={accessibleAdhocMaintenanceProcesses}
            inspectionLogs={accessibleInspectionLogs}
            inspectionLogDetails={accessibleInspectionLogDetails}
            inspections={accessibleInspections}
            staff={accessibleStaff}
            allTargets={allTargetsForLookup}
            selectedAssetId={selectedVehicleId}
            sheetTabName={resolvedSheetNames.vehicles}
            canViewHidden={isDeveloper}
            onSelectAsset={setSelectedVehicleId}
            onAddAsset={() => {
              setEditingAsset(null);
              setAssetModalCategory('車両');
              setIsAssetModalOpen(true);
            }}
            onEditAsset={(asset) => {
              setEditingAsset(asset);
              setAssetModalCategory(asset.category);
              setIsAssetModalOpen(true);
            }}
            onQuickAddAssetFiles={handleQuickAddAssetFiles}
            onSetAssetThumbnail={handleSetAssetThumbnail}
            onSaveEditedAssetImage={handleSaveEditedAssetImage}
            onReorderAssets={handleReorderAssets}
            onOpenAdhoc={handleEditAdhocInModal}
            onCreateAdhocForTarget={(targetId) => handleCreateAdhocForTarget('vehicles', targetId)}
            onSaveAdhocItem={handleSaveAdhocMaintenance}
            onSaveAdhocDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddAdhocDetails={handleBulkAddAdhocMaintenanceDetails}
            onDeleteAdhocDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveAdhocProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteAdhocProcess={handleDeleteAdhocMaintenanceProcess}
            onOpenAllAdhoc={() => setVehicleSubTab('adhoc')}
            onOpenInspectionLog={handleEditInspectionLogInModal}
            onCreateInspectionForTarget={(targetId) =>
              handleCreateInspectionForTarget('vehicles', targetId)
            }
            onSaveInspectionDetail={handleSaveInspectionLogDetail}
            onDeleteInspectionDetail={handleDeleteInspectionLogDetail}
            onOpenAllInspectionLogs={() => setVehicleSubTab('inspection')}
            onAddInspectionItem={(targetId) => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(targetId);
              setIsInspectionModalOpen(true);
            }}
            onEditInspectionItem={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
          />
        ) : vehicleSubTab === 'inspection' ? (
          <InspectionLogsView
            logs={vehicleScope.inspectionLogs}
            details={accessibleInspectionLogDetails}
            targets={allSelectableTargets}
            defaultTargetCategory="車両"
            staff={accessibleStaff}
            inspections={activeInspectionsForLogs}
            focusLogId={focusInspectionLogTarget?.id}
            focusNonce={focusInspectionLogTarget?.nonce}
            createNonce={createInspectionLogNonce}
            createTargetId={createInspectionLogTargetId}
            sheetTabNames={{
              logs: resolvedSheetNames.inspectionLogs,
              details: resolvedSheetNames.inspectionLogDetails,
            }}
            canViewHidden={isDeveloper}
            onSaveLog={handleSaveInspectionLog}
            onDeleteLog={handleDeleteInspectionLog}
            onReorderLogs={handleReorderInspectionLogs}
            onSaveDetail={handleSaveInspectionLogDetail}
            onBulkAddDetails={handleBulkAddInspectionLogDetails}
            onReorderDetails={handleReorderInspectionLogDetails}
            onDeleteDetail={handleDeleteInspectionLogDetail}
          />
        ) : vehicleSubTab === 'adhoc' ? (
          <AdhocMaintenanceView
            items={vehicleScope.adhoc}
            details={accessibleAdhocMaintenanceDetails}
            processes={accessibleAdhocMaintenanceProcesses}
            targets={allSelectableTargets}
            defaultTargetCategory="車両"
            staff={accessibleStaff}
            focusItemId={focusAdhocTarget?.id}
            focusNonce={focusAdhocTarget?.nonce}
            createNonce={createAdhocNonce}
            createTargetId={createAdhocTargetId}
            canViewHidden={isDeveloper}
            onSaveItem={handleSaveAdhocMaintenance}
            onDeleteItem={handleDeleteAdhocMaintenance}
            onReorderItems={handleReorderAdhocMaintenances}
            onSaveDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddDetails={handleBulkAddAdhocMaintenanceDetails}
            onReorderDetails={handleReorderAdhocMaintenanceDetails}
            onSaveEditedDetailImage={handleSaveEditedAdhocDetailImage}
            onDeleteDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteProcess={handleDeleteAdhocMaintenanceProcess}
          />
        ) : (
          <InspectionListView
            inspections={vehicleScope.inspections}
            targets={allSelectableTargets}
            managedTimingOptions={inspectionTimingOptions}
            managedCategoryOptions={inspectionCategoryOptions}
            sheetTabName={resolvedSheetNames.inspections}
            canViewHidden={isDeveloper}
            onAddInspection={(defaultAssetId = '') => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(defaultAssetId || vehicleScope.targets[0]?.id || '');
              setIsInspectionModalOpen(true);
            }}
            onEditInspection={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
            onReorderInspections={handleReorderInspections}
          />
        )
      ) : workspaceView === 'vessels' ? (
        vesselSubTab === 'list' ? (
          <AssetMaintenanceView
            category="船舶"
            assets={accessibleAssets}
            adhocMaintenances={accessibleAdhocMaintenances}
            adhocMaintenanceDetails={accessibleAdhocMaintenanceDetails}
            adhocMaintenanceProcesses={accessibleAdhocMaintenanceProcesses}
            inspectionLogs={accessibleInspectionLogs}
            inspectionLogDetails={accessibleInspectionLogDetails}
            inspections={accessibleInspections}
            staff={accessibleStaff}
            allTargets={allTargetsForLookup}
            selectedAssetId={selectedVesselId}
            sheetTabName={resolvedSheetNames.vessels}
            canViewHidden={isDeveloper}
            onSelectAsset={setSelectedVesselId}
            onAddAsset={() => {
              setEditingAsset(null);
              setAssetModalCategory('船舶');
              setIsAssetModalOpen(true);
            }}
            onEditAsset={(asset) => {
              setEditingAsset(asset);
              setAssetModalCategory(asset.category);
              setIsAssetModalOpen(true);
            }}
            onQuickAddAssetFiles={handleQuickAddAssetFiles}
            onSetAssetThumbnail={handleSetAssetThumbnail}
            onSaveEditedAssetImage={handleSaveEditedAssetImage}
            onReorderAssets={handleReorderAssets}
            onOpenAdhoc={handleEditAdhocInModal}
            onCreateAdhocForTarget={(targetId) => handleCreateAdhocForTarget('vessels', targetId)}
            onSaveAdhocItem={handleSaveAdhocMaintenance}
            onSaveAdhocDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddAdhocDetails={handleBulkAddAdhocMaintenanceDetails}
            onDeleteAdhocDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveAdhocProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteAdhocProcess={handleDeleteAdhocMaintenanceProcess}
            onOpenAllAdhoc={() => setVesselSubTab('adhoc')}
            onOpenInspectionLog={handleEditInspectionLogInModal}
            onCreateInspectionForTarget={(targetId) =>
              handleCreateInspectionForTarget('vessels', targetId)
            }
            onSaveInspectionDetail={handleSaveInspectionLogDetail}
            onDeleteInspectionDetail={handleDeleteInspectionLogDetail}
            onOpenAllInspectionLogs={() => setVesselSubTab('inspection')}
            onAddInspectionItem={(targetId) => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(targetId);
              setIsInspectionModalOpen(true);
            }}
            onEditInspectionItem={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
          />
        ) : vesselSubTab === 'inspection' ? (
          <InspectionLogsView
            logs={vesselScope.inspectionLogs}
            details={accessibleInspectionLogDetails}
            targets={allSelectableTargets}
            defaultTargetCategory="船舶"
            staff={accessibleStaff}
            inspections={activeInspectionsForLogs}
            focusLogId={focusInspectionLogTarget?.id}
            focusNonce={focusInspectionLogTarget?.nonce}
            createNonce={createInspectionLogNonce}
            createTargetId={createInspectionLogTargetId}
            sheetTabNames={{
              logs: resolvedSheetNames.inspectionLogs,
              details: resolvedSheetNames.inspectionLogDetails,
            }}
            canViewHidden={isDeveloper}
            onSaveLog={handleSaveInspectionLog}
            onDeleteLog={handleDeleteInspectionLog}
            onReorderLogs={handleReorderInspectionLogs}
            onSaveDetail={handleSaveInspectionLogDetail}
            onBulkAddDetails={handleBulkAddInspectionLogDetails}
            onReorderDetails={handleReorderInspectionLogDetails}
            onDeleteDetail={handleDeleteInspectionLogDetail}
          />
        ) : vesselSubTab === 'adhoc' ? (
          <AdhocMaintenanceView
            items={vesselScope.adhoc}
            details={accessibleAdhocMaintenanceDetails}
            processes={accessibleAdhocMaintenanceProcesses}
            targets={allSelectableTargets}
            defaultTargetCategory="船舶"
            staff={accessibleStaff}
            focusItemId={focusAdhocTarget?.id}
            focusNonce={focusAdhocTarget?.nonce}
            createNonce={createAdhocNonce}
            createTargetId={createAdhocTargetId}
            canViewHidden={isDeveloper}
            onSaveItem={handleSaveAdhocMaintenance}
            onDeleteItem={handleDeleteAdhocMaintenance}
            onReorderItems={handleReorderAdhocMaintenances}
            onSaveDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddDetails={handleBulkAddAdhocMaintenanceDetails}
            onReorderDetails={handleReorderAdhocMaintenanceDetails}
            onSaveEditedDetailImage={handleSaveEditedAdhocDetailImage}
            onDeleteDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteProcess={handleDeleteAdhocMaintenanceProcess}
          />
        ) : (
          <InspectionListView
            inspections={vesselScope.inspections}
            targets={allSelectableTargets}
            managedTimingOptions={inspectionTimingOptions}
            managedCategoryOptions={inspectionCategoryOptions}
            sheetTabName={resolvedSheetNames.inspections}
            canViewHidden={isDeveloper}
            onAddInspection={(defaultAssetId = '') => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(defaultAssetId || vesselScope.targets[0]?.id || '');
              setIsInspectionModalOpen(true);
            }}
            onEditInspection={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
            onReorderInspections={handleReorderInspections}
          />
        )
      ) : workspaceView === 'other' ? (
        otherSubTab === 'list' ? (
          <MasterCatalogView
            kind="other"
            facilities={db.facilities || []}
            fixtures={db.fixtures || []}
            otherItems={db.otherItems || []}
            adhocMaintenances={accessibleAdhocMaintenances}
            adhocMaintenanceDetails={accessibleAdhocMaintenanceDetails}
            adhocMaintenanceProcesses={accessibleAdhocMaintenanceProcesses}
            inspectionLogs={accessibleInspectionLogs}
            inspectionLogDetails={accessibleInspectionLogDetails}
            inspections={accessibleInspections}
            staff={accessibleStaff}
            allTargets={allTargetsForLookup}
            selectedTargetId={selectedOtherId}
            onSelectTarget={setSelectedOtherId}
            sheetTabName={resolvedSheetNames.otherItems}
            canViewHidden={isDeveloper}
            facilityCategoryOptions={facilityCategoryOptions}
            fixtureCategoryOptions={fixtureCategoryOptions}
            fixtureLocationOptions={fixtureLocationOptions}
            otherCategoryOptions={otherCategoryOptions}
            otherLocationOptions={otherLocationOptions}
            onSaveFacility={handleSaveFacility}
            onDeleteFacility={handleDeleteFacility}
            onReorderFacilities={handleReorderFacilities}
            onSaveFixture={handleSaveFixture}
            onDeleteFixture={handleDeleteFixture}
            onReorderFixtures={handleReorderFixtures}
            onSaveOtherItem={handleSaveOtherItem}
            onDeleteOtherItem={handleDeleteOtherItem}
            onReorderOtherItems={handleReorderOtherItems}
            onOpenAdhoc={handleEditAdhocInModal}
            onCreateAdhocForTarget={(targetId) => handleCreateAdhocForTarget('other', targetId)}
            onSaveAdhocItem={handleSaveAdhocMaintenance}
            onSaveAdhocDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddAdhocDetails={handleBulkAddAdhocMaintenanceDetails}
            onDeleteAdhocDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveAdhocProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteAdhocProcess={handleDeleteAdhocMaintenanceProcess}
            onOpenAllAdhoc={() => setOtherSubTab('adhoc')}
            onOpenInspectionLog={handleEditInspectionLogInModal}
            onCreateInspectionForTarget={(targetId) =>
              handleCreateInspectionForTarget('other', targetId)
            }
            onSaveInspectionDetail={handleSaveInspectionLogDetail}
            onDeleteInspectionDetail={handleDeleteInspectionLogDetail}
            onOpenAllInspectionLogs={() => setOtherSubTab('inspection')}
            onAddInspectionItem={(targetId) => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(targetId);
              setIsInspectionModalOpen(true);
            }}
            onEditInspectionItem={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
            onQuickAddFiles={handleQuickAddCatalogFiles}
            onSetThumbnail={handleSetCatalogThumbnail}
            onSaveEditedImage={handleSaveEditedCatalogImage}
          />
        ) : otherSubTab === 'inspection' ? (
          <InspectionLogsView
            logs={otherScope.inspectionLogs}
            details={accessibleInspectionLogDetails}
            targets={allSelectableTargets}
            defaultTargetCategory="他"
            staff={accessibleStaff}
            inspections={activeInspectionsForLogs}
            focusLogId={focusInspectionLogTarget?.id}
            focusNonce={focusInspectionLogTarget?.nonce}
            createNonce={createInspectionLogNonce}
            createTargetId={createInspectionLogTargetId}
            sheetTabNames={{
              logs: resolvedSheetNames.inspectionLogs,
              details: resolvedSheetNames.inspectionLogDetails,
            }}
            canViewHidden={isDeveloper}
            onSaveLog={handleSaveInspectionLog}
            onDeleteLog={handleDeleteInspectionLog}
            onReorderLogs={handleReorderInspectionLogs}
            onSaveDetail={handleSaveInspectionLogDetail}
            onBulkAddDetails={handleBulkAddInspectionLogDetails}
            onReorderDetails={handleReorderInspectionLogDetails}
            onDeleteDetail={handleDeleteInspectionLogDetail}
          />
        ) : otherSubTab === 'adhoc' ? (
          <AdhocMaintenanceView
            items={otherScope.adhoc}
            details={accessibleAdhocMaintenanceDetails}
            processes={accessibleAdhocMaintenanceProcesses}
            targets={allSelectableTargets}
            defaultTargetCategory="他"
            staff={accessibleStaff}
            focusItemId={focusAdhocTarget?.id}
            focusNonce={focusAdhocTarget?.nonce}
            createNonce={createAdhocNonce}
            createTargetId={createAdhocTargetId}
            canViewHidden={isDeveloper}
            onSaveItem={handleSaveAdhocMaintenance}
            onDeleteItem={handleDeleteAdhocMaintenance}
            onReorderItems={handleReorderAdhocMaintenances}
            onSaveDetail={handleSaveAdhocMaintenanceDetail}
            onBulkAddDetails={handleBulkAddAdhocMaintenanceDetails}
            onReorderDetails={handleReorderAdhocMaintenanceDetails}
            onSaveEditedDetailImage={handleSaveEditedAdhocDetailImage}
            onDeleteDetail={handleDeleteAdhocMaintenanceDetail}
            onSaveProcess={handleSaveAdhocMaintenanceProcess}
            onDeleteProcess={handleDeleteAdhocMaintenanceProcess}
          />
        ) : (
          <InspectionListView
            inspections={otherScope.inspections}
            targets={allSelectableTargets}
            managedTimingOptions={inspectionTimingOptions}
            managedCategoryOptions={inspectionCategoryOptions}
            sheetTabName={resolvedSheetNames.inspections}
            canViewHidden={isDeveloper}
            onAddInspection={(defaultAssetId = '') => {
              setEditingInspection(null);
              setInspectionDefaultAssetId(defaultAssetId || otherScope.targets[0]?.id || '');
              setIsInspectionModalOpen(true);
            }}
            onEditInspection={(item) => {
              setEditingInspection(item);
              setInspectionDefaultAssetId(item.assetId || '');
              setIsInspectionModalOpen(true);
            }}
            onReorderInspections={handleReorderInspections}
          />
        )
      ) : workspaceView === 'maintenance' ? (
        <AdhocMaintenanceView
          items={accessibleAdhocMaintenances}
          details={accessibleAdhocMaintenanceDetails}
          processes={accessibleAdhocMaintenanceProcesses}
          targets={allSelectableTargets}
          staff={accessibleStaff}
          focusItemId={focusAdhocTarget?.id}
          focusNonce={focusAdhocTarget?.nonce}
          createNonce={createAdhocNonce}
          canViewHidden={isDeveloper}
          onSaveItem={handleSaveAdhocMaintenance}
          onDeleteItem={handleDeleteAdhocMaintenance}
          onReorderItems={handleReorderAdhocMaintenances}
          onSaveDetail={handleSaveAdhocMaintenanceDetail}
          onBulkAddDetails={handleBulkAddAdhocMaintenanceDetails}
          onReorderDetails={handleReorderAdhocMaintenanceDetails}
          onSaveEditedDetailImage={handleSaveEditedAdhocDetailImage}
          onDeleteDetail={handleDeleteAdhocMaintenanceDetail}
          onSaveProcess={handleSaveAdhocMaintenanceProcess}
          onDeleteProcess={handleDeleteAdhocMaintenanceProcess}
        />
      ) : workspaceView === 'inspectionMaster' ? (
        <InspectionListView
          inspections={accessibleInspections}
          targets={allSelectableTargets}
          managedTimingOptions={inspectionTimingOptions}
          managedCategoryOptions={inspectionCategoryOptions}
          sheetTabName={resolvedSheetNames.inspections}
          canViewHidden={isDeveloper}
          onAddInspection={(defaultAssetId = '') => {
            setEditingInspection(null);
            setInspectionDefaultAssetId(defaultAssetId);
            setIsInspectionModalOpen(true);
          }}
          onEditInspection={(item) => {
            setEditingInspection(item);
            setInspectionDefaultAssetId(item.assetId || '');
            setIsInspectionModalOpen(true);
          }}
          onReorderInspections={handleReorderInspections}
        />
      ) : workspaceView === 'masterOptions' && isDeveloper ? (
        <MasterOptionsView
          masterOptions={effectiveMasterOptions}
          sheetName={resolvedSheetNames.masterOptions}
          onSaveOption={handleSaveMasterOption}
          onDeleteOption={handleDeleteMasterOption}
          onReorderGroup={handleReorderMasterOptions}
          onImportMissing={handleImportMissingMasterOptions}
        />
      ) : (
        <StaffManagementView
          staff={accessibleStaff}
          canViewHidden={isDeveloper}
          canManageAllStaff={isAdminOrDeveloper}
          canEditMember={canEditStaffMember}
          isOwnMember={isOwnStaffMember}
          onAddStaff={() => {
            if (!isAdminOrDeveloper) return;
            setEditingStaff(null);
            setIsStaffModalOpen(true);
          }}
          onEditStaff={(member) => {
            if (!canEditStaffMember(member)) return;
            setEditingStaff(member);
            setIsStaffModalOpen(true);
          }}
          onReorderStaff={isAdminOrDeveloper ? handleReorderStaff : undefined}
        />
      )}

      </div>

      {/* Smartphone Strictly Pinned Bottom Tab Bar (Horizontally scrollable: カレンダー・施設・什器・車両・船舶・他) */}
      <nav
        aria-label="モバイルナビゲーション"
        className="md:hidden shrink-0 w-full max-w-full z-30 bg-[#FAFAF8] dark:bg-[#181A1E] border-t border-[#E0E0DB] dark:border-[#2D3138] pb-safe shadow-[0_-1px_6px_rgba(0,0,0,0.06)]"
      >
        <div className="flex items-stretch h-14 w-full overflow-x-auto no-scrollbar touch-pan-x snap-x snap-proximity">
          {(
            [
              { id: 'calendar', label: 'カレンダー', Icon: CalendarDays },
              { id: 'facilities', label: '施設', Icon: Building2 },
              { id: 'fixtures', label: '什器', Icon: Package },
              { id: 'vehicles', label: '車両', Icon: Car },
              { id: 'vessels', label: '船舶', Icon: Ship },
              { id: 'other', label: '他', Icon: MoreHorizontal },
            ] as { id: WorkspaceView; label: string; Icon: React.FC<{ className?: string }> }[]
          ).map(({ id, label, Icon }) => {
            const active = workspaceView === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  bottomNavButtonRefs.current[id] = el;
                }}
                type="button"
                onClick={() => navigateToSection(id)}
                className={`relative shrink-0 min-w-[78px] flex-1 px-2 h-full snap-start flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium whitespace-nowrap transition-colors active:bg-[#EAEAE6]/70 dark:active:bg-[#24272C] ${
                  active
                    ? 'text-[#2D5A7B] dark:text-[#70A6CE] font-semibold'
                    : 'text-[#6A707A] dark:text-[#8E95A0]'
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-3 right-3 h-[2px] rounded-b bg-[#2D5A7B] dark:bg-[#5B96C2]"
                  />
                )}
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="leading-none">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Modals & Drawers */}
      <SettingsDrawer
        isOpen={isSettingsOpen}
        activeView={workspaceView}
        currentUser={effectiveUser}
        availableViewModes={availableViewModes}
        activeViewMode={activeViewMode}
        isPreviewingViewMode={isPreviewingViewMode}
        onChangeViewMode={
          availableViewModes.length > 1 ? (mode) => setPreviewViewMode(mode) : undefined
        }
        assets={accessibleAssets}
        facilityCount={accessibleFacilitiesCount}
        fixtureCount={accessibleFixturesCount}
        otherCount={accessibleOtherItemsCount}
        inspectionCount={accessibleInspectionsCount}
        staffCount={accessibleStaffCount}
        masterOptionsCount={accessibleMasterOptionsCount}
        settings={db.settings}
        mediaFolderId={runtimeConfig.mediaFolderId}
        isSyncing={syncState === 'syncing'}
        onClose={() => setIsSettingsOpen(false)}
        onLogout={handleLogout}
        onNavigateView={handleDrawerNavigate}
        onUpdateSettings={handleUpdateSettings}
        onPullFromSheet={handlePullFromSpreadsheet}
        onResolveDriveMedia={isDeveloper ? handleResolveDriveMedia : undefined}
        onRenameSheetTabs={isDeveloper ? handleRenameSheetTabs : undefined}
        onOpenSpreadsheetImport={isDeveloper ? () => setIsSpreadsheetImportOpen(true) : undefined}
      />

      {isDeveloper && (
        <SpreadsheetImportModal
          isOpen={isSpreadsheetImportOpen}
          existingAssets={db.assets || []}
          existingInspections={db.inspections || []}
          existingStaff={db.staff || []}
          onClose={() => setIsSpreadsheetImportOpen(false)}
          onCommitImport={handleCommitSpreadsheetImport}
        />
      )}

      <AssetModal
        isOpen={isAssetModalOpen}
        defaultCategory={assetModalCategory}
        asset={editingAsset}
        canManageHidden={isDeveloper}
        onClose={() => {
          setIsAssetModalOpen(false);
          setEditingAsset(null);
        }}
        onSave={handleSaveAsset}
        onDelete={handleDeleteAsset}
      />

      <StaffModal
        isOpen={isStaffModalOpen}
        staff={editingStaff}
        existingStaff={db.staff || []}
        responsibilityOptions={staffResponsibilityOptions}
        canManageHidden={isDeveloper}
        canAssignDeveloper={isDeveloper}
        canDeleteStaff={isAdminOrDeveloper}
        canEditAuthority={isAdminOrDeveloper}
        onClose={() => {
          setIsStaffModalOpen(false);
          setEditingStaff(null);
        }}
        onSave={handleSaveStaff}
        onDelete={handleDeleteStaff}
      />

      <InspectionItemModal
        isOpen={isInspectionModalOpen}
        item={editingInspection}
        targets={allSelectableTargets}
        defaultAssetId={inspectionDefaultAssetId}
        timingOptions={inspectionTimingOptions}
        categoryOptions={inspectionCategoryOptions}
        canManageHidden={isDeveloper}
        onClose={() => {
          setIsInspectionModalOpen(false);
          setEditingInspection(null);
        }}
        onSave={handleSaveInspection}
        onDelete={handleDeleteInspection}
      />

      <InspectionLogModal
        isOpen={isQuickInspectionLogModalOpen}
        log={editingQuickInspectionLog}
        existingLogs={db.inspectionLogs || []}
        targets={allSelectableTargets}
        defaultTargetCategory={quickInspectionLogCategory}
        defaultTargetId={quickInspectionLogTargetId}
        staff={accessibleStaff}
        linkedDetailCount={
          editingQuickInspectionLog
            ? (db.inspectionLogDetails || []).filter(
                (d) =>
                  !d.hidden &&
                  (d.inspectionLogId || '').trim().toLowerCase() ===
                    editingQuickInspectionLog.id.trim().toLowerCase()
              ).length
            : 0
        }
        canManageHidden={isDeveloper}
        onClose={() => {
          setIsQuickInspectionLogModalOpen(false);
          setEditingQuickInspectionLog(null);
          setQuickInspectionLogTargetId(null);
        }}
        onSave={(saved, isNew) => {
          handleSaveInspectionLog(saved, isNew);
          setIsQuickInspectionLogModalOpen(false);
          setEditingQuickInspectionLog(null);
          setQuickInspectionLogTargetId(null);
        }}
        onDelete={(logId) => {
          handleDeleteInspectionLog(logId);
          setIsQuickInspectionLogModalOpen(false);
          setEditingQuickInspectionLog(null);
          setQuickInspectionLogTargetId(null);
        }}
      />

      <AdhocMaintenanceModal
        isOpen={isQuickAdhocModalOpen}
        item={editingQuickAdhoc}
        itemDetails={
          editingQuickAdhoc
            ? (db.adhocMaintenanceDetails || []).filter(
                (d) =>
                  !d.hidden &&
                  (d.adhocMaintenanceId || '').trim().toLowerCase() ===
                    editingQuickAdhoc.id.trim().toLowerCase()
              )
            : []
        }
        existingItems={db.adhocMaintenances || []}
        targets={allSelectableTargets}
        defaultTargetCategory={quickAdhocCategory}
        defaultTargetId={quickAdhocTargetId}
        staff={accessibleStaff}
        canManageHidden={isDeveloper}
        onClose={() => {
          setIsQuickAdhocModalOpen(false);
          setEditingQuickAdhoc(null);
          setQuickAdhocTargetId(null);
        }}
        onSave={(saved, isNew) => {
          handleSaveAdhocMaintenance(saved, isNew);
          setIsQuickAdhocModalOpen(false);
          setEditingQuickAdhoc(null);
          setQuickAdhocTargetId(null);
        }}
        onDelete={(itemId) => {
          handleDeleteAdhocMaintenance(itemId);
          setIsQuickAdhocModalOpen(false);
          setEditingQuickAdhoc(null);
          setQuickAdhocTargetId(null);
        }}
      />

      <OfflineIndicator />

      {/* Quiet matte toast notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-[calc(4.25rem+env(safe-area-inset-bottom,0px))] md:bottom-5 left-3 right-3 md:left-auto md:right-4 z-50 px-4 py-2.5 rounded-lg bg-[#1C1E21] dark:bg-[#ECEEF0] text-white dark:text-[#141517] text-xs font-medium text-center md:text-left shadow-md"
        >
          {toast}
        </div>
      )}
    </div>
    </TablePrefsProvider>
  );
}

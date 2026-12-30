import {
  sanitizeSheetHeaderOverrides,
  sanitizeSheetIds,
} from '../config/spreadsheetSchema';
import {
  APP_VERSION_TENTHS,
  createInitialDatabase,
  DEFAULT_DRIVE_FOLDER_ID,
  DEFAULT_SETTINGS,
  DEFAULT_SPREADSHEET_URL,
  extractOptionalDriveFolderId,
  SECRET_ENV_CONFIG,
} from '../data/initialData';
import {
  AdhocMaintenance,
  AdhocMaintenanceDetail,
  AdhocMaintenanceProcess,
  AdhocProcessStatus,
  FacilityItem,
  FixtureItem,
  formatInspectionAssetIds,
  InspectionLog,
  InspectionLogDetail,
  normalizeStaffAuthority,
  OtherEquipmentItem,
  parseInspectionAssetIds,
  resolveSheetNames,
  SeibiDatabase,
} from '../types';
import { migrateAdhocBeforePhotosToDetails } from '../utils/adhocMigration';
import { normalizePartialDriveUrl } from '../utils/driveUrl';
import { fillMissingStaffKana } from '../utils/japaneseKana';

const DB_NAME = 'seibi_techo_idb_v1';
const DB_VERSION = 1;
const STORE_STATE = 'app_state';
const STORE_MEDIA = 'media_blobs';
const STATE_KEY = 'primary_db';
const DEVICE_UNLOCK_KEY = 'device_unlocked_v1';
const LOCAL_BOOT_KEY = 'seibi_techo_boot_prefs';
const LOCAL_DEVICE_UNLOCK_KEY = 'seibi_techo_device_unlocked_v1';

export interface StoredMediaRecord {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  blob: Blob;
  createdAt: string;
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) {
        db.createObjectStore(STORE_STATE);
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error);
    };
  });
  return cachedDbPromise;
}

export async function isDeviceUnlocked(): Promise<boolean> {
  try {
    if (localStorage.getItem(LOCAL_DEVICE_UNLOCK_KEY) === '1') {
      return true;
    }
  } catch {
    // Ignore localStorage restrictions
  }
  try {
    const db = await openDB();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(STORE_STATE, 'readonly');
      const req = tx.objectStore(STORE_STATE).get(DEVICE_UNLOCK_KEY);
      req.onsuccess = () => resolve(req.result === true);
      req.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function markDeviceUnlocked(): Promise<void> {
  try {
    localStorage.setItem(LOCAL_DEVICE_UNLOCK_KEY, '1');
  } catch {
    // Ignore
  }
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_STATE, 'readwrite');
      const req = tx.objectStore(STORE_STATE).put(true, DEVICE_UNLOCK_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

export function saveBootPrefs(theme: string, textSize: string) {
  try {
    localStorage.setItem(LOCAL_BOOT_KEY, JSON.stringify({ theme, textSize }));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function loadBootPrefs(): { theme?: string; textSize?: string } {
  try {
    const raw = localStorage.getItem(LOCAL_BOOT_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export async function loadDatabase(): Promise<SeibiDatabase> {
  try {
    const db = await openDB();
    return await new Promise<SeibiDatabase>((resolve) => {
      const tx = db.transaction(STORE_STATE, 'readonly');
      const store = tx.objectStore(STORE_STATE);
      const req = store.get(STATE_KEY);
      req.onsuccess = () => {
        const result = req.result as Partial<SeibiDatabase> | undefined;
        const hasValidData = Boolean(
          result &&
            (Array.isArray(result.assets) ||
              Array.isArray(result.adhocMaintenances) ||
              Array.isArray(result.facilities) ||
              Array.isArray(result.staff))
        );
        if (result && hasValidData) {
          const savedSettings = result.settings || ({} as Partial<SeibiDatabase['settings']>);
          const migratedSheetNames = savedSettings.sheetNames
            ? {
                ...savedSettings.sheetNames,
                adhocMaintenances:
                  savedSettings.sheetNames.adhocMaintenances === '臨時整備'
                    ? '整備'
                    : savedSettings.sheetNames.adhocMaintenances,
                adhocMaintenanceDetails:
                  savedSettings.sheetNames.adhocMaintenanceDetails === '臨時整備詳細'
                    ? '整備詳細'
                    : savedSettings.sheetNames.adhocMaintenanceDetails,
              }
            : undefined;
          resolve({
            schemaVersion: 1,
            updatedAt: result.updatedAt || new Date().toISOString(),
            settings: {
              ...DEFAULT_SETTINGS,
              ...savedSettings,
              versionTenths: Math.max(
                APP_VERSION_TENTHS,
                Number(savedSettings.versionTenths || APP_VERSION_TENTHS)
              ),
              gasWebAppUrl:
                SECRET_ENV_CONFIG.gasWebAppUrl.trim() || savedSettings.gasWebAppUrl?.trim() || '',
              spreadsheetUrl:
                SECRET_ENV_CONFIG.spreadsheetUrl.trim() ||
                savedSettings.spreadsheetUrl?.trim() ||
                DEFAULT_SPREADSHEET_URL,
              driveFolderId:
                extractOptionalDriveFolderId(SECRET_ENV_CONFIG.driveFolderId) ||
                savedSettings.driveFolderId?.trim() ||
                DEFAULT_DRIVE_FOLDER_ID,
              sheetNames: resolveSheetNames(migratedSheetNames),
              sheetIds: sanitizeSheetIds(savedSettings.sheetIds),
              sheetHeaderOverrides: sanitizeSheetHeaderOverrides(savedSettings.sheetHeaderOverrides),
              spreadsheetName:
                typeof savedSettings.spreadsheetName === 'string' && savedSettings.spreadsheetName.trim()
                  ? savedSettings.spreadsheetName.trim()
                  : undefined,
            },
            assets: Array.isArray(result.assets)
              ? result.assets.map((a) => {
                  const mv = (a as { meterValue?: unknown }).meterValue;
                  const parsedMeter =
                    mv !== undefined && mv !== null && mv !== '' && !Number.isNaN(Number(mv))
                      ? Number(mv)
                      : undefined;
                  return {
                    id: a.id,
                    category: a.category === '船舶' ? '船舶' : '車両',
                    name: a.name || '',
                    nickname: typeof a.nickname === 'string' && a.nickname.trim() ? a.nickname.trim() : undefined,
                    registrationNo: a.registrationNo || '',
                    model: a.model || '',
                    meterValue: parsedMeter,
                    nextInspectionDate: a.nextInspectionDate || '',
                    registeredDate: a.registeredDate || '',
                    hidden: Boolean(a.hidden),
                    thumbnailMediaId: a.thumbnailMediaId || undefined,
                    thumbnailUrl:
                      normalizePartialDriveUrl(a.thumbnailUrl, { preferThumbnail: true }) ||
                      undefined,
                    attachments: Array.isArray(a.attachments) ? a.attachments : [],
                    memo: a.memo || '',
                    createdAt: a.createdAt || new Date().toISOString(),
                    updatedAt: a.updatedAt || new Date().toISOString(),
                  };
                })
              : createInitialDatabase().assets,
            staff: Array.isArray(result.staff)
              ? result.staff.map((s) => {
                  const status =
                    s.employmentStatus === '休職' || s.employmentStatus === '退職'
                      ? s.employmentStatus
                      : '在籍';
                  return fillMissingStaffKana({
                    id: s.id,
                    employmentStatus: status,
                    lastName: typeof s.lastName === 'string' ? s.lastName : '',
                    firstName: typeof s.firstName === 'string' ? s.firstName : '',
                    lastNameKana: typeof s.lastNameKana === 'string' ? s.lastNameKana.trim() : '',
                    firstNameKana:
                      typeof s.firstNameKana === 'string' ? s.firstNameKana.trim() : '',
                    department: typeof s.department === 'string' ? s.department.trim() : '',
                    employeeNumber:
                      typeof s.employeeNumber === 'string' ? s.employeeNumber.trim() : '',
                    password:
                      typeof s.password === 'string' && s.password.trim()
                        ? s.password.trim()
                        : undefined,
                    role: typeof s.role === 'string' ? s.role : '',
                    authority: normalizeStaffAuthority(s.authority),
                    responsibility: typeof s.responsibility === 'string' ? s.responsibility : '',
                    qrCode:
                      typeof s.qrCode === 'string' && s.qrCode.trim()
                        ? s.qrCode.trim()
                        : undefined,
                    photoMediaId: s.photoMediaId || undefined,
                    photoUrl: s.photoUrl || undefined,
                    email: typeof s.email === 'string' ? s.email : '',
                    lineId: typeof s.lineId === 'string' ? s.lineId : '',
                    hidden: Boolean(s.hidden),
                    tablePrefs:
                      typeof s.tablePrefs === 'string' && s.tablePrefs.trim()
                        ? s.tablePrefs.trim()
                        : undefined,
                    createdAt: s.createdAt || new Date().toISOString(),
                    updatedAt: s.updatedAt || new Date().toISOString(),
                  });
                })
              : createInitialDatabase().staff,
            inspections: Array.isArray(result.inspections)
              ? result.inspections.map((item) => ({
                  id: item.id,
                  timing: typeof item.timing === 'string' ? item.timing : '',
                  assetId:
                    typeof item.assetId === 'string'
                      ? formatInspectionAssetIds(parseInspectionAssetIds(item.assetId))
                      : undefined,
                  category: typeof item.category === 'string' ? item.category : '',
                  title: typeof item.title === 'string' ? item.title : '',
                  content: typeof item.content === 'string' ? item.content : '',
                  checkPoint: typeof item.checkPoint === 'string' ? item.checkPoint : '',
                  diagramMediaId: item.diagramMediaId || undefined,
                  diagramUrl:
                    typeof item.diagramUrl === 'string' && item.diagramUrl.trim()
                      ? normalizePartialDriveUrl(item.diagramUrl, { preferThumbnail: true }) ||
                        item.diagramUrl.trim()
                      : undefined,
                  referenceMediaId: item.referenceMediaId || undefined,
                  referenceUrl:
                    typeof item.referenceUrl === 'string' && item.referenceUrl.trim()
                      ? normalizePartialDriveUrl(item.referenceUrl, { preferThumbnail: true }) ||
                        item.referenceUrl.trim()
                      : undefined,
                  remarks: typeof item.remarks === 'string' ? item.remarks : '',
                  hidden: Boolean(item.hidden),
                  createdAt: item.createdAt || new Date().toISOString(),
                  updatedAt: item.updatedAt || new Date().toISOString(),
                }))
              : createInitialDatabase().inspections,
            inspectionLogs: Array.isArray(result.inspectionLogs)
              ? result.inspectionLogs.map((log): InspectionLog => ({
                  id: log.id,
                  date: typeof log.date === 'string' ? log.date : '',
                  setType: log.setType === '定期点検' ? '定期点検' : '日常点検',
                  assetId: typeof log.assetId === 'string' && log.assetId.trim() ? log.assetId.trim() : undefined,
                  assetName: typeof log.assetName === 'string' && log.assetName.trim() ? log.assetName.trim() : undefined,
                  staffId: typeof log.staffId === 'string' && log.staffId.trim() ? log.staffId.trim() : undefined,
                  assignee: typeof log.assignee === 'string' && log.assignee.trim() ? log.assignee.trim() : undefined,
                  remarks: typeof log.remarks === 'string' ? log.remarks : '',
                  hidden: Boolean(log.hidden),
                  createdAt: log.createdAt || new Date().toISOString(),
                  updatedAt: log.updatedAt || new Date().toISOString(),
                }))
              : createInitialDatabase().inspectionLogs,
            inspectionLogDetails: Array.isArray(result.inspectionLogDetails)
              ? result.inspectionLogDetails.map((d): InspectionLogDetail => ({
                  id: d.id,
                  inspectionLogId: typeof d.inspectionLogId === 'string' ? d.inspectionLogId : '',
                  inspectionItemId:
                    typeof d.inspectionItemId === 'string' && d.inspectionItemId.trim()
                      ? d.inspectionItemId.trim()
                      : undefined,
                  title: typeof d.title === 'string' ? d.title : '',
                  result: typeof d.result === 'string' ? d.result : '',
                  condition: typeof d.condition === 'string' ? d.condition : '',
                  work: typeof d.work === 'string' ? d.work : '',
                  photoMediaId: d.photoMediaId || undefined,
                  photoUrl: d.photoUrl || undefined,
                  plannedMaintenanceDate:
                    typeof d.plannedMaintenanceDate === 'string' ? d.plannedMaintenanceDate : '',
                  remarks: typeof d.remarks === 'string' ? d.remarks : '',
                  hidden: Boolean(d.hidden),
                  createdAt: d.createdAt || new Date().toISOString(),
                  updatedAt: d.updatedAt || new Date().toISOString(),
                }))
              : createInitialDatabase().inspectionLogDetails,
            ...(() => {
              const rawAdhocItems: AdhocMaintenance[] = Array.isArray(result.adhocMaintenances)
                ? result.adhocMaintenances.map((a): AdhocMaintenance => ({
                    id: a.id,
                    status: typeof a.status === 'string' ? a.status : '',
                    assetId:
                      typeof a.assetId === 'string' && a.assetId.trim()
                        ? a.assetId.trim()
                        : undefined,
                    assetName:
                      typeof a.assetName === 'string' && a.assetName.trim()
                        ? a.assetName.trim()
                        : undefined,
                    beforePhotoMediaId: a.beforePhotoMediaId || undefined,
                    beforePhotoUrl:
                      normalizePartialDriveUrl(a.beforePhotoUrl, { preferThumbnail: true }) ||
                      undefined,
                    location: typeof a.location === 'string' ? a.location : '',
                    condition: typeof a.condition === 'string' ? a.condition : '',
                    findings: typeof a.findings === 'string' ? a.findings : '',
                    foundDate: typeof a.foundDate === 'string' ? a.foundDate : '',
                    discovererStaffId:
                      typeof a.discovererStaffId === 'string' && a.discovererStaffId.trim()
                        ? a.discovererStaffId.trim()
                        : undefined,
                    discoverer:
                      typeof a.discoverer === 'string' && a.discoverer.trim()
                        ? a.discoverer.trim()
                        : undefined,
                    abnormalityEmail:
                      typeof a.abnormalityEmail === 'string' ? a.abnormalityEmail : '',
                    abnormalityReport:
                      typeof a.abnormalityReport === 'string' ? a.abnormalityReport : '',
                    maintenanceSchedule:
                      typeof a.maintenanceSchedule === 'string' ? a.maintenanceSchedule : '',
                    maintenanceStartDate:
                      typeof a.maintenanceStartDate === 'string' && a.maintenanceStartDate.trim()
                        ? a.maintenanceStartDate.trim()
                        : undefined,
                    maintenanceEndDate:
                      typeof a.maintenanceEndDate === 'string' && a.maintenanceEndDate.trim()
                        ? a.maintenanceEndDate.trim()
                        : undefined,
                    plannedWorkDays:
                      (a as { plannedWorkDays?: unknown }).plannedWorkDays !== undefined &&
                      (a as { plannedWorkDays?: unknown }).plannedWorkDays !== null &&
                      (a as { plannedWorkDays?: unknown }).plannedWorkDays !== '' &&
                      !Number.isNaN(Number((a as { plannedWorkDays?: unknown }).plannedWorkDays))
                        ? Number((a as { plannedWorkDays?: unknown }).plannedWorkDays)
                        : undefined,
                    maintenancePlace:
                      typeof a.maintenancePlace === 'string' ? a.maintenancePlace : '',
                    assigneeStaffId:
                      typeof a.assigneeStaffId === 'string' && a.assigneeStaffId.trim()
                        ? a.assigneeStaffId.trim()
                        : undefined,
                    assignee:
                      typeof a.assignee === 'string' && a.assignee.trim()
                        ? a.assignee.trim()
                        : undefined,
                    workContent: typeof a.workContent === 'string' ? a.workContent : '',
                    reviewerStaffId:
                      typeof a.reviewerStaffId === 'string' && a.reviewerStaffId.trim()
                        ? a.reviewerStaffId.trim()
                        : undefined,
                    reviewer:
                      typeof a.reviewer === 'string' && a.reviewer.trim()
                        ? a.reviewer.trim()
                        : undefined,
                    completedDate: typeof a.completedDate === 'string' ? a.completedDate : '',
                    remarks: typeof a.remarks === 'string' ? a.remarks : '',
                    maintenanceEmail:
                      typeof a.maintenanceEmail === 'string' ? a.maintenanceEmail : '',
                    maintenanceReport:
                      typeof a.maintenanceReport === 'string' ? a.maintenanceReport : '',
                    oneWord: typeof a.oneWord === 'string' ? a.oneWord : '',
                    hidden: Boolean(a.hidden),
                    createdAt: a.createdAt || new Date().toISOString(),
                    updatedAt: a.updatedAt || new Date().toISOString(),
                  }))
                : createInitialDatabase().adhocMaintenances;
              const rawAdhocDetails: AdhocMaintenanceDetail[] = Array.isArray(
                result.adhocMaintenanceDetails
              )
                ? result.adhocMaintenanceDetails.map((d, idx): AdhocMaintenanceDetail => {
                    const ord = Number(d.displayOrder);
                    return {
                      id: d.id,
                      adhocMaintenanceId:
                        typeof d.adhocMaintenanceId === 'string' ? d.adhocMaintenanceId : '',
                      mediaId: d.mediaId || undefined,
                      mediaUrl:
                        normalizePartialDriveUrl(d.mediaUrl, { mimeType: d.mediaMimeType }) ||
                        undefined,
                      mediaName:
                        typeof d.mediaName === 'string' && d.mediaName.trim()
                          ? d.mediaName.trim()
                          : undefined,
                      mediaMimeType:
                        typeof d.mediaMimeType === 'string' && d.mediaMimeType.trim()
                          ? d.mediaMimeType.trim()
                          : undefined,
                      displayOrder: Number.isFinite(ord) && ord > 0 ? ord : idx + 1,
                      timing: typeof d.timing === 'string' ? d.timing : '',
                      remarks: typeof d.remarks === 'string' ? d.remarks : '',
                      hidden: Boolean(d.hidden),
                      createdAt: d.createdAt || new Date().toISOString(),
                      updatedAt: d.updatedAt || new Date().toISOString(),
                    };
                  })
                : createInitialDatabase().adhocMaintenanceDetails;
              const migrated = migrateAdhocBeforePhotosToDetails(rawAdhocItems, rawAdhocDetails);
              const rawAdhocProcesses: AdhocMaintenanceProcess[] = Array.isArray(
                result.adhocMaintenanceProcesses
              )
                ? result.adhocMaintenanceProcesses.map((p, idx): AdhocMaintenanceProcess => {
                    const ord = Number(p.displayOrder);
                    const statusVal: AdhocProcessStatus =
                      p.status === '進行中' || p.status === '完了' || p.status === '保留'
                        ? p.status
                        : '未着手';
                    const startDate = typeof p.startDate === 'string' ? p.startDate.trim() : '';
                    const endDate = typeof p.endDate === 'string' ? p.endDate.trim() : startDate;
                    return {
                      id: p.id,
                      adhocMaintenanceId:
                        typeof p.adhocMaintenanceId === 'string' ? p.adhocMaintenanceId : '',
                      displayOrder: Number.isFinite(ord) && ord > 0 ? ord : idx + 1,
                      workContent: typeof p.workContent === 'string' ? p.workContent : '',
                      startDate,
                      endDate: endDate || startDate,
                      status: statusVal,
                      assigneeStaffId:
                        typeof p.assigneeStaffId === 'string' && p.assigneeStaffId.trim()
                          ? p.assigneeStaffId.trim()
                          : undefined,
                      assignee:
                        typeof p.assignee === 'string' && p.assignee.trim()
                          ? p.assignee.trim()
                          : undefined,
                      linkedProcessIds: (() => {
                        const rawLinks = Array.isArray(p.linkedProcessIds)
                          ? p.linkedProcessIds
                          : typeof (p as unknown as { linkedProcessIds?: unknown }).linkedProcessIds === 'string'
                            ? String((p as unknown as { linkedProcessIds?: unknown }).linkedProcessIds).split(/[,、;\n]+/)
                            : [];
                        const cleaned = Array.from(
                          new Set(
                            rawLinks
                              .map((id) => (typeof id === 'string' ? id.trim() : ''))
                              .filter((id) => Boolean(id) && id !== p.id)
                          )
                        );
                        return cleaned.length > 0 ? cleaned : undefined;
                      })(),
                      memo: typeof p.memo === 'string' ? p.memo : '',
                      hidden: Boolean(p.hidden),
                      createdAt: p.createdAt || new Date().toISOString(),
                      updatedAt: p.updatedAt || new Date().toISOString(),
                    };
                  })
                : [];
              return {
                adhocMaintenances: migrated.items,
                adhocMaintenanceDetails: migrated.details,
                adhocMaintenanceProcesses: rawAdhocProcesses,
              };
            })(),
            facilities: Array.isArray(result.facilities)
              ? result.facilities.map((f): FacilityItem => ({
                  id: f.id,
                  name: typeof f.name === 'string' ? f.name : '',
                  category: typeof f.category === 'string' ? f.category : '',
                  location: typeof f.location === 'string' ? f.location : '',
                  status: typeof f.status === 'string' ? f.status : '良好',
                  manager: typeof f.manager === 'string' ? f.manager : '',
                  lastCheckedDate: typeof f.lastCheckedDate === 'string' ? f.lastCheckedDate : '',
                  nextCheckDate: typeof f.nextCheckDate === 'string' ? f.nextCheckDate : '',
                  hidden: Boolean(f.hidden),
                  thumbnailMediaId: f.thumbnailMediaId || undefined,
                  thumbnailUrl:
                    normalizePartialDriveUrl(f.thumbnailUrl, { preferThumbnail: true }) ||
                    undefined,
                  attachments: Array.isArray(f.attachments) ? f.attachments : [],
                  remarks: typeof f.remarks === 'string' ? f.remarks : '',
                  createdAt: f.createdAt || new Date().toISOString(),
                  updatedAt: f.updatedAt || new Date().toISOString(),
                }))
              : createInitialDatabase().facilities,
            fixtures: Array.isArray(result.fixtures)
              ? result.fixtures.map((item): FixtureItem => {
                  const qty = (item as { quantity?: unknown }).quantity;
                  const parsedQty =
                    qty !== undefined && qty !== null && qty !== '' && !Number.isNaN(Number(qty))
                      ? Number(qty)
                      : undefined;
                  return {
                    id: item.id,
                    name: typeof item.name === 'string' ? item.name : '',
                    category: typeof item.category === 'string' ? item.category : '',
                    quantity: parsedQty,
                    location: typeof item.location === 'string' ? item.location : '',
                    condition: typeof item.condition === 'string' ? item.condition : '良好',
                    spec: typeof item.spec === 'string' ? item.spec : '',
                    lastCheckedDate:
                      typeof item.lastCheckedDate === 'string' ? item.lastCheckedDate : '',
                    hidden: Boolean(item.hidden),
                    thumbnailMediaId: item.thumbnailMediaId || undefined,
                    thumbnailUrl:
                      normalizePartialDriveUrl(item.thumbnailUrl, { preferThumbnail: true }) ||
                      undefined,
                    attachments: Array.isArray(item.attachments) ? item.attachments : [],
                    remarks: typeof item.remarks === 'string' ? item.remarks : '',
                    createdAt: item.createdAt || new Date().toISOString(),
                    updatedAt: item.updatedAt || new Date().toISOString(),
                  };
                })
              : createInitialDatabase().fixtures,
            otherItems: Array.isArray(result.otherItems)
              ? result.otherItems.map((o): OtherEquipmentItem => ({
                  id: o.id,
                  name: typeof o.name === 'string' ? o.name : '',
                  category: typeof o.category === 'string' ? o.category : '',
                  location: typeof o.location === 'string' ? o.location : '',
                  status: typeof o.status === 'string' ? o.status : '良好',
                  manager: typeof o.manager === 'string' ? o.manager : '',
                  lastCheckedDate: typeof o.lastCheckedDate === 'string' ? o.lastCheckedDate : '',
                  nextCheckDate: typeof o.nextCheckDate === 'string' ? o.nextCheckDate : '',
                  hidden: Boolean(o.hidden),
                  thumbnailMediaId: o.thumbnailMediaId || undefined,
                  thumbnailUrl:
                    normalizePartialDriveUrl(o.thumbnailUrl, { preferThumbnail: true }) ||
                    undefined,
                  attachments: Array.isArray(o.attachments) ? o.attachments : [],
                  remarks: typeof o.remarks === 'string' ? o.remarks : '',
                  createdAt: o.createdAt || new Date().toISOString(),
                  updatedAt: o.updatedAt || new Date().toISOString(),
                }))
              : createInitialDatabase().otherItems,
          });
        } else {
          resolve(createInitialDatabase());
        }
      };
      req.onerror = () => resolve(createInitialDatabase());
    });
  } catch {
    return createInitialDatabase();
  }
}

export async function saveDatabase(data: SeibiDatabase): Promise<void> {
  saveBootPrefs(data.settings.theme, data.settings.textSize);
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_STATE, 'readwrite');
    const store = tx.objectStore(STORE_STATE);
    const req = store.put(data, STATE_KEY);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaBlob(record: StoredMediaRecord): Promise<void> {
  const db = await openDB();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_MEDIA, 'readwrite');
    const store = tx.objectStore(STORE_MEDIA);
    const req = store.put(record);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function getMediaBlob(id: string): Promise<StoredMediaRecord | null> {
  try {
    const db = await openDB();
    return await new Promise<StoredMediaRecord | null>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);
      const req = store.get(id);
      req.onsuccess = () => resolve((req.result as StoredMediaRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function deleteMediaBlob(id: string): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
    });
  } catch {
    // Ignore
  }
}

export async function getAllMediaBlobs(): Promise<StoredMediaRecord[]> {
  try {
    const db = await openDB();
    return await new Promise<StoredMediaRecord[]>((resolve) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as StoredMediaRecord[]) || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

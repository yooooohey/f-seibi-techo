import {
  sanitizeSheetHeaderOverrides,
  sanitizeSheetIds,
  serializeSchemaForGas,
} from '../config/spreadsheetSchema';
import {
  DEFAULT_DRIVE_FOLDER_ID,
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_SPREADSHEET_URL,
  extractDriveFolderId,
  extractOptionalDriveFolderId,
  extractSpreadsheetId,
} from '../data/initialData';
import {
  AppSettings,
  resolveSheetNames,
  SeibiDatabase,
  SheetHeaderOverridesConfig,
  SheetIdsConfig,
  SheetNamesConfig,
} from '../types';
import {
  ADHOC_BEFORE_PHOTO_FOLDER_ID,
  ADHOC_DETAIL_MEDIA_FOLDER_ID,
  ASSET_MEDIA_FOLDER_ID,
  INSPECTION_MEDIA_FOLDER_ID,
  isRenderableMediaUrl,
  normalizePartialDriveUrl,
} from '../utils/driveUrl';
import { repairTargetNamesInDatabase } from '../utils/targets';
import { blobToBase64, getMediaBlob } from './storage';

export const GAS_SCRIPT_TEMPLATE = `/**
 * 整備手帳アプリ Googleスプレッドシート & Googleドライブ同期用 GAS (Code.gs)
 *
 * 設定JSON保存先フォルダ: https://drive.google.com/drive/folders/${DEFAULT_DRIVE_FOLDER_ID} (seibi_settings.json)
 * メディア保存先フォルダ: 上記フォルダ内 media サブフォルダ
 * 連携ドライブフォルダ:
 *   - 整備（サムネイル）: https://drive.google.com/drive/folders/${ADHOC_BEFORE_PHOTO_FOLDER_ID}
 *   - 整備詳細（メディア）: https://drive.google.com/drive/folders/${ADHOC_DETAIL_MEDIA_FOLDER_ID}
 *   - 船舶車両マスタ（メディア）: https://drive.google.com/drive/folders/${ASSET_MEDIA_FOLDER_ID}
 *   - 点検項目（図説・イメージ）: https://drive.google.com/drive/folders/${INSPECTION_MEDIA_FOLDER_ID}
 * データ・関連ファイル保存先シート: ${DEFAULT_SPREADSHEET_URL}
 */

const DEFAULT_SPREADSHEET_ID = '${DEFAULT_SPREADSHEET_ID}';
const DEFAULT_FOLDER_ID = '${DEFAULT_DRIVE_FOLDER_ID}';
const FOLDER_ADHOC_BEFORE_PHOTO = '${ADHOC_BEFORE_PHOTO_FOLDER_ID}';
const FOLDER_ADHOC_DETAIL_MEDIA = '${ADHOC_DETAIL_MEDIA_FOLDER_ID}';
const FOLDER_ASSET_MEDIA = '${ASSET_MEDIA_FOLDER_ID}';
const FOLDER_INSPECTION_MEDIA = '${INSPECTION_MEDIA_FOLDER_ID}';
const SETTINGS_JSON_FILE = 'seibi_settings.json';
const MEDIA_SUBFOLDER_NAME = 'media';

/**
 * 全14シートの統一スキーマ定義（アプリ側の src/config/spreadsheetSchema.ts から自動生成）
 * - ファイル名変更: スプレッドシートID（openById）参照のため影響なし
 * - タブ名/タブ順変更: 不変のシートID（sheetId / GID）＋タブ別名＋1行目見出し自動判定で追従
 * - 項目名/項目順変更: 正規化見出し一致＋別名維持＋カスタム列マッピング（sheetHeaderOverrides）で既存列順・既存見出しを維持して読み書き
 */
const SPREADSHEET_SCHEMA = ${serializeSchemaForGas()};

const DEFAULT_SHEET_NAMES = (function () {
  const out = {};
  Object.keys(SPREADSHEET_SCHEMA).forEach(function (key) {
    out[key] = SPREADSHEET_SCHEMA[key].defaultTabName;
  });
  return out;
})();

function normalizeHeaderKeyGas(raw) {
  const s = String(raw === null || raw === undefined ? '' : raw);
  const nfkc = typeof s.normalize === 'function' ? s.normalize('NFKC') : s;
  return nfkc.replace(/[\\s\\u3000]+/g, '').trim().toLowerCase();
}

function resolveSheetNamesGas(savedSettings, requestedNames, preferSaved) {
  const result = {};
  const saved = (savedSettings && savedSettings.sheetNames) || {};
  const req = requestedNames || {};
  Object.keys(DEFAULT_SHEET_NAMES).forEach(function (key) {
    const reqVal = typeof req[key] === 'string' ? req[key].trim() : '';
    const savedVal = typeof saved[key] === 'string' ? saved[key].trim() : '';
    result[key] = preferSaved
      ? (savedVal || reqVal || DEFAULT_SHEET_NAMES[key])
      : (reqVal || savedVal || DEFAULT_SHEET_NAMES[key]);
  });
  return result;
}

function resolveSheetIdsGas(savedSettings, requestedIds, preferSaved) {
  const result = {};
  const saved = (savedSettings && savedSettings.sheetIds) || {};
  const req = requestedIds || {};
  function parseGid(val) {
    if (typeof val === 'number' && isFinite(val) && val >= 0) return Math.floor(val);
    if (typeof val === 'string' && /^\\d+$/.test(val.trim())) return Number(val.trim());
    return null;
  }
  Object.keys(DEFAULT_SHEET_NAMES).forEach(function (key) {
    const reqGid = parseGid(req[key]);
    const savedGid = parseGid(saved[key]);
    const picked = preferSaved
      ? (savedGid !== null ? savedGid : reqGid)
      : (reqGid !== null ? reqGid : savedGid);
    if (picked !== null) {
      result[key] = picked;
    }
  });
  return result;
}

function resolveHeaderOverridesGas(savedSettings, requestedOverrides, preferSaved) {
  const result = {};
  const saved = (savedSettings && savedSettings.sheetHeaderOverrides) || {};
  const req = requestedOverrides || {};
  Object.keys(SPREADSHEET_SCHEMA).forEach(function (tableKey) {
    const savedTable = (saved[tableKey] && typeof saved[tableKey] === 'object') ? saved[tableKey] : {};
    const reqTable = (req[tableKey] && typeof req[tableKey] === 'object') ? req[tableKey] : {};
    const merged = {};
    const cols = SPREADSHEET_SCHEMA[tableKey].columns || [];
    for (let i = 0; i < cols.length; i++) {
      const field = cols[i].field;
      const reqVal = typeof reqTable[field] === 'string' ? reqTable[field].trim() : '';
      const savedVal = typeof savedTable[field] === 'string' ? savedTable[field].trim() : '';
      const picked = preferSaved ? (savedVal || reqVal) : (reqVal || savedVal);
      if (picked) merged[field] = picked;
    }
    if (Object.keys(merged).length > 0) {
      result[tableKey] = merged;
    }
  });
  return result;
}

function extractSpreadsheetId(urlOrId) {
  const s = String(urlOrId || '').trim();
  if (!s) return DEFAULT_SPREADSHEET_ID;
  const m = s.match(/\\/spreadsheets\\/d\\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : s;
}

function extractFolderId(urlOrId) {
  const s = String(urlOrId || '').trim();
  if (!s) return DEFAULT_FOLDER_ID;
  const m = s.match(/\\/folders\\/([a-zA-Z0-9-_]+)/);
  return m ? m[1] : s;
}

function getSpreadsheet(spreadsheetUrlOrId) {
  return SpreadsheetApp.openById(extractSpreadsheetId(spreadsheetUrlOrId));
}

function getTargetFolder(folderUrlOrId) {
  return DriveApp.getFolderById(extractFolderId(folderUrlOrId));
}

function authorizeTest() {
  Logger.log(SpreadsheetApp.openById(DEFAULT_SPREADSHEET_ID).getName());
  Logger.log(DriveApp.getFolderById(DEFAULT_FOLDER_ID).getName());
  Logger.log(DriveApp.getFolderById(FOLDER_ADHOC_BEFORE_PHOTO).getName());
  Logger.log(DriveApp.getFolderById(FOLDER_ADHOC_DETAIL_MEDIA).getName());
  Logger.log(DriveApp.getFolderById(FOLDER_ASSET_MEDIA).getName());
  Logger.log(DriveApp.getFolderById(FOLDER_INSPECTION_MEDIA).getName());
}

const KNOWN_MEDIA_FOLDER_IDS = {};
KNOWN_MEDIA_FOLDER_IDS[FOLDER_ADHOC_BEFORE_PHOTO] = true;
KNOWN_MEDIA_FOLDER_IDS[FOLDER_ADHOC_DETAIL_MEDIA] = true;
KNOWN_MEDIA_FOLDER_IDS[FOLDER_ASSET_MEDIA] = true;
KNOWN_MEDIA_FOLDER_IDS[FOLDER_INSPECTION_MEDIA] = true;

function extractDriveFileIdGas(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/\\/drive\\/(?:u\\/\\d+\\/)?folders\\/([a-zA-Z0-9_-]+)\\/?(?:\\?.*)?$/i.test(s)) {
    return '';
  }
  const m1 = s.match(/(?:^|\\/)(?:file\\/)?d\\/([a-zA-Z0-9_-]{18,80})(?:[\\/?#]|$)/i);
  if (m1 && !KNOWN_MEDIA_FOLDER_IDS[m1[1]]) return m1[1];
  const m2 = s.match(/(?:^|[\\/?&])id=([a-zA-Z0-9_-]{18,80})(?:[&#]|$)/i);
  if (m2 && !KNOWN_MEDIA_FOLDER_IDS[m2[1]]) return m2[1];
  const m3 = s.match(/googleusercontent\\.com\\/d\\/([a-zA-Z0-9_-]{18,80})/i);
  if (m3 && !KNOWN_MEDIA_FOLDER_IDS[m3[1]]) return m3[1];
  if (/^[a-zA-Z0-9_-]{24,64}$/.test(s) && /[a-zA-Z]/.test(s) && /[0-9]/.test(s) && !KNOWN_MEDIA_FOLDER_IDS[s]) {
    return s;
  }
  return '';
}

function needsDriveResolutionGas(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  if (/^https:\\/\\/drive\\.google\\.com\\/thumbnail\\?id=[a-zA-Z0-9_-]+/.test(s)) return false;
  if (/^https:\\/\\/drive\\.google\\.com\\/file\\/d\\/[a-zA-Z0-9_-]+\\/view$/.test(s)) return false;
  if (/^https?:\\/\\//i.test(s) && s.indexOf('drive.google.com') === -1 && s.indexOf('googleusercontent.com') === -1) {
    return false;
  }
  if (s.indexOf('/src/') === 0 || s.indexOf('/assets/') === 0) return false;
  return true;
}

function buildDriveFolderIndex(folderId) {
  const index = { byExact: {}, byId: {}, list: [] };
  if (!folderId) return index;
  try {
    const root = DriveApp.getFolderById(folderId);
    const registerKey = function (k, entry) {
      const clean = String(k || '').trim().toLowerCase();
      if (clean && !index.byExact[clean]) {
        index.byExact[clean] = entry;
      }
    };
    const scanFolder = function (dir, prefix, depth) {
      const files = dir.getFiles();
      while (files.hasNext()) {
        const file = files.next();
        const id = file.getId();
        const name = file.getName();
        const mimeType = file.getMimeType() || '';
        const relPath = prefix ? (prefix + '/' + name) : name;
        const entry = { file: file, id: id, name: name, relPath: relPath, mimeType: mimeType };
        index.byId[id] = entry;
        index.list.push(entry);
        registerKey(relPath, entry);
        registerKey(name, entry);
        try {
          registerKey(decodeURIComponent(name), entry);
          registerKey(decodeURIComponent(relPath), entry);
        } catch (err) {}
        const dotIdx = name.lastIndexOf('.');
        if (dotIdx > 0) {
          registerKey(name.slice(0, dotIdx), entry);
        }
      }
      if (depth < 2) {
        const subFolders = dir.getFolders();
        while (subFolders.hasNext()) {
          const sub = subFolders.next();
          const subPrefix = prefix ? (prefix + '/' + sub.getName()) : sub.getName();
          scanFolder(sub, subPrefix, depth + 1);
        }
      }
    };
    scanFolder(root, '', 0);
  } catch (err) {
    Logger.log('Drive folder index error (' + folderId + '): ' + err);
  }
  return index;
}

function ensureDrivePublicView(file) {
  try {
    const access = file.getSharingAccess();
    if (access !== DriveApp.Access.ANYONE && access !== DriveApp.Access.ANYONE_WITH_LINK) {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    }
  } catch (err) {
    // Ignore permission modification restrictions on shared drives
  }
}

function formatCompleteDriveUrlGas(fileId, mimeType, preferImageThumbnail) {
  const mt = String(mimeType || '').toLowerCase();
  if (mt.indexOf('video/') === 0) {
    return 'https://drive.google.com/file/d/' + fileId + '/view';
  }
  if (mt.indexOf('image/') === 0 || (!mt && preferImageThumbnail)) {
    return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1600';
  }
  if (preferImageThumbnail && !mt) {
    return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1600';
  }
  return 'https://drive.google.com/file/d/' + fileId + '/view';
}

function resolveDriveMediaValueGas(rawValue, folderIndex, preferImageThumbnail) {
  const raw = String(rawValue || '').trim();
  if (!raw) return { url: '', changed: false };

  // 1. Direct Drive file ID or partial/full Drive file URL
  const directId = extractDriveFileIdGas(raw);
  if (directId) {
    let mimeType = '';
    const indexed = folderIndex && folderIndex.byId ? folderIndex.byId[directId] : null;
    if (indexed) {
      mimeType = indexed.mimeType;
      ensureDrivePublicView(indexed.file);
    } else {
      try {
        const f = DriveApp.getFileById(directId);
        mimeType = f.getMimeType() || '';
        ensureDrivePublicView(f);
      } catch (err) {}
    }
    const isVideoExt = /\\.(mp4|mov|webm|m4v|avi|mkv)(?:[?#]|$)/i.test(raw);
    const complete = formatCompleteDriveUrlGas(directId, mimeType, preferImageThumbnail && !isVideoExt);
    return { url: complete, changed: complete !== raw };
  }

  // 2. Non-Drive complete URL (keep as-is)
  if (/^https?:\\/\\//i.test(raw) && raw.indexOf('drive.google.com') === -1 && raw.indexOf('googleusercontent.com') === -1) {
    return { url: raw, changed: false };
  }
  if (raw.indexOf('/src/') === 0 || raw.indexOf('/assets/') === 0) {
    return { url: raw, changed: false };
  }

  // 3. Partial filename / AppSheet path / folder URL + filename lookup inside the linked Drive folder
  if (folderIndex && folderIndex.list && folderIndex.list.length > 0) {
    let cleaned = raw
      .replace(/\\\\/g, '/')
      .replace(/^https?:\\/\\/drive\\.google\\.com\\/drive\\/(?:u\\/\\d+\\/)?folders\\/[a-zA-Z0-9_-]+\\/?/i, '')
      .replace(/^\\/+/, '')
      .split('?')[0]
      .split('#')[0]
      .trim();
    const candidates = [];
    if (cleaned) candidates.push(cleaned);
    try {
      const dec = decodeURIComponent(cleaned);
      if (dec && dec !== cleaned) candidates.push(dec);
    } catch (err) {}

    const slashParts = cleaned.split('/');
    const baseName = slashParts[slashParts.length - 1] || '';
    if (baseName && candidates.indexOf(baseName) === -1) candidates.push(baseName);
    try {
      const decBase = decodeURIComponent(baseName);
      if (decBase && candidates.indexOf(decBase) === -1) candidates.push(decBase);
    } catch (err) {}
    const dotIdx = baseName.lastIndexOf('.');
    if (dotIdx > 0) {
      const noExt = baseName.slice(0, dotIdx);
      if (candidates.indexOf(noExt) === -1) candidates.push(noExt);
    }

    let matched = null;
    for (let i = 0; i < candidates.length; i++) {
      const key = candidates[i].trim().toLowerCase();
      if (key && folderIndex.byExact[key]) {
        matched = folderIndex.byExact[key];
        break;
      }
    }

    if (!matched && baseName.length >= 4) {
      const needle = baseName.toLowerCase();
      const needleClean = cleaned.toLowerCase();
      for (let j = 0; j < folderIndex.list.length; j++) {
        const entry = folderIndex.list[j];
        const eName = entry.name.toLowerCase();
        const eRel = entry.relPath.toLowerCase();
        if (
          eName === needle ||
          eRel.endsWith('/' + needleClean) ||
          eName.endsWith(needle) ||
          eName.indexOf(needle) !== -1 ||
          (needle.length >= 6 && needle.indexOf(eName) !== -1)
        ) {
          matched = entry;
          break;
        }
      }
    }

    if (matched) {
      ensureDrivePublicView(matched.file);
      const complete = formatCompleteDriveUrlGas(matched.id, matched.mimeType, preferImageThumbnail);
      return { url: complete, changed: complete !== raw };
    }
  }

  return { url: raw, changed: false };
}

function rewriteSheetMediaColumnGas(ss, sheetOrName, headerCandidates, folderIndex, preferImageThumbnail) {
  const sheet =
    sheetOrName && typeof sheetOrName.getRange === 'function'
      ? sheetOrName
      : (sheetOrName ? ss.getSheetByName(String(sheetOrName)) : null);
  if (!sheet || sheet.getLastRow() < 2) return { rewritten: 0, byRowId: {} };
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastCol < 1) return { rewritten: 0, byRowId: {} };

  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h === null || h === undefined ? '' : h).trim();
  });
  const normHeaders = headers.map(function (h) { return normalizeHeaderKeyGas(h); });
  const targetColIndices = [];
  for (let i = 0; i < headerCandidates.length; i++) {
    const normCand = normalizeHeaderKeyGas(headerCandidates[i]);
    if (!normCand) continue;
    for (let c = 0; c < normHeaders.length; c++) {
      if (normHeaders[c] === normCand && targetColIndices.indexOf(c) === -1) {
        targetColIndices.push(c);
      }
    }
  }
  if (targetColIndices.length === 0) return { rewritten: 0, byRowId: {} };

  const idColIdx = normHeaders.indexOf('id');
  const idVals = idColIdx !== -1 ? sheet.getRange(2, idColIdx + 1, lastRow - 1, 1).getValues() : null;

  let rewritten = 0;
  const byRowId = {};
  for (let t = 0; t < targetColIndices.length; t++) {
    const targetColIdx = targetColIndices[t];
    const colRange = sheet.getRange(2, targetColIdx + 1, lastRow - 1, 1);
    const colVals = colRange.getValues();
    let colRewritten = 0;
    for (let r = 0; r < colVals.length; r++) {
      const raw = String(colVals[r][0] === null || colVals[r][0] === undefined ? '' : colVals[r][0]).trim();
      if (!raw) continue;
      const res = resolveDriveMediaValueGas(raw, folderIndex, preferImageThumbnail);
      if (res.changed && res.url) {
        colVals[r][0] = res.url;
        colRewritten++;
        rewritten++;
      }
      const resolvedFinal = (res.changed && res.url) ? res.url : raw;
      if (
        idVals &&
        resolvedFinal &&
        /^https?:\\/\\//i.test(resolvedFinal) &&
        !/\\/drive\\/(?:u\\/\\d+\\/)?folders\\//i.test(resolvedFinal)
      ) {
        const rid = String(idVals[r][0] || '').trim();
        if (rid && (!byRowId[rid] || res.changed)) {
          byRowId[rid] = resolvedFinal;
        }
      }
    }
    if (colRewritten > 0) {
      colRange.setValues(colVals);
    }
  }

  return { rewritten: rewritten, byRowId: byRowId };
}

function fastNormalizeDriveUrlGas(rawValue, preferImageThumbnail) {
  const raw = String(rawValue === null || rawValue === undefined ? '' : rawValue).trim();
  if (!raw) return '';
  if (raw.indexOf('https://drive.google.com/thumbnail?') === 0 || raw.indexOf('https://drive.google.com/uc?') === 0) {
    return raw;
  }
  const directId = extractDriveFileIdGas(raw);
  if (directId) {
    const isVideoExt = /\\.(mp4|mov|webm|m4v|avi|mkv)(?:[?#]|$)/i.test(raw);
    return formatCompleteDriveUrlGas(directId, '', preferImageThumbnail && !isVideoExt);
  }
  return raw;
}

function normalizeIdKeyGas(raw) {
  const s = String(raw === null || raw === undefined ? '' : raw);
  const normalized = typeof s.normalize === 'function' ? s.normalize('NFKC') : s;
  return normalized.trim().toLowerCase();
}

function numericCanonicalKeyGas(raw) {
  const s = String(raw === null || raw === undefined ? '' : raw);
  const cleaned = (typeof s.normalize === 'function' ? s.normalize('NFKC') : s).trim();
  const m = cleaned.match(/^0*(\\d+)(?:\\.0+)?$/);
  if (!m) return '';
  return String(Number(m[1]));
}

function buildTargetResolverGas(assets, facilities, fixtures, otherItems) {
  const byExactId = {};
  const byNumericId = {};
  const byExactName = {};

  function registerEntry(idVal, nameVal) {
    const id = String(idVal === null || idVal === undefined ? '' : idVal).trim();
    const name = String(nameVal === null || nameVal === undefined ? '' : nameVal).trim();
    if (!id || !name) return;
    const entry = { id: id, name: name };
    const idKey = normalizeIdKeyGas(id);
    if (idKey && !byExactId[idKey]) {
      byExactId[idKey] = entry;
    }
    const numKey = numericCanonicalKeyGas(id);
    if (numKey && !byNumericId[numKey]) {
      byNumericId[numKey] = entry;
    }
    const nameKey = normalizeIdKeyGas(name);
    if (nameKey) {
      if (!Object.prototype.hasOwnProperty.call(byExactName, nameKey)) {
        byExactName[nameKey] = entry;
      } else if (byExactName[nameKey] && byExactName[nameKey].id !== id) {
        byExactName[nameKey] = null;
      }
    }
  }

  (facilities || []).forEach(function (f) { registerEntry(f.id, f.name); });
  (fixtures || []).forEach(function (fx) { registerEntry(fx.id, fx.name); });
  (assets || []).forEach(function (a) { registerEntry(a.id, a.name); });
  (otherItems || []).forEach(function (o) { registerEntry(o.id, o.name); });

  function matchById(raw) {
    const k = normalizeIdKeyGas(raw);
    if (!k) return null;
    if (byExactId[k]) return byExactId[k];
    const nk = numericCanonicalKeyGas(raw);
    if (nk && byNumericId[nk]) return byNumericId[nk];
    return null;
  }

  function matchByName(raw) {
    const k = normalizeIdKeyGas(raw);
    if (!k) return null;
    return byExactName[k] || null;
  }

  return function resolveTargetRefGas(rawAssetId, rawAssetName) {
    const idStr = String(rawAssetId === null || rawAssetId === undefined ? '' : rawAssetId).trim();
    const nameStr = String(rawAssetName === null || rawAssetName === undefined ? '' : rawAssetName).trim();
    let hit = idStr ? matchById(idStr) : null;
    if (!hit && nameStr) {
      hit = matchById(nameStr) || matchByName(nameStr);
    }
    if (!hit && idStr) {
      hit = matchByName(idStr);
    }
    if (hit) {
      return { id: hit.id, name: hit.name, matched: true };
    }
    return { id: idStr, name: nameStr || idStr, matched: false };
  };
}

function rewriteTargetColumnOnSheetGas(ss, tableKey, names, sheetIds, headerOverrides, sheetCache, claimedIds, resolveTargetRefGas) {
  const sheet = resolveSheetGas(ss, tableKey, names, sheetIds, headerOverrides, sheetCache, claimedIds);
  if (!sheet || sheet.getLastRow() < 2 || sheet.getLastColumn() < 1) return 0;

  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  const normHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return normalizeHeaderKeyGas(h);
  });

  const targetCandidates = getFieldHeaderCandidatesGas(tableKey, 'assetName', headerOverrides);
  let targetColIdx = -1;
  for (let i = 0; i < targetCandidates.length; i++) {
    const idx = normHeaders.indexOf(normalizeHeaderKeyGas(targetCandidates[i]));
    if (idx !== -1) {
      targetColIdx = idx;
      break;
    }
  }
  if (targetColIdx === -1) return 0;

  const idCandidates = getFieldHeaderCandidatesGas(tableKey, 'assetId', headerOverrides);
  let assetIdColIdx = -1;
  for (let c = 0; c < idCandidates.length; c++) {
    const idx = normHeaders.indexOf(normalizeHeaderKeyGas(idCandidates[c]));
    if (idx !== -1) {
      assetIdColIdx = idx;
      break;
    }
  }

  const targetRange = sheet.getRange(2, targetColIdx + 1, lastRow - 1, 1);
  const targetVals = targetRange.getValues();
  const assetIdRange = assetIdColIdx !== -1 ? sheet.getRange(2, assetIdColIdx + 1, lastRow - 1, 1) : null;
  const assetIdVals = assetIdRange ? assetIdRange.getValues() : null;

  let rewrittenNames = 0;
  let rewrittenIds = 0;
  for (let r = 0; r < targetVals.length; r++) {
    const rawTarget = String(targetVals[r][0] === null || targetVals[r][0] === undefined ? '' : targetVals[r][0]).trim();
    const rawAssetId = assetIdVals
      ? String(assetIdVals[r][0] === null || assetIdVals[r][0] === undefined ? '' : assetIdVals[r][0]).trim()
      : '';
    if (!rawTarget && !rawAssetId) continue;
    const resolved = resolveTargetRefGas(rawAssetId, rawTarget);
    if (!resolved.matched) continue;
    if (resolved.name && rawTarget !== resolved.name) {
      targetVals[r][0] = resolved.name;
      rewrittenNames++;
    }
    if (assetIdVals && resolved.id && rawAssetId !== resolved.id) {
      assetIdVals[r][0] = resolved.id;
      rewrittenIds++;
    }
  }

  if (rewrittenNames > 0) {
    targetRange.setValues(targetVals);
  }
  if (assetIdRange && rewrittenIds > 0) {
    assetIdRange.setValues(assetIdVals);
  }
  return rewrittenNames;
}

function rewriteTargetIdsToNamesInSpreadsheetGas(ss, names, sheetIds, headerOverrides) {
  const sheetCache = buildSheetCacheGas(ss);
  const claimedIds = {};
  const tz = Session.getScriptTimeZone();
  const vesselRes = readTableBySchemaGas(ss, 'vessels', names, sheetIds, headerOverrides, sheetCache, tz, claimedIds);
  const vehicleRes = readTableBySchemaGas(ss, 'vehicles', names, sheetIds, headerOverrides, sheetCache, tz, claimedIds);
  const legacySheet =
    vesselRes.rows.length === 0 && vehicleRes.rows.length === 0
      ? (sheetCache.byExactName['船舶車両マスタ'] || sheetCache.byExactName['船舶・車両マスタ'] || null)
      : null;
  const legacyRows = legacySheet ? readNormalizedRowsFromSheetGas(legacySheet, tz) : [];
  const facilityRes = readTableBySchemaGas(ss, 'facilities', names, sheetIds, headerOverrides, sheetCache, tz, claimedIds);
  const fixtureRes = readTableBySchemaGas(ss, 'fixtures', names, sheetIds, headerOverrides, sheetCache, tz, claimedIds);
  const otherRes = readTableBySchemaGas(ss, 'otherItems', names, sheetIds, headerOverrides, sheetCache, tz, claimedIds);

  const assetEntries = [];
  vesselRes.rows.forEach(function (row, idx) {
    assetEntries.push({
      id: getFieldValGas(row, 'vessels', 'id', headerOverrides) || ('vessel-sheet-' + (idx + 1)),
      name: getFieldValGas(row, 'vessels', 'name', headerOverrides),
    });
  });
  vehicleRes.rows.forEach(function (row, idx) {
    assetEntries.push({
      id: getFieldValGas(row, 'vehicles', 'id', headerOverrides) || ('vehicle-sheet-' + (idx + 1)),
      name: getFieldValGas(row, 'vehicles', 'name', headerOverrides),
    });
  });
  legacyRows.forEach(function (row, idx) {
    assetEntries.push({
      id: getFieldValGas(row, 'vessels', 'id', headerOverrides) || ('asset-sheet-' + (idx + 1)),
      name: getFieldValGas(row, 'vessels', 'name', headerOverrides) || getFieldValGas(row, 'vehicles', 'name', headerOverrides),
    });
  });
  const facilityEntries = facilityRes.rows.map(function (row, idx) {
    return {
      id: getFieldValGas(row, 'facilities', 'id', headerOverrides) || ('fac-sheet-' + (idx + 1)),
      name: getFieldValGas(row, 'facilities', 'name', headerOverrides),
    };
  });
  const fixtureEntries = fixtureRes.rows.map(function (row, idx) {
    return {
      id: getFieldValGas(row, 'fixtures', 'id', headerOverrides) || ('fix-sheet-' + (idx + 1)),
      name: getFieldValGas(row, 'fixtures', 'name', headerOverrides),
    };
  });
  const otherEntries = otherRes.rows.map(function (row, idx) {
    return {
      id: getFieldValGas(row, 'otherItems', 'id', headerOverrides) || ('oth-sheet-' + (idx + 1)),
      name: getFieldValGas(row, 'otherItems', 'name', headerOverrides),
    };
  });

  const resolveTargetRefGas = buildTargetResolverGas(assetEntries, facilityEntries, fixtureEntries, otherEntries);
  const rewrittenInspectionLogs = rewriteTargetColumnOnSheetGas(
    ss,
    'inspectionLogs',
    names,
    sheetIds,
    headerOverrides,
    sheetCache,
    claimedIds,
    resolveTargetRefGas
  );
  const rewrittenAdhocMaintenances = rewriteTargetColumnOnSheetGas(
    ss,
    'adhocMaintenances',
    names,
    sheetIds,
    headerOverrides,
    sheetCache,
    claimedIds,
    resolveTargetRefGas
  );
  return {
    rewrittenInspectionLogs: rewrittenInspectionLogs,
    rewrittenAdhocMaintenances: rewrittenAdhocMaintenances,
    rewrittenTotal: rewrittenInspectionLogs + rewrittenAdhocMaintenances,
  };
}

/** GASエディタから手動実行しても、点検・整備シートの対象列のIDを名称へ一括書き換えできます */
function rewriteTargetIdsToNames() {
  const ss = getSpreadsheet(DEFAULT_SPREADSHEET_ID);
  const savedSettings = readSettingsFast(ss, DEFAULT_FOLDER_ID);
  const names = resolveSheetNamesGas(savedSettings, null);
  const sheetIds = resolveSheetIdsGas(savedSettings, null);
  const headerOverrides = resolveHeaderOverridesGas(savedSettings, null);
  const res = rewriteTargetIdsToNamesInSpreadsheetGas(ss, names, sheetIds, headerOverrides);
  SpreadsheetApp.flush();
  invalidateLoadCache(ss.getId());
  Logger.log('対象列を書き換えました: ' + JSON.stringify(res));
  return res;
}

function getSettingsCacheKey(ssId) {
  return 'SEIBI_SETTINGS_CACHE_' + String(ssId || 'default');
}

function readSettingsJson(folder) {
  const iter = folder.getFilesByName(SETTINGS_JSON_FILE);
  if (!iter.hasNext()) return null;
  try {
    const text = iter.next().getBlob().getDataAsString('UTF-8');
    return JSON.parse(text);
  } catch (err) {
    return null;
  }
}

function getLoadCacheKey(ssId) {
  return 'SEIBI_LOAD_CACHE_V1_' + String(ssId || 'default');
}

function invalidateLoadCache(ssId) {
  try {
    CacheService.getScriptCache().remove(getLoadCacheKey(ssId));
  } catch (err) {}
}

function readSettingsFast(ss, folderIdParam) {
  const ssId = ss ? ss.getId() : '';
  const propKey = getSettingsCacheKey(ssId);
  try {
    const cached = PropertiesService.getScriptProperties().getProperty(propKey);
    if (cached) {
      return JSON.parse(cached);
    }
  } catch (err) {}
  try {
    const negKey = propKey + '_NONE';
    if (CacheService.getScriptCache().get(negKey) === '1') {
      return null;
    }
    const folder = getTargetFolder(folderIdParam);
    const fromDrive = readSettingsJson(folder);
    if (fromDrive) {
      try {
        PropertiesService.getScriptProperties().setProperty(propKey, JSON.stringify(fromDrive));
      } catch (err) {}
      return fromDrive;
    }
    try {
      CacheService.getScriptCache().put(negKey, '1', 300);
    } catch (err) {}
    return null;
  } catch (err) {
    return null;
  }
}

function writeSettingsJson(folder, settingsObj) {
  const jsonText = JSON.stringify(settingsObj, null, 2);
  try {
    const ssId = extractSpreadsheetId(settingsObj && settingsObj.spreadsheetUrl) || 'default';
    const propKey = getSettingsCacheKey(ssId);
    PropertiesService.getScriptProperties().setProperty(propKey, jsonText);
    CacheService.getScriptCache().remove(propKey + '_NONE');
    invalidateLoadCache(ssId);
  } catch (err) {}
  const iter = folder.getFilesByName(SETTINGS_JSON_FILE);
  if (iter.hasNext()) {
    const file = iter.next();
    file.setContent(jsonText);
    return file;
  }
  const blob = Utilities.newBlob(jsonText, 'application/json', SETTINGS_JSON_FILE);
  return folder.createFile(blob);
}

function getTableColumnByFieldGas(tableKey, field) {
  const schema = SPREADSHEET_SCHEMA[tableKey];
  if (!schema || !schema.columns) return null;
  for (let i = 0; i < schema.columns.length; i++) {
    if (schema.columns[i].field === field) return schema.columns[i];
  }
  return null;
}

function getFieldHeaderCandidatesGas(tableKey, field, headerOverrides) {
  const out = [];
  const seen = {};
  function push(v) {
    const clean = String(v === null || v === undefined ? '' : v).trim();
    if (!clean) return;
    const nk = normalizeHeaderKeyGas(clean);
    if (!nk || seen[nk]) return;
    seen[nk] = true;
    out.push(clean);
  }
  const tableOverride = headerOverrides && headerOverrides[tableKey];
  if (tableOverride && tableOverride[field]) {
    push(tableOverride[field]);
  }
  const col = getTableColumnByFieldGas(tableKey, field);
  if (col) {
    push(col.header);
    const aliases = col.aliases || [];
    for (let i = 0; i < aliases.length; i++) {
      push(aliases[i]);
    }
    const forceAliases = col.forceRenameAliases || [];
    for (let i = 0; i < forceAliases.length; i++) {
      push(forceAliases[i]);
    }
  }
  push(field);
  return out;
}

function buildSheetCacheGas(ss) {
  const sheets = ss.getSheets();
  const byId = {};
  const byExactName = {};
  const byNormName = {};
  const row1Cache = {};

  function registerSheet(sheet) {
    if (!sheet) return;
    const gid = sheet.getSheetId();
    const name = sheet.getName();
    byId[gid] = sheet;
    byExactName[name] = sheet;
    const nk = normalizeHeaderKeyGas(name);
    if (nk && !byNormName[nk]) {
      byNormName[nk] = sheet;
    }
  }

  for (let i = 0; i < sheets.length; i++) {
    registerSheet(sheets[i]);
  }

  function getRow1Info(sheet) {
    if (!sheet) return { rawHeaders: [], normSet: {} };
    const gid = sheet.getSheetId();
    if (row1Cache[gid]) return row1Cache[gid];
    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    const rawHeaders = [];
    const normSet = {};
    if (lastRow >= 1 && lastCol >= 1) {
      const vals = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
      for (let c = 0; c < vals.length; c++) {
        const s = String(vals[c] === null || vals[c] === undefined ? '' : vals[c]).trim();
        rawHeaders.push(s);
        const nk = normalizeHeaderKeyGas(s);
        if (nk) normSet[nk] = true;
      }
    }
    const info = { rawHeaders: rawHeaders, normSet: normSet };
    row1Cache[gid] = info;
    return info;
  }

  return {
    all: sheets,
    byId: byId,
    byExactName: byExactName,
    byNormName: byNormName,
    registerSheet: registerSheet,
    getRow1Info: getRow1Info,
    invalidateRow1: function (sheet) {
      if (sheet) delete row1Cache[sheet.getSheetId()];
    },
  };
}

/**
 * 論理テーブルキーから実シートを解決します（タブ名変更・タブ順変更に完全対応）:
 * 1. 不変のシートID（sheetId / GID）
 * 2. 設定されたタブ名（完全一致 → 正規化一致）
 * 3. スキーマ定義の標準名・互換別名（完全一致 → 正規化一致）
 * 4. 1行目の列見出しシグネチャによる自動判定（未紐付けシート対象）
 */
function resolveSheetGas(ss, tableKey, sheetNames, sheetIds, headerOverrides, sheetCache, claimedIds) {
  const schema = SPREADSHEET_SCHEMA[tableKey];
  if (!schema) return null;
  const cache = sheetCache || buildSheetCacheGas(ss);
  const claimed = claimedIds || {};

  // Tier 1: Immutable sheetId (GID)
  const savedGid = sheetIds && sheetIds[tableKey];
  if (typeof savedGid === 'number' && isFinite(savedGid) && cache.byId[savedGid]) {
    const byGidSheet = cache.byId[savedGid];
    claimed[byGidSheet.getSheetId()] = tableKey;
    return byGidSheet;
  }

  // Tier 2 & 3: Configured tab name -> default tab name -> schema tab aliases
  const nameCandidates = [];
  const seenCand = {};
  function addCand(n) {
    const clean = String(n === null || n === undefined ? '' : n).trim();
    if (!clean || seenCand[clean]) return;
    seenCand[clean] = true;
    nameCandidates.push(clean);
  }
  if (sheetNames && sheetNames[tableKey]) addCand(sheetNames[tableKey]);
  addCand(schema.defaultTabName);
  const aliases = schema.tabAliases || [];
  for (let i = 0; i < aliases.length; i++) {
    addCand(aliases[i]);
  }

  for (let i = 0; i < nameCandidates.length; i++) {
    const hit = cache.byExactName[nameCandidates[i]];
    if (hit && (!claimed[hit.getSheetId()] || claimed[hit.getSheetId()] === tableKey)) {
      claimed[hit.getSheetId()] = tableKey;
      return hit;
    }
  }
  for (let i = 0; i < nameCandidates.length; i++) {
    const nk = normalizeHeaderKeyGas(nameCandidates[i]);
    const hit = nk ? cache.byNormName[nk] : null;
    if (hit && (!claimed[hit.getSheetId()] || claimed[hit.getSheetId()] === tableKey)) {
      claimed[hit.getSheetId()] = tableKey;
      return hit;
    }
  }

  // Tier 4: Row-1 header-signature auto-detection (handles direct tab renames before GID was saved)
  const reservedGids = {};
  if (sheetIds) {
    Object.keys(sheetIds).forEach(function (k) {
      if (k !== tableKey && typeof sheetIds[k] === 'number') {
        reservedGids[sheetIds[k]] = true;
      }
    });
  }
  const sigCols = (schema.columns || []).filter(function (c) { return Boolean(c.signature); });
  const minMatches = Math.max(2, Number(schema.minSignatureMatches || 2));
  if (sigCols.length >= minMatches) {
    let bestSheet = null;
    let bestScore = 0;
    let bestTotalScore = 0;
    for (let sIdx = 0; sIdx < cache.all.length; sIdx++) {
      const sheet = cache.all[sIdx];
      const gid = sheet.getSheetId();
      if (claimed[gid] && claimed[gid] !== tableKey) continue;
      if (reservedGids[gid]) continue;
      const info = cache.getRow1Info(sheet);
      if (!info.rawHeaders.length) continue;

      let sigMatches = 0;
      for (let c = 0; c < sigCols.length; c++) {
        const cands = getFieldHeaderCandidatesGas(tableKey, sigCols[c].field, headerOverrides);
        for (let j = 0; j < cands.length; j++) {
          if (info.normSet[normalizeHeaderKeyGas(cands[j])]) {
            sigMatches++;
            break;
          }
        }
      }
      if (sigMatches < minMatches) continue;

      let totalMatches = 0;
      const allCols = schema.columns || [];
      for (let c = 0; c < allCols.length; c++) {
        const cands = getFieldHeaderCandidatesGas(tableKey, allCols[c].field, headerOverrides);
        for (let j = 0; j < cands.length; j++) {
          if (info.normSet[normalizeHeaderKeyGas(cands[j])]) {
            totalMatches++;
            break;
          }
        }
      }
      if (sigMatches > bestScore || (sigMatches === bestScore && totalMatches > bestTotalScore)) {
        bestScore = sigMatches;
        bestTotalScore = totalMatches;
        bestSheet = sheet;
      }
    }
    if (bestSheet) {
      claimed[bestSheet.getSheetId()] = tableKey;
      return bestSheet;
    }
  }

  return null;
}

function readNormalizedRowsFromSheetGas(sheet, tz) {
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const all = sheet.getDataRange().getValues();
  if (!all || all.length < 2) return [];
  const headers = all[0].map(function (h) {
    return String(h === null || h === undefined ? '' : h).trim();
  });
  const normHeaders = headers.map(function (h) {
    return normalizeHeaderKeyGas(h);
  });
  const timeZone = tz || Session.getScriptTimeZone();
  const out = [];
  for (let i = 1; i < all.length; i++) {
    const row = all[i];
    let hasAny = false;
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      if (cell !== null && cell !== undefined && String(cell).trim() !== '') {
        hasAny = true;
        break;
      }
    }
    if (!hasAny) continue;
    const rawObj = {};
    const normObj = {};
    for (let idx = 0; idx < headers.length; idx++) {
      const h = headers[idx];
      const nk = normHeaders[idx];
      if (!h && !nk) continue;
      const v = row[idx];
      const strVal = v instanceof Date ? Utilities.formatDate(v, timeZone, 'yyyy-MM-dd') : String(v === null || v === undefined ? '' : v);
      if (h && (rawObj[h] === undefined || rawObj[h] === '')) {
        rawObj[h] = strVal;
      }
      if (nk && (normObj[nk] === undefined || normObj[nk] === '')) {
        normObj[nk] = strVal;
      }
    }
    out.push({ raw: rawObj, norm: normObj });
  }
  return out;
}

function readTableBySchemaGas(ss, tableKey, sheetNames, sheetIds, headerOverrides, sheetCache, tz, claimedIds) {
  const sheet = resolveSheetGas(ss, tableKey, sheetNames, sheetIds, headerOverrides, sheetCache, claimedIds);
  if (!sheet) {
    return {
      exists: false,
      sheet: null,
      sheetName: (sheetNames && sheetNames[tableKey]) || DEFAULT_SHEET_NAMES[tableKey] || '',
      sheetId: (sheetIds && sheetIds[tableKey] !== undefined) ? sheetIds[tableKey] : null,
      rows: [],
    };
  }
  return {
    exists: true,
    sheet: sheet,
    sheetName: sheet.getName(),
    sheetId: sheet.getSheetId(),
    rows: readNormalizedRowsFromSheetGas(sheet, tz),
  };
}

function getFieldValGas(rowEntry, tableKey, field, headerOverrides) {
  if (!rowEntry) return '';
  const normObj = rowEntry.norm || {};
  const candidates = getFieldHeaderCandidatesGas(tableKey, field, headerOverrides);
  for (let i = 0; i < candidates.length; i++) {
    const nk = normalizeHeaderKeyGas(candidates[i]);
    if (nk && Object.prototype.hasOwnProperty.call(normObj, nk)) {
      const v = String(normObj[nk] === null || normObj[nk] === undefined ? '' : normObj[nk]).trim();
      if (v !== '') return v;
    }
  }
  return '';
}

function getFieldValMultiTableGas(rowEntry, tableKeys, field, headerOverrides) {
  for (let i = 0; i < tableKeys.length; i++) {
    const v = getFieldValGas(rowEntry, tableKeys[i], field, headerOverrides);
    if (v !== '') return v;
  }
  return '';
}

/**
 * スキーマ駆動のシート書き込み:
 * - 既存シートは GID → タブ名 → 別名 → 1行目シグネチャで特定（タブ名変更・タブ順変更でも複製しない）
 * - 既存シートの列順を100%維持（項目順を自由に並べ替え可能）
 * - 別名やカスタム指定された既存列見出しを上書きせず、その列へ直接書き込み（重複列を作らない）
 * - アプリ管理外の追加列（ユーザー独自メモや数式など）を id 紐付けで保持
 */
function writeTableBySchemaGas(ss, tableKey, recordObjects, sheetNames, sheetIds, headerOverrides, sheetCache, claimedIds) {
  const schema = SPREADSHEET_SCHEMA[tableKey];
  if (!schema) return null;
  const cache = sheetCache || buildSheetCacheGas(ss);
  const tableOverride = (headerOverrides && headerOverrides[tableKey]) || {};
  const cols = schema.columns || [];

  const canonicalHeaderByField = {};
  const normKeyToColInfo = {};
  for (let i = 0; i < cols.length; i++) {
    const col = cols[i];
    const overrideHeader = typeof tableOverride[col.field] === 'string' ? tableOverride[col.field].trim() : '';
    const targetHeader = overrideHeader || col.header;
    canonicalHeaderByField[col.field] = targetHeader;

    const registerNorm = function (label, isForceRename) {
      const nk = normalizeHeaderKeyGas(label);
      if (!nk) return;
      if (!normKeyToColInfo[nk]) {
        normKeyToColInfo[nk] = {
          field: col.field,
          targetHeader: targetHeader,
          isForceRename: Boolean(isForceRename && !overrideHeader),
        };
      }
    };

    if (overrideHeader) registerNorm(overrideHeader, false);
    registerNorm(col.header, false);
    const forceList = col.forceRenameAliases || [];
    for (let f = 0; f < forceList.length; f++) {
      registerNorm(forceList[f], true);
    }
    const aliasList = col.aliases || [];
    for (let a = 0; a < aliasList.length; a++) {
      registerNorm(aliasList[a], false);
    }
    registerNorm(col.field, false);
  }

  let sheet = resolveSheetGas(ss, tableKey, sheetNames, sheetIds, headerOverrides, cache, claimedIds);
  if (!sheet) {
    const createName = String((sheetNames && sheetNames[tableKey]) || schema.defaultTabName || tableKey).trim();
    sheet = ss.insertSheet(createName);
    cache.all.push(sheet);
    cache.registerSheet(sheet);
    if (claimedIds) claimedIds[sheet.getSheetId()] = tableKey;
  }

  const prevLastRow = sheet.getLastRow();
  const prevLastCol = sheet.getLastColumn();

  const defaultHeaders = cols.map(function (c) { return canonicalHeaderByField[c.field]; });
  const defaultFields = cols.map(function (c) { return c.field; });

  let finalHeaders = defaultHeaders.slice();
  let finalFields = defaultFields.slice();
  let sourceColIndices = [];
  let hasExtraCols = false;
  let extraRows = null;
  let extraById = {};

  if (prevLastRow >= 1 && prevLastCol >= 1) {
    const rawHeaderRow = sheet.getRange(1, 1, 1, prevLastCol).getValues()[0];
    let trimmedLen = rawHeaderRow.length;
    while (trimmedLen > 0 && String(rawHeaderRow[trimmedLen - 1] === null || rawHeaderRow[trimmedLen - 1] === undefined ? '' : rawHeaderRow[trimmedLen - 1]).trim() === '') {
      trimmedLen--;
    }
    const rawExistingHeaders = [];
    for (let c = 0; c < trimmedLen; c++) {
      rawExistingHeaders.push(String(rawHeaderRow[c] === null || rawHeaderRow[c] === undefined ? '' : rawHeaderRow[c]).trim());
    }

    const existingNormSet = {};
    for (let c = 0; c < rawExistingHeaders.length; c++) {
      const nk = normalizeHeaderKeyGas(rawExistingHeaders[c]);
      if (nk) existingNormSet[nk] = true;
    }

    const mappedHeaders = [];
    const mappedFields = [];
    const mappedSrcCols = [];
    const boundFields = {};
    let matchedCount = 0;

    for (let c = 0; c < rawExistingHeaders.length; c++) {
      const rawH = rawExistingHeaders[c];
      const nk = normalizeHeaderKeyGas(rawH);
      const colInfo = nk ? normKeyToColInfo[nk] : null;

      if (colInfo && !boundFields[colInfo.field]) {
        let outHeader = rawH;
        // 互換マイグレーション指定（例: 職責→担当, 整備前写真→サムネイル）のみリネーム
        if (colInfo.isForceRename) {
          const targetNk = normalizeHeaderKeyGas(colInfo.targetHeader);
          if (!existingNormSet[targetNk]) {
            outHeader = colInfo.targetHeader;
          }
        }
        boundFields[colInfo.field] = true;
        mappedHeaders.push(outHeader);
        mappedFields.push(colInfo.field);
        mappedSrcCols.push(c);
        matchedCount++;
      } else {
        // ユーザー独自の追加列・重複列はそのまま保持
        mappedHeaders.push(rawH);
        mappedFields.push(null);
        mappedSrcCols.push(c);
        hasExtraCols = true;
      }
    }

    if (matchedCount > 0) {
      // 未存在のスキーマ項目だけ末尾に追加
      for (let i = 0; i < cols.length; i++) {
        const field = cols[i].field;
        if (!boundFields[field]) {
          boundFields[field] = true;
          mappedHeaders.push(canonicalHeaderByField[field]);
          mappedFields.push(field);
          mappedSrcCols.push(-1);
        }
      }

      if (hasExtraCols && prevLastRow > 1) {
        extraRows = sheet.getRange(2, 1, prevLastRow - 1, trimmedLen).getValues();
        let existingIdCol = -1;
        for (let c = 0; c < rawExistingHeaders.length; c++) {
          if (normalizeHeaderKeyGas(rawExistingHeaders[c]) === 'id') {
            existingIdCol = c;
            break;
          }
        }
        if (existingIdCol >= 0) {
          for (let r = 0; r < extraRows.length; r++) {
            const key = String(extraRows[r][existingIdCol] === null || extraRows[r][existingIdCol] === undefined ? '' : extraRows[r][existingIdCol]).trim();
            if (key) extraById[key] = extraRows[r];
          }
        }
      }

      finalHeaders = mappedHeaders;
      finalFields = mappedFields;
      sourceColIndices = mappedSrcCols;
    }
  }

  const remappedRows = (recordObjects || []).map(function (rec, rIdx) {
    let prevExtraRow = null;
    if (extraRows) {
      const rowIdKey = String((rec && rec.id) === null || (rec && rec.id) === undefined ? '' : rec.id).trim();
      prevExtraRow = (rowIdKey && extraById[rowIdKey]) ? extraById[rowIdKey] : (rIdx < extraRows.length ? extraRows[rIdx] : null);
    }
    const out = new Array(finalHeaders.length);
    for (let c = 0; c < finalHeaders.length; c++) {
      const field = finalFields[c];
      if (field) {
        const val = rec && Object.prototype.hasOwnProperty.call(rec, field) ? rec[field] : '';
        out[c] = val === undefined || val === null ? '' : val;
      } else if (prevExtraRow && c < sourceColIndices.length && sourceColIndices[c] >= 0 && sourceColIndices[c] < prevExtraRow.length) {
        out[c] = prevExtraRow[sourceColIndices[c]];
      } else {
        out[c] = '';
      }
    }
    return out;
  });

  const data = [finalHeaders].concat(remappedRows);
  const newRows = data.length;
  const newCols = finalHeaders.length;
  if (newRows > 0 && newCols > 0) {
    sheet.getRange(1, 1, newRows, newCols).setValues(data);
  }
  if (prevLastRow > newRows) {
    sheet.getRange(newRows + 1, 1, prevLastRow - newRows, Math.max(prevLastCol, newCols)).clearContent();
  }
  if (prevLastCol > newCols && newRows > 0) {
    sheet.getRange(1, newCols + 1, newRows, prevLastCol - newCols).clearContent();
  }
  if (prevLastRow <= 1 && sheet.getFrozenRows() < 1) {
    sheet.setFrozenRows(1);
  }
  if (cache && typeof cache.invalidateRow1 === 'function') {
    cache.invalidateRow1(sheet);
  }

  return {
    sheet: sheet,
    sheetName: sheet.getName(),
    sheetId: sheet.getSheetId(),
  };
}

function resolveSheetFastGas(ss, tableKey, sheetNames, sheetIds, headerOverrides, getSheetCacheLazy, claimedIds) {
  const schema = SPREADSHEET_SCHEMA[tableKey];
  if (!schema) return null;
  const savedGid = sheetIds && sheetIds[tableKey];
  const primaryName = String((sheetNames && sheetNames[tableKey]) || schema.defaultTabName || '').trim();
  if (primaryName) {
    const direct = ss.getSheetByName(primaryName);
    if (direct) {
      const gid = direct.getSheetId();
      if (
        (!claimedIds || !claimedIds[gid] || claimedIds[gid] === tableKey) &&
        (typeof savedGid !== 'number' || !isFinite(savedGid) || gid === savedGid)
      ) {
        if (claimedIds) claimedIds[gid] = tableKey;
        return direct;
      }
    }
  }
  return resolveSheetGas(ss, tableKey, sheetNames, sheetIds, headerOverrides, getSheetCacheLazy(), claimedIds);
}

/**
 * 行単位の高速パッチ更新（1〜25行の変更時にシート全書き換えを回避して該当行のみsetValues）
 * 前提条件（id列あり・重複idなし・新規列追加なし）を満たさない場合は自動で全量書き込みへフォールバック
 */
function patchOrWriteTableBySchemaGas(
  ss,
  tableKey,
  recordObjects,
  sheetNames,
  sheetIds,
  headerOverrides,
  getSheetCacheLazy,
  claimedIds,
  rowPatch
) {
  const schema = SPREADSHEET_SCHEMA[tableKey];
  if (!schema) return null;

  const upsertIds = rowPatch && Array.isArray(rowPatch.upsertIds) ? rowPatch.upsertIds : null;
  const deletedIds = rowPatch && Array.isArray(rowPatch.deletedIds) ? rowPatch.deletedIds : null;
  const canTryPatch =
    Boolean(upsertIds || deletedIds) &&
    ((upsertIds ? upsertIds.length : 0) + (deletedIds ? deletedIds.length : 0) <= 25);

  if (canTryPatch) {
    const sheet = resolveSheetFastGas(ss, tableKey, sheetNames, sheetIds, headerOverrides, getSheetCacheLazy, claimedIds);
    if (sheet) {
      const prevLastRow = sheet.getLastRow();
      const prevLastCol = sheet.getLastColumn();
      if (prevLastRow >= 1 && prevLastCol >= 1) {
        const tableOverride = (headerOverrides && headerOverrides[tableKey]) || {};
        const cols = schema.columns || [];
        const normKeyToColInfo = {};
        for (let i = 0; i < cols.length; i++) {
          const col = cols[i];
          const overrideHeader = typeof tableOverride[col.field] === 'string' ? tableOverride[col.field].trim() : '';
          const targetHeader = overrideHeader || col.header;
          const registerNorm = function (label, isForceRename) {
            const nk = normalizeHeaderKeyGas(label);
            if (!nk || normKeyToColInfo[nk]) return;
            normKeyToColInfo[nk] = {
              field: col.field,
              targetHeader: targetHeader,
              isForceRename: Boolean(isForceRename && !overrideHeader),
            };
          };
          if (overrideHeader) registerNorm(overrideHeader, false);
          registerNorm(col.header, false);
          const forceList = col.forceRenameAliases || [];
          for (let f = 0; f < forceList.length; f++) registerNorm(forceList[f], true);
          const aliasList = col.aliases || [];
          for (let a = 0; a < aliasList.length; a++) registerNorm(aliasList[a], false);
          registerNorm(col.field, false);
        }

        const rawHeaderRow = sheet.getRange(1, 1, 1, prevLastCol).getValues()[0];
        let trimmedLen = rawHeaderRow.length;
        while (
          trimmedLen > 0 &&
          String(rawHeaderRow[trimmedLen - 1] === null || rawHeaderRow[trimmedLen - 1] === undefined ? '' : rawHeaderRow[trimmedLen - 1]).trim() === ''
        ) {
          trimmedLen--;
        }

        const mappedFields = [];
        const boundFields = {};
        let existingIdCol = -1;
        let hasExtraCols = false;
        let needsSchemaUpgrade = false;

        for (let c = 0; c < trimmedLen; c++) {
          const rawH = String(rawHeaderRow[c] === null || rawHeaderRow[c] === undefined ? '' : rawHeaderRow[c]).trim();
          const nk = normalizeHeaderKeyGas(rawH);
          const colInfo = nk ? normKeyToColInfo[nk] : null;
          if (colInfo && !boundFields[colInfo.field]) {
            if (colInfo.isForceRename) {
              needsSchemaUpgrade = true;
              break;
            }
            boundFields[colInfo.field] = true;
            mappedFields.push(colInfo.field);
            if (colInfo.field === 'id') {
              existingIdCol = c;
            }
          } else {
            mappedFields.push(null);
            hasExtraCols = true;
          }
        }

        if (!needsSchemaUpgrade) {
          for (let i = 0; i < cols.length; i++) {
            if (!boundFields[cols[i].field]) {
              needsSchemaUpgrade = true;
              break;
            }
          }
        }

        if (!needsSchemaUpgrade && existingIdCol >= 0) {
          const rowById = {};
          let hasDuplicateIds = false;
          if (prevLastRow >= 2) {
            const idColVals = sheet.getRange(2, existingIdCol + 1, prevLastRow - 1, 1).getValues();
            for (let r = 0; r < idColVals.length; r++) {
              const rid = String(idColVals[r][0] === null || idColVals[r][0] === undefined ? '' : idColVals[r][0]).trim();
              if (!rid) continue;
              if (rowById[rid] !== undefined) {
                hasDuplicateIds = true;
                break;
              }
              rowById[rid] = r + 2; // 1-based sheet row number
            }
          }

          if (!hasDuplicateIds) {
            const recById = {};
            const list = recordObjects || [];
            for (let i = 0; i < list.length; i++) {
              const rec = list[i];
              const rid = String((rec && rec.id) === null || (rec && rec.id) === undefined ? '' : rec.id).trim();
              if (rid) recById[rid] = rec;
            }

            const buildRowValues = function (rec, existingRowValues) {
              const out = new Array(trimmedLen);
              for (let c = 0; c < trimmedLen; c++) {
                const field = mappedFields[c];
                if (field) {
                  const val = rec && Object.prototype.hasOwnProperty.call(rec, field) ? rec[field] : '';
                  out[c] = val === undefined || val === null ? '' : val;
                } else if (existingRowValues && c < existingRowValues.length) {
                  out[c] = existingRowValues[c];
                } else {
                  out[c] = '';
                }
              }
              return out;
            };

            const updates = [];
            const appends = [];
            const seenUpsert = {};
            const upList = upsertIds || [];
            for (let i = 0; i < upList.length; i++) {
              const uid = String(upList[i] || '').trim();
              if (!uid || seenUpsert[uid]) continue;
              seenUpsert[uid] = true;
              const rec = recById[uid];
              if (!rec) continue;
              const rowNum = rowById[uid];
              if (rowNum !== undefined) {
                const prevRow = hasExtraCols ? sheet.getRange(rowNum, 1, 1, trimmedLen).getValues()[0] : null;
                updates.push({ rowNum: rowNum, values: buildRowValues(rec, prevRow) });
              } else {
                appends.push(buildRowValues(rec, null));
              }
            }

            // 1. In-place row updates (batch contiguous rows into single setValues calls)
            if (updates.length > 0) {
              updates.sort(function (a, b) { return a.rowNum - b.rowNum; });
              let bStart = updates[0].rowNum;
              let bRows = [updates[0].values];
              for (let i = 1; i < updates.length; i++) {
                if (updates[i].rowNum === bStart + bRows.length) {
                  bRows.push(updates[i].values);
                } else {
                  sheet.getRange(bStart, 1, bRows.length, trimmedLen).setValues(bRows);
                  bStart = updates[i].rowNum;
                  bRows = [updates[i].values];
                }
              }
              sheet.getRange(bStart, 1, bRows.length, trimmedLen).setValues(bRows);
            }

            // 2. Append new rows in one batched setValues call
            if (appends.length > 0) {
              sheet.getRange(prevLastRow + 1, 1, appends.length, trimmedLen).setValues(appends);
            }

            // 3. Delete removed rows bottom-up so earlier row indices never shift
            if (deletedIds && deletedIds.length > 0) {
              const delRowNums = [];
              const seenDel = {};
              for (let i = 0; i < deletedIds.length; i++) {
                const did = String(deletedIds[i] || '').trim();
                if (!did || seenDel[did] || seenUpsert[did]) continue;
                seenDel[did] = true;
                if (rowById[did] !== undefined) {
                  delRowNums.push(rowById[did]);
                }
              }
              delRowNums.sort(function (a, b) { return b - a; });
              for (let i = 0; i < delRowNums.length; i++) {
                sheet.deleteRow(delRowNums[i]);
              }
            }

            return {
              sheet: sheet,
              sheetName: sheet.getName(),
              sheetId: sheet.getSheetId(),
              patched: true,
            };
          }
        }
      }
    }
  }

  return writeTableBySchemaGas(
    ss,
    tableKey,
    recordObjects,
    sheetNames,
    sheetIds,
    headerOverrides,
    getSheetCacheLazy(),
    claimedIds
  );
}

function parseStaffAuthorityGas(raw) {
  const clean = String(raw === null || raw === undefined ? '' : raw).replace(/\\s+/g, '').trim();
  if (!clean) return '';
  if (clean === '開発者' || clean === '開発者モード' || clean.toLowerCase() === 'developer') return '開発者';
  if (clean === '管理者' || clean === '管理者モード' || clean.toLowerCase() === 'admin') return '管理者';
  if (clean === '一般' || clean === '一般モード' || clean === '利用者' || clean === '利用者モード' || clean.toLowerCase() === 'user' || clean.toLowerCase() === 'general') return '一般';
  return '';
}

function migrateLegacyStaffAndMasterLabels(ss, names, sheetIds, headerOverrides, sheetCache, claimedIds) {
  const migKey = 'SEIBI_LEGACY_MIGRATED_V1_' + String(ss ? ss.getId() : 'default');
  try {
    if (PropertiesService.getScriptProperties().getProperty(migKey) === '1') {
      return;
    }
  } catch (err) {}

  try {
    const staffSheet = resolveSheetGas(ss, 'staff', names, sheetIds, headerOverrides, sheetCache, claimedIds);
    const hasCustomResp = Boolean(headerOverrides && headerOverrides.staff && headerOverrides.staff.responsibility);
    if (staffSheet && !hasCustomResp && staffSheet.getLastRow() >= 1 && staffSheet.getLastColumn() >= 1) {
      const lastCol = staffSheet.getLastColumn();
      const headerRow = staffSheet.getRange(1, 1, 1, lastCol).getValues()[0];
      const normRow = headerRow.map(function (v) { return normalizeHeaderKeyGas(v); });
      const oldIdx = normRow.indexOf(normalizeHeaderKeyGas('職責'));
      const newIdx = normRow.indexOf(normalizeHeaderKeyGas('担当'));
      if (oldIdx !== -1 && newIdx === -1) {
        headerRow[oldIdx] = '担当';
        staffSheet.getRange(1, 1, 1, lastCol).setValues([headerRow]);
        if (sheetCache) sheetCache.invalidateRow1(staffSheet);
      }
    }
  } catch (err) {}

  try {
    const optSheet = resolveSheetGas(ss, 'masterOptions', names, sheetIds, headerOverrides, sheetCache, claimedIds);
    if (optSheet && optSheet.getLastRow() >= 2 && optSheet.getLastColumn() >= 1) {
      const lastRow = optSheet.getLastRow();
      const lastCol = optSheet.getLastColumn();
      const normRow = optSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (v) {
        return normalizeHeaderKeyGas(v);
      });
      const typeCandidates = getFieldHeaderCandidatesGas('masterOptions', 'groupLabel', headerOverrides);
      let typeColIdx = -1;
      for (let i = 0; i < typeCandidates.length; i++) {
        const idx = normRow.indexOf(normalizeHeaderKeyGas(typeCandidates[i]));
        if (idx !== -1) {
          typeColIdx = idx;
          break;
        }
      }
      if (typeColIdx >= 0) {
        const colValues = optSheet.getRange(2, typeColIdx + 1, lastRow - 1, 1).getValues();
        let changed = false;
        for (let r = 0; r < colValues.length; r++) {
          const val = String(colValues[r][0] === null || colValues[r][0] === undefined ? '' : colValues[r][0]).trim();
          if (val === 'スタッフ職責' || val === 'スタッフ一覧 職責' || val === '職責') {
            colValues[r][0] = 'スタッフ担当';
            changed = true;
          }
        }
        if (changed) {
          optSheet.getRange(2, typeColIdx + 1, lastRow - 1, 1).setValues(colValues);
        }
      }
    }
  } catch (err) {}

  try {
    PropertiesService.getScriptProperties().setProperty(migKey, '1');
  } catch (err) {}
}

function getOrCreateMediaFolder(rootFolder) {
  const iter = rootFolder.getFoldersByName(MEDIA_SUBFOLDER_NAME);
  if (iter.hasNext()) return iter.next();
  return rootFolder.createFolder(MEDIA_SUBFOLDER_NAME);
}

function jsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = params.action || 'ping';

    if (action === 'ping') {
      const folder = getTargetFolder(params.folderId);
      const savedSettings = readSettingsJson(folder);
      const ss = getSpreadsheet(
        (savedSettings && savedSettings.spreadsheetUrl) ||
        params.spreadsheetUrl ||
        params.spreadsheetId
      );
      return jsonOutput({
        ok: true,
        mode: 'spreadsheet',
        settingsStorage: 'drive-json',
        spreadsheetName: ss.getName(),
        spreadsheetId: ss.getId(),
        folderName: folder.getName(),
        folderId: folder.getId(),
        timestamp: new Date().toISOString(),
      });
    }

    // Fast single-sheet staff read for authentication (resilient to renamed/reordered tabs & columns)
    if (action === 'loadStaff') {
      const ss = getSpreadsheet(params.spreadsheetUrl || params.spreadsheetId);
      const savedSettings = readSettingsFast(ss, params.folderId);
      const names = resolveSheetNamesGas(savedSettings, null, true);
      const sheetIds = resolveSheetIdsGas(savedSettings, null, true);
      const headerOverrides = resolveHeaderOverridesGas(savedSettings, null, true);
      const sheetCache = buildSheetCacheGas(ss);
      const claimedIds = {};
      const tz = Session.getScriptTimeZone();
      const staffRes = readTableBySchemaGas(ss, 'staff', names, sheetIds, headerOverrides, sheetCache, tz, claimedIds);
      const staff = staffRes.rows
        .map(function (row, idx) {
          const rawStatus = getFieldValGas(row, 'staff', 'employmentStatus', headerOverrides) || '在籍';
          const status = rawStatus === '休職' || rawStatus === '退職' ? rawStatus : '在籍';
          const employeeNumber = getFieldValGas(row, 'staff', 'employeeNumber', headerOverrides);
          const password = getFieldValGas(row, 'staff', 'password', headerOverrides);
          if (!employeeNumber || !password) return null;
          const rawAuthority = getFieldValGas(row, 'staff', 'authority', headerOverrides);
          const authority = parseStaffAuthorityGas(rawAuthority);
          const rawRole = getFieldValGas(row, 'staff', 'role', headerOverrides);
          const role = rawRole || (!authority && rawAuthority ? rawAuthority : '');
          return {
            id: getFieldValGas(row, 'staff', 'id', headerOverrides) || ('staff-sheet-' + (idx + 1)),
            employmentStatus: status,
            employeeNumber: employeeNumber,
            lastName: getFieldValGas(row, 'staff', 'lastName', headerOverrides),
            firstName: getFieldValGas(row, 'staff', 'firstName', headerOverrides),
            lastNameKana: getFieldValGas(row, 'staff', 'lastNameKana', headerOverrides),
            firstNameKana: getFieldValGas(row, 'staff', 'firstNameKana', headerOverrides),
            department: getFieldValGas(row, 'staff', 'department', headerOverrides),
            role: role,
            authority: authority,
            responsibility: getFieldValGas(row, 'staff', 'responsibility', headerOverrides),
            password: password,
            hidden: getFieldValGas(row, 'staff', 'hidden', headerOverrides).toLowerCase() === 'true',
          };
        })
        .filter(function (item) { return Boolean(item) && !item.hidden; });
      return jsonOutput({ ok: true, mode: 'spreadsheet', staff: staff });
    }

    if (action === 'load') {
      const requestedId = extractSpreadsheetId(params.spreadsheetUrl || params.spreadsheetId);
      const bypassCache =
        String(params.nocache || '') === '1' ||
        Boolean(params.sheetNames) ||
        Boolean(params.sheetIds) ||
        Boolean(params.sheetHeaderOverrides);
      if (!bypassCache && requestedId) {
        try {
          const cachedJson = CacheService.getScriptCache().get(getLoadCacheKey(requestedId));
          if (cachedJson) {
            return ContentService
              .createTextOutput(cachedJson)
              .setMimeType(ContentService.MimeType.JSON);
          }
        } catch (err) {}
      }

      const ss = getSpreadsheet(params.spreadsheetUrl || params.spreadsheetId);
      const savedSettings = readSettingsFast(ss, params.folderId);
      function parseJsonParam(raw) {
        if (!raw) return null;
        try { return JSON.parse(raw); } catch (err) { return null; }
      }
      const requestedSheetNames = parseJsonParam(params.sheetNames);
      const requestedSheetIds = parseJsonParam(params.sheetIds);
      const requestedHeaderOverrides = parseJsonParam(params.sheetHeaderOverrides);

      const names = resolveSheetNamesGas(savedSettings, requestedSheetNames, true);
      const sheetIds = resolveSheetIdsGas(savedSettings, requestedSheetIds, true);
      const headerOverrides = resolveHeaderOverridesGas(savedSettings, requestedHeaderOverrides, true);

      const sheetCache = buildSheetCacheGas(ss);
      const claimedIds = {};
      const tz = Session.getScriptTimeZone();

      migrateLegacyStaffAndMasterLabels(ss, names, sheetIds, headerOverrides, sheetCache, claimedIds);

      const tableKeys = Object.keys(SPREADSHEET_SCHEMA);
      const resByKey = {};
      tableKeys.forEach(function (key) {
        resByKey[key] = readTableBySchemaGas(ss, key, names, sheetIds, headerOverrides, sheetCache, tz, claimedIds);
      });

      const legacyAssetSheet =
        resByKey.vessels.rows.length === 0 && resByKey.vehicles.rows.length === 0
          ? (sheetCache.byExactName['船舶車両マスタ'] || sheetCache.byExactName['船舶・車両マスタ'] || null)
          : null;
      const legacyAssetRows = legacyAssetSheet ? readNormalizedRowsFromSheetGas(legacyAssetSheet, tz) : [];

      const resolvedLoadedNames = Object.assign({}, names);
      const resolvedLoadedIds = Object.assign({}, sheetIds);
      tableKeys.forEach(function (key) {
        if (resByKey[key].exists) {
          resolvedLoadedNames[key] = resByKey[key].sheetName;
          if (resByKey[key].sheetId !== null && resByKey[key].sheetId !== undefined) {
            resolvedLoadedIds[key] = resByKey[key].sheetId;
          }
        }
      });

      const totalLoadedRows =
        legacyAssetRows.length +
        tableKeys.reduce(function (sum, k) { return sum + (resByKey[k].rows ? resByKey[k].rows.length : 0); }, 0);

      if (!savedSettings && totalLoadedRows === 0) {
        return jsonOutput({ ok: true, mode: 'spreadsheet', exists: false, data: null });
      }

      const settings = {
        theme: (savedSettings && savedSettings.theme) || 'light',
        textSize: (savedSettings && savedSettings.textSize) || 'md',
        versionTenths: Number((savedSettings && savedSettings.versionTenths) || 1),
        gasWebAppUrl: String((savedSettings && savedSettings.gasWebAppUrl) || ''),
        spreadsheetUrl: String((savedSettings && savedSettings.spreadsheetUrl) || ss.getUrl()),
        spreadsheetName: ss.getName(),
        driveFolderId: String((savedSettings && savedSettings.driveFolderId) || params.folderId || DEFAULT_DRIVE_FOLDER_ID),
        autoSync: savedSettings && savedSettings.autoSync !== undefined ? Boolean(savedSettings.autoSync) : true,
        lastSyncedAt: (savedSettings && savedSettings.lastSyncedAt) ? String(savedSettings.lastSyncedAt) : null,
        sheetNames: resolvedLoadedNames,
        sheetIds: resolvedLoadedIds,
        sheetHeaderOverrides: headerOverrides,
      };

      const filesByAsset = {};
      const filesByFacility = {};
      const filesByFixture = {};
      const filesByOther = {};
      resByKey.files.rows.forEach(function (row) {
        const ownerType = getFieldValGas(row, 'files', 'ownerType', headerOverrides).toLowerCase();
        const ownerId = getFieldValGas(row, 'files', 'ownerId', headerOverrides);
        if (!ownerId || !ownerType) return;
        const driveFileId = getFieldValGas(row, 'files', 'driveFileId', headerOverrides);
        const att = {
          id: getFieldValGas(row, 'files', 'id', headerOverrides),
          name: getFieldValGas(row, 'files', 'name', headerOverrides),
          description: getFieldValGas(row, 'files', 'description', headerOverrides),
          kind: getFieldValGas(row, 'files', 'kind', headerOverrides) || 'file',
          mimeType: getFieldValGas(row, 'files', 'mimeType', headerOverrides) || 'application/octet-stream',
          size: Number(getFieldValGas(row, 'files', 'size', headerOverrides) || 0),
          driveFileId: driveFileId || undefined,
          driveUrl: getFieldValGas(row, 'files', 'driveUrl', headerOverrides) || undefined,
          staticUrl: getFieldValGas(row, 'files', 'staticUrl', headerOverrides) || undefined,
          synced: getFieldValGas(row, 'files', 'synced', headerOverrides).toLowerCase() === 'true' || Boolean(driveFileId),
          createdAt: getFieldValGas(row, 'files', 'createdAt', headerOverrides) || new Date().toISOString(),
        };
        let bucket = null;
        if (ownerType === 'asset' || ownerType === 'vessel' || ownerType === 'vehicle') bucket = filesByAsset;
        else if (ownerType === 'facility') bucket = filesByFacility;
        else if (ownerType === 'fixture') bucket = filesByFixture;
        else if (ownerType === 'other') bucket = filesByOther;
        if (!bucket) return;
        if (!bucket[ownerId]) bucket[ownerId] = [];
        bucket[ownerId].push(att);
      });

      const parseAssetRowGas = function (row, idx, tableKey, forcedCategory, idPrefix) {
        const readAssetField = function (field) {
          if (tableKey) return getFieldValGas(row, tableKey, field, headerOverrides);
          return getFieldValMultiTableGas(row, ['vessels', 'vehicles'], field, headerOverrides);
        };
        const rawMeter = readAssetField('meterValue');
        const mv = rawMeter !== '' ? Number(rawMeter) : undefined;
        const resolvedId = readAssetField('id') || (idPrefix + (idx + 1));
        const rawAssetMedia = readAssetField('thumbnailUrl');
        const resolvedAssetMedia = rawAssetMedia ? fastNormalizeDriveUrlGas(rawAssetMedia, true) : '';
        const nameVal = readAssetField('name');
        if (!resolvedId && !nameVal) return null;
        const rawCategory = (row.norm && (row.norm['category'] || row.norm['区分'])) || '';
        return {
          id: resolvedId,
          category: forcedCategory || (String(rawCategory).trim() === '船舶' ? '船舶' : '車両'),
          name: nameVal,
          nickname: readAssetField('nickname'),
          registrationNo: readAssetField('registrationNo'),
          model: readAssetField('model'),
          meterValue: typeof mv === 'number' && !isNaN(mv) ? mv : undefined,
          nextInspectionDate: readAssetField('nextInspectionDate'),
          registeredDate: readAssetField('registeredDate'),
          hidden: readAssetField('hidden').toLowerCase() === 'true',
          thumbnailMediaId: readAssetField('thumbnailMediaId') || undefined,
          thumbnailUrl: resolvedAssetMedia || undefined,
          attachments: filesByAsset[resolvedId] || [],
          memo: readAssetField('memo'),
          createdAt: readAssetField('createdAt') || new Date().toISOString(),
          updatedAt: readAssetField('updatedAt') || new Date().toISOString(),
        };
      };

      const assets =
        legacyAssetRows.length > 0
          ? legacyAssetRows
              .map(function (row, idx) { return parseAssetRowGas(row, idx, null, null, 'asset-sheet-'); })
              .filter(function (item) { return Boolean(item); })
          : resByKey.vessels.rows
              .map(function (row, idx) { return parseAssetRowGas(row, idx, 'vessels', '船舶', 'vessel-sheet-'); })
              .concat(
                resByKey.vehicles.rows.map(function (row, idx) {
                  return parseAssetRowGas(row, idx, 'vehicles', '車両', 'vehicle-sheet-');
                })
              )
              .filter(function (item) { return Boolean(item); });

      const staff = resByKey.staff.rows
        .map(function (row, idx) {
          const rawStatus = getFieldValGas(row, 'staff', 'employmentStatus', headerOverrides) || '在籍';
          const status = rawStatus === '休職' || rawStatus === '退職' ? rawStatus : '在籍';
          const lastName = getFieldValGas(row, 'staff', 'lastName', headerOverrides);
          const firstName = getFieldValGas(row, 'staff', 'firstName', headerOverrides);
          const employeeNumber = getFieldValGas(row, 'staff', 'employeeNumber', headerOverrides);
          const email = getFieldValGas(row, 'staff', 'email', headerOverrides);
          const lineId = getFieldValGas(row, 'staff', 'lineId', headerOverrides);
          const idVal = getFieldValGas(row, 'staff', 'id', headerOverrides);
          if (!idVal && !lastName && !firstName && !employeeNumber && !email && !lineId) return null;
          const rawAuthority = getFieldValGas(row, 'staff', 'authority', headerOverrides);
          const authority = parseStaffAuthorityGas(rawAuthority);
          const rawRole = getFieldValGas(row, 'staff', 'role', headerOverrides);
          const role = rawRole || (!authority && rawAuthority ? rawAuthority : '');
          const password = getFieldValGas(row, 'staff', 'password', headerOverrides);
          return {
            id: idVal || ('staff-sheet-' + (idx + 1)),
            employmentStatus: status,
            lastName: lastName,
            firstName: firstName,
            lastNameKana: getFieldValGas(row, 'staff', 'lastNameKana', headerOverrides),
            firstNameKana: getFieldValGas(row, 'staff', 'firstNameKana', headerOverrides),
            department: getFieldValGas(row, 'staff', 'department', headerOverrides),
            employeeNumber: employeeNumber,
            password: password || undefined,
            role: role,
            authority: authority,
            responsibility: getFieldValGas(row, 'staff', 'responsibility', headerOverrides),
            qrCode: getFieldValGas(row, 'staff', 'qrCode', headerOverrides) || undefined,
            photoMediaId: getFieldValGas(row, 'staff', 'photoMediaId', headerOverrides) || undefined,
            photoUrl: getFieldValGas(row, 'staff', 'photoUrl', headerOverrides) || undefined,
            email: email,
            lineId: lineId,
            hidden: getFieldValGas(row, 'staff', 'hidden', headerOverrides).toLowerCase() === 'true',
            tablePrefs: getFieldValGas(row, 'staff', 'tablePrefs', headerOverrides) || undefined,
            createdAt: getFieldValGas(row, 'staff', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'staff', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const inspections = resByKey.inspections.rows
        .map(function (row, idx) {
          const timing = getFieldValGas(row, 'inspections', 'timing', headerOverrides);
          const title = getFieldValGas(row, 'inspections', 'title', headerOverrides);
          const content = getFieldValGas(row, 'inspections', 'content', headerOverrides);
          const idVal = getFieldValGas(row, 'inspections', 'id', headerOverrides);
          if (!idVal && !title && !content && !timing) return null;
          const rawDiagramUrl = getFieldValGas(row, 'inspections', 'diagramUrl', headerOverrides);
          const rawReferenceUrl = getFieldValGas(row, 'inspections', 'referenceUrl', headerOverrides);
          return {
            id: idVal || ('insp-sheet-' + (idx + 1)),
            timing: timing,
            assetId: getFieldValGas(row, 'inspections', 'assetId', headerOverrides) || undefined,
            category: getFieldValGas(row, 'inspections', 'category', headerOverrides),
            title: title,
            content: content,
            checkPoint: getFieldValGas(row, 'inspections', 'checkPoint', headerOverrides),
            diagramMediaId: getFieldValGas(row, 'inspections', 'diagramMediaId', headerOverrides) || undefined,
            diagramUrl: (rawDiagramUrl ? fastNormalizeDriveUrlGas(rawDiagramUrl, true) : '') || undefined,
            referenceMediaId: getFieldValGas(row, 'inspections', 'referenceMediaId', headerOverrides) || undefined,
            referenceUrl: (rawReferenceUrl ? fastNormalizeDriveUrlGas(rawReferenceUrl, true) : '') || undefined,
            remarks: getFieldValGas(row, 'inspections', 'remarks', headerOverrides),
            hidden: getFieldValGas(row, 'inspections', 'hidden', headerOverrides).toLowerCase() === 'true',
            createdAt: getFieldValGas(row, 'inspections', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'inspections', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const inspectionLogs = resByKey.inspectionLogs.rows
        .map(function (row, idx) {
          const dateVal = getFieldValGas(row, 'inspectionLogs', 'date', headerOverrides);
          const rawSet = getFieldValGas(row, 'inspectionLogs', 'setType', headerOverrides);
          const setType = rawSet === '定期点検' ? '定期点検' : '日常点検';
          const assetName = getFieldValGas(row, 'inspectionLogs', 'assetName', headerOverrides);
          const assetId = getFieldValGas(row, 'inspectionLogs', 'assetId', headerOverrides);
          const assignee = getFieldValGas(row, 'inspectionLogs', 'assignee', headerOverrides);
          const remarks = getFieldValGas(row, 'inspectionLogs', 'remarks', headerOverrides);
          const idVal = getFieldValGas(row, 'inspectionLogs', 'id', headerOverrides);
          if (!idVal && !dateVal && !assetName && !assetId && !assignee && !remarks) return null;
          return {
            id: idVal || ('CHK-' + String(idx + 1).padStart(3, '0')),
            date: dateVal,
            setType: setType,
            assetId: assetId || undefined,
            assetName: assetName || undefined,
            staffId: getFieldValGas(row, 'inspectionLogs', 'staffId', headerOverrides) || undefined,
            assignee: assignee || undefined,
            remarks: remarks,
            hidden: getFieldValGas(row, 'inspectionLogs', 'hidden', headerOverrides).toLowerCase() === 'true',
            createdAt: getFieldValGas(row, 'inspectionLogs', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'inspectionLogs', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const inspectionLogDetails = resByKey.inspectionLogDetails.rows
        .map(function (row, idx) {
          const title = getFieldValGas(row, 'inspectionLogDetails', 'title', headerOverrides);
          const result = getFieldValGas(row, 'inspectionLogDetails', 'result', headerOverrides);
          const condition = getFieldValGas(row, 'inspectionLogDetails', 'condition', headerOverrides);
          const work = getFieldValGas(row, 'inspectionLogDetails', 'work', headerOverrides);
          const remarks = getFieldValGas(row, 'inspectionLogDetails', 'remarks', headerOverrides);
          const idVal = getFieldValGas(row, 'inspectionLogDetails', 'id', headerOverrides);
          const inspectionLogId = getFieldValGas(row, 'inspectionLogDetails', 'inspectionLogId', headerOverrides);
          if (!idVal && !inspectionLogId && !title && !result && !condition && !work && !remarks) return null;
          return {
            id: idVal || ('chkd-sheet-' + (idx + 1)),
            inspectionLogId: inspectionLogId,
            inspectionItemId: getFieldValGas(row, 'inspectionLogDetails', 'inspectionItemId', headerOverrides) || undefined,
            title: title,
            result: result,
            condition: condition,
            work: work,
            photoMediaId: getFieldValGas(row, 'inspectionLogDetails', 'photoMediaId', headerOverrides) || undefined,
            photoUrl: getFieldValGas(row, 'inspectionLogDetails', 'photoUrl', headerOverrides) || undefined,
            plannedMaintenanceDate: getFieldValGas(row, 'inspectionLogDetails', 'plannedMaintenanceDate', headerOverrides),
            remarks: remarks,
            hidden: getFieldValGas(row, 'inspectionLogDetails', 'hidden', headerOverrides).toLowerCase() === 'true',
            createdAt: getFieldValGas(row, 'inspectionLogDetails', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'inspectionLogDetails', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const adhocMaintenances = resByKey.adhocMaintenances.rows
        .map(function (row, idx) {
          const status = getFieldValGas(row, 'adhocMaintenances', 'status', headerOverrides);
          const assetName = getFieldValGas(row, 'adhocMaintenances', 'assetName', headerOverrides);
          const assetId = getFieldValGas(row, 'adhocMaintenances', 'assetId', headerOverrides);
          const rawBeforePhoto = getFieldValGas(row, 'adhocMaintenances', 'beforePhotoUrl', headerOverrides);
          const beforePhotoUrl = rawBeforePhoto ? fastNormalizeDriveUrlGas(rawBeforePhoto, true) : '';
          const location = getFieldValGas(row, 'adhocMaintenances', 'location', headerOverrides);
          const condition = getFieldValGas(row, 'adhocMaintenances', 'condition', headerOverrides);
          const findings = getFieldValGas(row, 'adhocMaintenances', 'findings', headerOverrides);
          const foundDate = getFieldValGas(row, 'adhocMaintenances', 'foundDate', headerOverrides);
          const workContent = getFieldValGas(row, 'adhocMaintenances', 'workContent', headerOverrides);
          const remarks = getFieldValGas(row, 'adhocMaintenances', 'remarks', headerOverrides);
          const idVal = getFieldValGas(row, 'adhocMaintenances', 'id', headerOverrides);
          if (!idVal && !status && !assetName && !assetId && !location && !condition && !findings && !foundDate && !workContent && !remarks) return null;
          const rawPlannedDays = getFieldValGas(row, 'adhocMaintenances', 'plannedWorkDays', headerOverrides);
          const parsedPlannedDays = rawPlannedDays !== '' ? Number(rawPlannedDays) : NaN;
          return {
            id: idVal || ('ADH-' + String(idx + 1).padStart(3, '0')),
            status: status,
            assetId: assetId || undefined,
            assetName: assetName || undefined,
            beforePhotoMediaId: getFieldValGas(row, 'adhocMaintenances', 'beforePhotoMediaId', headerOverrides) || undefined,
            beforePhotoUrl: beforePhotoUrl || undefined,
            location: location,
            condition: condition,
            findings: findings,
            foundDate: foundDate,
            discovererStaffId: getFieldValGas(row, 'adhocMaintenances', 'discovererStaffId', headerOverrides) || undefined,
            discoverer: getFieldValGas(row, 'adhocMaintenances', 'discoverer', headerOverrides) || undefined,
            abnormalityEmail: getFieldValGas(row, 'adhocMaintenances', 'abnormalityEmail', headerOverrides),
            abnormalityReport: getFieldValGas(row, 'adhocMaintenances', 'abnormalityReport', headerOverrides),
            maintenanceSchedule: getFieldValGas(row, 'adhocMaintenances', 'maintenanceSchedule', headerOverrides),
            maintenanceStartDate: getFieldValGas(row, 'adhocMaintenances', 'maintenanceStartDate', headerOverrides) || undefined,
            maintenanceEndDate: getFieldValGas(row, 'adhocMaintenances', 'maintenanceEndDate', headerOverrides) || undefined,
            plannedWorkDays: !isNaN(parsedPlannedDays) && parsedPlannedDays >= 0 ? parsedPlannedDays : undefined,
            maintenancePlace: getFieldValGas(row, 'adhocMaintenances', 'maintenancePlace', headerOverrides),
            assigneeStaffId: getFieldValGas(row, 'adhocMaintenances', 'assigneeStaffId', headerOverrides) || undefined,
            assignee: getFieldValGas(row, 'adhocMaintenances', 'assignee', headerOverrides) || undefined,
            workContent: workContent,
            reviewerStaffId: getFieldValGas(row, 'adhocMaintenances', 'reviewerStaffId', headerOverrides) || undefined,
            reviewer: getFieldValGas(row, 'adhocMaintenances', 'reviewer', headerOverrides) || undefined,
            completedDate: getFieldValGas(row, 'adhocMaintenances', 'completedDate', headerOverrides),
            remarks: remarks,
            maintenanceEmail: getFieldValGas(row, 'adhocMaintenances', 'maintenanceEmail', headerOverrides),
            maintenanceReport: getFieldValGas(row, 'adhocMaintenances', 'maintenanceReport', headerOverrides),
            oneWord: getFieldValGas(row, 'adhocMaintenances', 'oneWord', headerOverrides),
            hidden: getFieldValGas(row, 'adhocMaintenances', 'hidden', headerOverrides).toLowerCase() === 'true',
            createdAt: getFieldValGas(row, 'adhocMaintenances', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'adhocMaintenances', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const adhocMaintenanceDetails = resByKey.adhocMaintenanceDetails.rows
        .map(function (row, idx) {
          const rawMediaUrl = getFieldValGas(row, 'adhocMaintenanceDetails', 'mediaUrl', headerOverrides);
          const mediaUrl = rawMediaUrl ? fastNormalizeDriveUrlGas(rawMediaUrl, true) : '';
          const rawOrder = getFieldValGas(row, 'adhocMaintenanceDetails', 'displayOrder', headerOverrides);
          const parsedOrder = rawOrder !== '' ? Number(rawOrder) : NaN;
          const timing = getFieldValGas(row, 'adhocMaintenanceDetails', 'timing', headerOverrides);
          const remarks = getFieldValGas(row, 'adhocMaintenanceDetails', 'remarks', headerOverrides);
          const idVal = getFieldValGas(row, 'adhocMaintenanceDetails', 'id', headerOverrides);
          const adhocMaintenanceId = getFieldValGas(row, 'adhocMaintenanceDetails', 'adhocMaintenanceId', headerOverrides);
          if (!idVal && !adhocMaintenanceId && !mediaUrl && !timing && !remarks) return null;
          return {
            id: idVal || ('adhd-sheet-' + (idx + 1)),
            adhocMaintenanceId: adhocMaintenanceId,
            mediaId: getFieldValGas(row, 'adhocMaintenanceDetails', 'mediaId', headerOverrides) || undefined,
            mediaUrl: mediaUrl || undefined,
            mediaName: getFieldValGas(row, 'adhocMaintenanceDetails', 'mediaName', headerOverrides) || undefined,
            mediaMimeType: getFieldValGas(row, 'adhocMaintenanceDetails', 'mediaMimeType', headerOverrides) || undefined,
            displayOrder: !isNaN(parsedOrder) && parsedOrder > 0 ? parsedOrder : (idx + 1),
            timing: timing,
            remarks: remarks,
            hidden: getFieldValGas(row, 'adhocMaintenanceDetails', 'hidden', headerOverrides).toLowerCase() === 'true',
            createdAt: getFieldValGas(row, 'adhocMaintenanceDetails', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'adhocMaintenanceDetails', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const adhocMaintenanceProcesses = resByKey.adhocMaintenanceProcesses.rows
        .map(function (row, idx) {
          const workContent = getFieldValGas(row, 'adhocMaintenanceProcesses', 'workContent', headerOverrides);
          const startDate = getFieldValGas(row, 'adhocMaintenanceProcesses', 'startDate', headerOverrides);
          const endDate = getFieldValGas(row, 'adhocMaintenanceProcesses', 'endDate', headerOverrides) || startDate;
          const rawStatus = getFieldValGas(row, 'adhocMaintenanceProcesses', 'status', headerOverrides);
          const status = (rawStatus === '進行中' || rawStatus === '完了' || rawStatus === '保留') ? rawStatus : '未着手';
          const memo = getFieldValGas(row, 'adhocMaintenanceProcesses', 'memo', headerOverrides);
          const rawOrder = getFieldValGas(row, 'adhocMaintenanceProcesses', 'displayOrder', headerOverrides);
          const parsedOrder = rawOrder !== '' ? Number(rawOrder) : NaN;
          const idVal = getFieldValGas(row, 'adhocMaintenanceProcesses', 'id', headerOverrides);
          const adhocMaintenanceId = getFieldValGas(row, 'adhocMaintenanceProcesses', 'adhocMaintenanceId', headerOverrides);
          if (!idVal && !adhocMaintenanceId && !workContent && !startDate && !memo) return null;
          return {
            id: idVal || ('adhp-sheet-' + (idx + 1)),
            adhocMaintenanceId: adhocMaintenanceId,
            displayOrder: !isNaN(parsedOrder) && parsedOrder > 0 ? parsedOrder : (idx + 1),
            workContent: workContent,
            startDate: startDate,
            endDate: endDate || startDate,
            status: status,
            assigneeStaffId: getFieldValGas(row, 'adhocMaintenanceProcesses', 'assigneeStaffId', headerOverrides) || undefined,
            assignee: getFieldValGas(row, 'adhocMaintenanceProcesses', 'assignee', headerOverrides) || undefined,
            linkedProcessIds: (function () {
              const rawLinks = getFieldValGas(row, 'adhocMaintenanceProcesses', 'linkedProcessIds', headerOverrides);
              if (!rawLinks) return undefined;
              const parts = String(rawLinks)
                .split(/[,、;\\n]+/)
                .map(function (s) { return s.trim(); })
                .filter(function (s) { return Boolean(s); });
              return parts.length > 0 ? parts : undefined;
            })(),
            memo: memo,
            hidden: getFieldValGas(row, 'adhocMaintenanceProcesses', 'hidden', headerOverrides).toLowerCase() === 'true',
            createdAt: getFieldValGas(row, 'adhocMaintenanceProcesses', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'adhocMaintenanceProcesses', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const facilities = resByKey.facilities.rows
        .map(function (row, idx) {
          const name = getFieldValGas(row, 'facilities', 'name', headerOverrides);
          const category = getFieldValGas(row, 'facilities', 'category', headerOverrides);
          const location = getFieldValGas(row, 'facilities', 'location', headerOverrides);
          const remarks = getFieldValGas(row, 'facilities', 'remarks', headerOverrides);
          const idVal = getFieldValGas(row, 'facilities', 'id', headerOverrides);
          if (!idVal && !name && !category && !location && !remarks) return null;
          const resolvedId = idVal || ('fac-sheet-' + (idx + 1));
          return {
            id: resolvedId,
            name: name || ('施設 ' + (idx + 1)),
            category: category,
            location: location,
            status: getFieldValGas(row, 'facilities', 'status', headerOverrides) || '良好',
            manager: getFieldValGas(row, 'facilities', 'manager', headerOverrides),
            lastCheckedDate: getFieldValGas(row, 'facilities', 'lastCheckedDate', headerOverrides),
            nextCheckDate: getFieldValGas(row, 'facilities', 'nextCheckDate', headerOverrides),
            hidden: getFieldValGas(row, 'facilities', 'hidden', headerOverrides).toLowerCase() === 'true',
            thumbnailMediaId: getFieldValGas(row, 'facilities', 'thumbnailMediaId', headerOverrides) || undefined,
            thumbnailUrl: getFieldValGas(row, 'facilities', 'thumbnailUrl', headerOverrides) || undefined,
            attachments: filesByFacility[resolvedId] || [],
            remarks: remarks,
            createdAt: getFieldValGas(row, 'facilities', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'facilities', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const fixtures = resByKey.fixtures.rows
        .map(function (row, idx) {
          const name = getFieldValGas(row, 'fixtures', 'name', headerOverrides);
          const category = getFieldValGas(row, 'fixtures', 'category', headerOverrides);
          const rawQty = getFieldValGas(row, 'fixtures', 'quantity', headerOverrides);
          const parsedQty = rawQty !== '' ? Number(rawQty) : NaN;
          const location = getFieldValGas(row, 'fixtures', 'location', headerOverrides);
          const remarks = getFieldValGas(row, 'fixtures', 'remarks', headerOverrides);
          const idVal = getFieldValGas(row, 'fixtures', 'id', headerOverrides);
          if (!idVal && !name && !category && !location && !remarks) return null;
          const resolvedId = idVal || ('fix-sheet-' + (idx + 1));
          return {
            id: resolvedId,
            name: name || ('什器 ' + (idx + 1)),
            category: category,
            quantity: !isNaN(parsedQty) ? parsedQty : undefined,
            location: location,
            condition: getFieldValGas(row, 'fixtures', 'condition', headerOverrides) || '良好',
            spec: getFieldValGas(row, 'fixtures', 'spec', headerOverrides),
            lastCheckedDate: getFieldValGas(row, 'fixtures', 'lastCheckedDate', headerOverrides),
            hidden: getFieldValGas(row, 'fixtures', 'hidden', headerOverrides).toLowerCase() === 'true',
            thumbnailMediaId: getFieldValGas(row, 'fixtures', 'thumbnailMediaId', headerOverrides) || undefined,
            thumbnailUrl: getFieldValGas(row, 'fixtures', 'thumbnailUrl', headerOverrides) || undefined,
            attachments: filesByFixture[resolvedId] || [],
            remarks: remarks,
            createdAt: getFieldValGas(row, 'fixtures', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'fixtures', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const otherItems = resByKey.otherItems.rows
        .map(function (row, idx) {
          const name = getFieldValGas(row, 'otherItems', 'name', headerOverrides);
          const category = getFieldValGas(row, 'otherItems', 'category', headerOverrides);
          const location = getFieldValGas(row, 'otherItems', 'location', headerOverrides);
          const remarks = getFieldValGas(row, 'otherItems', 'remarks', headerOverrides);
          const idVal = getFieldValGas(row, 'otherItems', 'id', headerOverrides);
          if (!idVal && !name && !category && !location && !remarks) return null;
          const resolvedId = idVal || ('oth-sheet-' + (idx + 1));
          return {
            id: resolvedId,
            name: name || ('他設備 ' + (idx + 1)),
            category: category,
            location: location,
            status: getFieldValGas(row, 'otherItems', 'status', headerOverrides) || '良好',
            manager: getFieldValGas(row, 'otherItems', 'manager', headerOverrides),
            lastCheckedDate: getFieldValGas(row, 'otherItems', 'lastCheckedDate', headerOverrides),
            nextCheckDate: getFieldValGas(row, 'otherItems', 'nextCheckDate', headerOverrides),
            hidden: getFieldValGas(row, 'otherItems', 'hidden', headerOverrides).toLowerCase() === 'true',
            thumbnailMediaId: getFieldValGas(row, 'otherItems', 'thumbnailMediaId', headerOverrides) || undefined,
            thumbnailUrl: getFieldValGas(row, 'otherItems', 'thumbnailUrl', headerOverrides) || undefined,
            attachments: filesByOther[resolvedId] || [],
            remarks: remarks,
            createdAt: getFieldValGas(row, 'otherItems', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'otherItems', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const MASTER_OPTION_LABEL_TO_KEY = {
        'スタッフ担当': 'staff_responsibility',
        'スタッフ一覧 担当': 'staff_responsibility',
        '担当': 'staff_responsibility',
        'スタッフ職責': 'staff_responsibility',
        'スタッフ一覧 職責': 'staff_responsibility',
        '職責': 'staff_responsibility',
        '点検タイミング': 'inspection_timing',
        '点検項目 タイミング': 'inspection_timing',
        'タイミング': 'inspection_timing',
        '点検区分': 'inspection_category',
        '点検項目 区分': 'inspection_category',
        '施設区分': 'facility_category',
        '施設 区分': 'facility_category',
        '什器区分': 'fixture_category',
        '什器 区分': 'fixture_category',
        '什器場所': 'fixture_location',
        '什器 場所': 'fixture_location',
        '他区分': 'other_category',
        '他 区分': 'other_category',
        '他場所': 'other_location',
        '他 場所': 'other_location',
      };
      const VALID_MASTER_GROUP_KEYS = {
        staff_responsibility: true,
        inspection_timing: true,
        inspection_category: true,
        facility_category: true,
        fixture_category: true,
        fixture_location: true,
        other_category: true,
        other_location: true,
      };
      const masterOptions = resByKey.masterOptions.rows
        .map(function (row, idx) {
          const rawKey = getFieldValGas(row, 'masterOptions', 'group', headerOverrides);
          const rawLabel = getFieldValGas(row, 'masterOptions', 'groupLabel', headerOverrides);
          const group = VALID_MASTER_GROUP_KEYS[rawKey]
            ? rawKey
            : (MASTER_OPTION_LABEL_TO_KEY[rawLabel] || MASTER_OPTION_LABEL_TO_KEY[rawKey] || '');
          const label = getFieldValGas(row, 'masterOptions', 'label', headerOverrides);
          if (!group || !label) return null;
          const idVal = getFieldValGas(row, 'masterOptions', 'id', headerOverrides);
          return {
            id: idVal || ('mopt-sheet-' + (idx + 1)),
            group: group,
            label: label,
            remarks: getFieldValGas(row, 'masterOptions', 'remarks', headerOverrides) || undefined,
            hidden: getFieldValGas(row, 'masterOptions', 'hidden', headerOverrides).toLowerCase() === 'true',
            createdAt: getFieldValGas(row, 'masterOptions', 'createdAt', headerOverrides) || new Date().toISOString(),
            updatedAt: getFieldValGas(row, 'masterOptions', 'updatedAt', headerOverrides) || new Date().toISOString(),
          };
        })
        .filter(function (item) { return Boolean(item); });

      const responseObj = {
        ok: true,
        mode: 'spreadsheet',
        settingsStorage: 'drive-json',
        exists: true,
        spreadsheetName: ss.getName(),
        sheetNames: resolvedLoadedNames,
        sheetIds: resolvedLoadedIds,
        existingSheets: {
          assets: resByKey.vessels.exists || resByKey.vehicles.exists || Boolean(legacyAssetSheet),
          staff: resByKey.staff.exists,
          inspections: resByKey.inspections.exists,
          inspectionLogs: resByKey.inspectionLogs.exists,
          inspectionLogDetails: resByKey.inspectionLogDetails.exists,
          adhocMaintenances: resByKey.adhocMaintenances.exists,
          adhocMaintenanceDetails: resByKey.adhocMaintenanceDetails.exists,
          adhocMaintenanceProcesses: resByKey.adhocMaintenanceProcesses.exists,
          facilities: resByKey.facilities.exists,
          fixtures: resByKey.fixtures.exists,
          otherItems: resByKey.otherItems.exists,
          masterOptions: resByKey.masterOptions.exists,
        },
        data: {
          schemaVersion: 1,
          updatedAt: String((savedSettings && savedSettings.updatedAt) || new Date().toISOString()),
          settings: settings,
          assets: assets,
          staff: staff,
          inspections: inspections,
          inspectionLogs: inspectionLogs,
          inspectionLogDetails: inspectionLogDetails,
          adhocMaintenances: adhocMaintenances,
          adhocMaintenanceDetails: adhocMaintenanceDetails,
          adhocMaintenanceProcesses: adhocMaintenanceProcesses,
          facilities: facilities,
          fixtures: fixtures,
          otherItems: otherItems,
          masterOptions: masterOptions,
        },
      };
      const serialized = JSON.stringify(responseObj);
      if (!bypassCache && serialized.length < 95000) {
        try {
          CacheService.getScriptCache().put(getLoadCacheKey(ss.getId()), serialized, 30);
        } catch (err) {}
      }
      return ContentService
        .createTextOutput(serialized)
        .setMimeType(ContentService.MimeType.JSON);
    }

    return jsonOutput({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || '{}';
    const body = JSON.parse(raw);
    const action = body.action || 'sync';
    let cachedFolder = null;
    function getFolderLazy() {
      if (!cachedFolder) {
        cachedFolder = getTargetFolder(body.folderId);
      }
      return cachedFolder;
    }

    if (action === 'uploadMedia') {
      const mediaFolder = body.mediaFolderId
        ? getTargetFolder(body.mediaFolderId)
        : getOrCreateMediaFolder(getFolderLazy());
      const safeId = body.mediaId ? String(body.mediaId).replace(/[^a-zA-Z0-9_-]/g, '') : '';
      const origName = String(body.fileName || 'file');
      const storedName = safeId ? safeId + '__' + origName : origName;

      const existing = mediaFolder.getFilesByName(storedName);
      let targetFile;
      if (existing.hasNext()) {
        targetFile = existing.next();
      } else {
        const bytes = Utilities.base64Decode(body.base64);
        const blob = Utilities.newBlob(bytes, body.mimeType || 'application/octet-stream', storedName);
        targetFile = mediaFolder.createFile(blob);
        targetFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      }

      const fileId = targetFile.getId();
      const isImage = (body.mimeType || '').indexOf('image/') === 0;
      const viewUrl = isImage
        ? 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w1600'
        : 'https://drive.google.com/file/d/' + fileId + '/view';

      return jsonOutput({
        ok: true,
        mode: 'spreadsheet',
        fileId: fileId,
        viewUrl: viewUrl,
        downloadUrl: 'https://drive.google.com/uc?export=download&id=' + fileId,
      });
    }

    if (action === 'renameSheets') {
      const ss = getSpreadsheet(body.spreadsheetUrl || body.spreadsheetId);
      const folder = getFolderLazy();
      const savedSettings = readSettingsJson(folder) || {};
      const prevNames = resolveSheetNamesGas(savedSettings, body.previousSheetNames);
      const nextNames = resolveSheetNamesGas(savedSettings, body.sheetNames);
      const sheetIds = resolveSheetIdsGas(savedSettings, body.sheetIds || (body.settings && body.settings.sheetIds));
      const headerOverrides = resolveHeaderOverridesGas(
        savedSettings,
        body.sheetHeaderOverrides || (body.settings && body.settings.sheetHeaderOverrides)
      );
      const sheetCache = buildSheetCacheGas(ss);
      const claimedIds = {};
      let renamedCount = 0;
      const renamedTabs = [];
      const updatedSheetIds = Object.assign({}, sheetIds);

      Object.keys(SPREADSHEET_SCHEMA).forEach(function (key) {
        const newName = nextNames[key];
        const targetSheet = resolveSheetGas(ss, key, prevNames, updatedSheetIds, headerOverrides, sheetCache, claimedIds);
        if (!targetSheet) return;
        updatedSheetIds[key] = targetSheet.getSheetId();
        const currentName = targetSheet.getName();
        if (!newName || currentName === newName) return;
        const existingConflict = ss.getSheetByName(newName);
        if (existingConflict && existingConflict.getSheetId() !== targetSheet.getSheetId()) return;
        targetSheet.setName(newName);
        sheetCache.registerSheet(targetSheet);
        renamedCount++;
        renamedTabs.push({ key: key, from: currentName, to: newName, sheetId: targetSheet.getSheetId() });
      });

      const mergedSettings = Object.assign({}, savedSettings, body.settings || {}, {
        spreadsheetUrl: (body.settings && body.settings.spreadsheetUrl) || savedSettings.spreadsheetUrl || ss.getUrl(),
        spreadsheetName: ss.getName(),
        driveFolderId: (body.settings && body.settings.driveFolderId) || savedSettings.driveFolderId || folder.getId(),
        sheetNames: nextNames,
        sheetIds: updatedSheetIds,
        sheetHeaderOverrides: headerOverrides,
        updatedAt: new Date().toISOString(),
      });
      writeSettingsJson(folder, mergedSettings);
      SpreadsheetApp.flush();
      invalidateLoadCache(ss.getId());

      return jsonOutput({
        ok: true,
        mode: 'spreadsheet',
        spreadsheetName: ss.getName(),
        renamedCount: renamedCount,
        renamedTabs: renamedTabs,
        sheetNames: nextNames,
        sheetIds: updatedSheetIds,
      });
    }

    if (action === 'resolveDriveMedia') {
      const ss = getSpreadsheet(body.spreadsheetUrl || body.spreadsheetId);
      const savedSettings = readSettingsFast(ss, body.folderId);
      const names = resolveSheetNamesGas(savedSettings, body.sheetNames);
      const sheetIds = resolveSheetIdsGas(savedSettings, body.sheetIds);
      const headerOverrides = resolveHeaderOverridesGas(savedSettings, body.sheetHeaderOverrides);
      const sheetCache = buildSheetCacheGas(ss);
      const claimedIds = {};

      const assetIndex = buildDriveFolderIndex(FOLDER_ASSET_MEDIA);
      const adhocBeforeIndex = buildDriveFolderIndex(FOLDER_ADHOC_BEFORE_PHOTO);
      const adhocDetailIndex = buildDriveFolderIndex(FOLDER_ADHOC_DETAIL_MEDIA);
      const inspectionIndex = buildDriveFolderIndex(FOLDER_INSPECTION_MEDIA);

      const vesselSheet = resolveSheetGas(ss, 'vessels', names, sheetIds, headerOverrides, sheetCache, claimedIds);
      const vehicleSheet = resolveSheetGas(ss, 'vehicles', names, sheetIds, headerOverrides, sheetCache, claimedIds);
      const legacyAssetSheet =
        !vesselSheet && !vehicleSheet
          ? (sheetCache.byExactName['船舶車両マスタ'] || sheetCache.byExactName['船舶・車両マスタ'] || null)
          : null;
      const adhocSheet = resolveSheetGas(ss, 'adhocMaintenances', names, sheetIds, headerOverrides, sheetCache, claimedIds);
      const adhocDetailSheet = resolveSheetGas(ss, 'adhocMaintenanceDetails', names, sheetIds, headerOverrides, sheetCache, claimedIds);
      const inspSheet = resolveSheetGas(ss, 'inspections', names, sheetIds, headerOverrides, sheetCache, claimedIds);

      const sheetVessels = rewriteSheetMediaColumnGas(
        ss,
        vesselSheet,
        getFieldHeaderCandidatesGas('vessels', 'thumbnailUrl', headerOverrides),
        assetIndex,
        true
      );
      const sheetVehicles = rewriteSheetMediaColumnGas(
        ss,
        vehicleSheet,
        getFieldHeaderCandidatesGas('vehicles', 'thumbnailUrl', headerOverrides),
        assetIndex,
        true
      );
      const sheetLegacyAssets = legacyAssetSheet
        ? rewriteSheetMediaColumnGas(
            ss,
            legacyAssetSheet,
            getFieldHeaderCandidatesGas('vessels', 'thumbnailUrl', headerOverrides),
            assetIndex,
            true
          )
        : { rewritten: 0, byRowId: {} };
      const sheetAdhoc = rewriteSheetMediaColumnGas(
        ss,
        adhocSheet,
        getFieldHeaderCandidatesGas('adhocMaintenances', 'beforePhotoUrl', headerOverrides),
        adhocBeforeIndex,
        true
      );
      const sheetAdhocDetails = rewriteSheetMediaColumnGas(
        ss,
        adhocDetailSheet,
        getFieldHeaderCandidatesGas('adhocMaintenanceDetails', 'mediaUrl', headerOverrides),
        adhocDetailIndex,
        true
      );
      const sheetInspDiagrams = rewriteSheetMediaColumnGas(
        ss,
        inspSheet,
        getFieldHeaderCandidatesGas('inspections', 'diagramUrl', headerOverrides),
        inspectionIndex,
        true
      );
      const sheetInspReferences = rewriteSheetMediaColumnGas(
        ss,
        inspSheet,
        getFieldHeaderCandidatesGas('inspections', 'referenceUrl', headerOverrides),
        inspectionIndex,
        true
      );

      const resolvedAssets = Object.assign({}, sheetLegacyAssets.byRowId, sheetVessels.byRowId, sheetVehicles.byRowId);
      const resolvedAdhoc = Object.assign({}, sheetAdhoc.byRowId);
      const resolvedAdhocDetails = Object.assign({}, sheetAdhocDetails.byRowId);
      const resolvedInspDiagrams = Object.assign({}, sheetInspDiagrams.byRowId);
      const resolvedInspReferences = Object.assign({}, sheetInspReferences.byRowId);

      let clientResolvedCount = 0;
      const clientAssets = (body.items && body.items.assets) || [];
      clientAssets.forEach(function (item) {
        if (!item || !item.id || !item.value) return;
        const res = resolveDriveMediaValueGas(item.value, assetIndex, true);
        if (res.changed && res.url) {
          resolvedAssets[item.id] = res.url;
          clientResolvedCount++;
        }
      });

      const clientAdhoc = (body.items && body.items.adhocMaintenances) || [];
      clientAdhoc.forEach(function (item) {
        if (!item || !item.id || !item.value) return;
        const res = resolveDriveMediaValueGas(item.value, adhocBeforeIndex, true);
        if (res.changed && res.url) {
          resolvedAdhoc[item.id] = res.url;
          clientResolvedCount++;
        }
      });

      const clientAdhocDetails = (body.items && body.items.adhocMaintenanceDetails) || [];
      clientAdhocDetails.forEach(function (item) {
        if (!item || !item.id || !item.value) return;
        const res = resolveDriveMediaValueGas(item.value, adhocDetailIndex, true);
        if (res.changed && res.url) {
          resolvedAdhocDetails[item.id] = res.url;
          clientResolvedCount++;
        }
      });

      const clientInspDiagrams = (body.items && body.items.inspectionDiagrams) || [];
      clientInspDiagrams.forEach(function (item) {
        if (!item || !item.id || !item.value) return;
        const res = resolveDriveMediaValueGas(item.value, inspectionIndex, true);
        if (res.changed && res.url) {
          resolvedInspDiagrams[item.id] = res.url;
          clientResolvedCount++;
        }
      });

      const clientInspReferences = (body.items && body.items.inspectionReferences) || [];
      clientInspReferences.forEach(function (item) {
        if (!item || !item.id || !item.value) return;
        const res = resolveDriveMediaValueGas(item.value, inspectionIndex, true);
        if (res.changed && res.url) {
          resolvedInspReferences[item.id] = res.url;
          clientResolvedCount++;
        }
      });

      SpreadsheetApp.flush();
      invalidateLoadCache(ss.getId());
      return jsonOutput({
        ok: true,
        mode: 'spreadsheet',
        rewrittenSheetCells:
          sheetVessels.rewritten +
          sheetVehicles.rewritten +
          sheetLegacyAssets.rewritten +
          sheetAdhoc.rewritten +
          sheetAdhocDetails.rewritten +
          sheetInspDiagrams.rewritten +
          sheetInspReferences.rewritten,
        resolvedClientItems: clientResolvedCount,
        resolvedUrls: {
          assets: resolvedAssets,
          adhocMaintenances: resolvedAdhoc,
          adhocMaintenanceDetails: resolvedAdhocDetails,
          inspectionDiagrams: resolvedInspDiagrams,
          inspectionReferences: resolvedInspReferences,
        },
      });
    }

    if (action === 'rewriteTargetNames') {
      const ss = getSpreadsheet(body.spreadsheetUrl || body.spreadsheetId);
      const savedSettings = readSettingsFast(ss, body.folderId);
      const names = resolveSheetNamesGas(savedSettings, body.sheetNames);
      const sheetIds = resolveSheetIdsGas(savedSettings, body.sheetIds);
      const headerOverrides = resolveHeaderOverridesGas(savedSettings, body.sheetHeaderOverrides);
      const res = rewriteTargetIdsToNamesInSpreadsheetGas(ss, names, sheetIds, headerOverrides);
      SpreadsheetApp.flush();
      invalidateLoadCache(ss.getId());
      return jsonOutput({
        ok: true,
        mode: 'spreadsheet',
        rewrittenInspectionLogs: res.rewrittenInspectionLogs,
        rewrittenAdhocMaintenances: res.rewrittenAdhocMaintenances,
        rewrittenTotal: res.rewrittenTotal,
      });
    }

    if (action === 'sync') {
      const ss = getSpreadsheet(body.spreadsheetUrl || body.spreadsheetId);
      const db = body.data || {};
      const settings = db.settings || {};

      const rawChanged = Array.isArray(body.changedTables) ? body.changedTables : null;
      const hasSelectiveFilter = Boolean(rawChanged && rawChanged.length > 0);
      const changedSet = {};
      if (hasSelectiveFilter) {
        rawChanged.forEach(function (k) {
          changedSet[String(k)] = true;
        });
      }
      function shouldWrite(tableKey) {
        return !hasSelectiveFilter || Boolean(changedSet[tableKey]);
      }

      let savedSettingsLoaded = false;
      let savedSettingsCache = null;
      function getSavedSettingsLazy() {
        if (!savedSettingsLoaded) {
          savedSettingsLoaded = true;
          savedSettingsCache = readSettingsFast(ss, body.folderId);
        }
        return savedSettingsCache;
      }

      const clientProvidedMeta = Boolean(body.sheetNames && typeof body.sheetNames === 'object');
      const initialSavedSettings = (!hasSelectiveFilter || shouldWrite('settings') || !clientProvidedMeta)
        ? getSavedSettingsLazy()
        : null;

      const names = resolveSheetNamesGas(initialSavedSettings, body.sheetNames || settings.sheetNames);
      const sheetIds = resolveSheetIdsGas(initialSavedSettings, body.sheetIds || settings.sheetIds);
      const headerOverrides = resolveHeaderOverridesGas(
        initialSavedSettings,
        body.sheetHeaderOverrides || settings.sheetHeaderOverrides
      );

      let lazySheetCache = null;
      function getSheetCacheLazy() {
        if (!lazySheetCache) {
          lazySheetCache = buildSheetCacheGas(ss);
        }
        return lazySheetCache;
      }
      const claimedIds = {};
      const rowPatches = (body.rowPatches && typeof body.rowPatches === 'object') ? body.rowPatches : {};

      const assets = db.assets || [];
      const staff = db.staff || [];
      const inspections = db.inspections || [];
      const inspectionLogs = db.inspectionLogs || [];
      const inspectionLogDetails = db.inspectionLogDetails || [];
      const adhocMaintenances = db.adhocMaintenances || [];
      const adhocMaintenanceDetails = db.adhocMaintenanceDetails || [];
      const adhocMaintenanceProcesses = db.adhocMaintenanceProcesses || [];
      const facilities = db.facilities || [];
      const fixtures = db.fixtures || [];
      const otherItems = db.otherItems || [];
      const masterOptions = db.masterOptions || [];
      const syncedAt = new Date().toISOString();

      const resolvedUrls = {
        assets: {},
        adhocMaintenances: {},
        adhocMaintenanceDetails: {},
        inspectionDiagrams: {},
        inspectionReferences: {},
      };
      let rewrittenDriveUrlsCount = 0;

      if (shouldWrite('assets')) {
        assets.forEach(function (a) {
          if (!a.thumbnailUrl) return;
          const normalized = fastNormalizeDriveUrlGas(a.thumbnailUrl, true);
          if (normalized && normalized !== a.thumbnailUrl) {
            a.thumbnailUrl = normalized;
            if (a.id) resolvedUrls.assets[a.id] = normalized;
            rewrittenDriveUrlsCount++;
          }
        });
      }
      if (shouldWrite('adhocMaintenances')) {
        adhocMaintenances.forEach(function (a) {
          if (!a.beforePhotoUrl) return;
          const normalized = fastNormalizeDriveUrlGas(a.beforePhotoUrl, true);
          if (normalized && normalized !== a.beforePhotoUrl) {
            a.beforePhotoUrl = normalized;
            if (a.id) resolvedUrls.adhocMaintenances[a.id] = normalized;
            rewrittenDriveUrlsCount++;
          }
        });
      }
      if (shouldWrite('adhocMaintenanceDetails')) {
        adhocMaintenanceDetails.forEach(function (d) {
          if (!d.mediaUrl) return;
          const normalized = fastNormalizeDriveUrlGas(d.mediaUrl, true);
          if (normalized && normalized !== d.mediaUrl) {
            d.mediaUrl = normalized;
            if (d.id) resolvedUrls.adhocMaintenanceDetails[d.id] = normalized;
            rewrittenDriveUrlsCount++;
          }
        });
      }
      if (shouldWrite('inspections')) {
        inspections.forEach(function (it) {
          if (it.diagramUrl) {
            const normalizedDiag = fastNormalizeDriveUrlGas(it.diagramUrl, true);
            if (normalizedDiag && normalizedDiag !== it.diagramUrl) {
              it.diagramUrl = normalizedDiag;
              if (it.id) resolvedUrls.inspectionDiagrams[it.id] = normalizedDiag;
              rewrittenDriveUrlsCount++;
            }
          }
          if (it.referenceUrl) {
            const normalizedRef = fastNormalizeDriveUrlGas(it.referenceUrl, true);
            if (normalizedRef && normalizedRef !== it.referenceUrl) {
              it.referenceUrl = normalizedRef;
              if (it.id) resolvedUrls.inspectionReferences[it.id] = normalizedRef;
              rewrittenDriveUrlsCount++;
            }
          }
        });
      }

      const writtenTables = [];
      const syncedNames = Object.assign({}, names);
      const syncedSheetIds = Object.assign({}, sheetIds);
      let sheetMetadataChanged = false;

      function trackWrittenMeta(tableKey, meta) {
        if (!meta) return;
        if (meta.sheetName && syncedNames[tableKey] !== meta.sheetName) {
          syncedNames[tableKey] = meta.sheetName;
          sheetMetadataChanged = true;
        }
        if (typeof meta.sheetId === 'number' && syncedSheetIds[tableKey] !== meta.sheetId) {
          syncedSheetIds[tableKey] = meta.sheetId;
          sheetMetadataChanged = true;
        }
      }

      const needsTargetAndStaffLookup = shouldWrite('inspectionLogs') || shouldWrite('adhocMaintenances');
      const staffNameMap = {};
      const staffNameLowerMap = {};
      if (needsTargetAndStaffLookup) {
        staff.forEach(function (s) {
          const full = [s.lastName || '', s.firstName || ''].filter(Boolean).join(' ');
          if (s.id) {
            const label = full || s.id;
            staffNameMap[s.id] = label;
            staffNameLowerMap[String(s.id).trim().toLowerCase()] = label;
          }
        });
      }

      function resolveMultiStaffNamesGas(staffIdsRaw, fallbackNamesRaw) {
        const out = [];
        const seen = {};
        function pushName(name) {
          const cleaned = String(name || '').trim();
          if (!cleaned) return;
          const k = cleaned.toLowerCase();
          if (!seen[k]) {
            seen[k] = true;
            out.push(cleaned);
          }
        }
        String(staffIdsRaw || '')
          .split(/[,、，]/)
          .forEach(function (tok) {
            const t = tok.trim();
            if (!t) return;
            const hit = staffNameMap[t] || staffNameLowerMap[t.toLowerCase()];
            if (hit) pushName(hit);
          });
        String(fallbackNamesRaw || '')
          .split(/[,、，]/)
          .forEach(function (tok) {
            const t = tok.trim();
            if (!t) return;
            const hit = staffNameMap[t] || staffNameLowerMap[t.toLowerCase()];
            pushName(hit || t);
          });
        return out.join(', ');
      }

      const resolveTargetRefGas = needsTargetAndStaffLookup
        ? buildTargetResolverGas(assets, facilities, fixtures, otherItems)
        : null;

      // 関連ファイル（添付ファイルに変更がない増分同期時はスキップ）
      const shouldWriteFilesSheet =
        (shouldWrite('assets') || shouldWrite('facilities') || shouldWrite('fixtures') || shouldWrite('otherItems')) &&
        !(hasSelectiveFilter && body.filesChanged === false);
      if (shouldWriteFilesSheet) {
        const fileRecords = [];
        function appendAttachmentRecords(ownerType, ownerId, ownerName, list) {
          (list || []).forEach(function (f) {
            fileRecords.push({
              id: f.id || '',
              ownerType: ownerType,
              ownerId: ownerId || '',
              ownerName: ownerName || '',
              name: f.name || '',
              description: f.description || '',
              kind: f.kind || 'file',
              mimeType: f.mimeType || '',
              size: f.size || 0,
              driveFileId: f.driveFileId || '',
              driveUrl: f.driveUrl || '',
              staticUrl: f.staticUrl || '',
              synced: f.synced ? 'true' : 'false',
              createdAt: f.createdAt || '',
            });
          });
        }
        assets.forEach(function (a) { appendAttachmentRecords('asset', a.id, a.name, a.attachments); });
        facilities.forEach(function (fac) { appendAttachmentRecords('facility', fac.id, fac.name, fac.attachments); });
        fixtures.forEach(function (fix) { appendAttachmentRecords('fixture', fix.id, fix.name, fix.attachments); });
        otherItems.forEach(function (oth) { appendAttachmentRecords('other', oth.id, oth.name, oth.attachments); });
        trackWrittenMeta(
          'files',
          patchOrWriteTableBySchemaGas(ss, 'files', fileRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.files)
        );
        writtenTables.push('files');
      }

      // 船舶・車両（変更があったサブテーブルのみ書き込み可能）
      if (shouldWrite('assets')) {
        const assetSubList = Array.isArray(body.assetSubTables) && body.assetSubTables.length > 0
          ? body.assetSubTables
          : null;
        const writeVessels = !assetSubList || assetSubList.indexOf('vessels') !== -1;
        const writeVehicles = !assetSubList || assetSubList.indexOf('vehicles') !== -1;
        const toAssetRecord = function (a) {
          return {
            name: a.name || '',
            nickname: a.nickname || '',
            registrationNo: a.registrationNo || '',
            model: a.model || '',
            meterValue: a.meterValue !== undefined && a.meterValue !== null ? a.meterValue : '',
            nextInspectionDate: a.nextInspectionDate || '',
            registeredDate: a.registeredDate || '',
            thumbnailUrl: a.thumbnailUrl || '',
            memo: a.memo || '',
            hidden: a.hidden ? 'true' : 'false',
            id: a.id || '',
            thumbnailMediaId: a.thumbnailMediaId || '',
            createdAt: a.createdAt || '',
            updatedAt: a.updatedAt || '',
          };
        };
        if (writeVessels) {
          const vesselRecords = assets.filter(function (a) { return a.category === '船舶'; }).map(toAssetRecord);
          trackWrittenMeta(
            'vessels',
            patchOrWriteTableBySchemaGas(ss, 'vessels', vesselRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.vessels)
          );
          writtenTables.push('vessels');
        }
        if (writeVehicles) {
          const vehicleRecords = assets.filter(function (a) { return a.category !== '船舶'; }).map(toAssetRecord);
          trackWrittenMeta(
            'vehicles',
            patchOrWriteTableBySchemaGas(ss, 'vehicles', vehicleRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.vehicles)
          );
          writtenTables.push('vehicles');
        }
      }

      // スタッフ
      if (shouldWrite('staff')) {
        const staffRecords = staff.map(function (s) {
          return {
            employmentStatus: s.employmentStatus || '在籍',
            employeeNumber: s.employeeNumber || '',
            lastName: s.lastName || '',
            firstName: s.firstName || '',
            lastNameKana: s.lastNameKana || '',
            firstNameKana: s.firstNameKana || '',
            department: s.department || '',
            role: s.role || '',
            authority: parseStaffAuthorityGas(s.authority || ''),
            responsibility: s.responsibility || '',
            password: s.password || '',
            qrCode: s.qrCode || '',
            photoUrl: s.photoUrl || '',
            email: s.email || '',
            lineId: s.lineId || '',
            hidden: s.hidden ? 'true' : 'false',
            id: s.id || '',
            photoMediaId: s.photoMediaId || '',
            tablePrefs: s.tablePrefs || '',
            createdAt: s.createdAt || '',
            updatedAt: s.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'staff',
          patchOrWriteTableBySchemaGas(ss, 'staff', staffRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.staff)
        );
        writtenTables.push('staff');
      }

      // 点検項目一覧
      if (shouldWrite('inspections')) {
        const inspRecords = inspections.map(function (it) {
          return {
            timing: it.timing || '',
            assetId: it.assetId || '',
            category: it.category || '',
            title: it.title || '',
            content: it.content || '',
            checkPoint: it.checkPoint || '',
            diagramUrl: it.diagramUrl || '',
            referenceUrl: it.referenceUrl || '',
            remarks: it.remarks || '',
            hidden: it.hidden ? 'true' : 'false',
            id: it.id || '',
            diagramMediaId: it.diagramMediaId || '',
            referenceMediaId: it.referenceMediaId || '',
            createdAt: it.createdAt || '',
            updatedAt: it.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'inspections',
          patchOrWriteTableBySchemaGas(ss, 'inspections', inspRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.inspections)
        );
        writtenTables.push('inspections');
      }

      // 点検
      if (shouldWrite('inspectionLogs')) {
        const logRecords = inspectionLogs.map(function (log) {
          const resolvedTarget = resolveTargetRefGas(log.assetId, log.assetName);
          const targetLabel = resolvedTarget.name || log.assetName || log.assetId || '';
          const resolvedAssetId = resolvedTarget.id || log.assetId || '';
          const staffLabel = resolveMultiStaffNamesGas(log.staffId, log.assignee);
          return {
            date: log.date || '',
            setType: log.setType || '日常点検',
            assetName: targetLabel,
            assignee: staffLabel,
            remarks: log.remarks || '',
            hidden: log.hidden ? 'true' : 'false',
            id: log.id || '',
            assetId: resolvedAssetId,
            staffId: log.staffId || '',
            createdAt: log.createdAt || '',
            updatedAt: log.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'inspectionLogs',
          patchOrWriteTableBySchemaGas(ss, 'inspectionLogs', logRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.inspectionLogs)
        );
        writtenTables.push('inspectionLogs');
      }

      // 点検詳細
      if (shouldWrite('inspectionLogDetails')) {
        const inspectionTitleMap = {};
        inspections.forEach(function (it) {
          if (it.id) inspectionTitleMap[it.id] = it.title || '';
        });
        const detailRecords = inspectionLogDetails.map(function (d) {
          const titleLabel = d.title || (d.inspectionItemId && inspectionTitleMap[d.inspectionItemId]) || '';
          return {
            title: titleLabel,
            result: d.result || '',
            condition: d.condition || '',
            work: d.work || '',
            photoUrl: d.photoUrl || '',
            plannedMaintenanceDate: d.plannedMaintenanceDate || '',
            remarks: d.remarks || '',
            hidden: d.hidden ? 'true' : 'false',
            id: d.id || '',
            inspectionLogId: d.inspectionLogId || '',
            inspectionItemId: d.inspectionItemId || '',
            photoMediaId: d.photoMediaId || '',
            createdAt: d.createdAt || '',
            updatedAt: d.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'inspectionLogDetails',
          patchOrWriteTableBySchemaGas(ss, 'inspectionLogDetails', detailRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.inspectionLogDetails)
        );
        writtenTables.push('inspectionLogDetails');
      }

      // 整備
      if (shouldWrite('adhocMaintenances')) {
        const adhocRecords = adhocMaintenances.map(function (a) {
          const resolvedTarget = resolveTargetRefGas(a.assetId, a.assetName);
          const targetLabel = resolvedTarget.name || a.assetName || a.assetId || '';
          const resolvedAssetId = resolvedTarget.id || a.assetId || '';
          return {
            status: a.status || '',
            assetName: targetLabel,
            beforePhotoUrl: a.beforePhotoUrl || '',
            location: a.location || '',
            condition: a.condition || '',
            findings: a.findings || '',
            foundDate: a.foundDate || '',
            discoverer: resolveMultiStaffNamesGas(a.discovererStaffId, a.discoverer),
            abnormalityEmail: a.abnormalityEmail || '',
            abnormalityReport: a.abnormalityReport || '',
            maintenanceSchedule: a.maintenanceSchedule || '',
            maintenanceStartDate: a.maintenanceStartDate || '',
            maintenanceEndDate: a.maintenanceEndDate || '',
            plannedWorkDays: a.plannedWorkDays !== undefined && a.plannedWorkDays !== null ? a.plannedWorkDays : '',
            maintenancePlace: a.maintenancePlace || '',
            assignee: resolveMultiStaffNamesGas(a.assigneeStaffId, a.assignee),
            workContent: a.workContent || '',
            reviewer: resolveMultiStaffNamesGas(a.reviewerStaffId, a.reviewer),
            completedDate: a.completedDate || '',
            remarks: a.remarks || '',
            maintenanceEmail: a.maintenanceEmail || '',
            maintenanceReport: a.maintenanceReport || '',
            oneWord: a.oneWord || '',
            hidden: a.hidden ? 'true' : 'false',
            id: a.id || '',
            assetId: resolvedAssetId,
            discovererStaffId: a.discovererStaffId || '',
            assigneeStaffId: a.assigneeStaffId || '',
            reviewerStaffId: a.reviewerStaffId || '',
            beforePhotoMediaId: a.beforePhotoMediaId || '',
            createdAt: a.createdAt || '',
            updatedAt: a.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'adhocMaintenances',
          patchOrWriteTableBySchemaGas(ss, 'adhocMaintenances', adhocRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.adhocMaintenances)
        );
        writtenTables.push('adhocMaintenances');
      }

      // 整備詳細
      if (shouldWrite('adhocMaintenanceDetails')) {
        const adhocDetailRecords = adhocMaintenanceDetails.map(function (d, idx) {
          return {
            mediaUrl: d.mediaUrl || '',
            displayOrder: d.displayOrder !== undefined && d.displayOrder !== null ? d.displayOrder : (idx + 1),
            timing: d.timing || '',
            remarks: d.remarks || '',
            hidden: d.hidden ? 'true' : 'false',
            id: d.id || '',
            adhocMaintenanceId: d.adhocMaintenanceId || '',
            mediaId: d.mediaId || '',
            mediaName: d.mediaName || '',
            mediaMimeType: d.mediaMimeType || '',
            createdAt: d.createdAt || '',
            updatedAt: d.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'adhocMaintenanceDetails',
          patchOrWriteTableBySchemaGas(ss, 'adhocMaintenanceDetails', adhocDetailRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.adhocMaintenanceDetails)
        );
        writtenTables.push('adhocMaintenanceDetails');
      }

      // 整備工程
      if (shouldWrite('adhocMaintenanceProcesses')) {
        const processRecords = adhocMaintenanceProcesses.map(function (p, idx) {
          return {
            workContent: p.workContent || '',
            startDate: p.startDate || '',
            endDate: p.endDate || p.startDate || '',
            status: p.status || '未着手',
            assignee: p.assignee || '',
            memo: p.memo || '',
            displayOrder: p.displayOrder !== undefined && p.displayOrder !== null ? p.displayOrder : (idx + 1),
            hidden: p.hidden ? 'true' : 'false',
            id: p.id || '',
            adhocMaintenanceId: p.adhocMaintenanceId || '',
            assigneeStaffId: p.assigneeStaffId || '',
            linkedProcessIds: Array.isArray(p.linkedProcessIds)
              ? p.linkedProcessIds.filter(function (x) { return Boolean(x); }).join(',')
              : (typeof p.linkedProcessIds === 'string' ? p.linkedProcessIds : ''),
            createdAt: p.createdAt || '',
            updatedAt: p.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'adhocMaintenanceProcesses',
          patchOrWriteTableBySchemaGas(ss, 'adhocMaintenanceProcesses', processRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.adhocMaintenanceProcesses)
        );
        writtenTables.push('adhocMaintenanceProcesses');
      }

      // 施設一覧
      if (shouldWrite('facilities')) {
        const facilityRecords = facilities.map(function (f) {
          return {
            name: f.name || '',
            category: f.category || '',
            location: f.location || '',
            status: f.status || '',
            manager: f.manager || '',
            lastCheckedDate: f.lastCheckedDate || '',
            nextCheckDate: f.nextCheckDate || '',
            thumbnailUrl: f.thumbnailUrl || '',
            remarks: f.remarks || '',
            hidden: f.hidden ? 'true' : 'false',
            id: f.id || '',
            thumbnailMediaId: f.thumbnailMediaId || '',
            createdAt: f.createdAt || '',
            updatedAt: f.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'facilities',
          patchOrWriteTableBySchemaGas(ss, 'facilities', facilityRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.facilities)
        );
        writtenTables.push('facilities');
      }

      // 什器一覧
      if (shouldWrite('fixtures')) {
        const fixtureRecords = fixtures.map(function (item) {
          return {
            name: item.name || '',
            category: item.category || '',
            quantity: item.quantity !== undefined && item.quantity !== null ? item.quantity : '',
            location: item.location || '',
            condition: item.condition || '',
            spec: item.spec || '',
            lastCheckedDate: item.lastCheckedDate || '',
            thumbnailUrl: item.thumbnailUrl || '',
            remarks: item.remarks || '',
            hidden: item.hidden ? 'true' : 'false',
            id: item.id || '',
            thumbnailMediaId: item.thumbnailMediaId || '',
            createdAt: item.createdAt || '',
            updatedAt: item.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'fixtures',
          patchOrWriteTableBySchemaGas(ss, 'fixtures', fixtureRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.fixtures)
        );
        writtenTables.push('fixtures');
      }

      // 他（項目外設備）
      if (shouldWrite('otherItems')) {
        const otherRecords = otherItems.map(function (o) {
          return {
            name: o.name || '',
            category: o.category || '',
            location: o.location || '',
            status: o.status || '',
            manager: o.manager || '',
            lastCheckedDate: o.lastCheckedDate || '',
            nextCheckDate: o.nextCheckDate || '',
            thumbnailUrl: o.thumbnailUrl || '',
            remarks: o.remarks || '',
            hidden: o.hidden ? 'true' : 'false',
            id: o.id || '',
            thumbnailMediaId: o.thumbnailMediaId || '',
            createdAt: o.createdAt || '',
            updatedAt: o.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'otherItems',
          patchOrWriteTableBySchemaGas(ss, 'otherItems', otherRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.otherItems)
        );
        writtenTables.push('otherItems');
      }

      // 選択肢マスタ
      if (shouldWrite('masterOptions')) {
        const MASTER_GROUP_LABELS = {
          staff_responsibility: 'スタッフ担当',
          inspection_timing: '点検タイミング',
          inspection_category: '点検区分',
          facility_category: '施設区分',
          fixture_category: '什器区分',
          fixture_location: '什器場所',
          other_category: '他区分',
          other_location: '他場所',
        };
        const optionRecords = masterOptions.map(function (m) {
          return {
            groupLabel: MASTER_GROUP_LABELS[m.group] || m.group || '',
            group: m.group || '',
            label: m.label || '',
            remarks: m.remarks || '',
            hidden: m.hidden ? 'true' : 'false',
            id: m.id || '',
            createdAt: m.createdAt || '',
            updatedAt: m.updatedAt || '',
          };
        });
        trackWrittenMeta(
          'masterOptions',
          patchOrWriteTableBySchemaGas(ss, 'masterOptions', optionRecords, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy, claimedIds, rowPatches.masterOptions)
        );
        writtenTables.push('masterOptions');
      }

      if (!hasSelectiveFilter) {
        migrateLegacyStaffAndMasterLabels(ss, syncedNames, syncedSheetIds, headerOverrides, getSheetCacheLazy(), claimedIds);
      }

      // 設定JSON保存（設定変更時またはタブ名/GIDが新たに学習された場合に保存）
      let resolvedSpreadsheetName = '';
      if (shouldWrite('settings') || sheetMetadataChanged) {
        const savedSettings = getSavedSettingsLazy();
        const folder = getFolderLazy();
        resolvedSpreadsheetName = ss.getName();
        const settingsPayload = {
          gasWebAppUrl: settings.gasWebAppUrl || (savedSettings && savedSettings.gasWebAppUrl) || '',
          spreadsheetUrl: settings.spreadsheetUrl || ss.getUrl(),
          spreadsheetName: resolvedSpreadsheetName,
          driveFolderId: settings.driveFolderId || folder.getId(),
          theme: settings.theme || (savedSettings && savedSettings.theme) || 'light',
          textSize: settings.textSize || (savedSettings && savedSettings.textSize) || 'md',
          versionTenths: Number(settings.versionTenths || (savedSettings && savedSettings.versionTenths) || 1),
          autoSync: settings.autoSync !== false,
          lastSyncedAt: syncedAt,
          sheetNames: syncedNames,
          sheetIds: syncedSheetIds,
          sheetHeaderOverrides: headerOverrides,
          updatedAt: db.updatedAt || syncedAt,
        };
        writeSettingsJson(folder, settingsPayload);
        if (writtenTables.indexOf('settings') === -1) {
          writtenTables.push('settings');
        }
      }

      invalidateLoadCache(ss.getId());

      return jsonOutput({
        ok: true,
        mode: 'spreadsheet',
        settingsStorage: 'drive-json',
        settingsFile: SETTINGS_JSON_FILE,
        syncedAt: syncedAt,
        spreadsheetId: ss.getId(),
        spreadsheetName: resolvedSpreadsheetName || settings.spreadsheetName || undefined,
        sheetNames: syncedNames,
        sheetIds: syncedSheetIds,
        writtenOtherItems: otherItems.length,
        writtenMasterOptions: masterOptions.length,
        writtenTables: writtenTables,
        rewrittenDriveUrlsCount: rewrittenDriveUrlsCount,
        resolvedUrls: resolvedUrls,
      });
    }

    return jsonOutput({ ok: false, error: 'Unknown POST action: ' + action });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err) });
  }
}
`;

export interface GasSyncResult {
  ok: boolean;
  message: string;
  syncedAt?: string;
  updatedDb?: SeibiDatabase;
  skipped?: boolean;
  writtenTables?: string[];
}

type SyncTableKey =
  | 'settings'
  | 'assets'
  | 'staff'
  | 'inspections'
  | 'inspectionLogs'
  | 'inspectionLogDetails'
  | 'adhocMaintenances'
  | 'adhocMaintenanceDetails'
  | 'adhocMaintenanceProcesses'
  | 'facilities'
  | 'fixtures'
  | 'otherItems'
  | 'masterOptions';

const ALL_SYNC_TABLE_KEYS: SyncTableKey[] = [
  'settings',
  'assets',
  'staff',
  'inspections',
  'inspectionLogs',
  'inspectionLogDetails',
  'adhocMaintenances',
  'adhocMaintenanceDetails',
  'adhocMaintenanceProcesses',
  'facilities',
  'fixtures',
  'otherItems',
  'masterOptions',
];

type RowPatchTableKey =
  | 'files'
  | 'vessels'
  | 'vehicles'
  | 'staff'
  | 'inspections'
  | 'inspectionLogs'
  | 'inspectionLogDetails'
  | 'adhocMaintenances'
  | 'adhocMaintenanceDetails'
  | 'adhocMaintenanceProcesses'
  | 'facilities'
  | 'fixtures'
  | 'otherItems'
  | 'masterOptions';

interface TableRowSnapshot {
  ids: string[];
  byId: Record<string, string>;
}

interface RowPatchSpec {
  upsertIds: string[];
  deletedIds: string[];
}

const arraySignatureCache = new WeakMap<readonly unknown[], string>();

function getCachedArraySignature(list: readonly unknown[] | undefined): string {
  if (!list || list.length === 0) return '[]';
  const cached = arraySignatureCache.get(list);
  if (cached !== undefined) return cached;
  const serialized = JSON.stringify(list);
  arraySignatureCache.set(list, serialized);
  return serialized;
}

const assetsSubSignatureCache = new WeakMap<
  readonly unknown[],
  { vessels: string; vehicles: string }
>();

function getAssetSubSignatures(assets: SeibiDatabase['assets']): {
  vessels: string;
  vehicles: string;
} {
  if (!assets || assets.length === 0) return { vessels: '[]', vehicles: '[]' };
  const cached = assetsSubSignatureCache.get(assets);
  if (cached) return cached;
  const vessels = assets.filter((a) => a.category === '船舶');
  const vehicles = assets.filter((a) => a.category !== '船舶');
  const res = {
    vessels: JSON.stringify(vessels),
    vehicles: JSON.stringify(vehicles),
  };
  assetsSubSignatureCache.set(assets, res);
  return res;
}

function buildFilesSignature(db: SeibiDatabase): string {
  const parts: string[] = [];
  const collect = (
    ownerType: string,
    list: Array<{ id?: string; name?: string; attachments?: unknown[] }> | undefined
  ) => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const atts = item.attachments;
      if (atts && atts.length > 0) {
        parts.push(`${ownerType}:${item.id || ''}:${item.name || ''}:${getCachedArraySignature(atts)}`);
      }
    }
  };
  collect('asset', db.assets);
  collect('facility', db.facilities);
  collect('fixture', db.fixtures);
  collect('other', db.otherItems);
  return parts.join('|');
}

function buildRowSnapshotFromList(list: ReadonlyArray<{ id?: string }> | undefined): TableRowSnapshot {
  const ids: string[] = [];
  const byId: Record<string, string> = {};
  if (!list) return { ids, byId };
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    const rid = typeof item?.id === 'string' ? item.id.trim() : '';
    if (!rid) continue;
    ids.push(rid);
    byId[rid] = JSON.stringify(item);
  }
  return { ids, byId };
}

function buildFilesRowSnapshot(db: SeibiDatabase): TableRowSnapshot {
  const ids: string[] = [];
  const byId: Record<string, string> = {};
  const collect = (
    ownerType: string,
    list: Array<{ id?: string; name?: string; attachments?: Array<{ id?: string }> }> | undefined
  ) => {
    if (!list) return;
    for (let i = 0; i < list.length; i++) {
      const owner = list[i];
      const atts = owner.attachments;
      if (!atts || atts.length === 0) continue;
      for (let j = 0; j < atts.length; j++) {
        const att = atts[j];
        const rid = typeof att?.id === 'string' ? att.id.trim() : '';
        if (!rid) continue;
        ids.push(rid);
        byId[rid] = JSON.stringify({
          ownerType,
          ownerId: owner.id || '',
          ownerName: owner.name || '',
          att,
        });
      }
    }
  };
  collect('asset', db.assets);
  collect('facility', db.facilities);
  collect('fixture', db.fixtures);
  collect('other', db.otherItems);
  return { ids, byId };
}

function computeAllRowSnapshots(db: SeibiDatabase): Record<RowPatchTableKey, TableRowSnapshot> {
  const assets = db.assets || [];
  return {
    files: buildFilesRowSnapshot(db),
    vessels: buildRowSnapshotFromList(assets.filter((a) => a.category === '船舶')),
    vehicles: buildRowSnapshotFromList(assets.filter((a) => a.category !== '船舶')),
    staff: buildRowSnapshotFromList(db.staff),
    inspections: buildRowSnapshotFromList(db.inspections),
    inspectionLogs: buildRowSnapshotFromList(db.inspectionLogs),
    inspectionLogDetails: buildRowSnapshotFromList(db.inspectionLogDetails),
    adhocMaintenances: buildRowSnapshotFromList(db.adhocMaintenances),
    adhocMaintenanceDetails: buildRowSnapshotFromList(db.adhocMaintenanceDetails),
    adhocMaintenanceProcesses: buildRowSnapshotFromList(db.adhocMaintenanceProcesses),
    facilities: buildRowSnapshotFromList(db.facilities),
    fixtures: buildRowSnapshotFromList(db.fixtures),
    otherItems: buildRowSnapshotFromList(db.otherItems),
    masterOptions: buildRowSnapshotFromList(db.masterOptions),
  };
}

function computeRowPatch(
  prevSnap: TableRowSnapshot | undefined,
  nextSnap: TableRowSnapshot
): RowPatchSpec | null {
  if (!prevSnap || prevSnap.ids.length === 0) return null;

  // Guard against duplicate IDs in either snapshot
  const prevIdSet = new Set(prevSnap.ids);
  const nextIdSet = new Set(nextSnap.ids);
  if (prevIdSet.size !== prevSnap.ids.length || nextIdSet.size !== nextSnap.ids.length) {
    return null;
  }

  // Verify relative order of surviving existing IDs did not change (if reordered, use full write)
  let prevSurvivingCursor = 0;
  const survivingPrevOrder = prevSnap.ids.filter((id) => nextIdSet.has(id));
  for (let i = 0; i < nextSnap.ids.length; i++) {
    const nid = nextSnap.ids[i];
    if (!prevIdSet.has(nid)) continue;
    if (survivingPrevOrder[prevSurvivingCursor] !== nid) {
      return null;
    }
    prevSurvivingCursor++;
  }

  const upsertIds: string[] = [];
  for (let i = 0; i < nextSnap.ids.length; i++) {
    const nid = nextSnap.ids[i];
    if (!prevIdSet.has(nid) || prevSnap.byId[nid] !== nextSnap.byId[nid]) {
      upsertIds.push(nid);
    }
  }

  const deletedIds: string[] = [];
  for (let i = 0; i < prevSnap.ids.length; i++) {
    const pid = prevSnap.ids[i];
    if (!nextIdSet.has(pid)) {
      deletedIds.push(pid);
    }
  }

  const totalOps = upsertIds.length + deletedIds.length;
  if (totalOps === 0 || totalOps > 25) return null;
  return { upsertIds, deletedIds };
}

function computeTableSignatures(db: SeibiDatabase): Record<SyncTableKey, string> {
  const settingsStable = {
    theme: db.settings.theme,
    textSize: db.settings.textSize,
    versionTenths: db.settings.versionTenths,
    autoSync: db.settings.autoSync,
    sheetNames: resolveSheetNames(db.settings.sheetNames),
    sheetIds: sanitizeSheetIds(db.settings.sheetIds),
    sheetHeaderOverrides: sanitizeSheetHeaderOverrides(db.settings.sheetHeaderOverrides),
  };
  return {
    settings: JSON.stringify(settingsStable),
    assets: getCachedArraySignature(db.assets),
    staff: getCachedArraySignature(db.staff),
    inspections: getCachedArraySignature(db.inspections),
    inspectionLogs: getCachedArraySignature(db.inspectionLogs),
    inspectionLogDetails: getCachedArraySignature(db.inspectionLogDetails),
    adhocMaintenances: getCachedArraySignature(db.adhocMaintenances),
    adhocMaintenanceDetails: getCachedArraySignature(db.adhocMaintenanceDetails),
    adhocMaintenanceProcesses: getCachedArraySignature(db.adhocMaintenanceProcesses),
    facilities: getCachedArraySignature(db.facilities),
    fixtures: getCachedArraySignature(db.fixtures),
    otherItems: getCachedArraySignature(db.otherItems),
    masterOptions: getCachedArraySignature(db.masterOptions),
  };
}

let lastSyncedSnapshot: {
  spreadsheetId: string;
  signatures: Record<SyncTableKey, string>;
  assetSubSignatures: { vessels: string; vehicles: string };
  filesSignature: string;
  rowSnapshots: Record<RowPatchTableKey, TableRowSnapshot>;
} | null = null;

export type ExistingSheetsMap = Partial<Record<SyncTableKey, boolean>>;

export function recordSyncedDatabaseSnapshot(
  db: SeibiDatabase,
  spreadsheetUrl?: string,
  syncedTables?: ExistingSheetsMap
): void {
  const ssId = extractSpreadsheetId(spreadsheetUrl || db.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL);
  const signatures = computeTableSignatures(db);
  const assetSubSignatures = getAssetSubSignatures(db.assets);
  const filesSignature = buildFilesSignature(db);
  const rowSnapshots = computeAllRowSnapshots(db);
  if (syncedTables) {
    for (const key of ALL_SYNC_TABLE_KEYS) {
      if (syncedTables[key] === false) {
        signatures[key] = '';
        if (key === 'assets') {
          assetSubSignatures.vessels = '';
          assetSubSignatures.vehicles = '';
          rowSnapshots.vessels = { ids: [], byId: {} };
          rowSnapshots.vehicles = { ids: [], byId: {} };
        } else if (key !== 'settings') {
          rowSnapshots[key] = { ids: [], byId: {} };
        }
      }
    }
  }
  lastSyncedSnapshot = {
    spreadsheetId: ssId,
    signatures,
    assetSubSignatures,
    filesSignature,
    rowSnapshots,
  };
}

export function clearSyncedDatabaseSnapshot(): void {
  lastSyncedSnapshot = null;
}

export function hasPendingIncrementalChanges(
  db: SeibiDatabase,
  spreadsheetUrl?: string
): boolean {
  if (!lastSyncedSnapshot) return false;
  const ssId = extractSpreadsheetId(
    spreadsheetUrl || db.settings.spreadsheetUrl || DEFAULT_SPREADSHEET_URL
  );
  if (lastSyncedSnapshot.spreadsheetId !== ssId) return false;
  const currentSignatures = computeTableSignatures(db);
  return ALL_SYNC_TABLE_KEYS.some(
    (key) => currentSignatures[key] !== lastSyncedSnapshot!.signatures[key]
  );
}

function hasAnyPendingMediaUpload(db: SeibiDatabase): boolean {
  const checkAttachments = (
    list: Array<{
      thumbnailMediaId?: string;
      thumbnailUrl?: string;
      attachments?: Array<{ synced?: boolean; driveFileId?: string; driveUrl?: string; staticUrl?: string }>;
    }> | undefined
  ) => {
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (item.thumbnailMediaId && (!item.thumbnailUrl || item.thumbnailUrl.startsWith('blob:'))) {
        return true;
      }
      const atts = item.attachments;
      if (atts) {
        for (let j = 0; j < atts.length; j++) {
          const att = atts[j];
          if (!att.synced && !att.driveFileId && !att.driveUrl && !att.staticUrl) {
            return true;
          }
        }
      }
    }
    return false;
  };
  if (checkAttachments(db.otherItems)) return true;
  if (checkAttachments(db.assets)) return true;
  if (checkAttachments(db.facilities)) return true;
  if (checkAttachments(db.fixtures)) return true;
  for (const s of db.staff || []) {
    if (s.photoMediaId && (!s.photoUrl || s.photoUrl.startsWith('blob:'))) return true;
  }
  for (const it of db.inspections || []) {
    if (it.diagramMediaId && (!it.diagramUrl || it.diagramUrl.startsWith('blob:'))) return true;
    if (it.referenceMediaId && (!it.referenceUrl || it.referenceUrl.startsWith('blob:'))) return true;
  }
  for (const d of db.inspectionLogDetails || []) {
    if (d.photoMediaId && (!d.photoUrl || d.photoUrl.startsWith('blob:'))) return true;
  }
  for (const d of db.adhocMaintenanceDetails || []) {
    if (d.mediaId && (!d.mediaUrl || d.mediaUrl.startsWith('blob:'))) return true;
  }
  for (const a of db.adhocMaintenances || []) {
    if (a.beforePhotoMediaId && (!a.beforePhotoUrl || a.beforePhotoUrl.startsWith('blob:'))) {
      return true;
    }
  }
  return false;
}

function buildIncrementalSyncDataPayload(
  clonedDb: SeibiDatabase,
  changedTables: SyncTableKey[] | undefined
): Record<string, unknown> {
  if (!changedTables || changedTables.length === 0) {
    return clonedDb as unknown as Record<string, unknown>;
  }
  const changedSet = new Set<SyncTableKey>(changedTables);
  const needsFileOwners =
    changedSet.has('assets') ||
    changedSet.has('facilities') ||
    changedSet.has('fixtures') ||
    changedSet.has('otherItems');
  const needsTargetLookup =
    changedSet.has('inspectionLogs') || changedSet.has('adhocMaintenances');

  const payload: Record<string, unknown> = {
    schemaVersion: clonedDb.schemaVersion,
    updatedAt: clonedDb.updatedAt,
    settings: clonedDb.settings,
  };

  if (changedSet.has('assets')) {
    payload.assets = clonedDb.assets;
  } else if (needsFileOwners) {
    payload.assets = (clonedDb.assets || []).map((a) => ({
      id: a.id,
      name: a.name,
      attachments: a.attachments || [],
    }));
  } else if (needsTargetLookup) {
    payload.assets = (clonedDb.assets || []).map((a) => ({ id: a.id, name: a.name }));
  }

  if (changedSet.has('facilities')) {
    payload.facilities = clonedDb.facilities;
  } else if (needsFileOwners) {
    payload.facilities = (clonedDb.facilities || []).map((f) => ({
      id: f.id,
      name: f.name,
      attachments: f.attachments || [],
    }));
  } else if (needsTargetLookup) {
    payload.facilities = (clonedDb.facilities || []).map((f) => ({ id: f.id, name: f.name }));
  }

  if (changedSet.has('fixtures')) {
    payload.fixtures = clonedDb.fixtures;
  } else if (needsFileOwners) {
    payload.fixtures = (clonedDb.fixtures || []).map((fx) => ({
      id: fx.id,
      name: fx.name,
      attachments: fx.attachments || [],
    }));
  } else if (needsTargetLookup) {
    payload.fixtures = (clonedDb.fixtures || []).map((fx) => ({ id: fx.id, name: fx.name }));
  }

  if (changedSet.has('otherItems')) {
    payload.otherItems = clonedDb.otherItems;
  } else if (needsFileOwners) {
    payload.otherItems = (clonedDb.otherItems || []).map((o) => ({
      id: o.id,
      name: o.name,
      attachments: o.attachments || [],
    }));
  } else if (needsTargetLookup) {
    payload.otherItems = (clonedDb.otherItems || []).map((o) => ({ id: o.id, name: o.name }));
  }

  if (changedSet.has('staff')) {
    payload.staff = clonedDb.staff;
  } else if (needsTargetLookup) {
    payload.staff = (clonedDb.staff || []).map((s) => ({
      id: s.id,
      lastName: s.lastName,
      firstName: s.firstName,
    }));
  }

  if (changedSet.has('inspections')) {
    payload.inspections = clonedDb.inspections;
  } else if (changedSet.has('inspectionLogDetails')) {
    payload.inspections = (clonedDb.inspections || []).map((it) => ({
      id: it.id,
      title: it.title,
    }));
  }

  if (changedSet.has('inspectionLogs')) payload.inspectionLogs = clonedDb.inspectionLogs;
  if (changedSet.has('inspectionLogDetails')) {
    payload.inspectionLogDetails = clonedDb.inspectionLogDetails;
  }
  if (changedSet.has('adhocMaintenances')) payload.adhocMaintenances = clonedDb.adhocMaintenances;
  if (changedSet.has('adhocMaintenanceDetails')) {
    payload.adhocMaintenanceDetails = clonedDb.adhocMaintenanceDetails;
  }
  if (changedSet.has('adhocMaintenanceProcesses')) {
    payload.adhocMaintenanceProcesses = clonedDb.adhocMaintenanceProcesses;
  }
  if (changedSet.has('masterOptions')) payload.masterOptions = clonedDb.masterOptions;

  return payload;
}

export function mergeSyncedMediaMetadata(
  current: SeibiDatabase,
  synced: SeibiDatabase,
  syncedAt: string
): SeibiDatabase {
  const syncedAssetThumbByMediaId = new Map<string, string>();
  const syncedStaffPhotoByMediaId = new Map<string, string>();
  const syncedInspectionImgByMediaId = new Map<string, string>();
  const syncedInspectionDetailPhotoByMediaId = new Map<string, string>();
  const syncedAdhocBeforePhotoByMediaId = new Map<string, string>();
  const syncedAdhocDetailMediaByMediaId = new Map<string, string>();
  const syncedFacilityThumbByMediaId = new Map<string, string>();
  const syncedFixtureThumbByMediaId = new Map<string, string>();
  const syncedOtherThumbByMediaId = new Map<string, string>();
  const syncedAttById = new Map<
    string,
    { driveFileId?: string; driveUrl?: string; synced?: boolean }
  >();

  (synced.otherItems || []).forEach((o) => {
    if (o.thumbnailMediaId && o.thumbnailUrl) {
      syncedOtherThumbByMediaId.set(o.thumbnailMediaId, o.thumbnailUrl);
    }
    (o.attachments || []).forEach((att) => {
      if (att.synced || att.driveFileId || att.driveUrl) {
        syncedAttById.set(att.id, {
          driveFileId: att.driveFileId,
          driveUrl: att.driveUrl,
          synced: true,
        });
      }
    });
  });

  (synced.assets || []).forEach((a) => {
    if (a.thumbnailMediaId && a.thumbnailUrl) {
      syncedAssetThumbByMediaId.set(a.thumbnailMediaId, a.thumbnailUrl);
    }
    (a.attachments || []).forEach((att) => {
      if (att.synced || att.driveFileId || att.driveUrl) {
        syncedAttById.set(att.id, {
          driveFileId: att.driveFileId,
          driveUrl: att.driveUrl,
          synced: true,
        });
      }
    });
  });

  (synced.staff || []).forEach((s) => {
    if (s.photoMediaId && s.photoUrl) {
      syncedStaffPhotoByMediaId.set(s.photoMediaId, s.photoUrl);
    }
  });

  (synced.inspections || []).forEach((it) => {
    if (it.diagramMediaId && it.diagramUrl) {
      syncedInspectionImgByMediaId.set(it.diagramMediaId, it.diagramUrl);
    }
    if (it.referenceMediaId && it.referenceUrl) {
      syncedInspectionImgByMediaId.set(it.referenceMediaId, it.referenceUrl);
    }
  });

  (synced.inspectionLogDetails || []).forEach((d) => {
    if (d.photoMediaId && d.photoUrl) {
      syncedInspectionDetailPhotoByMediaId.set(d.photoMediaId, d.photoUrl);
    }
  });

  (synced.adhocMaintenances || []).forEach((a) => {
    if (a.beforePhotoMediaId && a.beforePhotoUrl) {
      syncedAdhocBeforePhotoByMediaId.set(a.beforePhotoMediaId, a.beforePhotoUrl);
    }
  });

  (synced.adhocMaintenanceDetails || []).forEach((d) => {
    if (d.mediaId && d.mediaUrl) {
      syncedAdhocDetailMediaByMediaId.set(d.mediaId, d.mediaUrl);
    }
  });

  (synced.facilities || []).forEach((f) => {
    if (f.thumbnailMediaId && f.thumbnailUrl) {
      syncedFacilityThumbByMediaId.set(f.thumbnailMediaId, f.thumbnailUrl);
    }
    (f.attachments || []).forEach((att) => {
      if (att.synced || att.driveFileId || att.driveUrl) {
        syncedAttById.set(att.id, {
          driveFileId: att.driveFileId,
          driveUrl: att.driveUrl,
          synced: true,
        });
      }
    });
  });

  (synced.fixtures || []).forEach((item) => {
    if (item.thumbnailMediaId && item.thumbnailUrl) {
      syncedFixtureThumbByMediaId.set(item.thumbnailMediaId, item.thumbnailUrl);
    }
    (item.attachments || []).forEach((att) => {
      if (att.synced || att.driveFileId || att.driveUrl) {
        syncedAttById.set(att.id, {
          driveFileId: att.driveFileId,
          driveUrl: att.driveUrl,
          synced: true,
        });
      }
    });
  });

  const syncedAssetThumbById = new Map<string, string>();
  const syncedAdhocBeforeById = new Map<string, string>();
  const syncedAdhocDetailById = new Map<string, string>();
  const syncedInspDiagramById = new Map<string, string>();
  const syncedInspRefById = new Map<string, string>();
  (synced.assets || []).forEach((a) => {
    if (a.id && a.thumbnailUrl && isRenderableMediaUrl(a.thumbnailUrl)) {
      syncedAssetThumbById.set(a.id, a.thumbnailUrl);
    }
  });
  (synced.adhocMaintenances || []).forEach((a) => {
    if (a.id && a.beforePhotoUrl && isRenderableMediaUrl(a.beforePhotoUrl)) {
      syncedAdhocBeforeById.set(a.id, a.beforePhotoUrl);
    }
  });
  (synced.adhocMaintenanceDetails || []).forEach((d) => {
    if (d.id && d.mediaUrl && isRenderableMediaUrl(d.mediaUrl)) {
      syncedAdhocDetailById.set(d.id, d.mediaUrl);
    }
  });
  (synced.inspections || []).forEach((it) => {
    if (it.id && it.diagramUrl && isRenderableMediaUrl(it.diagramUrl)) {
      syncedInspDiagramById.set(it.id, it.diagramUrl);
    }
    if (it.id && it.referenceUrl && isRenderableMediaUrl(it.referenceUrl)) {
      syncedInspRefById.set(it.id, it.referenceUrl);
    }
  });

  return {
    ...current,
    settings: {
      ...current.settings,
      sheetNames: synced.settings.sheetNames
        ? resolveSheetNames(synced.settings.sheetNames)
        : current.settings.sheetNames,
      sheetIds: {
        ...sanitizeSheetIds(current.settings.sheetIds),
        ...sanitizeSheetIds(synced.settings.sheetIds),
      },
      spreadsheetName: synced.settings.spreadsheetName || current.settings.spreadsheetName,
      lastSyncedAt: syncedAt,
    },
    adhocMaintenances: (current.adhocMaintenances || []).map((a) => {
      const byId = syncedAdhocBeforeById.get(a.id);
      if (byId && (!a.beforePhotoUrl || !isRenderableMediaUrl(a.beforePhotoUrl))) {
        return { ...a, beforePhotoUrl: byId };
      }
      if (a.beforePhotoMediaId && !a.beforePhotoUrl) {
        const matchedUrl = syncedAdhocBeforePhotoByMediaId.get(a.beforePhotoMediaId);
        if (matchedUrl) {
          return { ...a, beforePhotoUrl: matchedUrl };
        }
      }
      return a;
    }),
    adhocMaintenanceDetails: (current.adhocMaintenanceDetails || []).map((d) => {
      const byId = syncedAdhocDetailById.get(d.id);
      if (byId && (!d.mediaUrl || !isRenderableMediaUrl(d.mediaUrl))) {
        return { ...d, mediaUrl: byId };
      }
      if (d.mediaId && !d.mediaUrl) {
        const matchedUrl = syncedAdhocDetailMediaByMediaId.get(d.mediaId);
        if (matchedUrl) {
          return { ...d, mediaUrl: matchedUrl };
        }
      }
      return d;
    }),
    inspectionLogDetails: (current.inspectionLogDetails || []).map((d) => {
      if (d.photoMediaId && !d.photoUrl) {
        const matchedUrl = syncedInspectionDetailPhotoByMediaId.get(d.photoMediaId);
        if (matchedUrl) {
          return { ...d, photoUrl: matchedUrl };
        }
      }
      return d;
    }),
    inspections: (current.inspections || []).map((it) => {
      let nextDiagramUrl = it.diagramUrl;
      let nextReferenceUrl = it.referenceUrl;
      const diagById = syncedInspDiagramById.get(it.id);
      if (diagById && (!nextDiagramUrl || !isRenderableMediaUrl(nextDiagramUrl))) {
        nextDiagramUrl = diagById;
      } else if (it.diagramMediaId && !nextDiagramUrl) {
        nextDiagramUrl = syncedInspectionImgByMediaId.get(it.diagramMediaId) || nextDiagramUrl;
      }
      const refById = syncedInspRefById.get(it.id);
      if (refById && (!nextReferenceUrl || !isRenderableMediaUrl(nextReferenceUrl))) {
        nextReferenceUrl = refById;
      } else if (it.referenceMediaId && !nextReferenceUrl) {
        nextReferenceUrl =
          syncedInspectionImgByMediaId.get(it.referenceMediaId) || nextReferenceUrl;
      }
      if (nextDiagramUrl !== it.diagramUrl || nextReferenceUrl !== it.referenceUrl) {
        return { ...it, diagramUrl: nextDiagramUrl, referenceUrl: nextReferenceUrl };
      }
      return it;
    }),
    staff: (current.staff || []).map((s) => {
      if (s.photoMediaId && !s.photoUrl) {
        const matchedUrl = syncedStaffPhotoByMediaId.get(s.photoMediaId);
        if (matchedUrl) {
          return { ...s, photoUrl: matchedUrl };
        }
      }
      return s;
    }),
    assets: (current.assets || []).map((a) => {
      let nextThumbUrl = a.thumbnailUrl;
      const byId = syncedAssetThumbById.get(a.id);
      if (byId && (!nextThumbUrl || !isRenderableMediaUrl(nextThumbUrl))) {
        nextThumbUrl = byId;
      } else if (a.thumbnailMediaId && !nextThumbUrl) {
        nextThumbUrl = syncedAssetThumbByMediaId.get(a.thumbnailMediaId) || nextThumbUrl;
      }
      const nextAttachments = (a.attachments || []).map((att) => {
        const match = syncedAttById.get(att.id);
        if (match) {
          return {
            ...att,
            driveFileId: att.driveFileId || match.driveFileId,
            driveUrl: att.driveUrl || match.driveUrl,
            synced: true,
          };
        }
        return att;
      });
      return {
        ...a,
        thumbnailUrl: nextThumbUrl,
        attachments: nextAttachments,
      };
    }),
    facilities: (current.facilities || []).map((f) => {
      let nextThumbUrl = f.thumbnailUrl;
      if (f.thumbnailMediaId && !nextThumbUrl) {
        nextThumbUrl = syncedFacilityThumbByMediaId.get(f.thumbnailMediaId) || nextThumbUrl;
      }
      const nextAttachments = (f.attachments || []).map((att) => {
        const match = syncedAttById.get(att.id);
        if (match) {
          return {
            ...att,
            driveFileId: att.driveFileId || match.driveFileId,
            driveUrl: att.driveUrl || match.driveUrl,
            synced: true,
          };
        }
        return att;
      });
      return {
        ...f,
        thumbnailUrl: nextThumbUrl,
        attachments: nextAttachments,
      };
    }),
    fixtures: (current.fixtures || []).map((item) => {
      let nextThumbUrl = item.thumbnailUrl;
      if (item.thumbnailMediaId && !nextThumbUrl) {
        nextThumbUrl = syncedFixtureThumbByMediaId.get(item.thumbnailMediaId) || nextThumbUrl;
      }
      const nextAttachments = (item.attachments || []).map((att) => {
        const match = syncedAttById.get(att.id);
        if (match) {
          return {
            ...att,
            driveFileId: att.driveFileId || match.driveFileId,
            driveUrl: att.driveUrl || match.driveUrl,
            synced: true,
          };
        }
        return att;
      });
      return {
        ...item,
        thumbnailUrl: nextThumbUrl,
        attachments: nextAttachments,
      };
    }),
    otherItems: (current.otherItems || []).map((o) => {
      let nextThumbUrl = o.thumbnailUrl;
      if (o.thumbnailMediaId && !nextThumbUrl) {
        nextThumbUrl = syncedOtherThumbByMediaId.get(o.thumbnailMediaId) || nextThumbUrl;
      }
      const nextAttachments = (o.attachments || []).map((att) => {
        const match = syncedAttById.get(att.id);
        if (match) {
          return {
            ...att,
            driveFileId: att.driveFileId || match.driveFileId,
            driveUrl: att.driveUrl || match.driveUrl,
            synced: true,
          };
        }
        return att;
      });
      return {
        ...o,
        thumbnailUrl: nextThumbUrl,
        attachments: nextAttachments,
      };
    }),
  };
}

export async function testGasConnection(
  gasUrl: string,
  spreadsheetUrl: string,
  folderId: string
): Promise<{ ok: boolean; message: string; spreadsheetName?: string; folderName?: string }> {
  const trimmed = gasUrl.trim();
  if (!trimmed) {
    return { ok: false, message: 'GASウェブアプリURLが設定されていません。' };
  }
  try {
    const url = new URL(trimmed);
    url.searchParams.set('action', 'ping');
    url.searchParams.set('spreadsheetUrl', spreadsheetUrl || DEFAULT_SPREADSHEET_URL);
    url.searchParams.set('spreadsheetId', extractSpreadsheetId(spreadsheetUrl));
    url.searchParams.set('folderId', extractDriveFolderId(folderId) || DEFAULT_DRIVE_FOLDER_ID);

    const res = await fetch(url.toString(), { method: 'GET', redirect: 'follow' });
    if (!res.ok) {
      return { ok: false, message: `接続エラー (HTTP ${res.status})` };
    }
    const json = await res.json();
    if (json.ok) {
      if (json.mode !== 'spreadsheet' && !json.spreadsheetId) {
        return {
          ok: false,
          message:
            '旧バージョンのGASがデプロイされています。最新のCode.gsを反映して「新しいデプロイ」で更新してください。',
        };
      }
      return {
        ok: true,
        spreadsheetName: json.spreadsheetName,
        folderName: json.folderName,
        message: '接続成功: スプレッドシートとGoogleドライブに接続しました。',
      };
    }
    return { ok: false, message: json.error || 'GASからエラーが返されました。' };
  } catch (err) {
    return {
      ok: false,
      message: `接続できませんでした。デプロイ権限（「全員」）を確認してください。(${err instanceof Error ? err.message : 'Network error'})`,
    };
  }
}

export async function pushDatabaseToGas(
  gasUrl: string,
  spreadsheetUrl: string,
  folderId: string,
  db: SeibiDatabase,
  mediaFolderId?: string,
  options?: { forceFull?: boolean; keepalive?: boolean }
): Promise<GasSyncResult> {
  const trimmed = gasUrl.trim();
  if (!trimmed) {
    return { ok: false, message: 'GAS URLが未設定です。' };
  }

  const normalizedFolderId = extractDriveFolderId(folderId) || DEFAULT_DRIVE_FOLDER_ID;
  const normalizedMediaFolderId = extractOptionalDriveFolderId(mediaFolderId || '');
  const normalizedSpreadsheetUrl = spreadsheetUrl.trim() || DEFAULT_SPREADSHEET_URL;
  const spreadsheetId = extractSpreadsheetId(normalizedSpreadsheetUrl);
  const forceFull = Boolean(options?.forceFull);

  try {
    // Fast O(1) skip when nothing changed and no local media is pending upload
    if (!forceFull && lastSyncedSnapshot && lastSyncedSnapshot.spreadsheetId === spreadsheetId) {
      const quickSigs = computeTableSignatures(db);
      const quickChanged = ALL_SYNC_TABLE_KEYS.filter(
        (key) => quickSigs[key] !== lastSyncedSnapshot!.signatures[key]
      );
      if (quickChanged.length === 0 && !hasAnyPendingMediaUpload(db)) {
        return {
          ok: true,
          skipped: true,
          message: '変更がないため同期をスキップしました。',
          syncedAt: db.settings.lastSyncedAt || new Date().toISOString(),
          updatedDb: db,
          writtenTables: [],
        };
      }
    }

    const rawClonedDb: SeibiDatabase =
      typeof structuredClone === 'function' ? structuredClone(db) : JSON.parse(JSON.stringify(db));
    const repairedTargets = repairTargetNamesInDatabase(rawClonedDb);
    const clonedDb: SeibiDatabase = repairedTargets.db;

    // Normalize partial Drive URLs locally first
    for (const asset of clonedDb.assets || []) {
      if (asset.thumbnailUrl) {
        asset.thumbnailUrl =
          normalizePartialDriveUrl(asset.thumbnailUrl, { preferThumbnail: true }) ||
          asset.thumbnailUrl;
      }
    }
    for (const adhoc of clonedDb.adhocMaintenances || []) {
      if (adhoc.beforePhotoUrl) {
        adhoc.beforePhotoUrl =
          normalizePartialDriveUrl(adhoc.beforePhotoUrl, { preferThumbnail: true }) ||
          adhoc.beforePhotoUrl;
      }
    }
    for (const detail of clonedDb.adhocMaintenanceDetails || []) {
      if (detail.mediaUrl) {
        detail.mediaUrl =
          normalizePartialDriveUrl(detail.mediaUrl, { mimeType: detail.mediaMimeType }) ||
          detail.mediaUrl;
      }
    }
    for (const item of clonedDb.inspections || []) {
      if (item.diagramUrl) {
        item.diagramUrl =
          normalizePartialDriveUrl(item.diagramUrl, { preferThumbnail: true }) ||
          item.diagramUrl;
      }
      if (item.referenceUrl) {
        item.referenceUrl =
          normalizePartialDriveUrl(item.referenceUrl, { preferThumbnail: true }) ||
          item.referenceUrl;
      }
    }

    // Collect all pending media uploads (deduplicated by mediaId) for parallel upload
    interface PendingUploadJob {
      mediaId: string;
      targetFolderId?: string;
    }
    const pendingJobs = new Map<string, PendingUploadJob>();
    const enqueueUpload = (mediaId: string | undefined, targetFolderId?: string) => {
      if (!mediaId || pendingJobs.has(mediaId)) return;
      pendingJobs.set(mediaId, { mediaId, targetFolderId });
    };

    for (const other of clonedDb.otherItems || []) {
      const attachments = other.attachments || [];
      if (
        other.thumbnailMediaId &&
        (!other.thumbnailUrl || other.thumbnailUrl.startsWith('blob:'))
      ) {
        const matchingSyncedAtt = attachments.find(
          (att) => att.id === other.thumbnailMediaId && (att.driveUrl || att.staticUrl)
        );
        if (matchingSyncedAtt) {
          other.thumbnailUrl = matchingSyncedAtt.driveUrl || matchingSyncedAtt.staticUrl;
        }
      }
      if (
        other.thumbnailMediaId &&
        (!other.thumbnailUrl || other.thumbnailUrl.startsWith('blob:'))
      ) {
        enqueueUpload(other.thumbnailMediaId, normalizedMediaFolderId);
      }
      for (const att of attachments) {
        const alreadySynced = Boolean(att.synced || att.driveFileId || att.driveUrl || att.staticUrl);
        if (!alreadySynced) {
          enqueueUpload(att.id, normalizedMediaFolderId);
        }
      }
    }
    for (const asset of clonedDb.assets || []) {
      const attachments = asset.attachments || [];
      if (
        asset.thumbnailMediaId &&
        (!asset.thumbnailUrl || asset.thumbnailUrl.startsWith('blob:'))
      ) {
        const matchingSyncedAtt = attachments.find(
          (att) => att.id === asset.thumbnailMediaId && (att.driveUrl || att.staticUrl)
        );
        if (matchingSyncedAtt) {
          asset.thumbnailUrl = matchingSyncedAtt.driveUrl || matchingSyncedAtt.staticUrl;
        }
      }
      if (asset.thumbnailMediaId && (!asset.thumbnailUrl || asset.thumbnailUrl.startsWith('blob:'))) {
        enqueueUpload(asset.thumbnailMediaId, ASSET_MEDIA_FOLDER_ID);
      }
      for (const att of attachments) {
        const alreadySynced = Boolean(att.synced || att.driveFileId || att.driveUrl || att.staticUrl);
        if (!alreadySynced) {
          enqueueUpload(att.id, ASSET_MEDIA_FOLDER_ID);
        }
      }
    }
    for (const member of clonedDb.staff || []) {
      if (member.photoMediaId && (!member.photoUrl || member.photoUrl.startsWith('blob:'))) {
        enqueueUpload(member.photoMediaId, normalizedMediaFolderId);
      }
    }
    for (const item of clonedDb.inspections || []) {
      if (item.diagramMediaId && (!item.diagramUrl || item.diagramUrl.startsWith('blob:'))) {
        enqueueUpload(item.diagramMediaId, INSPECTION_MEDIA_FOLDER_ID);
      }
      if (item.referenceMediaId && (!item.referenceUrl || item.referenceUrl.startsWith('blob:'))) {
        enqueueUpload(item.referenceMediaId, INSPECTION_MEDIA_FOLDER_ID);
      }
    }
    for (const detail of clonedDb.inspectionLogDetails || []) {
      if (detail.photoMediaId && (!detail.photoUrl || detail.photoUrl.startsWith('blob:'))) {
        enqueueUpload(detail.photoMediaId, normalizedMediaFolderId);
      }
    }
    for (const detail of clonedDb.adhocMaintenanceDetails || []) {
      if (detail.mediaId && (!detail.mediaUrl || detail.mediaUrl.startsWith('blob:'))) {
        enqueueUpload(detail.mediaId, ADHOC_DETAIL_MEDIA_FOLDER_ID);
      }
    }
    for (const adhoc of clonedDb.adhocMaintenances || []) {
      if (
        adhoc.beforePhotoMediaId &&
        (!adhoc.beforePhotoUrl || adhoc.beforePhotoUrl.startsWith('blob:'))
      ) {
        const matchedDetail = (clonedDb.adhocMaintenanceDetails || []).find(
          (d) => d.mediaId && d.mediaId === adhoc.beforePhotoMediaId
        );
        if (matchedDetail?.mediaUrl && !matchedDetail.mediaUrl.startsWith('blob:')) {
          adhoc.beforePhotoUrl = matchedDetail.mediaUrl;
        } else {
          enqueueUpload(adhoc.beforePhotoMediaId, ADHOC_DETAIL_MEDIA_FOLDER_ID);
        }
      }
    }
    for (const facility of clonedDb.facilities || []) {
      const attachments = facility.attachments || [];
      if (
        facility.thumbnailMediaId &&
        (!facility.thumbnailUrl || facility.thumbnailUrl.startsWith('blob:'))
      ) {
        const matchingSyncedAtt = attachments.find(
          (att) => att.id === facility.thumbnailMediaId && (att.driveUrl || att.staticUrl)
        );
        if (matchingSyncedAtt) {
          facility.thumbnailUrl = matchingSyncedAtt.driveUrl || matchingSyncedAtt.staticUrl;
        }
      }
      if (
        facility.thumbnailMediaId &&
        (!facility.thumbnailUrl || facility.thumbnailUrl.startsWith('blob:'))
      ) {
        enqueueUpload(facility.thumbnailMediaId, normalizedMediaFolderId);
      }
      for (const att of attachments) {
        const alreadySynced = Boolean(att.synced || att.driveFileId || att.driveUrl || att.staticUrl);
        if (!alreadySynced) {
          enqueueUpload(att.id, normalizedMediaFolderId);
        }
      }
    }
    for (const item of clonedDb.fixtures || []) {
      const attachments = item.attachments || [];
      if (
        item.thumbnailMediaId &&
        (!item.thumbnailUrl || item.thumbnailUrl.startsWith('blob:'))
      ) {
        const matchingSyncedAtt = attachments.find(
          (att) => att.id === item.thumbnailMediaId && (att.driveUrl || att.staticUrl)
        );
        if (matchingSyncedAtt) {
          item.thumbnailUrl = matchingSyncedAtt.driveUrl || matchingSyncedAtt.staticUrl;
        }
      }
      if (item.thumbnailMediaId && (!item.thumbnailUrl || item.thumbnailUrl.startsWith('blob:'))) {
        enqueueUpload(item.thumbnailMediaId, normalizedMediaFolderId);
      }
      for (const att of attachments) {
        const alreadySynced = Boolean(att.synced || att.driveFileId || att.driveUrl || att.staticUrl);
        if (!alreadySynced) {
          enqueueUpload(att.id, normalizedMediaFolderId);
        }
      }
    }

    // Upload pending media concurrently (up to 6 parallel requests)
    const uploadedById = new Map<string, { fileId?: string; viewUrl?: string }>();
    if (pendingJobs.size > 0) {
      const queue = Array.from(pendingJobs.values());
      const CONCURRENCY = Math.min(6, queue.length);
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < queue.length) {
          const job = queue[cursor++];
          const media = await getMediaBlob(job.mediaId);
          if (!media) continue;
          const uploaded = await uploadMediaToGas(
            trimmed,
            normalizedSpreadsheetUrl,
            normalizedFolderId,
            job.mediaId,
            media.name,
            media.mimeType,
            media.blob,
            job.targetFolderId
          );
          if (uploaded.ok) {
            uploadedById.set(job.mediaId, {
              fileId: uploaded.fileId,
              viewUrl: uploaded.viewUrl,
            });
          }
        }
      };
      await Promise.all(Array.from({ length: CONCURRENCY }, () => runWorker()));
    }

    // Apply uploaded URLs back onto clonedDb
    if (uploadedById.size > 0) {
      for (const other of clonedDb.otherItems || []) {
        if (other.thumbnailMediaId) {
          const hit = uploadedById.get(other.thumbnailMediaId);
          if (hit?.viewUrl) other.thumbnailUrl = hit.viewUrl;
        }
        for (const att of other.attachments || []) {
          const hit = uploadedById.get(att.id);
          if (hit) {
            att.driveFileId = att.driveFileId || hit.fileId;
            att.driveUrl = att.driveUrl || hit.viewUrl;
            att.synced = true;
            if (other.thumbnailMediaId === att.id && hit.viewUrl) {
              other.thumbnailUrl = hit.viewUrl;
            }
          }
        }
      }
      for (const asset of clonedDb.assets || []) {
        const hit = asset.thumbnailMediaId ? uploadedById.get(asset.thumbnailMediaId) : undefined;
        if (hit?.viewUrl) asset.thumbnailUrl = hit.viewUrl;
        for (const att of asset.attachments || []) {
          const attHit = uploadedById.get(att.id);
          if (attHit) {
            att.driveFileId = att.driveFileId || attHit.fileId;
            att.driveUrl = att.driveUrl || attHit.viewUrl;
            att.synced = true;
            if (asset.thumbnailMediaId === att.id && attHit.viewUrl) {
              asset.thumbnailUrl = attHit.viewUrl;
            }
          }
        }
      }
      for (const member of clonedDb.staff || []) {
        const hit = member.photoMediaId ? uploadedById.get(member.photoMediaId) : undefined;
        if (hit?.viewUrl) member.photoUrl = hit.viewUrl;
      }
      for (const item of clonedDb.inspections || []) {
        const diagHit = item.diagramMediaId ? uploadedById.get(item.diagramMediaId) : undefined;
        if (diagHit?.viewUrl) item.diagramUrl = diagHit.viewUrl;
        const refHit = item.referenceMediaId ? uploadedById.get(item.referenceMediaId) : undefined;
        if (refHit?.viewUrl) item.referenceUrl = refHit.viewUrl;
      }
      for (const detail of clonedDb.inspectionLogDetails || []) {
        const hit = detail.photoMediaId ? uploadedById.get(detail.photoMediaId) : undefined;
        if (hit?.viewUrl) detail.photoUrl = hit.viewUrl;
      }
      for (const adhoc of clonedDb.adhocMaintenances || []) {
        const hit = adhoc.beforePhotoMediaId ? uploadedById.get(adhoc.beforePhotoMediaId) : undefined;
        if (hit?.viewUrl) adhoc.beforePhotoUrl = hit.viewUrl;
      }
      for (const detail of clonedDb.adhocMaintenanceDetails || []) {
        const hit = detail.mediaId ? uploadedById.get(detail.mediaId) : undefined;
        if (hit?.viewUrl) detail.mediaUrl = hit.viewUrl;
      }
      for (const facility of clonedDb.facilities || []) {
        const hit = facility.thumbnailMediaId ? uploadedById.get(facility.thumbnailMediaId) : undefined;
        if (hit?.viewUrl) facility.thumbnailUrl = hit.viewUrl;
        for (const att of facility.attachments || []) {
          const attHit = uploadedById.get(att.id);
          if (attHit) {
            att.driveFileId = att.driveFileId || attHit.fileId;
            att.driveUrl = att.driveUrl || attHit.viewUrl;
            att.synced = true;
            if (facility.thumbnailMediaId === att.id && attHit.viewUrl) {
              facility.thumbnailUrl = attHit.viewUrl;
            }
          }
        }
      }
      for (const item of clonedDb.fixtures || []) {
        const hit = item.thumbnailMediaId ? uploadedById.get(item.thumbnailMediaId) : undefined;
        if (hit?.viewUrl) item.thumbnailUrl = hit.viewUrl;
        for (const att of item.attachments || []) {
          const attHit = uploadedById.get(att.id);
          if (attHit) {
            att.driveFileId = att.driveFileId || attHit.fileId;
            att.driveUrl = att.driveUrl || attHit.viewUrl;
            att.synced = true;
            if (item.thumbnailMediaId === att.id && attHit.viewUrl) {
              item.thumbnailUrl = attHit.viewUrl;
            }
          }
        }
      }
    }

    // Determine which tables actually changed since the last synced snapshot
    const currentSignatures = computeTableSignatures(clonedDb);
    const currentAssetSubSigs = getAssetSubSignatures(clonedDb.assets);
    const currentFilesSig = buildFilesSignature(clonedDb);
    let changedTables: SyncTableKey[] | undefined;
    let assetSubTables: Array<'vessels' | 'vehicles'> | undefined;
    let filesChanged: boolean | undefined;
    let rowPatches: Partial<Record<RowPatchTableKey, RowPatchSpec>> | undefined;

    if (!forceFull && lastSyncedSnapshot && lastSyncedSnapshot.spreadsheetId === spreadsheetId) {
      changedTables = ALL_SYNC_TABLE_KEYS.filter(
        (key) => currentSignatures[key] !== lastSyncedSnapshot!.signatures[key]
      );
      if (changedTables.length === 0 && uploadedById.size === 0) {
        return {
          ok: true,
          skipped: true,
          message: '変更がないため同期をスキップしました。',
          syncedAt: clonedDb.settings.lastSyncedAt || new Date().toISOString(),
          updatedDb: clonedDb,
          writtenTables: [],
        };
      }

      if (changedTables.includes('assets')) {
        const subs: Array<'vessels' | 'vehicles'> = [];
        if (currentAssetSubSigs.vessels !== lastSyncedSnapshot.assetSubSignatures.vessels) {
          subs.push('vessels');
        }
        if (currentAssetSubSigs.vehicles !== lastSyncedSnapshot.assetSubSignatures.vehicles) {
          subs.push('vehicles');
        }
        if (subs.length > 0 && subs.length < 2) {
          assetSubTables = subs;
        }
      }

      filesChanged = currentFilesSig !== lastSyncedSnapshot.filesSignature;

      // Compute surgical row-level patches for changed tables (for high-speed GAS updates)
      const patches: Partial<Record<RowPatchTableKey, RowPatchSpec>> = {};
      const nextRowSnaps = computeAllRowSnapshots(clonedDb);
      const tryAddPatch = (patchKey: RowPatchTableKey) => {
        const patch = computeRowPatch(lastSyncedSnapshot!.rowSnapshots[patchKey], nextRowSnaps[patchKey]);
        if (patch) patches[patchKey] = patch;
      };
      if (filesChanged) {
        tryAddPatch('files');
      }
      for (const tableKey of changedTables) {
        if (tableKey === 'settings') continue;
        if (tableKey === 'assets') {
          if (!assetSubTables || assetSubTables.includes('vessels')) tryAddPatch('vessels');
          if (!assetSubTables || assetSubTables.includes('vehicles')) tryAddPatch('vehicles');
        } else {
          tryAddPatch(tableKey);
        }
      }
      if (Object.keys(patches).length > 0) {
        rowPatches = patches;
      }
    }

    const syncedAt = new Date().toISOString();
    const resolvedSheetNames = resolveSheetNames(clonedDb.settings.sheetNames);
    const resolvedSheetIds = sanitizeSheetIds(clonedDb.settings.sheetIds);
    const resolvedHeaderOverrides = sanitizeSheetHeaderOverrides(
      clonedDb.settings.sheetHeaderOverrides
    );
    clonedDb.settings.gasWebAppUrl = trimmed;
    clonedDb.settings.spreadsheetUrl = normalizedSpreadsheetUrl;
    clonedDb.settings.driveFolderId = normalizedFolderId;
    clonedDb.settings.lastSyncedAt = syncedAt;
    clonedDb.settings.sheetNames = resolvedSheetNames;
    clonedDb.settings.sheetIds = resolvedSheetIds;
    clonedDb.settings.sheetHeaderOverrides = resolvedHeaderOverrides;
    clonedDb.updatedAt = syncedAt;

    const payloadData = buildIncrementalSyncDataPayload(
      clonedDb,
      changedTables && changedTables.length > 0 ? changedTables : undefined
    );
    const serializedBody = JSON.stringify({
      action: 'sync',
      spreadsheetUrl: normalizedSpreadsheetUrl,
      spreadsheetId,
      folderId: normalizedFolderId,
      sheetNames: resolvedSheetNames,
      sheetIds: resolvedSheetIds,
      sheetHeaderOverrides: resolvedHeaderOverrides,
      changedTables: changedTables && changedTables.length > 0 ? changedTables : undefined,
      assetSubTables,
      filesChanged,
      rowPatches,
      data: payloadData,
    });

    const useKeepalive = Boolean(options?.keepalive && serializedBody.length < 60_000);
    const res = await fetch(trimmed, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      redirect: 'follow',
      keepalive: useKeepalive,
      body: serializedBody,
    });

    if (!res.ok) {
      return { ok: false, message: `同期に失敗しました (HTTP ${res.status})` };
    }
    const json = await res.json();
    if (!json.ok) {
      return { ok: false, message: json.error || 'スプレッドシート同期でエラーが発生しました。' };
    }
    if (json.mode !== 'spreadsheet' && !json.spreadsheetId) {
      return {
        ok: false,
        message:
          '旧バージョンのGASが動作しているためシートに書き込めませんでした。最新のCode.gsを反映して再デプロイしてください。',
      };
    }

    // GAS側で正規化したURLをローカルDBにも反映
    const resolved = json.resolvedUrls as
      | {
          assets?: Record<string, string>;
          adhocMaintenances?: Record<string, string>;
          adhocMaintenanceDetails?: Record<string, string>;
          inspectionDiagrams?: Record<string, string>;
          inspectionReferences?: Record<string, string>;
        }
      | undefined;
    if (resolved) {
      if (resolved.assets) {
        clonedDb.assets = (clonedDb.assets || []).map((a) =>
          resolved.assets?.[a.id] ? { ...a, thumbnailUrl: resolved.assets[a.id] } : a
        );
      }
      if (resolved.adhocMaintenances) {
        clonedDb.adhocMaintenances = (clonedDb.adhocMaintenances || []).map((a) =>
          resolved.adhocMaintenances?.[a.id]
            ? { ...a, beforePhotoUrl: resolved.adhocMaintenances[a.id] }
            : a
        );
      }
      if (resolved.adhocMaintenanceDetails) {
        clonedDb.adhocMaintenanceDetails = (clonedDb.adhocMaintenanceDetails || []).map((d) =>
          resolved.adhocMaintenanceDetails?.[d.id]
            ? { ...d, mediaUrl: resolved.adhocMaintenanceDetails[d.id] }
            : d
        );
      }
      if (resolved.inspectionDiagrams || resolved.inspectionReferences) {
        clonedDb.inspections = (clonedDb.inspections || []).map((it) => {
          const nextDiagram = resolved.inspectionDiagrams?.[it.id];
          const nextReference = resolved.inspectionReferences?.[it.id];
          if (!nextDiagram && !nextReference) return it;
          return {
            ...it,
            diagramUrl: nextDiagram || it.diagramUrl,
            referenceUrl: nextReference || it.referenceUrl,
          };
        });
      }
    }

    if (json.sheetNames && typeof json.sheetNames === 'object') {
      clonedDb.settings.sheetNames = resolveSheetNames(json.sheetNames);
    }
    if (json.sheetIds && typeof json.sheetIds === 'object') {
      clonedDb.settings.sheetIds = {
        ...sanitizeSheetIds(clonedDb.settings.sheetIds),
        ...sanitizeSheetIds(json.sheetIds),
      };
    }
    if (typeof json.spreadsheetName === 'string' && json.spreadsheetName.trim()) {
      clonedDb.settings.spreadsheetName = json.spreadsheetName.trim();
    }

    recordSyncedDatabaseSnapshot(clonedDb, normalizedSpreadsheetUrl);

    const rewrittenCount = Number(json.rewrittenDriveUrlsCount || 0);
    return {
      ok: true,
      message:
        rewrittenCount > 0
          ? `スプレッドシートへ同期し、ドライブURL ${rewrittenCount}件を完全なURLへ書き換えました。`
          : 'スプレッドシートおよびGoogleドライブへ同期しました。',
      syncedAt: json.syncedAt || syncedAt,
      updatedDb: clonedDb,
      writtenTables: Array.isArray(json.writtenTables) ? json.writtenTables : changedTables,
    };
  } catch (err) {
    return {
      ok: false,
      message: `同期通信エラー: ${err instanceof Error ? err.message : 'ネットワークを確認してください'}`,
    };
  }
}

async function compressImageBlobForUpload(
  blob: Blob,
  fileName: string,
  mimeType: string
): Promise<{ blob: Blob; fileName: string; mimeType: string }> {
  const lowerMime = (mimeType || blob.type || '').toLowerCase();
  const isCompressibleImage =
    lowerMime === 'image/jpeg' ||
    lowerMime === 'image/jpg' ||
    lowerMime === 'image/png' ||
    lowerMime === 'image/webp';
  if (!isCompressibleImage || blob.size <= 350 * 1024 || typeof document === 'undefined') {
    return { blob, fileName, mimeType };
  }

  try {
    let width = 0;
    let height = 0;
    let drawSource: CanvasImageSource | null = null;
    let cleanup: (() => void) | null = null;

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } else {
      const objUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objUrl;
      });
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(objUrl);
    }

    try {
      const MAX_DIM = 1600;
      const scale = Math.min(1, MAX_DIM / Math.max(width, height, 1));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx || !drawSource) {
        return { blob, fileName, mimeType };
      }
      ctx.drawImage(drawSource, 0, 0, targetW, targetH);
      const compressed = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82)
      );
      if (compressed && compressed.size > 0 && compressed.size < blob.size * 0.92) {
        const nextName = /\.(png|webp)$/i.test(fileName)
          ? fileName.replace(/\.(png|webp)$/i, '.jpg')
          : fileName;
        return { blob: compressed, fileName: nextName, mimeType: 'image/jpeg' };
      }
    } finally {
      if (cleanup) cleanup();
    }
  } catch {
    // Fall back to original blob on decode/canvas failure
  }
  return { blob, fileName, mimeType };
}

async function uploadMediaToGas(
  gasUrl: string,
  spreadsheetUrl: string,
  folderId: string,
  mediaId: string,
  fileName: string,
  mimeType: string,
  blob: Blob,
  mediaFolderId?: string
): Promise<{ ok: boolean; fileId?: string; viewUrl?: string }> {
  if (blob.size > 28 * 1024 * 1024) {
    return { ok: false };
  }
  const prepared = await compressImageBlobForUpload(blob, fileName, mimeType);
  const base64 = await blobToBase64(prepared.blob);
  const res = await fetch(gasUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    redirect: 'follow',
    body: JSON.stringify({
      action: 'uploadMedia',
      spreadsheetUrl,
      folderId: folderId || DEFAULT_DRIVE_FOLDER_ID,
      mediaFolderId: mediaFolderId || undefined,
      mediaId,
      fileName: prepared.fileName,
      mimeType: prepared.mimeType,
      base64,
    }),
  });
  if (!res.ok) return { ok: false };
  const json = await res.json();
  if (!json.ok) return { ok: false };
  return { ok: true, fileId: json.fileId, viewUrl: json.viewUrl };
}

export async function pullDatabaseFromGas(
  gasUrl: string,
  spreadsheetUrl: string,
  folderId: string,
  sheetNames?: Partial<SheetNamesConfig>,
  options?: {
    sheetIds?: SheetIdsConfig;
    sheetHeaderOverrides?: SheetHeaderOverridesConfig;
  }
): Promise<{
  ok: boolean;
  exists?: boolean;
  data?: SeibiDatabase;
  existingSheets?: ExistingSheetsMap;
  message: string;
}> {
  const trimmed = gasUrl.trim();
  if (!trimmed) {
    return { ok: false, message: 'GAS URLが未設定です。' };
  }
  try {
    const url = new URL(trimmed);
    url.searchParams.set('action', 'load');
    url.searchParams.set('spreadsheetUrl', spreadsheetUrl || DEFAULT_SPREADSHEET_URL);
    url.searchParams.set('spreadsheetId', extractSpreadsheetId(spreadsheetUrl));
    url.searchParams.set('folderId', extractDriveFolderId(folderId) || DEFAULT_DRIVE_FOLDER_ID);
    if (sheetNames) {
      url.searchParams.set('sheetNames', JSON.stringify(resolveSheetNames(sheetNames)));
    }
    if (options?.sheetIds && Object.keys(options.sheetIds).length > 0) {
      url.searchParams.set('sheetIds', JSON.stringify(sanitizeSheetIds(options.sheetIds)));
    }
    if (options?.sheetHeaderOverrides && Object.keys(options.sheetHeaderOverrides).length > 0) {
      url.searchParams.set(
        'sheetHeaderOverrides',
        JSON.stringify(sanitizeSheetHeaderOverrides(options.sheetHeaderOverrides))
      );
    }

    const res = await fetch(url.toString(), { method: 'GET', redirect: 'follow' });
    if (!res.ok) {
      return { ok: false, message: `読込失敗 (HTTP ${res.status})` };
    }
    const json = await res.json();
    if (!json.ok) {
      return { ok: false, message: json.error || 'スプレッドシート読込エラー' };
    }
    if (!json.exists || !json.data) {
      return {
        ok: true,
        exists: false,
        message: 'スプレッドシートにまだデータがありません。「同期」で初回保存してください。',
      };
    }
    return {
      ok: true,
      exists: true,
      data: json.data as SeibiDatabase,
      existingSheets:
        json.existingSheets && typeof json.existingSheets === 'object'
          ? (json.existingSheets as ExistingSheetsMap)
          : undefined,
      message: 'スプレッドシートから最新データと設定を読み込みました。',
    };
  } catch (err) {
    return {
      ok: false,
      message: `読込エラー: ${err instanceof Error ? err.message : '通信に失敗しました'}`,
    };
  }
}

export interface ResolveDriveMediaResult {
  ok: boolean;
  message: string;
  rewrittenCount: number;
  resolvedUrls?: {
    assets: Record<string, string>;
    adhocMaintenances: Record<string, string>;
    adhocMaintenanceDetails: Record<string, string>;
    inspectionDiagrams: Record<string, string>;
    inspectionReferences: Record<string, string>;
  };
}

/**
 * 連携した4つのGoogleドライブフォルダと照合し、
 * 整備(サムネイル)・整備詳細(メディア)・船舶車両マスタ(メディア)・点検項目(図説/イメージ)の
 * 部分URL/ファイル名を完全なURLへ書き換えます（スプレッドシート＆アプリ双方）。
 */
export async function resolveDriveMediaInGas(
  gasUrl: string,
  spreadsheetUrl: string,
  folderId: string,
  db: SeibiDatabase
): Promise<ResolveDriveMediaResult> {
  const trimmed = gasUrl.trim();
  if (!trimmed) {
    return { ok: false, message: 'GAS URLが未設定です。', rewrittenCount: 0 };
  }
  const normalizedSpreadsheetUrl = spreadsheetUrl.trim() || DEFAULT_SPREADSHEET_URL;
  const normalizedFolderId = extractDriveFolderId(folderId) || DEFAULT_DRIVE_FOLDER_ID;

  try {
    const res = await fetch(trimmed, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify({
        action: 'resolveDriveMedia',
        spreadsheetUrl: normalizedSpreadsheetUrl,
        spreadsheetId: extractSpreadsheetId(normalizedSpreadsheetUrl),
        folderId: normalizedFolderId,
        sheetNames: resolveSheetNames(db.settings.sheetNames),
        sheetIds: sanitizeSheetIds(db.settings.sheetIds),
        sheetHeaderOverrides: sanitizeSheetHeaderOverrides(db.settings.sheetHeaderOverrides),
        items: {
          assets: (db.assets || [])
            .filter((a) => Boolean(a.thumbnailUrl))
            .map((a) => ({ id: a.id, value: a.thumbnailUrl })),
          adhocMaintenances: (db.adhocMaintenances || [])
            .filter((a) => Boolean(a.beforePhotoUrl))
            .map((a) => ({ id: a.id, value: a.beforePhotoUrl })),
          adhocMaintenanceDetails: (db.adhocMaintenanceDetails || [])
            .filter((d) => Boolean(d.mediaUrl))
            .map((d) => ({ id: d.id, value: d.mediaUrl })),
          inspectionDiagrams: (db.inspections || [])
            .filter((it) => Boolean(it.diagramUrl))
            .map((it) => ({ id: it.id, value: it.diagramUrl })),
          inspectionReferences: (db.inspections || [])
            .filter((it) => Boolean(it.referenceUrl))
            .map((it) => ({ id: it.id, value: it.referenceUrl })),
        },
      }),
    });

    if (!res.ok) {
      return {
        ok: false,
        message: `ドライブURL変換に失敗しました (HTTP ${res.status})`,
        rewrittenCount: 0,
      };
    }
    const json = await res.json();
    if (!json.ok) {
      return {
        ok: false,
        message:
          json.error && String(json.error).includes('Unknown POST action')
            ? 'GASコードが旧バージョンです。最新のCode.gsを反映して再デプロイしてください。'
            : json.error || 'ドライブURL変換でエラーが発生しました。',
        rewrittenCount: 0,
      };
    }

    const sheetCount = Number(json.rewrittenSheetCells || 0);
    const clientCount = Number(json.resolvedClientItems || 0);
    const total = Math.max(sheetCount, clientCount);
    const resolvedUrls = {
      assets: (json.resolvedUrls?.assets || {}) as Record<string, string>,
      adhocMaintenances: (json.resolvedUrls?.adhocMaintenances || {}) as Record<string, string>,
      adhocMaintenanceDetails: (json.resolvedUrls?.adhocMaintenanceDetails || {}) as Record<
        string,
        string
      >,
      inspectionDiagrams: (json.resolvedUrls?.inspectionDiagrams || {}) as Record<string, string>,
      inspectionReferences: (json.resolvedUrls?.inspectionReferences || {}) as Record<
        string,
        string
      >,
    };

    return {
      ok: true,
      rewrittenCount: total,
      resolvedUrls,
      message:
        total > 0
          ? `Googleドライブと照合し、${total}件のURLを完全なURLへ書き換えました。`
          : 'すべてのメディアURLは既に完全なURLか、一致する未変換項目はありませんでした。',
    };
  } catch (err) {
    return {
      ok: false,
      message: `ドライブURL変換エラー: ${err instanceof Error ? err.message : '通信に失敗しました'}`,
      rewrittenCount: 0,
    };
  }
}

export interface RenameSheetsResult {
  ok: boolean;
  message: string;
  renamedCount: number;
  sheetNames?: SheetNamesConfig;
  sheetIds?: SheetIdsConfig;
  spreadsheetName?: string;
}

export async function renameSheetsInGas(
  gasUrl: string,
  spreadsheetUrl: string,
  folderId: string,
  previousSheetNames: Partial<SheetNamesConfig>,
  nextSheetNames: SheetNamesConfig,
  settings?: AppSettings
): Promise<RenameSheetsResult> {
  const trimmed = gasUrl.trim();
  if (!trimmed) {
    return { ok: false, message: 'GAS URLが未設定です。', renamedCount: 0 };
  }
  const normalizedSpreadsheetUrl = spreadsheetUrl.trim() || DEFAULT_SPREADSHEET_URL;
  const normalizedFolderId = extractDriveFolderId(folderId) || DEFAULT_DRIVE_FOLDER_ID;
  const prevResolved = resolveSheetNames(previousSheetNames);
  const nextResolved = resolveSheetNames(nextSheetNames);
  const resolvedSheetIds = sanitizeSheetIds(settings?.sheetIds);
  const resolvedHeaderOverrides = sanitizeSheetHeaderOverrides(settings?.sheetHeaderOverrides);

  try {
    const res = await fetch(trimmed, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      redirect: 'follow',
      body: JSON.stringify({
        action: 'renameSheets',
        spreadsheetUrl: normalizedSpreadsheetUrl,
        spreadsheetId: extractSpreadsheetId(normalizedSpreadsheetUrl),
        folderId: normalizedFolderId,
        previousSheetNames: prevResolved,
        sheetNames: nextResolved,
        sheetIds: resolvedSheetIds,
        sheetHeaderOverrides: resolvedHeaderOverrides,
        settings: settings
          ? {
              ...settings,
              sheetNames: nextResolved,
              sheetIds: resolvedSheetIds,
              sheetHeaderOverrides: resolvedHeaderOverrides,
            }
          : undefined,
      }),
    });

    if (!res.ok) {
      return {
        ok: false,
        message: `タブ名変更に失敗しました (HTTP ${res.status})`,
        renamedCount: 0,
      };
    }
    const json = await res.json();
    if (!json.ok) {
      return {
        ok: false,
        message:
          json.error && String(json.error).includes('Unknown POST action')
            ? 'GASコードが旧バージョンです。最新のCode.gsを反映して再デプロイするとスプレッドシート上のタブ名も自動変更されます。'
            : json.error || 'スプレッドシートのタブ名変更に失敗しました。',
        renamedCount: 0,
      };
    }

    const renamedCount = Number(json.renamedCount || 0);
    return {
      ok: true,
      renamedCount,
      sheetNames: resolveSheetNames(json.sheetNames || nextResolved),
      sheetIds: sanitizeSheetIds(json.sheetIds || resolvedSheetIds),
      spreadsheetName:
        typeof json.spreadsheetName === 'string' && json.spreadsheetName.trim()
          ? json.spreadsheetName.trim()
          : undefined,
      message:
        renamedCount > 0
          ? `スプレッドシートのタブ ${renamedCount}件の名前を変更しました。`
          : 'タブ名設定を保存しました（スプレッドシート上の該当タブは既に新しい名称か未作成です）。',
    };
  } catch (err) {
    return {
      ok: false,
      message: `タブ名変更エラー: ${err instanceof Error ? err.message : '通信に失敗しました'}`,
      renamedCount: 0,
    };
  }
}

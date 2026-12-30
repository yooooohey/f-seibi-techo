/**
 * Google Drive media folders linked to spreadsheet tables:
 * - 整備.サムネイル
 * - 整備詳細.メディア
 * - 船舶車両マスタ.メディア (thumbnailUrl)
 * - 点検項目一覧.図説 / イメージ (diagramUrl / referenceUrl)
 */
export const DRIVE_MEDIA_FOLDERS = {
  adhocBeforePhoto: {
    id: '1L6hOAmA6kmj5cgtFWCXRdL-LFwSdGioI',
    url: 'https://drive.google.com/drive/folders/1L6hOAmA6kmj5cgtFWCXRdL-LFwSdGioI',
    label: '整備（サムネイル）',
  },
  adhocDetailMedia: {
    id: '1rQ4wua6DZo1dKh-v6Z2dv2nRFPKxMX6h',
    url: 'https://drive.google.com/drive/folders/1rQ4wua6DZo1dKh-v6Z2dv2nRFPKxMX6h',
    label: '整備詳細（メディア）',
  },
  assetMedia: {
    id: '1IKpqDAT41PO7b48CNt5e_F8sXBV7DROP',
    url: 'https://drive.google.com/drive/folders/1IKpqDAT41PO7b48CNt5e_F8sXBV7DROP',
    label: '船舶車両マスタ（メディア）',
  },
  inspectionMedia: {
    id: '1k6ZnHT6g_nKxn5YPr4Qj-5XR_w2rWrqG',
    url: 'https://drive.google.com/drive/folders/1k6ZnHT6g_nKxn5YPr4Qj-5XR_w2rWrqG',
    label: '点検項目（図説・イメージ）',
  },
} as const;

export const ADHOC_BEFORE_PHOTO_FOLDER_ID = DRIVE_MEDIA_FOLDERS.adhocBeforePhoto.id;
export const ADHOC_DETAIL_MEDIA_FOLDER_ID = DRIVE_MEDIA_FOLDERS.adhocDetailMedia.id;
export const ASSET_MEDIA_FOLDER_ID = DRIVE_MEDIA_FOLDERS.assetMedia.id;
export const INSPECTION_MEDIA_FOLDER_ID = DRIVE_MEDIA_FOLDERS.inspectionMedia.id;

const KNOWN_FOLDER_IDS = new Set<string>([
  ADHOC_BEFORE_PHOTO_FOLDER_ID,
  ADHOC_DETAIL_MEDIA_FOLDER_ID,
  ASSET_MEDIA_FOLDER_ID,
  INSPECTION_MEDIA_FOLDER_ID,
]);

/**
 * Extract a Google Drive file ID from a full or partial Drive URL, or a standalone Drive file ID.
 * Returns null if the string is a filename / relative folder path (e.g. "folder/photo.jpg").
 */
export function extractGoogleDriveFileId(raw?: string): string | null {
  const s = (raw || '').trim();
  if (!s) return null;

  // Never treat a Drive folder URL without a file segment as a file ID
  if (/\/drive\/(?:u\/\d+\/)?folders\/([a-zA-Z0-9_-]+)\/?(?:\?.*)?$/i.test(s)) {
    return null;
  }

  // Match /file/d/<ID> or file/d/<ID> or /d/<ID> or d/<ID>
  const filePathMatch = s.match(/(?:^|\/)(?:file\/)?d\/([a-zA-Z0-9_-]{18,80})(?:[/?#]|$)/i);
  if (filePathMatch && !KNOWN_FOLDER_IDS.has(filePathMatch[1])) {
    return filePathMatch[1];
  }

  // Match open?id=<ID>, uc?...id=<ID>, thumbnail?...id=<ID>, or bare ?id=<ID> / id=<ID>
  const queryIdMatch = s.match(/(?:^|[/?&])id=([a-zA-Z0-9_-]{18,80})(?:[&#]|$)/i);
  if (queryIdMatch && !KNOWN_FOLDER_IDS.has(queryIdMatch[1])) {
    return queryIdMatch[1];
  }

  // Match lh3.googleusercontent.com/d/<ID>
  const lh3Match = s.match(/googleusercontent\.com\/d\/([a-zA-Z0-9_-]{18,80})/i);
  if (lh3Match && !KNOWN_FOLDER_IDS.has(lh3Match[1])) {
    return lh3Match[1];
  }

  // Match standalone Drive file ID (typically 25-60 base64url chars with no dots, slashes, or spaces)
  if (
    /^[a-zA-Z0-9_-]{24,64}$/.test(s) &&
    /[a-zA-Z]/.test(s) &&
    /[0-9]/.test(s) &&
    !KNOWN_FOLDER_IDS.has(s)
  ) {
    return s;
  }

  return null;
}

export function isVideoFilenameOrUrl(raw?: string, mimeType?: string): boolean {
  if (mimeType && mimeType.toLowerCase().startsWith('video/')) return true;
  if (!raw) return false;
  return /\.(mp4|mov|webm|m4v|avi|mkv|ogv)(?:[?#]|$)/i.test(raw.trim());
}

/**
 * Rewrite full or partial Google Drive URLs / raw Drive file IDs into a complete, canonical Google Drive URL.
 * - For images (default): https://drive.google.com/thumbnail?id=<ID>&sz=w1600
 * - For videos / non-image files: https://drive.google.com/file/d/<ID>/view
 * - Leaves already-complete non-Drive URLs and static /src/assets paths untouched.
 * - Preserves relative filenames / AppSheet paths (e.g. "臨時整備_Images/abc.jpg") as trimmed strings
 *   so GAS can match them inside the linked Google Drive folder and rewrite them to complete URLs.
 */
export function normalizePartialDriveUrl(
  raw?: string,
  options?: { preferThumbnail?: boolean; mimeType?: string }
): string {
  const s = (raw || '').trim();
  if (!s) return '';

  const preferThumbnail =
    options?.preferThumbnail !== undefined
      ? options.preferThumbnail
      : !isVideoFilenameOrUrl(s, options?.mimeType);

  const fileId = extractGoogleDriveFileId(s);
  if (fileId) {
    return preferThumbnail
      ? `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`
      : `https://drive.google.com/file/d/${fileId}/view`;
  }

  // Already a complete URL (http/https/blob/data) or local static asset
  if (/^(https?:\/\/|blob:|data:|\/src\/|\/assets\/)/i.test(s)) {
    return s;
  }

  // Protocol-relative URL
  if (s.startsWith('//')) {
    return `https:${s}`;
  }

  // Bare googleusercontent / drive domain without protocol
  if (/^(?:drive\.google\.com|lh3\.googleusercontent\.com)\//i.test(s)) {
    const withProto = `https://${s}`;
    const nestedId = extractGoogleDriveFileId(withProto);
    if (nestedId) {
      return preferThumbnail
        ? `https://drive.google.com/thumbnail?id=${nestedId}&sz=w1600`
        : `https://drive.google.com/file/d/${nestedId}/view`;
    }
    return withProto;
  }

  // Partial filename or Drive folder-relative path — kept intact for GAS folder lookup
  return s;
}

/**
 * True if the string is a valid renderable URL (can be passed to <img src> or <video src>).
 * Prevents broken relative image requests when a spreadsheet cell still contains an unresolved filename.
 */
export function isRenderableMediaUrl(raw?: string): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  if (/^(https?:\/\/|blob:|data:|\/src\/|\/assets\/)/i.test(s)) {
    // Reject Drive folder URLs (not a file image)
    if (/\/drive\/(?:u\/\d+\/)?folders\//i.test(s)) return false;
    return true;
  }
  return false;
}

/**
 * True when a cell value is a non-empty partial reference that still needs Drive folder resolution
 * (e.g., filename, AppSheet relative path, or folder URL + filename).
 */
export function isUnresolvedDriveRef(raw?: string): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  if (isRenderableMediaUrl(s)) return false;
  return true;
}

/**
 * True when a value is either an unresolved partial filename/path OR a partial Drive URL that
 * differs from its canonical complete URL.
 */
export function needsDriveUrlRewrite(raw?: string, preferThumbnail = true): boolean {
  const s = (raw || '').trim();
  if (!s) return false;
  if (isUnresolvedDriveRef(s)) return true;
  const normalized = normalizePartialDriveUrl(s, { preferThumbnail });
  return normalized !== s;
}

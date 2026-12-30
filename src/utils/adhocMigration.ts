import { AdhocMaintenance, AdhocMaintenanceDetail } from '../types';
import { extractGoogleDriveFileId } from './driveUrl';

function sameMediaRef(
  mediaIdA?: string,
  urlA?: string,
  mediaIdB?: string,
  urlB?: string
): boolean {
  if (mediaIdA && mediaIdB && mediaIdA.trim() === mediaIdB.trim()) return true;
  const cleanA = (urlA || '').trim();
  const cleanB = (urlB || '').trim();
  if (!cleanA || !cleanB) return false;
  if (cleanA === cleanB) return true;
  const idA = extractGoogleDriveFileId(cleanA);
  const idB = extractGoogleDriveFileId(cleanB);
  if (idA && idB && idA === idB) return true;
  return false;
}

/**
 * 既存の臨時整備「整備前写真」(beforePhotoMediaId / beforePhotoUrl) を
 * 「臨時整備詳細」の1件目（タイミング: 整備前）へ自動移行し、
 * その詳細画像をサムネイルとして参照し続けられる状態へ正規化します。
 */
export function migrateAdhocBeforePhotosToDetails(
  items: AdhocMaintenance[],
  details: AdhocMaintenanceDetail[]
): {
  items: AdhocMaintenance[];
  details: AdhocMaintenanceDetail[];
  migratedCount: number;
} {
  if (!items || items.length === 0) {
    return { items: items || [], details: details || [], migratedCount: 0 };
  }

  let nextDetails = [...(details || [])];
  let migratedCount = 0;
  const nowIso = new Date().toISOString();

  const nextItems = items.map((item) => {
    const thumbMediaId = item.beforePhotoMediaId?.trim() || undefined;
    const thumbUrl = item.beforePhotoUrl?.trim() || undefined;
    if (!thumbMediaId && !thumbUrl) return item;

    const parentKey = item.id.trim().toLowerCase();
    const parentDetails = nextDetails.filter(
      (d) => (d.adhocMaintenanceId || '').trim().toLowerCase() === parentKey
    );

    const existingMatch = parentDetails.find((d) =>
      sameMediaRef(thumbMediaId, thumbUrl, d.mediaId, d.mediaUrl)
    );

    if (existingMatch) {
      // Ensure parent thumbnail pointer aligns cleanly with the detail entry
      const alignedMediaId = existingMatch.mediaId || thumbMediaId;
      const alignedUrl = existingMatch.mediaUrl || thumbUrl;
      if (alignedMediaId !== item.beforePhotoMediaId || alignedUrl !== item.beforePhotoUrl) {
        return {
          ...item,
          beforePhotoMediaId: alignedMediaId,
          beforePhotoUrl: alignedUrl,
        };
      }
      return item;
    }

    // Create a migrated detail record at displayOrder 1 (timing: 整備前)
    const safeIdPart = item.id.replace(/[^a-zA-Z0-9_-]/g, '_');
    const migratedDetailId = `adhd-mig-${safeIdPart}`;
    const alreadyHasMigratedId = nextDetails.some((d) => d.id === migratedDetailId);
    const finalDetailId = alreadyHasMigratedId
      ? `${migratedDetailId}-${Date.now().toString(36)}`
      : migratedDetailId;

    const migratedDetail: AdhocMaintenanceDetail = {
      id: finalDetailId,
      adhocMaintenanceId: item.id,
      mediaId: thumbMediaId,
      mediaUrl: thumbUrl,
      mediaName: '整備前写真.jpg',
      mediaMimeType: 'image/jpeg',
      displayOrder: 1,
      timing: '整備前',
      remarks: '',
      hidden: item.hidden ? true : undefined,
      createdAt: item.createdAt || nowIso,
      updatedAt: nowIso,
    };

    // Shift existing details for this parent by +1 so migrated photo sits cleanly at #1
    if (parentDetails.length > 0) {
      nextDetails = nextDetails.map((d) => {
        if ((d.adhocMaintenanceId || '').trim().toLowerCase() !== parentKey) return d;
        return {
          ...d,
          displayOrder: (Number.isFinite(d.displayOrder) && d.displayOrder > 0 ? d.displayOrder : 1) + 1,
        };
      });
    }

    nextDetails.push(migratedDetail);
    migratedCount += 1;
    return item;
  });

  return {
    items: nextItems,
    details: nextDetails,
    migratedCount,
  };
}

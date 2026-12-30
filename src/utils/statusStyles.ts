import { useEffect, useState } from 'react';
import { getMediaBlob } from '../services/storage';
import { AttachmentItem } from '../types';
import { isRenderableMediaUrl, normalizePartialDriveUrl } from './driveUrl';

export function isImageAttachment(item: Pick<AttachmentItem, 'kind' | 'mimeType' | 'name'>): boolean {
  if (item.kind === 'image') return true;
  if (item.mimeType && item.mimeType.toLowerCase().startsWith('image/')) return true;
  if (item.name && /\.(jpe?g|png|gif|webp|bmp|avif)$/i.test(item.name)) return true;
  return false;
}

function resolveFallbackUrl(fallbackUrl?: string): string | null {
  if (!fallbackUrl) return null;
  const normalized = normalizePartialDriveUrl(fallbackUrl);
  return isRenderableMediaUrl(normalized) ? normalized : null;
}

export function useResolvedMediaUrl(mediaId?: string, fallbackUrl?: string): string | null {
  const safeFallback = resolveFallbackUrl(fallbackUrl);
  const [url, setUrl] = useState<string | null>(safeFallback);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    if (!mediaId) {
      setUrl(safeFallback);
      return;
    }

    getMediaBlob(mediaId).then((rec) => {
      if (!active) return;
      if (rec && rec.blob) {
        objectUrl = URL.createObjectURL(rec.blob);
        setUrl(objectUrl);
      } else {
        setUrl(safeFallback);
      }
    });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [mediaId, safeFallback]);

  return url;
}

export function formatShortDate(rawDate: string): string {
  if (!rawDate) return '-';
  const trimmed = rawDate.trim();
  if (!trimmed) return '-';

  const datePart = trimmed.includes('T') ? trimmed.split('T')[0] : trimmed.split(' ')[0];
  const sepMatch = datePart.match(/^(\d{2,4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (sepMatch) {
    const yy = sepMatch[1].length >= 4 ? sepMatch[1].slice(-2) : sepMatch[1].padStart(2, '0');
    const mm = String(Number(sepMatch[2])).padStart(2, '0');
    const dd = String(Number(sepMatch[3])).padStart(2, '0');
    return `${yy}/${mm}/${dd}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const yy = String(parsed.getFullYear()).slice(-2);
    const mm = String(parsed.getMonth() + 1).padStart(2, '0');
    const dd = String(parsed.getDate()).padStart(2, '0');
    return `${yy}/${mm}/${dd}`;
  }

  return trimmed;
}

export function formatCompactDate(isoDate: string): string {
  return formatShortDate(isoDate);
}

export function formatDateTime(iso: string): string {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return formatShortDate(iso);
    const yy = String(d.getFullYear()).slice(-2);
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${yy}/${m}/${day} ${hh}:${mm}`;
  } catch {
    return iso;
  }
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function getTodayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function diffDays(startIso: string, endIso: string): number {
  const s = parseIsoDate(startIso).getTime();
  const e = parseIsoDate(endIso).getTime();
  return Math.round((e - s) / (1000 * 60 * 60 * 24));
}

export function addDays(iso: string, deltaDays: number): string {
  const d = parseIsoDate(iso);
  d.setDate(d.getDate() + deltaDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

import React, { useCallback, useRef, useState } from 'react';

interface UseFileDropZoneOptions {
  onDropFiles: (files: File[]) => void | Promise<void>;
  accept?: string;
  multiple?: boolean;
  disabled?: boolean;
}

function isFileDragEvent(e: React.DragEvent): boolean {
  const dt = e.dataTransfer;
  if (!dt) return false;
  const types = dt.types ? Array.from(dt.types) : [];
  return types.includes('Files');
}

function matchesAcceptToken(file: File, token: string): boolean {
  const clean = token.trim().toLowerCase();
  if (!clean || clean === '*' || clean === '*/*') return true;
  const mime = (file.type || '').toLowerCase();
  const name = (file.name || '').toLowerCase();

  if (clean.endsWith('/*')) {
    const prefix = clean.slice(0, -1); // e.g. "image/"
    if (mime.startsWith(prefix)) return true;
    // Extension fallback when OS omits mime type
    if (prefix === 'image/') {
      return /\.(png|jpe?g|gif|webp|bmp|heic|heif|svg|avif)$/.test(name);
    }
    if (prefix === 'video/') {
      return /\.(mp4|mov|webm|m4v|avi|mkv|ogv)$/.test(name);
    }
    return false;
  }

  if (clean.startsWith('.')) {
    return name.endsWith(clean);
  }

  return mime === clean;
}

function filterAcceptedFiles(files: File[], accept?: string): File[] {
  if (!accept || !accept.trim()) return files;
  const tokens = accept
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return files;
  return files.filter((file) => tokens.some((tok) => matchesAcceptToken(file, tok)));
}

/**
 * Reusable desktop drag-and-drop file upload hook.
 * Only responds to external OS file drags (`Files` in DataTransfer.types),
 * so it never interferes with internal card/list drag-and-drop reordering.
 */
export function useFileDropZone({
  onDropFiles,
  accept,
  multiple = true,
  disabled = false,
}: UseFileDropZoneOptions) {
  const [isDragging, setIsDragging] = useState(false);
  const dragDepthRef = useRef(0);

  const onDragEnter = useCallback(
    (e: React.DragEvent) => {
      if (disabled || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current += 1;
      setIsDragging(true);
    },
    [disabled]
  );

  const onDragOver = useCallback(
    (e: React.DragEvent) => {
      if (disabled || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy';
      }
      if (!isDragging) setIsDragging(true);
    },
    [disabled, isDragging]
  );

  const onDragLeave = useCallback(
    (e: React.DragEvent) => {
      if (disabled || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDragging(false);
      }
    },
    [disabled]
  );

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      if (disabled || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragDepthRef.current = 0;
      setIsDragging(false);

      const rawFiles = Array.from(e.dataTransfer?.files || []);
      if (rawFiles.length === 0) return;

      const accepted = filterAcceptedFiles(rawFiles, accept);
      if (accepted.length === 0) return;

      const selected = multiple ? accepted : [accepted[0]];
      void onDropFiles(selected);
    },
    [accept, disabled, multiple, onDropFiles]
  );

  return {
    isDragging,
    dropZoneProps: {
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop,
    },
  };
}

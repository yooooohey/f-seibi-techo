import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Circle,
  Crop,
  FlipHorizontal2,
  MoveUpRight,
  Pencil,
  RotateCcw,
  RotateCw,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { getMediaBlob } from '../services/storage';

export type EditorTool = 'crop' | 'arrow' | 'circle' | 'rect' | 'pen' | 'text';
export type CropAspect = 'free' | '1:1' | '4:3' | '16:9';

interface Point {
  x: number; // normalized 0..1 relative to current image dimensions
  y: number;
}

interface Annotation {
  type: 'arrow' | 'circle' | 'rect' | 'pen' | 'text';
  color: string;
  widthRatio: number; // relative to image max dimension
  start?: Point;
  end?: Point;
  points?: Point[];
  text?: string;
}

interface CropRect {
  x: number; // normalized 0..1
  y: number;
  w: number;
  h: number;
}

type CropHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'n' | 's' | 'e' | 'w' | 'new';

interface ImageEditorModalProps {
  isOpen: boolean;
  mediaId?: string;
  fallbackUrl?: string;
  fileName: string;
  initialTool?: EditorTool;
  initialAspect?: CropAspect;
  onClose: () => void;
  onSave: (blob: Blob, nextFileName: string) => Promise<void> | void;
}

const COLORS = [
  { id: 'red', hex: '#E53935', label: '赤' },
  { id: 'amber', hex: '#F59E0B', label: '黄' },
  { id: 'blue', hex: '#2563EB', label: '青' },
  { id: 'green', hex: '#16A34A', label: '緑' },
  { id: 'white', hex: '#FFFFFF', label: '白' },
  { id: 'black', hex: '#141517', label: '黒' },
];

const STROKE_SIZES = [
  { id: 'thin', label: '細', ratio: 0.005 },
  { id: 'medium', label: '中', ratio: 0.009 },
  { id: 'thick', label: '太', ratio: 0.015 },
];

const ASPECT_OPTIONS: { id: CropAspect; label: string; ratio: number | null }[] = [
  { id: 'free', label: '自由', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function isGoogleDriveProxyCandidate(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'drive.google.com' ||
      host === 'drive.usercontent.google.com' ||
      host === 'docs.google.com' ||
      host.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
}

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: Annotation,
  width: number,
  height: number
) {
  const baseDim = Math.max(width, height);
  const lineWidth = Math.max(2, ann.widthRatio * baseDim);

  ctx.save();
  ctx.strokeStyle = ann.color;
  ctx.fillStyle = ann.color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (ann.type === 'arrow' && ann.start && ann.end) {
    const x1 = ann.start.x * width;
    const y1 = ann.start.y * height;
    const x2 = ann.end.x * width;
    const y2 = ann.end.y * height;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 2) {
      ctx.restore();
      return;
    }

    const angle = Math.atan2(dy, dx);
    const headLen = Math.max(14, lineWidth * 3.8);
    const headAngle = Math.PI / 6.5;

    const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.65);
    const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.65);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(shaftEndX, shaftEndY);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x2, y2);
    ctx.lineTo(
      x2 - headLen * Math.cos(angle - headAngle),
      y2 - headLen * Math.sin(angle - headAngle)
    );
    ctx.lineTo(
      x2 - headLen * Math.cos(angle + headAngle),
      y2 - headLen * Math.sin(angle + headAngle)
    );
    ctx.closePath();
    ctx.fill();
  } else if (ann.type === 'circle' && ann.start && ann.end) {
    const x1 = ann.start.x * width;
    const y1 = ann.start.y * height;
    const x2 = ann.end.x * width;
    const y2 = ann.end.y * height;
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const rx = Math.abs(x2 - x1) / 2;
    const ry = Math.abs(y2 - y1) / 2;
    if (rx > 1 && ry > 1) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (ann.type === 'rect' && ann.start && ann.end) {
    const x = Math.min(ann.start.x, ann.end.x) * width;
    const y = Math.min(ann.start.y, ann.end.y) * height;
    const w = Math.abs(ann.end.x - ann.start.x) * width;
    const h = Math.abs(ann.end.y - ann.start.y) * height;
    if (w > 1 && h > 1) {
      ctx.strokeRect(x, y, w, h);
    }
  } else if (ann.type === 'pen' && ann.points && ann.points.length > 1) {
    ctx.beginPath();
    ctx.moveTo(ann.points[0].x * width, ann.points[0].y * height);
    for (let i = 1; i < ann.points.length; i++) {
      ctx.lineTo(ann.points[i].x * width, ann.points[i].y * height);
    }
    ctx.stroke();
  } else if (ann.type === 'text' && ann.start && ann.text) {
    const x = ann.start.x * width;
    const y = ann.start.y * height;
    const fontSize = Math.max(16, Math.round(ann.widthRatio * baseDim * 3.6));
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Hiragino Sans", "Noto Sans JP", sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const isDarkColor = ann.color.toLowerCase() === '#141517';
    ctx.strokeStyle = isDarkColor ? 'rgba(255,255,255,0.92)' : 'rgba(0,0,0,0.75)';
    ctx.lineWidth = Math.max(3, Math.round(fontSize * 0.16));
    ctx.strokeText(ann.text, x, y);
    ctx.fillStyle = ann.color;
    ctx.fillText(ann.text, x, y);
  }

  ctx.restore();
}

function loadImageElement(src: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.referrerPolicy = 'no-referrer';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

function imageToCanvas(img: HTMLImageElement, maxDim = 2048): HTMLCanvasElement {
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.drawImage(img, 0, 0, w, h);
  }
  return c;
}

function createCenteredCropForAspect(
  imgWidth: number,
  imgHeight: number,
  aspectRatio: number | null
): CropRect {
  if (!aspectRatio) {
    return { x: 0.08, y: 0.08, w: 0.84, h: 0.84 };
  }
  const imgAspect = imgWidth / imgHeight;
  let w = 0.86;
  let h = 0.86;
  if (imgAspect > aspectRatio) {
    h = 0.88;
    w = (h * aspectRatio) / imgAspect;
  } else {
    w = 0.88;
    h = (w * imgAspect) / aspectRatio;
  }
  return {
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    w,
    h,
  };
}

export const ImageEditorModal: React.FC<ImageEditorModalProps> = ({
  isOpen,
  mediaId,
  fallbackUrl,
  fileName,
  initialTool = 'arrow',
  initialAspect = 'free',
  onClose,
  onSave,
}) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [tool, setTool] = useState<EditorTool>(initialTool);
  const [color, setColor] = useState<string>(COLORS[0].hex);
  const [strokeRatio, setStrokeRatio] = useState<number>(STROKE_SIZES[1].ratio);
  const [cropAspect, setCropAspect] = useState<CropAspect>(initialAspect);

  const [annotations, setAnnotations] = useState<Annotation[]>([]);
  const [draftAnnotation, setDraftAnnotation] = useState<Annotation | null>(null);
  const [cropRect, setCropRect] = useState<CropRect>({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
  const [cropDirty, setCropDirty] = useState(false);
  const [canvasVersion, setCanvasVersion] = useState(0);

  // Inline text placement state
  const [pendingTextPoint, setPendingTextPoint] = useState<Point | null>(null);
  const [pendingTextValue, setPendingTextValue] = useState('');
  const textInputRef = useRef<HTMLInputElement>(null);

  // Offscreen working bitmap (holds current rotated/cropped base image)
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalCanvasRef = useRef<HTMLCanvasElement | null>(null);
  // History stack of base canvas snapshots (for undo of crop/rotate/flip)
  const baseHistoryRef = useRef<{ canvas: HTMLCanvasElement; annotations: Annotation[] }[]>([]);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    handle: CropHandle;
    startPt: Point;
    startCrop: CropRect;
  } | null>(null);

  const cloneCanvas = (source: HTMLCanvasElement): HTMLCanvasElement => {
    const copy = document.createElement('canvas');
    copy.width = source.width;
    copy.height = source.height;
    const ctx = copy.getContext('2d');
    if (ctx) ctx.drawImage(source, 0, 0);
    return copy;
  };

  // Load initial image into offscreen baseCanvasRef
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    let objectUrl: string | null = null;

    setLoading(true);
    setLoadError(null);
    setAnnotations([]);
    setDraftAnnotation(null);
    setPendingTextPoint(null);
    setPendingTextValue('');
    setTool(initialTool);
    setCropAspect(initialAspect);
    setCropDirty(initialTool === 'crop' && initialAspect !== 'free');
    baseHistoryRef.current = [];

    const load = async () => {
      try {
        let img: HTMLImageElement | null = null;

        // 1. Prefer local IndexedDB blob (always same-origin & full resolution)
        if (mediaId) {
          const rec = await getMediaBlob(mediaId);
          if (rec?.blob) {
            objectUrl = URL.createObjectURL(rec.blob);
            img = await loadImageElement(objectUrl);
          }
        }

        // 2. Fallback to static or Drive URL (using same-origin proxy for Google Drive URLs)
        if (!img && fallbackUrl) {
          if (isGoogleDriveProxyCandidate(fallbackUrl)) {
            const proxyUrl = `/api/media/proxy?url=${encodeURIComponent(fallbackUrl)}`;
            try {
              img = await loadImageElement(proxyUrl);
            } catch {
              img = await loadImageElement(fallbackUrl, 'anonymous');
            }
          } else {
            const isExternal = /^https?:\/\//i.test(fallbackUrl);
            img = await loadImageElement(fallbackUrl, isExternal ? 'anonymous' : undefined);
          }
        }

        if (!img) {
          throw new Error('画像データが見つかりませんでした。');
        }
        if (cancelled) return;

        const base = imageToCanvas(img, 2048);
        baseCanvasRef.current = base;
        originalCanvasRef.current = cloneCanvas(base);
        const aspectMeta = ASPECT_OPTIONS.find((a) => a.id === initialAspect);
        setCropRect(
          createCenteredCropForAspect(base.width, base.height, aspectMeta?.ratio || null)
        );
        setLoading(false);
        setCanvasVersion((v) => v + 1);
      } catch {
        if (cancelled) return;
        setLoadError(
          '画像を読み込めませんでした。通信状態を確認するか、端末から再添付してお試しください。'
        );
        setLoading(false);
      }
    };

    load();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [isOpen, mediaId, fallbackUrl, initialTool, initialAspect]);

  useEffect(() => {
    if (pendingTextPoint) {
      setTimeout(() => textInputRef.current?.focus(), 20);
    }
  }, [pendingTextPoint]);

  // Render preview canvas whenever base image, annotations, draft, tool, cropRect, or loading changes
  const renderPreview = useCallback(() => {
    if (loading) return;
    const base = baseCanvasRef.current;
    const display = displayCanvasRef.current;
    if (!base || !display) return;

    const maxPreviewDim = 1280;
    const scale = Math.min(1, maxPreviewDim / Math.max(base.width, base.height));
    const w = Math.max(1, Math.round(base.width * scale));
    const h = Math.max(1, Math.round(base.height * scale));

    if (display.width !== w || display.height !== h) {
      display.width = w;
      display.height = h;
    }

    const ctx = display.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(base, 0, 0, w, h);

    for (const ann of annotations) {
      drawAnnotation(ctx, ann, w, h);
    }
    if (draftAnnotation) {
      drawAnnotation(ctx, draftAnnotation, w, h);
    }

    // Preview pending text anchor
    if (pendingTextPoint) {
      const px = pendingTextPoint.x * w;
      const py = pendingTextPoint.y * h;
      if (pendingTextValue.trim()) {
        drawAnnotation(
          ctx,
          {
            type: 'text',
            color,
            widthRatio: strokeRatio,
            start: pendingTextPoint,
            text: pendingTextValue.trim(),
          },
          w,
          h
        );
      } else {
        ctx.save();
        ctx.fillStyle = color;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Draw crop overlay when crop tool is active
    if (tool === 'crop') {
      const cx = cropRect.x * w;
      const cy = cropRect.y * h;
      const cw = cropRect.w * w;
      const ch = cropRect.h * h;

      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.54)';
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.rect(cx, cy, cw, ch);
      ctx.fill('evenodd');

      // Crop border
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = Math.max(2, Math.round(Math.max(w, h) * 0.003));
      ctx.strokeRect(cx, cy, cw, ch);

      // Rule-of-thirds guides
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1;
      for (let i = 1; i <= 2; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + (cw * i) / 3, cy);
        ctx.lineTo(cx + (cw * i) / 3, cy + ch);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(cx, cy + (ch * i) / 3);
        ctx.lineTo(cx + cw, cy + (ch * i) / 3);
        ctx.stroke();
      }

      // Corner handles
      const handleSize = Math.max(14, Math.round(Math.max(w, h) * 0.024));
      const corners = [
        [cx, cy],
        [cx + cw, cy],
        [cx, cy + ch],
        [cx + cw, cy + ch],
      ];
      ctx.fillStyle = '#FFFFFF';
      ctx.strokeStyle = '#2D5A7B';
      ctx.lineWidth = 2;
      for (const [hx, hy] of corners) {
        ctx.beginPath();
        ctx.rect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
        ctx.fill();
        ctx.stroke();
      }

      // Edge midpoint bars
      const barLen = Math.max(18, Math.round(Math.max(w, h) * 0.036));
      const barThick = Math.max(5, Math.round(Math.max(w, h) * 0.009));
      const edges: [number, number, number, number][] = [
        [cx + cw / 2 - barLen / 2, cy - barThick / 2, barLen, barThick], // top
        [cx + cw / 2 - barLen / 2, cy + ch - barThick / 2, barLen, barThick], // bottom
        [cx - barThick / 2, cy + ch / 2 - barLen / 2, barThick, barLen], // left
        [cx + cw - barThick / 2, cy + ch / 2 - barLen / 2, barThick, barLen], // right
      ];
      for (const [ex, ey, ew, eh] of edges) {
        ctx.fillRect(ex, ey, ew, eh);
        ctx.strokeRect(ex, ey, ew, eh);
      }

      ctx.restore();
    }
  }, [
    loading,
    annotations,
    draftAnnotation,
    pendingTextPoint,
    pendingTextValue,
    color,
    strokeRatio,
    tool,
    cropRect,
    canvasVersion,
  ]);

  useEffect(() => {
    renderPreview();
  }, [renderPreview]);

  const pushBaseHistory = () => {
    const base = baseCanvasRef.current;
    if (!base) return;
    baseHistoryRef.current.push({
      canvas: cloneCanvas(base),
      annotations: [...annotations],
    });
    if (baseHistoryRef.current.length > 12) {
      baseHistoryRef.current.shift();
    }
  };

  const bakeAnnotationsIntoBase = (
    source: HTMLCanvasElement,
    anns: Annotation[]
  ): HTMLCanvasElement => {
    const out = cloneCanvas(source);
    if (anns.length > 0) {
      const ctx = out.getContext('2d');
      if (ctx) {
        for (const ann of anns) {
          drawAnnotation(ctx, ann, out.width, out.height);
        }
      }
    }
    return out;
  };

  const handleRotate = (direction: 'left' | 'right') => {
    const base = baseCanvasRef.current;
    if (!base) return;
    pushBaseHistory();

    const baked = bakeAnnotationsIntoBase(base, annotations);
    const rotated = document.createElement('canvas');
    rotated.width = baked.height;
    rotated.height = baked.width;
    const ctx = rotated.getContext('2d');
    if (ctx) {
      ctx.translate(rotated.width / 2, rotated.height / 2);
      ctx.rotate(direction === 'right' ? Math.PI / 2 : -Math.PI / 2);
      ctx.drawImage(baked, -baked.width / 2, -baked.height / 2);
    }

    baseCanvasRef.current = rotated;
    setAnnotations([]);
    setDraftAnnotation(null);
    setPendingTextPoint(null);
    setPendingTextValue('');
    const aspectMeta = ASPECT_OPTIONS.find((a) => a.id === cropAspect);
    setCropRect(
      createCenteredCropForAspect(rotated.width, rotated.height, aspectMeta?.ratio || null)
    );
    setCanvasVersion((v) => v + 1);
  };

  const handleFlipHorizontal = () => {
    const base = baseCanvasRef.current;
    if (!base) return;
    pushBaseHistory();

    const baked = bakeAnnotationsIntoBase(base, annotations);
    const flipped = document.createElement('canvas');
    flipped.width = baked.width;
    flipped.height = baked.height;
    const ctx = flipped.getContext('2d');
    if (ctx) {
      ctx.translate(flipped.width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(baked, 0, 0);
    }

    baseCanvasRef.current = flipped;
    setAnnotations([]);
    setDraftAnnotation(null);
    setPendingTextPoint(null);
    setPendingTextValue('');
    setCanvasVersion((v) => v + 1);
  };

  const handleApplyCrop = () => {
    const base = baseCanvasRef.current;
    if (!base) return;
    pushBaseHistory();

    const baked = bakeAnnotationsIntoBase(base, annotations);
    const sx = Math.round(cropRect.x * baked.width);
    const sy = Math.round(cropRect.y * baked.height);
    const sw = Math.max(16, Math.round(cropRect.w * baked.width));
    const sh = Math.max(16, Math.round(cropRect.h * baked.height));

    const cropped = document.createElement('canvas');
    cropped.width = sw;
    cropped.height = sh;
    const ctx = cropped.getContext('2d');
    if (ctx) {
      ctx.drawImage(baked, sx, sy, sw, sh, 0, 0, sw, sh);
    }

    baseCanvasRef.current = cropped;
    setAnnotations([]);
    setDraftAnnotation(null);
    setPendingTextPoint(null);
    setPendingTextValue('');
    setCropRect({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
    setCropDirty(false);
    setTool('arrow');
    setCanvasVersion((v) => v + 1);
  };

  const handleUndo = () => {
    if (pendingTextPoint) {
      setPendingTextPoint(null);
      setPendingTextValue('');
      return;
    }
    if (annotations.length > 0) {
      setAnnotations((prev) => prev.slice(0, -1));
      return;
    }
    const prevSnapshot = baseHistoryRef.current.pop();
    if (prevSnapshot) {
      baseCanvasRef.current = prevSnapshot.canvas;
      setAnnotations(prevSnapshot.annotations);
      setCanvasVersion((v) => v + 1);
    }
  };

  const handleResetAll = () => {
    const orig = originalCanvasRef.current;
    if (!orig) return;
    pushBaseHistory();
    baseCanvasRef.current = cloneCanvas(orig);
    setAnnotations([]);
    setDraftAnnotation(null);
    setPendingTextPoint(null);
    setPendingTextValue('');
    setCropAspect('free');
    setCropRect({ x: 0.08, y: 0.08, w: 0.84, h: 0.84 });
    setCropDirty(false);
    setCanvasVersion((v) => v + 1);
  };

  const handleSelectAspect = (aspect: CropAspect) => {
    setCropAspect(aspect);
    setCropDirty(true);
    const base = baseCanvasRef.current;
    if (!base) return;
    const meta = ASPECT_OPTIONS.find((a) => a.id === aspect);
    setCropRect(createCenteredCropForAspect(base.width, base.height, meta?.ratio || null));
  };

  const commitPendingText = () => {
    if (!pendingTextPoint) return;
    const clean = pendingTextValue.trim();
    if (clean) {
      setAnnotations((prev) => [
        ...prev,
        {
          type: 'text',
          color,
          widthRatio: strokeRatio,
          start: pendingTextPoint,
          text: clean,
        },
      ]);
    }
    setPendingTextPoint(null);
    setPendingTextValue('');
  };

  const getNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = displayCanvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: clamp((e.clientX - rect.left) / rect.width, 0, 1),
      y: clamp((e.clientY - rect.top) / rect.height, 0, 1),
    };
  };

  const detectCropHandle = (pt: Point, rect: CropRect): CropHandle => {
    const cornerTol = 0.075;
    const edgeTol = 0.055;
    const nearLeft = Math.abs(pt.x - rect.x) < cornerTol;
    const nearRight = Math.abs(pt.x - (rect.x + rect.w)) < cornerTol;
    const nearTop = Math.abs(pt.y - rect.y) < cornerTol;
    const nearBottom = Math.abs(pt.y - (rect.y + rect.h)) < cornerTol;

    if (nearLeft && nearTop) return 'nw';
    if (nearRight && nearTop) return 'ne';
    if (nearLeft && nearBottom) return 'sw';
    if (nearRight && nearBottom) return 'se';

    const withinX = pt.x >= rect.x && pt.x <= rect.x + rect.w;
    const withinY = pt.y >= rect.y && pt.y <= rect.y + rect.h;

    if (withinX && Math.abs(pt.y - rect.y) < edgeTol) return 'n';
    if (withinX && Math.abs(pt.y - (rect.y + rect.h)) < edgeTol) return 's';
    if (withinY && Math.abs(pt.x - rect.x) < edgeTol) return 'w';
    if (withinY && Math.abs(pt.x - (rect.x + rect.w)) < edgeTol) return 'e';

    if (withinX && withinY) return 'move';
    return 'new';
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (loading || loadError) return;
    const pt = getNormalizedPoint(e);

    if (tool === 'text') {
      if (pendingTextPoint && pendingTextValue.trim()) {
        commitPendingText();
      }
      setPendingTextPoint(pt);
      setPendingTextValue('');
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);

    if (tool === 'crop') {
      const handle = detectCropHandle(pt, cropRect);
      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        handle,
        startPt: pt,
        startCrop: { ...cropRect },
      };
      return;
    }

    if (tool === 'pen') {
      setDraftAnnotation({
        type: 'pen',
        color,
        widthRatio: strokeRatio,
        points: [pt],
      });
    } else {
      setDraftAnnotation({
        type: tool,
        color,
        widthRatio: strokeRatio,
        start: pt,
        end: pt,
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = getNormalizedPoint(e);

    if (tool === 'crop' && dragStateRef.current?.active) {
      setCropDirty(true);
      const { handle, startPt, startCrop } = dragStateRef.current;
      const base = baseCanvasRef.current;
      const imgAspect = base ? base.width / base.height : 1;
      const targetAspect = ASPECT_OPTIONS.find((a) => a.id === cropAspect)?.ratio || null;
      const minSize = 0.08;

      if (handle === 'move') {
        const dx = pt.x - startPt.x;
        const dy = pt.y - startPt.y;
        setCropRect({
          x: clamp(startCrop.x + dx, 0, 1 - startCrop.w),
          y: clamp(startCrop.y + dy, 0, 1 - startCrop.h),
          w: startCrop.w,
          h: startCrop.h,
        });
        return;
      }

      if (handle === 'new') {
        let w = Math.abs(pt.x - startPt.x);
        let h = Math.abs(pt.y - startPt.y);
        if (targetAspect) {
          h = (w * imgAspect) / targetAspect;
        }
        const x = pt.x < startPt.x ? clamp(startPt.x - w, 0, 1 - minSize) : startPt.x;
        const y = pt.y < startPt.y ? clamp(startPt.y - h, 0, 1 - minSize) : startPt.y;
        w = clamp(w, minSize, 1 - x);
        h = clamp(h, minSize, 1 - y);
        if (targetAspect) {
          const maxH = (w * imgAspect) / targetAspect;
          if (y + maxH <= 1) {
            h = maxH;
          } else {
            h = 1 - y;
            w = (h * targetAspect) / imgAspect;
          }
        }
        setCropRect({ x, y, w, h });
        return;
      }

      let left = startCrop.x;
      let top = startCrop.y;
      let right = startCrop.x + startCrop.w;
      let bottom = startCrop.y + startCrop.h;

      if (handle === 'nw' || handle === 'sw' || handle === 'w') {
        left = clamp(pt.x, 0, right - minSize);
      }
      if (handle === 'ne' || handle === 'se' || handle === 'e') {
        right = clamp(pt.x, left + minSize, 1);
      }
      if (handle === 'nw' || handle === 'ne' || handle === 'n') {
        top = clamp(pt.y, 0, bottom - minSize);
      }
      if (handle === 'sw' || handle === 'se' || handle === 's') {
        bottom = clamp(pt.y, top + minSize, 1);
      }

      let w = right - left;
      let h = bottom - top;

      if (targetAspect) {
        if (handle === 'n' || handle === 's') {
          const desiredW = (h * targetAspect) / imgAspect;
          const cx = (left + right) / 2;
          w = clamp(desiredW, minSize, 1);
          left = clamp(cx - w / 2, 0, 1 - w);
          h = (w * imgAspect) / targetAspect;
          if (handle === 'n') top = clamp(bottom - h, 0, bottom - minSize);
          else bottom = clamp(top + h, top + minSize, 1);
          h = bottom - top;
        } else {
          const desiredH = (w * imgAspect) / targetAspect;
          if (handle === 'nw' || handle === 'ne') {
            top = clamp(bottom - desiredH, 0, bottom - minSize);
            h = bottom - top;
            w = (h * targetAspect) / imgAspect;
            if (handle === 'nw') left = clamp(right - w, 0, right - minSize);
          } else {
            bottom = clamp(top + desiredH, top + minSize, 1);
            h = bottom - top;
            w = (h * targetAspect) / imgAspect;
            if (handle === 'sw' || handle === 'w') left = clamp(right - w, 0, right - minSize);
          }
        }
      }

      const safeLeft = clamp(left, 0, 1 - minSize);
      const safeTop = clamp(top, 0, 1 - minSize);
      setCropRect({
        x: safeLeft,
        y: safeTop,
        w: clamp(w, minSize, 1 - safeLeft),
        h: clamp(h, minSize, 1 - safeTop),
      });
      return;
    }

    if (!draftAnnotation) return;
    if (draftAnnotation.type === 'pen') {
      setDraftAnnotation((prev) =>
        prev ? { ...prev, points: [...(prev.points || []), pt] } : null
      );
    } else {
      setDraftAnnotation((prev) => (prev ? { ...prev, end: pt } : null));
    }
  };

  const handlePointerUp = () => {
    if (tool === 'crop' && dragStateRef.current?.active) {
      dragStateRef.current = null;
      return;
    }

    if (draftAnnotation) {
      const valid =
        draftAnnotation.type === 'pen'
          ? (draftAnnotation.points?.length || 0) > 1
          : Boolean(
              draftAnnotation.start &&
                draftAnnotation.end &&
                Math.hypot(
                  draftAnnotation.end.x - draftAnnotation.start.x,
                  draftAnnotation.end.y - draftAnnotation.start.y
                ) > 0.008
            );
      if (valid) {
        setAnnotations((prev) => [...prev, draftAnnotation]);
      }
      setDraftAnnotation(null);
    }
  };

  const handleSave = async () => {
    const base = baseCanvasRef.current;
    if (!base || saving) return;

    setSaving(true);
    try {
      const finalAnnotations =
        pendingTextPoint && pendingTextValue.trim()
          ? [
              ...annotations,
              {
                type: 'text' as const,
                color,
                widthRatio: strokeRatio,
                start: pendingTextPoint,
                text: pendingTextValue.trim(),
              },
            ]
          : annotations;

      let working = bakeAnnotationsIntoBase(base, finalAnnotations);

      if (tool === 'crop' && cropDirty) {
        const sx = Math.round(cropRect.x * working.width);
        const sy = Math.round(cropRect.y * working.height);
        const sw = Math.max(16, Math.round(cropRect.w * working.width));
        const sh = Math.max(16, Math.round(cropRect.h * working.height));
        const cropped = document.createElement('canvas');
        cropped.width = sw;
        cropped.height = sh;
        const cctx = cropped.getContext('2d');
        if (cctx) {
          cctx.drawImage(working, sx, sy, sw, sh, 0, 0, sw, sh);
          working = cropped;
        }
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        working.toBlob((b) => resolve(b), 'image/jpeg', 0.9)
      );
      if (!blob) {
        throw new Error('画像の書き出しに失敗しました');
      }

      const nextName = /\.(png|webp|gif|bmp)$/i.test(fileName)
        ? fileName.replace(/\.(png|webp|gif|bmp)$/i, '.jpg')
        : fileName.includes('.')
          ? fileName
          : `${fileName}.jpg`;

      await onSave(blob, nextName);
    } catch {
      setLoadError('画像の保存に失敗しました。別の画像でお試しください。');
    } finally {
      setSaving(false);
    }
  };

  if (!isOpen) return null;

  const canUndo =
    annotations.length > 0 || baseHistoryRef.current.length > 0 || Boolean(pendingTextPoint);

  return (
    <div className="fixed inset-0 z-[70] flex flex-col bg-[#141517] text-[#ECEEF0]">
      {/* Top Bar */}
      <div className="h-13 px-3 sm:px-5 flex items-center justify-between gap-2 border-b border-[#2D3138] bg-[#181A1E] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#A6ACB5] hover:bg-[#24272C] hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
          <span className="text-sm font-semibold truncate">写真を編集</span>
          <span className="hidden sm:inline text-xs text-[#7C818A] truncate max-w-[200px]">
            {fileName}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo || loading || saving}
            title="ひとつ戻す"
            className="h-9 px-2.5 rounded-lg bg-[#24272C] hover:bg-[#2E323A] disabled:opacity-35 text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Undo2 className="w-4 h-4" />
            <span className="hidden sm:inline">戻す</span>
          </button>

          {canUndo && (
            <button
              type="button"
              onClick={handleResetAll}
              disabled={saving}
              title="編集をすべて元に戻す"
              className="h-9 px-2.5 rounded-lg bg-[#24272C] hover:bg-[#2E323A] text-xs font-medium text-[#A6ACB5] hover:text-white inline-flex items-center gap-1"
            >
              <span>リセット</span>
            </button>
          )}

          {annotations.length > 0 && (
            <button
              type="button"
              onClick={() => setAnnotations([])}
              disabled={saving}
              title="描画をすべて消去"
              className="h-9 px-2.5 rounded-lg bg-[#24272C] hover:bg-[#2E323A] text-xs font-medium text-[#E06C6C] inline-flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">描画消去</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleSave}
            disabled={loading || Boolean(loadError) || saving}
            className="h-9 px-4 rounded-lg bg-[#5B96C2] hover:bg-[#70A6CE] disabled:opacity-40 text-[#141517] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            <span>{saving ? '保存中...' : '保存'}</span>
          </button>
        </div>
      </div>

      {/* Main Canvas Stage */}
      <div className="relative flex-1 min-h-0 flex items-center justify-center p-2.5 sm:p-5 overflow-hidden select-none">
        {loading ? (
          <div className="text-xs text-[#8E95A0]">画像を読み込み中...</div>
        ) : loadError ? (
          <div className="max-w-sm text-center space-y-3 bg-[#1C1E22] border border-[#2D3138] rounded-xl p-5">
            <p className="text-xs text-[#D4D8DF] leading-relaxed">{loadError}</p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-[#24272C] hover:bg-[#2E323A] text-xs font-medium"
            >
              閉じる
            </button>
          </div>
        ) : (
          <canvas
            ref={displayCanvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`max-w-full max-h-full object-contain rounded-lg border border-[#2D3138] bg-[#0D0E10] touch-none ${
              tool === 'crop'
                ? 'cursor-move'
                : tool === 'text'
                  ? 'cursor-text'
                  : 'cursor-crosshair'
            }`}
          />
        )}

        {/* Inline text input bar when user taps canvas in Text mode */}
        {pendingTextPoint && !loading && !loadError && (
          <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(92vw,380px)] flex items-center gap-1.5 p-2 rounded-xl bg-[#1C1E22]/95 border border-[#3A404B] shadow-xl">
            <input
              ref={textInputRef}
              type="text"
              value={pendingTextValue}
              onChange={(e) => setPendingTextValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitPendingText();
                } else if (e.key === 'Escape') {
                  setPendingTextPoint(null);
                  setPendingTextValue('');
                }
              }}
              placeholder="注釈テキストを入力..."
              className="flex-1 h-9 px-2.5 rounded-lg bg-[#141517] border border-[#323740] text-xs text-white focus:outline-none focus:border-[#5B96C2]"
            />
            <button
              type="button"
              onClick={commitPendingText}
              disabled={!pendingTextValue.trim()}
              className="h-9 px-3 rounded-lg bg-[#5B96C2] hover:bg-[#70A6CE] disabled:opacity-40 text-[#141517] text-xs font-semibold shrink-0"
            >
              確定
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingTextPoint(null);
                setPendingTextValue('');
              }}
              aria-label="キャンセル"
              className="h-9 w-9 flex items-center justify-center rounded-lg bg-[#24272C] text-[#A6ACB5] hover:text-white shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Controls Bar */}
      {!loading && !loadError && (
        <div className="border-t border-[#2D3138] bg-[#181A1E] px-3 sm:px-5 py-2.5 space-y-2 shrink-0 pb-safe">
          {/* Sub-options row */}
          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            {tool === 'crop' ? (
              <>
                <div className="inline-flex items-center p-0.5 rounded-lg bg-[#24272C]">
                  {ASPECT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSelectAspect(opt.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                        cropAspect === opt.id
                          ? 'bg-[#ECEEF0] text-[#141517]'
                          : 'text-[#A6ACB5] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleApplyCrop}
                  className="h-8 px-3.5 rounded-lg bg-[#2D5A7B] hover:bg-[#3A7199] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>切り抜きを適用</span>
                </button>
              </>
            ) : (
              <>
                {/* Color Swatches */}
                <div className="flex items-center gap-2">
                  {COLORS.map((c) => {
                    const active = color === c.hex;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setColor(c.hex)}
                        aria-label={`色: ${c.label}`}
                        className={`w-6 h-6 rounded-full border border-white/30 transition-transform ${
                          active
                            ? 'scale-115 ring-2 ring-offset-2 ring-offset-[#181A1E] ring-white'
                            : ''
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    );
                  })}
                </div>

                <div className="w-px h-5 bg-[#2D3138]" />

                {/* Stroke Width / Text Size */}
                <div className="inline-flex items-center p-0.5 rounded-lg bg-[#24272C]">
                  {STROKE_SIZES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStrokeRatio(s.ratio)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                        strokeRatio === s.ratio
                          ? 'bg-[#ECEEF0] text-[#141517]'
                          : 'text-[#A6ACB5] hover:text-white'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {tool === 'text' && !pendingTextPoint && (
                  <span className="text-[11px] text-[#8E95A0]">
                    写真の上をタップして文字を配置
                  </span>
                )}
              </>
            )}
          </div>

          {/* Primary Tools Row */}
          <div className="flex items-center justify-start sm:justify-center gap-1.5 overflow-x-auto py-0.5">
            {(
              [
                { id: 'crop', label: 'トリミング', Icon: Crop },
                { id: 'arrow', label: '矢印', Icon: MoveUpRight },
                { id: 'circle', label: '丸印', Icon: Circle },
                { id: 'rect', label: '枠', Icon: Square },
                { id: 'pen', label: '手書き', Icon: Pencil },
                { id: 'text', label: '文字', Icon: Type },
              ] as { id: EditorTool; label: string; Icon: React.FC<{ className?: string }> }[]
            ).map(({ id, label, Icon }) => {
              const active = tool === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    if (pendingTextPoint && pendingTextValue.trim()) {
                      commitPendingText();
                    } else {
                      setPendingTextPoint(null);
                      setPendingTextValue('');
                    }
                    setTool(id);
                  }}
                  className={`h-9 px-2.5 sm:px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#5B96C2] text-[#141517]'
                      : 'bg-[#24272C] text-[#D4D8DF] hover:bg-[#2E323A]'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </button>
              );
            })}

            <div className="w-px h-6 bg-[#2D3138] mx-0.5 shrink-0" />

            <button
              type="button"
              onClick={() => handleRotate('left')}
              title="左に90度回転"
              aria-label="左に90度回転"
              className="h-9 px-2.5 rounded-lg bg-[#24272C] hover:bg-[#2E323A] text-[#D4D8DF] inline-flex items-center gap-1 text-xs whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
              <span className="hidden sm:inline">左回転</span>
            </button>
            <button
              type="button"
              onClick={() => handleRotate('right')}
              title="右に90度回転"
              aria-label="右に90度回転"
              className="h-9 px-2.5 rounded-lg bg-[#24272C] hover:bg-[#2E323A] text-[#D4D8DF] inline-flex items-center gap-1 text-xs whitespace-nowrap shrink-0"
            >
              <RotateCw className="w-4 h-4" />
              <span className="hidden sm:inline">右回転</span>
            </button>
            <button
              type="button"
              onClick={handleFlipHorizontal}
              title="左右反転"
              aria-label="左右反転"
              className="h-9 px-2.5 rounded-lg bg-[#24272C] hover:bg-[#2E323A] text-[#D4D8DF] inline-flex items-center gap-1 text-xs whitespace-nowrap shrink-0"
            >
              <FlipHorizontal2 className="w-4 h-4" />
              <span className="hidden sm:inline">反転</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

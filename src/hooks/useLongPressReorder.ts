import React, { useCallback, useEffect, useRef, useState } from 'react';

interface UseLongPressReorderOptions {
  enabled: boolean;
  onReorder: (fromId: string, toId: string) => void;
  delayMs?: number;
  /** 'y' for vertical lists/tables (default), 'both' for 2D card grids */
  axis?: 'y' | 'both';
}

export function useLongPressReorder({
  enabled,
  onReorder,
  delayMs = 320,
  axis = 'y',
}: UseLongPressReorderOptions) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [isTouchDragging, setIsTouchDragging] = useState(false);
  const [touchOffset, setTouchOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;

  const axisRef = useRef(axis);
  axisRef.current = axis;

  const timerRef = useRef<number | null>(null);
  const touchActiveIdRef = useRef<string | null>(null);
  const touchOverIdRef = useRef<string | null>(null);
  const touchOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const startPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const listContainerRef = useRef<HTMLElement | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cleanupWindowListenersRef = useRef<(() => void) | null>(null);

  const cleanupTouchSession = useCallback(() => {
    clearTimer();
    if (cleanupWindowListenersRef.current) {
      cleanupWindowListenersRef.current();
      cleanupWindowListenersRef.current = null;
    }
    touchActiveIdRef.current = null;
    touchOverIdRef.current = null;
    touchOffsetRef.current = { x: 0, y: 0 };
    listContainerRef.current = null;
    setIsTouchDragging(false);
    setTouchOffset({ x: 0, y: 0 });
    setDraggingId(null);
    setDragOverId(null);
  }, [clearTimer]);

  useEffect(() => {
    return () => {
      cleanupTouchSession();
    };
  }, [cleanupTouchSession]);

  const shouldSuppressClick = useCallback(() => {
    return Date.now() < suppressClickUntilRef.current || touchActiveIdRef.current !== null;
  }, []);

  const findScrollableParent = useCallback((el: HTMLElement | null): HTMLElement | null => {
    let curr = el;
    while (curr && curr !== document.body) {
      const style = window.getComputedStyle(curr);
      if (
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        curr.scrollHeight > curr.clientHeight
      ) {
        return curr;
      }
      curr = curr.parentElement;
    }
    return null;
  }, []);

  const findHitItemId = useCallback((clientX: number, clientY: number): string | null => {
    const container = listContainerRef.current;
    if (!container) return null;
    const nodes = Array.from(container.querySelectorAll<HTMLElement>('[data-reorder-id]'));
    if (nodes.length === 0) return null;

    const is2D = axisRef.current === 'both';
    let closestId: string | null = null;
    let closestDist = Infinity;

    for (const node of nodes) {
      const rawRect = node.getBoundingClientRect();
      if (rawRect.height <= 0 || rawRect.width <= 0) continue;
      const id = node.dataset.reorderId || null;
      if (!id) continue;

      const isSelf = id === touchActiveIdRef.current;
      const ox = isSelf && is2D ? touchOffsetRef.current.x : 0;
      const oy = isSelf ? touchOffsetRef.current.y : 0;

      const left = rawRect.left - ox;
      const right = rawRect.right - ox;
      const top = rawRect.top - oy;
      const bottom = rawRect.bottom - oy;

      if (is2D) {
        if (clientX >= left && clientX <= right && clientY >= top && clientY <= bottom) {
          return id;
        }
        const cx = (left + right) / 2;
        const cy = (top + bottom) / 2;
        const dist = Math.hypot(clientX - cx, clientY - cy);
        if (dist < closestDist) {
          closestDist = dist;
          closestId = id;
        }
      } else {
        if (clientY >= top && clientY <= bottom) {
          return id;
        }
        const centerY = (top + bottom) / 2;
        const dist = Math.abs(clientY - centerY);
        if (dist < closestDist) {
          closestDist = dist;
          closestId = id;
        }
      }
    }
    return closestId;
  }, []);

  const startTouchWatch = useCallback(
    (id: string, e: React.TouchEvent<HTMLElement>) => {
      if (!enabled || e.touches.length !== 1) return;
      const currentEl = e.currentTarget;
      const target = e.target as HTMLElement | null;
      if (target) {
        const interactive = target.closest('button, select, input, textarea, a');
        if (interactive && interactive !== currentEl) {
          return;
        }
      }

      cleanupTouchSession();

      const touch = e.touches[0];
      startPosRef.current = { x: touch.clientX, y: touch.clientY };
      listContainerRef.current = currentEl.parentElement;

      const handleTouchMove = (ev: TouchEvent) => {
        if (ev.touches.length !== 1) {
          cleanupTouchSession();
          return;
        }
        const t = ev.touches[0];
        const dx = t.clientX - startPosRef.current.x;
        const dy = t.clientY - startPosRef.current.y;

        if (!touchActiveIdRef.current) {
          // User started scrolling before long-press threshold
          if (Math.hypot(dx, dy) > 10) {
            cleanupTouchSession();
          }
          return;
        }

        // Long-press drag active: lock scroll and track target item
        if (ev.cancelable) {
          ev.preventDefault();
        }
        const nextOffset = axisRef.current === 'both' ? { x: dx, y: dy } : { x: 0, y: dy };
        touchOffsetRef.current = nextOffset;
        setTouchOffset(nextOffset);

        const hitId = findHitItemId(t.clientX, t.clientY);
        if (hitId && hitId !== touchOverIdRef.current) {
          touchOverIdRef.current = hitId;
          setDragOverId(hitId);
        }

        // Gentle edge auto-scroll on nearest scrollable container or window
        const scrollEdge = 80;
        const scrollParent = findScrollableParent(listContainerRef.current);
        if (t.clientY < scrollEdge) {
          if (scrollParent) scrollParent.scrollTop -= 10;
          else window.scrollBy(0, -10);
        } else if (t.clientY > window.innerHeight - scrollEdge) {
          if (scrollParent) scrollParent.scrollTop += 10;
          else window.scrollBy(0, 10);
        }
      };

      const handleTouchEnd = () => {
        const fromId = touchActiveIdRef.current;
        const toId = touchOverIdRef.current;
        if (fromId) {
          suppressClickUntilRef.current = Date.now() + 420;
          if (toId && toId !== fromId) {
            onReorderRef.current(fromId, toId);
          }
        }
        cleanupTouchSession();
      };

      window.addEventListener('touchmove', handleTouchMove, { passive: false });
      window.addEventListener('touchend', handleTouchEnd);
      window.addEventListener('touchcancel', handleTouchEnd);

      cleanupWindowListenersRef.current = () => {
        window.removeEventListener('touchmove', handleTouchMove);
        window.removeEventListener('touchend', handleTouchEnd);
        window.removeEventListener('touchcancel', handleTouchEnd);
      };

      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        touchActiveIdRef.current = id;
        touchOverIdRef.current = id;
        touchOffsetRef.current = { x: 0, y: 0 };
        setDraggingId(id);
        setDragOverId(id);
        setIsTouchDragging(true);
        setTouchOffset({ x: 0, y: 0 });
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(15);
          }
        } catch {
          // Ignore vibration restrictions
        }
      }, delayMs);
    },
    [cleanupTouchSession, delayMs, enabled, findHitItemId, findScrollableParent]
  );

  const getItemProps = useCallback(
    (id: string) => ({
      'data-reorder-id': id,
      draggable: enabled && !isTouchDragging,
      onTouchStart: (e: React.TouchEvent<HTMLElement>) => startTouchWatch(id, e),
      onContextMenu: (e: React.MouseEvent<HTMLElement>) => {
        if (touchActiveIdRef.current || timerRef.current !== null) {
          e.preventDefault();
        }
      },
      onDragStart: (e: React.DragEvent<HTMLElement>) => {
        if (!enabled) return;
        setDraggingId(id);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', id);
      },
      onDragOver: (e: React.DragEvent<HTMLElement>) => {
        if (!enabled || !draggingId || draggingId === id) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        setDragOverId(id);
      },
      onDragLeave: () => {
        setDragOverId((prev) => (prev === id ? null : prev));
      },
      onDrop: (e: React.DragEvent<HTMLElement>) => {
        if (!enabled) return;
        e.preventDefault();
        const fromId = draggingId || e.dataTransfer.getData('text/plain');
        if (fromId && fromId !== id) {
          onReorderRef.current(fromId, id);
        }
        setDraggingId(null);
        setDragOverId(null);
      },
      onDragEnd: () => {
        setDraggingId(null);
        setDragOverId(null);
      },
    }),
    [draggingId, enabled, isTouchDragging, startTouchWatch]
  );

  const getDragStyle = useCallback(
    (id: string): React.CSSProperties | undefined => {
      if (isTouchDragging && draggingId === id) {
        return {
          transform:
            axisRef.current === 'both'
              ? `translate3d(${touchOffset.x}px, ${touchOffset.y}px, 0)`
              : `translateY(${touchOffset.y}px)`,
          zIndex: 30,
          position: 'relative',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        };
      }
      return undefined;
    },
    [draggingId, isTouchDragging, touchOffset]
  );

  return {
    draggingId,
    dragOverId,
    isTouchDragging,
    setDraggingId,
    setDragOverId,
    shouldSuppressClick,
    getItemProps,
    getDragStyle,
  };
}

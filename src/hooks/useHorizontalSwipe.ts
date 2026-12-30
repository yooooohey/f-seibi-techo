import React, { useCallback, useRef } from 'react';

export interface UseHorizontalSwipeOptions {
  enabled?: boolean;
  /** Right flick (finger moves left -> right, dx > 0): Back / Previous */
  onSwipeRight?: () => void;
  /** Left flick (finger moves right -> left, dx < 0): Forward / Next */
  onSwipeLeft?: () => void;
  /** Stop React touch event propagation to outer swipe containers (recommended for modals) */
  stopPropagation?: boolean;
  /** Minimum horizontal distance in px (default: 56) */
  minDistance?: number;
  /** Maximum flick duration in ms (default: 600) */
  maxDurationMs?: number;
  /** Require |dx| > |dy| * directionRatio (default: 1.35) */
  directionRatio?: number;
  /** Only handle swipes when window.innerWidth < maxViewportWidth */
  maxViewportWidth?: number;
}

interface TouchSession {
  startX: number;
  startY: number;
  startTime: number;
  maxAbsDy: number;
  cancelled: boolean;
  scrollableEl: HTMLElement | null;
  startScrollLeft: number;
}

function isSwipeBlockedTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(
    target.closest(
      'input, textarea, select, [role="slider"], [contenteditable="true"], [data-no-swipe="true"]'
    )
  );
}

function findHorizontalScrollableAncestor(
  target: EventTarget | null,
  boundary: HTMLElement | null
): HTMLElement | null {
  if (!(target instanceof HTMLElement)) return null;
  let curr: HTMLElement | null = target;
  while (curr && curr !== boundary && curr !== document.body) {
    const style = window.getComputedStyle(curr);
    if (
      (style.overflowX === 'auto' || style.overflowX === 'scroll') &&
      curr.scrollWidth > curr.clientWidth + 4
    ) {
      return curr;
    }
    curr = curr.parentElement;
  }
  return null;
}

/**
 * Smartphone horizontal flick helper.
 * - Right flick (dx > 0): onSwipeRight (戻る / 前へ)
 * - Left flick (dx < 0): onSwipeLeft (進む / 次へ)
 */
export function useHorizontalSwipe({
  enabled = true,
  onSwipeRight,
  onSwipeLeft,
  stopPropagation = false,
  minDistance = 56,
  maxDurationMs = 600,
  directionRatio = 1.35,
  maxViewportWidth,
}: UseHorizontalSwipeOptions) {
  const sessionRef = useRef<TouchSession | null>(null);
  const onSwipeRightRef = useRef(onSwipeRight);
  const onSwipeLeftRef = useRef(onSwipeLeft);
  onSwipeRightRef.current = onSwipeRight;
  onSwipeLeftRef.current = onSwipeLeft;

  const isViewportAllowed = useCallback(() => {
    if (typeof window === 'undefined') return false;
    if (maxViewportWidth !== undefined && window.innerWidth >= maxViewportWidth) {
      return false;
    }
    return true;
  }, [maxViewportWidth]);

  const onTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (stopPropagation) {
        e.stopPropagation();
      }
      if (!enabled || !isViewportAllowed()) {
        sessionRef.current = null;
        return;
      }
      if (e.touches.length !== 1) {
        sessionRef.current = null;
        return;
      }
      if (isSwipeBlockedTarget(e.target)) {
        sessionRef.current = null;
        return;
      }
      const touch = e.touches[0];
      const scrollableEl = findHorizontalScrollableAncestor(e.target, e.currentTarget);
      sessionRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        maxAbsDy: 0,
        cancelled: false,
        scrollableEl,
        startScrollLeft: scrollableEl ? scrollableEl.scrollLeft : 0,
      };
    },
    [enabled, isViewportAllowed, stopPropagation]
  );

  const onTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (stopPropagation) {
        e.stopPropagation();
      }
      const session = sessionRef.current;
      if (!session || session.cancelled) return;
      if (e.touches.length !== 1) {
        session.cancelled = true;
        return;
      }
      const touch = e.touches[0];
      const absDy = Math.abs(touch.clientY - session.startY);
      if (absDy > session.maxAbsDy) {
        session.maxAbsDy = absDy;
      }
    },
    [stopPropagation]
  );

  const onTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (stopPropagation) {
        e.stopPropagation();
      }
      const session = sessionRef.current;
      sessionRef.current = null;
      if (!enabled || !session || session.cancelled || !isViewportAllowed()) return;
      if (e.changedTouches.length !== 1) return;

      const dt = Date.now() - session.startTime;
      if (dt > maxDurationMs) return;

      const touch = e.changedTouches[0];
      const dx = touch.clientX - session.startX;
      const dy = touch.clientY - session.startY;
      const absDx = Math.abs(dx);
      const absDy = Math.max(Math.abs(dy), session.maxAbsDy);

      if (absDx < minDistance) return;
      if (absDx <= absDy * directionRatio) return;

      // Do not hijack gesture if a horizontally scrollable descendant actually scrolled or has room in this direction
      if (session.scrollableEl) {
        const el = session.scrollableEl;
        if (Math.abs(el.scrollLeft - session.startScrollLeft) > 4) {
          return;
        }
        const maxScrollLeft = el.scrollWidth - el.clientWidth;
        if (dx > 0 && session.startScrollLeft > 2) return;
        if (dx < 0 && session.startScrollLeft < maxScrollLeft - 2) return;
      }

      if (dx > 0) {
        onSwipeRightRef.current?.();
      } else {
        onSwipeLeftRef.current?.();
      }
    },
    [directionRatio, enabled, isViewportAllowed, maxDurationMs, minDistance, stopPropagation]
  );

  const onTouchCancel = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      if (stopPropagation) {
        e.stopPropagation();
      }
      sessionRef.current = null;
    },
    [stopPropagation]
  );

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
  };
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  addDays,
  diffDays,
  formatCompactDate,
  formatShortDate,
  getTodayIso,
  parseIsoDate,
} from '../utils/statusStyles';

interface DateRangeSliderProps {
  startDate: string;
  endDate: string;
  onChange: (startDate: string, endDate: string) => void;
  startLabel?: string;
  endLabel?: string;
}

type DragTarget = 'start' | 'end' | 'range' | 'auto';

const WINDOW_DAYS = 60; // 60-day visible window (0..59) for precise 1-day thumb control
const SHIFT_STEP_DAYS = 30;
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

function formatWithWeekday(iso: string): string {
  if (!iso) return '-';
  const d = parseIsoDate(iso);
  return `${formatShortDate(iso)} (${WEEKDAYS[d.getDay()]})`;
}

function computeInitialWindowStart(startIso: string, endIso: string): string {
  const span = Math.max(0, diffDays(startIso, endIso));
  if (span >= WINDOW_DAYS - 6) {
    return addDays(startIso, -3);
  }
  const margin = Math.max(7, Math.floor((WINDOW_DAYS - span) / 2));
  return addDays(startIso, -margin);
}

export const DateRangeSlider: React.FC<DateRangeSliderProps> = ({
  startDate,
  endDate,
  onChange,
  startLabel = '開始日',
  endLabel = '終了日',
}) => {
  const todayIso = useMemo(() => getTodayIso(), []);
  const safeStart = startDate || todayIso;
  const safeEnd = endDate && endDate >= safeStart ? endDate : safeStart;

  const [windowStartIso, setWindowStartIso] = useState<string>(() =>
    computeInitialWindowStart(safeStart, safeEnd)
  );
  const [activeThumb, setActiveThumb] = useState<'start' | 'end' | 'range' | null>(null);

  const trackRef = useRef<HTMLDivElement>(null);
  const startInputRef = useRef<HTMLInputElement>(null);
  const endInputRef = useRef<HTMLInputElement>(null);

  const dragRef = useRef<{
    pointerId: number;
    target: DragTarget;
    originStartIso: string;
    originEndIso: string;
    originClientX: number;
    originDayOffset: number;
    resolvedTarget: 'start' | 'end' | 'range' | null;
  } | null>(null);

  // Dynamically expand window span if the selected range itself is wider than WINDOW_DAYS
  const spanDays = Math.max(1, diffDays(safeStart, safeEnd) + 1);
  const totalWindowDays = Math.max(WINDOW_DAYS, spanDays + 14);
  const windowEndIso = useMemo(
    () => addDays(windowStartIso, totalWindowDays),
    [windowStartIso, totalWindowDays]
  );

  // Keep selected dates within visible slider window only when dates change externally
  const prevDatesRef = useRef({ start: safeStart, end: safeEnd });
  useEffect(() => {
    const prev = prevDatesRef.current;
    if (prev.start === safeStart && prev.end === safeEnd) return;
    prevDatesRef.current = { start: safeStart, end: safeEnd };

    setWindowStartIso((currWinStart) => {
      const sOff = diffDays(currWinStart, safeStart);
      const eOff = diffDays(currWinStart, safeEnd);
      if (sOff < 0 || eOff > totalWindowDays) {
        return computeInitialWindowStart(safeStart, safeEnd);
      }
      return currWinStart;
    });
  }, [safeStart, safeEnd, totalWindowDays]);

  const rawStartOffset = diffDays(windowStartIso, safeStart);
  const rawEndOffset = diffDays(windowStartIso, safeEnd);
  const isRangeCompletelyOutside = rawEndOffset < 0 || rawStartOffset > totalWindowDays;

  const startOffset = Math.max(0, Math.min(totalWindowDays, rawStartOffset));
  const endOffset = Math.max(startOffset, Math.min(totalWindowDays, rawEndOffset));
  const todayOffset = diffDays(windowStartIso, todayIso);

  const startPct = (startOffset / totalWindowDays) * 100;
  const endPct = (endOffset / totalWindowDays) * 100;
  const todayPct =
    todayOffset >= 0 && todayOffset <= totalWindowDays
      ? (todayOffset / totalWindowDays) * 100
      : null;

  const clientXToOffset = (clientX: number): number => {
    const track = trackRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return Math.round(ratio * totalWindowDays);
  };

  const beginDrag = (
    e: React.PointerEvent<HTMLElement>,
    target: DragTarget,
    overrideRange?: { start: string; end: string }
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);

    const originDayOffset = clientXToOffset(e.clientX);
    dragRef.current = {
      pointerId: e.pointerId,
      target,
      originStartIso: overrideRange ? overrideRange.start : safeStart,
      originEndIso: overrideRange ? overrideRange.end : safeEnd,
      originClientX: e.clientX,
      originDayOffset,
      resolvedTarget: target === 'auto' ? null : target,
    };
    setActiveThumb(target === 'auto' ? 'end' : target);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    let mode = drag.resolvedTarget;
    if (!mode) {
      const dx = e.clientX - drag.originClientX;
      if (Math.abs(dx) < 3) return;
      mode = dx < 0 ? 'start' : 'end';
      drag.resolvedTarget = mode;
      setActiveThumb(mode);
    }

    const currOffset = clientXToOffset(e.clientX);

    if (mode === 'start') {
      const nextStart = addDays(windowStartIso, currOffset);
      if (nextStart <= drag.originEndIso) {
        if (nextStart !== safeStart || drag.originEndIso !== safeEnd) {
          onChange(nextStart, drag.originEndIso);
        }
      } else {
        // Crossing past end flips end forward smoothly
        onChange(drag.originEndIso, nextStart);
      }
    } else if (mode === 'end') {
      const nextEnd = addDays(windowStartIso, currOffset);
      if (nextEnd >= drag.originStartIso) {
        if (drag.originStartIso !== safeStart || nextEnd !== safeEnd) {
          onChange(drag.originStartIso, nextEnd);
        }
      } else {
        // Crossing before start flips start backward smoothly
        onChange(nextEnd, drag.originStartIso);
      }
    } else if (mode === 'range') {
      const deltaDays = currOffset - drag.originDayOffset;
      const originStartOffset = diffDays(windowStartIso, drag.originStartIso);
      const originEndOffset = diffDays(windowStartIso, drag.originEndIso);
      const minDelta = -originStartOffset;
      const maxDelta = totalWindowDays - originEndOffset;
      const clampedDelta = Math.max(minDelta, Math.min(maxDelta, deltaDays));
      const nextStart = addDays(drag.originStartIso, clampedDelta);
      const nextEnd = addDays(drag.originEndIso, clampedDelta);
      if (nextStart !== safeStart || nextEnd !== safeEnd) {
        onChange(nextStart, nextEnd);
      }
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
    setActiveThumb(null);
  };

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const clickedOffset = clientXToOffset(e.clientX);
    const clickedIso = addDays(windowStartIso, clickedOffset);

    if (isRangeCompletelyOutside) {
      // Move the current span right to the tapped date in this month
      const nextEnd = addDays(clickedIso, spanDays - 1);
      onChange(clickedIso, nextEnd);
      beginDrag(e, 'range', { start: clickedIso, end: nextEnd });
      return;
    }

    const distToStart = Math.abs(clickedOffset - startOffset);
    const distToEnd = Math.abs(clickedOffset - endOffset);

    if (clickedOffset >= startOffset && clickedOffset <= endOffset && endOffset > startOffset) {
      // Clicked inside active span -> drag the whole range
      beginDrag(e, 'range');
      return;
    }

    if (distToStart <= distToEnd) {
      const nextStart = clickedIso <= safeEnd ? clickedIso : safeEnd;
      onChange(nextStart, safeEnd);
      beginDrag(e, 'start', { start: nextStart, end: safeEnd });
    } else {
      const nextEnd = clickedIso >= safeStart ? clickedIso : safeStart;
      onChange(safeStart, nextEnd);
      beginDrag(e, 'end', { start: safeStart, end: nextEnd });
    }
  };

  const shiftWindow = (deltaDays: number) => {
    setWindowStartIso((prev) => addDays(prev, deltaDays));
  };

  const jumpToToday = () => {
    setWindowStartIso(addDays(todayIso, -14));
  };

  const ticks = useMemo(() => {
    const positions = [0, 0.25, 0.5, 0.75, 1];
    return positions.map((p) => {
      const offset = Math.round(p * totalWindowDays);
      return {
        pct: p * 100,
        iso: addDays(windowStartIso, offset),
      };
    });
  }, [windowStartIso, totalWindowDays]);

  const openNativePicker = (ref: React.RefObject<HTMLInputElement | null>) => {
    const el = ref.current;
    if (!el) return;
    try {
      if (typeof el.showPicker === 'function') {
        el.showPicker();
      } else {
        el.focus();
        el.click();
      }
    } catch {
      el.focus();
    }
  };

  const isOverlapping = startOffset === endOffset;

  return (
    <div className="rounded-xl bg-[#F4F4F2] dark:bg-[#24272C] border border-[#E0E0DB] dark:border-[#323740] p-3.5 space-y-3 select-none">
      {/* Top Row: Start & End Date Display + Duration */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          {/* Start date readout (clickable fallback for far dates) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => openNativePicker(startInputRef)}
              className="group inline-flex flex-col items-start px-2.5 py-1 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#323740] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] transition-colors"
              title="クリックしてカレンダーから直接選択"
            >
              <span className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] flex items-center gap-1">
                <span>{startLabel}</span>
                <Calendar className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100" />
              </span>
              <span className="font-mono text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] tabular-nums">
                {formatWithWeekday(safeStart)}
              </span>
            </button>
            <input
              ref={startInputRef}
              type="date"
              value={safeStart}
              onChange={(e) => {
                if (!e.target.value) return;
                const nextStart = e.target.value;
                onChange(nextStart, safeEnd < nextStart ? nextStart : safeEnd);
              }}
              tabIndex={-1}
              aria-label={startLabel}
              className="sr-only"
            />
          </div>

          <span className="text-xs text-[#7C818A]">〜</span>

          {/* End date readout (clickable fallback for far dates) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => openNativePicker(endInputRef)}
              className="group inline-flex flex-col items-start px-2.5 py-1 rounded-lg bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#323740] hover:border-[#2D5A7B] dark:hover:border-[#5B96C2] transition-colors"
              title="クリックしてカレンダーから直接選択"
            >
              <span className="text-[10px] text-[#7C818A] dark:text-[#8E95A0] flex items-center gap-1">
                <span>{endLabel}</span>
                <Calendar className="w-2.5 h-2.5 opacity-60 group-hover:opacity-100" />
              </span>
              <span className="font-mono text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] tabular-nums">
                {formatWithWeekday(safeEnd)}
              </span>
            </button>
            <input
              ref={endInputRef}
              type="date"
              value={safeEnd}
              min={safeStart}
              onChange={(e) => {
                if (!e.target.value) return;
                const nextEnd = e.target.value;
                onChange(nextEnd < safeStart ? nextEnd : safeStart, nextEnd);
              }}
              tabIndex={-1}
              aria-label={endLabel}
              className="sr-only"
            />
          </div>
        </div>

        <span className="font-mono text-xs font-semibold text-[#2D5A7B] dark:text-[#70A6CE] tabular-nums">
          {spanDays}日間
        </span>
      </div>

      {/* Dual-Thumb Slider Track */}
      <div className="pt-2 pb-1 px-2.5">
        <div
          ref={trackRef}
          onPointerDown={handleTrackPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          className="relative h-8 flex items-center cursor-pointer touch-none"
        >
          {/* Base rail */}
          <div className="w-full h-2 rounded-full bg-[#DEDED8] dark:bg-[#323740]" />

          {/* Today marker tick */}
          {todayPct !== null && (
            <div
              style={{ left: `${todayPct}%` }}
              title={`今日 (${formatCompactDate(todayIso)})`}
              className="pointer-events-none absolute top-1 bottom-1 w-0.5 -translate-x-1/2 bg-[#2D5A7B]/45 dark:bg-[#5B96C2]/55 rounded-full"
            />
          )}

          {/* Active selected range bar (draggable to shift entire range) */}
          {!isRangeCompletelyOutside && (
            <div
              onPointerDown={(e) => beginDrag(e, 'range')}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{
                left: `${startPct}%`,
                width: `${Math.max(0, endPct - startPct)}%`,
              }}
              className={`absolute h-2.5 rounded-full bg-[#2D5A7B] dark:bg-[#5B96C2] transition-shadow ${
                activeThumb === 'range'
                  ? 'cursor-grabbing ring-2 ring-[#2D5A7B]/30 dark:ring-[#5B96C2]/35'
                  : 'cursor-grab'
              }`}
            />
          )}

          {/* Start Thumb */}
          {rawStartOffset >= 0 && rawStartOffset <= totalWindowDays && (
            <button
              type="button"
              aria-label={`${startLabel}: ${safeStart}`}
              onPointerDown={(e) => beginDrag(e, isOverlapping ? 'auto' : 'start')}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  onChange(addDays(safeStart, -1), safeEnd);
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  const next = addDays(safeStart, 1);
                  onChange(next <= safeEnd ? next : safeEnd, safeEnd);
                }
              }}
              style={{ left: `${startPct}%` }}
              className={`absolute -translate-x-1/2 w-6 h-6 rounded-full bg-white dark:bg-[#181A1E] border-2 border-[#2D5A7B] dark:border-[#5B96C2] shadow-sm flex items-center justify-center touch-none cursor-ew-resize transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D5A7B] ${
                activeThumb === 'start' ? 'scale-115 z-30 ring-4 ring-[#2D5A7B]/20' : 'z-20'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#2D5A7B] dark:bg-[#5B96C2]" />
            </button>
          )}

          {/* End Thumb */}
          {!isOverlapping && rawEndOffset >= 0 && rawEndOffset <= totalWindowDays && (
            <button
              type="button"
              aria-label={`${endLabel}: ${safeEnd}`}
              onPointerDown={(e) => beginDrag(e, 'end')}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const next = addDays(safeEnd, -1);
                  onChange(safeStart, next >= safeStart ? next : safeStart);
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  onChange(safeStart, addDays(safeEnd, 1));
                }
              }}
              style={{ left: `${endPct}%` }}
              className={`absolute -translate-x-1/2 w-6 h-6 rounded-full bg-white dark:bg-[#181A1E] border-2 border-[#2D5A7B] dark:border-[#5B96C2] shadow-sm flex items-center justify-center touch-none cursor-ew-resize transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2D5A7B] ${
                activeThumb === 'end' ? 'scale-115 z-30 ring-4 ring-[#2D5A7B]/20' : 'z-20'
              }`}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#2D5A7B] dark:bg-[#5B96C2]" />
            </button>
          )}
        </div>

        {/* Scale date labels */}
        <div className="relative h-4 mt-0.5 text-[10px] font-mono text-[#7C818A] dark:text-[#8E95A0] tabular-nums">
          {ticks.map((tick, i) => (
            <span
              key={tick.iso}
              style={{ left: `${tick.pct}%` }}
              className={`absolute top-0 ${
                i === 0
                  ? 'translate-x-0'
                  : i === ticks.length - 1
                    ? '-translate-x-full'
                    : '-translate-x-1/2'
              }`}
            >
              {formatCompactDate(tick.iso)}
            </span>
          ))}
        </div>
      </div>

      {/* Window range shift controls */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#E6E6E1] dark:border-[#2E333B] text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
        <button
          type="button"
          onClick={() => shiftWindow(-SHIFT_STEP_DAYS)}
          className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] transition-colors"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>前の月</span>
        </button>

        <div className="flex items-center gap-2 font-mono text-[10px] text-[#7C818A] tabular-nums">
          <span>
            {formatCompactDate(windowStartIso)}〜{formatCompactDate(windowEndIso)}
          </span>
          <button
            type="button"
            onClick={jumpToToday}
            className="font-sans text-[11px] text-[#2D5A7B] dark:text-[#70A6CE] hover:underline"
          >
            今日付近
          </button>
        </div>

        <button
          type="button"
          onClick={() => shiftWindow(SHIFT_STEP_DAYS)}
          className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] transition-colors"
        >
          <span>次の月</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

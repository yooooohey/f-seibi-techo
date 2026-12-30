import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpDown,
  BarChartHorizontal,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Edit3,
  Link2,
  MapPin,
  MoreHorizontal,
  SlidersHorizontal,
  User,
  Wrench,
  X,
} from 'lucide-react';
import {
  AdhocMaintenance,
  AdhocMaintenanceProcess,
  AdhocProcessStatus,
  FacilityItem,
  FixtureItem,
  getAssetCallName,
  getInspectionLabel,
  getStaffFullName,
  InspectionLog,
  InspectionLogDetail,
  MaintenanceAsset,
  OtherEquipmentItem,
  StaffMember,
} from '../types';
import {
  buildGanttLinkPath,
  computeLinkedDragPreview,
  getActivePredecessorIds,
  parseLinkedProcessIds,
  wouldCreateProcessLinkCycle,
} from '../utils/processLinks';
import { resolveMultiStaffLabel } from '../utils/staffList';
import { formatShortDate, getTodayIso } from '../utils/statusStyles';
import {
  buildAllTargets,
  buildTargetLookup,
  findTargetByIdOrName,
  getTargetListLabel,
  SelectableTarget,
} from '../utils/targets';
import { MaintenanceGanttSection } from './MaintenanceGanttSection';
import { StaffChips } from './StaffChips';
import { TargetAvatar } from './TargetAvatar';

const CALENDAR_PROC_ROW_HEIGHT = 44;
const CALENDAR_LEFT_COL_STORAGE_KEY = 'seibi_calendar_left_col_width_v1';
const LEFT_COL_MIN_PX = 104;
const LEFT_COL_MAX_PX = 420;

function getDefaultLeftColWidth(): number {
  if (typeof window !== 'undefined' && window.innerWidth < 640) return 128;
  return 172;
}

function clampLeftColWidth(width: number): number {
  return Math.max(LEFT_COL_MIN_PX, Math.min(LEFT_COL_MAX_PX, Math.round(width)));
}

export type CalendarCategory = '施設' | '什器' | '車両' | '船舶' | '他';
export type CalendarEventKind = 'adhoc' | 'inspection' | 'due';
export type CalendarEventSourceType =
  | 'adhoc'
  | 'inspectionLog'
  | 'inspectionLogDetail'
  | 'assetDue'
  | 'facilityCheck'
  | 'fixtureCheck'
  | 'otherNextCheck'
  | 'otherLastCheck';

export interface CalendarRescheduleRequest {
  sourceType: CalendarEventSourceType;
  recordId: string;
  title: string;
  deltaDays: number;
  targetDate: string; // YYYY-MM-DD
  newStartDate?: string; // YYYY-MM-DD
  newEndDate?: string; // YYYY-MM-DD
  mode?: 'move' | 'resize-start' | 'resize-end';
}

type GanttSortMode =
  | 'startDate_asc'
  | 'startDate_desc'
  | 'kind'
  | 'category'
  | 'assignee'
  | 'status'
  | 'title'
  | 'manual';

const GANTT_SORT_STORAGE_KEY = 'f_maintenance_gantt_sort_mode';
const GANTT_MANUAL_ORDER_STORAGE_KEY = 'f_maintenance_gantt_manual_order';

const GANTT_SORT_OPTIONS: Array<{ value: GanttSortMode; label: string }> = [
  { value: 'startDate_asc', label: '開始日順（早い順）' },
  { value: 'startDate_desc', label: '開始日順（遅い順）' },
  { value: 'kind', label: '種類順（整備・期限・点検）' },
  { value: 'category', label: 'カテゴリ順' },
  { value: 'assignee', label: '担当順' },
  { value: 'status', label: 'ステータス順' },
  { value: 'title', label: '対象名順' },
  { value: 'manual', label: '手動並び替え' },
];

const CATEGORY_ORDER: Record<CalendarCategory, number> = {
  施設: 0,
  什器: 1,
  車両: 2,
  船舶: 3,
  他: 4,
};

interface GanttBarDragState {
  kind: 'event' | 'process';
  id: string;
  mode: 'move' | 'resize-start' | 'resize-end';
  originStartDate: string;
  originEndDate: string;
  previewStartDate: string;
  previewEndDate: string;
  deltaDays: number;
  hasMoved: boolean;
  event?: CalendarEventItem;
  process?: AdhocMaintenanceProcess;
}

interface CalendarEventItem {
  id: string;
  sourceType: CalendarEventSourceType;
  recordId: string;
  kind: CalendarEventKind;
  kindLabel: string;
  category: CalendarCategory;
  target?: SelectableTarget;
  title: string; // 整備・点検の対象名（船舶・車両は呼称）
  subtitle?: string; // 作業箇所・点検内容・期限種別などの補足
  status?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  assigneeStaffId?: string;
  assigneeNames?: string;
  reviewerStaffId?: string;
  reviewerNames?: string;
  plannedWorkDays?: number;
  onClick: () => void;
}

interface CalendarHomeViewProps {
  adhocMaintenances: AdhocMaintenance[];
  adhocMaintenanceProcesses?: AdhocMaintenanceProcess[];
  inspectionLogs: InspectionLog[];
  inspectionLogDetails: InspectionLogDetail[];
  assets: MaintenanceAsset[];
  facilities: FacilityItem[];
  fixtures: FixtureItem[];
  otherItems: OtherEquipmentItem[];
  staff: StaffMember[];
  canViewHidden?: boolean;
  onSelectAdhoc: (item: AdhocMaintenance) => void;
  onSelectInspectionLog: (log: InspectionLog) => void;
  onSelectAsset: (asset: MaintenanceAsset) => void;
  onSelectFacility: (facility: FacilityItem) => void;
  onSelectFixture: (fixture: FixtureItem) => void;
  onSelectOtherItem: (item: OtherEquipmentItem) => void;
  onEditAdhoc?: (item: AdhocMaintenance) => void;
  onEditInspectionLog?: (log: InspectionLog) => void;
  onEditAsset?: (asset: MaintenanceAsset) => void;
  onSaveAdhocProcess?: (process: AdhocMaintenanceProcess, isNew: boolean) => void;
  onDeleteAdhocProcess?: (processId: string) => void;
  onRescheduleEvent?: (req: CalendarRescheduleRequest) => void;
  onNewMaintenance: () => void;
  onOpenSection: (
    section: 'facilities' | 'fixtures' | 'vehicles' | 'vessels' | 'other',
    subTab?: string
  ) => void;
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'] as const;

const KIND_STYLE: Record<
  CalendarEventKind,
  {
    barBg: string;
    barText: string;
    ganttBarBg: string;
    ganttBarText: string;
    dot: string;
    labelClass: string;
  }
> = {
  adhoc: {
    barBg: 'bg-[#2D5A7B]/12 dark:bg-[#5B96C2]/20',
    barText: 'text-[#1F425C] dark:text-[#9CC7E8]',
    ganttBarBg: 'bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE]',
    ganttBarText: 'text-white dark:text-[#141517]',
    dot: 'bg-[#2D5A7B] dark:bg-[#5B96C2]',
    labelClass: 'text-[#2D5A7B] dark:text-[#70A6CE]',
  },
  inspection: {
    barBg: 'bg-[#2B6B4B]/14 dark:bg-[#5FB085]/20',
    barText: 'text-[#1F5238] dark:text-[#89D0AA]',
    ganttBarBg: 'bg-[#2B6B4B] hover:bg-[#22563C] dark:bg-[#49A574] dark:hover:bg-[#5CB886]',
    ganttBarText: 'text-white dark:text-[#141517]',
    dot: 'bg-[#2B6B4B] dark:bg-[#5FB085]',
    labelClass: 'text-[#2B6B4B] dark:text-[#5FB085]',
  },
  due: {
    barBg: 'bg-[#C43E3E]/14 dark:bg-[#E06C6C]/20',
    barText: 'text-[#992B2B] dark:text-[#F29C9C]',
    ganttBarBg: 'bg-[#C43E3E] hover:bg-[#A63030] dark:bg-[#D96B6B] dark:hover:bg-[#E48282]',
    ganttBarText: 'text-white dark:text-[#141517]',
    dot: 'bg-[#C43E3E] dark:bg-[#E06C6C]',
    labelClass: 'text-[#C43E3E] dark:text-[#E06C6C]',
  },
};

function normalizeProcessStatus(raw?: string): AdhocProcessStatus {
  if (raw === '進行中' || raw === '完了' || raw === '保留') return raw;
  return '未着手';
}

function getProcessBarStyle(rawStatus?: string): { barBg: string; barText: string; textClass: string } {
  const status = normalizeProcessStatus(rawStatus);
  switch (status) {
    case '進行中':
      return {
        barBg: 'bg-[#3C7299] hover:bg-[#2D5A7B] dark:bg-[#6CA3CC] dark:hover:bg-[#82B4D9]',
        barText: 'text-white dark:text-[#141517]',
        textClass: 'text-[#2D5A7B] dark:text-[#70A6CE]',
      };
    case '完了':
      return {
        barBg: 'bg-[#2B7A50] hover:bg-[#226240] dark:bg-[#49A574] dark:hover:bg-[#5CB886]',
        barText: 'text-white dark:text-[#141517]',
        textClass: 'text-[#2B7A50] dark:text-[#57B583]',
      };
    case '保留':
      return {
        barBg: 'bg-[#B7791F] hover:bg-[#976316] dark:bg-[#D69E2E] dark:hover:bg-[#E0AF4B]',
        barText: 'text-white dark:text-[#141517]',
        textClass: 'text-[#9C6515] dark:text-[#E2B44F]',
      };
    case '未着手':
    default:
      return {
        barBg: 'bg-[#7A8490] hover:bg-[#646E7A] dark:bg-[#6A7480] dark:hover:bg-[#7D8896]',
        barText: 'text-white dark:text-[#F4F5F6]',
        textClass: 'text-[#5A5E66] dark:text-[#A6ACB5]',
      };
  }
}

function isIsoDate(val?: string): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val.trim()));
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  return toIsoDate(dt.getFullYear(), dt.getMonth(), dt.getDate());
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const utcFrom = Date.UTC(fy, fm - 1, fd);
  const utcTo = Date.UTC(ty, tm - 1, td);
  return Math.round((utcTo - utcFrom) / 86400000);
}

function formatJapaneseDayHeading(iso: string): string {
  if (!isIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number);
  const wd = WEEKDAYS[new Date(y, m - 1, d).getDay()];
  return `${y}年${m}月${d}日 (${wd})`;
}

export const CalendarHomeView: React.FC<CalendarHomeViewProps> = ({
  adhocMaintenances,
  adhocMaintenanceProcesses = [],
  inspectionLogs,
  inspectionLogDetails,
  assets,
  facilities,
  fixtures,
  otherItems,
  staff,
  canViewHidden = false,
  onSelectAdhoc,
  onSelectInspectionLog,
  onSelectAsset,
  onSelectFacility,
  onSelectFixture,
  onSelectOtherItem,
  onEditAdhoc,
  onEditInspectionLog,
  onEditAsset,
  onSaveAdhocProcess,
  onDeleteAdhocProcess,
  onRescheduleEvent,
  onNewMaintenance,
  onOpenSection,
}) => {
  const todayIso = getTodayIso();
  const [todayY, todayM] = todayIso.split('-').map(Number);

  const [viewYear, setViewYear] = useState(todayY);
  const [viewMonth, setViewMonth] = useState(todayM - 1); // 0-indexed
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [kindFilter, setKindFilter] = useState<'ALL' | 'maintenance' | 'inspection'>('ALL');
  const [staffFilter, setStaffFilter] = useState<string>('ALL');
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [centerTodayNonce, setCenterTodayNonce] = useState(0);
  const ganttScrollRef = useRef<HTMLDivElement | null>(null);
  const ganttStickyHeaderRef = useRef<HTMLDivElement | null>(null);
  const ganttTodayHeaderRef = useRef<HTMLButtonElement | null>(null);
  const hasAutoCenteredTodayRef = useRef(false);

  // Sort & manual order (persisted in localStorage)
  const [ganttSortMode, setGanttSortMode] = useState<GanttSortMode>(() => {
    try {
      const saved = window.localStorage.getItem(GANTT_SORT_STORAGE_KEY);
      if (GANTT_SORT_OPTIONS.some((opt) => opt.value === saved)) {
        return saved as GanttSortMode;
      }
    } catch {
      // ignore storage errors
    }
    return 'startDate_asc';
  });
  const [manualOrderIds, setManualOrderIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(GANTT_MANUAL_ORDER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((x): x is string => typeof x === 'string');
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(GANTT_SORT_STORAGE_KEY, ganttSortMode);
    } catch {
      // ignore
    }
  }, [ganttSortMode]);

  useEffect(() => {
    try {
      window.localStorage.setItem(GANTT_MANUAL_ORDER_STORAGE_KEY, JSON.stringify(manualOrderIds));
    } catch {
      // ignore
    }
  }, [manualOrderIds]);

  // Detail modals
  const [dayModalDate, setDayModalDate] = useState<string | null>(null);
  const [dayModalTab, setDayModalTab] = useState<'day' | 'upcoming'>('day');
  const [activeEventModal, setActiveEventModal] = useState<CalendarEventItem | null>(null);
  const [isProcessEditorOpen, setIsProcessEditorOpen] = useState(false);

  // Gantt process sub-row collapse state (default expanded)
  const [collapsedAdhocIds, setCollapsedAdhocIds] = useState<Record<string, boolean>>({});

  // Bar horizontal drag / resize state
  const [barDrag, setBarDrag] = useState<GanttBarDragState | null>(null);
  const barDragRef = useRef<GanttBarDragState | null>(null);
  const suppressBarClickUntilRef = useRef<number>(0);

  // Row vertical drag-and-drop reorder state (parent events + child processes)
  const [draggingRowId, setDraggingRowId] = useState<string | null>(null);
  const [dragOverRow, setDragOverRow] = useState<{
    id: string;
    position: 'above' | 'below';
  } | null>(null);
  const [draggingProcRow, setDraggingProcRow] = useState<{
    adhocId: string;
    procId: string;
  } | null>(null);
  const [dragOverProcRow, setDragOverProcRow] = useState<{
    adhocId: string;
    procId: string;
    position: 'above' | 'below';
  } | null>(null);

  // Child process quick-link mode & SVG timeline width measurement
  const [linkingProcSource, setLinkingProcSource] = useState<{
    adhocId: string;
    procId: string;
  } | null>(null);
  const [hoveredProcId, setHoveredProcId] = useState<string | null>(null);
  const ganttTimelineHeaderRef = useRef<HTMLDivElement | null>(null);
  const [ganttTrackWidthPx, setGanttTrackWidthPx] = useState<number>(1120);

  // Resizable sticky left column ("対象・担当 / 工程")
  const [leftColWidthPx, setLeftColWidthPx] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem(CALENDAR_LEFT_COL_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= LEFT_COL_MIN_PX && saved <= LEFT_COL_MAX_PX) {
        return Math.round(saved);
      }
    } catch {
      // ignore storage errors
    }
    return getDefaultLeftColWidth();
  });
  const [isResizingLeftCol, setIsResizingLeftCol] = useState(false);

  const startLeftColResize = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startWidth = leftColWidthPx;
      let latestWidth = startWidth;

      setIsResizingLeftCol(true);
      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';

      const handleMove = (moveEvent: PointerEvent) => {
        const nextWidth = clampLeftColWidth(startWidth + (moveEvent.clientX - startX));
        latestWidth = nextWidth;
        setLeftColWidthPx(nextWidth);
      };

      const finish = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        setIsResizingLeftCol(false);
        try {
          window.localStorage.setItem(CALENDAR_LEFT_COL_STORAGE_KEY, String(latestWidth));
        } catch {
          // ignore
        }
      };

      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    },
    [leftColWidthPx]
  );

  const resetLeftColWidth = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const def = getDefaultLeftColWidth();
    setLeftColWidthPx(def);
    try {
      window.localStorage.setItem(CALENDAR_LEFT_COL_STORAGE_KEY, String(def));
    } catch {
      // ignore
    }
  }, []);

  // Escape key closes top-most calendar detail modal or exits process link mode
  useEffect(() => {
    if (!activeEventModal && !dayModalDate && !linkingProcSource) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isProcessEditorOpen) return;
      if (activeEventModal) {
        setActiveEventModal(null);
        return;
      }
      if (dayModalDate) {
        setDayModalDate(null);
        return;
      }
      if (linkingProcSource) {
        setLinkingProcSource(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeEventModal, dayModalDate, isProcessEditorOpen, linkingProcSource]);

  const allTargets = useMemo(
    () =>
      buildAllTargets({
        assets,
        facilities,
        fixtures,
        otherItems,
      }),
    [assets, facilities, fixtures, otherItems]
  );

  const targetLookup = useMemo(() => buildTargetLookup(allTargets), [allTargets]);

  const adhocById = useMemo(() => {
    const map = new Map<string, AdhocMaintenance>();
    adhocMaintenances.forEach((a) => map.set(a.id, a));
    return map;
  }, [adhocMaintenances]);

  const inspectionLogById = useMemo(() => {
    const map = new Map<string, InspectionLog>();
    inspectionLogs.forEach((l) => map.set(l.id, l));
    return map;
  }, [inspectionLogs]);

  const inspectionLogDetailById = useMemo(() => {
    const map = new Map<string, InspectionLogDetail>();
    inspectionLogDetails.forEach((d) => map.set(d.id, d));
    return map;
  }, [inspectionLogDetails]);

  const assetById = useMemo(() => {
    const map = new Map<string, MaintenanceAsset>();
    assets.forEach((a) => map.set(a.id, a));
    return map;
  }, [assets]);

  const facilityById = useMemo(() => {
    const map = new Map<string, FacilityItem>();
    facilities.forEach((f) => map.set(f.id, f));
    return map;
  }, [facilities]);

  const fixtureById = useMemo(() => {
    const map = new Map<string, FixtureItem>();
    fixtures.forEach((fx) => map.set(fx.id, fx));
    return map;
  }, [fixtures]);

  const otherById = useMemo(() => {
    const map = new Map<string, OtherEquipmentItem>();
    otherItems.forEach((o) => map.set(o.id, o));
    return map;
  }, [otherItems]);

  // Index child maintenance processes by parent adhocMaintenanceId
  const processesByAdhocId = useMemo(() => {
    const map = new Map<string, AdhocMaintenanceProcess[]>();
    adhocMaintenanceProcesses
      .filter((p) => canViewHidden || !p.hidden)
      .forEach((p) => {
        const key = (p.adhocMaintenanceId || '').trim();
        if (!key) return;
        const arr = map.get(key) || [];
        arr.push(p);
        map.set(key, arr);
      });
    map.forEach((arr, key) => {
      arr.sort((a, b) => {
        const oa = Number.isFinite(a.displayOrder) ? a.displayOrder : 9999;
        const ob = Number.isFinite(b.displayOrder) ? b.displayOrder : 9999;
        if (oa !== ob) return oa - ob;
        return (a.startDate || '').localeCompare(b.startDate || '');
      });
      map.set(key, arr);
    });
    return map;
  }, [adhocMaintenanceProcesses, canViewHidden]);

  const resolveCategoryByTarget = (
    assetId?: string,
    assetName?: string,
    explicitCategory?: string
  ): {
    category: CalendarCategory;
    target?: SelectableTarget;
    targetName?: string;
    targetHidden: boolean;
  } => {
    const matched = findTargetByIdOrName(allTargets, targetLookup, assetId, assetName);
    if (matched) {
      return {
        category: matched.category,
        target: matched,
        targetName: getTargetListLabel(matched),
        targetHidden: Boolean(matched.hidden),
      };
    }
    if (
      explicitCategory === '施設' ||
      explicitCategory === '什器' ||
      explicitCategory === '車両' ||
      explicitCategory === '船舶' ||
      explicitCategory === '他'
    ) {
      return { category: explicitCategory, targetName: assetName, targetHidden: false };
    }
    return { category: '他', targetName: assetName, targetHidden: false };
  };

  const activeStaffOptions = useMemo(
    () =>
      staff
        .filter((s) => !s.hidden && s.employmentStatus !== '退職')
        .map((s) => ({ id: s.id, name: getStaffFullName(s) }))
        .filter((s) => Boolean(s.name)),
    [staff]
  );

  // Build unified calendar events across all maintenance & inspection tables
  const allEvents = useMemo<CalendarEventItem[]>(() => {
    const list: CalendarEventItem[] = [];

    // 1. 整備（開始・終了予定日を優先、工程の日程範囲も考慮、未入力なら発見日／完了日）
    adhocMaintenances
      .filter((a) => !a.hidden)
      .forEach((item) => {
        const childProcs = (processesByAdhocId.get(item.id) || []).filter((p) => !p.hidden);
        const procDates: string[] = [];
        childProcs.forEach((p) => {
          if (isIsoDate(p.startDate)) procDates.push(p.startDate);
          if (isIsoDate(p.endDate)) procDates.push(p.endDate);
        });
        procDates.sort();

        const hasExplicitParentStart = isIsoDate(item.maintenanceStartDate);
        const baseStart = hasExplicitParentStart
          ? item.maintenanceStartDate!
          : procDates[0] ||
            (isIsoDate(item.foundDate)
              ? item.foundDate
              : isIsoDate(item.completedDate)
                ? item.completedDate
                : '');
        if (!baseStart) return;

        const baseEnd = isIsoDate(item.maintenanceEndDate)
          ? item.maintenanceEndDate >= baseStart
            ? item.maintenanceEndDate
            : baseStart
          : !hasExplicitParentStart &&
              procDates.length > 0 &&
              procDates[procDates.length - 1] >= baseStart
            ? procDates[procDates.length - 1]
            : baseStart;

        const start = baseStart;
        const end = baseEnd;

        const { category, target, targetName, targetHidden } = resolveCategoryByTarget(
          item.assetId,
          item.assetName
        );
        if (targetHidden) return;
        const primaryTitle = targetName || item.location || item.condition || '対象未指定';
        const detailSummary = [item.location, item.condition].filter(Boolean).join(' / ');
        list.push({
          id: `adhoc-${item.id}`,
          sourceType: 'adhoc',
          recordId: item.id,
          kind: 'adhoc',
          kindLabel: '整備',
          category,
          target,
          title: primaryTitle,
          subtitle: detailSummary && detailSummary !== primaryTitle ? detailSummary : undefined,
          status: item.status || undefined,
          startDate: start,
          endDate: end,
          assigneeStaffId: item.assigneeStaffId,
          assigneeNames: item.assignee,
          reviewerStaffId: item.reviewerStaffId,
          reviewerNames: item.reviewer,
          plannedWorkDays: item.plannedWorkDays,
          onClick: () => onSelectAdhoc(item),
        });
      });

    // 2. 点検記録
    const logMap = new Map<string, InspectionLog>();
    inspectionLogs
      .filter((l) => !l.hidden)
      .forEach((log) => {
        const { category, target, targetName, targetHidden } = resolveCategoryByTarget(
          log.assetId,
          log.assetName
        );
        if (targetHidden) return;
        logMap.set(log.id, log);
        if (!isIsoDate(log.date)) return;
        list.push({
          id: `ilog-${log.id}`,
          sourceType: 'inspectionLog',
          recordId: log.id,
          kind: 'inspection',
          kindLabel: log.setType || '点検',
          category,
          target,
          title: targetName || '対象未指定',
          subtitle: log.remarks?.trim() || undefined,
          startDate: log.date,
          endDate: log.date,
          assigneeStaffId: log.staffId,
          assigneeNames: log.assignee,
          onClick: () => onSelectInspectionLog(log),
        });
      });

    // 3. 点検詳細からの「整備予定日」
    inspectionLogDetails
      .filter((d) => !d.hidden && isIsoDate(d.plannedMaintenanceDate))
      .forEach((det) => {
        const parentLog = logMap.get(det.inspectionLogId);
        if (!parentLog) return;
        const { category, target, targetName, targetHidden } = resolveCategoryByTarget(
          parentLog.assetId,
          parentLog.assetName
        );
        if (targetHidden) return;
        const dt = det.plannedMaintenanceDate!;
        list.push({
          id: `idet-${det.id}`,
          sourceType: 'inspectionLogDetail',
          recordId: det.id,
          kind: 'adhoc',
          kindLabel: '点検後整備予定',
          category,
          target,
          title: targetName || '対象未指定',
          subtitle: det.title || '整備予定',
          status: det.result || undefined,
          startDate: dt,
          endDate: dt,
          assigneeStaffId: parentLog.staffId,
          assigneeNames: parentLog.assignee,
          onClick: () => onSelectInspectionLog(parentLog),
        });
      });

    // 4. 船舶・車両の船検／車検期限
    assets
      .filter((a) => !a.hidden && isIsoDate(a.nextInspectionDate))
      .forEach((asset) => {
        const dt = asset.nextInspectionDate!;
        list.push({
          id: `asset-insp-${asset.id}`,
          sourceType: 'assetDue',
          recordId: asset.id,
          kind: 'due',
          kindLabel: getInspectionLabel(asset.category),
          category: asset.category,
          target: targetLookup(asset.id),
          title: getAssetCallName(asset),
          subtitle: `${getInspectionLabel(asset.category)}期限`,
          startDate: dt,
          endDate: dt,
          onClick: () => onSelectAsset(asset),
        });
      });

    // 5. 施設の次回点検予定日
    facilities
      .filter((f) => !f.hidden && isIsoDate(f.nextCheckDate))
      .forEach((fac) => {
        const dt = fac.nextCheckDate!;
        list.push({
          id: `fac-chk-${fac.id}`,
          sourceType: 'facilityCheck',
          recordId: fac.id,
          kind: 'inspection',
          kindLabel: '施設点検予定',
          category: '施設',
          target: targetLookup(fac.id),
          title: fac.name,
          subtitle: [fac.location || fac.category, '点検予定'].filter(Boolean).join(' · '),
          status: fac.status,
          startDate: dt,
          endDate: dt,
          assigneeNames: fac.manager,
          onClick: () => onSelectFacility(fac),
        });
      });

    // 6. 什器の最終点検・手入れ日
    fixtures
      .filter((fx) => !fx.hidden && isIsoDate(fx.lastCheckedDate))
      .forEach((fx) => {
        const dt = fx.lastCheckedDate!;
        list.push({
          id: `fix-chk-${fx.id}`,
          sourceType: 'fixtureCheck',
          recordId: fx.id,
          kind: 'inspection',
          kindLabel: '什器点検',
          category: '什器',
          target: targetLookup(fx.id),
          title: fx.name,
          subtitle: [fx.location || fx.category, '点検・手入れ'].filter(Boolean).join(' · '),
          status: fx.condition,
          startDate: dt,
          endDate: dt,
          onClick: () => onSelectFixture(fx),
        });
      });

    // 7. 他（項目外設備）の次回点検予定日・最終点検日
    otherItems
      .filter((o) => !o.hidden)
      .forEach((o) => {
        if (isIsoDate(o.nextCheckDate)) {
          const dt = o.nextCheckDate;
          list.push({
            id: `oth-next-${o.id}`,
            sourceType: 'otherNextCheck',
            recordId: o.id,
            kind: 'inspection',
            kindLabel: '他設備点検予定',
            category: '他',
            target: targetLookup(o.id),
            title: o.name,
            subtitle: [o.location || o.category, '点検予定'].filter(Boolean).join(' · '),
            status: o.status,
            startDate: dt,
            endDate: dt,
            assigneeNames: o.manager,
            onClick: () => onSelectOtherItem(o),
          });
        } else if (isIsoDate(o.lastCheckedDate)) {
          const dt = o.lastCheckedDate;
          list.push({
            id: `oth-last-${o.id}`,
            sourceType: 'otherLastCheck',
            recordId: o.id,
            kind: 'inspection',
            kindLabel: '他設備点検',
            category: '他',
            target: targetLookup(o.id),
            title: o.name,
            subtitle: [o.location || o.category, '点検'].filter(Boolean).join(' · '),
            status: o.status,
            startDate: dt,
            endDate: dt,
            assigneeNames: o.manager,
            onClick: () => onSelectOtherItem(o),
          });
        }
      });

    const seenIds = new Map<string, number>();
    return list.map((ev) => {
      const count = seenIds.get(ev.id) || 0;
      seenIds.set(ev.id, count + 1);
      return count === 0 ? ev : { ...ev, id: `${ev.id}__${count + 1}` };
    });
  }, [
    adhocMaintenances,
    processesByAdhocId,
    inspectionLogs,
    inspectionLogDetails,
    assets,
    facilities,
    fixtures,
    otherItems,
    allTargets,
    targetLookup,
    onSelectAdhoc,
    onSelectInspectionLog,
    onSelectAsset,
    onSelectFacility,
    onSelectFixture,
    onSelectOtherItem,
  ]);

  const filteredEvents = useMemo(() => {
    const selectedStaffObj =
      staffFilter !== 'ALL' ? activeStaffOptions.find((s) => s.id === staffFilter) : null;

    return allEvents.filter((ev) => {
      if (kindFilter === 'maintenance' && ev.kind !== 'adhoc') {
        return false;
      }
      if (kindFilter === 'inspection' && ev.kind !== 'inspection' && ev.kind !== 'due') {
        return false;
      }
      if (selectedStaffObj) {
        const resolved = resolveMultiStaffLabel(staff, ev.assigneeStaffId, ev.assigneeNames);
        const revResolved = resolveMultiStaffLabel(staff, ev.reviewerStaffId, ev.reviewerNames);
        const combined = `${resolved} ${ev.assigneeNames || ''} ${ev.assigneeStaffId || ''} ${revResolved} ${ev.reviewerNames || ''} ${ev.reviewerStaffId || ''}`;
        if (!combined.includes(selectedStaffObj.name) && !combined.includes(selectedStaffObj.id)) {
          return false;
        }
      }
      return true;
    });
  }, [allEvents, kindFilter, staffFilter, activeStaffOptions, staff]);

  // Keep activeEventModal synced if underlying data updates (e.g., process added/edited)
  const resolvedActiveEvent = useMemo(() => {
    if (!activeEventModal) return null;
    return filteredEvents.find((e) => e.id === activeEventModal.id) || activeEventModal;
  }, [activeEventModal, filteredEvents]);

  // Monthly Gantt days (1..daysInMonth)
  const monthGanttDays = useMemo(() => {
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    return Array.from({ length: daysInMonth }, (_, i) => {
      const dayNum = i + 1;
      const dt = new Date(viewYear, viewMonth, dayNum);
      return {
        iso: toIsoDate(viewYear, viewMonth, dayNum),
        dayNum,
        weekday: dt.getDay(),
      };
    });
  }, [viewYear, viewMonth]);

  const monthStartIso = monthGanttDays[0]?.iso || toIsoDate(viewYear, viewMonth, 1);
  const monthEndIso =
    monthGanttDays[monthGanttDays.length - 1]?.iso || toIsoDate(viewYear, viewMonth + 1, 0);

  const todayMonthIndex = useMemo(() => {
    const idx = monthGanttDays.findIndex((d) => d.iso === todayIso);
    return idx >= 0 ? idx : null;
  }, [monthGanttDays, todayIso]);

  const manualOrderIndex = useMemo(() => {
    const map = new Map<string, number>();
    manualOrderIds.forEach((id, idx) => map.set(id, idx));
    return map;
  }, [manualOrderIds]);

  // Events overlapping current month (sorted by selected ganttSortMode)
  const monthEvents = useMemo(() => {
    const kindOrder: Record<CalendarEventKind, number> = { adhoc: 0, due: 1, inspection: 2 };
    const getAssigneeSortKey = (ev: CalendarEventItem) => {
      const label = resolveMultiStaffLabel(staff, ev.assigneeStaffId, ev.assigneeNames).trim();
      return label || '\uffff';
    };
    const getStatusSortKey = (ev: CalendarEventItem) => (ev.status || '').trim() || '\uffff';

    const fallbackCompare = (a: CalendarEventItem, b: CalendarEventItem) => {
      const sCmp = a.startDate.localeCompare(b.startDate);
      if (sCmp !== 0) return sCmp;
      const kCmp = kindOrder[a.kind] - kindOrder[b.kind];
      if (kCmp !== 0) return kCmp;
      return a.title.localeCompare(b.title, 'ja');
    };

    return filteredEvents
      .filter((ev) => ev.endDate >= monthStartIso && ev.startDate <= monthEndIso)
      .sort((a, b) => {
        switch (ganttSortMode) {
          case 'startDate_desc': {
            const sCmp = b.startDate.localeCompare(a.startDate);
            if (sCmp !== 0) return sCmp;
            return fallbackCompare(a, b);
          }
          case 'kind': {
            const kCmp = kindOrder[a.kind] - kindOrder[b.kind];
            if (kCmp !== 0) return kCmp;
            const klCmp = a.kindLabel.localeCompare(b.kindLabel, 'ja');
            if (klCmp !== 0) return klCmp;
            return fallbackCompare(a, b);
          }
          case 'category': {
            const cCmp = CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category];
            if (cCmp !== 0) return cCmp;
            return fallbackCompare(a, b);
          }
          case 'assignee': {
            const aCmp = getAssigneeSortKey(a).localeCompare(getAssigneeSortKey(b), 'ja');
            if (aCmp !== 0) return aCmp;
            return fallbackCompare(a, b);
          }
          case 'status': {
            const stCmp = getStatusSortKey(a).localeCompare(getStatusSortKey(b), 'ja');
            if (stCmp !== 0) return stCmp;
            return fallbackCompare(a, b);
          }
          case 'title': {
            const tCmp = a.title.localeCompare(b.title, 'ja');
            if (tCmp !== 0) return tCmp;
            return fallbackCompare(a, b);
          }
          case 'manual': {
            const ia = manualOrderIndex.has(a.id)
              ? manualOrderIndex.get(a.id)!
              : Number.MAX_SAFE_INTEGER;
            const ib = manualOrderIndex.has(b.id)
              ? manualOrderIndex.get(b.id)!
              : Number.MAX_SAFE_INTEGER;
            if (ia !== ib) return ia - ib;
            return fallbackCompare(a, b);
          }
          case 'startDate_asc':
          default:
            return fallbackCompare(a, b);
        }
      });
  }, [filteredEvents, monthStartIso, monthEndIso, ganttSortMode, manualOrderIndex, staff]);

  const modalDateEvents = useMemo(() => {
    if (!dayModalDate) return [];
    return filteredEvents.filter(
      (ev) => ev.startDate <= dayModalDate && ev.endDate >= dayModalDate
    );
  }, [filteredEvents, dayModalDate]);

  // Upcoming 14-day events from today
  const upcomingEvents = useMemo(() => {
    const endHorizon = addDaysIso(todayIso, 14);
    return filteredEvents
      .filter((ev) => ev.endDate >= todayIso && ev.startDate <= endHorizon)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
  }, [filteredEvents, todayIso]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const centerTodayInGantt = useCallback((behavior: ScrollBehavior = 'auto') => {
    const container = ganttScrollRef.current;
    const todayEl = ganttTodayHeaderRef.current;
    if (!container || !todayEl) return;

    const containerRect = container.getBoundingClientRect();
    const todayRect = todayEl.getBoundingClientRect();
    const stickyWidth = ganttStickyHeaderRef.current?.offsetWidth ?? 128;
    const visibleTimelineWidth = Math.max(0, container.clientWidth - stickyWidth);
    const todayCenterInContent =
      todayRect.left - containerRect.left + container.scrollLeft + todayRect.width / 2;
    const desiredCenterInViewport = stickyWidth + visibleTimelineWidth / 2;
    const maxScrollLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const targetScrollLeft = Math.max(
      0,
      Math.min(maxScrollLeft, todayCenterInContent - desiredCenterInViewport)
    );

    if (typeof container.scrollTo === 'function') {
      container.scrollTo({ left: targetScrollLeft, behavior });
    } else {
      container.scrollLeft = targetScrollLeft;
    }
  }, []);

  useEffect(() => {
    if (hasAutoCenteredTodayRef.current) return;
    if (todayMonthIndex === null || monthEvents.length === 0) return;
    const frameId = window.requestAnimationFrame(() => {
      if (!ganttScrollRef.current || !ganttTodayHeaderRef.current) return;
      centerTodayInGantt('auto');
      hasAutoCenteredTodayRef.current = true;
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [todayMonthIndex, monthEvents.length, centerTodayInGantt]);

  useEffect(() => {
    if (centerTodayNonce === 0) return;
    if (todayMonthIndex === null || monthEvents.length === 0) return;
    const frameId = window.requestAnimationFrame(() => {
      centerTodayInGantt('smooth');
    });
    return () => window.cancelAnimationFrame(frameId);
  }, [centerTodayNonce, todayMonthIndex, monthEvents.length, centerTodayInGantt]);

  const handleGoToday = () => {
    setViewYear(todayY);
    setViewMonth(todayM - 1);
    setSelectedDate(todayIso);
    setCenterTodayNonce((n) => n + 1);
  };

  const openDayDetailModal = (iso: string) => {
    setSelectedDate(iso);
    setDayModalTab('day');
    setDayModalDate(iso);
  };

  const handleStepDayModal = (delta: number) => {
    if (!dayModalDate) return;
    const nextIso = addDaysIso(dayModalDate, delta);
    setDayModalDate(nextIso);
    setSelectedDate(nextIso);
    const [ny, nm] = nextIso.split('-').map(Number);
    if (ny !== viewYear || nm - 1 !== viewMonth) {
      setViewYear(ny);
      setViewMonth(nm - 1);
    }
  };

  const toggleAdhocExpand = (adhocId: string) => {
    setCollapsedAdhocIds((prev) => ({
      ...prev,
      [adhocId]: !prev[adhocId],
    }));
  };

  // Manual reorder helper for parent rows (works from any sort mode and switches to 'manual')
  const reorderMonthEventRows = useCallback(
    (sourceId: string, targetId: string, position: 'above' | 'below') => {
      if (sourceId === targetId) return;
      const visibleIds = monthEvents.map((e) => e.id);
      if (!visibleIds.includes(sourceId) || !visibleIds.includes(targetId)) return;

      const withoutSource = visibleIds.filter((id) => id !== sourceId);
      const targetIdx = withoutSource.indexOf(targetId);
      if (targetIdx === -1) return;
      const insertIdx = position === 'below' ? targetIdx + 1 : targetIdx;
      withoutSource.splice(insertIdx, 0, sourceId);

      // Merge back with any out-of-month manual IDs so other months keep their order
      setManualOrderIds((prev) => {
        const visibleSet = new Set(visibleIds);
        const preservedOther = prev.filter((id) => !visibleSet.has(id));
        return [...withoutSource, ...preservedOther];
      });
      setGanttSortMode('manual');
    },
    [monthEvents]
  );

  const reorderChildProcesses = useCallback(
    (adhocId: string, sourceProcId: string, targetProcId: string, position: 'above' | 'below') => {
      if (!onSaveAdhocProcess || sourceProcId === targetProcId) return;
      const list = (processesByAdhocId.get(adhocId) || []).filter((p) => !p.hidden);
      const source = list.find((p) => p.id === sourceProcId);
      if (!source || !list.some((p) => p.id === targetProcId)) return;

      const withoutSource = list.filter((p) => p.id !== sourceProcId);
      const targetIdx = withoutSource.findIndex((p) => p.id === targetProcId);
      if (targetIdx === -1) return;
      withoutSource.splice(position === 'below' ? targetIdx + 1 : targetIdx, 0, source);

      const nowIso = new Date().toISOString();
      withoutSource.forEach((proc, index) => {
        const nextOrder = index + 1;
        if (proc.displayOrder !== nextOrder) {
          onSaveAdhocProcess({ ...proc, displayOrder: nextOrder, updatedAt: nowIso }, false);
        }
      });
    },
    [onSaveAdhocProcess, processesByAdhocId]
  );

  const handleToggleCalendarProcLink = useCallback(
    (adhocId: string, predecessorId: string, targetProc: AdhocMaintenanceProcess) => {
      if (!onSaveAdhocProcess || predecessorId === targetProc.id) return;
      const siblings = (processesByAdhocId.get(adhocId) || []).filter((p) => !p.hidden);
      const existing = parseLinkedProcessIds(targetProc.linkedProcessIds);
      const isAlreadyLinked = existing.includes(predecessorId);
      if (!isAlreadyLinked && wouldCreateProcessLinkCycle(siblings, targetProc.id, predecessorId)) {
        return;
      }
      const nextLinks = isAlreadyLinked
        ? existing.filter((id) => id !== predecessorId)
        : [...existing, predecessorId];
      onSaveAdhocProcess(
        {
          ...targetProc,
          linkedProcessIds: nextLinks.length > 0 ? nextLinks : undefined,
          updatedAt: new Date().toISOString(),
        },
        false
      );
    },
    [onSaveAdhocProcess, processesByAdhocId]
  );

  const linkingSourceProcObj = useMemo(() => {
    if (!linkingProcSource) return null;
    const list = processesByAdhocId.get(linkingProcSource.adhocId) || [];
    return list.find((p) => p.id === linkingProcSource.procId && !p.hidden) || null;
  }, [linkingProcSource, processesByAdhocId]);

  useEffect(() => {
    if (linkingProcSource && !linkingSourceProcObj) {
      setLinkingProcSource(null);
    }
  }, [linkingProcSource, linkingSourceProcObj]);

  const linkedProcDragPreview = useMemo(() => {
    if (!barDrag || !barDrag.hasMoved || barDrag.kind !== 'process' || !barDrag.process) {
      return new Map<string, { startDate: string; endDate: string; deltaDays: number }>();
    }
    const siblings = (processesByAdhocId.get(barDrag.process.adhocMaintenanceId) || []).filter(
      (p) => !p.hidden
    );
    return computeLinkedDragPreview(
      siblings,
      barDrag.process,
      barDrag.previewStartDate,
      barDrag.previewEndDate
    );
  }, [barDrag, processesByAdhocId]);

  useEffect(() => {
    const el = ganttTimelineHeaderRef.current;
    if (!el) return;
    const updateWidth = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) setGanttTrackWidthPx(rect.width);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [monthGanttDays.length, monthEvents.length]);

  // Pointer-based horizontal bar move / resize interaction
  const startBarPointerDrag = useCallback(
    (
      e: React.PointerEvent,
      params: {
        kind: 'event' | 'process';
        id: string;
        mode: 'move' | 'resize-start' | 'resize-end';
        originStartDate: string;
        originEndDate: string;
        event?: CalendarEventItem;
        process?: AdhocMaintenanceProcess;
      }
    ) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (params.kind === 'event' && !onRescheduleEvent) return;
      if (params.kind === 'process' && !onSaveAdhocProcess) return;

      const trackEl = (e.currentTarget as HTMLElement).closest(
        '[data-gantt-track="true"]'
      ) as HTMLElement | null;
      if (!trackEl) return;
      const trackWidth = trackEl.getBoundingClientRect().width;
      const totalDays = monthGanttDays.length;
      if (trackWidth <= 0 || totalDays <= 0) return;
      const dayWidthPx = trackWidth / totalDays;

      e.stopPropagation();

      const startX = e.clientX;
      const initial: GanttBarDragState = {
        ...params,
        previewStartDate: params.originStartDate,
        previewEndDate: params.originEndDate,
        deltaDays: 0,
        hasMoved: false,
      };
      barDragRef.current = initial;

      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const current = barDragRef.current;
        if (!current) return;
        const dx = moveEvent.clientX - startX;
        if (!current.hasMoved && Math.abs(dx) < 5) return;

        if (!current.hasMoved) {
          document.body.style.userSelect = 'none';
          document.body.style.cursor =
            current.mode === 'move' ? 'grabbing' : 'ew-resize';
        }

        const rawDeltaDays = Math.round(dx / dayWidthPx);
        let nextStart = current.originStartDate;
        let nextEnd = current.originEndDate;

        if (current.mode === 'move') {
          nextStart = addDaysIso(current.originStartDate, rawDeltaDays);
          nextEnd = addDaysIso(current.originEndDate, rawDeltaDays);
        } else if (current.mode === 'resize-start') {
          const candidate = addDaysIso(current.originStartDate, rawDeltaDays);
          nextStart = candidate > current.originEndDate ? current.originEndDate : candidate;
          nextEnd = current.originEndDate;
        } else {
          const candidate = addDaysIso(current.originEndDate, rawDeltaDays);
          nextStart = current.originStartDate;
          nextEnd = candidate < current.originStartDate ? current.originStartDate : candidate;
        }

        const effectiveDelta = diffDaysIso(current.originStartDate, nextStart);
        if (
          current.hasMoved &&
          current.previewStartDate === nextStart &&
          current.previewEndDate === nextEnd
        ) {
          return;
        }

        const updated: GanttBarDragState = {
          ...current,
          hasMoved: true,
          deltaDays: effectiveDelta,
          previewStartDate: nextStart,
          previewEndDate: nextEnd,
        };
        barDragRef.current = updated;
        setBarDrag(updated);
      };

      const finishDrag = (commit: boolean) => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerCancel);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;

        const finalDrag = barDragRef.current;
        barDragRef.current = null;
        setBarDrag(null);

        if (!finalDrag || !finalDrag.hasMoved) return;
        suppressBarClickUntilRef.current = Date.now() + 260;

        if (!commit) return;
        const changed =
          finalDrag.previewStartDate !== finalDrag.originStartDate ||
          finalDrag.previewEndDate !== finalDrag.originEndDate;
        if (!changed) return;

        if (finalDrag.kind === 'event' && finalDrag.event && onRescheduleEvent) {
          onRescheduleEvent({
            sourceType: finalDrag.event.sourceType,
            recordId: finalDrag.event.recordId,
            title: finalDrag.event.title,
            deltaDays: diffDaysIso(finalDrag.originStartDate, finalDrag.previewStartDate),
            targetDate: finalDrag.previewStartDate,
            newStartDate: finalDrag.previewStartDate,
            newEndDate: finalDrag.previewEndDate,
            mode: finalDrag.mode,
          });
        } else if (finalDrag.kind === 'process' && finalDrag.process && onSaveAdhocProcess) {
          onSaveAdhocProcess(
            {
              ...finalDrag.process,
              startDate: finalDrag.previewStartDate,
              endDate: finalDrag.previewEndDate,
              updatedAt: new Date().toISOString(),
            },
            false
          );
        }
      };

      const handlePointerUp = () => finishDrag(true);
      const handlePointerCancel = () => finishDrag(false);

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerCancel);
    },
    [monthGanttDays.length, onRescheduleEvent, onSaveAdhocProcess]
  );

  const handleRowDragStart = (e: React.DragEvent, eventId: string) => {
    setDraggingRowId(eventId);
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', `gantt-row:${eventId}`);
    } catch {
      // ignore
    }
  };

  const handleRowDragOver = (e: React.DragEvent, targetEventId: string) => {
    if (!draggingRowId || draggingRowId === targetEventId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const position: 'above' | 'below' =
      e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
    if (!dragOverRow || dragOverRow.id !== targetEventId || dragOverRow.position !== position) {
      setDragOverRow({ id: targetEventId, position });
    }
  };

  const handleRowDrop = (e: React.DragEvent, targetEventId: string) => {
    if (!draggingRowId) return;
    e.preventDefault();
    const pos =
      dragOverRow && dragOverRow.id === targetEventId ? dragOverRow.position : 'above';
    reorderMonthEventRows(draggingRowId, targetEventId, pos);
    setDraggingRowId(null);
    setDragOverRow(null);
  };

  const handleRowDragEnd = () => {
    setDraggingRowId(null);
    setDragOverRow(null);
  };

  const handleProcRowDragStart = (e: React.DragEvent, adhocId: string, procId: string) => {
    e.stopPropagation();
    setDraggingProcRow({ adhocId, procId });
    e.dataTransfer.effectAllowed = 'move';
    try {
      e.dataTransfer.setData('text/plain', `gantt-proc:${adhocId}:${procId}`);
    } catch {
      // ignore
    }
  };

  const handleProcRowDragOver = (e: React.DragEvent, adhocId: string, procId: string) => {
    if (!draggingProcRow || draggingProcRow.adhocId !== adhocId || draggingProcRow.procId === procId) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const position: 'above' | 'below' =
      e.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
    if (
      !dragOverProcRow ||
      dragOverProcRow.procId !== procId ||
      dragOverProcRow.position !== position
    ) {
      setDragOverProcRow({ adhocId, procId, position });
    }
  };

  const handleProcRowDrop = (e: React.DragEvent, adhocId: string, procId: string) => {
    if (!draggingProcRow || draggingProcRow.adhocId !== adhocId) return;
    e.preventDefault();
    e.stopPropagation();
    const pos =
      dragOverProcRow && dragOverProcRow.procId === procId ? dragOverProcRow.position : 'above';
    reorderChildProcesses(adhocId, draggingProcRow.procId, procId, pos);
    setDraggingProcRow(null);
    setDragOverProcRow(null);
  };

  const handleProcRowDragEnd = () => {
    setDraggingProcRow(null);
    setDragOverProcRow(null);
  };

  const renderEventRowInModal = (ev: CalendarEventItem) => {
    const style = KIND_STYLE[ev.kind];
    const hasStaff = Boolean(
      ev.assigneeStaffId || ev.assigneeNames || ev.reviewerStaffId || ev.reviewerNames
    );
    const dateLabel =
      ev.startDate === ev.endDate
        ? formatShortDate(ev.startDate)
        : `${formatShortDate(ev.startDate)} 〜 ${formatShortDate(ev.endDate)}`;
    const childProcCount =
      ev.sourceType === 'adhoc'
        ? (processesByAdhocId.get(ev.recordId) || []).filter((p) => !p.hidden).length
        : 0;

    return (
      <button
        key={ev.id}
        type="button"
        onClick={() => setActiveEventModal(ev)}
        className="w-full text-left px-4 py-3 hover:bg-[#F7F7F4] dark:hover:bg-[#22252B] transition-colors flex items-start gap-3"
      >
        <span className={`mt-1.5 w-2 h-2 rounded-sm shrink-0 ${style.dot}`} aria-hidden="true" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
            <span className={`font-semibold ${style.labelClass}`}>{ev.kindLabel}</span>
            <span aria-hidden="true">·</span>
            <span>{ev.category}</span>
            {ev.status && (
              <>
                <span aria-hidden="true">·</span>
                <span>{ev.status}</span>
              </>
            )}
            {childProcCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#2D5A7B] dark:text-[#70A6CE]">
                  工程 {childProcCount}件
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 text-sm font-semibold text-[#1C1E21] dark:text-[#ECEEF0] leading-snug min-w-0">
            <TargetAvatar target={ev.target} fallbackCategory={ev.category} size="xs" />
            <span className="truncate">{ev.title}</span>
          </div>

          {ev.subtitle && (
            <div className="text-xs text-[#5A5E66] dark:text-[#A6ACB5] leading-snug truncate">
              {ev.subtitle}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
            <span className="font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0] inline-flex items-center gap-1">
              <Clock className="w-3 h-3" />
              <span>{dateLabel}</span>
              {ev.plannedWorkDays !== undefined && <span>({ev.plannedWorkDays}日)</span>}
            </span>
          </div>

          {hasStaff && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {(ev.assigneeStaffId || ev.assigneeNames) && (
                <StaffChips
                  staff={staff}
                  staffId={ev.assigneeStaffId}
                  names={ev.assigneeNames}
                  variant="assignee"
                  size="xs"
                  rolePrefix="担当"
                />
              )}
              {(ev.reviewerStaffId || ev.reviewerNames) && (
                <StaffChips
                  staff={staff}
                  staffId={ev.reviewerStaffId}
                  names={ev.reviewerNames}
                  variant="reviewer"
                  size="xs"
                  rolePrefix="確認"
                />
              )}
            </div>
          )}
        </div>
        <ChevronRight className="w-4 h-4 text-[#A0A5AE] dark:text-[#656B76] shrink-0 mt-1" />
      </button>
    );
  };

  // Compute percentage geometry for a date span inside the current month Gantt chart
  const computeMonthBar = (startIso: string, endIso: string) => {
    if (!isIsoDate(startIso)) return null;
    const safeEnd = isIsoDate(endIso) && endIso >= startIso ? endIso : startIso;
    if (safeEnd < monthStartIso || startIso > monthEndIso) return null;

    const totalDays = monthGanttDays.length;
    const clampedStart = startIso < monthStartIso ? monthStartIso : startIso;
    const clampedEnd = safeEnd > monthEndIso ? monthEndIso : safeEnd;
    const startIdx = Math.max(0, diffDaysIso(monthStartIso, clampedStart));
    const endIdx = Math.min(totalDays - 1, diffDaysIso(monthStartIso, clampedEnd));
    if (endIdx < startIdx) return null;

    const spanDays = endIdx - startIdx + 1;
    return {
      leftPct: (startIdx / totalDays) * 100,
      widthPct: (spanDays / totalDays) * 100,
      spanDays,
      startsBeforeMonth: startIso < monthStartIso,
      endsAfterMonth: safeEnd > monthEndIso,
    };
  };

  const daysInMonthCount = monthGanttDays.length;
  const ganttDayWidthPx = 56;
  const ganttMinTimelinePx = daysInMonthCount * ganttDayWidthPx;
  const hasActiveFilter = kindFilter !== 'ALL' || staffFilter !== 'ALL';

  return (
    <main className="flex-1 min-h-0 min-w-0 w-full md:h-[calc(100dvh-48px)] md:max-h-[calc(100dvh-48px)] flex flex-col overflow-hidden bg-white dark:bg-[#1C1E22]">
      {/* Unified Compact Gantt Toolbar */}
      <section className="shrink-0 bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] px-2.5 sm:px-4 py-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          {/* Left: Title + Month Stepper + Today + Count */}
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <div className="hidden md:flex items-center gap-1.5 mr-1 shrink-0">
              <BarChartHorizontal className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE]" />
              <h1 className="text-sm font-bold text-[#1C1E21] dark:text-[#ECEEF0] whitespace-nowrap">
                カレンダー
              </h1>
            </div>

            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="前の月へ"
                className="w-8 h-8 rounded-md border border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] transition-colors shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="min-w-[96px] sm:min-w-[108px] text-center text-[15px] sm:text-base font-bold tracking-tight font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0] whitespace-nowrap">
                {viewYear}年{String(viewMonth + 1).padStart(2, '0')}月
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="次の月へ"
                className="w-8 h-8 rounded-md border border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] transition-colors shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleGoToday}
                className="h-8 px-2.5 rounded-md border border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] text-xs font-semibold text-[#1C1E21] dark:text-[#ECEEF0] whitespace-nowrap shrink-0 transition-colors"
              >
                今日
              </button>
            </div>

            <span className="hidden sm:inline text-xs font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0] whitespace-nowrap ml-0.5">
              {monthEvents.length}件
            </span>

            {/* Desktop Inline Legend (Clean unboxed metadata) */}
            <div className="hidden xl:flex items-center gap-3 ml-2 pl-3 border-l border-[#E0E0DB] dark:border-[#2D3138] text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className={`w-2.5 h-2.5 rounded-xs ${KIND_STYLE.adhoc.dot}`} />
                <span>整備</span>
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className={`w-2.5 h-2.5 rounded-xs ${KIND_STYLE.inspection.dot}`} />
                <span>点検</span>
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className={`w-2.5 h-2.5 rounded-xs ${KIND_STYLE.due.dot}`} />
                <span>船検・車検・期限</span>
              </span>
            </div>
          </div>

          {/* Right: Inline Desktop Filters/Sort + Mobile Filter Toggle + Primary CTA */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Desktop Inline Filters & Sort */}
            <div className="hidden lg:flex items-center gap-1.5">
              <select
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'ALL' | 'maintenance' | 'inspection')}
                aria-label="種別で絞り込み"
                className="h-8 px-2 rounded-md bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0]"
              >
                <option value="ALL">すべての種別</option>
                <option value="maintenance">整備予定のみ</option>
                <option value="inspection">点検・期限のみ</option>
              </select>

              <div className="relative flex items-center">
                <User className="w-3.5 h-3.5 text-[#7C818A] absolute left-2 pointer-events-none" />
                <select
                  value={staffFilter}
                  onChange={(e) => setStaffFilter(e.target.value)}
                  aria-label="担当者で絞り込み"
                  className="h-8 pl-7 pr-2 max-w-[152px] rounded-md bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs text-[#1C1E21] dark:text-[#ECEEF0]"
                >
                  <option value="ALL">すべての担当</option>
                  {activeStaffOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative inline-flex items-center">
                <ArrowUpDown className="w-3.5 h-3.5 text-[#7C818A] absolute left-2 pointer-events-none" />
                <select
                  value={ganttSortMode}
                  onChange={(e) => setGanttSortMode(e.target.value as GanttSortMode)}
                  aria-label="予定の並び順"
                  className="h-8 pl-7 pr-2 rounded-md bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                >
                  {GANTT_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Mobile / Tablet Filter & Sort Toggle */}
            <button
              type="button"
              onClick={() => setShowMobileFilters((v) => !v)}
              aria-expanded={showMobileFilters}
              aria-label="絞り込み・並び替えを表示"
              className={`lg:hidden h-8 px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                showMobileFilters || hasActiveFilter
                  ? 'border-[#2D5A7B] dark:border-[#5B96C2] bg-[#EDF3F7] dark:bg-[#1E2B36] text-[#2D5A7B] dark:text-[#70A6CE]'
                  : 'border-[#E0E0DB] dark:border-[#2D3138] bg-white dark:bg-[#1C1E22] text-[#5A5E66] dark:text-[#A6ACB5] hover:bg-[#EAEAE6] dark:hover:bg-[#24272C]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">絞込・並替</span>
              {hasActiveFilter && (
                <span className="text-[10px] font-bold">
                  ({(kindFilter !== 'ALL' ? 1 : 0) + (staffFilter !== 'ALL' ? 1 : 0)})
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Mobile / Tablet Filter, Sort & Legend Strip */}
        {showMobileFilters && (
          <div className="lg:hidden mt-2 pt-2 border-t border-[#E6E6E1] dark:border-[#262A31] space-y-2">
            <div className="grid grid-cols-3 gap-1.5 min-w-0">
              <select
                value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'ALL' | 'maintenance' | 'inspection')}
                aria-label="種別で絞り込み"
                className="w-full min-w-0 h-8 px-1.5 rounded-md bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-[11px] text-[#1C1E21] dark:text-[#ECEEF0]"
              >
                <option value="ALL">すべての種別</option>
                <option value="maintenance">整備予定のみ</option>
                <option value="inspection">点検・期限のみ</option>
              </select>

              <div className="relative flex items-center min-w-0">
                <User className="w-3 h-3 text-[#7C818A] absolute left-1.5 pointer-events-none" />
                <select
                  value={staffFilter}
                  onChange={(e) => setStaffFilter(e.target.value)}
                  aria-label="担当者で絞り込み"
                  className="w-full min-w-0 h-8 pl-5 pr-1.5 rounded-md bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-[11px] text-[#1C1E21] dark:text-[#ECEEF0]"
                >
                  <option value="ALL">すべての担当</option>
                  {activeStaffOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="relative flex items-center min-w-0">
                <ArrowUpDown className="w-3 h-3 text-[#7C818A] absolute left-1.5 pointer-events-none" />
                <select
                  value={ganttSortMode}
                  onChange={(e) => setGanttSortMode(e.target.value as GanttSortMode)}
                  aria-label="予定の並び順"
                  className="w-full min-w-0 h-8 pl-5 pr-1.5 rounded-md bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] text-[11px] font-medium text-[#1C1E21] dark:text-[#ECEEF0]"
                >
                  {GANTT_SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-xs ${KIND_STYLE.adhoc.dot}`} />
                  <span>整備</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-xs ${KIND_STYLE.inspection.dot}`} />
                  <span>点検</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className={`w-2 h-2 rounded-xs ${KIND_STYLE.due.dot}`} />
                  <span>船検・車検・期限</span>
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="font-mono tabular-nums text-[#7C818A] dark:text-[#8E95A0]">
                  {monthEvents.length}件
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      setKindFilter('ALL');
                      setStaffFilter('ALL');
                    }}
                    className="text-[#2D5A7B] dark:text-[#70A6CE] font-semibold hover:underline"
                  >
                    リセット
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Full-Viewport Edge-to-Edge Gantt Canvas */}
      <section className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white dark:bg-[#1C1E22]">
        {linkingSourceProcObj && (
          <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-1.5 border-b border-[#2D5A7B]/35 dark:border-[#5B96C2]/45 bg-[#EDF3F7] dark:bg-[#1E2B36] text-xs text-[#1C1E21] dark:text-[#ECEEF0]">
            <div className="flex items-center gap-2 min-w-0">
              <Link2 className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
              <span className="truncate">
                工程リンク設定中: <strong className="font-semibold">「{linkingSourceProcObj.workContent || '工程'}」</strong>
                <span className="text-[#5A5E66] dark:text-[#A6ACB5]">
                  {' '}→ 同じ整備内の連動させる工程をクリックしてリンク作成／解除
                </span>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLinkingProcSource(null)}
              className="h-6 px-2 rounded border border-[#2D5A7B]/40 dark:border-[#5B96C2]/50 bg-white dark:bg-[#1C1E22] text-[11px] font-medium text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#F4F4F2] dark:hover:bg-[#24272C] inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
            >
              <X className="w-3 h-3" />
              <span>完了</span>
            </button>
          </div>
        )}

        {monthEvents.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center px-4 py-12 text-center space-y-3">
            <BarChartHorizontal className="w-8 h-8 text-[#9CA0A8] dark:text-[#555B66]" />
            <p className="text-sm font-medium text-[#5A5E66] dark:text-[#A6ACB5]">
              {viewYear}年{viewMonth + 1}月の条件に一致する整備・点検予定はありません。
            </p>
            <div className="flex items-center gap-2">
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setKindFilter('ALL');
                    setStaffFilter('ALL');
                  }}
                  className="h-9 px-3.5 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-white dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] transition-colors"
                >
                  絞り込みを解除
                </button>
              )}
              <button
                type="button"
                onClick={onNewMaintenance}
                className="h-9 px-4 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                <Wrench className="w-3.5 h-3.5" />
                <span>整備を登録する</span>
              </button>
            </div>
          </div>
        ) : (
          <div
            ref={ganttScrollRef}
            className="flex-1 min-h-0 overflow-auto overscroll-contain relative"
          >
            <div
              className="pb-6"
              style={{
                minWidth: `${leftColWidthPx + ganttMinTimelinePx}px`,
              }}
            >
              {/* Sticky Top Timeline Day Header */}
              <div className="sticky top-0 z-20 flex border-b border-[#D8D8D2] dark:border-[#30353D] bg-[#F8F8F6] dark:bg-[#181A1E]">
                <div
                  ref={ganttStickyHeaderRef}
                  style={{ width: `${leftColWidthPx}px` }}
                  className={`sticky left-0 z-30 shrink-0 border-r bg-[#F8F8F6] dark:bg-[#181A1E] px-2.5 sm:px-3 py-2 flex items-center justify-between gap-1 shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)] dark:shadow-[2px_0_6px_-2px_rgba(0,0,0,0.28)] ${
                    isResizingLeftCol
                      ? 'border-r-[#2D5A7B] dark:border-r-[#5B96C2]'
                      : 'border-r-[#D8D8D2] dark:border-r-[#30353D]'
                  }`}
                >
                  <span className="text-[11px] sm:text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5] truncate">
                    対象・担当 / 工程
                  </span>
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="列幅をドラッグして変更"
                    title="ドラッグで列幅を変更（ダブルクリックでリセット）"
                    onPointerDown={startLeftColResize}
                    onDoubleClick={resetLeftColWidth}
                    className="group/resizer absolute top-0 bottom-0 -right-1.5 w-3 cursor-col-resize touch-none z-40 flex items-center justify-center"
                  >
                    <span
                      className={`w-[2px] h-5 rounded-full transition-colors ${
                        isResizingLeftCol
                          ? 'bg-[#2D5A7B] dark:bg-[#5B96C2]'
                          : 'bg-[#C8C8C2] dark:bg-[#434954] group-hover/resizer:bg-[#2D5A7B] dark:group-hover/resizer:bg-[#5B96C2]'
                      }`}
                    />
                  </div>
                </div>

                <div
                  ref={ganttTimelineHeaderRef}
                  className="flex-1 flex"
                  style={{ minWidth: `${ganttMinTimelinePx}px` }}
                >
                  {monthGanttDays.map((d) => {
                    const isToday = d.iso === todayIso;
                    const isSelected = d.iso === selectedDate;
                    const isSun = d.weekday === 0;
                    const isSat = d.weekday === 6;
                    return (
                      <button
                        key={d.iso}
                        ref={isToday ? ganttTodayHeaderRef : undefined}
                        type="button"
                        onClick={() => openDayDetailModal(d.iso)}
                        title={`${formatJapaneseDayHeading(d.iso)} の予定を見る`}
                        style={{ width: `${100 / daysInMonthCount}%` }}
                        className={`relative py-1.5 sm:py-2 text-center border-r border-[#E6E6E1] dark:border-[#272B31] last:border-r-0 transition-colors cursor-pointer ${
                          isToday
                            ? 'bg-[#2D5A7B]/12 dark:bg-[#5B96C2]/22 font-bold'
                            : isSelected
                              ? 'bg-[#EDF3F7] dark:bg-[#1E2B36]'
                              : isSun || isSat
                                ? 'bg-[#F0F0EC]/90 dark:bg-[#15171A] hover:bg-[#E7E7E2] dark:hover:bg-[#22252B]'
                                : 'hover:bg-[#EAEAE5]/80 dark:hover:bg-[#22252B]'
                        }`}
                      >
                        {isToday && (
                          <span
                            aria-hidden="true"
                            className="absolute top-0 left-0 right-0 h-[2.5px] bg-[#2D5A7B] dark:bg-[#5B96C2]"
                          />
                        )}
                        <div
                          className={`text-xs sm:text-[13px] leading-tight font-mono tabular-nums font-semibold ${
                            isToday
                              ? 'text-[#2D5A7B] dark:text-[#8BC1E8] font-bold'
                              : isSun
                                ? 'text-[#C43E3E] dark:text-[#E06C6C]'
                                : isSat
                                  ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                  : 'text-[#1C1E21] dark:text-[#ECEEF0]'
                          }`}
                        >
                          {d.dayNum}
                        </div>
                        <div
                          className={`text-[10px] leading-tight mt-0.5 ${
                            isToday
                              ? 'text-[#2D5A7B] dark:text-[#8BC1E8] font-semibold'
                              : isSun
                                ? 'text-[#C43E3E]/85 dark:text-[#E06C6C]/85'
                                : isSat
                                  ? 'text-[#2D5A7B]/85 dark:text-[#70A6CE]/85'
                                  : 'text-[#7C818A] dark:text-[#8E95A0]'
                          }`}
                        >
                          {WEEKDAYS[d.weekday]}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

                {/* Gantt Rows */}
                <div className="divide-y divide-[#EAEAE5] dark:divide-[#272B31]">
                  {monthEvents.map((ev) => {
                    const style = KIND_STYLE[ev.kind];
                    const isDraggingThisBar =
                      barDrag?.kind === 'event' && barDrag.id === ev.id && barDrag.hasMoved;
                    const displayStartDate = isDraggingThisBar
                      ? barDrag!.previewStartDate
                      : ev.startDate;
                    const displayEndDate = isDraggingThisBar
                      ? barDrag!.previewEndDate
                      : ev.endDate;
                    const bar = computeMonthBar(displayStartDate, displayEndDate);
                    const canMoveEventBar = Boolean(onRescheduleEvent);
                    const canResizeEventBar =
                      Boolean(onRescheduleEvent) && ev.sourceType === 'adhoc';

                    const childProcs =
                      ev.sourceType === 'adhoc'
                        ? (processesByAdhocId.get(ev.recordId) || []).filter((p) => !p.hidden)
                        : [];
                    const hasChildren = childProcs.length > 0;
                    const isCollapsed = Boolean(collapsedAdhocIds[ev.recordId]);
                    const dateRangeShort =
                      displayStartDate === displayEndDate
                        ? formatShortDate(displayStartDate)
                        : `${formatShortDate(displayStartDate)}〜${formatShortDate(displayEndDate)}`;
                    const previewSpanDays =
                      Math.max(1, diffDaysIso(displayStartDate, displayEndDate) + 1);
                    const assigneeShort = resolveMultiStaffLabel(
                      staff,
                      ev.assigneeStaffId,
                      ev.assigneeNames
                    );

                    const isRowBeingDragged = draggingRowId === ev.id;
                    const isRowDropAbove =
                      dragOverRow?.id === ev.id && dragOverRow.position === 'above';
                    const isRowDropBelow =
                      dragOverRow?.id === ev.id && dragOverRow.position === 'below';

                    return (
                      <React.Fragment key={ev.id}>
                        {/* Parent Event Row */}
                        <div
                          onDragOver={(e) => handleRowDragOver(e, ev.id)}
                          onDrop={(e) => handleRowDrop(e, ev.id)}
                          className={`relative flex group hover:bg-[#FAFAF8] dark:hover:bg-[#202328] transition-colors ${
                            isRowBeingDragged ? 'opacity-45' : ''
                          } ${
                            isRowDropAbove
                              ? 'shadow-[inset_0_2px_0_0_#2D5A7B] dark:shadow-[inset_0_2px_0_0_#5B96C2]'
                              : isRowDropBelow
                                ? 'shadow-[inset_0_-2px_0_0_#2D5A7B] dark:shadow-[inset_0_-2px_0_0_#5B96C2]'
                                : ''
                          }`}
                        >
                          {/* Sticky Left Label */}
                          <div
                            draggable={!isResizingLeftCol}
                            onDragStart={(e) => {
                              if (isResizingLeftCol) {
                                e.preventDefault();
                                return;
                              }
                              handleRowDragStart(e, ev.id);
                            }}
                            onDragEnd={handleRowDragEnd}
                            style={{ width: `${leftColWidthPx}px` }}
                            className={`sticky left-0 z-10 shrink-0 border-r bg-white dark:bg-[#1C1E22] group-hover:bg-[#FAFAF8] dark:group-hover:bg-[#202328] px-2 sm:px-3 py-2 flex items-center gap-1.5 transition-colors shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)] dark:shadow-[2px_0_6px_-2px_rgba(0,0,0,0.28)] ${
                              isResizingLeftCol
                                ? 'border-r-[#2D5A7B] dark:border-r-[#5B96C2]'
                                : 'border-r-[#D8D8D2] dark:border-r-[#30353D]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setActiveEventModal(ev)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex items-center gap-1.5 min-w-0">
                                <TargetAvatar
                                  target={ev.target}
                                  fallbackCategory={ev.category}
                                  size="2xs"
                                />
                                <span className="text-xs sm:text-[13px] font-semibold text-[#1C1E21] dark:text-[#ECEEF0] truncate leading-snug">
                                  {ev.title}
                                </span>
                              </div>
                              {assigneeShort && (
                                <div className="mt-0.5 text-[10px] sm:text-[11px] text-[#7C818A] dark:text-[#8E95A0] truncate leading-tight">
                                  {assigneeShort}
                                </div>
                              )}
                            </button>

                            {hasChildren && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleAdhocExpand(ev.recordId);
                                }}
                                aria-label={isCollapsed ? '工程を展開' : '工程を折りたたむ'}
                                title={isCollapsed ? '工程を展開' : '工程を折りたたむ'}
                                className="ml-auto w-5 h-5 rounded hover:bg-[#EAEAE6] dark:hover:bg-[#2C3038] flex items-center justify-center text-[#7C818A] hover:text-[#1C1E21] dark:hover:text-[#ECEEF0] shrink-0 transition-colors"
                              >
                                <ChevronDown
                                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                                    isCollapsed ? '-rotate-90' : ''
                                  }`}
                                />
                              </button>
                            )}

                            <div
                              draggable={false}
                              onDragStart={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              onPointerDown={startLeftColResize}
                              onDoubleClick={resetLeftColWidth}
                              title="ドラッグで列幅を変更"
                              className="absolute top-0 bottom-0 -right-1 w-2 cursor-col-resize touch-none z-20"
                            />
                          </div>

                          {/* Right Timeline Track */}
                          <div
                            data-gantt-track="true"
                            className="relative flex-1 flex items-center min-h-[52px] sm:min-h-[56px]"
                            style={{ minWidth: `${ganttMinTimelinePx}px` }}
                          >
                            {/* Day Gridlines */}
                            <div className="absolute inset-0 flex pointer-events-none">
                              {monthGanttDays.map((d) => (
                                <div
                                  key={d.iso}
                                  style={{ width: `${100 / daysInMonthCount}%` }}
                                  className={`h-full border-r border-[#F0F0EC] dark:border-[#24282E] last:border-r-0 ${
                                    d.iso === todayIso
                                      ? 'bg-[#2D5A7B]/6 dark:bg-[#5B96C2]/10'
                                      : d.weekday === 0 || d.weekday === 6
                                        ? 'bg-[#F4F4F1]/75 dark:bg-[#16181C]/70'
                                        : ''
                                  }`}
                                />
                              ))}
                            </div>

                            {/* Today dashed marker */}
                            {todayMonthIndex !== null && (
                              <div
                                aria-hidden="true"
                                style={{
                                  left: `${((todayMonthIndex + 0.5) / daysInMonthCount) * 100}%`,
                                }}
                                className="pointer-events-none absolute top-0 bottom-0 z-[4] border-l border-dashed border-[#C43E3E]/65 dark:border-[#E06C6C]/65"
                              />
                            )}

                            {/* Event Bar (Draggable & Resizable) */}
                            {bar && (
                              <div
                                role="button"
                                tabIndex={0}
                                onPointerDown={(e) =>
                                  canMoveEventBar &&
                                  startBarPointerDrag(e, {
                                    kind: 'event',
                                    id: ev.id,
                                    mode: 'move',
                                    originStartDate: ev.startDate,
                                    originEndDate: ev.endDate,
                                    event: ev,
                                  })
                                }
                                onClick={() => {
                                  if (Date.now() < suppressBarClickUntilRef.current) return;
                                  setActiveEventModal(ev);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setActiveEventModal(ev);
                                  }
                                }}
                                title={`${ev.kindLabel} [${ev.category}] ${ev.title}${ev.subtitle ? ` — ${ev.subtitle}` : ''}\n期間: ${displayStartDate} 〜 ${displayEndDate}${assigneeShort ? `\n担当: ${assigneeShort}` : ''}${canResizeEventBar ? '\nドラッグで移動 / 左右の端をドラッグで期間伸縮' : canMoveEventBar ? '\nドラッグで日付移動' : ''}`}
                                style={{
                                  left: `calc(${bar.leftPct}% + 3px)`,
                                  width: `calc(${bar.widthPct}% - 6px)`,
                                }}
                                className={`group/bar absolute h-9 sm:h-10 rounded-md flex items-center select-none touch-none transition-shadow ${
                                  isDraggingThisBar
                                    ? 'z-[15] ring-2 ring-[#1C1E21]/40 dark:ring-white/60 shadow-lg'
                                    : 'z-[2] shadow-xs hover:shadow-sm'
                                } ${
                                  canMoveEventBar
                                    ? 'cursor-grab active:cursor-grabbing'
                                    : 'cursor-pointer'
                                } ${style.ganttBarBg} ${style.ganttBarText}`}
                              >
                                {/* Live Drag Date Tooltip */}
                                {isDraggingThisBar && (
                                  <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#1C1E21] dark:bg-[#ECEEF0] text-white dark:text-[#141517] text-[11px] font-mono tabular-nums font-semibold whitespace-nowrap shadow z-30">
                                    {dateRangeShort}
                                    {previewSpanDays > 1 ? ` (${previewSpanDays}日)` : ''}
                                  </div>
                                )}

                                {/* Left Resize Handle */}
                                {canResizeEventBar && (
                                  <div
                                    onPointerDown={(e) =>
                                      startBarPointerDrag(e, {
                                        kind: 'event',
                                        id: ev.id,
                                        mode: 'resize-start',
                                        originStartDate: ev.startDate,
                                        originEndDate: ev.endDate,
                                        event: ev,
                                      })
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    title="開始日をドラッグで変更"
                                    className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize z-10 flex items-center justify-center rounded-l-md hover:bg-black/15 dark:hover:bg-white/20"
                                  >
                                    <span className="w-0.5 h-3.5 rounded-full bg-current opacity-0 group-hover/bar:opacity-85 transition-opacity" />
                                  </div>
                                )}

                                <div className="flex-1 min-w-0 px-2.5 flex items-center justify-center gap-1 overflow-hidden pointer-events-none">
                                  {bar.startsBeforeMonth && (
                                    <span className="text-[10px] opacity-85 shrink-0">◀</span>
                                  )}
                                  <span className="flex-1 min-w-0 text-center text-xs sm:text-[13px] font-semibold truncate">
                                    {bar.spanDays >= 3
                                      ? `${ev.title}${ev.status ? ` (${ev.status})` : ''}`
                                      : bar.spanDays >= 2
                                        ? ev.title
                                        : ev.kindLabel}
                                  </span>
                                  {bar.endsAfterMonth && (
                                    <span className="text-[10px] opacity-85 shrink-0">
                                      ▶
                                    </span>
                                  )}
                                </div>

                                {/* Right Resize Handle */}
                                {canResizeEventBar && (
                                  <div
                                    onPointerDown={(e) =>
                                      startBarPointerDrag(e, {
                                        kind: 'event',
                                        id: ev.id,
                                        mode: 'resize-end',
                                        originStartDate: ev.startDate,
                                        originEndDate: ev.endDate,
                                        event: ev,
                                      })
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    title="終了日をドラッグで変更"
                                    className="absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize z-10 flex items-center justify-center rounded-r-md hover:bg-black/15 dark:hover:bg-white/20"
                                  >
                                    <span className="w-0.5 h-3.5 rounded-full bg-current opacity-0 group-hover/bar:opacity-85 transition-opacity" />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Child Maintenance Process Sub-rows (整備工程) + SVG Dependency Connectors */}
                        {hasChildren && !isCollapsed && (() => {
                          const procGeomById = new Map<
                            string,
                            { leftPx: number; rightPx: number; centerY: number }
                          >();
                          const resolvedProcs = childProcs.map((proc, procIdx) => {
                            const procOriginStart = proc.startDate || '';
                            const procOriginEnd =
                              proc.endDate && proc.endDate >= procOriginStart
                                ? proc.endDate
                                : procOriginStart;
                            const isDraggingThisProc =
                              barDrag?.kind === 'process' &&
                              barDrag.id === proc.id &&
                              barDrag.hasMoved;
                            const linkedPreview = !isDraggingThisProc
                              ? linkedProcDragPreview.get(proc.id)
                              : undefined;
                            const procDisplayStart = isDraggingThisProc
                              ? barDrag!.previewStartDate
                              : linkedPreview
                                ? linkedPreview.startDate
                                : procOriginStart;
                            const procDisplayEnd = isDraggingThisProc
                              ? barDrag!.previewEndDate
                              : linkedPreview
                                ? linkedPreview.endDate
                                : procOriginEnd;
                            const procBar = computeMonthBar(procDisplayStart, procDisplayEnd);
                            if (procBar && ganttTrackWidthPx > 0) {
                              const leftPx = (procBar.leftPct / 100) * ganttTrackWidthPx + 3;
                              const rightPx =
                                ((procBar.leftPct + procBar.widthPct) / 100) * ganttTrackWidthPx - 3;
                              procGeomById.set(proc.id, {
                                leftPx,
                                rightPx: Math.max(leftPx + 8, rightPx),
                                centerY:
                                  procIdx * CALENDAR_PROC_ROW_HEIGHT +
                                  CALENDAR_PROC_ROW_HEIGHT / 2,
                              });
                            }
                            return {
                              proc,
                              procOriginStart,
                              procOriginEnd,
                              isDraggingThisProc,
                              isCascadingPreview: Boolean(linkedPreview),
                              procDisplayStart,
                              procDisplayEnd,
                              procBar,
                            };
                          });

                          const childLinkLines: Array<{
                            key: string;
                            path: string;
                            arrowPoints: string;
                            isHighlighted: boolean;
                          }> = [];
                          for (const item of resolvedProcs) {
                            const targetGeom = procGeomById.get(item.proc.id);
                            if (!targetGeom) continue;
                            const predIds = getActivePredecessorIds(item.proc, childProcs);
                            for (const predId of predIds) {
                              const sourceGeom = procGeomById.get(predId);
                              if (!sourceGeom) continue;
                              const { path, arrowPoints } = buildGanttLinkPath(
                                sourceGeom.rightPx,
                                sourceGeom.centerY,
                                targetGeom.leftPx,
                                targetGeom.centerY,
                                CALENDAR_PROC_ROW_HEIGHT
                              );
                              const isHighlighted =
                                hoveredProcId === item.proc.id ||
                                hoveredProcId === predId ||
                                (linkingProcSource?.adhocId === ev.recordId &&
                                  linkingProcSource.procId === predId) ||
                                (barDrag?.kind === 'process' &&
                                  barDrag.hasMoved &&
                                  (barDrag.id === predId ||
                                    barDrag.id === item.proc.id ||
                                    linkedProcDragPreview.has(item.proc.id)));
                              childLinkLines.push({
                                key: `${predId}->${item.proc.id}`,
                                path,
                                arrowPoints,
                                isHighlighted: Boolean(isHighlighted),
                              });
                            }
                          }

                          const childById = new Map(childProcs.map((p) => [p.id, p]));
                          const isSameAdhocLinking = linkingProcSource?.adhocId === ev.recordId;

                          return (
                            <div className="relative divide-y divide-[#EAEAE5] dark:divide-[#272B31]">
                              {childLinkLines.length > 0 && (
                                <svg
                                  aria-hidden="true"
                                  width={ganttTrackWidthPx}
                                  height={childProcs.length * CALENDAR_PROC_ROW_HEIGHT}
                                  style={{ left: `${leftColWidthPx}px` }}
                                  className="pointer-events-none absolute top-0 z-[4] overflow-visible"
                                >
                                  {childLinkLines.map((line) => (
                                    <g
                                      key={line.key}
                                      className={
                                        line.isHighlighted
                                          ? 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                          : 'text-[#5A7A94]/65 dark:text-[#7BA4C4]/60'
                                      }
                                    >
                                      <path
                                        d={line.path}
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth={line.isHighlighted ? 2 : 1.4}
                                        strokeLinejoin="round"
                                      />
                                      <polygon points={line.arrowPoints} fill="currentColor" />
                                    </g>
                                  ))}
                                </svg>
                              )}

                              {resolvedProcs.map(
                                ({
                                  proc,
                                  procOriginStart,
                                  procOriginEnd,
                                  isDraggingThisProc,
                                  isCascadingPreview,
                                  procDisplayStart,
                                  procDisplayEnd,
                                  procBar,
                                }) => {
                                  const procStyle = getProcessBarStyle(proc.status);
                                  const procAssignee = resolveMultiStaffLabel(
                                    staff,
                                    proc.assigneeStaffId,
                                    proc.assignee
                                  );
                                  const canEditProc =
                                    Boolean(onSaveAdhocProcess) && isIsoDate(procOriginStart);
                                  const procRangeShort =
                                    procDisplayStart === procDisplayEnd
                                      ? formatShortDate(procDisplayStart)
                                      : `${formatShortDate(procDisplayStart)}〜${formatShortDate(procDisplayEnd)}`;
                                  const procSpanDays =
                                    isIsoDate(procDisplayStart) && isIsoDate(procDisplayEnd)
                                      ? Math.max(1, diffDaysIso(procDisplayStart, procDisplayEnd) + 1)
                                      : 1;

                                  const activePredIds = getActivePredecessorIds(proc, childProcs);
                                  const predNames = activePredIds
                                    .map((id) => childById.get(id)?.workContent || '工程');
                                  const isLinkSource =
                                    isSameAdhocLinking && linkingProcSource?.procId === proc.id;
                                  const isLinkTargetMode = Boolean(
                                    isSameAdhocLinking && linkingProcSource?.procId !== proc.id
                                  );
                                  const isLinkedFromSource = Boolean(
                                    isLinkTargetMode &&
                                      linkingProcSource &&
                                      activePredIds.includes(linkingProcSource.procId)
                                  );
                                  const wouldCycle = Boolean(
                                    isLinkTargetMode &&
                                      linkingProcSource &&
                                      !isLinkedFromSource &&
                                      wouldCreateProcessLinkCycle(
                                        childProcs,
                                        proc.id,
                                        linkingProcSource.procId
                                      )
                                  );

                                  const isProcRowDragged =
                                    draggingProcRow?.adhocId === ev.recordId &&
                                    draggingProcRow.procId === proc.id;
                                  const isProcDropAbove =
                                    dragOverProcRow?.adhocId === ev.recordId &&
                                    dragOverProcRow.procId === proc.id &&
                                    dragOverProcRow.position === 'above';
                                  const isProcDropBelow =
                                    dragOverProcRow?.adhocId === ev.recordId &&
                                    dragOverProcRow.procId === proc.id &&
                                    dragOverProcRow.position === 'below';

                                  return (
                                    <div
                                      key={`${ev.id}-proc-${proc.id}`}
                                      style={{ height: `${CALENDAR_PROC_ROW_HEIGHT}px` }}
                                      onMouseEnter={() => setHoveredProcId(proc.id)}
                                      onMouseLeave={() =>
                                        setHoveredProcId((cur) => (cur === proc.id ? null : cur))
                                      }
                                      onDragOver={(e) =>
                                        handleProcRowDragOver(e, ev.recordId, proc.id)
                                      }
                                      onDrop={(e) => handleProcRowDrop(e, ev.recordId, proc.id)}
                                      className={`flex group transition-colors ${
                                        isLinkSource
                                          ? 'bg-[#EDF3F7]/90 dark:bg-[#1E2B36]/90'
                                          : isLinkTargetMode && !wouldCycle
                                            ? 'bg-[#FAFAF8]/70 dark:bg-[#181A1E]/70 hover:bg-[#EDF3F7]/75 dark:hover:bg-[#1E2B36]/75'
                                            : 'bg-[#FAFAF8]/70 dark:bg-[#181A1E]/70 hover:bg-[#F3F5F7] dark:hover:bg-[#1F242B]'
                                      } ${isProcRowDragged ? 'opacity-45' : ''} ${
                                        isProcDropAbove
                                          ? 'shadow-[inset_0_2px_0_0_#2D5A7B] dark:shadow-[inset_0_2px_0_0_#5B96C2]'
                                          : isProcDropBelow
                                            ? 'shadow-[inset_0_-2px_0_0_#2D5A7B] dark:shadow-[inset_0_-2px_0_0_#5B96C2]'
                                            : ''
                                      }`}
                                    >
                                      <div
                                        draggable={Boolean(
                                          onSaveAdhocProcess &&
                                            childProcs.length > 1 &&
                                            !linkingProcSource &&
                                            !isResizingLeftCol
                                        )}
                                        onDragStart={(e) => {
                                          if (isResizingLeftCol) {
                                            e.preventDefault();
                                            return;
                                          }
                                          if (
                                            onSaveAdhocProcess &&
                                            childProcs.length > 1 &&
                                            !linkingProcSource
                                          ) {
                                            handleProcRowDragStart(e, ev.recordId, proc.id);
                                          }
                                        }}
                                        onDragEnd={handleProcRowDragEnd}
                                        style={{ width: `${leftColWidthPx}px` }}
                                        className={`sticky left-0 z-10 shrink-0 border-r pl-4 sm:pl-5 pr-1.5 sm:pr-2 py-1 flex items-center gap-1 transition-colors shadow-[2px_0_6px_-2px_rgba(0,0,0,0.06)] dark:shadow-[2px_0_6px_-2px_rgba(0,0,0,0.28)] ${
                                          isResizingLeftCol
                                            ? 'border-r-[#2D5A7B] dark:border-r-[#5B96C2]'
                                            : 'border-r-[#D8D8D2] dark:border-r-[#30353D]'
                                        } ${
                                          isLinkSource
                                            ? 'bg-[#EDF3F7] dark:bg-[#1E2B36]'
                                            : 'bg-[#FAFAF8] dark:bg-[#181A1E] hover:bg-[#F3F5F7] dark:hover:bg-[#1F242B]'
                                        }`}
                                      >
                                        <div
                                          draggable={false}
                                          onDragStart={(e) => {
                                            e.preventDefault();
                                            e.stopPropagation();
                                          }}
                                          onPointerDown={startLeftColResize}
                                          onDoubleClick={resetLeftColWidth}
                                          title="ドラッグで列幅を変更"
                                          className="absolute top-0 bottom-0 -right-1 w-2 cursor-col-resize touch-none z-20"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (isLinkTargetMode && linkingProcSource) {
                                              if (!wouldCycle) {
                                                handleToggleCalendarProcLink(
                                                  ev.recordId,
                                                  linkingProcSource.procId,
                                                  proc
                                                );
                                              }
                                              return;
                                            }
                                            setActiveEventModal(ev);
                                          }}
                                          disabled={wouldCycle}
                                          className={`min-w-0 flex-1 text-left ${
                                            wouldCycle ? 'opacity-45 cursor-not-allowed' : ''
                                          }`}
                                        >
                                          <div className="text-[11px] sm:text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] truncate leading-snug">
                                            {proc.workContent || '工程'}
                                          </div>
                                          {isLinkTargetMode ? (
                                            <div
                                              className={`mt-0.5 text-[10px] font-medium truncate leading-tight ${
                                                wouldCycle
                                                  ? 'text-[#A0A5AE]'
                                                  : isLinkedFromSource
                                                    ? 'text-[#C43E3E] dark:text-[#E88787]'
                                                    : 'text-[#2D5A7B] dark:text-[#70A6CE]'
                                              }`}
                                            >
                                              {wouldCycle
                                                ? '循環不可'
                                                : isLinkedFromSource
                                                  ? '連動中・解除'
                                                  : 'リンクする'}
                                            </div>
                                          ) : (
                                            (procAssignee || predNames.length > 0) && (
                                              <div className="mt-0.5 flex items-center gap-1 text-[10px] text-[#7C818A] dark:text-[#8E95A0] truncate leading-tight">
                                                {predNames.length > 0 && (
                                                  <Link2 className="w-2.5 h-2.5 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                                                )}
                                                <span className="truncate">
                                                  {procAssignee || predNames[0]}
                                                </span>
                                              </div>
                                            )
                                          )}
                                        </button>

                                        {onSaveAdhocProcess && childProcs.length > 1 && (
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setLinkingProcSource((cur) =>
                                                cur?.adhocId === ev.recordId &&
                                                cur.procId === proc.id
                                                  ? null
                                                  : { adhocId: ev.recordId, procId: proc.id }
                                              );
                                            }}
                                            title={
                                              isLinkSource
                                                ? 'リンク設定を終了'
                                                : 'この工程を先行工程としてリンク設定'
                                            }
                                            aria-label="工程リンク設定"
                                            className={`w-5 h-5 rounded flex items-center justify-center shrink-0 transition-colors ${
                                              isLinkSource
                                                ? 'bg-[#2D5A7B] text-white dark:bg-[#5B96C2] dark:text-[#141517]'
                                                : activePredIds.length > 0
                                                  ? 'text-[#2D5A7B] dark:text-[#70A6CE] hover:bg-[#EDF3F7] dark:hover:bg-[#1E2B36]'
                                                  : 'text-[#9AA0A8] opacity-60 group-hover:opacity-100 hover:text-[#2D5A7B] dark:hover:text-[#70A6CE] hover:bg-[#EAEAE6] dark:hover:bg-[#2C3038]'
                                            }`}
                                          >
                                            <Link2 className="w-3 h-3" />
                                          </button>
                                        )}
                                      </div>

                                      <div
                                        data-gantt-track="true"
                                        className="relative flex-1 flex items-center h-full"
                                        style={{ minWidth: `${ganttMinTimelinePx}px` }}
                                      >
                                        <div className="absolute inset-0 flex pointer-events-none">
                                          {monthGanttDays.map((d) => (
                                            <div
                                              key={d.iso}
                                              style={{ width: `${100 / daysInMonthCount}%` }}
                                              className={`h-full border-r border-[#F0F0EC] dark:border-[#24282E] last:border-r-0 ${
                                                d.iso === todayIso
                                                  ? 'bg-[#2D5A7B]/6 dark:bg-[#5B96C2]/10'
                                                  : d.weekday === 0 || d.weekday === 6
                                                    ? 'bg-[#F4F4F1]/75 dark:bg-[#16181C]/70'
                                                    : ''
                                              }`}
                                            />
                                          ))}
                                        </div>

                                        {todayMonthIndex !== null && (
                                          <div
                                            aria-hidden="true"
                                            style={{
                                              left: `${((todayMonthIndex + 0.5) / daysInMonthCount) * 100}%`,
                                            }}
                                            className="pointer-events-none absolute top-0 bottom-0 z-[4] border-l border-dashed border-[#C43E3E]/65 dark:border-[#E06C6C]/65"
                                          />
                                        )}

                                        {procBar ? (
                                          <div
                                            role="button"
                                            tabIndex={0}
                                            onPointerDown={(e) => {
                                              if (!canEditProc || linkingProcSource) return;
                                              startBarPointerDrag(e, {
                                                kind: 'process',
                                                id: proc.id,
                                                mode: 'move',
                                                originStartDate: procOriginStart,
                                                originEndDate: procOriginEnd,
                                                process: proc,
                                              });
                                            }}
                                            onClick={() => {
                                              if (Date.now() < suppressBarClickUntilRef.current)
                                                return;
                                              if (isLinkTargetMode && linkingProcSource) {
                                                if (!wouldCycle) {
                                                  handleToggleCalendarProcLink(
                                                    ev.recordId,
                                                    linkingProcSource.procId,
                                                    proc
                                                  );
                                                }
                                                return;
                                              }
                                              setActiveEventModal(ev);
                                            }}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter' || e.key === ' ') {
                                                e.preventDefault();
                                                if (isLinkTargetMode && linkingProcSource) {
                                                  if (!wouldCycle) {
                                                    handleToggleCalendarProcLink(
                                                      ev.recordId,
                                                      linkingProcSource.procId,
                                                      proc
                                                    );
                                                  }
                                                  return;
                                                }
                                                setActiveEventModal(ev);
                                              }
                                            }}
                                            title={`[工程] ${proc.workContent} (${normalizeProcessStatus(proc.status)})\n期間: ${procDisplayStart} 〜 ${procDisplayEnd}${procAssignee ? `\n担当: ${procAssignee}` : ''}${predNames.length > 0 ? `\n先行工程リンク: ${predNames.join('、')}` : ''}${proc.memo ? `\nメモ: ${proc.memo}` : ''}${canEditProc ? '\nドラッグで移動 / 左右の端をドラッグで期間伸縮' : ''}`}
                                            style={{
                                              left: `calc(${procBar.leftPct}% + 3px)`,
                                              width: `calc(${procBar.widthPct}% - 6px)`,
                                            }}
                                            className={`group/bar absolute h-7 sm:h-8 rounded flex items-center select-none touch-none transition-shadow ${
                                              isDraggingThisProc
                                                ? 'z-[15] ring-2 ring-[#1C1E21]/40 dark:ring-white/60 shadow-md'
                                                : isCascadingPreview
                                                  ? 'z-[12] ring-2 ring-[#2D5A7B]/75 dark:ring-[#70A6CE]/85 shadow-sm'
                                                  : isLinkSource
                                                    ? 'z-[10] ring-2 ring-[#2D5A7B] dark:ring-[#70A6CE]'
                                                    : 'z-[2]'
                                            } ${
                                              isLinkTargetMode
                                                ? wouldCycle
                                                  ? 'cursor-not-allowed opacity-50'
                                                  : 'cursor-pointer ring-1 ring-dashed ring-[#2D5A7B]/60 dark:ring-[#70A6CE]/70'
                                                : canEditProc
                                                  ? 'cursor-grab active:cursor-grabbing'
                                                  : 'cursor-pointer'
                                            } ${procStyle.barBg} ${procStyle.barText}`}
                                          >
                                            {isDraggingThisProc && (
                                              <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#1C1E21] dark:bg-[#ECEEF0] text-white dark:text-[#141517] text-[10px] font-mono tabular-nums font-semibold whitespace-nowrap shadow z-30">
                                                {procRangeShort}
                                                {procSpanDays > 1 ? ` (${procSpanDays}日)` : ''}
                                                {linkedProcDragPreview.size > 0
                                                  ? ` · 連動${linkedProcDragPreview.size}件`
                                                  : ''}
                                              </div>
                                            )}

                                            {canEditProc && !linkingProcSource && (
                                              <div
                                                onPointerDown={(e) =>
                                                  startBarPointerDrag(e, {
                                                    kind: 'process',
                                                    id: proc.id,
                                                    mode: 'resize-start',
                                                    originStartDate: procOriginStart,
                                                    originEndDate: procOriginEnd,
                                                    process: proc,
                                                  })
                                                }
                                                onClick={(e) => e.stopPropagation()}
                                                title="開始日をドラッグで変更"
                                                className="absolute left-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-10 flex items-center justify-center rounded-l hover:bg-black/15 dark:hover:bg-white/20"
                                              >
                                                <span className="w-0.5 h-3 rounded-full bg-current opacity-0 group-hover/bar:opacity-85 transition-opacity" />
                                              </div>
                                            )}

                                            <div className="flex-1 min-w-0 px-2 flex items-center justify-center gap-1 overflow-hidden pointer-events-none">
                                              <span className="flex-1 min-w-0 text-center text-[11px] sm:text-xs font-medium truncate">
                                                {procBar.spanDays >= 2
                                                  ? `${proc.workContent} (${normalizeProcessStatus(proc.status)})`
                                                  : normalizeProcessStatus(proc.status)}
                                              </span>
                                            </div>

                                            {canEditProc && !linkingProcSource && (
                                              <div
                                                onPointerDown={(e) =>
                                                  startBarPointerDrag(e, {
                                                    kind: 'process',
                                                    id: proc.id,
                                                    mode: 'resize-end',
                                                    originStartDate: procOriginStart,
                                                    originEndDate: procOriginEnd,
                                                    process: proc,
                                                  })
                                                }
                                                onClick={(e) => e.stopPropagation()}
                                                title="終了日をドラッグで変更"
                                                className="absolute right-0 top-0 bottom-0 w-2.5 cursor-ew-resize z-10 flex items-center justify-center rounded-r hover:bg-black/15 dark:hover:bg-white/20"
                                              >
                                                <span className="w-0.5 h-3 rounded-full bg-current opacity-0 group-hover/bar:opacity-85 transition-opacity" />
                                              </div>
                                            )}
                                          </div>
                                        ) : (
                                          <span className="relative z-[2] ml-2.5 text-[11px] text-[#8E95A0]">
                                            月外（{procDisplayStart || '日程未設定'}）
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          );
                        })()}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
      </section>

      {/* MODAL 1: Day Agenda / Upcoming 14-Day Modal (z-40) */}
      {dayModalDate && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="カレンダー予定詳細"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDayModalDate(null);
          }}
        >
          <div className="w-full max-w-xl max-h-[85dvh] rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] shadow-2xl overflow-hidden flex flex-col">
            {/* Modal Header */}
            <div className="shrink-0 px-4 py-3 bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Calendar className="w-4 h-4 text-[#2D5A7B] dark:text-[#70A6CE] shrink-0" />
                  {dayModalTab === 'day' ? (
                    <div className="flex items-center gap-1 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleStepDayModal(-1)}
                        aria-label="前日"
                        className="w-7 h-7 rounded border border-[#E0E0DB] dark:border-[#323740] bg-white dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] shrink-0"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <h2 className="text-sm font-bold text-[#1C1E21] dark:text-[#ECEEF0] font-mono tabular-nums px-1 truncate">
                        {formatJapaneseDayHeading(dayModalDate)}
                      </h2>
                      <button
                        type="button"
                        onClick={() => handleStepDayModal(1)}
                        aria-label="翌日"
                        className="w-7 h-7 rounded border border-[#E0E0DB] dark:border-[#323740] bg-white dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] shrink-0"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <h2 className="text-sm font-bold text-[#1C1E21] dark:text-[#ECEEF0] truncate">
                      今後14日間の予定・担当
                    </h2>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setDayModalDate(null)}
                  aria-label="閉じる"
                  className="w-8 h-8 rounded-md hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Tab Switcher */}
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center p-0.5 rounded-md bg-[#EAEAE6] dark:bg-[#24272C]">
                  <button
                    type="button"
                    onClick={() => setDayModalTab('day')}
                    className={`h-7 px-3 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                      dayModalTab === 'day'
                        ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] font-semibold'
                        : 'text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white'
                    }`}
                  >
                    選択日の予定 ({modalDateEvents.length}件)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDayModalTab('upcoming')}
                    className={`h-7 px-3 rounded text-xs font-medium transition-colors whitespace-nowrap ${
                      dayModalTab === 'upcoming'
                        ? 'bg-white dark:bg-[#1C1E22] text-[#1C1E21] dark:text-[#ECEEF0] font-semibold'
                        : 'text-[#5A5E66] dark:text-[#A6ACB5] hover:text-[#1C1E21] dark:hover:text-white'
                    }`}
                  >
                    今後14日間 ({upcomingEvents.length}件)
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setDayModalDate(null);
                    onNewMaintenance();
                  }}
                  className="h-7 px-2.5 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Wrench className="w-3 h-3" />
                  <span>整備を登録</span>
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto">
              {dayModalTab === 'day' ? (
                modalDateEvents.length === 0 ? (
                  <div className="px-4 py-10 text-center space-y-3">
                    <p className="text-xs text-[#7C818A] dark:text-[#8E95A0]">
                      この日の整備・点検予定はありません
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setDayModalDate(null);
                          onNewMaintenance();
                        }}
                        className="h-8 px-3 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5"
                      >
                        <Wrench className="w-3.5 h-3.5 text-[#2D5A7B] dark:text-[#70A6CE]" />
                        <span>整備を登録</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDayModalDate(null);
                          onOpenSection('vessels', 'inspection');
                        }}
                        className="h-8 px-3 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5 text-[#2B6B4B] dark:text-[#5FB085]" />
                        <span>点検記録</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDayModalDate(null);
                          onOpenSection('other', 'list');
                        }}
                        className="h-8 px-3 rounded-md border border-[#E0E0DB] dark:border-[#323740] bg-[#FAFAF8] dark:bg-[#24272C] hover:bg-[#EAEAE6] dark:hover:bg-[#2E323A] text-xs font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1.5"
                      >
                        <MoreHorizontal className="w-3.5 h-3.5 text-[#5A5E66] dark:text-[#A6ACB5]" />
                        <span>他設備</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                    {modalDateEvents.map(renderEventRowInModal)}
                  </div>
                )
              ) : upcomingEvents.length === 0 ? (
                <div className="px-4 py-10 text-center text-xs text-[#7C818A] dark:text-[#8E95A0]">
                  今後14日間の予定は登録されていません
                </div>
              ) : (
                <div className="divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                  {upcomingEvents.map(renderEventRowInModal)}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: Individual Event Detail Modal (z-50) */}
      {resolvedActiveEvent && (() => {
        const ev = resolvedActiveEvent;
        const style = KIND_STYLE[ev.kind];
        const adhocItem = ev.sourceType === 'adhoc' ? adhocById.get(ev.recordId) : undefined;
        const inspDetail =
          ev.sourceType === 'inspectionLogDetail'
            ? inspectionLogDetailById.get(ev.recordId)
            : undefined;
        const inspLog =
          ev.sourceType === 'inspectionLog'
            ? inspectionLogById.get(ev.recordId)
            : inspDetail
              ? inspectionLogById.get(inspDetail.inspectionLogId)
              : undefined;
        const inspLogChildren = inspLog
          ? inspectionLogDetails.filter(
              (d) => !d.hidden && d.inspectionLogId === inspLog.id
            )
          : [];
        const assetItem = ev.sourceType === 'assetDue' ? assetById.get(ev.recordId) : undefined;
        const facilityItem =
          ev.sourceType === 'facilityCheck' ? facilityById.get(ev.recordId) : undefined;
        const fixtureItem =
          ev.sourceType === 'fixtureCheck' ? fixtureById.get(ev.recordId) : undefined;
        const otherItem =
          ev.sourceType === 'otherNextCheck' || ev.sourceType === 'otherLastCheck'
            ? otherById.get(ev.recordId)
            : undefined;

        const dateLabel =
          ev.startDate === ev.endDate
            ? formatJapaneseDayHeading(ev.startDate)
            : `${formatShortDate(ev.startDate)} 〜 ${formatShortDate(ev.endDate)}`;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`${ev.title} の予定詳細`}
            onClick={(e) => {
              if (e.target === e.currentTarget) setActiveEventModal(null);
            }}
          >
            <div className="w-full max-w-3xl max-h-[88dvh] rounded-xl bg-white dark:bg-[#1C1E22] border border-[#E0E0DB] dark:border-[#2D3138] shadow-2xl overflow-hidden flex flex-col">
              {/* Header */}
              <div className="shrink-0 px-4 sm:px-5 py-3 bg-[#FAFAF8] dark:bg-[#181A1E] border-b border-[#E0E0DB] dark:border-[#2D3138] flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <TargetAvatar target={ev.target} fallbackCategory={ev.category} size="sm" />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#7C818A] dark:text-[#8E95A0]">
                      <span className={`font-semibold ${style.labelClass}`}>{ev.kindLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{ev.category}</span>
                      {ev.status && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
                            {ev.status}
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-[#1C1E21] dark:text-[#ECEEF0] leading-snug break-words">
                      {ev.title}
                    </h2>
                    <div className="text-xs font-mono tabular-nums text-[#5A5E66] dark:text-[#A6ACB5] inline-flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#7C818A]" />
                      <span>{dateLabel}</span>
                      {ev.plannedWorkDays !== undefined && (
                        <span>（予定 {ev.plannedWorkDays}日）</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveEventModal(null);
                      setDayModalDate(null);
                      if (adhocItem && onEditAdhoc) {
                        onEditAdhoc(adhocItem);
                        return;
                      }
                      if (inspLog && onEditInspectionLog) {
                        onEditInspectionLog(inspLog);
                        return;
                      }
                      if (assetItem && onEditAsset) {
                        onEditAsset(assetItem);
                        return;
                      }
                      ev.onClick();
                    }}
                    className="h-8 px-2.5 sm:px-3 rounded-md bg-[#2D5A7B] hover:bg-[#234763] dark:bg-[#5B96C2] dark:hover:bg-[#70A6CE] text-white dark:text-[#141517] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>編集</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveEventModal(null)}
                    aria-label="閉じる"
                    className="w-8 h-8 rounded-md hover:bg-[#EAEAE6] dark:hover:bg-[#24272C] flex items-center justify-center text-[#5A5E66] dark:text-[#A6ACB5] shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
                {/* 1. Adhoc Maintenance full summary + interactive 整備工程 Gantt */}
                {adhocItem && (
                  <>
                    <div className="rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] divide-y divide-[#ECECE8] dark:divide-[#262A31] text-xs">
                      <div className="p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">整備箇所</div>
                          <div className="mt-0.5 font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
                            {adhocItem.location || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">整備場所</div>
                          <div className="mt-0.5 font-medium text-[#1C1E21] dark:text-[#ECEEF0] inline-flex items-center gap-1">
                            {adhocItem.maintenancePlace ? (
                              <>
                                <MapPin className="w-3 h-3 text-[#7C818A] shrink-0" />
                                <span>{adhocItem.maintenancePlace}</span>
                              </>
                            ) : (
                              '—'
                            )}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">発見日</div>
                          <div className="mt-0.5 font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                            {adhocItem.foundDate ? formatShortDate(adhocItem.foundDate) : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">完了日</div>
                          <div className="mt-0.5 font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                            {adhocItem.completedDate ? formatShortDate(adhocItem.completedDate) : '—'}
                          </div>
                        </div>
                      </div>

                      <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">担当</div>
                          <div className="mt-1">
                            <StaffChips
                              staff={staff}
                              staffId={adhocItem.assigneeStaffId}
                              names={adhocItem.assignee}
                              variant="assignee"
                              size="xs"
                              empty={<span className="text-[#A0A5AE]">—</span>}
                            />
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">確認者</div>
                          <div className="mt-1">
                            <StaffChips
                              staff={staff}
                              staffId={adhocItem.reviewerStaffId}
                              names={adhocItem.reviewer}
                              variant="reviewer"
                              size="xs"
                              empty={<span className="text-[#A0A5AE]">—</span>}
                            />
                          </div>
                        </div>
                      </div>

                      {(adhocItem.condition || adhocItem.findings || adhocItem.workContent || adhocItem.remarks) && (
                        <div className="p-3.5 space-y-2.5">
                          {(adhocItem.condition || adhocItem.findings) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              {adhocItem.condition && (
                                <div>
                                  <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                                    状態
                                  </div>
                                  <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap">
                                    {adhocItem.condition}
                                  </div>
                                </div>
                              )}
                              {adhocItem.findings && (
                                <div>
                                  <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                                    所見
                                  </div>
                                  <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap">
                                    {adhocItem.findings}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                          {adhocItem.workContent && (
                            <div>
                              <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                                整備内容
                              </div>
                              <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0] whitespace-pre-wrap leading-relaxed">
                                {adhocItem.workContent}
                              </div>
                            </div>
                          )}
                          {adhocItem.remarks && (
                            <div>
                              <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                                備考
                              </div>
                              <div className="mt-0.5 text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap leading-relaxed">
                                {adhocItem.remarks}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Interactive Child 整備工程 Gantt directly inside Calendar Detail Modal */}
                    <MaintenanceGanttSection
                      parentItem={adhocItem}
                      processes={adhocMaintenanceProcesses}
                      staff={staff}
                      canViewHidden={canViewHidden}
                      onSaveProcess={onSaveAdhocProcess}
                      onDeleteProcess={onDeleteAdhocProcess}
                      onModalOpenChange={setIsProcessEditorOpen}
                    />
                  </>
                )}

                {/* 2. Inspection Log / Planned Maintenance Detail */}
                {inspLog && (
                  <div className="space-y-3 text-xs">
                    <div className="rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] p-3.5 space-y-2.5">
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">点検種別</div>
                          <div className="mt-0.5 font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
                            {inspLog.setType || '点検'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">点検日</div>
                          <div className="mt-0.5 font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                            {inspLog.date ? formatShortDate(inspLog.date) : '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">担当</div>
                          <div className="mt-0.5">
                            <StaffChips
                              staff={staff}
                              staffId={inspLog.staffId}
                              names={inspLog.assignee}
                              variant="assignee"
                              size="xs"
                              empty={<span className="text-[#A0A5AE]">—</span>}
                            />
                          </div>
                        </div>
                      </div>
                      {inspLog.remarks && (
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">備考</div>
                          <div className="mt-0.5 text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap">
                            {inspLog.remarks}
                          </div>
                        </div>
                      )}
                    </div>

                    {inspLogChildren.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-[#5A5E66] dark:text-[#A6ACB5]">
                          点検詳細 ({inspLogChildren.length}件)
                        </div>
                        <div className="rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] divide-y divide-[#ECECE8] dark:divide-[#262A31]">
                          {inspLogChildren.map((det) => (
                            <div key={det.id} className="px-3.5 py-2.5 space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-[#1C1E21] dark:text-[#ECEEF0]">
                                  {det.title || '点検項目'}
                                </span>
                                {det.result && (
                                  <span className="text-[11px] font-semibold text-[#2D5A7B] dark:text-[#70A6CE]">
                                    {det.result}
                                  </span>
                                )}
                              </div>
                              {(det.condition || det.work || det.remarks) && (
                                <div className="text-[11px] text-[#5A5E66] dark:text-[#A6ACB5]">
                                  {[det.condition, det.work, det.remarks].filter(Boolean).join(' / ')}
                                </div>
                              )}
                              {det.plannedMaintenanceDate && (
                                <div className="text-[10px] font-mono tabular-nums text-[#7C818A]">
                                  整備予定: {formatShortDate(det.plannedMaintenanceDate)}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* 3. Asset Due / Facility / Fixture / Other Item Summary */}
                {!adhocItem && !inspLog && (
                  <div className="rounded-lg border border-[#E0E0DB] dark:border-[#2D3138] p-3.5 space-y-2.5 text-xs">
                    {assetItem && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">登録番号</div>
                          <div className="mt-0.5 font-mono tabular-nums text-[#1C1E21] dark:text-[#ECEEF0]">
                            {assetItem.registrationNo || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">型式</div>
                          <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                            {assetItem.model || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">
                            {getInspectionLabel(assetItem.category)}期限
                          </div>
                          <div className="mt-0.5 font-mono tabular-nums font-semibold text-[#C43E3E] dark:text-[#E06C6C]">
                            {assetItem.nextInspectionDate || '—'}
                          </div>
                        </div>
                        {assetItem.memo && (
                          <div className="col-span-full">
                            <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">メモ</div>
                            <div className="mt-0.5 text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap">
                              {assetItem.memo}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {(facilityItem || otherItem) && (() => {
                      const rec = facilityItem || otherItem!;
                      return (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                          <div>
                            <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">区分</div>
                            <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                              {rec.category || '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">場所</div>
                            <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                              {rec.location || '—'}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">管理担当</div>
                            <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                              {rec.manager || '—'}
                            </div>
                          </div>
                          {rec.remarks && (
                            <div className="col-span-full">
                              <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">備考</div>
                              <div className="mt-0.5 text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap">
                                {rec.remarks}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {fixtureItem && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">区分</div>
                          <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                            {fixtureItem.category || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">設置場所</div>
                          <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                            {fixtureItem.location || '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">状態</div>
                          <div className="mt-0.5 text-[#1C1E21] dark:text-[#ECEEF0]">
                            {fixtureItem.condition || '—'}
                          </div>
                        </div>
                        {fixtureItem.remarks && (
                          <div className="col-span-full">
                            <div className="text-[10px] text-[#7C818A] dark:text-[#8E95A0]">備考</div>
                            <div className="mt-0.5 text-[#5A5E66] dark:text-[#A6ACB5] whitespace-pre-wrap">
                              {fixtureItem.remarks}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </main>
  );
};

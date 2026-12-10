import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarHeart,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  EyeOff,
  Lock,
  Minus,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { ChatWallpaperId, getChatTheme } from '../lib/chatThemes';
import { useBackHandler } from '../lib/backNavigation';

const STORAGE_KEY_PREFIX = 'fdc_private_cycle_tracker_';
const DEFAULT_CYCLE_LENGTH = 28;
const MIN_CYCLE_LENGTH = 21;
const MAX_CYCLE_LENGTH = 40;
const DEFAULT_PERIOD_DURATION = 5;
const MIN_PERIOD_DURATION = 2;
const MAX_PERIOD_DURATION = 10;

export interface CycleHistoryEntry {
  id: string;
  startDate: string; // YYYY-MM-DD
  endDate: string | null; // YYYY-MM-DD
  durationDays: number;
  cycleLengthDays?: number;
  loggedAt: string;
}

export interface CycleTrackerLocalState {
  lastPeriodStartDate: string;
  lastPeriodEndDate: string;
  averageCycleLength: number;
  periodDuration: number;
  privacyBlur: boolean;
  history: CycleHistoryEntry[];
  updatedAt: string;
}

interface PrivateCycleTrackerModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string | null;
  wallpaperId?: ChatWallpaperId;
  onNotifyToast?: (message: string) => void;
}

function getStorageKey(userId: string | null): string {
  return `${STORAGE_KEY_PREFIX}${userId || 'local_user'}`;
}

function getTodayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseLocalIso(iso: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
}

function toLocalIso(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysLocal(iso: string, days: number): string {
  const dt = parseLocalIso(iso);
  if (!dt) return iso;
  dt.setDate(dt.getDate() + days);
  return toLocalIso(dt);
}

function diffDaysLocal(fromIso: string, toIso: string): number {
  const a = parseLocalIso(fromIso);
  const b = parseLocalIso(toIso);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

function formatReadableDate(iso: string): string {
  const dt = parseLocalIso(iso);
  if (!dt) return iso;
  return dt.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatShortMonthDay(iso: string): string {
  const dt = parseLocalIso(iso);
  if (!dt) return iso;
  return dt.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function createEmptyCycleState(): CycleTrackerLocalState {
  return {
    lastPeriodStartDate: '',
    lastPeriodEndDate: '',
    averageCycleLength: DEFAULT_CYCLE_LENGTH,
    periodDuration: DEFAULT_PERIOD_DURATION,
    privacyBlur: false,
    history: [],
    updatedAt: new Date().toISOString(),
  };
}

function loadLocalCycleState(userId: string | null): CycleTrackerLocalState {
  if (typeof window === 'undefined') return createEmptyCycleState();
  try {
    const raw = window.localStorage.getItem(getStorageKey(userId));
    if (!raw) return createEmptyCycleState();
    const parsed = JSON.parse(raw) as Partial<CycleTrackerLocalState>;
    const start =
      typeof parsed.lastPeriodStartDate === 'string' &&
      parseLocalIso(parsed.lastPeriodStartDate)
        ? parsed.lastPeriodStartDate
        : '';
    const end =
      typeof parsed.lastPeriodEndDate === 'string' &&
      parseLocalIso(parsed.lastPeriodEndDate)
        ? parsed.lastPeriodEndDate
        : '';
    const history = Array.isArray(parsed.history)
      ? parsed.history
          .filter(
            (h): h is CycleHistoryEntry =>
              Boolean(
                h &&
                  typeof h.id === 'string' &&
                  typeof h.startDate === 'string' &&
                  parseLocalIso(h.startDate)
              )
          )
          .slice(0, 36)
      : [];

    return {
      lastPeriodStartDate: start,
      lastPeriodEndDate: end,
      averageCycleLength: clamp(
        Number(parsed.averageCycleLength ?? DEFAULT_CYCLE_LENGTH),
        MIN_CYCLE_LENGTH,
        MAX_CYCLE_LENGTH
      ),
      periodDuration: clamp(
        Number(parsed.periodDuration ?? DEFAULT_PERIOD_DURATION),
        MIN_PERIOD_DURATION,
        MAX_PERIOD_DURATION
      ),
      privacyBlur: Boolean(parsed.privacyBlur),
      history,
      updatedAt:
        typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : new Date().toISOString(),
    };
  } catch {
    return createEmptyCycleState();
  }
}

function saveLocalCycleState(
  userId: string | null,
  state: CycleTrackerLocalState
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getStorageKey(userId), JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCycleSummaryBadgeForLocalStorage(userId: string | null): {
  hasData: boolean;
  privacyBlur: boolean;
  countdownLabel: string | null;
} {
  const st = loadLocalCycleState(userId);
  if (!st.lastPeriodStartDate) {
    return {
      hasData: false,
      privacyBlur: st.privacyBlur,
      countdownLabel: null,
    };
  }
  const todayIso = getTodayLocalIso();
  const nextStart = addDaysLocal(st.lastPeriodStartDate, st.averageCycleLength);
  const diff = diffDaysLocal(todayIso, nextStart);
  const countdownLabel =
    diff > 1
      ? `Next in ${diff}d`
      : diff === 1
        ? 'Next tomorrow'
        : diff === 0
          ? 'Expected today'
          : `${Math.abs(diff)}d past due`;
  return {
    hasData: true,
    privacyBlur: st.privacyBlur,
    countdownLabel,
  };
}

interface ForecastCycle {
  cycleIndex: number;
  monthLabel: string;
  periodStart: string;
  periodEnd: string;
  ovulationDate: string;
  fertileStart: string;
  fertileEnd: string;
  daysUntilStart: number;
}

export const PrivateCycleTrackerModal: React.FC<
  PrivateCycleTrackerModalProps
> = ({
  isOpen,
  onClose,
  userId,
  wallpaperId = 'masjid_emerald',
  onNotifyToast,
}) => {
  useBackHandler(isOpen, onClose);

  const activeTheme = getChatTheme(wallpaperId);
  const todayIso = getTodayLocalIso();

  const [state, setState] = useState<CycleTrackerLocalState>(() =>
    loadLocalCycleState(userId)
  );
  const [confirmClear, setConfirmClear] = useState(false);

  const initialCalDate = useMemo(() => new Date(), []);
  const [calendarYear, setCalendarYear] = useState(() =>
    initialCalDate.getFullYear()
  );
  const [calendarMonth, setCalendarMonth] = useState(() =>
    initialCalDate.getMonth()
  );

  // Reload whenever userId changes or modal opens
  useEffect(() => {
    if (!isOpen) return;
    const loaded = loadLocalCycleState(userId);
    setState(loaded);
    setConfirmClear(false);
    const now = new Date();
    setCalendarYear(now.getFullYear());
    setCalendarMonth(now.getMonth());
  }, [isOpen, userId]);

  const updateAndPersist = (
    updater: (prev: CycleTrackerLocalState) => CycleTrackerLocalState
  ) => {
    setState((prev) => {
      const next = {
        ...updater(prev),
        updatedAt: new Date().toISOString(),
      };
      saveLocalCycleState(userId, next);
      return next;
    });
  };

  // Smart predictions from lastPeriodStartDate + averageCycleLength + periodDuration
  const prediction = useMemo(() => {
    if (!state.lastPeriodStartDate || !parseLocalIso(state.lastPeriodStartDate)) {
      return null;
    }

    const start = state.lastPeriodStartDate;
    const cycleLen = state.averageCycleLength;
    const duration = state.periodDuration;

    const effectiveEnd =
      state.lastPeriodEndDate &&
      parseLocalIso(state.lastPeriodEndDate) &&
      state.lastPeriodEndDate >= start
        ? state.lastPeriodEndDate
        : addDaysLocal(start, duration - 1);

    const daysSinceStart = diffDaysLocal(start, todayIso);
    const isOngoingToday =
      daysSinceStart >= 0 &&
      (state.lastPeriodEndDate
        ? todayIso <= effectiveEnd
        : daysSinceStart < duration);

    const nextPeriodStart = addDaysLocal(start, cycleLen);
    const nextPeriodEnd = addDaysLocal(nextPeriodStart, duration - 1);
    const daysRemaining = diffDaysLocal(todayIso, nextPeriodStart);

    // Luteal phase ~14 days before next expected period
    const ovulationDate = addDaysLocal(nextPeriodStart, -14);
    const fertileStart = addDaysLocal(ovulationDate, -4);
    const fertileEnd = addDaysLocal(ovulationDate, 1);

    const inOvulationWindowToday =
      todayIso >= fertileStart && todayIso <= fertileEnd;

    let countdownTitle = '';
    if (isOngoingToday) {
      countdownTitle = `Day ${daysSinceStart + 1} of Period`;
    } else if (daysRemaining > 1) {
      countdownTitle = `Next cycle in ${daysRemaining} days`;
    } else if (daysRemaining === 1) {
      countdownTitle = 'Next cycle in 1 day (Tomorrow)';
    } else if (daysRemaining === 0) {
      countdownTitle = 'Next cycle expected today';
    } else {
      const overdue = Math.abs(daysRemaining);
      countdownTitle = `${overdue} day${overdue === 1 ? '' : 's'} overdue`;
    }

    const upcoming3Months: ForecastCycle[] = [1, 2, 3].map((idx) => {
      const pStart = addDaysLocal(start, cycleLen * idx);
      const pEnd = addDaysLocal(pStart, duration - 1);
      const ovDate = addDaysLocal(pStart, -14);
      const fStart = addDaysLocal(ovDate, -4);
      const fEnd = addDaysLocal(ovDate, 1);
      const dt = parseLocalIso(pStart);
      const monthLabel = dt
        ? dt.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
        : '';
      return {
        cycleIndex: idx,
        monthLabel,
        periodStart: pStart,
        periodEnd: pEnd,
        ovulationDate: ovDate,
        fertileStart: fStart,
        fertileEnd: fEnd,
        daysUntilStart: diffDaysLocal(todayIso, pStart),
      };
    });

    return {
      effectiveEnd,
      isOngoingToday,
      currentPeriodDay: daysSinceStart + 1,
      nextPeriodStart,
      nextPeriodEnd,
      daysRemaining,
      countdownTitle,
      ovulationDate,
      fertileStart,
      fertileEnd,
      inOvulationWindowToday,
      upcoming3Months,
    };
  }, [
    state.lastPeriodStartDate,
    state.lastPeriodEndDate,
    state.averageCycleLength,
    state.periodDuration,
    todayIso,
  ]);

  // Precompute day highlight sets for the visual monthly calendar
  const calendarDaySets = useMemo(() => {
    const loggedPeriodDays = new Set<string>();
    const predictedPeriodDays = new Set<string>();
    const fertileDays = new Set<string>();
    const ovulationPeakDays = new Set<string>();

    // Mark historical logged cycles
    for (const h of state.history) {
      const days = clamp(h.durationDays || state.periodDuration, 1, 14);
      for (let i = 0; i < days; i += 1) {
        loggedPeriodDays.add(addDaysLocal(h.startDate, i));
      }
    }

    // Mark current last period
    if (state.lastPeriodStartDate) {
      const span =
        state.lastPeriodEndDate &&
        state.lastPeriodEndDate >= state.lastPeriodStartDate
          ? clamp(
              diffDaysLocal(state.lastPeriodStartDate, state.lastPeriodEndDate) +
                1,
              1,
              14
            )
          : state.periodDuration;
      for (let i = 0; i < span; i += 1) {
        loggedPeriodDays.add(addDaysLocal(state.lastPeriodStartDate, i));
      }
    }

    // Mark upcoming 3-month predicted periods + ovulation windows
    if (prediction) {
      for (const cycle of prediction.upcoming3Months) {
        for (let i = 0; i < state.periodDuration; i += 1) {
          predictedPeriodDays.add(addDaysLocal(cycle.periodStart, i));
        }
        for (let i = -4; i <= 1; i += 1) {
          fertileDays.add(addDaysLocal(cycle.ovulationDate, i));
        }
        ovulationPeakDays.add(cycle.ovulationDate);
      }
    }

    return {
      loggedPeriodDays,
      predictedPeriodDays,
      fertileDays,
      ovulationPeakDays,
    };
  }, [
    state.history,
    state.lastPeriodStartDate,
    state.lastPeriodEndDate,
    state.periodDuration,
    prediction,
  ]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(calendarYear, calendarMonth, 1);
    const startWeekday = firstDay.getDay(); // 0=Sun..6=Sat
    const daysInMonth = new Date(calendarYear, calendarMonth + 1, 0).getDate();
    const cells: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < startWeekday; i += 1) {
      cells.push(null);
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      const dt = new Date(calendarYear, calendarMonth, d);
      cells.push({ iso: toLocalIso(dt), day: d });
    }
    return cells;
  }, [calendarYear, calendarMonth]);

  const monthHeading = useMemo(() => {
    return new Date(calendarYear, calendarMonth, 1).toLocaleDateString(
      undefined,
      { month: 'long', year: 'numeric' }
    );
  }, [calendarYear, calendarMonth]);

  if (!isOpen) return null;

  const handleStartDateChange = (newStart: string) => {
    updateAndPersist((prev) => {
      if (!newStart) {
        return { ...prev, lastPeriodStartDate: '', lastPeriodEndDate: '' };
      }
      let nextEnd = prev.lastPeriodEndDate;
      let nextDuration = prev.periodDuration;
      if (nextEnd) {
        const diff = diffDaysLocal(newStart, nextEnd);
        if (diff < 0 || diff > 13) {
          nextEnd = '';
        } else {
          nextDuration = clamp(diff + 1, MIN_PERIOD_DURATION, MAX_PERIOD_DURATION);
        }
      }
      const existingIdx = prev.history.findIndex((h) => h.startDate === newStart);
      let nextHistory = [...prev.history];
      if (existingIdx >= 0) {
        nextHistory[existingIdx] = {
          ...nextHistory[existingIdx],
          endDate: nextEnd || null,
          durationDays: nextDuration,
        };
      } else {
        const previousNewest = prev.history[0];
        const gap =
          previousNewest && previousNewest.startDate < newStart
            ? diffDaysLocal(previousNewest.startDate, newStart)
            : undefined;
        nextHistory = [
          {
            id: `cyc_${newStart}`,
            startDate: newStart,
            endDate: nextEnd || null,
            durationDays: nextDuration,
            cycleLengthDays:
              gap && gap >= 15 && gap <= 60 ? gap : undefined,
            loggedAt: new Date().toISOString(),
          },
          ...nextHistory,
        ].slice(0, 36);
      }
      nextHistory.sort((a, b) => b.startDate.localeCompare(a.startDate));
      return {
        ...prev,
        lastPeriodStartDate: newStart,
        lastPeriodEndDate: nextEnd,
        periodDuration: nextDuration,
        history: nextHistory,
      };
    });
  };

  const handleEndDateChange = (newEnd: string) => {
    updateAndPersist((prev) => {
      if (!newEnd) {
        return { ...prev, lastPeriodEndDate: '' };
      }
      if (!prev.lastPeriodStartDate) {
        const autoStart = addDaysLocal(newEnd, -(prev.periodDuration - 1));
        const entry: CycleHistoryEntry = {
          id: `cyc_${autoStart}`,
          startDate: autoStart,
          endDate: newEnd,
          durationDays: prev.periodDuration,
          loggedAt: new Date().toISOString(),
        };
        return {
          ...prev,
          lastPeriodStartDate: autoStart,
          lastPeriodEndDate: newEnd,
          history: [entry, ...prev.history.filter((h) => h.startDate !== autoStart)].slice(0, 36),
        };
      }
      const span = diffDaysLocal(prev.lastPeriodStartDate, newEnd) + 1;
      if (span < 1) {
        onNotifyToast?.('End date cannot be earlier than start date.');
        return prev;
      }
      const nextDuration = clamp(span, MIN_PERIOD_DURATION, MAX_PERIOD_DURATION);
      const nextHistory = prev.history.map((h) =>
        h.startDate === prev.lastPeriodStartDate
          ? { ...h, endDate: newEnd, durationDays: span }
          : h
      );
      return {
        ...prev,
        lastPeriodEndDate: newEnd,
        periodDuration: nextDuration,
        history: nextHistory,
      };
    });
  };

  const handlePeriodStartedToday = () => {
    updateAndPersist((prev) => {
      const existingToday = prev.history.find((h) => h.startDate === todayIso);
      const prevStart =
        prev.lastPeriodStartDate && prev.lastPeriodStartDate < todayIso
          ? prev.lastPeriodStartDate
          : prev.history.find((h) => h.startDate < todayIso)?.startDate;

      const measuredCycle = prevStart ? diffDaysLocal(prevStart, todayIso) : 0;
      const updatedCycleLength =
        measuredCycle >= MIN_CYCLE_LENGTH && measuredCycle <= MAX_CYCLE_LENGTH
          ? measuredCycle
          : prev.averageCycleLength;

      const entry: CycleHistoryEntry = existingToday
        ? { ...existingToday, endDate: null, loggedAt: new Date().toISOString() }
        : {
            id: `cyc_${todayIso}`,
            startDate: todayIso,
            endDate: null,
            durationDays: prev.periodDuration,
            cycleLengthDays:
              measuredCycle >= 15 && measuredCycle <= 60
                ? measuredCycle
                : undefined,
            loggedAt: new Date().toISOString(),
          };

      const nextHistory = [
        entry,
        ...prev.history.filter((h) => h.startDate !== todayIso),
      ]
        .sort((a, b) => b.startDate.localeCompare(a.startDate))
        .slice(0, 36);

      return {
        ...prev,
        lastPeriodStartDate: todayIso,
        lastPeriodEndDate: '',
        averageCycleLength: updatedCycleLength,
        history: nextHistory,
      };
    });
    const now = new Date();
    setCalendarYear(now.getFullYear());
    setCalendarMonth(now.getMonth());
    onNotifyToast?.('Logged Period Started Today (saved on your phone only).');
  };

  const handlePeriodEndedToday = () => {
    updateAndPersist((prev) => {
      let start = prev.lastPeriodStartDate;
      if (!start || start > todayIso) {
        start = addDaysLocal(todayIso, -(prev.periodDuration - 1));
      }
      const span = clamp(diffDaysLocal(start, todayIso) + 1, 1, 14);
      const nextDuration = clamp(span, MIN_PERIOD_DURATION, MAX_PERIOD_DURATION);
      const hasEntry = prev.history.some((h) => h.startDate === start);
      const nextHistory = hasEntry
        ? prev.history.map((h) =>
            h.startDate === start
              ? { ...h, endDate: todayIso, durationDays: span }
              : h
          )
        : [
            {
              id: `cyc_${start}`,
              startDate: start,
              endDate: todayIso,
              durationDays: span,
              loggedAt: new Date().toISOString(),
            },
            ...prev.history,
          ]
            .sort((a, b) => b.startDate.localeCompare(a.startDate))
            .slice(0, 36);

      return {
        ...prev,
        lastPeriodStartDate: start,
        lastPeriodEndDate: todayIso,
        periodDuration: nextDuration,
        history: nextHistory,
      };
    });
    onNotifyToast?.('Logged Period Ended Today (saved on your phone only).');
  };

  const handleDeleteHistoryItem = (id: string) => {
    updateAndPersist((prev) => {
      const nextHistory = prev.history.filter((h) => h.id !== id);
      const latest = nextHistory[0];
      return {
        ...prev,
        lastPeriodStartDate: latest ? latest.startDate : '',
        lastPeriodEndDate: latest?.endDate || '',
        history: nextHistory,
      };
    });
  };

  const handleClearAllLocalData = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    const fresh = createEmptyCycleState();
    saveLocalCycleState(userId, fresh);
    setState(fresh);
    setConfirmClear(false);
    onNotifyToast?.('All private cycle history cleared from this device.');
  };

  const shiftCalendarMonth = (delta: number) => {
    const dt = new Date(calendarYear, calendarMonth + delta, 1);
    setCalendarYear(dt.getFullYear());
    setCalendarMonth(dt.getMonth());
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Private Period and Cycle Calculator"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 pt-safe-header sm:p-4"
    >
      <div
        className={`w-full sm:max-w-xl rounded-t-3xl sm:rounded-3xl border ${activeTheme.modalSurfaceClass} shadow-2xl max-h-[92vh] flex flex-col overflow-hidden`}
      >
        {/* Mobile sheet drag handle */}
        <div
          className={`sm:hidden w-10 h-1.5 rounded-full mx-auto mt-3 shrink-0 ${
            activeTheme.isDark ? 'bg-white/25' : 'bg-black/15'
          }`}
        />

        {/* Header */}
        <div
          className={`px-5 py-4 border-b ${activeTheme.sidebarSectionBorderClass} flex items-center justify-between gap-2.5 shrink-0`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-500/12 border border-rose-500/25 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <CalendarHeart className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                className={`font-serif text-base sm:text-lg font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}
              >
                Private Cycle Calculator
              </h2>
              <p
                className={`text-[11px] flex items-center gap-1 ${activeTheme.sidebarMutedTextClass} truncate`}
              >
                <Lock className="w-3 h-3 shrink-0 text-emerald-600" />
                <span>100% Phone-Only · Zero Cloud Storage</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                updateAndPersist((prev) => ({
                  ...prev,
                  privacyBlur: !prev.privacyBlur,
                }))
              }
              aria-pressed={state.privacyBlur}
              aria-label={
                state.privacyBlur
                  ? 'Reveal private cycle details'
                  : 'Blur and hide cycle details'
              }
              title={
                state.privacyBlur
                  ? 'Reveal private details'
                  : 'Privacy Blur / Hide'
              }
              className={`min-h-[38px] px-2.5 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                state.privacyBlur
                  ? 'bg-rose-600 text-white border-rose-600'
                  : `${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} ${activeTheme.sidebarPrimaryTextClass} ${activeTheme.floatingHoverClass}`
              }`}
            >
              {state.privacyBlur ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Reveal</span>
                </>
              ) : (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Hide</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Private Cycle Calculator"
              className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl ${activeTheme.topHeaderBtnHoverClass} cursor-pointer`}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          className={`flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 ${activeTheme.modalBodyBgClass}`}
        >
          {/* Local-only privacy guarantee strip */}
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] px-3 py-2 flex items-center gap-2 text-[11px] text-emerald-800 dark:text-emerald-200">
            <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              Saved strictly on your own phone (<code className="font-mono">localStorage</code>). Never uploaded to Supabase or visible to anyone else.
            </span>
          </div>

          {/* Primary Countdown & Quick-Log Hero Card (with optional Privacy Blur) */}
          <section className="relative rounded-2xl border border-rose-500/25 bg-gradient-to-br from-rose-500/12 via-pink-500/5 to-purple-500/10 p-4 space-y-3.5 overflow-hidden">
            {state.privacyBlur && (
              <div className="absolute inset-0 z-20 backdrop-blur-md bg-black/25 flex flex-col items-center justify-center gap-2 p-4 text-center">
                <EyeOff className="w-6 h-6 text-white drop-shadow" />
                <p className="text-xs font-semibold text-white drop-shadow">
                  Cycle dates hidden for privacy
                </p>
                <button
                  type="button"
                  onClick={() =>
                    updateAndPersist((prev) => ({
                      ...prev,
                      privacyBlur: false,
                    }))
                  }
                  className="px-3.5 py-1.5 rounded-xl bg-white text-rose-700 text-xs font-bold shadow-md hover:bg-rose-50 cursor-pointer"
                >
                  Tap to Reveal
                </button>
              </div>
            )}

            <div
              className={
                state.privacyBlur
                  ? 'blur-md select-none pointer-events-none space-y-3.5'
                  : 'space-y-3.5'
              }
            >
              {prediction ? (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-0.5">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-rose-600 text-white">
                        <Clock className="w-3 h-3" />
                        {prediction.isOngoingToday
                          ? 'Active Period'
                          : prediction.inOvulationWindowToday
                            ? 'Ovulation Window'
                            : 'Next Cycle Prediction'}
                      </span>
                      <h3
                        className={`text-xl sm:text-2xl font-bold tracking-tight ${activeTheme.sidebarPrimaryTextClass} pt-1`}
                      >
                        {prediction.countdownTitle}
                      </h3>
                      <p
                        className={`text-xs ${activeTheme.sidebarMutedTextClass}`}
                      >
                        Next expected:{' '}
                        <strong className={activeTheme.sidebarPrimaryTextClass}>
                          {formatReadableDate(prediction.nextPeriodStart)}
                        </strong>{' '}
                        – {formatShortMonthDay(prediction.nextPeriodEnd)}
                      </p>
                    </div>

                    <div
                      className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} px-3 py-2 text-right`}
                    >
                      <p
                        className={`text-[10px] uppercase tracking-wider font-semibold ${activeTheme.sidebarMutedTextClass}`}
                      >
                        Cycle / Flow
                      </p>
                      <p
                        className={`text-sm font-bold tabular-nums ${activeTheme.sidebarPrimaryTextClass}`}
                      >
                        {state.averageCycleLength}d · {state.periodDuration}d
                      </p>
                    </div>
                  </div>

                  {/* Ovulation & Fertile Window Strip */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div
                      className={`rounded-xl border border-violet-500/25 bg-violet-500/[0.08] px-3 py-2 flex items-center gap-2.5`}
                    >
                      <Sparkles className="w-4 h-4 text-violet-600 dark:text-violet-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-semibold uppercase tracking-wide text-violet-700 dark:text-violet-300">
                          Ovulation Window
                        </p>
                        <p
                          className={`text-xs font-bold ${activeTheme.sidebarPrimaryTextClass} truncate`}
                        >
                          {formatShortMonthDay(prediction.fertileStart)} –{' '}
                          {formatShortMonthDay(prediction.fertileEnd)}
                        </p>
                      </div>
                    </div>

                    <div
                      className={`rounded-xl border border-rose-500/20 bg-rose-500/[0.07] px-3 py-2 flex items-center gap-2.5`}
                    >
                      <Calendar className="w-4 h-4 text-rose-600 dark:text-rose-300 shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-300">
                          Estimated Peak Day
                        </p>
                        <p
                          className={`text-xs font-bold ${activeTheme.sidebarPrimaryTextClass} truncate`}
                        >
                          {formatReadableDate(prediction.ovulationDate)}
                        </p>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-center py-2 space-y-1">
                  <p
                    className={`text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                  >
                    Enter your Last Period Start Date or tap a Quick Log button below
                  </p>
                  <p className={`text-xs ${activeTheme.sidebarMutedTextClass}`}>
                    Your next period date, ovulation window, and 3-month forecast appear instantly.
                  </p>
                </div>
              )}

              {/* Quick-Log Buttons */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handlePeriodStartedToday}
                  className="min-h-[42px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-xs flex items-center justify-center gap-1.5 transition-colors active:scale-[0.99] cursor-pointer"
                >
                  <CalendarHeart className="w-4 h-4 shrink-0" />
                  <span>Period Started Today</span>
                </button>
                <button
                  type="button"
                  onClick={handlePeriodEndedToday}
                  className={`min-h-[42px] px-3 py-2 rounded-xl border border-rose-500/35 ${activeTheme.floatingSurfaceClass} hover:bg-rose-500/10 ${activeTheme.sidebarPrimaryTextClass} text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.99] cursor-pointer`}
                >
                  <Calendar className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span>Period Ended Today</span>
                </button>
              </div>
            </div>
          </section>

          {/* Inputs Section: Start/End Date Pickers + Cycle Length & Duration */}
          <section
            className={`rounded-2xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} p-4 space-y-3.5`}
          >
            <h3
              className={`text-xs font-bold uppercase tracking-wider ${activeTheme.sidebarMutedTextClass}`}
            >
              Cycle Settings &amp; Dates
            </h3>

            <div
              className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${
                state.privacyBlur ? 'blur-md select-none pointer-events-none' : ''
              }`}
            >
              <label className="block space-y-1">
                <span
                  className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                >
                  Last Period Start Date
                </span>
                <input
                  type="date"
                  value={state.lastPeriodStartDate}
                  max={todayIso}
                  onChange={(e) => handleStartDateChange(e.target.value)}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.modalBodyBgClass} ${activeTheme.sidebarPrimaryTextClass} text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/40`}
                />
              </label>

              <label className="block space-y-1">
                <span
                  className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                >
                  Last Period End Date
                </span>
                <input
                  type="date"
                  value={state.lastPeriodEndDate}
                  min={state.lastPeriodStartDate || undefined}
                  max={todayIso}
                  onChange={(e) => handleEndDateChange(e.target.value)}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.modalBodyBgClass} ${activeTheme.sidebarPrimaryTextClass} text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-rose-500/40`}
                />
              </label>
            </div>

            {/* Average Cycle Length (21-40 days) & Period Duration (default 5 days) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div
                className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.modalBodyBgClass} p-3 space-y-2`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                  >
                    Average Cycle Length
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-bold tabular-nums">
                    {state.averageCycleLength} days
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease cycle length"
                    disabled={state.averageCycleLength <= MIN_CYCLE_LENGTH}
                    onClick={() =>
                      updateAndPersist((prev) => ({
                        ...prev,
                        averageCycleLength: clamp(
                          prev.averageCycleLength - 1,
                          MIN_CYCLE_LENGTH,
                          MAX_CYCLE_LENGTH
                        ),
                      }))
                    }
                    className={`w-8 h-8 rounded-lg border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} flex items-center justify-center disabled:opacity-40 cursor-pointer`}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    aria-label="Average cycle length in days"
                    min={MIN_CYCLE_LENGTH}
                    max={MAX_CYCLE_LENGTH}
                    value={state.averageCycleLength}
                    onChange={(e) =>
                      updateAndPersist((prev) => ({
                        ...prev,
                        averageCycleLength: clamp(
                          Number(e.target.value),
                          MIN_CYCLE_LENGTH,
                          MAX_CYCLE_LENGTH
                        ),
                      }))
                    }
                    className="flex-1 accent-rose-600 cursor-pointer"
                  />
                  <button
                    type="button"
                    aria-label="Increase cycle length"
                    disabled={state.averageCycleLength >= MAX_CYCLE_LENGTH}
                    onClick={() =>
                      updateAndPersist((prev) => ({
                        ...prev,
                        averageCycleLength: clamp(
                          prev.averageCycleLength + 1,
                          MIN_CYCLE_LENGTH,
                          MAX_CYCLE_LENGTH
                        ),
                      }))
                    }
                    className={`w-8 h-8 rounded-lg border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} flex items-center justify-center disabled:opacity-40 cursor-pointer`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className={`text-[10px] ${activeTheme.sidebarMutedTextClass}`}>
                  Adjustable {MIN_CYCLE_LENGTH}–{MAX_CYCLE_LENGTH} days (default 28)
                </p>
              </div>

              <div
                className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.modalBodyBgClass} p-3 space-y-2`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                  >
                    Period Duration
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 text-xs font-bold tabular-nums">
                    {state.periodDuration} days
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease period duration"
                    disabled={state.periodDuration <= MIN_PERIOD_DURATION}
                    onClick={() =>
                      updateAndPersist((prev) => ({
                        ...prev,
                        periodDuration: clamp(
                          prev.periodDuration - 1,
                          MIN_PERIOD_DURATION,
                          MAX_PERIOD_DURATION
                        ),
                      }))
                    }
                    className={`w-8 h-8 rounded-lg border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} flex items-center justify-center disabled:opacity-40 cursor-pointer`}
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    aria-label="Period duration in days"
                    min={MIN_PERIOD_DURATION}
                    max={MAX_PERIOD_DURATION}
                    value={state.periodDuration}
                    onChange={(e) =>
                      updateAndPersist((prev) => ({
                        ...prev,
                        periodDuration: clamp(
                          Number(e.target.value),
                          MIN_PERIOD_DURATION,
                          MAX_PERIOD_DURATION
                        ),
                      }))
                    }
                    className="flex-1 accent-rose-600 cursor-pointer"
                  />
                  <button
                    type="button"
                    aria-label="Increase period duration"
                    disabled={state.periodDuration >= MAX_PERIOD_DURATION}
                    onClick={() =>
                      updateAndPersist((prev) => ({
                        ...prev,
                        periodDuration: clamp(
                          prev.periodDuration + 1,
                          MIN_PERIOD_DURATION,
                          MAX_PERIOD_DURATION
                        ),
                      }))
                    }
                    className={`w-8 h-8 rounded-lg border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} flex items-center justify-center disabled:opacity-40 cursor-pointer`}
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className={`text-[10px] ${activeTheme.sidebarMutedTextClass}`}>
                  Adjustable {MIN_PERIOD_DURATION}–{MAX_PERIOD_DURATION} days (default 5)
                </p>
              </div>
            </div>
          </section>

          {/* Visual Monthly Cycle Calendar */}
          <section
            className={`rounded-2xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} p-4 space-y-3`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3
                className={`text-xs sm:text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
              >
                Visual Cycle Calendar
              </h3>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(-1)}
                  aria-label="Previous month"
                  className={`w-8 h-8 rounded-lg border ${activeTheme.floatingBorderClass} flex items-center justify-center ${activeTheme.floatingHoverClass} cursor-pointer`}
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span
                  className={`min-w-[116px] text-center text-xs font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                >
                  {monthHeading}
                </span>
                <button
                  type="button"
                  onClick={() => shiftCalendarMonth(1)}
                  aria-label="Next month"
                  className={`w-8 h-8 rounded-lg border ${activeTheme.floatingBorderClass} flex items-center justify-center ${activeTheme.floatingHoverClass} cursor-pointer`}
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              className={
                state.privacyBlur
                  ? 'blur-md select-none pointer-events-none space-y-2.5'
                  : 'space-y-2.5'
              }
            >
              <div className="grid grid-cols-7 gap-1 text-center">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((wd) => (
                  <div
                    key={wd}
                    className={`text-[10px] font-semibold uppercase tracking-wide py-1 ${activeTheme.sidebarMutedTextClass}`}
                  >
                    {wd}
                  </div>
                ))}

                {calendarCells.map((cell, idx) => {
                  if (!cell) {
                    return <div key={`empty-${idx}`} className="h-9" />;
                  }
                  const isToday = cell.iso === todayIso;
                  const isLoggedPeriod = calendarDaySets.loggedPeriodDays.has(
                    cell.iso
                  );
                  const isPredictedPeriod =
                    !isLoggedPeriod &&
                    calendarDaySets.predictedPeriodDays.has(cell.iso);
                  const isOvulationPeak = calendarDaySets.ovulationPeakDays.has(
                    cell.iso
                  );
                  const isFertile =
                    !isLoggedPeriod &&
                    !isPredictedPeriod &&
                    calendarDaySets.fertileDays.has(cell.iso);

                  let cellClasses = `${activeTheme.sidebarPrimaryTextClass}`;
                  if (isLoggedPeriod) {
                    cellClasses = 'bg-rose-600 text-white font-bold shadow-xs';
                  } else if (isPredictedPeriod) {
                    cellClasses =
                      'bg-rose-500/18 text-rose-700 dark:text-rose-200 border border-dashed border-rose-500/50 font-semibold';
                  } else if (isOvulationPeak) {
                    cellClasses =
                      'bg-violet-600 text-white font-bold shadow-xs';
                  } else if (isFertile) {
                    cellClasses =
                      'bg-violet-500/15 text-violet-700 dark:text-violet-200 font-semibold';
                  }

                  return (
                    <div
                      key={cell.iso}
                      className={`h-9 rounded-xl flex flex-col items-center justify-center text-xs tabular-nums relative transition-colors ${cellClasses} ${
                        isToday ? 'ring-2 ring-emerald-500 ring-offset-1' : ''
                      }`}
                    >
                      <span>{cell.day}</span>
                      {isOvulationPeak && (
                        <span className="w-1 h-1 rounded-full bg-white/90 absolute bottom-1" />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Legend */}
              <div className="flex flex-wrap items-center gap-3 pt-1 text-[10.5px]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600" />
                  <span className={activeTheme.sidebarMutedTextClass}>
                    Logged Period
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-400/50 border border-dashed border-rose-600" />
                  <span className={activeTheme.sidebarMutedTextClass}>
                    Predicted Period
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-violet-500/35" />
                  <span className={activeTheme.sidebarMutedTextClass}>
                    Ovulation Window
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-violet-600" />
                  <span className={activeTheme.sidebarMutedTextClass}>
                    Peak Day
                  </span>
                </span>
              </div>
            </div>
          </section>

          {/* Upcoming 3-Month Cycle Forecast */}
          {prediction && (
            <section
              className={`rounded-2xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} p-4 space-y-3`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  className={`text-xs sm:text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                >
                  Upcoming 3-Month Cycle Forecast
                </h3>
                <span
                  className={`text-[10.5px] font-medium ${activeTheme.sidebarMutedTextClass}`}
                >
                  {state.averageCycleLength}-day cycle
                </span>
              </div>

              <div
                className={`grid grid-cols-1 sm:grid-cols-3 gap-2.5 ${
                  state.privacyBlur
                    ? 'blur-md select-none pointer-events-none'
                    : ''
                }`}
              >
                {prediction.upcoming3Months.map((item) => (
                  <div
                    key={item.cycleIndex}
                    className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.modalBodyBgClass} p-3 space-y-1.5`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                        Cycle {item.cycleIndex}
                      </span>
                      <span
                        className={`text-[10px] font-mono tabular-nums ${activeTheme.sidebarMutedTextClass}`}
                      >
                        {item.daysUntilStart >= 0
                          ? `in ${item.daysUntilStart}d`
                          : `${Math.abs(item.daysUntilStart)}d ago`}
                      </span>
                    </div>
                    <p
                      className={`text-xs font-bold ${activeTheme.sidebarPrimaryTextClass}`}
                    >
                      {formatShortMonthDay(item.periodStart)} –{' '}
                      {formatShortMonthDay(item.periodEnd)}
                    </p>
                    <p
                      className={`text-[10.5px] ${activeTheme.sidebarMutedTextClass}`}
                    >
                      {item.monthLabel}
                    </p>
                    <div className="pt-1 border-t border-black/5 text-[10.5px] text-violet-700 dark:text-violet-300 font-medium">
                      Ovulation: {formatShortMonthDay(item.fertileStart)} –{' '}
                      {formatShortMonthDay(item.fertileEnd)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Local Cycle History */}
          {state.history.length > 0 && (
            <section
              className={`rounded-2xl border ${activeTheme.floatingBorderClass} ${activeTheme.floatingSurfaceClass} p-4 space-y-2.5`}
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  className={`text-xs sm:text-sm font-semibold ${activeTheme.sidebarPrimaryTextClass}`}
                >
                  Local Cycle History ({state.history.length})
                </h3>
                <button
                  type="button"
                  onClick={handleClearAllLocalData}
                  className="text-[11px] font-semibold text-red-600 hover:text-red-700 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{confirmClear ? 'Tap again to wipe' : 'Clear All'}</span>
                </button>
              </div>

              <div
                className={`space-y-1.5 max-h-44 overflow-y-auto ${
                  state.privacyBlur
                    ? 'blur-md select-none pointer-events-none'
                    : ''
                }`}
              >
                {state.history.map((entry) => (
                  <div
                    key={entry.id}
                    className={`rounded-xl border ${activeTheme.floatingBorderClass} ${activeTheme.modalBodyBgClass} px-3 py-2 flex items-center justify-between gap-2 text-xs`}
                  >
                    <div className="min-w-0">
                      <p
                        className={`font-semibold ${activeTheme.sidebarPrimaryTextClass} truncate`}
                      >
                        {formatReadableDate(entry.startDate)}
                        {entry.endDate
                          ? ` → ${formatShortMonthDay(entry.endDate)}`
                          : ' (Ongoing)'}
                      </p>
                      <p
                        className={`text-[10.5px] ${activeTheme.sidebarMutedTextClass}`}
                      >
                        Duration: {entry.durationDays}d
                        {entry.cycleLengthDays
                          ? ` · Cycle gap: ${entry.cycleLengthDays}d`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteHistoryItem(entry.id)}
                      aria-label={`Delete cycle entry ${entry.startDate}`}
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-500/10 shrink-0 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

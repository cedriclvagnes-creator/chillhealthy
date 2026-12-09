import React, { useState, useMemo, useEffect } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Lock, Check, CalendarOff, Clock, MessageCircle } from 'lucide-react';
import { Language } from '../types';
import { getMalaysiaHolidayInfo } from '../utils/malaysiaHolidays';

export function formatLocalYMD(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function parseLocalYMD(dateStr: string): Date {
  const parts = (dateStr || '').split('-');
  if (parts.length === 3) {
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
  }
  const fallback = new Date();
  fallback.setHours(12, 0, 0, 0);
  return fallback;
}

export function isWeekendDateStr(dateStr: string): boolean {
  if (!dateStr) return false;
  const d = parseLocalYMD(dateStr);
  const day = d.getDay();
  return day === 0 || day === 6;
}

/**
 * Returns the current date & time in Malaysia Time (Asia/Kuala_Lumpur, UTC+8),
 * along with today's date string, tomorrow's date string, and whether it is at or after 5:00 PM (17:00).
 */
export function getMalaysiaTimeCutoffInfo(): {
  todayStr: string;
  tomorrowStr: string;
  dayAfterTomorrowStr: string;
  hour: number;
  minute: number;
  isAfter5PM: boolean;
  formattedTime: string;
} {
  const now = new Date();
  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  let day = now.getDate();
  let hour = now.getHours();
  let minute = now.getMinutes();

  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Kuala_Lumpur',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(now);
    const partMap: Record<string, string> = {};
    for (const p of parts) {
      partMap[p.type] = p.value;
    }
    if (partMap.year) year = parseInt(partMap.year, 10);
    if (partMap.month) month = parseInt(partMap.month, 10);
    if (partMap.day) day = parseInt(partMap.day, 10);
    if (partMap.hour) {
      const h = parseInt(partMap.hour, 10);
      hour = h === 24 ? 0 : h;
    }
    if (partMap.minute) minute = parseInt(partMap.minute, 10);
  } catch {
    // Fallback to device local time if Intl timeZone is unavailable
  }

  const todayDate = new Date(year, month - 1, day, 12, 0, 0);
  const tomorrowDate = new Date(year, month - 1, day + 1, 12, 0, 0);
  const dayAfterTomorrowDate = new Date(year, month - 1, day + 2, 12, 0, 0);

  const todayStr = formatLocalYMD(todayDate);
  const tomorrowStr = formatLocalYMD(tomorrowDate);
  const dayAfterTomorrowStr = formatLocalYMD(dayAfterTomorrowDate);
  const isAfter5PM = hour >= 17;

  const ampm = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  const formattedTime = `${displayHour}:${String(minute).padStart(2, '0')} ${ampm}`;

  return {
    todayStr,
    tomorrowStr,
    dayAfterTomorrowStr,
    hour,
    minute,
    isAfter5PM,
    formattedTime,
  };
}

/**
 * Checks if a given YYYY-MM-DD date string is blocked for customer self-service ordering
 * due to the daily 5:00 PM cutoff rule.
 * - Same day or past (`dateStr <= todayStr`) is always closed for customer self-service.
 * - After 5:00 PM today (`isAfter5PM`), tomorrow (`dateStr <= tomorrowStr`) is ALSO closed for customers!
 */
export function isCustomerDateClosedBy5PMCutoff(dateStr: string): {
  isClosed: boolean;
  isTomorrowClosedAfter5PM: boolean;
  todayStr: string;
  tomorrowStr: string;
  isAfter5PM: boolean;
} {
  const info = getMalaysiaTimeCutoffInfo();
  if (!dateStr) {
    return {
      isClosed: true,
      isTomorrowClosedAfter5PM: false,
      todayStr: info.todayStr,
      tomorrowStr: info.tomorrowStr,
      isAfter5PM: info.isAfter5PM,
    };
  }
  if (dateStr <= info.todayStr) {
    return {
      isClosed: true,
      isTomorrowClosedAfter5PM: false,
      todayStr: info.todayStr,
      tomorrowStr: info.tomorrowStr,
      isAfter5PM: info.isAfter5PM,
    };
  }
  if (info.isAfter5PM && dateStr <= info.tomorrowStr) {
    return {
      isClosed: true,
      isTomorrowClosedAfter5PM: true,
      todayStr: info.todayStr,
      tomorrowStr: info.tomorrowStr,
      isAfter5PM: info.isAfter5PM,
    };
  }
  return {
    isClosed: false,
    isTomorrowClosedAfter5PM: false,
    todayStr: info.todayStr,
    tomorrowStr: info.tomorrowStr,
    isAfter5PM: info.isAfter5PM,
  };
}

/**
 * Returns the next valid Mon-Fri workday string (YYYY-MM-DD).
 * When `enforce5pmCutoff` is true (default for customers):
 * - Before 5:00 PM today: starts from tomorrow (offset >= 1).
 * - At or after 5:00 PM today: tomorrow is closed, so starts from the day after tomorrow (offset >= 2).
 * When `enforce5pmCutoff` is false (for Back Office admin override):
 * - Uses the exact requested `offsetDays` (e.g., 1 for tomorrow, 0 for today) even after 5:00 PM.
 */
export function getNextValidWorkdayStr(
  offsetDays = 1,
  disabledDates: string[] = [],
  enforce5pmCutoff = true
): string {
  const info = getMalaysiaTimeCutoffInfo();
  const baseDate = parseLocalYMD(info.todayStr);

  const effectiveOffset = enforce5pmCutoff
    ? Math.max(offsetDays, info.isAfter5PM ? 2 : 1)
    : offsetDays;

  baseDate.setDate(baseDate.getDate() + effectiveOffset);

  for (let i = 0; i < 60; i++) {
    const day = baseDate.getDay();
    const ymd = formatLocalYMD(baseDate);
    if (day !== 0 && day !== 6 && !disabledDates.includes(ymd)) {
      return ymd;
    }
    baseDate.setDate(baseDate.getDate() + 1);
  }
  return formatLocalYMD(baseDate);
}

interface RedemptionCalendarPickerProps {
  value: string;
  onChange: (dateStr: string) => void;
  language: Language;
  minDate?: string;
  maxDate?: string;
  disabledDates?: string[];
  bookedQtyByDate?: Record<string, number>;
  maxDailyQuota?: number;
  defaultExpanded?: boolean;
  compact?: boolean;
  darkTheme?: boolean;
  /**
   * When true (default for customer calendars), tomorrow is locked after 5:00 PM today
   * and shows a "5PM Closed" badge + WhatsApp help button.
   * When false (Back Office admin override), tomorrow remains open after 5:00 PM.
   */
  enforce5pmCutoff?: boolean;
  whatsappHelpUrl?: string;
}

export const RedemptionCalendarPicker: React.FC<RedemptionCalendarPickerProps> = ({
  value,
  onChange,
  language,
  minDate,
  maxDate,
  disabledDates = [],
  bookedQtyByDate = {},
  maxDailyQuota = 2,
  defaultExpanded = true,
  compact = false,
  darkTheme = false,
  enforce5pmCutoff = true,
  whatsappHelpUrl,
}) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [cutoffInfo, setCutoffInfo] = useState(() => getMalaysiaTimeCutoffInfo());

  // Re-check Malaysia 5:00 PM cutoff every 30 seconds in case the user keeps the calendar open across 5:00 PM
  useEffect(() => {
    const interval = setInterval(() => {
      setCutoffInfo(getMalaysiaTimeCutoffInfo());
    }, 30000);
    return () => clearInterval(interval);
  }, []);

  const selectedDateObj = useMemo(() => parseLocalYMD(value), [value]);
  const [viewYear, setViewYear] = useState(() => selectedDateObj.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => selectedDateObj.getMonth());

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

  // Build Monday-first 7-column calendar cells for (viewYear, viewMonth)
  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(viewYear, viewMonth, 1, 12, 0, 0);
    const lastDayOfMonth = new Date(viewYear, viewMonth + 1, 0, 12, 0, 0);

    // Convert JS getDay() (0=Sun..6=Sat) to Monday-first index (0=Mon..5=Sat, 6=Sun)
    const firstWeekdayMonFirst = (firstDayOfMonth.getDay() + 6) % 7;
    const totalDaysInMonth = lastDayOfMonth.getDate();

    const effectiveMinDate =
      enforce5pmCutoff
        ? cutoffInfo.isAfter5PM
          ? minDate && minDate > cutoffInfo.dayAfterTomorrowStr
            ? minDate
            : cutoffInfo.dayAfterTomorrowStr
          : minDate && minDate > cutoffInfo.tomorrowStr
          ? minDate
          : cutoffInfo.tomorrowStr
        : minDate;

    const buildCell = (d: Date, inCurrentMonth: boolean) => {
      const dateStr = formatLocalYMD(d);
      const dayOfWeek = d.getDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const hol = getMalaysiaHolidayInfo(dateStr);
      const isTomorrowClosedBy5PM =
        enforce5pmCutoff &&
        cutoffInfo.isAfter5PM &&
        dateStr === cutoffInfo.tomorrowStr &&
        !isWeekend;

      return {
        dateStr,
        dayNum: d.getDate(),
        inCurrentMonth,
        dayOfWeek,
        isWeekend,
        isAdminOff: disabledDates.includes(dateStr),
        isTomorrowClosedBy5PM,
        isBeforeMin: Boolean(effectiveMinDate && dateStr < effectiveMinDate),
        isAfterMax: Boolean(maxDate && dateStr > maxDate),
        holidayName: hol ? (language === 'en' ? hol.nameEn : hol.nameZh) : undefined,
      };
    };

    const cells: Array<ReturnType<typeof buildCell>> = [];

    // Leading days from previous month
    for (let i = firstWeekdayMonFirst - 1; i >= 0; i--) {
      const d = new Date(viewYear, viewMonth, -i, 12, 0, 0);
      cells.push(buildCell(d, false));
    }

    // Current month days
    for (let dayNum = 1; dayNum <= totalDaysInMonth; dayNum++) {
      const d = new Date(viewYear, viewMonth, dayNum, 12, 0, 0);
      cells.push(buildCell(d, true));
    }

    // Trailing days to complete the week row
    const remainder = cells.length % 7;
    if (remainder !== 0) {
      const needed = 7 - remainder;
      for (let i = 1; i <= needed; i++) {
        const d = new Date(viewYear, viewMonth + 1, i, 12, 0, 0);
        cells.push(buildCell(d, false));
      }
    }

    return cells;
  }, [viewYear, viewMonth, disabledDates, minDate, maxDate, language, enforce5pmCutoff, cutoffInfo]);

  const monthTitle = useMemo(() => {
    const d = new Date(viewYear, viewMonth, 1, 12, 0, 0);
    return d.toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN', {
      month: 'long',
      year: 'numeric',
    });
  }, [viewYear, viewMonth, language]);

  const formattedSelected = useMemo(() => {
    if (!value) return '';
    const d = parseLocalYMD(value);
    return d.toLocaleDateString(language === 'en' ? 'en-US' : 'zh-CN', {
      weekday: 'short',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  }, [value, language]);

  const weekdayHeaders = useMemo(
    () => [
      { label: language === 'en' ? 'Mon' : '周一', isWeekend: false },
      { label: language === 'en' ? 'Tue' : '周二', isWeekend: false },
      { label: language === 'en' ? 'Wed' : '周三', isWeekend: false },
      { label: language === 'en' ? 'Thu' : '周四', isWeekend: false },
      { label: language === 'en' ? 'Fri' : '周五', isWeekend: false },
      { label: language === 'en' ? 'Sat' : '周六', isWeekend: true },
      { label: language === 'en' ? 'Sun' : '周日', isWeekend: true },
    ],
    [language]
  );

  const isTomorrowWeekday = !isWeekendDateStr(cutoffInfo.tomorrowStr);

  return (
    <div className="space-y-2">
      {/* Selected Date Summary Trigger Button */}
      <button
        type="button"
        onClick={() => setIsExpanded((prev) => !prev)}
        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
          darkTheme
            ? 'bg-stone-800 border-stone-700 text-white hover:border-emerald-500'
            : 'bg-white border-stone-200 text-stone-900 hover:border-emerald-600 focus:ring-2 focus:ring-emerald-600'
        }`}
      >
        <div className="flex items-center gap-2">
          <Calendar className={`w-4 h-4 shrink-0 ${darkTheme ? 'text-emerald-400' : 'text-emerald-700'}`} />
          <span className="font-mono font-extrabold">{value}</span>
          <span className={darkTheme ? 'text-stone-300' : 'text-stone-600'}>({formattedSelected})</span>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="px-2 py-0.5 rounded-md bg-red-100 text-red-700 text-[10px] font-extrabold border border-red-200">
            {language === 'en' ? 'Sat & Sun OFF' : '周六/周日不送餐'}
          </span>
          <span className={`text-[11px] underline ${darkTheme ? 'text-emerald-400' : 'text-emerald-700'}`}>
            {isExpanded
              ? language === 'en'
                ? 'Hide Calendar'
                : '收起日历'
              : language === 'en'
              ? 'Open Calendar'
              : '展开日历'}
          </span>
        </div>
      </button>

      {/* 5:00 PM Daily Cutoff Notice for Customers */}
      {enforce5pmCutoff && cutoffInfo.isAfter5PM && (
        <div
          className={`p-2.5 rounded-xl border text-[11px] leading-snug flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
            darkTheme
              ? 'bg-rose-950/70 border-rose-700/80 text-rose-100'
              : 'bg-rose-50 border-rose-300 text-rose-950'
          }`}
        >
          <div className="flex items-start gap-2">
            <Clock className={`w-4 h-4 shrink-0 mt-0.5 ${darkTheme ? 'text-rose-400' : 'text-rose-700'}`} />
            <div>
              <span className="font-extrabold block">
                {language === 'en'
                  ? `🔒 Past 5:00 PM Cutoff Today (${cutoffInfo.formattedTime}): Tomorrow (${cutoffInfo.tomorrowStr}) is Closed`
                  : `🔒 今日已过下午 5:00 截单 (${cutoffInfo.formattedTime})：明日 (${cutoffInfo.tomorrowStr}) 自助订餐已关闭`}
              </span>
              <span className={darkTheme ? 'text-rose-200/90' : 'text-rose-900'}>
                {language === 'en'
                  ? 'Self-service redemption after 5:00 PM is only open for dates after tomorrow. To order for tomorrow, please WhatsApp us and our Back Office will place the order for you.'
                  : '下午 5:00 后仅开放后天及之后的工作日自助订餐。若需预订明日餐点，请点击右侧 WhatsApp 联系客服由后台为您代订。'}
              </span>
            </div>
          </div>

          {whatsappHelpUrl && (
            <a
              href={whatsappHelpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px] shrink-0 shadow-xs cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>{language === 'en' ? 'WhatsApp Us for Help' : 'WhatsApp 客服后台代订'}</span>
            </a>
          )}
        </div>
      )}

      {/* Interactive Redemption Calendar Grid (Saturday & Sunday Permanently Turned OFF) */}
      {isExpanded && (
        <div
          className={`p-3 rounded-2xl border shadow-xs ${
            darkTheme ? 'bg-stone-900 border-stone-700 text-white' : 'bg-white border-stone-200 text-stone-900'
          }`}
        >
          {/* Calendar Month Header */}
          <div className="flex items-center justify-between mb-2.5 pb-2 border-b border-stone-200/70">
            <button
              type="button"
              onClick={handlePrevMonth}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                darkTheme
                  ? 'border-stone-700 hover:bg-stone-800 text-stone-200'
                  : 'border-stone-200 hover:bg-stone-100 text-stone-700'
              }`}
              title={language === 'en' ? 'Previous Month' : '上个月'}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="text-center">
              <div className="font-heading font-extrabold text-xs sm:text-sm">{monthTitle}</div>
              <div className="text-[10px] text-red-600 font-bold">
                {language === 'en'
                  ? 'Saturday & Sunday Turned OFF · Daily 5:00 PM Cutoff for Next Day'
                  : '周六与周日已关闭停送 · 每日下午 5:00 截止隔天订餐'}
              </div>
            </div>

            <button
              type="button"
              onClick={handleNextMonth}
              className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                darkTheme
                  ? 'border-stone-700 hover:bg-stone-800 text-stone-200'
                  : 'border-stone-200 hover:bg-stone-100 text-stone-700'
              }`}
              title={language === 'en' ? 'Next Month' : '下个月'}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* 7-Column Weekday Header (Mon-Fri Active, Sat & Sun OFF) */}
          <div className="grid grid-cols-7 gap-1 mb-1.5 text-center">
            {weekdayHeaders.map((h) => (
              <div
                key={h.label}
                className={`py-1 rounded-lg text-[10px] font-extrabold flex flex-col items-center justify-center ${
                  h.isWeekend
                    ? 'bg-red-50 text-red-600 border border-red-200'
                    : darkTheme
                    ? 'bg-stone-800 text-emerald-300'
                    : 'bg-emerald-50/70 text-emerald-900'
                }`}
              >
                <span>{h.label}</span>
                {h.isWeekend && (
                  <span className="text-[8px] font-black uppercase tracking-tighter text-red-600">
                    {language === 'en' ? 'OFF' : '休'}
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Calendar Days Grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((cell) => {
              const isSelected = cell.dateStr === value;
              const bookedQty = bookedQtyByDate[cell.dateStr] || 0;
              const isQuotaFull = maxDailyQuota > 0 && bookedQty >= maxDailyQuota;

              // Strictly disable Saturdays, Sundays, Admin/Holiday Off dates, Tomorrow after 5PM, dates before minDate, and dates after maxDate
              const isDisabled =
                cell.isWeekend ||
                cell.isAdminOff ||
                cell.isTomorrowClosedBy5PM ||
                cell.isBeforeMin ||
                cell.isAfterMax;

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    if (isDisabled) return;
                    onChange(cell.dateStr);
                    if (compact) setIsExpanded(false);
                  }}
                  title={
                    cell.isWeekend
                      ? language === 'en'
                        ? `${cell.dateStr}: Saturday / Sunday Closed (OFF)`
                        : `${cell.dateStr}: 周六/周日固定休息停送 (OFF)`
                      : cell.isTomorrowClosedBy5PM
                      ? language === 'en'
                        ? `${cell.dateStr}: Closed after 5:00 PM today. Please WhatsApp us for help so Back Office can order for you.`
                        : `${cell.dateStr}: 今日下午 5:00 后已截止明日自助订餐，请联系 WhatsApp 客服由后台为您代订。`
                      : cell.isAdminOff
                      ? cell.holidayName
                        ? `${cell.dateStr}: ${cell.holidayName} (Public Holiday OFF)`
                        : `${cell.dateStr}: Delivery Turned OFF`
                      : cell.isAfterMax
                      ? language === 'en'
                        ? `${cell.dateStr}: Beyond package validity cutoff (${maxDate})`
                        : `${cell.dateStr}: 已超出配套有效截止日期 (${maxDate})`
                      : cell.isBeforeMin
                      ? language === 'en'
                        ? `${cell.dateStr}: Past / Cutoff Closed`
                        : `${cell.dateStr}: 已过截单时间`
                      : `${cell.dateStr}`
                  }
                  className={`relative min-h-[42px] sm:min-h-[46px] p-1 rounded-xl border text-center flex flex-col items-center justify-center transition-all select-none ${
                    !cell.inCurrentMonth ? 'opacity-45 ' : ''
                  }${
                    cell.isWeekend
                      ? 'bg-red-50/70 border-red-200/80 text-red-400 cursor-not-allowed'
                      : cell.isTomorrowClosedBy5PM
                      ? 'bg-rose-100/80 border-rose-300 text-rose-700 cursor-not-allowed'
                      : cell.isAdminOff
                      ? 'bg-amber-50/80 border-amber-200 text-amber-600 cursor-not-allowed'
                      : cell.isBeforeMin || cell.isAfterMax
                      ? darkTheme
                        ? 'bg-stone-800/40 border-stone-800 text-stone-600 cursor-not-allowed'
                        : 'bg-stone-100/70 border-stone-200/60 text-stone-300 cursor-not-allowed'
                      : isSelected
                      ? 'bg-emerald-700 border-emerald-700 text-white font-black shadow-sm ring-2 ring-emerald-500/40 cursor-pointer'
                      : darkTheme
                      ? 'bg-stone-800 hover:bg-emerald-950/70 border-stone-700 hover:border-emerald-500 text-stone-100 cursor-pointer'
                      : 'bg-white hover:bg-emerald-50 border-stone-200 hover:border-emerald-400 text-stone-800 cursor-pointer'
                  }`}
                >
                  <span
                    className={`text-xs font-extrabold leading-none ${
                      cell.isWeekend || cell.isAdminOff || cell.isTomorrowClosedBy5PM ? 'line-through' : ''
                    }`}
                  >
                    {cell.dayNum}
                  </span>

                  {/* Status Badge under Date Number */}
                  {cell.isWeekend ? (
                    <span className="mt-1 px-1 py-0.2 rounded bg-red-100 text-red-600 text-[8px] font-black uppercase leading-none flex items-center gap-0.5">
                      <CalendarOff className="w-2 h-2" />
                      <span>OFF</span>
                    </span>
                  ) : cell.isTomorrowClosedBy5PM ? (
                    <span className="mt-1 px-1 py-0.2 rounded bg-rose-200 text-rose-800 text-[7px] font-black uppercase leading-none flex items-center gap-0.5">
                      <Lock className="w-2 h-2" />
                      <span>{language === 'en' ? '5PM OFF' : '5点截单'}</span>
                    </span>
                  ) : cell.isAdminOff ? (
                    <span className="mt-1 px-1 py-0.2 rounded bg-amber-200/80 text-amber-900 text-[8px] font-black uppercase leading-none truncate max-w-full">
                      {cell.holidayName ? '🇲🇾 OFF' : 'OFF'}
                    </span>
                  ) : cell.isAfterMax ? (
                    <span className="mt-1 text-[8px] text-stone-400 font-bold leading-none flex items-center gap-0.5">
                      <Lock className="w-2 h-2" />
                    </span>
                  ) : cell.isBeforeMin ? (
                    <span className="mt-1 text-[8px] text-stone-300 font-semibold leading-none">-</span>
                  ) : isSelected ? (
                    <span className="mt-1 text-[8px] text-emerald-100 font-black leading-none flex items-center gap-0.5">
                      <Check className="w-2.5 h-2.5" />
                      <span>{language === 'en' ? 'PICKED' : '已选'}</span>
                    </span>
                  ) : bookedQty > 0 ? (
                    <span
                      className={`mt-1 px-1 py-0.2 rounded text-[8px] font-extrabold leading-none ${
                        isQuotaFull
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}
                    >
                      {bookedQty} {language === 'en' ? 'booked' : '已订'}
                    </span>
                  ) : (
                    <span className="mt-1 text-[8px] text-emerald-600/80 font-semibold leading-none">
                      {language === 'en' ? 'Open' : '可选'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Calendar Legend */}
          <div className="mt-2.5 pt-2 border-t border-stone-200/60 flex flex-wrap items-center justify-between gap-2 text-[10px]">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center gap-1 font-bold text-emerald-800">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                {language === 'en' ? 'Mon–Fri Open' : '周一至周五可选'}
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-red-600">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-200 border border-red-400 inline-block" />
                {language === 'en' ? 'Sat & Sun OFF' : '周六/周日关闭 (OFF)'}
              </span>
              {enforce5pmCutoff && cutoffInfo.isAfter5PM && isTomorrowWeekday && (
                <span className="inline-flex items-center gap-1 font-bold text-rose-700">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-200 border border-rose-400 inline-block" />
                  {language === 'en' ? 'Tomorrow (5PM Cutoff Closed)' : '明日已过5点截单'}
                </span>
              )}
              <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-200 border border-amber-400 inline-block" />
                {language === 'en' ? 'Public Holiday OFF' : '公假/休厨 (OFF)'}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

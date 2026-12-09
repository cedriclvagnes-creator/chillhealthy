import React, { useState, useMemo } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Lock, Check, CalendarOff } from 'lucide-react';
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

export function getNextValidWorkdayStr(offsetDays = 1, disabledDates: string[] = []): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);

  for (let i = 0; i < 60; i++) {
    const day = d.getDay();
    const ymd = formatLocalYMD(d);
    if (day !== 0 && day !== 6 && !disabledDates.includes(ymd)) {
      return ymd;
    }
    d.setDate(d.getDate() + 1);
  }
  return formatLocalYMD(d);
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
}) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);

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

    const cells: Array<{
      dateStr: string;
      dayNum: number;
      inCurrentMonth: boolean;
      dayOfWeek: number; // 0=Sun, 6=Sat
      isWeekend: boolean;
      isAdminOff: boolean;
      isBeforeMin: boolean;
      isAfterMax: boolean;
      holidayName?: string;
    }> = [];

    // Leading days from previous month
    for (let i = firstWeekdayMonFirst - 1; i >= 0; i--) {
      const d = new Date(viewYear, viewMonth, -i, 12, 0, 0);
      const dateStr = formatLocalYMD(d);
      const dayOfWeek = d.getDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const hol = getMalaysiaHolidayInfo(dateStr);
      cells.push({
        dateStr,
        dayNum: d.getDate(),
        inCurrentMonth: false,
        dayOfWeek,
        isWeekend,
        isAdminOff: disabledDates.includes(dateStr),
        isBeforeMin: Boolean(minDate && dateStr < minDate),
        isAfterMax: Boolean(maxDate && dateStr > maxDate),
        holidayName: hol ? (language === 'en' ? hol.nameEn : hol.nameZh) : undefined,
      });
    }

    // Current month days
    for (let dayNum = 1; dayNum <= totalDaysInMonth; dayNum++) {
      const d = new Date(viewYear, viewMonth, dayNum, 12, 0, 0);
      const dateStr = formatLocalYMD(d);
      const dayOfWeek = d.getDay();
      const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
      const hol = getMalaysiaHolidayInfo(dateStr);
      cells.push({
        dateStr,
        dayNum,
        inCurrentMonth: true,
        dayOfWeek,
        isWeekend,
        isAdminOff: disabledDates.includes(dateStr),
        isBeforeMin: Boolean(minDate && dateStr < minDate),
        isAfterMax: Boolean(maxDate && dateStr > maxDate),
        holidayName: hol ? (language === 'en' ? hol.nameEn : hol.nameZh) : undefined,
      });
    }

    // Trailing days to complete the week row
    const remainder = cells.length % 7;
    if (remainder !== 0) {
      const needed = 7 - remainder;
      for (let i = 1; i <= needed; i++) {
        const d = new Date(viewYear, viewMonth + 1, i, 12, 0, 0);
        const dateStr = formatLocalYMD(d);
        const dayOfWeek = d.getDay();
        const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
        const hol = getMalaysiaHolidayInfo(dateStr);
        cells.push({
          dateStr,
          dayNum: d.getDate(),
          inCurrentMonth: false,
          dayOfWeek,
          isWeekend,
          isAdminOff: disabledDates.includes(dateStr),
          isBeforeMin: Boolean(minDate && dateStr < minDate),
          isAfterMax: Boolean(maxDate && dateStr > maxDate),
          holidayName: hol ? (language === 'en' ? hol.nameEn : hol.nameZh) : undefined,
        });
      }
    }

    return cells;
  }, [viewYear, viewMonth, disabledDates, minDate, maxDate, language]);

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
                  ? 'Saturday & Sunday Turned OFF (Mon–Fri Delivery Only)'
                  : '周六与周日已关闭停送（仅限周一至周五配送）'}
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

              // Strictly disable Saturdays, Sundays, Admin/Holiday Off dates, dates before minDate, and dates after maxDate
              const isDisabled =
                cell.isWeekend || cell.isAdminOff || cell.isBeforeMin || cell.isAfterMax;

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
                      cell.isWeekend || cell.isAdminOff ? 'line-through' : ''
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

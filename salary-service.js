export const PAYROLL_SCHEMA_VERSION = 2;

export const DEFAULT_PAYROLL_SETTINGS = Object.freeze({
    schemaVersion: PAYROLL_SCHEMA_VERSION,
    employmentType: "monthly",
    monthlySalary: 13000,
    attendanceBonus: 900,
    monthlyDivisor: 30,
    standardHoursPerDay: 8,
    salaryPeriodStartDay: 26,
    salaryPeriodEndDay: 25,
    holidayMultiplier: 1,
    halfDayMultiplier: 0.5,
    otMultipliers: [1, 1.5, 2, 3],
    defaultOtMultiplier: 1.5,
    repairRoundRate: 50,
    socialSecurityRate: 0.05,
    socialSecurityMax: 750,
    specialIncome: 0,
    specialIncomeCycle: "",
    legacyDailyRate: 471
});

const numberOr = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
};

const positiveOr = (value, fallback) => {
    const parsed = numberOr(value, fallback);
    return parsed > 0 ? parsed : fallback;
};

const dayOr = (value, fallback) => Math.min(31, Math.max(1, Math.trunc(numberOr(value, fallback))));

export function normalizePayrollSettings(raw = {}) {
    const defaults = DEFAULT_PAYROLL_SETTINGS;
    const employmentType = raw.employmentType ?? raw.employment_type ?? defaults.employmentType;
    const multipliers = Array.isArray(raw.otMultipliers)
        ? raw.otMultipliers.map(Number).filter(value => [1, 1.5, 2, 3].includes(value))
        : defaults.otMultipliers;

    return {
        schemaVersion: PAYROLL_SCHEMA_VERSION,
        employmentType: employmentType === "daily" ? "daily" : "monthly",
        monthlySalary: Math.max(0, numberOr(raw.monthlySalary ?? raw.monthly_salary, defaults.monthlySalary)),
        attendanceBonus: Math.max(0, numberOr(raw.attendanceBonus ?? raw.attendance_bonus ?? raw.bonus_rate, defaults.attendanceBonus)),
        monthlyDivisor: positiveOr(raw.monthlyDivisor ?? raw.monthly_divisor, defaults.monthlyDivisor),
        standardHoursPerDay: positiveOr(raw.standardHoursPerDay ?? raw.standard_hours_per_day, defaults.standardHoursPerDay),
        salaryPeriodStartDay: dayOr(raw.salaryPeriodStartDay ?? raw.salary_period_start_day, defaults.salaryPeriodStartDay),
        salaryPeriodEndDay: dayOr(raw.salaryPeriodEndDay ?? raw.salary_period_end_day, defaults.salaryPeriodEndDay),
        holidayMultiplier: Math.max(0, numberOr(raw.holidayMultiplier ?? raw.holiday_multiplier, defaults.holidayMultiplier)),
        halfDayMultiplier: Math.max(0, Math.min(1, numberOr(raw.halfDayMultiplier ?? raw.half_day_multiplier, defaults.halfDayMultiplier))),
        otMultipliers: multipliers.length ? [...new Set(multipliers)] : [...defaults.otMultipliers],
        defaultOtMultiplier: [1, 1.5, 2, 3].includes(Number(raw.defaultOtMultiplier ?? raw.default_ot_multiplier))
            ? Number(raw.defaultOtMultiplier ?? raw.default_ot_multiplier)
            : defaults.defaultOtMultiplier,
        repairRoundRate: Math.max(0, numberOr(raw.repairRoundRate ?? raw.repair_round_rate ?? raw.repair_rate, defaults.repairRoundRate)),
        socialSecurityRate: Math.max(0, numberOr(raw.socialSecurityRate ?? raw.social_security_rate, defaults.socialSecurityRate)),
        socialSecurityMax: Math.max(0, numberOr(raw.socialSecurityMax ?? raw.social_security_max, defaults.socialSecurityMax)),
        specialIncome: Math.max(0, numberOr(raw.specialIncome ?? raw.special_income ?? raw.extra_income, defaults.specialIncome)),
        specialIncomeCycle: String(raw.specialIncomeCycle ?? raw.special_income_cycle ?? raw.extra_income_cycle ?? ""),
        legacyDailyRate: Math.max(0, numberOr(raw.legacyDailyRate ?? raw.dailyRate ?? raw.base_wage, defaults.legacyDailyRate))
    };
}

export function settingsForStorage(settings) {
    const value = normalizePayrollSettings(settings);
    return {
        ...value,
        // Keep legacy aliases so an older deployed page can still read the latest settings row.
        base_wage: value.legacyDailyRate,
        repair_rate: value.repairRoundRate,
        bonus_rate: value.attendanceBonus,
        extra_income: value.specialIncome,
        extra_income_cycle: value.specialIncomeCycle
    };
}

export function getLatestPayrollSettings(rows = []) {
    const settingsRows = rows
        .filter(row => row?.entry_type === "payroll_settings")
        .sort((a, b) => String(b.saved_at ?? "").localeCompare(String(a.saved_at ?? "")));
    return normalizePayrollSettings(settingsRows[0]?.payroll_settings ?? {});
}

function validDate(year, month, day, endOfDay = false) {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return new Date(year, month, Math.min(day, lastDay), endOfDay ? 23 : 0, endOfDay ? 59 : 0, endOfDay ? 59 : 0, endOfDay ? 999 : 0);
}

export function createSalaryPeriod(endYear, endMonth, rawSettings = {}) {
    const settings = normalizePayrollSettings(rawSettings);
    const endDate = validDate(endYear, endMonth, settings.salaryPeriodEndDay, true);
    const crossesMonth = settings.salaryPeriodStartDay > settings.salaryPeriodEndDay;
    const startMonth = crossesMonth ? endMonth - 1 : endMonth;
    const startDate = validDate(endYear, startMonth, settings.salaryPeriodStartDay);
    const key = `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, "0")}`;
    const legacyKey = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, "0")}-${String(startDate.getDate()).padStart(2, "0")}`;
    return { key, legacyKey, startDate, endDate };
}

export function getSalaryPeriod(anchor = new Date(), rawSettings = {}) {
    const date = parseWorkDate(anchor) ?? new Date();
    const settings = normalizePayrollSettings(rawSettings);
    let period = createSalaryPeriod(date.getFullYear(), date.getMonth(), settings);
    if (date > period.endDate) period = createSalaryPeriod(date.getFullYear(), date.getMonth() + 1, settings);
    if (date < period.startDate) period = createSalaryPeriod(date.getFullYear(), date.getMonth() - 1, settings);
    return period;
}

export function listSalaryPeriods(count = 12, anchor = new Date(), rawSettings = {}) {
    const current = getSalaryPeriod(anchor, rawSettings);
    const periods = [];
    for (let offset = 0; offset < count; offset += 1) {
        periods.push(createSalaryPeriod(current.endDate.getFullYear(), current.endDate.getMonth() - offset, rawSettings));
    }
    return periods;
}

export function parseWorkDate(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return new Date(value.getTime());
    if (typeof value !== "string" || !value) return null;
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    const date = match
        ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
        : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

export function isDateInPeriod(value, period) {
    const date = parseWorkDate(value);
    return Boolean(date && date >= period.startDate && date <= period.endDate);
}

export function formatSalaryPeriod(period, locale = "th-TH") {
    const formatter = new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric" });
    return `${formatter.format(period.startDate)} - ${formatter.format(period.endDate)}`;
}

export function calculateDailyRate(rawSettings = {}) {
    const settings = normalizePayrollSettings(rawSettings);
    return settings.employmentType === "daily"
        ? settings.legacyDailyRate
        : settings.monthlySalary / settings.monthlyDivisor;
}

export function calculateHourlyRate(rawSettings = {}) {
    const settings = normalizePayrollSettings(rawSettings);
    return roundMoney(calculateDailyRate(settings) / settings.standardHoursPerDay);
}

export function roundMoney(value) {
    return Math.round((numberOr(value, 0) + Number.EPSILON) * 100) / 100;
}

export function calculateOT(hours, multiplier, rawSettings = {}) {
    const safeHours = Math.max(0, numberOr(hours, 0));
    const safeMultiplier = Math.max(0, numberOr(multiplier, normalizePayrollSettings(rawSettings).defaultOtMultiplier));
    return roundMoney(calculateHourlyRate(rawSettings) * safeHours * safeMultiplier);
}

export function calculateHolidayPay(dayFraction = 1, multiplier, rawSettings = {}) {
    const settings = normalizePayrollSettings(rawSettings);
    const fraction = Math.max(0, numberOr(dayFraction, 1));
    const safeMultiplier = Math.max(0, numberOr(multiplier, settings.holidayMultiplier));
    return calculateOT(settings.standardHoursPerDay * fraction, safeMultiplier, settings);
}

export function calculateScheduledHalfDayPay(rawSettings = {}) {
    const settings = normalizePayrollSettings(rawSettings);
    return calculateOT(settings.standardHoursPerDay * settings.halfDayMultiplier, 1, settings);
}

export function calculateSocialSecurity(rawSettings = {}) {
    const settings = normalizePayrollSettings(rawSettings);
    if (settings.employmentType !== "monthly") return 0;
    return roundMoney(Math.min(settings.monthlySalary * settings.socialSecurityRate, settings.socialSecurityMax));
}

const fullWorkStatuses = new Set(["เต็มวัน", "ทำงาน", "ทำงานปกติ"]);
const scheduledHalfStatuses = new Set(["ครึ่งวัน", "ครึ่งวันตามตาราง"]);
const paidHolidayStatuses = new Set(["นักขัตฤกษ์", "ทำงานวันหยุด", "ทำงานวันนักขัตฤกษ์"]);

export function getWorkStatusLabel(rawStatus) {
    const status = String(rawStatus ?? "");
    if (fullWorkStatuses.has(status)) return "ทำงานปกติ";
    if (scheduledHalfStatuses.has(status)) return "ทำงานครึ่งวันตามตาราง";
    return status;
}

function statusOf(log) {
    if (log?.work_status) return String(log.work_status);
    if (numberOr(log?.fullDay, 0) > 0) return "เต็มวัน";
    if (numberOr(log?.halfDay, 0) > 0) return "ครึ่งวัน";
    if (log?.holidayWorked || log?.holiday_worked || numberOr(log?.holiday, 0) > 0) return "ทำงานวันหยุด";
    return "";
}

function isHolidayWorkLog(log) {
    return paidHolidayStatuses.has(statusOf(log));
}

export function calculateAttendanceStats(workLogs = [], rawSettings = {}) {
    const settings = normalizePayrollSettings(rawSettings);
    const stats = {
        workedDays: 0, scheduledHalfDays: 0, leaveDays: 0, absentDays: 0,
        holidayWorkedDays: 0, repairRounds: 0, otHours: 0
    };

    workLogs.forEach(log => {
        const status = statusOf(log);
        if (fullWorkStatuses.has(status)) stats.workedDays += 1;
        if (scheduledHalfStatuses.has(status)) {
            stats.workedDays += settings.halfDayMultiplier;
            stats.scheduledHalfDays += 1;
            if (settings.employmentType === "monthly") stats.otHours += settings.standardHoursPerDay * settings.halfDayMultiplier;
        }
        if (status === "ลา") stats.leaveDays += 1;
        if (status === "ลาครึ่งวัน") stats.leaveDays += settings.halfDayMultiplier;
        if (status === "ขาดงาน") stats.absentDays += 1;
        if (status === "ขาดครึ่งวัน") stats.absentDays += settings.halfDayMultiplier;
        if (isHolidayWorkLog(log)) {
            const fraction = Math.max(0, numberOr(log.holiday_fraction ?? log.holidayFraction ?? (typeof log.holiday === "number" ? log.holiday : undefined), status.includes("ครึ่งวัน") ? settings.halfDayMultiplier : 1));
            stats.holidayWorkedDays += fraction;
            stats.workedDays += fraction;
            stats.otHours += settings.standardHoursPerDay * fraction;
        }
        stats.repairRounds += Math.max(0, numberOr(log.repair_count ?? log.repairRounds, 0));
        stats.otHours += Math.max(0, numberOr(log.ot_hours ?? log.otHours, 0));
    });
    return stats;
}

export function calculateSalarySummary({ workLogs = [], deductions = [], settings: rawSettings = {} } = {}) {
    const settings = normalizePayrollSettings(rawSettings);
    const attendance = calculateAttendanceStats(workLogs, settings);
    const otHoursByMultiplier = Object.fromEntries(settings.otMultipliers.map(multiplier => [String(multiplier), 0]));
    let scheduledHalfHours = 0;
    let holidayHours = 0;
    let holidayPay = 0;

    workLogs.forEach(log => {
        const status = statusOf(log);
        const hours = Math.max(0, numberOr(log.ot_hours ?? log.otHours, 0));
        const multiplier = numberOr(log.ot_multiplier ?? log.otMultiplier, settings.defaultOtMultiplier);
        const key = String(multiplier);
        otHoursByMultiplier[key] = (otHoursByMultiplier[key] ?? 0) + hours;

        if (settings.employmentType === "monthly" && scheduledHalfStatuses.has(status)) {
            const halfHours = settings.standardHoursPerDay * settings.halfDayMultiplier;
            scheduledHalfHours += halfHours;
            otHoursByMultiplier["1"] = (otHoursByMultiplier["1"] ?? 0) + halfHours;
        }

        if (isHolidayWorkLog(log)) {
            const fraction = log.holiday_fraction ?? log.holidayFraction ?? (typeof log.holiday === "number" ? log.holiday : 1);
            const holidayMultiplier = Math.max(0, numberOr(log.holiday_multiplier, settings.holidayMultiplier));
            const paidHours = settings.standardHoursPerDay * Math.max(0, numberOr(fraction, 1));
            holidayHours += paidHours;
            const holidayKey = String(holidayMultiplier);
            otHoursByMultiplier[holidayKey] = (otHoursByMultiplier[holidayKey] ?? 0) + paidHours;
            holidayPay = roundMoney(holidayPay + calculateOT(paidHours, holidayMultiplier, settings));
        }
    });

    const otByMultiplier = Object.fromEntries(Object.entries(otHoursByMultiplier).map(([multiplier, hours]) => [
        multiplier,
        calculateOT(hours, Number(multiplier), settings)
    ]));

    const baseSalary = settings.employmentType === "monthly"
        ? settings.monthlySalary
        : attendance.workedDays * settings.legacyDailyRate;
    const scheduledHalfPay = settings.employmentType === "monthly" ? calculateOT(scheduledHalfHours, 1, settings) : 0;
    const repairPay = roundMoney(attendance.repairRounds * settings.repairRoundRate);
    const totalOT = roundMoney(Object.values(otByMultiplier).reduce((sum, value) => sum + value, 0));
    const manualDeductions = roundMoney(deductions.reduce((sum, item) => sum + Math.max(0, numberOr(item.amount, 0)), 0));
    const socialSecurity = calculateSocialSecurity(settings);
    const totalDeductions = roundMoney(manualDeductions + socialSecurity);
    const grossIncome = roundMoney(baseSalary + settings.attendanceBonus + repairPay + totalOT + settings.specialIncome);

    return {
        settings, attendance, baseSalary, attendanceBonus: settings.attendanceBonus,
        scheduledHalfHours, holidayHours, scheduledHalfPay, repairPay, otHoursByMultiplier, otByMultiplier, totalOT,
        holidayPay, specialIncome: settings.specialIncome, manualDeductions, socialSecurity,
        totalDeductions, grossIncome, netIncome: roundMoney(grossIncome - totalDeductions)
    };
}

export function settingsForPeriod(rows, period) {
    const settingsRows = rows
        .filter(row => row?.entry_type === "payroll_settings")
        .sort((a, b) => String(b.saved_at ?? "").localeCompare(String(a.saved_at ?? "")));
    const normalizedRows = settingsRows.map(row => normalizePayrollSettings(row.payroll_settings ?? {}));
    const periodSettings = normalizedRows.find(value => [period.key, period.legacyKey].includes(value.specialIncomeCycle));
    const settings = periodSettings ?? getLatestPayrollSettings(settingsRows);
    return {
        ...settings,
        specialIncome: periodSettings?.specialIncome ?? (!settings.specialIncomeCycle ? settings.specialIncome : 0)
    };
}

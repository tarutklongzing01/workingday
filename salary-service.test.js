import test from "node:test";
import assert from "node:assert/strict";
import {
    DEFAULT_PAYROLL_SETTINGS,
    calculateDailyRate,
    calculateHourlyRate,
    calculateSocialSecurity,
    calculateSalarySummary,
    createSalaryPeriod,
    getSalaryPeriod,
    getWorkStatusLabel,
    normalizePayrollSettings,
    settingsForPeriod,
    settingsForStorage
} from "./salary-service.js";

test("Case 1: salary plus attendance bonus deducts 5% social security", () => {
    const summary = calculateSalarySummary({
        settings: { monthlySalary: 13000, attendanceBonus: 900 },
        workLogs: [],
        deductions: []
    });
    assert.equal(summary.grossIncome, 13900);
    assert.equal(summary.socialSecurity, 650);
    assert.equal(summary.netIncome, 13250);
    assert.equal(summary.baseSalary, 13000);
});

test("Case 2: all income components minus deduction is 15,500", () => {
    const settings = {
        monthlySalary: 13000,
        attendanceBonus: 900,
        repairRoundRate: 50,
        monthlyDivisor: 65,
        standardHoursPerDay: 1,
        legacyDailyRate: 200,
        socialSecurityRate: 0,
        holidayMultiplier: 1,
        specialIncome: 1000
    };
    const summary = calculateSalarySummary({
        settings,
        workLogs: [{
            work_status: "ทำงานวันหยุด",
            repair_count: 10,
            ot_hours: 1.5,
            ot_multiplier: 1,
            holiday_fraction: 1
        }],
        deductions: [{ amount: 400 }]
    });
    assert.equal(summary.repairPay, 500);
    assert.equal(summary.totalOT, 500);
    assert.equal(summary.holidayPay, 200);
    assert.equal(summary.netIncome, 15500);
});

test("default derived daily and hourly rates use one central formula", () => {
    assert.equal(calculateDailyRate(DEFAULT_PAYROLL_SETTINGS), 13000 / 30);
    assert.equal(calculateHourlyRate(DEFAULT_PAYROLL_SETTINGS), 54.17);
    assert.equal(calculateSocialSecurity(DEFAULT_PAYROLL_SETTINGS), 650);
});

test("legacy work statuses use the current unambiguous display labels", () => {
    assert.equal(getWorkStatusLabel("เต็มวัน"), "ทำงานปกติ");
    assert.equal(getWorkStatusLabel("ทำงาน"), "ทำงานปกติ");
    assert.equal(getWorkStatusLabel("ครึ่งวัน"), "ทำงานครึ่งวันตามตาราง");
    assert.equal(getWorkStatusLabel("ทำงานวันนักขัตฤกษ์"), "ทำงานวันนักขัตฤกษ์");
});

test("legacy settings migrate without losing legacy values", () => {
    const migrated = normalizePayrollSettings({ base_wage: 500, repair_rate: 75, bonus_rate: 1000, extra_income: 250 });
    assert.equal(migrated.employmentType, "monthly");
    assert.equal(migrated.monthlySalary, 13000);
    assert.equal(migrated.legacyDailyRate, 500);
    assert.equal(migrated.repairRoundRate, 75);
    assert.equal(migrated.attendanceBonus, 1000);
    assert.equal(migrated.specialIncome, 250);
    const stored = settingsForStorage(migrated);
    assert.equal(stored.base_wage, 500);
    assert.equal(stored.repair_rate, 75);
});

test("salary period is 26 of prior month through 25 of selected month", () => {
    const period = createSalaryPeriod(2026, 7, DEFAULT_PAYROLL_SETTINGS);
    assert.deepEqual(
        [period.startDate.getFullYear(), period.startDate.getMonth(), period.startDate.getDate()],
        [2026, 6, 26]
    );
    assert.deepEqual(
        [period.endDate.getFullYear(), period.endDate.getMonth(), period.endDate.getDate()],
        [2026, 7, 25]
    );
    assert.equal(getSalaryPeriod(new Date(2026, 7, 10)).key, "2026-08");
    assert.equal(getSalaryPeriod(new Date(2026, 7, 26)).key, "2026-09");
});

test("scheduled Saturday adds four hours at the rounded 1x hourly rate", () => {
    const summary = calculateSalarySummary({
        settings: DEFAULT_PAYROLL_SETTINGS,
        workLogs: [{ work_status: "ครึ่งวันตามตาราง" }],
        deductions: []
    });
    assert.equal(summary.baseSalary, 13000);
    assert.equal(summary.scheduledHalfHours, 4);
    assert.equal(summary.scheduledHalfPay, 216.68);
    assert.equal(summary.otHoursByMultiplier["1"], 4);
    assert.equal(summary.totalOT, 216.68);
    assert.equal(summary.socialSecurity, 650);
    assert.equal(summary.netIncome, 13466.68);
});

test("public holiday adds eight hours at 1x for both current and legacy rows", () => {
    const current = calculateSalarySummary({
        settings: DEFAULT_PAYROLL_SETTINGS,
        workLogs: [{ entry_type: "work_log", work_status: "นักขัตฤกษ์" }]
    });
    const legacy = calculateSalarySummary({
        settings: DEFAULT_PAYROLL_SETTINGS,
        workLogs: [{ work_status: "นักขัตฤกษ์" }]
    });
    assert.equal(current.holidayHours, 8);
    assert.equal(current.holidayPay, 433.36);
    assert.equal(current.otHoursByMultiplier["1"], 8);
    assert.equal(legacy.holidayPay, 433.36);
});

test("26 July through 25 August uses four scheduled half days and three public holidays", () => {
    const summary = calculateSalarySummary({
        settings: DEFAULT_PAYROLL_SETTINGS,
        workLogs: [
            ...Array.from({ length: 4 }, () => ({ work_status: "ครึ่งวัน" })),
            ...Array.from({ length: 3 }, () => ({ entry_type: "work_log", work_status: "นักขัตฤกษ์" })),
            { work_status: "เต็มวัน", repair_count: 17 }
        ]
    });
    assert.equal(summary.scheduledHalfPay, 866.72);
    assert.equal(summary.holidayPay, 1300.08);
    assert.equal(summary.otHoursByMultiplier["1"], 40);
    assert.equal(summary.totalOT, 2166.8);
    assert.equal(summary.repairPay, 850);
    assert.equal(summary.grossIncome, 16916.8);
    assert.equal(summary.socialSecurity, 650);
    assert.equal(summary.netIncome, 16266.8);
});

test("payslip example totals 16,966.80 gross and 16,316.80 net", () => {
    const summary = calculateSalarySummary({
        settings: DEFAULT_PAYROLL_SETTINGS,
        workLogs: [
            ...Array.from({ length: 4 }, () => ({ work_status: "ครึ่งวันตามตาราง" })),
            ...Array.from({ length: 3 }, () => ({ entry_type: "work_log", work_status: "ทำงานวันนักขัตฤกษ์" })),
            { work_status: "ทำงานปกติ", repair_count: 18 }
        ]
    });
    assert.equal(summary.attendance.otHours, 40);
    assert.equal(summary.otByMultiplier["1"], 2166.8);
    assert.equal(summary.repairPay, 900);
    assert.equal(summary.grossIncome, 16966.8);
    assert.equal(summary.totalDeductions, 650);
    assert.equal(summary.netIncome, 16316.8);
});

test("legacy fullDay, halfDay, holiday, repairRounds and otHours fields remain readable", () => {
    const summary = calculateSalarySummary({
        settings: { monthlySalary: 13000, attendanceBonus: 900, socialSecurityRate: 0 },
        workLogs: [
            { fullDay: 1, repairRounds: 2, otHours: 1, otMultiplier: 1 },
            { halfDay: 1 },
            { holiday: 0.5 }
        ]
    });
    assert.equal(summary.attendance.workedDays, 2);
    assert.equal(summary.attendance.repairRounds, 2);
    assert.equal(summary.attendance.otHours, 9);
    assert.equal(summary.attendance.holidayWorkedDays, 0.5);
    assert.equal(summary.totalDeductions, 0);
});

test("historical salary periods use their saved settings snapshot", () => {
    const august = createSalaryPeriod(2026, 7);
    const rows = [
        { entry_type: "payroll_settings", saved_at: "2026-09-01", payroll_settings: { monthlySalary: 14000, specialIncomeCycle: "2026-09" } },
        { entry_type: "payroll_settings", saved_at: "2026-08-01", payroll_settings: { monthlySalary: 13000, specialIncome: 500, specialIncomeCycle: "2026-08" } }
    ];
    const settings = settingsForPeriod(rows, august);
    assert.equal(settings.monthlySalary, 13000);
    assert.equal(settings.specialIncome, 500);
});

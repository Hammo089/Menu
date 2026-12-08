import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source = readFileSync(new URL('../src/personnel/core.ts', import.meta.url), 'utf8'),
  compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText;
const c = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));
const h = {
  kind: 'work',
  arrival: '11:15',
  departure: '19:15',
  breakStart: '14:00',
  breakEnd: '15:00',
  overnight: false,
  note: '',
};
test('time calculation preserves minute accuracy, validates pauses and real Paris DST', () => {
  assert.equal(c.calculate('2026-01-02', h).minutes, 420);
  assert.equal(c.decimal(151 * 60 + 40), '151,67');
  assert.throws(() => c.calculate('2026-01-02', { ...h, breakEnd: '' }), /deux/);
  assert.throws(() => c.calculate('2026-01-02', { ...h, departure: '09:00' }), /lendemain/);
  assert.equal(
    c.calculate('2026-03-29', {
      ...h,
      arrival: '01:00',
      departure: '04:00',
      breakStart: '',
      breakEnd: '',
    }).minutes,
    120,
  );
  assert.equal(
    c.calculate('2026-10-25', {
      ...h,
      arrival: '01:00',
      departure: '04:00',
      breakStart: '',
      breakEnd: '',
    }).minutes,
    240,
  );
  assert.throws(() => c.calculate('2026-03-29', { ...h, arrival: '02:30' }), /inexistante/);
});
test('overnight work and pauses split across month and ISO week boundaries; pending corrections excluded', () => {
  const approved = {
    ...h,
    arrival: '22:00',
    departure: '06:00',
    breakStart: '01:00',
    breakEnd: '01:30',
    overnight: true,
  };
  const day = {
    work_date: '2026-01-31',
    employee_id: 'a',
    approved,
    proposed: { ...approved, departure: '08:00' },
    proposal_state: 'pending',
  };
  const january = c.totals([day], '2026-01'),
    february = c.totals([day], '2026-02');
  assert.equal(january.minutes, 120);
  assert.equal(january.pauses, 0);
  assert.equal(february.minutes, 330);
  assert.equal(february.pauses, 30);
  assert.equal(february.worked, 1);
  const sunday = { ...day, work_date: '2026-02-01' };
  const sum = c.totals([sunday], '2026-02');
  assert.equal(sum.weeks['2026-01-26'], 120);
  assert.equal(sum.weeks['2026-02-02'], 330);
  assert.equal(c.totals([{ ...day, approved: null }], '2026-01').minutes, 0);
});
test('French metropolitan holiday calendar, month lengths and leap years are generated', () => {
  assert.equal(c.dates('2024-02').length, 29);
  assert.equal(c.dates('2026-02').length, 28);
  assert.equal(c.dates('2026-04').length, 30);
  const holidays = c.holidays(2026);
  assert.equal(Object.keys(holidays).length, 11);
  assert.equal(holidays['2026-04-06'], 'Lundi de Pâques');
  assert.ok(holidays['2026-05-01'].includes('1er mai'));
  assert.equal(holidays['2026-04-03'], undefined);
});

test('accountant daily rows reconcile with real monthly totals across a midnight boundary', () => {
  const reportSource = readFileSync(
    new URL('../src/personnel/reports.ts', import.meta.url),
    'utf8',
  );
  const body = reportSource.slice(
    reportSource.indexOf('export function reportRows'),
    reportSource.indexOf('const clean ='),
  );
  const js = ts.transpileModule(body.replace('export function', 'function'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  const rows = new Function(
    'rangeDates',
    'reportPeriod',
    'periodTotals',
    'frenchDate',
    'holidays',
    'allocations',
    'kinds',
    'hm',
    js + '; return reportRows;',
  )(
    c.rangeDates,
    c.reportPeriod,
    c.periodTotals,
    c.frenchDate,
    c.holidays,
    c.allocations,
    c.kinds,
    c.hm,
  );
  const day = {
    work_date: '2026-01-31',
    approved: {
      ...h,
      arrival: '22:00',
      departure: '06:00',
      breakStart: '01:00',
      breakEnd: '01:30',
      overnight: true,
    },
  };
  const january = rows({ snapshot: { month: '2026-01', days: [day] } }),
    february = rows({ snapshot: { month: '2026-02', days: [day] } });
  assert.equal(january[30][8], '2 h 00');
  assert.equal(
    january.reduce((sum, r) => sum + (Number(r[9]) || 0), 0),
    2,
  );
  assert.equal(february[0][3], 'Report de veille');
  assert.equal(february[0][8], '5 h 30');
  assert.equal(
    february.reduce((sum, r) => sum + (Number(r[9]) || 0), 0),
    5.5,
  );
});

test('custom periods clip real work and breaks at both boundaries, across months and years', () => {
  const d = {
    work_date: '2026-12-31',
    approved: {
      ...h,
      arrival: '22:00',
      departure: '06:00',
      overnight: true,
      breakStart: '23:30',
      breakEnd: '00:30',
    },
  };
  assert.equal(c.periodTotals([d], '2026-12-31', '2026-12-31').minutes, 90);
  assert.equal(c.periodTotals([d], '2026-12-31', '2026-12-31').pauses, 30);
  assert.equal(c.periodTotals([d], '2027-01-01', '2027-01-01').minutes, 330);
  assert.equal(c.periodTotals([d], '2027-01-01', '2027-01-01').pauses, 30);
  assert.equal(c.periodTotals([d], '2026-12-31', '2027-01-01').minutes, 420);
  assert.equal(
    c.periodTotals([{ ...d, approved: null, proposed: d.approved }], '2026-12-31', '2027-01-01')
      .minutes,
    0,
  );
  assert.equal(c.frenchDate('2026-12-06'), '06/12/2026');
  assert.equal(c.rangeDates('2026-11-15', '2026-11-30').length, 16);
  assert.throws(() => c.rangeDates('2026-12-02', '2026-12-01'), /valide/);
});

test('internal Paris dates use numeric parts, independent of browser date punctuation', async () => {
  const { runInNewContext } = await import('node:vm');
  class PunctuatedDateTimeFormat extends Intl.DateTimeFormat {
    get format() {
      return () => {
        throw new Error('Localized text is not an ISO date');
      };
    }
  }
  const script = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const context = {
    exports: {},
    Intl: { ...Intl, DateTimeFormat: PunctuatedDateTimeFormat, NumberFormat: Intl.NumberFormat },
  };
  runInNewContext('Array.prototype.at=undefined;' + script, context);
  const core = context.exports;
  assert.equal(core.parisToday(new Date('2026-12-31T23:30:00Z')), '2027-01-01');
  assert.equal(core.monthEnd('2028-02'), '2028-02-29');
  assert.equal(core.calculate('2026-12-08', h).minutes, 420);
  assert.equal(core.totals([{ work_date: '2026-12-08', approved: h }], '2026-12').minutes, 420);
  assert.throws(() => core.dates('2026-13'), /Mois invalide/);
  assert.throws(() => core.rangeDates('2026-02-31', '2026-03-01'), /valide/);
});

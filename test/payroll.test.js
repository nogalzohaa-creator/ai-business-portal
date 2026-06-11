import { describe, it, expect } from 'bun:test';
import { calcEmployeePay, buildPayrollBatch, DEFAULT_TAX_RATES } from '../src/domain/payroll.js';

describe('calcEmployeePay', () => {
  it('рахує ПДФО 18%, ВЗ 5%, ЄСВ 22%', () => {
    const r = calcEmployeePay(10000);
    expect(r.pdfo).toBe(1800);
    expect(r.vz).toBe(500);
    expect(r.esv).toBe(2200);
    expect(r.net).toBe(7700);
    expect(r.employerCost).toBe(12200);
  });
  it('net + податки = gross', () => {
    const r = calcEmployeePay(35000);
    expect(r.net + r.pdfo + r.vz).toBeCloseTo(r.gross, 2);
  });
  it('кидає помилку на некоректну ЗП', () => {
    expect(() => calcEmployeePay(0)).toThrow();
    expect(() => calcEmployeePay(-5)).toThrow();
  });
});

describe('buildPayrollBatch', () => {
  const employees = [
    { id: 'e1', name: 'Іваненко П.О.', position: 'Менеджер', salary: 35000, iban: 'UA1' },
    { id: 'e2', name: 'Сидоренко М.І.', position: 'Бухгалтер', salary: 42000, iban: 'UA2' },
  ];

  it('формує рядки та платіжки', () => {
    const b = buildPayrollBatch({ employees, period: 'червень 2026' });
    expect(b.lines.length).toBe(2);
    // по платіжці на кожного працівника + ПДФО + ВЗ + ЄСВ
    expect(b.payments.length).toBe(5);
    expect(b.totals.gross).toBe(77000);
    expect(b.totals.pdfo).toBe(77000 * 0.18);
    expect(b.totals.vz).toBe(77000 * 0.05);
    expect(b.totals.esv).toBe(77000 * 0.22);
  });

  it('сума платіжок = виплати + всі податки', () => {
    const b = buildPayrollBatch({ employees, period: 'червень 2026' });
    const paySum = b.payments.reduce((a, p) => a + p.amount, 0);
    expect(paySum).toBeCloseTo(b.totals.net + b.totals.pdfo + b.totals.vz + b.totals.esv, 2);
  });

  it('призначення платежу містить період', () => {
    const b = buildPayrollBatch({ employees, period: 'червень 2026' });
    for (const p of b.payments) expect(p.purpose).toContain('червень 2026');
  });

  it('кидає помилку без працівників', () => {
    expect(() => buildPayrollBatch({ employees: [], period: 'x' })).toThrow();
  });
});

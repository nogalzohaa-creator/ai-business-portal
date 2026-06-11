import { describe, it, expect } from 'bun:test';
import { formatDocNumber, calcItems, buildDocument, renderDocumentHtml, renderPayrollHtml } from '../src/domain/documents.js';
import { buildPayrollBatch } from '../src/domain/payroll.js';

const seller = { name: 'ТОВ «Тест»', edrpou: '11111111', iban: 'UA00', director: 'Директор Т.Т.' };
const buyer = { name: 'ТОВ «Покупець»', edrpou: '22222222' };

describe('formatDocNumber', () => {
  it('формує номери з префіксами', () => {
    expect(formatDocNumber('invoice', 2026, 1)).toBe('ІНВ-2026-0001');
    expect(formatDocNumber('act', 2026, 123)).toBe('АКТ-2026-0123');
  });
});

describe('calcItems', () => {
  it('рахує суми позицій та підсумок', () => {
    const r = calcItems([
      { name: 'Послуга А', qty: 2, price: 100.5 },
      { name: 'Послуга Б', qty: 1, price: 50 },
    ]);
    expect(r.lines[0].sum).toBe(201);
    expect(r.subtotal).toBe(251);
    expect(r.total).toBe(251);
  });
  it('рахує ПДВ', () => {
    const r = calcItems([{ name: 'A', qty: 1, price: 1000 }], { vatRate: 0.2 });
    expect(r.vat).toBe(200);
    expect(r.total).toBe(1200);
  });
  it('валідує вхідні дані', () => {
    expect(() => calcItems([])).toThrow();
    expect(() => calcItems([{ name: '', qty: 1, price: 1 }])).toThrow();
    expect(() => calcItems([{ name: 'A', qty: 0, price: 1 }])).toThrow();
    expect(() => calcItems([{ name: 'A', qty: 1, price: -1 }])).toThrow();
  });
});

describe('buildDocument', () => {
  it('створює рахунок із сумою прописом', () => {
    const doc = buildDocument({
      type: 'invoice', number: 'ІНВ-2026-0001', date: '2026-06-11',
      seller, buyer, items: [{ name: 'ІТ-підтримка', qty: 1, price: 25000 }],
    });
    expect(doc.total).toBe(25000);
    expect(doc.totalInWords).toBe("Двадцять п'ять тисяч гривень 00 копійок");
    expect(doc.number).toBe('ІНВ-2026-0001');
  });
  it('валідує сторони та тип', () => {
    expect(() => buildDocument({ type: 'x', seller, buyer, items: [{ name: 'A', price: 1 }] })).toThrow();
    expect(() => buildDocument({ type: 'invoice', seller: {}, buyer, items: [{ name: 'A', price: 1 }] })).toThrow();
  });
});

describe('renderDocumentHtml', () => {
  const doc = buildDocument({
    type: 'act', number: 'АКТ-2026-0007', date: '2026-06-11',
    seller, buyer, items: [{ name: 'Консультація <script>', qty: 3, price: 1500 }],
  });
  const html = renderDocumentHtml(doc);
  it('містить ключові реквізити', () => {
    expect(html).toContain('АКТ-2026-0007');
    expect(html).toContain('Акт виконаних робіт');
    expect(html).toContain('ТОВ «Покупець»');
    expect(html).toContain('4 500,00 грн');
  });
  it('екранує HTML (захист від XSS)', () => {
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

describe('renderPayrollHtml', () => {
  it('містить відомість та платіжки', () => {
    const batch = buildPayrollBatch({
      employees: [{ id: 'e1', name: 'Іваненко П.О.', position: 'Менеджер', salary: 10000, iban: 'UA1' }],
      period: 'червень 2026',
      payer: seller,
    });
    const html = renderPayrollHtml({ id: 'pr1', ...batch });
    expect(html).toContain('червень 2026');
    expect(html).toContain('ПДФО');
    expect(html).toContain('Військовий збір');
    expect(html).toContain('ЄСВ');
    expect(html).toContain('7 700,00 грн'); // до виплати
  });
});

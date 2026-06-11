// Розрахунок зарплати та формування платіжних доручень (Україна, 2026).
// Ставки можна перевизначити у налаштуваннях (KV: settings.taxRates).

import { round2 } from './money.js';

export const DEFAULT_TAX_RATES = {
  pdfo: 0.18, // ПДФО — податок на доходи фізичних осіб (утримується із ЗП)
  vz: 0.05,   // Військовий збір (утримується із ЗП; 5% з 01.12.2024)
  esv: 0.22,  // ЄСВ — єдиний соціальний внесок (нараховується "зверху", сплачує роботодавець)
};

// Розрахунок по одному працівнику від суми нарахованої (gross) ЗП.
export function calcEmployeePay(gross, rates = DEFAULT_TAX_RATES) {
  const g = round2(gross);
  if (!(g > 0)) throw new Error('Нарахована ЗП має бути додатним числом');
  const pdfo = round2(g * rates.pdfo);
  const vz = round2(g * rates.vz);
  const esv = round2(g * rates.esv);
  const net = round2(g - pdfo - vz);
  return { gross: g, pdfo, vz, esv, net, employerCost: round2(g + esv) };
}

// Формує пакет платіжних доручень для відомості:
// - по кожному працівнику: виплата net на картку/рахунок
// - зведені платіжки: ПДФО, ВЗ, ЄСВ до бюджету
export function buildPayrollBatch({ employees, period, rates = DEFAULT_TAX_RATES, payer }) {
  if (!Array.isArray(employees) || employees.length === 0) {
    throw new Error('Не передано жодного працівника');
  }
  const lines = employees.map((e) => {
    const calc = calcEmployeePay(e.salary, rates);
    return {
      employeeId: e.id,
      name: e.name,
      position: e.position || '',
      iban: e.iban || '',
      taxId: e.taxId || '',
      ...calc,
    };
  });
  const sum = (k) => round2(lines.reduce((a, l) => a + l[k], 0));
  const totals = {
    gross: sum('gross'), pdfo: sum('pdfo'), vz: sum('vz'),
    esv: sum('esv'), net: sum('net'), employerCost: sum('employerCost'),
  };

  const payments = [];
  for (const l of lines) {
    payments.push({
      type: 'salary',
      recipient: l.name,
      recipientIban: l.iban,
      amount: l.net,
      purpose: `Заробітна плата за ${period}. ${l.name}. Без ПДВ.`,
    });
  }
  payments.push({
    type: 'tax',
    recipient: 'Державний бюджет (ПДФО)',
    recipientIban: '',
    amount: totals.pdfo,
    purpose: `ПДФО із заробітної плати за ${period}. Код 11010100. Без ПДВ.`,
  });
  payments.push({
    type: 'tax',
    recipient: 'Державний бюджет (Військовий збір)',
    recipientIban: '',
    amount: totals.vz,
    purpose: `Військовий збір із заробітної плати за ${period}. Код 11011000. Без ПДВ.`,
  });
  payments.push({
    type: 'tax',
    recipient: 'Пенсійний фонд (ЄСВ)',
    recipientIban: '',
    amount: totals.esv,
    purpose: `ЄСВ (22%) на заробітну плату за ${period}. Без ПДВ.`,
  });

  return {
    period,
    payer: payer || null,
    rates,
    lines,
    totals,
    payments,
    createdAt: new Date().toISOString(),
  };
}

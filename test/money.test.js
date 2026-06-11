import { describe, it, expect } from 'bun:test';
import { round2, formatMoney, plural, intToWordsUk, moneyToWordsUk } from '../src/domain/money.js';

describe('round2', () => {
  it('коректно округлює', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(round2(2.674999)).toBe(2.67);
    expect(round2(10)).toBe(10);
  });
});

describe('formatMoney', () => {
  it('форматує з пробілами та комою', () => {
    expect(formatMoney(1234567.5)).toBe('1 234 567,50 грн');
    expect(formatMoney(0)).toBe('0,00 грн');
    expect(formatMoney(999.999)).toBe('1 000,00 грн');
  });
});

describe('plural', () => {
  const forms = ['гривня', 'гривні', 'гривень'];
  it('обирає правильну форму', () => {
    expect(plural(1, forms)).toBe('гривня');
    expect(plural(2, forms)).toBe('гривні');
    expect(plural(5, forms)).toBe('гривень');
    expect(plural(11, forms)).toBe('гривень');
    expect(plural(21, forms)).toBe('гривня');
    expect(plural(112, forms)).toBe('гривень');
    expect(plural(1000, forms)).toBe('гривень');
  });
});

describe('intToWordsUk', () => {
  it('базові числа', () => {
    expect(intToWordsUk(0)).toBe('нуль');
    expect(intToWordsUk(7)).toBe('сім');
    expect(intToWordsUk(15)).toBe("п'ятнадцять");
    expect(intToWordsUk(42)).toBe('сорок два');
    expect(intToWordsUk(100)).toBe('сто');
    expect(intToWordsUk(999)).toBe("дев'ятсот дев'яносто дев'ять");
  });
  it('жіночий рід для одиниць', () => {
    expect(intToWordsUk(1, true)).toBe('одна');
    expect(intToWordsUk(2, true)).toBe('дві');
  });
  it('тисячі (жіночий рід) та мільйони', () => {
    expect(intToWordsUk(1000)).toBe('одна тисяча');
    expect(intToWordsUk(2000)).toBe('дві тисячі');
    expect(intToWordsUk(5000)).toBe("п'ять тисяч");
    expect(intToWordsUk(21000)).toBe('двадцять одна тисяча');
    expect(intToWordsUk(1000000)).toBe('один мільйон');
    expect(intToWordsUk(2500000)).toBe("два мільйони п'ятсот тисяч");
    expect(intToWordsUk(1234567)).toBe('один мільйон двісті тридцять чотири тисячі п\'ятсот шістдесят сім');
  });
});

describe('moneyToWordsUk', () => {
  it('сума прописом з копійками', () => {
    expect(moneyToWordsUk(1234.56)).toBe('Одна тисяча двісті тридцять чотири гривні 56 копійок');
    expect(moneyToWordsUk(1)).toBe('Одна гривня 00 копійок');
    expect(moneyToWordsUk(2.01)).toBe('Дві гривні 01 копійка');
    expect(moneyToWordsUk(25000)).toBe("Двадцять п'ять тисяч гривень 00 копійок");
    expect(moneyToWordsUk(0.5)).toBe('Нуль гривень 50 копійок');
  });
});

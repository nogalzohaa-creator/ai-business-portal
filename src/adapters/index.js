// Фабрика адаптерів: обирає джерело даних залежно від налаштувань інтеграції.

import { DemoAdapter } from './demo.js';
import { RestCrmAdapter } from './rest.js';
import { OData1CAdapter } from './odata1c.js';

export const SETTINGS_KEY = 'settings:integration';

export const DEFAULT_SETTINGS = {
  mode: 'demo', // 'demo' | 'rest' | 'odata1c'
  rest: { baseUrl: '', apiToken: '' },
  odata1c: { baseUrl: '', username: '', password: '', entities: {} },
  accounting: { provider: '', note: '' }, // довідково: який фін-сервіс підключено
  aiModel: '', // override моделі Workers AI (порожньо = модель за замовчуванням)
};

export async function loadSettings(kv) {
  const raw = await kv.get(SETTINGS_KEY);
  if (!raw) return structuredClone(DEFAULT_SETTINGS);
  return { ...structuredClone(DEFAULT_SETTINGS), ...JSON.parse(raw) };
}

export async function saveSettings(kv, settings) {
  const merged = { ...structuredClone(DEFAULT_SETTINGS), ...settings };
  await kv.put(SETTINGS_KEY, JSON.stringify(merged));
  return merged;
}

export function createAdapter(kv, settings) {
  switch (settings.mode) {
    case 'rest':
      return new RestCrmAdapter(kv, settings.rest);
    case 'odata1c':
      return new OData1CAdapter(kv, settings.odata1c);
    case 'demo':
    default:
      return new DemoAdapter(kv);
  }
}

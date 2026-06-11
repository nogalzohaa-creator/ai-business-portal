// Спільні мок-обʼєкти для тестів.

export function makeKv() {
  const store = new Map();
  return {
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async put(key, value) { store.set(key, value); },
    async delete(key) { store.delete(key); },
    _store: store,
  };
}

// Фейкова LLM (Workers AI binding): віддає заздалегідь задані відповіді по черзі.
export function makeFakeAI(responses) {
  let i = 0;
  return {
    calls: [],
    async run(model, payload) {
      this.calls.push({ model, payload });
      const response = responses[Math.min(i, responses.length - 1)];
      i++;
      return { response: typeof response === 'string' ? response : JSON.stringify(response) };
    },
  };
}

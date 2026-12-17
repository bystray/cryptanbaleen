// bay-fig.js рассчитан на браузер. Чтобы его можно было загрузить в node (тесты, скрипты), подставляем пустые заглушки того, что он трогает при загрузке модуля.
const noop = () => {};
const el = () => ({ style: {}, dataset: {}, classList: { add: noop, remove: noop, toggle: noop }, setAttribute: noop, appendChild: noop, addEventListener: noop, remove: noop });
Object.assign(globalThis, {
  window: globalThis, addEventListener: noop,
  matchMedia: () => ({ matches: false, addEventListener: noop, addListener: noop }),
  localStorage: { getItem: () => null, setItem: noop },
  document: { head: el(), body: el(), documentElement: el(), createElement: el, getElementById: () => null, querySelector: () => null, addEventListener: noop, hidden: false },
});

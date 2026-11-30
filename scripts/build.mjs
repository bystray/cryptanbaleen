// Сборка или обновление позиций токенов: node scripts/build.mjs [ключ токена ...]  (без аргументов — все из config/tokens.json)
import { loadConfig, openDb, refreshToken } from "../src/service.mjs";

const cfg = loadConfig();
const keys = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(cfg.tokens);
const store = openDb();
for (const key of keys) {
  console.log("токен", key);
  await refreshToken(key, { store, log: (m) => console.log("  ", m) });
}
await store.close();

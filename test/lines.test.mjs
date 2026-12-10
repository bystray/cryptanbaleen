// Чтение по строкам частями: строка и многобайтный знак на границе частей не рвутся. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { forEachLine } from "../src/lines.mjs";

test("строки и русские буквы на границе частей читаются целиком, пустые пропускаются, последняя без перевода строки берётся", () => {
  const file = join(mkdtempSync(join(tmpdir(), "lines-")), "a.jsonl");
  writeFileSync(file, '{"a":"привет"}\n\n{"b":2}\nхвост');
  for (const chunk of [1, 3, 7, 1024]) {
    const out = [];
    forEachLine(file, (l) => out.push(l), chunk);
    assert.deepEqual(out, ['{"a":"привет"}', '{"b":2}', "хвост"], "часть " + chunk);
  }
});

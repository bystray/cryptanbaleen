import { test } from "node:test";
import assert from "node:assert/strict";
import { oldRedirect } from "../src/redirects.mjs";

test("старые адреса ведут на новые", () => {
  assert.equal(oldRedirect("/bay.html", "?t=offrouter"), "/bay/offrouter");
  assert.equal(oldRedirect("/bay.html", "?t=offrouter&mine=1"), "/bay/offrouter?mine=1");
  assert.equal(oldRedirect("/", "?t=pacc"), "/bay/pacc/positions");
  assert.equal(oldRedirect("/", "?t=pacc&w=0xabc"), "/bay/pacc/positions?w=0xabc");
  assert.equal(oldRedirect("/me.html", ""), "/me");
  assert.equal(oldRedirect("/me.html", "?x=1"), "/me?x=1");
});
test("без токена — на карту, чужие адреса не трогаем", () => {
  assert.equal(oldRedirect("/bay.html", ""), "/sea");
  assert.equal(oldRedirect("/", ""), "/sea");
  assert.equal(oldRedirect("/bay.html", "?t=a/../b"), "/sea");
  assert.equal(oldRedirect("/sea", ""), null);
  assert.equal(oldRedirect("/bay/offrouter", ""), null);
  assert.equal(oldRedirect("/api/sea", ""), null);
  assert.equal(oldRedirect("/admin", ""), null);
});

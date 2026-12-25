// Run: node --test tests/unit/instagram-tokens.test.mjs
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { refreshInstagramTokens } from "../../lib/instagramTokens.ts";

const realFetch = globalThis.fetch;
const realError = console.error;
afterEach(() => {
  globalThis.fetch = realFetch;
  console.error = realError;
});

function setup(tokens, onFetch) {
  const db = { ...tokens };
  const logs = [];
  console.error = (...args) => void logs.push(args.join(" "));
  globalThis.fetch = (async (input) => {
    const url = new URL(input);
    assert.equal(url.origin + url.pathname, "https://graph.instagram.com/refresh_access_token");
    assert.equal(url.searchParams.get("grant_type"), "ig_refresh_token");
    const token = url.searchParams.get("access_token");
    onFetch?.(db);
    if (token.startsWith("bad")) {
      return Response.json({ error: { code: 190, message: `Invalid ${token}` } }, { status: 400 });
    }
    if (token.startsWith("empty")) return Response.json({});
    return Response.json({ access_token: `new-${token}`, expires_in: 5183944 });
  });
  const store = {
    list: async () => Object.entries(tokens).map(([id, token]) => ({ id, slug: id, token })),
    replace: async (id, previous, next) => {
      if (db[id] !== previous) return false;
      db[id] = next;
      return true;
    },
  };
  return { db, logs, store };
}

test("stores the renewed token", async () => {
  const { db, store } = setup({ a: "t1" });
  assert.deepEqual(await refreshInstagramTokens(store), { refreshed: 1, skipped: 0, failed: 0 });
  assert.equal(db.a, "new-t1");
});

test("one failure keeps the old token, does not stop the others and never logs a token", async () => {
  const { db, logs, store } = setup({ a: "bad-secret", b: "empty-secret", c: "t3" });
  assert.deepEqual(await refreshInstagramTokens(store), { refreshed: 1, skipped: 0, failed: 2 });
  assert.deepEqual(db, { a: "bad-secret", b: "empty-secret", c: "new-t3" });
  assert.equal(logs.length, 2);
  assert.ok(!logs.join().includes("secret"));
});

test("a failed database write is counted and does not log tokens", async () => {
  const { logs, store } = setup({ a: "secret" });
  store.replace = async (_id, previous, next) => {
    throw new Error(`write failed ${previous} ${next}`);
  };
  assert.deepEqual(await refreshInstagramTokens(store), { refreshed: 0, skipped: 0, failed: 1 });
  assert.ok(!logs.join().includes("secret"));
});

test("does not overwrite an account reconnected during the refresh", async () => {
  const { db, store } = setup({ a: "t1" }, (current) => void (current.a = "reconnected"));
  assert.deepEqual(await refreshInstagramTokens(store), { refreshed: 0, skipped: 1, failed: 0 });
  assert.equal(db.a, "reconnected");
});

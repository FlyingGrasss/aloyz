import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assertBusinessJsonRevision,
  BusinessJsonRevisionConflict,
  BUSINESS_JSON_REVISION_CONFLICT_CODE,
} from "../lib/business-json-revision";

test("accepts a matching revision", () => {
  assert.doesNotThrow(() => assertBusinessJsonRevision(3, 3));
});

test("rejects a stale revision with the stable conflict code", () => {
  assert.throws(
    () => assertBusinessJsonRevision(2, 3),
    (error: unknown) =>
      error instanceof BusinessJsonRevisionConflict &&
      error.code === BUSINESS_JSON_REVISION_CONFLICT_CODE,
  );
});

test("rejects invalid or missing expected revisions", () => {
  for (const expected of [undefined, null, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, "3"]) {
    assert.throws(
      () => assertBusinessJsonRevision(expected, 3),
      (error: unknown) =>
        error instanceof BusinessJsonRevisionConflict &&
        error.code === "BUSINESS_REVISION_CONFLICT",
    );
  }
});

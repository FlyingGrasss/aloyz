import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classifySalonappyHttpStatus,
  classifySalonappyCancellation,
  checkBookingCancellation,
  parseSalonappyResponse,
  validateSalonappyEnvelope,
} from "../lib/salonappy-api";

test("classifies cancellation only from a validated explicit boolean", () => {
  assert.equal(classifySalonappyCancellation({ status: 1, data: { booking: { details: { is_cancelled: true } } } }), "cancelled");
  assert.equal(classifySalonappyCancellation({ status: 1, data: { booking: { details: { is_cancelled: false } } } }), "active");
  assert.equal(classifySalonappyCancellation({ status: 1, data: { booking: { details: {} } } }), "indeterminate");
  assert.equal(classifySalonappyCancellation({ status: 1, data: { booking: { details: { is_cancelled: "true" } } } }), "indeterminate");
  assert.equal(classifySalonappyCancellation({ status: 1, status_text: "cancelled", data: { booking: { details: { is_cancelled: 1 } } } }), "indeterminate");
  assert.equal(classifySalonappyCancellation({ status: 1, data: { booking: null } }), "indeterminate");
  assert.equal(classifySalonappyCancellation({ status: 0, data: { booking: { details: { is_cancelled: true } } } }), "indeterminate");
  assert.equal(classifySalonappyCancellation({ data: { booking: { details: { is_cancelled: true } } } }), "cancelled");
  assert.equal(classifySalonappyCancellation(null), "indeterminate");
});

test("rejects oversized cancellation batches before performing requests", async () => {
  await assert.rejects(
    checkBookingCancellation(["a", "b", "c", "d", "e"]),
    { message: "Salonappy cancellation batch is too large" },
  );
});

test("classifies HTTP failures independently from JSON parsing", () => {
  assert.equal(classifySalonappyHttpStatus(429), "rate-limited");
  assert.equal(classifySalonappyHttpStatus(503), "server-error");
  assert.equal(classifySalonappyHttpStatus(401), "http-error");
});

test("parses only JSON objects and returns sanitized diagnostics", () => {
  assert.equal(parseSalonappyResponse("<html>", 200, "text/html", "/api/booking/list").diagnostic.errorClass, "non-json");
  assert.equal(parseSalonappyResponse("{", 200, "application/json", "/api/booking/list").diagnostic.errorClass, "malformed-json");
  const result = parseSalonappyResponse('{"data":{"bookings":[]}}', 200, "application/json", "/api/booking/list");
  assert.deepEqual(result.value, { data: { bookings: [] } });
  assert.equal(result.diagnostic.errorClass, "valid-object");
  assert.doesNotMatch(JSON.stringify(result.diagnostic), /bookings/);
});

test("rejects oversized bodies and safely diagnoses without personal content", () => {
  const oversized = parseSalonappyResponse("x".repeat(1_000_001), 200, "application/json", "/api/booking/list");
  assert.equal(oversized.diagnostic.errorClass, "non-json");
  assert.equal(oversized.diagnostic.size, 1_000_000);
  assert.equal(oversized.value, undefined);
  const diagnostic = parseSalonappyResponse('{"client_name":"Private","client_phone_number":"555"}', 200, "application/json", "/api/booking/list").diagnostic;
  assert.doesNotMatch(JSON.stringify(diagnostic), /Private|555|client_name|client_phone/);
});

test("validates expected endpoint envelopes", () => {
  assert.equal(validateSalonappyEnvelope({}, "/api/booking/list"), false);
  assert.equal(validateSalonappyEnvelope({ data: {} }, "/api/booking/list"), false);
  assert.equal(validateSalonappyEnvelope({ data: { bookings: [] } }, "/api/booking/list"), true);
  assert.equal(validateSalonappyEnvelope({ data: { package_sales: [] } }, "/api/package_sale/list_v2"), true);
  assert.equal(validateSalonappyEnvelope({ status: 0, data: { bookings: [] } }, "/api/booking/list"), false);
  assert.equal(validateSalonappyEnvelope({ status: 1, data: { booking: null } }, "/api/booking/detail"), false);
  assert.equal(validateSalonappyEnvelope({ status: 1, data: { booking: {} } }, "/api/booking/detail"), true);
  assert.equal(validateSalonappyEnvelope({ data: {} }, "/api/package_sale/payments_v2"), false);
  assert.equal(validateSalonappyEnvelope({ data: { total_payment: 0, payments: [] } }, "/api/package_sale/payments_v2"), true);
  assert.equal(validateSalonappyEnvelope({ data: { total_payment: "NaN", payments: [] } }, "/api/package_sale/payments_v2"), false);
  assert.equal(validateSalonappyEnvelope({ data: { total_payment: "0", payments: null } }, "/api/package_sale/payments_v2"), false);
});

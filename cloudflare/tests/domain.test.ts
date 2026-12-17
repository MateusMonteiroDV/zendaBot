import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isPlainObject,
  isValidIsoDate,
  normalizeTimeHm,
  optionalTrimmedString,
  parseBookingDate,
  parseHm,
  resolveRelativeDate,
} from "../worker/domain/scheduling.ts";
import { TOOL_NAMES, TOOL_TO_ACTION, SCHEDULING_TOOLS } from "../worker/domain/schedulingTools.ts";
import { serializeAppointment, serializeTenant } from "../worker/domain/types.ts";

test("parseBookingDate resolves relative keywords, accepts valid ISO dates, and rejects invalid/rollover dates", () => {
  const todayIso = "2026-12-16";
  const tomorrowIso = "2026-12-17";

  assert.deepEqual(parseBookingDate(undefined, todayIso, tomorrowIso), { valid: true, isoDate: tomorrowIso });
  assert.deepEqual(parseBookingDate("tomorrow", todayIso, tomorrowIso), { valid: true, isoDate: tomorrowIso });
  assert.deepEqual(parseBookingDate("amanhã", todayIso, tomorrowIso), { valid: true, isoDate: tomorrowIso });
  assert.deepEqual(parseBookingDate("today", todayIso, tomorrowIso), { valid: true, isoDate: todayIso });
  assert.deepEqual(parseBookingDate("hoje", todayIso, tomorrowIso), { valid: true, isoDate: todayIso });
  assert.deepEqual(parseBookingDate("2026-12-20", todayIso, tomorrowIso), { valid: true, isoDate: "2026-12-20" });

  assert.deepEqual(parseBookingDate("2026-02-30", todayIso, tomorrowIso), { valid: false });
  assert.deepEqual(parseBookingDate("2026-13-45", todayIso, tomorrowIso), { valid: false });
  assert.deepEqual(parseBookingDate("next-friday", todayIso, tomorrowIso), { valid: false });
});

test("normalizeTimeHm converts 24h and 12h AM/PM inputs and rejects invalid hours/minutes", () => {
  assert.equal(normalizeTimeHm("10:00"), "10:00");
  assert.equal(normalizeTimeHm("9:05 am"), "09:05");
  assert.equal(normalizeTimeHm("12:00 am"), "00:00");
  assert.equal(normalizeTimeHm("12:30 pm"), "12:30");
  assert.equal(normalizeTimeHm("02:30 PM"), "14:30");
  assert.equal(normalizeTimeHm("23:59"), "23:59");

  assert.equal(normalizeTimeHm(undefined), null);
  assert.equal(normalizeTimeHm(""), null);
  assert.equal(normalizeTimeHm("25:00"), null);
  assert.equal(normalizeTimeHm("10:60"), null);
  assert.equal(normalizeTimeHm("0:00 am"), null);
  assert.equal(normalizeTimeHm("13:00 pm"), null);
  assert.equal(normalizeTimeHm("2026-12-20"), null);
});

test("pure domain helpers and serializers preserve expected contracts", () => {
  assert.equal(isValidIsoDate("2026-12-20"), true);
  assert.equal(isValidIsoDate("2026-02-30"), false);
  assert.equal(optionalTrimmedString("  ok  "), "ok");
  assert.equal(optionalTrimmedString("   "), undefined);
  assert.equal(optionalTrimmedString({}), undefined);
  assert.equal(isPlainObject({ a: 1 }), true);
  assert.equal(isPlainObject([]), false);
  assert.equal(isPlainObject(null), false);
  assert.deepEqual(parseHm("08:30", 9, 0), [8, 30]);
  assert.deepEqual(parseHm("bad", 9, 0), [9, 0]);
  assert.equal(resolveRelativeDate("2026-02-30", "2026-12-17"), "2026-12-17");

  assert.equal(SCHEDULING_TOOLS.length, 4);
  assert.equal(TOOL_NAMES.book, "book_appointment");
  assert.equal(TOOL_TO_ACTION.book_appointment, "book");

  const tenant = serializeTenant({
    id: "t1",
    user_name: "Dr. Lin",
    email: "lin@clinic.test",
    user_password: "secret",
    business_name: "",
    calendar_id: "primary",
    timezone: "UTC",
    business_hours_start: "08:00",
    business_hours_end: "18:00",
    appointment_duration_minutes: 30,
  });
  assert.equal(tenant.name, "Dr. Lin");
  assert.equal("user_password" in tenant, false);

  const appt = serializeAppointment({
    id: "a1",
    tenant_id: "t1",
    client_phone: "14155550100",
    client_name: "Sarah Connor",
    google_event_id: "edge-cal-1",
    start_time: "2026-12-20T10:00:00.000Z",
    end_time: "2026-12-20T10:30:00.000Z",
    status: "scheduled",
    summary: "Checkup",
    description: "",
    client_email: "",
  });
  assert.equal(appt.clientName, "Sarah Connor");
  assert.equal(appt.googleEventId, "edge-cal-1");
});

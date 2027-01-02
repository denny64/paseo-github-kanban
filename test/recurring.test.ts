import assert from "node:assert/strict";
import { test } from "node:test";
import { everyLabel, firstRun, isWall, nextRun, occurrence, wallToTime } from "../shared/recurring.ts";

const month = { count: 1, unit: "month" } as const;
const zone = "Europe/Amsterdam";

test("occurrence keeps the day of the month, also after a short one", () => {
  assert.equal(occurrence("2027-01-31T09:00", month, 1), "2027-02-28T09:00");
  assert.equal(occurrence("2027-01-31T09:00", month, 2), "2027-03-31T09:00");
  assert.equal(occurrence("2027-11-15T09:00", { count: 3, unit: "month" }, 1), "2028-02-15T09:00");
  assert.equal(occurrence("2028-02-29T09:00", { count: 1, unit: "year" }, 1), "2029-02-28T09:00");
  assert.equal(occurrence("2027-12-28T09:00", { count: 1, unit: "week" }, 1), "2028-01-04T09:00");
});

test("nine o'clock stays nine o'clock when the clocks change", () => {
  assert.equal(new Date(wallToTime("2027-01-02T09:00", zone)).toISOString(), "2027-01-02T08:00:00.000Z");
  assert.equal(new Date(wallToTime("2027-07-02T09:00", zone)).toISOString(), "2027-07-02T07:00:00.000Z");
  const day = { count: 1, unit: "day" } as const;
  assert.equal(nextRun("2027-03-27T09:00", day, zone, Date.parse("2027-03-27T12:00Z")), "2027-03-28T07:00:00.000Z");
});

test("nextRun is the first time to come, and skips what was missed", () => {
  assert.equal(nextRun("2027-02-02T09:00", month, "UTC", Date.parse("2027-01-02T00:00Z")), "2027-02-02T09:00:00.000Z");
  assert.equal(nextRun("2027-02-02T09:00", month, "UTC", Date.parse("2027-02-02T09:00Z")), "2027-03-02T09:00:00.000Z");
  assert.equal(nextRun("2027-02-02T09:00", month, "UTC", Date.parse("2027-06-20T00:00Z")), "2027-07-02T09:00:00.000Z");
});

test("labels, defaults and dates that don't exist", () => {
  assert.equal(everyLabel(month), "Every month");
  assert.equal(everyLabel({ count: 2, unit: "week" }), "Every 2 weeks");
  assert.equal(firstRun(month, new Date(2027, 0, 31, 22, 15)), "2027-02-28T09:00");
  assert.equal(isWall("2027-02-30T09:00"), false);
  assert.equal(isWall("2027-02-03 09:00"), false);
  assert.equal(isWall("2027-02-03T09:00"), true);
});

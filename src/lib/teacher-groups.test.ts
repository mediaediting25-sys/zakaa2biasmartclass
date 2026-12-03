import { describe, expect, it } from "vitest";

import { dayName, daysText, groupError, groupSummary, hourText, hoursText, seatState } from "./teacher-groups";

describe("teacher groups helpers", () => {
  it("names days with Sunday = 0", () => {
    expect(dayName(0, true)).toBe("الأحد");
    expect(dayName(6, false)).toBe("Saturday");
  });
  it("lists days in Saturday-first order", () => {
    expect(daysText([4, 2], false)).toBe("Tuesday, Thursday");
    expect(daysText([0, 6], false)).toBe("Saturday, Sunday");
  });
  it("formats hours", () => {
    expect(hourText(18, false)).toBe("6 PM");
    expect(hourText(0, false)).toBe("12 AM");
    expect(hourText(12, false)).toBe("12 PM");
    expect(hourText(24, false)).toBe("12 AM");
    expect(hoursText(18, 20, false)).toBe("6 PM to 8 PM");
    expect(hourText(9, true)).toBe("9 ص");
  });
  it("shows full when no free seats", () => {
    expect(seatState({ seats_free: 0 })).toBe("full");
    expect(seatState({ seats_free: 2 })).toBe("free");
  });
  it("summarises groups", () => {
    expect(groupSummary([{ seats_free: 3 }, { seats_free: 0 }, { seats_free: 2 }])).toEqual({ count: 3, freeSeats: 5, withFree: 2 });
  });
  it("validates the form", () => {
    const ok = { weekdays: [2], start: 18, end: 20, total: 10, free: 3, mode: "online" as const, centerId: "" };
    expect(groupError(ok)).toBeNull();
    expect(groupError({ ...ok, weekdays: [] })).not.toBeNull();
    expect(groupError({ ...ok, end: 18 })).not.toBeNull();
    expect(groupError({ ...ok, free: 11 })).not.toBeNull();
    expect(groupError({ ...ok, mode: "center" })).not.toBeNull();
    expect(groupError({ ...ok, mode: "center", centerId: "x" })).toBeNull();
  });
});

import { expect, it } from "vitest";
import { formatDay, formatDayTime, formatStoredDay } from "./date-format";

it("reads day before month, the way Egypt writes dates", () => {
  expect(formatDay("2026-11-12T10:00:00Z", false)).toBe("12/11/2026");
  expect(formatDay("2026-01-05T10:00:00Z", false)).toBe("05/01/2026");
});

it("uses the same Latin digits as the rest of the app, in both languages", () => {
  expect(formatDay("2026-11-12T10:00:00Z", true)).toBe("12/11/2026");
  expect(formatDay("2026-11-12T10:00:00Z", false)).toBe("12/11/2026");
  expect(formatStoredDay("2026-11-12", true)).toBe("12/11/2026");
});

it("never carries the RTL marks that reorder the parts inside Arabic text", () => {
  expect(/[\u200e\u200f\u061c]/.test(formatDay("2026-11-12T10:00:00Z", true))).toBe(false);
  expect(/[\u200e\u200f\u061c]/.test(formatDayTime("2026-11-12T10:00:00Z", true))).toBe(false);
  expect(/[\u200e\u200f\u061c]/.test(formatStoredDay("2026-11-12", true))).toBe(false);
});

it("adds the clock time for message lists", () => {
  const shown = formatDayTime("2026-11-12T10:00:00Z", false);
  expect(shown.startsWith("12/11/2026 ")).toBe(true);
  expect(shown.slice(11)).toMatch(/^\d{2}:\d{2}$/);
});

it("keeps a stored day as it was saved, without timezone drift", () => {
  expect(formatStoredDay("2026-11-12", false)).toBe("12/11/2026");
  expect(formatStoredDay(null, false)).toBe("—");
  expect(formatStoredDay("", true)).toBe("—");
});

it("shows a dash for a missing or unreadable date", () => {
  expect(formatDay(null, true)).toBe("—");
  expect(formatDay(undefined, false)).toBe("—");
  expect(formatDay("", false)).toBe("—");
  expect(formatDay("not a date", true)).toBe("—");
});

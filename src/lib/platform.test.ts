import { expect, it } from "vitest";
import { annualPrice } from "./platform";
import { PLANS } from "./plans";

it("uses the approved individual teacher prices", () => {
  expect(PLANS.find(p => p.id === "pro")?.price).toEqual({ egp: 399, sar: 49, aed: 49, usd: 12 });
});
it("charges ten monthly payments for a year with two months free", () => {
  expect(annualPrice(290)).toBe(2900);
  expect(annualPrice(79)).toBe(790);
  expect(annualPrice(21)).toBe(210);
});

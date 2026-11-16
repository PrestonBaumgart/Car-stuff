import { describe, expect, it } from "vitest";
import { parseMoney, splitCost } from "./format";
import type { Car } from "./types";
import { addMonths, cpiAt, mileageFactor, milesOn, ownership, retention, valueOn } from "./value";

const forte = (extra: Partial<Car> = {}): Car => ({
  vin: "X", year: "2016", make: "KIA", model: "Forte", trim: "LX", bodyClass: null,
  engine: { displacement: null, cylinders: "4", fuel: null }, drive: null, transmission: null,
  addedAt: "2026-01-01", specs: {},
  odometer: [{ date: "2026-11-01", miles: 120_000 }],
  serviceLog: [],
  purchase: { price: 18_000, date: "2016-03-01", miles: 0 },
  ...extra,
});

describe("depreciation curve", () => {
  it("loses a fifth in year one, then 15% a year, with a floor", () => {
    expect(retention(0)).toBe(1);
    expect(retention(1)).toBeCloseTo(0.8);
    expect(retention(2)).toBeCloseTo(0.68);
    expect(retention(40)).toBe(0.08);
  });
  it("moves value 0.3% per 1,000 miles off the 12k-a-year pace, within limits", () => {
    expect(mileageFactor(36_000, 3)).toBe(1);
    expect(mileageFactor(46_000, 3)).toBeCloseTo(0.97);
    expect(mileageFactor(500_000, 3)).toBe(0.7);
  });
});

describe("used-car price index", () => {
  it("interpolates between annual points and holds flat past the ends", () => {
    expect(cpiAt("2022-07-01")).toBeCloseTo(205.9);
    expect(cpiAt("2022-01-01")).toBeGreaterThan(182.6);
    expect(cpiAt("2022-01-01")).toBeLessThan(205.9);
    expect(cpiAt("1999-01-01")).toBe(140.0);
    expect(cpiAt("2030-01-01")).toBe(180.8);
  });
});

describe("value", () => {
  it("estimates a 10-year-old car at a fraction of its price, lifted by the used-car market", () => {
    const v = valueOn(forte(), "2026-11-16");
    expect(v.market).toBeGreaterThan(1.2); // used-car prices are ~25% above early 2016
    expect(v.value).toBeGreaterThan(2_500);
    expect(v.value).toBeLessThan(6_000);
  });
  it("uses the owner's value when given", () => {
    const car = forte({ purchase: { price: 18_000, date: "2016-03-01", miles: 0, value: 6_500, valueDate: "2026-11-10" } });
    expect(valueOn(car, "2026-11-10").value).toBeCloseTo(6_500, 0);
    expect(valueOn(car, "2016-03-01").value).toBeCloseTo(18_000, 0);
  });
  it("reads miles between readings and projects past the last one", () => {
    const car = forte();
    expect(milesOn(car, "2016-03-01")).toBe(0);
    expect(milesOn(car, "2021-07-01")).toBeGreaterThan(55_000);
    expect(milesOn(car, "2027-11-01")).toBeGreaterThan(130_000);
  });
});

describe("ownership", () => {
  it("is null without a purchase", () => {
    expect(ownership(forte({ purchase: undefined }), "2026-11-16")).toBeNull();
  });
  it("totals spending since purchase, finds the recent pace and a crossing date", () => {
    const car = forte({
      serviceLog: [
        { itemId: "oil", date: "2015-12-01", miles: 0, cost: 999 }, // before buying: ignored
        { itemId: "oil", date: "2018-05-01", miles: 30_000, cost: 80 },
        { itemId: "repair", date: "2025-12-01", miles: 110_000, cost: 1_800, note: "Alternator" },
        { itemId: "repair", date: "2026-06-01", miles: 115_000, cost: 1_200 },
        { itemId: "oil", date: "2026-09-01", miles: 118_000 },
      ],
    });
    const o = ownership(car, "2026-11-16", 3_500)!;
    expect(o.spent).toBe(3_080);
    expect(o.spentYear).toBe(3_000);
    expect(o.spendRate).toBe(1_500); // 3,000 over the last 2 years
    expect(o.costedEntries).toBe(3);
    expect(o.uncostedEntries).toBe(1);
    expect(o.pendingShare).toBeGreaterThan(0.5);
    expect(o.crossesBy ?? o.crossed).toBeTruthy();
    expect(o.series.at(-1)!.projected).toBe(true);
    expect(o.keepPerYear).toBeCloseTo(o.spendRate + o.ownLossPerYear);
  });
});

describe("money helpers", () => {
  it("parses typed dollars and splits a receipt evenly", () => {
    expect(parseMoney("$1,234.50")).toBe(1234.5);
    expect(parseMoney("abc")).toBeNull();
    expect(splitCost(100, 3)).toEqual([33.34, 33.33, 33.33]);
    expect(splitCost(100, 3).reduce((a, b) => a + b, 0)).toBeCloseTo(100);
  });
  it("adds months without overflowing short months", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
  });
});

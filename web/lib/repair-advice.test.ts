import { describe, expect, it } from "vitest";
import { PARTS } from "./parts.js";
import { adviseRepair, kindOf, lifeLeft } from "./repair-advice";
import type { Ownership } from "./value";

// a 10-year-old car worth $5,500, $1,500 a year of upkeep, replacement loses $2,100 a year
const o = (extra: Partial<Ownership> = {}): Ownership => ({
  price: 18000, value: 5500, marketEffect: 1100, marketChange: 0.25, ownerValue: false, lost: 12500, yearsOwned: 10.7,
  spent: 3500, spentYear: 3000, spendRate: 1500, spentShare: 0.64, keepPerYear: 2040, ownLossPerYear: 540,
  replacement: 14000, replacePerYear: 2100, pending: 0, pendingShare: 0, series: [], costedEntries: 4, uncostedEntries: 0, ...extra,
});
const car = { age: 10.7, miles: 120_000 };

describe("repair kinds", () => {
  it("knows wear, safety, cosmetic and major repairs, and only uses real part ids", () => {
    expect(kindOf("pads")).toBe("wear");
    expect(kindOf("tierods")).toBe("safety");
    expect(kindOf("bumperF")).toBe("cosmetic");
    expect(kindOf("hgasket")).toBe("major");
    expect(kindOf(undefined)).toBe("repair");
    const ids = new Set(PARTS.map((p) => p.id));
    for (const id of ["pads", "tierods", "bumperF", "hgasket", "alt", "windshield", "wheels"]) expect(ids.has(id)).toBe(true);
  });
});

describe("life left", () => {
  it("is limited by miles or age, whichever runs out first", () => {
    expect(lifeLeft(10.7, 120_000)).toBeCloseTo(6.3, 0); // miles: 80k left at ~11.2k/yr = 7.1; age: 6.3
    expect(lifeLeft(3, 180_000)).toBeCloseTo(0.5, 1); // 60k/yr pace, 20k left
    expect(lifeLeft(0, 0)).toBe(10);
  });
});

describe("advice", () => {
  it("says fix a small repair on a car with years left", () => {
    const a = adviseRepair({ cost: 600, partId: "alt" }, o(), car);
    expect(a.verdict).toBe("fix");
    expect(a.share).toBeCloseTo(600 / 5500);
  });
  it("says probably not when the repair is over half the car's value", () => {
    const a = adviseRepair({ cost: 3500, partId: "hgasket" }, o(), car);
    expect(a.verdict).toBe("replace");
    expect(a.tips.join(" ")).toMatch(/second quote/);
    expect(a.asIs).toBe(1125); // 5,500 − 1.25 × 3,500
  });
  it("always fixes routine wear unless it costs more than the car", () => {
    expect(adviseRepair({ cost: 2000, partId: "tires" }, o(), car).verdict).toBe("fix");
  });
  it("calls body damage optional", () => {
    expect(adviseRepair({ cost: 900, partId: "bumperR" }, o(), car).verdict).toBe("optional");
  });
  it("leans against fixing once upkeep has passed the car's value", () => {
    const a = adviseRepair({ cost: 2200, partId: "fpump" }, o({ crossed: "2026-01-01", spendRate: 3000 }), car);
    expect(a.verdict).toBe("replace");
  });
  it("calls a middle-sized repair a close call", () => {
    const a = adviseRepair({ cost: 2000 }, o(), car);
    expect(a.verdict).toBe("close");
    expect(a.keepYears).toBe(6);
  });
  it("warns not to keep driving with an unfixed safety problem", () => {
    const a = adviseRepair({ cost: 4000, partId: "rack" }, o(), car);
    expect(a.summary).toMatch(/don't keep driving/);
  });
});

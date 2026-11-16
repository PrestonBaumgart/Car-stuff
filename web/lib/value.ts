// What the car is worth now, what keeping it running has cost, and whether keeping it still beats replacing it.
//
// Value = what you paid, moved along a typical depreciation curve for the car's age, adjusted for miles driven,
// and scaled by how used-car prices in the whole market have moved since you bought (the CPI used-car index).
// It's an estimate: a Kelley Blue Book or Edmunds value the owner types in replaces it.

import type { Car } from "./types";

// CPI-U, Used cars and trucks, U.S. city average, not seasonally adjusted (BLS series CUUR0000SETA02, 1982-84 = 100).
// Annual averages from api.bls.gov, plus the latest month. Update a few times a year.
export const USED_CAR_CPI: [string, number][] = [
  ["2006-07-01", 140.0], ["2007-07-01", 135.7], ["2008-07-01", 134.0], ["2009-07-01", 127.0], ["2010-07-01", 143.1],
  ["2011-07-01", 149.0], ["2012-07-01", 150.3], ["2013-07-01", 149.9], ["2014-07-01", 149.1], ["2015-07-01", 147.1],
  ["2016-07-01", 143.5], ["2017-07-01", 138.3], ["2018-07-01", 138.4], ["2019-07-01", 139.8], ["2020-07-01", 144.2],
  ["2021-07-01", 182.6], ["2022-07-01", 205.9], ["2023-07-01", 191.2], ["2024-07-01", 179.8], ["2025-07-01", 184.9],
  ["2026-10-15", 180.8],
];
export const CPI_SOURCE = "BLS CPI, used cars and trucks (CUUR0000SETA02), through October 2026";

export const FIRST_YEAR_LOSS = 0.2; // a new car loses about a fifth of its value in year one
export const YEARLY_LOSS = 0.15; // then about 15% a year through year 5
export const LATE_LOSS = 0.1; // and about 10% a year after that, as older cars level off
export const FLOOR = 0.08; // never below 8% of new: scrap and parts value
export const MILES_PER_YEAR = 12_000;
export const PER_1K_MILES = 0.003; // each 1,000 miles over or under average moves value 0.3%
export const REPAIR_RULE = 0.5; // a single repair over half the car's value is the usual "replace it" line

const DAY = 86_400_000;
const t = (iso: string) => Date.parse(iso + "T12:00:00Z");
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const years = (a: string, b: string) => (t(b) - t(a)) / (365.25 * DAY);
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** Used-car price index on a date: straight lines between points, flat before the first and after the last. */
export function cpiAt(date: string) {
  const x = t(date), pts = USED_CAR_CPI;
  if (x <= t(pts[0][0])) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    const [d1, v1] = pts[i], [d0, v0] = pts[i - 1];
    if (x <= t(d1)) return v0 + ((v1 - v0) * (x - t(d0))) / (t(d1) - t(d0));
  }
  return pts[pts.length - 1][1];
}

/** Share of its new price a car keeps at an age in years, in a steady market (about 52% at 5 years, 25% at 10). */
export function retention(age: number) {
  const a = Math.max(0, age);
  const r = a < 1 ? 1 - FIRST_YEAR_LOSS * a
    : a < 5 ? (1 - FIRST_YEAR_LOSS) * (1 - YEARLY_LOSS) ** (a - 1)
    : (1 - FIRST_YEAR_LOSS) * (1 - YEARLY_LOSS) ** 4 * (1 - LATE_LOSS) ** (a - 5);
  return Math.max(FLOOR, r);
}

/** Value multiplier for miles above or below the 12,000-a-year average. */
export function mileageFactor(miles: number, age: number) {
  return clamp(1 - (PER_1K_MILES * (miles - MILES_PER_YEAR * Math.max(age, 0))) / 1000, 0.7, 1.15);
}

/** A model year's cars go on sale about the October before. */
export function birthDate(modelYear: number) { return `${modelYear - 1}-10-01`; }

/** Odometer on a date, from the owner's readings (straight lines between them; average pace past the last one). */
export function milesOn(car: Pick<Car, "odometer" | "serviceLog" | "purchase">, date: string) {
  const pts = [
    ...(car.purchase ? [{ date: car.purchase.date, miles: car.purchase.miles ?? 0 }] : []),
    ...car.odometer, ...car.serviceLog.filter((s) => s.miles > 0),
  ].map((p) => ({ x: t(p.date), m: p.miles })).sort((a, b) => a.x - b.x);
  if (!pts.length) return 0;
  const x = t(date);
  if (x <= pts[0].x) return pts[0].m;
  for (let i = 1; i < pts.length; i++) {
    if (x <= pts[i].x) {
      const a = pts[i - 1], b = pts[i];
      return b.x === a.x ? b.m : a.m + ((b.m - a.m) * (x - a.x)) / (b.x - a.x);
    }
  }
  const first = pts[0], last = pts[pts.length - 1];
  const span = (last.x - first.x) / (365.25 * DAY);
  const pace = span > 0.25 ? Math.max(0, (last.m - first.m) / span) : MILES_PER_YEAR;
  return last.m + (pace * (x - last.x)) / (365.25 * DAY);
}

type ValueCar = Pick<Car, "year" | "odometer" | "serviceLog" | "purchase">;

/**
 * Estimated value on a date.
 * market: the same value without the used-car market's moves since purchase (to show what inflation did).
 */
export function valueOn(car: ValueCar, date: string) {
  const p = car.purchase!;
  const born = birthDate(Number(car.year) || Number(p.date.slice(0, 4)));
  const age0 = Math.max(0, years(born, p.date)), m0 = p.miles ?? 0;
  const base = retention(age0) * mileageFactor(m0, age0);
  // the estimate alone: purchase price along the curve, times the market's move since purchase
  const raw = (d: string) => {
    const age = Math.max(age0, years(born, d)), m = Math.max(m0, milesOn(car, d));
    const market = cpiAt(d) / cpiAt(p.date);
    return { curve: p.price * (retention(age) * mileageFactor(m, age)) / base, market };
  };
  const { curve, market } = raw(date);
  let value = curve * market;
  // the owner's own value (from KBB or an offer) pins the curve: full effect from that date on, eased in before it
  if (p.value && p.valueDate) {
    const at = raw(p.valueDate), k = p.value / (at.curve * at.market);
    const span = years(p.date, p.valueDate);
    const w = span <= 0 ? 1 : clamp(years(p.date, date) / span, 0, 1);
    value *= 1 + (k - 1) * w;
  }
  return { value, withoutMarket: value / market, market };
}

export interface Ownership {
  price: number;
  /** Value today, and how much of it is the used-car market's doing. */
  value: number;
  marketEffect: number;
  marketChange: number; // e.g. 0.12 = used-car prices up 12% since purchase
  ownerValue: boolean;
  lost: number; // price - value
  yearsOwned: number;
  /** Money spent on maintenance and repairs since buying. */
  spent: number;
  spentYear: number; // last 12 months
  spendRate: number; // per year, recent pace
  /** Spent as a share of today's value. */
  spentShare: number;
  /** When spending passed (or, at the recent pace, will pass) the car's value. */
  crossed?: string;
  crossesBy?: string;
  /** A year from now: what keeping costs (repairs at the recent pace + this car's own value loss) vs a replacement. */
  keepPerYear: number;
  ownLossPerYear: number;
  replacement: number; // a comparable 3-year-old car today
  replacePerYear: number;
  /** Pending repair (the 3D view's quote) against today's value. */
  pending: number;
  pendingShare: number;
  series: { date: string; value: number; spent: number; projected: boolean }[];
  costedEntries: number;
  uncostedEntries: number;
}

/** Everything the "Is it still worth it?" card shows. pending: total of planned repairs (from the quote). */
export function ownership(car: ValueCar, today: string, pending = 0): Ownership | null {
  const p = car.purchase;
  if (!p || !(p.price > 0) || !p.date || p.date > today) return null;
  const owned = car.serviceLog.filter((s) => s.date >= p.date);
  const costed = owned.filter((s) => typeof s.cost === "number" && s.cost > 0).sort((a, b) => a.date.localeCompare(b.date));
  const spentBy = (date: string) => costed.filter((s) => s.date <= date).reduce((n, s) => n + (s.cost ?? 0), 0);

  const now = valueOn(car, today);
  const yearsOwned = Math.max(0, years(p.date, today));
  const spent = spentBy(today);
  const yearAgo = iso(t(today) - 365.25 * DAY);
  const spentYear = spent - spentBy(yearAgo);
  // recent pace: the last two years, or since buying if that's shorter (at least 3 months, to avoid wild rates)
  const window = clamp(yearsOwned, 0.25, 2);
  const since = iso(t(today) - window * 365.25 * DAY);
  const spendRate = (spent - spentBy(since)) / window;

  // monthly points from purchase to today, then projected ahead until spending passes value (6 years at most)
  const series: Ownership["series"] = [];
  const step = Math.max(1, Math.round((yearsOwned * 12) / 72)); // at most ~72 points for the owned stretch
  for (let i = 0; ; i += step) {
    const d = addMonths(p.date, i);
    if (d >= today) break;
    series.push({ date: d, value: valueOn(car, d).value, spent: spentBy(d), projected: false });
  }
  series.push({ date: today, value: now.value, spent, projected: false });
  let crossed = series.find((s) => s.spent >= s.value && s.spent > 0)?.date;
  let crossesBy: string | undefined;
  for (let m = 3; m <= 72; m += 3) {
    const d = addMonths(today, m);
    const v = valueOn(car, d).value, s = spent + (spendRate * m) / 12;
    series.push({ date: d, value: v, spent: s, projected: true });
    if (!crossed && !crossesBy && spendRate > 0 && s >= v) { crossesBy = d; break; }
  }
  if (crossed && spent < now.value) crossed = undefined; // passed during a spike, back under now: don't claim it

  const nextYear = valueOn(car, addMonths(today, 12)).value;
  const ownLossPerYear = Math.max(0, now.value - nextYear);
  // a comparable car 3 years old, at today's market prices
  const born = birthDate(Number(car.year) || Number(p.date.slice(0, 4)));
  const age0 = Math.max(0, years(born, p.date));
  const newToday = (p.price / (retention(age0) * mileageFactor(p.miles ?? 0, age0))) * (cpiAt(today) / cpiAt(p.date));
  const replacement = newToday * retention(3);
  const replacePerYear = replacement * YEARLY_LOSS;

  return {
    price: p.price,
    value: now.value,
    marketEffect: now.value - now.withoutMarket,
    marketChange: now.market - 1,
    ownerValue: !!p.value,
    lost: p.price - now.value,
    yearsOwned,
    spent, spentYear, spendRate,
    spentShare: now.value > 0 ? spent / now.value : 0,
    crossed, crossesBy,
    keepPerYear: spendRate + ownLossPerYear,
    ownLossPerYear,
    replacement, replacePerYear,
    pending, pendingShare: now.value > 0 ? pending / now.value : 0,
    series,
    costedEntries: costed.length,
    uncostedEntries: owned.length - costed.length,
  };
}

export function addMonths(date: string, n: number) {
  const d = new Date(t(date));
  const day = d.getUTCDate();
  d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return iso(d.getTime());
}

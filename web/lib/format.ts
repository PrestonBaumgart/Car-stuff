import type { Car } from "./types";

export const fmtMiles = (n: number) => `${Math.round(n).toLocaleString("en-US")} mi`;

export function fmtDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function carTitle(car: Pick<Car, "year" | "make" | "model" | "nickname">) {
  return car.nickname || [car.year, titleCase(car.make), car.model].filter(Boolean).join(" ");
}

export function titleCase(s: string | null) {
  if (!s) return "";
  // NHTSA returns makes in caps ("HONDA"); keep short brand acronyms like BMW and GMC.
  return s.length <= 3 ? s : s.charAt(0) + s.slice(1).toLowerCase();
}

export function carHref(vin: string) {
  return `/car/?vin=${encodeURIComponent(vin)}`;
}

/** Dollars typed by a person ("$1,234.50", "80") as a number, or null if it isn't one. */
export function parseMoney(s: string): number | null {
  const t = s.replace(/[$,\s]/g, "");
  if (!t || !/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Number(t);
}

/** Split a total into n shares in cents that add back up exactly. */
export function splitCost(total: number, n: number): number[] {
  const cents = Math.round(total * 100), base = Math.floor(cents / n);
  return Array.from({ length: n }, (_, i) => (base + (i < cents - base * n ? 1 : 0)) / 100);
}

/** "$1,235" (whole dollars) or "$84.50" when there are cents and it's under $1,000. */
export function fmtMoney(n: number, cents = false) {
  const show = cents || (n < 1000 && Math.round(n * 100) % 100 !== 0);
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: show ? 2 : 0, maximumFractionDigits: show ? 2 : 0 });
}

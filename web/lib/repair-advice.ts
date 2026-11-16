// "Is this repair worth it?" Weighs one repair against the car's value, how much life the car has left, what keeping
// it costs per year against replacing it, and what kind of repair it is. General guidance, not a guarantee.

import { byId } from "./parts.js";
import type { Ownership } from "./value";

export type RepairKind = "wear" | "safety" | "cosmetic" | "major" | "repair";
export type Verdict = "fix" | "close" | "replace" | "optional";

// Routine wear: every car needs these, a replacement included, so they rarely decide anything.
const WEAR = new Set(["oil", "airf", "cabin", "plugs", "belt", "batt", "wipers", "tires", "pads", "rotors", "brakesF", "brakesR",
  "trans", "thermo", "hoses", "lights", "ffilter", "hangers", "pcv", "tbody", "swaybar", "coils", "o2"]);
// Must be fixed before the car is driven much more.
const SAFETY = new Set(["calipers", "blines", "bearings", "tierods", "rack", "carms", "springs", "struts", "headlamp", "taillamp",
  "brake3", "windshield", "mirrors", "flines", "ftank", "fneck", "subframe", "cv"]);
// Looks only: the car drives the same without them.
const COSMETIC = new Set(["doorF", "doorR", "hoodpanel", "fender", "bumperF", "bumperR", "quarter", "grille", "flares", "antenna",
  "rails", "softtop", "bed", "trunk", "handles", "fog", "sideglass", "rearglass", "wheels"]);
// Big-ticket failures that often decide a car's fate.
const MAJOR = new Set(["pistons", "rings", "rods", "crank", "cam", "valves", "hgasket", "tchain", "tbelt", "exhaust", "engine",
  "wpump", "rad", "alt", "starter", "fpump", "dshaft", "rdiff", "manifold", "injectors", "evap", "vcg", "rbeam"]);

export function kindOf(partId?: string): RepairKind {
  if (!partId) return "repair";
  if (WEAR.has(partId)) return "wear";
  if (SAFETY.has(partId)) return "safety";
  if (COSMETIC.has(partId)) return "cosmetic";
  if (MAJOR.has(partId)) return "major";
  return "repair";
}

export const LIFE_MILES = 200_000; // a well-kept modern car commonly reaches 200k miles
export const LIFE_YEARS = 17; // and about 15–20 years
export const SCRAP = 500; // what a non-running car still brings
export const AS_IS_DISCOUNT = 1.25;
export const CLOSE = 1.1; // keeping within 10% of replacing counts as even // buyers knock off more than the repair costs for a car with a known problem

export interface Reason { tone: "good" | "bad" | "neutral"; text: string }
export interface Advice {
  verdict: Verdict;
  title: string;
  summary: string;
  kind: RepairKind;
  cost: number;
  share: number; // of the car's value
  lifeLeft: number; // years, typical
  keepYears: number;
  perYear: number; // repair cost spread over the years you'd keep it
  keepYearly: number; // upkeep pace + value loss + this repair spread out
  replaceYearly: number;
  asIs: number; // what the car might sell for unrepaired
  switchCash: number; // replacement price minus selling yours as-is
  reasons: Reason[];
  tips: string[];
}

const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const yrs = (n: number) => (n === 1 ? "1 year" : `${n} years`);

/** Typical years of use left, from age and miles (whichever runs out first), between half a year and 10. */
export function lifeLeft(age: number, miles: number) {
  const pace = age > 0.5 ? Math.max(4000, miles / age) : 12_000;
  const byMiles = (LIFE_MILES - miles) / pace, byAge = LIFE_YEARS - age;
  return Math.min(10, Math.max(0.5, Math.min(byMiles, byAge)));
}

/**
 * Advice for one repair.
 * repair: { cost, partId? } (partId from the parts catalog, if it's a known part)
 * car: { age, miles } today; keepYears: how long the owner wants to keep it (default: its typical life left)
 */
export function adviseRepair(repair: { cost: number; partId?: string; name?: string }, o: Ownership, car: { age: number; miles: number }, keepYears?: number): Advice {
  const cost = Math.max(0, repair.cost);
  const kind = kindOf(repair.partId);
  const value = Math.max(1, o.value);
  const share = cost / value;
  const life = lifeLeft(car.age, car.miles);
  const keep = Math.max(1, Math.round(keepYears ?? Math.max(1, Math.round(life))));
  const perYear = cost / keep;
  const keepYearly = o.spendRate + o.ownLossPerYear + perYear;
  const replaceYearly = o.replacePerYear;
  const asIs = Math.min(value, Math.max(SCRAP, value - AS_IS_DISCOUNT * cost));
  const switchCash = Math.max(0, o.replacement - asIs);
  const name = repair.name || (repair.partId && byId[repair.partId]?.name) || "this repair";

  const reasons: Reason[] = [];
  // 1. size against the car's value
  reasons.push(share < 0.3
    ? { tone: "good", text: `${money(cost)} is ${pct(share)} of what the car is worth (${money(value)}): a small share.` }
    : share < 0.5
      ? { tone: "neutral", text: `${money(cost)} is ${pct(share)} of what the car is worth (${money(value)}). Under the usual "half the value" line, but not by much.` }
      : { tone: "bad", text: `${money(cost)} is ${pct(share)} of what the car is worth (${money(value)}). Past about half, most advisors say put the money toward another car.` });
  // 2. yearly cost of keeping (with this repair) vs replacing
  const spread = `Spread over the ${yrs(keep)} you'd keep it, the repair adds ${money(perYear)} a year`;
  reasons.push(keepYearly <= replaceYearly
    ? { tone: "good", text: `${spread}. Keeping the car would still cost about ${money(keepYearly)} a year, less than the ${money(replaceYearly)} a year a 3-year-old replacement loses in value.` }
    : keepYearly <= replaceYearly * CLOSE
      ? { tone: "neutral", text: `${spread}, bringing the cost of keeping the car to about ${money(keepYearly)} a year: about even with the ${money(replaceYearly)} a year a 3-year-old replacement loses in value.` }
      : { tone: "bad", text: `${spread}, bringing the cost of keeping the car to about ${money(keepYearly)} a year: more than the ${money(replaceYearly)} a year a 3-year-old replacement loses in value.` });
  // 3. life left
  if (life < 2) reasons.push({ tone: "bad", text: `At ${Math.round(car.miles).toLocaleString("en-US")} miles and ${Math.round(car.age)} years, a typical car has about ${life < 1 ? "a year or less" : yrs(Math.round(life))} left, so more repairs are likely soon.` });
  else if (keep > life + 0.5) reasons.push({ tone: "neutral", text: `You'd keep it ${yrs(keep)}, but a typical car with these miles has about ${yrs(Math.round(life))} left. Expect other repairs along the way.` });
  else reasons.push({ tone: "good", text: `A typical car at these miles has about ${yrs(Math.round(life))} of use left, enough to get your money's worth from the repair.` });
  // 4. resale, as a fact to weigh: buyers knock more off than the repair costs, so fixing before selling usually pays back
  reasons.push({ tone: "neutral", text: value - asIs >= cost
    ? `If you sell instead: unrepaired, it might bring about ${money(asIs)}; repaired, about ${money(value)}. Even to sell, fixing first usually pays for itself.`
    : `If you sell instead: unrepaired, it might still bring about ${money(asIs)}, close to what it's worth repaired once the repair is paid for.` });
  // 5. track record
  if (o.crossed) reasons.push({ tone: "bad", text: `You've already spent more keeping it running (${money(o.spent)}) than it's worth.` });
  else if (o.crossesBy && share >= 0.2) reasons.push({ tone: "neutral", text: `At your recent pace, upkeep was already on track to pass the car's value around ${new Date(o.crossesBy + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" })}.` });
  // 6. what kind of repair
  if (kind === "wear") reasons.push({ tone: "good", text: "It's routine wear: every car needs it, a replacement included." });
  if (kind === "safety") reasons.push({ tone: "neutral", text: "It's a safety repair: fix it before driving much more, or don't keep driving the car." });
  if (kind === "cosmetic") reasons.push({ tone: "neutral", text: "It's cosmetic: the car drives the same without it." });

  const goods = reasons.filter((r) => r.tone === "good").length, bads = reasons.filter((r) => r.tone === "bad").length;
  let verdict: Verdict;
  if (kind === "cosmetic") verdict = "optional";
  else if (kind === "wear" && share < 1) verdict = "fix";
  else if (share >= 0.5 || (o.crossed && keepYearly > replaceYearly * CLOSE)) verdict = "replace";
  else if (share < 0.3 && keepYearly <= replaceYearly * CLOSE) verdict = "fix";
  else if (goods - bads >= 2) verdict = "fix";
  else if (bads - goods >= 1) verdict = "replace";
  else verdict = "close";

  const title = { fix: "Worth fixing", close: "Close call", replace: "Probably not worth fixing", optional: "Optional: it's cosmetic" }[verdict];
  // a catalog part reads "the alternator"; the owner's own words and "the repairs in your quote" stay as they are
  const it = repair.partId && !repair.name?.startsWith("the ") ? "the " + lower(name) : lower(name);
  const summary = {
    fix: `Spending ${money(cost)} on ${it} makes sense: the car should give you more than that in use.`,
    close: `Spending ${money(cost)} on ${it} could go either way. If the car is otherwise reliable and you like it, fixing is reasonable; if more problems are coming, put the money toward a replacement.`,
    replace: `${money(cost)} on ${it} is a lot to put into a car worth about ${money(value)}. Consider putting that money toward something newer instead.`,
    optional: `Skipping ${it} won't change how the car runs. Fix it if the looks bother you or you plan to sell soon; otherwise it's fine to leave.`,
  }[verdict] + (kind === "safety" && verdict === "replace" ? " Either way, don't keep driving it with this problem." : "");

  const tips: string[] = [];
  if (kind === "major" || cost >= 1000) tips.push("Get a second quote: the same job can vary by hundreds between shops.");
  if (kind === "major" || kind === "safety") tips.push("Check open recalls and extended warranties for this system first (Known issues, above): the repair may be free.");
  if (verdict === "replace") tips.push(`Replacing isn't free either: a similar 3-year-old car runs about ${money(o.replacement)}, or about ${money(switchCash)} after selling yours as-is.`);
  if (kind === "wear" && share >= 0.3) tips.push("Wear parts are where doing it yourself, or using economy-grade parts, saves the most.");

  return { verdict, title, summary, kind, cost, share, lifeLeft: life, keepYears: keep, perYear, keepYearly, replaceYearly, asIs, switchCash, reasons, tips };
}

// "Head gasket" → "head gasket", but "EVAP canister" stays as is
const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const pct = (n: number) => `${Math.round(n * 100)}%`;

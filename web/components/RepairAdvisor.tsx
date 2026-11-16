"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { fmtMoney, parseMoney } from "@/lib/format";
import { todayIso } from "@/lib/maintenance";
import { byId, PARTS } from "@/lib/parts";
import { DEFAULTS, quoteLine } from "@/lib/quote";
import { adviseRepair, type Verdict } from "@/lib/repair-advice";
import type { Car } from "@/lib/types";
import { birthDate, milesOn, type Ownership } from "@/lib/value";
import type { PendingQuote } from "./WorthCard";

const money = (n: number) => fmtMoney(Math.round(n));
const TONE: Record<Verdict, string> = { fix: "good", close: "warning", replace: "critical", optional: "neutral" };
const ICON: Record<Verdict, string> = { fix: "✓", close: "?", replace: "✕", optional: "–" };

// Parts grouped by system for the picker.
const GROUPS = Object.entries(PARTS.reduce<Record<string, typeof PARTS>>((g, p) => ((g[p.sys] ||= []).push(p), g), {}))
  .sort(([a], [b]) => a.localeCompare(b));

/** "Is this repair worth it?": pick a repair (from the quote, the parts list, or your own), get a fix / don't-fix call and why. */
export function RepairAdvisor({ car, o, pending }: { car: Car; o: Ownership; pending: PendingQuote }) {
  const box = useRef<HTMLDivElement>(null);
  const firstQuote = pending.items.length > 1 ? "quote" : pending.items.length ? `q:${pending.items[0].id}` : "";
  const [choice, setChoice] = useState(firstQuote);
  const [cost, setCost] = useState("");
  const [what, setWhat] = useState("");
  const [keep, setKeep] = useState("auto");

  // the repair being asked about, with the shop estimate for it
  const pick = useMemo(() => {
    const vehicle = { cylinders: car.engine.cylinders };
    if (choice === "quote") return { estimate: pending.total, partId: undefined, name: "the repairs in your quote" };
    if (choice.startsWith("q:") || choice.startsWith("part:")) {
      const id = choice.split(":")[1];
      if (!byId[id]) return null;
      const item = pending.items.find((i) => i.id === id) ?? { id, qty: 1, tier: DEFAULTS.tier };
      return { estimate: quoteLine(item, { rate: pending.rate, vehicle }).total, partId: id, name: byId[id].name };
    }
    if (choice === "custom") return { estimate: 0, partId: undefined, name: what.trim() || "this repair" };
    return null;
  }, [choice, pending, car.engine.cylinders, what]);

  // a new pick starts from its estimate; the owner can type their shop's real quote over it
  useEffect(() => { setCost(pick && pick.estimate ? String(Math.round(pick.estimate)) : ""); }, [choice, pick?.estimate]); // eslint-disable-line react-hooks/exhaustive-deps
  // follow the quote as it changes, unless the owner already picked something
  useEffect(() => { if (!choice && firstQuote) setChoice(firstQuote); }, [firstQuote]); // eslint-disable-line react-hooks/exhaustive-deps

  // "Worth fixing?" in the 3D view's part panel jumps here with that part picked
  useEffect(() => {
    function onAdvise(e: Event) {
      const id = (e as CustomEvent<{ id: string }>).detail?.id;
      if (!id || !byId[id]) return;
      setChoice(pending.items.some((i) => i.id === id) ? `q:${id}` : `part:${id}`);
      const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      box.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      box.current?.querySelector("h3")?.focus({ preventScroll: true });
    }
    window.addEventListener("vinsight:advise", onAdvise);
    return () => window.removeEventListener("vinsight:advise", onAdvise);
  }, [pending.items]);

  const today = todayIso();
  const age = Math.max(0, (Date.parse(today) - Date.parse(birthDate(Number(car.year) || Number(car.purchase!.date.slice(0, 4))))) / (365.25 * 86_400_000));
  const miles = milesOn(car, today);
  const amount = parseMoney(cost);
  const advice = pick && amount != null && amount > 0
    ? adviseRepair({ cost: amount, partId: pick.partId, name: pick.name }, o, { age, miles }, keep === "auto" ? undefined : Number(keep))
    : null;

  return (
    <div className="advisor" ref={box}>
      <h3 tabIndex={-1}>Is this repair worth it?</h3>
      <div className="row">
        <label>
          Repair
          <select value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="" disabled>Choose a repair…</option>
            {pending.items.length > 0 && (
              <optgroup label="In your quote">
                {pending.items.length > 1 && <option value="quote">Everything in your quote ({money(pending.total)})</option>}
                {pending.items.map((i) => <option key={i.id} value={`q:${i.id}`}>{byId[i.id].name}</option>)}
              </optgroup>
            )}
            {GROUPS.map(([sys, parts]) => (
              <optgroup key={sys} label={sys}>
                {parts.map((p) => <option key={p.id} value={`part:${p.id}`}>{p.name}</option>)}
              </optgroup>
            ))}
            <option value="custom">Something else…</option>
          </select>
        </label>
        {choice === "custom" && (
          <label>What&apos;s the repair?<input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Transmission rebuild" /></label>
        )}
        <label>
          Quoted cost
          <input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="$0" />
        </label>
        <label>
          Keep the car
          <select value={keep} onChange={(e) => setKeep(e.target.value)}>
            <option value="auto">As long as it lasts</option>
            {[1, 2, 3, 4, 5, 7].map((n) => <option key={n} value={n}>{n} more year{n === 1 ? "" : "s"}</option>)}
          </select>
        </label>
      </div>
      {pick && pick.estimate > 0 && amount != null && Math.round(amount) === Math.round(pick.estimate) && (
        <p className="fine">That&apos;s our shop estimate at ${pending.rate}/h. Type your shop&apos;s real quote for a better answer.</p>
      )}
      {!advice && <p className="muted adv-empty">Pick a repair and enter what it costs to see whether it&apos;s worth doing on this car.</p>}
      {advice && (
        <div className="adv-result">
          <div className={`verdict ${TONE[advice.verdict]}`} role="status">
            <span className="vicon" aria-hidden="true">{ICON[advice.verdict]}</span>
            <div><b>{advice.title}</b><p>{advice.summary}</p></div>
          </div>
          <dl className="adv-facts">
            <div><dt>Repair</dt><dd>{money(advice.cost)}</dd></div>
            <div><dt>Share of value</dt><dd>{Math.round(advice.share * 100)}%</dd></div>
            <div><dt>Typical life left</dt><dd>{advice.lifeLeft < 1 ? "Under 1 year" : `About ${Math.round(advice.lifeLeft)} years`}</dd></div>
            <div><dt>Sell unrepaired</dt><dd>≈ {money(advice.asIs)}</dd></div>
          </dl>
          <ul className="adv-reasons">
            {advice.reasons.map((r, i) => (
              <li key={i} className={r.tone}>
                <span aria-label={r.tone === "good" ? "For fixing" : r.tone === "bad" ? "Against fixing" : "To weigh"}>{r.tone === "good" ? "✓" : r.tone === "bad" ? "✕" : "•"}</span>
                {r.text}
              </li>
            ))}
          </ul>
          {advice.tips.length > 0 && (
            <ul className="adv-tips">{advice.tips.map((t) => <li key={t}>{t}</li>)}</ul>
          )}
          <p className="fine">
            General guidance from your numbers, not a promise: it assumes the rest of the car is in average shape. A car that&apos;s been reliable is a
            better bet than one with a run of problems, whatever the math says.
          </p>
        </div>
      )}
    </div>
  );
}

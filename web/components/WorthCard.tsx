"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { logService, savePurchase } from "@/lib/garage-store";
import { fmtDate, fmtMoney, parseMoney, titleCase } from "@/lib/format";
import { currentMiles, todayIso } from "@/lib/maintenance";
import { byId } from "@/lib/parts";
import { DEFAULTS, quote, type QuoteItem } from "@/lib/quote";
import { RepairAdvisor } from "./RepairAdvisor";
import { REPAIR_ID, type Car } from "@/lib/types";
import { CPI_SOURCE, ownership, REPAIR_RULE, type Ownership } from "@/lib/value";

// Chart colors, checked for color-blind separation and contrast on the dark panel.
const VALUE = "#1a9cbd", SPENT = "#cf7f12";

export interface PendingQuote { total: number; items: QuoteItem[]; rate: number; tax: number }
const NO_QUOTE: PendingQuote = { total: 0, items: [], rate: DEFAULTS.rate, tax: DEFAULTS.tax };

/** The repairs waiting in this car's 3D-view quote (saved in this browser by the hologram), and the shop rate. */
function usePendingQuote(car: Car): PendingQuote {
  const label = [car.year, titleCase(car.make), car.model, car.trim].filter(Boolean).join(" ");
  const read = (): PendingQuote => {
    try {
      const raw = JSON.parse(localStorage.getItem("vinsight.quote." + label) || "[]");
      const set = { ...DEFAULTS, ...JSON.parse(localStorage.getItem("vinsight.quote.settings") || "{}") };
      const rate = Number(set.rate) || DEFAULTS.rate, tax = Number(set.tax) || 0;
      const items: QuoteItem[] = Array.isArray(raw) ? raw.filter((i) => i && byId[i.id]) : [];
      const total = items.length ? quote(items, { rate, tax, vehicle: { cylinders: car.engine.cylinders } }).total : 0;
      return { total, items, rate, tax };
    } catch { return NO_QUOTE; }
  };
  const [q, setQ] = useState<PendingQuote>(NO_QUOTE);
  useEffect(() => {
    const update = () => setQ(read());
    update();
    window.addEventListener("vinsight:quote", update);
    window.addEventListener("storage", update);
    return () => { window.removeEventListener("vinsight:quote", update); window.removeEventListener("storage", update); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [label, car.engine.cylinders]);
  return q;
}

const money = (n: number) => fmtMoney(Math.round(n));
const monthYear = (iso: string) => new Date(iso + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Purchase price, value now (depreciation + the used-car market), money spent keeping it running, and keep vs replace. */
export function WorthCard({ car }: { car: Car }) {
  const pq = usePendingQuote(car);
  const pending = pq.total;
  const today = todayIso();
  const o = useMemo(() => ownership(car, today, pending), [car, today, pending]);
  const [editing, setEditing] = useState<"purchase" | "value" | "expense" | null>(null);

  return (
    <section className="panel worth">
      <h2>Is it still worth it?</h2>
      <p className="sub">
        What you paid, what the car is worth now, and what you&apos;ve spent keeping it running. When upkeep starts to cost more than the car is worth, or more than
        replacing it would, it&apos;s time to think about moving on.
      </p>
      {!car.purchase || editing === "purchase" ? (
        <PurchaseForm car={car} onDone={() => setEditing(null)} canCancel={!!car.purchase} />
      ) : o ? (
        <>
          <Tiles o={o} car={car} />
          <Verdict o={o} />
          <Chart o={o} />
          <KeepVsReplace o={o} />
          <RepairAdvisor car={car} o={o} pending={pq} />
          {o.uncostedEntries > 0 && (
            <p className="field-warn">
              {o.uncostedEntries} service{o.uncostedEntries === 1 ? " has" : "s have"} no cost yet. Add what you paid in Service history below, or scan the receipts, to make this accurate.
            </p>
          )}
          {editing === "value" && <ValueForm car={car} estimate={o.value} onDone={() => setEditing(null)} />}
          {editing === "expense" && <ExpenseForm car={car} onDone={() => setEditing(null)} />}
          {!editing && (
            <div className="row" style={{ marginTop: 14 }}>
              <button className="btn small" onClick={() => setEditing("expense")}>Log a repair or expense</button>
              <button className="btn ghost small" onClick={() => setEditing("value")}>{o.ownerValue ? "Update your value" : "Enter a real value"}</button>
              <button className="btn ghost small" onClick={() => setEditing("purchase")}>Edit purchase</button>
            </div>
          )}
          <p className="fine">
            Value estimate: your price, minus typical depreciation for the car&apos;s age (20% the first year, 15% a year through year 5, 10% a year after),
            adjusted 0.3% per 1,000 miles off a 12,000-a-year pace, then scaled by how much used-car prices have moved since you bought ({CPI_SOURCE}).
            Real values vary with condition and trim: a Kelley Blue Book or Edmunds value is better, and replaces the estimate when you enter it.
          </p>
        </>
      ) : (
        <p className="field-warn">The purchase date is in the future. <button className="btn ghost small" onClick={() => setEditing("purchase")}>Fix it</button></p>
      )}
    </section>
  );
}

function Tiles({ o, car }: { o: Ownership; car: Car }) {
  const p = car.purchase!;
  const up = o.marketEffect >= 0;
  return (
    <div className="worth-tiles">
      <div>
        <span className="hud">You paid</span>
        <b>{money(o.price)}</b>
        <span className="muted">{monthYear(p.date)} · {p.miles ? `${p.miles.toLocaleString("en-US")} mi` : "new"}</span>
      </div>
      <div>
        <span className="hud">Worth now</span>
        <b><i className="key" style={{ background: VALUE }} aria-hidden="true" />{o.ownerValue ? "" : "≈ "}{money(o.value)}</b>
        <span className="muted">
          {o.ownerValue ? `Your value, ${fmtDate(p.valueDate!)}` : `Estimate · used-car prices ${up ? "up" : "down"} ${Math.abs(Math.round(o.marketChange * 100))}% since you bought (${up ? "+" : "−"}${money(Math.abs(o.marketEffect))})`}
        </span>
      </div>
      <div>
        <span className="hud">Lost to depreciation</span>
        <b>{money(Math.max(0, o.lost))}</b>
        <span className="muted">{Math.round((o.lost / o.price) * 100)}% of the price over {o.yearsOwned < 1 ? `${Math.max(1, Math.round(o.yearsOwned * 12))} months` : `${o.yearsOwned.toFixed(1)} years`}</span>
      </div>
      <div>
        <span className="hud">Spent keeping it running</span>
        <b><i className="key" style={{ background: SPENT }} aria-hidden="true" />{money(o.spent)}</b>
        <span className="muted">{Math.round(o.spentShare * 100)}% of its value · {money(o.spentYear)} in the last 12 months</span>
      </div>
    </div>
  );
}

function Verdict({ o }: { o: Ownership }) {
  let tone: "critical" | "serious" | "warning" | "good", title: string, text: string;
  if (o.pending > 0 && o.pendingShare >= REPAIR_RULE) {
    tone = "critical"; title = "This repair may not be worth it";
    text = `The repairs in your quote (${money(o.pending)}) are ${Math.round(o.pendingShare * 100)}% of what the car is worth. Once a repair bill passes about half the car's value, most advisors say put the money toward a replacement instead.`;
  } else if (o.crossed) {
    tone = "serious"; title = "Upkeep has passed the car's value";
    text = `Since ${monthYear(o.crossed)}, you've spent more keeping it running (${money(o.spent)}) than the car is worth (${money(o.value)}).`;
  } else if (o.keepPerYear > o.replacePerYear && o.spendRate > 0) {
    tone = "warning"; title = "Keeping it now costs more than replacing it";
    text = `At your recent pace, keeping this car costs about ${money(o.keepPerYear)} a year, more than the ${money(o.replacePerYear)} a year a 3-year-old replacement would lose in value.`;
  } else {
    tone = "good"; title = "Keeping it is still the cheaper choice";
    text = `Keeping it costs about ${money(o.keepPerYear)} a year, less than the ${money(o.replacePerYear)} a year a 3-year-old replacement would lose in value.`;
  }
  const icon = { critical: "✕", serious: "!", warning: "!", good: "✓" }[tone];
  return (
    <div className={`verdict ${tone}`} role="status">
      <span className="vicon" aria-hidden="true">{icon}</span>
      <div>
        <b>{title}</b>
        <p>{text}</p>
        {o.crossesBy && !o.crossed && (
          <p>At your recent pace ({money(o.spendRate)} a year), money spent keeping it running will pass the car&apos;s value around <b>{monthYear(o.crossesBy)}</b>.</p>
        )}
        {o.pending > 0 && o.pendingShare < REPAIR_RULE && (
          <p>Your quote ({money(o.pending)}) is {Math.round(o.pendingShare * 100)}% of the car&apos;s value: under the half-the-value line.</p>
        )}
      </div>
    </div>
  );
}

function KeepVsReplace({ o }: { o: Ownership }) {
  const max = Math.max(o.keepPerYear, o.replacePerYear, 1);
  const bar = (n: number) => `${Math.max(1, (n / max) * 100)}%`;
  return (
    <div className="kvr">
      <h3>The next 12 months</h3>
      <div className="kvr-row">
        <span>Keep it</span>
        <div className="kvr-bar">
          <i style={{ width: bar(o.spendRate), background: SPENT }} title={`Repairs and maintenance at your recent pace: ${money(o.spendRate)}`} />
          <i style={{ width: bar(o.ownLossPerYear), background: VALUE }} title={`Its own value loss: ${money(o.ownLossPerYear)}`} />
        </div>
        <b>{money(o.keepPerYear)}</b>
      </div>
      <p className="kvr-note">{money(o.spendRate)} upkeep at your recent pace + {money(o.ownLossPerYear)} the car loses in value</p>
      <div className="kvr-row">
        <span>Replace it</span>
        <div className="kvr-bar"><i style={{ width: bar(o.replacePerYear), background: VALUE }} /></div>
        <b>{money(o.replacePerYear)}</b>
      </div>
      <p className="kvr-note">
        A similar car about 3 years old costs around {money(o.replacement)} at today&apos;s prices and loses about 15% a year. Not counted: loan interest,
        higher insurance and sales tax on a newer car, which all favor keeping yours.
      </p>
    </div>
  );
}

/** Value and money spent over time, with the stretch ahead projected at the recent pace. */
function Chart({ o }: { o: Ownership }) {
  // drawn at the box's real width so text stays full size on a phone
  const box = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(720);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(300, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = W < 500 ? 230 : 260, L = 46, R = 12, T = 14, B = 30;
  const pts = o.series;
  const x0 = Date.parse(pts[0].date), x1 = Date.parse(pts[pts.length - 1].date);
  const yMax = niceMax(Math.max(o.price, ...pts.map((p) => Math.max(p.value, p.spent))));
  const sx = (d: string) => L + ((Date.parse(d) - x0) / Math.max(1, x1 - x0)) * (W - L - R);
  const sy = (v: number) => T + (1 - v / yMax) * (H - T - B);
  const lastActual = pts.findLastIndex((p) => !p.projected);
  const path = (key: "value" | "spent", projected: boolean) => {
    const seg = pts.filter((p, i) => p.projected === projected || (projected && !p.projected && i === lastActual));
    return seg.map((p, i) => `${i ? "L" : "M"}${sx(p.date).toFixed(1)},${sy(p[key]).toFixed(1)}`).join("");
  };
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * yMax);
  const years: string[] = [];
  for (let y = new Date(x0).getUTCFullYear() + 1; y <= new Date(x1).getUTCFullYear(); y++) years.push(`${y}-01-01`);
  const every = Math.ceil(years.length / Math.max(3, Math.floor(W / 90)));
  const cross = o.crossed ?? o.crossesBy;
  const crossPt = cross ? pts.find((p) => p.date === cross) : undefined;

  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  function onMove(e: React.PointerEvent) {
    const r = svg.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    let best = 0;
    pts.forEach((p, i) => { if (Math.abs(sx(p.date) - x) < Math.abs(sx(pts[best].date) - x)) best = i; });
    setHover(best);
  }
  const h = hover != null ? pts[hover] : null;
  // the table: one row per year, plus today
  const seen = new Set<string>();
  const tableRows = pts.filter((p, i) => {
    const k = p.date.slice(0, 4) + (p.projected ? "p" : "");
    if (i === lastActual) return true;
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
  const now = pts[lastActual];

  return (
    <figure className="worth-chart">
      <figcaption>
        <span><i style={{ background: VALUE }} />Car&apos;s value</span>
        <span><i style={{ background: SPENT }} />Spent keeping it running (total)</span>
        <span><i className="dash" />Projected at your recent pace</span>
      </figcaption>
      <div className="chart-box" ref={box}>
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img"
          aria-label={`Value fell from ${money(o.price)} to ${money(o.value)}; spending on upkeep totals ${money(o.spent)}.`}
          onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={sy(v)} y2={sy(v)} className="grid" />
              <text x={L - 8} y={sy(v) + 4} textAnchor="end" className="tick">{v >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`}</text>
            </g>
          ))}
          {years.filter((_, i) => i % every === 0).map((d) => (
            <text key={d} x={sx(d)} y={H - 8} textAnchor="middle" className="tick">{d.slice(0, 4)}</text>
          ))}
          <line x1={sx(pts[lastActual].date)} x2={sx(pts[lastActual].date)} y1={T} y2={H - B} className="today" />
          <text x={sx(pts[lastActual].date) - 4} y={T + 10} textAnchor="end" className="tick">Today</text>
          <path d={path("value", false)} stroke={VALUE} className="line" />
          <path d={path("value", true)} stroke={VALUE} className="line proj" />
          <path d={path("spent", false)} stroke={SPENT} className="line" />
          <path d={path("spent", true)} stroke={SPENT} className="line proj" />
          <circle cx={sx(pts[0].date)} cy={sy(o.price)} r={4} fill={VALUE} className="ring" />
          <text x={sx(pts[0].date) + 8} y={sy(o.price) + 4} className="lbl">Paid {money(o.price)}</text>
          {/* direct labels at today, on the side of each line away from the other */}
          <text x={sx(now.date) - 6} y={sy(now.value) + (now.value >= now.spent ? -8 : 16)} textAnchor="end" className="lbl">Value {money(now.value)}</text>
          <text x={sx(now.date) - 6} y={sy(now.spent) + (now.spent > now.value ? -8 : 16)} textAnchor="end" className="lbl">Spent {money(now.spent)}</text>
          {crossPt && (
            <g>
              <circle cx={sx(crossPt.date)} cy={sy(crossPt.value)} r={6} className="cross" />
              <text x={sx(crossPt.date) + (o.crossed ? 10 : -10)} y={Math.max(T + 12, sy(crossPt.value) - 30)} textAnchor={o.crossed ? "start" : "end"} className="lbl">{o.crossed ? "Passed" : "Passes"} {monthYear(crossPt.date)}</text>
            </g>
          )}
          {h && (
            <g pointerEvents="none">
              <line x1={sx(h.date)} x2={sx(h.date)} y1={T} y2={H - B} className="cursor" />
              <circle cx={sx(h.date)} cy={sy(h.value)} r={4} fill={VALUE} className="ring" />
              <circle cx={sx(h.date)} cy={sy(h.spent)} r={4} fill={SPENT} className="ring" />
            </g>
          )}
          <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="transparent" />
        </svg>
        {h && (
          <div className="chart-tip" style={{ left: `${Math.min(80, Math.max(20, (sx(h.date) / W) * 100))}%` }}>
            <b>{monthYear(h.date)}{h.projected ? " (projected)" : ""}</b>
            <span><i style={{ background: VALUE }} />Value {money(h.value)}</span>
            <span><i style={{ background: SPENT }} />Spent {money(h.spent)}</span>
          </div>
        )}
      </div>
      <details className="chart-table">
        <summary>Show as a table</summary>
        <div className="table-scroll">
          <table>
            <thead><tr><th>Date</th><th>Value</th><th>Spent so far</th></tr></thead>
            <tbody>
              {tableRows.map((p) => (
                <tr key={p.date + p.projected}><td>{monthYear(p.date)}{p.projected ? " (projected)" : ""}</td><td>{money(p.value)}</td><td>{money(p.spent)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

function niceMax(v: number) {
  const step = 10 ** Math.floor(Math.log10(Math.max(v, 1)));
  return Math.ceil((v * 1.05) / (step / 2)) * (step / 2);
}

function PurchaseForm({ car, onDone, canCancel }: { car: Car; onDone: () => void; canCancel: boolean }) {
  const p = car.purchase;
  const [price, setPrice] = useState(p ? String(p.price) : "");
  const [date, setDate] = useState(p?.date ?? "");
  const [miles, setMiles] = useState(p?.miles ? String(p.miles) : "");
  const [error, setError] = useState<string | null>(null);
  function save(e: React.FormEvent) {
    e.preventDefault();
    const n = parseMoney(price), m = miles.trim() ? Number(miles.replace(/,/g, "")) : 0;
    if (n == null || n < 100) return setError("Enter what you paid, in dollars.");
    if (!date || date > todayIso()) return setError("Pick the date you bought it.");
    if (!Number.isFinite(m) || m < 0) return setError("Enter the odometer when you bought it, or leave it blank for new.");
    savePurchase(car.vin, { ...p, price: n, date, miles: m || undefined });
    onDone();
  }
  return (
    <form className="row" onSubmit={save}>
      <label>Price you paid<input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="$18,500" autoFocus={canCancel} /></label>
      <label>Date you bought it<input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} /></label>
      <label>Miles when bought<input value={miles} onChange={(e) => setMiles(e.target.value)} inputMode="numeric" placeholder="Blank if new" /></label>
      <button className="btn small">{canCancel ? "Save" : "Show what it's worth"}</button>
      {canCancel && <button type="button" className="btn ghost small" onClick={onDone}>Cancel</button>}
      {error && <p className="field-error" role="alert" style={{ width: "100%" }}>{error}</p>}
      {!canCancel && <p className="fine" style={{ width: "100%", margin: 0 }}>Use the price before tax and fees. Saved in this browser only.</p>}
    </form>
  );
}

function ValueForm({ car, estimate, onDone }: { car: Car; estimate: number; onDone: () => void }) {
  const p = car.purchase!;
  const [value, setValue] = useState(p.value ? String(p.value) : "");
  const [error, setError] = useState<string | null>(null);
  const q = encodeURIComponent([car.year, car.make, car.model].filter(Boolean).join(" "));
  function save(e: React.FormEvent) {
    e.preventDefault();
    const n = parseMoney(value);
    if (n == null || n < 1) return setError("Enter a value in dollars.");
    savePurchase(car.vin, { ...p, value: n, valueDate: todayIso() });
    onDone();
  }
  return (
    <form className="row" onSubmit={save} style={{ marginTop: 14 }}>
      <label>
        What it&apos;s worth today
        <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" placeholder={`Estimate: ${money(estimate)}`} autoFocus />
      </label>
      <button className="btn small">Save</button>
      {p.value && <button type="button" className="btn ghost small" onClick={() => { savePurchase(car.vin, { ...p, value: undefined, valueDate: undefined }); onDone(); }}>Use the estimate</button>}
      <button type="button" className="btn ghost small" onClick={onDone}>Cancel</button>
      {error && <p className="field-error" role="alert" style={{ width: "100%" }}>{error}</p>}
      <p className="fine" style={{ width: "100%", margin: 0 }}>
        Look it up on <a href="https://www.kbb.com/whats-my-car-worth/" target="_blank" rel="noopener">Kelley Blue Book</a> or{" "}
        <a href={`https://www.edmunds.com/appraisal/?q=${q}`} target="_blank" rel="noopener">Edmunds</a> (private-party value), or use a dealer&apos;s offer.
      </p>
    </form>
  );
}

function ExpenseForm({ car, onDone }: { car: Car; onDone: () => void }) {
  const [what, setWhat] = useState("");
  const [date, setDate] = useState(todayIso());
  const [cost, setCost] = useState("");
  const [miles, setMiles] = useState(String(currentMiles(car) ?? ""));
  const [error, setError] = useState<string | null>(null);
  function save(e: React.FormEvent) {
    e.preventDefault();
    const n = parseMoney(cost), m = Number(miles.replace(/,/g, "") || 0);
    if (!what.trim()) return setError("Say what the work was.");
    if (n == null || n <= 0) return setError("Enter what you paid, in dollars.");
    if (!date) return setError("Pick a date.");
    logService(car.vin, { itemId: REPAIR_ID, date, miles: Number.isFinite(m) ? m : 0, note: what.trim(), cost: n });
    onDone();
  }
  return (
    <form className="row" onSubmit={save} style={{ marginTop: 14 }}>
      <label>What was done<input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="Replaced alternator" autoFocus /></label>
      <label>Cost<input value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" placeholder="$0.00" /></label>
      <label>Date<input type="date" value={date} max={todayIso()} onChange={(e) => setDate(e.target.value)} /></label>
      <label>Odometer<input value={miles} onChange={(e) => setMiles(e.target.value)} inputMode="numeric" /></label>
      <button className="btn small">Save</button>
      <button type="button" className="btn ghost small" onClick={onDone}>Cancel</button>
      {error && <p className="field-error" role="alert" style={{ width: "100%" }}>{error}</p>}
    </form>
  );
}

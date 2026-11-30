"use client";

import { useState } from "react";
import type { Gear, Order, Settings } from "@/lib/types";
import { STATUS_LABEL } from "@/lib/types";
import { DAY_KIND_LABEL, busyDates, clashDays, dayKind, orderDates, orderTotal, setupNote, setupOn } from "@/lib/calc";
import { DOW, MONTH_NOM, fmtDate, fmtDates, money, plural, toYmd } from "@/lib/format";
import IcsPanel from "./IcsPanel";

export default function CalendarView({
  orders,
  gear,
  settings,
  onOpen,
  onNewOn,
}: {
  orders: Order[];
  gear: Gear[];
  settings: Settings;
  onOpen: (id: string) => void;
  onNewOn: (date: string) => void;
}) {
  const now = new Date();
  const [cursor, setCursor] = useState({ y: now.getFullYear(), m: now.getMonth() });

  const first = new Date(cursor.y, cursor.m, 1);
  const offset = (first.getDay() + 6) % 7; // тиждень із понеділка
  const gridStart = new Date(cursor.y, cursor.m, 1 - offset);
  const clashes = clashDays(orders, gear);
  const todayStr = toYmd(now);

  // Багатоденне замовлення лягає в кожен свій день, а не лише в перший,
  // разом із днями монтажу й демонтажу — техніка тоді теж зайнята.
  const byDate = new Map<string, Order[]>();
  for (const o of orders) {
    for (const d of busyDates(o)) {
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d)!.push(o);
    }
  }

  const inMonth = (ymd: string) => {
    const d = new Date(ymd);
    return d.getFullYear() === cursor.y && d.getMonth() === cursor.m;
  };
  // У списку місяця замовлення показуємо один раз — за першим днем, що потрапив у місяць.
  const monthAll = orders
    .filter((o) => busyDates(o).some(inMonth))
    .sort((a, b) => a.date.localeCompare(b.date));
  const busy = new Set<string>();
  for (const o of monthAll) {
    if (o.status === "cancelled") continue;
    for (const d of busyDates(o)) if (inMonth(d)) busy.add(d);
  }
  const busyDays = busy.size;
  let sums = 0;
  for (const o of monthAll) if (o.status !== "cancelled") sums += orderTotal(o);

  const move = (step: number) => {
    if (step === 0) return setCursor({ y: now.getFullYear(), m: now.getMonth() });
    const d = new Date(cursor.y, cursor.m + step, 1);
    setCursor({ y: d.getFullYear(), m: d.getMonth() });
  };

  const clashList = Array.from(clashes.entries()).filter(([date]) => {
    const d = new Date(date);
    return d.getFullYear() === cursor.y && d.getMonth() === cursor.m;
  });

  const cells = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i));

  return (
    <>
      <div className="cal-top">
        <button className="navbtn" onClick={() => move(-1)} aria-label="Попередній місяць">‹</button>
        <button className="navbtn" onClick={() => move(1)} aria-label="Наступний місяць">›</button>
        <div className="cal-title">{MONTH_NOM[cursor.m]} {cursor.y}</div>
        <button className="btn sm" onClick={() => move(0)}>Сьогодні</button>
        <span className="hint" style={{ marginLeft: "auto" }}>
          {busyDays} {plural(busyDays, "зайнятий день", "зайнятих дні", "зайнятих днів")} у цьому місяці
        </span>
      </div>

      <IcsPanel settings={settings} />

      <div className="cal">
        {DOW.map((d) => <div className="dow" key={d}>{d}</div>)}
        {cells.map((d) => {
          const key = toYmd(d);
          const out = d.getMonth() !== cursor.m;
          const list = (byDate.get(key) ?? []).slice().sort((a, b) => a.title.localeCompare(b.title));
          const clash = clashes.has(key);
          return (
            <div
              key={key}
              className={`day${out ? " out" : ""}${key === todayStr ? " today" : ""}${clash ? " clash" : ""}`}
              onClick={(e) => { if (e.target === e.currentTarget) onNewOn(key); }}
              title={clash ? `Конфлікт: ${clashes.get(key)!.join(", ")}` : undefined}
            >
              <span className="dn">{d.getDate()}</span>
              {list.slice(0, 3).map((o) => {
                const kind = dayKind(o, key);
                const tag = DAY_KIND_LABEL[kind];
                // Монтаж/демонтаж у день роботи — дрібним рядком під назвою, поруч із замовником.
                const sub = [o.clientName, ...(kind === "work" ? setupOn(o, key) : [])].filter(Boolean).join(" · ");
                return (
                <button
                  key={o.id}
                  className={`ev s-${o.status}${kind !== "work" ? " setup" : ""}`}
                  onClick={() => onOpen(o.id)}
                  title={[tag, o.title, sub, money(orderTotal(o), o.currency)].filter(Boolean).join(" · ")}
                >
                  <span className="et">{tag ? `${tag}: ` : ""}{o.title || "Замовлення"}</span>
                  {sub && <span className="ec">{sub}</span>}
                </button>
                );
              })}
              {list.length > 3 && <span className="more">ще {list.length - 3}</span>}
            </div>
          );
        })}
      </div>

      <div className="legend-cal">
        <span><i style={{ background: "var(--warn)" }} />Заявка</span>
        <span><i style={{ background: "var(--s1)" }} />Підтверджено</span>
        <span><i style={{ background: "var(--good)" }} />Виконано</span>
        <span><i style={{ background: "var(--crit)" }} />Скасовано</span>
        <span className="hint">Клік по порожньому дню створює замовлення на цю дату</span>
      </div>

      {monthAll.length > 0 && (
        <>
          <div className="sec-head" style={{ marginTop: 22 }}>
            <div>
              <h2 className="sec">{MONTH_NOM[cursor.m]} — список</h2>
              <p className="sec-sub">
                {sums ? money(sums, "UAH") : "без сум"}
              </p>
            </div>
          </div>
          <div className="panel flush">
            <div className="mlist">
              {monthAll.map((o) => {
                const days = orderDates(o);
                const d = new Date(days[0]);
                return (
                  <button key={o.id} className="mrow" onClick={() => onOpen(o.id)}>
                    <div className="md"><b>{d.getDate()}</b>{DOW[(d.getDay() + 6) % 7]}</div>
                    <div>
                      <div className="mt">{o.title || "Замовлення"}</div>
                      <div className="mm">
                        {o.clientName || "—"}
                        {days.length > 1 && <> · {fmtDates(days)}</>}
                        {setupNote(o) && <> · {setupNote(o)}</>}
                      </div>
                    </div>
                    <div className="ms">
                      {money(orderTotal(o), o.currency)}
                      <div style={{ marginTop: 4 }}><span className={`pill s-${o.status}`}>{STATUS_LABEL[o.status]}</span></div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      {clashList.length > 0 && (
        <div className="panel" style={{ marginTop: 16, borderColor: "color-mix(in srgb, var(--crit) 45%, transparent)" }}>
          <b style={{ fontSize: 13.5, color: "var(--crit)" }}>Техніка задвоєна</b>
          <div className="hint" style={{ marginTop: 6 }}>
            На цих датах одну й ту саму позицію обіцяно більше разів, ніж у тебе одиниць:
          </div>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13.5 }}>
            {clashList.map(([date, items]) => (
              <li key={date}>{fmtDate(date)} — {items.join(", ")}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}

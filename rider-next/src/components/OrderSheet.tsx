"use client";

import { useEffect, useState } from "react";
import type { Client, Gear, Order, OrderItem, Role } from "@/lib/types";
import { KIND_LABEL, STATUS_LABEL, isBillable, normalizeCategory } from "@/lib/types";
import { busyDates, lineTotal, orderDates, orderTotal, withDates } from "@/lib/calc";
import { addDays, daysBetween, daysWord, fmtDate, nextDay, num } from "@/lib/format";
import NumberField from "./NumberField";

const defaultRate = (g: Gear) => Number(g.rateUah) || 0;
const roleRate = (r: Role) => Number(r.rateUah) || 0;

export default function OrderSheet({
  draft,
  gear,
  clients,
  roles,
  exists,
  pending,
  onChange,
  onClose,
  onSave,
  onDelete,
}: {
  draft: Order;
  gear: Gear[];
  clients: Client[];
  roles: Role[];
  exists: boolean;
  pending: boolean;
  onChange: (o: Order) => void;
  onClose: () => void;
  onSave: (o: Order) => void;
  onDelete: (id: string) => void;
}) {
  const dates = orderDates(draft);
  // Багатоденне замовлення — рідший випадок, тож поля для нього сховані за галочкою.
  const [multi, setMulti] = useState(dates.length > 1);
  const [allClients, setAllClients] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = <K extends keyof Order>(k: K, v: Order[K]) => onChange({ ...draft, [k]: v });

  /**
   * Зміна набору днів переставляє «Днів» у позиціях техніки: взяв екран ще на добу —
   * сума має вирости сама. Власна робота лишається одним днем: гонорар за виступ
   * не множиться на те, скільки днів у замовника стоїть апаратура.
   */
  const setDates = (list: string[]) => {
    const next = withDates(draft, list);
    const nd = orderDates(next);
    const days = nd.length;
    // Монтаж і демонтаж тримають свій відступ від робочих днів: перенесли захід
    // на тиждень або подовжили оренду — монтаж і демонтаж посунулись разом.
    const first = nd[0];
    const last = nd[nd.length - 1];
    // Відступ 0 — монтаж/демонтаж у день роботи, він так і лишається в робочому дні.
    const mountDate = draft.mountDate && dates[0] && first
      ? addDays(first, -Math.max(0, daysBetween(draft.mountDate, dates[0])))
      : draft.mountDate;
    const unmountDate = draft.unmountDate && dates.length && last
      ? addDays(last, Math.max(0, daysBetween(dates[dates.length - 1], draft.unmountDate)))
      : draft.unmountDate;
    onChange({
      ...next,
      mountDate,
      unmountDate,
      items: next.items.map((it) => (it.type === "gear" ? { ...it, days } : it)),
    });
  };

  /** Зсув першого дня тягне за собою решту, щоб діапазон не розривався. */
  const setStart = (d: string) => {
    if (!d) return;
    if (dates.length <= 1) return setDates([d]);
    const shift = daysBetween(dates[0], d);
    setDates(dates.map((x) => addDays(x, shift)));
  };

  /**
   * Монтаж і демонтаж: кожен або в день роботи, або окремим днем. Окремий день
   * займає техніку, але оренда за нього не рахується. Галочка типово ставить
   * обидва окремо — на день до і день після; далі кожен перемикається сам.
   */
  const [setup, setSetup] = useState(Boolean(draft.mountDate || draft.unmountDate));
  const firstDay = dates[0];
  const lastDay = dates[dates.length - 1];
  const toggleSetup = (on: boolean) => {
    setSetup(on);
    onChange(on && firstDay
      ? { ...draft, mountDate: addDays(firstDay, -1), unmountDate: nextDay(lastDay) }
      : { ...draft, mountDate: "", unmountDate: "" });
  };

  type SetupMode = "none" | "same" | "apart";
  const mountMode: SetupMode = !draft.mountDate ? "none" : firstDay && draft.mountDate >= firstDay ? "same" : "apart";
  const unmountMode: SetupMode = !draft.unmountDate ? "none" : lastDay && draft.unmountDate <= lastDay ? "same" : "apart";
  const pickMount = (m: SetupMode) =>
    onChange({ ...draft, mountDate: m === "none" || !firstDay ? "" : m === "same" ? firstDay : addDays(firstDay, -1) });
  const pickUnmount = (m: SetupMode) =>
    onChange({ ...draft, unmountDate: m === "none" || !lastDay ? "" : m === "same" ? lastDay : nextDay(lastDay) });

  /** Окремий день: монтаж — строго до першого робочого дня, демонтаж — строго після останнього. */
  const setMount = (d: string) => {
    const first = dates[0];
    onChange({ ...draft, mountDate: d && first && d >= first ? addDays(first, -1) : d });
  };
  const setUnmount = (d: string) => {
    const last = dates[dates.length - 1];
    onChange({ ...draft, unmountDate: d && last && d <= last ? nextDay(last) : d });
  };

  /** Кінцева дата заповнює проміжок днями поспіль; порожня — лишає один день. */
  const setEnd = (d: string) => {
    const start = dates[0];
    if (!start) return;
    if (!d || d <= start) return setDates([start]);
    const list: string[] = [];
    for (let cur = start; cur <= d; cur = nextDay(cur)) list.push(cur);
    setDates(list);
  };

  const toggleMulti = (on: boolean) => {
    setMulti(on);
    if (!on && dates.length > 1) setDates([dates[0]]);
  };

  /**
   * Типово показуємо лише постійних: саме їх обираєш щодня, і їх небагато.
   * Решта — за кнопкою або просто вписується руками в поле.
   */
  const regulars = clients.filter((c) => c.regular);
  const pickable = (allClients ? [...clients] : regulars)
    .sort((a, b) => Number(b.regular) - Number(a.regular) || a.name.localeCompare(b.name, "uk"));

  /** Набране руками ім'я, що збігається із заведеним, чіпляється до тієї ж картки —
   *  інакше в аналітиці зʼявився б другий рядок із тим самим замовником. */
  const pickId = (name: string) =>
    clients.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase())?.id ?? null;

  const lineFor = (g: Gear, via: string | null, qty = 1) => ({
    type: "gear" as const,
    equipmentId: g.id,
    name: g.name,
    qty,
    days: dates.length,
    price: defaultRate(g),
    // Копія на момент замовлення: якщо комплект колись зміниться, старі замовлення лишаться як були.
    parts: (g.parts ?? []).filter((x) => x.name.trim()).map((x) => ({ name: x.name, qty: x.qty })),
    via,
  });

  /** Знімає позицію разом із її комутацією — крім тієї, що потрібна іншій позиції. */
  const removeGear = (gearId: string) => {
    const staying = draft.items.filter((it) => it.equipmentId !== gearId && !it.via);
    const stillNeeded = new Set(
      staying.flatMap((it) => {
        const owner = gear.find((x) => x.id === it.equipmentId);
        return (owner?.needs ?? []).map((n) => n.gearId);
      }),
    );
    onChange({
      ...draft,
      items: draft.items.filter(
        (it) => it.equipmentId !== gearId && (!it.via || it.via !== gearId || stillNeeded.has(it.equipmentId ?? "")),
      ),
    });
  };

  const toggleGear = (g: Gear) => {
    if (draft.items.some((it) => it.equipmentId === g.id)) return removeGear(g.id);
    const items = [...draft.items, lineFor(g, null)];
    for (const n of g.needs ?? []) {
      if (items.some((it) => it.equipmentId === n.gearId)) continue;
      const linked = gear.find((x) => x.id === n.gearId);
      if (linked) items.push(lineFor(linked, g.id, Number(n.qty) || 1));
    }
    onChange({ ...draft, items });
  };

  /** У виборі лише основна техніка. Комутація і стійки їдуть автоматично за звʼязком. */
  const pickableGear = gear.filter((g) => g.status !== "sold" && isBillable(normalizeCategory(g.category)));

  /** Роль — перемикач: другий тап знімає її з замовлення. */
  const toggleRole = (r: Role) => {
    const has = draft.items.some((it) => it.roleId === r.id);
    onChange({
      ...draft,
      items: has
        ? draft.items.filter((it) => it.roleId !== r.id)
        : [...draft.items, { type: "service" as const, roleId: r.id, name: r.name, qty: 1, price: roleRate(r) }],
    });
  };

  const addService = (name: string) =>
    onChange({ ...draft, items: [...draft.items, { type: "service", roleId: null, name, qty: 1, price: 0 }] });

  const patchItem = (i: number, patch: Partial<OrderItem>) =>
    onChange({ ...draft, items: draft.items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)) });

  const dropItem = (i: number) => {
    const it = draft.items[i];
    if (it?.type === "gear" && it.equipmentId && !it.via) return removeGear(it.equipmentId);
    onChange({ ...draft, items: draft.items.filter((_, idx) => idx !== i) });
  };

  /**
   * Комутація окремими рядками не показується — вона згортається в підпис
   * під своєю позицією. У даних лишається: саме за нею працює перевірка,
   * чи не обіцяно той самий кабель двічі на одну дату.
   */
  const rows = draft.items.map((it, i) => ({ it, i })).filter(({ it }) => !it.via);
  const viaOf = (gearId?: string | null) =>
    draft.items.filter((x) => x.via && x.via === gearId);

  const total = orderTotal(draft);
  const multiDay = dates.length > 1;

  return (
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label="Замовлення">
        <header>
          <h3>{exists ? "Замовлення" : "Нове замовлення"}</h3>
          <div className="rowflex">
            {exists && <button className="btn danger sm" disabled={pending} onClick={() => onDelete(draft.id)}>Видалити</button>}
            <button className="btn ghost sm" onClick={onClose}>Закрити</button>
          </div>
        </header>

        <div className="body">
          <div>
            <div className="eyebrow" style={{ marginBottom: 7 }}>Статус</div>
            <div className="seg wide">
              {Object.entries(STATUS_LABEL).map(([k, v]) => (
                <button
                  key={k}
                  aria-pressed={draft.status === k}
                  onClick={() => set("status", k as Order["status"])}
                >
                  {v}
                </button>
              ))}
            </div>
          </div>

          <label className="check">
            <input type="checkbox" checked={multi} onChange={(e) => toggleMulti(e.target.checked)} />
            <span>Замовлення на кілька днів</span>
          </label>

          <div className="fgrid">
            <label className="f">
              <span>{multi ? "Від" : setup ? "Робочий день" : "Дата"}</span>
              <input className="i" type="date" value={dates[0] ?? ""} onChange={(e) => setStart(e.target.value)} />
            </label>
            {multi && (
              <label className="f">
                <span>По</span>
                <input
                  className="i"
                  type="date"
                  min={dates[0] || undefined}
                  value={multiDay ? dates[dates.length - 1] : ""}
                  onChange={(e) => setEnd(e.target.value)}
                />
              </label>
            )}
            <label className="f">
              <span>Замовник</span>
              <input
                className="i"
                value={draft.clientName}
                placeholder="Клуб, агенція, ім'я"
                onChange={(e) => onChange({ ...draft, clientName: e.target.value, clientId: pickId(e.target.value) })}
              />
            </label>
          </div>

          {multi && (
            <>
              {multiDay && (
                <div className="datechips">
                  {dates.map((d) => (
                    <span key={d} className="datechip">
                      {fmtDate(d)}
                      <button aria-label={`Прибрати ${fmtDate(d)}`} onClick={() => setDates(dates.filter((x) => x !== d))}>✕</button>
                    </span>
                  ))}
                  <span className="hint">{daysWord(dates.length)} · техніка зайнята на кожен із них</span>
                </div>
              )}
              <label className="f">
                <span>Додати окремий день</span>
                <input
                  className="i"
                  type="date"
                  value=""
                  onChange={(e) => { if (e.target.value) setDates([...dates, e.target.value]); }}
                />
                <em className="hint" style={{ fontStyle: "normal" }}>
                  Для дат не поспіль: вихідні через тиждень, два різні заходи в одного замовника.
                </em>
              </label>
            </>
          )}

          <label className="check">
            <input type="checkbox" checked={setup} onChange={(e) => toggleSetup(e.target.checked)} />
            <span>Монтаж і демонтаж</span>
          </label>

          {setup && (
            <>
              <div className="f">
                <span>Монтаж</span>
                <div className="seg wide">
                  <button aria-pressed={mountMode === "none"} onClick={() => pickMount("none")}>Немає</button>
                  <button aria-pressed={mountMode === "same"} onClick={() => pickMount("same")}>У день роботи</button>
                  <button aria-pressed={mountMode === "apart"} onClick={() => pickMount("apart")}>Окремий день</button>
                </div>
                {mountMode === "apart" && (
                  <input
                    className="i"
                    type="date"
                    aria-label="День монтажу"
                    max={firstDay ? addDays(firstDay, -1) : undefined}
                    value={draft.mountDate ?? ""}
                    onChange={(e) => setMount(e.target.value)}
                  />
                )}
              </div>
              <div className="f">
                <span>Демонтаж</span>
                <div className="seg wide">
                  <button aria-pressed={unmountMode === "none"} onClick={() => pickUnmount("none")}>Немає</button>
                  <button aria-pressed={unmountMode === "same"} onClick={() => pickUnmount("same")}>У день роботи</button>
                  <button aria-pressed={unmountMode === "apart"} onClick={() => pickUnmount("apart")}>Окремий день</button>
                </div>
                {unmountMode === "apart" && (
                  <input
                    className="i"
                    type="date"
                    aria-label="День демонтажу"
                    min={lastDay ? nextDay(lastDay) : undefined}
                    value={draft.unmountDate ?? ""}
                    onChange={(e) => setUnmount(e.target.value)}
                  />
                )}
              </div>
              <p className="hint" style={{ margin: "-4px 0 0" }}>
                Техніка зайнята {daysWord(busyDates(draft).length)}, оренда рахується за {daysWord(dates.length)}.
                Окремий день монтажу чи демонтажу займає техніку, але в суму не входить.
              </p>
            </>
          )}

          {pickable.length > 0 && (
            <div className="chips">
              {pickable.map((c) => {
                const on = draft.clientName.trim().toLowerCase() === c.name.trim().toLowerCase();
                return (
                  <button
                    key={c.id}
                    className="chip"
                    data-on={on ? "1" : "0"}
                    onClick={() => onChange(on
                      ? { ...draft, clientName: "", clientId: null }
                      : { ...draft, clientName: c.name, clientId: c.id })}
                  >
                    {c.name}
                  </button>
                );
              })}
              {clients.length > regulars.length && (
                <button className="chip ghost" onClick={() => setAllClients(!allClients)}>
                  {allClients ? "тільки постійні" : `усі замовники (${clients.length})`}
                </button>
              )}
            </div>
          )}

          <label className="f">
            <span>Що робимо</span>
            <input className="i" value={draft.title} placeholder="Напр. вечірка в Atlas, весілля, відкриття шоуруму" onChange={(e) => set("title", e.target.value)} />
          </label>

          <div className="fgrid">
            <label className="f">
              <span>Тип</span>
              <select className="i" value={draft.kind} onChange={(e) => set("kind", e.target.value as Order["kind"])}>
                {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="f">
              <span>Витрати (дорога, помічник)</span>
              <NumberField className="i" value={draft.expenses} onChange={(n) => set("expenses", n)} />
            </label>
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: 7 }}>Обладнання</div>
            <div className="chips">
              {pickableGear.length === 0 && (
                <span className="hint">Карток ще немає — додай їх у вкладці «Обладнання».</span>
              )}
              {pickableGear.map((g) => (
                <button
                  key={g.id}
                  className="chip"
                  data-on={draft.items.some((it) => it.equipmentId === g.id) ? "1" : "0"}
                  onClick={() => toggleGear(g)}
                >
                  {g.name}
                  {(Number(g.qty) || 1) > 1 && (
                    <span className="mono" style={{ fontSize: 11, opacity: .55 }}>×{g.qty}</span>
                  )}
                  <span className="mono" style={{ fontSize: 11, opacity: .7 }}>{num(defaultRate(g))}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: 7 }}>Моя робота</div>
            <div className="chips">
              {roles.map((r) => (
                <button
                  key={r.id}
                  className="chip svc"
                  data-on={draft.items.some((it) => it.roleId === r.id) ? "1" : "0"}
                  onClick={() => toggleRole(r)}
                >
                  {r.name}
                  {roleRate(r) > 0 && (
                    <span className="mono" style={{ fontSize: 11, opacity: .7 }}>{num(roleRate(r))}</span>
                  )}
                </button>
              ))}
              <button className="chip svc" onClick={() => addService("Інша послуга")}>＋ Разова послуга</button>
            </div>
            {roles.length === 0 && (
              <p className="hint" style={{ margin: "6px 0 0" }}>
                Ролі (монтаж, звукооператор, DJ) додаються у вкладці «Аналітика» — після цього вони будуть тут кнопками.
              </p>
            )}
          </div>

          <div>
            <div className="eyebrow" style={{ marginBottom: 7 }}>Позиції замовлення</div>
            <div className="lines">
              {rows.length > 0 && (
                <div className={`line lines-head${multiDay ? " withdays" : ""}`}>
                  <div>Позиція</div>
                  <div>К-сть</div>
                  {multiDay && <div>Днів</div>}
                  <div>{multiDay ? "Ціна/день" : "Ціна за 1"}</div>
                  <div>Сума</div>
                  <div />
                </div>
              )}
              {rows.length === 0 && (
                <div className="empty-lines">Обери обладнання вище — позиції зʼявляться тут з дефолтною ціною, яку можна змінити.</div>
              )}
              {rows.map(({ it, i }) => {
                const g = it.type === "gear" ? gear.find((x) => x.id === it.equipmentId) : undefined;
                const def = g ? defaultRate(g) : null;
                const custom = def != null && def > 0 && Number(it.price) !== def;
                const owned = g ? Number(g.qty) || 1 : null;
                // Попереджаємо, але не блокуємо: одиницю можна дібрати в колеги.
                const over = owned != null && Number(it.qty) > owned;
                const rides = viaOf(it.equipmentId);
                const extras = [
                  ...(it.parts ?? []).map((x) => (x.qty > 1 ? `${x.name} ×${x.qty}` : x.name)),
                  ...rides.map((x) => (x.qty > 1 ? `${x.name} ×${x.qty}` : x.name)),
                ];
                return (
                  <div className={`line${over ? " over" : ""}${multiDay ? " withdays" : ""}`} key={`${it.equipmentId ?? it.name}-${i}`}>
                    <div className="ln">
                      {it.name}
                      <em className={over ? "warn" : undefined}>
                        {it.type === "service"
                          ? "послуга"
                          : over
                            ? `у тебе лише ${owned} шт`
                            : `${owned} шт у парку · ${custom ? `своя ціна, дефолт ${num(def!)}` : def ? "дефолтна ціна" : "ціна не задана"}`}
                      </em>
                    </div>
                    <NumberField value={it.qty} ariaLabel="Кількість" placeholder="1" onChange={(n) => patchItem(i, { qty: n })} />
                    {multiDay && (
                      <NumberField
                        value={Number(it.days) || 1}
                        placeholder="1"
                        ariaLabel="Скільки днів"
                        onChange={(n) => patchItem(i, { days: n || 1 })}
                      />
                    )}
                    <NumberField value={it.price} ariaLabel={multiDay ? "Ціна за день" : "Ціна за одиницю"} onChange={(n) => patchItem(i, { price: n })} />
                    <div className="amt">{num(lineTotal(it))}</div>
                    <button className="x" aria-label="Прибрати позицію" onClick={() => dropItem(i)}>✕</button>
                    {extras.length > 0 && <div className="parts-note">їде з нею: {extras.join(", ")}</div>}
                  </div>
                );
              })}
              <div className="totrow">
                <span className="hint">
                  Разом{draft.expenses ? ` · чистими ${num(total - draft.expenses)} ₴` : ""}
                  {multiDay ? ` · техніка рахується за ${daysWord(dates.length)}, власна робота — за один` : ""}
                  {mountMode === "apart" || unmountMode === "apart" ? " · окремі дні монтажу й демонтажу в суму не входять" : ""}
                </span>
                <span className="tv num">{num(total)} ₴</span>
              </div>
            </div>
          </div>

          <label className="f">
            <span>Нотатки</span>
            <textarea className="i" value={draft.notes} placeholder="Час, адреса, з ким домовлявся" onChange={(e) => set("notes", e.target.value)} />
          </label>
        </div>

        <footer>
          <span className="hint">Окупність рахується лише зі статусу «Виконано»</span>
          <div className="rowflex">
            <button className="btn ghost" onClick={onClose}>Скасувати</button>
            <button className="btn primary" disabled={pending} onClick={() => onSave({ ...draft, currency: "UAH" })}>
              {pending ? "Зберігаю…" : "Зберегти"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

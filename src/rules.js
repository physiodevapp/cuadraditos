// Reglas de constancia: huecos para objetivos, paso a hábito y recaída.
// Funciones puras sobre fechas «AAAA-MM-DD» (hora de Madrid); las usa el Worker y las prueba npm test.
// Un día cuenta como hecho con cualquier nivel (1–4). Las semanas van de lunes a domingo.

export const RULES = {
  startSlots: 3,     // huecos para objetivos al empezar
  maxSlots: 5,       // máximo de huecos
  cap: 10,           // tope total: objetivos + hábitos
  slotRate: 0.8,     // abrir hueco: todos los objetivos ≥ 80 %…
  slotWeeks: 4,      // …en las últimas 4 semanas
  slotMinAge: 21,    // …el más nuevo con al menos 3 semanas
  slotGap: 14,       // …y 2 semanas desde el último hueco
  habitAge: 66,      // hábito: al menos 66 días…
  habitRate: 0.9,    // …≥ 90 %…
  habitWeeks: 8,     // …en las últimas 8 semanas…
  habitSessions: 30, // …y al menos 30 días hechos
  riskRate: 0.7,     // recaída: < 70 % en las últimas 2 semanas…
  riskWeeks: 2,
  riskMiss: 5,       // …o (objetivos diarios) 5 días seguidos sin hacer
};

const T = (k) => Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10));
export const addDays = (k, n) => new Date(T(k) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((T(b) - T(a)) / 864e5);
export const monday = (k) => addDays(k, -((new Date(T(k)).getUTCDay() + 6) % 7));

// Días de descanso: máscara de 7 bits (bit 0 = lunes … bit 6 = domingo). Esos días no se avisa;
// si se marca, cuenta igual. Caben como mucho 7 − N (con 5 por semana, 2), así que una semana
// entera siempre pide N; solo cambia lo que pide la primera, si se empezó a mitad.
export const restOn = (rest, k) => ((rest || 0) >> ((new Date(T(k)).getUTCDay() + 6) % 7) & 1) === 1;
export const restCount = (rest) => { let n = 0; for (let i = 0; i < 7; i++) n += ((rest || 0) >> i) & 1; return n; };
export const validRest = (rest, perWeek) => Number.isInteger(rest) && rest >= 0 && rest <= 127 && restCount(rest) <= 7 - perWeek;

// Una semana (que empieza el lunes w): días hechos y días esperados.
// Esperados = N por semana, o menos si el objetivo se creó a mitad de semana
// (contando solo los días que no son de descanso).
export function week(g, w) {
  let done = 0, avail = 0;
  for (let i = 0; i < 7; i++) {
    const k = addDays(w, i);
    if (k < g.created) continue;
    if (!restOn(g.rest, k)) avail++;
    if (g.days[k] > 0) done++;
  }
  return { done, exp: Math.min(g.per_week, avail) };
}

// Días que pide la semana de «day»: N, o menos si el objetivo empezó a mitad de semana
// (empezado en sábado con 3 por semana: esa semana pide 2; si además descansa el fin de semana, 0).
// Lo usan los recordatorios.
export function weekTarget(perWeek, created, day, rest = 0) {
  const m = monday(day);
  let avail = 0;
  for (let i = 0; i < 7; i++) { const k = addDays(m, i); if (k >= created && !restOn(rest, k)) avail++; }
  return Math.min(perWeek, avail);
}

// Porcentaje cumplido en las últimas n semanas completas, más la actual si ya está cumplida
// (una semana a medias no cuenta como fallo). null si aún no hay al menos una semana de datos.
export function rate(g, today, n) {
  const cur = monday(today);
  let ok = 0, exp = 0;
  const c = week(g, cur);
  if (c.exp && c.done >= c.exp) { ok += c.exp; exp += c.exp; }
  for (let i = 1; i <= n; i++) {
    const s = week(g, addDays(cur, -7 * i));
    ok += Math.min(s.done, s.exp); exp += s.exp;
  }
  return exp >= g.per_week ? ok / exp : null;
}

// Días seguidos sin hacer hasta ayer (hoy aún se puede marcar)
export function missRun(g, today) {
  if (g.days[today] > 0) return 0;
  let n = 0, k = addDays(today, -1);
  while (k >= g.created && !(g.days[k] > 0)) { n++; k = addDays(k, -1); }
  return n;
}

export function atRisk(g, today) {
  const r = rate(g, today, RULES.riskWeeks);
  if (r !== null && r < RULES.riskRate) return true;
  return g.per_week === 7 && missRun(g, today) >= RULES.riskMiss;
}

export const sessions = (g, today) => Object.keys(g.days).filter((k) => k <= today && g.days[k] > 0).length;

export function habitReady(g, today) {
  if (daysBetween(g.created, today) < RULES.habitAge) return false;
  const r = rate(g, today, RULES.habitWeeks);
  return r !== null && r >= RULES.habitRate && sessions(g, today) >= RULES.habitSessions && !atRisk(g, today);
}

// Evalúa todo: cambios de estado (hábito ↔ objetivo), huecos ganados y si se puede añadir otro.
// goals: [{id, created, per_week, habit_since, days}]; acc: {slots, slot_at}.
// Devuelve {habits: {id: habit_since|null} (solo los que cambian), acc (con el hueco nuevo, si lo hay), plan}.
export function evaluate(goals, acc, today) {
  const R = RULES;
  const habits = {};
  for (const g of goals) {
    if (g.habit_since && atRisk(g, today)) habits[g.id] = null;
    else if (!g.habit_since && habitReady(g, today)) habits[g.id] = today;
  }
  const isHabit = (g) => (g.id in habits ? habits[g.id] : g.habit_since);
  const objs = goals.filter((g) => !isHabit(g));
  const rates = Object.fromEntries(objs.map((g) => [g.id, rate(g, today, R.slotWeeks)]));
  const youngest = objs.length ? Math.min(...objs.map((g) => daysBetween(g.created, today))) : 0;

  let slots = Math.max(R.startSlots, Math.min(R.maxSlots, acc?.slots || R.startSlots));
  let slotAt = acc?.slot_at || null;
  const waitGap = slotAt ? Math.max(0, R.slotGap - daysBetween(slotAt, today)) : 0;
  const waitAge = Math.max(0, R.slotMinAge - youngest);
  const allGood = objs.every((g) => rates[g.id] !== null && rates[g.id] >= R.slotRate);
  let earned = false;
  if (slots < R.maxSlots && objs.length >= slots && allGood && !waitAge && !waitGap) {
    slots++; slotAt = today; earned = true;
  }

  const risk = objs.filter((g) => atRisk(g, today)).map((g) => g.id);
  const reason = goals.length >= R.cap ? 'cap' : risk.length ? 'risk' : objs.length >= slots ? 'slots' : null;
  return {
    habits,
    acc: { slots, slot_at: slotAt },
    earned,
    plan: {
      slots, maxSlots: R.maxSlots, cap: R.cap, used: objs.length, total: goals.length,
      canAdd: !reason, reason, risk, rates,
      // Qué falta para el siguiente hueco (solo si aún se pueden ganar más)
      next: slots < R.maxSlots ? { target: R.slotRate, weeks: R.slotWeeks, waitAge: earned ? 0 : waitAge, waitGap: earned ? R.slotGap : waitGap } : null,
    },
  };
}

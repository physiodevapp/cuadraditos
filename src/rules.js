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
  pauseMin: 7,       // un parón más corto no cuenta como parón (sus días cuentan como normales)
  askGap: 28,        // «¿Te sale solo?»: tras un «Todavía no» (o un parón), se vuelve a preguntar en 4 semanas
  earlyDays: 90,     // dejado pronto: terminado en los últimos 90 días sin llegar a los 66 en marcha (habitAge)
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

// Días parados: los de un parón ya retomado (g.pauses) o, en un objetivo terminado, desde que se terminó (g.ended).
// Un día parado no cuenta como fallo; si se marcó (p. ej., el mismo día de terminarlo), cuenta como hecho.
// pauseFrom: el día en que empezó ese parón, o null si no está parado.
export function pauseFrom(g, k) {
  if (g.days[k] > 0) return null;
  if (g.ended && k >= g.ended) return g.ended;
  return (g.pauses || []).find(([a, b]) => k >= a && k < b)?.[0] || null;
}

// Días en marcha desde que se creó, sin contar los parados
export function activeAge(g, today) {
  const off = [...(g.pauses || []), ...(g.ended ? [[g.ended, today]] : [])];
  if (!off.length) return daysBetween(g.created, today);
  let n = daysBetween(g.created, today) - off.reduce((t, [a, b]) => t + daysBetween(a, b), 0);
  for (const k in g.days) if (g.days[k] > 0 && off.some(([a, b]) => k >= a && k < b)) n++;
  return n;
}
// El parón ya retomado que contiene el día k (para saltarlo entero sin mirar día a día)
const pauseAt = (g, k) => (g.pauses || []).find(([a, b]) => k >= a && k < b);

// Una semana (que empieza el lunes w): días hechos y días esperados.
// Esperados = N por semana, o menos si el objetivo se creó a mitad de semana
// (contando solo los días que no son de descanso). La semana en que se retoma pide menos, como la primera; la
// semana en que se para sigue pidiendo N, para que terminar en lunes con un día hecho no sea una semana cumplida.
// part: la semana tiene días parados; si no llegó a cumplirse, no cuenta (ni a favor ni en contra).
export function week(g, w) {
  let done = 0, avail = 0, part = false;
  for (let i = 0; i < 7; i++) {
    const k = addDays(w, i);
    if (k < g.created) continue;
    const from = pauseFrom(g, k);
    if (from) { part = true; if (from < w) continue; }
    if (!restOn(g.rest, k)) avail++;
    if (g.days[k] > 0) done++;
  }
  const s = { done, exp: Math.min(g.per_week, avail) };
  return part ? { ...s, part } : s;
}

// Días que pide la semana de «day»: N, o menos si el objetivo empezó a mitad de semana
// (empezado en sábado con 3 por semana: esa semana pide 2; si además descansa el fin de semana, 0).
// Lo usan los recordatorios. pauses: igual con los días parados de esa semana, si se retomó a mitad.
export function weekTarget(perWeek, created, day, rest = 0, pauses = []) {
  const m = monday(day);
  let avail = 0;
  for (let i = 0; i < 7; i++) { const k = addDays(m, i); if (k >= created && !restOn(rest, k) && !pauses.some(([a, b]) => k >= a && k < b)) avail++; }
  return Math.min(perWeek, avail);
}

// Porcentaje cumplido en las últimas n semanas completas, más la actual si ya está cumplida
// (una semana a medias no cuenta como fallo). null si aún no hay al menos una semana de datos.
// Las semanas con días parados y sin cumplir se saltan: tras retomarlo se sigue con las de antes del parón.
export function rate(g, today, n) {
  const cur = monday(today);
  let ok = 0, exp = 0;
  const c = week(g, cur);
  if (c.exp && c.done >= c.exp) { ok += c.exp; exp += c.exp; }
  for (let i = 1, w = addDays(cur, -7); i <= n && addDays(w, 6) >= g.created; w = addDays(w, -7)) {
    const p = pauseAt(g, w);
    if (p && addDays(w, 6) < p[1] && monday(p[0]) < w) { w = addDays(monday(p[0]), 7); continue; } // semanas enteras paradas
    const s = week(g, w);
    if (s.part && (!s.exp || s.done < s.exp)) continue;
    ok += Math.min(s.done, s.exp); exp += s.exp; i++;
  }
  return exp >= g.per_week ? ok / exp : null;
}

// Días seguidos sin hacer hasta ayer (hoy aún se puede marcar), sin contar los parados
export function missRun(g, today) {
  if (g.days[today] > 0) return 0;
  let n = 0, k = addDays(today, -1);
  while (k >= g.created && !(g.days[k] > 0)) {
    const p = pauseAt(g, k);
    if (!p) n++;
    else if (p[0] < k) { k = p[0]; continue; }
    k = addDays(k, -1);
  }
  return n;
}

export function atRisk(g, today) {
  const r = rate(g, today, RULES.riskWeeks);
  if (r !== null && r < RULES.riskRate) return true;
  return g.per_week === 7 && missRun(g, today) >= RULES.riskMiss;
}

export const sessions = (g, today) => Object.keys(g.days).filter((k) => k <= today && g.days[k] > 0).length;

export function habitReady(g, today) {
  if (activeAge(g, today) < RULES.habitAge) return false;
  const r = rate(g, today, RULES.habitWeeks);
  return r !== null && r >= RULES.habitRate && sessions(g, today) >= RULES.habitSessions && !atRisk(g, today);
}

// «¿Te sale solo?»: un objetivo que cumple (habitReady) no pasa a hábito hasta que se responde que sí. nextAsk: cuándo se
// vuelve a preguntar tras un «Todavía no» o tras retomarlo de un parón (g.ask_on).
export const nextAsk = (today) => addDays(today, RULES.askGap);
// «Camino a hábito» y «Así iba» en la app: cómo va cada condición de habitReady y el porcentaje de 4 semanas.
// ready: cumple las cuatro; ask: además, toca preguntarlo
export const progress = (g, today) => ({
  age: activeAge(g, today), done: sessions(g, today), rate: rate(g, today, RULES.habitWeeks),
  r4: rate(g, today, RULES.slotWeeks), risk: atRisk(g, today),
  ...((ready) => ({ ready, ask: ready && !(g.ask_on > today) }))(!g.habit_since && habitReady(g, today)),
});

// Terminar: deja de contar desde hoy (si hoy está marcado, ese día cuenta como hecho). Si se había retomado hoy mismo
// y no se ha marcado nada, se vuelve a la fecha en que se terminó.
export function endGoal(g, today) {
  const pauses = [...(g.pauses || [])], last = pauses[pauses.length - 1];
  if (last && last[1] === today && !(g.days[today] > 0)) { pauses.pop(); return { ended: last[0], pauses }; }
  return { ended: today, pauses };
}
// Retomar: lo parado se guarda para no contarlo, salvo que sea menos de una semana
export function resumeGoal(g, today) {
  const long = daysBetween(g.ended, today) >= RULES.pauseMin;
  return { ended: null, pauses: long ? [...(g.pauses || []), [g.ended, today]] : [...(g.pauses || [])] };
}
// Terminado hace poco y dejado pronto: menos de 66 días en marcha y sin ser hábito. Terminado el mismo día en que se creó
// no cuenta (sería un error al crearlo). No mira los días marcados: /api/state lo calcula sin cargarlos.
export function leftEarly(g, today) {
  if (!g.ended || g.habit_since || daysBetween(g.ended, today) > RULES.earlyDays) return false;
  const age = activeAge({ ...g, days: {} }, g.ended);
  return age > 0 && age < RULES.habitAge;
}
// Un hábito terminado vuelve como hábito, salvo que al retomarlo ya estuviera en riesgo (entonces, como objetivo)
export const resumesAsHabit = (g, today) => !!g.habit_since && !atRisk({ ...g, ...resumeGoal(g, today) }, today);
// Por qué no se puede retomar (null = se puede): lo mismo que para crear uno. Un hábito no ocupa hueco: solo cuenta el
// tope. El mismo día de terminarlo («Deshacer») no importa si otro va flojo.
export function resumeBlock(g, plan, today) {
  if (plan.total >= plan.cap) return 'cap';
  if (resumesAsHabit(g, today)) return null;
  if (plan.risk.length && g.ended !== today) return 'risk';
  return plan.used >= plan.slots ? 'slots' : null;
}

// Evalúa todo: hábitos que vuelven a ser objetivo (el paso a hábito lo decide la persona), huecos ganados y si se puede añadir otro.
// goals: [{id, created, per_week, habit_since, days}]; acc: {slots, slot_at}.
// Devuelve {habits: {id: null} (solo los que dejan de serlo), acc (con el hueco nuevo, si lo hay), plan}.
export function evaluate(goals, acc, today) {
  const R = RULES;
  const habits = {};
  for (const g of goals) {
    if (g.habit_since && atRisk(g, today)) habits[g.id] = null;
  }
  const isHabit = (g) => (g.id in habits ? habits[g.id] : g.habit_since);
  const objs = goals.filter((g) => !isHabit(g));
  const rates = Object.fromEntries(objs.map((g) => [g.id, rate(g, today, R.slotWeeks)]));
  const youngest = objs.length ? Math.min(...objs.map((g) => activeAge(g, today))) : 0;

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

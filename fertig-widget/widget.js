// Every scheduled task writes its own entry into data.json as its last step. The widget reads that file and works out the state.
const M = Modifier, P = ColorProvider, { Normal, SemiBold, Bold } = FontWeight, HOUR = 3600000, MIN = 60000;
const ZONE = "Europe/Berlin", GRACE = 2 * HOUR; // no entry 2 hours after the start: late
const K = { ground: P("#2046B4", "#132D77"), ink: P("#FFFFFF", "#FFFFFF"), soft: P("#CED6EF", "#BDC5D9"), box: P("#173796", "#0B1F5B"), accent: P("#F6DA6F", "#F6DA6F"), onAccent: P("#132D77", "#132D77"), track: P("#4665C1", "#495D96"), mate: P("#FFBFDC", "#FFBFDC"), onMate: P("#132D77", "#132D77") };
const edge = ctx => (ctx.width < 150 || ctx.height < 130 ? 16 : 20);
const say = (text, size, weight, color, m = M, more) => Text(String(text), m, { fontSize: size, fontWeight: weight, color, letterSpacing: 0, maxLines: 1, overflow: TextOverflow.Ellipsis, ...(more?.maxLines > 1 && size < 20 ? { lineHeight: size * 1.3 } : {}), ...more });
const heroSize = (value, room, most = 34) => [48, 34, 28].find(s => s <= most && [...String(value)].reduce((w, c) => w + (/[a-z .,:]/.test(c) ? 0.52 : c > '\u2E7F' ? 1 : 0.6), 0) * s <= room * 0.92) ?? 20;
const text = v => (typeof v === "string" ? v.trim() : "");
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));

const clock = ms => formatOf("de-DE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: ZONE }).format(new Date(ms));
const minutesOf = hhmm => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
const lastDue = (due, now) => Math.floor(now / MIN) * MIN - ((minutesOf(clock(now)) - minutesOf(due) + 1440) % 1440) * MIN;
const ago = n => (n <= 0 ? "heute" : n === 1 ? "gestern" : "vor " + n + " T.");
// done: reported since the last start. open: started, no report yet. late: no report after GRACE.
const stateOf = (t, now) => {
  const start = t.due ? lastDue(t.due, now) : 0, days = t.done ? dayOf(now, ZONE) - dayOf(t.done, ZONE) : 0;
  if (t.done && t.done >= start) return { rank: 2, word: "Fertig", time: clock(t.done), days };
  return now - start < GRACE ? { rank: 1, word: "Offen", time: t.due, days } : { rank: 0, word: "Zu spät", time: t.due, days };
};

widget = {
  initialState: { at: 0, tasks: [], log: {}, first: 0 }, refreshMinutes: 60,
  async load(ctx) {
    const d = storage.get("data", null), s = ctx.state, at = d ? Date.parse(text(d.at)) : NaN;
    s.at = isNaN(at) ? 0 : at;
    s.tasks = (d && Array.isArray(d.tasks) ? d.tasks : []).filter(t => t && text(t.name)).slice(0, 20).map(t => ({
      name: text(t.name), due: /^([01]\d|2[0-3]):[0-5]\d$/.test(text(t.due)) ? text(t.due) : "", done: Date.parse(text(t.done)) || 0, note: text(t.note),
      link: text(t.link).startsWith("https://claude.ai/") ? text(t.link) : null })).filter(t => t.due || t.done);
    const today = dayOf(ctx.now, ZONE), log = {};
    for (const t of s.tasks) log[t.name] = [...new Set([...(s.log[t.name] ?? []), ...(t.done ? [dayOf(t.done, ZONE)] : [])])].filter(day => day > today - 7);
    s.log = log;
    if (!s.first && s.tasks.some(t => t.done)) s.first = Math.min(...s.tasks.filter(t => t.done).map(t => dayOf(t.done, ZONE)));
  },
  // A new picture at each start, at the end of each grace and at midnight.
  timeline(ctx) {
    const next = hhmm => lastDue(hhmm, ctx.now) + DAY, all = [next("00:00")];
    for (const t of ctx.state.tasks) if (t.due) { const n = next(t.due); all.push(n, n - DAY + GRACE, n + GRACE); }
    return [...new Set(all)].filter(at => at > ctx.now && at <= ctx.now + DAY).sort((a, b) => a - b).slice(0, 40).map(at => ({ at: at + 1000, state: {} }));
  },
  render(ctx) {
    const s = ctx.state, W = ctx.width, H = ctx.height, E = edge(ctx), fs = Math.min(ctx.fontScale, 1.3), wide = ctx.size === "wide", high = H >= 280, flat = H < 160;
    const tasks = s.tasks.map(t => ({ ...t, ...stateOf(t, ctx.now) })).sort((a, b) => a.rank - b.rank || b.done - a.done), n = tasks.length;
    const late = tasks.filter(t => t.rank === 0).length, done = tasks.filter(t => t.rank === 2).length;
    // Head
    const lw = W < 330 ? 0.42 : 0.36, headW = wide ? W * lw - E : W - 2 * E, old = s.at > 0 && ctx.now - s.at > 2 * DAY + HOUR;
    const long = done + " von " + n + " fertig", value = !n ? "Noch nichts" : late ? late + " zu spät" : heroSize(long, headW / fs) > 20 ? long : done + " fertig";
    const hz = heroSize(value, headW / fs), label = old ? "Stand " + ago(Math.floor((ctx.now - s.at) / DAY)) : "Aufgaben";
    const head = Column({ verticalArrangement: Arrangement.spacedBy(4) }, say(label, 15, Normal, K.soft), say(value, hz, Bold, K.ink, M, { maxLines: 2 }));
    const headH = (18 + 4 + hz * 1.2) * fs;
    // Rows
    const listW = wide ? W * (1 - lw) - E : W - 2 * E, cols = (flat && listW >= 210) || listW >= 480 ? 2 : 1, cw = (listW - (cols - 1) * 12) / cols, slim = cw < 200;
    const tagW = Math.round((slim ? 48 : 56) * fs), notes = !slim && (high || H >= 190) || slim && high;
    const tag = t => Box(M.width(tagW).heightIn({ min: slim ? 22 : 36 }).background(t.rank === 0 ? K.mate : t.rank === 2 && t.days === 0 ? K.accent : K.box, RoundedCornerShape(slim ? 8 : 10)), { contentAlignment: Alignment.Center },
      say(t.time, slim ? 13 : 15, Bold, t.rank === 0 ? K.onMate : t.rank === 2 && t.days === 0 ? K.onAccent : K.ink));
    const word = t => t.word + (t.rank === 2 && t.days > 0 ? " " + ago(t.days) : "");
    const more = t => (t.rank === 2 ? t.note : t.done ? "zuletzt " + ago(t.days) : "");
    const row = t => Box(M.fillMaxWidth().fillParentMaxHeight(1 / k).clickable(openUrl(t.link)), { contentAlignment: Alignment.CenterStart }, slim
      ? Column({ verticalArrangement: Arrangement.spacedBy(4) }, say(t.name, 13, SemiBold, K.ink),
        Row({ verticalAlignment: Alignment.CenterVertically, horizontalArrangement: Arrangement.spacedBy(6) }, tag(t), say(word(t), 13, Normal, K.soft, M.weight(1))),
        notes && more(t) ? say(more(t), 13, Normal, K.soft, M, { maxLines: 2 }) : null)
      : Row({ verticalAlignment: Alignment.CenterVertically, horizontalArrangement: Arrangement.spacedBy(12) }, tag(t),
        Column(M.weight(1), { verticalArrangement: Arrangement.spacedBy(4) }, say(t.name, 15, SemiBold, K.ink), say(word(t) + (notes && more(t) ? " · " + more(t) : ""), 15, Normal, K.soft, M, { maxLines: notes ? 2 : 1 }))));
    const pitch = (slim ? (notes ? 90 : 52) : notes ? 72 : 48) * fs, lines = Math.ceil(n / cols);
    // The day as a line: each start at its place, lit once it is done
    const laneH = high ? 20 + 6 + 18 * fs : 0, laneW = W - 2 * E, x = min => 7 + (laneW - 14) * min / 1440;
    const lane = high && n ? Column({ verticalArrangement: Arrangement.spacedBy(6) },
      Canvas(M.size(laneW, 20).semantics({ contentDescription: "Startzeiten im Tagesverlauf" }), d => {
        d.drawRoundRect({ color: K.track, topLeft: Offset(0, 7), size: Size(laneW, 6), cornerRadius: CornerRadius(3) });
        d.drawRoundRect({ color: K.ink, topLeft: Offset(x(minutesOf(clock(ctx.now))) - 1.5, 0), size: Size(3, 20), cornerRadius: CornerRadius(1.5) });
        tasks.filter(t => t.due).forEach(t => d.drawCircle({ color: t.rank === 0 ? K.mate : t.rank === 2 && t.days === 0 ? K.accent : K.soft, radius: 7, center: Offset(x(minutesOf(t.due)), 10) }));
      }), Row(M.fillMaxWidth(), { horizontalArrangement: Arrangement.SpaceBetween }, say("0 Uhr", 13, Normal, K.soft), say("24 Uhr", 13, Normal, K.soft))) : null;
    const room = H - 2 * E - (wide ? 0 : headH + 12) - (lane ? laneH + 16 : 0), k = Math.max(1, Math.min(lines, Math.floor(room / pitch + 0.1)));
    // Seven days, from the first report on
    const spare = room - k * pitch - 16, today = dayOf(ctx.now, ZONE), from = Math.max(s.first, today - 6), shown = tasks.slice(0, Math.max(1, Math.floor((spare - 24 * fs) / (56 * fs)))), week = high && n > 0 && spare > 100 * fs;
    const days = week ? Column(M.weight(1).fillMaxWidth(), { verticalArrangement: Arrangement.spacedBy(8) },
      shown.map(t => Column(M.weight(1).fillMaxWidth(), { verticalArrangement: Arrangement.spacedBy(4) }, say(t.name, 13, Normal, K.soft),
        Row(M.weight(1).fillMaxWidth().semantics({ contentDescription: t.name + ": an " + (s.log[t.name] ?? []).length + " der letzten 7 Tage fertig" }), { horizontalArrangement: Arrangement.spacedBy(4) },
          Array.from({ length: 7 }, (_, i) => Box(M.weight(1).fillMaxHeight().background((s.log[t.name] ?? []).includes(from + i) ? K.accent : from + i < today ? K.box : K.track, RoundedCornerShape(6))))))),
      Row(M.fillMaxWidth(), { horizontalArrangement: Arrangement.spacedBy(4) }, Array.from({ length: 7 }, (_, i) => say(sayDay(from + i, "de-DE", { weekday: "short" }).slice(0, W < 200 ? 1 : 2), 13, from + i === today ? Bold : Normal, from + i === today ? K.ink : K.soft, M.weight(1), { textAlign: TextAlign.Center })))) : null;
    const list = m => n ? LazyVerticalGrid(m, { columns: GridCells.Fixed(cols), horizontalArrangement: Arrangement.spacedBy(12) }, items(tasks, { key: t => t.name }, row))
      : Column(m.background(K.box, RoundedCornerShape(16)).padding(12), { verticalArrangement: Arrangement.Center }, say(flat || W < 170 ? "Nächster Lauf füllt es" : "Der nächste Lauf trägt sich hier ein", slim ? 13 : 15, Normal, K.soft, M, { maxLines: 3 }));
    return Surface({ color: K.ground, contentColor: K.ink }, wide
      ? Row(M.fillMaxSize().padding(E), Column(M.width(W * lw - E).padding({ end: 12 }), head), list(M.weight(1).fillMaxHeight()))
      : Column(M.fillMaxSize().padding(E), head, Spacer(M.height(lane ? 16 : 12)), lane, lane ? Spacer(M.height(12)) : null, list(week ? M.fillMaxWidth().height(k * pitch) : M.weight(1).fillMaxWidth()), week ? Spacer(M.height(16)) : null, days));
  },
};

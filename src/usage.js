// Suivi de consommation : pourcentage de la fenêtre de 5 heures du plan Claude.
// Source réelle : les événements « rate_limit_event » que Claude Code émet après chaque appel
// (utilisation de la fenêtre de 5 h et de la semaine, au pour cent près).
// Pour estimer finement chaque message (sous le pour cent), on calibre un rapport « % par dollar d'équivalent API »
// en comparant la montée réelle du pourcentage au coût cumulé des appels de Lumen.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const FILE = path.join((process.env.LUMEN_DATA || path.join(__dirname, '..')), 'usage.json');
const bus = new EventEmitter();

let saved = {};
try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}

const st = {
  five: null,            // { pct, resetsAt }
  week: null,            // { pct, resetsAt }
  updatedAt: 0,
  ratio: saved.ratio && saved.ratio <= 33 ? saved.ratio : null, // (ancien rapport invraisemblable > 33 : oublié) % de la fenêtre de 5 h par dollar d'équivalent API (appris)
  conv: { basePct: null, baseReset: null, cost: 0, bySource: { moteur: 0, arbitre: 0, dessin: 0 }, turns: 0, startedAt: Date.now() },
  last: null,            // { cost, source } dernier message complet du moteur
  turnCost: 0,           // coût cumulé depuis le début du message en cours (moteur + arbitre + dessins)
  cal: null,             // { pct, cost, reset } point d'ancrage de calibrage
};

// totals : dernier coût cumulé connu de chaque session. Claude Code, en reprenant une session (--resume),
// repart du coût cumulé de cette session : sans ce point de départ, le 1er message compterait toute l'ancienne conversation.
saved.totals ||= {};
const save = () => fs.writeFile(FILE, JSON.stringify({ ratio: st.ratio, plan: saved.plan, totals: saved.totals, factor: saved.factor }, null, 2), () => {});

function onRateLimit(info) {
  const w = info.unifiedWindows || {};
  const f = w.five_hour || (info.rateLimitType === 'five_hour' ? info : null);
  if (f && typeof f.utilization === 'number') {
    const pct = f.utilization * 100;
    const reset = f.resetsAt || null;
    // nouvelle fenêtre de 5 h : on repart de zéro pour la base de la conversation et le calibrage
    if (st.five && reset && st.five.resetsAt && reset !== st.five.resetsAt) { st.conv.basePct = 0; st.conv.baseReset = reset; st.cal = null; }
    st.five = { pct, resetsAt: reset };
    if (st.conv.basePct == null) { st.conv.basePct = pct; st.conv.baseReset = reset; }
    calibrate(pct, reset);
  }
  if (w.seven_day && typeof w.seven_day.utilization === 'number') st.week = { pct: w.seven_day.utilization * 100, resetsAt: w.seven_day.resetsAt || null };
  st.updatedAt = Date.now();
}

// Calibrage : quand le pourcentage réel a monté d'au moins 2 points, on en déduit le rapport %/$.
let costSinceAnchor = 0;
const RATIO_MAX = 33;
function calibrate(pct, reset) {
  if (!st.cal || st.cal.reset !== reset || pct < st.cal.pct) { st.cal = { pct, reset }; costSinceAnchor = 0; return; }
  const dp = pct - st.cal.pct;
  if (dp >= 2 && costSinceAnchor > 0) {
    const r = dp / costSinceAnchor;
    // la fenêtre monte aussi quand tu utilises Claude ailleurs (terminal, site) : ces montées gonflent le rapport.
    // On rejette les rapports invraisemblables (> 33 %/$, soit une fenêtre de moins de 3 $).
    if (r <= RATIO_MAX) st.ratio = st.ratio ? st.ratio * 0.6 + r * 0.4 : r;
    st.cal = { pct, reset }; costSinceAnchor = 0;
    save();
  }
}

// ---------------- détail : d'où vient chaque centime ----------------
// Poids relatifs des tarifs Anthropic (prix d'un jeton d'entrée = 1) : relecture du cache 0,1 ; écriture du cache 1,25 (5 min) ou 2 (1 h) ; sortie 5.
// Le prix absolu de chaque modèle est appris des coûts exacts que Claude Code renvoie (modelUsage.costUSD).
const W = { input: 1, read: 0.1, w5: 1.25, w1h: 2, out: 5 };
saved.factor ||= {}; // $ par unité, par modèle
const newLedger = () => ({ items: {}, calls: 0 });
let ledger = { turn: newLedger(), conv: newLedger(), last: null };
const free = { gemini: 0, recherche: 0, reflexe: 0 };
function add(key, tokens, units, model) {
  for (const L of [ledger.turn, ledger.conv]) {
    const it = (L.items[key] ||= { tokens: 0, units: {} });
    it.tokens += tokens; it.units[model] = (it.units[model] || 0) + units;
  }
}
const label = (source, cat) => (source === 'moteur' ? cat : { dessin: 'Dessin', arbitre: 'Arbitre', sonde: 'Sonde' }[source] + ' · ' + cat);
// unités et jetons d'un bloc d'usage (format API ou modelUsage)
function split(u) {
  const read = u.cache_read_input_tokens ?? u.cacheReadInputTokens ?? 0;
  const write = u.cache_creation_input_tokens ?? u.cacheCreationInputTokens ?? 0;
  const w5 = u.cache_creation?.ephemeral_5m_input_tokens ?? u.cacheCreationEphemeral5mInputTokens ?? 0;
  const w1h = Math.max(0, write - w5);
  return { input: u.input_tokens ?? u.inputTokens ?? 0, read, write, w5, w1h, out: u.output_tokens ?? u.outputTokens ?? 0 };
}
const writeUnits = (s, n) => (s.write ? n * (s.w5 * W.w5 + s.w1h * W.w1h) / s.write : 0);

// Un appel au modèle de la conversation principale : on sépare le contenu NOUVEAU écrit dans le cache
// de la RÉÉCRITURE de ce qui était déjà en cache (le préfixe relu a rétréci) — et on en donne la cause.
function recordCall(usage, model, tracker, sub) {
  const s = split(usage), now = Date.now();
  const src = sub ? 'sous-agent' : 'moteur';
  const tag = (cat) => (sub ? 'Sous-agent · ' + cat : cat);
  add(tag('Relecture du cache'), s.read, s.read * W.read, model);
  add(tag('Réponse et réflexion'), s.out, s.out * W.out, model);
  let rewrite = 0, why = '';
  if (!sub) {
    if (!tracker.calls) { rewrite = s.write; why = 'démarrage (nouvelle conversation ou reprise après relance)'; }
    else {
      rewrite = Math.max(0, Math.min(s.write, (tracker.lastCtx || 0) - s.read));
      why = tracker.compacted ? 'résumé automatique de la conversation'
        : model !== tracker.lastModel ? 'changement de modèle'
        : now - (tracker.lastAt || now) > 60 * 60 * 1000 ? 'cache expiré (pause de plus d’une heure)'
        : 'début du contexte modifié (outils ou consignes changés)';
    }
    tracker.compacted = false; tracker.calls = (tracker.calls || 0) + 1;
    tracker.lastModel = model; tracker.lastAt = now; tracker.lastCtx = s.input + s.read + s.write;
  }
  if (rewrite > 200) add('Réécriture : ' + why, rewrite, writeUnits(s, rewrite), model); else rewrite = 0;
  const fresh = s.write - rewrite;
  add(tag('Nouveau contenu (messages, résultats d’outils)'), fresh + s.input, writeUnits(s, fresh) + s.input * W.input, model);
  tracker.recorded = (tracker.recorded || 0) + s.read * W.read + s.out * W.out + writeUnits(s, s.write) + s.input * W.input;
  ledger.turn.calls++; ledger.conv.calls++;
  void src;
}

// À la fin d'un processus/tour : coûts exacts par modèle → prix appris ; ce qui n'a pas été vu appel par appel
// (sous-agents, appels internes de Claude Code, dessinateur) est ajouté d'après le total exact.
function onResult(ev, source, tracker) {
  const mu = ev.modelUsage || {};
  tracker.mu ||= {};
  let seen = 0;
  for (const [model, u] of Object.entries(mu)) {
    const prev = tracker.mu[model] || {};
    const d = {}; for (const k of ['inputTokens', 'outputTokens', 'cacheReadInputTokens', 'cacheCreationInputTokens', 'cacheCreationEphemeral5mInputTokens']) d[k] = (u[k] || 0) - (prev[k] || 0);
    const dc = (u.costUSD || 0) - (prev.costUSD || 0);
    tracker.mu[model] = { ...u };
    const s = split(d);
    const units = s.input * W.input + s.read * W.read + writeUnits(s, s.write) + s.out * W.out;
    if (units > 0 && dc > 0) saved.factor[model] = dc / units;
    if (source === 'moteur') { seen += units; continue; }
    // dessinateur, arbitre : leur propre poste
    add(label(source, 'relecture'), s.read, s.read * W.read, model);
    add(label(source, 'écriture'), s.write + s.input, writeUnits(s, s.write) + s.input, model);
    add(label(source, 'réponse'), s.out, s.out * W.out, model);
  }
  if (source === 'moteur') {
    const rest = seen - (tracker.recorded || 0);
    const main = Object.keys(mu)[0] || 'inconnu';
    if (rest > Math.max(50, seen * 0.02)) add('Sous-agents et appels internes de Claude Code', 0, rest, main);
    tracker.recorded = 0;
    ledger.last = ledger.turn; ledger.turn = newLedger();
  }
}

// lignes affichables : clé, jetons, % de la fenêtre de 5 h (si calibré), part du coût
function rows(L) {
  if (!L) return [];
  const list = Object.entries(L.items).map(([key, it]) => {
    const usd = Object.entries(it.units).reduce((a, [m, u]) => a + u * (saved.factor[m] || 0), 0);
    const units = Object.values(it.units).reduce((a, b) => a + b, 0);
    return { key, tokens: it.tokens, usd, units };
  });
  const byUsd = list.every((r) => r.usd > 0 || r.units === 0);
  const tot = list.reduce((a, r) => a + (byUsd ? r.usd : r.units), 0) || 1;
  return list.map((r) => ({ key: r.key, tokens: r.tokens, pct: st.ratio && r.usd ? r.usd * st.ratio : null, share: (byUsd ? r.usd : r.units) / tot * 100 }))
    .filter((r) => r.share >= 0.05).sort((a, b) => b.share - a.share);
}

// Appelé pour chaque ligne JSON d'un processus Claude. tracker = état propre au processus.
function observe(ev, source, tracker) {
  if (!ev || typeof ev !== 'object') return;
  if (ev.type === 'rate_limit_event' && ev.rate_limit_info) { onRateLimit(ev.rate_limit_info); emit(); return; }
  if (source === 'moteur') {
    if (ev.type === 'system' && ev.subtype === 'compact_boundary') tracker.compacted = true;
    if (ev.type === 'stream_event' && ev.event?.type === 'message_start') tracker.model = ev.event.message?.model || tracker.model;
    if (ev.type === 'stream_event' && ev.event?.type === 'message_delta' && ev.event.usage) recordCall(ev.event.usage, tracker.model || 'inconnu', tracker, !!ev.parent_tool_use_id);
  }
  if (ev.type === 'result' && source && source !== 'sonde') { try { onResult(ev, source, tracker); } catch {} }
  if (ev.type === 'result' && typeof ev.total_cost_usd === 'number' && source) {
    // total_cost_usd est cumulatif sur la vie du processus : on prend la différence
    if (tracker.cost == null && ev.session_id && saved.totals[ev.session_id] <= ev.total_cost_usd) tracker.cost = saved.totals[ev.session_id];
    const prev = tracker.cost || 0;
    const d = ev.total_cost_usd >= prev ? ev.total_cost_usd - prev : ev.total_cost_usd;
    tracker.cost = ev.total_cost_usd;
    if (ev.session_id && source === 'moteur') {
      saved.totals[ev.session_id] = ev.total_cost_usd;
      const ids = Object.keys(saved.totals); if (ids.length > 30) delete saved.totals[ids[0]];
      save();
    }
    if (source === 'sonde') return;
    st.conv.cost += d; costSinceAnchor += d; st.turnCost += d;
    st.conv.bySource[source] = (st.conv.bySource[source] || 0) + d;
    if (source === 'moteur') { st.last = { cost: st.turnCost, real: st.turnPct0 != null && st.five ? Math.max(0, st.five.pct - st.turnPct0) : null }; st.turnCost = 0; st.conv.turns++; }
    emit();
  }
}

const est = (usd) => (st.ratio ? usd * st.ratio : null);
// l'estimation ne peut jamais dépasser la montée réelle de la fenêtre (mesurée par Anthropic) sur la même période
const capped = (e, real) => (e == null ? real ?? null : real == null ? e : Math.min(e, real));
function turnStart() { st.turnPct0 = st.five?.pct ?? null; }
// Part de la fenêtre prise par LA demande en cours, pendant qu'elle tourne : coût de Lumen seul (appels comptés un par un),
// plafonné par la montée réelle. La montée réelle seule compterait aussi Claude utilisé ailleurs en même temps (terminal…).
function turnPct() {
  const real = st.turnPct0 != null && st.five ? Math.max(0, st.five.pct - st.turnPct0) : null;
  let usd = 0, known = true;
  for (const it of Object.values(ledger.turn.items)) for (const [m, u] of Object.entries(it.units)) { const f = saved.factor[m]; if (f) usd += u * f; else known = false; }
  const e = known ? est(usd) : null;
  return e == null ? real : Math.min(e, real ?? e);
}
function snapshot() {
  const five = st.five;
  const conv = five && st.conv.basePct != null ? Math.max(0, five.pct - st.conv.basePct) : null;
  return {
    plan: saved.plan || null,
    five, week: st.week, updatedAt: st.updatedAt, calibrated: !!st.ratio,
    conv: {
      measured: conv,                                  // montée réelle de la fenêtre depuis le début (au pour cent près, inclut tout usage du compte)
      estimated: capped(est(st.conv.cost), conv),      // estimation fine pour Lumen seul, plafonnée par la montée réelle
      turns: st.conv.turns,
      startedAt: st.conv.startedAt,
      bySource: Object.fromEntries(Object.entries(st.conv.bySource).map(([k, v]) => [k, est(v)])),
    },
    last: st.last ? { estimated: capped(est(st.last.cost), st.last.real), usd: st.last.cost } : null,
    detail: { last: rows(ledger.last), conv: rows(ledger.conv), calls: ledger.conv.calls, free: { ...free } },
  };
}

let timer = null;
function emit() { clearTimeout(timer); timer = setTimeout(() => bus.emit('change', snapshot()), 150); }

function resetConversation() {
  st.conv = { basePct: st.five ? st.five.pct : null, baseReset: st.five ? st.five.resetsAt : null, cost: 0, bySource: { moteur: 0, arbitre: 0, dessin: 0 }, turns: 0, startedAt: Date.now() };
  st.last = null; st.turnCost = 0;
  ledger = { turn: newLedger(), conv: newLedger(), last: null };
  for (const k in free) free[k] = 0;
  emit();
}
// ce que Lumen a fait sans Claude (gratuit) : réponses Gemini, recherches web, réflexes
function countFree(kind) { free[kind] = (free[kind] || 0) + 1; emit(); }

function setPlan(p) { if (p && p !== saved.plan) { saved.plan = p; } }

module.exports = { turnStart, turnPct, observe, snapshot, resetConversation, setPlan, countFree, on: (fn) => bus.on('change', fn) };

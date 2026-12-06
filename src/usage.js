// Suivi de consommation : pourcentage de la fenêtre de 5 heures du plan Claude.
// Source réelle : les événements « rate_limit_event » que Claude Code émet après chaque appel
// (utilisation de la fenêtre de 5 h et de la semaine, au pour cent près).
// Pour estimer finement chaque message (sous le pour cent), on calibre un rapport « % par dollar d'équivalent API »
// en comparant la montée réelle du pourcentage au coût cumulé des appels de Jarvis.
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');

const FILE = path.join(__dirname, '..', 'usage.json');
const bus = new EventEmitter();

let saved = {};
try { saved = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}

const st = {
  five: null,            // { pct, resetsAt }
  week: null,            // { pct, resetsAt }
  updatedAt: 0,
  ratio: saved.ratio || null, // % de la fenêtre de 5 h par dollar d'équivalent API (appris)
  conv: { basePct: null, baseReset: null, cost: 0, bySource: { moteur: 0, arbitre: 0, dessin: 0 }, turns: 0, startedAt: Date.now() },
  last: null,            // { cost, source } dernier message complet du moteur
  turnCost: 0,           // coût cumulé depuis le début du message en cours (moteur + arbitre + dessins)
  cal: null,             // { pct, cost, reset } point d'ancrage de calibrage
};

// totals : dernier coût cumulé connu de chaque session. Claude Code, en reprenant une session (--resume),
// repart du coût cumulé de cette session : sans ce point de départ, le 1er message compterait toute l'ancienne conversation.
saved.totals ||= {};
const save = () => fs.writeFile(FILE, JSON.stringify({ ratio: st.ratio, plan: saved.plan, totals: saved.totals }, null, 2), () => {});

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
function calibrate(pct, reset) {
  if (!st.cal || st.cal.reset !== reset || pct < st.cal.pct) { st.cal = { pct, reset }; costSinceAnchor = 0; return; }
  const dp = pct - st.cal.pct;
  if (dp >= 2 && costSinceAnchor > 0) {
    const r = dp / costSinceAnchor;
    st.ratio = st.ratio ? st.ratio * 0.6 + r * 0.4 : r; // lissage
    st.cal = { pct, reset }; costSinceAnchor = 0;
    save();
  }
}

// Appelé pour chaque ligne JSON d'un processus Claude. tracker = état propre au processus.
function observe(ev, source, tracker) {
  if (!ev || typeof ev !== 'object') return;
  if (ev.type === 'rate_limit_event' && ev.rate_limit_info) { onRateLimit(ev.rate_limit_info); emit(); return; }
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
    if (source === 'moteur') { st.last = { cost: st.turnCost }; st.turnCost = 0; st.conv.turns++; }
    emit();
  }
}

const est = (usd) => (st.ratio ? usd * st.ratio : null);
function snapshot() {
  const five = st.five;
  const conv = five && st.conv.basePct != null ? Math.max(0, five.pct - st.conv.basePct) : null;
  return {
    plan: saved.plan || null,
    five, week: st.week, updatedAt: st.updatedAt, calibrated: !!st.ratio,
    conv: {
      measured: conv,                                  // montée réelle de la fenêtre depuis le début (au pour cent près, inclut tout usage du compte)
      estimated: est(st.conv.cost),                    // estimation fine pour Jarvis seul
      turns: st.conv.turns,
      startedAt: st.conv.startedAt,
      bySource: Object.fromEntries(Object.entries(st.conv.bySource).map(([k, v]) => [k, est(v)])),
    },
    last: st.last ? { estimated: est(st.last.cost) } : null,
  };
}

let timer = null;
function emit() { clearTimeout(timer); timer = setTimeout(() => bus.emit('change', snapshot()), 150); }

function resetConversation() {
  st.conv = { basePct: st.five ? st.five.pct : null, baseReset: st.five ? st.five.resetsAt : null, cost: 0, bySource: { moteur: 0, arbitre: 0, dessin: 0 }, turns: 0, startedAt: Date.now() };
  st.last = null; st.turnCost = 0;
  emit();
}

function setPlan(p) { if (p && p !== saved.plan) { saved.plan = p; } }

module.exports = { observe, snapshot, resetConversation, setPlan, on: (fn) => bus.on('change', fn) };

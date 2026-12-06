// Recherche web GRATUITE, sans Claude : DuckDuckGo (page HTML, sans clé) → lecture des 3 premières pages → Gemini en fait une réponse orale.
// Météo : Open-Meteo (gratuit, sans clé), plus fiable que des pages météo remplies de JavaScript.
const gemini = require('./gemini');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const get = async (url, ms = 7000, opts = {}) => {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { signal: ctl.signal, redirect: 'follow', headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9', ...opts.headers } }); }
  finally { clearTimeout(t); }
};
const decode = (s) => String(s).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

async function search(q, n = 6) {
  const r = await get('https://html.duckduckgo.com/html/?kl=fr-fr&q=' + encodeURIComponent(q));
  const html = await r.text();
  const out = [];
  const re = /class="result__a" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html)) && out.length < n) {
    let url = m[1].replace(/&amp;/g, '&');
    const u = /[?&]uddg=([^&]+)/.exec(url); if (u) url = decodeURIComponent(u[1]);
    if (url.startsWith('//')) url = 'https:' + url;
    if (/duckduckgo\.com\/y\.js|\/aclick/.test(url)) continue; // publicités
    out.push({ url, title: decode(m[2]), snippet: decode(m[3]) });
  }
  return out;
}

// texte lisible d'une page (sans scripts, styles, menus)
async function pageText(url, max = 6000) {
  try {
    const r = await get(url, 6000);
    if (!/text\/html|text\/plain/.test(r.headers.get('content-type') || '')) return '';
    let h = await r.text();
    h = h.replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, ' ');
    const main = /<(main|article)[\s\S]*?<\/\1>/i.exec(h);
    return decode(main ? main[0] : h).slice(0, max);
  } catch { return ''; }
}

// ---------------- météo ----------------
const WMO = { 0: 'ciel dégagé', 1: 'plutôt dégagé', 2: 'partiellement nuageux', 3: 'couvert', 45: 'brouillard', 48: 'brouillard givrant', 51: 'bruine légère', 53: 'bruine', 55: 'forte bruine',
  61: 'pluie faible', 63: 'pluie', 65: 'forte pluie', 66: 'pluie verglaçante', 67: 'forte pluie verglaçante', 71: 'neige faible', 73: 'neige', 75: 'forte neige', 77: 'grains de neige',
  80: 'averses', 81: 'averses', 82: 'fortes averses', 85: 'averses de neige', 86: 'fortes averses de neige', 95: 'orage', 96: 'orage avec grêle', 99: 'violent orage avec grêle' };
async function weatherData(place) {
  const g = await (await get(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=fr&name=${encodeURIComponent(place)}`)).json();
  const p = g.results?.[0]; if (!p) return null;
  const w = await (await get(`https://api.open-meteo.com/v1/forecast?latitude=${p.latitude}&longitude=${p.longitude}&timezone=auto&forecast_days=7`
    + '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&hourly=temperature_2m,weather_code,wind_speed_10m,precipitation_probability')).json();
  const c = w.current, d = w.daily;
  const days = d.time.map((t, i) => `${t} : ${WMO[d.weather_code[i]] || '?'}, ${Math.round(d.temperature_2m_min[i])} à ${Math.round(d.temperature_2m_max[i])} °C, pluie ${d.precipitation_probability_max[i] ?? '?'} %, vent max ${Math.round(d.wind_speed_10m_max?.[i] ?? 0)} km/h`).join('\n');
  // aujourd'hui et demain, par moments de la journée (heure locale du lieu)
  const h = w.hourly, MOM = { 6: 'tôt le matin', 9: 'matin', 12: 'midi', 15: 'après-midi', 18: 'fin d’après-midi', 21: 'soir' };
  const hours = (h?.time || []).map((t, i) => ({ t, i })).filter(({ t }) => t.slice(0, 10) <= d.time[1] && MOM[+t.slice(11, 13)])
    .map(({ t, i }) => `${t.slice(0, 10)} ${MOM[+t.slice(11, 13)]} (${t.slice(11, 16)}) : ${WMO[h.weather_code[i]] || '?'}, ${Math.round(h.temperature_2m[i])} °C, vent ${Math.round(h.wind_speed_10m[i])} km/h, pluie ${h.precipitation_probability[i] ?? '?'} %`).join('\n');
  return `Météo ${p.name} (${p.country}), source Open-Meteo, maintenant (${c.time}, heure locale) : ${WMO[c.weather_code] || '?'}, ${Math.round(c.temperature_2m)} °C (ressenti ${Math.round(c.apparent_temperature)} °C), vent ${Math.round(c.wind_speed_10m)} km/h.\nHeure par heure :\n${hours}\nPrévisions par jour :\n${days}`;
}

const SYSTEM = `Tu es Lumen, assistant vocal français. On te donne une question et des données récentes (extraits de recherche web, ou relevés météo). Réponds À VOIX HAUTE :
- 1 à 3 phrases courtes, français parlé, sans markdown, listes, URL ni code. Nombres écrits simplement.
- Uniquement d'après ces données ; réponds directement avec les chiffres utiles au moment demandé (matin, soir, demain…). Si l'info n'y est vraiment pas, dis-le en une phrase.
- Ne parle jamais « des extraits » ni « des données » : réponds comme quelqu'un qui sait.
- Tu peux citer la source par son nom de site (« d'après Le Monde »), jamais d'URL.`;

// → { reply, sources: [url], label }
async function answer(question, { place } = {}) {
  const today = new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  let context = '', sources = [];
  const meteo = /(m[ée]t[ée]o|quel temps|\bvents?\b|venteux|rafales?|orages?|ensoleill|soleil (aujourd|demain|ce)|temps qu.il fait|temps fait|temp[ée]rature|pleuvoir|pleut|pluie|neige|neiger|fait.il (froid|chaud))/i.test(question);
  if (meteo) {
    // lieu : « à Lyon », « sur Marseille »… (pas de \b : il ne reconnaît pas « à » en JavaScript)
    const where = place || (/(?:^|\s)(?:à|a|au|en|sur|pour|vers)\s+([A-ZÀ-Ý][A-Za-zÀ-ÿ'-]+(?:[ -][A-ZÀ-Ý][A-Za-zÀ-ÿ'-]+)*)/.exec(question) || [])[1]
      // sinon : un nom propre ailleurs que dans le premier mot (« meteo Nice demain »)
      || (/\s([A-ZÀ-Ý][A-Za-zÀ-ÿ'-]{2,}(?:[ -][A-ZÀ-Ý][A-Za-zÀ-ÿ'-]+)*)/.exec(question) || [])[1] || 'Paris';
    try { const w = await weatherData(where.trim()); if (w) { context = w; sources = ['open-meteo.com']; } } catch {}
  }
  if (!context) {
    const results = await search(question);
    if (!results.length) throw new Error('aucun résultat de recherche');
    const pages = await Promise.all(results.slice(0, 3).map((r) => pageText(r.url)));
    context = results.map((r, i) => `[${i + 1}] ${r.title} — ${new URL(r.url).hostname}\nRésumé : ${r.snippet}${pages[i] ? '\nPage : ' + pages[i] : ''}`).join('\n\n');
    sources = results.slice(0, 3).map((r) => r.url);
  }
  const r = await gemini.generate({
    system: SYSTEM, timeout: 15000, thinking: 'low', maxTokens: 400,
    contents: [{ role: 'user', parts: [{ text: `Nous sommes le ${today}.\n\nQUESTION : ${question}\n\nEXTRAITS :\n${context.slice(0, 30000)}` }] }],
  });
  if (!r.text) throw new Error('réponse vide');
  return { reply: r.text, sources, label: (meteo && sources[0] === 'open-meteo.com' ? 'Météo' : 'Recherche web') + ' (gratuite) : ' + question.slice(0, 50) };
}

module.exports = { answer, search, pageText };

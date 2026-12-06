// Réflexes rapides de Lumen : agir en une fraction de seconde, sans capture d'écran ni clics.
//   musique(requête)  → trouve la vidéo sur YouTube et la lance directement dans le navigateur
//   ouvrir(cible)     → ouvre un site (URL), un protocole (spotify:, ms-settings:…) ou une application installée
//   media(touche)     → touches multimédia (pause/lecture, suivant, précédent, volume, muet)
const { shell } = require('electron');
const { execFile } = require('child_process');
const input = require('./desktop/input');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

// Premier résultat vidéo d'une recherche YouTube (page de résultats, sans clé d'API).
async function youtubeFirst(query) {
  const url = 'https://www.youtube.com/results?hl=fr&search_query=' + encodeURIComponent(query);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 6000);
  try {
    // cookies de consentement : sinon l'Europe reçoit la page « Avant d'accéder à YouTube »
    const r = await fetch(url, { signal: ctl.signal, headers: { 'User-Agent': UA, 'Accept-Language': 'fr-FR,fr;q=0.9', Cookie: 'CONSENT=YES+cb; SOCS=CAI' } });
    const html = await r.text();
    // les résultats sont dans ytInitialData ; on prend la première « videoRenderer » (pas les pubs ni les playlists)
    const m = html.match(/"videoRenderer":\{"videoId":"([\w-]{11})"[\s\S]{0,2000}?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
    if (m) return { id: m[1], title: JSON.parse('"' + m[2] + '"') };
    const id = html.match(/"videoId":"([\w-]{11})"/);
    return id ? { id: id[1], title: '' } : null;
  } finally { clearTimeout(t); }
}

async function musique({ query }) {
  const q = String(query || '').trim();
  if (!q) throw new Error('requête vide');
  let v = null;
  try { v = await youtubeFirst(q); } catch {}
  if (v) {
    await shell.openExternal(`https://www.youtube.com/watch?v=${v.id}&autoplay=1`);
    return { ok: true, message: `Lancé : ${v.title || q} (YouTube, dans le navigateur). Confirme en quelques mots seulement.`, label: '♪ ' + (v.title || q) };
  }
  await shell.openExternal('https://www.youtube.com/results?search_query=' + encodeURIComponent(q));
  return { ok: true, message: `Vidéo introuvable directement : la page de recherche YouTube « ${q} » est ouverte. Si besoin, clique sur le premier résultat avec les outils du bureau.`, label: 'Recherche ' + q };
}

// Applications installées (menu Démarrer), mises en cache
let appsCache = null;
function startApps() {
  if (appsCache) return Promise.resolve(appsCache);
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ForEach-Object { $_.Name + "`t" + $_.AppID }'],
      { windowsHide: true, timeout: 8000, maxBuffer: 4e6 }, (err, out) => {
        const list = String(out || '').split(/\r?\n/).map((l) => l.split('\t')).filter((p) => p.length === 2 && p[0]).map(([name, id]) => ({ name, id }));
        if (list.length) appsCache = list;
        resolve(list);
      });
  });
}
const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

async function ouvrir({ cible }) {
  let c = String(cible || '').trim();
  if (!c) throw new Error('cible vide');
  const ALIAS = { parametres: 'ms-settings:', reglages: 'ms-settings:', settings: 'ms-settings:', son: 'ms-settings:sound', wifi: 'ms-settings:network-wifi', bluetooth: 'ms-settings:bluetooth', ecran: 'ms-settings:display' };
  // sites courants : « ouvre YouTube » → l'adresse du site (et pas une appli introuvable)
  const SITES = { youtube: 'https://www.youtube.com', gmail: 'https://mail.google.com', mail: 'https://mail.google.com', mails: 'https://mail.google.com', google: 'https://www.google.com',
    facebook: 'https://www.facebook.com', instagram: 'https://www.instagram.com', whatsapp: 'https://web.whatsapp.com', 'whatsapp web': 'https://web.whatsapp.com',
    telegram: 'https://web.telegram.org', 'telegram web': 'https://web.telegram.org', netflix: 'https://www.netflix.com', twitch: 'https://www.twitch.tv',
    chatgpt: 'https://chatgpt.com', claude: 'https://claude.ai', github: 'https://github.com', linkedin: 'https://www.linkedin.com', tiktok: 'https://www.tiktok.com',
    twitter: 'https://x.com', amazon: 'https://www.amazon.fr', drive: 'https://drive.google.com', 'google drive': 'https://drive.google.com', maps: 'https://maps.google.com', 'google maps': 'https://maps.google.com' };
  if (ALIAS[fold(c)]) c = ALIAS[fold(c)];
  else if (SITES[fold(c)]) c = SITES[fold(c)];
  if (/^[\w.-]+\.(com|fr|org|net|io|tv|be|ch|ca|app|dev|gg|me)(\/\S*)?$/i.test(c)) c = 'https://' + c; // « youtube.com » → URL
  if (/^(https?:|mailto:|spotify:|ms-settings:|steam:|discord:|ms-\w+:)/i.test(c)) {
    await shell.openExternal(c);
    return { ok: true, message: `Ouvert : ${c}.`, label: 'Ouvre ' + c.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40) };
  }
  const apps = await startApps(), want = fold(c);
  const app = apps.find((a) => fold(a.name) === want) || apps.find((a) => fold(a.name).startsWith(want)) || apps.find((a) => fold(a.name).includes(want));
  if (app) {
    execFile('explorer.exe', ['shell:AppsFolder\\' + app.id], () => {}); // explorer rend un code ≠ 0 même en cas de succès
    return { ok: true, message: `Application ouverte : ${app.name}.`, label: 'Ouvre ' + app.name };
  }
  throw new Error(`« ${c} » introuvable parmi les applications installées. Utilise une URL, ou les outils du bureau (win, taper le nom, enter).`);
}

const MEDIA = { pause: 'playpause', lecture: 'playpause', play: 'playpause', playpause: 'playpause', suivant: 'next', next: 'next', precedent: 'prev', prev: 'prev',
  'volume+': 'volumeup', plus: 'volumeup', volumeup: 'volumeup', 'volume-': 'volumedown', moins: 'volumedown', volumedown: 'volumedown', muet: 'mute', mute: 'mute' };
async function media({ touche, fois }) {
  const k = MEDIA[fold(touche).replace(/ /g, '')] || MEDIA[String(touche).toLowerCase()];
  if (!k) throw new Error('touche inconnue : ' + touche + ' (pause, suivant, precedent, volume+, volume-, muet)');
  const n = Math.max(1, Math.min(60, fois || 1)); // 50 appuis = volume au maximum (1 appui ≈ 2 %)
  for (let i = 0; i < n; i++) await input.keys(k);
  return { ok: true, message: 'Fait.', label: 'Média : ' + touche + (n > 1 ? ' ×' + n : '') };
}

module.exports = { musique, ouvrir, media, warm: () => startApps().catch(() => {}) };

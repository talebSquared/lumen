// Accès à Lumen depuis le téléphone : petit serveur web (page installable sur l'écran d'accueil) protégé par un code PIN.
const http = require('http');
const os = require('os');

const PAGE = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="Lumen"><meta name="theme-color" content="#0b0e14">
<link rel="manifest" href="/manifest.json"><title>Lumen</title>
<style>
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{background:#0b0e14;color:#e8ecf4;font:16px -apple-system,system-ui,sans-serif;display:flex;flex-direction:column;padding:env(safe-area-inset-top) 0 env(safe-area-inset-bottom)}
header{padding:12px 16px;display:flex;align-items:center;gap:10px;border-bottom:1px solid #1c2230}
.orb{width:22px;height:22px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#bfe3ff,#4a8cff 60%,#1b3a8a);box-shadow:0 0 14px #4a8cff88}
.orb.busy{animation:p 1s infinite alternate}@keyframes p{to{transform:scale(1.3)}}
header b{flex:1}header button{background:none;border:1px solid #2a3350;color:#9fb0d0;border-radius:8px;padding:6px 10px}
#log{flex:1;overflow:auto;padding:14px;display:flex;flex-direction:column;gap:10px}
.m{max-width:85%;padding:10px 13px;border-radius:16px;line-height:1.35;white-space:pre-wrap;word-wrap:break-word}
.u{align-self:flex-end;background:#2a5bd7}.a{align-self:flex-start;background:#171d2b}
.t{align-self:flex-start;font-size:13px;color:#7f8db0}
form{display:flex;gap:8px;padding:10px 12px;border-top:1px solid #1c2230}
input{flex:1;font-size:16px;padding:12px 14px;border-radius:22px;border:1px solid #2a3350;background:#111623;color:#fff;outline:none}
form button{border:0;border-radius:22px;padding:0 18px;background:#4a8cff;color:#fff;font-size:16px}
#mic{background:#171d2b;padding:0 14px}#mic.on{background:#d33}
#lock{position:fixed;inset:0;background:#0b0e14;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px}
#lock input{flex:none;width:200px;text-align:center;letter-spacing:6px}
</style></head><body>
<header><div class="orb" id="orb"></div><b>Lumen</b><button id="vo">🔊</button><button id="st">Stop</button></header>
<div id="log"></div>
<form id="f"><button type="button" id="mic">🎤</button><input id="in" placeholder="Parle à Lumen…" autocomplete="off"><button>OK</button></form>
<div id="lock"><div class="orb" style="width:48px;height:48px"></div><div>Code d'accès</div><input id="pin" inputmode="numeric" maxlength="6" placeholder="••••••"></div>
<script>
const $=s=>document.getElementById(s),log=$('log');let pin=localStorage.pin||'',voice=localStorage.vo!=='0',cur=null,buf='',mine=false; // mine : la page ne lit à voix haute que les réponses à SES demandes (sinon deux voix en même temps avec le PC)
$('vo').textContent=voice?'🔊':'🔇';
const add=(c,t)=>{const d=document.createElement('div');d.className='m '+c;d.textContent=t;log.appendChild(d);log.scrollTop=1e9;return d};
const tool=t=>{const d=document.createElement('div');d.className='t';d.textContent='· '+t;log.appendChild(d);log.scrollTop=1e9};
const api=(p,o={})=>fetch(p,{...o,headers:{'x-pin':pin,'Content-Type':'application/json'}});
function speak(t){if(!voice||!window.speechSynthesis)return;const u=new SpeechSynthesisUtterance(t);u.lang='fr-FR';speechSynthesis.speak(u)}
function connect(){
  const es=new EventSource('/events?pin='+encodeURIComponent(pin));
  es.onerror=()=>{es.close();api('/ping').then(r=>{if(r.status===403)ask();else setTimeout(connect,2000)}).catch(()=>setTimeout(connect,2000))};
  es.onopen=()=>{$('lock').style.display='none'};
  es.onmessage=e=>{const ev=JSON.parse(e.data);
    if(ev.type==='text'){buf+=ev.text;if(!cur)cur=add('a','');cur.textContent=buf;log.scrollTop=1e9;$('orb').classList.add('busy')}
    else if(ev.type==='tool'&&ev.label)tool(ev.label);
    else if(ev.type==='turn_done'){if(buf.trim()&&mine)speak(buf);mine=false;cur=null;buf='';$('orb').classList.remove('busy')}
    else if(ev.type==='busy')$('orb').classList.add('busy');
  };
}
function ask(){$('lock').style.display='flex';$('pin').focus()}
$('pin').oninput=e=>{if(e.target.value.length>=6){pin=e.target.value;localStorage.pin=pin;e.target.value='';connect()}};
$('f').onsubmit=e=>{e.preventDefault();const t=$('in').value.trim();if(!t)return;$('in').value='';add('u',t);cur=null;buf='';mine=true;api('/say',{method:'POST',body:JSON.stringify({text:t})})};
$('st').onclick=()=>api('/stop',{method:'POST'});
$('vo').onclick=()=>{voice=!voice;localStorage.vo=voice?'1':'0';$('vo').textContent=voice?'🔊':'🔇';if(!voice)speechSynthesis.cancel()};
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
if(!SR)$('mic').style.display='none';else{let r;$('mic').onclick=()=>{if(r){r.stop();return}r=new SR();r.lang='fr-FR';r.onresult=e=>{$('in').value=e.results[0][0].transcript;$('f').requestSubmit()};r.onend=()=>{r=null;$('mic').classList.remove('on')};$('mic').classList.add('on');r.start()}}
api('/ping').then(r=>r.status===403?ask():connect()).catch(()=>setTimeout(connect,1500));
</script></body></html>`;

const MANIFEST = JSON.stringify({ name: 'Lumen', short_name: 'Lumen', start_url: '/', display: 'standalone', background_color: '#0b0e14', theme_color: '#0b0e14' });

function create({ getPin, say, stop, port = 7878 }) {
  const clients = new Set();
  const fails = new Map(); // ip → { n, until }
  const authed = (req, url) => (req.headers['x-pin'] || url.searchParams.get('pin')) === getPin();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(PAGE); }
    if (url.pathname === '/manifest.json') { res.writeHead(200, { 'Content-Type': 'application/manifest+json' }); return res.end(MANIFEST); }
    const ip = req.socket.remoteAddress, f = fails.get(ip);
    if (f && f.until > Date.now()) { res.writeHead(429); return res.end(); }
    if (!authed(req, url)) {
      const n = (f ? f.n : 0) + 1; fails.set(ip, { n, until: n >= 5 ? Date.now() + 60000 : 0 }); if (n >= 5) fails.get(ip).n = 0;
      res.writeHead(403); return res.end();
    }
    fails.delete(ip);
    if (url.pathname === '/ping') { res.writeHead(200); return res.end('ok'); }
    if (url.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(': ok\n\n'); clients.add(res);
      const hb = setInterval(() => res.write(': hb\n\n'), 20000);
      req.on('close', () => { clearInterval(hb); clients.delete(res); });
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/say' || url.pathname === '/stop')) {
      let body = ''; req.on('data', (c) => { body += c; if (body.length > 1e5) req.destroy(); });
      req.on('end', async () => {
        res.writeHead(200); res.end('ok');
        if (url.pathname === '/stop') return stop();
        let text = ''; try { text = String(JSON.parse(body).text || '').slice(0, 4000); } catch {}
        if (text) say(text);
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  const broadcast = (ev) => { const d = `data: ${JSON.stringify(ev)}\n\n`; for (const c of clients) c.write(d); };
  const addresses = () => Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i.address);
  const start = () => new Promise((resolve) => {
    server.on('error', (e) => { console.log('[remote]', e.message); resolve(false); });
    server.listen(port, '0.0.0.0', () => resolve(true));
  });
  return { start, broadcast, addresses, port, clients };
}
module.exports = { create };

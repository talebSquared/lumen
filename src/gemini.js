// Client Google AI Studio (Gemini), sans dépendance : un appel HTTP generateContent.
// La clé est lue dans .secrets.json (à la racine du projet, jamais dans le code) ou la variable GEMINI_API_KEY.
const fs = require('fs');
const path = require('path');

const SECRETS = path.join((process.env.LUMEN_DATA || path.join(__dirname, '..')), '.secrets.json'); // données de l'utilisateur (LUMEN_DATA : %APPDATA%/Lumen une fois installé)
function apiKey() {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  try { return JSON.parse(fs.readFileSync(SECRETS, 'utf8')).geminiApiKey || null; } catch { return null; }
}

// Modèles rapides d'abord ; si l'un est saturé (« high demand ») ou en erreur, on passe au suivant.
// (Mesuré le 6 déc. 2026 : Flash-Lite en réflexion minimale ≈ 0,7 s ; les Flash « complets » étaient saturés ou à 40 s.)
const FAST = ['gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite'];

async function call(model, body, timeout) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey() },
      body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(`${model} : ${j.error?.message || r.status}`);
    return j;
  } finally { clearTimeout(t); }
}

// → { text, calls: [{ name, args }], model }
async function generate({ system, contents, tools, models = FAST, timeout = 6000, thinking = 'minimal', maxTokens = 1024 }) {
  if (!apiKey()) throw new Error('clé Gemini absente (.secrets.json)');
  const body = {
    contents,
    generationConfig: { maxOutputTokens: maxTokens, thinkingConfig: { thinkingLevel: thinking } },
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  if (tools?.length) body.tools = [{ functionDeclarations: tools }];
  let last;
  for (const m of models) {
    try {
      const j = await call(m, body, timeout);
      const parts = j.candidates?.[0]?.content?.parts || [];
      return {
        text: parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim(),
        calls: parts.filter((p) => p.functionCall).map((p) => ({ name: p.functionCall.name, args: p.functionCall.args || {} })),
        model: m,
      };
    } catch (e) { last = e; }
  }
  throw last || new Error('Gemini indisponible');
}

module.exports = { generate, available: () => !!apiKey(), FAST };

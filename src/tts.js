// Synthèse vocale : voix neuronales Microsoft (service en ligne d'Edge), avec le minutage de chaque mot.
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');

const VOICES = [
  { id: 'fr-FR-HenriNeural', label: 'Henri' },
  { id: 'fr-FR-RemyMultilingualNeural', label: 'Rémy' },
  { id: 'fr-FR-DeniseNeural', label: 'Denise' },
  { id: 'fr-FR-VivienneMultilingualNeural', label: 'Vivienne' },
  { id: 'fr-FR-YvesNeural', label: 'Yves' },
  { id: 'fr-FR-YvetteNeural', label: 'Yvette' },
];

const escXml = (s) => s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

// → { audio: Buffer (mp3), words: [{ t, d, text }] } (secondes)
// Délai sur toute la synthèse, connexion comprise : sans lui, une connexion au service vocal qui ne répond pas
// bloquait la file de parole indéfiniment (Lumen « figé »). Une phrase courte arrive normalement en moins d'une seconde.
// Connexion préparée d'avance (≈ 0,6 s gagnées par phrase) : chaque phrase prend la connexion prête et en prépare
// aussitôt une autre. Une connexion de plus de 20 s n'est pas utilisée (le service ferme les connexions inactives).
const spare = new Map(); // voix → { tts, ready: Promise, at }
function prepare(voice) {
  const tts = new MsEdgeTTS();
  const ready = tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
  ready.catch(() => {});
  return { tts, ready, at: Date.now() };
}
function take(voice) {
  let c = spare.get(voice); spare.delete(voice);
  if (!c || Date.now() - c.at > 20000) { if (c) try { c.tts.close(); } catch {} c = prepare(voice); }
  spare.set(voice, prepare(voice));
  return c;
}
// appelé quand l'utilisateur vient de parler : une connexion fraîche attend la réponse
function warm(voice = VOICES[0].id) { const c = spare.get(voice); if (!c || Date.now() - c.at > 15000) { if (c) try { c.tts.close(); } catch {} spare.set(voice, prepare(voice)); } }
async function synth(text, voice = VOICES[0].id, rate = '+6%') {
  const limit = Math.min(12000, 3500 + text.split(/\s+/).length * 120);
  const c = take(voice), tts = c.tts;
  let timer;
  const expire = new Promise((_, reject) => { timer = setTimeout(() => { try { tts.close(); } catch {} reject(new Error('TTS : délai dépassé')); }, limit); });
  try { return await Promise.race([expire, c.ready.then(() => run(tts, text, rate))]); }
  finally { clearTimeout(timer); }
}
function run(tts, text, rate) {
  return new Promise((resolve, reject) => {
    const { audioStream, metadataStream } = tts.toStream(escXml(text), { rate });
    const chunks = [], words = [];
    metadataStream?.on('data', (d) => {
      try {
        for (const m of JSON.parse(d.toString()).Metadata || []) {
          if (m.Type === 'WordBoundary') words.push({ t: m.Data.Offset / 1e7, d: m.Data.Duration / 1e7, text: m.Data.text.Text });
        }
      } catch {}
    });
    audioStream.on('data', (c) => chunks.push(c));
    audioStream.on('end', () => { tts.close(); resolve({ audio: Buffer.concat(chunks), words }); });
    audioStream.on('error', (e) => { tts.close(); reject(e); });
  });
}

module.exports = { synth, warm, VOICES };

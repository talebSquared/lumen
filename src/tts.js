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
async function synth(text, voice = VOICES[0].id, rate = '+6%') {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
  return new Promise((resolve, reject) => {
    const { audioStream, metadataStream } = tts.toStream(escXml(text), { rate });
    const chunks = [], words = [];
    const timer = setTimeout(() => { tts.close(); reject(new Error('TTS : délai dépassé')); }, 20000);
    metadataStream?.on('data', (d) => {
      try {
        for (const m of JSON.parse(d.toString()).Metadata || []) {
          if (m.Type === 'WordBoundary') words.push({ t: m.Data.Offset / 1e7, d: m.Data.Duration / 1e7, text: m.Data.text.Text });
        }
      } catch {}
    });
    audioStream.on('data', (c) => chunks.push(c));
    audioStream.on('end', () => { clearTimeout(timer); tts.close(); resolve({ audio: Buffer.concat(chunks), words }); });
    audioStream.on('error', (e) => { clearTimeout(timer); tts.close(); reject(e); });
  });
}

module.exports = { synth, VOICES };

// Reconnaissance vocale locale : Whisper (transformers.js + ONNX Runtime, GPU via DirectML).
const path = require('path');

const MODELS = [
  // [modèle, options] — du plus précis au plus léger ; on retombe sur le suivant en cas d'échec
  ['onnx-community/whisper-large-v3-turbo', { device: 'dml', dtype: { encoder_model: 'fp16', decoder_model_merged: 'q4' } }],
  ['onnx-community/whisper-small', { device: 'cpu', dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' } }],
];

let pipePromise = null;
let modelName = null;

async function load(onStatus = () => {}) {
  if (pipePromise) return pipePromise;
  pipePromise = (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = path.join((process.env.LUMEN_DATA || path.join(__dirname, '..')), 'models');
    let lastErr;
    for (const [name, opts] of MODELS) {
      try {
        onStatus({ phase: 'loading', model: name });
        const p = await pipeline('automatic-speech-recognition', name, {
          ...opts,
          progress_callback: (x) => { if (x.status === 'progress' && x.total > 5e6) onStatus({ phase: 'download', file: x.file, progress: Math.round(x.progress) }); },
        });
        modelName = `${name} (${opts.device})`;
        onStatus({ phase: 'ready', model: modelName });
        return p;
      } catch (e) { lastErr = e; console.warn(`[stt] ${name} indisponible :`, e.message); }
    }
    pipePromise = null;
    throw lastErr;
  })();
  return pipePromise;
}

// audio : Float32Array mono 16 kHz
async function transcribe(audio, onStatus) {
  const asr = await load(onStatus);
  const out = await asr(audio, { language: 'french', task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
  return cleanup(out.text || '');
}

function cleanup(t) {
  t = t.trim();
  // hallucinations classiques de Whisper sur du silence
  if (/^(sous-titr|merci d'avoir regardé|merci( beaucoup)?[.!]?|\[.*\]|\(.*\)|\.+)$/i.test(t) || /amara\.org/i.test(t)) return '';
  return t;
}

module.exports = { load, transcribe, get model() { return modelName; } };

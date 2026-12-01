// Offline Hub AI worker: runs a small open Qwen model fully inside the browser (Transformers.js + ONNX Runtime Web).
// Everything it executes is served from this origin (/ai/vendor); the only network it may touch is huggingface.co for the
// one-time weight download (see its own CSP in _headers). Weights are kept in the browser Cache API, so after the first
// download it works with no internet. It has no access to Hub credentials, the DOM or the Safqa API.
import { pipeline, TextStreamer, env } from './vendor/transformers.min.js';

const base = new URL('./vendor/', self.location.href).href;
env.allowLocalModels = false;
env.useBrowserCache = true;
let gen = null; let info = null;

const hasGpu = async () => { try { return Boolean(self.navigator?.gpu && (await self.navigator.gpu.requestAdapter())); } catch { return false; } };
const hasJspi = () => typeof WebAssembly !== 'undefined' && typeof WebAssembly.Suspending === 'function' && typeof WebAssembly.promising === 'function';
const post = (m) => self.postMessage(m);

async function load({ model, forceCpu }) {
  const gpu = !forceCpu && (await hasGpu()) && hasJspi();
  env.backends.onnx.wasm.wasmPaths = gpu
    ? { mjs: `${base}ort-wasm-simd-threaded.jspi.mjs`, wasm: `${base}ort-wasm-simd-threaded.jspi.wasm` }
    : { mjs: `${base}ort-wasm-simd-threaded.mjs`, wasm: `${base}ort-wasm-simd-threaded.wasm` };
  env.backends.onnx.wasm.numThreads = Math.max(1, Math.min(4, (self.navigator?.hardwareConcurrency || 4) - 1));
  const files = new Map();
  gen = await pipeline('text-generation', model, {
    device: gpu ? 'webgpu' : 'wasm',
    dtype: gpu ? 'q4f16' : 'q4',
    progress_callback: (p) => {
      if (p.status === 'progress' && p.file) { files.set(p.file, { loaded: p.loaded || 0, total: p.total || 0 }); let l = 0; let t = 0; for (const f of files.values()) { l += f.loaded; t += f.total; } post({ type: 'progress', loaded: l, total: t, file: p.file }); }
      else if (p.status === 'ready') post({ type: 'progress', done: true });
    },
  });
  info = { model, device: gpu ? 'webgpu' : 'wasm' };
  post({ type: 'ready', ...info });
}

const strip = (t) => String(t).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/^\s*<think>[\s\S]*$/i, '').trim();
async function generate({ id, messages, maxNew }) {
  if (!gen) throw new Error('الموديل مش متحمّل');
  let text = '';
  const streamer = new TextStreamer(gen.tokenizer, { skip_prompt: true, skip_special_tokens: true, callback_function: (t) => { text += t; post({ type: 'token', id, text: strip(text) }); } });
  await gen(messages, { max_new_tokens: Math.min(400, maxNew || 256), do_sample: false, repetition_penalty: 1.1, streamer });
  post({ type: 'done', id, text: strip(text) });
}

self.onmessage = async (e) => {
  const m = e.data || {};
  try {
    if (m.type === 'load') await load(m);
    else if (m.type === 'generate') await generate(m);
    else if (m.type === 'probe') post({ type: 'probe', gpu: (await hasGpu()) && hasJspi(), webgpu: await hasGpu(), jspi: hasJspi() });
  } catch (err) { post({ type: 'error', id: m.id, message: String(err?.message || err).slice(0, 300) }); }
};
post({ type: 'boot' });

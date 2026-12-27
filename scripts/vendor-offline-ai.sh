#!/usr/bin/env bash
# Copies the in-browser AI runtime (Transformers.js + ONNX Runtime Web) into apps/admin/public/ai/vendor so the Hub serves it
# itself (the Hub CSP forbids third-party scripts). The two .wasm files are NOT in git (14–17 MB each; Pages allows 25 MiB/file):
# run this before `npm run deploy` in apps/admin. Safe to re-run. Only the files under the 25 MiB Pages limit are copied.
set -euo pipefail
cd "$(dirname "$0")/.."
V=4.3.2
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
( cd "$T" && npm init -y >/dev/null && npm i --ignore-scripts --no-audit --no-fund --save-exact "@huggingface/transformers@$V" )
D=apps/admin/public/ai/vendor; mkdir -p "$D"
cp "$T/node_modules/@huggingface/transformers/dist/transformers.min.js" "$D/transformers.min.js"
O="$T/node_modules/onnxruntime-web/dist"
# jspi = WebGPU build (Chrome 137+ JSPI); plain = CPU/WASM build for everything else. (jsep/asyncify wasm are >25 MiB.)
for f in ort-wasm-simd-threaded.jspi.mjs ort-wasm-simd-threaded.jspi.wasm ort-wasm-simd-threaded.mjs ort-wasm-simd-threaded.wasm; do cp "$O/$f" "$D/$f"; done
echo "transformers.js $V, onnxruntime-web $(node -p "require('$T/node_modules/onnxruntime-web/package.json').version")" > "$D/VERSION.txt"
ls -la "$D"

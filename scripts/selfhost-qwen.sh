#!/usr/bin/env bash
# Run an open model (Qwen3 by default) with Ollama behind a token-protected HTTPS URL for Safqa's AI team.
# Works on Ubuntu 22.04/24.04 (x86_64 or ARM: your PC, a spare laptop, Oracle Always Free A1, any VPS).
# Usage:  MODEL=qwen3:8b bash scripts/selfhost-qwen.sh
# Then paste the printed URL + token in Hub → 🤖 فريق الذكاء الاصطناعي → ➕ ضيف سيرفر (نوع: سيرفرك الخاص).
set -euo pipefail
MODEL="${MODEL:-qwen3:8b}"            # 12 GB RAM: qwen3:8b · 8 GB: qwen3:4b · 4 GB: qwen3:1.7b
PORT_PROXY=8090
TOKEN_FILE="$HOME/.safqa-ollama-token"

echo "▶ installing Ollama"; command -v ollama >/dev/null || curl -fsSL https://ollama.com/install.sh | sh
sudo systemctl enable --now ollama
echo "▶ pulling $MODEL (one-time download)"; ollama pull "$MODEL"

[ -s "$TOKEN_FILE" ] || (umask 077; head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40 > "$TOKEN_FILE")
TOKEN="$(cat "$TOKEN_FILE")"

echo "▶ Caddy: only requests with the token reach Ollama (Ollama itself has no auth)"
command -v caddy >/dev/null || { sudo apt-get update -y && sudo apt-get install -y caddy; }
sudo tee /etc/caddy/Caddyfile >/dev/null <<CADDY
:${PORT_PROXY} {
  bind 127.0.0.1
  @ok header Authorization "Bearer ${TOKEN}"
  handle @ok {
    reverse_proxy 127.0.0.1:11434
  }
  respond "unauthorized" 401
}
CADDY
sudo systemctl restart caddy

echo "▶ Cloudflare Tunnel (free, no open ports, https)"
if ! command -v cloudflared >/dev/null; then
  ARCH=$(dpkg --print-architecture)
  curl -fsSL -o /tmp/cloudflared.deb "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${ARCH}.deb"
  sudo dpkg -i /tmp/cloudflared.deb
fi
echo "   Quick tunnel (URL changes on restart). For a fixed URL use a named tunnel: cloudflared tunnel login && cloudflared tunnel create safqa-llm"
nohup cloudflared tunnel --no-autoupdate --url "http://127.0.0.1:${PORT_PROXY}" > "$HOME/cloudflared.log" 2>&1 &
for _ in $(seq 1 30); do URL=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$HOME/cloudflared.log" | head -1 || true); [ -n "${URL:-}" ] && break; sleep 2; done

echo
echo "✅ Done. In the Hub add a «سيرفرك الخاص» provider:"
echo "   Base URL : ${URL:-<see ~/cloudflared.log>}/v1"
echo "   Key      : ${TOKEN}"
echo "   Model    : ${MODEL}"
echo "Test: curl -s ${URL:-URL}/v1/chat/completions -H 'authorization: Bearer ${TOKEN}' -H 'content-type: application/json' -d '{\"model\":\"${MODEL}\",\"messages\":[{\"role\":\"user\",\"content\":\"قول أهلا\"}]}'"

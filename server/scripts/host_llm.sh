%%writefile run.sh
set -euo pipefail

: "${NGROK_TOKEN:?set NGROK_TOKEN}"
: "${NGROK_URL:?set NGROK_URL (reserved domain, no https://)}"
: "${API_KEY:?set API_KEY (long random value; must match LOCAL_API_KEY in server/.env)}"
PORT="${PORT:-9931}"
LLAMA="$HOME/.llama-app/llama"
LOG=/content/llama.log

[ -x "$LLAMA" ] || curl -LsSf https://llama.app/install.sh | sh
command -v ngrok >/dev/null || curl -fsSL https://bin.equinox.io/c/bNyj1mQVY4c/ngrok-v3-stable-linux-amd64.tgz | tar xz -C /usr/local/bin

nohup "$LLAMA" serve \
  -hf luluw/MiniCPM5-15B-A2.5B-en-64k-trim-GGUF:Q6_K \
  --alias MiniCPM5-15B-A2.5B \
  --host 0.0.0.0 --port "$PORT" \
  --api-key "$API_KEY" \
  --ctx-size 49152 \
  --parallel 1 \
  --n-gpu-layers 999 \
  --flash-attn on \
  --cache-type-k q8_0 \
  --cache-type-v q8_0 \
  --batch-size 4096 \
  --ubatch-size 2048 \
  --threads 2 \
  --cache-reuse 512 \
  --cache-ram 4096 \
  --ctx-checkpoints 2 \
  --jinja \
  --reasoning-format deepseek \
  --reasoning-budget 1024 \
  --temp 0.3 --top-k 20 --top-p 0.9 --min-p 0.05 --repeat-penalty 1.0 \
  >"$LOG" 2>&1 &
LLAMA_PID=$!

for _ in $(seq 900); do
  kill -0 "$LLAMA_PID" 2>/dev/null || { tail -n 50 "$LOG"; echo "llama died"; exit 1; }
  curl -sf "http://127.0.0.1:$PORT/health" >/dev/null && break
  sleep 2
done
echo "llama ready"

ngrok config add-authtoken "$NGROK_TOKEN" >/dev/null
nohup ngrok http --url="$NGROK_URL" "$PORT" >/content/ngrok.log 2>&1 &
sleep 3
echo "NGROK_URL: https://$NGROK_URL"

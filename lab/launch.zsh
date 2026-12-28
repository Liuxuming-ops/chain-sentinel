#!/bin/zsh
set -e
cd "$(dirname "$0")" || exit 1
export LAB_PORT="${LAB_PORT:-4196}"
base="http://127.0.0.1:$LAB_PORT"
health="$(curl --noproxy '*' --silent --max-time 2 "$base/health" || true)"
if [[ "$health" == '{"app":"SENTINEL-'* ]]; then
  open "$base/"
  exit
fi
if [[ -n "$health" ]]; then
  echo "本机端口 $LAB_PORT 被其他服务占用，请调整 LAB_PORT。"
  exit 1
fi
for n in "$(command -v node || true)" "$HOME"/.nvm/versions/node/v*/bin/node(NOn) /opt/homebrew/bin/node /usr/local/bin/node; do
  if [[ -x "$n" ]] && "$n" -e 'process.exit(Number(process.versions.node.split(".")[0])>=22?0:1)' 2>/dev/null; then
    exec "$n" server/start.mjs --open "$@"
  fi
done
echo '请安装 Node.js 22 或更高版本。'
exit 1

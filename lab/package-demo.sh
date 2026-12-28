#!/bin/bash
set -eu
cd "$(dirname "$0")"
destination="$(cd .. && pwd)/release"
mkdir -p "$destination"
stage="$(mktemp -d "${TMPDIR:-/tmp}/sentinel-pack.XXXXXXXX")"
trap 'rm -rf "$stage"' EXIT
name="CHAIN-SENTINEL-Mac"
bundle="$stage/$name"
mkdir -p "$bundle"/{lab/.local,licenses}
cp -R dist src server tests index.html package.json tsconfig.json launch.zsh "启动公链升级评估台.command" README.md "$bundle/lab/"
cp ../README.md "$bundle/"
cp -R .local/{node_modules,Qwen3-0.6B-Q4_K_M.gguf,Qwen3-LICENSE,Qwen3-NOTICE,Qwen3-provenance.json} "$bundle/lab/.local/"
for lib in react react-dom scheduler lucide-react; do
  cp "node_modules/$lib/LICENSE" "$bundle/licenses/$lib-LICENSE"
done
printf '%s\n' \
  '需要 Apple 芯片 Mac 和 Node.js 22 或更高版本。' \
  '进入 lab 目录，双击「启动公链升级评估台.command」即可运行 SENTINEL · 公链节点升级与充提变更评估台。' \
  '操作与架构说明见 README.md 与 lab/README.md。请完整保留目录结构，包内已附 Qwen3-0.6B 离线推理权重，无需 API Key 即可运行。' \
  > "$bundle/先读我.txt"
cd "$stage"
COPYFILE_DISABLE=1 /usr/bin/zip -qr -y -1 "$name.zip" "$name" -x '*/.DS_Store' '*/.env*' '*/.npmrc' '*/.runtime/*' '*/.runtime-state.json' '*/.git/*' '*/.bin/*' '*/.package-lock.json'
mv "$name.zip" "$destination/$name.zip"
du -h "$destination/$name.zip"

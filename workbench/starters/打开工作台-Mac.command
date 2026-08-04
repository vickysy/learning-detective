#!/bin/bash
# 双击这个文件就能打开工作台。用完直接关掉弹出来的黑窗口。
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  # Mac 上 node 常见的几个安装位置，PATH 里没有时找一下
  for p in /usr/local/bin /opt/homebrew/bin "$HOME/.nvm/versions/node"/*/bin "$HOME/.npm-global/bin"; do
    [ -x "$p/node" ] && export PATH="$p:$PATH" && break
  done
fi

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  这个工作台需要先装 Node.js（免费，装一次就行）"
  echo ""
  echo "  1. 打开 https://nodejs.org"
  echo "  2. 下载左边那个 LTS 版本，一路下一步装完"
  echo "  3. 回来再双击一次这个文件"
  echo ""
  read -r -p "  按回车关闭…"
  exit 1
fi

node "系统文件/server.js"
echo ""
read -r -p "  工作台已关闭，按回车退出…"

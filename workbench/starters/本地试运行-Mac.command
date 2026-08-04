#!/bin/bash
# 在自己电脑上打开工作台，数据写进飞书多维表格。
# 这一步不需要部署、不需要买域名，密钥只留在这台电脑的 .env 里。
cd "$(dirname "$0")" || exit 1

if ! command -v node >/dev/null 2>&1; then
  for p in /usr/local/bin /opt/homebrew/bin "$HOME/.nvm/versions/node"/*/bin "$HOME/.npm-global/bin"; do
    [ -x "$p/node" ] && export PATH="$p:$PATH" && break
  done
fi

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  需要先装 Node.js（免费，装一次就行）：https://nodejs.org 下载 LTS 版本"
  echo ""
  read -r -p "  按回车关闭…"
  exit 1
fi

if [ ! -f ".env" ]; then
  echo ""
  echo "  还没配飞书凭证。"
  echo "  1. 把 系统文件/.env.example 复制到这个文件夹，改名成 .env"
  echo "  2. 按里面的说明填三个值"
  echo "  3. 再双击一次这个文件"
  echo ""
  read -r -p "  按回车关闭…"
  exit 1
fi

if [ ! -f "系统文件/feishu.json" ]; then
  echo "  第一次运行，先在飞书里建表…"
  node "系统文件/bootstrap.mjs" || { echo; read -r -p "  建表没成功，按回车关闭…"; exit 1; }
fi

node "系统文件/server.mjs"
echo ""
read -r -p "  工作台已关闭，按回车退出…"

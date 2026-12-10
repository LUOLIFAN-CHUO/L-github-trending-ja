#!/usr/bin/env bash
# Windows のデスクトップの github-trending.bat から呼ぶ（06 §2）。
# 動いていればブラウザを開くだけ。動いていなければ鍵を読んで起動し、つながるようになったらブラウザを開く。
# 窓を閉じるか Ctrl+C で止まる。
set -u
cd "$(dirname "$0")/.."

port="${PORT:-8787}"
case "$port" in
  '' | *[!0-9]*)
    echo "PORT 必须是数字：$port"
    exit 1
    ;;
esac
url="http://localhost:${port}/"
key_file="${GTV_KEY_FILE:-$HOME/.config/jobmkt/api_key}"

open_browser() {
  # GTV_OPEN=0 のときは開かない（動作の確かめ用）
  [ "${GTV_OPEN:-1}" = 0 ] && return
  # Windows の既定のブラウザで開く。cmd.exe は WSL のパスを嫌うので C: に移ってから呼ぶ
  (cd /mnt/c && cmd.exe /c start "" "$url" >/dev/null 2>&1)
}

# このツールが答えているか（API-01 が一覧か E-NO-DATA を返す）。別のプログラムの応答とは区別する
is_ours() {
  curl -s --max-time 2 "${url}api/trending" | grep -q '"fetchedAt"\|"E-NO-DATA"'
}

if is_ours; then
  echo "已经在运行，只打开浏览器：$url"
  open_browser
  sleep 2
  exit 0
fi
if curl -s -o /dev/null --max-time 2 "$url"; then
  echo "端口 ${port} 被别的程序占用了，无法启动。"
  exit 1
fi

if [ -r "$key_file" ]; then
  mode="$(stat -c %a "$key_file")"
  [ "$mode" = 600 ] || echo "注意：$key_file 的权限是 $mode，建议改成 600（chmod 600 $key_file）"
  ANTHROPIC_API_KEY="$(cat "$key_file")"
  export ANTHROPIC_API_KEY
fi

# 起動を待ってからブラウザを開く（最大 60 秒）
(
  for _ in $(seq 1 60); do
    if is_ours; then
      open_browser
      exit 0
    fi
    sleep 1
  done
) &

echo "关闭这个窗口，服务就会停止。"
exec npm start

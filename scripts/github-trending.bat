@echo off
chcp 65001 >nul
title GitHub 今日热榜（关闭此窗口即停止）
wsl.exe -d Ubuntu-Recovered --cd /home/luo/develop/L-github-tiktok -- bash scripts/windows-start.sh
if errorlevel 1 pause

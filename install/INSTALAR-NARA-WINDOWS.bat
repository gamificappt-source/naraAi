@echo off
rem Instalador da NARA (dois cliques). Roda o instalar.ps1 desta pasta ou, se nao existir, baixa do GitHub.
chcp 65001 >nul
if exist "%~dp0instalar.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/gamificappt-source/naraAi/claude/nara-content-automation-vuhcas/install/instalar.ps1 | iex"
)
echo.
pause

# =====================================================================
#  KatCod: configuração rápida (usada pelo Claude Code no "prompt único" de instalação)
#  Exemplos:
#    powershell -ep bypass -File C:\NARA\naraAi\install\configurar.ps1 -Senha "minhasenha"
#    powershell -ep bypass -File C:\NARA\naraAi\install\configurar.ps1 -Chave fishKey -Valor "abc..."
#    powershell -ep bypass -File C:\NARA\naraAi\install\configurar.ps1 -Verificar
#  As chaves ficam SÓ neste computador (server\data\config.json). Nada vai para a internet além do próprio painel local.
# =====================================================================
param(
  [string]$Senha = '',
  [string]$Chave = '',
  [string]$Valor = '',
  [switch]$Verificar
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$Dir = 'C:\NARA\naraAi'
$cfgFile = Join-Path $Dir 'server\data\config.json'
$Campos = [ordered]@{
  fishKey            = 'Fish Audio (narração dos vídeos) — obrigatória'
  groqKey            = 'Groq (legenda sincronizada) — obrigatória'
  falKey             = 'fal.ai (imagens por IA) — opcional'
  pexelsKey          = 'Pexels (fotos de banco) — opcional'
  deepseekKey        = 'DeepSeek (assistente de conversa) — opcional'
  anthropicKey       = 'Claude por chave de API (só se NÃO usar a assinatura) — opcional'
  metaAppId          = 'Meta: ID do app (Instagram/Facebook)'
  metaAppSecret      = 'Meta: chave secreta do app'
  youtubeClientId    = 'YouTube: Client ID (Google Cloud)'
  youtubeClientSecret= 'YouTube: Client Secret (Google Cloud)'
  tiktokClientKey    = 'TikTok: Client Key'
  tiktokClientSecret = 'TikTok: Client Secret'
}

function Ler-Config { if (-not (Test-Path $cfgFile)) { throw 'O KatCod ainda não criou a configuração. Rode o instalador primeiro e espere 20 segundos.' }; Get-Content $cfgFile -Raw -Encoding UTF8 | ConvertFrom-Json }
function Enviar($corpo) {
  $tok = (Ler-Config).settings.adminToken
  $json = $corpo | ConvertTo-Json -Compress
  Invoke-RestMethod -Method Post -Uri 'http://localhost:8080/api/settings' -Headers @{ 'x-nara-token' = $tok } -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($json)) | Out-Null
}
function Esperar-Servidor {
  for ($i = 0; $i -lt 30; $i++) { try { Invoke-RestMethod 'http://localhost:8080/api/ping' -TimeoutSec 3 | Out-Null; return } catch { Start-Sleep 2 } }
  throw 'O KatCod não respondeu em http://localhost:8080. Rode o instalador de novo ou reinicie o computador.'
}

Esperar-Servidor

if ($Senha) {
  if ($Senha.Trim().Length -lt 4) { throw 'A senha precisa ter pelo menos 4 caracteres.' }
  Enviar @{ newAdminToken = $Senha.Trim() }
  Write-Host "OK: senha do painel trocada." -ForegroundColor Green
}

if ($Chave) {
  if (-not $Campos.Contains($Chave)) { throw "Campo desconhecido: $Chave. Use um destes: $($Campos.Keys -join ', ')" }
  if (-not $Valor.Trim()) { throw 'Faltou o -Valor.' }
  Enviar @{ $Chave = $Valor.Trim() }
  $fim = $Valor.Trim(); $fim = $fim.Substring([Math]::Max(0, $fim.Length - 4))
  Write-Host "OK: $($Campos[$Chave]) salva (termina em ...$fim)." -ForegroundColor Green
}

if ($Verificar -or (-not $Senha -and -not $Chave)) {
  $s = (Ler-Config).settings
  Write-Host ''
  Write-Host 'KatCod: situação da configuração' -ForegroundColor Cyan
  foreach ($k in $Campos.Keys) {
    $v = [string]$s.$k
    if ($v) { Write-Host ("  [ok]    " + $Campos[$k]) -ForegroundColor Green } else { Write-Host ("  [falta] " + $Campos[$k]) -ForegroundColor Yellow }
  }
  $claude = [bool](Get-Command claude -ErrorAction SilentlyContinue) -or [bool](Get-ChildItem "$env:LOCALAPPDATA\Claude-Data\*\claude-code\*\*\claude.exe" -ErrorAction SilentlyContinue)
  Write-Host ("  " + ($(if ($claude) { '[ok]    ' } else { '[falta] ' })) + 'Claude Code instalado (motor do design pela assinatura)') -ForegroundColor $(if ($claude) { 'Green' } else { 'Yellow' })
  $startup = Test-Path (Join-Path ([Environment]::GetFolderPath('Startup')) 'Nara.vbs')
  Write-Host ("  " + ($(if ($startup) { '[ok]    ' } else { '[falta] ' })) + 'Liga sozinho com o Windows') -ForegroundColor $(if ($startup) { 'Green' } else { 'Yellow' })
  Write-Host ''
  Write-Host "  Painel: http://localhost:8080   Senha: $($s.adminToken)" -ForegroundColor Cyan
}

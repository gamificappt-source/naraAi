# =====================================================================
#  Instalador da NARA para Windows 10/11
#  Uso (PowerShell):  $env:KATCOD_CHAVE = "CHAVE-DO-MANUAL"; irm https://gamificappt-source.github.io/naraAi/instalar.ps1 | iex
#  (o site público tem uma CÓPIA deste arquivo; ao mudar aqui, copie para o repositório do site naraAi)
#  ou dois cliques em INSTALAR-NARA-WINDOWS.bat
#
#  Instala: Git, Node.js, ffmpeg, Python + voz grátis; baixa o KatCod em C:\NARA\naraAi;
#  cria as pastas de referências e gravações; libera a porta 8080; deixa o KatCod ligando sozinha
#  com o Windows (em segundo plano, sem janela, sem precisar do app do Claude aberto).
#  NENHUMA chave vem junto: cada cliente cola as próprias chaves no painel (Ajustes → Integrações).
#
#  Opções (antes de rodar):  $env:NARA_BRANCH = 'outro-branch'
#                            $env:NARA_CLAUDE_ASSINATURA = '1'   (instala também o Claude Code, para usar assinatura em vez de chave de API)
# =====================================================================
$ErrorActionPreference = 'Continue'
$Base   = 'C:\NARA'
$Dir    = Join-Path $Base 'naraAi'
$Repo   = 'git@github.com:gamificappt-source/katcod-core.git'   # código fechado (privado)
$Site   = 'https://gamificappt-source.github.io/naraAi'          # site público: páginas + este instalador + acesso.bin
$Branch = if ($env:NARA_BRANCH) { $env:NARA_BRANCH } else { 'claude/nara-content-automation-vuhcas' }

function Passo($t) { Write-Host ''; Write-Host "==> $t" -ForegroundColor Cyan }
function RefreshPath { $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') }
function Tem($c) { [bool](Get-Command $c -ErrorAction SilentlyContinue) }
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not (Tem 'winget')) {
  Write-Host "O 'winget' nao foi encontrado. Abra a Microsoft Store, atualize o 'Instalador de Aplicativo' e rode de novo." -ForegroundColor Red
  return
}

Passo 'Instalando programas (pode demorar alguns minutos; se o Windows perguntar, clique Sim)'
$pkgs = @(@('Git.Git','git'), @('OpenJS.NodeJS.LTS','node'), @('Gyan.FFmpeg','ffmpeg'), @('Python.Python.3.12','python'))
foreach ($p in $pkgs) {
  RefreshPath
  if (Tem $p[1]) { Write-Host "   - $($p[0]) ja instalado"; continue }
  Write-Host "   - $($p[0])"
  winget install --id $p[0] -e --silent --accept-source-agreements --accept-package-agreements | Out-Null
}
RefreshPath
$ff = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages" -Recurse -Filter ffmpeg.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if ($ff -and -not (Tem 'ffmpeg')) { [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path','User') + ";$($ff.DirectoryName)", 'User'); RefreshPath }
if (-not (Tem 'python')) {
  $py = Get-ChildItem "$env:LOCALAPPDATA\Programs\Python" -Recurse -Filter python.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($py) { [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path','User') + ";$($py.DirectoryName);$($py.DirectoryName)\Scripts", 'User'); RefreshPath }
}
foreach ($c in 'git','node','npm','ffmpeg','python') {
  if (-not (Tem $c)) { Write-Host "Nao encontrei '$c'. Feche esta janela, abra outra e rode o instalador de novo." -ForegroundColor Red; return }
}
if (-not (Test-Path "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe") -and -not (Test-Path "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe")) {
  Write-Host '   - Microsoft Edge (usado para desenhar os vídeos)'
  winget install --id Microsoft.Edge -e --silent --accept-source-agreements --accept-package-agreements | Out-Null
}

Passo "Baixando o KatCod em $Dir"
New-Item -ItemType Directory -Force -Path $Base | Out-Null
# O código é FECHADO: a chave de instalação abre o acesso de leitura (só quem tem o manual/prompt instala)
$chave = "$env:KATCOD_CHAVE".Trim()
if (-not $chave) {
  Write-Host 'Falta a CHAVE DE INSTALACAO do KatCod (esta no manual). Rode assim:' -ForegroundColor Red
  Write-Host '   $env:KATCOD_CHAVE = "KATCOD-XXXX-XXXX-XXXX"; irm https://gamificappt-source.github.io/naraAi/instalar.ps1 | iex' -ForegroundColor Yellow
  return
}
$sshDir = Join-Path $env:USERPROFILE '.ssh'
New-Item -ItemType Directory -Force $sshDir | Out-Null
$keyFile = Join-Path $sshDir 'katcod_deploy'
try {
  $blob = [Convert]::FromBase64String(((Invoke-WebRequest "$Site/acesso.bin" -UseBasicParsing).Content | Out-String).Trim())
  $salt = [byte[]]$blob[0..15]; $data = [byte[]]$blob[16..($blob.Length - 1)]
  $kdf = New-Object Security.Cryptography.Rfc2898DeriveBytes($chave, $salt, 100000)
  $aes = [Security.Cryptography.Aes]::Create(); $aes.Key = $kdf.GetBytes(32); $aes.IV = $kdf.GetBytes(16)
  $plain = $aes.CreateDecryptor().TransformFinalBlock($data, 0, $data.Length)
  if (Test-Path $keyFile) { icacls $keyFile /reset | Out-Null; Remove-Item $keyFile -Force }
  [IO.File]::WriteAllBytes($keyFile, $plain)
} catch {
  Write-Host 'Chave de instalacao invalida. Confira a chave do manual.' -ForegroundColor Red
  return
}
icacls $keyFile /inheritance:r /grant:r "$($env:USERNAME):(R)" | Out-Null
$sshCmd = "ssh -i '$($keyFile -replace '\\','/')' -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new"
$env:GIT_SSH_COMMAND = $sshCmd
if (Test-Path (Join-Path $Dir '.git')) {
  git -C $Dir remote set-url origin $Repo
  git -C $Dir config core.sshCommand $sshCmd
  git -C $Dir fetch origin $Branch
  git -C $Dir checkout $Branch
  git -C $Dir pull --ff-only origin $Branch
} else {
  git clone --branch $Branch $Repo $Dir
  if (Test-Path (Join-Path $Dir '.git')) { git -C $Dir config core.sshCommand $sshCmd }
}
if (-not (Test-Path (Join-Path $Dir 'server\src\index.js'))) { Write-Host 'Nao consegui baixar o KatCod.' -ForegroundColor Red; return }

Passo 'Instalando as dependências do servidor'
Push-Location (Join-Path $Dir 'server'); npm install --omit=dev --no-audit --no-fund; Pop-Location

Passo 'Instalando as skills de animação 2D/3D (motor de vídeo)'
& (Join-Path $Dir 'install\instalar-skills.ps1')

if ((Get-CimInstance Win32_VideoController).Name -match 'NVIDIA') {
  Passo 'Placa NVIDIA encontrada: instalando o codificador de vídeo pela placa (NVENC)'
  $tools = Join-Path $Dir 'server\tools'; $dl = Join-Path $tools 'ffmpeg-dl'
  New-Item -ItemType Directory -Force $dl | Out-Null
  winget download --id Gyan.FFmpeg --version 8.0.1 --download-directory $dl --accept-source-agreements --accept-package-agreements --skip-dependencies | Out-Null
  $zip = Get-ChildItem $dl -Filter *.zip | Select-Object -First 1
  if ($zip) {
    Expand-Archive $zip.FullName (Join-Path $tools 'ffmpeg-x') -Force
    New-Item -ItemType Directory -Force (Join-Path $tools 'ffmpeg-nvenc') | Out-Null
    Get-ChildItem (Join-Path $tools 'ffmpeg-x') -Recurse -Filter ffmpeg.exe | Select-Object -First 1 | Copy-Item -Destination (Join-Path $tools 'ffmpeg-nvenc\ffmpeg.exe') -Force
    Remove-Item -Recurse -Force (Join-Path $tools 'ffmpeg-x'), $dl -ErrorAction SilentlyContinue
  }
}

Passo 'Instalando a voz grátis do KatCod (Edge TTS)'
python -m pip install --upgrade --quiet edge-tts
RefreshPath
$scripts = python -c "import sysconfig;print(sysconfig.get_path('scripts'))"
if ($scripts -and -not (Tem 'edge-tts')) { [Environment]::SetEnvironmentVariable('Path', [Environment]::GetEnvironmentVariable('Path','User') + ";$scripts", 'User'); RefreshPath }

if ($env:NARA_CLAUDE_ASSINATURA -eq '1') {
  Passo 'Instalando o Claude Code (para usar a assinatura Claude em vez de chave de API)'
  if (-not (Test-Path "$env:USERPROFILE\.local\bin\claude.exe")) { Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression }
  Write-Host 'Depois, num terminal, faça o login UMA vez:  claude auth login' -ForegroundColor Yellow
}

Passo 'Criando as pastas (referências, gravações, músicas)'
New-Item -ItemType Directory -Force -Path (Join-Path $Base 'Referencias'), (Join-Path $Base 'Gravacoes'), (Join-Path $Dir 'server\data\music'), (Join-Path $Dir 'server\data\fonts') | Out-Null

Passo 'Deixando o PC sempre ligado na tomada (sem suspender)'
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Passo 'Liberando a porta 8080 (celular e Atom na mesma rede)'
if (-not (Get-NetFirewallRule -DisplayName 'Nara 8080' -ErrorAction SilentlyContinue)) {
  $rule = "New-NetFirewallRule -DisplayName 'Nara 8080' -Direction Inbound -LocalPort 8080 -Protocol TCP -Action Allow -Profile Any"
  if ($admin) { Invoke-Expression $rule | Out-Null }
  else { try { Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-Command',$rule } catch { Write-Host '   (pulado: sem permissão de administrador — só afeta o acesso pelo celular)' -ForegroundColor Yellow } }
}

Passo 'Configurando para ligar sozinha com o Windows (em segundo plano)'
$cmd = Join-Path $Dir 'install\run-nara-windows.cmd'
$vbs = Join-Path ([Environment]::GetFolderPath('Startup')) 'Nara.vbs'
Set-Content -Path $vbs -Encoding ASCII -Value "CreateObject(""WScript.Shell"").Run """"""$cmd"""""", 0, False"

Passo 'Ligando o KatCod'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*src\index.js*' -or $_.CommandLine -like '*src/index.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Process wscript.exe -ArgumentList "`"$vbs`""
$cfg = Join-Path $Dir 'server\data\config.json'
$senha = ''
for ($i = 0; $i -lt 20 -and -not $senha; $i++) { Start-Sleep 2; if (Test-Path $cfg) { try { $senha = (Get-Content $cfg -Raw | ConvertFrom-Json).settings.adminToken } catch {} } }
$ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } | Select-Object -First 1).IPAddress

Write-Host ''
Write-Host '=============================================================' -ForegroundColor Green
Write-Host ' PRONTO! O KatCod está rodando em segundo plano.' -ForegroundColor Green
Write-Host '  Painel neste PC:   http://localhost:8080'
if ($ip) { Write-Host "  No celular:        http://$($ip):8080" }
Write-Host "  SENHA DO PAINEL:   $senha" -ForegroundColor Yellow
Write-Host '  Próximo passo: no painel, Ajustes -> Integrações, cole as chaves do cliente.'
Write-Host '=============================================================' -ForegroundColor Green
Start-Process 'http://localhost:8080'

# Instala as skills que o motor de vídeo do KatCod usa (animação 2D/3D) em ~/.claude/skills.
# Fontes (GitHub): heygen-com/hyperframes (vídeo em HTML), CloudAI-X/threejs-skills (3D),
# greensock/gsap-skills (animação), anthropics/skills (design). Pode rodar de novo para atualizar.
$ErrorActionPreference = 'Continue'
$dest = Join-Path $env:USERPROFILE '.claude\skills'
New-Item -ItemType Directory -Force $dest | Out-Null
$tmp = Join-Path $env:TEMP ('katcod-skills-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $tmp | Out-Null
$repos = @{
  'heygen-com/hyperframes'   = @('hyperframes', 'reverse-any-video', 'style-sampling', 'media-use')
  'CloudAI-X/threejs-skills' = @('threejs-animation', 'threejs-fundamentals', 'threejs-geometry', 'threejs-lighting', 'threejs-materials', 'threejs-postprocessing', 'threejs-shaders', 'threejs-performance', 'threejs-textures')
  'greensock/gsap-skills'    = @('gsap-core', 'gsap-timeline', 'gsap-plugins', 'gsap-performance', 'gsap-utils')
  'anthropics/skills'        = @('frontend-design', 'canvas-design', 'algorithmic-art')
}
foreach ($r in $repos.Keys) {
  $n = ($r -split '/')[1]
  $dir = Join-Path $tmp $n
  git clone -q --depth 1 --filter=blob:none --sparse "https://github.com/$r" $dir
  if (-not (Test-Path $dir)) { Write-Host "  nao baixou $r" -ForegroundColor Yellow; continue }
  Push-Location $dir; git sparse-checkout set skills; Pop-Location
  foreach ($s in $repos[$r]) {
    $src = Join-Path $dir "skills\$s"
    if (Test-Path $src) { Remove-Item -Recurse -Force (Join-Path $dest $s) -ErrorAction SilentlyContinue; Copy-Item -Recurse $src $dest; Write-Host "  skill $s" }
  }
}
Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
Write-Host "Skills instaladas em $dest" -ForegroundColor Green

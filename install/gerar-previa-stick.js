// Prévia do estilo "Bonequinho sobre Cenário" (web/estilos/stick.*): cenário feito 1x pela fal.ai (só fundo, sem pessoas)
// + bonecos do KIT (media/stick.js) animados por cima. Sem Claude.  Uso: node install/gerar-previa-stick.js [--still]
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const SRV = path.join(__dirname, '..', 'server', 'src');
const motion = require(path.join(SRV, 'media', 'motion'));
const stick = require(path.join(SRV, 'media', 'stick'));
const animstyles = require(path.join(SRV, 'media', 'animstyles'));
const aiimages = require(path.join(SRV, 'media', 'aiimages'));
const { spawnSync } = require('child_process');

const OUT = path.join(__dirname, '..', 'web', 'estilos');
const TMP = path.join(require('os').tmpdir(), 'katcod-previa-stick');
fs.mkdirSync(TMP, { recursive: true });

(async () => {
  const bg = path.join(TMP, 'fundo.jpg');
  if (!fs.existsSync(bg)) {
    const r = await aiimages.generate('a small town street in front of a cozy bakery at sunny afternoon, sidewalk, parked yellow taxi, trees, blue sky with clouds',
      { width: 720, height: 1280, style: animstyles.imageHint('stick'), file: bg });
    if (!r || !fs.existsSync(bg)) throw new Error('sem fundo');
  }
  const html = `<!doctype html><html><head><style>html,body{margin:0;background:#000;overflow:hidden}${motion.KIT_CSS || ''}${stick.CSS}
#stage{position:relative;width:720px;height:1280px;overflow:hidden}.scene{position:absolute;inset:0;--s:0s}
.bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.tit{position:absolute;left:50%;top:150px;transform:translateX(-50%);background:#fff;border:5px solid #151515;border-radius:26px;padding:14px 30px;font:700 46px Arial,sans-serif;color:#151515;white-space:nowrap;box-shadow:0 8px 0 #151515}
</style></head><body><div id="stage"><section class="scene">
<img class="bg" src="${pathToFileURL(bg).href}">
<div class="tit">OI, VIZINHO!</div>
<div class="stk acenar falar" data-face="feliz" data-itens="bone" style="left:70px;bottom:230px;--h:640px;--roupa:#c8323a;--bone:#c8323a;--calca:#3d4a5c"></div>
<div class="stk" data-lado="esq" data-face="sorriso" data-itens="cabelo-branco oculos bigode" style="left:400px;bottom:250px;--h:560px;--roupa:#3f7fc4;--calca:#6b5a48;--sapato:#5b3b25;--pisca:1.9s"></div>
</section></div>
<script>${stick.SCRIPT}</script>
<script>window.__naraSeek=function(t){document.getAnimations().forEach(function(a){a.pause();a.currentTime=t*1000;});};</script>
</body></html>`;
  const file = path.join(TMP, 'previa.html');
  fs.writeFileSync(file, html);
  if (process.argv.includes('--still')) {
    const puppeteer = require(path.join(__dirname, '..', 'server', 'node_modules', 'puppeteer-core'));
    const design = require(path.join(SRV, 'media', 'design'));
    const b = await puppeteer.launch({ executablePath: design.EDGE, headless: true, args: ['--allow-file-access-from-files', '--disable-gpu'] });
    const pg = await b.newPage(); await pg.setViewport({ width: 720, height: 1280 });
    await pg.goto(pathToFileURL(file).href, { waitUntil: 'load' });
    await pg.evaluate(() => window.__naraSeek(0.5));
    await pg.screenshot({ path: path.join(TMP, 'still.jpg'), type: 'jpeg', quality: 85 });
    await b.close(); console.log(path.join(TMP, 'still.jpg')); return;
  }
  const mp4raw = path.join(TMP, 'raw.mp4');
  await motion.renderFrames(file, 3, mp4raw, 20, 0.5, 2);
  const ff = (a) => spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' });
  ff(['-i', mp4raw, '-vf', 'scale=320:-2', '-c:v', 'libx264', '-crf', '27', '-pix_fmt', 'yuv420p', '-an', path.join(OUT, 'stick.mp4')]);
  ff(['-ss', '0.5', '-i', mp4raw, '-frames:v', '1', '-vf', 'scale=240:-2', '-q:v', '3', path.join(OUT, 'stick.jpg')]);
  ff(['-i', mp4raw, '-vf', 'fps=12,scale=180:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=3', '-loop', '0', path.join(OUT, 'stick.gif')]);
  console.log('ok');
})().catch((e) => { console.error(e); process.exit(1); });

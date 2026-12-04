// Script que vai para a pasta de trabalho das cenas: a Claude roda "node snap.js 1.5 4 8" para
// fotografar quadros do próprio vídeo, olhar e corrigir (revisão visual antes de entregar).
module.exports = String.raw`// fotos de quadros para revisar o vídeo (uso: node snap.js 1.5 4 8.2)
const fs = require('fs'), path = require('path');
const C = JSON.parse(fs.readFileSync(path.join(__dirname, 'compose.json'), 'utf8'));
const puppeteer = require(C.puppeteer);
(async () => {
  const times = process.argv.slice(2).map(Number).filter((n) => n >= 0).slice(0, 12);
  if (!times.length) { console.log('uso: node snap.js 1.5 4 8.2 (segundos do video)'); return; }
  const raw = fs.readFileSync(path.join(__dirname, 'video.html'), 'utf8');
  const full = raw.replace(/<head>/i, '<head>' + C.head).replace(/<\/body>/i, C.tail + '</body>');
  const f = path.join(__dirname, '_preview.html');
  fs.writeFileSync(f, full);
  const gpu = /renderFrame|from\s*["']three|webgl/i.test(raw);
  const b = await puppeteer.launch({ executablePath: C.edge, headless: true, args: [...(gpu ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] : ['--disable-gpu']), '--no-sandbox', '--allow-file-access-from-files', '--hide-scrollbars'] });
  const pg = await b.newPage();
  const errs = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await pg.setViewport({ width: 720, height: 1280, deviceScaleFactor: 0.5 });
  await pg.goto('file:///' + f.replace(/\\/g, '/'), { waitUntil: 'load', timeout: 60000 });
  await pg.evaluate(() => document.fonts.ready);
  if (gpu) await pg.waitForFunction(() => typeof window.renderFrame === 'function' || window.__tl, { timeout: 30000 }).catch(() => errs.push('window.renderFrame nao apareceu'));
  const out = [];
  for (const t of times) {
    await pg.evaluate((x) => window.__naraSeek(x), t);
    const p = path.join(__dirname, 'quadro_' + t.toFixed(1) + 's.jpg');
    await pg.screenshot({ path: p, type: 'jpeg', quality: 72 });
    out.push(path.basename(p));
  }
  await b.close();
  console.log('Quadros salvos: ' + out.join(', ') + ' (abra com Read)');
  if (errs.length) console.log('ERROS NA PAGINA: ' + [...new Set(errs)].slice(0, 8).join(' | '));
})().catch((e) => { console.log('ERRO: ' + e.message); process.exit(1); });
`;

// Motor de VÍDEO animado do KatCod (padrão "motion design"):
//  1) tempos exatos de cada palavra da narração (Groq Whisper)
//  2) a Claude cria as cenas animadas em HTML/CSS (polaroids, fichas, mapas, carimbos…), cada uma no tempo da fala
//  3) o KatCod põe por cima a legenda sincronizada palavra por palavra (e a chamada final com a logo)
//  4) o Edge renderiza quadro a quadro (o tempo é controlado: as animações CSS são "pausadas" e posicionadas em cada quadro)
//  5) o ffmpeg junta com a narração e a música
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const config = require('../config');
const llm = require('../ai/llm');
const fonts = require('./fonts');
const design = require('./design');
const aiimages = require('./aiimages');
const { run, fetchRetry, ensureDir, logger } = require('../util');
const { dateLine, profileBrief } = require('../ai/writer');

const W = 720, H = 1280; // área de trabalho (renderizada com escala 1,5 → 1080x1920)

// ---------- 1) tempos de cada palavra ----------
async function wordTimes(audioFile) {
  const key = config.load().settings.groqKey;
  if (!key) return null;
  const mp3 = audioFile.replace(/\.\w+$/, '_asr.mp3');
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', audioFile, '-ac', '1', '-ar', '16000', '-b:a', '48k', mp3]);
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(mp3)], { type: 'audio/mpeg' }), 'narracao.mp3');
  fd.append('model', 'whisper-large-v3-turbo');
  fd.append('language', 'pt');
  fd.append('response_format', 'verbose_json');
  fd.append('timestamp_granularities[]', 'word');
  const res = await fetchRetry('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd }, { tries: 2, timeoutMs: 120000 });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(d.words)) throw new Error('Groq (tempos das palavras) ' + res.status + ': ' + JSON.stringify(d).slice(0, 200));
  return d.words.map((w) => ({ w: String(w.word).trim(), s: Number(w.start), e: Number(w.end) })).filter((w) => w.w);
}

const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

/**
 * Usa as palavras do ROTEIRO (texto certo, com pontuação) com os tempos da transcrição.
 * Alinha por proporção acumulada (robusto mesmo se a transcrição errar algumas palavras).
 */
function alignScript(scenes, asr, total) {
  const scriptWords = [];
  scenes.forEach((sc, i) => String(sc.text).split(/\s+/).filter(Boolean).forEach((w) => scriptWords.push({ w, scene: i })));
  const n = scriptWords.length;
  if (!asr || !asr.length) {
    // sem tempos: distribui pelo tamanho das palavras
    const weight = (w) => w.length + 2 + (/[.!?…]$/.test(w) ? 6 : /[,;:]$/.test(w) ? 3 : 0);
    const tw = scriptWords.reduce((a, x) => a + weight(x.w), 0) || 1;
    let t = 0.15;
    const usable = Math.max(1, total - 0.5);
    return scriptWords.map((x) => { const d = (weight(x.w) / tw) * usable; const r = { ...x, s: t, e: t + d }; t += d; return r; });
  }
  // casa palavra a palavra quando o texto bate; senão usa a posição proporcional
  const out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const target = norm(scriptWords[i].w);
    let k = -1;
    for (let look = j; look < Math.min(asr.length, j + 6); look++) if (norm(asr[look].w) === target) { k = look; break; }
    if (k < 0) k = Math.min(asr.length - 1, Math.round((i / n) * asr.length));
    j = Math.max(j, k + 1);
    out.push({ ...scriptWords[i], s: asr[k].s, e: asr[k].e });
  }
  for (let i = 1; i < out.length; i++) if (out[i].s < out[i - 1].s) out[i].s = out[i - 1].s; // nunca volta no tempo
  return out;
}

/** Início/fim de cada cena (encostadas: nunca sobra tempo vazio = nada de tela preta) */
function sceneTimes(words, nScenes, total) {
  const times = [];
  for (let i = 0; i < nScenes; i++) {
    const ws = words.filter((w) => w.scene === i);
    times.push({ start: ws.length ? ws[0].s : null, end: ws.length ? ws[ws.length - 1].e : null });
  }
  for (let i = 0; i < nScenes; i++) {
    if (times[i].start == null) times[i].start = i ? times[i - 1].end : 0;
    if (times[i].end == null) times[i].end = times[i].start + 1;
  }
  times[0].start = 0;
  for (let i = 0; i < nScenes - 1; i++) times[i].end = times[i + 1].start; // emenda
  times[nScenes - 1].end = total;
  return times.map((t) => ({ start: +t.start.toFixed(2), end: +Math.max(t.end, t.start + 0.8).toFixed(2) }));
}

/** Grupos de legenda (até 4 palavras, quebra no fim de frase) */
function captionGroups(words, per = 4) {
  const groups = [];
  let cur = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= per || /[.!?…:]$/.test(w.w)) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  return groups.map((g) => ({ s: g[0].s, e: g[g.length - 1].e, words: g.map((x) => ({ w: x.w, s: x.s, e: x.e })) }));
}

// ---------- 2) a Claude cria as cenas ----------
// Vídeo MISTO: animação feita em código + imagens IA. Nunca pode virar "slide de fotos".
const MIX_RULES = `
VÍDEO MISTO (ANIMAÇÃO + IMAGENS IA) — NÃO É SLIDESHOW:
- Intercale: no máximo 60% das cenas com imagem IA; as outras são ANIMAÇÃO pura em código (diagramas, esquemas, contagens, comparações, linhas do tempo) no mesmo clima/paleta das imagens.
- Toda cena com imagem IA é ANIMADA EM CAMADAS: movimento de câmera (push-in, pan, parallax de 2 planos usando a mesma imagem em escalas diferentes ou recortes com clip-path),
  MAIS pelo menos 2 elementos animados em código interagindo com a imagem (partículas, faíscas, fumaça/névoa em CSS, raios de luz, setas que se desenham apontando um detalhe,
  círculo de lupa ampliando um ponto, rótulos que surgem presos a partes da imagem, números que contam, brilho que percorre um objeto).
- Transições com movimento entre cenas (zoom para dentro de um detalhe que vira a próxima cena, wipe com forma, máscara circular), nunca troca seca de foto atrás de foto.
- A mesma imagem pode voltar em outra cena com outro enquadramento (zoom num detalhe), mas sempre com animação diferente.
`;
const MOTION_RULES = `
COMO FAZER AS CENAS (obrigatório):
- Palco de ${W}x${H} px (vídeo vertical). Cada cena é <section class="scene" data-start="S" data-end="E"> (use EXATAMENTE os tempos dados), position:absolute; inset:0.
- O KatCod mostra/esconde cada cena no tempo certo e coloca a LEGENDA por cima: deixe os ÚLTIMOS 260 px de baixo livres de texto importante.
- ANIMAÇÃO SÓ COM CSS @keyframes (nada de JavaScript, nada de transition). Toda animação de um elemento da cena deve usar
  animation-delay: calc(var(--s) + Xs)  (o --s é o início da cena, o KatCod define) e animation-fill-mode: both.
- Cada cena precisa de MOVIMENTO o tempo todo: um "zoom de câmera" lento no conteúdo (ex.: scale 1→1.07 durante a cena inteira) + entradas
  animadas dos elementos (cair/deslizar com leve rotação, aparecer polaroid, carimbo batendo com escala 1.4→1, texto datilografado com steps(),
  círculo de marcador se desenhando com stroke-dashoffset, linha do tempo crescendo, rota pontilhada no mapa, ficha sendo preenchida).
- Elementos desenhados com CSS/SVG ADEQUADOS AO NICHO do perfil (ex.: crimes: polaroid com fita, ficha, pasta, calendário com data circulada,
  recorte de jornal, carimbo, mapa com rota; culinária: ingredientes, utensílios, cartão de receita; finanças: gráficos e números animados;
  história: mapas, documentos, linha do tempo; ciência/infantil: átomos, planetas, setas, diagramas, laboratório, objetos do dia a dia, cores vivas). Fundo com clima e profundidade. Use fotos reais nos lugares certos.
- LETRAS LIMPAS: textos em cor sólida, sem textura, sem ruído e sem efeito gasto (textura só no fundo).
- Fotos: use as fornecidas (src exato), cada uma em no máximo 1 ou 2 cenas, nunca ampliada além do tamanho natural (use molduras).
- NÃO escreva créditos nem nomes de sites em cima das fotos (os créditos vão na legenda do post).
- Tipografia grande (títulos 54–90 px, apoio ≥ 26 px), poucas palavras na tela além da legenda.
- SISTEMA TIPOGRÁFICO (obrigatório): TÍTULOS em fonte condensada forte (Anton, Bebas Neue ou Oswald). TEXTO DE APOIO em fonte EDITORIAL: 'Libre Franklin' (padrão, estilo jornal digital) ou 'Source Serif 4'/'Newsreader' (quando o clima pedir serifa). Misture peso NORMAL com NEGRITO (<b> em 2–5 palavras-chave por bloco) — nunca o bloco todo em negrito nem todo em normal. PROIBIDO em texto corrido: Courier Prime, Special Elite, Poppins, Montserrat e Inter (máquina de escrever só em etiquetas curtas de até 4 palavras, no máximo 1 por slide). Texto de apoio com ≥ 26 px, entrelinha 1,3–1,4, cor sólida bem contrastada.
- EXCEÇÃO PÚBLICO INFANTIL (só quando o perfil for para crianças): títulos em 'Fredoka' (700) e texto de apoio em 'Nunito' (400 com <b> em 800), fontes arredondadas e amigáveis; o resto do sistema tipográfico continua valendo.
- Fotos: NUNCA escreva 'Foto:' nem nome de site em cima das fotos.

- Nenhuma cena vazia ou só com fundo: sempre um elemento principal visível. O ELEMENTO PRINCIPAL de cada cena precisa estar na tela
  já no começo da cena (animation-delay no máximo calc(var(--s) + 0.15s) e entrada de no máximo 0.4s); só os detalhes secundários entram depois.
  Nunca deixe a cena começar com a tela vazia esperando um elemento aparecer.
- Siga o clima/paleta das REFERÊNCIAS (imagens) e o prompt do perfil. Fontes disponíveis: FONTES_AQUI.
- Sem imagens externas (http), sem emojis.
`;

async function scenesHtml({ profile, script, times, photos, refImages = [], direction = '' }) {
  const imgList = photos.map((im, i) => `${i + 1}. src="${pathToFileURL(im.file).href}" (${im.width}x${im.height}, arquivo/título: "${im.title || im.query}"${im.news ? `, foto de notícia` : ''}${im.ai ? ', IMAGEM GERADA POR IA no tamanho exato do palco: use como imagem PRINCIPAL em tela cheia (object-fit:cover) na cena indicada, com movimento lento de câmera (push-in/pan/parallax); os textos vão em caixas por cima, sem cobrir o centro da ação' : ''})`).join('\n');
  const blocks = [];
  for (const r of refImages.slice(0, 3)) {
    let file = r;
    try {
      const small = path.join(require('os').tmpdir(), `nara-ref-${require('crypto').createHash('md5').update(r).digest('hex').slice(0, 10)}.jpg`);
      if (!fs.existsSync(small)) await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', r, '-vf', 'scale=900:900:force_original_aspect_ratio=decrease', '-q:v', '4', small]);
      file = small;
    } catch (_) {}
    blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(file).toString('base64') } });
  }
  blocks.push({
    type: 'text',
    text:
      `${profileBrief(profile)}\n${dateLine()}\n\n` +
      (refImages.length ? 'As imagens acima são REFERÊNCIAS visuais do perfil: copie o nível de acabamento, o clima e a paleta.\n' : '') +
      (profile.videoPrompt ? `PROMPT DO DONO PARA O VÍDEO (PRIORIDADE MÁXIMA: se conflitar com qualquer regra geral abaixo, o prompt do dono VENCE, exceto área segura, legibilidade e não escrever créditos nas fotos): ${profile.videoPrompt}\n` : '') +
      (direction ? `DIREÇÃO DE ARTE (se o exemplo for de outro universo, traduza a ideia para o nicho deste perfil): ${direction}\n` : '') +
      `\nTÍTULO: ${script.title}\nCENAS (narração e tempo em segundos):\n` +
      script.scenes.map((s, i) => `Cena ${i + 1} [${times[i].start}s → ${times[i].end}s]: "${s.text}"${s.visual ? ` (ideia: ${s.visual})` : ''}`).join('\n') +
      `\n\nFOTOS DISPONÍVEIS:\n${imgList || '(nenhuma — use só elementos desenhados)'}\n` +
      (photos.some((im) => im.ai) ? MIX_RULES : '') +
      MOTION_RULES.replace('FONTES_AQUI', design.fontNames()) +
      '\nEntregue UM documento HTML completo: <style> no <head> e, no <body>, <div id="stage"> (720x1280, position:relative, overflow:hidden, fundo escuro) com todas as <section class="scene">. ' +
      'Responda SOMENTE com o HTML, começando em <!doctype html>.',
  });
  const html = await llm.claudeAsk('Você é motion designer sênior de vídeos virais com acabamento de documentário de streaming. Cria cenas animadas em HTML/CSS e adapta o visual ao nicho e às referências de cada perfil.', blocks, { maxTokens: 32000 });
  const m = html.match(/<!doctype html>[\s\S]*<\/html>/i) || html.match(/<html[\s\S]*<\/html>/i);
  if (!m) throw new Error('A Claude não devolveu o HTML das cenas');
  return m[0];
}

// ---------- 3) camada do KatCod: controle do tempo, legenda e chamada final ----------
function overlay({ groups, sub, endT, endDur, logo, endText, cover = null, coverEnd = 0 }) {
  const capFont = fonts.resolve(sub.font || 'Anton', 'Anton Regular');
  const fam = (fonts.list().find((f) => f.name === capFont) || {}).family || 'Anton';
  const hl = sub.highlight || '#E53935';
  const logoTag = logo ? `<img id="nara-logo" src="${pathToFileURL(logo).href}">` : '';
  const coverTag = cover ? `<div id="nara-cover"><img src="${pathToFileURL(cover).href}"></div>` : '';
  return `
<style>
#stage .scene{display:none}
#nara-cap{position:absolute;left:40px;right:40px;bottom:120px;z-index:900;text-align:center;pointer-events:none}
#nara-cap .box{display:inline-block;background:rgba(10,10,10,.82);padding:10px 18px 8px;border-bottom:3px solid ${hl};box-shadow:0 8px 24px rgba(0,0,0,.5)}
#nara-cap span{display:inline-block;margin:0 .14em;font-family:"${fam}";font-size:46px;line-height:1.1;letter-spacing:.02em;text-transform:uppercase;color:#f2efe8;transition:none}
#nara-cap span.on{color:${hl}}
#nara-cap span.past{color:#f2efe8}
#nara-cap span.future{color:rgba(242,239,232,.62)}
#nara-cover{position:absolute;inset:0;z-index:980;overflow:hidden;background:#000}
#nara-cover img{width:100%;height:100%;object-fit:cover;transform-origin:50% 45%}
#nara-end{position:absolute;inset:0;z-index:950;display:none;align-items:center;justify-content:center;flex-direction:column;gap:28px;background:radial-gradient(circle at 50% 40%,rgba(30,30,30,.92),rgba(0,0,0,.97))}
#nara-end img{max-width:330px;max-height:330px;object-fit:contain}
#nara-end div{font-family:"${fam}";font-size:58px;color:#fff;text-transform:uppercase;text-align:center;padding:0 40px}
</style>
<div id="nara-cap"><div class="box"></div></div>
${coverTag}<div id="nara-end">${logoTag}<div>${String(endText || '').replace(/</g, '&lt;')}</div></div>
<script>
(function(){
  var groups=${JSON.stringify(groups)}, endT=${endT}, endDur=${endDur}, coverEnd=${coverEnd};
  var cov=document.getElementById('nara-cover'), covImg=cov?cov.querySelector('img'):null;
  var scenes=[].slice.call(document.querySelectorAll('#stage .scene'));
  scenes.forEach(function(sc){ sc.style.setProperty('--s', (parseFloat(sc.dataset.start)||0)+'s'); });
  var box=document.querySelector('#nara-cap .box'), cap=document.getElementById('nara-cap'), end=document.getElementById('nara-end');
  var lastG=-1;
  window.__naraSeek=function(t){
    // cenas: mostra a da vez (com 0,25 s de transição cruzada)
    scenes.forEach(function(sc,i){
      var s=parseFloat(sc.dataset.start)||0, e=parseFloat(sc.dataset.end)||0;
      var on=t>=s-0.001 && t<e+0.25 && t<endT+0.3;
      sc.style.display=on?'block':'none';
      sc.style.opacity = on ? (t>e ? Math.max(0,1-(t-e)/0.25) : 1) : 0;
      sc.style.zIndex = 10+i;
    });
    // animações CSS paradas exatamente no tempo t
    document.getAnimations().forEach(function(a){ try{ a.pause(); a.currentTime=t*1000; }catch(e){} });
    // legenda
    var g=-1; for(var i=0;i<groups.length;i++){ if(t>=groups[i].s-0.05 && t<=groups[i].e+0.35){ g=i; } }
    if(t>=endT || t<coverEnd) g=-1;
    // capa (1º quadro): leve zoom e some no fim
    if(cov){ var on=t<coverEnd; cov.style.display=on?'block':'none'; if(on){ cov.style.opacity=Math.min(1,(coverEnd-t)/0.25); covImg.style.transform='scale('+(1+0.05*t/coverEnd)+')'; } }
    if(g!==lastG){ lastG=g; box.innerHTML = g<0 ? '' : groups[g].words.map(function(w){return '<span>'+w.w.replace(/</g,'&lt;')+'</span>';}).join(' '); }
    cap.style.display = g<0 ? 'none' : 'block';
    if(g>=0){ var sp=box.children; groups[g].words.forEach(function(w,k){ sp[k].className = t>=w.s-0.03 && t<w.e+0.08 ? 'on' : (t>=w.e ? 'past':'future'); }); }
    // chamada final
    end.style.display = endDur>0 && t>=endT ? 'flex' : 'none';
    end.style.opacity = endDur>0 && t>=endT ? Math.min(1,(t-endT)/0.4) : 0;
  };
})();
</script>`;
}

// ---------- 4) renderização quadro a quadro ----------
// Desenha em 720x1280 e entrega em 720p (o dono preferiu vídeo mais leve; escala 1.5 = 1080x1920),
// e usa 2 páginas do navegador ao mesmo tempo (cada uma faz metade dos quadros).
// Cada parte usa o SEU PRÓPRIO navegador com uma única aba (duas abas no mesmo navegador = a de trás para de desenhar).
async function openPage(htmlFile) {
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({
    executablePath: design.EDGE,
    headless: true,
    protocolTimeout: 120000,
    args: ['--disable-gpu', '--no-sandbox', '--allow-file-access-from-files', '--hide-scrollbars', '--force-color-profile=srgb',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  const page = (await browser.pages())[0] || (await browser.newPage());
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);
  return { browser, page };
}

async function renderPart(htmlFile, from, to, fps, out, outW, outH, report) {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-vf', `scale=${outW}:${outH}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-maxrate', '3500k', '-bufsize', '7M', '-pix_fmt', 'yuv420p', '-profile:v', 'high', out], { windowsHide: true });
  let ffErr = '';
  ff.stderr.on('data', (d) => (ffErr += d));
  const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg: ' + ffErr.slice(-300))))));
  let cur = await openPage(htmlFile);
  try {
    for (let f = from; f < to; f++) {
      let jpg = null;
      // seguro: se um quadro travar, reabre o navegador e tenta de novo (até 3 vezes)
      for (let attempt = 0; attempt < 3 && !jpg; attempt++) {
        try {
          await cur.page.evaluate((t) => window.__naraSeek(t), f / fps);
          jpg = await Promise.race([
            cur.page.screenshot({ type: 'jpeg', quality: 92, clip: { x: 0, y: 0, width: W, height: H }, optimizeForSpeed: true }),
            new Promise((_, rej) => setTimeout(() => rej(new Error('quadro travou')), 30000)),
          ]);
        } catch (e) {
          logger.warn(`Quadro ${f}: ${e.message.slice(0, 80)} — reabrindo o navegador`);
          await cur.browser.close().catch(() => {});
          cur = await openPage(htmlFile);
        }
      }
      if (!jpg) throw new Error(`não consegui desenhar o quadro ${f}`);
      if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once('drain', r));
      report();
    }
    ff.stdin.end();
    await done;
  } finally {
    await cur.browser.close().catch(() => {});
    if (!ff.killed && ff.exitCode == null) { try { ff.stdin.end(); } catch (_) {} }
  }
}

async function renderFrames(htmlFile, total, out, fps = 24, scale = 1.5, workers = 2) {
  const frames = Math.ceil(total * fps);
  const outW = Math.round(W * scale), outH = Math.round(H * scale);
  let doneFrames = 0;
  const t0 = Date.now();
  let lastLog = 0;
  const report = () => {
    doneFrames++;
    if (doneFrames - lastLog >= fps * 10) {
      lastLog = doneFrames;
      logger.info(`Vídeo animado: ${Math.round((doneFrames / frames) * 100)}% (${((Date.now() - t0) / doneFrames).toFixed(0)} ms/quadro)`);
    }
  };
  const n = Math.max(1, Math.min(workers, Math.ceil(frames / (fps * 4))));
  const size = Math.ceil(frames / n);
  const parts = [];
  for (let i = 0; i < n; i++) parts.push({ from: i * size, to: Math.min(frames, (i + 1) * size), file: out.replace(/\.mp4$/, `_p${i}.mp4`) });
  await Promise.all(parts.map((pt) => renderPart(htmlFile, pt.from, pt.to, fps, pt.file, outW, outH, report)));
  if (parts.length === 1) { fs.renameSync(parts[0].file, out); return; }
  const list = out.replace(/\.mp4$/, '_partes.txt');
  fs.writeFileSync(list, parts.map((pt) => `file '${pt.file.replace(/\\/g, '/')}'`).join('\n'));
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out]);
  for (const pt of parts) fs.rmSync(pt.file, { force: true });
  fs.rmSync(list, { force: true });
}

/** Vídeo completo. Devolve o caminho do final.mp4 */
async function makeVideo({ dir, profile, script, audio, logo = null, refImages = [], music = null, onStep = () => {} }) {
  const total = parseFloat(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', audio]));
  onStep('Sincronizando palavras com a voz…');
  let asr = null;
  try { asr = await wordTimes(audio); } catch (e) { logger.warn('Tempos das palavras:', e.message); }
  const words = alignScript(script.scenes, asr, total);
  const times = sceneTimes(words, script.scenes.length, total);
  let aiPhotos = [];
  if (aiimages.enabled(profile) && profile.videoMode !== 'animacao') {
    let items = script.ai_images || [];
    if (!items.length) { // a IA esqueceu a lista: usa as ideias das cenas
      const step = Math.max(1, Math.round(script.scenes.length / 8));
      items = script.scenes.filter((_, i) => i % step === 0).map((s, i) => ({ scene: i * step + 1, prompt: `${script.title}: ${s.visual || s.text}` }));
    }
    try {
      aiPhotos = await aiimages.forContent(profile, items, path.join(dir, 'ia'), { width: W, height: H, max: 14, onStep });
    } catch (e) {
      if (profile.imageSource === 'ai') throw new Error('Imagens por IA: ' + e.message);
      logger.warn('Imagens IA:', e.message);
    }
  }
  let photos = aiPhotos;
  if (profile.imageSource !== 'ai' || !aiPhotos.length) {
    onStep('Buscando fotos reais…');
    const queries = [script.cover && script.cover.photo_query, ...(script.image_queries || []), ...script.scenes.map((s) => s.search)].filter(Boolean);
    photos = aiPhotos.concat(await design.gatherImages(queries, path.join(dir, 'fotos'), 2, Math.min(16, script.scenes.length + 4)));
  }
  // CAPA (pôster): foto principal do caso + chamada curta → 1º quadro do vídeo e capa do Reels
  let cover = null;
  const coverEnd = 1.6;
  if (script.cover && script.cover.title) {
    onStep(`Criando a capa: "${script.cover.title}"…`);
    try {
      cover = await design.coverPoster({ profile, cover: script.cover, photos, refImages, dir });
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', cover, '-q:v', '2', path.join(dir, 'capa.jpg')]);
    } catch (e) { logger.warn('Capa:', e.message); cover = null; }
  }
  if (cover) times[0].start = +Math.min(coverEnd, Math.max(0, times[0].end - 0.8)).toFixed(2);
  const direction = design.pickDirection(profile.id + ':video', profile);
  onStep(`Criando as cenas animadas (${photos.length} fotos, ${direction.split(':')[0]})…`);
  let html = await scenesHtml({ profile, script, times, photos, refImages, direction });
  const endDur = logo && profile.endCard !== false ? 2.6 : 0;
  const sub = { ...(profile.subtitle || {}) };
  const vivid = (hex) => { const h = hex.replace('#', ''); const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? ((mx - mn) / mx) * mx : 0; };
  const pal = (profile.palette || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).sort((a, b) => vivid(b) - vivid(a))[0];
  if (sub.auto !== false) sub.highlight = pal && vivid(pal) > 0.45 ? pal : '#E53935';
  const layer = overlay({ groups: captionGroups(words, 4), sub, endT: total + 0.1, endDur, logo, endText: profile.endCardText || 'Siga para mais', cover, coverEnd: cover ? coverEnd : 0 });
  html = html.replace('<head>', `<head><style>${design.fontFaceCss()}\nhtml,body{margin:0;padding:0;background:#000;overflow:hidden}</style>`).replace(/<\/body>/i, layer + '</body>');
  const htmlFile = path.join(dir, 'video.html');
  fs.writeFileSync(htmlFile, html);
  const vTotal = total + 0.1 + endDur;
  onStep(`Renderizando ${Math.ceil(vTotal * 24)} quadros (pode levar alguns minutos)…`);
  const visual = path.join(dir, 'animado.mp4');
  await renderFrames(htmlFile, vTotal, visual, 24, 1, 2); // 720x1280 (pedido do dono: mais leve para o Instagram)
  onStep('Juntando voz e música…');
  const final = path.join(dir, 'final.mp4');
  const args = ['-y', '-loglevel', 'error', '-i', visual, '-i', audio];
  let filter = `[1:a]apad=pad_dur=${(endDur + 0.5).toFixed(2)}[na]`;
  let a = '[na]';
  if (music) { args.push('-stream_loop', '-1', '-i', music); filter += `;[2:a]volume=0.09[m];[na][m]amix=inputs=2:duration=first:dropout_transition=0[a]`; a = '[a]'; }
  args.push('-filter_complex', filter, '-map', '0:v', '-map', a, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-shortest', '-movflags', '+faststart', final);
  await run('ffmpeg', args);
  fs.rmSync(visual, { force: true });
  return { file: final, credit: design.creditLine(html, photos) };
}

module.exports = { overlay, overlayForTest: ({ groups, total }) => overlay({ groups, sub: { font: "Anton", highlight: "#E53935" }, endT: total + 0.1, endDur: 0, logo: null, endText: "" }), makeVideo, wordTimes, alignScript, sceneTimes, captionGroups, renderFrames, W, H };

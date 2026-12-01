// EDIÇÃO de vídeo gravado pelo dono (ex.: ele falando para a câmera).
// Economia de tokens: a Claude NUNCA vê o vídeo em 4K. Ela recebe só:
//   - o TEXTO da fala com os tempos (transcrição do Groq, grátis/barato),
//   - 4 fotos pequenas (270 px) tiradas do vídeo, para saber onde está o rosto,
//   - a descrição do estilo do VÍDEO DE REFERÊNCIA (analisado UMA vez e guardado).
// Com isso ela cria uma camada TRANSPARENTE de animações (títulos, palavras-chave, setas, números, imagens IA em janelas,
// zoom de câmera). O KatCod desenha essa camada e junta por cima do vídeo original, entregando em 1080p.
// A resolução do vídeo (4K, 1080p…) não muda o gasto de tokens: só muda o tempo de processamento no PC.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const config = require('../config');
const llm = require('../ai/llm');
const design = require('./design');
const motion = require('./motion');
const aiimages = require('./aiimages');
const refs = require('./refs');
const { profileBrief } = require('../ai/writer');
const { run, ensureDir, readJSON, writeJSON, logger, DATA_DIR } = require('../util');

const VIDEO = /\.(mp4|mov|m4v|mkv|webm|avi)$/i;
const FPS = 30;
const CACHE = path.join(DATA_DIR, 'refcache-edicao.json');

// ---------- informações do arquivo ----------
async function probe(file) {
  const out = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', file]);
  const d = JSON.parse(out);
  const v = (d.streams || []).find((s) => s.codec_type === 'video');
  if (!v) throw new Error('O arquivo não tem vídeo');
  let rot = Number((v.tags && v.tags.rotate) || 0);
  for (const sd of v.side_data_list || []) if (sd.rotation != null) rot = Number(sd.rotation);
  const swap = Math.abs(rot) % 180 === 90;
  const w = swap ? v.height : v.width, h = swap ? v.width : v.height;
  return { width: w, height: h, duration: parseFloat(d.format.duration), hasAudio: (d.streams || []).some((s) => s.codec_type === 'audio') };
}

// ---------- cortes de silêncio (pela própria transcrição) ----------
function keepSegments(words, duration, cut) {
  if (!cut || !words.length) return [{ start: 0, end: duration }];
  const segs = [];
  let s = Math.max(0, words[0].s - 0.15);
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].s - words[i - 1].e;
    if (gap > 0.65) {
      segs.push({ start: s, end: Math.min(duration, words[i - 1].e + 0.2) });
      s = Math.max(0, words[i].s - 0.12);
    }
  }
  segs.push({ start: s, end: Math.min(duration, words[words.length - 1].e + 0.4) });
  return segs.filter((g) => g.end - g.start > 0.2).map((g) => ({ start: +g.start.toFixed(3), end: +g.end.toFixed(3) }));
}

/** tempo do vídeo original → tempo do vídeo editado (depois dos cortes) */
function remap(words, segs) {
  const out = [];
  let off = 0;
  const starts = segs.map((g) => { const o = off; off += g.end - g.start; return o; });
  for (const w of words) {
    const i = segs.findIndex((g) => w.s >= g.start - 0.05 && w.s <= g.end + 0.05);
    if (i < 0) continue;
    const g = segs[i];
    out.push({ ...w, s: +(starts[i] + Math.max(0, w.s - g.start)).toFixed(3), e: +(starts[i] + Math.min(g.end, w.e) - g.start).toFixed(3) });
  }
  return { words: out, total: off };
}

// ---------- vídeo base: cortes + enquadramento (1080x1920 ou 1920x1080) + voz tratada ----------
async function buildBase(src, info, segs, out, { vertical }) {
  const W = vertical ? 1080 : 1920, H = vertical ? 1920 : 1080;
  const parts = [];
  segs.forEach((g, i) => {
    parts.push(`[0:v]trim=start=${g.start}:end=${g.end},setpts=PTS-STARTPTS[v${i}]`);
    if (info.hasAudio) parts.push(`[0:a]atrim=start=${g.start}:end=${g.end},asetpts=PTS-STARTPTS[a${i}]`);
  });
  const n = segs.length;
  const concat = segs.map((_, i) => `[v${i}]${info.hasAudio ? `[a${i}]` : ''}`).join('') + `concat=n=${n}:v=1:a=${info.hasAudio ? 1 : 0}[cv]${info.hasAudio ? '[ca]' : ''}`;
  const frame = `[cv]scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},fps=${FPS},setsar=1,format=yuv420p[v]`;
  const voice = info.hasAudio ? ';[ca]highpass=f=80,afftdn=nf=-25,loudnorm=I=-15:TP=-1.5:LRA=11,aresample=48000[a]' : '';
  const args = ['-y', '-loglevel', 'error', '-i', src, '-filter_complex', [...parts, concat, frame].join(';') + voice, '-map', '[v]'];
  if (info.hasAudio) args.push('-map', '[a]', '-c:a', 'aac', '-b:a', '192k');
  args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-movflags', '+faststart', out);
  await run('ffmpeg', args);
  return { W, H };
}

async function stills(file, total, dir, n = 4) {
  const outs = [];
  for (let i = 0; i < n; i++) {
    const t = (total * (0.12 + (0.76 * i) / Math.max(1, n - 1))).toFixed(2);
    const f = path.join(dir, `quadro_${i + 1}.jpg`);
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', t, '-i', file, '-frames:v', '1', '-vf', 'scale=270:-2', '-q:v', '5', f]);
    outs.push({ file: f, t: Number(t) });
  }
  return outs;
}
const b64img = (f) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(f).toString('base64') } });

// ---------- vídeo de REFERÊNCIA de edição (analisado uma vez só) ----------
function refDir(p) {
  return ensureDir(path.join(refs.folders(p).root, 'Edicao'));
}
function refVideos(p) {
  const d = refDir(p);
  try { return fs.readdirSync(d).filter((f) => VIDEO.test(f)).map((f) => path.join(d, f)); } catch (_) { return []; }
}

async function refStyle(p) {
  const vids = refVideos(p);
  if (!vids.length) return '';
  const cache = readJSON(CACHE, {});
  const texts = [];
  for (const v of vids.slice(0, 2)) {
    const st = fs.statSync(v);
    const key = `${v}|${st.size}|${Math.round(st.mtimeMs)}`;
    if (!cache[key]) {
      // folha de contato: 8 quadros pequenos do vídeo de referência numa imagem só (1 imagem = poucos tokens)
      const tmp = ensureDir(path.join(require('os').tmpdir(), 'nara-ref-ed-' + crypto.createHash('md5').update(key).digest('hex').slice(0, 8)));
      const dur = parseFloat(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', v])) || 30;
      const sheet = path.join(tmp, 'folha.jpg');
      const step = Math.max(0.5, dur / 9);
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', v, '-vf', `fps=1/${step.toFixed(2)},scale=300:-2,tile=4x2:padding=6:color=white`, '-frames:v', '1', '-q:v', '4', sheet]);
      const sheet2 = path.join(tmp, 'folha2.jpg'); // trecho de 3 s em sequência rápida: mostra o ritmo das animações
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(Math.min(dur * 0.3, Math.max(0, dur - 4))), '-i', v, '-t', '3', '-vf', 'fps=3,scale=220:-2,tile=5x2:padding=4:color=white', '-frames:v', '1', '-q:v', '5', sheet2]);
      const s = await llm.claudeAsk(
        'Você é editor de vídeo sênior (Reels/TikTok) e descreve estilos de edição com precisão técnica.',
        [b64img(sheet), b64img(sheet2), { type: 'text', text:
          'A 1ª imagem tem 8 quadros espalhados de um VÍDEO DE REFERÊNCIA de edição; a 2ª, 10 quadros seguidos (3 s) do mesmo vídeo. ' +
          'Descreva em português, em tópicos curtos, COMO esse vídeo é editado, para outro editor repetir o ESTILO (não o conteúdo): ' +
          'legendas (posição, tamanho, caixa, cor de destaque, quantas palavras por vez), tipos de elementos animados por cima (títulos, palavras-chave, ícones, setas, números, listas, janelas com imagens, barras), ' +
          'onde ficam na tela em relação à pessoa, ritmo (a cada quantos segundos entra algo), zoom/cortes de câmera, transições, estilo gráfico (formas, cantos, sombras, contornos), sensação geral. ' +
          'NÃO cite marcas, logos, nomes nem as cores exatas do vídeo (serão trocadas pelas cores do perfil). Máximo 220 palavras.' }],
        { maxTokens: 3000, model: config.load().settings.claudeWriterModel }
      );
      cache[key] = s.trim();
      writeJSON(CACHE, cache);
      fs.rmSync(tmp, { recursive: true, force: true });
      logger.info(`Vídeo de referência de edição analisado: ${path.basename(v)}`);
    }
    texts.push(cache[key]);
  }
  return texts.join('\n---\n');
}

// ---------- título, legenda do post e capa (texto barato, modelo de escrita) ----------
async function meta(p, transcript, wantImages) {
  return llm.engineJSON(
    'Você é social media sênior. Escreve títulos, legendas e chamadas virais e fiéis ao que a pessoa falou.',
    `${profileBrief(p)}\n\nTRANSCRIÇÃO DO VÍDEO GRAVADO PELO DONO (com tempos em segundos):\n${transcript}\n\n` +
      'JSON: {"title":"título curto do vídeo","caption":"legenda do post (gancho na 1ª linha, 2–4 linhas, chamada para seguir)","hashtags":["#…","até 8"],' +
      '"cover":{"title":"chamada da capa, 2–5 palavras","highlight":"1 palavra da chamada para destacar"}' +
      (wantImages ? ',"ai_images":[{"at":segundos,"prompt":"descrição EM INGLÊS de uma imagem ilustrativa do que é dito naquele momento (sem pessoas reais, sem texto)"}] (2 a 4 imagens, nos momentos mais visuais)' : '') + '}',
    { maxTokens: 3000 }
  );
}

// ---------- a camada animada (Claude) ----------
const EDIT_RULES = (W, H) => `
REGRAS DA CAMADA DE EDIÇÃO (obrigatório):
- Você NÃO desenha o vídeo: cria só uma CAMADA TRANSPARENTE que vai POR CIMA da pessoa falando. Palco ${W}x${H} px.
  html, body e #stage com background: transparent. NUNCA pinte o fundo inteiro (a pessoa precisa aparecer o tempo todo).
- Veja as fotos do vídeo: NUNCA cubra o ROSTO da pessoa. Use as laterais, o topo, o espaço acima da cabeça e os cantos.
- Os ÚLTIMOS ${Math.round(H * 0.22)} px de baixo são da LEGENDA (o KatCod coloca): não ponha nada importante ali.
- Cada elemento fica numa <section class="scene" data-start="S" data-end="E"> (segundos do vídeo editado), position:absolute; inset:0; pointer-events:none.
  Pode haver momentos SEM nenhuma cena (só a pessoa). Ritmo: algo novo a cada 2–5 s, mais forte nos momentos-chave.
- ANIMAÇÃO SÓ COM CSS @keyframes; todo elemento usa animation-delay: calc(var(--s) + Xs) e animation-fill-mode: both (o --s é o início da cena).
  Entradas rápidas e elegantes (0,25–0,5 s, cubic-bezier suave): pop com leve escala, deslizar, desenhar traço (stroke-dashoffset), contar números.
- Elementos: PALAVRA-CHAVE grande da fala, títulos de tópico, listas que se montam, números que contam, setas/ícones em SVG traçado,
  marcadores e sublinhados que se desenham, janelas com as IMAGENS IA (cantos arredondados, sombra suave, entrando e saindo).
- Cores: use a PALETA DO PERFIL (ignore as cores da referência). Caixas com fundo sólido ou levemente translúcido para o texto ficar legível sobre o vídeo.
- Letras limpas (cor sólida, sem textura). Títulos em fonte forte; apoio legível ≥ 30 px. Sem emojis, sem imagens externas, sem JavaScript.
- ZOOM DE CÂMERA (corte seco "punch-in" nos momentos de ênfase): no fim do <body> coloque
  <script type="application/json" id="camera">[{"start":S,"end":E,"zoom":1.12}]</script> com 3 a 8 trechos (zoom entre 1.08 e 1.22, cada trecho 1,5–6 s), ou [] se não combinar.
`;

async function overlayHtml({ p, words, total, frames, style, images, W, H }) {
  // transcrição em frases com tempo (é tudo o que a Claude precisa "ouvir")
  const lines = [];
  let cur = [];
  for (const w of words) {
    cur.push(w);
    if (/[.!?…]$/.test(w.w) || cur.length >= 14) { lines.push(`[${cur[0].s.toFixed(1)}–${cur[cur.length - 1].e.toFixed(1)}] ${cur.map((x) => x.w).join(' ')}`); cur = []; }
  }
  if (cur.length) lines.push(`[${cur[0].s.toFixed(1)}–${cur[cur.length - 1].e.toFixed(1)}] ${cur.map((x) => x.w).join(' ')}`);
  const imgList = images.map((im, i) => `${i + 1}. src="${pathToFileURL(im.file).href}" (${im.width}x${im.height}) — mostrar perto de ${im.at}s: ${String(im.prompt || '').slice(0, 100)}`).join('\n');
  const blocks = frames.map((f) => b64img(f.file));
  blocks.push({ type: 'text', text:
    `${profileBrief(p)}\n\nAs ${frames.length} fotos acima são quadros do vídeo (em ${frames.map((f) => f.t.toFixed(0) + 's').join(', ')}): veja onde está a pessoa e o rosto.\n` +
    (style ? `ESTILO DE EDIÇÃO DO VÍDEO DE REFERÊNCIA (inspiração: repita o estilo e o ritmo, NÃO copie logos, nomes nem cores):\n${style}\n` : '') +
    (p.edit && p.edit.prompt ? `PROMPT DO DONO PARA A EDIÇÃO (PRIORIDADE MÁXIMA): ${p.edit.prompt}\n` : '') +
    `PALETA DO PERFIL: ${(p.palette || []).join(', ') || 'escolha uma paleta elegante para o nicho'}\n` +
    `\nFALA (vídeo editado, ${total.toFixed(1)} s):\n${lines.join('\n')}\n` +
    (imgList ? `\nIMAGENS IA DISPONÍVEIS (use cada uma uma vez, em janela, perto do tempo indicado):\n${imgList}\n` : '') +
    EDIT_RULES(W, H) + `Fontes disponíveis: ${design.fontNames()}.\n` +
    `Entregue UM documento HTML completo: <style> no <head>; no <body>, <div id="stage"> (${W}x${H}, position:relative, overflow:hidden, background:transparent) com as <section class="scene">, e o <script id="camera"> no fim. ` +
    'Responda SOMENTE com o HTML, começando em <!doctype html>.' });
  const html = await llm.claudeAsk('Você é editor de vídeo e motion designer sênior de Reels/TikTok (nível agência). Cria camadas de animação elegantes por cima de vídeos de pessoas falando.', blocks, { maxTokens: 24000 });
  const m = html.match(/<!doctype html>[\s\S]*<\/html>/i) || html.match(/<html[\s\S]*<\/html>/i);
  if (!m) throw new Error('A Claude não devolveu o HTML da edição');
  let camera = [];
  try {
    const c = m[0].match(/<script[^>]*id=["']camera["'][^>]*>([\s\S]*?)<\/script>/i);
    if (c) camera = JSON.parse(c[1]).filter((x) => x && x.end > x.start).map((x) => ({ start: +x.start, end: Math.min(+x.end, total), zoom: Math.max(1, Math.min(1.25, +x.zoom || 1.12)) })).slice(0, 12);
  } catch (_) {}
  return { html: m[0].replace(/<script[^>]*id=["']camera["'][\s\S]*?<\/script>/i, ''), camera };
}

// ---------- render da camada com transparência ----------
async function openPage(htmlFile, W, H, scale) {
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: design.EDGE, headless: true, protocolTimeout: 120000,
    args: ['--disable-gpu', '--no-sandbox', '--allow-file-access-from-files', '--hide-scrollbars', '--force-color-profile=srgb', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'] });
  const page = (await browser.pages())[0] || (await browser.newPage());
  await page.setViewport({ width: W, height: H, deviceScaleFactor: scale });
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);
  return { browser, page };
}

// cada quadro vira um PNG com transparência (camada/000001.png …) — o ffmpeg junta no fim
async function renderAlphaPart(htmlFile, from, to, outDir, W, H, scale, report) {
  let cur = await openPage(htmlFile, W, H, scale);
  try {
    for (let f = from; f < to; f++) {
      let png = null;
      for (let a = 0; a < 3 && !png; a++) {
        try {
          await cur.page.evaluate((t) => window.__naraSeek(t), f / FPS);
          png = await Promise.race([
            cur.page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: W, height: H }, optimizeForSpeed: true }),
            new Promise((_, rej) => setTimeout(() => rej(new Error('quadro travou')), 30000)),
          ]);
        } catch (e) {
          logger.warn(`Edição, quadro ${f}: ${e.message.slice(0, 80)} — reabrindo o navegador`);
          await cur.browser.close().catch(() => {});
          cur = await openPage(htmlFile, W, H, scale);
        }
      }
      if (!png) throw new Error(`não consegui desenhar o quadro ${f}`);
      fs.writeFileSync(path.join(outDir, String(f + 1).padStart(6, '0') + '.png'), png);
      report();
    }
  } finally {
    await cur.browser.close().catch(() => {});
  }
}

async function renderAlpha(htmlFile, total, outDir, W, H, scale, onStep) {
  fs.rmSync(outDir, { recursive: true, force: true });
  ensureDir(outDir);
  const frames = Math.ceil(total * FPS);
  const n = Math.max(1, Math.min(2, Math.ceil(frames / (FPS * 4))));
  const size = Math.ceil(frames / n);
  let doneF = 0, last = 0;
  const t0 = Date.now();
  const report = () => {
    doneF++;
    if (doneF - last >= FPS * 10) { last = doneF; onStep(`Desenhando as animações: ${Math.round((doneF / frames) * 100)}% (${((Date.now() - t0) / doneF).toFixed(0)} ms/quadro)…`); }
  };
  const parts = [];
  for (let i = 0; i < n; i++) parts.push({ from: i * size, to: Math.min(frames, (i + 1) * size) });
  await Promise.all(parts.map((pt) => renderAlphaPart(htmlFile, pt.from, pt.to, outDir, W, H, scale, report)));
}

/** zoom "punch-in" nos trechos escolhidos (expressão do ffmpeg por tempo) */
function zoomExpr(camera) {
  if (!camera.length) return '';
  let z = '1';
  for (const c of camera.slice().reverse()) z = `if(between(it,${c.start.toFixed(2)},${c.end.toFixed(2)}),${c.zoom.toFixed(3)},${z})`;
  return z;
}

/**
 * Edita o vídeo. Devolve { file, capa, meta, words }
 * opts: { cutSilences, music (arquivo|null), vertical }
 */
async function editVideo({ src, dir, profile: p, logo = null, music = null, onStep = () => {} }) {
  const o = { cutSilences: true, aiImages: true, ...(p.edit || {}) };
  ensureDir(dir);
  onStep('Lendo o vídeo…');
  const info = await probe(src);
  const vertical = (p.edit && p.edit.format) === 'auto' ? info.height >= info.width : true;
  onStep('Ouvindo a fala (transcrição com o tempo de cada palavra)…');
  const asr = await motion.wordTimes(src);
  if (!asr || !asr.length) throw new Error('Não consegui ouvir a fala do vídeo (confira a chave do Groq em Ajustes)');
  const segs = keepSegments(asr, info.duration, o.cutSilences !== false);
  const { words, total } = remap(asr, segs);
  const cutSecs = info.duration - total;
  onStep(`Cortando silêncios (${cutSecs > 0.5 ? `-${cutSecs.toFixed(1)} s` : 'nada a cortar'}) e enquadrando em ${vertical ? '1080x1920' : '1920x1080'}…`);
  const base = path.join(dir, 'base.mp4');
  const { W: OW, H: OH } = await buildBase(src, info, segs, base, { vertical });
  const W = vertical ? 720 : 1280, H = vertical ? 1280 : 720, scale = OW / W;

  const transcript = words.map((w) => w.w).join(' ').slice(0, 9000);
  const timed = [];
  for (let i = 0; i < words.length; i += 12) timed.push(`[${words[i].s.toFixed(1)}s] ${words.slice(i, i + 12).map((x) => x.w).join(' ')}`);
  onStep('Escrevendo título, legenda e capa…');
  const wantImages = o.aiImages !== false && aiimages.falKey() && p.imageSource !== 'web';
  const m = await meta(p, timed.join('\n'), wantImages);
  let images = [];
  if (wantImages && Array.isArray(m.ai_images) && m.ai_images.length) {
    try {
      const items = m.ai_images.slice(0, 4).map((x) => ({ prompt: x.prompt, at: Number(x.at) || 0 }));
      const got = await aiimages.forContent(p, items, path.join(dir, 'ia'), { width: 720, height: 720, max: 4, onStep });
      images = got.map((g, i) => ({ ...g, at: items[i] ? items[i].at : 0, prompt: items[i] ? items[i].prompt : '' }));
    } catch (e) { logger.warn('Imagens IA da edição:', e.message); }
  }
  const frames = await stills(base, total, dir, 4);
  onStep('Estudando o vídeo de referência…');
  let style = '';
  try { style = await refStyle(p); } catch (e) { logger.warn('Referência de edição:', e.message); }

  // capa-pôster com a própria pessoa (1º quadro e capa do Reels) — só no vertical
  let cover = null;
  const coverEnd = 1.4;
  if (vertical && m.cover && m.cover.title) {
    onStep(`Criando a capa: "${m.cover.title}"…`);
    try {
      const big = path.join(dir, 'capa_foto.jpg');
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String((total * 0.35).toFixed(2)), '-i', base, '-frames:v', '1', '-q:v', '2', big]);
      cover = await design.coverPoster({ profile: p, cover: m.cover, photos: [{ file: big, width: OW, height: OH, title: 'a pessoa do vídeo (apresentador do perfil)' }], refImages: [], dir });
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', cover, '-q:v', '2', path.join(dir, 'capa.jpg')]);
    } catch (e) { logger.warn('Capa da edição:', e.message); cover = null; }
  }

  onStep('Criando as animações por cima do vídeo…');
  const ov = await overlayHtml({ p, words, total, frames, style, images, W, H });
  const endDur = logo && p.endCard !== false ? 2.4 : 0;
  const sub = { ...(p.subtitle || {}) };
  const pal = (p.palette || []).find((c) => /^#[0-9a-f]{6}$/i.test(c) && !/^#(0|1|2)/i.test(c));
  if (sub.auto !== false) sub.highlight = pal || '#FFD400';
  const layer = motion.overlay({ groups: motion.captionGroups(words, 3), sub, endT: total + 0.05, endDur, logo, endText: p.endCardText || 'Siga para mais', cover, coverEnd: cover ? coverEnd : 0 });
  let html = ov.html
    .replace('<head>', `<head><style>${design.fontFaceCss()}\nhtml,body{margin:0;padding:0;background:transparent!important;overflow:hidden}#stage{background:transparent!important}</style>`)
    .replace(/<\/body>/i, layer + '</body>');
  if (!vertical) html = html.replace('#nara-cap{position:absolute;left:40px;right:40px;bottom:120px', '#nara-cap{position:absolute;left:80px;right:80px;bottom:60px');
  const htmlFile = path.join(dir, 'edicao.html');
  fs.writeFileSync(htmlFile, html);
  const job = { vTotal: total + 0.05 + endDur, endDur, camera: ov.camera, W, H, OW, OH, scale, hasAudio: info.hasAudio };
  fs.writeFileSync(path.join(dir, 'edicao.json'), JSON.stringify(job)); // permite refazer só a montagem sem chamar a Claude de novo
  const final = await compose({ dir, base, htmlFile, music, onStep, ...job });
  return { file: final, meta: m, cut: cutSecs, total: job.vTotal };
}

/** Desenha a camada de animação e junta com o vídeo base (não usa a Claude) */
async function compose({ dir, base, htmlFile, music = null, onStep = () => {}, vTotal, endDur, camera, W, H, OW, OH, scale, hasAudio }) {
  onStep(`Desenhando as animações (${Math.ceil(vTotal * FPS)} quadros)…`);
  const layerDir = path.join(dir, 'camada');
  await renderAlpha(htmlFile, vTotal, layerDir, W, H, scale, onStep);

  onStep('Juntando vídeo, animações, voz e música (1080p)…');
  const final = path.join(dir, 'final.mp4');
  const info = { hasAudio };
  const z = zoomExpr(camera || []);
  const args = ['-y', '-loglevel', 'error', '-i', base, '-framerate', String(FPS), '-i', path.join(layerDir, '%06d.png')];
  let vf = `[0:v]tpad=stop_mode=clone:stop_duration=${(endDur + 0.1).toFixed(2)}`;
  if (z) vf += `,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2.4-(ih/zoom/2.4)':d=1:s=${OW}x${OH}:fps=${FPS}`;
  vf += '[bv];[1:v]format=rgba[ol];[bv][ol]overlay=0:0:format=auto:eof_action=pass,format=yuv420p[v]';
  let af = '';
  let amap = null;
  if (info.hasAudio) {
    af = `;[0:a]apad=pad_dur=${(endDur + 0.3).toFixed(2)}[va]`;
    amap = '[va]';
    if (music) { args.push('-stream_loop', '-1', '-i', music); af += `;[2:a]volume=0.07[mu];[va][mu]amix=inputs=2:duration=first:dropout_transition=0[am]`; amap = '[am]'; }
  }
  args.push('-filter_complex', vf + af, '-map', '[v]');
  if (amap) args.push('-map', amap, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000');
  args.push('-t', vTotal.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-maxrate', '9M', '-bufsize', '18M', '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-movflags', '+faststart', final);
  await run('ffmpeg', args);
  fs.rmSync(layerDir, { recursive: true, force: true });
  return final;
}

// ---------- pasta de gravações (o dono só joga o arquivo lá) ----------
function inboxDir(p) {
  refs.folders(p); // garante p.refFolder (nome da pasta do perfil)
  const root = config.load().settings.recordingsRoot || path.resolve(require('../util').ROOT, '..', '..', 'Gravacoes');
  return ensureDir(path.join(root, p.refFolder));
}
const SEEN = path.join(DATA_DIR, 'gravacoes.json');
/** arquivos novos e já completos (tamanho parado há 1 min) */
function pendingRecordings(p) {
  const dir = inboxDir(p);
  const seen = readJSON(SEEN, {});
  const out = [];
  for (const f of fs.readdirSync(dir)) {
    if (!VIDEO.test(f)) continue;
    const abs = path.join(dir, f);
    const st = fs.statSync(abs);
    const key = `${abs}|${st.size}`;
    if (seen[key]) continue;
    if (Date.now() - st.mtimeMs < 60000) continue; // ainda copiando
    out.push({ file: abs, key, name: f, size: st.size });
  }
  return out;
}
function markSeen(key, jobId) {
  const seen = readJSON(SEEN, {});
  seen[key] = jobId;
  writeJSON(SEEN, seen);
}
function listRecordings(p) {
  const dir = inboxDir(p);
  const seen = readJSON(SEEN, {});
  return {
    dir,
    refDir: refDir(p),
    refs: refVideos(p).map((f) => path.basename(f)),
    files: fs.readdirSync(dir).filter((f) => VIDEO.test(f)).map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, at: st.mtime.toISOString(), job: seen[`${path.join(dir, f)}|${st.size}`] || '' };
    }),
  };
}

module.exports = { editVideo, compose, probe, keepSegments, remap, refStyle, refDir, refVideos, inboxDir, pendingRecordings, markSeen, listRecordings, VIDEO };

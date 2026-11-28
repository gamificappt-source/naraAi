// Motor de VÍDEO animado da Nara (padrão "motion design"):
//  1) tempos exatos de cada palavra da narração (Groq Whisper)
//  2) a Claude cria as cenas animadas em HTML/CSS (polaroids, fichas, mapas, carimbos…), cada uma no tempo da fala
//  3) a Nara põe por cima a legenda sincronizada palavra por palavra (e a chamada final com a logo)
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
const MOTION_RULES = `
COMO FAZER AS CENAS (obrigatório):
- Palco de ${W}x${H} px (vídeo vertical). Cada cena é <section class="scene" data-start="S" data-end="E"> (use EXATAMENTE os tempos dados), position:absolute; inset:0.
- A Nara mostra/esconde cada cena no tempo certo e coloca a LEGENDA por cima: deixe os ÚLTIMOS 260 px de baixo livres de texto importante.
- ANIMAÇÃO SÓ COM CSS @keyframes (nada de JavaScript, nada de transition). Toda animação de um elemento da cena deve usar
  animation-delay: calc(var(--s) + Xs)  (o --s é o início da cena, a Nara define) e animation-fill-mode: both.
- Cada cena precisa de MOVIMENTO o tempo todo: um "zoom de câmera" lento no conteúdo (ex.: scale 1→1.07 durante a cena inteira) + entradas
  animadas dos elementos (cair/deslizar com leve rotação, aparecer polaroid, carimbo batendo com escala 1.4→1, texto datilografado com steps(),
  círculo de marcador se desenhando com stroke-dashoffset, linha do tempo crescendo, rota pontilhada no mapa, ficha sendo preenchida).
- Elementos desenhados com CSS/SVG: polaroid com fita, ficha/arquivo, pasta, calendário com data circulada, recorte de jornal, carimbo,
  mapa esquemático com rota, linha do tempo, luz de spot, papel envelhecido, fundo escuro com vinheta. Use fotos reais nos lugares certos.
- Fotos: use as fornecidas (src exato), cada uma em no máximo 1 ou 2 cenas, nunca ampliada além do tamanho natural (use molduras).
- Fotos marcadas com CRÉDITO DE NOTÍCIA: coloque sempre, pequeno (13–16 px), discreto, no canto inferior da própria foto, o texto 'Foto: NOME' (ex.: 'Foto: g1'). Fotos da Wikimedia não precisam de crédito.
- Tipografia grande (títulos 54–90 px, apoio ≥ 26 px), poucas palavras na tela além da legenda.
- Nenhuma cena vazia ou só com fundo: sempre um elemento principal visível.
- Siga o clima/paleta das REFERÊNCIAS (imagens) e o prompt do perfil. Fontes disponíveis: FONTES_AQUI.
- Sem imagens externas (http), sem emojis.
`;

async function scenesHtml({ profile, script, times, photos, refImages = [], direction = '' }) {
  const imgList = photos.map((im, i) => `${i + 1}. src="${pathToFileURL(im.file).href}" (${im.width}x${im.height}, arquivo/título: "${im.title || im.query}"${im.news ? `, CRÉDITO DE NOTÍCIA: ${im.credit}` : ''})`).join('\n');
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
      (profile.videoPrompt ? `PROMPT PADRÃO DO VÍDEO (siga): ${profile.videoPrompt}\n` : '') +
      (direction ? `DIREÇÃO DE ARTE: ${direction}\n` : '') +
      `\nTÍTULO: ${script.title}\nCENAS (narração e tempo em segundos):\n` +
      script.scenes.map((s, i) => `Cena ${i + 1} [${times[i].start}s → ${times[i].end}s]: "${s.text}"${s.visual ? ` (ideia: ${s.visual})` : ''}`).join('\n') +
      `\n\nFOTOS DISPONÍVEIS:\n${imgList || '(nenhuma — use só elementos desenhados)'}\n` +
      MOTION_RULES.replace('FONTES_AQUI', design.fontNames()) +
      '\nEntregue UM documento HTML completo: <style> no <head> e, no <body>, <div id="stage"> (720x1280, position:relative, overflow:hidden, fundo escuro) com todas as <section class="scene">. ' +
      'Responda SOMENTE com o HTML, começando em <!doctype html>.',
  });
  const html = await llm.claudeAsk('Você é motion designer sênior de vídeos documentais virais (estilo true crime). Cria cenas animadas em HTML/CSS com acabamento profissional.', blocks, { maxTokens: 32000 });
  const m = html.match(/<!doctype html>[\s\S]*<\/html>/i) || html.match(/<html[\s\S]*<\/html>/i);
  if (!m) throw new Error('A Claude não devolveu o HTML das cenas');
  return m[0];
}

// ---------- 3) camada da Nara: controle do tempo, legenda e chamada final ----------
function overlay({ groups, sub, endT, endDur, logo, endText }) {
  const capFont = fonts.resolve(sub.font || 'Anton', 'Anton Regular');
  const fam = (fonts.list().find((f) => f.name === capFont) || {}).family || 'Anton';
  const hl = sub.highlight || '#E53935';
  const logoTag = logo ? `<img id="nara-logo" src="${pathToFileURL(logo).href}">` : '';
  return `
<style>
#stage .scene{display:none}
#nara-cap{position:absolute;left:40px;right:40px;bottom:120px;z-index:900;text-align:center;pointer-events:none}
#nara-cap .box{display:inline-block;background:rgba(10,10,10,.82);padding:10px 18px 8px;border-bottom:3px solid ${hl};box-shadow:0 8px 24px rgba(0,0,0,.5)}
#nara-cap span{font-family:"${fam}";font-size:44px;line-height:1.08;letter-spacing:.02em;text-transform:uppercase;color:#f2efe8;transition:none}
#nara-cap span.on{color:${hl}}
#nara-cap span.past{color:#f2efe8}
#nara-cap span.future{color:rgba(242,239,232,.45)}
#nara-end{position:absolute;inset:0;z-index:950;display:none;align-items:center;justify-content:center;flex-direction:column;gap:28px;background:radial-gradient(circle at 50% 40%,rgba(30,30,30,.92),rgba(0,0,0,.97))}
#nara-end img{max-width:330px;max-height:330px;object-fit:contain}
#nara-end div{font-family:"${fam}";font-size:58px;color:#fff;text-transform:uppercase;text-align:center;padding:0 40px}
</style>
<div id="nara-cap"><div class="box"></div></div>
<div id="nara-end">${logoTag}<div>${String(endText || '').replace(/</g, '&lt;')}</div></div>
<script>
(function(){
  var groups=${JSON.stringify(groups)}, endT=${endT}, endDur=${endDur};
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
    if(t>=endT) g=-1;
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
async function renderFrames(htmlFile, total, out, fps = 24, scale = 1.5) {
  const b = await design.browser();
  const page = await b.newPage();
  const w = Math.round(W * scale), h = Math.round(H * scale);
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-vf', `scale=${w}:${h}`, out], { windowsHide: true });
  let ffErr = '';
  ff.stderr.on('data', (d) => (ffErr += d));
  const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg: ' + ffErr.slice(-300))))));
  try {
    await page.setViewport({ width: W, height: H, deviceScaleFactor: scale });
    await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load', timeout: 120000 });
    await page.evaluate(() => document.fonts.ready);
    const frames = Math.ceil(total * fps);
    const t0 = Date.now();
    for (let f = 0; f < frames; f++) {
      await page.evaluate((t) => window.__naraSeek(t), f / fps);
      const jpg = await page.screenshot({ type: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: W, height: H } });
      if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once('drain', r));
      if (f && f % (fps * 10) === 0) logger.info(`Vídeo animado: ${Math.round((f / frames) * 100)}% (${((Date.now() - t0) / f).toFixed(0)} ms/quadro)`);
    }
    ff.stdin.end();
    await done;
  } finally {
    await page.close().catch(() => {});
  }
}

/** Vídeo completo. Devolve o caminho do final.mp4 */
async function makeVideo({ dir, profile, script, audio, logo = null, refImages = [], music = null, onStep = () => {} }) {
  const total = parseFloat(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', audio]));
  onStep('Sincronizando palavras com a voz…');
  let asr = null;
  try { asr = await wordTimes(audio); } catch (e) { logger.warn('Tempos das palavras:', e.message); }
  const words = alignScript(script.scenes, asr, total);
  const times = sceneTimes(words, script.scenes.length, total);
  onStep('Buscando fotos reais…');
  const queries = [...(script.image_queries || []), ...script.scenes.map((s) => s.search)].filter(Boolean);
  const photos = await design.gatherImages(queries, path.join(dir, 'fotos'), 2, Math.min(16, script.scenes.length + 4));
  const direction = design.pickDirection(profile.id + ':video');
  onStep(`Criando as cenas animadas (${photos.length} fotos, ${direction.split(':')[0]})…`);
  let html = await scenesHtml({ profile, script, times, photos, refImages, direction });
  const endDur = logo && profile.endCard !== false ? 2.6 : 0;
  const sub = { ...(profile.subtitle || {}) };
  const pal = (profile.palette || []).find((c) => /^#[0-9a-f]{6}$/i.test(c) && c.toLowerCase() !== '#ffffff');
  if (!sub.highlight || sub.auto !== false) sub.highlight = '#E53935';
  if (pal && sub.auto !== false) sub.highlight = pal;
  const layer = overlay({ groups: captionGroups(words, 4), sub, endT: total + 0.1, endDur, logo, endText: profile.endCardText || 'Siga para mais' });
  html = html.replace('<head>', `<head><style>${design.fontFaceCss()}\nhtml,body{margin:0;padding:0;background:#000;overflow:hidden}</style>`).replace(/<\/body>/i, layer + '</body>');
  const htmlFile = path.join(dir, 'video.html');
  fs.writeFileSync(htmlFile, html);
  const vTotal = total + 0.1 + endDur;
  onStep(`Renderizando ${Math.ceil(vTotal * 24)} quadros (pode levar alguns minutos)…`);
  const visual = path.join(dir, 'animado.mp4');
  await renderFrames(htmlFile, vTotal, visual, 24, profile.videoFormat === 'long' ? 1.5 : 1.5);
  onStep('Juntando voz e música…');
  const final = path.join(dir, 'final.mp4');
  const args = ['-y', '-loglevel', 'error', '-i', visual, '-i', audio];
  let filter = `[1:a]apad=pad_dur=${(endDur + 0.5).toFixed(2)}[na]`;
  let a = '[na]';
  if (music) { args.push('-stream_loop', '-1', '-i', music); filter += `;[2:a]volume=0.09[m];[na][m]amix=inputs=2:duration=first:dropout_transition=0[a]`; a = '[a]'; }
  args.push('-filter_complex', filter, '-map', '0:v', '-map', a, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-shortest', '-movflags', '+faststart', final);
  await run('ffmpeg', args);
  fs.rmSync(visual, { force: true });
  return final;
}

module.exports = { makeVideo, wordTimes, alignScript, sceneTimes, captionGroups, renderFrames, W, H };

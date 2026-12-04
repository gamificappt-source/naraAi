// Imagens por IA (fal.ai) — modelo padrão: Z-Image Turbo (rápido e barato, ~US$ 0,005 por imagem de vídeo)
// Só a IMAGEM: textos, títulos e legendas são colocados depois pelo KatCod (nunca escritos pela IA na imagem).
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { fetchRetry, ensureDir, logger, DATA_DIR } = require('../util');

const NO_TEXT = 'no text, no letters, no words, no watermark, no logo, no captions';

function falKey() {
  return String(config.load().settings.falKey || '').trim();
}
function enabled(profile) {
  return !!falKey() && ['ai', 'mix'].includes(String(profile && profile.imageSource || 'web'));
}

/** Vale para um tipo de conteúdo? Vídeo: "Só IA" (videoMode ia) liga sozinho; "Mesclar" (misto) precisa da fonte ai/mix. */
function enabledFor(profile, unit) {
  if (unit !== 'scene') return enabled(profile);
  const mode = profile && profile.videoMode;
  if (mode === 'ia') return !!falKey();
  return enabled(profile) && mode !== 'animacao';
}

/** Gera UMA imagem e salva em arquivo. Devolve {file,width,height,title,query,ai:true} */
async function generate(prompt, { width = 720, height = 1280, file, style = '' } = {}) {
  const k = falKey();
  if (!k) throw new Error('Chave da fal.ai não configurada (Ajustes → Imagens por IA)');
  const s = config.load().settings;
  const model = s.falModel || 'fal-ai/z-image/turbo';
  const full = [style, prompt, NO_TEXT].filter(Boolean).join('. ');
  const res = await fetchRetry(`https://fal.run/${model}`, {
    method: 'POST',
    headers: { Authorization: 'Key ' + k, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: full.slice(0, 3500), image_size: { width, height }, num_images: 1, output_format: 'jpeg', enable_safety_checker: true }),
  }, { timeoutMs: 180000, tries: 3, retryOn: [429, 500, 502, 503, 504] });
  const d = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) throw new Error('Chave da fal.ai inválida ou sem permissão');
  if (!res.ok || !d.images || !d.images[0]) throw new Error(`fal.ai ${res.status}: ${JSON.stringify(d.detail || d).slice(0, 200)}`);
  const img = await fetchRetry(d.images[0].url, {}, { timeoutMs: 60000, tries: 3 });
  const buf = Buffer.from(await img.arrayBuffer());
  file = file || path.join(ensureDir(path.join(DATA_DIR, 'ia-imagens')), `ia_${Date.now()}.jpg`);
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, buf);
  return { file, width: d.images[0].width || width, height: d.images[0].height || height, title: prompt.slice(0, 120), query: prompt.slice(0, 80), ai: true, credit: '' };
}

/**
 * Gera as imagens pedidas pelo roteiro/carrossel (lista de {prompt, scene|slide}), 3 de cada vez.
 * Falha de uma imagem não derruba o post (ela só fica de fora); se TODAS falharem, avisa.
 */
async function forContent(profile, items, dir, { width, height, max = 8, onStep = () => {} } = {}) {
  const list = (items || []).filter((x) => x && (x.prompt || typeof x === 'string')).slice(0, max)
    .map((x) => (typeof x === 'string' ? { prompt: x } : x));
  if (!list.length) return [];
  ensureDir(dir);
  const style = profile.imagePrompt || '';
  const out = new Array(list.length).fill(null);
  let done = 0;
  onStep(`Gerando ${list.length} imagens por IA…`);
  let i = 0;
  const worker = async () => {
    while (i < list.length) {
      const n = i++;
      try {
        const r = await generate(list[n].prompt, { width, height, style, file: path.join(dir, `ia_${String(n + 1).padStart(2, '0')}.jpg`) });
        const where = list[n].scene ? `cena ${list[n].scene}` : list[n].slide ? `slide ${list[n].slide}` : '';
        out[n] = { ...r, title: `IMAGEM IA${where ? ' para a ' + where : ''}: ${list[n].prompt.slice(0, 140)}` };
      } catch (e) {
        logger.warn('Imagem IA:', e.message);
        if (/inválida|não configurada/.test(e.message)) throw e;
      }
      done++;
      onStep(`Gerando imagens por IA (${done}/${list.length})…`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  const ok = out.filter(Boolean);
  if (!ok.length) throw new Error('Nenhuma imagem por IA foi gerada');
  logger.info(`Imagens IA: ${ok.length}/${list.length} geradas`);
  return ok;
}


// ---------- MODO PERSONAGENS: elenco fixo + ilustrações no traço da referência ----------
// Modelo de edição com imagens de referência (mantém o estilo e os mesmos personagens em todas as cenas).
const dataUrl = (f) => 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64');
async function edit(prompt, images, file, { aspect = '9:16' } = {}) {
  const k = falKey();
  if (!k) throw new Error('Chave da fal.ai não configurada (Ajustes → Imagens por IA)');
  const model = config.load().settings.falEditModel || 'fal-ai/nano-banana/edit';
  const res = await fetchRetry(`https://fal.run/${model}`, {
    method: 'POST',
    headers: { Authorization: 'Key ' + k, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: String(prompt).slice(0, 4000), image_urls: images.map(dataUrl), num_images: 1, output_format: 'jpeg', aspect_ratio: aspect }),
  }, { timeoutMs: 180000, tries: 3, retryOn: [429, 500, 502, 503, 504] });
  const d = await res.json().catch(() => ({}));
  if (res.status === 401 || res.status === 403) throw new Error('Chave da fal.ai inválida ou sem permissão');
  if (!res.ok || !d.images || !d.images[0]) throw new Error(`fal.ai ${res.status}: ${JSON.stringify(d.detail || d).slice(0, 200)}`);
  const img = await fetchRetry(d.images[0].url, {}, { timeoutMs: 60000, tries: 3 });
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, Buffer.from(await img.arrayBuffer()));
  return { file, width: d.images[0].width || 768, height: d.images[0].height || 1344 };
}

/** Elenco (folha de personagens) + 1 ilustração por cena + variações de expressão. Devolve fotos para as cenas. */
async function castScenes(script, styleFrames, dir, { onStep = () => {} } = {}) {
  ensureDir(dir);
  if (!styleFrames.length) throw new Error('O modo Personagens precisa de um vídeo ou imagem de referência no perfil');
  const cast = (script.cast || []).filter((c) => c && c.id && c.look).slice(0, 5);
  const STYLE = 'Use EXACTLY the art style of the reference image(s): same line weight, outline, shading, colour treatment, character proportions and face design. FULL-BLEED vertical 9:16 illustration: the scene (background, floor, walls, sky) fills the ENTIRE frame edge to edge, never a white or empty background, never a border, frame, vignette box or margin. Full bodies with correct proportions, feet on the ground, no text, no letters, no logos.';
  let sheet = null;
  if (cast.length) {
    onStep('Desenhando o elenco no estilo da referência…');
    try {
      sheet = (await edit(`${STYLE}\nCHARACTER MODEL SHEET (this one image may have a plain light background): draw each character standing side by side, full body, front view, clearly different from each other, in this order: ` +
        cast.map((c, i) => `${i + 1}) ${c.id}: ${c.look}`).join('; ') + '.', styleFrames.slice(0, 2), path.join(dir, 'elenco.jpg'))).file;
    } catch (e) { logger.warn('Elenco:', e.message); }
  }
  const castTxt = cast.map((c) => `[${c.id}] = ${c.look}`).join('; ');
  const items = (script.ai_images || []).filter((x) => x && x.prompt).slice(0, 12);
  const out = new Array(items.length).fill(null);
  let i = 0, done = 0, variants = 0;
  const worker = async () => {
    while (i < items.length) {
      const n = i++, it = items[n];
      const file = path.join(dir, `cena_${String(n + 1).padStart(2, '0')}.jpg`);
      try {
        const refs = [styleFrames[0], sheet].filter(Boolean);
        const r = await edit(`${STYLE}${sheet ? ' The LAST image is the cast sheet: every character must look EXACTLY like their drawing there (same face, hair, clothes, colours, height).' : ''}\nCast: ${castTxt}\nSCENE: ${it.prompt}\nThe scene must fill the whole vertical frame, no white areas.`, refs, file);
        out[n] = { ...r, ai: true, scene: it.scene, title: `ILUSTRAÇÃO da cena ${it.scene || n + 1}: ${String(it.prompt).slice(0, 140)}` };
        if (it.variant && String(it.variant).trim() && variants < 5) {
          variants++;
          try {
            const v = await edit(`Keep this image EXACTLY the same: same framing, camera, background, lighting, characters, clothes and colours. Change ONLY this: ${it.variant}. No text.`, [file], file.replace(/\.jpg$/, '_b.jpg'));
            out[n].file2 = v.file; out[n].variant = it.variant;
          } catch (e) { logger.warn('Variação:', e.message); }
        }
      } catch (e) {
        logger.warn('Ilustração:', e.message);
        if (/inválida|não configurada/.test(e.message)) throw e;
      }
      done++;
      onStep(`Ilustrando as cenas no estilo da referência (${done}/${items.length})…`);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  await reviewScenes(out, items, sheet, styleFrames[0], castTxt, dir, onStep);
  const ok = out.filter(Boolean);
  if (!ok.length) throw new Error('Nenhuma ilustração foi gerada');
  logger.info(`Ilustrações: ${ok.length}/${items.length} (+${ok.filter((x) => x.file2).length} variações), elenco ${sheet ? 'ok' : 'sem folha'}`);
  return ok;
}

/** Revisão das ilustrações: a Claude compara cada cena com a folha do elenco e a referência; o que estiver errado é refeito (até 2 rodadas) */
async function reviewScenes(out, items, sheet, styleFrame, castTxt, dir, onStep) {
  const llm = require('../ai/llm');
  const { run } = require('../util');
  const small = async (f) => { const o = f.replace(/\.jpg$/, '_rev.jpg'); await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', f, '-vf', 'scale=384:-2', '-q:v', '5', o]); return o; };
  const img = (f) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(f).toString('base64') } });
  // revisa até tudo ficar consistente (no máximo 4 rodadas, para nunca gastar em loop)
  for (let round = 1; round <= 4; round++) {
    const list = out.map((x, n) => ({ x, n })).filter((o) => o.x);
    if (!list.length) return;
    onStep(`Conferindo se personagens e cenários estão consistentes (rodada ${round})…`);
    const blocks = [img(await small(styleFrame))];
    if (sheet) blocks.push(img(await small(sheet)));
    for (const o of list) blocks.push(img(await small(o.x.file)));
    blocks.push({ type: 'text', text:
      `Imagem 1 = referência de ESTILO.${sheet ? ' Imagem 2 = folha do ELENCO (como cada personagem DEVE ser).' : ''} As seguintes são as cenas, na ordem: ` +
      list.map((o, k) => `cena ${o.n + 1} (imagem ${k + (sheet ? 3 : 2)}): ${String(items[o.n].prompt).slice(0, 220)}`).join(' | ') +
      `\nElenco: ${castTxt}\nConfira CADA cena com rigor: (a) cada personagem igual ao elenco (rosto, cabelo, roupa, cores, altura) e sem personagem duplicado ou trocado; (b) o mesmo traço/estilo da referência; (c) o cenário e as pessoas batem com a descrição da cena; (d) proporções corretas (corpo, cabeça, objetos, chão), nada deformado; (e) a ilustração PREENCHE a tela vertical inteira (sem fundo branco, faixa vazia, moldura ou margem); (f) sem texto ou letras. Reprove só problemas CLAROS que o público veria; detalhe mínimo de cor não reprova. ` +
      'Responda SOMENTE JSON: {"refazer":[{"cena": número, "problema": "o que está errado", "correcao": "instrução curta em INGLÊS do que corrigir"}]} (lista vazia se todas estiverem certas).' });
    let r;
    try {
      const txt = await llm.claudeAsk('Você é supervisor de arte de um estúdio de animação. Responda SOMENTE com JSON válido.', blocks, { model: config.load().settings.claudeWriterModel || '', effort: 'low', maxTokens: 3000 });
      r = JSON.parse((txt.match(/\{[\s\S]*\}/) || ['{}'])[0]);
    } catch (e) { logger.warn('Revisão das ilustrações:', e.message); return; }
    const bad = (r.refazer || []).filter((b) => out[b.cena - 1]);
    if (!bad.length) { logger.info(`Revisão das ilustrações: tudo consistente (rodada ${round})`); return; }
    logger.info(`Revisão das ilustrações (rodada ${round}): refazendo ${bad.length} — ` + bad.map((b) => `cena ${b.cena}: ${b.problema}`).join('; ').slice(0, 400));
    onStep(`Refazendo ${bad.length} ilustração(ões) que saíram erradas…`);
    for (const b of bad) {
      const o = out[b.cena - 1], it = items[b.cena - 1];
      try {
        const r2 = await edit(`Use EXACTLY the art style of the first image.${sheet ? ' The LAST image is the cast sheet: every character must look EXACTLY like their drawing there.' : ''}\nCast: ${castTxt}\nSCENE: ${it.prompt}\nFIX THIS (a previous attempt was wrong): ${b.correcao || b.problema}. Correct proportions, full bodies, no text.`, [styleFrame, sheet].filter(Boolean), o.file);
        Object.assign(o, r2);
        if (o.file2 && it.variant) { try { await edit(`Keep this image EXACTLY the same: same framing, camera, background, lighting, characters, clothes and colours. Change ONLY this: ${it.variant}. No text.`, [o.file], o.file2); } catch (_) {} }
      } catch (e) { logger.warn('Refazer ilustração:', e.message); }
    }
  }
}

module.exports = { enabledFor, generate, forContent, enabled, falKey, edit, castScenes };

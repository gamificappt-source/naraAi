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

module.exports = { enabledFor, generate, forContent, enabled, falKey };

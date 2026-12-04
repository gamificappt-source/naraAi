// Pastas de referências por perfil:  C:\NARA\Referencias\<Perfil>\Video  e  \Carrossel
// Você joga várias imagens lá; a cada post o KatCod usa uma DIFERENTE (rodízio).
// Cada imagem é analisada pela Claude UMA vez só (o resultado fica guardado → economiza).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const config = require('../config');
const llm = require('../ai/llm');
const { ROOT, DATA_DIR, ensureDir, readJSON, writeJSON, logger } = require('../util');

const CACHE = path.join(DATA_DIR, 'refcache.json'); // análises já feitas
const STATE = path.join(DATA_DIR, 'refstate.json'); // quando cada imagem foi usada
const KINDS = { video: 'Video', carousel: 'Carrossel' };
const IMG = /\.(jpe?g|png|webp|mp4|mov|webm|m4v)$/i;
const VID = /\.(mp4|mov|webm|m4v)$/i;

/** Vídeo de referência: junta 9 quadros numa folha (3x3) uma vez só e analisa essa folha */
function videoSheet(abs) {
  const out = path.join(ensureDir(path.join(DATA_DIR, 'refs-quadros')), require('crypto').createHash('md5').update('v9|' + cacheKey(abs)).digest('hex').slice(0, 12) + '.jpg');
  if (fs.existsSync(out)) return out;
  const { execFileSync } = require('child_process');
  const dur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', abs], { windowsHide: true }).toString()) || 6;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', abs, '-vf', `fps=${(9 / dur).toFixed(4)},scale=360:-2,tile=3x3`, '-frames:v', '1', '-q:v', '3', out], { windowsHide: true });
  return out;
}
const OLD_REFS = path.join(DATA_DIR, 'refs');

function baseDir() {
  const s = config.load().settings;
  return s.refsRoot || path.resolve(ROOT, '..', '..', 'Referencias');
}
function safeName(n) {
  return String(n || 'Perfil').replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Perfil';
}

/** Cria (se faltar) as pastas do perfil e devolve os caminhos */
function folders(p) {
  if (!p.refFolder) {
    p.refFolder = safeName(p.name);
    config.save();
  }
  const root = ensureDir(path.join(baseDir(), p.refFolder));
  const out = {};
  for (const [k, sub] of Object.entries(KINDS)) out[k] = ensureDir(path.join(root, sub));
  // traz a referência única antiga para a pasta nova (uma vez)
  for (const [k, field] of [['video', 'referenceImage'], ['carousel', 'carouselReference']]) {
    const old = p[field] && path.join(OLD_REFS, p[field]);
    if (old && fs.existsSync(old) && !files(out[k]).length) {
      try { fs.copyFileSync(old, path.join(out[k], 'referencia-1' + path.extname(old))); } catch (_) {}
    }
  }
  return { root, ...out };
}
function files(dir) {
  try { return fs.readdirSync(dir).filter((f) => IMG.test(f)).sort(); } catch (_) { return []; }
}

function cacheKey(abs) {
  const st = fs.statSync(abs);
  return `${abs}|${st.size}|${Math.round(st.mtimeMs)}`;
}

/** Análise de uma imagem (guardada para sempre; só chama a Claude se for nova/alterada) */
async function analysis(abs) {
  const cache = readJSON(CACHE, {});
  const key = cacheKey(abs);
  // imagem já analisada antes (sem ficha) vale do jeito que está: não paga de novo; vídeo precisa da ficha
  if (cache[key] && (cache[key].bible || (cache[key].style && !VID.test(abs)))) return cache[key];
  const isVid = VID.test(abs);
  const st = await llm.analyzeStyle(isVid ? videoSheet(abs) : abs, isVid ? 'ATENÇÃO: é uma folha com 9 QUADROS EM SEQUÊNCIA (esquerda→direita, cima→baixo) de um VÍDEO de referência. Descreva também a ANIMAÇÃO: como personagens e cenários são feitos, se os personagens são animados por cima de um fundo, câmera, transições e ritmo.' : '');
  const r = { style: (st.style_prompt || '') + (st.mood ? ` (clima: ${st.mood})` : ''), palette: Array.isArray(st.palette) ? st.palette : [],
    bible: String(st.bible || '').slice(0, 2500), is3d: !!st.is_3d, video: isVid };
  cache[key] = r;
  writeJSON(CACHE, cache);
  return r;
}

/** Escolhe a próxima referência (a que está há mais tempo sem uso) */
async function pick(p, kind) {
  const dir = folders(p)[kind];
  const list = files(dir);
  if (!list.length) return null;
  const state = readJSON(STATE, {});
  const used = (state[p.id] && state[p.id][kind]) || {};
  const sorted = list
    .map((f) => ({ f, t: used[f] ? new Date(used[f]).getTime() : 0, r: Math.random() }))
    .sort((a, b) => a.t - b.t || a.r - b.r);
  for (const { f } of sorted) {
    const abs = path.join(dir, f);
    try {
      const a = await analysis(abs);
      state[p.id] = state[p.id] || {};
      state[p.id][kind] = { ...used, [f]: new Date().toISOString() };
      writeJSON(STATE, state);
      return { file: f, abs: VID.test(abs) ? videoSheet(abs) : abs, analysis: a.style, palette: a.palette };
    } catch (e) {
      logger.warn(`Referência ${f} não pôde ser analisada:`, e.message.slice(0, 150));
    }
  }
  return null;
}

/** Para a página: pastas e imagens de cada tipo */
function list(p) {
  const f = folders(p);
  const cache = readJSON(CACHE, {});
  const state = readJSON(STATE, {});
  const info = (kind) => files(f[kind]).map((name) => {
    const abs = path.join(f[kind], name);
    let a = null;
    try { a = cache[cacheKey(abs)] || null; } catch (_) {}
    const lu = state[p.id] && state[p.id][kind] && state[p.id][kind][name];
    return { name, video: VID.test(name), analysed: !!(a && (a.bible || (a.style && !VID.test(name)))), bible: (a && (a.bible || a.style)) || '', is3d: !!(a && a.is3d), palette: (a && a.palette) || [], lastUsed: lu || '' };
  });
  const v = info('video'), c = info('carousel');
  // referência nova (ex.: jogada direto na pasta) ainda sem análise: a IA vê e refaz os prompts sozinha
  if ([...v, ...c].some((x) => !x.analysed)) require('../profileSetup').reorganizeWithRefs(p.id, { auto: true });
  return { reorganizing: require('../profileSetup').reorganizing(p.id), root: f.root, video: { dir: f.video, files: v }, carousel: { dir: f.carousel, files: c } };
}

function fileOf(p, kind, name) {
  if (!KINDS[kind]) throw new Error('tipo inválido');
  const dir = folders(p)[kind];
  const abs = path.resolve(dir, path.basename(String(name || '')));
  if (!abs.startsWith(path.resolve(dir) + path.sep) || !IMG.test(abs)) throw new Error('arquivo inválido');
  return abs;
}

function add(p, kind, dataUrl, name) {
  const m = String(dataUrl).match(/^data:(?:image|video)\/(png|jpe?g|webp|mp4|quicktime|webm);base64,(.+)$/);
  if (!m) throw new Error('Envie imagens (PNG, JPG, WEBP) ou vídeos (MP4, MOV, WEBM)');
  const ext = '.' + m[1].replace('jpeg', 'jpg').replace('quicktime', 'mov');
  const dir = folders(p)[kind];
  let base = path.basename(String(name || 'referencia'), path.extname(String(name || ''))).replace(/[^\w\- ]/g, '').trim() || 'referencia';
  let out = path.join(dir, base + ext);
  for (let i = 2; fs.existsSync(out); i++) out = path.join(dir, `${base}-${i}${ext}`);
  fs.writeFileSync(out, Buffer.from(m[2], 'base64'));
  return path.basename(out);
}

function remove(p, kind, name) {
  fs.rmSync(fileOf(p, kind, name), { force: true });
}

/** Abre a pasta no Explorador de Arquivos do Windows */
function open(p, kind) {
  const f = folders(p);
  const dir = KINDS[kind] ? f[kind] : f.root;
  const cmd = process.platform === 'win32' ? 'explorer.exe' : 'xdg-open';
  spawn(cmd, [dir], { detached: true, stdio: 'ignore' }).unref();
  return dir;
}

/** Caminhos das imagens de referência (em ordem aleatória, para variar a cada post) */
function listFiles(p, kind) {
  const dir = folders(p)[kind];
  return files(dir).map((f) => path.join(dir, f))
    .map((abs) => { if (!VID.test(abs)) return abs; try { return videoSheet(abs); } catch (_) { return null; } })
    .filter(Boolean)
    // vídeo de referência (folha de quadros) vem primeiro: mostra o movimento, vale mais que uma imagem solta
    .sort((a, b) => (b.includes('refs-quadros') - a.includes('refs-quadros')) || Math.random() - 0.5);
}

/** Ficha de estilo das referências de vídeo já analisadas (sem chamar a Claude) */
function bibleText(p, kind = 'video') {
  let dir; try { dir = folders(p)[kind]; } catch (_) { return ''; }
  const cache = readJSON(CACHE, {});
  const out = [];
  for (const f of files(dir)) {
    let a; try { a = cache[cacheKey(path.join(dir, f))]; } catch (_) {}
    if (a && (a.bible || a.style)) out.push({ v: VID.test(f), t: `- ${VID.test(f) ? 'VÍDEO' : 'IMAGEM'} "${f}": ${a.bible || a.style}` });
  }
  return out.sort((a, b) => b.v - a.v).slice(0, 2).map((x) => x.t).join('\n');
}

/** Analisa (uma vez) todas as referências do perfil — chamado quando o dono sobe referências */
async function analyzeAll(p) {
  const f = folders(p);
  let n = 0;
  // vídeos primeiro e, no máximo, 4 análises novas por tipo de cada vez (o resto fica para depois): rápido e barato
  for (const kind of Object.keys(KINDS)) {
    let fresh = 0;
    const list = files(f[kind]).sort((a, b) => VID.test(b) - VID.test(a));
    for (const name of list) {
      const abs = path.join(f[kind], name);
      const c = readJSON(CACHE, {})[cacheKey(abs)];
      const done = c && (c.bible || (c.style && !VID.test(name)));
      if (!done && fresh >= 30) continue; // trava de segurança (só referências NOVAS são analisadas)
      try { await analysis(abs); n++; if (!done) fresh++; } catch (e) { logger.warn(`Referência ${name}:`, e.message.slice(0, 120)); }
    }
  }
  return n;
}

/** Quadros de estilo para a IA de imagem copiar o traço: 2 quadros do 1º vídeo de referência (ou as 2 primeiras imagens) */
function styleFrames(p) {
  let dir; try { dir = folders(p).video; } catch (_) { return []; }
  const list = files(dir);
  const vid = list.find((f) => VID.test(f));
  if (vid) {
    const abs = path.join(dir, vid);
    const out = [];
    try {
      const { execFileSync } = require('child_process');
      const dur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', abs], { windowsHide: true }).toString()) || 6;
      const key = require('crypto').createHash('md5').update('sf|' + cacheKey(abs)).digest('hex').slice(0, 10);
      for (const [i, t] of [[1, dur * 0.2], [2, dur * 0.6]]) {
        const f = path.join(ensureDir(path.join(DATA_DIR, 'refs-quadros')), key + '_' + i + '.jpg');
        if (!fs.existsSync(f)) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(t.toFixed(2)), '-i', abs, '-frames:v', '1', '-vf', 'scale=720:-2', '-q:v', '3', f], { windowsHide: true });
        out.push(f);
      }
      return out;
    } catch (e) { logger.warn('Quadros da referência:', e.message); }
  }
  return list.filter((f) => !VID.test(f)).slice(0, 2).map((f) => path.join(dir, f));
}

module.exports = { styleFrames, bibleText, analyzeAll, pick, list, listFiles, add, remove, open, fileOf, folders, KINDS };

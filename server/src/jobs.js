// Fila de produção: cria roteiro → narração → imagens → vídeo/carrossel → posta
const fs = require('fs');
const path = require('path');
const config = require('./config');
const llm = require('./ai/llm');
const writer = require('./ai/writer');
const music = require('./media/music');
const youtube = require('./publish/youtube');
const instagram = require('./publish/instagram');
const tiktok = require('./publish/tiktok');
const topics = require('./topics');
const refs = require('./media/refs');
const design = require('./media/design');
const motion = require('./media/motion');
const aiimages = require('./media/aiimages');
const editor = require('./media/editor');
const { DATA_DIR, ensureDir, readJSON, writeJSON, uid, logger, nowInTz } = require('./util');

const JOBS_FILE = path.join(DATA_DIR, 'jobs.json');
const JOBS_DIR = ensureDir(path.join(DATA_DIR, 'jobs'));
const REFS_DIR = ensureDir(path.join(DATA_DIR, 'refs'));

let jobs = readJSON(JOBS_FILE, []);
// se o PC reiniciou no meio de uma produção, recomeça
for (const j of jobs) if (j.status === 'producing' || j.status === 'publishing') j.status = j.files && j.files.length && j.status === 'publishing' ? 'ready' : 'queued';
let busy = false;

function persist() {
  if (jobs.length > 400) jobs = jobs.slice(-400);
  writeJSON(JOBS_FILE, jobs);
}
function list() {
  return jobs;
}
function get(id) {
  return jobs.find((j) => j.id === id);
}

function enqueue({ profileId, type = 'video', topic = '', reason = 'agenda', slotKey = '', publishAt = '', source = '', test = false }) {
  const p = config.getProfile(profileId);
  if (!p) throw new Error('Perfil não encontrado');
  const job = {
    id: uid('j_'), profileId, profileName: p.name, type, topic, reason, slotKey, publishAt: publishAt || undefined, source: source || undefined, test: test || undefined,
    status: 'queued', createdAt: new Date().toISOString(), steps: [], files: [], results: {},
  };
  jobs.push(job);
  persist();
  logger.info(`Novo trabalho: ${type} para ${p.name} (${reason})`);
  setImmediate(work);
  return job;
}

// KatCod parado pela página: a produção em andamento para na próxima etapa
const PAUSED = 'NARA_PAUSADA';
let pauseRequested = false;
function pauseCurrent() {
  pauseRequested = busy;
}

// Cancelar: a produção em andamento para na próxima etapa (nada é postado)
const CANCELED = 'NARA_CANCELADO';
let cancelId = '';

function step(job, msg) {
  job.steps.push(`${new Date().toLocaleTimeString('pt-BR')} ${msg}`);
  job.updatedAt = new Date().toISOString();
  persist();
  logger.info(`[${job.profileName}] ${msg}`);
  if (cancelId && cancelId === job.id && job.status === 'producing') throw new Error(CANCELED);
  if (pauseRequested && job.status === 'producing') throw new Error(PAUSED);
}

/** Cancela um trabalho: na fila sai na hora; em produção para na próxima etapa; pronto/aguardando não posta mais. */
function cancel(id) {
  const j = get(id);
  if (!j) throw new Error('Trabalho não encontrado');
  if (j.status === 'done') throw new Error('Esse já foi publicado');
  if (j.status === 'publishing') throw new Error('Está postando agora, não dá mais para cancelar');
  if (j.status === 'producing') {
    cancelId = j.id;
    j.steps.push(`${new Date().toLocaleTimeString('pt-BR')} Cancelando… (para na próxima etapa)`);
  } else {
    j.status = 'canceled';
    j.steps.push(`${new Date().toLocaleTimeString('pt-BR')} Cancelado por você.`);
  }
  persist();
  return j;
}

/** Muda a hora de postar ("AAAA-MM-DD HH:MM", ou "HH:MM" = hoje). Vazio = posta assim que ficar pronto. */
function setPublishAt(id, when) {
  const j = get(id);
  if (!j) throw new Error('Trabalho não encontrado');
  if (['done', 'publishing'].includes(j.status)) throw new Error('Esse já foi publicado');
  when = String(when || '').trim();
  if (/^\d{1,2}:\d{2}$/.test(when)) when = nowInTz(config.load().settings.timezone).date + ' ' + when.padStart(5, '0');
  if (when && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(when)) throw new Error('Hora inválida (use HH:MM)');
  j.publishAt = when || undefined;
  j.steps.push(`${new Date().toLocaleTimeString('pt-BR')} Hora de postar: ${when ? when.slice(11) + (when.slice(0, 10) !== nowInTz(config.load().settings.timezone).date ? ' de ' + when.slice(8, 10) + '/' + when.slice(5, 7) : '') : 'assim que ficar pronto'}`);
  persist();
  publishDue();
  return j;
}

// intervalo mínimo entre dois posts do MESMO perfil (evita 3 vídeos de uma vez no feed)
const GAP_MIN = 20;
function lastPostAt(profileId) {
  let t = 0;
  for (const j of jobs) if (j.profileId === profileId && j.postedAt) t = Math.max(t, new Date(j.postedAt).getTime());
  return t;
}
const isDue = (j) => {
  if (j.publishAt) {
    const n = nowInTz(config.load().settings.timezone);
    if (`${n.date} ${n.time}` < j.publishAt) return false;
  }
  if (j.postNow) return true; // aprovado/mandado postar na mão
  const wait = lastPostAt(j.profileId) + GAP_MIN * 60000 - Date.now();
  if (wait > 0) {
    if (!j.waitLogged) {
      j.waitLogged = true;
      j.steps.push(`${new Date().toLocaleTimeString('pt-BR')} Esperando ~${Math.ceil(wait / 60000)} min para postar: outro post deste perfil acabou de sair (intervalo mínimo de ${GAP_MIN} min)`);
      persist();
    }
    return false;
  }
  return true;
};

// Publicação separada da produção: um post pronto sai na hora certa mesmo com outro vídeo sendo produzido
let publishing = false;
async function publishDue() {
  if (publishing || config.load().settings.paused) return;
  publishing = true;
  try {
    for (;;) {
      const job = jobs.find((j) => j.status === 'ready' && isDue(j));
      if (!job) break;
      try {
        await publishJob(job);
      } catch (e) {
        job.status = 'failed';
        job.error = e.message;
        job.steps.push(`${new Date().toLocaleTimeString('pt-BR')} Erro: ${e.message}`);
        logger.error(e);
      }
      persist();
    }
  } finally {
    publishing = false;
  }
}

async function ensureStyle(p) {
  for (const [img, field] of [['referenceImage', 'styleAnalysis'], ['carouselReference', 'carouselStyleAnalysis']]) {
    if (!p[img] || p[field]) continue;
    const file = path.join(REFS_DIR, p[img]);
    if (!fs.existsSync(file)) continue;
    try {
      const st = await llm.analyzeStyle(file);
      p[field] = (st.style_prompt || '') + (st.mood ? ` (clima: ${st.mood})` : '');
      if (field === 'styleAnalysis' && (!p.palette || !p.palette.length) && Array.isArray(st.palette)) p.palette = st.palette.slice(0, 3);
      config.save();
      logger.info(`Estilo da referência (${img}) analisado para ${p.name}`);
    } catch (e) {
      logger.warn('Não consegui analisar a imagem de referência:', e.message);
    }
  }
}

/** Posts deste perfil com métricas (últimos 60 dias) — a IA segue o que engaja mais */
function performance(profileId) {
  const since = Date.now() - 60 * 86400000;
  return jobs
    .filter((j) => j.profileId === profileId && j.status === 'done' && j.metrics && j.postedAt && new Date(j.postedAt).getTime() > since)
    .map((j) => ({ title: j.title, topic: j.topic, type: j.type, metrics: j.metrics }));
}

function history() {
  return jobs.filter((j) => j.title).map((j) => ({ profileId: j.profileId, title: j.title }));
}

function captionFor(p, script) {
  const tags = [...(script.hashtags || []), ...String(p.hashtags || '').split(/[\s,]+/)]
    .map((t) => t.trim()).filter(Boolean).map((t) => (t.startsWith('#') ? t : '#' + t));
  const uniq = [...new Set(tags)].slice(0, 15);
  return `${script.caption || script.title}\n\n${uniq.join(' ')}`.slice(0, 2200);
}

async function produceVideo(job, p) {
  if (p.videoFormat === 'long') throw new Error('Vídeo horizontal (16:9) ainda não tem o motor novo: use o formato vertical no perfil.');
  const dir = ensureDir(path.join(JOBS_DIR, job.id));
  step(job, 'Escrevendo roteiro…');
  const script = await writer.videoScript(p, job.topic);
  job.title = script.title;
  job.script = script;
  const scenes = (script.scenes || []).filter((s) => s.text);
  if (!scenes.length) throw new Error('Roteiro veio sem cenas');
  const narration = scenes.map((s) => s.text.trim()).join(' ');

  step(job, 'Gerando narração (Fish Audio)…');
  const pcm = await llm.tts(narration, p.voice, p.voiceStyle);
  const audio = path.join(dir, 'narracao.wav');
  fs.writeFileSync(audio, llm.pcmToWav(pcm));

  const logo = p.logoImage && fs.existsSync(path.join(REFS_DIR, p.logoImage)) ? path.join(REFS_DIR, p.logoImage) : null;
  // motor ANIMADO: capa-pôster + cenas criadas pela Claude + legenda palavra a palavra (até 2 tentativas; se falhar, NÃO posta)
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const r = await motion.makeVideo({
        dir, profile: p, script: { ...script, scenes }, audio, logo, music: music.pick(p),
        refImages: refs.listFiles(p, 'video').slice(0, attempt === 1 ? 3 : 1),
        onStep: (m) => step(job, m),
      });
      job.files = [path.relative(DATA_DIR, r.file)];
      job.caption = captionFor(p, script) + (r.credit ? `\n\n${r.credit}` : '');
      job.description = `${script.description || ''}\n\n${(script.hashtags || []).join(' ')}` + (r.credit ? `\n\n${r.credit}` : '');
      return;
    } catch (e) {
      if (e.message === 'NARA_PAUSADA') throw e;
      lastErr = e;
      logger.warn(`Motor animado falhou (tentativa ${attempt}):`, e.message);
      step(job, `Motor animado falhou na tentativa ${attempt} (${e.message.slice(0, 80)})${attempt === 1 ? ', tentando de novo…' : ''}`);
    }
  }
  throw new Error('O vídeo não foi feito (nada foi postado): ' + (lastErr ? lastErr.message : 'erro desconhecido'));
}

/** Vídeo GRAVADO pelo dono: o KatCod edita (cortes, animações, legenda, capa) e devolve em 1080p */
async function produceEdit(job, p) {
  if (!job.source || !fs.existsSync(job.source)) throw new Error('O arquivo do vídeo gravado não foi encontrado: ' + (job.source || ''));
  const dir = ensureDir(path.join(JOBS_DIR, job.id));
  const logo = p.logoImage && fs.existsSync(path.join(REFS_DIR, p.logoImage)) ? path.join(REFS_DIR, p.logoImage) : null;
  const r = await editor.editVideo({ src: job.source, dir, profile: p, logo, music: p.edit && p.edit.music ? music.pick(p) : null, onStep: (m) => step(job, m) });
  job.title = r.meta.title || path.basename(job.source);
  job.script = { title: job.title, caption: r.meta.caption, hashtags: r.meta.hashtags || [], description: r.meta.caption };
  job.files = [path.relative(DATA_DIR, r.file)];
  job.caption = captionFor(p, job.script);
  job.description = `${r.meta.caption || ''}\n\n${(r.meta.hashtags || []).join(' ')}`;
  step(job, `Edição pronta: ${Math.round(r.total)} s${r.cut > 0.5 ? ` (${r.cut.toFixed(0)} s de silêncio cortados)` : ''}`);
}

async function produceImages(job, p) {
  const dir = ensureDir(path.join(JOBS_DIR, job.id));
  const n = job.type === 'image' ? 1 : Math.min(10, Math.max(2, Number(p.carouselSlides) || 6));
  step(job, job.type === 'image' ? 'Escrevendo post…' : `Escrevendo carrossel (${n} slides)…`);
  const c = await writer.carouselContent(p, job.topic, n);
  job.title = c.title || (c.slides && c.slides[0] && c.slides[0].headline);
  job.script = c;
  const slides = (c.slides || []).slice(0, n);
  if (!slides.length) throw new Error('Conteúdo veio sem slides');
  c.slides = slides;
  // motor de DESIGN: a Claude diagrama (HTML/CSS) seguindo as referências do perfil e o Edge renderiza
  let aiPhotos = [];
  if (aiimages.enabled(p)) {
    let items = c.ai_images || [];
    if (!items.length) items = slides.slice(0, -1).map((s, i) => ({ slide: i + 1, prompt: `${c.title || ''}: ${s.visual || s.headline}` }));
    try {
      aiPhotos = await aiimages.forContent(p, items, path.join(dir, 'ia'), { width: 1080, height: 1350, max: 10, onStep: (t) => step(job, t) });
    } catch (e) {
      if (p.imageSource === 'ai') throw new Error('Imagens por IA: ' + e.message);
      logger.warn('Imagens IA:', e.message);
    }
  }
  let photos = aiPhotos;
  if (p.imageSource !== 'ai' || !aiPhotos.length) {
    step(job, 'Buscando fotos reais do assunto…');
    const queries = [...(c.image_queries || []), ...slides.map((s) => s.search)].filter(Boolean);
    photos = aiPhotos.concat(await design.gatherImages(queries, path.join(dir, 'fotos'), 2, Math.min(14, n + 6)));
  }
  step(job, `${photos.length} imagens prontas${aiPhotos.length ? ` (${aiPhotos.length} por IA)` : ''}`);
  let lastErr = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const refFiles = refs.listFiles(p, 'carousel').concat(refs.listFiles(p, 'video')).slice(0, attempt === 1 ? 3 : 1);
      const direction = design.pickDirection(p.id, p);
      step(job, `Diagramando (${direction.split(':')[0]})…`);
      const html = await design.carouselHtml({ profile: p, content: c, images: photos, refImages: refFiles, handle: p.instagram.username, direction });
      step(job, 'Renderizando os slides…');
      const outs = (await design.renderSlides(html, dir)).slice(0, n);
      if (!outs.length) throw new Error('nenhum slide renderizado');
      job.files = outs.map((f) => path.relative(DATA_DIR, f));
      // créditos das fotos de notícia só na legenda (discreto, no fim)
      const credit = design.creditLine(html, photos);
      job.caption = captionFor(p, c) + (credit ? `\n\n${credit}` : '');
      return;
    } catch (e) {
      if (e.message === 'NARA_PAUSADA') throw e;
      lastErr = e;
      logger.warn(`Motor de design falhou (tentativa ${attempt}):`, e.message);
      step(job, `Motor de design falhou na tentativa ${attempt} (${e.message.slice(0, 80)})${attempt === 1 ? ', tentando de novo…' : ''}`);
    }
  }
  throw new Error('O carrossel não foi feito (nada foi postado): ' + (lastErr ? lastErr.message : 'erro desconhecido'));
}

async function publishJob(job) {
  const p = config.getProfile(job.profileId);
  if (!p) throw new Error('Perfil apagado');
  job.status = 'publishing';
  persist();
  const files = job.files.map((f) => path.join(DATA_DIR, f));
  const errors = [];
  const isVideo = job.type === 'video' || job.type === 'edit';
  if (isVideo) {
    if (p.youtube.enabled && p.youtube.refreshToken && !job.results.youtube) {
      try {
        step(job, 'Postando no YouTube…');
        job.results.youtube = await youtube.uploadVideo(p, files[0], { title: job.title, description: job.description, tags: job.script.hashtags || [] });
      } catch (e) { errors.push('YouTube: ' + e.message); }
    }
    if (p.instagram.enabled && p.instagram.reels !== false && !job.results.instagram) {
      try {
        step(job, 'Postando Reels no Instagram…');
        job.results.instagram = await instagram.postReel(p, files[0], job.caption);
      } catch (e) { errors.push('Instagram: ' + e.message); }
    }
  } else if (p.instagram.enabled && p.instagram[job.type === 'image' ? 'images' : 'carousels'] !== false && !job.results.instagram) {
    try {
      step(job, 'Postando no Instagram…');
      job.results.instagram = await instagram.postImages(p, files, job.caption);
    } catch (e) { errors.push('Instagram: ' + e.message); }
  }
  // TikTok: vídeo direto; carrossel vira vídeo de slides
  const tk = p.tiktok || {};
  if (tk.enabled && tk.refreshToken && !job.results.tiktok && (isVideo ? tk.videos !== false : tk.carousels !== false)) {
    try {
      let file = files[0];
      if (!isVideo) {
        step(job, 'Montando o vídeo de slides para o TikTok…');
        file = path.join(JOBS_DIR, job.id, 'tiktok.mp4');
        if (!fs.existsSync(file)) await tiktok.slidesToVideo(files, file, music.pick(p));
      }
      step(job, 'Postando no TikTok…');
      job.results.tiktok = await tiktok.postVideo(p, file, job.caption, { aigc: p.imageSource === 'ai' });
    } catch (e) { errors.push('TikTok: ' + e.message); }
  }
  const posted = Object.keys(job.results).length;
  if (!posted && !errors.length) errors.push('Nenhuma rede ativada/conectada para este perfil — o conteúdo ficou salvo');
  job.error = errors.join(' | ');
  job.status = posted ? 'done' : 'failed';
  job.postedAt = posted ? new Date().toISOString() : undefined;
  step(job, posted ? 'Publicado ✅' + (errors.length ? ' (com avisos)' : '') : 'Falhou ao publicar ❌');
}

async function runJob(job) {
  const p = config.getProfile(job.profileId);
  if (!p) {
    job.status = 'failed';
    job.error = 'Perfil apagado';
    return;
  }
  job.status = 'producing';
  job.error = '';
  persist();
  if (job.type === 'edit') {
    await produceEdit(job, p);
    const auto = p.edit && p.edit.autoPost;
    job.status = auto ? 'ready' : 'awaiting_approval';
    step(job, auto ? 'Pronto! Vai ser postado.' : 'Pronto! Confira e aprove na página para postar.');
    if (auto) setImmediate(publishDue);
    return;
  }
  await ensureStyle(p);
  const kind = job.type === 'video' ? 'video' : 'carousel';
  let bankTopic = null;
  if (!job.topic) {
    if (p.topics && p.topics.length) {
      job.topic = p.topics.shift();
      config.save();
      topics.recordManual(p.id, job.topic, kind);
    } else {
      step(job, 'Pegando tema do banco (pesquisa em lote quando acaba)…');
      const titles = history().filter((h) => h.profileId === p.id).map((h) => h.title);
      bankTopic = await topics.next(p, kind, performance(p.id), titles);
      job.topic = `${bankTopic.topic}${bankTopic.angle ? ' — ' + bankTopic.angle : ''}`;
      job.category = bankTopic.category;
    }
  } else if (!job.topicRecorded) {
    topics.recordManual(p.id, job.topic, kind);
  }
  job.topicRecorded = true;
  step(job, 'Tema: ' + job.topic + (job.category ? ` (${job.category})` : ''));

  // referência da vez (pasta do perfil, em rodízio) — deixa cada post com uma cara diferente
  let P = p;
  try {
    const ref = await refs.pick(p, kind);
    if (ref) {
      job.reference = ref.file;
      step(job, 'Referência visual: ' + ref.file);
      const pal = (ref.palette || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c));
      P = { ...p, styleAnalysis: ref.analysis, carouselStyleAnalysis: ref.analysis, palette: pal.length >= 2 ? pal.slice(0, 3) : p.palette };
    }
  } catch (e) {
    logger.warn('Pasta de referências:', e.message);
  }

  if (job.type === 'video') await produceVideo(job, P);
  else await produceImages(job, P);
  topics.recordTitle(p.id, bankTopic ? bankTopic.topic : job.topic, job.title);

  if (p.autoPost && !job.test) {
    job.status = 'ready';
    if (!isDue(job)) step(job, `Pronto! Vai ser postado às ${job.publishAt.slice(11)}.`);
    setImmediate(publishDue);
  } else {
    job.status = 'awaiting_approval';
    step(job, 'Pronto! Aguardando sua aprovação na página.');
  }
}

async function work() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      if (config.load().settings.paused) break; // KatCod parado: nada novo começa
      const job = jobs.find((j) => j.status === 'queued');
      if (!job) break;
      try {
        await runJob(job);
      } catch (e) {
        if (e.message === CANCELED) {
          job.status = 'canceled';
          job.steps.push(`${new Date().toLocaleTimeString('pt-BR')} Cancelado por você (nada foi postado).`);
          logger.info(`[${job.profileName}] produção cancelada`);
        } else if (e.message === PAUSED) {
          job.status = 'queued';
          job.steps.push(`${new Date().toLocaleTimeString('pt-BR')} KatCod parado — continua quando você clicar em Iniciar.`);
          logger.info(`[${job.profileName}] produção pausada; volta para a fila`);
        } else {
          job.status = 'failed';
          job.error = e.message;
          job.steps.push(`${new Date().toLocaleTimeString('pt-BR')} Erro: ${e.message}`);
          logger.error(e);
        }
      }
      persist();
    }
  } finally {
    busy = false;
    pauseRequested = false;
    cancelId = '';
  }
  setImmediate(publishDue);
}

function approve(id) {
  const j = get(id);
  if (!j) throw new Error('Trabalho não encontrado');
  j.status = 'ready';
  j.postNow = true;
  persist();
  setImmediate(publishDue);
  return j;
}
function retry(id) {
  const j = get(id);
  if (!j) throw new Error('Trabalho não encontrado');
  j.status = j.files && j.files.length ? 'ready' : 'queued';
  if (j.status === 'ready') { j.publishAt = undefined; j.postNow = true; } // tentar de novo = posta já
  persist();
  setImmediate(work);
  setImmediate(publishDue);
  return j;
}
function remove(id) {
  const j = get(id);
  if (!j) return;
  fs.rmSync(path.join(JOBS_DIR, id), { recursive: true, force: true });
  jobs = jobs.filter((x) => x.id !== id);
  persist();
}

/** Apaga arquivos de vídeos já postados com mais de 5 dias (para não lotar o disco) */
function cleanup() {
  const limit = Date.now() - 5 * 86400000;
  for (const j of jobs) {
    if ((j.status === 'done' || j.status === 'failed') && new Date(j.createdAt).getTime() < limit && j.files && j.files.length) {
      fs.rmSync(path.join(JOBS_DIR, j.id), { recursive: true, force: true });
      j.files = [];
    }
  }
  persist();
}

// ---------- YouTube: enviar vídeos antigos (já produzidos) em fila espaçada ----------
const YTQ_FILE = path.join(DATA_DIR, 'yt-fila.json');
/** agenda os vídeos prontos de um perfil que ainda não estão no YouTube: perDay por dia, com intervalo entre eles */
function youtubeBackfill(profileId, { perDay = 3, gapHours = 4, ids = null } = {}) {
  const p = config.getProfile(profileId);
  if (!p || !p.youtube.refreshToken) throw new Error('Conecte o YouTube neste perfil primeiro');
  const q = readJSON(YTQ_FILE, []);
  const queued = new Set(q.map((x) => x.jobId));
  const list = jobs.filter((j) => j.profileId === profileId && j.status === 'done' && (j.type === 'video' || j.type === 'edit') && !(j.results || {}).youtube && !queued.has(j.id) && (!ids || ids.includes(j.id))
    && (j.files || []).some((f) => /\.mp4$/i.test(f) && fs.existsSync(path.join(DATA_DIR, f))))
    .sort((a, b) => String(a.postedAt || a.createdAt).localeCompare(String(b.postedAt || b.createdAt)));
  let t = Math.max(Date.now(), ...q.map((x) => new Date(x.at).getTime() + gapHours * 3600e3).filter(Boolean));
  let day = new Date(t).toDateString(), n = q.filter((x) => new Date(x.at).toDateString() === day).length;
  const dayStart = (ms) => { const d = new Date(ms); if (d.getHours() < 10) { d.setHours(10, 0, 0, 0); return d.getTime(); } return ms; };
  t = dayStart(t); if (new Date(t).getHours() >= 21) n = perDay;
  for (const j of list) {
    if (n >= perDay) { const d = new Date(t); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); t = d.getTime(); day = d.toDateString(); n = 0; }
    q.push({ jobId: j.id, profileId, at: new Date(t).toISOString(), title: j.title });
    n++; t += gapHours * 3600e3;
    if (new Date(t).getHours() >= 22 || new Date(t).toDateString() !== day) n = perDay;
  }
  writeJSON(YTQ_FILE, q);
  return q;
}
let ytBusy = false;
async function youtubeBackfillTick() {
  if (ytBusy || config.load().settings.paused) return;
  const q = readJSON(YTQ_FILE, []);
  const it = q.find((x) => new Date(x.at).getTime() <= Date.now());
  if (!it) return;
  ytBusy = true;
  try {
    const job = jobs.find((j) => j.id === it.jobId);
    const p = config.getProfile(it.profileId);
    if (job && p && p.youtube.refreshToken && !(job.results || {}).youtube) {
      const file = path.join(DATA_DIR, job.files.find((f) => /\.mp4$/i.test(f)));
      const desc = job.description || job.caption || '';
      job.results = job.results || {};
      job.results.youtube = await youtube.uploadVideo(p, file, { title: job.title || 'Caso', description: desc, tags: (job.script && job.script.hashtags) || [] });
      persist();
    }
    writeJSON(YTQ_FILE, readJSON(YTQ_FILE, []).filter((x) => x.jobId !== it.jobId));
  } catch (e) {
    logger.warn('YouTube (envio antigo): ' + e.message);
    const all = readJSON(YTQ_FILE, []); const x = all.find((y) => y.jobId === it.jobId);
    if (x) { x.tries = (x.tries || 0) + 1; x.at = new Date(Date.now() + (/quota/i.test(e.message) ? 20 : 1) * 3600e3).toISOString(); x.error = e.message.slice(0, 200); }
    writeJSON(YTQ_FILE, all.filter((y) => (y.tries || 0) < 6));
  } finally { ytBusy = false; }
}
const youtubeQueue = () => readJSON(YTQ_FILE, []);

module.exports = { youtubeBackfill, youtubeBackfillTick, youtubeQueue, pauseCurrent, performance, enqueue, list, get, approve, retry, remove, work, cleanup, persist, cancel, setPublishAt, publishDue, REFS_DIR, isBusy: () => busy };

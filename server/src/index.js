// KatCod — servidor principal (roda 24h neste PC; a página pode ficar fechada)
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const config = require('./config');
const jobs = require('./jobs');
const scheduler = require('./scheduler');
const analytics = require('./analytics');
const nara = require('./nara');
const llm = require('./ai/llm');
const voice = require('./ai/voice');
const youtube = require('./publish/youtube');
const instagram = require('./publish/instagram');
const tiktok = require('./publish/tiktok');
const { DATA_DIR, WEB_DIR, logger, nowInTz, uid } = require('./util');
const { FONTS_DIR } = require('./media/fonts');
const fonts = require('./media/fonts');
const refs = require('./media/refs');
const topics = require('./topics');
const hotspot = require('./hotspot');
const xiaozhi = require('./xiaozhi');
const aiimages = require('./media/aiimages');
const { organizeProfile } = require('./profileSetup');
const ads = require('./ads');
const editor = require('./media/editor');
const dashboard = require('./dashboard');

const PORT = Number(process.env.PORT) || 8080;
let lastDevice = null; // última vez que o Atom S3R falou com o KatCod
const MIME = { '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/mp4', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

function send(res, code, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const data = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  // informa o tamanho (o Atom S3R precisa dele para tocar o áudio da resposta)
  res.writeHead(code, { 'Content-Type': isBuf ? 'application/octet-stream' : typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json', 'Content-Length': Buffer.byteLength(data), ...headers });
  res.end(data);
}

function readBody(req, limit = 120 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('Arquivo grande demais'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function json(req) {
  const b = await readBody(req);
  return b.length ? JSON.parse(b.toString('utf8')) : {};
}

function serveFile(res, file, req) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'não encontrado' });
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const size = fs.statSync(file).size;
  const range = req.headers.range;
  if (range && type === 'video/mp4') {
    const [s, e] = range.replace('bytes=', '').split('-');
    const start = Number(s);
    const end = e ? Number(e) : size - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

function authed(req, url, allowDevice = false) {
  const s = config.load().settings;
  const t = req.headers['x-nara-token'] || url.searchParams.get('t') || '';
  return t === s.adminToken || (allowDevice && t === s.deviceToken);
}

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push(i.address);
  return out;
}

function state() {
  const c = config.load();
  return {
    ...config.publicView(),
    now: nowInTz(c.settings.timezone),
    today: scheduler.today(),
    jobs: jobs.list().slice(-80).reverse(),
    busy: jobs.isBusy(),
    stats: analytics.summary(),
    dash: (() => { try { return dashboard.build(); } catch (e) { return { error: e.message }; } })(),
    ads: (() => { try { const v = ads.view(); return { monthSpend: v.monthSpend, monthlyCap: v.monthlyCap, active: v.list.filter((a) => a.status === 'ativo').length }; } catch (_) { return {}; } })(),
    statsHistory: analytics.all(),
    conversation: nara.conversation().slice(-30),
    logs: logger.recent().slice(-120),
    system: { claude: llm.claudeAvailable(), addresses: lanAddresses(), port: PORT, uptime: Math.round(process.uptime()), node: process.version, freeMem: Math.round(os.freemem() / 1048576), device: lastDevice, hotspot: hotspot.status(), xiaozhi: xiaozhi.status() },
  };
}

const okPage = (msg) => `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;background:#0d1117;color:#e6edf3;display:grid;place-items:center;height:100vh;margin:0;text-align:center;padding:16px"><div><h2>${msg}</h2><p><a style="color:#7ee0c3" href="/">Voltar para o KatCod</a></p></div>`;

async function route(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;

  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-nara-token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  if (m === 'OPTIONS') return send(res, 204, '');

  // ---------- páginas ----------
  if (m === 'GET' && (p === '/' || p === '/index.html')) return serveFile(res, path.join(WEB_DIR, 'index.html'), req);
  if (m === 'GET' && p === '/api/ping') return send(res, 200, { ok: true, name: 'KatCod' });
  // fontes da página (Anton, Bebas, Poppins...) — mesmas das legendas
  if (m === 'GET' && p.startsWith('/assets/fonts/')) {
    const file = path.join(FONTS_DIR, path.basename(decodeURIComponent(p)));
    return serveFile(res, file, req);
  }

  if (m === 'GET' && p === '/oauth/youtube/callback') {
    try {
      if (url.searchParams.get('error')) throw new Error(url.searchParams.get('error'));
      const prof = await youtube.exchangeCode(url.searchParams.get('state'), url.searchParams.get('code'));
      return send(res, 200, okPage(`✅ YouTube conectado ao perfil “${prof.name}” (${prof.youtube.channelTitle || 'canal'})`));
    } catch (e) {
      return send(res, 400, okPage('❌ ' + e.message));
    }
  }

  // retorno do login do TikTok (quando o Redirect URI aponta para a página-ponte, ela manda o navegador para cá)
  if (m === 'GET' && p === '/oauth/tiktok/callback') {
    try {
      if (url.searchParams.get('error')) throw new Error(url.searchParams.get('error_description') || url.searchParams.get('error'));
      const prof = await tiktok.exchangeCode(url.searchParams.get('state'), url.searchParams.get('code'));
      return send(res, 200, okPage(`TikTok conectado ao perfil “${prof.name}”${prof.tiktok.username ? ` (@${prof.tiktok.username})` : ''}`));
    } catch (e) {
      return send(res, 400, okPage('Não conectou: ' + e.message));
    }
  }

  // ---------- Atom S3R ----------
  if (p.startsWith('/api/device/')) {
    const ip = String(req.socket.remoteAddress || '').replace('::ffff:', '');
    const okToken = authed(req, url, true);
    lastDevice = { at: new Date().toISOString(), ip, path: p, ok: okToken };
    if (p !== '/api/device/status') logger.info(`Atom S3R (${ip}) chamou ${p}${okToken ? '' : ' — TOKEN ERRADO'}`);
    if (!okToken) return send(res, 401, { error: 'token inválido' });
    if (m === 'POST' && p === '/api/device/wake') return send(res, 200, { ...(await nara.wake()), audio: !!nara.lastAudio() });
    if (m === 'POST' && p === '/api/device/voice') {
      const wav = await readBody(req, 4 * 1024 * 1024);
      const r = await nara.voice(wav, { requireWake: url.searchParams.get('wake') !== '0' });
      return send(res, 200, { heard: r.heard, reply: r.reply, audio: !!(r.reply && nara.lastAudio()) });
    }
    if (m === 'GET' && p === '/api/device/audio') {
      // ?part=N → resposta falada em partes (o Atom começa a tocar a 1ª frase enquanto as outras ficam prontas)
      if (url.searchParams.has('part')) {
        const r = nara.audioPart(Number(url.searchParams.get('part')) || 0);
        if (r.status === 'ready') return send(res, 200, r.pcm, { 'Content-Type': 'application/octet-stream', 'X-Sample-Rate': '24000' });
        if (r.status === 'wait') { res.writeHead(202, { 'Content-Length': 0 }); return res.end(); }
        res.writeHead(204); return res.end();
      }
      const a = nara.lastAudio();
      return a ? send(res, 200, a, { 'Content-Type': 'application/octet-stream', 'X-Sample-Rate': '24000' }) : send(res, 404, { error: 'sem áudio' });
    }
    if (m === 'GET' && p === '/api/device/status') {
      const t = scheduler.today();
      return send(res, 200, { ok: true, done: t.filter((s) => s.status === 'done').length, total: t.length, busy: jobs.isBusy() });
    }
  }

  // ---------- arquivos gerados (vídeos/imagens) ----------
  if (m === 'GET' && p.startsWith('/files/')) {
    if (!authed(req, url)) return send(res, 401, { error: 'token inválido' });
    const rel = decodeURIComponent(p.slice(7));
    const file = path.resolve(DATA_DIR, rel);
    if (!file.startsWith(path.resolve(DATA_DIR) + path.sep) || /config\.json|\.log/.test(file)) return send(res, 403, { error: 'proibido' });
    return serveFile(res, file, req);
  }

  if (!p.startsWith('/api/')) {
    const file = path.resolve(WEB_DIR, '.' + p);
    if (file.startsWith(WEB_DIR)) return serveFile(res, file, req);
    return send(res, 404, { error: 'não encontrado' });
  }

  // ---------- API da página (precisa da senha) ----------
  if (p === '/api/login' && m === 'POST') {
    const b = await json(req);
    return b.token === config.load().settings.adminToken ? send(res, 200, { ok: true }) : send(res, 401, { error: 'Senha errada' });
  }
  if (!authed(req, url)) return send(res, 401, { error: 'Senha necessária' });

  if (m === 'GET' && p === '/api/state') return send(res, 200, state());

  if (m === 'POST' && p === '/api/settings') {
    const body = await json(req);
    const wasPaused = config.load().settings.paused;
    config.updateSettings(body);
    const s = config.load().settings;
    if (body.paused === true && !wasPaused) {
      jobs.pauseCurrent(); // a produção em andamento para na próxima etapa e volta para a fila
      logger.info('KatCod PARADO pela página (agenda, produção e tarefas automáticas)');
    }
    if (body.paused === false && wasPaused) {
      logger.info('KatCod INICIADO pela página');
      setImmediate(jobs.work);
    }
    if (body.xiaozhi) xiaozhi.restart();
    if (body.hotspot) {
      if (s.hotspot.enabled) await hotspot.keep();
      else await hotspot.stop();
    }
    return send(res, 200, state());
  }
  if (m === 'POST' && p === '/api/profiles') {
    const prof = config.upsertProfile(await json(req));
    try { refs.folders(prof); } catch (_) {} // cria as pastas de referências do perfil
    return send(res, 200, { profile: config.publicView().profiles.find((x) => x.id === prof.id) });
  }
  let mm;
  // organiza o perfil sozinho a partir de uma descrição simples do dono
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)\/organize$/)) && m === 'POST') {
    const b = await json(req);
    return send(res, 200, await organizeProfile(mm[1], b.description));
  }
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)$/)) && m === 'DELETE') {
    config.deleteProfile(mm[1]);
    return send(res, 200, { ok: true });
  }
  // capa, logo, referência do vídeo e referência do carrossel
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)\/image$/)) && m === 'POST') {
    const b = await json(req);
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    const field = { cover: 'coverImage', logo: 'logoImage', reference: 'referenceImage', carousel: 'carouselReference' }[b.kind];
    if (!field) return send(res, 400, { error: 'tipo de imagem inválido' });
    const analysisField = { reference: 'styleAnalysis', carousel: 'carouselStyleAnalysis' }[b.kind];
    if (!b.dataUrl) {
      prof[field] = '';
      if (analysisField) prof[analysisField] = '';
      config.save();
      return send(res, 200, { ok: true });
    }
    const match = String(b.dataUrl).match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/);
    if (!match) return send(res, 400, { error: 'Envie uma imagem PNG, JPG ou WEBP' });
    const name = `${prof.id}_${b.kind}_${uid()}.${match[1].replace('jpeg', 'jpg')}`;
    fs.writeFileSync(path.join(jobs.REFS_DIR, name), Buffer.from(match[2], 'base64'));
    const old = prof[field];
    if (old && old !== name) fs.rmSync(path.join(jobs.REFS_DIR, old), { force: true });
    prof[field] = name;
    if (analysisField) prof[analysisField] = '';
    config.save();
    if (!analysisField) return send(res, 200, { ok: true, file: name });
    try {
      const st = await llm.analyzeStyle(path.join(jobs.REFS_DIR, name));
      prof[analysisField] = (st.style_prompt || '') + (st.mood ? ` (clima: ${st.mood})` : '');
      config.save();
      return send(res, 200, { ok: true, file: name, analysis: prof[analysisField], palette: st.palette || [] });
    } catch (e) {
      return send(res, 200, { ok: true, file: name, analysis: '', warning: 'Imagem salva. A análise do estilo será feita na próxima produção: ' + e.message });
    }
  }
  // ---------- pastas de referências do perfil ----------
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)\/refs(?:\/(open|clear|reorganize))?$/))) {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    if (m === 'GET' && !mm[2]) return send(res, 200, refs.list(prof));
    const b = await json(req);
    if (m === 'POST' && mm[2] === 'reorganize') return send(res, 200, { started: require('./profileSetup').reorganizeWithRefs(prof.id) });
    if (m === 'POST' && mm[2] === 'open') return send(res, 200, { dir: refs.open(prof, b.kind) });
    if (m === 'POST' && !mm[2]) {
      const names = [];
      for (const it of b.items || [b]) names.push(refs.add(prof, b.kind, it.dataUrl, it.name));
      const re = require('./profileSetup').reorganizeWithRefs(prof.id); // a IA vê as referências e refaz os prompts
      return send(res, 200, { added: names, reorganizing: re, ...refs.list(prof) });
    }
  }
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)\/refs\/(video|carousel)\/([^/]+)$/)) && m === 'DELETE') {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    refs.remove(prof, mm[2], decodeURIComponent(mm[3]));
    return send(res, 200, refs.list(prof));
  }
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)\/refimg\/(video|carousel)\/([^/]+)$/)) && m === 'GET') {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    return serveFile(res, refs.fileOf(prof, mm[2], decodeURIComponent(mm[3])), req);
  }
  // ---------- banco de temas ----------
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)\/topics(\/clear)?$/))) {
    if (m === 'GET' && !mm[2]) return send(res, 200, topics.view(mm[1]));
    if (m === 'POST' && mm[2]) { topics.clearBank(mm[1]); return send(res, 200, topics.view(mm[1])); }
  }
  if (m === 'GET' && p === '/api/voices') {
    return send(res, 200, { narration: await llm.voices(), nara: voice.NARA_VOICES });
  }
  if (m === 'GET' && p === '/api/health') return send(res, 200, require('./health').check());
  if (m === 'GET' && p === '/api/system') return send(res, 200, require('./system').info());
  if (m === 'GET' && p === '/api/anim-styles') return send(res, 200, { styles: require('./media/animstyles').list() });
  if (m === 'GET' && p === '/api/voices/search') {
    try { return send(res, 200, await llm.searchVoices(String(url.searchParams.get("q") || '').slice(0, 60), url.searchParams.get("lang") || "", Number(url.searchParams.get("page")) || 1)); } catch (e) { return send(res, 400, { error: e.message }); }
  }
  if (m === 'GET' && p === '/api/fonts') return send(res, 200, { fonts: fonts.list() });
  if (m === 'POST' && p === '/api/fonts') {
    const b = await json(req);
    const added = await fonts.addFromEmbed(b.code);
    return send(res, 200, { added, fonts: fonts.list() });
  }
  if ((mm = p.match(/^\/api\/fonts\/([\w.-]+)$/)) && m === 'DELETE') {
    fonts.remove(mm[1]);
    return send(res, 200, { fonts: fonts.list() });
  }
  // amostra da voz de narração (Fish Audio — custa centavos)
  if (m === 'POST' && p === '/api/voice/preview') {
    const b = await json(req);
    const text = String(b.text || 'Olá! Esta é a voz que vai narrar os vídeos deste perfil.').slice(0, 300);
    const pcm = await llm.tts(text, b.voice || llm.DEFAULT_VOICE);
    return send(res, 200, llm.pcmToWav(pcm), { 'Content-Type': 'audio/wav' });
  }
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)\/reference$/)) && m === 'POST') {
    const b = await json(req);
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    if (!b.dataUrl) {
      prof.referenceImage = '';
      prof.styleAnalysis = '';
      config.save();
      return send(res, 200, { ok: true });
    }
    const match = String(b.dataUrl).match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/);
    if (!match) return send(res, 400, { error: 'Envie uma imagem PNG, JPG ou WEBP' });
    const name = `${prof.id}_${uid()}.${match[1].replace('jpeg', 'jpg')}`;
    fs.writeFileSync(path.join(jobs.REFS_DIR, name), Buffer.from(match[2], 'base64'));
    prof.referenceImage = name;
    prof.styleAnalysis = '';
    config.save();
    try {
      const st = await llm.analyzeStyle(path.join(jobs.REFS_DIR, name));
      prof.styleAnalysis = (st.style_prompt || '') + (st.mood ? ` (clima: ${st.mood})` : '');
      config.save();
      return send(res, 200, { ok: true, analysis: prof.styleAnalysis, palette: st.palette || [] });
    } catch (e) {
      return send(res, 200, { ok: true, analysis: '', warning: 'Imagem salva. A análise do estilo será feita depois: ' + e.message });
    }
  }
  if (m === 'POST' && p === '/api/jobs') {
    const b = await json(req);
    return send(res, 200, { job: jobs.enqueue({ profileId: b.profileId, type: b.type || 'video', topic: b.topic || '', reason: b.test ? 'teste (não posta)' : 'manual (página)', test: !!b.test }) });
  }
  if ((mm = p.match(/^\/api\/jobs\/([\w-]+)\/cancel$/)) && m === 'POST') return send(res, 200, { job: jobs.cancel(mm[1]) });
  if ((mm = p.match(/^\/api\/jobs\/([\w-]+)\/time$/)) && m === 'POST') {
    const b = await json(req);
    return send(res, 200, { job: jobs.setPublishAt(mm[1], b.publishAt) });
  }
  if (p === '/api/schedule/slot' && m === 'POST') {
    const b = await json(req);
    return send(res, 200, { today: scheduler.editSlot(b.key, { time: b.time, skip: !!b.skip }) });
  }
  // imagem por IA avulsa (pedido do dono pela página ou pelo KatCod)
  if (p === '/api/ai-image' && m === 'POST') {
    const b = await json(req);
    const prof = b.profileId ? config.getProfile(b.profileId) : null;
    const vertical = b.format !== 'feed';
    const img = await aiimages.generate(String(b.prompt || '').slice(0, 1500), { width: vertical ? 720 : 1080, height: vertical ? 1280 : 1350, style: b.useStyle !== false && prof ? prof.imagePrompt : '' });
    return send(res, 200, { url: '/files/' + path.relative(DATA_DIR, img.file).replace(/\\/g, '/'), file: img.file });
  }
  if ((mm = p.match(/^\/api\/jobs\/([\w-]+)\/(approve|retry)$/)) && m === 'POST') {
    return send(res, 200, { job: mm[2] === 'approve' ? jobs.approve(mm[1]) : jobs.retry(mm[1]) });
  }
  if ((mm = p.match(/^\/api\/jobs\/([\w-]+)$/)) && m === 'DELETE') {
    jobs.remove(mm[1]);
    return send(res, 200, { ok: true });
  }
  if ((mm = p.match(/^\/api\/youtube\/auth\/([\w-]+)$/)) && m === 'GET') return send(res, 200, { url: youtube.authUrl(mm[1]) });
  // vídeos antigos (já produzidos) para o YouTube, espaçados
  if ((mm = p.match(/^\/api\/youtube\/backfill\/([\w-]+)$/))) {
    if (m === 'GET') return send(res, 200, { queue: jobs.youtubeQueue().filter((x) => x.profileId === mm[1]) });
    if (m === 'POST') {
      const b = await json(req);
      try { const q = jobs.youtubeBackfill(mm[1], { perDay: Math.min(6, Math.max(1, Number(b.perDay) || 3)) }); return send(res, 200, { queue: q.filter((x) => x.profileId === mm[1]) }); } catch (e) { return send(res, 400, { error: e.message }); }
    }
  }
  if (m === 'POST' && p === '/api/youtube/code') {
    const b = await json(req);
    let code = String(b.code || '').trim();
    let profileId = b.profileId;
    if (/^https?:\/\//.test(code)) {
      const u = new URL(code);
      profileId = u.searchParams.get('state') || profileId;
      code = u.searchParams.get('code');
    }
    const prof = await youtube.exchangeCode(profileId, code);
    return send(res, 200, { ok: true, channel: prof.youtube.channelTitle });
  }
  // ---------- TikTok ----------
  if ((mm = p.match(/^\/api\/tiktok\/auth\/([\w-]+)$/)) && m === 'GET') return send(res, 200, { url: tiktok.authUrl(mm[1]) });
  if (m === 'POST' && p === '/api/tiktok/code') {
    // o dono cola o endereço inteiro que apareceu depois do login (ou só o código)
    const b = await json(req);
    let code = String(b.code || '').trim();
    let state = b.state || b.profileId;
    if (/^https?:\/\//.test(code)) {
      const u = new URL(code);
      state = u.searchParams.get('state') || state;
      code = u.searchParams.get('code');
    }
    const prof = await tiktok.exchangeCode(state, code);
    return send(res, 200, { ok: true, username: prof.tiktok.username });
  }
  if ((mm = p.match(/^\/api\/tiktok\/([\w-]+)\/creator$/)) && m === 'GET') {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    const info = await tiktok.creatorInfo(prof);
    return send(res, 200, { ...info, labels: tiktok.PRIVACY_LABEL });
  }
  if ((mm = p.match(/^\/api\/tiktok\/([\w-]+)\/disconnect$/)) && m === 'POST') {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    Object.assign(prof.tiktok, { enabled: false, accessToken: '', refreshToken: '', expiresAt: '', refreshExpiresAt: '', openId: '', username: '', nickname: '' });
    config.save();
    return send(res, 200, { ok: true });
  }
  // ---------- vídeos gravados para o KatCod editar ----------
  if ((mm = p.match(/^\/api\/edits\/([\w-]+)$/)) && m === 'GET') {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    return send(res, 200, editor.listRecordings(prof));
  }
  // envio do vídeo pela página (arquivo grande: vai direto para o disco, sem limite de tamanho)
  if ((mm = p.match(/^\/api\/edits\/([\w-]+)\/upload$/)) && m === 'POST') {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    const name = path.basename(String(url.searchParams.get('name') || 'video.mp4')).replace(/[^\w.\- ]/g, '_');
    if (!editor.VIDEO.test(name)) return send(res, 400, { error: 'Envie um vídeo (MP4, MOV, MKV, WEBM)' });
    const dir = editor.inboxDir(prof);
    let out = path.join(dir, name);
    for (let i = 2; fs.existsSync(out); i++) out = path.join(dir, name.replace(/(\.\w+)$/, `-${i}$1`));
    await new Promise((resolve, reject) => {
      const ws = fs.createWriteStream(out);
      req.pipe(ws);
      ws.on('finish', resolve);
      ws.on('error', reject);
      req.on('error', reject);
    });
    const job = jobs.enqueue({ profileId: prof.id, type: 'edit', topic: path.basename(out), reason: 'vídeo enviado pela página', source: out });
    editor.markSeen(`${out}|${fs.statSync(out).size}`, job.id);
    return send(res, 200, { job });
  }
  if ((mm = p.match(/^\/api\/edits\/([\w-]+)\/(open|openref)$/)) && m === 'POST') {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    const dir = mm[2] === 'open' ? editor.inboxDir(prof) : editor.refDir(prof);
    require('child_process').spawn(process.platform === 'win32' ? 'explorer.exe' : 'xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
    return send(res, 200, { dir });
  }
  // ---------- anúncios (Meta) ----------
  if (m === 'GET' && p === '/api/ads') return send(res, 200, ads.view());
  if ((mm = p.match(/^\/api\/ads\/discover\/([\w-]+)$/)) && m === 'GET') {
    const prof = config.getProfile(mm[1]);
    if (!prof) return send(res, 404, { error: 'perfil não encontrado' });
    return send(res, 200, await ads.discover(prof));
  }
  if (m === 'POST' && p === '/api/ads/preview') return send(res, 200, await ads.preview(await json(req)));
  if (m === 'POST' && p === '/api/ads') {
    const b = await json(req);
    if (b.confirm !== true) return send(res, 400, { error: 'Confirme o valor antes de criar o anúncio' });
    return send(res, 200, { ad: await ads.create(b), ...ads.view() });
  }
  if ((mm = p.match(/^\/api\/ads\/([\w-]+)\/(pausar|retomar|cancelar)$/)) && m === 'POST') return send(res, 200, { ad: await ads.setStatus(mm[1], mm[2]), ...ads.view() });
  if (m === 'POST' && p === '/api/ads/refresh') { await ads.refresh(); return send(res, 200, ads.view()); }
  if (m === 'POST' && p === '/api/instagram/test') {
    const b = await json(req);
    const prof = config.getProfile(b.profileId);
    const r = await instagram.accountStats(prof);
    analytics.refreshProfile(prof.id).catch(() => {}); // já guarda os números para o painel
    return send(res, 200, r);
  }
  // números de um perfil na hora (seguidores, posts, média de views)
  if ((mm = p.match(/^\/api\/profiles\/([\w-]+)\/stats$/)) && m === 'POST') {
    return send(res, 200, { stats: await analytics.refreshProfile(mm[1]) });
  }
  if (m === 'POST' && p === '/api/nara/command') {
    const b = await json(req);
    return send(res, 200, await nara.command(b.text));
  }
  if (m === 'POST' && p === '/api/nara/briefing') return send(res, 200, { reply: await nara.briefing() });
  if (m === 'POST' && p === '/api/stats/refresh') return send(res, 200, { stats: await analytics.snapshot() });
  if (m === 'POST' && p === '/api/test/keys') {
    const out = {};
    const s = config.load().settings;
    const t = async (name, ok, fn) => {
      if (!ok) return (out[name] = 'não configurada');
      try { await fn(); out[name] = 'ok ✅'; } catch (e) { out[name] = '❌ ' + (llm.claudeErrorMessage(e) || e.message).slice(0, 160); }
    };
    await t('DeepSeek (cérebro)', s.deepseekKey, () => llm.deepseekChat([{ role: 'user', content: 'Responda só: ok' }], { maxTokens: 5 }));
    await t(s.anthropicKey ? 'Claude (motor, chave API)' : 'Claude (motor, assinatura neste PC)', llm.claudeAvailable(), () => llm.claudeAsk('Responda curto.', 'Responda só: ok', { maxTokens: 2000 }));
    await t('Fish Audio (narração dos vídeos)', llm.fishKey(), async () => { const pcm = await llm.tts('Oi.', llm.DEFAULT_VOICE); if (!pcm.length) throw new Error('sem áudio'); });
    await t('Voz do assistente (grátis)', true, async () => { if (!(await voice.synth('Olá, eu sou a assistente do KatCod.'))) throw new Error('sem voz — rode de novo o instalador'); });
    await t('Groq (ouvir o Atom)', s.groqKey, async () => { const r = await voice.transcribe(llm.pcmToWav(Buffer.alloc(32000))); if (r == null) throw new Error('sem chave'); });
    return send(res, 200, out);
  }
  if (m === 'POST' && p === '/api/nara/test-voice') {
    await nara.speak('Oi! Eu sou a assistente do KatCod. Estou pronta para trabalhar.');
    return send(res, 200, { ok: true });
  }
  if (m === 'GET' && p === '/api/schedule/preview') {
    const prof = config.getProfile(url.searchParams.get('profileId'));
    return send(res, 200, { slots: prof ? scheduler.slotsFor(prof, nowInTz(config.load().settings.timezone).date) : [] });
  }
  return send(res, 404, { error: 'rota não encontrada' });
}

const server = http.createServer((req, res) => {
  route(req, res).catch((e) => {
    logger.error(`${req.method} ${req.url}:`, e.message);
    if (!res.headersSent) send(res, 500, { error: e.message });
  });
});

// ---------- tarefas diárias ----------
scheduler.daily('estatisticas-manha', '06:30', () => analytics.snapshot());
scheduler.daily('estatisticas-tarde', '14:30', () => analytics.snapshot(), 120);
scheduler.daily('estatisticas-noite', '23:45', () => analytics.snapshot(), 14);
scheduler.daily('limpeza', '03:10', () => jobs.cleanup());
scheduler.daily('anuncios-manha', '07:00', () => ads.refresh());
scheduler.daily('anuncios-noite', '22:00', () => ads.refresh(), 60);
scheduler.daily('token-instagram', '04:20', async () => {
  for (const prof of config.load().profiles) await instagram.refreshToken(prof);
});
scheduler.daily('briefing', () => config.load().settings.nara.briefingTime, () => nara.briefing(), 45);

process.on('uncaughtException', (e) => logger.error('Erro inesperado:', e));
process.on('unhandledRejection', (e) => logger.error('Promessa rejeitada:', e));

server.listen(PORT, '0.0.0.0', () => {
  const s = config.load().settings;
  logger.info('==============================================');
  logger.info(` NARA rodando na porta ${PORT}`);
  logger.info(` Neste PC:     http://localhost:${PORT}`);
  for (const a of lanAddresses()) logger.info(` Na rede:      http://${a}:${PORT}`);
  logger.info(` Senha da página: ${s.adminToken}`);
  logger.info(` Token do Atom S3R: ${s.deviceToken}`);
  logger.info('==============================================');
  scheduler.start();
  hotspot.start();
  require('./health').start(); // verificador automático de todos os perfis
  xiaozhi.start();
  voice.startWorker().then(() => logger.info("Motor de voz ligado")).catch((e) => logger.warn("Motor de voz:", e.message));
  jobs.work();
  fonts.ensureDefaults();
  setTimeout(() => {
    const today = nowInTz(s.timezone).date;
    if (!analytics.all()[today] && config.load().profiles.length) analytics.snapshot().catch(() => {});
  }, 60000);
});

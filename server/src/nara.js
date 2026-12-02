// A "cabeça" do KatCod: briefing do dia, entender pedidos e falar
const config = require('./config');
const llm = require('./ai/llm');
const voiceIO = require('./ai/voice');
const jobs = require('./jobs');
const scheduler = require('./scheduler');
const analytics = require('./analytics');
const { nowInTz, addDays, extractJSON, logger } = require('./util');
const { dateLine } = require('./ai/writer');

const conversation = [];
let lastAudio = null; // PCM 24kHz para o Atom S3R (se tiver alto-falante)
let lastReply = '';

function remember(role, text) {
  conversation.push({ role, text, at: new Date().toISOString() });
  if (conversation.length > 60) conversation.shift();
}

let speaking = Promise.resolve();
// de onde veio o pedido atual: 'device' (Atom S3R) ou 'page' (página / agenda)
let origin = 'page';
// até quando o KatCod está falando (o que o Atom captar nesse tempo é a própria voz dela → ignorado)
let speakUntil = 0;
let timing = {}; // cronômetro das etapas da resposta por voz

// resposta falada em partes para o Atom (a 1ª frase sai rápido; as outras ficam prontas enquanto ela fala)
let parts = { id: 0, pcm: [], done: true };

/**
 * Quebra o texto em partes para falar: a 1ª é só o começo (fica pronta em ~1 s e o Atom já começa),
 * as outras são frases inteiras.
 */
function sentences(text) {
  const raw = String(text).match(/[^.!?…]+[.!?…]+["”']?|[^.!?…]+$/g) || [text];
  const out = [];
  for (const r of raw.map((x) => x.trim()).filter(Boolean)) {
    if (out.length && (out[out.length - 1].length < 30 || r.length < 12)) out[out.length - 1] += ' ' + r;
    else out.push(r);
  }
  // 1ª parte curtinha: corta na primeira vírgula se a frase for longa
  if (out.length && out[0].length > 45) {
    const m = out[0].match(/^(.{8,45}?[,;:])\s+(.+)$/);
    if (m) out.splice(0, 1, m[1], m[2]);
  }
  return out;
}
async function sentencePcm(t) {
  const f = await voiceIO.synth(t);
  return f ? voiceIO.toPcm(f) : null;
}

/** Fala com a voz do KatCod (grátis): no Atom S3R (pedido pelo Atom) ou nas caixas de som do PC */
async function speak(text) {
  lastReply = text;
  remember('nara', text);
  lastAudio = null;
  const s = config.load().settings.nara;
  const toDevice = s.speakOnDevice && origin === 'device';
  // pedido feito pelo Atom → responde SÓ no Atom (evita o Atom ouvir as caixas do PC e entrar em loop)
  const toPc = s.speakOnPhone && !toDevice;
  // estimativa de duração (~14 letras por segundo) para ignorar o que o Atom captar enquanto ela fala
  speakUntil = Date.now() + (text.length / 14 + 4) * 1000;
  if (toDevice) {
    const id = parts.id + 1;
    const list = sentences(text);
    parts = { id, pcm: new Array(list.length).fill(undefined), total: list.length, done: false };
    // a 1ª parte (curtinha) vai SOZINHA, com prioridade; as outras saem juntas logo depois dela
    const one = (i) => sentencePcm(list[i])
      .then((pcm) => { if (parts.id === id) parts.pcm[i] = pcm || Buffer.alloc(0); })
      .catch((e) => { logger.warn('Voz:', e.message); if (parts.id === id) parts.pcm[i] = Buffer.alloc(0); });
    const first = one(0);
    const rest = first.then(() => Promise.all(list.slice(1).map((_, k) => one(k + 1))));
    const synths = [first, rest];
    rest.then(() => { if (parts.id === id) parts.done = true; });
    timing.brainDone = timing.brainDone || Date.now();
    await synths[0];
    if (timing.t0) logger.info(`Tempos da voz: ouvir ${((timing.heard - timing.t0) / 1000).toFixed(1)}s, pensar ${((timing.brainDone - timing.heard) / 1000).toFixed(1)}s, 1ª frase ${((Date.now() - timing.brainDone) / 1000).toFixed(1)}s ("${list[0]}")`);
    timing = {};
    lastAudio = parts.pcm[0] && parts.pcm[0].length ? parts.pcm[0] : null;
    return text;
  }
  let file = null;
  if (toPc) {
    try { file = await voiceIO.synth(text); } catch (e) { logger.warn('Voz:', e.message); }
  }
  if (file) speakUntil = Date.now() + ((await voiceIO.audioSeconds(file)) + 3) * 1000;
  if (toPc) speaking = speaking.then(() => voiceIO.playOnPhone(file, text)).catch((e) => logger.warn('Alto-falante:', e.message));
  return text;
}
/** Parte N da última resposta falada (para o Atom) */
function audioPart(n) {
  if (n >= (parts.total || parts.pcm.length)) return { status: 'end' };
  const pcm = parts.pcm[n];
  if (pcm === undefined) return parts.done ? { status: 'end' } : { status: 'wait' };
  if (!pcm.length) return { status: 'ready', pcm: Buffer.alloc(4800) }; // parte que falhou: 0,1 s de silêncio
  return { status: 'ready', pcm };
}
/** Respostas faladas pelo Atom: curtas (mais rápidas de gerar e de ouvir) */
const shortVoice = () => (origin === 'device' ? ' A resposta será falada por um alto-falante pequeno: no máximo 2 frases curtas, sem listas.' : '');

function scheduleText() {
  return scheduler.today().map((s) => `${s.time} ${s.profile} ${s.type === 'video' ? 'vídeo' : s.type === 'carousel' ? 'carrossel' : s.type} (${s.status === 'done' ? 'já postado' : s.status})`).join('\n') || 'nada agendado';
}

// ---------- personalidade ----------
const DEFAULT_PERSONA =
  'Você é a assistente do KatCod (sistema de automação de conteúdo): brasileira, despojada, bem-humorada e parceira, que fala como uma amiga próxima. ' +
  'Usa palavras simples do dia a dia e gírias leves (tipo "bora", "tá", "fechou", "show", "olha só"), frases curtas e naturais. ' +
  'Nada de termos técnicos ou de escritório (nunca diga "fila de publicações", "variação registrada", "métricas", "slot", "status", "briefing"). ' +
  'Tem opinião própria, comemora quando algo dá certo, dá uma zoada leve quando cabe e sugere coisas práticas.';
function persona() {
  const n = config.load().settings.nara || {};
  return (
    (n.persona && n.persona.trim() ? n.persona.trim() : DEFAULT_PERSONA) +
    (n.ownerName ? ` O dono se chama ${n.ownerName}; chame pelo nome de vez em quando (não toda hora).` : '') +
    ' Tudo o que você escreve é FALADO em voz alta: sem emojis, sem listas, sem markdown, números por extenso quando for natural.' +
    ' Varie SEMPRE o jeito de falar: nunca comece duas respostas do mesmo jeito e não repita o que já disse na conversa.'
  );
}
/** Conversa recente (sem a mensagem atual) para o KatCod lembrar e não se repetir */
function recentHistory(n = 8) {
  return conversation.slice(-(n + 1), -1).map((m) => ({ role: m.role === 'voce' ? 'user' : 'assistant', content: m.text }));
}
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
function greetingFor(time) {
  const h = Number(String(time).slice(0, 2));
  return h < 12 ? 'manhã' : h < 18 ? 'tarde' : 'noite';
}

/** Números do dia, enxutos (o cérebro responde mais rápido com menos texto) */
function compactStatus() {
  const c = config.load();
  const sum = analytics.summary();
  const perfis = sum.perfis.map((r) => {
    const parts = [r.profile];
    if (r.instagram) parts.push(`Instagram ${r.instagram.seguidores} seguidores${r.instagram.variacao ? ` (${r.instagram.variacao > 0 ? '+' : ''}${r.instagram.variacao} desde ontem)` : ''}`);
    if (r.youtube) parts.push(`YouTube ${r.youtube.inscritos} inscritos${r.youtube.variacao ? ` (${r.youtube.variacao > 0 ? '+' : ''}${r.youtube.variacao})` : ''}`);
    return parts.join(': ');
  });
  const today = scheduler.today();
  return [
    `Perfis: ${perfis.join(' | ') || 'nenhum'}`,
    `Posts de ontem e hoje: ${sum.postsRecentes.map((p) => `${p.perfil} - ${p.titulo}`).join(' | ') || 'nenhum'}`,
    sum.falhas.length ? `Deu problema: ${sum.falhas.map((f) => `${f.perfil}: ${f.erro}`).join(' | ')}` : '',
    `Hoje: ${today.filter((s) => s.status === 'done').length} publicados de ${today.length} previstos; próximos: ${today.filter((s) => ['agendado', 'atrasado'].includes(s.status)).slice(0, 4).map((s) => `${s.time} ${s.profile}`).join(', ') || 'nada'}`,
    c.settings.paused ? 'O KatCod está PARADO (nada é postado até o dono mandar voltar).' : '',
  ].filter(Boolean).join('\n');
}

async function briefing() {
  const c = config.load();
  const now = nowInTz(c.settings.timezone);
  const short = origin === 'device';
  let text;
  try {
    text = await llm.brain(
      persona(),
      `Agora são ${now.time} (${greetingFor(now.time)}) de ${now.date}. O dono te chamou para saber como estão as coisas.\n` +
        `Dê um resumo falado de no máximo ${short ? 55 : 110} palavras: cumprimente do seu jeito (se ele disse "bom dia" de tarde, pode brincar com isso), ` +
        'conte o que importa nos números, avise o que precisa de atenção e diga o que vem por aí. Termine com uma sugestão ou pergunta curta.\n' +
        'Se a conversa mostra que você já deu esse resumo há pouco, NÃO repita: diga só o que mudou desde então, de outro jeito, ou puxe outro assunto útil.\n\n' +
        `SITUAÇÃO:\n${compactStatus()}`,
      { maxTokens: 400, temperature: 1.0, history: recentHistory() }
    );
  } catch (e) {
    text = `Opa! Tô sem conseguir pensar direito agora, deu um problema com a inteligência (${e.message.slice(0, 60)}). Mas hoje tem ${scheduler.today().length} conteúdos previstos.`;
  }
  return speak(text.replace(/[*#_`]/g, ''));
}

function profileOf(name) {
  const p = config.findProfileByName(name);
  if (!p) throw new Error(`não achei o perfil "${name}"`);
  return p;
}

// Campos de perfil que o KatCod pode mudar conversando com você
const EDITABLE = {
  name: 'text', niche: 'text', audience: 'text', tone: 'text', avoid: 'text', language: 'text',
  videoPrompt: 'text', carouselPrompt: 'text', captionPrompt: 'text', hashtags: 'text', endCardText: 'text',
  voice: 'text', voiceStyle: 'text', videoStyle: 'text', videoFormat: 'text', imageSource: 'text',
  videoSeconds: 'num', videosPerDay: 'num', carouselsPerDay: 'num', imagesPerDay: 'num', carouselSlides: 'num',
  windowStart: 'text', windowEnd: 'text', customTimes: 'text', carouselTimes: 'text', days: 'days',
  imagePrompt: 'text', aiImages: 'num', imageRules: 'text', videoMode: 'text', animStyle: 'text',
  autoPost: 'bool', enabled: 'bool', music: 'bool', endCard: 'bool', watermark: 'bool', learnFromResults: 'bool',
  'youtube.enabled': 'bool', 'youtube.privacy': 'text', 'youtube.rules': 'text', 'youtube.madeForKids': 'bool',
  'tiktok.enabled': 'bool', 'tiktok.videos': 'bool', 'tiktok.carousels': 'bool', 'edit.autoPost': 'bool', 'edit.watch': 'bool', 'edit.cutSilences': 'bool', 'edit.prompt': 'text', 'ads.enabled': 'bool',
  'instagram.enabled': 'bool', 'instagram.rules': 'text', 'instagram.reels': 'bool', 'instagram.carousels': 'bool', 'instagram.images': 'bool',
  'subtitle.font': 'text', 'subtitle.color': 'text', 'subtitle.highlight': 'text', 'subtitle.position': 'text', 'subtitle.wordsPerLine': 'num',
};
function applyFields(p, fields) {
  const changed = [];
  for (const [k, raw] of Object.entries(fields)) {
    const kind = EDITABLE[k];
    if (!kind) continue;
    let v = raw;
    if (kind === 'num') { v = Number(raw); if (!Number.isFinite(v)) continue; v = Math.max(0, Math.min(k === 'videoSeconds' ? 3600 : 50, v)); }
    if (kind === 'bool') v = raw === true || raw === 'true' || raw === 1 || raw === 'sim';
    if (kind === 'days') { if (!Array.isArray(raw)) continue; v = raw.map(Number).filter((d) => d >= 0 && d <= 6); }
    if (kind === 'text') v = String(raw ?? '').slice(0, 8000);
    const parts = k.split('.');
    let obj = p;
    for (const part of parts.slice(0, -1)) obj = obj[part] = obj[part] || {};
    obj[parts[parts.length - 1]] = v;
    changed.push(k);
  }
  return changed;
}

async function execute(a) {
  const c = config.load();
  const today = nowInTz(c.settings.timezone).date;
  switch (a.type) {
    case 'extra_post': {
      const p = profileOf(a.profile);
      const n = Math.min(5, Math.max(1, Number(a.count) || 1));
      const type = ['carousel', 'image'].includes(a.content) ? a.content : 'video';
      // o assistente às vezes repete o mesmo pedido: não cria outro igual feito há menos de 15 min
      const dup = jobs.list().find((j) => j.profileId === p.id && j.type === type && j.reason === 'pedido extra' &&
        ['queued', 'producing', 'ready'].includes(j.status) && Date.now() - new Date(j.createdAt).getTime() < 15 * 60000);
      if (dup && n === 1) return `já tem um ${type} extra de ${p.name} sendo feito (pedido há pouco), não criei outro`;
      let at = '';
      if (a.at) {
        if (!/^\d{1,2}:\d{2}$/.test(String(a.at).trim())) return 'hora inválida (use HH:MM)';
        at = nowInTz(config.load().settings.timezone).date + ' ' + String(a.at).trim().padStart(5, '0');
      }
      for (let i = 0; i < n; i++) jobs.enqueue({ profileId: p.id, type, topic: a.topic || '', reason: 'pedido extra', publishAt: at });
      return `ok, ${n} ${type} extra para ${p.name}` + (at ? `, vai postar às ${at.slice(11)}` : ', posta assim que ficar pronto (mín. 20 min depois do último post do perfil)');
    }
    case 'focus': {
      const p = profileOf(a.profile);
      p.boost = { extraVideos: Math.max(1, Number(a.extra) || 1), until: addDays(today, Math.max(1, Number(a.days) || 7) - 1) };
      config.save();
      return `foco em ${p.name} até ${p.boost.until}`;
    }
    case 'unfocus': {
      const p = profileOf(a.profile);
      p.boost = { extraVideos: 0, until: '' };
      config.save();
      return `foco removido de ${p.name}`;
    }
    case 'pause':
    case 'resume': {
      if (a.profile) {
        const p = profileOf(a.profile);
        p.enabled = a.type === 'resume';
      } else {
        c.settings.paused = a.type === 'pause';
        if (a.type === 'pause') jobs.pauseCurrent();
      }
      config.save();
      if (a.type === 'resume') setImmediate(jobs.work);
      return a.type;
    }
    case 'add_topic': {
      const p = profileOf(a.profile);
      p.topics.push(a.topic);
      config.save();
      return `tema anotado para ${p.name}`;
    }
    case 'set_count': {
      const p = profileOf(a.profile);
      const field = a.content === 'carousel' ? 'carouselsPerDay' : a.content === 'image' ? 'imagesPerDay' : 'videosPerDay';
      p[field] = Math.max(0, Math.min(20, Number(a.per_day) || 0));
      config.save();
      return `${field}=${p[field]} em ${p.name}`;
    }
    case 'update_profile': {
      const p = profileOf(a.profile);
      const changed = applyFields(p, a.fields || {});
      config.save();
      return changed.length ? `alterado em ${p.name}: ${changed.join(', ')}` : 'nada para alterar';
    }
    case 'create_profile': {
      if (!a.name) throw new Error('falta o nome do novo perfil');
      const p = config.upsertProfile({ name: String(a.name).slice(0, 60) });
      applyFields(p, a.fields || {});
      config.save();
      return `perfil ${p.name} criado`;
    }
    case 'cancel_post': {
      const p = profileOf(a.profile);
      const t = String(a.title || '').toLowerCase();
      const cand = jobs.list().filter((j) => j.profileId === p.id && ['queued', 'producing', 'ready', 'awaiting_approval'].includes(j.status) && (!a.content || j.type === a.content));
      const j = (t && cand.find((x) => String(x.title || x.topic || '').toLowerCase().includes(t))) || cand.find((x) => x.status === 'producing') || cand[0];
      if (!j) return `nada para cancelar em ${p.name}`;
      jobs.cancel(j.id);
      return `cancelado: ${j.title || j.type} (${p.name})`;
    }
    case 'set_time':
    case 'skip_post': {
      const p = profileOf(a.profile);
      const slots = scheduler.today().filter((s) => s.profileId === p.id && (!a.content || s.type === a.content) && !['done', 'publishing', 'cancelado', 'canceled', 'failed'].includes(s.status));
      const lista = slots.map((x) => `${x.type === 'video' ? 'vídeo' : 'carrossel'} ${x.time}`).join(', ') || 'nenhum';
      if (!slots.length) return `nenhum post de ${p.name} para mudar hoje (os de hoje já saíram). Para mudar os horários fixos de todo dia, mude customTimes/carouselTimes do perfil`;
      let s;
      if (a.time) {
        s = slots.find((x) => x.time === String(a.time).trim().padStart(5, '0'));
        if (!s) return `não achei post de ${p.name} às ${a.time}. Posts que ainda dá para mudar hoje: ${lista}`;
      } else if (slots.length > 1 && a.type === 'set_time') {
        return `${p.name} tem mais de um post hoje (${lista}): diga qual horário mudar`;
      } else s = slots[0];
      if (a.type === 'set_time' && !/^\d{1,2}:\d{2}$/.test(String(a.new_time || '').trim())) return 'nova hora inválida (use HH:MM)';
      scheduler.editSlot(s.key, a.type === 'skip_post' ? { skip: true } : { time: a.new_time });
      return a.type === 'skip_post' ? `post das ${s.time} de ${p.name} tirado da agenda de hoje` : `post das ${s.time} de ${p.name} agora sai às ${a.new_time}`;
    }
    case 'organize_profile': {
      const p = profileOf(a.profile);
      const r = await require('./profileSetup').organizeProfile(p.id, a.description);
      return `perfil ${p.name} organizado: ${r.resumo}`;
    }
    case 'ai_image': {
      const p = a.profile ? profileOf(a.profile) : null;
      const img = await require('./media/aiimages').generate(String(a.prompt || '').slice(0, 1500), { style: p ? p.imagePrompt : '' });
      return `imagem criada e salva em ${img.file}`;
    }
    case 'refresh_stats':
      await analytics.snapshot();
      return 'estatísticas atualizadas';
    default:
      return '';
  }
}

/** Recebe uma frase (falada ou digitada) e age */
async function command(text) {
  text = String(text || '').trim();
  remember('voce', text);
  const s = config.load().settings;
  const clean = text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s]/g, ' ').trim();
  const wake = (s.nara.wakeWord || 'nara').toLowerCase();
  const withoutWake = clean.replace(new RegExp(`^(ei |oi |ola )?${wake}\\b`), '').trim();
  if (!withoutWake || /^(bom dia|boa tarde|boa noite|tudo bem|tudo certo|oi|ola|briefing|resumo|como (estao|tao|ta) as coisas)( \w+)?$/.test(withoutWake)) {
    return { reply: await briefing(), actions: [{ type: 'briefing' }] };
  }
  // pedidos simples: resposta na hora, sem passar pela IA
  const name = s.nara.ownerName ? `, ${s.nara.ownerName}` : '';
  if (/^(pausa|pausar|para|parar|pare|segura|desliga) (tudo|geral|as postagens|todas? as postagens|os posts)\b/.test(withoutWake)) {
    await execute({ type: 'pause' });
    jobs.pauseCurrent();
    return { reply: await speak(pick([`Fechou${name}, parei tudo. Quando quiser voltar é só falar.`, `Pronto, tudo pausado. Tô aqui esperando você dar o sinal.`, `Beleza, segurei tudo por aqui. Me chama quando for pra voltar.`, `Parei geral${name}. Nada sai até você mandar.`])), actions: [{ type: 'pause' }] };
  }
  if (/^(volta|voltar|retoma|retomar|continua|continuar|liga|ligar|solta) (a postar|tudo|geral|as postagens|a funcionar|a trabalhar)\b|^(pode )?(voltar|continuar|retomar)$/.test(withoutWake)) {
    await execute({ type: 'resume' });
    return { reply: await speak(pick([`Bora${name}! Voltei a postar.`, `Show, tô de volta no batente.`, `Fechou, liguei tudo de novo.`, `Voltamos! Agenda rodando de novo${name}.`])), actions: [{ type: 'resume' }] };
  }
  // contexto enxuto (menos texto = resposta mais rápida)
  const profiles = config.load().profiles.map((p) => ({
    nome: p.name, nicho: p.niche, ativo: p.enabled, videosPorDia: p.videosPerDay, carrosseisPorDia: p.carouselsPerDay,
    segundosPorVideo: p.videoSeconds, voz: p.voice, postarSozinha: p.autoPost, instagram: p.instagram.enabled, youtube: p.youtube.enabled,
  }));
  let plan;
  try {
    plan = extractJSON(await llm.brain(
      persona() + '\nVocê também cuida dos perfis de YouTube e Instagram do dono: entende o pedido, executa as ações e responde do seu jeito.',
      `${dateLine()}\nPERFIS: ${JSON.stringify(profiles)}\nSITUAÇÃO:\n${compactStatus()}\n\n` +
        `PEDIDO: "${text}"\n\nAções possíveis (use o nome exato do perfil):\n` +
        '- {"type":"extra_post","profile":"...","content":"video|carousel|image","topic":"opcional","count":1,"at":"HH:MM opcional"}  (SÓ se o dono pedir um post NOVO a mais; nunca para mudar horário)\n' +
        '- {"type":"focus","profile":"...","days":7,"extra":1}  (mais vídeos por dia nesse perfil)\n' +
        '- {"type":"unfocus","profile":"..."}\n' +
        '- {"type":"pause","profile":"... ou null para tudo"} / {"type":"resume","profile":"... ou null"}\n' +
        '- {"type":"add_topic","profile":"...","topic":"..."}\n' +
        '- {"type":"set_count","profile":"...","content":"video|carousel|image","per_day":2}\n' +
        '- {"type":"update_profile","profile":"...","fields":{"campo":"valor"}}  (mudar qualquer configuração do perfil)\n' +
        '- {"type":"create_profile","name":"...","fields":{...}}\n' +
        `  Campos possíveis: ${Object.keys(EDITABLE).join(', ')}. videoSeconds em segundos (ex.: 3 minutos = 180). ` +
        'days = dias da semana [0=domingo..6=sábado]. voice = nome de uma voz do Fish Audio da lista da página (ex.: Narrador de Historias e Ciências, NARRAÇÃO VOZ GROSSA, Narração Contos de Terror, Voz Profissional Clara) ou o ID dela. ' +
        'Para mudar o prompt, mande o texto completo novo.\n' +
        '- {"type":"cancel_post","profile":"...","content":"video|carousel (opcional)","title":"parte do título (opcional)"}  (cancela o que está na fila/produzindo/pronto)\n' +
        '- {"type":"set_time","profile":"...","content":"video|carousel","time":"HH:MM atual (opcional)","new_time":"HH:MM"}  (muda a hora de postar de um post de HOJE)\n' +
        '- {"type":"skip_post","profile":"...","content":"video|carousel","time":"HH:MM (opcional)"}  (tira um post da agenda de hoje)\n' +
        '- {"type":"organize_profile","profile":"...","description":"o que o dono quer do perfil, com as palavras dele"}  (a IA reorganiza nicho, público, prompts e estilo das imagens)\n' +
        '- {"type":"ai_image","profile":"opcional","prompt":"descrição da imagem em inglês"}  (gera uma imagem por IA avulsa)\n' +
        `AGENDA DE HOJE: ${scheduleText().replace(/\n/g, ' | ')}\n` +
        'REGRAS DE HORÁRIO: use EXATAMENTE o tipo que o dono disse (vídeo é video, carrossel é carousel; nunca troque um pelo outro). ' +
        'Só dá para mudar post de hoje que ainda NÃO saiu. Se não houver post daquele tipo para mudar, NÃO faça ação: explique e pergunte se ele quer um extra nesse horário (extra_post com "at") ou mudar os horários fixos de todo dia (update_profile customTimes/carouselTimes). ' +
        'Nunca crie post extra quando o pedido for mudar horário. Uma ação por pedido, sem repetir.\n' +
        '- {"type":"refresh_stats"}\n' +
        '- {"type":"briefing"}\n' +
        'Se for só uma pergunta ou papo, responda sem ações (pode conversar normalmente, do seu jeito).' + shortVoice() +
        ' JSON: {"actions":[...], "reply":"o que você vai falar para o dono, com a sua personalidade"}',
      { json: true, maxTokens: 600, temperature: 0.9, history: recentHistory() }
    ));
  } catch (e) {
    return { reply: await speak(pick(['Ih, deu um nó aqui e não consegui entender. Fala de novo?', 'Opa, travei aqui. Repete pra mim?', 'Hmm, não peguei essa. Tenta de novo?'])), actions: [] };
  }
  const results = [];
  // o dono disse "vídeo" ou "carrossel": a IA não pode mexer no outro tipo por conta própria
  const low = text.toLowerCase();
  const said = /v[ií]deo|reels?\b/.test(low) && !/carross/.test(low) ? 'video' : /carross/.test(low) && !/v[ií]deo/.test(low) ? 'carousel' : '';
  for (const a of plan.actions || []) {
    if (said && ['set_time', 'skip_post', 'cancel_post'].includes(a.type) && a.content && a.content !== said) {
      const nome = said === 'video' ? 'vídeo' : 'carrossel';
      return {
        reply: await speak(`Hoje não tem mais ${nome} ${a.profile ? 'do ' + a.profile + ' ' : ''}para mudar, os de hoje já saíram. ` +
          `Quer que eu faça um ${nome} extra nesse horário, ou prefere mudar os horários fixos de todo dia?`),
        actions: [], results: ['não mexi em nada: o pedido era ' + nome],
      };
    }
    if (a.type === 'briefing') return { reply: await briefing(), actions: plan.actions };
    try {
      results.push(await execute(a));
    } catch (e) {
      results.push('erro: ' + e.message);
    }
  }
  const errors = results.filter((r) => r.startsWith('erro'));
  const reply = (plan.reply || pick(['Feito!', 'Pronto!', 'Fechou!'])) + (errors.length ? ' Só que deu um probleminha: ' + errors.join('; ') : '');
  return { reply: await speak(reply), actions: plan.actions || [], results };
}

/**
 * Ouviu o nome dela? Aceita o nome em qualquer lugar da frase e, no COMEÇO da frase,
 * também as trocas mais comuns do reconhecimento de voz (Narra, Nala, Lara, Nana…).
 */
function hasWakeWord(text) {
  const wake = (config.load().settings.nara.wakeWord || 'nara').toLowerCase();
  const norm = String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (new RegExp(`\\b${wake}\\b`).test(norm)) return true;
  const first = norm.split(' ').filter((w) => !['e', 'ei', 'oi', 'ola', 'a', 'o', 'hey'].includes(w)).slice(0, 2);
  const similar = wake === 'nara' ? ['narra', 'nara', 'naara', 'nala', 'lara', 'nana', 'narah', 'naira', 'nera', 'mara'] : [wake];
  return first.some((w) => similar.includes(w));
}

/** Áudio do Atom S3R → texto → comando (na escuta contínua só reage se ouvir "KatCod") */
async function voice(wav, { requireWake = true } = {}) {
  // o KatCod ainda está falando: o que o Atom ouviu é a própria voz dela (evita loop)
  if (requireWake && Date.now() < speakUntil) return { heard: '', reply: '' };
  let text;
  try {
    const t0 = Date.now();
    text = await voiceIO.transcribe(wav);
    timing = { t0, heard: Date.now() };
  } catch (e) {
    logger.warn('Transcrição:', e.message);
    text = null;
  }
  if (text == null) {
    // sem chave Groq o KatCod não consegue entender o áudio do Atom
    if (!requireWake) return { heard: '', reply: await speak('Para eu te ouvir pelo Atom, coloque a chave da Groq na página, em Ajustes.') };
    return { heard: '', reply: '' };
  }
  logger.info('Ouvi:', text);
  if (!text || /^\W*$/.test(text)) return { heard: '', reply: '' };
  if (requireWake && !hasWakeWord(text)) return { heard: text, reply: '' };
  origin = 'device';
  try {
    const r = await command(text);
    return { heard: text, ...r };
  } finally {
    origin = 'page';
  }
}

/** Botão do Atom (segurar 1 s) → briefing falado no Atom */
async function wake() {
  origin = 'device';
  try {
    return { reply: await briefing() };
  } finally {
    origin = 'page';
  }
}

module.exports = {
  briefing, command, voice, wake, speak, audioPart, execute, compactStatus, remember, EDITABLE,
  conversation: () => conversation,
  lastAudio: () => lastAudio,
  lastReply: () => lastReply,
};

// Configuração global + perfis. Tudo fica em data/config.json
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR, readJSON, writeJSON, uid } = require('./util');

const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

const DEFAULT_SETTINGS = {
  adminToken: '', // senha da página (gerada no 1º start)
  deviceToken: '', // senha do Atom S3R
  timezone: 'America/Sao_Paulo',
  deepseekKey: '', // CÉREBRO: conversa do KatCod
  deepseekModel: 'deepseek-chat',
  anthropicKey: '', // MOTOR: roteiros, carrosséis, temas, análise de estilo
  claudeModel: 'claude-opus-5-5', // design: carrossel, capa e cenas animadas
  claudeScriptModel: 'claude-opus-5-5', // roteiro dos vídeos (o dono pediu roteiro melhor: usa o modelo mais forte)
  claudeWriterModel: 'claude-sonnet-5-5', // escrita: temas, roteiros e textos (mais econômico)
  claudeEffort: 'medium', // low | medium | high (mais alto = melhor e mais caro)
  motor3d: false, // motor 3D (Three.js + GSAP, desenhado pela placa de vídeo): só em PCs com placa de vídeo dedicada
  claudeScene3dEffort: 'medium', // raciocínio das cenas quando o motor 3D está ligado (qualidade máxima sem estourar o gasto)
  claudeSceneEffort: 'low', // raciocínio da etapa das cenas animadas (a mais cara): low economiza ~60% sem perder o padrão, porque as regras e o kit de animação já guiam tudo
  fishKey: '', // Fish Audio: narração dos vídeos
  fishModel: 's2.1-pro', // s1 será desligado em 31/12/2026
  falKey: '', // fal.ai: imagens por IA
  falModel: 'fal-ai/z-image/turbo', // modelo de imagem da fal.ai
  groqKey: '', // opcional: entender a fala do Atom S3R (grátis)
  pexelsKey: '', // opcional: mais imagens/fotos grátis
  youtubeClientId: '',
  youtubeClientSecret: '',
  tiktokClientKey: '', // app do TikTok (developers.tiktok.com)
  tiktokClientSecret: '',
  tiktokRedirectUri: 'https://gamificappt-source.github.io/naraAi/tiktok-retorno.html', // página de retorno (GitHub Pages) — o mesmo cadastrado no app do TikTok
  metaAppId: '', // app da Meta (anúncios)
  metaAppSecret: '',
  ads: { monthlyCap: 0, currency: 'BRL' }, // teto de gasto por mês somando todos os perfis (0 = sem anúncios)
  publicUrl: '', // ex.: http://100.x.x.x:8080 (Tailscale) — só informativo
  hotspot: { enabled: false, ssid: 'Nara-Atom', pass: '' }, // rede Wi-Fi própria do KatCod para o Atom S3R
  xiaozhi: { enabled: false, endpoint: '' }, // ponte com o xiaozhi.me (MCP 接入点: wss://api.xiaozhi.me/mcp/?token=...)
  webTrends: true, // a Claude pesquisa na internet o que está em alta antes de escolher o tema
  paused: false, // pausa geral
  nara: {
    wakeWord: 'nara',
    voice: 'pt-BR-ThalitaMultilingualNeural', // voz grátis (Edge TTS)
    speakOnPhone: true, // fala pelas caixas de som do PC (nome antigo mantido)
    speakOnDevice: false, // manda áudio para o Atom (se tiver alto-falante)
    briefingTime: '', // ex.: 07:30 → briefing automático (vazio = só quando pedir)
    ownerName: '', // como o KatCod chama você
    persona: '', // personalidade dela (vazio = o jeito padrão: despojada e bem-humorada)
    listenOnPhoneAfterWake: false, // (não usado no PC)
  },
  render: {
    quality: '1080', // 1080 ou 720
    fps: 30,
  },
};

const DEFAULT_PROFILE = () => ({
  id: uid('p_'),
  name: 'Novo perfil',
  enabled: true,
  niche: '',
  audience: '',
  language: 'pt-BR',
  tone: 'envolvente, curioso e direto',
  topics: [], // fila de temas que você quer (usados primeiro)
  avoid: '',
  // Vídeos
  videosPerDay: 1,
  carouselsPerDay: 0,
  imagesPerDay: 0,
  windowStart: '09:00',
  windowEnd: '21:00',
  customTimes: '', // "09:00, 18:30" sobrescreve a distribuição automática
  carouselTimes: '', // horários fixos dos carrosséis (ex.: 12:00, 18:30); vazio = espalha na janela
  ownerBrief: '', // descrição do perfil nas palavras do dono (botão Organizar com IA)
  videoFormat: 'short', // short (9:16) | long (16:9)
  videoSeconds: 50, // duração de cada vídeo em segundos (a página mostra em minutos)
  videoStyle: '2d', // texto livre (ex.: "2D estilo investigação, traço grosso")
  imageSource: 'web', // web = só fotos reais da internet | ai = só imagens por IA (fal.ai) | mix = as duas
  imagePrompt: '', // estilo das imagens por IA (ex.: 3D LEGO render, luz de estúdio...)
  aiImages: 0, // quantas imagens por IA no vídeo (0 = automático)
  imageRules: '', // como escrever os prompts das imagens IA (ambientação, luz, qualidade) — só para a IA que escreve os prompts
  videoMode: 'misto', // com imagens IA: misto = animação em código + imagens IA | animacao = só animação em código (sem imagens IA no vídeo)
  animStyle: '', // estilo de animação pré-pronto (id de media/animstyles.js) ou '' = livre
  videoPrompt: '', // o "prompt do vídeo" que você já usa hoje
  voice: '0ba1afd27db44eb2b4cb27fd331b93aa', // ID da voz do Fish Audio que narra os vídeos
  voiceStyle: '', // (não usado)
  music: true,
  subtitle: {
    auto: true, // cores, tamanho e posição automáticos (só a fonte é escolhida)
    font: 'Anton Regular',
    size: 80,
    color: '#FFFFFF',
    highlight: '#FFD400',
    outline: '#000000',
    position: 'middle', // top | middle | bottom
    uppercase: true,
    wordsPerLine: 3,
  },
  palette: ['#0B0F1A', '#E63946', '#F1FAEE'],
  coverImage: '', // capa do perfil (biblioteca)
  logoImage: '', // logo do canal (chamada final dos vídeos)
  endCard: true, // mostra a logo no final do vídeo
  watermark: false, // logo pequena no canto durante o vídeo
  endCardText: 'Siga para mais!',
  referenceImage: '', // arquivo salvo em data/refs
  styleAnalysis: '', // descrição do estilo gerada a partir da referência
  // Carrossel / imagem
  carouselSlides: 6,
  carouselPrompt: '',
  carouselFont: 'Poppins ExtraBold', // fonte dos títulos
  carouselBodyFont: 'Poppins Regular', // fonte do texto
  carouselReference: '', // imagem de referência só do carrossel
  carouselStyleAnalysis: '',
  // Legenda / post
  captionPrompt: 'Legenda curta, com gancho na primeira linha e chamada para seguir o perfil.',
  hashtags: '',
  autoPost: true, // false = fica aguardando sua aprovação na página
  days: [0, 1, 2, 3, 4, 5, 6], // dias da semana em que posta (0 = domingo)
  pausedUntil: '', // perfil pausado volta sozinho nesta data (AAAA-MM-DD); vazio = até retomar à mão
  learnFromResults: true, // segue os assuntos que dão mais engajamento
  youtube: { enabled: false, privacy: 'public', categoryId: '24', madeForKids: false, rules: '', refreshToken: '', channelTitle: '', channelId: '' },
  instagram: { enabled: false, reels: true, carousels: true, images: true, shareToFeed: true, rules: '', userId: '', accessToken: '', username: '', tokenRefreshedAt: '' },
  tiktok: {
    enabled: false, videos: true, carousels: true, // carrossel vira vídeo de slides no TikTok
    privacy: '', // PUBLIC_TO_EVERYONE | MUTUAL_FOLLOW_FRIENDS | FOLLOWER_OF_CREATOR | SELF_ONLY (o TikTok exige que o dono escolha)
    allowComment: true, allowDuet: true, allowStitch: true,
    brandOrganic: false, brandContent: false, // divulgação comercial (marca própria / parceria paga)
    accessToken: '', refreshToken: '', expiresAt: '', refreshExpiresAt: '', openId: '', username: '', nickname: '', scope: '',
  },
  ads: { enabled: false, adAccountId: '', pageId: '', accessToken: '', placements: 'instagram' }, // anúncios (Meta)
  edit: { watch: true, autoPost: false, cutSilences: true, music: false, aiImages: true, format: 'vertical', prompt: '' }, // edição de vídeos gravados (pasta Gravacoes)
  boost: { extraVideos: 0, until: '' }, // "KatCod, foca no perfil X"
});

let cache = null;

function load() {
  if (cache) return cache;
  const raw = readJSON(CONFIG_FILE, {});
  const settings = deepMerge(structuredClone(DEFAULT_SETTINGS), raw.settings || {});
  let changed = false;
  if (!settings.adminToken) {
    settings.adminToken = crypto.randomBytes(4).toString('hex');
    changed = true;
  }
  if (!settings.deviceToken) {
    settings.deviceToken = crypto.randomBytes(6).toString('hex');
    changed = true;
  }
  // Google e Grok retirados (narração agora é pelo Fish Audio): apaga as chaves antigas
  for (const k of ['googleKey', 'googleKeys', 'geminiTtsModel', 'xaiKey']) if (k in settings) { delete settings[k]; changed = true; }
  const profiles = (raw.profiles || []).map((p) => {
    const q = deepMerge(DEFAULT_PROFILE(), p);
    if (!/^[0-9a-f]{32}$/i.test(String(q.voice || ''))) { q.voice = '0ba1afd27db44eb2b4cb27fd331b93aa'; changed = true; } // voz antiga (Google/Grok)
    return q;
  });
  cache = { settings, profiles };
  if (changed) save();
  return cache;
}

function save() {
  writeJSON(CONFIG_FILE, cache);
}

function deepMerge(base, extra) {
  for (const [k, v] of Object.entries(extra || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      deepMerge(base[k], v);
    } else if (v !== undefined) {
      base[k] = v;
    }
  }
  return base;
}

const SECRET_FIELDS = ['deepseekKey', 'anthropicKey', 'groqKey', 'fishKey', 'falKey', 'pexelsKey', 'youtubeClientSecret', 'tiktokClientSecret', 'metaAppSecret'];
function mask(v) {
  if (!v) return '';
  return v.length <= 8 ? '••••' : v.slice(0, 4) + '••••' + v.slice(-4);
}

/** Versão para enviar à página (segredos mascarados) */
function publicView() {
  const c = load();
  const s = structuredClone(c.settings);
  for (const f of SECRET_FIELDS) s[f] = mask(s[f]);
  if (s.xiaozhi && s.xiaozhi.endpoint) s.xiaozhi.endpoint = s.xiaozhi.endpoint.replace(/token=([^&]{4})[^&]*/, 'token=$1••••');
  delete s.adminToken;
  const profiles = c.profiles.map((p) => {
    const q = structuredClone(p);
    q.youtube.refreshToken = p.youtube.refreshToken ? 'conectado' : '';
    q.instagram.accessToken = mask(p.instagram.accessToken);
    q.tiktok.accessToken = '';
    q.tiktok.refreshToken = p.tiktok.refreshToken ? 'conectado' : '';
    q.ads.accessToken = mask(p.ads.accessToken);
    return q;
  });
  return { settings: s, profiles };
}

/** Recebe alterações da página. Campos mascarados (com ••) são ignorados. */
function updateSettings(patch) {
  const c = load();
  for (const f of [...SECRET_FIELDS]) {
    if (typeof patch[f] === 'string' && patch[f].includes('••')) delete patch[f];
    // proteção: o navegador às vezes preenche sozinho a senha da página no campo de chave
    if (typeof patch[f] === 'string' && patch[f].trim() && patch[f].trim() === c.settings.adminToken) {
      delete patch[f];
      require('./util').logger.warn(`Ignorado: o campo ${f} veio com a senha da página (preenchimento automático do navegador)`);
    }
  }
  if (patch.xiaozhi && typeof patch.xiaozhi.endpoint === 'string') {
    if (patch.xiaozhi.endpoint.includes('••')) delete patch.xiaozhi.endpoint;
    else patch.xiaozhi.endpoint = patch.xiaozhi.endpoint.trim();
  }
  delete patch.adminToken;
  delete patch.googleKeys;
  if (patch.newAdminToken) {
    c.settings.adminToken = String(patch.newAdminToken).trim();
    delete patch.newAdminToken;
  }
  deepMerge(c.settings, patch);
  save();
}

function upsertProfile(p) {
  const c = load();
  if (p.instagram && typeof p.instagram.accessToken === 'string' && p.instagram.accessToken.includes('••')) delete p.instagram.accessToken;
  // token novo colado: a conta é descoberta de novo (a não ser que o ID tenha sido informado)
  if (p.instagram && typeof p.instagram.accessToken === 'string' && p.instagram.accessToken.trim()) {
    p.instagram.accessToken = p.instagram.accessToken.trim();
    if (!p.instagram.userId || !String(p.instagram.userId).trim()) p.instagram.userId = '';
    p.instagram.tokenRefreshedAt = '';
  }
  if (p.youtube) delete p.youtube.refreshToken; // só o OAuth altera
  if (p.tiktok) for (const k of ['accessToken', 'refreshToken', 'expiresAt', 'refreshExpiresAt', 'openId', 'scope']) delete p.tiktok[k];
  if (p.ads && typeof p.ads.accessToken === 'string' && p.ads.accessToken.includes('••')) delete p.ads.accessToken;
  let existing = c.profiles.find((x) => x.id === p.id);
  if (!existing) {
    existing = DEFAULT_PROFILE();
    if (p.id) existing.id = p.id;
    c.profiles.push(existing);
  }
  const oldRef = existing.referenceImage;
  const oldCar = existing.carouselReference;
  deepMerge(existing, p);
  if (Array.isArray(p.topics)) existing.topics = p.topics;
  if (Array.isArray(p.days)) existing.days = p.days.map(Number);
  if (existing.carouselReference !== oldCar) existing.carouselStyleAnalysis = '';
  if (Array.isArray(p.palette)) existing.palette = p.palette;
  if (existing.referenceImage !== oldRef) existing.styleAnalysis = '';
  save();
  return existing;
}

function deleteProfile(id) {
  const c = load();
  c.profiles = c.profiles.filter((p) => p.id !== id);
  save();
}

function getProfile(id) {
  return load().profiles.find((p) => p.id === id);
}

function findProfileByName(name) {
  if (!name) return null;
  const n = String(name).toLowerCase().replace(/^@/, '');
  const ps = load().profiles;
  return (
    ps.find((p) => p.id === name) ||
    ps.find((p) => p.name.toLowerCase() === n) ||
    ps.find((p) => p.name.toLowerCase().includes(n) || n.includes(p.name.toLowerCase())) ||
    ps.find((p) => (p.instagram.username || '').toLowerCase() === n)
  );
}

module.exports = { load, save, publicView, updateSettings, upsertProfile, deleteProfile, getProfile, findProfileByName, DEFAULT_PROFILE };

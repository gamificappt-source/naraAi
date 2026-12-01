// Ponte KatCod ↔ xiaozhi.me (MCP).
// O Atom S3R roda o xiaozhi original (rápido e grátis). No xiaozhi.me, o agente tem um "MCP 接入点"
// (endereço wss://api.xiaozhi.me/mcp/?token=...). Este PC se conecta nesse endereço e oferece
// "ferramentas" do KatCod; quando você pede algo pela voz, o xiaozhi chama a ferramenta aqui,
// o KatCod executa e devolve um texto curto que o xiaozhi fala com a voz dele.
const config = require('./config');
const jobs = require('./jobs');
const analytics = require('./analytics');
const { logger } = require('./util');

let nara = null; // carregado depois (evita dependência circular)
let ws = null;
let state = { status: 'desligado', since: '', lastCall: '', lastTool: '', error: '' };
let retry = 0;
let timer = null;
let pingTimer = null;

const P = (desc) => ({ type: 'string', description: desc });
const PERFIL = P('Nome do perfil (ex.: "Caso Homicida"). Se o dono não disser e só existir um perfil, use esse.');

// ---------- ferramentas ----------
const TOOLS = [
  {
    name: 'nara_resumo',
    description: 'Resumo atual dos perfis de redes sociais do dono (Instagram/YouTube): seguidores, crescimento, posts de ontem e hoje, problemas e o que está agendado. Use quando ele perguntar como estão as coisas, pedir o resumo do dia ou disser bom dia.',
    inputSchema: { type: 'object', properties: {} },
    run: () => nara.compactStatus(),
  },
  {
    name: 'nara_perfis',
    description: 'Lista os perfis cadastrados no KatCod e as configurações principais de cada um (nicho, vídeos e carrosséis por dia, duração, voz, se posta sozinha, redes ativas).',
    inputSchema: { type: 'object', properties: {} },
    run: () => config.load().profiles.map((p) =>
      `${p.name}: nicho "${p.niche || '-'}", ${p.enabled ? 'ativo' : 'pausado'}, ${p.videosPerDay} vídeo(s)/dia de ${Math.round(p.videoSeconds)}s, ${p.carouselsPerDay} carrossel/dia, voz ${p.voice}, ` +
      `${p.autoPost ? 'posta sozinha' : 'espera aprovação'}, Instagram ${p.instagram.enabled ? 'ligado' : 'desligado'}, YouTube ${p.youtube.enabled ? 'ligado' : 'desligado'}`).join('\n') || 'Nenhum perfil cadastrado.',
  },
  {
    name: 'nara_producao',
    description: 'Mostra o que o KatCod está produzindo ou produziu por último (vídeos/carrosséis), com a situação de cada um e erros.',
    inputSchema: { type: 'object', properties: {} },
    run: () => {
      const st = { queued: 'na fila', producing: 'produzindo', ready: 'pronto para postar', publishing: 'postando', done: 'publicado', failed: 'falhou', awaiting_approval: 'esperando aprovação' };
      const list = jobs.list().slice(-6).reverse().map((j) => `${j.profileName}: ${j.type} "${j.title || j.topic || 'sem tema ainda'}" — ${st[j.status] || j.status}${j.error ? ` (erro: ${j.error.slice(0, 120)})` : ''}`);
      return (config.load().settings.paused ? 'O KatCod está PARADO.\n' : '') + (list.join('\n') || 'Nada produzido ainda.');
    },
  },
  {
    name: 'nara_postar_agora',
    description: 'Cria um post NOVO a MAIS (extra) em um perfil. Use SÓ quando o dono pedir claramente um vídeo/carrossel a mais. ' +
      'NUNCA use para mudar horário, adiar ou reorganizar a agenda (para isso é nara_mudar_horario). Chame uma vez só por pedido.',
    inputSchema: {
      type: 'object',
      properties: { perfil: PERFIL, tipo: { type: 'string', enum: ['video', 'carousel', 'image'], description: 'video, carousel (carrossel) ou image' }, tema: P('Tema (opcional). Vazio = o KatCod escolhe.'), quantidade: { type: 'number', description: '1 a 5' }, hora: P('HH:MM para postar (opcional). Vazio = assim que ficar pronto.') },
      required: ['perfil'],
    },
    run: (a) => nara.execute({ type: 'extra_post', profile: a.perfil, content: a.tipo || 'video', topic: a.tema || '', count: a.quantidade || 1, at: a.hora || '' })
      .then((r) => r + (config.load().settings.paused ? ' (atenção: o KatCod está parado, só vai produzir quando voltar)' : '')),
  },
  {
    name: 'nara_pausar',
    description: 'Pausa o KatCod inteira (nada é produzido nem postado) ou só um perfil.',
    inputSchema: { type: 'object', properties: { perfil: P('Opcional: só este perfil. Vazio = pausa tudo.') } },
    run: (a) => nara.execute({ type: 'pause', profile: a.perfil || null }).then(() => (a.perfil ? `Perfil ${a.perfil} pausado.` : 'KatCod pausado: nada sai até mandar voltar.')),
  },
  {
    name: 'nara_retomar',
    description: 'Faz o KatCod voltar a produzir e postar (tudo ou só um perfil).',
    inputSchema: { type: 'object', properties: { perfil: P('Opcional: só este perfil. Vazio = volta tudo.') } },
    run: (a) => nara.execute({ type: 'resume', profile: a.perfil || null }).then(() => (a.perfil ? `Perfil ${a.perfil} voltou.` : 'KatCod de volta: agenda rodando.')),
  },
  {
    name: 'nara_anotar_tema',
    description: 'Anota um tema na fila de um perfil (ele será usado antes dos temas que o KatCod pesquisa sozinha).',
    inputSchema: { type: 'object', properties: { perfil: PERFIL, tema: P('O tema') }, required: ['perfil', 'tema'] },
    run: (a) => nara.execute({ type: 'add_topic', profile: a.perfil, topic: a.tema }),
  },
  {
    name: 'nara_quantidade_por_dia',
    description: 'Muda quantos vídeos, carrosséis ou imagens por dia um perfil posta.',
    inputSchema: { type: 'object', properties: { perfil: PERFIL, tipo: { type: 'string', enum: ['video', 'carousel', 'image'] }, por_dia: { type: 'number' } }, required: ['perfil', 'por_dia'] },
    run: (a) => nara.execute({ type: 'set_count', profile: a.perfil, content: a.tipo || 'video', per_day: a.por_dia }),
  },
  {
    name: 'nara_focar',
    description: 'Dá foco a um perfil: posta vídeos extras por dia durante alguns dias. Use "desfocar" = true para tirar o foco.',
    inputSchema: { type: 'object', properties: { perfil: PERFIL, dias: { type: 'number' }, extra_por_dia: { type: 'number' }, desfocar: { type: 'boolean' } }, required: ['perfil'] },
    run: (a) => (a.desfocar ? nara.execute({ type: 'unfocus', profile: a.perfil }) : nara.execute({ type: 'focus', profile: a.perfil, days: a.dias || 7, extra: a.extra_por_dia || 1 })),
  },
  {
    name: 'nara_mudar_configuracao',
    description:
      'Muda uma configuração de um perfil. Campos: niche (nicho), audience (público), tone (tom), videoPrompt (prompt padrão do vídeo), carouselPrompt, ' +
      'videoSeconds (duração em segundos), videosPerDay, carouselsPerDay, imagesPerDay, voice (nome da voz do Fish Audio, ex.: Narrador de Historias e Ciências, NARRAÇÃO VOZ GROSSA, Voz Profissional Clara), ' +
      'voiceStyle (tom da voz), windowStart/windowEnd (horário HH:MM), customTimes (horários fixos dos vídeos de todo dia, ex.: "09:00, 18:00"), carouselTimes (horários fixos dos carrosséis), autoPost (postar sozinha true/false), enabled, hashtags, endCardText.',
    inputSchema: { type: 'object', properties: { perfil: PERFIL, campo: P('Nome do campo (ex.: videosPerDay)'), valor: P('Novo valor') }, required: ['perfil', 'campo', 'valor'] },
    run: (a) => nara.execute({ type: 'update_profile', profile: a.perfil, fields: { [a.campo]: a.valor } }),
  },
  {
    name: 'nara_cancelar',
    description: 'Cancela um vídeo ou carrossel que está na fila, produzindo ou pronto para postar (nada é postado).',
    inputSchema: { type: 'object', properties: { perfil: PERFIL, tipo: { type: 'string', enum: ['video', 'carousel'] }, titulo: P('Parte do título (opcional)') }, required: ['perfil'] },
    run: (a) => nara.execute({ type: 'cancel_post', profile: a.perfil, content: a.tipo, title: a.titulo }),
  },
  {
    name: 'nara_mudar_horario',
    description: 'Muda a hora de postar de um post JÁ AGENDADO para HOJE (não cria post novo), ou tira ele da agenda (pular = true). ' +
      'Se o perfil tiver mais de um post do mesmo tipo hoje, informe hora_atual. Para mudar os horários de TODO DIA use nara_mudar_configuracao (customTimes p/ vídeos, carouselTimes p/ carrosséis, ex.: "09:00, 18:00").',
    inputSchema: { type: 'object', properties: { perfil: PERFIL, tipo: { type: 'string', enum: ['video', 'carousel'] }, hora_atual: P('HH:MM do post (opcional)'), nova_hora: P('HH:MM'), pular: { type: 'boolean' } }, required: ['perfil'] },
    run: (a) => nara.execute({ type: a.pular ? 'skip_post' : 'set_time', profile: a.perfil, content: a.tipo, time: a.hora_atual, new_time: a.nova_hora }),
  },
  {
    name: 'nara_organizar_perfil',
    description: 'Reorganiza um perfil inteiro (nicho, público, tom, prompts, estilo das imagens) a partir do que o dono descrever.',
    inputSchema: { type: 'object', properties: { perfil: PERFIL, descricao: P('O que o dono quer do perfil, com as palavras dele') }, required: ['perfil', 'descricao'] },
    run: (a) => nara.execute({ type: 'organize_profile', profile: a.perfil, description: a.descricao }),
  },
  {
    name: 'nara_imagem_ia',
    description: 'Gera uma imagem por IA (fal.ai) a partir de uma descrição; com perfil, usa o estilo de imagem dele.',
    inputSchema: { type: 'object', properties: { perfil: P('Perfil (opcional)'), descricao: P('O que a imagem deve mostrar') }, required: ['descricao'] },
    run: (a) => nara.execute({ type: 'ai_image', profile: a.perfil, prompt: a.descricao }),
  },
  {
    name: 'nara_atualizar_numeros',
    description: 'Busca agora os números mais recentes (seguidores, visualizações) nas redes.',
    inputSchema: { type: 'object', properties: {} },
    run: async () => { await analytics.snapshot(); return 'Números atualizados.\n' + nara.compactStatus(); },
  },
];

// ---------- protocolo MCP (JSON-RPC sobre WebSocket; o xiaozhi é o cliente) ----------
function reply(id, result) { send({ jsonrpc: '2.0', id, result }); }
function replyError(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }
function send(obj) { try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); } catch (_) {} }

async function onMessage(raw) {
  let msg;
  try { msg = JSON.parse(String(raw)); } catch (_) { return; }
  const { id, method, params } = msg;
  if (!method) return; // respostas a pedidos nossos (não fazemos nenhum)
  if (method === 'initialize') {
    return reply(id, { protocolVersion: (params && params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'nara', version: '1.0.0' } });
  }
  if (method.startsWith('notifications/')) return;
  if (method === 'ping') return reply(id, {});
  if (method === 'tools/list') {
    return reply(id, { tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  }
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === (params && params.name));
    if (!tool) return replyError(id, -32602, 'ferramenta desconhecida');
    state.lastCall = new Date().toISOString();
    state.lastTool = tool.name;
    const args = (params && params.arguments) || {};
    logger.info(`xiaozhi chamou ${tool.name} ${JSON.stringify(args).slice(0, 200)}`);
    try {
      const text = String(await tool.run(args));
      nara.remember('voce', `(pelo xiaozhi) ${tool.name} ${JSON.stringify(args)}`);
      return reply(id, { content: [{ type: 'text', text: text.slice(0, 3000) }] });
    } catch (e) {
      return reply(id, { content: [{ type: 'text', text: 'Não deu certo: ' + e.message }], isError: true });
    }
  }
  if (id != null) replyError(id, -32601, 'método não suportado');
}

function connect() {
  clearTimeout(timer);
  const s = config.load().settings.xiaozhi || {};
  if (!s.enabled || !s.endpoint) { state = { ...state, status: 'desligado' }; return; }
  if (ws) { try { ws.close(); } catch (_) {} ws = null; }
  nara = nara || require('./nara');
  state = { ...state, status: 'conectando', error: '' };
  let sock;
  try {
    sock = new WebSocket(s.endpoint.trim());
  } catch (e) {
    state = { ...state, status: 'erro', error: e.message };
    return schedule();
  }
  ws = sock;
  sock.onopen = () => {
    retry = 0;
    state = { ...state, status: 'conectado', since: new Date().toISOString(), error: '' };
    logger.info('Conectada ao xiaozhi.me (MCP): as ferramentas do KatCod estão disponíveis para o Atom');
    clearInterval(pingTimer);
    pingTimer = setInterval(() => send({ jsonrpc: '2.0', method: 'notifications/ping' }), 60000);
  };
  sock.onmessage = (ev) => onMessage(ev.data);
  sock.onerror = (ev) => { state = { ...state, error: (ev && ev.message) || 'erro de conexão' }; };
  sock.onclose = (ev) => {
    clearInterval(pingTimer);
    if (ws !== sock) return;
    ws = null;
    state = { ...state, status: 'desconectado', error: state.error || (ev && ev.reason) || '' };
    schedule();
  };
}
function schedule() {
  const s = config.load().settings.xiaozhi || {};
  if (!s.enabled || !s.endpoint) return;
  retry = Math.min(retry + 1, 8);
  timer = setTimeout(connect, Math.min(60000, 2000 * 2 ** retry));
}
function restart() { retry = 0; connect(); }

module.exports = { start: connect, restart, status: () => state, TOOLS };

// Divisão de papéis:
//   CÉREBRO  (conversa do KatCod: briefing, pedidos)  → DeepSeek   (reserva: Claude)
//   MOTOR    (temas, roteiros, carrosséis, estilo)  → Claude     (reserva: DeepSeek, só texto)
//   NARRAÇÃO dos vídeos                             → Fish Audio (s2.1-pro)
//   Voz da próprio KatCod                             → ai/voice.js (grátis)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const sdk = require('@anthropic-ai/sdk');
const config = require('../config');
const { fetchRetry, extractJSON, logger } = require('../util');

const Anthropic = sdk.default || sdk;
let claudeClient = null;
let claudeKeyUsed = '';
function claude() {
  const key = config.load().settings.anthropicKey;
  if (!key) throw new Error('Chave da Claude (Anthropic) não configurada');
  if (!claudeClient || claudeKeyUsed !== key) {
    claudeClient = new Anthropic({ apiKey: key, maxRetries: 3, timeout: 10 * 60 * 1000 });
    claudeKeyUsed = key;
  }
  return claudeClient;
}

// ---------------- DeepSeek ----------------
async function deepseekChat(messages, { json = false, maxTokens = 4000, temperature } = {}) {
  const s = config.load().settings;
  if (!s.deepseekKey) throw new Error('Chave do DeepSeek não configurada');
  const res = await fetchRetry('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.deepseekKey}` },
    body: JSON.stringify({
      model: s.deepseekModel || 'deepseek-chat',
      messages,
      max_tokens: maxTokens,
      ...(temperature != null ? { temperature } : {}),
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  }, { timeoutMs: 180000 });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`DeepSeek ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return data.choices[0].message.content;
}

// ---------------- Claude local (assinatura Pro/Max pelo Claude Code, sem chave de API) ----------------
// Usado quando não há chave da Anthropic. Precisa do Claude Code logado uma vez:  claude auth login
let cliCache = { at: 0, path: null };
function newestFile(paths) {
  return paths.filter((p) => fs.existsSync(p)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;
}
function claudeLocalPath() {
  const s = config.load().settings;
  if (s.claudeLocal === false) return null;
  if (s.claudeCliPath && fs.existsSync(s.claudeCliPath)) return s.claudeCliPath;
  if (Date.now() - cliCache.at < 10 * 60 * 1000 && cliCache.path && fs.existsSync(cliCache.path)) return cliCache.path;
  const home = os.homedir();
  const found = [];
  if (process.platform === 'win32') {
    found.push(path.join(home, '.local', 'bin', 'claude.exe'));
    // binário que vem dentro do app Claude (atualiza sozinho, por isso pega o mais novo)
    const base = path.join(process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local'), 'Claude-Data');
    const ls = (d) => { try { return fs.readdirSync(d).map((x) => path.join(d, x)); } catch (_) { return []; } };
    for (const acc of ls(base)) for (const ver of ls(path.join(acc, 'claude-code'))) for (const h of ls(ver)) found.push(path.join(h, 'claude.exe'));
  } else {
    found.push(path.join(home, '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude');
  }
  cliCache = { at: Date.now(), path: newestFile(found) };
  return cliCache.path;
}

async function claudeLocalAsk(system, content, { web = false, model = '', effort = '', skills = false, agent = null } = {}) {
  const exe = claudeLocalPath();
  if (!exe) throw new Error('Claude Code não encontrado neste computador');
  const s = config.load().settings;
  // agent = trabalho em pasta própria (escreve arquivos, tira fotos dos quadros e se corrige); senão, conversa descartável
  const work = agent ? agent.dir : fs.mkdtempSync(path.join(os.tmpdir(), 'nara-claude-'));
  try {
    let prompt = '';
    let hasImage = false;
    let nImages = 0;
    if (typeof content === 'string') prompt = content;
    else {
      const names = [];
      for (const b of content) {
        if (b.type === 'text') prompt += b.text + '\n';
        else if (b.type === 'image' && b.source && b.source.data) {
          const ext = (b.source.media_type || 'image/jpeg').split('/')[1].replace('jpeg', 'jpg');
          const name = `imagem${names.length + 1}.${ext}`;
          fs.writeFileSync(path.join(work, name), Buffer.from(b.source.data, 'base64'));
          names.push('./' + name);
        }
      }
      nImages = names.length;
      hasImage = nImages > 0;
      if (hasImage && !agent) {
        // abre só as imagens de referência, todas de uma vez (economiza passos e tokens)
        prompt = `Primeiro abra, TODAS DE UMA VEZ (em paralelo, com a ferramenta Read), estas imagens de referência: ${names.join(', ')}. ` +
          'Não abra nenhum outro arquivo (as fotos citadas no pedido já estão descritas; use os endereços delas direto no HTML)' + (skills ? ', exceto as skills instaladas, se precisar de detalhe técnico. ' : '. ') +
          'Depois responda direto com o resultado.\n\n' + prompt;
      }
    }
    const sysFile = path.join(work, 'system.txt');
    fs.writeFileSync(sysFile, system);
    // cada pedido é uma conversa NOVA e descartável (não acumula nada no Claude Code)
    // skills = pode abrir as skills instaladas (~/.claude/skills: threejs, gsap, hyperframes…) quando precisar
    const tools = agent ? agent.tools : [(hasImage || skills) && 'Read', skills && 'Skill', web && 'WebSearch', web && 'WebFetch'].filter(Boolean);
    const useModel = model || s.claudeModel || 'claude-opus-5-5';
    // agente: saída passo a passo (stream-json) para registrar QUAIS skills e ferramentas ele usou de verdade
    const args = ['-p', '--output-format', agent ? 'stream-json' : 'json', ...(agent ? ['--verbose'] : []), '--no-session-persistence', '--model', useModel,
      '--effort', effort || s.claudeEffort || 'medium', '--system-prompt-file', sysFile,
      '--tools', tools.join(','), '--max-turns', String(agent ? agent.turns || 40 : (web ? 14 : hasImage ? nImages + 8 : 3) + (skills ? 10 : 0))];
    if (tools.length) args.push('--allowedTools', ...(agent && agent.allow ? agent.allow : tools));
    // não herda o login de uma sessão do app (usa o login próprio do Claude Code)
    const env = {};
    for (const [k, v] of Object.entries(process.env)) if (!/^(CLAUDE|ANTHROPIC)/.test(k) && k !== 'CLAUDECODE') env[k] = v;
    const out = await new Promise((resolve, reject) => {
      const p = spawn(exe, args, { cwd: work, env, windowsHide: true });
      let so = '', se = '';
      const timer = setTimeout(() => { p.kill(); reject(new Error('Claude local demorou demais (30 min)')); }, 30 * 60 * 1000);
      p.stdout.on('data', (d) => (so += d));
      p.stderr.on('data', (d) => { se += d; if (se.length > 5000) se = se.slice(-5000); });
      p.on('error', (e) => { clearTimeout(timer); reject(e); });
      p.on('close', () => { clearTimeout(timer); resolve({ so, se }); });
      p.stdin.end(prompt);
    });
    let data;
    try { data = JSON.parse(out.so.trim().split('\n').pop()); } catch (_) {
      throw new Error('Claude local não respondeu: ' + (out.se || out.so).slice(-300));
    }
    if (data.is_error || data.subtype !== 'success') {
      const why = String(data.result || data.terminal_reason || data.subtype || '');
      if (/login|auth|401|credential/i.test(why) || data.terminal_reason === 'api_error') throw new Error('Claude local sem login ou com erro (' + why.slice(0, 120) + '). Rode uma vez: claude auth login');
      if (/limit|usage|429/i.test(why)) throw new Error('limite de uso da assinatura Claude atingido, tente mais tarde');
      throw new Error('Claude local: ' + why.slice(0, 200));
    }
    if (!data.result && !agent) throw new Error('Claude local não devolveu texto');
    // registra o gasto de cada chamada (para saber o que consome a assinatura)
    try {
      const u = data.usage || {};
      const rec = { at: new Date().toISOString(), model: useModel, task: String(system).slice(0, 60).replace(/\s+/g, ' '), images: nImages, web,
        turns: data.num_turns, secs: Math.round((data.duration_ms || 0) / 1000), in: u.input_tokens, cacheRead: u.cache_read_input_tokens,
        cacheWrite: u.cache_creation_input_tokens, out: u.output_tokens, usd: data.total_cost_usd };
      fs.appendFileSync(path.join(require('../util').DATA_DIR, 'claude-uso.jsonl'), JSON.stringify(rec) + '\n');
      logger.info(`Claude: ${rec.secs}s, ${rec.turns} passos, ~US$ ${Number(rec.usd || 0).toFixed(2)} equivalente (${rec.task.slice(0, 40)})`);
    } catch (_) {}
    if (agent) {
      const used = { skills: [], tools: {} };
      for (const line of out.so.split('\n')) {
        let ev; try { ev = JSON.parse(line); } catch (_) { continue; }
        for (const c of (ev.type === 'assistant' && ev.message && ev.message.content) || []) {
          if (c.type !== 'tool_use') continue;
          used.tools[c.name] = (used.tools[c.name] || 0) + 1;
          if (c.name === 'Skill' && c.input) used.skills.push(c.input.skill || c.input.name || c.input.command || JSON.stringify(c.input).slice(0, 40));
        }
      }
      return { text: data.result || '', turns: data.num_turns, usd: data.total_cost_usd, ...used };
    }
    return data.result;
  } finally {
    if (!agent) fs.rmSync(work, { recursive: true, force: true });
  }
}

/** Há alguma Claude disponível (chave de API ou Claude Code local)? */
function claudeAvailable() {
  return !!(config.load().settings.anthropicKey || claudeLocalPath());
}

// ---------------- Claude (API) ----------------
/** content: string ou blocos (texto/imagem). Devolve só o texto final. */
async function claudeAsk(system, content, { maxTokens = 16000, web = false, model = '', effort = '', skills = false } = {}) {
  const s = config.load().settings;
  if (!s.anthropicKey) return claudeLocalAsk(system, content, { web, model, effort, skills });
  const stream = claude().beta.messages.stream({
    model: model || s.claudeModel || 'claude-opus-5-5',
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content }],
    output_config: { effort: effort || s.claudeEffort || 'medium' },
    // se o modelo principal recusar, a própria API tenta outro modelo automaticamente
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === 'refusal') throw new Error('Claude recusou este pedido (tema sensível). Tente outro tema.');
  const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (!text) throw new Error('Claude não devolveu texto (stop_reason: ' + msg.stop_reason + ')');
  return text;
}

function claudeErrorMessage(e) {
  if (e instanceof Anthropic.AuthenticationError) return 'chave da Claude inválida';
  if (e instanceof Anthropic.PermissionDeniedError) return 'chave da Claude sem permissão (confira créditos em Billing)';
  if (e instanceof Anthropic.RateLimitError) return 'limite de uso da Claude atingido, tente mais tarde';
  if (e instanceof Anthropic.APIConnectionError) return 'sem conexão com a Claude';
  if (e instanceof Anthropic.APIError) return `Claude ${e.status || ''}: ${e.message}`.slice(0, 300);
  return e.message;
}

// ---------------- papéis ----------------

/** CÉREBRO do KatCod (conversa) — DeepSeek, com Claude de reserva */
// history: conversa recente [{role:'user'|'assistant', content}] — o KatCod lembra o que já disse e não se repete
async function brain(system, user, { json = false, maxTokens = 1500, temperature = 0.7, history = [] } = {}) {
  const s = config.load().settings;
  if (s.deepseekKey) {
    try {
      const msgs = [{ role: 'system', content: system + (json ? '\nResponda SOMENTE com JSON válido.' : '') }, ...history, { role: 'user', content: user }];
      return await deepseekChat(msgs, { json, maxTokens, temperature });
    } catch (e) {
      logger.warn('DeepSeek falhou:', e.message);
      if (!claudeAvailable()) throw e;
    }
  }
  const past = history.length ? 'CONVERSA RECENTE:\n' + history.map((h) => `${h.role === 'user' ? 'Dono' : 'KatCod'}: ${h.content}`).join('\n') + '\n\n' : '';
  return claudeAsk(system + (json ? '\nResponda SOMENTE com JSON válido, sem texto antes ou depois.' : ''), past + user, { maxTokens: Math.max(maxTokens, 4000) });
}

/** MOTOR de TEXTO (temas, roteiros, carrosséis) — Claude no modelo da escrita (Sonnet, mais econômico), com DeepSeek de reserva */
async function engineJSON(system, user, { maxTokens = 16000, web = false, model = '' } = {}) {
  const s = config.load().settings;
  const sys = system + '\nResponda SOMENTE com um objeto JSON válido, sem texto antes ou depois e sem ```.';
  if (claudeAvailable()) {
    try {
      return extractJSON(await claudeAsk(sys, user, { maxTokens, web, model: model || s.claudeWriterModel || s.claudeModel }));
    } catch (e) {
      const msg = claudeErrorMessage(e);
      logger.warn('Claude falhou:', msg);
      if (!s.deepseekKey) throw new Error(msg);
    }
  }
  return extractJSON(await deepseekChat([{ role: 'system', content: sys }, { role: 'user', content: user }], { json: true, maxTokens: 8000 }));
}

/** Descreve o estilo visual da imagem de referência (Claude vê imagens) */
async function analyzeStyle(imagePath, note = '') {
  const b64 = fs.readFileSync(imagePath).toString('base64');
  const media = imagePath.endsWith('.png') ? 'image/png' : imagePath.endsWith('.webp') ? 'image/webp' : 'image/jpeg';
  const txt = await claudeAsk(
    'Você é diretor de arte. Responda SOMENTE com JSON válido.',
    [
      { type: 'image', source: { type: 'base64', media_type: media, data: b64 } },
      {
        type: 'text',
        text:
          (note ? note + ' ' : '') + 'Analise esta imagem de referência e responda em JSON: ' +
          '{"style_prompt": "descrição em INGLÊS, 1 parágrafo, do estilo visual para usar como prompt de geração de imagens (técnica, traço, iluminação, textura, enquadramento, clima)", ' +
          '"palette": ["#hex1","#hex2","#hex3","#hex4"], "mood": "clima em português", "is_2d": true, "is_3d": false, ' +
          '"bible": "FICHA DE ESTILO em português, em tópicos curtos, para um animador recriar IGUAL: técnica (2D vetorial, cartoon, 3D render, stop-motion, colagem, foto…), personagens (proporção, traço, contorno, olhos/rosto, roupas), cenários (como são feitos, profundidade, detalhe), luz e cor, câmera e movimento, textos na tela (fonte, caixas, posição), ritmo/transições, nível de acabamento, e o que NÃO fazer para não ficar amador"}',
      },
    ],
    { maxTokens: 4000 }
  );
  return extractJSON(txt);
}

// ---------------- Fish Audio: narração dos vídeos ----------------
const FISH = 'https://api.fish.audio';
const DEFAULT_VOICE = '0ba1afd27db44eb2b4cb27fd331b93aa'; // "Narrador de Histórias e Ciências"
const VOICES_FILE = path.join(require('../util').DATA_DIR, 'fish-vozes.json');

// Catálogo em português do Fish, filtrado: só vozes de narrador/locutor genéricas.
// Fora: imitações de pessoas reais (políticos, locutores, famosos) e personagens (desenho, anime, games).
const GOOD_TAGS = /^(narration|storytelling|narrative|educational|documentary|advertisement|announcer|professional|calm|serious|deep|clear|warm|smooth|cinematic|mysterious|conversational)$/i;
const BAD_TAGS = /^(character-voice|character|anime|gaming|political speech|villain|villainous|impression|spongebob impression|meme)$/i;
const GENERIC = /narr|locut|voz|hist[óo]ri|document|curiosidad|terror|mist[ée]ri|modelo|mulher|homem|feminin|masculin|profission|jornal|not[íi]cia|podcast|leitura|conto|suspense|crime|policial|grave|calma|s[ée]ria|male|female|narrator|voice|storyteller|reporter|news/i;
const REAL_PEOPLE = /waldo|craque|cortella|bolsonaro|lula|cristiano|ivan lima|patr[ií]cia|aldrin|alcyr|ernane|sbt|globo|cava|sabrina|bradock|\bcris\b|mentalista|round 6|aranha|sexy|novinha|machu|blogueir|rodeio|futebol/i;

let VOICES = (() => { try { return JSON.parse(fs.readFileSync(VOICES_FILE, 'utf8')).voices || []; } catch (_) { return []; } })();
let voicesAt = (() => { try { return fs.statSync(VOICES_FILE).mtimeMs; } catch (_) { return 0; } })();

function fishKey() {
  return String(config.load().settings.fishKey || '').trim();
}

async function voices() {
  const k = fishKey();
  if (k && (Date.now() - voicesAt > 24 * 3600e3 || !VOICES.length)) {
    voicesAt = Date.now();
    try {
      const all = [];
      for (let page = 1; page <= 20; page++) {
        const r = await fetch(`${FISH}/model?page_size=50&page_number=${page}&language=pt&sort_by=task_count`, { headers: { Authorization: 'Bearer ' + k } });
        const d = await r.json();
        if (!Array.isArray(d.items) || !d.items.length) break;
        all.push(...d.items);
      }
      const PT = { male: 'Masculina', female: 'Feminina', young: 'jovem', 'middle-aged': 'adulta', old: 'madura', narration: 'narração', storytelling: 'histórias',
        educational: 'didática', advertisement: 'locução', announcer: 'locutor', deep: 'grave', calm: 'calma', serious: 'séria', mysterious: 'misteriosa',
        dramatic: 'dramática', energetic: 'enérgica', warm: 'calorosa', smooth: 'suave', clear: 'clara', professional: 'profissional', authoritative: 'firme' };
      const list = all
        .filter((m) => {
          const tags = m.tags || [];
          return !tags.some((t) => BAD_TAGS.test(t)) && tags.some((t) => GOOD_TAGS.test(t)) && GENERIC.test(m.title) && !REAL_PEOPLE.test(m.title) && (m.samples || []).length;
        })
        .map((m) => {
          const tags = (m.tags || []).map((t) => t.toLowerCase());
          return {
            name: m._id,
            label: m.title.trim(),
            gender: tags.includes('female') ? 'Feminina' : tags.includes('male') ? 'Masculina' : 'Neutra',
            desc: tags.filter((t) => PT[t] && t !== 'male' && t !== 'female').slice(0, 3).map((t) => PT[t]).join(', '),
            sample: m.samples[0].audio,
          };
        });
      if (list.length) {
        VOICES = list;
        fs.writeFileSync(VOICES_FILE, JSON.stringify({ at: new Date().toISOString(), voices: list }));
      }
    } catch (e) {
      logger.warn('Vozes do Fish: ' + e.message);
    }
  }
  return VOICES;
}

/** busca no catálogo inteiro do Fish (todas as línguas ou só português); fora só imitações de pessoas reais e personagens */
async function searchVoices(q, lang = 'pt', page = 1) {
  const k = fishKey();
  if (!k) throw new Error('Cole a chave do Fish Audio em Ajustes');
  const qs = new URLSearchParams({ page_size: '40', page_number: String(page), sort_by: 'task_count' });
  if (q) qs.set('title', q);
  if (lang) qs.set('language', lang);
  const r = await fetch(`${FISH}/model?${qs}`, { headers: { Authorization: 'Bearer ' + k } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Fish Audio: ' + (d.message || r.status));
  const SEARCH_BAD = /character|cartoon|anime|game|gaming|meme|impression|parody|celebrity|famous|singer|youtuber|influencer|politic|president|actor|actress|streamer|villain|imitation/i;
  const PERSON_NAME = /^\s*[A-ZÀ-Ý][A-Za-zÀ-ÿ'.]+(\s+(da|de|do|dos|das))?\s+[A-ZÀ-Ý][A-Za-zÀ-ÿ'.]+\s*$/;
  const items = (d.items || []).filter((m) => {
    const title = String(m.title || '');
    if ((m.tags || []).some((t) => BAD_TAGS.test(t) || SEARCH_BAD.test(t))) return false;
    if (REAL_PEOPLE.test(title) || SEARCH_BAD.test(title) || /kombat|mario|sonic|goku|naruto|pikachu|batman|homer|bob esponja/i.test(title)) return false;
    if (PERSON_NAME.test(title) && !GENERIC.test(title)) return false; // parece nome e sobrenome de alguém
    return (m.samples || []).length;
  });
  return {
    total: d.total || 0,
    voices: items.map((m) => {
      const tags = (m.tags || []).map((t) => t.toLowerCase());
      return { name: m._id, label: String(m.title || '').trim(), gender: tags.includes('female') ? 'Feminina' : tags.includes('male') ? 'Masculina' : 'Neutra', desc: tags.filter((t) => t !== 'male' && t !== 'female').slice(0, 3).join(', '), sample: m.samples[0].audio, langs: (m.languages || []).join(', '), uses: m.task_count || 0 };
    }),
  };
}

/** aceita o ID da voz (32 letras/números) ou o nome dela no catálogo */
function validVoice(v) {
  v = String(v || '').trim();
  if (/^[0-9a-f]{32}$/i.test(v)) return v.toLowerCase();
  const byName = VOICES.find((x) => x.label.toLowerCase() === v.toLowerCase()) || (v && VOICES.find((x) => x.label.toLowerCase().includes(v.toLowerCase())));
  return byName ? byName.name : DEFAULT_VOICE;
}

/** Texto → PCM 16-bit 24kHz mono (Fish Audio). Se acabar o crédito do modelo pago, usa o gratuito. */
async function tts(text, voice = DEFAULT_VOICE, _style = '') {
  const k = fishKey();
  if (!k) throw new Error('Chave do Fish Audio não configurada — cole em Ajustes (usada para narrar os vídeos)');
  const s = config.load().settings;
  const models = [...new Set([s.fishModel || 's2.1-pro', 's2.1-pro-free'])];
  const pcms = [];
  for (const chunk of splitText(text, 2000)) {
    let lastErr = null;
    let done = false;
    for (const model of models) {
      const res = await fetchRetry(`${FISH}/v1/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + k, model },
        body: JSON.stringify({ text: chunk, reference_id: validVoice(voice), format: 'wav', sample_rate: 24000, latency: 'normal' }),
      }, { timeoutMs: 300000, tries: 3, retryOn: [429, 500, 502, 503, 504] });
      const buf = Buffer.from(await res.arrayBuffer());
      if (res.ok) { pcms.push(wavToPcm(buf)); done = true; break; }
      const msg = buf.toString().slice(0, 300);
      if (res.status === 401) throw new Error('Chave do Fish Audio inválida (401)');
      lastErr = new Error(`Fish TTS ${res.status} (${model}): ${msg}`);
      if (res.status === 402 || /balance|credit|insufficient|quota/i.test(msg)) { logger.warn(`Fish: sem crédito no ${model}, tentando o próximo modelo`); continue; }
      throw lastErr;
    }
    if (!done) throw lastErr || new Error('Fish TTS falhou');
  }
  return Buffer.concat(pcms);
}

/** tira o cabeçalho do WAV e devolve só o áudio (PCM) */
function wavToPcm(buf) {
  if (buf.slice(0, 4).toString() !== 'RIFF') throw new Error('A voz não devolveu áudio WAV');
  let i = 12;
  while (i + 8 <= buf.length) {
    const id = buf.slice(i, i + 4).toString();
    const size = buf.readUInt32LE(i + 4);
    if (id === 'data') return buf.slice(i + 8, size && i + 8 + size <= buf.length ? i + 8 + size : buf.length);
    i += 8 + size + (size % 2);
  }
  throw new Error('A voz devolveu áudio sem dados');
}

function pcmToWav(pcm, sampleRate = 24000, channels = 1) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(sampleRate, 24);
  h.writeUInt32LE(sampleRate * channels * 2, 28);
  h.writeUInt16LE(channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

function splitText(text, max) {
  const out = [];
  let cur = '';
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    if ((cur + ' ' + sentence).length > max && cur) {
      out.push(cur.trim());
      cur = '';
    }
    cur += ' ' + sentence;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

module.exports = { voices, searchVoices, validVoice, fishKey, DEFAULT_VOICE, brain, engineJSON, claudeAsk, claudeLocalAsk, claudeAvailable, claudeLocalPath, deepseekChat, analyzeStyle, tts, pcmToWav, splitText, claudeErrorMessage };

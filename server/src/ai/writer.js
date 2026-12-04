// Gera temas, roteiros de vídeo e textos de carrossel com base no perfil
const { engineJSON: askJSON } = require('./llm');

/** Se a IA não entregar o conteúdo (ex.: tema vago, ela pede mais detalhes em vez de escrever),
 *  tenta de novo PESQUISANDO na internet para identificar o caso real. Nunca inventa fatos. */
async function askContent(system, user, opts, key) {
  const has = (r) => r && Array.isArray(r[key]) && r[key].some((x) => x && (x.text || x.headline || x.body));
  const r = await askJSON(system, user, opts);
  if (has(r)) return r;
  const r2 = await askJSON(system, user +
    '\n\nIMPORTANTE: o tema pode estar vago ou com apelido. NÃO peça mais informações e NÃO devolva erro: pesquise na internet, ' +
    'identifique o caso REAL mais conhecido que corresponde ao tema (use o nome e os fatos verificados que encontrar) e entregue o JSON completo. ' +
    `Se não existir nenhum caso real correspondente, escolha um caso real parecido e bem documentado do mesmo nicho. O campo "${key}" é obrigatório.`,
    { ...opts, web: true });
  if (has(r2)) return r2;
  const why = (r2 && (r2.aviso || r2.erro || r2.error)) || (r && (r.aviso || r.erro || r.error)) || '';
  throw new Error(`A IA não conseguiu escrever sobre "${String((user.match(/TEMA: (.*)/) || [])[1] || '').slice(0, 60)}"` + (why ? ': ' + String(why).slice(0, 200) : ''));
}
const config = require('../config');
const aiimages = require('../media/aiimages');

/** Pedido de imagens por IA (só quando o perfil usa IA e a chave da fal.ai existe) */
function aiAsk(profile, n, unit) {
  if (!aiimages.enabledFor(profile, unit)) return { text: '', json: '' };
  const only = profile.imageSource === 'ai' || (unit === 'scene' && profile.videoMode === 'ia');
  return {
    text: `\nIMAGENS POR IA: ${only ? 'TODAS as imagens deste post serão geradas por IA (não haverá fotos da internet)' : 'além das fotos reais, serão geradas imagens por IA'}. ` +
      `Em "ai_images" liste ${n} imagens, cada uma {"${unit}": número da ${unit === 'scene' ? 'cena' : 'slide'} onde ela entra, "prompt": "descrição em INGLÊS da imagem completa ` +
      '(personagens, ação, objetos, cenário, enquadramento, ângulo de câmera, luz), seguindo à risca o estilo de imagem do perfil' +
      (profile.imagePrompt ? ` (${profile.imagePrompt})` : '') +
      '; SEM nenhum texto, letra ou número escrito na imagem"}. Cada imagem mostra a ideia principal daquele trecho, com variedade de enquadramento (plano aberto, close, detalhe).\n' +
      (profile.imageRules ? `REGRAS DO DONO PARA ESCREVER CADA PROMPT DE IMAGEM (obrigatório, prioridade máxima): ${profile.imageRules}\n` : '') +
      (unit === 'scene' && profile.videoMode !== 'ia' && require('../media/animstyles').bgOnly(profile.animStyle)
        ? 'ATENÇÃO (vence qualquer regra acima sobre personagens): neste vídeo a IA faz SÓ O CENÁRIO; os personagens são bonequinhos animados por cima. ' +
          'Cada prompt descreve APENAS o lugar vazio daquele trecho (ambiente, objetos fixos, hora do dia, luz, clima), plano aberto na altura dos olhos com chão livre na metade de baixo, ' +
          'SEM pessoas, SEM personagens, SEM animais, SEM figuras. Um cenário por lugar da história (ex.: sala, rua, porta do apartamento), reaproveitado quando a história volta ao mesmo lugar.\n'
        : '') +
      ((profile.styleAnalysis || profile.carouselStyleAnalysis) ? 'Os prompts de imagem também seguem a "Referência visual" acima (ambientação, luz, paleta, clima, acabamento).\n' : ''),
    json: `"ai_images": [{"${unit}": 1, "prompt": "..."}], `,
  };
}
/** Modo PERSONAGENS (estilo da referência): elenco fixo + uma ilustração completa por cena, com variação de expressão */
function castAsk(profile, scenes) {
  if (config.load().settings.motor3d || !require('../media/animstyles').isCast(profile.animStyle) || !aiimages.falKey()) return null;
  const n = Math.min(12, scenes);
  return {
    text: '\nILUSTRAÇÕES COM PERSONAGENS (o vídeo é desenhado no estilo do vídeo de referência do dono, por IA de imagem): ' +
      '1) Em "cast" defina o ELENCO (no máximo 5 personagens fictícios da história): {"id": "apelido curto sem espaço", "look": "descrição visual em INGLÊS, fixa: idade, corpo, cabelo, roupa com CORES exatas, acessório marcante"}. ' +
      'Cada personagem tem visual DIFERENTE dos outros (cores e cabelo bem distintos) e fica igual no vídeo todo. ' +
      `2) Em "ai_images" liste ${n} ilustrações, cada uma {"scene": número da cena, "prompt": "descrição em INGLÊS da CENA COMPLETA: lugar, hora, luz, quem aparece (use os ids do elenco entre colchetes, ex.: [mae] [filho]), o que cada um faz, expressão, enquadramento (plano aberto, médio ou close) com corpo inteiro e proporções corretas", "variant": "OPCIONAL, em INGLÊS: só a mudança de expressão ou pose no meio da cena (ex.: the mother now smiles with tears), nas cenas de virada emocional (no máximo 5)"}. ` +
      'Distribua as ilustrações pelas cenas na ordem da história (cada cena importante com a sua). SEM texto na imagem.\n' +
      (profile.imageRules ? `REGRAS DO DONO PARA AS IMAGENS (valem, exceto o que pedir 3D/estilo diferente da referência): ${profile.imageRules}\n` : ''),
    json: '"cast": [{"id": "...", "look": "..."}], "ai_images": [{"scene": 1, "prompt": "...", "variant": ""}], ',
  };
}
const { nowInTz } = require('../util');

const STYLE_LABEL = {
  '2d': '2D ilustrado (flat / cartoon)',
  '3d': '3D renderizado (estilo Pixar/Blender)',
  realista: 'fotos realistas',
  documentario: 'documentário / investigação (fotos reais, arquivos, mapas, recortes de jornal)',
  anime: 'anime',
  minimalista: 'minimalista com tipografia forte',
};

function profileBrief(p) {
  return [
    `Perfil: ${p.name}`,
    p.niche && `Nicho/assunto: ${p.niche}`,
    p.audience && `Público: ${p.audience}`,
    /crian|infantil|kids/i.test(`${p.niche} ${p.audience}`) &&
      'PÚBLICO INFANTIL: linguagem simples e animada (como um professor divertido falando com uma criança de 7 a 12 anos), frases curtas, comparações com coisas do dia a dia, nada assustador, violento ou impróprio.',
    `Idioma: ${p.language}`,
    `Tom: ${p.tone}`,
    p.avoid && `Evitar: ${p.avoid}`,
    p.youtube && p.youtube.enabled && p.youtube.rules && `Regras para o YouTube: ${p.youtube.rules}`,
    p.instagram && p.instagram.enabled && p.instagram.rules && `Regras para o Instagram: ${p.instagram.rules}`,
  ].filter(Boolean).join('\n');
}

const WEEKDAYS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
/** A data de hoje (do relógio do PC), para a IA usar datas e atualidades corretas */
function dateLine() {
  const tz = config.load().settings.timezone;
  const n = nowInTz(tz);
  const wd = WEEKDAYS[new Date(n.date + 'T12:00:00Z').getUTCDay()];
  return `Data de hoje: ${n.date} (${wd}), ${n.time}, fuso ${tz}.`;
}

/** Texto com o que deu mais e menos engajamento neste perfil */
function performanceText(perf) {
  if (!perf || !perf.length) return '';
  const score = (m) => {
    let t = 0;
    for (const k of ['youtube', 'instagram']) if (m && m[k]) t += (m[k].views || 0) + 25 * (m[k].likes || 0) + 60 * (m[k].comments || 0);
    return t;
  };
  const rows = perf.map((j) => ({ t: j.title, s: score(j.metrics) })).filter((r) => r.t);
  if (rows.length < 2) return '';
  rows.sort((a, b) => b.s - a.s);
  const avg = rows.reduce((a, r) => a + r.s, 0) / rows.length;
  const fmt = (r) => `- "${r.t}" (pontuação ${r.s}, ${avg ? Math.round((r.s / avg) * 100) : 0}% da média)`;
  return [
    '',
    'DESEMPENHO DOS ÚLTIMOS POSTS (views + curtidas + comentários):',
    'MELHORES:',
    ...rows.slice(0, 6).map(fmt),
    'PIORES:',
    ...rows.slice(-5).reverse().map(fmt),
    'Regra: aposte em variações, continuações e assuntos parecidos com os MELHORES (mesma pegada, sem repetir o mesmo tema). ' +
      'Evite a linha dos PIORES. Se tudo estiver fraco, experimente um ângulo diferente, mas SEMPRE dentro do nicho do perfil.',
    '',
  ].join('\n');
}

async function pickTopic(profile, history, kind, perf = []) {
  const recent = history.filter((h) => h.profileId === profile.id).slice(-60).map((h) => '- ' + h.title).join('\n');
  const web = config.load().settings.webTrends !== false;
  const r = await askJSON(
    'Você é estrategista de conteúdo viral para redes sociais, ligado nas atualidades e no calendário.',
    [
      profileBrief(profile),
      dateLine(),
      web ? 'Pesquise na internet (WebSearch) assuntos em alta AGORA ligados ao nicho e ao público do perfil.' : '',
      'O tema TEM que ser do nicho e servir para o público do perfil (siga a descrição do nicho à risca, inclusive os exemplos).',
      profile.learnFromResults !== false ? performanceText(perf) : '',
      `Sugira 1 tema NOVO e específico para um ${kind === 'video' ? 'vídeo' : 'carrossel do Instagram'} com alto potencial de retenção e compartilhamento.`,
      'Use só fatos reais e verificáveis. Só use datas comemorativas se combinarem com o nicho e o público.',
      'Não repita estes temas já publicados:',
      recent || '(nenhum ainda)',
      '',
      'JSON: {"topic": "tema em uma frase", "angle": "o gancho/ângulo", "why": "por que agora (curto)"}',
    ].filter((x) => x !== '').join('\n'),
    { temperature: 1.2, web }
  );
  return `${r.topic} — ${r.angle || ''}`.trim();
}

/**
 * Pesquisa um LOTE de temas de uma vez (economiza: 1 pesquisa serve para vários vídeos).
 * avoid = títulos/temas já publicados; queued = temas que já estão no banco.
 */
async function researchTopics(profile, avoid, queued, perf, n = 12, kinds = ['video']) {
  const web = config.load().settings.webTrends !== false;
  const nCats = Math.max(4, Math.ceil(n / 2));
  return askJSON(
    'Você é estrategista de conteúdo viral para redes sociais, ligado nas atualidades e no calendário. Responde só com JSON.',
    [
      profileBrief(profile),
      dateLine(),
      `Formatos que serão produzidos: ${kinds.map((k) => (k === 'video' ? 'vídeos' : 'carrosséis/posts')).join(' e ')}.`,
      web ? 'Faça UMA pesquisa rápida na internet (WebSearch) por assuntos em alta ligados ao nicho e ao público. Não pesquise cada tema separadamente.' : '',
      'REGRA PRINCIPAL: todos os temas TÊM que ser do nicho e servir para o público do perfil (siga a descrição do nicho à risca, inclusive os exemplos dados). ' +
        'Nada de assunto de outro nicho.',
      profile.learnFromResults !== false ? performanceText(perf) : '',
      `Crie ${n} temas NOVOS e específicos (o assunto exato: em histórias/casos, o nome do caso/lugar/pessoa; em explicações/curiosidades, a pergunta ou o fenômeno/coisa exata, ex.: "O que é o zinco e para que serve?"), com alto potencial de retenção e compartilhamento.`,
      `DIVERSIDADE OBRIGATÓRIA: espalhe em pelo menos ${nCats} categorias/subtemas diferentes dentro do nicho, no máximo 2 temas por categoria, `
        + 'com no máximo ~1/4 de atualidades/datas próximas (só se combinarem com o nicho e o público) e o resto de temas atemporais. Nada de variações do mesmo assunto.',
      'Use só fatos reais e verificáveis.',
      'JÁ PUBLICADOS (não repita e não faça variação próxima destes):',
      avoid.length ? avoid.map((t) => '- ' + t).join('\n') : '(nenhum ainda)',
      queued.length ? 'JÁ NA FILA (também não repita):\n' + queued.map((t) => '- ' + String(t).slice(0, 90)).join('\n') : '',
      '',
      'JSON: {"topics":[{"topic":"tema em uma frase","angle":"gancho/ângulo","category":"subtema curto (2-3 palavras)","why":"por que agora (curto)"}]}',
    ].filter((x) => x !== '').join('\n'),
    { temperature: 1.1, web, maxTokens: 6000 }
  );
}

async function videoScript(profile, topic) {
  const seconds = Number(profile.videoSeconds) || 50;
  const words = Math.round(seconds * 2.5);
  const scenes = Math.min(150, Math.max(4, Math.round(seconds / (seconds > 120 ? 7 : 5))));
  const style = STYLE_LABEL[profile.videoStyle] || profile.videoStyle;
  const long = profile.videoFormat === 'long';
  const ai = castAsk(profile, scenes) || aiAsk(profile, profile.videoMode === 'ia' ? Math.min(14, Math.max(Number(profile.aiImages) || 0, scenes)) : Number(profile.aiImages) || Math.min(12, Math.max(4, Math.round(scenes / 2.5))), 'scene');
  return askContent(
    `Você é roteirista de vídeos ${long ? 'para YouTube' : 'curtos virais'} e diretor de arte. Escreve com fatos corretos, ganchos fortes e frases curtas fáceis de narrar, sempre no jeito do nicho e do público do perfil.`,
    `${profileBrief(profile)}\n${dateLine()}\n\nTEMA: ${topic}\nFormato: ${long ? 'vídeo horizontal para YouTube' : 'vídeo vertical (Shorts/Reels)'}\n` +
      `Duração: ~${seconds}s (~${words} palavras de narração). Estilo visual: ${style}.\n` +
      (profile.styleAnalysis ? `Referência visual (siga este estilo): ${profile.styleAnalysis}\n` : '') +
      (profile.videoPrompt ? `\nPROMPT PADRÃO DO DONO DO PERFIL (siga à risca; só o assunto muda):\n${profile.videoPrompt}\n` : '') +
      `\nDivida em ${scenes} cenas. A 1ª frase precisa ser um gancho fortíssimo. Termine com chamada para seguir.\n` +
      'Em explicações (ciência, como funciona, curiosidades), vá respondendo a pergunta passo a passo, com comparações do dia a dia e um "uau" a cada poucas cenas; não transforme em história de pessoas ou datas se o tema não pede.\n' +
      'Para cada cena dê: "text" (o trecho EXATO da narração dessa cena), "search" (termos em INGLÊS para buscar uma FOTO REAL na internet, ex.: nome de lugar/pessoa/objeto), ' +
      '"visual" (prompt em INGLÊS descrevendo a imagem ideal para gerar por IA no estilo pedido, sem texto na imagem).\n' +
      'Em "visual" descreva a CENA animada ideal em português, no universo do nicho (ex.: crimes: "ficha da vítima se preenchendo", "carimbo CONDENADO batendo"; ' +
      'ciência: "átomo girando com elétrons", "Terra inclinada girando em volta do Sol", "petróleo subindo pela torre de destilação"; história: "mapa com rota"). ' +
      'Em "image_queries" liste de 4 a 8 buscas de FOTOS REAIS (nomes próprios exatos de pessoas, lugares, construções, no idioma original e em inglês).\n' +
      'SOM: em "music" descreva em INGLÊS a trilha de fundo ideal para este vídeo (gênero, instrumentos, clima, andamento; instrumental, sem voz), combinando com o nicho e a emoção da história. ' +
      'Em "sfx" liste ATÉ 3 efeitos sonoros REAIS e sutis do ambiente, só onde fazem diferença (ex.: porta batendo, passos, chuva na janela, carro passando, celular vibrando) — nada de efeito de desenho animado, risada de plateia ou whoosh; pode ser lista vazia; cada um {"scene": número da cena, "at": segundos depois do início da cena, "prompt": "som em INGLÊS"}; só sons que combinam com o tom (nada de exagero em história triste).\n' +
      'QUALIDADE DO ROTEIRO (vale para todo perfil, acima do jeito de sempre): escreva para o público do perfil com maturidade (nunca infantil, a não ser que o público seja criança). ' +
      'Nada de clichê nem final previsível: gancho que abre uma pergunta na cabeça; conflito real com detalhes concretos e específicos (nomes, lugares, horários, números, objetos); tensão que cresce; uma virada que o público não vê chegar mas que faz sentido; falas naturais do jeito que brasileiros falam; emoção pela situação, não por frases prontas; fecho que fica na cabeça. ' +
      'PROIBIDO: moral explicada no fim, frase de cartão de mensagem, situação boba, explicar o óbvio, vocabulário de livro infantil, repetir a estrutura dos últimos vídeos.\n' +
      ai.text +
      'JSON: {"title": "título chamativo (máx 90 caracteres)", "description": "descrição do YouTube com 2-3 frases", "caption": "legenda do Instagram", ' +
      '"hashtags": ["#..."], "image_queries": ["..."], "music": "...", "sfx": [{"scene": 1, "at": 0.5, "prompt": "..."}], ' + ai.json +
      '"cover": {"title": "CHAMADA da capa: 2 a 5 palavras fortes, no jeito do nicho (ex.: crimes: \\"ED GEIN: O VERDADEIRO PSICOPATA\\"; ciência: \\"O METAL QUE TE PROTEGE\\")", "highlight": "a palavra da chamada que fica na cor de destaque", "photo_query": "busca da foto principal do assunto (nome exato)"}, ' +
      '"scenes": [{"text": "...", "search": "...", "visual": "..."}]}',
    { temperature: 1.0, maxTokens: Math.min(32000, Math.max(6000, words * 6)), model: config.load().settings.claudeScriptModel || '' },
    'scenes'
  );
}

async function carouselContent(profile, topic, slides) {
  const style = STYLE_LABEL[profile.videoStyle] || profile.videoStyle;
  const ref = profile.carouselStyleAnalysis || profile.styleAnalysis;
  const ai = aiAsk(profile, Math.max(1, slides - 1), 'slide');
  return askContent(
    'Você cria carrosséis educativos e virais para Instagram, com frases curtas e impactantes.',
    `${profileBrief(profile)}\n${dateLine()}\n\nTEMA: ${topic}\nQuantidade de slides: ${slides}. Estilo visual: ${style}.\n` +
      (ref ? `Referência visual (siga este estilo): ${ref}\n` : '') +
      (profile.carouselPrompt ? `\nPROMPT PADRÃO DO CARROSSEL (siga à risca; só o assunto muda):\n${profile.carouselPrompt}\n` : '') +
      `\nSlide 1 = capa com gancho. Penúltimo slide = DESFECHO (responde toda pergunta lançada; nunca termine com pergunta sem resposta). Último slide = só chamada para seguir/salvar. Título de cada slide até 8 palavras, corpo até 28 palavras, marque em **negrito** 2–4 palavras-chave por corpo.\n` +
      `Legenda: ${profile.captionPrompt}\n` +
      'Em "image_queries" liste de 4 a 8 buscas para achar FOTOS REAIS do assunto na Wikipédia/Wikimedia: nomes próprios exatos (pessoas, lugares, ' +
      'construções, objetos, jornais da época), no idioma original do caso e em inglês. Ex.: ["Hinterkaifeck", "Hinterkaifeck murders", "Gröbern", "Andreas Gruber"].\n' +
      ai.text +
      'JSON: {"title": "título interno", "caption": "legenda completa", "hashtags": ["#..."], "image_queries": ["..."], ' + ai.json +
      '"slides": [{"headline": "...", "body": "...", "search": "termos em inglês para foto real", "visual": "prompt em inglês para imagem por IA, sem texto"}]}',
    { temperature: 1.0, maxTokens: 4000 },
    'slides'
  );
}

/**
 * Organiza o perfil sozinho: o dono descreve em palavras simples (ex.: "ciência para crianças em LEGO") e a IA
 * preenche nicho, público, tom, o que evitar, estilo das imagens e os prompts de vídeo/carrossel.
 * Só devolve os campos; quem salva é a rota (e só os campos conhecidos).
 */
/** Tudo o que está escrito nas caixas do perfil (vira o "prompt" do Organizar com IA) */
function boxesText(p) {
  const F = [['niche', 'Nicho / assunto', 2000], ['audience', 'Público', 500], ['tone', 'Tom', 500], ['avoid', 'Evitar', 1000], ['videoStyle', 'Resumo do estilo do vídeo', 300],
    ['videoPrompt', 'Prompt do vídeo', 5000], ['carouselPrompt', 'Prompt do carrossel', 4000], ['imagePrompt', 'Estilo das imagens IA', 1000], ['imageRules', 'Regras dos prompts de imagem', 2500], ['captionPrompt', 'Legenda do post', 800]];
  return F.filter(([k]) => String(p[k] || '').trim()).map(([k, l, max]) => `[${l}]\n${String(p[k]).trim().slice(0, max)}`).join('\n\n');
}

async function organizeProfile(profile, description, refsText = '') {
  const hasFal = !!String(config.load().settings.falKey || '').trim();
  return askJSON(
    'Você é diretor de criação de uma agência de conteúdo para redes sociais. Transforma o pedido do cliente em instruções claras e organizadas para a equipe de IA que produz os posts.',
    [
      `PERFIL: ${profile.name}`,
      description ? `PEDIDO DO DONO AGORA (siga à risca, é a palavra final): ${description}` : '',
      boxesText(profile) ? `O QUE O DONO JÁ ESCREVEU NAS CAIXAS DO PERFIL (é a vontade dele: mantenha o sentido, as regras e os detalhes; organize, complete o que faltar e melhore a clareza, sem inventar outra coisa):\n${boxesText(profile)}` : '',
      refsText ? `REFERÊNCIAS VISUAIS QUE O DONO SUBIU (já analisadas — o estilo do vídeo e do carrossel tem de seguir ISSO; escreva videoPrompt, carouselPrompt, imagePrompt e imageRules para reproduzir este estilo com fidelidade):
${refsText}` : 'O dono AINDA NÃO subiu referências visuais: escreva prompts bons e genéricos; eles serão refeitos quando as referências chegarem.',
      '',
      'Como a produção funciona: (1) uma IA escolhe temas lendo niche/audience/tone/avoid; (2) escreve o roteiro; (3) imagens vêm de fotos reais da internet' +
        (hasFal ? ' e/ou são GERADAS POR IA (fal.ai, ótimas para 3D, LEGO, cartoon, ilustração; NUNCA usar IA para retratar pessoas reais de casos reais)' : '') +
        '; (4) um animador de IA monta as cenas ' + (config.load().settings.motor3d ? 'EM 3D (Three.js/WebGL, personagens e cenários 3D estilizados, câmera cinematográfica; NÃO use imagens de IA para as cenas do vídeo, e escreva o videoPrompt para animação 3D que traduz o clima, as cores e os personagens da referência)' : '(HTML/CSS/SVG e GSAP)') + ' e carrosséis, recriando o estilo das referências; se as referências tiverem personagens animados, ele os anima (por imagem IA de fundo + personagem animado por cima, ou em 3D).',
      '',
      'Regras: niche = descrição completa do assunto COM 4 a 6 exemplos de temas; audience = para quem é; tone = jeito de falar; avoid = o que nunca fazer. ' +
        'videoPrompt e carouselPrompt = só o VISUAL e o RITMO (cenas, layout organizado, tipografia, cores, animação, o que é proibido), claros e em tópicos, sem repetir o nicho. ' +
        'imageSource: "web" (fotos reais, para fatos/pessoas/notícias), "ai" (tudo gerado por IA, para estilos como LEGO/3D/cartoon), "mix". ' +
        'imagePrompt = estilo das imagens por IA em INGLÊS (técnica, material, luz, cores, clima; sem texto) ou "" se imageSource for "web". ' +
        'imageRules = como escrever CADA prompt de imagem (em português): ambientação detalhada, tipo de luz, lente/enquadramento, clima, qualidade, o que nunca fazer; "" se imageSource for "web". ' +
        'videoMode: "misto" (animação em código + imagens IA) ou "animacao" (só animação em código). ' +
        'videoSeconds: 45 a 90 para público infantil ou curiosidades rápidas; até 150 para histórias. palette: 3 cores hex (fundo, destaque, texto).',
      '',
      'JSON: {"niche":"...","audience":"...","tone":"...","avoid":"...","videoStyle":"estilo visual curto","imageSource":"web|ai|mix","imagePrompt":"...","imageRules":"...","videoMode":"misto|animacao",' +
        '"videoPrompt":"...","carouselPrompt":"...","captionPrompt":"como escrever a legenda","videoSeconds":60,"palette":["#...","#...","#..."],"resumo":"1 frase explicando ao dono o que foi ajustado"}',
    ].filter((x) => x !== '').join('\n'),
    { temperature: 0.6, maxTokens: 5000 }
  );
}

module.exports = { dateLine, pickTopic, researchTopics, videoScript, carouselContent, profileBrief, organizeProfile, STYLE_LABEL };

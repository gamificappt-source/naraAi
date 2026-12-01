// Motor de DESIGN do KatCod: a Claude diagrama (HTML/CSS) e o Edge sem janela renderiza.
// Carrossel: cada slide é uma <section class="slide"> de 1080x1350 → PNG nítido.
// (Vídeo: a mesma ideia com animação no tempo — ver renderAnimation.)
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const config = require('../config');
const llm = require('../ai/llm');
const fonts = require('./fonts');
const { fetchRetry, ensureDir, logger, extractJSON } = require('../util');
const { dateLine, profileBrief } = require('../ai/writer');

const EDGE = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].find((p) => fs.existsSync(p));

let browserP = null;
async function browser() {
  if (browserP) {
    const b = await browserP.catch(() => null);
    if (b && b.connected) return b;
  }
  const puppeteer = require('puppeteer-core');
  browserP = puppeteer.launch({
    executablePath: EDGE,
    headless: true,
    // sem "economia" de abas em segundo plano: duas páginas renderizam ao mesmo tempo sem uma travar a outra
    args: ['--disable-gpu', '--no-sandbox', '--allow-file-access-from-files', '--hide-scrollbars', '--force-color-profile=srgb', '--font-render-hinting=none',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=CalculateNativeWinOcclusion'],
    protocolTimeout: 600000,
  });
  return browserP;
}

// ---------- imagens reais em boa resolução (Wikimedia Commons, grátis) ----------
async function commonsSearch(query, n = 4) {
  const u = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=' + n * 3 +
    '&prop=imageinfo&iiprop=url|size|mime&iiurlwidth=1400&gsrsearch=' + encodeURIComponent(query);
  const res = await fetchRetry(u, { headers: { 'User-Agent': 'KatCodBot/1.0 (conteudo pessoal)' } }, { tries: 2, timeoutMs: 20000 });
  const d = await res.json().catch(() => ({}));
  const pages = Object.values((d.query && d.query.pages) || {});
  return pages
    .map((p) => p.imageinfo && p.imageinfo[0] && { ...p.imageinfo[0], title: p.title })
    .filter((i) => i && /image\/(jpeg|png)/.test(i.mime) && i.width >= 500 && i.height >= 400 && !JUNK.test(i.title))
    .slice(0, n)
    .map((i) => ({ url: i.thumburl || i.url, title: i.title.replace(/^[^:]+:/, ''), width: Math.min(i.width, 1400), height: Math.round(i.height * Math.min(1, 1400 / i.width)) }));
}

// fotos do artigo da Wikipédia sobre o assunto (as mais certeiras para casos reais)
const JUNK = /(logo|icon|flag|bandeira|commons|wiki|edit|question|symbol|stub|portal|padlock|crystal|nuvola|disambig|ambox|button|arrow|signature|assinatura|wappen|coat[_ ]of[_ ]arms|brasao|brasão|escudo|relief|location[_ ]map|locator|blank[_ ]map|karte[_ ])/i;
async function wikiApi(lang, params) {
  const u = `https://${lang}.wikipedia.org/w/api.php?format=json&origin=*&` + new URLSearchParams(params);
  const r = await fetchRetry(u, { headers: { 'User-Agent': 'KatCodBot/1.0 (conteudo pessoal)' } }, { tries: 2, timeoutMs: 20000 });
  return r.json().catch(() => ({}));
}
async function wikiImages(query, lang, n = 6) {
  const s = await wikiApi(lang, { action: 'query', list: 'search', srsearch: query, srlimit: '1' });
  const title = s.query && s.query.search && s.query.search[0] && s.query.search[0].title;
  if (!title) return [];
  const im = await wikiApi(lang, { action: 'query', titles: title, prop: 'images', imlimit: '50' });
  const files = Object.values((im.query && im.query.pages) || {}).flatMap((p) => p.images || []).map((x) => x.title)
    .filter((t) => /\.(jpe?g|png)$/i.test(t) && !JUNK.test(t));
  if (!files.length) return [];
  const info = await wikiApi(lang, { action: 'query', titles: files.slice(0, 20).join('|'), prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: '1400' });
  return Object.values((info.query && info.query.pages) || {})
    .map((p) => p.imageinfo && p.imageinfo[0] && { ...p.imageinfo[0], title: p.title })
    .filter((i) => i && i.width >= 450 && i.height >= 350 && !JUNK.test(i.title))
    .slice(0, n)
    .map((i) => ({ url: i.thumburl || i.url, title: i.title.replace(/^[^:]+:/, ''), width: Math.min(i.width, 1400), height: Math.round(i.height * Math.min(1, 1400 / i.width)) }));
}

// ---------- fotos de NOTÍCIAS (foto principal da matéria + nome do site para o crédito) ----------
const BROWSER_UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8' };
const SITE_NAMES = { 'g1.globo.com': 'g1', 'globo.com': 'Globo', 'uol.com.br': 'UOL', 'folha.uol.com.br': 'Folha', 'estadao.com.br': 'Estadão', 'cnnbrasil.com.br': 'CNN Brasil', 'bbc.com': 'BBC', 'terra.com.br': 'Terra', 'r7.com': 'R7', 'metropoles.com': 'Metrópoles', 'band.uol.com.br': 'Band', 'veja.abril.com.br': 'Veja', 'oglobo.globo.com': 'O Globo', 'nytimes.com': 'NYT', 'cnn.com': 'CNN', 'theguardian.com': 'The Guardian', 'apnews.com': 'AP' };
function siteName(url, og) {
  if (og) return og.trim().slice(0, 30);
  const host = new URL(url).hostname.replace(/^www\./, '');
  return SITE_NAMES[host] || Object.entries(SITE_NAMES).find(([h]) => host.endsWith(h))?.[1] || host;
}
async function newsImages(query, lang = 'pt', n = 4) {
  const mkt = lang === 'pt' ? 'pt-BR' : 'en-US';
  const r = await fetchRetry(`https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&setlang=${mkt}&mkt=${mkt}`, { headers: BROWSER_UA }, { tries: 2, timeoutMs: 20000 });
  const xml = await r.text();
  const links = [...xml.matchAll(/<link>([^<]+)<\/link>/g)].map((m) => m[1].replace(/&amp;/g, '&'))
    .map((l) => { try { const u = new URL(l); return u.searchParams.get('url') || l; } catch (_) { return null; } })
    .filter((l) => l && /^https?:/.test(l) && !/bing\.com/.test(l));
  const out = [];
  for (const link of links.slice(0, 8)) {
    if (out.length >= n) break;
    try {
      const page = await fetchRetry(link, { headers: BROWSER_UA, redirect: 'follow' }, { tries: 1, timeoutMs: 12000 });
      if (!page.ok) continue;
      const html = (await page.text()).slice(0, 400000);
      const meta = (prop) => (html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i')) ||
        html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${prop}["']`, 'i')) || [])[1];
      const img = meta('og:image') || meta('twitter:image');
      if (!img || /logo|placeholder|default/i.test(img)) continue;
      const title = (meta('og:title') || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").slice(0, 120);
      out.push({ url: new URL(img, page.url || link).href, title, credit: siteName(page.url || link, meta('og:site_name')), news: true });
    } catch (_) {}
  }
  return out;
}

// ---------- Openverse (fotos com licença livre) e Biblioteca do Congresso dos EUA (domínio público) ----------
async function openverseImages(query, n = 3) {
  const r = await fetchRetry(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=12&mature=false`, { headers: { 'User-Agent': 'KatCodBot/1.0' } }, { tries: 2, timeoutMs: 20000 });
  const d = await r.json().catch(() => ({}));
  return (d.results || []).filter((x) => (x.width || 0) >= 700 && (x.height || 0) >= 500).slice(0, n)
    .map((x) => ({ url: x.url, title: x.title || query, width: Math.min(x.width, 1400), height: Math.round(x.height * Math.min(1, 1400 / x.width)), credit: x.source ? `${x.creator || ''} / ${x.source}`.replace(/^ \/ /, '').slice(0, 40) : '' }));
}
async function locImages(query, n = 3) {
  const r = await fetchRetry(`https://www.loc.gov/photos/?q=${encodeURIComponent(query)}&fo=json&c=10`, { headers: { 'User-Agent': 'KatCodBot/1.0' } }, { tries: 2, timeoutMs: 20000 });
  const d = await r.json().catch(() => ({}));
  return (d.results || []).map((x) => {
    const urls = (x.image_url || []).filter((u) => /\.jpg/i.test(u));
    return urls.length ? { url: urls[urls.length - 1].split('#')[0], title: x.title || query, credit: 'Library of Congress' } : null;
  }).filter(Boolean).slice(0, n);
}

/** Baixa imagens DIFERENTES (Wikipédia pt/en/de/es, notícias, Wikimedia, Openverse, Biblioteca do Congresso). Devolve [{file, width, height, query, title, credit}] */
async function gatherImages(queries, dir, perQuery = 2, want = 10) {
  ensureDir(dir);
  const out = [];
  const seen = new Set();
  const qs = [...new Set(queries.map((q) => String(q || '').trim()).filter(Boolean))].slice(0, 8);
  // ordem intercalada: Wikipédia e notícias primeiro (fotos do caso), depois as outras fontes livres
  const sources = [];
  for (const q of qs.slice(0, 3)) {
    sources.push({ q, kind: 'wiki', fn: () => wikiImages(q, 'pt', 4) });
    sources.push({ q, kind: 'news', fn: () => newsImages(q, 'pt', 3) });
    sources.push({ q, kind: 'wiki', fn: () => wikiImages(q, 'en', 4) });
  }
  for (const q of qs.slice(0, 2)) {
    sources.push({ q, kind: 'news', fn: () => newsImages(q, 'en', 2) });
    sources.push({ q, kind: 'wiki', fn: () => wikiImages(q, 'de', 3) });
    sources.push({ q, kind: 'wiki', fn: () => wikiImages(q, 'es', 3) });
  }
  for (const q of qs) sources.push({ q, kind: 'wiki', fn: () => commonsSearch(q, perQuery + 1) });
  for (const q of qs.slice(0, 3)) {
    sources.push({ q, kind: 'free', fn: () => openverseImages(q, 2) });
    sources.push({ q, kind: 'free', fn: () => locImages(q, 2) });
  }
  for (const src of sources) {
    if (out.length >= want) break;
    let found = [];
    try { found = await src.fn(); } catch (e) { logger.warn('Busca de imagem:', e.message.slice(0, 100)); }
    const q = src.q;
    for (const img of found) {
      if (out.length >= want) break;
      const key = decodeURIComponent(img.url.split('/').pop()).replace(/^\d+px-/, '').toLowerCase();
      if (seen.has(img.url) || seen.has(key)) continue;
      seen.add(img.url);
      seen.add(key);
      try {
        const r = await fetchRetry(img.url, { headers: { 'User-Agent': 'KatCodBot/1.0' } }, { tries: 2, timeoutMs: 30000 });
        if (!r.ok) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        // a mesma foto às vezes aparece com outro nome em outra Wikipédia: compara o conteúdo (e o tamanho)
        const hash = require('crypto').createHash('md5').update(buf).digest('hex');
        if (seen.has(hash) || buf.length < 15000) continue;
        const ext = /\.png(\?|$)/i.test(img.url) ? 'png' : /\.webp(\?|$)/i.test(img.url) ? 'webp' : 'jpg';
        const file = path.join(dir, `foto_${out.length + 1}.${ext}`);
        fs.writeFileSync(file, buf);
        // tamanho real (fotos de notícia não informam antes)
        let width = img.width, height = img.height;
        if (!width || !height) {
          try {
            const o = await require('../util').run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]);
            [width, height] = o.trim().split(',').map(Number);
          } catch (_) {}
        }
        const dims = `${width}x${height}`;
        if (!width || width < 600 || height < 400 || seen.has(dims)) { fs.rmSync(file, { force: true }); continue; }
        seen.add(hash);
        seen.add(dims);
        out.push({ file, width, height, query: q, title: img.title || '', credit: img.credit || (src.kind === 'wiki' ? 'Wikimedia Commons' : ''), news: !!img.news });
      } catch (_) {}
    }
  }
  return out;
}

// ---------- fontes disponíveis para a página ----------
function fontFaceCss() {
  return fonts.list().map((f) =>
    `@font-face{font-family:"${f.family}";src:url("${pathToFileURL(path.join(fonts.FONTS_DIR, f.file)).href}");font-weight:${f.weight};font-style:${f.italic ? 'italic' : 'normal'}}`).join('\n');
}
function fontNames() {
  return [...new Set(fonts.list().map((f) => `${f.family} (${f.weight})`))].join(', ');
}

const DESIGN_RULES = `
REGRAS DE DESIGN (obrigatórias — nível de agência, nada amador):
- Canvas de cada slide: EXATAMENTE 1080x1350 px. Nada pode vazar ou ficar cortado sem querer.
- Tipografia GRANDE e legível no celular: título 70–130 px, texto de apoio 34–46 px (nunca menor que 30 px). Máx. ~30 palavras por slide.
- Hierarquia clara: 1 ideia por slide, um elemento principal, respiro (margens ≥ 70 px).
- Use as FOTOS fornecidas (src exatamente como passado). NUNCA amplie uma foto além do tamanho natural informado — prefira molduras (polaroid, recorte com fita, foto de arquivo) do tamanho certo. Não repita a mesma foto em slides seguidos.
- Crie elementos gráficos com CSS/SVG ADEQUADOS AO NICHO do perfil (ex.: crimes: fita adesiva, recortes de jornal, carimbos, fichas; culinária: etiquetas, utensílios, cartões de receita; finanças: gráficos, cards de números; história: mapas, documentos antigos), círculos de marcador, setas, linhas do tempo, sombras realistas.
- LETRAS LIMPAS: textos em cor sólida, sem textura, sem ruído e sem efeito gasto (textura só no fundo/papel).
- Composição com profundidade: camadas sobrepostas, leve rotação (-6° a 6°), sombras, luz/vinheta no fundo.
- Sequência narrativa: slide 1 = capa com gancho fortíssimo; meio = revelação passo a passo; último = chamada para seguir/salvar com o @.
- SISTEMA TIPOGRÁFICO (obrigatório): TÍTULOS em fonte condensada forte (Anton, Bebas Neue ou Oswald). TEXTO DE APOIO em fonte EDITORIAL: 'Libre Franklin' (padrão, estilo jornal digital) ou 'Source Serif 4'/'Newsreader' (quando o clima pedir serifa). Misture peso NORMAL com NEGRITO (<b> em 2–5 palavras-chave por bloco) — nunca o bloco todo em negrito nem todo em normal. PROIBIDO em texto corrido: Courier Prime, Special Elite, Poppins, Montserrat e Inter (máquina de escrever só em etiquetas curtas de até 4 palavras, no máximo 1 por slide). Texto de apoio com 36–46 px, entrelinha 1,3–1,4, cor sólida bem contrastada.
- EXCEÇÃO PÚBLICO INFANTIL (só quando o perfil for para crianças): títulos em 'Fredoka' (700) e texto de apoio em 'Nunito' (400 com <b> em 800), fontes arredondadas e amigáveis; o resto do sistema tipográfico continua valendo.
- VARIAÇÃO DE LAYOUT (obrigatório): cada slide com uma composição DIFERENTE dos vizinhos. Escolha entre: (A) foto grande sangrando com título em faixa sobreposta; (B) documento/recorte de jornal em destaque; (C) 2–3 fotos em grade ou colagem; (D) número ou data gigante + texto curto; (E) citação grande entre aspas; (F) linha do tempo ou lista numerada; (G) coluna editorial (foto pequena + texto ao lado); (H) mapa/esquema. Use pelo menos 5 layouts diferentes em 6 slides e NUNCA o mesmo layout em dois slides seguidos. Varie a posição do título (topo, meio, base).
- HISTÓRIA FECHADA: toda pergunta ou mistério lançado precisa ser respondido dentro do carrossel. NUNCA termine com pergunta sem resposta (nada de 'e uma pergunta…' sem dizer qual e qual a resposta). O último slide de conteúdo fecha o caso (desfecho, situação atual); o slide final é só a chamada para seguir/salvar.
- Fotos: NUNCA escreva 'Foto:' nem nome de site em cima das fotos (o crédito vai na legenda do post).

- Paleta e clima: siga as REFERÊNCIAS visuais (olhe as imagens de referência) e a paleta do perfil.
- Fontes disponíveis (use font-family exatamente com estes nomes): FONTES_AQUI.
- Sem JavaScript, sem imagens externas (http), sem emojis. Apenas HTML + CSS inline em <style>.
`;

// ---------- direção de arte variada (cada post com uma cara, sem repetir as últimas) ----------
const DIRECTIONS = [
  'Dossiê policial: pastas de arquivo, fichas datilografadas, clipes, carimbos de confidencial, fotos 3x4 presas com clipe.',
  'Jornal antigo: manchetes em colunas, recortes amarelados, fotos com retícula, datas e títulos da época.',
  'Quadro de investigação: cortiça/parede escura, fotos presas com tachinhas, barbante vermelho ligando pistas, post-its.',
  'Documentário minimalista: muito respiro, fotos grandes em preto e branco, tipografia condensada enorme, um detalhe em vermelho.',
  'Colagem editorial: camadas de papel rasgado, fotos recortadas, tipografia misturada, setas e rabiscos à mão.',
  'Arquivo de evidências: sacos de evidência numerados, etiquetas, régua de escala, fotos de cena com marcações.',
  'Linha do tempo cinematográfica: cada slide é um momento com data enorme, luz de spot e foto em destaque.',
  'Mapa e território: mapas esquemáticos, rotas pontilhadas, pinos, coordenadas, fotos do lugar em polaroid.',
];
// Para nichos que não são crime/mistério (ciência, curiosidades, educação, infantil, etc.)
const DIRECTIONS_EDU = [
  'Laboratório divertido: bancada com tubos de ensaio, béqueres coloridos, bolhas subindo, etiquetas de elementos, tudo bem iluminado.',
  'Infográfico animado: diagramas grandes e claros, setas que se desenham, números enormes, ícones simples, cores vivas sobre fundo limpo.',
  'Caderno de descobertas: papel quadriculado, rabiscos e setas à mão, post-its coloridos, fotos coladas com fita, letras grandes.',
  'Maquete 3D de brinquedo: objetos como peças de montar/bonecos em miniatura, luz suave de estúdio, sombras macias, cores primárias.',
  'Viagem pelo zoom: começa no objeto do dia a dia e vai aproximando até o átomo/célula, com lupas e círculos de zoom.',
  'Espaço e planeta: fundo de céu estrelado ou globo terrestre, órbitas pontilhadas, setas de luz do Sol, rótulos grandes.',
  'Cartões de curiosidade: cada cena/slide é um cartão colorido com um fato "uau", número gigante e ilustração simples.',
  'Raio-X / por dentro: corte mostrando o interior das coisas (máquina, corpo, Terra, fábrica), com camadas e rótulos.',
];
const isCrimeNiche = (p) => /crime|crimin|policia|assassin|serial|mist[ée]ri|investiga|terror|sombri|hist[óo]ria|guerra/i.test(`${p.niche || ''} ${p.name || ''}`);
const HIST = path.join(require('../util').DATA_DIR, 'design-history.json');
function pickDirection(pid, profile = null) {
  const { readJSON, writeJSON } = require('../util');
  const h = readJSON(HIST, {});
  const last = (h[pid] || []).slice(-3);
  const pool = profile && !isCrimeNiche(profile) ? DIRECTIONS_EDU : DIRECTIONS;
  const options = pool.filter((d) => !last.includes(d));
  const d = options[Math.floor(Math.random() * options.length)];
  h[pid] = [...(h[pid] || []), d].slice(-10);
  writeJSON(HIST, h);
  return d;
}

/** A Claude diagrama o carrossel. Devolve o HTML completo. */
async function carouselHtml({ profile, content, images, refImages = [], handle = '', direction = '' }) {
  const imgList = images.map((im, i) => `${i + 1}. src="${pathToFileURL(im.file).href}" (${im.width}x${im.height}, arquivo/título: "${im.title || im.query}"${im.news ? `, foto de notícia` : ''}${im.ai ? ', IMAGEM GERADA POR IA no tamanho exato do slide: use como imagem PRINCIPAL (pode ocupar o slide inteiro com object-fit:cover) no slide indicado; títulos e textos em caixas organizadas por cima, sem cobrir o centro da ação' : ''})`).join('\n');
  const blocks = [];
  for (const r of refImages.slice(0, 3)) {
    // referências reduzidas para 900 px (gasta menos da assinatura e fica mais rápido)
    let file = r;
    try {
      const small = path.join(require('os').tmpdir(), `nara-ref-${require('crypto').createHash('md5').update(r).digest('hex').slice(0, 10)}.jpg`);
      if (!fs.existsSync(small)) await require('../util').run('ffmpeg', ['-y', '-loglevel', 'error', '-i', r, '-vf', 'scale=900:900:force_original_aspect_ratio=decrease', '-q:v', '4', small]);
      file = small;
    } catch (_) {}
    const b64 = fs.readFileSync(file).toString('base64');
    const media = /\.png$/i.test(file) ? 'image/png' : /\.webp$/i.test(file) ? 'image/webp' : 'image/jpeg';
    blocks.push({ type: 'image', source: { type: 'base64', media_type: media, data: b64 } });
  }
  blocks.push({
    type: 'text',
    text:
      `${profileBrief(profile)}\n${dateLine()}\n\n` +
      (refImages.length ? 'As imagens acima são as REFERÊNCIAS visuais do perfil: copie o nível de acabamento, o clima, a paleta e o tipo de composição (não copie o conteúdo).\n' : '') +
      (profile.carouselPrompt ? `PROMPT DO DONO PARA O CARROSSEL (PRIORIDADE MÁXIMA: se conflitar com qualquer regra geral abaixo, o prompt do dono VENCE, exceto área segura, legibilidade e não escrever créditos nas fotos): ${profile.carouselPrompt}\n` : '') +
      `\nCONTEÚDO DO CARROSSEL (${content.slides.length} slides; trechos entre **asteriscos** = <b>negrito</b> no texto de apoio):\n` +
      content.slides.map((s, i) => `Slide ${i + 1}: TÍTULO "${s.headline}" — TEXTO "${s.body || ''}"`).join('\n') +
      `\n\nFOTOS DISPONÍVEIS:\n${imgList || '(nenhuma — use só elementos gráficos)'}\n@ do perfil: ${handle ? '@' + handle.replace(/^@/, '') : '(sem @)'}\n` +
      'Fotos marcadas com CRÉDITO DE NOTÍCIA: coloque sempre, pequeno (13–16 px), discreto, no canto inferior da própria foto, o texto \'Foto: NOME\' (ex.: \'Foto: g1\'). Fotos da Wikimedia não precisam de crédito.\n' +
      'Use só as fotos que combinam com o assunto (veja o nome do arquivo); ignore as que não têm relação. CADA FOTO PODE SER USADA NO MÁXIMO UMA VEZ no carrossel inteiro. Se faltarem fotos, crie elementos gráficos (mapa, ficha, jornal, documento, ilustração em CSS/SVG) em vez de repetir.\n' +
      (direction ? `DIREÇÃO DE ARTE DESTE POST (varie, não faça igual aos anteriores, mas mantenha o clima das referências; se o exemplo for de outro universo, traduza a ideia para o nicho deste perfil): ${direction}\n` : '') +
      'Siga à risca o SISTEMA TIPOGRÁFICO, a VARIAÇÃO DE LAYOUT e a HISTÓRIA FECHADA das regras.\n' +
      'Texto nunca por cima de foto sem uma caixa/faixa de fundo; títulos não podem encostar ou sobrepor fotos e elementos.\n' +
      DESIGN_RULES.replace('FONTES_AQUI', fontNames()) +
      '\nEntregue UM documento HTML completo com <style> e, no <body>, uma <section class="slide"> por slide (width:1080px;height:1350px;position:relative;overflow:hidden). ' +
      'Responda SOMENTE com o HTML, começando em <!doctype html>.',
  });
  const html = await llm.claudeAsk('Você é diretor de arte e designer editorial sênior. Cria carrosséis de Instagram com acabamento de agência, em HTML/CSS, adaptando o visual ao nicho e às referências de cada perfil.', blocks, { maxTokens: 32000 });
  const m = html.match(/<!doctype html>[\s\S]*<\/html>/i) || html.match(/<html[\s\S]*<\/html>/i);
  if (!m) throw new Error('A Claude não devolveu o HTML do carrossel');
  return m[0].replace('<head>', `<head><style>${fontFaceCss()}\nhtml,body{margin:0;padding:0;background:#000}</style>`);
}


/** Créditos das fotos de notícia que realmente entraram no post → "Fotos: g1, UOL." (vai na legenda, não na foto) */
function creditLine(html, photos) {
  const used = photos.filter((p) => p.news && p.credit && html.includes(path.basename(p.file)));
  const names = [...new Set(used.map((p) => p.credit))];
  return names.length ? `Fotos: ${names.join(', ')}.` : '';
}

/** Renderiza cada <section class="slide"> em PNG (1080x1350 no carrossel; 1080x1920 na capa) */
async function renderSlides(html, dir, { width = 1080, height = 1350, name = 'carrossel', prefix = 'slide' } = {}) {
  ensureDir(dir);
  const file = path.join(dir, `${name}.html`);
  fs.writeFileSync(file, html);
  const b = await browser();
  const page = await b.newPage();
  try {
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.goto(pathToFileURL(file).href, { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(() => document.fonts.ready);
    const handles = await page.$$('section.slide');
    const outs = [];
    for (let i = 0; i < handles.length; i++) {
      const out = path.join(dir, `${prefix}_${String(i + 1).padStart(2, '0')}.png`);
      await handles[i].screenshot({ path: out });
      outs.push(out);
    }
    return outs;
  } finally {
    await page.close();
  }
}

/**
 * CAPA do vídeo (pôster de documentário): foto principal do caso em destaque + chamada curta e enorme.
 * Pedido pequeno à Claude (só 1 peça). Devolve o caminho do PNG 1080x1920.
 */
async function coverPoster({ profile, cover, photos, refImages = [], dir }) {
  const imgList = photos.slice(0, 8).map((im, i) => `${i + 1}. src="${pathToFileURL(im.file).href}" (${im.width}x${im.height}, "${im.title || im.query}")`).join('\n');
  const blocks = [];
  for (const r of refImages.slice(0, 2)) {
    let f = r;
    try {
      const small = path.join(require('os').tmpdir(), `nara-ref-${require('crypto').createHash('md5').update(r).digest('hex').slice(0, 10)}.jpg`);
      if (!fs.existsSync(small)) await require('../util').run('ffmpeg', ['-y', '-loglevel', 'error', '-i', r, '-vf', 'scale=900:900:force_original_aspect_ratio=decrease', '-q:v', '4', small]);
      f = small;
    } catch (_) {}
    blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(f).toString('base64') } });
  }
  blocks.push({
    type: 'text',
    text:
      `${profileBrief(profile)}\n` +
      (refImages.length ? 'As imagens acima são REFERÊNCIAS do perfil (acabamento, clima, paleta).\n' : '') +
      `Crie a CAPA de um vídeo vertical no estilo PÔSTER (nível de pôster de documentário/filme de streaming), ADAPTADA AO NICHO e às REFERÊNCIAS deste perfil. ` +
      'Estrutura que vale para qualquer assunto: a FOTO PRINCIPAL do assunto grande e em destaque, 2–4 elementos de apoio do universo do nicho ' +
      '(ex.: num perfil de crimes: fotos presas com fita, recortes de jornal, lâmpada; num de culinária: ingredientes e utensílios; num de história: mapas e documentos), ' +
      'fundo com clima e profundidade (luz, textura de fundo, névoa ou gradiente) e a CHAMADA enorme ' +
      '(fonte condensada pesada, 140–210 px, LETRAS LIMPAS: cor sólida, SEM textura, SEM ruído, SEM efeito gasto; a palavra de destaque na COR DE DESTAQUE do perfil — vermelho se não houver; pode ter uma sombra suave).\n' +
      'ÁREA SEGURA (muito importante): no perfil do Instagram a capa aparece cortada em 1080x1350 (o meio da imagem). ' +
      'A foto principal e a CHAMADA inteira precisam ficar DENTRO da faixa central de y=300 px até y=1600 px. ' +
      'A chamada deve terminar no máximo em y=1580 px (bem acima do rodapé). Acima de y=300 e abaixo de y=1600 coloque só fundo/decoração, nada essencial.\n' +
      `CHAMADA: "${cover.title}"\nPALAVRA EM DESTAQUE: "${cover.highlight || ''}"\nPALETA DO PERFIL: ${(profile.palette || []).join(', ') || 'livre'}\n` +
      `\nFOTOS (use a mais forte do assunto como principal; não amplie além do tamanho natural):\n${imgList || '(nenhuma — crie a composição com elementos desenhados do nicho)'}\n` +
      `Fontes disponíveis: ${fontNames()}.\n` +
      'Sem textos pequenos, sem @, sem emojis, sem JavaScript, sem imagens externas.\n' +
      'Entregue UM documento HTML completo com <style> e, no <body>, UMA <section class="slide"> de 1080x1920 (position:relative; overflow:hidden). Responda SOMENTE com o HTML, começando em <!doctype html>.',
  });
  const html = await llm.claudeAsk('Você é designer sênior de pôsteres e capas (nível streaming/agência). Adapta o visual ao nicho e às referências de cada perfil.', blocks, { maxTokens: 16000 });
  const m = html.match(/<!doctype html>[\s\S]*<\/html>/i) || html.match(/<html[\s\S]*<\/html>/i);
  if (!m) throw new Error('A Claude não devolveu o HTML da capa');
  const full = m[0].replace('<head>', `<head><style>${fontFaceCss()}\nhtml,body{margin:0;padding:0;background:#000}</style>`);
  const outs = await renderSlides(full, dir, { width: 1080, height: 1920, name: 'capa', prefix: 'capa' });
  if (!outs.length) throw new Error('capa não renderizada');
  return outs[0];
}

module.exports = { coverPoster, creditLine, browser, gatherImages, commonsSearch, wikiImages, carouselHtml, renderSlides, pickDirection, fontFaceCss, fontNames, EDGE, DIRECTIONS };

// Motor de VÍDEO animado do KatCod (padrão "motion design"):
//  1) tempos exatos de cada palavra da narração (Groq Whisper)
//  2) a Claude cria as cenas animadas em HTML/CSS (polaroids, fichas, mapas, carimbos…), cada uma no tempo da fala
//  3) o KatCod põe por cima a legenda sincronizada palavra por palavra (e a chamada final com a logo)
//  4) o Edge renderiza quadro a quadro (o tempo é controlado: as animações CSS são "pausadas" e posicionadas em cada quadro)
//  5) o ffmpeg junta com a narração e a música
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const config = require('../config');
const llm = require('../ai/llm');
const fonts = require('./fonts');
const design = require('./design');
const aiimages = require('./aiimages');
const animstyles = require('./animstyles');
const stick = require('./stick');
const sound = require('./sound');
const { run, fetchRetry, ensureDir, logger } = require('../util');
const { dateLine, profileBrief } = require('../ai/writer');

const W = 720, H = 1280; // área de trabalho (renderizada com escala 1,5 → 1080x1920)

// ---------- 1) tempos de cada palavra ----------
async function wordTimes(audioFile) {
  const key = config.load().settings.groqKey;
  if (!key) return null;
  const mp3 = audioFile.replace(/\.\w+$/, '_asr.mp3');
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', audioFile, '-ac', '1', '-ar', '16000', '-b:a', '48k', mp3]);
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(mp3)], { type: 'audio/mpeg' }), 'narracao.mp3');
  fd.append('model', 'whisper-large-v3-turbo');
  fd.append('language', 'pt');
  fd.append('response_format', 'verbose_json');
  fd.append('timestamp_granularities[]', 'word');
  const res = await fetchRetry('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd }, { tries: 2, timeoutMs: 120000 });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !Array.isArray(d.words)) throw new Error('Groq (tempos das palavras) ' + res.status + ': ' + JSON.stringify(d).slice(0, 200));
  return d.words.map((w) => ({ w: String(w.word).trim(), s: Number(w.start), e: Number(w.end) })).filter((w) => w.w);
}

const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');

/**
 * Usa as palavras do ROTEIRO (texto certo, com pontuação) com os tempos da transcrição.
 * Alinha por proporção acumulada (robusto mesmo se a transcrição errar algumas palavras).
 */
function alignScript(scenes, asr, total) {
  const scriptWords = [];
  scenes.forEach((sc, i) => String(sc.text).split(/\s+/).filter(Boolean).forEach((w) => scriptWords.push({ w, scene: i })));
  const n = scriptWords.length;
  if (!asr || !asr.length) {
    // sem tempos: distribui pelo tamanho das palavras
    const weight = (w) => w.length + 2 + (/[.!?…]$/.test(w) ? 6 : /[,;:]$/.test(w) ? 3 : 0);
    const tw = scriptWords.reduce((a, x) => a + weight(x.w), 0) || 1;
    let t = 0.15;
    const usable = Math.max(1, total - 0.5);
    return scriptWords.map((x) => { const d = (weight(x.w) / tw) * usable; const r = { ...x, s: t, e: t + d }; t += d; return r; });
  }
  // casa palavra a palavra quando o texto bate; senão usa a posição proporcional
  const out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const target = norm(scriptWords[i].w);
    let k = -1;
    for (let look = j; look < Math.min(asr.length, j + 6); look++) if (norm(asr[look].w) === target) { k = look; break; }
    if (k < 0) k = Math.min(asr.length - 1, Math.round((i / n) * asr.length));
    j = Math.max(j, k + 1);
    out.push({ ...scriptWords[i], s: asr[k].s, e: asr[k].e });
  }
  for (let i = 1; i < out.length; i++) if (out[i].s < out[i - 1].s) out[i].s = out[i - 1].s; // nunca volta no tempo
  return out;
}

/** Início/fim de cada cena (encostadas: nunca sobra tempo vazio = nada de tela preta) */
function sceneTimes(words, nScenes, total) {
  const times = [];
  for (let i = 0; i < nScenes; i++) {
    const ws = words.filter((w) => w.scene === i);
    times.push({ start: ws.length ? ws[0].s : null, end: ws.length ? ws[ws.length - 1].e : null });
  }
  for (let i = 0; i < nScenes; i++) {
    if (times[i].start == null) times[i].start = i ? times[i - 1].end : 0;
    if (times[i].end == null) times[i].end = times[i].start + 1;
  }
  times[0].start = 0;
  for (let i = 0; i < nScenes - 1; i++) times[i].end = times[i + 1].start; // emenda
  times[nScenes - 1].end = total;
  return times.map((t) => ({ start: +t.start.toFixed(2), end: +Math.max(t.end, t.start + 0.8).toFixed(2) }));
}

/** Grupos de legenda (até 4 palavras, quebra no fim de frase) */
function captionGroups(words, per = 4) {
  const groups = [];
  let cur = [];
  for (const w of words) {
    cur.push(w);
    if (cur.length >= per || /[.!?…:]$/.test(w.w)) { groups.push(cur); cur = []; }
  }
  if (cur.length) groups.push(cur);
  return groups.map((g) => ({ s: g[0].s, e: g[g.length - 1].e, words: g.map((x) => ({ w: x.w, s: x.s, e: x.e })) }));
}


// ---------- MOTOR 3D (opcional, para PCs com placa de vídeo) ----------
// Liga em Ajustes/aba Vídeo (settings.motor3d). A Claude pode usar Three.js (WebGL) e GSAP; o Edge desenha com a GPU.
const NM = path.join(__dirname, '..', '..', 'node_modules');
function libsHead() {
  const three = pathToFileURL(path.join(NM, 'three')).href;
  return `<script type="importmap">{"imports":{"three":"${three}/build/three.module.js","three/addons/":"${three}/examples/jsm/"}}</script>` +
    `<script src="${pathToFileURL(path.join(NM, 'gsap', 'dist', 'gsap.min.js')).href}"></script>`;
}
// cena 3D de verdade: DEFINE window.renderFrame ou importa o Three.js (a camada do KatCod só CHAMA renderFrame; isso não conta)
const usesWebGL = (html) => /window\.renderFrame\s*=(?!=)|function\s+renderFrame|from\s*["']three["'/]|getContext\(\s*["']webgl/i.test(html);
const RULES_3D = `
MOTOR 3D LIGADO — O VÍDEO É FEITO EM 3D (Three.js/WebGL, desenhado pela placa de vídeo). Isto VENCE qualquer instrução do prompt do dono ou da referência sobre técnica 2D/imagens de IA (do prompt e da referência valem: história, clima, cores, figurino, jeito dos personagens, ritmo, textos).
- TODAS as cenas acontecem num mundo 3D: UM renderer WebGL em tela cheia atrás das <section> (z-index baixo), com cenários 3D modelados (casa, rua, cozinha, igreja… com móveis e objetos), personagens 3D ESTILIZADOS (estilo animação de estúdio: cabeça grande e expressiva, olhos com brilho, sobrancelhas que atuam, roupas com cores fixas por personagem, proporções de desenho animado bem acabadas) e câmera cinematográfica (travelling, dolly, órbita lenta, cortes de plano).
- Personagens ATUAM: andam com ciclo de passo, gesticulam, viram a cabeça, piscam, a boca mexe quando falam, reagem; cada personagem é uma função construtora reutilizada em todas as cenas (mesmo visual sempre). Nada de bonecos de cubos crus.
- Textos, balões e títulos em HTML por cima, animados com GSAP.
- Three.js: <script type="module"> com  import * as THREE from 'three';  e addons de 'three/addons/...' (o import map já existe; NUNCA use CDN/http). Canvas 720x1280 dentro de #stage (ou da cena), WebGLRenderer({antialias:true, preserveDrawingBuffer:true}), setPixelRatio(1).
- OBRIGATÓRIO no 3D: exponha window.renderFrame = function(t){...} (t = segundos do vídeo INTEIRO) que posiciona TUDO para o tempo t e chama renderer.render (ou composer.render). Determinístico: nada de requestAnimationFrame, Date, performance.now nem Math.random sem semente. Cada cena 3D usa o seu intervalo [início, fim] da lista de cenas.
- GSAP (já carregado como window.gsap): crie window.__tl = gsap.timeline({paused:true}) com posições em SEGUNDOS ABSOLUTOS do vídeo; o KatCod faz __tl.seek(t) a cada quadro. Ótimo para coreografia fina de textos/SVG (stagger, easing elástico).
- Acabamento de render profissional: renderer.toneMapping = ACESFilmicToneMapping, outputColorSpace sRGB, sombras PCFSoft, ambiente com RoomEnvironment + PMREMGenerator, luz principal + preenchimento + contraluz, materiais MeshStandard/MeshPhysical (roughness/metalness coerentes), névoa para profundidade, câmera com movimento suave (easing), profundidade de campo/bloom leve com EffectComposer SÓ se combinar com a referência.
- Personagens 3D: montados com formas arredondadas (CapsuleGeometry, SphereGeometry, RoundedBoxGeometry, LatheGeometry), proporções de animação (cabeça grande, olhos expressivos), articulações animadas (andar, gesticular, piscar). Nada de cubos crus nem cena vazia.
- Desempenho: até ~300 mil triângulos (a placa aguenta), no máximo 3 passes de pós-processamento (bloom, SMAA, vinheta/cor), sombras suaves, texturas geradas em CanvasTexture.
- O snap.js desenha os quadros pela placa de vídeo: use-o para conferir o 3D.
`;

// ---------- MODO PERSONAGENS (ilustrações completas no estilo da referência) ----------
const CAST_RULES = `
VÍDEO ILUSTRADO NO ESTILO DA REFERÊNCIA (as ilustrações já trazem cenário + personagens, desenhados no traço da referência, com elenco fixo):
- TODA cena usa a SUA ilustração em tela cheia (object-fit:cover). NUNCA desenhe personagens, rostos ou corpos em código: eles já estão na imagem.
- Movimento como na referência (animação limitada, de série animada): câmera lenta e suave (push-in de no máximo 6%, ou pan curto) apontada para quem fala/age; quando a ilustração tiver VARIAÇÃO (src2), corte para ela no momento da virada da fala (corte seco de 0,08 s, como troca de expressão), na mesma posição/escala da câmera.
- Textos só como na referência: balão de fala curto (branco, contorno preto grosso, rabicho apontando para quem fala), título curto em caixa arredondada, e efeitos sonoros desenhados quando fizer sentido. Nada de diagramas, setas técnicas ou caixas de documentário.
- Transições curtas e limpas entre cenas (corte ou fade de 0,2 s); a mesma ilustração pode voltar com outro enquadramento.
`;
// catálogo das skills instaladas (nome + para que serve), lido de ~/.claude/skills
function skillCatalog() {
  const base = path.join(require('os').homedir(), '.claude', 'skills');
  let names = []; try { names = fs.readdirSync(base); } catch (_) {}
  return names.map((n) => { let d = ''; try { d = (fs.readFileSync(path.join(base, n, 'SKILL.md'), 'utf8').match(/description:\s*(.+)/) || [])[1] || ''; } catch (_) {} return d ? `- ${n}: ${d.slice(0, 160)}` : ''; }).filter(Boolean).join('\n');
}
const AGENT_STEPS = (catalog, motor3d) => `
SKILLS INSTALADAS NESTE COMPUTADOR:
${catalog}

COMO TRABALHAR (obrigatório, nesta ordem):
1) Olhe a referência e o roteiro e ESCOLHA as skills que este vídeo precisa (uma ou mais; sempre inclua hyperframes e gsap-timeline; frontend-design para tipografia/composição${motor3d ? '; o vídeo é 3D, então carregue OBRIGATORIAMENTE threejs-fundamentals, threejs-geometry, threejs-materials, threejs-lighting e threejs-animation, e threejs-postprocessing para o acabamento' : ' — o motor 3D está DESLIGADO, então nada de threejs'}). Carregue cada uma com a ferramenta Skill. Aplique o que elas ensinam (coreografia, timing, easing, composição, hierarquia, acabamento). NÃO rode o CLI do HyperFrames, npx nem npm: o formato de entrega é o do KatCod (as regras de tempo do KatCod valem sobre as da skill: CSS @keyframes com --s, GSAP em window.__tl com tempos absolutos, 3D em window.renderFrame(t)).
2) Abra com Read as imagens de referência desta pasta (imagem1.jpg, imagem2.jpg…) e, se houver, algumas ilustrações das cenas.
3) Escreva o vídeo completo no arquivo video.html desta pasta (ferramenta Write).
4) REVISE O QUE FEZ: rode  node snap.js T1 T2 T3 …  com 6 a 8 tempos (meio de cenas diferentes, uma troca de variação, o início e perto do fim) e abra os quadros com Read. Procure e corrija com Edit: personagem cortado ou coberto por texto/legenda, texto ilegível ou saindo da tela, cena vazia ou sem movimento, proporção ou escala estranha, elementos desalinhados, erros na página. Revise de novo depois de corrigir (no máximo 3 rodadas).
5) Quando estiver no nível da referência, responda só: PRONTO | skills: nomes das skills que você carregou.
`;

// ---------- KIT de animação do KatCod ----------
// Movimentos prontos que o KatCod injeta no vídeo. A Claude só usa as classes (em vez de escrever @keyframes
// a cada vídeo): o HTML gerado fica bem menor e a etapa mais cara gasta muito menos da assinatura.
const KIT_CSS = `
.scene .k{animation-duration:var(--d,.6s);animation-delay:calc(var(--s) + var(--t,0s));animation-fill-mode:both;animation-timing-function:var(--e,cubic-bezier(.2,.8,.2,1));animation-iteration-count:var(--n,1)}
.scene .k-cam{animation-name:kCam;animation-duration:var(--dur,5s);animation-timing-function:linear;transform-origin:var(--o,50% 45%)}
.scene .k-pan{animation-name:kPan;animation-duration:var(--dur,5s);animation-timing-function:linear}
.scene .k-drop{animation-name:kDrop}.scene .k-rise{animation-name:kRise}.scene .k-left{animation-name:kLeft}.scene .k-right{animation-name:kRight}
.scene .k-pop{animation-name:kPop}.scene .k-stamp{animation-name:kStamp;--d:.45s}.scene .k-fade{animation-name:kFade}.scene .k-blur{animation-name:kBlur}
.scene .k-type{animation-name:kType;animation-timing-function:steps(var(--c,20));overflow:hidden;white-space:nowrap}
.scene .k-draw{stroke-dasharray:var(--len,1000);animation-name:kDraw;--d:1.2s}
.scene .k-growx{animation-name:kGrowX;transform-origin:left center}.scene .k-growy{animation-name:kGrowY;transform-origin:center bottom}
.scene .k-wipe{animation-name:kWipe}.scene .k-iris{animation-name:kIris}
.scene .k-pulse{animation-name:kPulse;--d:1.2s;--n:infinite;--e:ease-in-out}.scene .k-float{animation-name:kFloat;--d:3s;--n:infinite;--e:ease-in-out}
.scene .k-shake{animation-name:kShake;--d:.4s}.scene .k-spin{animation-name:kSpin;--d:6s;--n:infinite;--e:linear}.scene .k-blink{animation-name:kBlink;--d:1s;--n:infinite;--e:steps(2)}
.scene .k-flash{animation-name:kFlash;--d:.5s}
@keyframes kCam{from{transform:scale(1)}to{transform:scale(var(--z,1.08))}}
@keyframes kPan{from{transform:translateX(var(--px,-3%)) scale(1.1)}to{transform:translateX(calc(var(--px,-3%) * -1)) scale(1.1)}}
@keyframes kDrop{from{opacity:0;transform:translateY(-70px) rotate(var(--r,-5deg))}to{opacity:1;transform:rotate(var(--rf,0deg))}}
@keyframes kRise{from{opacity:0;transform:translateY(60px)}to{opacity:1;transform:none}}
@keyframes kLeft{from{opacity:0;transform:translateX(-120px)}to{opacity:1;transform:none}}
@keyframes kRight{from{opacity:0;transform:translateX(120px)}to{opacity:1;transform:none}}
@keyframes kPop{0%{opacity:0;transform:scale(.6)}70%{opacity:1;transform:scale(1.06)}100%{opacity:1;transform:scale(1)}}
@keyframes kStamp{0%{opacity:0;transform:scale(1.5) rotate(var(--r,-8deg))}60%{opacity:1;transform:scale(.96) rotate(var(--r,-8deg))}100%{opacity:1;transform:scale(1) rotate(var(--r,-8deg))}}
@keyframes kFade{from{opacity:0}to{opacity:1}}
@keyframes kBlur{from{opacity:0;filter:blur(14px);transform:scale(1.08)}to{opacity:1;filter:none;transform:none}}
@keyframes kType{from{width:0}to{width:var(--w,100%)}}
@keyframes kDraw{from{stroke-dashoffset:var(--len,1000)}to{stroke-dashoffset:0}}
@keyframes kGrowX{from{transform:scaleX(0)}to{transform:scaleX(1)}}
@keyframes kGrowY{from{transform:scaleY(0)}to{transform:scaleY(1)}}
@keyframes kWipe{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes kIris{from{clip-path:circle(0% at var(--cx,50%) var(--cy,50%))}to{clip-path:circle(150% at var(--cx,50%) var(--cy,50%))}}
@keyframes kPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
@keyframes kFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-14px)}}
@keyframes kShake{0%,100%{transform:none}20%{transform:translate(-8px,4px)}40%{transform:translate(7px,-5px)}60%{transform:translate(-5px,-3px)}80%{transform:translate(4px,5px)}}
@keyframes kSpin{to{transform:rotate(360deg)}}
@keyframes kBlink{50%{opacity:0}}
@keyframes kFlash{0%{opacity:0}20%{opacity:1}100%{opacity:0}}
`;
const KIT_DOC = `
KIT DE ANIMAÇÃO PRONTO (já está no vídeo — USE-O em vez de escrever @keyframes iguais; escreva @keyframes próprios SÓ para movimentos especiais do estilo):
- Em qualquer elemento: class="k k-NOME" e, no style, --t (atraso dentro da cena, ex.: --t:.4s), --d (duração, padrão .6s), opcionais --e (easing) e --n (repetições).
- Entradas: k-drop (cai girando; --r ângulo inicial, --rf final), k-rise, k-left, k-right, k-pop, k-stamp (carimbo; --r), k-fade, k-blur, k-wipe (revela da esquerda), k-iris (máscara circular; --cx --cy).
- Contínuos: k-cam (zoom lento de câmera durante a cena toda; --z escala final, --o origem) e k-pan (panorâmica; --px), k-pulse, k-float, k-spin, k-blink.
- Desenho/dados: k-type (datilografado; --c nº de letras, --w largura final), k-draw (traço SVG se desenhando; --len comprimento), k-growx / k-growy (barras e linhas do tempo crescendo).
- Impacto: k-shake, k-flash.
- Um elemento só tem UMA animação do kit: para combinar (ex.: câmera + entrada), aninhe divs. Ex.: <div class="k k-cam"><img class="k k-blur" style="--t:.1s"></div>.
- CSS enxuto: classes reutilizáveis para estilos que se repetem, sem comentários, sem repetir regras iguais em cada cena.
`;

// ---------- 2) a Claude cria as cenas ----------
// Vídeo MISTO: animação feita em código + imagens IA. Nunca pode virar "slide de fotos".
const MIX_RULES = `
VÍDEO MISTO (ANIMAÇÃO + IMAGENS IA) — NÃO É SLIDESHOW:
- Intercale: no máximo 60% das cenas com imagem IA; as outras são ANIMAÇÃO pura em código (diagramas, esquemas, contagens, comparações, linhas do tempo) no mesmo clima/paleta das imagens.
- Toda cena com imagem IA é ANIMADA EM CAMADAS: movimento de câmera (push-in, pan, parallax de 2 planos usando a mesma imagem em escalas diferentes ou recortes com clip-path),
  MAIS pelo menos 2 elementos animados em código interagindo com a imagem (partículas, faíscas, fumaça/névoa em CSS, raios de luz, setas que se desenham apontando um detalhe,
  círculo de lupa ampliando um ponto, rótulos que surgem presos a partes da imagem, números que contam, brilho que percorre um objeto).
- Transições com movimento entre cenas (zoom para dentro de um detalhe que vira a próxima cena, wipe com forma, máscara circular), nunca troca seca de foto atrás de foto.
- A mesma imagem pode voltar em outra cena com outro enquadramento (zoom num detalhe), mas sempre com animação diferente.
`;

// Vídeo SÓ COM IMAGENS IA: cada cena é uma imagem IA em tela cheia, animada, com textos por cima (sem estilo de animação desenhado).
const IA_RULES = `
VÍDEO SÓ COM IMAGENS IA (o dono escolheu "Só IA"):
- TODA cena usa uma imagem IA como fundo em tela cheia (object-fit:cover), com movimento de câmera contínuo (k-cam, k-pan ou parallax com 2 cópias da mesma imagem em escalas diferentes).
- Sobre a imagem: textos-chave grandes animados (títulos curtos, números, datas, nomes de lugares), setas/círculos que apontam detalhes, rótulos e leves efeitos de luz/partículas. Nada de diagramas desenhados ocupando a tela: a imagem é a protagonista.
- Transições com movimento entre cenas (zoom num detalhe, máscara circular, wipe). Se houver mais cenas que imagens, reaproveite uma imagem com outro enquadramento e outra animação.
`;
const MOTION_RULES = `
COMO FAZER AS CENAS (obrigatório):
- Palco de ${W}x${H} px (vídeo vertical). Cada cena é <section class="scene" data-start="S" data-end="E"> (use EXATAMENTE os tempos dados), position:absolute; inset:0.
- O KatCod mostra/esconde cada cena no tempo certo e coloca a LEGENDA por cima: deixe os ÚLTIMOS 260 px de baixo livres de texto importante.
- ANIMAÇÃO SÓ COM CSS @keyframes (nada de JavaScript, nada de transition). Toda animação de um elemento da cena deve usar
  animation-delay: calc(var(--s) + Xs)  (o --s é o início da cena, o KatCod define) e animation-fill-mode: both.
- Cada cena precisa de MOVIMENTO o tempo todo: um "zoom de câmera" lento no conteúdo (ex.: scale 1→1.07 durante a cena inteira) + entradas
  animadas dos elementos (cair/deslizar com leve rotação, aparecer polaroid, carimbo batendo com escala 1.4→1, texto datilografado com steps(),
  círculo de marcador se desenhando com stroke-dashoffset, linha do tempo crescendo, rota pontilhada no mapa, ficha sendo preenchida).
- Elementos desenhados com CSS/SVG ADEQUADOS AO NICHO do perfil (ex.: crimes: polaroid com fita, ficha, pasta, calendário com data circulada,
  recorte de jornal, carimbo, mapa com rota; culinária: ingredientes, utensílios, cartão de receita; finanças: gráficos e números animados;
  história: mapas, documentos, linha do tempo; ciência/infantil: átomos, planetas, setas, diagramas, laboratório, objetos do dia a dia, cores vivas). Fundo com clima e profundidade. Use fotos reais nos lugares certos.
- LETRAS LIMPAS: textos em cor sólida, sem textura, sem ruído e sem efeito gasto (textura só no fundo).
- Fotos: use as fornecidas (src exato), cada uma em no máximo 1 ou 2 cenas, nunca ampliada além do tamanho natural (use molduras).
- NÃO escreva créditos nem nomes de sites em cima das fotos (os créditos vão na legenda do post).
- Tipografia grande (títulos 54–90 px, apoio ≥ 26 px), poucas palavras na tela além da legenda.
- SISTEMA TIPOGRÁFICO (obrigatório): TÍTULOS em fonte condensada forte (Anton, Bebas Neue ou Oswald). TEXTO DE APOIO em fonte EDITORIAL: 'Libre Franklin' (padrão, estilo jornal digital) ou 'Source Serif 4'/'Newsreader' (quando o clima pedir serifa). Misture peso NORMAL com NEGRITO (<b> em 2–5 palavras-chave por bloco) — nunca o bloco todo em negrito nem todo em normal. PROIBIDO em texto corrido: Courier Prime, Special Elite, Poppins, Montserrat e Inter (máquina de escrever só em etiquetas curtas de até 4 palavras, no máximo 1 por slide). Texto de apoio com ≥ 26 px, entrelinha 1,3–1,4, cor sólida bem contrastada.
- EXCEÇÃO PÚBLICO INFANTIL (só quando o perfil for para crianças): títulos em 'Fredoka' (700) e texto de apoio em 'Nunito' (400 com <b> em 800), fontes arredondadas e amigáveis; o resto do sistema tipográfico continua valendo.
- Fotos: NUNCA escreva 'Foto:' nem nome de site em cima das fotos.

- Nenhuma cena vazia ou só com fundo: sempre um elemento principal visível. O ELEMENTO PRINCIPAL de cada cena precisa estar na tela
  já no começo da cena (animation-delay no máximo calc(var(--s) + 0.15s) e entrada de no máximo 0.4s); só os detalhes secundários entram depois.
  Nunca deixe a cena começar com a tela vazia esperando um elemento aparecer.
- Siga o clima/paleta das REFERÊNCIAS (imagens) e o prompt do perfil. Fontes disponíveis: FONTES_AQUI.
- Sem imagens externas (http), sem emojis.
` + KIT_DOC;

async function scenesHtml({ profile, script, times, photos, refImages = [], direction = '', compose = null, workDir = '' }) {
  const onlyAI = profile.videoMode === 'ia' && photos.some((im) => im.ai);
  const bible = require('./refs').bibleText(profile);
  // estilo pronto só quando NÃO há referência (a referência manda); o bonequinho é técnica e vale sempre
  const cast = animstyles.isCast(profile.animStyle) && photos.some((im) => im.ai);
  const stylePrompt = onlyAI || cast || (refImages.length && !animstyles.bgOnly(profile.animStyle)) ? '' : animstyles.promptFor(profile.animStyle);
  const motor3d = !!config.load().settings.motor3d;
  const imgList = photos.map((im, i) => `${i + 1}. src="${pathToFileURL(im.file).href}" (${im.width}x${im.height}, arquivo/título: "${im.title || im.query}"${im.news ? `, foto de notícia` : ''}${im.file2 ? `, VARIAÇÃO (mesma imagem, só muda expressão/pose: ${im.variant || ''}) src2="${pathToFileURL(im.file2).href}"` : ''}${im.ai ? ', IMAGEM GERADA POR IA no tamanho exato do palco: use como imagem PRINCIPAL em tela cheia (object-fit:cover) na cena indicada, com movimento lento de câmera (push-in/pan/parallax); os textos vão em caixas por cima, sem cobrir o centro da ação' : ''})`).join('\n');
  const blocks = [];
  for (const r of refImages.slice(0, motor3d ? 4 : 3)) {
    let file = r;
    try {
      const small = path.join(require('os').tmpdir(), `nara-ref-${require('crypto').createHash('md5').update(r).digest('hex').slice(0, 10)}.jpg`);
      if (!fs.existsSync(small)) await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', r, '-vf', 'scale=900:900:force_original_aspect_ratio=decrease', '-q:v', '4', small]);
      file = small;
    } catch (_) {}
    blocks.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: fs.readFileSync(file).toString('base64') } });
  }
  blocks.push({
    type: 'text',
    text:
      `${profileBrief(profile)}\n${dateLine()}\n\n` +
      (refImages.length ? 'As imagens acima são as REFERÊNCIAS do dono. A REFERÊNCIA MANDA: o vídeo tem de parecer feito pelo mesmo estúdio — mesma técnica (2D/3D/recorte/stop-motion…), mesmo jeito de personagens e cenários, mesma câmera, ritmo, tipografia, paleta e NÍVEL DE ACABAMENTO. Nada amador: se não der para fazer igual, chegue o mais perto possível com capricho.\n' : '') +
      (refImages.some((r) => r.includes('refs-quadros')) ? 'Folhas com QUADROS EM SEQUÊNCIA são de um VÍDEO de referência (ordem: esquerda→direita, cima→baixo): copie o tipo de animação, o jeito dos personagens e a composição.\n' : '') +
      (bible ? `ANÁLISE DAS REFERÊNCIAS (siga à risca):\n${bible}\n` : '') +
      (profile.videoPrompt ? `PROMPT DO DONO PARA O VÍDEO (PRIORIDADE MÁXIMA: se conflitar com qualquer regra geral abaixo, o prompt do dono VENCE, exceto área segura, legibilidade e não escrever créditos nas fotos): ${profile.videoPrompt}\n` : '') +
      (stylePrompt ? stylePrompt + '\n' : '') +
      (direction && !stylePrompt ? `DIREÇÃO DE ARTE (se o exemplo for de outro universo, traduza a ideia para o nicho deste perfil): ${direction}\n` : '') +
      `\nTÍTULO: ${script.title}\nCENAS (narração e tempo em segundos):\n` +
      script.scenes.map((s, i) => `Cena ${i + 1} [${times[i].start}s → ${times[i].end}s]: "${s.text}"${s.visual ? ` (ideia: ${s.visual})` : ''}`).join('\n') +
      `\n\nFOTOS DISPONÍVEIS:\n${imgList || '(nenhuma — use só elementos desenhados)'}\n` +
      (cast ? CAST_RULES : onlyAI ? IA_RULES : animstyles.bgOnly(profile.animStyle) ? '' : photos.some((im) => im.ai) ? MIX_RULES : '') +
      MOTION_RULES.replace('FONTES_AQUI', design.fontNames()) + (motor3d ? RULES_3D : '') +
      '\nEntregue UM documento HTML completo: <style> no <head> e, no <body>, <div id="stage"> (720x1280, position:relative, overflow:hidden, fundo escuro) com todas as <section class="scene">. ' +
      'Responda SOMENTE com o HTML, começando em <!doctype html>.',
  });
  const st = config.load().settings;
  const SYS = 'Você é diretor de animação e motion designer sênior (2D, 3D em Three.js, GSAP), com acabamento de estúdio. Recria fielmente o estilo das referências de cada perfil com qualidade de produção profissional.';
  if (compose && workDir && !st.anthropicKey && st.sceneAgent !== false && llm.claudeLocalPath()) {
    const wd = ensureDir(path.join(workDir, 'cenas'));
    fs.writeFileSync(path.join(wd, 'compose.json'), JSON.stringify({ head: compose.head, tail: compose.tail, edge: design.EDGE, puppeteer: require.resolve('puppeteer-core') }));
    fs.writeFileSync(path.join(wd, 'snap.js'), require('./snapjs'));
    const last = blocks[blocks.length - 1];
    last.text = last.text.replace(/\nEntregue UM documento HTML completo:[\s\S]*$/, '') +
      '\nO arquivo video.html: <style> no <head> e, no <body>, <div id="stage"> (720x1280, position:relative, overflow:hidden) com todas as <section class="scene">. O KatCod injeta sozinho as fontes, o kit, o GSAP/Three.js, a legenda e o controle de tempo (o snap.js já faz isso para você ver o resultado final).' +
      AGENT_STEPS(skillCatalog(), motor3d);
    const t0 = Date.now();
    const r = await llm.claudeLocalAsk(SYS, blocks, { model: st.claudeModel, effort: motor3d ? st.claudeScene3dEffort || 'medium' : st.claudeSceneEffort || 'medium',
      agent: { dir: wd, tools: ['Skill', 'Read', 'Write', 'Edit', 'Bash'], allow: ['Skill', 'Read', 'Write', 'Edit', 'Bash(node snap.js:*)', 'Bash(node snap.js *)'], turns: motor3d ? 80 : 45 } });
    fs.writeFileSync(path.join(workDir, 'skills-usadas.json'), JSON.stringify({ skills: r.skills, tools: r.tools, turns: r.turns }, null, 2));
    const out = path.join(wd, 'video.html');
    if (!fs.existsSync(out)) throw new Error('O animador não salvou o video.html (' + String(r.text || '').slice(0, 120) + ')');
    const shots = fs.readdirSync(wd).filter((x) => /^quadro_/.test(x)).length;
    logger.info(`Cenas pelo animador: ${r.turns} passos, ${shots} quadros revisados, ${Math.round((Date.now() - t0) / 1000)} s · SKILLS USADAS: ${r.skills.length ? r.skills.join(', ') : 'NENHUMA'} · ferramentas: ${Object.entries(r.tools).map(([k, v]) => k + ' ' + v).join(', ')}`);
    if (!r.skills.length) logger.warn('O animador não abriu nenhuma skill neste vídeo');
    return fs.readFileSync(out, 'utf8');
  }
  const html = await llm.claudeAsk(
    SYS,
    blocks, { maxTokens: 32000, effort: motor3d ? st.claudeScene3dEffort || 'medium' : st.claudeSceneEffort || 'low', skills: motor3d });
  const m = html.match(/<!doctype html>[\s\S]*<\/html>/i) || html.match(/<html[\s\S]*<\/html>/i);
  if (!m) throw new Error('A Claude não devolveu o HTML das cenas');
  return m[0];
}

// ---------- 3) camada do KatCod: controle do tempo, legenda e chamada final ----------
function overlay({ groups, sub, endT, endDur, logo, endText, cover = null, coverEnd = 0 }) {
  const capFont = fonts.resolve(sub.font || 'Anton', 'Anton Regular');
  const fam = (fonts.list().find((f) => f.name === capFont) || {}).family || 'Anton';
  const hl = sub.highlight || '#E53935';
  const logoTag = logo ? `<img id="nara-logo" src="${pathToFileURL(logo).href}">` : '';
  const coverTag = cover ? `<div id="nara-cover"><img src="${pathToFileURL(cover).href}"></div>` : '';
  return `
<style>
#stage .scene{display:none}
#nara-cap{position:absolute;left:40px;right:40px;bottom:120px;z-index:900;text-align:center;pointer-events:none}
#nara-cap .box{display:inline-block;background:rgba(10,10,10,.82);padding:10px 18px 8px;border-bottom:3px solid ${hl};box-shadow:0 8px 24px rgba(0,0,0,.5)}
#nara-cap span{display:inline-block;margin:0 .14em;font-family:"${fam}";font-size:46px;line-height:1.1;letter-spacing:.02em;text-transform:uppercase;color:#f2efe8;transition:none}
#nara-cap span.on{color:${hl}}
#nara-cap span.past{color:#f2efe8}
#nara-cap span.future{color:rgba(242,239,232,.62)}
#nara-cover{position:absolute;inset:0;z-index:980;overflow:hidden;background:#000}
#nara-cover img{width:100%;height:100%;object-fit:cover;transform-origin:50% 45%}
#nara-end{position:absolute;inset:0;z-index:950;display:none;align-items:center;justify-content:center;flex-direction:column;gap:28px;background:radial-gradient(circle at 50% 40%,rgba(30,30,30,.92),rgba(0,0,0,.97))}
#nara-end img{max-width:330px;max-height:330px;object-fit:contain}
#nara-end div{font-family:"${fam}";font-size:58px;color:#fff;text-transform:uppercase;text-align:center;padding:0 40px}
</style>
<div id="nara-cap"><div class="box"></div></div>
${coverTag}<div id="nara-end">${logoTag}<div>${String(endText || '').replace(/</g, '&lt;')}</div></div>
<script>
(function(){
  var groups=${JSON.stringify(groups)}, endT=${endT}, endDur=${endDur}, coverEnd=${coverEnd};
  var cov=document.getElementById('nara-cover'), covImg=cov?cov.querySelector('img'):null;
  var scenes=[].slice.call(document.querySelectorAll('#stage .scene'));
  scenes.forEach(function(sc){ var s0=parseFloat(sc.dataset.start)||0, e0=parseFloat(sc.dataset.end)||s0+5; sc.style.setProperty('--s', s0+'s'); sc.style.setProperty('--dur', Math.max(1,e0-s0+0.25)+'s'); });
  var box=document.querySelector('#nara-cap .box'), cap=document.getElementById('nara-cap'), end=document.getElementById('nara-end');
  var lastG=-1;
  window.__naraSeek=function(t){
    // cenas: mostra a da vez (com 0,25 s de transição cruzada)
    scenes.forEach(function(sc,i){
      var s=parseFloat(sc.dataset.start)||0, e=parseFloat(sc.dataset.end)||0;
      var on=t>=s-0.001 && t<e+0.25 && t<endT+0.3;
      sc.style.display=on?'block':'none';
      sc.style.opacity = on ? (t>e ? Math.max(0,1-(t-e)/0.25) : 1) : 0;
      sc.style.zIndex = 10+i;
    });
    // animações CSS paradas exatamente no tempo t
    document.getAnimations().forEach(function(a){ try{ a.pause(); a.currentTime=t*1000; }catch(e){} });
    // legenda
    var g=-1; for(var i=0;i<groups.length;i++){ if(t>=groups[i].s-0.05 && t<=groups[i].e+0.35){ g=i; } }
    if(t>=endT || t<coverEnd) g=-1;
    // capa (1º quadro): leve zoom e some no fim
    if(cov){ var on=t<coverEnd; cov.style.display=on?'block':'none'; if(on){ cov.style.opacity=Math.min(1,(coverEnd-t)/0.25); covImg.style.transform='scale('+(1+0.05*t/coverEnd)+')'; } }
    if(g!==lastG){ lastG=g; box.innerHTML = g<0 ? '' : groups[g].words.map(function(w){return '<span>'+w.w.replace(/</g,'&lt;')+'</span>';}).join(' '); }
    cap.style.display = g<0 ? 'none' : 'block';
    if(g>=0){ var sp=box.children; groups[g].words.forEach(function(w,k){ sp[k].className = t>=w.s-0.03 && t<w.e+0.08 ? 'on' : (t>=w.e ? 'past':'future'); }); }
    // chamada final
    end.style.display = endDur>0 && t>=endT ? 'flex' : 'none';
    end.style.opacity = endDur>0 && t>=endT ? Math.min(1,(t-endT)/0.4) : 0;
    if(window.__tl && window.__tl.seek){ try{ window.__tl.seek(t,false); }catch(e){} }
    if(typeof window.renderFrame==='function'){ try{ var r3=window.renderFrame(t); if(r3&&r3.then) return r3.then(function(){return null;}); }catch(e){} }
    return null;
  };
})();
</script>`;
}

// ---------- 4) renderização quadro a quadro ----------
// Desenha em 720x1280 e entrega em 720p (o dono preferiu vídeo mais leve; escala 1.5 = 1080x1920),
// e usa 2 páginas do navegador ao mesmo tempo (cada uma faz metade dos quadros).
// Cada parte usa o SEU PRÓPRIO navegador com uma única aba (duas abas no mesmo navegador = a de trás para de desenhar).
async function openPage(htmlFile) {
  const puppeteer = require('puppeteer-core');
  const webgl = usesWebGL(fs.readFileSync(htmlFile, 'utf8'));
  const gpu = webgl || !!config.load().settings.motor3d; // PC com placa de vídeo: o navegador desenha pela GPU
  const browser = await puppeteer.launch({
    executablePath: design.EDGE,
    headless: true,
    protocolTimeout: 120000,
    args: [...(gpu ? ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] : ['--disable-gpu']), '--no-sandbox', '--allow-file-access-from-files', '--hide-scrollbars', '--force-color-profile=srgb',
      '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'],
  });
  const page = (await browser.pages())[0] || (await browser.newPage());
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(htmlFile).href, { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(() => document.fonts.ready);
  if (webgl) await page.waitForFunction(() => typeof window.renderFrame === 'function' || window.__tl, { timeout: 60000 }).catch(() => logger.warn('Cena 3D sem renderFrame'));
  return { browser, page };
}

// codificação: NVENC (chip de vídeo da placa NVIDIA) quando o motor 3D/GPU está ligado; senão x264 no processador
let nvencOk = null;
// ffmpeg próprio para o NVENC (server/tools/ffmpeg-nvenc): placas antigas (ex.: GTX 1050 Ti, driver 581) não rodam o NVENC do ffmpeg 9
const NVENC_FF = path.join(__dirname, '..', '..', 'tools', 'ffmpeg-nvenc', 'ffmpeg.exe');
const encCmd = () => (nvencOk && fs.existsSync(NVENC_FF) ? NVENC_FF : 'ffmpeg');
function encoderArgs() {
  if (config.load().settings.motor3d) {
    if (nvencOk === null) { try { require('child_process').execFileSync(fs.existsSync(NVENC_FF) ? NVENC_FF : 'ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=24', '-t', '0.5', '-c:v', 'h264_nvenc', '-f', 'null', '-'], { windowsHide: true, timeout: 30000 }); nvencOk = true; logger.info('Codificação de vídeo pela placa (NVENC) ligada'); /* teste real: driver antigo da NVIDIA falha aqui e o KatCod usa o processador */ } catch (_) { nvencOk = false; logger.warn('Codificação pela placa (NVENC) indisponível: atualize o driver da NVIDIA. Usando o processador.'); } }
    if (nvencOk) return ['-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'vbr', '-cq', '21', '-b:v', '3500k', '-maxrate', '4500k', '-bufsize', '9M'];
  }
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22', '-maxrate', '3500k', '-bufsize', '7M'];
}
async function renderPart(htmlFile, from, to, fps, out, outW, outH, report) {
  const encArgs = encoderArgs();
  const ff = spawn(encCmd(), ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
    '-vf', `scale=${outW}:${outH}:flags=lanczos`, ...encArgs, '-pix_fmt', 'yuv420p', '-profile:v', 'high', out], { windowsHide: true });
  let ffErr = '';
  ff.stderr.on('data', (d) => (ffErr += d));
  const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg: ' + ffErr.slice(-300))))));
  let cur = await openPage(htmlFile);
  try {
    for (let f = from; f < to; f++) {
      let jpg = null;
      // seguro: se um quadro travar, reabre o navegador e tenta de novo (até 3 vezes)
      for (let attempt = 0; attempt < 3 && !jpg; attempt++) {
        try {
          await cur.page.evaluate((t) => window.__naraSeek(t), f / fps);
          jpg = await Promise.race([
            cur.page.screenshot({ type: 'jpeg', quality: 92, clip: { x: 0, y: 0, width: W, height: H }, optimizeForSpeed: true }),
            new Promise((_, rej) => setTimeout(() => rej(new Error('quadro travou')), 30000)),
          ]);
        } catch (e) {
          logger.warn(`Quadro ${f}: ${e.message.slice(0, 80)} — reabrindo o navegador`);
          await cur.browser.close().catch(() => {});
          cur = await openPage(htmlFile);
        }
      }
      if (!jpg) throw new Error(`não consegui desenhar o quadro ${f}`);
      if (!ff.stdin.write(jpg)) await new Promise((r) => ff.stdin.once('drain', r));
      report();
    }
    ff.stdin.end();
    await done;
  } finally {
    await cur.browser.close().catch(() => {});
    if (!ff.killed && ff.exitCode == null) { try { ff.stdin.end(); } catch (_) {} }
  }
}

async function renderFrames(htmlFile, total, out, fps = 24, scale = 1.5, workers = 2) {
  const frames = Math.ceil(total * fps);
  const outW = Math.round(W * scale), outH = Math.round(H * scale);
  let doneFrames = 0;
  const t0 = Date.now();
  let lastLog = 0;
  const report = () => {
    doneFrames++;
    if (doneFrames - lastLog >= fps * 10) {
      lastLog = doneFrames;
      logger.info(`Vídeo animado: ${Math.round((doneFrames / frames) * 100)}% (${((Date.now() - t0) / doneFrames).toFixed(0)} ms/quadro)`);
    }
  };
  const n = Math.max(1, Math.min(workers, Math.ceil(frames / (fps * 4))));
  const size = Math.ceil(frames / n);
  const parts = [];
  for (let i = 0; i < n; i++) parts.push({ from: i * size, to: Math.min(frames, (i + 1) * size), file: out.replace(/\.mp4$/, `_p${i}.mp4`) });
  await Promise.all(parts.map((pt) => renderPart(htmlFile, pt.from, pt.to, fps, pt.file, outW, outH, report)));
  if (parts.length === 1) { fs.renameSync(parts[0].file, out); return; }
  const list = out.replace(/\.mp4$/, '_partes.txt');
  fs.writeFileSync(list, parts.map((pt) => `file '${pt.file.replace(/\\/g, '/')}'`).join('\n'));
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out]);
  for (const pt of parts) fs.rmSync(pt.file, { force: true });
  fs.rmSync(list, { force: true });
}

/** Vídeo completo. Devolve o caminho do final.mp4 */
async function makeVideo({ dir, profile, script, audio, logo = null, refImages = [], music = null, onStep = () => {} }) {
  const total = parseFloat(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', audio]));
  onStep('Sincronizando palavras com a voz…');
  let asr = null;
  try { asr = await wordTimes(audio); } catch (e) { logger.warn('Tempos das palavras:', e.message); }
  const words = alignScript(script.scenes, asr, total);
  const times = sceneTimes(words, script.scenes.length, total);
  // trilha e efeitos sonoros por IA (em paralelo com o resto; falha não derruba o vídeo)
  const soundP = (async () => {
    const r = { music, sfx: [] };
    if (!aiimages.falKey()) return r;
    const sd = path.join(dir, 'som');
    try { if (!r.music && profile.musicAI !== false) { r.music = await sound.music(script.music || `background music matching: ${profile.niche || ''}`, total + 4, path.join(sd, 'trilha.wav')); logger.info('Trilha gerada por IA: ' + String(script.music || '').slice(0, 100)); } } catch (e) { logger.warn('Trilha:', e.message); }
    try {
      if (profile.sfx !== false && Array.isArray(script.sfx)) {
        const list = script.sfx.map((x) => ({ at: ((times[(Number(x.scene) || 1) - 1] || {}).start || 0) + (Number(x.at) || 0), prompt: String(x.prompt || '').trim() })).filter((x) => x.prompt && x.at < total);
        r.sfx = await sound.effects(list, sd);
        logger.info(`Efeitos sonoros: ${r.sfx.length} (${r.sfx.map((x) => x.prompt).join(', ').slice(0, 160)})`);
      }
    } catch (e) { logger.warn('Efeitos sonoros:', e.message); }
    return r;
  })();
  let aiPhotos = [];
  const onlyAI = profile.imageSource === 'ai' || profile.videoMode === 'ia' || animstyles.isCast(profile.animStyle) || (!!config.load().settings.motor3d && profile.imageSource !== 'web');
  const motor3dOn = !!config.load().settings.motor3d;
  const castMode = !motor3dOn && animstyles.isCast(profile.animStyle) && aiimages.falKey() && (script.ai_images || []).length;
  if (castMode) {
    const frames = require('./refs').styleFrames(profile);
    aiPhotos = await aiimages.castScenes(script, frames, path.join(dir, 'ia'), { onStep });
  } else if (!motor3dOn && aiimages.enabledFor(profile, 'scene')) {
    let items = script.ai_images || [];
    if (!items.length) { // a IA esqueceu a lista: usa as ideias das cenas
      const step = Math.max(1, Math.round(script.scenes.length / 8));
      items = script.scenes.filter((_, i) => i % step === 0).map((s, i) => ({ scene: i * step + 1, prompt: `${script.title}: ${s.visual || s.text}` }));
    }
    try {
      const hint = profile.videoMode === 'misto' ? animstyles.imageHint(profile.animStyle) : '';
      const bg = hint && animstyles.bgOnly(profile.animStyle); // só cenário: o estilo do perfil (com personagens) não entra
      aiPhotos = await aiimages.forContent(hint ? { ...profile, imagePrompt: bg ? hint : [hint, profile.imagePrompt].filter(Boolean).join(', ') } : profile, items, path.join(dir, 'ia'), { width: W, height: H, max: 14, onStep });
      if (profile.videoMode === 'ia' && !aiPhotos.length) throw new Error('nenhuma imagem gerada');
    } catch (e) {
      if (onlyAI) throw new Error('Imagens por IA: ' + e.message);
      logger.warn('Imagens IA:', e.message);
    }
  }
  let photos = aiPhotos;
  if (!onlyAI || !aiPhotos.length) {
    onStep('Buscando fotos reais…');
    const queries = [script.cover && script.cover.photo_query, ...(script.image_queries || []), ...script.scenes.map((s) => s.search)].filter(Boolean);
    photos = aiPhotos.concat(await design.gatherImages(queries, path.join(dir, 'fotos'), 2, Math.min(16, script.scenes.length + 4)));
  }
  // CAPA (pôster): foto principal do caso + chamada curta → 1º quadro do vídeo e capa do Reels
  let cover = null;
  const coverEnd = 1.6;
  if (script.cover && script.cover.title) {
    onStep(`Criando a capa: "${script.cover.title}"…`);
    try {
      cover = await design.coverPoster({ profile, cover: script.cover, photos, refImages, dir });
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', cover, '-q:v', '2', path.join(dir, 'capa.jpg')]);
    } catch (e) { logger.warn('Capa:', e.message); cover = null; }
  }
  if (cover) times[0].start = +Math.min(coverEnd, Math.max(0, times[0].end - 0.8)).toFixed(2);
  const direction = design.pickDirection(profile.id + ':video', profile);
  onStep(`Criando as cenas animadas (${photos.length} fotos, ${direction.split(':')[0]})…`);
  const endDur = logo && profile.endCard !== false ? 2.6 : 0;
  const sub = { ...(profile.subtitle || {}) };
  const vivid = (hex) => { const h = hex.replace('#', ''); const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx ? ((mx - mn) / mx) * mx : 0; };
  const pal = (profile.palette || []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)).sort((a, b) => vivid(b) - vivid(a))[0];
  if (sub.auto !== false) sub.highlight = pal && vivid(pal) > 0.45 ? pal : '#E53935';
  const layer = overlay({ groups: captionGroups(words, 4), sub, endT: total + 0.1, endDur, logo, endText: profile.endCardText || 'Siga para mais', cover, coverEnd: cover ? coverEnd : 0 });
  const compose = { head: `${libsHead()}<style>${design.fontFaceCss()}\nhtml,body{margin:0;padding:0;background:#000;overflow:hidden}${KIT_CSS}${stick.CSS}</style>`, tail: `<script>${stick.SCRIPT}</script>` + layer };
  let html = await scenesHtml({ profile, script, times, photos, refImages, direction, compose, workDir: dir });
  html = html.replace(/<head>/i, '<head>' + compose.head).replace(/<\/body>/i, compose.tail + '</body>');
  const htmlFile = path.join(dir, 'video.html');
  fs.writeFileSync(htmlFile, html);
  const vTotal = total + 0.1 + endDur;
  onStep(`Renderizando ${Math.ceil(vTotal * 24)} quadros (pode levar alguns minutos)…`);
  const visual = path.join(dir, 'animado.mp4');
  await renderFrames(htmlFile, vTotal, visual, 24, 1, 2); // 720x1280 (pedido do dono: mais leve para o Instagram)
  onStep('Juntando voz, trilha e efeitos sonoros…');
  const snd = await soundP;
  const final = path.join(dir, 'final.mp4');
  const args = ['-y', '-loglevel', 'error', '-i', visual, '-i', audio];
  const end = (vTotal).toFixed(2);
  let filter = `[1:a]apad=pad_dur=${(endDur + 0.5).toFixed(2)},asplit=2[nv][vsc]`;
  const mixIn = ['[nv]'];
  let k = 2;
  if (snd.music) {
    // trilha: abaixa sozinha quando a voz fala (sidechain) e some no fim
    args.push('-stream_loop', '-1', '-i', snd.music);
    filter += `;[${k}:a]volume=0.22,afade=t=in:d=1.2,afade=t=out:st=${Math.max(0, vTotal - 2).toFixed(2)}:d=2[m0];[m0][vsc]sidechaincompress=threshold=0.04:ratio=6:attack=30:release=450[m]`;
    mixIn.push('[m]'); k++;
  } else filter += ';[vsc]anullsink';
  for (const x of snd.sfx) {
    args.push('-i', x.file);
    const ms = Math.max(0, Math.round(x.at * 1000));
    filter += `;[${k}:a]volume=0.32,adelay=${ms}|${ms}[s${k}]`;
    mixIn.push(`[s${k}]`); k++;
  }
  let a = '[nv]';
  if (mixIn.length > 1) { filter += `;${mixIn.join('')}amix=inputs=${mixIn.length}:duration=first:dropout_transition=0:normalize=0,atrim=0:${end}[a]`; a = '[a]'; }
  args.push('-filter_complex', filter, '-map', '0:v', '-map', a, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '44100', '-shortest', '-movflags', '+faststart', final);
  await run('ffmpeg', args);
  fs.rmSync(visual, { force: true });
  return { file: final, credit: design.creditLine(html, photos) };
}

module.exports = { overlay, overlayForTest: ({ groups, total }) => overlay({ groups, sub: { font: "Anton", highlight: "#E53935" }, endT: total + 0.1, endDur: 0, logo: null, endText: "" }), KIT_CSS, makeVideo, wordTimes, alignScript, sceneTimes, captionGroups, renderFrames, W, H };

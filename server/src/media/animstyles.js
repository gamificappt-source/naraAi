// Estilos de animação pré-prontos (pacote de 16 estilos). O painel mostra só o NOME e uma figura;
// o prompt completo fica aqui dentro e vai para a Claude quando o perfil escolhe o estilo.
// Os prompts originais eram para Three.js e uma cena fixa (avião de papel); aqui foram adaptados ao motor
// do KatCod (cenas em HTML/CSS/SVG, 720x1280) e ao ASSUNTO de cada vídeo: o estilo muda o visual, não a história.

const ORIG = require('./animstyles-original');
const BASE = 'Traduza CADA elemento do roteiro (pessoas, objetos, lugares, dados) para este estilo, mantendo o assunto do vídeo. ';

const STYLES = [
  { id: 'personagens', name: 'Personagens da Referência', desc: 'Cenas ilustradas com elenco fixo, no traço do vídeo de referência', cast: true,
    prompt: 'PERSONAGENS DA REFERÊNCIA: cada cena é uma ilustração completa (cenário + personagens) no traço da referência, com elenco fixo; a animação é de série animada (câmera suave, troca de expressão, balões de fala).' },
  { id: 'stick', name: 'Bonequinho sobre Cenário', desc: 'Personagens 2D animados por cima de cenários feitos por IA', bgOnly: true,
    prompt: 'BONEQUINHO SOBRE CENÁRIO: TODA cena = imagem IA do CENÁRIO (vazio, sem pessoas) em tela cheia como fundo, com leve movimento de câmera (k-cam bem sutil, --z:1.04) + os PERSONAGENS da história animados POR CIMA com o KIT DO BONEQUINHO (abaixo), como um desenho animado: andam, gesticulam, falam, reagem. ' +
      'Os personagens ficam GRANDES e no chão do cenário (como no vídeo de referência: bonecos ocupando boa parte da altura, cenário atrás). Cada fala/ação da narração vira uma ação do boneco (entregar a mala, abraçar, apontar, comemorar). ' +
      'Textos por cima só quando ajudam (títulos curtos em caixa arredondada branca com contorno preto, balões de fala curtos), estilo cartoon limpo e consistente. Objetos extras em SVG chapado com contorno preto grosso. ' +
      'Nada de cenas só com texto em fundo liso: sempre cenário + personagem. Se houver mais cenas que imagens, reaproveite um cenário com outro enquadramento (zoom/posição diferente).' },
  { id: 'ascii', name: 'ASCII Art', desc: 'Letras de terminal verde em tela preta, efeito de monitor antigo',
    prompt: 'ASCII ART: fundo preto; cenários e objetos montados com caracteres monoespaçados (rampa de densidade . \' ` : - = + * c o x % # & @) em verde fósforo, os elementos principais quase brancos para se destacarem. Linhas de varredura de monitor CRT (repeating-linear-gradient), brilho suave (text-shadow verde), vinheta forte nas bordas e cortes de "glitch" horizontais (deslocar faixas com clip-path) nos momentos de impacto. Títulos em fonte mono limpa, sem ruído nas letras.' },
  { id: 'clay', name: 'Massinha (Claymation)', desc: 'Bonecos e cenário de massinha, cara de stop-motion',
    prompt: 'CLAYMATION: tudo parece massinha fosca, formas arredondadas e grossas com leve textura irregular (gradientes radiais suaves, sombras macias), luz quente de sol da tarde, cores pastel no cenário e cores fortes nos personagens/objetos principais. Movimento em "dois em dois" (animation-timing-function: steps() em ~12 quadros por segundo) com pequenos tremores de posição e escala, como stop-motion feito à mão.' },
  { id: 'paper', name: 'Recorte de Papel', desc: 'Camadas de papel recortado com sombra, cores pastel',
    prompt: 'RECORTE DE PAPEL: cores pastel chapadas sobre céu pêssego; a cena dividida em 4 camadas empilhadas (fundo, plano distante, plano médio, ação), cada camada com sombra projetada suave (drop-shadow) como papel recortado colado em camadas, bordas levemente irregulares, textura de fibra de papel bem sutil no fundo. Elementos entram deslizando como pedaços de papel. Confetes e destaques em forma de estrelinhas de papel.' },
  { id: 'blueprint', name: 'Planta Técnica', desc: 'Desenho técnico branco sobre papel azul quadriculado',
    prompt: 'BLUEPRINT (planta técnica): fundo azul profundo com grade quadriculada; todos os objetos SÓ em linhas brancas de desenho técnico (contornos SVG sem preenchimento, stroke que se desenha com stroke-dashoffset). Linhas de cota com medidas, caixas de rótulo apontando partes, colchetes de canto acompanhando o elemento principal com leituras numéricas, trajetos tracejados, moldura dupla e um carimbo/bloco de título técnico (ex.: "FIG. 01").' },
  { id: 'synthwave', name: 'Synthwave Neon', desc: 'Noite retrô anos 80, neon rosa e ciano',
    prompt: 'SYNTHWAVE ANOS 80: céu em degradê roxo escuro com estrelas, sol de pôr do sol listrado laranja→rosa, chão com grade neon rosa em perspectiva, prédios escuros com contornos rosa brilhantes e janelas ciano/rosa; elementos principais contornados em ciano. Brilho forte (box-shadow/text-shadow neon), pico de aberração cromática (sombras vermelha/azul deslocadas) nos impactos, riscos de velocidade radiais e linhas de varredura.' },
  { id: 'kinetic', name: 'Tipografia Cinética', desc: 'Tudo feito de palavras em movimento',
    prompt: 'TIPOGRAFIA CINÉTICA: os objetos são formados por PALAVRAS em vez de superfícies: cada forma é uma máscara (background-clip:text ou SVG clipPath) preenchida com linhas repetidas de texto em fonte condensada grossa deslizando em sentidos alternados (a palavra é o nome do próprio objeto, em português), cada objeto com sua cor sobre fundo quase preto. Palavras-manchete GRANDES sincronizadas com a narração batem na tela nos momentos fortes (entram girando, esticando ou batendo com escala).' },
  { id: 'iso', name: 'Diorama Isométrico', desc: 'Mini mundo 3D isométrico em ilha flutuante',
    prompt: 'DIORAMA ISOMÉTRICO: tudo visto em câmera isométrica (transform: rotateX(55deg) rotateZ(45deg) ou desenho isométrico em SVG): o cenário de cada cena fica sobre um bloco de ilha flutuante com grama, camadas de terra e base de pedra em degraus, detalhes low-poly (árvores, caminhos, água), prédios/objetos em cores pastel com sombreamento chapado em 3 tons, céu em degradê pêssego→azul, ilha balançando de leve, câmera oscilando devagar e zoom de impacto nos momentos fortes.' },
  { id: 'riso', name: 'Risografia', desc: 'Impressão em duas tintas, rosa e verde-água com retícula',
    prompt: 'RISOGRAFIA: impressão em duas tintas (rosa fluorescente e verde-água) sobre papel creme; formas em retícula de pontos (radial-gradient repetido) com ângulos diferentes por tinta, sobreposição com mix-blend-mode: multiply formando uma terceira cor, leve desalinhamento de registro entre as tintas que muda a cada ~4 quadros (steps), grão de papel e tipografia grande em bloco num canto. Explosão de raios rosa nos impactos.' },
  { id: 'shadow', name: 'Teatro de Sombras', desc: 'Silhuetas pretas sobre tela de tecido iluminada',
    prompt: 'TEATRO DE SOMBRAS: tela de tecido âmbar iluminada por trás com tremor de chama de vela (opacidade oscilando); personagens e objetos principais são silhuetas pretas nítidas presas em varetas finas que saem pela parte de baixo do quadro; cenário em camadas marrom-claras mais distantes com janelas âmbar brilhando; sombra projetada deslocada; arco de proscênio preto com franjas penduradas; lua brilhante no lugar do sol; clarão de luz quente nos impactos.' },
  { id: 'chrome', name: 'Cromo Líquido (Y2K)', desc: 'Metal cromado iridescente, visual anos 2000',
    prompt: 'CROMO LÍQUIDO Y2K: tudo parece cromo polido e iridescente refletindo um estúdio pastel (gradientes metálicos com várias paradas de cor, reflexos brancos fortes), objetos em cromo com tons pastel, formas de bolha de metal líquido ondulando (border-radius animado), gotas cromadas, fundo em degradê lilás→rosa, brilhos de 4 pontas piscando e clarão rosa suave nos impactos.' },
  { id: 'game', name: 'Game Mundo Aberto', desc: 'Visual de game de cidade ao pôr do sol, com HUD',
    prompt: 'GAME DE MUNDO ABERTO (cidade litorânea na hora dourada): prédios art déco em tons pastel (rosa, menta, creme, azul-céu) com janelas neon ciano/rosa/âmbar, céu em degradê índigo→rosa→laranja→dourado, luz quente baixa, névoa rosa, brilho (bloom) e correção de cor teal/laranja, grão de filme, silhuetas pretas de palmeiras em primeiro plano. Interface de jogo (HUD): minimapa circular embaixo à esquerda (acima da área da legenda), contador e 5 estrelas no alto à direita que acendem uma a uma nos momentos fortes, e pop-ups de "BÔNUS" com o fato marcante da cena. Sem logos nem marcas reais.' },
  { id: 'blocks', name: 'Blocos de Montar', desc: 'Mundo de pecinhas de plástico brilhante',
    prompt: 'BLOCOS DE MONTAR: tudo feito de peças de plástico brilhante de brinquedo (verniz com reflexo) em cores primárias vivas (vermelho, azul, amarelo, verde, laranja, branco); pinos redondos em cima das peças, base verde com pinos no primeiro plano, nuvens de blocos brancos, trilhas feitas de pinos e explosões de pecinhas 1x1 voando nos impactos. Luz do dia com sombras suaves, desfoque tilt-shift em cima e embaixo, movimento a ~15 quadros por segundo como stop-motion de brinquedo. Sem logos nos pinos.' },
  { id: 'chalk', name: 'Quadro de Giz', desc: 'Desenhos de giz em lousa verde, como uma aula',
    prompt: 'QUADRO DE GIZ: lousa verde-escura com marcas de apagador; objetos SÓ em contornos de giz (SVG com traço irregular e textura granulada, leve brilho de poeira), redesenhados a ~12 quadros por segundo para as linhas "tremerem" (steps); cenário em giz branco, elemento principal em amarelo, destaques em rosa, secundários em azul. Anotações escritas à mão com setas (título da "aula", observações curtas), um grande "BUM!" rosa com raios nos impactos e a canaleta de madeira do giz embaixo (acima da área da legenda).' },
  { id: 'comic', name: 'Quadrinhos', desc: 'História em quadrinhos com retícula e onomatopeias',
    prompt: 'QUADRINHOS: sombreamento em 2 tons com cores primárias chapadas, contorno preto grosso em tudo, retícula de pontos Ben-Day nas sombras, céu ciano chapado. Onomatopeias grandes nos momentos de ação (em português: VUUSH!, POW!, CRASH!), explosão serrilhada amarela/vermelha nos impactos, bordas pretas grossas de quadro, caixa de narração no canto ("ENQUANTO ISSO…") e tom quente de papel jornal.' },
  { id: 'pixel', name: 'Pixel Art', desc: 'Game retrô de 16 cores, pixels grandes',
    prompt: 'PIXEL ART RETRÔ: tudo desenhado em pixels grandes (blocos de 4–6 px; use SVG com shape-rendering:crispEdges ou grades de divs, image-rendering:pixelated), paleta de 16 cores, céu de pôr do sol com pontilhado (dithering) e estrelas em pixel piscando. HUD de fliperama em fonte pixelada: placar subindo, recorde, três corações e um "+1000!" piscando com faíscas de pixel nos momentos fortes; linhas de varredura bem leves. Movimento em steps().' },
  { id: 'flat', name: 'Vetor Flat', desc: 'Ilustração vetorial limpa e moderna',
    prompt: 'VETOR FLAT: ilustração vetorial limpa, só cores sólidas com sombreamento em dois tons (lado iluminado e lado da sombra, sem degradês), paleta moderna (laranja, azul, coral, violeta, menta, amarelo), céu em faixas cor de pêssego, sol em anéis concêntricos chapados, nuvens brancas chapadas. Linhas de movimento brancas arredondadas atrás do que se move, anéis coloridos concêntricos e confetes chapados (círculo, pílula, triângulo) nos impactos.' },
];

// dica de estilo (inglês) para as imagens IA quando o vídeo mescla o estilo com IA
const IMG_HINT = {"stick": "empty background scene only, absolutely no people, no characters, no animals, no figures, 2D cartoon background art like an animated TV series, clean bold black outlines, flat cel shading with soft gradients, bright clear colours, wide eye-level establishing shot with open empty floor space in the lower half", "ascii": "green phosphor monochrome terminal look, high contrast on black, CRT scanlines", "clay": "claymation stop-motion, matte plasticine figures and sets with fingerprint texture, warm soft light", "paper": "layered paper cutout diorama, pastel cardstock layers with soft drop shadows, paper fiber texture", "blueprint": "technical blueprint drawing, white line art on deep blue grid paper", "synthwave": "80s synthwave retrowave night, neon pink and cyan glow, purple sky, striped sunset", "kinetic": "bold graphic poster style, high contrast flat colors on near-black", "iso": "isometric low-poly diorama on a floating island, pastel flat shading, tilt-shift", "riso": "two-color risograph print, fluorescent pink and teal halftone on cream paper", "shadow": "shadow puppet theatre, black silhouettes on amber backlit fabric screen", "chrome": "Y2K liquid chrome, iridescent polished metal, pastel lilac and pink studio", "game": "open-world video game golden hour, pastel art-deco coastal city, teal and orange grade, bloom", "blocks": "glossy plastic toy brick world, bright primary colors, studs, tilt-shift miniature photo", "chalk": "chalk drawing on dark green chalkboard, grainy chalk lines", "comic": "bold comic book art, thick black ink outlines, Ben-Day halftone dots, flat primary colors", "pixel": "16-color retro pixel art, crisp large pixels, dithered sky", "flat": "clean flat vector illustration, solid colors, two-tone shading, modern palette"};
const imageHint = (id) => IMG_HINT[id] || '';

const byId = (id) => STYLES.find((s) => s.id === id) || null;

/** Texto que vai para a Claude quando o perfil tem um estilo escolhido */
function promptFor(id) {
  const s = byId(id);
  if (!s) return '';
  if (s.bgOnly) return `ESTILO DE ANIMAÇÃO ESCOLHIDO PELO DONO — "${s.name}" (vale para TODAS as cenas; legenda, área segura e letras legíveis continuam valendo): ${s.prompt}\n${require('./stick').DOC}`;
  return `ESTILO DE ANIMAÇÃO ESCOLHIDO PELO DONO — "${s.name}" (vale para TODAS as cenas e define materiais, traço, paleta e efeitos; ` +
    'o prompt do dono continua acima de tudo; as referências guiam ritmo, composição e acabamento; legenda, área segura e letras legíveis continuam valendo): ' +
    BASE + s.prompt +
    (ORIG[id] ? `
PROMPT ORIGINAL DO ESTILO (escolhido pelo dono — siga a linguagem visual dele à risca; onde ele cita avião, pássaros e aro, troque pelos elementos do roteiro; o que era Three.js/WebGL, faça com HTML/CSS/SVG): ${ORIG[id]}` : '');
}

/** Lista para o painel (sem o prompt) */
const list = () => STYLES.map(({ id, name, desc }) => ({ id, name, desc }));

/** Estilo em que a IA faz só o CENÁRIO (personagens são animados em código por cima) */
const bgOnly = (id) => !!(byId(id) && byId(id).bgOnly);

/** Estilo em que a IA desenha as cenas inteiras com elenco fixo no traço da referência */
const isCast = (id) => !!(byId(id) && byId(id).cast);

module.exports = { STYLES, list, byId, promptFor, imageHint, bgOnly, isCast };

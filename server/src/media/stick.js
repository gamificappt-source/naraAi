// KIT DO BONEQUINHO (estilo "Bonequinho sobre Cenário"): personagem 2D de traço grosso, cabeça redonda branca,
// braços finos pretos, roupa colorida — desenhado à mão aqui UMA vez. A Claude só escreve
//   <div class="stk falar" data-face="feliz" data-itens="bone" style="left:..;bottom:..;--h:560px;--roupa:#c8323a"></div>
// e o KatCod troca por um SVG articulado (braços, pernas, cabeça, piscar, boca) animado por CSS.
// Assim o personagem sai sempre bonito e o HTML que a Claude escreve fica pequeno (gasta menos).

const CSS = `
.stk{position:absolute;width:calc(var(--h,560px) * .4545);height:var(--h,560px);z-index:5}
.stk svg{width:100%;height:100%;overflow:visible;display:block}
.stk[data-lado=esq] svg{transform:scaleX(-1)}
.stk .corpo{animation:stkResp 2.4s var(--s,0s) infinite ease-in-out both;transform-origin:100px 420px}
.stk .ol{animation:stkPisca 3.6s calc(var(--s,0s) + var(--pisca,.7s)) infinite both;transform-origin:100px 88px}
.stk .bl{transform-origin:64px 184px;transform:rotate(var(--be,8deg))}
.stk .br{transform-origin:136px 184px;transform:rotate(var(--bd,-8deg))}
.stk .pl{transform-origin:84px 270px}.stk .pr{transform-origin:116px 270px}
.stk .hd{transform-origin:100px 152px;transform:rotate(var(--cab,0deg))}
.stk .bc{transform-origin:100px 122px}
.stk.falar .bc{animation:stkFala .22s calc(var(--s,0s) + var(--t,0s)) infinite alternate both}
.stk.andar .corpo{animation:stkPasso .5s var(--s,0s) infinite ease-in-out both}
.stk.andar .pl{animation:stkPerna .5s var(--s,0s) infinite alternate ease-in-out both}
.stk.andar .pr{animation:stkPerna .5s calc(var(--s,0s) - .5s) infinite alternate ease-in-out both}
.stk.andar .bl{animation:stkBraco .5s calc(var(--s,0s) - .5s) infinite alternate ease-in-out both}
.stk.andar .br{animation:stkBraco .5s var(--s,0s) infinite alternate ease-in-out both}
.stk.acenar .br{animation:stkAceno .32s calc(var(--s,0s) + var(--t,0s)) infinite alternate ease-in-out both}
.stk.apontar .br{transform:rotate(-96deg)}
.stk.comemorar .bl{animation:stkVivaE .34s calc(var(--s,0s) + var(--t,0s)) infinite alternate ease-in-out both}
.stk.comemorar .br{animation:stkVivaD .34s calc(var(--s,0s) + var(--t,0s)) infinite alternate ease-in-out both}
.stk.comemorar .corpo,.stk.pular .corpo{animation:stkPulo .68s calc(var(--s,0s) + var(--t,0s)) infinite ease-out both}
.stk.abracar .bl{transform:rotate(-62deg)}.stk.abracar .br{transform:rotate(62deg)}
.stk.entregar .br{transform:rotate(-58deg)}
.stk.pensar .br{transform:rotate(-142deg)}.stk.pensar .hd{transform:rotate(-6deg)}
.stk.triste .hd{transform:rotate(7deg) translateY(6px)}
.stk.tremer .corpo{animation:stkTreme .12s var(--s,0s) infinite alternate both}
.stk .lag{opacity:0}
.stk.chorar .lag{animation:stkLag 1s calc(var(--s,0s) + var(--t,0s)) infinite linear both}
.stk .aura{animation:stkAura 3s var(--s,0s) infinite ease-in-out both;transform-origin:100px 220px}
.scene .k-ir{animation-name:kIr;animation-timing-function:var(--e,linear)}
@keyframes kIr{from{transform:none}to{transform:translateX(var(--dx,300px)) translateY(var(--dy,0px))}}
@keyframes stkResp{0%,100%{transform:none}50%{transform:scaleY(1.012) translateY(-2px)}}
@keyframes stkPisca{0%,94%,100%{transform:none}97%{transform:scaleY(.08)}}
@keyframes stkFala{from{transform:scaleY(.55)}to{transform:scaleY(1.35)}}
@keyframes stkPasso{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}
@keyframes stkPerna{from{transform:rotate(-19deg)}to{transform:rotate(19deg)}}
@keyframes stkBraco{from{transform:rotate(-24deg)}to{transform:rotate(24deg)}}
@keyframes stkAceno{from{transform:rotate(-150deg)}to{transform:rotate(-118deg)}}
@keyframes stkVivaE{from{transform:rotate(150deg)}to{transform:rotate(128deg)}}
@keyframes stkVivaD{from{transform:rotate(-150deg)}to{transform:rotate(-128deg)}}
@keyframes stkPulo{0%,100%{transform:translateY(0)}40%{transform:translateY(-38px)}}
@keyframes stkTreme{from{transform:translateX(-2px)}to{transform:translateX(2px)}}
@keyframes stkLag{0%{opacity:0;transform:translateY(0)}15%{opacity:1}100%{opacity:0;transform:translateY(46px)}}
@keyframes stkAura{0%,100%{opacity:.75;transform:scale(1)}50%{opacity:1;transform:scale(1.06)}}
`;

// roda dentro da página do vídeo: troca cada .stk pelo SVG do personagem
const SCRIPT = `
(function(){
  var K='#151515';
  function st(v,d){return 'style="fill:var('+v+','+d+')"';}
  var FACES={
    neutro:{b:'M64 66 L88 68 M112 68 L136 66',m:'<path d="M86 121 Q100 128 114 121" fill="none" stroke="'+K+'" stroke-width="5" stroke-linecap="round"/>'},
    feliz:{b:'M64 67 Q76 57 89 64 M111 64 Q124 57 136 67',m:'<path d="M80 112 Q100 142 120 112 Z" fill="#3a1512" stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/><path d="M88 128 Q100 136 112 128" fill="none" stroke="#e0605a" stroke-width="5" stroke-linecap="round"/>'},
    sorriso:{b:'M64 66 Q76 59 89 64 M111 64 Q124 59 136 66',m:'<path d="M82 116 Q100 134 118 116" fill="none" stroke="'+K+'" stroke-width="5" stroke-linecap="round"/>'},
    triste:{b:'M64 72 L88 62 M112 62 L136 72',m:'<path d="M85 129 Q100 115 115 129" fill="none" stroke="'+K+'" stroke-width="5" stroke-linecap="round"/>'},
    bravo:{b:'M64 60 L90 72 M110 72 L136 60',m:'<path d="M84 126 Q100 118 116 126" fill="none" stroke="'+K+'" stroke-width="5" stroke-linecap="round"/>'},
    surpreso:{b:'M64 58 Q76 50 88 56 M112 56 Q124 50 136 58',m:'<ellipse cx="100" cy="124" rx="9" ry="12" fill="#3a1512" stroke="'+K+'" stroke-width="5"/>'},
    pensativo:{b:'M64 64 L88 66 M112 60 Q124 54 136 60',m:'<path d="M90 124 Q104 119 115 126" fill="none" stroke="'+K+'" stroke-width="5" stroke-linecap="round"/>'},
    sereno:{b:'M66 66 Q77 62 88 66 M112 66 Q123 62 134 66',m:'<path d="M86 118 Q100 128 114 118" fill="none" stroke="'+K+'" stroke-width="5" stroke-linecap="round"/>'}
  };
  function svg(el){
    var f=FACES[el.dataset.face]||FACES.neutro, it=' '+(el.dataset.itens||'')+' ';
    var has=function(x){return it.indexOf(' '+x+' ')>=0;};
    var tun=has('tunica'), ves=has('vestido');
    var p=[];
    p.push('<ellipse cx="100" cy="418" rx="62" ry="10" fill="rgba(0,0,0,.22)"/>');
    if(has('luz')) p.push('<defs><radialGradient id="ga"><stop offset="0" stop-color="#fff6cf" stop-opacity=".95"/><stop offset=".55" stop-color="#ffe9a3" stop-opacity=".35"/><stop offset="1" stop-color="#ffe9a3" stop-opacity="0"/></radialGradient></defs><circle class="aura" cx="100" cy="200" r="210" fill="url(#ga)"/>');
    p.push('<g class="corpo">');
    // pernas
    function perna(c,x1,x2,sx){ return '<g class="'+c+'"><path d="M'+x1+' 266 L'+x2+' 392" stroke="'+K+'" stroke-width="31" stroke-linecap="round"/><path d="M'+x1+' 266 L'+x2+' 392" '+'style="stroke:var(--calca,#3d4a5c)" stroke-width="23" stroke-linecap="round"/>'+
      '<path d="M'+(sx-26)+' 410 Q'+(sx-24)+' 392 '+(sx)+' 392 Q'+(sx+22)+' 392 '+(sx+24)+' 410 Z" '+st('--sapato','#d23a3a')+' stroke="'+K+'" stroke-width="4.5" stroke-linejoin="round"/><path d="M'+(sx-26)+' 410 L'+(sx+24)+' 410" stroke="#fff" stroke-width="5"/></g>'; }
    if(!tun) p.push(perna('pl',86,80,72)+perna('pr',114,120,128));
    else p.push('<g class="pl"><path d="M66 412 Q76 400 90 404 L88 414 Z" fill="#8a5a33" stroke="'+K+'" stroke-width="4"/></g><g class="pr"><path d="M134 412 Q124 400 110 404 L112 414 Z" fill="#8a5a33" stroke="'+K+'" stroke-width="4"/></g>');
    // cabelo comprido (atrás da cabeça)
    if(has('cabelo-longo')) p.push('<path d="M38 96 Q34 30 100 24 Q166 30 162 96 L168 196 Q138 206 128 176 L72 176 Q62 206 32 196 Z" '+st('--cabelo','#5a3a22')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/>');
    // braço
    function braco(c,sx,ex,hx){ return '<g class="'+c+'"><path d="M'+sx+' 184 Q'+(sx+(ex-sx)*.4)+' 222 '+ex+' 252" fill="none" stroke="'+K+'" stroke-width="11" stroke-linecap="round"/><circle cx="'+hx+'" cy="260" r="10.5" fill="'+K+'"/>'+
      '<path d="M'+sx+' 182 L'+(sx+(ex-sx)*.45)+' 214" stroke="'+K+'" stroke-width="30" stroke-linecap="round"/><path d="M'+sx+' 182 L'+(sx+(ex-sx)*.45)+' 214" '+'style="stroke:var(--roupa,#c8323a)" stroke-width="22" stroke-linecap="round"/></g>'; }
    p.push(braco('bl',66,50,49));
    // tronco
    if(tun) p.push('<path d="M60 188 Q60 158 100 156 Q140 158 140 188 L152 404 Q100 418 48 404 Z" '+st('--roupa','#f3eee4')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/><path d="M62 262 Q100 274 138 262" fill="none" '+'style="stroke:var(--faixa,#b8742f)" stroke-width="10"/><path d="M100 172 L100 250" stroke="rgba(0,0,0,.12)" stroke-width="5"/>');
    else if(ves) p.push('<path d="M60 188 Q60 158 100 156 Q140 158 140 188 L160 336 Q100 350 40 336 Z" '+st('--roupa','#c8323a')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/>');
    else p.push('<path d="M58 190 Q58 158 100 156 Q142 158 142 190 L146 272 Q100 284 54 272 Z" '+st('--roupa','#c8323a')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/><path d="M76 238 Q100 246 124 238" fill="none" stroke="rgba(0,0,0,.28)" stroke-width="4" stroke-linecap="round"/><path d="M92 168 L90 196 M108 168 L110 196" stroke="rgba(255,255,255,.75)" stroke-width="3.5" stroke-linecap="round"/>');
    p.push(braco('br',134,150,151));
    // cabeça
    p.push('<g class="hd">');
    p.push('<circle cx="100" cy="90" r="64" '+st('--pele','#ffffff')+' stroke="'+K+'" stroke-width="6"/>');
    p.push('<path d="M58 112 Q66 140 96 150" fill="none" stroke="rgba(0,0,0,.08)" stroke-width="10" stroke-linecap="round"/>');
    if(has('barba')) p.push('<path d="M44 104 Q52 168 100 170 Q148 168 156 104 Q138 136 100 136 Q62 136 44 104 Z" '+st('--cabelo','#5a3a22')+' stroke="'+K+'" stroke-width="4.5" stroke-linejoin="round"/>');
    p.push('<g class="ol"><ellipse cx="79" cy="88" rx="7.5" ry="10" fill="'+K+'"/><ellipse cx="121" cy="88" rx="7.5" ry="10" fill="'+K+'"/><circle cx="81.5" cy="84" r="2.6" fill="#fff"/><circle cx="123.5" cy="84" r="2.6" fill="#fff"/></g>');
    p.push('<path d="'+f.b+'" fill="none" stroke="'+K+'" stroke-width="6" stroke-linecap="round"/>');
    if(has('bigode')) p.push('<path d="M76 112 Q88 100 100 110 Q112 100 124 112 Q112 122 100 114 Q88 122 76 112 Z" fill="'+K+'"/>');
    p.push('<g class="bc">'+f.m+'</g>');
    p.push('<path class="lag" d="M74 100 q-6 12 0 16 q6 -4 0 -16 Z" fill="#7cc8ff" stroke="#2b6ea8" stroke-width="2"/>');
    if(has('oculos')) p.push('<g fill="rgba(255,255,255,.15)" stroke="'+K+'" stroke-width="5"><circle cx="79" cy="88" r="17"/><circle cx="121" cy="88" r="17"/></g><path d="M96 86 Q100 82 104 86" fill="none" stroke="'+K+'" stroke-width="5"/>');
    if(has('cabelo')) p.push('<path d="M40 74 L46 44 L58 54 L64 26 L80 42 L90 16 L102 38 L116 18 L124 42 L140 28 L144 54 L156 46 L160 76 Q130 50 100 54 Q70 50 40 74 Z" '+st('--cabelo','#1d1d1d')+' stroke="'+K+'" stroke-width="4" stroke-linejoin="round"/>');
    if(has('cabelo-branco')) p.push('<g fill="#eeeeee" stroke="'+K+'" stroke-width="4.5"><circle cx="40" cy="80" r="15"/><circle cx="160" cy="80" r="15"/><circle cx="44" cy="58" r="13"/><circle cx="156" cy="58" r="13"/><path d="M70 34 Q86 18 100 30 Q114 18 130 34 Q114 30 100 40 Q86 30 70 34 Z"/></g>');
    if(has('cabelo-longo')) p.push('<path d="M38 88 Q44 26 100 24 Q156 26 162 88 Q140 50 112 52 Q100 40 88 52 Q60 50 38 88 Z" '+st('--cabelo','#5a3a22')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/>');
    if(has('coque')) p.push('<circle cx="100" cy="20" r="20" '+st('--cabelo','#5a3a22')+' stroke="'+K+'" stroke-width="5"/><path d="M40 84 Q44 30 100 28 Q156 30 160 84 Q130 46 100 48 Q70 46 40 84 Z" '+st('--cabelo','#5a3a22')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/>');
    if(has('bone')) p.push('<path d="M38 74 Q40 22 100 20 Q160 22 162 74 Q100 58 38 74 Z" '+st('--bone','#c8323a')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/><path d="M150 64 Q182 56 192 74 Q170 80 152 74 Z" '+st('--bone','#c8323a')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/><path d="M60 60 L140 60" stroke="rgba(0,0,0,.25)" stroke-width="4"/>');
    if(has('capacete')) p.push('<path d="M34 92 Q34 18 100 18 Q166 18 166 92 L150 92 Q146 46 100 44 Q54 46 50 92 Z" '+st('--bone','#d8402e')+' stroke="'+K+'" stroke-width="5" stroke-linejoin="round"/>');
    p.push('</g></g>');
    return '<svg viewBox="0 0 200 440" xmlns="http://www.w3.org/2000/svg">'+p.join('')+'</svg>';
  }
  [].slice.call(document.querySelectorAll('.stk')).forEach(function(el){ el.innerHTML=svg(el); });
})();
`;

// instruções para a Claude (vão junto do estilo)
const DOC = `
KIT DO BONEQUINHO (OBRIGATÓRIO neste estilo — NÃO desenhe personagens à mão, use SÓ este kit):
- Personagem: <div class="stk AÇÕES" data-face="EXPRESSÃO" data-itens="ITENS" style="left:Xpx;bottom:Ypx;--h:ALTURApx;--roupa:#cor;--calca:#cor;--sapato:#cor;--bone:#cor;--cabelo:#cor"></div>
  O KatCod troca o div por um boneco 2D de traço grosso (cabeça redonda branca com contorno preto, braços finos pretos, moletom colorido, calça, tênis), já com respiração e piscar.
- --h = altura total (padrão 560px; personagem principal 520–680px, coadjuvante 380–520px). Os pés ficam em "bottom": apoie no chão do cenário (bottom 170–330px), nunca flutuando; nunca atrás da legenda (os 260px de baixo podem ter só pernas/pés).
- data-lado="esq" vira o boneco para a esquerda (padrão: olhando para a direita). Dois personagens conversando: um de frente para o outro.
- AÇÕES (classes, pode combinar 1 de braço + falar): andar, acenar, apontar, comemorar, pular, abracar, entregar (braço estendido oferecendo algo), pensar, falar (boca mexendo — use em quem está falando no trecho), triste (cabeça baixa), tremer, chorar (lágrimas). --t = quando a ação começa na cena.
- EXPRESSÕES (data-face): neutro, feliz, sorriso, triste, bravo, surpreso, pensativo, sereno. Mude a expressão entre cenas conforme a emoção da narração.
- ITENS (data-itens, separados por espaço): bone, capacete, cabelo, cabelo-branco, cabelo-longo, coque, careca(=nada), barba, bigode, oculos, tunica (túnica longa clara — usar para Jesus, com cabelo-longo barba luz), vestido, luz (aura de luz suave atrás).
  Cada personagem tem um visual FIXO durante o vídeo todo (mesmas cores e itens) para o público reconhecer.
- Para atravessar a tela: envolva em <div class="k k-ir" style="--t:0s;--d:3s;--dx:420px;position:absolute;inset:0"> com o .stk dentro + class andar.
- Entrada do personagem: envolva em div com k-left/k-right/k-pop. Objetos que ele segura/entrega (mala, prato, celular, sacola): desenhe em SVG simples com contorno preto grosso de 5px, cores chapadas, no mesmo traço do boneco, posicionados na mão.
`;

module.exports = { CSS, SCRIPT, DOC };

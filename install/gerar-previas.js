// Prévias animadas dos 16 estilos (GIF de 3 s em loop) para o painel: web/estilos/<id>.gif e <id>.jpg
// Uma cena base desenhada com cuidado (piloto numa moto pela cidade, salto e explosão de confete) e cada estilo
// aplicado por cima com paleta, filtros e detalhes próprios. NÃO usa a Claude (gasto zero).
// Uso: node install/gerar-previas.js            (todos)
//      node install/gerar-previas.js clay pixel (só alguns)
const fs = require('fs');
const path = require('path');
const os = require('os');
const motion = require('../server/src/media/motion');
const { run } = require('../server/src/util');

const OUT = path.join(__dirname, '..', 'web', 'estilos');
const W = 720, H = 1280, T = 3; // 3 s em loop perfeito
const ROAD = 930; // topo da rua

// ---------------- cena base ----------------
// Moto vista de lado, virada para a direita. Coordenadas locais: roda traseira (90,230), dianteira (350,230), raio 70.
const wheel = (cx, cy) => `
  <g class="wheel">
    <circle cx="${cx}" cy="${cy}" r="70" class="tire"/>
    <circle cx="${cx}" cy="${cy}" r="49" class="rim"/>
    <g class="spokes">${[0, 30, 60, 90, 120, 150].map((a) => { const r = (a * Math.PI) / 180, dx = Math.cos(r) * 47, dy = Math.sin(r) * 47; return `<line x1="${(cx - dx).toFixed(1)}" y1="${(cy - dy).toFixed(1)}" x2="${(cx + dx).toFixed(1)}" y2="${(cy + dy).toFixed(1)}" class="spoke"/>`; }).join('')}<circle cx="${cx}" cy="${cy}" r="47" fill="none" stroke="none"/></g>
    <circle cx="${cx}" cy="${cy}" r="13" class="hub"/>
  </g>`;

const BIKE = `
<g class="bike">
  <path class="leg-far" d="M176 108 L252 146 L236 203"/>
  ${wheel(90, 230)}
  ${wheel(350, 230)}
  <path class="frame-s arm-s" d="M90 230 L200 200"/>
  <path class="chrome" d="M178 214 C150 242 118 240 34 230 L30 214 C108 222 140 214 166 198 Z"/>
  <rect class="engine" x="172" y="156" width="98" height="72" rx="18"/>
  <g class="fins"><path d="M190 172 H252 M190 186 H252 M190 200 H252 M190 214 H246"/></g>
  <path class="frame-s" d="M146 140 L214 160 L282 118"/>
  <path class="paint" d="M26 206 C36 150 108 132 162 146 L162 164 C112 154 62 168 48 212 Z"/>
  <path class="seat" d="M106 132 C138 116 192 116 218 126 L214 144 C182 136 140 138 110 148 Z"/>
  <path class="paint" d="M204 128 C214 90 288 82 310 106 C304 128 262 142 210 144 Z"/>
  <path class="hl" d="M226 108 C244 96 276 94 292 102"/>
  <path class="paint" d="M298 200 C318 148 392 148 414 190 L402 198 C382 166 332 166 312 206 Z"/>
  <path class="chrome-s fork" d="M300 96 L350 230"/>
  <path class="frame-s bar" d="M296 92 L282 68 L268 64"/>
  <path class="beam" d="M330 100 L720 40 L720 220 Z"/>
  <circle class="lamp" cx="324" cy="112" r="19"/>
  <path class="jacket" d="M148 116 C136 70 166 18 214 8 C242 4 262 28 252 52 C232 72 208 96 198 120 Z"/>
  <path class="stripe" d="M170 92 C182 60 206 34 236 26"/>
  <path class="leg" d="M164 110 L246 138 L228 198"/>
  <path class="boot" d="M212 190 L252 194 L256 214 L210 214 Z"/>
  <path class="arm" d="M218 40 L262 68 L284 72"/>
  <circle class="glove" cx="287" cy="72" r="12"/>
  <circle class="helmet" cx="222" cy="-20" r="40"/>
  <path class="visor" d="M230 -40 C262 -40 266 -12 256 -2 L224 -6 C228 -16 228 -30 230 -40 Z"/>
  <path class="hstripe" d="M186 -34 C200 -54 228 -62 250 -54"/>
</g>`;

function cityTile(x0) {
  const B = [[0, 92, 300], [96, 74, 410], [174, 104, 250], [282, 82, 360], [368, 110, 280], [482, 78, 430], [564, 96, 230], [664, 56, 330]];
  return B.map(([x, w, h], i) => {
    const X = x0 + x, Y = ROAD - h, cls = 'b' + ((i % 3) + 1);
    return `<g class="bld"><rect class="${cls}" x="${X}" y="${Y}" width="${w - 6}" height="${h}"/><rect class="wins" x="${X + 8}" y="${Y + 14}" width="${w - 22}" height="${h - 28}"/><rect class="roof" x="${X - 3}" y="${Y - 8}" width="${w}" height="10"/></g>`;
  }).join('');
}
const mountains = (x0) => `<path class="mtn" d="M${x0} ${ROAD} L${x0} 700 L${x0 + 90} 560 L${x0 + 180} 680 L${x0 + 270} 590 L${x0 + 360} 700 L${x0 + 360} ${ROAD} Z"/>`;
const cloud = (x, y, s = 1) => `<path class="cloud" transform="translate(${x} ${y}) scale(${s})" d="M0 40 C0 18 22 6 42 14 C50 -6 86 -8 98 14 C118 4 142 18 138 40 Z"/>`;
const CONF = Array.from({ length: 26 }, (_, i) => {
  const a = (i / 26) * Math.PI * 2 + (i % 3) * 0.2, d = 170 + (i % 5) * 38;
  return `<rect class="conf c${i % 4}" x="-12" y="-8" width="${i % 2 ? 30 : 20}" height="${i % 2 ? 14 : 20}" rx="3" style="--dx:${(Math.cos(a) * d).toFixed(0)}px;--dy:${(Math.sin(a) * d * 0.8 - 60).toFixed(0)}px;--r:${(i * 97) % 540}deg"/>`;
}).join('');

const LAND = 0.55; // momento da aterrissagem (fração dos 3 s)
const BASE_CSS = `
*{box-sizing:border-box}html,body{margin:0;background:#000;overflow:hidden}
#stage{position:relative;width:${W}px;height:${H}px;overflow:hidden}
svg{position:absolute;inset:0;width:${W}px;height:${H}px;overflow:hidden}
.s1{stop-color:var(--sky1)}.s2{stop-color:var(--sky2)}
.sun{fill:var(--sun)}.mtn{fill:var(--mtn)}.cloud{fill:var(--cloud)}
.b1{fill:var(--b1)}.b2{fill:var(--b2)}.b3{fill:var(--b3)}.roof{fill:var(--roof)}.wins{fill:url(#win)}.winr{fill:var(--win)}
.road{fill:var(--road)}.edge{fill:var(--edge)}.lane{fill:var(--lane)}
.tire{fill:none;stroke:var(--tire);stroke-width:20}.rim{fill:none;stroke:var(--rim);stroke-width:5}.spoke{stroke:var(--rim);stroke-width:3}.hub{fill:var(--hub)}
.frame-s{fill:none;stroke:var(--frame);stroke-width:12;stroke-linecap:round;stroke-linejoin:round}.arm-s{stroke-width:15}.bar{stroke-width:8}
.chrome{fill:var(--chrome)}.chrome-s{fill:none;stroke:var(--chrome);stroke-width:15;stroke-linecap:round}
.engine{fill:var(--engine)}.fins path{fill:none;stroke:var(--fin);stroke-width:4;stroke-linecap:round}
.paint{fill:var(--paint)}.seat{fill:var(--seat)}.hl{fill:none;stroke:var(--hl);stroke-width:6;stroke-linecap:round}
.lamp{fill:var(--lamp)}.beam{fill:var(--beam)}
.jacket{fill:var(--jacket)}.stripe{fill:none;stroke:var(--stripe);stroke-width:7;stroke-linecap:round}
.leg{fill:none;stroke:var(--pants);stroke-width:34;stroke-linecap:round;stroke-linejoin:round}
.leg-far{fill:none;stroke:var(--pants2);stroke-width:30;stroke-linecap:round;stroke-linejoin:round}
.boot{fill:var(--boot)}.arm{fill:none;stroke:var(--jacket);stroke-width:26;stroke-linecap:round;stroke-linejoin:round}.glove{fill:var(--boot)}
.helmet{fill:var(--helmet)}.visor{fill:var(--visor)}.hstripe{fill:none;stroke:var(--stripe);stroke-width:8;stroke-linecap:round}
.dust{fill:var(--dust)}.speed{stroke:var(--speed);stroke-width:5;stroke-linecap:round}
.ring{fill:none;stroke:var(--ring);stroke-width:10}
.c0{fill:var(--k0)}.c1{fill:var(--k1)}.c2{fill:var(--k2)}.c3{fill:var(--k3)}
#flash{position:absolute;inset:0;background:var(--flash,#fff);opacity:0;pointer-events:none}
/* movimento */
.scroll-slow{animation:sl ${T}s linear infinite}@keyframes sl{to{transform:translateX(-360px)}}
.scroll-mid{animation:sm ${T}s linear infinite}@keyframes sm{to{transform:translateX(-720px)}}
.lanes{animation:ln ${T / 9}s linear infinite}@keyframes ln{to{transform:translateX(-160px)}}
.spokes{transform-box:fill-box;transform-origin:center;animation:sp .3s linear infinite}@keyframes sp{to{transform:rotate(360deg)}}
.body{animation:bob .5s ease-in-out infinite}@keyframes bob{50%{transform:translateY(-5px)}}
.jump{transform-box:fill-box;transform-origin:25% 95%;animation:jp ${T}s cubic-bezier(.4,0,.3,1) infinite}
@keyframes jp{0%,28%{transform:translate(0,0) rotate(0)}36%{transform:translate(14px,-60px) rotate(-14deg)}45%{transform:translate(34px,-215px) rotate(-9deg)}51%{transform:translate(42px,-225px) rotate(-1deg)}${LAND * 100}%{transform:translate(46px,0) rotate(4deg)}${LAND * 100 + 4}%{transform:translate(46px,10px) rotate(0)}${LAND * 100 + 10}%{transform:translate(40px,0)}100%{transform:translate(0,0)}}
.dust{transform-box:fill-box;transform-origin:center;animation:du 1s ease-out infinite}@keyframes du{0%{transform:translate(0,0) scale(.4);opacity:.8}100%{transform:translate(-150px,-26px) scale(1.7);opacity:0}}
.speed{animation:spd .5s linear infinite}@keyframes spd{0%{transform:translateX(60px);opacity:0}30%{opacity:1}100%{transform:translateX(-220px);opacity:0}}
.ring{transform-box:fill-box;transform-origin:center;animation:rg ${T}s ease-out infinite}@keyframes rg{0%,${LAND * 100 - 0.1}%{transform:scale(.2);opacity:0}${LAND * 100}%{transform:scale(.25);opacity:1}${LAND * 100 + 20}%{transform:scale(2.6);opacity:0}100%{opacity:0}}
.conf{transform-box:fill-box;transform-origin:center;animation:cf ${T}s cubic-bezier(.15,.7,.3,1) infinite}@keyframes cf{0%,${LAND * 100 - 0.1}%{transform:translate(0,0);opacity:0}${LAND * 100}%{transform:translate(0,0);opacity:1}${LAND * 100 + 26}%{transform:translate(var(--dx),var(--dy)) rotate(var(--r));opacity:1}${LAND * 100 + 34}%{transform:translate(var(--dx),calc(var(--dy) + 40px)) rotate(var(--r));opacity:0}100%{opacity:0}}
#flash{animation:fl ${T}s linear infinite}@keyframes fl{0%,${LAND * 100 - 0.1}%{opacity:0}${LAND * 100}%{opacity:.5}${LAND * 100 + 7}%{opacity:0}100%{opacity:0}}
#cam{transform-origin:50% 75%;animation:cm ${T}s linear infinite}@keyframes cm{0%,${LAND * 100 - 0.1}%{transform:none}${LAND * 100}%{transform:scale(1.06) translate(-6px,5px)}${LAND * 100 + 2}%{transform:scale(1.06) translate(7px,-4px)}${LAND * 100 + 4}%{transform:scale(1.05) translate(-4px,-3px)}${LAND * 100 + 6}%{transform:scale(1.04) translate(3px,3px)}${LAND * 100 + 14}%{transform:scale(1.02)}100%{transform:none}}
.word{position:absolute;opacity:0;white-space:nowrap}
`;

function scene(t) {
  const fg = `
    <g class="scroll-slow">${[0, 360, 720, 1080].map(mountains).join('')}</g>
    <g class="scroll-mid">${cityTile(0)}${cityTile(720)}</g>
    ${t.extraCity || ''}
    <rect class="road" x="0" y="${ROAD}" width="${W}" height="${H - ROAD}"/>
    <rect class="edge" x="0" y="${ROAD}" width="${W}" height="10"/>
    <g class="lanes">${Array.from({ length: 7 }, (_, i) => `<rect class="lane" x="${i * 160}" y="1110" width="92" height="14" rx="7"/>`).join('')}</g>
    ${t.extraRoad || ''}
    <g transform="translate(150 690)">
      <g class="jump">
        ${[0, 1, 2].map((i) => `<line class="speed" x1="-40" y1="${40 + i * 60}" x2="-150" y2="${40 + i * 60}" style="animation-delay:${-i * 0.17}s"/>`).join('')}
        ${[0, 1, 2].map((i) => `<circle class="dust" cx="40" cy="285" r="22" style="animation-delay:${-i * 0.33}s"/>`).join('')}
        <g class="body">${BIKE}</g>
        ${t.extraRider || ''}
      </g>
    </g>
    <g transform="translate(380 980)"><circle class="ring" r="90"/>${CONF}</g>`;
  const bg = `
    <rect x="0" y="0" width="${W}" height="${H}" fill="url(#sky)"/>
    ${t.sun === false ? '' : `<circle class="sun" cx="540" cy="430" r="110"/>`}
    ${t.extraSky || ''}
    <g class="scroll-slow">${[0, 360, 720].map((x) => cloud(x + 40, 250, 1.1) + cloud(x + 230, 360, 0.8)).join('')}</g>`;
  return { bg, fg };
}

function page(id, t) {
  const { bg, fg } = scene(t);
  const world = t.mask ? t.mask(bg, fg) : `<g id="bg" ${t.bgFilter ? `filter="url(#${t.bgFilter})"` : ''}>${bg}</g><g id="fg" ${t.fgFilter ? `filter="url(#${t.fgFilter})"` : ''}>${fg}</g>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}
#stage{${Object.entries(t.vars).map(([k, v]) => `--${k}:${v}`).join(';')}}
${t.css || ''}</style></head><body><div id="stage">
<div id="cam" style="position:absolute;inset:0">
<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><defs>
  <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="s1"/><stop offset="1" class="s2"/></linearGradient>
  <pattern id="win" width="24" height="32" patternUnits="userSpaceOnUse"><rect class="winr" x="5" y="6" width="11" height="15" rx="1.5"/></pattern>
  ${t.defs || ''}
</defs>${world}${t.overlaySvg || ''}</svg>
${t.overlayHtml || ''}
</div><div id="flash"></div>${t.fixedHtml || ''}</div>
<script>
window.__naraSeek=function(t){ var f=${t.fps || 0}; var q=f?Math.floor(t*f+1e-6)/f:t; document.getAnimations().forEach(function(a){ try{ a.pause(); a.currentTime=q*1000; }catch(e){} }); };
</script></body></html>`;
}

// ---------------- os 16 estilos ----------------
const FLAT = { sky1: '#ffd9b8', sky2: '#ffb38f', sun: '#ffcf6e', mtn: '#8a7fe0', cloud: '#ffffff', b1: '#3a86ff', b2: '#ff6b6b', b3: '#2ec4b6', roof: '#26355a', win: '#ffe8a3', road: '#33415c', edge: '#5c6b8a', lane: '#ffd166', tire: '#1d1f29', rim: '#d6dbe6', hub: '#8d95a8', frame: '#2b2f3a', chrome: '#d6dbe6', engine: '#59607a', fin: '#3b4155', paint: '#ff5a36', seat: '#262833', hl: 'rgba(255,255,255,.45)', lamp: '#fff3b0', beam: 'rgba(255,240,170,.12)', jacket: '#2b2f3a', stripe: '#ffd166', pants: '#2e4a7d', pants2: '#223760', boot: '#17181f', helmet: '#ffd166', visor: '#1b2a45', dust: 'rgba(255,255,255,.55)', speed: 'rgba(255,255,255,.8)', ring: '#ff006e', k0: '#ffbe0b', k1: '#ff006e', k2: '#3a86ff', k3: '#2ec4b6' };
const v = (o) => ({ ...FLAT, ...o });

const glow = (id, sd = 4) => `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${sd}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
const grain = (op = 0.08) => `<div style="position:absolute;inset:0;pointer-events:none;opacity:${op};mix-blend-mode:multiply;background-image:url('data:image/svg+xml;utf8,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%22200%22 height=%22200%22><filter id=%22n%22><feTurbulence baseFrequency=%22.9%22 numOctaves=%222%22/></filter><rect width=%22200%22 height=%22200%22 filter=%22url(%23n)%22/></svg>')"></div>`;
const scan = (op = 0.25) => `<div style="position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,${op}) 0 2px,transparent 2px 4px)"></div>`;
const vignette = (op = 0.7) => `<div style="position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 50%,transparent 45%,rgba(0,0,0,${op}) 100%)"></div>`;
// relevo macio (massinha, plástico, cromo): borda iluminada + sombra suave
const puffy = (id, spec = 0.6, exp = 16, disp = 0) => `<filter id="${id}" x="-10%" y="-10%" width="120%" height="120%">
  ${disp ? `<feTurbulence type="fractalNoise" baseFrequency=".035" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${disp}" result="src"/>` : '<feOffset in="SourceGraphic" result="src"/>'}
  <feGaussianBlur in="SourceAlpha" stdDeviation="7" result="b"/>
  <feSpecularLighting in="b" surfaceScale="6" specularConstant="${spec}" specularExponent="${exp}" lighting-color="#ffffff" result="s"><feDistantLight azimuth="235" elevation="50"/></feSpecularLighting>
  <feComposite in="s" in2="SourceAlpha" operator="in" result="s2"/>
  <feComposite in="src" in2="s2" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="lit"/>
  <feDropShadow in="lit" dx="0" dy="8" stdDeviation="7" flood-color="#5a3020" flood-opacity=".35"/></filter>`;
const lineTheme = (ink, sw = 2.4) => `#fg .bike *,#fg .bld rect:not(.wins),#fg .mtn,#fg .road,#fg .edge,#fg .lane{fill:none!important;stroke:${ink}!important;stroke-width:${sw}px!important}#fg .wins,#fg .beam,#fg .dust{display:none}#fg .tire{stroke-width:${sw * 1.4}px!important}`;

const STY = {
  flat: { vars: v({}), overlayHtml: '' },

  clay: {
    fps: 12,
    vars: v({ sky1: '#ffe2c4', sky2: '#ffc39e', sun: '#ffd36b', mtn: '#a8d69a', cloud: '#fffaf2', b1: '#f7b2c1', b2: '#a8d8ea', b3: '#ffe3a3', roof: '#e39a7a', win: '#fff6d8', road: '#8e8a9c', edge: '#b9b4c6', lane: '#fff3c4', paint: '#e8453c', jacket: '#3a6fd8', stripe: '#ffd34d', pants: '#5b4b9a', pants2: '#46397a', helmet: '#ffc93c', visor: '#3a3550', tire: '#3a3542', rim: '#d9d4e4', chrome: '#cfc8dc', engine: '#7a7090', frame: '#4a4458', boot: '#4a3a32', speed: 'rgba(255,255,255,.7)' }),
    defs: puffy('clay', 0.55, 14, 5),
    css: `#fg .bld,#fg .mtn,#fg .bike>*,#fg .road{filter:url(#clay)}#fg{animation:jit .25s steps(3) infinite}@keyframes jit{33%{transform:translate(2px,-1px)}66%{transform:translate(-1px,2px)}}`,
    fixedHtml: grain(0.05),
  },

  paper: {
    vars: v({ sky1: '#ffe3d1', sky2: '#ffcbb2', sun: '#ffb26b', mtn: '#f4a7a0', cloud: '#fff8f1', b1: '#8fb9c9', b2: '#a9c9d6', b3: '#7aa8bb', roof: '#6e95a8', win: '#fff3e2', road: '#6e9fb3', edge: '#8fb9c9', lane: '#fff3e2', paint: '#ffffff', seat: '#c9c3c0', engine: '#b9b2ad', frame: '#9a928c', chrome: '#e6e1dd', fin: '#9a928c', tire: '#5c5653', rim: '#e6e1dd', hub: '#9a928c', jacket: '#e86f5c', stripe: '#ffe08a', pants: '#5a7fa3', pants2: '#486a8c', helmet: '#ffd36b', visor: '#3d4b63', boot: '#4a4045', speed: '#ffffff', k0: '#ffd166', k1: '#ef476f', k2: '#06d6a0', k3: '#118ab2' }),
    css: `#bg .cloud,#bg .sun,#fg .scroll-slow,#fg .scroll-mid,#fg .road,#fg .body,#fg .lanes{filter:drop-shadow(0 7px 5px rgba(110,60,40,.32))}`,
    fixedHtml: grain(0.1),
  },

  blueprint: {
    vars: v({ sky1: '#0f3a78', sky2: '#123f80', sun: 'transparent', cloud: 'transparent', ring: '#eaf3ff', k0: '#eaf3ff', k1: '#9cc3ff', k2: '#eaf3ff', k3: '#ffd34d', speed: '#9cc3ff' }),
    defs: `<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#3b6fb6" stroke-width="1"/></pattern><pattern id="grid2" width="200" height="200" patternUnits="userSpaceOnUse"><path d="M200 0H0V200" fill="none" stroke="#5a8ad0" stroke-width="2"/></pattern>`,
    extraSky: `<rect width="${W}" height="${H}" fill="url(#grid)"/><rect width="${W}" height="${H}" fill="url(#grid2)"/>`,
    css: lineTheme('#eaf3ff', 2.4) + `#fg .helmet,#fg .lamp{stroke:#ffd34d!important}`,
    extraRider: `<g fill="none" stroke="#ffd34d" stroke-width="3"><path d="M-30 -80 h40 M-30 -80 v40 M470 -80 h-40 M470 -80 v40 M-30 330 h40 M-30 330 v-40 M470 330 h-40 M470 330 v-40"/></g><text x="-24" y="-96" fill="#ffd34d" font-family="Consolas,monospace" font-size="22">V = 84 km/h</text>
      <g stroke="#eaf3ff" stroke-width="2" fill="none"><path d="M20 340 H420 M20 330 v20 M420 330 v20"/></g><text x="170" y="374" fill="#eaf3ff" font-family="Consolas,monospace" font-size="20">2.150 mm</text>`,
    extraRoad: `<path d="M40 900 Q360 560 700 760" fill="none" stroke="#9cc3ff" stroke-width="3" stroke-dasharray="14 10"/>`,
    overlaySvg: `<rect x="14" y="14" width="${W - 28}" height="${H - 28}" fill="none" stroke="#eaf3ff" stroke-width="3"/><rect x="24" y="24" width="${W - 48}" height="${H - 48}" fill="none" stroke="#eaf3ff" stroke-width="1.2"/>
      <g transform="translate(420 1140)"><rect width="270" height="110" fill="#0f3a78" stroke="#eaf3ff" stroke-width="2"/><path d="M0 46 H270 M150 46 V110" stroke="#eaf3ff" stroke-width="1.5"/><text x="16" y="34" fill="#eaf3ff" font-family="Consolas,monospace" font-size="24" font-weight="700">FIG. 01</text><text x="16" y="84" fill="#eaf3ff" font-family="Consolas,monospace" font-size="16">TESTE DE SALTO</text><text x="164" y="84" fill="#eaf3ff" font-family="Consolas,monospace" font-size="16">ESC 1:20</text></g>`,
  },

  synthwave: {
    vars: v({ sky1: '#14002e', sky2: '#5a0f78', sun: 'url(#sunG)', mtn: '#2a0a4a', cloud: 'transparent', b1: '#12061f', b2: '#170828', b3: '#0f0519', roof: '#ff3cac', win: '#38f9ff', road: '#12001f', edge: '#ff3cac', lane: '#38f9ff', paint: '#0d0618', seat: '#0d0618', engine: '#0d0618', chrome: '#0d0618', frame: '#38f9ff', tire: '#0d0618', rim: '#38f9ff', hub: '#38f9ff', jacket: '#1a0a2a', pants: '#1a0a2a', pants2: '#140820', helmet: '#1a0a2a', visor: '#ff3cac', stripe: '#38f9ff', boot: '#0d0618', fin: '#ff3cac', lamp: '#ffffff', beam: 'rgba(56,249,255,.12)', speed: '#38f9ff', ring: '#ff3cac', k0: '#38f9ff', k1: '#ff3cac', k2: '#ffd23f', k3: '#b26bff', dust: 'rgba(255,60,172,.35)' }),
    defs: `<linearGradient id="sunG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd23f"/><stop offset="1" stop-color="#ff2e88"/></linearGradient><mask id="sunM"><rect width="${W}" height="${H}" fill="#fff"/>${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="0" y="${430 + i * 18}" width="${W}" height="${3 + i * 2}" fill="#000"/>`).join('')}</mask>${glow('neon', 5)}`,
    css: `#bg .sun{mask:url(#sunM)}#fg .bike *{stroke:#38f9ff;stroke-width:3px}#fg .bike .leg,#fg .bike .leg-far,#fg .bike .arm{stroke:#2a1240}#fg .bld rect:not(.wins){stroke:#ff3cac;stroke-width:3px}#fg{filter:url(#neon)}`,
    extraSky: [[60, 120], [160, 60], [300, 180], [620, 90], [420, 40], [680, 230], [90, 300], [250, 260]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2" fill="#fff"/>`).join(''),
    extraRoad: `<g stroke="#ff3cac" stroke-width="2" opacity=".85">${Array.from({ length: 13 }, (_, i) => `<line x1="${360 + (i - 6) * 40}" y1="${ROAD}" x2="${360 + (i - 6) * 260}" y2="${H}"/>`).join('')}${[0, 1, 2, 3, 4, 5].map((k) => `<line x1="0" x2="${W}" y1="${ROAD + 12 + k * k * 9}" y2="${ROAD + 12 + k * k * 9}"/>`).join('')}</g>`,
    fixedHtml: scan(0.18),
  },

  kinetic: {
    vars: v({ sky1: '#0b0b10', sky2: '#0b0b10', sun: 'transparent', cloud: 'transparent', mtn: 'url(#pSky)', b1: 'url(#pCity)', b2: 'url(#pCity2)', b3: 'url(#pCity)', roof: '#0b0b10', win: 'transparent', road: 'url(#pRua)', edge: '#D0FF00', lane: '#0b0b10', paint: 'url(#pMoto)', seat: 'url(#pMoto2)', engine: 'url(#pMoto2)', chrome: 'url(#pMoto2)', frame: '#FEFFFC', tire: '#FEFFFC', rim: '#a96bff', hub: '#FEFFFC', jacket: 'url(#pMoto2)', pants: '#a96bff', pants2: '#7a46c9', boot: '#FEFFFC', helmet: 'url(#pMoto)', visor: '#0b0b10', stripe: '#0b0b10', lamp: '#FEFFFC', beam: 'transparent', speed: '#D0FF00', ring: '#D0FF00', k0: '#D0FF00', k1: '#ff5c7a', k2: '#a96bff', k3: '#FEFFFC' }),
    defs: [['pSky', 'CÉU', '#1c1c26', 28], ['pCity', 'CIDADE', '#a96bff', 26], ['pCity2', 'PRÉDIO', '#ff5c7a', 26], ['pRua', 'RUA', '#3a3a4a', 40], ['pMoto', 'MOTO', '#D0FF00', 22], ['pMoto2', 'VRUM', '#FEFFFC', 18]]
      .map(([id, w, c, sz]) => `<pattern id="${id}" width="${Math.round(w.length * sz * 0.62 + sz)}" height="${Math.round(sz * 1.05)}" patternUnits="userSpaceOnUse"><text x="0" y="${Math.round(sz * 0.9)}" fill="${c}" font-family="Impact,'Arial Narrow',sans-serif" font-size="${sz}" font-weight="900">${w}</text></pattern>`).join(''),
    extraSky: `<rect width="${W}" height="${ROAD}" fill="url(#pSky)"/>`,
    overlayHtml: `<style>.w1{left:40px;top:120px;font:900 150px/1 Impact,sans-serif;color:#FEFFFC;animation:w1 ${T}s infinite}@keyframes w1{0%{opacity:0;transform:translateX(-80px)}6%,26%{opacity:1;transform:none}30%,100%{opacity:0}}
      .w2{left:60px;top:160px;font:900 170px/1 Impact,sans-serif;color:#D0FF00;transform-origin:50% 50%;animation:w2 ${T}s infinite}@keyframes w2{0%,31%{opacity:0;transform:rotate(-30deg) scale(.4)}38%,52%{opacity:1;transform:rotate(-6deg) scale(1)}55%,100%{opacity:0}}
      .w3{left:150px;top:300px;font:900 230px/1 Impact,sans-serif;color:#ff5c7a;animation:w3 ${T}s infinite}@keyframes w3{0%,54.9%{opacity:0;transform:scale(2.2)}57%{opacity:1;transform:scale(.95)}60%,78%{opacity:1;transform:scale(1)}82%,100%{opacity:0}}
      .w4{left:330px;top:140px;font:900 140px/1 Impact,sans-serif;color:#FEFFFC;animation:w4 ${T}s infinite}@keyframes w4{0%,82%{opacity:0;transform:translateX(-60px)}87%,97%{opacity:1;transform:none}100%{opacity:0}}</style>
      <div class="word w1">ACELERA</div><div class="word w2">VOA!</div><div class="word w3">BUM!</div><div class="word w4">FUI →</div>`,
  },

  iso: {
    vars: v({ sky1: '#ffd6b8', sky2: '#a9d2f5', mtn: '#9fd28a', cloud: '#ffffff', b1: '#f7b7c4', b2: '#ffe3a3', b3: '#c9b6e4', roof: '#ffffff', win: '#7fb3e0', road: '#7d8496', edge: '#8fd17a', lane: '#ffffff', paint: '#ff6b4a', jacket: '#3a86ff', helmet: '#ffd166' }),
    css: `#cam{perspective:1500px}#island{position:absolute;left:0;top:0;width:${W}px;height:${H}px;transform:translate(0,-40px) rotateX(24deg) rotateZ(-10deg) scale(.78);transform-origin:50% 60%;animation:isl ${T}s ease-in-out infinite}
      @keyframes isl{0%,100%{transform:translate(0,-40px) rotateX(24deg) rotateZ(-10deg) scale(.78)}50%{transform:translate(0,-56px) rotateX(24deg) rotateZ(-8deg) scale(.79)}}
      #island svg{border-radius:34px;box-shadow:0 0 0 14px #7cc46a}
      #island .soil{position:absolute;left:-14px;right:-14px;top:${H + 14}px;height:130px;background:linear-gradient(#9b6b43 0 40%,#7d5434 40% 70%,#6f747c 70%);clip-path:polygon(0 0,100% 0,92% 100%,8% 100%);border-radius:0 0 30px 30px}
      #isky{position:absolute;inset:0;background:linear-gradient(#ffd6b8,#a9d2f5)}`,
    wrapIsland: true,
  },

  riso: {
    fps: 15,
    vars: v({ sky1: '#f4ecd8', sky2: '#f4ecd8', sun: '#ff48b0', mtn: '#7fd3d4', cloud: '#f4ecd8', b1: '#00a5a8', b2: '#ff48b0', b3: '#3fc1c3', roof: '#ff48b0', win: '#f4ecd8', road: '#00a5a8', edge: '#ff48b0', lane: '#f4ecd8', paint: '#ff48b0', seat: '#00a5a8', engine: '#00a5a8', chrome: '#7fd3d4', frame: '#00a5a8', tire: '#0b6f72', rim: '#f4ecd8', hub: '#ff48b0', jacket: '#00a5a8', stripe: '#ff48b0', pants: '#0b6f72', pants2: '#0b6f72', boot: '#0b6f72', helmet: '#ff48b0', visor: '#0b6f72', lamp: '#f4ecd8', beam: 'transparent', speed: '#ff48b0', ring: '#ff48b0', k0: '#ff48b0', k1: '#00a5a8', k2: '#ff48b0', k3: '#00a5a8', dust: 'rgba(255,72,176,.4)' }),
    css: `#fg{mix-blend-mode:multiply}#fg .body{animation:bob .5s ease-in-out infinite,mis .2s steps(2) infinite}@keyframes mis{50%{transform:translate(3px,2px)}}`,
    overlayHtml: `<div style="position:absolute;inset:0;pointer-events:none;mix-blend-mode:multiply;opacity:.35;background-image:radial-gradient(circle,#ff48b0 1.6px,transparent 1.8px);background-size:7px 7px;transform:rotate(15deg) scale(1.5)"></div><div style="position:absolute;inset:0;pointer-events:none;mix-blend-mode:multiply;opacity:.3;background-image:radial-gradient(circle,#00a5a8 1.6px,transparent 1.8px);background-size:7px 7px;transform:rotate(75deg) scale(1.5)"></div>
      <div style="position:absolute;left:34px;top:60px;font:900 120px/0.9 Impact,sans-serif;color:#00a5a8;mix-blend-mode:multiply">PISTA<br><span style="color:#ff48b0">LIVRE</span></div>`,
    fixedHtml: grain(0.14),
  },

  shadow: {
    vars: v({ sky1: '#ffcf73', sky2: '#d9782a', sun: '#fff4cf', mtn: 'rgba(122,58,12,.45)', cloud: 'rgba(122,58,12,.25)', b1: '#8a4413', b2: '#7a3a0f', b3: '#934a16', roof: '#6b300b', win: '#ffd27a', road: '#5e2b0a', edge: '#4a2208', lane: '#7a3a0f', paint: '#0a0603', seat: '#0a0603', engine: '#0a0603', chrome: '#0a0603', frame: '#0a0603', tire: '#0a0603', rim: '#0a0603', hub: '#0a0603', fin: '#0a0603', jacket: '#0a0603', stripe: '#0a0603', pants: '#0a0603', pants2: '#0a0603', boot: '#0a0603', helmet: '#0a0603', visor: '#0a0603', hl: 'transparent', lamp: '#0a0603', beam: 'rgba(255,230,160,.18)', speed: 'rgba(10,6,3,.6)', ring: '#fff1c4', k0: '#0a0603', k1: '#0a0603', k2: '#3a1a06', k3: '#0a0603', dust: 'rgba(10,6,3,.35)' }),
    css: `#fg .body{filter:drop-shadow(10px 10px 6px rgba(40,15,0,.45))}#flick{position:absolute;inset:0;pointer-events:none;background:radial-gradient(circle at 50% 40%,rgba(255,220,140,.35),transparent 60%);animation:fk .4s steps(4) infinite}@keyframes fk{25%{opacity:.6}50%{opacity:1}75%{opacity:.75}}`,
    extraRider: `<line x1="150" y1="120" x2="120" y2="700" stroke="#0a0603" stroke-width="4"/><line x1="330" y1="150" x2="360" y2="700" stroke="#0a0603" stroke-width="4"/>`,
    overlayHtml: `<div id="flick"></div>`,
    overlaySvg: `<path d="M0 0 H${W} V120 Q${W / 2} 40 0 120 Z" fill="#0a0603"/><path d="M0 0 V${H} H40 V170 Q40 120 90 110 L0 110 Z M${W} 0 V${H} H${W - 40} V170 Q${W - 40} 120 ${W - 90} 110 L${W} 110 Z" fill="#0a0603"/>${Array.from({ length: 11 }, (_, i) => `<path d="M${40 + i * 64} 96 l-9 32 h18 z" fill="#0a0603"/><circle cx="${40 + i * 64}" cy="132" r="6" fill="#0a0603"/>`).join('')}<rect x="0" y="${H - 60}" width="${W}" height="60" fill="#0a0603"/>`,
  },

  chrome: {
    vars: v({ sky1: '#b98cff', sky2: '#ff8fcf', sun: 'url(#chr)', mtn: 'url(#chr2)', cloud: 'url(#chr)', b1: 'url(#chr2)', b2: 'url(#chr)', b3: 'url(#chr2)', roof: '#ffffff', win: 'rgba(255,255,255,.7)', road: '#c8b8e8', edge: '#ffffff', lane: '#ffffff', paint: 'url(#chr)', seat: '#2e3060', engine: 'url(#chr2)', chrome: 'url(#chr)', frame: '#9a8cc4', tire: '#5a4c80', rim: '#ffffff', hub: '#ffffff', jacket: 'url(#chr2)', stripe: '#ffffff', pants: '#8a7cb8', pants2: '#7a6ca8', boot: '#5a4c80', helmet: 'url(#chr)', visor: '#ff8fcf', speed: '#ffffff', ring: '#ff8fcf', k0: '#ffffff', k1: '#ffd6f0', k2: '#d9c9ff', k3: '#b6f0ff', dust: 'rgba(255,255,255,.6)' }),
    defs: `<linearGradient id="chr" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".3" stop-color="#9fb0ea"/><stop offset=".5" stop-color="#2e3060"/><stop offset=".64" stop-color="#ff8fd0"/><stop offset="1" stop-color="#ffffff"/></linearGradient><linearGradient id="chr2" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#eef0ff"/><stop offset=".5" stop-color="#6b72a8"/><stop offset="1" stop-color="#ffc9ea"/></linearGradient>${puffy('gloss', 0.9, 28, 0)}`,
    css: `#fg .bike>*,#fg .bld{filter:url(#gloss)}.spark{animation:tw 1s ease-in-out infinite;transform-box:fill-box;transform-origin:center}@keyframes tw{0%,100%{transform:scale(.2);opacity:0}50%{transform:scale(1);opacity:1}}`,
    overlaySvg: [[90, 220], [610, 160], [360, 120], [640, 560], [70, 640], [470, 300]].map(([x, y], i) => `<path class="spark" style="animation-delay:${-i * 0.17}s" d="M${x} ${y - 22} Q${x} ${y} ${x + 22} ${y} Q${x} ${y} ${x} ${y + 22} Q${x} ${y} ${x - 22} ${y} Q${x} ${y} ${x} ${y - 22}" fill="#fff"/>`).join(''),
  },

  game: {
    vars: v({ sky1: '#2b1a5e', sky2: '#ff8a3d', sun: '#ffd76a', mtn: '#a3577a', cloud: 'rgba(255,190,170,.8)', b1: '#f7b7c4', b2: '#b7f0d8', b3: '#fff1d6', roof: '#e7a2b5', win: '#38f9ff', road: '#3b3048', edge: '#ffd27a', lane: '#ffe9a8', paint: '#1e6fd9', jacket: '#3b2b2b', helmet: '#f5f5f5', visor: '#1b2a45', stripe: '#ff5fa2', pants: '#2e3a5a', speed: 'rgba(255,235,200,.8)', ring: '#ffd76a' }),
    defs: `<linearGradient id="skyG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1a5e"/><stop offset=".35" stop-color="#e0457b"/><stop offset=".7" stop-color="#ff8a3d"/><stop offset="1" stop-color="#ffc65c"/></linearGradient>`,
    extraSky: `<rect width="${W}" height="${ROAD}" fill="url(#skyG)"/><circle cx="540" cy="520" r="120" fill="#ffd76a" opacity=".9"/>`,
    sun: false,
    css: `#grade{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(0,140,160,.18),rgba(255,120,40,.18));mix-blend-mode:soft-light}
      .hud{position:absolute;font-family:'Arial Black',Arial,sans-serif;color:#fff;text-shadow:0 3px 0 #000,0 0 6px #000}
      .star{display:inline-block;width:34px;height:34px;margin-left:4px;background:#fff;clip-path:polygon(50% 0,61% 35%,98% 35%,68% 57%,79% 91%,50% 70%,21% 91%,32% 57%,2% 35%,39% 35%);opacity:.3;animation:st ${T}s steps(1) infinite}
      @keyframes st{0%{opacity:.3}100%{opacity:.3}}
      .sa{animation-name:st1}.sb{animation-name:st2}.sc{animation-name:st3}@keyframes st1{0%,60%{opacity:.3}61%,100%{opacity:1}}@keyframes st2{0%,68%{opacity:.3}69%,100%{opacity:1}}@keyframes st3{0%,76%{opacity:.3}77%,100%{opacity:1}}
      .bonus{left:50%;top:300px;transform:translateX(-50%);padding:14px 26px;background:rgba(0,0,0,.55);border:3px solid #ffd76a;font-size:34px;color:#ffd76a;text-align:center;opacity:0;animation:bn ${T}s infinite}@keyframes bn{0%,56%{opacity:0;transform:translateX(-50%) scale(.6)}60%,90%{opacity:1;transform:translateX(-50%) scale(1)}96%,100%{opacity:0}}`,
    extraCity: `<g fill="#120a18">${[[40, 900], [640, 910]].map(([x, y]) => `<path d="M${x} ${y} q10 -160 18 -230" stroke="#120a18" stroke-width="12" fill="none"/><g transform="translate(${x + 18} ${y - 230})"><path d="M0 0 q-60 -20 -110 20 q60 -10 110 0 M0 0 q70 -30 120 10 q-60 -8 -120 -10 M0 0 q-30 -50 -80 -60 q40 30 80 60 M0 0 q30 -60 90 -60 q-50 20 -90 60"/></g>`).join('')}</g>`,
    fixedHtml: `<div id="grade"></div><div class="hud" style="left:26px;bottom:40px;width:150px;height:150px;border-radius:50%;background:radial-gradient(circle,#2c4a3a,#14261d);border:5px solid #fff"><div style="position:absolute;left:62px;top:56px;width:0;height:0;border-left:13px solid transparent;border-right:13px solid transparent;border-bottom:34px solid #ffd34d"></div></div>
      <div class="hud" style="right:30px;top:40px;font-size:42px;color:#9dff8a">$ 004.250</div><div class="hud" style="right:26px;top:100px"><i class="star sa"></i><i class="star sb"></i><i class="star sc"></i><i class="star"></i><i class="star"></i></div>
      <div class="hud bonus">BÔNUS DE MANOBRA<br><span style="font-size:26px;color:#fff">SALTO PERFEITO +$500</span></div>${grain(0.06)}`,
  },

  blocks: {
    fps: 15,
    vars: v({ sky1: '#7ec8ff', sky2: '#cfeaff', sun: '#ffd500', mtn: '#9bd18e', cloud: '#ffffff', b1: '#e3000b', b2: '#006cb7', b3: '#ffd500', roof: '#f4f4f4', win: '#ffffff', road: '#00a650', edge: '#008a43', lane: '#f4f4f4', paint: '#e3000b', seat: '#1b1b1b', engine: '#6c6e68', chrome: '#a0a19f', frame: '#1b1b1b', tire: '#1b1b1b', rim: '#a0a19f', hub: '#ffd500', jacket: '#006cb7', stripe: '#ffd500', pants: '#1b1b1b', pants2: '#1b1b1b', boot: '#1b1b1b', helmet: '#ffd500', visor: '#1b1b1b', k0: '#e3000b', k1: '#006cb7', k2: '#ffd500', k3: '#00a650', speed: '#ffffff', ring: '#ffd500' }),
    defs: `<pattern id="studs" width="30" height="14" patternUnits="userSpaceOnUse"><rect x="5" y="0" width="20" height="10" rx="3" fill="rgba(255,255,255,.25)"/></pattern>${puffy('plastic', 0.8, 22, 0)}`,
    css: `#fg .bld,#fg .bike>*{filter:url(#plastic)}#fg .roof{fill:url(#studs)}.conf{rx:1}#tilt{position:absolute;inset:0;pointer-events:none;backdrop-filter:blur(5px);-webkit-mask:linear-gradient(#000 0,transparent 22%,transparent 78%,#000 100%);mask:linear-gradient(#000 0,transparent 22%,transparent 78%,#000 100%)}`,
    extraRoad: `<rect x="0" y="${ROAD + 30}" width="${W}" height="${H - ROAD}" fill="url(#studs)"/>`,
    fixedHtml: `<div id="tilt"></div>`,
  },

  chalk: {
    fps: 12,
    vars: v({ sky1: '#22402f', sky2: '#1d3828', sun: 'transparent', cloud: 'transparent', ring: '#ff9fc1', k0: '#ff9fc1', k1: '#ffe066', k2: '#9fd8ff', k3: '#ffffff', speed: '#ffffff' }),
    defs: [1, 2, 3].map((sd) => `<filter id="chalk${sd}"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="1" seed="${sd}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="4" result="d"/><feComposite in="d" in2="n" operator="arithmetic" k1="0" k2="1" k3="-.25" k4="0"/></filter>`).join(''),
    css: lineTheme('#f2f5ee', 3) + `#fg .bike *{stroke:#ffe066!important}#fg .helmet,#fg .visor{stroke:#ff9fc1!important}#fg .tire,#fg .rim,#fg .spoke{stroke:#9fd8ff!important}
      #fg{animation:boil .25s steps(1) infinite;filter:url(#chalk1)}@keyframes boil{0%{filter:url(#chalk1)}33%{filter:url(#chalk2)}66%{filter:url(#chalk3)}}
      .note{position:absolute;font-family:'Segoe Print','Comic Sans MS',cursive;color:#f2f5ee}`,
    extraSky: `<ellipse cx="200" cy="300" rx="190" ry="40" fill="rgba(255,255,255,.05)"/><ellipse cx="520" cy="760" rx="220" ry="50" fill="rgba(255,255,255,.04)"/><g fill="none" stroke="#ffe066" stroke-width="4" filter="url(#chalk2)"><circle cx="560" cy="300" r="60"/>${Array.from({ length: 10 }, (_, i) => { const a = i * 0.63; return `<line x1="${560 + Math.cos(a) * 78}" y1="${300 + Math.sin(a) * 78}" x2="${560 + Math.cos(a) * 104}" y2="${300 + Math.sin(a) * 104}"/>`; }).join('')}</g>`,
    overlayHtml: `<div class="note" style="left:40px;top:50px;font-size:46px;text-decoration:underline">Aula 1: o salto</div>
      <div class="note" style="left:60px;top:560px;font-size:34px">uiii! ↘</div>
      <div class="note" style="left:400px;top:820px;font-size:90px;color:#ff9fc1;font-weight:700;opacity:0;animation:bm ${T}s infinite">BUM!</div><style>@keyframes bm{0%,54.9%{opacity:0}56%,80%{opacity:1}84%,100%{opacity:0}}</style>`,
    fixedHtml: `<div style="position:absolute;left:0;right:0;bottom:0;height:56px;background:linear-gradient(#a0703f,#6e4a26);box-shadow:0 -6px 12px rgba(0,0,0,.4)"></div><div style="position:absolute;left:120px;bottom:40px;width:70px;height:16px;border-radius:8px;background:#fff"></div><div style="position:absolute;left:230px;bottom:40px;width:50px;height:16px;border-radius:8px;background:#ffe066"></div>`,
  },

  comic: {
    vars: v({ sky1: '#5ad1ff', sky2: '#5ad1ff', sun: '#ffe14d', mtn: '#7bd389', cloud: '#ffffff', b1: '#ff4d4d', b2: '#ffd23f', b3: '#3a86ff', roof: '#111111', win: '#fff6d8', road: '#6b6b6b', edge: '#111', lane: '#ffffff', paint: '#ff3b30', jacket: '#2a3cff', stripe: '#ffd23f', helmet: '#ffd23f', visor: '#111', pants: '#1f2a66', pants2: '#18204f', ring: '#111', k0: '#ffd23f', k1: '#ff3b30', k2: '#2a3cff', k3: '#ffffff', speed: '#111' }),
    defs: `<pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse"><circle cx="6" cy="6" r="2.6" fill="rgba(0,0,0,.35)"/></pattern>`,
    css: `#fg .bike>*:not(.beam),#fg .bld rect:not(.wins),#fg .mtn,#bg .cloud,#bg .sun{stroke:#111;stroke-width:6px;paint-order:stroke;stroke-linejoin:round}#fg .leg,#fg .leg-far,#fg .arm{filter:drop-shadow(0 0 0 #111) drop-shadow(3px 0 0 #111) drop-shadow(-3px 0 0 #111) drop-shadow(0 3px 0 #111)}
      .sfx{position:absolute;font:900 120px/1 Impact,'Arial Black',sans-serif;color:#ffd23f;-webkit-text-stroke:7px #111;paint-order:stroke fill;text-shadow:8px 8px 0 #111;opacity:0}`,
    extraCity: `${[0, 720].map((x0) => `<g class="scroll-mid"></g>`).join('')}`,
    extraRoad: `<rect x="0" y="${ROAD + 10}" width="${W}" height="${H - ROAD}" fill="url(#dots)"/>`,
    overlaySvg: `<g transform="translate(540 560)" style="opacity:0;animation:pw ${T}s infinite"><path d="M0 -150 L40 -60 L140 -110 L90 -20 L190 20 L80 50 L120 150 L20 80 L-30 170 L-50 70 L-160 110 L-90 20 L-190 -30 L-80 -60 L-110 -160 L-20 -80 Z" fill="#ffd23f" stroke="#ff3b30" stroke-width="10" stroke-linejoin="round"/><text x="-120" y="40" font-family="Impact,'Arial Black'" font-size="110" fill="#ff3b30" stroke="#111" stroke-width="5" paint-order="stroke">POW!</text></g><style>@keyframes pw{0%,54.9%{opacity:0;transform:translate(540px,560px) scale(.3)}57%{opacity:1;transform:translate(540px,560px) scale(1.1)}60%,80%{opacity:1;transform:translate(540px,560px) scale(1)}84%,100%{opacity:0}}</style>
      <rect x="10" y="10" width="${W - 20}" height="${H - 20}" fill="none" stroke="#111" stroke-width="16"/>`,
    overlayHtml: `<div style="position:absolute;left:34px;top:34px;padding:14px 20px;background:#fff36b;border:5px solid #111;font:900 30px 'Arial Black',sans-serif;color:#111">ENQUANTO ISSO…</div>
      <div class="sfx" style="left:40px;top:520px;transform:rotate(-12deg);animation:vu ${T}s infinite">VRUUM!</div><style>@keyframes vu{0%{opacity:0}5%,28%{opacity:1}32%,100%{opacity:0}}</style>`,
    fixedHtml: `<div style="position:absolute;inset:0;pointer-events:none;background:rgba(255,235,200,.12);mix-blend-mode:multiply"></div>`,
  },

  pixel: {
    fps: 15,
    vars: v({ sky1: '#2b1055', sky2: '#f7a35c', sun: '#ffec27', mtn: '#7e2553', cloud: '#ffccaa', b1: '#1d2b53', b2: '#29366f', b3: '#333c57', roof: '#5f574f', win: '#ffcd75', road: '#1a1c2c', edge: '#5f574f', lane: '#ffec27', paint: '#ff004d', seat: '#1d2b53', engine: '#5f574f', chrome: '#c2c3c7', frame: '#1d2b53', tire: '#000000', rim: '#c2c3c7', hub: '#ffec27', jacket: '#29adff', stripe: '#ffec27', pants: '#1d2b53', pants2: '#1d2b53', boot: '#000', helmet: '#fff1e8', visor: '#ff004d', lamp: '#ffec27', beam: 'transparent', speed: '#fff1e8', ring: '#ffec27', k0: '#ffec27', k1: '#ff004d', k2: '#29adff', k3: '#00e436', dust: '#c2c3c7' }),
    defs: `<filter id="pix" x="0" y="0" width="${W}" height="${H}" filterUnits="userSpaceOnUse"><feFlood x="5" y="5" height="1" width="1"/><feComposite width="10" height="10"/><feTile result="a"/><feComposite in="SourceGraphic" in2="a" operator="in"/><feMorphology operator="dilate" radius="5"/></filter>`,
    css: `#allpix{filter:url(#pix)}.px{position:absolute;font:700 34px/1 Consolas,monospace;color:#fff1e8;text-shadow:4px 4px 0 #000;letter-spacing:2px}`,
    groupAll: 'allpix',
    fixedHtml: `<div class="px" style="left:30px;top:36px">1UP 004250</div><div class="px" style="right:30px;top:36px;color:#ffec27">HI 99999</div>
      <div class="px" style="left:30px;bottom:40px;color:#ff004d;font-size:44px">♥ ♥ ♥</div>
      <div class="px" style="left:420px;top:720px;font-size:46px;color:#ffec27;opacity:0;animation:pk ${T}s steps(1) infinite">+1000!</div><style>@keyframes pk{0%,55%{opacity:0}56%,64%{opacity:1}65%,69%{opacity:0}70%,80%{opacity:1}81%,100%{opacity:0}}</style>${scan(0.12)}`,
  },

  ascii: {
    vars: v({ sky1: '#050505', sky2: '#0e0e0e', sun: '#7a7a7a', mtn: '#1a1a1a', cloud: '#262626', b1: '#3a3a3a', b2: '#303030', b3: '#444', roof: '#666', win: '#a8a8a8', road: '#111', edge: '#555', lane: '#888', paint: '#ffffff', seat: '#cfcfcf', engine: '#bdbdbd', chrome: '#ffffff', frame: '#e0e0e0', tire: '#e6e6e6', rim: '#ffffff', hub: '#fff', fin: '#888', jacket: '#d8d8d8', stripe: '#fff', pants: '#c0c0c0', pants2: '#a8a8a8', boot: '#bbb', helmet: '#ffffff', visor: '#777', lamp: '#fff', beam: 'rgba(255,255,255,.18)', speed: '#fff', ring: '#fff', k0: '#fff', k1: '#fff', k2: '#ddd', k3: '#fff', dust: 'rgba(255,255,255,.5)' }),
    defs: `<pattern id="asc" width="${W}" height="16" patternUnits="userSpaceOnUse"><text x="0" y="13" font-family="Consolas,monospace" font-size="15" font-weight="700" fill="#7dffa0" textLength="${W}" lengthAdjust="spacing">${"@#%&*+=-:.o%c@x#*=+@%&o:-.#@*x%=+c&@#".repeat(2).slice(0, 72).replace(/&/g, '&amp;')}</text></pattern>
      <pattern id="asc2" width="${W}" height="16" patternUnits="userSpaceOnUse"><text x="4" y="13" font-family="Consolas,monospace" font-size="15" font-weight="700" fill="#eaffea" textLength="${W - 8}" lengthAdjust="spacing">${"#@%&@#%&@#&%@#@%&#@&%@#%@&#@%&@#%&@#".repeat(2).slice(0, 72).replace(/&/g, '&amp;')}</text></pattern>
      <filter id="phos"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`,
    mask: (bg, fg) => `<mask id="mWorld" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}">${bg}${fg}</mask>
      <mask id="mBike" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#000"/><g style="--road:#000;--edge:#000;--lane:#000;--dust:transparent;--beam:transparent">${fg.replace(/class="scroll-slow"|class="scroll-mid"/g, 'style="display:none"')}</g></mask>
      <rect width="${W}" height="${H}" fill="#010a03"/><g filter="url(#phos)"><rect width="${W}" height="${H}" fill="url(#asc)" mask="url(#mWorld)"/><rect width="${W}" height="${H}" fill="url(#asc2)" mask="url(#mBike)"/></g>`,
    css: `#glitch{position:absolute;left:0;right:0;top:820px;height:60px;background:inherit;opacity:0;animation:gl ${T}s steps(1) infinite;backdrop-filter:hue-rotate(40deg);transform:translateX(18px)}@keyframes gl{0%,54.9%{opacity:0}55%,58%{opacity:1}59%,100%{opacity:0}}`,
    fixedHtml: `<div id="glitch"></div>${scan(0.32)}${vignette(0.85)}`,
  },
};
STY.flat.fixedHtml = '';

// ---------------- render ----------------
async function build(id) {
  const t = STY[id];
  let html = page(id, t);
  if (t.groupAll) html = html.replace(/(<\/defs>)([\s\S]*?)(<\/svg>)/, `$1<g id="${t.groupAll}">$2</g>$3`);
  if (t.wrapIsland) html = html.replace('<div id="cam" style="position:absolute;inset:0">', '<div id="isky"></div><div id="cam" style="position:absolute;inset:0"><div id="island">').replace('</div><div id="flash">', '<div class="soil"></div></div></div><div id="flash">');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katcod-estilo-'));
  const htmlFile = path.join(dir, id + '.html');
  fs.writeFileSync(htmlFile, html);
  const mp4 = path.join(dir, id + '.mp4');
  await motion.renderFrames(htmlFile, T, mp4, 20, 0.5, 2); // 360x640
  fs.mkdirSync(OUT, { recursive: true });
  // GIF leve (para enviar/compartilhar) e MP4 (o painel usa este: mesma cena, ~10x mais leve)
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf', 'fps=12,scale=180:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', '-loop', '0', path.join(OUT, id + '.gif')]);
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', mp4, '-vf', 'scale=320:-2:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', path.join(OUT, id + '.mp4')]);
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '0.4', '-i', mp4, '-frames:v', '1', '-vf', 'scale=240:-2:flags=lanczos', '-q:v', '3', path.join(OUT, id + '.jpg')]);
  if (process.env.KEEP) fs.copyFileSync(mp4, path.join(process.env.KEEP, id + '.mp4'));
  fs.rmSync(dir, { recursive: true, force: true });
}

(async () => {
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(STY).filter((k) => k !== 'flat' || true);
  for (const id of ids) {
    if (!STY[id]) { console.log('desconhecido', id); continue; }
    const t0 = Date.now();
    try { await build(id); console.log('ok', id, Math.round((Date.now() - t0) / 1000) + 's'); } catch (e) { console.log('ERRO', id, e.message); }
  }
})();

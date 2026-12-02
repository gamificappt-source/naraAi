// Gera as figuras dos 16 estilos de animação (web/estilos/<id>.svg).
// Mesma cena em todos (avião de papel sobre a cidade, aro no centro), só o estilo muda.
// Rodar: node install/gerar-estilos.js
const fs = require('fs');
const path = require('path');
const W = 180, H = 320;
const out = path.join(__dirname, '..', 'web', 'estilos');
fs.mkdirSync(out, { recursive: true });

// cidade: prédios fixos (x, largura, altura)
const B = [[0, 26, 70], [24, 22, 104], [44, 30, 82], [72, 20, 126], [90, 28, 92], [116, 24, 112], [138, 22, 76], [158, 22, 98]];
const GROUND = 268;
const city = (fill, stroke = 'none', sw = 0, win = null, extra = '') => B.map(([x, w, h]) => {
  let s = `<rect x="${x}" y="${GROUND - h}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`;
  if (win) for (let yy = GROUND - h + 8; yy < GROUND - 8; yy += 14) for (let xx = x + 5; xx < x + w - 6; xx += 8) if ((xx * 7 + yy) % 3) s += `<rect x="${xx}" y="${yy}" width="4" height="6" fill="${win}"/>`;
  return s;
}).join('');
const mountains = (fill, stroke = 'none', sw = 0) => `<path d="M0 ${GROUND - 60} L40 ${GROUND - 120} L80 ${GROUND - 70} L125 ${GROUND - 135} L180 ${GROUND - 75} L180 ${GROUND} L0 ${GROUND} Z" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
const plane = (fill, keel, stroke = 'none', sw = 0, x = 62, y = 150, s = 1) => `<g transform="translate(${x} ${y}) rotate(-24) scale(${s})"><path d="M0 0 L46 12 L0 24 L10 12 Z" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/><path d="M10 12 L46 12 L4 18 Z" fill="${keel}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round"/></g>`;
const hoop = (stroke, sw = 4, fill = 'none') => `<ellipse cx="112" cy="128" rx="20" ry="30" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
const trail = (c, r = 1.6) => [0, 1, 2, 3, 4].map((i) => `<circle cx="${50 - i * 10}" cy="${178 + i * 9}" r="${r}" fill="${c}"/>`).join('');
const confetti = (cols) => Array.from({ length: 14 }, (_, i) => { const a = i * 0.45, d = 26 + (i % 4) * 7; return `<rect x="${(112 + Math.cos(a) * d).toFixed(1)}" y="${(128 + Math.sin(a) * d * 1.2).toFixed(1)}" width="4" height="7" rx="1" fill="${cols[i % cols.length]}" transform="rotate(${i * 37} ${(112 + Math.cos(a) * d).toFixed(1)} ${(128 + Math.sin(a) * d * 1.2).toFixed(1)})"/>`; }).join('');
const birds = (c, sw = 1.6) => [[30, 70], [150, 92], [140, 60], [24, 110]].map(([x, y]) => `<path d="M${x - 6} ${y} Q${x - 3} ${y - 4} ${x} ${y} Q${x + 3} ${y - 4} ${x + 6} ${y}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linecap="round"/>`).join('');
const txt = (x, y, t, c, size = 14, font = 'Arial Black,Arial', extra = '') => `<text x="${x}" y="${y}" fill="${c}" font-family="${font}" font-size="${size}" ${/font-weight/.test(extra) ? "" : `font-weight="900"`} ${extra}>${t}</text>`;
const svg = (defs, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}"><defs>${defs}</defs>${body}</svg>`;
const lin = (id, stops, vertical = true) => `<linearGradient id="${id}" x1="0" y1="0" x2="${vertical ? 0 : 1}" y2="${vertical ? 1 : 0}">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;

const S = {};

S.ascii = () => {
  const ramp = '.:-=+*#%@';
  let rows = '';
  for (let r = 0; r < 32; r++) {
    let line = '';
    for (let c = 0; c < 22; c++) {
      const x = c * 8.2, y = r * 10;
      const b = B.find(([bx, w, h]) => x >= bx && x < bx + w && y > GROUND - h && y < GROUND);
      const inHoop = Math.abs(((x - 112) / 20) ** 2 + ((y - 128) / 30) ** 2 - 1) < 0.35;
      const inPlane = x > 55 && x < 105 && y > 130 && y < 165 && (y - 130) < (x - 55) * 0.7;
      const sun = (x - 130) ** 2 + (y - 60) ** 2 < 500;
      const k = inPlane ? 8 : inHoop ? 7 : sun ? 5 : b ? (((c + r) % 3) ? 3 : 6) : y > GROUND ? 2 : ((c * 13 + r * 7) % 17 === 0 ? 1 : -1);
      line += k < 0 ? ' ' : ramp[k];
    }
    rows += `<text x="2" y="${r * 10 + 9}" font-family="Consolas,monospace" font-size="10.5" fill="${r > 12 && r < 17 ? '#d8ffd8' : '#2bff6a'}" xml:space="preserve">${line.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
  }
  let scan = '';
  for (let y = 0; y < H; y += 3) scan += `<rect y="${y}" width="${W}" height="1" fill="#000" opacity=".35"/>`;
  return svg('<radialGradient id="v"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".85"/></radialGradient><filter id="g"><feGaussianBlur stdDeviation="1.2"/></filter>',
    `<rect width="${W}" height="${H}" fill="#020802"/><g filter="url(#g)" opacity=".7">${rows}</g>${rows}${scan}<rect width="${W}" height="${H}" fill="url(#v)"/>`);
};

S.clay = () => svg(lin('sk', [[0, '#ffd9b3'], [1, '#ffb38a']]) + '<filter id="lump"><feTurbulence type="fractalNoise" baseFrequency=".09" numOctaves="2"/><feDisplacementMap in="SourceGraphic" scale="3"/></filter><filter id="sh"><feDropShadow dx="2" dy="4" stdDeviation="3" flood-opacity=".3"/></filter>',
  `<rect width="${W}" height="${H}" fill="url(#sk)"/><circle cx="135" cy="70" r="24" fill="#ffcf5a" filter="url(#lump)"/>
  <g filter="url(#sh)"><g filter="url(#lump)">${mountains('#b9d7a8')}${B.map(([x, w, h], i) => `<rect x="${x + 1}" y="${GROUND - h}" width="${w - 2}" height="${h}" rx="7" fill="${['#f7b7c4', '#a8d8ea', '#ffe3a3', '#c9b6e4'][i % 4]}"/>`).join('')}
  <rect x="0" y="${GROUND - 4}" width="${W}" height="60" rx="10" fill="#8cc084"/></g></g>
  <g filter="url(#sh)"><ellipse cx="112" cy="128" rx="20" ry="30" fill="none" stroke="#ff9f43" stroke-width="7" filter="url(#lump)"/>${plane('#e8463c', '#b8302a', 'none', 0, 58, 150, 1.15)}</g>
  ${[[30, 72], [150, 94], [140, 58]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx="8" ry="6" fill="#4a90d9" filter="url(#lump)"/><circle cx="${x + 5}" cy="${y - 4}" r="4" fill="#4a90d9"/>`).join('')}`);

S.paper = () => svg('<filter id="ds"><feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#7a4a3a" flood-opacity=".35"/></filter><filter id="fib"><feTurbulence baseFrequency=".9" numOctaves="1"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 .06 0"/></filter>',
  `<rect width="${W}" height="${H}" fill="#ffd9c2"/><g filter="url(#ds)"><circle cx="135" cy="68" r="22" fill="#ffb26b"/><ellipse cx="40" cy="60" rx="26" ry="10" fill="#fff6ee"/></g>
  <g filter="url(#ds)">${mountains('#f4a7a0')}</g><g filter="url(#ds)">${city('#8fb9c9')}<rect y="${GROUND}" width="${W}" height="60" fill="#6e9fb3"/></g>
  <g filter="url(#ds)">${hoop('#ff7b6b', 6)}${plane('#ffffff', '#c9c9c9', 'none', 0, 58, 150, 1.15)}${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${100 + i * 9} ${96 + (i % 3) * 30} l3 7 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1z" fill="${['#ffd166', '#ef476f', '#06d6a0'][i % 3]}" transform="scale(.6) translate(${70 + i * 8} ${70})"/>`).join('')}</g>
  <rect width="${W}" height="${H}" filter="url(#fib)"/>`);

S.blueprint = () => {
  let grid = '';
  for (let x = 0; x <= W; x += 10) grid += `<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="#3d6fb8" stroke-width="${x % 50 ? .3 : .8}"/>`;
  for (let y = 0; y <= H; y += 10) grid += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#3d6fb8" stroke-width="${y % 50 ? .3 : .8}"/>`;
  return svg('', `<rect width="${W}" height="${H}" fill="#123d7a"/>${grid}<g fill="none" stroke="#eaf3ff" stroke-width="1.1">${mountains('none', '#eaf3ff', 1)}${city('none', '#eaf3ff', 1)}<circle cx="135" cy="66" r="18"/>${hoop('#eaf3ff', 1.2)}</g>
  ${plane('none', 'none', '#ffffff', 1.4, 58, 150, 1.1)}<path d="M20 230 Q60 170 112 128 T175 40" fill="none" stroke="#9cc3ff" stroke-width="1" stroke-dasharray="4 3"/>
  <path d="M86 96 h52 M86 92 v8 M138 92 v8" stroke="#eaf3ff" stroke-width=".8"/>${txt(100, 90, '⌀ 40', '#eaf3ff', 7, 'Consolas,monospace')}
  <path d="M48 138 h6 M48 138 v6 M110 176 h-6 M110 176 v-6" stroke="#ffd34d" stroke-width="1.2"/>${txt(50, 188, 'V 32 m/s', '#ffd34d', 6.5, 'Consolas,monospace')}
  <rect x="4" y="4" width="${W - 8}" height="${H - 8}" fill="none" stroke="#eaf3ff" stroke-width="1"/><rect x="7" y="7" width="${W - 14}" height="${H - 14}" fill="none" stroke="#eaf3ff" stroke-width=".5"/>
  <rect x="96" y="282" width="78" height="30" fill="#123d7a" stroke="#eaf3ff" stroke-width=".8"/>${txt(102, 295, 'FIG. 01', '#eaf3ff', 8, 'Consolas,monospace')}${txt(102, 306, 'TESTE DE VOO', '#eaf3ff', 6, 'Consolas,monospace')}`);
};

S.synthwave = () => {
  let grid = '';
  for (let i = 0; i < 9; i++) grid += `<line x1="${90 + (i - 4) * 8}" y1="${GROUND}" x2="${90 + (i - 4) * 60}" y2="${H}" stroke="#ff3cac" stroke-width="1"/>`;
  for (let k = 0; k < 6; k++) { const y = GROUND + 2 + k * k * 1.8; grid += `<line x1="0" y1="${y}" x2="${W}" y2="${y}" stroke="#ff3cac" stroke-width="1"/>`; }
  return svg(lin('sk', [[0, '#12002b'], [.7, '#4b0a6e'], [1, '#ff4fa3']]) + lin('sun', [[0, '#ffd23f'], [1, '#ff2e88']]) + '<filter id="gl"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter><clipPath id="sc"><rect y="0" width="180" height="95"/><rect y="99" width="180" height="5"/><rect y="108" width="180" height="4"/><rect y="116" width="180" height="3"/></clipPath>',
    `<rect width="${W}" height="${H}" fill="url(#sk)"/>${[[20, 30], [60, 18], [150, 40], [100, 12], [170, 80]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".9" fill="#fff"/>`).join('')}
    <circle cx="90" cy="100" r="40" fill="url(#sun)" clip-path="url(#sc)"/><rect y="${GROUND}" width="${W}" height="60" fill="#14001f"/><g filter="url(#gl)">${grid}${city('#0d0018', '#ff3cac', 1.2, '#38f9ff')}
    ${hoop('#ff3cac', 3)}${plane('#0d0018', '#0d0018', '#38f9ff', 1.6, 58, 150, 1.1)}${birds('#38f9ff')}</g>`);
};

S.kinetic = () => {
  const band = (y, word, col, size, dx) => `<text x="${dx}" y="${y}" fill="${col}" font-family="Impact,Arial Narrow,Arial Black" font-size="${size}" letter-spacing="1">${(word + ' ').repeat(8)}</text>`;
  let sky = ''; for (let i = 0; i < 10; i++) sky += band(14 + i * 13, 'SKY', '#2a2a3a', 13, i % 2 ? -10 : -30);
  let cityT = ''; for (let i = 0; i < 10; i++) cityT += band(GROUND - 125 + i * 13, 'CITY', '#ffb000', 13, i % 2 ? -4 : -20);
  return svg(`<clipPath id="cc">${B.map(([x, w, h]) => `<rect x="${x}" y="${GROUND - h}" width="${w - 2}" height="${h}"/>`).join('')}</clipPath>`,
    `<rect width="${W}" height="${H}" fill="#0b0b0f"/>${sky}<g clip-path="url(#cc)">${cityT}</g>${band(GROUND + 14, 'STREET', '#4ade80', 12, -8)}${band(GROUND + 30, 'STREET', '#4ade80', 12, -26)}
    ${hoop('#ff4d6d', 5)}${plane('#38bdf8', '#1d8fc4', 'none', 0, 58, 150, 1.1)}
    <text x="12" y="60" fill="#fefffc" font-family="Impact,Arial Black" font-size="34" transform="rotate(-6 12 60)">OLHA</text><text x="40" y="94" fill="#d0ff00" font-family="Impact,Arial Black" font-size="34" transform="rotate(-6 40 94)">PRA CIMA.</text>
    <text x="70" y="312" fill="#ff4d6d" font-family="Impact,Arial Black" font-size="30">BUM!</text>`);
};

S.iso = () => svg(lin('sk', [[0, '#ffd6b8'], [1, '#a9d2f5']]),
  `<rect width="${W}" height="${H}" fill="url(#sk)"/><g transform="translate(0 20)">
  <path d="M90 170 L170 210 L90 250 L10 210 Z" fill="#8fd17a"/><path d="M10 210 L90 250 L90 270 L10 230 Z" fill="#9b6b43"/><path d="M90 250 L170 210 L170 230 L90 270 Z" fill="#7d5434"/>
  <path d="M20 230 L90 266 L90 290 L40 262 Z" fill="#8a8f98"/><path d="M90 266 L160 230 L140 262 L90 290 Z" fill="#6f747c"/><path d="M90 290 L70 300 L60 285 Z" fill="#6f747c"/>
  <path d="M120 195 L150 210 L120 225" fill="none" stroke="#6ec6ff" stroke-width="6"/><path d="M150 210 L156 236" stroke="#6ec6ff" stroke-width="4"/>
  ${[[60, 190, 30, '#f7b7c4'], [88, 205, 44, '#ffe3a3'], [112, 190, 26, '#c9b6e4'], [70, 215, 18, '#a8d8ea']].map(([x, y, h, c]) => `<path d="M${x} ${y} l12 6 l0 -${h} l-12 -6 z" fill="${c}"/><path d="M${x + 12} ${y + 6} l12 -6 l0 -${h} l-12 6 z" fill="${c}" opacity=".75"/><path d="M${x} ${y - h} l12 -6 l12 6 l-12 6 z" fill="#fff" opacity=".85"/>`).join('')}
  ${[[40, 212], [140, 215], [50, 200]].map(([x, y]) => `<path d="M${x} ${y} l5 -14 l5 14 z" fill="#2e8b57"/>`).join('')}</g>
  ${hoop('#ff9f43', 4)}${plane('#ffffff', '#cfcfcf', '#555', .5, 58, 140, 1)}`);

S.riso = () => {
  const dots = (id, col, ang) => `<pattern id="${id}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(${ang})"><circle cx="2.5" cy="2.5" r="1.7" fill="${col}"/></pattern>`;
  return svg(dots('pk', '#ff48b0', 15) + dots('tl', '#00a5a8', 75) + '<filter id="gr"><feTurbulence baseFrequency=".8"/><feColorMatrix values="0 0 0 0 .5  0 0 0 0 .4  0 0 0 0 .3  0 0 0 .08 0"/></filter>',
    `<rect width="${W}" height="${H}" fill="#f4ecd8"/><g style="mix-blend-mode:multiply"><circle cx="132" cy="66" r="24" fill="url(#pk)"/>${mountains('url(#tl)')}<g>${city('url(#pk)')}</g><g transform="translate(2 1)">${city('url(#tl)')}</g>
    ${hoop('#ff48b0', 5)}<g transform="translate(1.5 1)">${plane('#00a5a8', '#00a5a8', 'none', 0, 58, 150, 1.1)}</g>${plane('#ff48b0', '#ff48b0', 'none', 0, 58, 150, 1.1)}</g>
    ${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<line x1="112" y1="128" x2="${112 + Math.cos(i * .8) * 46}" y2="${128 + Math.sin(i * .8) * 46}" stroke="#ff48b0" stroke-width="2"/>`).join('')}
    <text x="8" y="300" fill="#00a5a8" font-family="Impact,Arial Black" font-size="26" style="mix-blend-mode:multiply">PAPEL</text><text x="10" y="302" fill="#ff48b0" font-family="Impact,Arial Black" font-size="26" opacity=".8">PAPEL</text>
    <rect width="${W}" height="${H}" filter="url(#gr)"/>`);
};

S.shadow = () => svg('<radialGradient id="lamp" cx=".5" cy=".4" r=".75"><stop offset="0" stop-color="#ffcf73"/><stop offset=".6" stop-color="#e88a2a"/><stop offset="1" stop-color="#7a3a0c"/></radialGradient>',
  `<rect width="${W}" height="${H}" fill="url(#lamp)"/><circle cx="130" cy="70" r="18" fill="#fff4cf" opacity=".9"/>${mountains('#b5651d', 'none', 0).replace(/<path/, '<path opacity=".55"')}
  ${city('#8a4413', 'none', 0, '#ffd27a')}<rect y="${GROUND}" width="${W}" height="60" fill="#6b320c"/>
  <g transform="translate(3 3)" opacity=".35">${hoop('#000', 4)}${plane('#000', '#000', 'none', 0, 58, 150, 1.1)}</g>${hoop('#0a0603', 4)}${plane('#0a0603', '#0a0603', 'none', 0, 58, 150, 1.1)}
  <line x1="80" y1="166" x2="70" y2="320" stroke="#0a0603" stroke-width="1.4"/><line x1="112" y1="158" x2="118" y2="320" stroke="#0a0603" stroke-width="1.4"/>${birds('#0a0603', 2.2)}
  <path d="M0 0 H180 V28 Q90 6 0 28 Z" fill="#0a0603"/><path d="M0 0 V320 H10 V40 Q10 28 22 26 L0 26 Z M180 0 V320 H170 V40 Q170 28 158 26 L180 26 Z" fill="#0a0603"/>
  ${[20, 45, 70, 95, 120, 145, 165].map((x) => `<path d="M${x} 20 l-3 12 h6 z" fill="#0a0603"/>`).join('')}`);

S.chrome = () => svg(lin('bg', [[0, '#d9c6ff'], [1, '#ffc7e6']]) + lin('ch', [[0, '#ffffff'], [.35, '#c9d6ff'], [.5, '#7c8bb5'], [.62, '#ffd9f2'], [1, '#ffffff']]) + lin('ch2', [[0, '#f5f7ff'], [.5, '#a6b0d8'], [1, '#ffe0f4']], false),
  `<rect width="${W}" height="${H}" fill="url(#bg)"/>${B.map(([x, w, h]) => `<rect x="${x + 1}" y="${GROUND - h}" width="${w - 2}" height="${h}" rx="5" fill="url(#ch2)" stroke="#fff" stroke-width=".8"/>`).join('')}
  <ellipse cx="45" cy="64" rx="26" ry="13" fill="url(#ch)"/><ellipse cx="140" cy="52" rx="18" ry="10" fill="url(#ch)"/>
  <ellipse cx="112" cy="128" rx="20" ry="30" fill="none" stroke="url(#ch)" stroke-width="7"/>${plane('url(#ch)', 'url(#ch2)', '#ffffff', .8, 58, 150, 1.15)}
  ${[[30, 110], [150, 160], [100, 70], [160, 110]].map(([x, y]) => `<path d="M${x} ${y - 7} Q${x} ${y} ${x + 7} ${y} Q${x} ${y} ${x} ${y + 7} Q${x} ${y} ${x - 7} ${y} Q${x} ${y} ${x} ${y - 7}" fill="#fff"/>`).join('')}`);

S.game = () => svg(lin('sk', [[0, '#2b1a5e'], [.35, '#e0457b'], [.7, '#ff8a3d'], [1, '#ffc65c']]) + '<filter id="bl"><feGaussianBlur stdDeviation="1.6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>',
  `<rect width="${W}" height="${H}" fill="url(#sk)"/><circle cx="120" cy="150" r="26" fill="#ffd76a" opacity=".7"/>
  ${B.map(([x, w, h], i) => `<rect x="${x}" y="${GROUND - h}" width="${w - 1}" height="${h}" fill="${['#f7b7c4', '#b7f0d8', '#fff1d6', '#a9d8f5'][i % 4]}"/>`).join('')}<g filter="url(#bl)">${city('none', 'none', 0, '#38f9ff')}</g>
  <rect y="${GROUND}" width="${W}" height="60" fill="#2b2238"/><path d="M8 ${GROUND + 40} q4 -60 8 -80 M16 ${GROUND - 40} q-14 -4 -22 6 M16 ${GROUND - 40} q14 -6 24 2 M16 ${GROUND - 40} q-6 -12 -16 -14 M16 ${GROUND - 40} q8 -12 18 -10" stroke="#120a18" stroke-width="3" fill="none"/>
  ${hoop('#ff5fa2', 4)}${plane('#ffffff', '#d6d6d6', 'none', 0, 58, 150, 1.1)}
  <circle cx="30" cy="282" r="20" fill="#1c2a1f" stroke="#fff" stroke-width="2" opacity=".9"/><path d="M30 274 l4 10 h-8 z" fill="#ffd34d"/>
  ${txt(102, 22, '$ 004.250', '#9dff8a', 11, 'Arial Black')}${[0, 1, 2, 3, 4].map((i) => `<path d="M${118 + i * 12} 30 l2.4 5 5.4 .6 -4 3.7 1.1 5.3 -4.9 -2.7 -4.9 2.7 1.1 -5.3 -4 -3.7 5.4 -.6z" fill="${i < 3 ? '#fff' : 'none'}" stroke="#fff" stroke-width=".8"/>`).join('')}
  <rect x="38" y="196" width="104" height="26" fill="#000" opacity=".55"/>${txt(48, 214, 'BÔNUS DE MANOBRA', '#ffd34d', 9, 'Arial Black')}`);

S.blocks = () => {
  const brick = (x, y, w, h, c) => { let st = ''; for (let sx = x + 4; sx < x + w - 2; sx += 8) st += `<rect x="${sx}" y="${y - 3}" width="5" height="3" rx="1" fill="${c}" stroke="#0003" stroke-width=".5"/>`; return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.5" fill="${c}" stroke="#0002" stroke-width=".6"/><rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="2" fill="#fff" opacity=".35"/>${st}`; };
  const cols = ['#e3000b', '#006cb7', '#ffd500', '#00a650', '#ff7a00', '#f4f4f4'];
  return svg(lin('sk', [[0, '#7ec8ff'], [1, '#cfeaff']]) + '<filter id="ts"><feGaussianBlur stdDeviation="1.4"/></filter>',
    `<rect width="${W}" height="${H}" fill="url(#sk)"/>${brick(20, 50, 40, 10, '#ffffff')}${brick(28, 42, 24, 8, '#ffffff')}${brick(120, 70, 36, 9, '#ffffff')}
    ${B.map(([x, w, h], i) => brick(x + 1, GROUND - h, w - 2, h, cols[i % cols.length])).join('')}${brick(0, GROUND, 180, 52, '#00a650')}
    <ellipse cx="112" cy="128" rx="20" ry="30" fill="none" stroke="#ff7a00" stroke-width="6"/>${plane('#ffffff', '#d6d6d6', '#0002', .6, 58, 150, 1.15)}
    ${[[130, 100, '#e3000b'], [96, 92, '#006cb7'], [140, 150, '#ffd500'], [86, 120, '#00a650']].map(([x, y, c]) => brick(x, y, 8, 6, c)).join('')}
    <rect width="${W}" height="30" fill="url(#sk)" opacity=".5" filter="url(#ts)"/>`);
};

S.chalk = () => svg('<filter id="ck"><feTurbulence baseFrequency="1.2" numOctaves="1" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.6"/></filter>',
  `<rect width="${W}" height="${H}" fill="#24412f"/><ellipse cx="60" cy="230" rx="50" ry="14" fill="#ffffff" opacity=".05"/><ellipse cx="140" cy="80" rx="40" ry="10" fill="#ffffff" opacity=".04"/>
  <g filter="url(#ck)" fill="none" stroke-linecap="round">${mountains('none', '#e9f0e6', 1.3)}${city('none', '#e9f0e6', 1.3)}
  <circle cx="135" cy="62" r="14" stroke="#ffe066" stroke-width="1.6"/>${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `<line x1="${135 + Math.cos(i * .8) * 18}" y1="${62 + Math.sin(i * .8) * 18}" x2="${135 + Math.cos(i * .8) * 24}" y2="${62 + Math.sin(i * .8) * 24}" stroke="#ffe066" stroke-width="1.4"/>`).join('')}
  ${hoop('#ff8fb1', 1.8)}${plane('none', 'none', '#ffe066', 1.8, 58, 150, 1.1)}${birds('#8fd3ff', 1.4)}</g>
  ${txt(12, 26, 'Aula 1: o voo', '#e9f0e6', 12, 'Comic Sans MS,Segoe Print,cursive', 'font-weight="400"')}${txt(18, 210, 'uiii!', '#e9f0e6', 11, 'Comic Sans MS,Segoe Print,cursive', 'font-weight="400"')}
  ${txt(120, 112, 'BUM!', '#ff8fb1', 15, 'Comic Sans MS,Segoe Print,cursive')}<rect x="0" y="300" width="${W}" height="20" fill="#7a5230"/><rect x="40" y="298" width="16" height="4" rx="2" fill="#fff"/><rect x="70" y="298" width="12" height="4" rx="2" fill="#ffe066"/>`);

S.comic = () => svg('<pattern id="bd" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#000" opacity=".35"/></pattern>',
  `<rect width="${W}" height="${H}" fill="#fff6e0"/><rect x="6" y="6" width="168" height="308" fill="#5ad1ff" stroke="#000" stroke-width="4"/>
  <g stroke="#000" stroke-width="2">${mountains('#7bd389')}${B.map(([x, w, h], i) => `<rect x="${x + 6}" y="${GROUND - h}" width="${w - 3}" height="${h}" fill="${['#ff4d4d', '#ffd23f', '#3a86ff', '#ff8c42'][i % 4]}"/>`).join('')}</g>
  <g>${B.map(([x, w, h]) => `<rect x="${x + 6 + w * .55}" y="${GROUND - h}" width="${w * .4}" height="${h}" fill="url(#bd)"/>`).join('')}</g><rect x="6" y="${GROUND}" width="168" height="46" fill="#555" stroke="#000" stroke-width="2"/>
  <path d="M112 128 l10 -26 4 20 20 -14 -10 20 24 2 -22 10 16 16 -24 -6 0 24 -12 -20 -12 20 0 -24 -24 6 16 -16 -22 -10 24 -2 -10 -20 20 14 4 -20z" fill="#ffd23f" stroke="#e3000b" stroke-width="3" transform="translate(-6 -2) scale(1.05)"/>
  ${txt(86, 138, 'POW!', '#e3000b', 20, 'Impact,Arial Black', 'stroke="#000" stroke-width="1.2"')}${plane('#ffffff', '#cfcfcf', '#000', 2, 40, 170, 1.1)}
  <rect x="12" y="12" width="96" height="22" fill="#ffe66d" stroke="#000" stroke-width="2"/>${txt(17, 27, 'ENQUANTO ISSO…', '#000', 9, 'Arial Black')}${txt(18, 230, 'VUUSH!', '#fff', 15, 'Impact,Arial Black', 'stroke="#000" stroke-width="1.2" transform="rotate(-12 18 230)"')}`);

S.pixel = () => {
  const P = 6; let px = '';
  const sky = ['#2b1055', '#4a1a6b', '#7a2a7a', '#b8406f', '#e8685a', '#f7a35c'];
  for (let y = 0; y < GROUND; y += P) { const band = Math.min(5, Math.floor(y / 45)); const alt = Math.min(5, band + 1); for (let x = 0; x < W; x += P) px += `<rect x="${x}" y="${y}" width="${P}" height="${P}" fill="${((x / P + y / P) % 2 === 0 && (y % 45) > 30) ? sky[alt] : sky[band]}"/>`; }
  const q = (v) => Math.round(v / P) * P;
  B.forEach(([x, w, h], i) => { px += `<rect x="${q(x)}" y="${q(GROUND - h)}" width="${q(w)}" height="${q(h)}" fill="${['#1d2b53', '#29366f', '#333c57'][i % 3]}"/>`; for (let yy = q(GROUND - h) + P; yy < GROUND - P; yy += P * 2) for (let xx = q(x) + P; xx < q(x + w) - P; xx += P * 2) if ((xx + yy) % 3) px += `<rect x="${xx}" y="${yy}" width="${P}" height="${P}" fill="#ffcd75"/>`; });
  px += `<rect y="${q(GROUND)}" width="${W}" height="60" fill="#1a1c2c"/>`;
  [[72, 150], [78, 150], [84, 150], [90, 150], [96, 156], [78, 156], [84, 156], [90, 156], [84, 162], [72, 156]].forEach(([x, y]) => (px += `<rect x="${x}" y="${y - 12}" width="${P}" height="${P}" fill="#f4f4f4"/>`));
  [[108, 96], [114, 96], [102, 102], [120, 102], [102, 108], [120, 108], [102, 114], [120, 114], [102, 120], [120, 120], [108, 126], [114, 126]].forEach(([x, y]) => (px += `<rect x="${x}" y="${y + 6}" width="${P}" height="${P}" fill="#ff004d"/>`));
  [[24, 30], [140, 24], [90, 40], [160, 60]].forEach(([x, y]) => (px += `<rect x="${x}" y="${y}" width="3" height="3" fill="#fff"/>`));
  return svg('', `${px}${txt(8, 16, '1UP 004250', '#fff', 9, 'Consolas,monospace')}${txt(104, 16, 'HI 99999', '#ffec27', 9, 'Consolas,monospace')}
  ${[0, 1, 2].map((i) => `<path d="M${10 + i * 14} 296 h3 v-3 h3 v3 h3 v3 h3 v3 h-3 v3 h-3 v3 h-3 v-3 h-3 v-3 h-3 v-3 h3 z" fill="#ff004d"/>`).join('')}${txt(118, 92, '+1000!', '#ffec27', 10, 'Consolas,monospace')}`);
};

S.flat = () => svg('',
  `<rect width="${W}" height="${H}" fill="#ffd8b5"/><rect y="70" width="${W}" height="60" fill="#ffc69a"/><rect y="130" width="${W}" height="70" fill="#ffb48a"/>
  ${[30, 22, 14].map((r, i) => `<circle cx="132" cy="70" r="${r}" fill="${['#ffcf6e', '#ffb347', '#ff9933'][i]}"/>`).join('')}<path d="M18 60 h40 a10 10 0 0 0 -10 -12 a14 14 0 0 0 -24 2 a8 8 0 0 0 -6 10z" fill="#fff"/>
  ${mountains('#7a6fd6')}<path d="M125 ${GROUND - 135} L180 ${GROUND - 75} L180 ${GROUND} L125 ${GROUND}Z" fill="#6357c2"/>
  ${B.map(([x, w, h], i) => `<rect x="${x}" y="${GROUND - h}" width="${w * .6}" height="${h}" fill="${['#3a86ff', '#ff6b6b', '#2ec4b6', '#8338ec'][i % 4]}"/><rect x="${x + w * .6}" y="${GROUND - h}" width="${w * .4}" height="${h}" fill="${['#2a6ad6', '#d94f4f', '#22a094', '#6627c4'][i % 4]}"/>`).join('')}
  <rect y="${GROUND}" width="${W}" height="60" fill="#33415c"/>${[36, 26].map((r, i) => `<ellipse cx="112" cy="128" rx="${r * .6}" ry="${r}" fill="none" stroke="${['#ffbe0b', '#ff006e'][i]}" stroke-width="5"/>`).join('')}
  ${plane('#ffffff', '#d9d9e8', 'none', 0, 58, 150, 1.15)}<path d="M20 176 h24 M14 186 h22" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
  ${[[140, 96, '#2ec4b6'], [92, 88, '#ff006e'], [146, 150, '#ffbe0b'], [84, 118, '#8338ec']].map(([x, y, c], i) => i % 2 ? `<circle cx="${x}" cy="${y}" r="4" fill="${c}"/>` : `<rect x="${x}" y="${y}" width="10" height="4" rx="2" fill="${c}" transform="rotate(30 ${x} ${y})"/>`).join('')}`);

for (const [id, fn] of Object.entries(S)) fs.writeFileSync(path.join(out, id + '.svg'), fn());
console.log('ok', Object.keys(S).length, 'figuras em', out);

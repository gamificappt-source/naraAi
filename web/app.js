'use strict';
/* =====================================================================
   KatCod — painel. Vanilla JS, sem dependências.
   Rotas: #/painel  #/perfis  #/perfil/<id>/<aba>  #/anuncios  #/esteira  #/assistente  #/ajustes/<aba>
   ===================================================================== */

/* ---------- utilidades ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch (_) { return ''; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) {} }, del: (k) => { try { localStorage.removeItem(k); } catch (_) {} } };
let TOKEN = store.get('naraToken');
let S = null, VOICES = null, FONTLIB = [], DRAFT = null, SDRAFT = {}, dirty = false, saveFn = null;
const nf = (n) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString('pt-BR'));
const brl = (n) => (n == null || isNaN(n) ? '—' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const compact = (n) => (n == null || isNaN(n) ? '—' : Number(n) >= 10000 ? Number(n).toLocaleString('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }) : nf(n));
const getPath = (o, p) => p.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
function setPath(o, p, v) { const ks = p.split('.'); let x = o; ks.slice(0, -1).forEach((k) => (x = x[k] = x[k] || {})); x[ks[ks.length - 1]] = v; }
const fileUrl = (rel) => '/files/' + String(rel).split('\\').join('/').split('/').map(encodeURIComponent).join('/') + '?t=' + encodeURIComponent(TOKEN);
const refUrl = (name) => (name ? fileUrl('refs/' + name) : '');
const todayStr = () => new Date().toLocaleDateString('en-CA');
const fmtDT = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const fmtD = (d) => new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/* ---------- ícones (SVG de traço) ---------- */
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/>',
  scissors: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/>',
  megaphone: '<path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/>',
  ext: '<path d="M14 4h6v6M20 4 10 14"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  wave: '<path d="M3 12h2M7 8v8M11 5v14M15 8v8M19 11v2"/>',
  type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  wallet: '<path d="M20 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-4a2 2 0 0 0 0 4h4v3a1 1 0 0 1-1 1H5a2 2 0 0 1-2-2V5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 9.2-9.2M17 6l3 3M15 8l2 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  ig: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>',
  tt: '<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5"/><path d="M14 3c.5 2.8 2.4 4.6 5 5"/>',
  yt: '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>',
};
const LOGO_WORD = '<svg class="logo-word" viewBox="60 30 1120 280" fill="currentColor" aria-label="KatCod"><polygon points="203.04 81.12 162.72 162.07 123.95 163.01 124.88 98.18 67.49 98.18 65.94 296.39 122.39 296.39 123.32 219.78 155.27 218.84 194.67 303.84 245.85 279.33 208.01 198.68 254.23 107.17 203.04 81.12"/><path d="M374.28,74.29l-68.25-5.89-50.56,94.3,3.41,124.39,56.15-1.86-.93-41.88h50.56l3.41,42.81,56.46-3.41-7.44-117.57-42.81-90.89ZM312.55,186.58v-10.29l25.13-46.47,22.65,49.9.93,6.86h-48.7Z"/><polygon points="412.74 124.54 454.92 125.47 451.51 273.44 508.59 274.37 512 127.34 553.26 128.89 554.81 72.43 415.22 67.47 412.74 124.54"/><polygon points="693.78 133.23 689.75 75.84 570.32 85.15 570.32 279.33 692.23 281.82 693.78 225.36 627.4 223.81 627.4 138.19 693.78 133.23"/><path d="M709.29,293.6l157.89,1.55,20.16-214.35-174.95,1.24-3.1,211.56ZM768.23,138.81l57.39-.62-9.31,99.88-49.63-.93,1.55-98.33Z"/><path d="M1173.05,208.27c-4.68-5.02-13.87-3.35-17.98,1.76-10.91,15.94-22.16,31.56-43.56,33.26-6.85.54-14.08-.42-20.58-2.64-.18.22-.21.13-.08-.28-5.77-1.69-10.91-4.14-16.39-7.57l-2.87,27.7c28.49,13.6,56.77,8.94,79.58-12.34,9.34-8.72,17.03-18.69,22.34-30.38,1.39-3.05.82-6.72-.46-9.52Z"/><path d="M1076.53,157.04l-14.16-59.8c-4.73-19.96-9.87-39.44-16.63-58.71-.43-1.25-.3-2.39-1.12-3.41-3.18.36-5.72,3.03-7.04,5.85l-13.7,37.17c-2.42,6.25-6.84,11.9-13.3,14.19l-56.68,17.82c-6.31,1.86-13.2,2.06-18.99-1.37l-36.69-24.28c-3.33-.92-4.65.76-4.22,4.04,10.91,33.36,21.51,66.82,31.76,100.41,1.63,7.14,1.73,14.54.64,21.76l-14.87,88.59c-.1.41.2.74.86,1.02l2.64.23,144.14.03c3.08,0,5.75-1.88,6.05-5.03l4.78-46.81,7.48-71.52c.74-7.04.69-13.25-.94-20.16ZM966.79,193.96c-12.71,0-23.01-10.3-23.01-23.01s10.3-23.01,23.01-23.01,23.01,10.32,23.01,23.01-10.3,23.01-23.01,23.01ZM1030.33,175.81c-12.71,0-23.01-10.3-23.01-23.01s10.3-23.01,23.01-23.01,23.01,10.32,23.01,23.01-10.3,23.01-23.01,23.01Z"/><path d="M1107.92,120.13c10.71,8.75,26.03,8.29,36.35-1.11,6.39-5.82,9.81-14.07,9.83-22.73.02-7.88-2.69-15.4-8.04-21.18-11.26-12.18-30.18-12.09-41.28.1-11.65,12.8-10.35,33.91,3.13,44.92ZM1108.39,78.65c8.74-9.47,23.42-10.07,32.78-1.32,5.18,4.85,7.9,11.53,7.94,18.63.04,6.77-2.33,13.19-6.97,18.08-8.79,9.26-23.15,9.69-32.44.96-5.26-4.95-7.96-11.8-7.91-19.02.05-6.43,2.24-12.61,6.59-17.33Z"/><path d="M1119.67,112.76v-13.52c2.67,0,5.26-.07,7.85.08,2.44.14,3.97,1.93,4.2,4.26l.07,5.8c.01,1.16.16,2.24.44,3.38h6.39s-.38-1.56-.38-1.56c-1.16-4.77,1.41-11.41-4.48-15.16,2.93-1.8,4.24-3.77,4.23-7.13,0-4.09-2.27-7.54-6.08-9.09-1.89-.78-3.91-1.25-6.04-1.26l-12.34-.03v34.24s6.13-.02,6.13-.02ZM1125.56,84.01c1.24,0,2.52.22,3.65.53,1.59.54,2.36,1.75,2.63,3.39.34,2.01-.25,3.77-2.09,4.72-1.13.59-2.53,1.05-3.88,1.06l-6.2.04v-9.75s5.89,0,5.89,0Z"/></svg>';
const LOGO_CAT = '<svg class="logo-cat" viewBox="890 30 290 270" fill="currentColor" aria-hidden="true"><path d="M1173.05,208.27c-4.68-5.02-13.87-3.35-17.98,1.76-10.91,15.94-22.16,31.56-43.56,33.26-6.85.54-14.08-.42-20.58-2.64-.18.22-.21.13-.08-.28-5.77-1.69-10.91-4.14-16.39-7.57l-2.87,27.7c28.49,13.6,56.77,8.94,79.58-12.34,9.34-8.72,17.03-18.69,22.34-30.38,1.39-3.05.82-6.72-.46-9.52Z"/><path d="M1076.53,157.04l-14.16-59.8c-4.73-19.96-9.87-39.44-16.63-58.71-.43-1.25-.3-2.39-1.12-3.41-3.18.36-5.72,3.03-7.04,5.85l-13.7,37.17c-2.42,6.25-6.84,11.9-13.3,14.19l-56.68,17.82c-6.31,1.86-13.2,2.06-18.99-1.37l-36.69-24.28c-3.33-.92-4.65.76-4.22,4.04,10.91,33.36,21.51,66.82,31.76,100.41,1.63,7.14,1.73,14.54.64,21.76l-14.87,88.59c-.1.41.2.74.86,1.02l2.64.23,144.14.03c3.08,0,5.75-1.88,6.05-5.03l4.78-46.81,7.48-71.52c.74-7.04.69-13.25-.94-20.16ZM966.79,193.96c-12.71,0-23.01-10.3-23.01-23.01s10.3-23.01,23.01-23.01,23.01,10.32,23.01,23.01-10.3,23.01-23.01,23.01ZM1030.33,175.81c-12.71,0-23.01-10.3-23.01-23.01s10.3-23.01,23.01-23.01,23.01,10.32,23.01,23.01-10.3,23.01-23.01,23.01Z"/></svg>';
$$('[data-logo]').forEach((el) => (el.innerHTML = el.dataset.logo === 'cat' ? LOGO_CAT : LOGO_WORD));
const yEl = document.getElementById('year'); if (yEl) yEl.textContent = new Date().getFullYear();
const ic = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[n] || ''}</svg>`;
const STATUS = {
  queued: ['Na fila', ''], producing: ['Produzindo', 'info'], ready: ['Pronto', 'brand'], publishing: ['Postando', 'info'], done: ['Publicado', 'ok'],
  failed: ['Falhou', 'bad'], awaiting_approval: ['Aprovar', 'warn'], agendado: ['Agendado', ''], atrasado: ['Atrasado', 'warn'], perdido: ['Perdido', 'bad'],
  canceled: ['Cancelado', 'strike'], cancelado: ['Cancelado', 'strike'],
};
const TYPE = { video: 'Vídeo', carousel: 'Carrossel', image: 'Imagem', edit: 'Vídeo gravado' };
const statusBadge = (s) => { const [t, c] = STATUS[s] || [s, '']; return `<span class="badge ${c}"><i class="dot"></i>${esc(t)}</span>`; };
const netBadges = (n) => `<span class="row gap-4 nowrap"><span class="net ig ${n.instagram ? 'on' : ''}" title="Instagram">${ic('ig')}</span><span class="net tt ${n.tiktok ? 'on' : ''}" title="TikTok">${ic('tt')}</span><span class="net yt ${n.youtube ? 'on' : ''}" title="YouTube">${ic('yt')}</span></span>`;
const delta = (v, suffix = '') => (v == null ? '<span class="delta flat">—</span>' : `<span class="delta ${v > 0 ? 'up' : v < 0 ? 'down' : 'flat'}">${v > 0 ? '+' : ''}${nf(v)}${suffix}</span>`);
const avatar = (p, cls = '') => `<span class="avatar ${cls}">${p && (p.logoImage || p.logo) ? `<img src="${refUrl(p.logoImage || p.logo)}" alt="">` : esc(((p && p.name) || '?').trim()[0].toUpperCase())}</span>`;

/* ---------- avisos, janelas ---------- */
function toast(msg, bad = false) {
  const d = document.createElement('div');
  d.className = 'toast' + (bad ? ' bad' : '');
  d.innerHTML = ic(bad ? 'alert' : 'check', 'sm') + `<span>${esc(msg)}</span>`;
  $('#toasts').appendChild(d);
  setTimeout(() => d.remove(), bad ? 7000 : 3500);
}
function modal(html, wide = false) {
  closeModal();
  const m = document.createElement('div');
  m.className = 'modal'; m.id = 'modal';
  m.innerHTML = `<div class="card ${wide ? 'wide' : ''}">${html}</div>`;
  document.body.appendChild(m);
  m.addEventListener('mousedown', (e) => { if (e.target === m) closeModal(); });
  m.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) closeModal(); });
  return m;
}
function closeModal() { const m = $('#modal'); if (m) m.remove(); }
function ask(msg, yes = 'Confirmar', no = 'Cancelar', danger = false, detail = '') {
  return new Promise((resolve) => {
    modal(`<div class="card-b"><h3 class="h2">${esc(msg)}</h3>${detail ? `<p class="muted small" style="margin:8px 0 0">${detail}</p>` : ''}</div>
      <div class="card-f"><button class="btn" id="askNo">${esc(no)}</button><button class="btn ${danger ? 'danger' : 'pri'}" id="askYes">${esc(yes)}</button></div>`);
    const done = (v) => { closeModal(); resolve(v); };
    $('#askYes').onclick = () => done(true);
    $('#askNo').onclick = () => done(false);
  });
}
async function api(path, opts = {}) {
  const o = { method: opts.method || (opts.body !== undefined ? 'POST' : 'GET'), headers: { 'x-nara-token': TOKEN } };
  if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch(path, o);
  if (r.status === 401 && !path.startsWith('/api/login')) { logout(); throw new Error('Senha necessária'); }
  if (opts.raw) { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Erro ' + r.status); return r; }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Erro ' + r.status);
  return d;
}
async function busy(btn, fn) {
  const t = btn && btn.innerHTML;
  if (btn) { btn.disabled = true; btn.innerHTML = 'Aguarde…'; }
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = t; } }
}

/* ---------- login ---------- */
function logout() { TOKEN = ''; store.del('naraToken'); $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); }
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = $('#loginPass').value.trim();
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t }) });
    if (!r.ok) throw new Error('Senha errada');
    TOKEN = t; store.set('naraToken', t); start();
  } catch (err) { $('#loginErr').textContent = err.message; }
});
$('#logoutBtn').onclick = logout;

/* ---------- estado e navegação ---------- */
async function refresh() {
  S = await api('/api/state');
  const paused = S.settings.paused;
  const up = S.system.uptime;
  $('#runPill').className = 'runpill ' + (paused ? 'warn' : S.busy ? 'info' : '');
  $('#runTxt').textContent = paused ? 'Parado' : S.busy ? 'Produzindo' : 'Rodando';
  $('#runPill').title = paused ? 'Nada é produzido nem postado.' : `Ligado há ${Math.floor(up / 3600)} h ${String(Math.floor((up % 3600) / 60)).padStart(2, '0')} min`;
  $('#runBtn').textContent = paused ? 'Iniciar' : 'Parar';
  $('#runBtn').classList.toggle('pri', paused);
  renderNav();
  return S;
}
const NAV = [
  ['painel', 'Visão geral', 'home'], ['perfis', 'Perfis', 'users'], ['anuncios', 'Anúncios', 'megaphone'],
  ['esteira', 'Esteira', 'layers'], ['assistente', 'Assistente', 'chat'], ['ajustes', 'Ajustes', 'gear'],
];
function renderNav() {
  const { v } = route();
  const active = v === 'perfil' ? 'perfis' : v === 'conteudos' ? 'esteira' : v;
  const waiting = S ? S.jobs.filter((j) => j.status === 'awaiting_approval').length : 0;
  $('#nav').innerHTML = NAV.map(([k, t, i]) => `<a href="#/${k}" class="${active === k ? 'on' : ''}" title="${t}">${ic(i)}<span class="lbl">${t}</span>${k === 'esteira' && waiting ? `<span class="count">${waiting}</span>` : ''}</a>`).join('');
}
$('#runBtn').onclick = async () => {
  const stop = !S.settings.paused;
  if (!(await ask(stop ? 'Parar o KatCod?' : 'Iniciar o KatCod?', stop ? 'Parar' : 'Iniciar', 'Cancelar', stop,
    stop ? 'A agenda, a produção e as postagens param. O que estiver sendo produzido volta para a fila. O painel continua funcionando.' : 'Ele volta a produzir e postar com tudo que está configurado.'))) return;
  await busy($('#runBtn'), async () => { await api('/api/settings', { body: { paused: stop } }); toast(stop ? 'KatCod parado' : 'KatCod iniciado'); await refresh(); render(); });
};
function toggleMenu() {}

function route() {
  const h = location.hash.replace(/^#\/?/, '') || 'painel';
  const [path, qs] = h.split('?');
  const [v, id, tab] = path.split('/');
  return { v, id, tab, q: new URLSearchParams(qs || '') };
}
let lastHash = location.hash, skipHash = false;
window.addEventListener('hashchange', async () => {
  if (skipHash) { skipHash = false; return; }
  if (dirty) {
    const target = location.hash;
    skipHash = true; location.hash = lastHash;
    if (!(await ask('Sair sem salvar?', 'Sair sem salvar', 'Continuar editando', true, 'Você tem alterações que ainda não foram salvas.'))) return;
    setDirty(false); location.hash = target; return;
  }
  lastHash = location.hash;
  toggleMenu(false);
  render(); window.scrollTo(0, 0);
});
function setHeader(title, sub = '', actions = '') {
  $('#pageTitle').textContent = title;
  $('#pageSub').innerHTML = sub;
  $('#pageActions').innerHTML = actions;
  document.title = title + ' · KatCod';
}
function render() {
  const r = route();
  renderNav();
  if (r.v === 'gravacoes') { location.hash = S.profiles[0] ? `#/perfil/${S.profiles[0].id}/edicao` : '#/perfis'; return; }
  const views = { painel: viewPainel, esteira: viewEsteira, conteudos: viewEsteira, perfis: viewPerfis, perfil: () => viewPerfil(r.id, r.tab), anuncios: viewAnuncios, assistente: viewAssistente, ajustes: () => viewAjustes(r.id) };
  (views[r.v] || viewPainel)();
}
function setDirty(on, fn) { dirty = on; if (fn) saveFn = fn; $('#savebar').classList.toggle('show', on); }
$('#saveBtn').onclick = () => saveFn && busy($('#saveBtn'), saveFn);
$('#discardBtn').onclick = () => { setDirty(false); render(); };
const profById = (id) => S.profiles.find((p) => p.id === id);

/* ---------- gráficos (SVG, com rótulos de dados) ---------- */
const PCOL = ['#D0FF00', '#A45CFF', '#5EF2EC', '#FF8A3D', '#FF7AB6', '#FEFFFC'];
const pcolor = (i) => PCOL[i % PCOL.length];
const legendHtml = (series, extra = () => '') => `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}${extra(s)}</span>`).join('')}</div>`;

/** linhas: series = [{key, name, color}]; mostra o valor nos pontos marcados e no último */
function lineChart(rows, series, h = 250) {
  const pts = rows.filter((r) => series.some((s) => r[s.key] != null && r[s.key] !== 0));
  if (pts.length < 2) return `<div class="empty">${ic('trend')}<div>O gráfico aparece quando houver números de 2 dias. Clique em “Atualizar números”.</div></div>`;
  rows = pts;
  const W = 760, H = h, L = 52, R = 64, T = 26, B = 30;
  const vals = rows.flatMap((r) => series.map((s) => r[s.key]).filter((v) => v != null));
  let mn = Math.min(...vals), mx = Math.max(...vals);
  const pad = Math.max(1, (mx - mn) * 0.12); mn = Math.max(0, mn - pad); mx += pad;
  const x = (i) => L + (i / (rows.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (v - mn) / (mx - mn)) * (H - T - B);
  const step = Math.max(1, Math.ceil(rows.length / 7));
  const marked = (i) => i % step === 0 || i === rows.length - 1;
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img"><defs>${series.map((s, k) => `<linearGradient id="lg${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${s.color}" stop-opacity=".28"/><stop offset="1" stop-color="${s.color}" stop-opacity="0"/></linearGradient>`).join('')}</defs>`;
  for (let k = 0; k <= 3; k++) { const v = mn + (k / 3) * (mx - mn), yy = y(v); svg += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="rgba(255,255,255,.07)" stroke-dasharray="3 5"/><text x="${L - 10}" y="${yy + 4}" text-anchor="end">${compact(Math.round(v))}</text>`; }
  rows.forEach((r, i) => { if (marked(i)) svg += `<text class="axis" x="${x(i)}" y="${H - 8}" text-anchor="middle">${fmtD(r.date)}</text>`; });
  series.forEach((s, k) => {
    const p = rows.map((r, i) => (r[s.key] == null ? null : [x(i), y(r[s.key]), r[s.key], i])).filter(Boolean);
    if (!p.length) return;
    const d = p.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join(' ');
    if (series.length === 1) svg += `<path d="${d} L${p[p.length - 1][0]},${H - B} L${p[0][0]},${H - B}Z" fill="url(#lg${k})"/>`;
    svg += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" style="filter:drop-shadow(0 0 6px ${s.color}66)"/>`;
    p.forEach((q) => {
      if (!marked(q[3])) return;
      const last = q[3] === rows.length - 1;
      svg += `<circle cx="${q[0]}" cy="${q[1]}" r="${last ? 4.5 : 3}" fill="${last ? s.color : '#060608'}" stroke="${s.color}" stroke-width="2"><title>${esc(s.name)} · ${fmtD(rows[q[3]].date)}: ${nf(q[2])}</title></circle>`;
      const dy = series.length > 1 && k % 2 ? 18 : -10;
      svg += last ? `<text class="lbl" x="${q[0] + 9}" y="${q[1] + 4}" style="fill:${s.color}">${compact(q[2])}</text>` : `<text class="lbl" x="${q[0]}" y="${q[1] + dy}" text-anchor="middle">${compact(q[2])}</text>`;
    });
  });
  return svg + '</svg>';
}

/** barras agrupadas por dia: uma barrinha por série, com o valor em cima */
function groupedBars(rows, series, h = 250) {
  const W = 760, H = h, L = 44, R = 8, T = 22, B = 30;
  const mx = Math.max(1, ...rows.flatMap((r) => series.map((s) => r[s.key] || 0)));
  const gw = (W - L - R) / rows.length, inner = gw * 0.78, bw = inner / series.length;
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">`;
  for (let k = 0; k <= 3; k++) { const v = (k / 3) * mx, yy = T + (1 - k / 3) * (H - T - B); svg += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="rgba(255,255,255,.07)" stroke-dasharray="3 5"/><text x="${L - 8}" y="${yy + 4}" text-anchor="end">${compact(Math.round(v))}</text>`; }
  rows.forEach((r, i) => {
    const gx = L + i * gw + (gw - inner) / 2;
    series.forEach((s, k) => {
      const v = r[s.key] || 0, bh = (v / mx) * (H - T - B), xx = gx + k * bw;
      svg += `<rect x="${xx + 1}" y="${H - B - bh}" width="${Math.max(2, bw - 2)}" height="${Math.max(bh, v ? 2 : 0)}" rx="${Math.min(4, bw / 3)}" fill="${s.color}"><title>${esc(s.name)} · ${fmtD(r.date)}: ${nf(v)} curtidas</title></rect>`;
      if (v) svg += `<text class="lbl" x="${xx + bw / 2}" y="${H - B - bh - 5}" text-anchor="middle" style="font-size:${series.length > 2 ? 9 : 10.5}px">${compact(v)}</text>`;
    });
    svg += `<text class="axis" x="${L + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle">${fmtD(r.date)}</text>`;
  });
  return svg + '</svg>';
}

/** o que faz sucesso: curtidas médias por post de cada tipo, por perfil */
function typePerf(rows) {
  const has = rows.filter((r) => ['video', 'carousel', 'image'].some((k) => r[k].posts));
  if (!has.length) return `<div class="empty">${ic('heart')}<div>Aparece depois que os posts publicados tiverem curtidas medidas (atualizar números).</div></div>`;
  const mx = Math.max(1, ...has.flatMap((r) => ['video', 'carousel', 'image'].map((k) => r[k].avg || 0)));
  const K = [['video', 'Vídeo', '#D0FF00'], ['carousel', 'Carrossel', '#A45CFF'], ['image', 'Imagem', '#5EF2EC']];
  return `<div class="hbars">${has.map((r) => {
    const kinds = K.filter(([k]) => r[k].posts);
    const win = kinds.length > 1 ? kinds.reduce((a, b) => ((r[b[0]].avg || 0) > (r[a[0]].avg || 0) ? b : a)) : null;
    return `<div class="hbar-group"><div class="name">${esc(r.name)}${win ? `<span class="winner">${ic('trend', 'sm')}${win[1]} vence</span>` : ''}</div>
      ${kinds.map(([k, t, c]) => `<div class="hbar"><span>${t}</span><span class="track"><i style="width:${((r[k].avg || 0) / mx) * 100}%;background:${c}"></i></span><span class="v num">${nf(r[k].avg)} <small>curtidas/post · ${nf(r[k].posts)} post${r[k].posts > 1 ? 's' : ''}</small></span></div>`).join('')}</div>`;
  }).join('')}</div>`;
}
function postItem(t, i, mode) {
  return `<div class="li">${mode === 'best' ? `<span class="rank ${i === 0 ? 'gold' : ''}">${i + 1}</span>` : ''}${jobThumb({ files: t.files, type: t.type })}<div class="grow"><div class="t ellip">${esc(t.title || 'Sem título')}</div><div class="s ellip">${esc(t.profileName)} · ${TYPE[t.type] || ''} · ${t.postedAt ? fmtDT(t.postedAt) : ''}</div></div>
    <div class="r num" style="text-align:right"><b>${nf(t.likes)}</b> <span class="xs muted">curtidas</span><div class="xs muted">${nf(t.comments)} comentários</div></div></div>`;
}
const likesPerPost = (pid) => { const r = ((S.dash || {}).byType || []).find((x) => x.id === pid); if (!r) return null; const n = r.video.posts + r.carousel.posts + r.image.posts; return n ? Math.round((r.video.likes + r.carousel.likes + r.image.likes) / n) : null; };

/* =====================================================================
   VISÃO GERAL
   ===================================================================== */
function viewPainel() {
  const D = S.dash || {}, T = D.totals || {};
  const h = new Date().getHours();
  setHeader(h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite',
    new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }) + ' · visão geral dos seus perfis',
    `<button class="btn" id="bStats">${ic('refresh', 'sm')}Atualizar números</button><button class="btn pri" id="bNewContent">${ic('plus', 'sm')}Produzir agora</button>`);
  const A = S.ads || {};
  const kpi = (icn, tone, label, val, foot, cls = '') => `<div class="card kpi ${cls}"><div class="k-top"><span class="k-ic ${tone}">${ic(icn, 'sm')}</span>${label}</div><div class="k-val num">${val}</div><div class="k-foot">${foot}</div></div>`;
  const alerts = (D.alerts || []).map((a) => `<a class="note ${a.level === 'error' ? 'bad' : 'warn'}" href="${esc(a.link || '#')}">${ic(a.level === 'error' ? 'alert' : 'info')}<span>${esc(a.text)}</span></a>`).join('');
  const st = S.settings, anyNet = S.profiles.some((p) => p.instagram.accessToken || (p.tiktok || {}).refreshToken || p.youtube.refreshToken);
  const steps = [
    [S.system.claude, 'Claude ligado (chave de API ou assinatura)', '#/ajustes/integracoes'],
    [!!st.fishKey, 'Chave do Fish Audio (narração)', '#/ajustes/integracoes'],
    [!!st.groqKey, 'Chave do Groq (legendas e edição)', '#/ajustes/integracoes'],
    [S.profiles.length > 0, 'Criar o primeiro perfil', '#/perfis'],
    [anyNet, 'Conectar uma rede (Instagram, TikTok ou YouTube)', S.profiles[0] ? `#/perfil/${S.profiles[0].id}/redes` : '#/perfis'],
  ];
  const setup = steps.every((x) => x[0]) ? '' : `<div class="card glow-l mb-16"><div class="card-h"><div class="grow"><h3 class="h2">Primeiros passos</h3><p>${steps.filter((x) => x[0]).length} de ${steps.length} prontos</p></div></div><div class="card-b tight"><div class="list">${steps.map(([ok, t, href]) => `<a class="li" href="${href}"><span class="net ${ok ? 'okc' : ''}">${ic(ok ? 'check' : 'plus', 'sm')}</span><div class="grow"><div class="t" style="${ok ? 'color:var(--faint);text-decoration:line-through' : ''}">${t}</div></div></a>`).join('')}</div></div></div>`;
  const profs = D.profiles || [];
  const fSeries = profs.map((p, i) => ({ key: p.id, name: p.name, color: pcolor(i), total: p.total, delta7: p.delta7 }));
  const lSeries = profs.map((p, i) => ({ key: p.id, name: p.name, color: pcolor(i) }));
  const likes14 = (D.likesDaily || []).reduce((s, r) => s + lSeries.reduce((a, x) => a + (r[x.key] || 0), 0), 0);
  $('#view').innerHTML = `
    ${setup}
    ${S.settings.paused ? `<div class="note warn mb-16">${ic('pause')}<span><b>O KatCod está parado.</b> Nada é produzido nem postado até você clicar em Iniciar.</span></div>` : ''}
    ${alerts ? `<div class="stack mb-16" style="gap:8px">${alerts}</div>` : ''}
    <div class="kpis">
      ${kpi('users', 'v', 'Seguidores', compact(T.followers), `${delta(T.followers7)} em 7 dias`, 'hero')}
      ${kpi('heart', 'l', 'Curtidas', compact(D.likes30), 'posts dos últimos 30 dias')}
      ${kpi('check', '', 'Publicados hoje', `${nf(T.todayDone)}<small> / ${nf(T.todayTotal)}</small>`, 'da agenda de hoje')}
      ${kpi('layers', '', 'Na esteira', nf(T.queue), S.busy ? 'produzindo agora' : 'fila livre')}
      ${kpi('clock', '', 'Para aprovar', nf(T.waiting), T.waiting ? '<a href="#/esteira?f=awaiting_approval">aprovar agora</a>' : 'nada pendente')}
      ${kpi('wallet', '', 'Anúncios no mês', brl(A.monthSpend || 0), A.monthlyCap ? `de ${brl(A.monthlyCap)} · ${nf(A.active || 0)} ativos` : '<a href="#/ajustes/anuncios">definir teto</a>')}
    </div>
    <div class="grid dash-main mb-16">
      <div class="card glow-v"><div class="card-h"><div class="grow"><h3 class="h2">Crescimento de seguidores</h3><p>Uma linha por perfil · todas as redes somadas · últimos 30 dias</p></div></div>
        <div class="card-b">${legendHtml(fSeries, (s) => ` <b>${compact(s.total)}</b> ${delta(s.delta7)}`)}<div class="mt-12">${lineChart(D.followersByProfile || [], fSeries)}</div></div></div>
      <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Agenda de hoje</h3><p>${nf(T.todayDone)} de ${nf(T.todayTotal)} publicados · horário = hora de postar</p></div><a class="btn sm ghost" href="#/esteira">Esteira</a></div>
        <div class="card-b tight"><div class="list" style="max-height:330px;overflow:auto">${(S.today || []).map(slotRow).join('') || `<div class="empty">${ic('cal')}<div>Nada agendado para hoje.</div></div>`}</div></div></div>
    </div>
    <div class="grid dash-main mb-16">
      <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Curtidas por dia</h3><p>Curtidas dos posts publicados em cada dia, por perfil · ${nf(likes14)} nos últimos 14 dias</p></div></div>
        <div class="card-b">${legendHtml(lSeries)}<div class="mt-12">${likes14 ? groupedBars(D.likesDaily || [], lSeries) : `<div class="empty">${ic('heart')}<div>Sem curtidas medidas ainda. Os números chegam algumas horas depois de cada post.</div></div>`}</div></div></div>
      <div class="card glow-l"><div class="card-h"><div class="grow"><h3 class="h2">O que faz sucesso</h3><p>Média de curtidas por post · vídeo x carrossel · 30 dias</p></div></div>
        <div class="card-b">${typePerf(D.byType || [])}</div></div>
    </div>
    <div class="grid cols-2 mb-16">
      <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Mais curtidos</h3><p>Os 5 melhores dos últimos 30 dias</p></div><a class="btn sm ghost" href="#/anuncios">${ic('megaphone', 'sm')}Impulsionar</a></div>
        <div class="card-b tight"><div class="list">${(D.best || []).map((t, i) => postItem(t, i, 'best')).join('') || `<div class="empty">${ic('trend')}<div>Os números chegam depois das primeiras publicações.</div></div>`}</div></div></div>
      <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Menos curtidos</h3><p>O que não funcionou: evite repetir o formato</p></div></div>
        <div class="card-b tight"><div class="list">${(D.worst || []).map((t, i) => postItem(t, i, 'worst')).join('') || `<div class="empty">${ic('info')}<div>Aparece quando houver mais de 5 posts medidos.</div></div>`}</div></div></div>
    </div>
    <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Perfis</h3><p>Resumo de cada canal</p></div><a class="btn sm" href="#/perfis">Ver todos</a></div>
      <div class="tablewrap"><table class="table"><thead><tr><th>Perfil</th><th>Redes</th><th class="r">Seguidores</th><th class="r">7 dias</th><th class="r hide-sm">Posts 7 dias</th><th class="r hide-sm">Curtidas por post</th><th class="hide-sm">Próximo post</th></tr></thead>
      <tbody>${profs.map((p, i) => `<tr class="click" data-go="#/perfil/${esc(p.id)}"><td><div class="who"><span style="width:4px;height:30px;border-radius:3px;background:${pcolor(i)};flex:none"></span>${avatar(p)}<div class="ellip"><b>${esc(p.name)}</b><div class="xs muted ellip">${p.enabled ? esc(p.handle ? '@' + p.handle : p.niche || '') : 'Pausado'}</div></div></div></td>
        <td>${netBadges(p.networks)}</td><td class="r num"><b>${compact(p.total)}</b></td><td class="r">${delta(p.delta7)}</td><td class="r num hide-sm">${nf(p.posts7)}</td><td class="r num hide-sm">${nf(likesPerPost(p.id))}</td>
        <td class="hide-sm">${p.next ? `<span class="small">${esc(p.next.time)} · ${TYPE[p.next.type] || ''}</span>` : '<span class="faint small">—</span>'}</td></tr>`).join('') || `<tr><td colspan="7"><div class="empty">Nenhum perfil ainda. <a href="#/perfis">Criar o primeiro</a></div></td></tr>`}</tbody></table></div></div>`;
  bindRows();
  $('#bStats').onclick = (e) => busy(e.currentTarget, async () => { await api('/api/stats/refresh', { body: {} }); await refresh(); viewPainel(); toast('Números atualizados'); });
  $('#bNewContent').onclick = () => produceDialog();
}
function bindRows(root = document) { $$('[data-go]', root).forEach((r) => (r.onclick = () => (location.hash = r.dataset.go))); }

function slotRow(s) {
  const canEdit = s.key && !['done', 'publishing', 'cancelado', 'canceled', 'failed', 'perdido'].includes(s.status);
  return `<div class="li"><span class="time">${esc(s.time)}</span><div class="grow"><div class="t ellip">${esc(s.title || s.profile)}</div><div class="s ellip">${s.title ? esc(s.profile) + ' · ' : ''}${TYPE[s.type] || s.type}${s.edited ? ' · horário mudado hoje' : ''}</div></div>${statusBadge(s.status)}${canEdit ? `<button class="btn icon sm ghost" data-slotedit="${esc(s.key)}" title="Mudar horário ou tirar de hoje">${ic('edit', 'sm')}</button>` : ''}</div>`;
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-slotedit]'); if (!b) return;
  const s = (S.today || []).find((x) => x.key === b.dataset.slotedit); if (!s) return;
  modal(`<div class="card-h"><div class="grow"><h3 class="h2">Post das ${esc(s.time)}</h3><p>${esc(s.profile)} · ${TYPE[s.type] || s.type}</p></div><button class="btn icon sm ghost" data-close>${ic('x', 'sm')}</button></div>
    <div class="card-b stack"><label class="field"><span>Nova hora de postar (só hoje)</span><input type="time" id="slotT" value="${esc(s.time)}"><small>A produção começa antes (vídeo cerca de 1 h, carrossel 25 min). Para mudar todos os dias, use Perfil → Agenda.</small></label></div>
    <div class="card-f" style="justify-content:space-between"><button class="btn danger" id="slotSkip">Tirar de hoje</button><span class="row"><button class="btn" data-close>Cancelar</button><button class="btn pri" id="slotSave">Salvar</button></span></div>`);
  const go = (body, msg) => (ev) => busy(ev.currentTarget, async () => { await api('/api/schedule/slot', { body: { key: s.key, ...body } }); closeModal(); await refresh(); render(); toast(msg); });
  $('#slotSave').onclick = (ev) => go({ time: $('#slotT').value }, 'Horário mudado')(ev);
  $('#slotSkip').onclick = async (ev) => { if (await ask('Tirar este post da agenda de hoje?', 'Tirar de hoje', 'Voltar', true, 'Se já estiver sendo produzido, ele é cancelado.')) go({ skip: true }, 'Tirado da agenda de hoje')(ev); };
});

/* ---------- cartão de conteúdo ---------- */
function jobThumb(j) {
  const f = (j.files || [])[0];
  if (f && /\.(png|jpe?g|webp)$/i.test(f)) return `<span class="thumb" style="background-image:url('${fileUrl(f)}')"></span>`;
  if (f && /\.mp4$/i.test(f)) {
    const cap = f.replace(/[^\\/]+$/, 'capa.jpg');
    return `<span class="thumb" style="background-image:url('${fileUrl(cap)}')">${ic('play', 'sm')}</span>`;
  }
  return `<span class="thumb">${ic(j.type === 'carousel' ? 'copy' : j.type === 'edit' ? 'scissors' : 'film')}</span>`;
}
function jobRow(j, small = false) {
  const res = j.results || {}, m = j.metrics || {};
  const views = ['instagram', 'tiktok', 'youtube'].reduce((s, k) => s + ((m[k] && m[k].views) || 0), 0);
  const likes = ['instagram', 'tiktok', 'youtube'].reduce((s, k) => s + ((m[k] && m[k].likes) || 0), 0);
  const live = ['queued', 'producing', 'ready', 'awaiting_approval'].includes(j.status);
  const when = j.publishAt && !['done', 'failed', 'canceled'].includes(j.status) ? `<span class="badge brand">${ic('clock', 'sm')}posta ${esc(j.publishAt.slice(11))}${j.publishAt.slice(0, 10) !== todayStr() ? ' de ' + esc(j.publishAt.slice(8, 10) + '/' + j.publishAt.slice(5, 7)) : ''}</span>` : '';
  const links = [['instagram', 'ig', (res.instagram || {}).url || (res.instagram || {}).permalink], ['tiktok', 'tt', (res.tiktok || {}).url], ['youtube', 'yt', (res.youtube || {}).url]]
    .filter((x) => x[2]).map(([k, i, u]) => `<a class="btn icon sm ghost" target="_blank" href="${esc(u)}" title="Abrir no ${k}">${ic(i, 'sm')}</a>`).join('');
  if (small) return `<div class="job compact" data-id="${esc(j.id)}">${jobThumb(j)}<div style="min-width:0"><div class="t ellip">${esc(j.title || j.topic || 'Escolhendo tema…')}</div><div class="meta">${statusBadge(j.status)}<span class="ellip">${esc(j.profileName)} · ${fmtDT(j.createdAt)}</span></div></div></div>`;
  return `<div class="job" data-id="${esc(j.id)}">
    ${jobThumb(j)}
    <div style="min-width:0;cursor:pointer" data-act="toggle"><div class="t ellip">${esc(j.title || j.topic || 'Escolhendo tema…')}</div>
      <div class="meta">${statusBadge(j.status)}<span>${esc(j.profileName)}</span><span>·</span><span>${TYPE[j.type] || j.type}</span><span>·</span><span>${fmtDT(j.createdAt)}</span>${when}${views || likes ? `<span>·</span><span>${ic('eye', 'sm')} ${compact(views)}</span><span>${ic('heart', 'sm')} ${compact(likes)}</span>` : ''}</div></div>
    <div class="acts">
      ${j.status === 'awaiting_approval' ? `<button class="btn sm pri" data-act="approve">Aprovar e postar</button>` : ''}
      ${['failed', 'canceled'].includes(j.status) ? `<button class="btn sm" data-act="retry">${j.status === 'canceled' ? 'Produzir de novo' : 'Tentar de novo'}</button>` : ''}
      ${(j.files || []).length ? `<button class="btn icon sm ghost" data-act="view" title="Ver">${ic('eye', 'sm')}</button>` : ''}
      ${links}
      ${j.status === 'done' && res.instagram ? `<button class="btn icon sm ghost" data-act="boost" title="Impulsionar com anúncio">${ic('megaphone', 'sm')}</button>` : ''}
      ${live ? `<button class="btn icon sm ghost" data-act="time" title="Hora de postar">${ic('clock', 'sm')}</button><button class="btn icon sm ghost" data-act="cancel" title="Cancelar">${ic('x', 'sm')}</button>` : ''}
      <button class="btn icon sm ghost" data-act="del" title="Apagar">${ic('trash', 'sm')}</button>
    </div>
    ${j.error ? `<div class="err">${esc(j.error)}</div>` : ''}
    <div class="detail"><div class="mediabox"></div><div class="steps">${(j.steps || []).map(esc).join('\n')}${j.caption ? '\n\n— Legenda —\n' + esc(j.caption) : ''}</div></div>
  </div>`;
}
function bindJobs(root = document) {
  if (!root) return;
  $$('.job', root).forEach((el) => el.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const id = el.dataset.id, j = S.jobs.find((x) => x.id === id) || {}, act = b.dataset.act;
    if (act === 'toggle') return el.classList.toggle('open');
    if (act === 'view') {
      el.classList.add('open');
      const box = $('.mediabox', el);
      box.innerHTML = /\.mp4$/i.test(j.files[0]) ? `<div class="media"><video controls autoplay playsinline src="${fileUrl(j.files[0])}"></video></div>` : `<div class="media">${j.files.map((f) => `<img src="${fileUrl(f)}" loading="lazy" alt="">`).join('')}</div>`;
      return;
    }
    if (act === 'boost') return boostDialog(j);
    if (act === 'time') {
      modal(`<div class="card-h"><div class="grow"><h3 class="h2">Hora de postar</h3><p class="ellip">${esc(j.title || j.topic || TYPE[j.type])}</p></div><button class="btn icon sm ghost" data-close>${ic('x', 'sm')}</button></div>
        <div class="card-b"><label class="field"><span>Postar hoje às</span><input type="time" id="jobT" value="${esc((j.publishAt || '').slice(11))}"></label></div>
        <div class="card-f" style="justify-content:space-between"><button class="btn" id="jobNow">Assim que ficar pronto</button><button class="btn pri" id="jobSave">Salvar</button></div>`);
      const save = (v) => (ev) => busy(ev.currentTarget, async () => { await api(`/api/jobs/${id}/time`, { body: { publishAt: v() } }); closeModal(); await refresh(); render(); toast('Hora de postar mudada'); });
      $('#jobSave').onclick = save(() => $('#jobT').value);
      $('#jobNow').onclick = save(() => '');
      return;
    }
    if (act === 'cancel' && !(await ask('Cancelar este conteúdo?', 'Cancelar conteúdo', 'Voltar', true, j.status === 'producing' ? 'A produção para na próxima etapa e nada é postado.' : 'Ele não será postado.'))) return;
    if (act === 'del' && !(await ask('Apagar este conteúdo?', 'Apagar', 'Voltar', true, 'Os arquivos dele saem deste computador. O que já foi postado continua nas redes.'))) return;
    await busy(b, async () => {
      if (act === 'del') await api(`/api/jobs/${id}`, { method: 'DELETE' });
      else await api(`/api/jobs/${id}/${act}`, { body: {} });
      await refresh(); render();
      toast({ approve: 'Aprovado. Postando…', retry: 'Tentando de novo…', cancel: 'Cancelado', del: 'Apagado' }[act]);
    });
  }));
}
function produceDialog(profileId = '', type = 'video') {
  modal(`<div class="card-h"><div class="grow"><h3 class="h2">Produzir agora</h3><p>Um conteúdo extra, fora da agenda</p></div><button class="btn icon sm ghost" data-close>${ic('x', 'sm')}</button></div>
    <div class="card-b fields">
      <label class="field"><span>Perfil</span><select id="mkP">${S.profiles.map((p) => `<option value="${esc(p.id)}" ${p.id === profileId ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <div class="field"><span>Tipo</span><div class="seg" id="mkT">${[['video', 'Vídeo'], ['carousel', 'Carrossel'], ['image', 'Imagem']].map(([k, t]) => `<button type="button" data-k="${k}" class="${k === type ? 'on' : ''}">${t}</button>`).join('')}</div></div>
      <label class="field"><span>Tema (opcional)</span><input type="text" id="mkTopic" placeholder="Vazio = o KatCod escolhe pelo engajamento e pelas notícias"></label>
      <div class="note">${ic('info')}<span id="mkNote"></span></div>
    </div>
    <div class="card-f"><button class="btn" data-close>Cancelar</button><button class="btn pri" id="mkGo">Produzir</button></div>`);
  let t = type;
  const note = () => { const p = profById($('#mkP').value); $('#mkNote').textContent = p && p.autoPost ? 'Este perfil posta sozinho: sai assim que ficar pronto (respeitando 20 min do último post).' : 'Vai esperar sua aprovação na Esteira.'; };
  note(); $('#mkP').onchange = note;
  $$('#mkT button').forEach((b) => (b.onclick = () => { $$('#mkT button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); t = b.dataset.k; }));
  $('#mkGo').onclick = (ev) => busy(ev.currentTarget, async () => {
    if (dirty && saveFn) await saveFn();
    await api('/api/jobs', { body: { profileId: $('#mkP').value, type: t, topic: $('#mkTopic').value.trim() } });
    closeModal(); toast('Produção iniciada'); await refresh(); render();
  });
}

/* =====================================================================
   CONTEÚDOS
   ===================================================================== */
function viewEsteira() {
  const r = route();
  const f = r.q.get('f') || '';
  const pf = sessionStorage.getItem('jf') || '';
  setHeader('Esteira', 'Tudo que o KatCod produziu, está produzindo e vai postar', `<button class="btn pri" id="bNew">${ic('plus', 'sm')}Produzir</button>`);
  const groups = [['', 'Todos'], ['live', 'Em produção'], ['awaiting_approval', 'Para aprovar'], ['done', 'Publicados'], ['failed', 'Falhas']];
  const match = (j) => (!pf || j.profileId === pf) && (!f || (f === 'live' ? ['queued', 'producing', 'ready', 'publishing'].includes(j.status) : j.status === f));
  const list = S.jobs.filter(match);
  const count = (k) => S.jobs.filter((j) => (!pf || j.profileId === pf) && (!k || (k === 'live' ? ['queued', 'producing', 'ready', 'publishing'].includes(j.status) : j.status === k))).length;
  $('#view').innerHTML = `
    <div class="grid dash-main">
      <div class="card">
        <div class="card-h" style="flex-wrap:wrap"><div class="seg" id="fseg">${groups.map(([k, t]) => `<button data-f="${k}" class="${f === k ? 'on' : ''}">${t} <span class="faint">${count(k)}</span></button>`).join('')}</div><div class="grow"></div>
          <select id="pf" style="width:auto;min-width:180px"><option value="">Todos os perfis</option>${S.profiles.map((p) => `<option value="${esc(p.id)}" ${pf === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <div class="card-b tight" id="jobList">${list.map((j) => jobRow(j)).join('') || `<div class="empty">${ic('layers')}<div>Nada aqui.</div></div>`}</div>
      </div>
      <div class="card" style="align-self:start"><div class="card-h"><div class="grow"><h3 class="h2">Agenda de hoje</h3><p>Horário = hora de postar</p></div></div>
        <div class="card-b tight"><div class="list">${(S.today || []).filter((s) => !pf || s.profileId === pf).map(slotRow).join('') || `<div class="empty">${ic('cal')}<div>Nada agendado hoje.</div></div>`}</div></div></div>
    </div>`;
  $$('#fseg button').forEach((b) => (b.onclick = () => (location.hash = '#/esteira' + (b.dataset.f ? '?f=' + b.dataset.f : ''))));
  $('#pf').onchange = (e) => { sessionStorage.setItem('jf', e.target.value); viewEsteira(); };
  $('#bNew').onclick = () => produceDialog(pf);
  bindJobs($('#jobList'));
}

/* =====================================================================
   PERFIS
   ===================================================================== */
function viewPerfis() {
  setHeader('Perfis', 'Cada perfil é um canal com o próprio estilo, voz, agenda, edição de vídeo e redes', `<button class="btn pri" id="bNew">${ic('plus', 'sm')}Novo perfil</button>`);
  const dp = Object.fromEntries(((S.dash || {}).profiles || []).map((p) => [p.id, p]));
  $('#view').innerHTML = `<div class="pcards">${S.profiles.map((p) => {
    const d = dp[p.id] || { networks: {}, total: null, delta7: null, posts7: 0 };
    return `<div class="card pcard glow-v" data-go="#/perfil/${esc(p.id)}">
      <div class="top">${avatar(p, 'lg')}<div class="grow ellip" style="flex:1"><b style="font-size:15px">${esc(p.name)}</b><div class="small muted ellip">${esc(p.niche || 'Sem nicho definido')}</div></div>${p.enabled ? '<span class="badge ok"><i class="dot"></i>Ativo</span>' : '<span class="badge warn"><i class="dot"></i>Pausado</span>'}</div>
      <div class="stats"><div><b class="num">${compact(d.total)}</b><span>seguidores</span></div><div><b>${delta(d.delta7)}</b><span>em 7 dias</span></div><div><b class="num">${nf(likesPerPost(p.id))}</b><span>curtidas/post</span></div></div>
      <div class="foot">${netBadges(d.networks)}<span class="grow" style="flex:1"></span><span>${nf(p.videosPerDay)} vídeo/dia · ${nf(p.carouselsPerDay)} carrossel/dia</span></div>
    </div>`;
  }).join('')}<button class="card pcard new" id="bNew2">${ic('plus', 'lg')}<b>Novo perfil</b><span class="small">Instagram, TikTok e YouTube</span></button></div>`;
  bindRows();
  $('#bNew').onclick = newProfile; $('#bNew2').onclick = newProfile;
}
function newProfile() {
  modal(`<div class="card-h"><div class="grow"><h3 class="h2">Novo perfil</h3><p>Depois a IA organiza o resto a partir da sua descrição</p></div><button class="btn icon sm ghost" data-close>${ic('x', 'sm')}</button></div>
    <form id="npf"><div class="card-b fields">
      <label class="field"><span>Nome do perfil</span><input id="npName" type="text" placeholder="Ex.: Casos Reais" required></label>
      <label class="field"><span>Descreva o perfil com suas palavras (opcional)</span><textarea id="npDesc" placeholder="Ex.: perfil de ciência para crianças, explicando fenômenos da natureza com LEGO 3D, vídeos curtos e virais"></textarea><small>Se preencher, a IA já monta nicho, público, tom, prompts e estilo das imagens.</small></label>
    </div><div class="card-f"><button type="button" class="btn" data-close>Cancelar</button><button class="btn pri">Criar perfil</button></div></form>`);
  $('#npName').focus();
  $('#npf').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('#npf .btn.pri');
    await busy(btn, async () => {
      const r = await api('/api/profiles', { body: { name: $('#npName').value.trim() } });
      const desc = $('#npDesc').value.trim();
      if (desc.length > 15) { btn.innerHTML = 'Organizando com IA…'; await api(`/api/profiles/${r.profile.id}/organize`, { body: { description: desc } }); }
      closeModal(); await refresh(); location.hash = '#/perfil/' + r.profile.id;
    });
  };
}

/* =====================================================================
   PERFIL
   ===================================================================== */
const PTABS = [['geral', 'Resumo', 'home'], ['identidade', 'Identidade', 'user'], ['video', 'Vídeo', 'film'], ['imagens', 'Imagens', 'image'], ['voz', 'Voz', 'wave'],
  ['carrossel', 'Carrossel', 'copy'], ['edicao', 'Edição de vídeo', 'scissors'], ['agenda', 'Agenda', 'cal'], ['redes', 'Redes', 'link'], ['anuncios', 'Anúncios', 'megaphone']];
const YT_CATS = [['1', 'Filmes e animação'], ['10', 'Música'], ['15', 'Animais'], ['17', 'Esportes'], ['19', 'Viagens'], ['20', 'Jogos'], ['22', 'Pessoas e blogs'], ['23', 'Comédia'], ['24', 'Entretenimento'], ['25', 'Notícias e política'], ['26', 'Estilo e dicas'], ['27', 'Educação'], ['28', 'Ciência e tecnologia']];

function fld(label, f, type = 'text', x = {}) {
  const v = getPath(DRAFT, f);
  const help = x.help ? `<small>${x.help}</small>` : '';
  if (type === 'textarea') return `<label class="field">${label ? `<span>${label}</span>` : ''}<textarea data-f="${f}" class="${x.code ? 'code' : ''}" placeholder="${esc(x.ph || '')}" ${x.rows ? `rows="${x.rows}"` : ''}>${esc(v)}</textarea>${help}</label>`;
  if (type === 'select') return `<label class="field"><span>${label}</span><select data-f="${f}">${x.opts.map(([k, t]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>${help}</label>`;
  if (type === 'switch') return `<label class="switch"><span><b>${label}</b>${x.help ? `<small>${x.help}</small>` : ''}</span><input type="checkbox" data-f="${f}" ${v ? 'checked' : ''}></label>`;
  if (type === 'secret') return `<label class="field"><span>${label}</span><input type="text" class="secret" data-f="${f}" value="" placeholder="${esc(v || x.ph || '')}" autocomplete="off" spellcheck="false" readonly onfocus="this.removeAttribute('readonly')">${help}</label>`;
  return `<label class="field"><span>${label}</span><input type="${type}" data-f="${f}" value="${esc(v ?? '')}" placeholder="${esc(x.ph || '')}" ${type === 'number' ? `min="${x.min ?? 0}" max="${x.max ?? 999}"` : ''}>${help}</label>`;
}
const card = (title, sub, body, cls = '', act = '') => `<div class="card ${cls}"><div class="card-h"><div class="grow"><h3 class="h2">${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${act}</div><div class="card-b">${body}</div></div>`;

async function viewPerfil(id, tab = 'geral') {
  const p = profById(id);
  if (!p) { setHeader('Perfil'); $('#view').innerHTML = `<div class="empty">Perfil não encontrado. <a href="#/perfis">Voltar</a></div>`; return; }
  if (!PTABS.some((t) => t[0] === tab)) tab = 'geral';
  DRAFT = structuredClone(p);
  setHeader(p.name, `<a href="#/perfis">Perfis</a> / ${esc(p.name)}`,
    `<button class="btn" id="bOrg">${ic('spark', 'sm')}<span class="hide-sm">Organizar com IA</span></button><button class="btn pri" id="bMake">${ic('plus', 'sm')}Produzir agora</button>`);
  const d = ((S.dash || {}).profiles || []).find((x) => x.id === p.id) || { networks: {} };
  $('#view').innerHTML = `
    <div class="card phero">${avatar(p, 'xl')}
      <div class="grow"><div class="row">${p.enabled ? '<span class="badge ok"><i class="dot"></i>Ativo</span>' : `<span class="badge warn"><i class="dot"></i>Pausado${p.pausedUntil ? ' até ' + esc(fmtD(p.pausedUntil)) : ''}</span>`}${netBadges(d.networks)}</div>
        <div class="small muted mt-8 clamp2" title="Clique para ver tudo" onclick="this.classList.toggle('open')">${esc(p.niche || 'Sem nicho definido')}${p.audience ? ' · ' + esc(p.audience) : ''}</div>
        <div class="stats"><div><b class="num">${compact(d.total)}</b><span>seguidores</span></div><div><b>${delta(d.delta7)}</b><span>em 7 dias</span></div><div><b class="num">${nf(d.posts7)}</b><span>posts em 7 dias</span></div><div><b class="num">${nf(likesPerPost(p.id))}</b><span>curtidas por post</span></div><div><b class="num">${nf(p.videosPerDay)} + ${nf(p.carouselsPerDay)}</b><span>vídeos + carrosséis/dia</span></div></div></div>
      <div class="acts"><button class="btn ${p.enabled ? '' : 'pri'}" id="bPause">${ic(p.enabled ? 'pause' : 'play', 'sm')}${p.enabled ? 'Pausar perfil' : 'Retomar perfil'}</button><button class="btn icon danger" id="bDel" title="Excluir perfil">${ic('trash', 'sm')}</button></div></div>
    <nav class="tabs">${PTABS.map(([k, t, i]) => `<a href="#/perfil/${esc(p.id)}/${k}" class="${tab === k ? 'on' : ''}">${ic(i, 'sm')}${t}</a>`).join('')}</nav>
    <div id="pane"></div>`;
  $('#bOrg').onclick = () => organizeDialog(p);
  $('#bMake').onclick = () => produceDialog(p.id);
  $('#bDel').onclick = async () => {
    if (!(await ask(`Excluir o perfil “${p.name}”?`, 'Excluir perfil', 'Cancelar', true, 'As configurações dele serão apagadas. O que já foi postado continua nas redes.'))) return;
    await api('/api/profiles/' + p.id, { method: 'DELETE' }); setDirty(false); await refresh(); toast('Perfil excluído'); location.hash = '#/perfis';
  };
  $('#bPause').onclick = () => pauseDialog(p);
  const panes = { geral: paneGeral, identidade: paneIdentidade, video: paneVideo, imagens: paneImagens, voz: paneVoz, carrossel: paneCarrossel, edicao: paneEdicao, agenda: paneAgenda, redes: paneRedes, anuncios: paneAnuncios };
  await panes[tab](p, d);
  bindFields();
}
function bindFields() {
  const root = $('#pane');
  if (!root) return;
  const mark = () => setDirty(true, saveProfile);
  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.f) {
      if (el.dataset.f === '__topics') DRAFT.topics = el.value.split('\n').map((x) => x.trim()).filter(Boolean);
      else if (el.type === 'checkbox') setPath(DRAFT, el.dataset.f, el.checked);
      else if (el.type === 'number') setPath(DRAFT, el.dataset.f, Number(el.value));
      else setPath(DRAFT, el.dataset.f, el.value);
      mark();
    } else if (el.id === 'durMin' || el.id === 'durSec') {
      DRAFT.videoSeconds = Math.max(10, (Number($('#durMin').value) || 0) * 60 + (Number($('#durSec').value) || 0)); mark();
    }
  });
  root.addEventListener('change', (e) => { if (e.target.dataset.f && (e.target.type === 'checkbox' || e.target.tagName === 'SELECT')) e.target.dispatchEvent(new Event('input', { bubbles: true })); });
}
async function saveProfile() {
  const body = structuredClone(DRAFT);
  if (body.instagram && (!body.instagram.accessToken || body.instagram.accessToken.includes('••'))) delete body.instagram.accessToken;
  else if (body.instagram) { const o = profById(body.id); if (o && String(o.instagram.userId || '') === String(body.instagram.userId || '')) body.instagram.userId = ''; }
  if (body.ads && (!body.ads.accessToken || body.ads.accessToken.includes('••'))) delete body.ads.accessToken;
  if (body.youtube) delete body.youtube.refreshToken;
  if (body.tiktok) { delete body.tiktok.refreshToken; delete body.tiktok.accessToken; }
  await api('/api/profiles', { body });
  setDirty(false); await refresh(); toast('Perfil salvo'); render();
}
function pauseDialog(p) {
  if (!p.enabled) return busy($('#bPause'), async () => { await api('/api/profiles', { body: { id: p.id, enabled: true, pausedUntil: '' } }); toast(`${p.name} voltou a produzir`); await refresh(); render(); });
  modal(`<div class="card-h"><div class="grow"><h3 class="h2">Pausar ${esc(p.name)}</h3><p>Só este perfil para. O KatCod e os outros perfis continuam.</p></div><button class="btn icon sm ghost" data-close>${ic('x', 'sm')}</button></div>
    <div class="card-b"><label class="field"><span>Voltar sozinho em (opcional)</span><input type="date" id="pauseUntil" min="${todayStr()}"><small>Vazio = fica pausado até você retomar.</small></label></div>
    <div class="card-f"><button class="btn" data-close>Cancelar</button><button class="btn pri" id="pauseGo">Pausar</button></div>`);
  $('#pauseGo').onclick = (ev) => busy(ev.currentTarget, async () => { const until = $('#pauseUntil').value || ''; await api('/api/profiles', { body: { id: p.id, enabled: false, pausedUntil: until } }); closeModal(); toast('Perfil pausado'); await refresh(); render(); });
}
function organizeDialog(p) {
  modal(`<div class="card-h"><div class="grow"><h3 class="h2">Organizar com IA</h3><p>Descreva o perfil do seu jeito. A IA preenche nicho, público, tom, o que evitar, estilo das imagens e os prompts.</p></div><button class="btn icon sm ghost" data-close>${ic('x', 'sm')}</button></div>
    <div class="card-b fields"><textarea id="orgText" rows="7" placeholder="Ex.: ciência para crianças, explicando fenômenos da natureza e elementos (o que é o zinco, como se faz a gasolina), tudo em LEGO 3D de qualidade, vídeos curtos que prendem a atenção">${esc(p.ownerBrief || '')}</textarea>
      <div class="note">${ic('info')}<span>O que você escrever vale como regra principal. Os temas antigos são trocados por novos. Leva uns 20 segundos.</span></div></div>
    <div class="card-f"><button class="btn" data-close>Cancelar</button><button class="btn pri" id="orgGo">${ic('spark', 'sm')}Organizar</button></div>`, true);
  $('#orgGo').onclick = (ev) => busy(ev.currentTarget, async () => {
    const description = $('#orgText').value.trim();
    if (description.length < 15) throw new Error('Escreva um pouco mais sobre o perfil');
    if (dirty) await saveProfile();
    const r = await api(`/api/profiles/${p.id}/organize`, { body: { description } });
    closeModal(); await refresh(); render(); toast('Perfil organizado: ' + (r.resumo || '').slice(0, 120));
  });
}

/* ---------- abas do perfil ---------- */
function latestStats(pid) { const h = S.statsHistory || {}; for (const d of Object.keys(h).sort().reverse()) if (h[d][pid]) return h[d][pid]; return {}; }
function paneGeral(p, d) {
  const L = latestStats(p.id);
  const ig = L.instagram || {}, tt = L.tiktok || {}, yt = L.youtube || {};
  const hist = S.statsHistory || {};
  const rows = Object.keys(hist).sort().slice(-30).map((date) => { const x = hist[date][p.id] || {}; return { date, total: (x.instagram ? x.instagram.followers : 0) + (x.tiktok ? x.tiktok.followers : 0) + (x.youtube ? x.youtube.followers : 0) }; }).filter((r) => r.total);
  const slots = (S.today || []).filter((s) => s.profileId === p.id);
  const jobs = S.jobs.filter((j) => j.profileId === p.id).slice(0, 8);
  const kpi = (icn, label, val, foot) => `<div class="card kpi"><div class="k-top"><span class="k-ic">${ic(icn, 'sm')}</span>${label}</div><div class="k-val num">${val}</div><div class="k-foot">${foot}</div></div>`;
  $('#pane').innerHTML = `
    ${(d.errors || []).map((e) => `<div class="note bad mb-16">${ic('alert')}<span>${esc(e.slice(0, 220))}</span></div>`).join('')}
    <div class="kpis">
      ${kpi('ig', 'Instagram', compact(ig.followers), ig.posts != null ? `${nf(ig.posts)} posts` : 'não conectado')}
      ${kpi('tt', 'TikTok', compact(tt.followers), tt.likes != null ? `${compact(tt.likes)} curtidas` : 'não conectado')}
      ${kpi('yt', 'YouTube', compact(yt.followers), yt.posts != null ? `${nf(yt.posts)} vídeos` : 'não conectado')}
      ${kpi('trend', '7 dias', delta(d.delta7), 'seguidores')}
      ${kpi('heart', 'Curtidas por post', nf(likesPerPost(p.id) ?? ig.avgLikes), 'média dos últimos 30 dias')}
    </div>
    <div class="grid dash-main">
      <div class="stack gap-16">
        ${card('Crescimento de seguidores', 'Todas as redes somadas · 30 dias', lineChart(rows, [{ key: 'total', name: p.name, color: '#D0FF00' }]), 'glow-v', `<button class="btn sm" id="bRefStats">${ic('refresh', 'sm')}Atualizar</button>`)}
        ${card('O que faz sucesso neste perfil', 'Média de curtidas por post · 30 dias', typePerf(((S.dash || {}).byType || []).filter((x) => x.id === p.id)))}
        <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Esteira deste perfil</h3><p>Produzindo agora e últimos</p></div><a class="btn sm ghost" href="#/esteira">Ver tudo</a></div><div class="card-b tight" id="pJobs">${jobs.map((j) => jobRow(j)).join('') || '<div class="empty">Nada ainda.</div>'}</div></div>
      </div>
      <div class="stack gap-16">
        <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Hoje</h3><p>${p.enabled ? `${slots.length} post(s)` : 'Perfil pausado'}</p></div></div><div class="card-b tight"><div class="list">${slots.map(slotRow).join('') || '<div class="empty">Nada para hoje.</div>'}</div></div></div>
        ${card('Pedir imagem por IA', 'Usa o estilo de imagem deste perfil', `<div class="stack"><textarea id="aiP" rows="3" placeholder="O que a imagem deve mostrar"></textarea>
          <div class="row nowrap"><select id="aiF"><option value="story">Vertical (Reels)</option><option value="feed">Feed (4:5)</option></select><button class="btn pri" id="bAi">Gerar</button></div><div class="thumbs" id="aiOut"></div></div>`)}
      </div>
    </div>`;
  bindJobs($('#pJobs'));
  $('#bRefStats').onclick = (e) => busy(e.currentTarget, async () => { await api(`/api/profiles/${p.id}/stats`, { body: {} }); await refresh(); render(); toast('Números atualizados'); });
  $('#bAi').onclick = (e) => busy(e.currentTarget, async () => {
    const prompt = $('#aiP').value.trim(); if (!prompt) throw new Error('Escreva o que a imagem deve mostrar');
    const r = await api('/api/ai-image', { body: { prompt, profileId: p.id, format: $('#aiF').value } });
    const u = fileUrl(r.url.replace(/^\/files\//, ''));
    $('#aiOut').insertAdjacentHTML('afterbegin', `<a class="tile" href="${u}" target="_blank"><img src="${u}" alt=""></a>`);
  });
}
async function paneIdentidade(p) {
  $('#pane').innerHTML = `<div class="grid cols-2">
    ${card('Quem é este perfil', 'A IA de temas e roteiros segue estes campos', `<div class="fields">
      ${fld('Nome', 'name')}${fld('Nicho / assunto', 'niche', 'text', { ph: 'Ex.: crimes reais, ciência para crianças' })}
      ${fld('Público', 'audience', 'text', { ph: 'Ex.: adultos 18–40 que gostam de investigação' })}${fld('Tom do conteúdo', 'tone')}
      ${fld('Evitar', 'avoid', 'text', { ph: 'Assuntos ou palavras que nunca devem aparecer' })}</div>`)}
    <div class="stack gap-16">
      ${card('Logo', 'Aparece no fim dos vídeos e no painel', `${dropzone('logo', p.logoImage, 'PNG com fundo transparente')}<div class="fields mt-16">${fld('Mostrar a logo no fim dos vídeos', 'endCard', 'switch')}${fld('Frase do final', 'endCardText', 'text', { ph: 'Siga para mais!' })}</div>`)}
      ${card('Cores do perfil', 'Usadas nas legendas, edições e anúncios', `<div class="row">${[0, 1, 2].map((i) => `<input type="color" data-pal="${i}" value="${esc((p.palette || [])[i] || '#000000')}">`).join('')}</div>`)}
    </div>
    ${card('Fila de temas', 'Um por linha. Estes saem primeiro; depois o KatCod usa o banco de temas.', fld('', '__topics', 'textarea', { rows: 5 }))}
    ${card('Banco de temas', 'A Claude pesquisa uns 12 temas de uma vez e nunca repete o que já saiu', '<div id="topicBox" class="muted small">Carregando…</div>', '', `<button class="btn sm" id="bNewTopics">Trocar por novos</button>`)}
  </div>`;
  $('[data-f="__topics"]').value = (DRAFT.topics || []).join('\n');
  $$('[data-pal]').forEach((el) => (el.oninput = () => { DRAFT.palette = DRAFT.palette || []; DRAFT.palette[Number(el.dataset.pal)] = el.value; setDirty(true, saveProfile); }));
  bindDrops(p);
  loadTopics(p);
}
async function loadTopics(p) {
  const box = $('#topicBox'); if (!box) return;
  let t;
  try { t = await api(`/api/profiles/${p.id}/topics`); } catch (e) { box.textContent = e.message; return; }
  const row = (x, used) => `<div class="li"><div class="grow"><div class="t ellip">${esc(x.title || x.topic)}</div><div class="s ellip">${esc(x.category || '')}${used && x.at ? ' · ' + new Date(x.at).toLocaleDateString('pt-BR') : ''}</div></div></div>`;
  box.innerHTML = `<div class="eyebrow">Próximos (${t.bank.length})</div><div class="list" style="max-height:200px;overflow:auto">${t.bank.map((x) => row(x, false)).join('') || '<div class="empty">Vazio: a próxima produção pesquisa um lote novo.</div>'}</div>
    <div class="eyebrow mt-12">Já usados (${t.total})</div><div class="list" style="max-height:200px;overflow:auto">${t.used.map((x) => row(x, true)).join('') || '<div class="empty">Nenhum ainda.</div>'}</div>`;
  $('#bNewTopics').onclick = async () => { if (!(await ask('Trocar os próximos temas?', 'Trocar', 'Cancelar', false, 'Na próxima produção a Claude pesquisa um lote novo. Os já usados continuam bloqueados.'))) return; await api(`/api/profiles/${p.id}/topics/clear`, { body: {} }); loadTopics(p); };
}
function dropzone(kind, file, hint) {
  return `<div class="drop" data-kind="${kind}">${file ? `<img src="${refUrl(file)}" alt=""><button class="btn sm x" data-rm="${kind}">Remover</button>` : `<div>${ic('upload')}<div class="mt-8"><b>Clique ou arraste</b></div><div class="xs">${hint}</div></div>`}<input type="file" accept="image/png,image/jpeg,image/webp" hidden></div>`;
}
function bindDrops(p) {
  $$('.drop[data-kind]').forEach((d) => {
    const inp = $('input[type=file]', d);
    d.onclick = (e) => { if (!e.target.closest('[data-rm]')) inp.click(); };
    d.ondragover = (e) => { e.preventDefault(); d.classList.add('over'); };
    d.ondragleave = () => d.classList.remove('over');
    d.ondrop = (e) => { e.preventDefault(); d.classList.remove('over'); if (e.dataTransfer.files[0]) uploadImg(p, d.dataset.kind, e.dataTransfer.files[0]); };
    inp.onchange = () => inp.files[0] && uploadImg(p, d.dataset.kind, inp.files[0]);
    const rm = $('[data-rm]', d);
    if (rm) rm.onclick = async (e) => { e.stopPropagation(); if (!(await ask('Remover esta imagem?', 'Remover', 'Cancelar', true))) return; await api(`/api/profiles/${p.id}/image`, { body: { kind: d.dataset.kind, dataUrl: '' } }); await refresh(); render(); };
  });
}
async function shrink(file, kind) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const max = kind === 'logo' ? 800 : kind === 'ref' ? 1200 : 1600;
  const sc = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return kind === 'logo' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
}
async function uploadImg(p, kind, file) {
  try { if (dirty) await saveProfile(); await api(`/api/profiles/${p.id}/image`, { body: { kind, dataUrl: await shrink(file, kind) } }); toast('Imagem salva'); } catch (e) { toast(e.message, true); }
  await refresh(); render();
}
async function loadFonts() {
  FONTLIB = (await api('/api/fonts').catch(() => ({ fonts: [] }))).fonts || [];
  let st = $('#fontfaces');
  if (!st) { st = document.createElement('style'); st.id = 'fontfaces'; document.head.appendChild(st); }
  st.textContent = FONTLIB.map((f) => `@font-face{font-family:"nf-${f.file}";src:url(/assets/fonts/${encodeURIComponent(f.file)})}`).join('\n');
}
function fontPicker(field) {
  const v = getPath(DRAFT, field) || '';
  const cur = FONTLIB.find((f) => f.name === v || f.label === v) || FONTLIB.find((f) => f.family === v);
  return `<div class="fontgrid" data-fp="${field}">${FONTLIB.map((f) => `<button type="button" class="opt ${cur && cur.file === f.file ? 'on' : ''}" data-font="${esc(f.name)}"><span class="aa" style="font-family:'nf-${esc(f.file)}'">Aa ${esc(f.family)}</span><small>${esc(f.label.replace(f.family, '').trim() || 'Regular')}</small></button>`).join('') || '<div class="empty">Nenhuma fonte. Adicione em Ajustes → Fontes.</div>'}</div>`;
}
function bindFontPickers() {
  $$('[data-fp]').forEach((g) => (g.onclick = (e) => {
    const b = e.target.closest('.opt'); if (!b) return;
    $$('.opt', g).forEach((x) => x.classList.remove('on')); b.classList.add('on');
    setPath(DRAFT, g.dataset.fp, b.dataset.font); setDirty(true, saveProfile);
  }));
}
let ANIMSTYLES = null, SYSINFO = null;
const STYLE_FREE = { id: '', name: 'Livre', desc: 'Segue o seu prompt e o nicho do perfil.' };
const styleInfo = (id) => (ANIMSTYLES || []).find((x) => x.id === id) || STYLE_FREE;
const sw = (id, title, sub, on, extra = '') => `<label class="vx-sw ${extra}"><span class="grow"><b>${title}</b><small>${sub}</small></span><input type="checkbox" class="tgl" id="${id}" ${on ? 'checked' : ''}></label>`;
const vxHead = (n, title, sub, act = '') => `<div class="vx-h"><span class="vx-n">${n}</span><div class="grow"><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${act}</div>`;

async function paneVideo(p) {
  await loadFonts();
  if (!ANIMSTYLES) ANIMSTYLES = (await api('/api/anim-styles').catch(() => ({ styles: [] }))).styles;
  if (!SYSINFO) SYSINFO = await api('/api/system').catch(() => ({}));
  const only = p.videoMode === 'ia', mix = p.videoMode === 'misto' && p.imageSource !== 'web';
  const m3d = !!(S.settings || {}).motor3d, gpuOk = !!SYSINFO.recommend3d;
  $('#pane').innerHTML = `<div class="vx">
    <section class="vx-card vx-ref">
      ${vxHead('1', 'Referência visual', 'Suba vídeos (MP4/MOV) ou imagens do estilo que você quer. A IA assiste, monta a ficha de estilo e refaz os prompts do perfil sozinha. O vídeo segue a referência acima de tudo.',
        `<div class="row nowrap"><button class="btn sm ghost" id="bRefOpen">${ic('folder', 'sm')}Pasta</button><button class="btn sm" id="bRefRedo">${ic('spark', 'sm')}Refazer prompts</button></div>`)}
      <div class="vx-refbody"><div class="vx-refs" id="vxRefs"><div class="vx-skel"></div></div><aside class="vx-bible" id="vxBible"><div class="vx-skel"></div></aside></div>
    </section>
    <div class="vx-row">
      <section class="vx-card">
        ${vxHead('2', 'Motor de render', 'Vale para este computador.')}
        <div class="vx-gpu ${gpuOk ? 'ok' : ''}">${ic(gpuOk ? 'check' : 'alert', 'sm')}<div class="grow"><b>${esc(SYSINFO.gpu || 'Placa de vídeo desconhecida')}</b><small>${esc((SYSINFO.cpu || '').replace(/\(R\)|\(TM\)|CPU|@.*$/g, '').trim())} · ${nf(SYSINFO.ramGB)} GB de memória</small></div><span class="badge ${gpuOk ? 'ok' : 'warn'}">${gpuOk ? 'Recomendado ligar' : 'Melhor deixar desligado'}</span></div>
        ${sw('sw3d', 'Motor 3D', 'Cenas em 3D (Three.js) e animação fina (GSAP), desenhadas pela placa de vídeo. Mais qualidade; gasta um pouco mais da Claude.', m3d)}
      </section>
      <section class="vx-card">
        ${vxHead('3', 'Imagens por IA no vídeo', 'Precisa da chave da fal.ai. Nunca retrata pessoas reais de casos reais.')}
        ${sw('swMix', 'Mesclar com IA', 'Animação + imagens de IA no mesmo visual (cenários, objetos).', mix)}
        ${sw('swOnly', 'Só IA', 'Todas as cenas com imagem de IA em tela cheia e textos por cima.', only)}
      </section>
    </div>
    <section class="vx-card" id="vxStyles">
      ${vxHead('4', 'Estilo sem referência', 'Só vale quando o perfil não tem referência visual. Com referência, quem manda é ela.')}
      <div class="vx-chips">${[STYLE_FREE, ...(ANIMSTYLES || [])].map((x) => `<button type="button" class="vx-chip ${(p.animStyle || '') === x.id ? 'on' : ''}" data-st="${esc(x.id)}" title="${esc(x.desc)}">${esc(x.name)}</button>`).join('')}</div>
    </section>
    <section class="vx-card">
      ${vxHead('5', 'Prompt do vídeo', 'Suas regras, com prioridade máxima. A IA reescreve sozinha quando você sobe referências.')}
      ${fld('', 'videoPrompt', 'textarea', { code: true, rows: 9, ph: 'Ex.: narrador em suspense, começa com uma pergunta, cortes rápidos…' })}
    </section>
    <div class="vx-row">
      <section class="vx-card">
        ${vxHead('6', 'Formato e duração', '')}
        <div class="fields">
          <div class="field"><span>Duração de cada vídeo</span><div class="row nowrap"><input type="number" id="durMin" min="0" max="60" value="${Math.floor((p.videoSeconds || 0) / 60)}" style="max-width:90px"><span class="muted small">min</span><input type="number" id="durSec" min="0" max="59" value="${(p.videoSeconds || 0) % 60}" style="max-width:90px"><span class="muted small">seg</span></div><small>Reels e TikTok rendem mais entre 45 s e 1 min (e gastam menos).</small></div>
          ${fld('Resumo do estilo', 'videoStyle', 'text', { ph: 'Ex.: cartoon 2D, cenários coloridos, personagens animados' })}
          ${fld('Música de fundo', 'music', 'switch', { help: 'MP3 sem direitos autorais em server\\data\\music' })}</div>
      </section>
      <section class="vx-card">
        ${vxHead('7', 'Fonte das legendas', 'Cores e posição seguem a referência.')}
        ${fontPicker('subtitle.font')}
      </section>
    </div>
  </div>`;
  bindFontPickers(); loadRefs(p);
  $('#bRefOpen').onclick = (e) => busy(e.currentTarget, () => api(`/api/profiles/${p.id}/refs/open`, { body: { kind: 'video' } }));
  $('#bRefRedo').onclick = (e) => busy(e.currentTarget, async () => {
    if (dirty) await saveProfile();
    await api(`/api/profiles/${p.id}/refs/reorganize`, { body: {} });
    toast('A IA está vendo as referências e refazendo os prompts (1 a 3 min)'); setTimeout(() => loadRefs(p), 1500);
  });
  $('#sw3d').onchange = async (e) => {
    const on = e.target.checked;
    if (on && !gpuOk && !(await ask('Ligar o motor 3D neste computador?', 'Ligar mesmo assim', 'Cancelar', false, 'Não achamos uma placa de vídeo dedicada. Sem ela o 3D fica muito lento.'))) { e.target.checked = false; return; }
    try { await api('/api/settings', { body: { motor3d: on } }); S.settings.motor3d = on; toast(on ? 'Motor 3D ligado' : 'Motor 3D desligado'); } catch (err) { e.target.checked = !on; toast(err.message, true); }
  };
  const swMix = $('#swMix'), swOnly = $('#swOnly');
  swMix.onchange = () => {
    if (swMix.checked) { swOnly.checked = false; DRAFT.videoMode = 'misto'; if ((DRAFT.imageSource || 'web') === 'web') { DRAFT.imageSource = 'mix'; toast('Fonte das imagens mudou para "Fotos reais + IA"'); } }
    else DRAFT.videoMode = swOnly.checked ? 'ia' : 'animacao';
    setDirty(true, saveProfile);
  };
  swOnly.onchange = () => {
    if (swOnly.checked) { swMix.checked = false; DRAFT.videoMode = 'ia'; }
    else DRAFT.videoMode = swMix.checked ? 'misto' : 'animacao';
    setDirty(true, saveProfile);
  };
  $('#vxStyles').onclick = (e) => {
    const b = e.target.closest('[data-st]'); if (!b) return;
    $$('[data-st]', $('#vxStyles')).forEach((x) => x.classList.remove('on')); b.classList.add('on');
    DRAFT.animStyle = b.dataset.st; setDirty(true, saveProfile);
  };
}

async function paneImagens(p) {
  $('#pane').innerHTML = `<div class="grid cols-2">
    ${card('De onde vêm as imagens', '', `<div class="fields">
      ${fld('Fonte das imagens', 'imageSource', 'select', { opts: [['web', 'Fotos reais da internet'], ['ai', 'Só imagens por IA'], ['mix', 'Fotos reais + IA']] })}
      ${fld('Vídeo', 'videoMode', 'select', { opts: [['misto', 'Animação + imagens IA'], ['animacao', 'Só animação'], ['ia', 'Só imagens IA']], help: 'Também dá para escolher na aba Vídeo (chaves Mesclar com IA e Só IA).' })}
      ${fld('Imagens IA por vídeo', 'aiImages', 'number', { min: 0, max: 14, help: '0 = automático. Cada imagem custa menos de 1 centavo de dólar.' })}
      <div class="note warn">${ic('alert')}<span>Nunca use IA para retratar pessoas reais de casos reais. Em true crime, use fotos reais.</span></div></div>`)}
    ${card('Estilo das imagens', 'Vale para todas as imagens IA deste perfil (em inglês funciona melhor)', fld('', 'imagePrompt', 'textarea', { rows: 7, ph: 'Ex.: cinematic 3D LEGO render, volumetric lighting, 4K' }))}
    ${card('Regras para escrever cada prompt de imagem', 'Ambientação, luz, câmera, qualidade e o que nunca fazer', fld('', 'imageRules', 'textarea', { code: true }), 'full')}
  </div>`;
}
const voiceOpt = (v, cur) => `<div class="opt ${v.name === cur ? 'on' : ''}" data-v="${esc(v.name)}" data-g="${esc(v.gender)}" data-s="${esc((v.label + ' ' + (v.desc || '')).toLowerCase())}"><b class="ellip">${esc(v.label)}</b><small>${esc(v.gender)}${v.desc ? ' · ' + esc(v.desc) : ''}${v.langs ? ' · ' + esc(v.langs) : ''}</small>${v.sample ? `<div class="mt-8"><button type="button" class="btn sm vplay" data-src="${esc(v.sample)}">${ic('play', 'sm')}Ouvir amostra</button></div>` : ''}</div>`;
async function paneVoz(p) {
  if (!VOICES) VOICES = await api('/api/voices').catch(() => ({ narration: [], nara: [] }));
  const vl = VOICES.narration || [];
  $('#pane').innerHTML = `<div class="stack gap-16">
    ${card('Voz da narração', `Escolhida agora: <b>${esc((vl.find((v) => v.name === p.voice) || {}).label || p.voice || 'padrão')}</b>. Ouça a amostra e clique no cartão para escolher.`, `
    <div class="row mb-16"><input type="text" id="vSearch" placeholder="Filtrar as recomendadas (terror, grave, mulher…)" style="flex:1;min-width:200px"><div class="seg" id="vGender"><button class="on" data-g="">Todas</button><button data-g="Feminina">Femininas</button><button data-g="Masculina">Masculinas</button></div></div>
    <div class="eyebrow">Recomendadas para narração (${vl.length})</div>
    <div class="voices" id="voices">${vl.map((v) => voiceOpt(v, p.voice)).join('') || '<div class="empty">Cole a chave do Fish Audio em Ajustes para ver as vozes.</div>'}</div>`)}
    ${card('Buscar no catálogo completo', 'Mais de mil vozes do Fish Audio. Pesquise pelo nome ou estilo (em português ou inglês). Imitações de pessoas reais e personagens ficam de fora.', `
      <form class="row mb-16" id="fForm"><input type="text" id="fq" placeholder="Ex.: narrador, documentário, terror, calm, deep…" style="flex:1;min-width:200px"><select id="flang" style="width:auto;min-width:160px"><option value="pt">Português</option><option value="">Todas as línguas</option><option value="en">Inglês</option><option value="es">Espanhol</option></select><button class="btn pri">${ic('target', 'sm')}Buscar</button></form>
      <div class="voices" id="fres"><div class="empty">${ic('wave')}<div>Digite um termo e clique em Buscar.</div></div></div><div class="row mt-12" id="fmore"></div>`)}
    ${card('Outras opções', '', `<div class="fields f2"><label class="field"><span>Ou cole o ID de uma voz do Fish</span><input type="text" id="vCustom" placeholder="32 letras do link da voz" value="${vl.some((v) => v.name === p.voice) ? '' : esc(p.voice)}"></label>
      <div class="field"><span>Testar a voz escolhida com o seu texto (custa centavos)</span><div class="row nowrap"><input type="text" id="vText" placeholder="Frase de teste"><button class="btn" id="bPrev">${ic('play', 'sm')}Ouvir</button></div></div></div>`)}
  </div>`;
  let audio = null, page = 1;
  $('#pane').addEventListener('click', (e) => {
    const pl = e.target.closest('.vplay');
    if (pl) { if (audio) audio.pause(); audio = new Audio(pl.dataset.src); audio.play().catch(() => toast('Não consegui tocar a amostra', true)); return; }
    const o = e.target.closest('.opt[data-v]');
    if (o) { $$('#pane .opt').forEach((x) => x.classList.remove('on')); o.classList.add('on'); DRAFT.voice = o.dataset.v; $('#vCustom').value = ''; setDirty(true, saveProfile); }
  });
  const filt = () => { const q = $('#vSearch').value.trim().toLowerCase(), g = ($('#vGender .on') || {}).dataset.g || ''; $$('#voices .opt').forEach((v) => (v.style.display = (!q || v.dataset.s.includes(q)) && (!g || v.dataset.g === g) ? '' : 'none')); };
  $('#vSearch').oninput = filt;
  $$('#vGender button').forEach((b) => (b.onclick = () => { $$('#vGender button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); filt(); }));
  const search = async (more) => {
    page = more ? page + 1 : 1;
    const box = $('#fres');
    if (!more) box.innerHTML = '<div class="empty">Buscando…</div>';
    try {
      const r = await api(`/api/voices/search?q=${encodeURIComponent($('#fq').value.trim())}&lang=${encodeURIComponent($('#flang').value)}&page=${page}`);
      const html = r.voices.map((v) => voiceOpt(v, DRAFT.voice)).join('');
      if (more) box.insertAdjacentHTML('beforeend', html); else box.innerHTML = html || '<div class="empty">Nada encontrado. Tente outro termo ou “Todas as línguas”.</div>';
      $('#fmore').innerHTML = r.total > page * 40 ? `<span class="small muted">${nf(r.total)} vozes encontradas</span><button type="button" class="btn sm" id="fMoreBtn">Carregar mais</button>` : (r.total ? `<span class="small muted">${nf(r.total)} vozes encontradas</span>` : '');
      if ($('#fMoreBtn')) $('#fMoreBtn').onclick = () => search(true);
    } catch (e) { box.innerHTML = `<div class="note bad">${ic('alert')}<span>${esc(e.message)}</span></div>`; }
  };
  $('#fForm').onsubmit = (e) => { e.preventDefault(); search(false); };
  $('#vCustom').oninput = () => { const m = $('#vCustom').value.match(/[0-9a-f]{32}/i); if (!m) return; $$('#pane .opt').forEach((x) => x.classList.remove('on')); DRAFT.voice = m[0].toLowerCase(); setDirty(true, saveProfile); };
  $('#bPrev').onclick = (e) => busy(e.currentTarget, async () => { const r = await api('/api/voice/preview', { body: { voice: DRAFT.voice, text: $('#vText').value }, raw: true }); await new Audio(URL.createObjectURL(await r.blob())).play(); });
}
async function paneCarrossel(p) {
  await loadFonts();
  $('#pane').innerHTML = `<div class="grid cols-2">
    ${card('Prompt do carrossel', 'A IA só troca o assunto a cada post', fld('', 'carouselPrompt', 'textarea', { code: true }), 'full')}
    ${card('Detalhes', '', `<div class="fields">${fld('Número de slides', 'carouselSlides', 'number', { min: 2, max: 10 })}${fld('Como escrever a legenda', 'captionPrompt', 'textarea', { rows: 3 })}${fld('Hashtags fixas', 'hashtags', 'text', { ph: '#misterio #casosreais' })}</div>`)}
    ${card('Referências do carrossel', 'Uma imagem diferente a cada post', '<div class="refbox" data-refkind="carousel">Carregando…</div>')}
    ${card('Fonte dos títulos', '', fontPicker('carouselFont'))}
    ${card('Fonte do texto', '', fontPicker('carouselBodyFont'))}
  </div>`;
  bindFontPickers(); loadRefs(p);
}
const refSrc = (p, kind, f) => `/api/profiles/${esc(p.id)}/refimg/${kind}/${encodeURIComponent(f.name)}?t=${encodeURIComponent(TOKEN)}`;
function bibleHtml(t) {
  const lines = String(t || '').split(/\n|(?:^|\s)[-•]\s+/).map((x) => x.trim()).filter((x) => x.length > 3).slice(0, 12);
  return lines.map((l) => { const m = l.match(/^([^:]{2,32}):\s*(.+)$/); return `<li>${m ? `<b>${esc(m[1])}</b>${esc(m[2])}` : esc(l)}</li>`; }).join('');
}
let refTimer = null;
async function loadRefs(p) {
  clearTimeout(refTimer);
  let r;
  try { r = await api(`/api/profiles/${p.id}/refs`); } catch (e) { $$('.refbox,#vxRefs').forEach((b) => (b.textContent = e.message)); return; }
  // aba Vídeo (novo quadro)
  const vx = $('#vxRefs');
  if (vx) {
    const info = r.video, first = info.files.find((f) => f.video && f.bible) || info.files.find((f) => f.bible);
    vx.innerHTML = `${info.files.map((f) => `<div class="vx-tile ${f.video ? 'is-vid' : ''}" title="${esc(f.name)}">
        ${f.video ? `<video src="${refSrc(p, 'video', f)}" muted loop playsinline preload="metadata"></video>` : `<img loading="lazy" src="${refSrc(p, 'video', f)}" alt="">`}
        <span class="vx-st ${f.analysed ? 'ok' : ''}">${f.analysed ? `${ic('check', 'sm')}Estilo lido` : 'Lendo…'}</span>${f.video ? `<span class="vx-play">${ic('play', 'sm')}</span>` : ''}
        <button type="button" class="vx-rm" data-rm="${esc(f.name)}" title="Remover">${ic('x', 'sm')}</button></div>`).join('')}
      <label class="vx-add"><input type="file" accept="video/mp4,video/quicktime,video/webm,image/png,image/jpeg,image/webp" multiple hidden>${ic('upload')}<b>Adicionar referência</b><small>Arraste vídeo ou imagem</small></label>`;
    $('#vxBible').innerHTML = r.reorganizing || (info.files.length && !first)
      ? `<div class="vx-wait"><span class="spin"></span><b>A IA está vendo as referências</b><small>Montando a ficha de estilo e refazendo os prompts do perfil…</small></div>`
      : first ? `<div class="eyebrow">Ficha de estilo</div><div class="vx-pal">${(first.palette || []).map((c) => `<i style="background:${esc(c)}" title="${esc(c)}"></i>`).join('')}${first.is3d ? '<span class="badge">3D</span>' : '<span class="badge">2D</span>'}</div><ul>${bibleHtml(first.bible)}</ul>`
      : `<div class="vx-empty">${ic('film')}<b>Sem referência ainda</b><small>Suba um vídeo do estilo que você quer. Sem referência, vale o estilo escolhido no item 4.</small></div>`;
    $$('.vx-tile.is-vid', vx).forEach((t) => { const v = $('video', t); t.onmouseenter = () => v.play().catch(() => {}); t.onmouseleave = () => { v.pause(); }; });
    const inp = $('.vx-add input', vx);
    inp.onchange = () => uploadRefs(p, 'video', [...inp.files]);
    vx.ondragover = (e) => { e.preventDefault(); vx.classList.add('over'); };
    vx.ondragleave = () => vx.classList.remove('over');
    vx.ondrop = (e) => { e.preventDefault(); vx.classList.remove('over'); uploadRefs(p, 'video', [...e.dataTransfer.files]); };
    $$('[data-rm]', vx).forEach((b) => (b.onclick = async () => { if (!(await ask('Tirar esta referência?', 'Remover', 'Cancelar', true))) return; await api(`/api/profiles/${p.id}/refs/video/${encodeURIComponent(b.dataset.rm)}`, { method: 'DELETE' }); loadRefs(p); }));
    if (r.reorganizing || info.files.some((f) => !f.analysed)) refTimer = setTimeout(() => { if ($('#vxRefs')) loadRefs(p); }, 6000);
  }
  // aba Carrossel (quadro simples)
  $$('.refbox').forEach((box) => {
    const kind = box.dataset.refkind, info = r[kind];
    box.innerHTML = `<div class="path"><code title="${esc(info.dir)}">${esc(info.dir)}</code><button type="button" class="btn sm" data-open>${ic('folder', 'sm')}Abrir</button></div>
      <div class="thumbs">${info.files.map((f) => `<div class="tile" title="${esc(f.name)}">${f.video ? `<video src="${refSrc(p, kind, f)}" muted preload="metadata"></video>` : `<img loading="lazy" src="${refSrc(p, kind, f)}" alt="">`}${f.analysed ? `<span class="okmark" title="Estilo já analisado">${ic('check', 'sm')}</span>` : ''}<button type="button" class="rm" data-rm="${esc(f.name)}" title="Remover">${ic('x', 'sm')}</button></div>`).join('')}
      <label class="tile add" title="Adicionar">${ic('plus')}<input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden></label></div>
      <div class="xs muted mt-8">${info.files.length ? `${info.files.length} referência(s). Cada uma é analisada só uma vez.` : 'Vazia: arraste imagens de estilos que você gosta.'}</div>`;
    $('[data-open]', box).onclick = (e) => busy(e.currentTarget, () => api(`/api/profiles/${p.id}/refs/open`, { body: { kind } }));
    const inp = $('.add input', box);
    inp.onchange = () => uploadRefs(p, kind, [...inp.files]);
    box.ondragover = (e) => { e.preventDefault(); };
    box.ondrop = (e) => { e.preventDefault(); uploadRefs(p, kind, [...e.dataTransfer.files]); };
    $$('[data-rm]', box).forEach((b) => (b.onclick = async () => { if (!(await ask('Tirar esta referência?', 'Remover', 'Cancelar', true))) return; await api(`/api/profiles/${p.id}/refs/${kind}/${encodeURIComponent(b.dataset.rm)}`, { method: 'DELETE' }); loadRefs(p); }));
  });
}
const fileData = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });
async function uploadRefs(p, kind, files) {
  files = files.filter((f) => /^image\//.test(f.type) || /^video\//.test(f.type));
  if (!files.length) return;
  const big = files.find((f) => /^video\//.test(f.type) && f.size > 80 * 1024 * 1024);
  if (big) return toast(`O vídeo ${big.name} passa de 80 MB. Corte um trecho de até 1 minuto.`, true);
  toast(`Enviando ${files.length} referência(s)…`);
  try {
    for (const f of files.slice(0, 20)) {
      const dataUrl = /^video\//.test(f.type) ? await fileData(f) : await shrink(f, 'ref');
      await api(`/api/profiles/${p.id}/refs`, { body: { kind, items: [{ name: f.name, dataUrl }] } });
    }
    toast('Referências adicionadas. A IA vai assistir e ajustar o perfil.');
  } catch (e) { toast(e.message, true); }
  loadRefs(p);
}

async function paneEdicao(p) {
  let r = { files: [], refs: [], dir: '', refDir: '' };
  try { r = await api('/api/edits/' + p.id); } catch (e) { toast(e.message, true); }
  $('#pane').innerHTML = `<div class="grid cols-2">
    ${card('Como funciona', '', `<div class="stack small">
      <div class="note">${ic('info')}<span>Grave você falando e coloque o arquivo na <b>pasta de gravações</b> (ou envie por aqui). O KatCod corta os silêncios, cria as animações por cima seguindo o <b>vídeo de referência</b> e as cores do perfil, põe legenda e capa e entrega em <b>1080p</b>.</span></div>
      <div class="note">${ic('wallet')}<span>A Claude não vê o vídeo em 4K: ela lê o texto da fala e 4 fotos pequenas. Por isso a resolução não aumenta o gasto. Um vídeo de 1 a 2 min gasta menos que um vídeo animado do KatCod.</span></div></div>`)}
    ${card('Opções da edição', '', `<div class="fields">
      ${fld('Editar sozinho o que cair na pasta', 'edit.watch', 'switch', { help: 'O KatCod confere a pasta a cada 2 minutos.' })}
      ${fld('Postar sozinho quando ficar pronto', 'edit.autoPost', 'switch', { help: 'Desligado = espera sua aprovação na Esteira.' })}
      ${fld('Cortar silêncios e pausas', 'edit.cutSilences', 'switch')}
      ${fld('Imagens por IA em janelas', 'edit.aiImages', 'switch', { help: 'Só se o perfil usa imagens IA (aba Imagens).' })}
      ${fld('Música de fundo baixinha', 'edit.music', 'switch')}
      ${fld('Formato', 'edit.format', 'select', { opts: [['vertical', 'Sempre vertical 9:16 (Reels/TikTok)'], ['auto', 'Igual à gravação (vertical ou horizontal)']] })}</div>`)}
    ${card('Prompt da edição', 'Regras suas para o estilo da edição (prioridade máxima)', fld('', 'edit.prompt', 'textarea', { rows: 4, ph: 'Ex.: títulos curtos no topo, números grandes, setas desenhadas, nada cobrindo o rosto' }), 'full')}
    ${card('Gravações', 'Arraste o vídeo aqui ou copie para a pasta', `<div class="path"><code title="${esc(r.dir)}">${esc(r.dir)}</code><button class="btn sm" id="bOpenRec">${ic('folder', 'sm')}Abrir pasta</button></div>
      <label class="drop" id="recDrop"><div>${ic('upload')}<div class="mt-8"><b>Enviar vídeo gravado</b></div><div class="xs">MP4 ou MOV, qualquer resolução (4K ok)</div></div><input type="file" accept="video/*" hidden></label>
      <div id="recProg" class="mt-8"></div>
      <div class="list mt-12">${r.files.map((f) => `<div class="li"><span class="net">${ic('film', 'sm')}</span><div class="grow"><div class="t ellip">${esc(f.name)}</div><div class="s">${(f.size / 1048576).toFixed(0)} MB · ${fmtDT(f.at)}</div></div>${f.job ? '<span class="badge brand">na produção</span>' : '<span class="badge">aguardando</span>'}</div>`).join('') || '<div class="empty">Nenhuma gravação ainda.</div>'}</div>`)}
    ${card('Edições deste perfil', 'Vídeos gravados que o KatCod editou ou está editando', `<div id="editJobs">${S.jobs.filter((j) => j.type === 'edit' && j.profileId === p.id).map((j) => jobRow(j)).join('') || `<div class="empty">${ic('scissors')}<div>Nenhuma edição ainda.</div></div>`}</div>`, 'full')}
    ${card('Vídeo de referência da edição', 'O KatCod estuda o estilo (não copia logo nem cores)', `<div class="path"><code title="${esc(r.refDir)}">${esc(r.refDir)}</code><button class="btn sm" id="bOpenRef">${ic('folder', 'sm')}Abrir pasta</button></div>
      <div class="list">${r.refs.map((f) => `<div class="li"><span class="net on" style="background:var(--brand-50);color:var(--brand)">${ic('film', 'sm')}</span><div class="grow"><div class="t ellip">${esc(f)}</div></div></div>`).join('') || '<div class="empty">Coloque 1 ou 2 vídeos de referência nesta pasta.</div>'}</div>`)}
  </div>`;
  $('#bOpenRec').onclick = (e) => busy(e.currentTarget, () => api(`/api/edits/${p.id}/open`, { body: {} }));
  $('#bOpenRef').onclick = (e) => busy(e.currentTarget, () => api(`/api/edits/${p.id}/openref`, { body: {} }));
  bindRecDrop(p.id, () => render());
  bindJobs($('#editJobs'));
}
function bindRecDrop(profileId, done) {
  const d = $('#recDrop'); if (!d) return;
  const inp = $('input', d);
  const send = (file) => uploadRecording(profileId, file, done);
  d.ondragover = (e) => { e.preventDefault(); d.classList.add('over'); };
  d.ondragleave = () => d.classList.remove('over');
  d.ondrop = (e) => { e.preventDefault(); d.classList.remove('over'); const f = [...e.dataTransfer.files].find((x) => /^video\//.test(x.type) || /\.(mp4|mov|mkv|webm|m4v)$/i.test(x.name)); if (f) send(f); };
  inp.onchange = () => inp.files[0] && send(inp.files[0]);
}
function uploadRecording(profileId, file, done) {
  const box = $('#recProg');
  const xhr = new XMLHttpRequest();
  xhr.open('POST', `/api/edits/${profileId}/upload?name=${encodeURIComponent(file.name)}`);
  xhr.setRequestHeader('x-nara-token', TOKEN);
  xhr.upload.onprogress = (e) => { if (e.lengthComputable && box) box.innerHTML = `<div class="small muted">Enviando ${file.name}: ${Math.round((e.loaded / e.total) * 100)}%</div><div class="bar mt-8"><i style="width:${(e.loaded / e.total) * 100}%"></i></div>`; };
  xhr.onload = async () => {
    if (xhr.status >= 300) { toast(JSON.parse(xhr.responseText || '{}').error || 'Falhou o envio', true); return; }
    toast('Vídeo enviado. A edição começou.'); await refresh(); done && done();
  };
  xhr.onerror = () => toast('Falhou o envio', true);
  xhr.send(file);
}
async function paneAgenda(p) {
  $('#pane').innerHTML = `<div class="grid cols-2">
    ${card('Quanto postar', '', `<div class="fields">
      <div class="fields f3">${fld('Vídeos por dia', 'videosPerDay', 'number', { max: 20 })}${fld('Carrosséis por dia', 'carouselsPerDay', 'number', { max: 20 })}${fld('Imagens por dia', 'imagesPerDay', 'number', { max: 20 })}</div>
      <div class="field"><span>Dias da semana</span><div class="days" id="days">${['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((d, i) => `<button type="button" data-d="${i}" class="${(p.days || []).includes(i) ? 'on' : ''}" title="${['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'][i]}">${d}</button>`).join('')}</div></div>
      <div class="fields f2">${fld('Começa às', 'windowStart', 'time')}${fld('Termina às', 'windowEnd', 'time')}</div>
      <div class="fields f2">${fld('Horários fixos dos vídeos', 'customTimes', 'text', { ph: '09:00, 19:00', help: 'Hora de postar. Vazio = espalha no intervalo.' })}${fld('Horários fixos dos carrosséis', 'carouselTimes', 'text', { ph: '12:00, 18:30', help: 'Hora de postar.' })}</div>
      <div class="note">${ic('info')}<span>O KatCod começa a produzir antes da hora e nunca posta 2 conteúdos do mesmo perfil com menos de 20 minutos de intervalo.</span></div></div>`)}
    <div class="stack gap-16">
      ${card('Publicação', '', `<div class="fields">${fld('Postar sozinho', 'autoPost', 'switch', { help: 'Desligado = espera sua aprovação.' })}${fld('Seguir o engajamento', 'learnFromResults', 'switch', { help: 'Assuntos que dão mais views viram prioridade (sempre dentro do nicho).' })}</div>`)}
      ${card('Prévia de hoje', '', '<div class="list" id="schedPrev"><div class="empty">Clique em atualizar.</div></div>', '', `<button class="btn sm" id="bPrevSched">${ic('refresh', 'sm')}Atualizar</button>`)}
    </div></div>`;
  $$('#days button').forEach((b) => (b.onclick = () => { b.classList.toggle('on'); DRAFT.days = $$('#days button.on').map((x) => Number(x.dataset.d)); setDirty(true, saveProfile); }));
  $('#bPrevSched').onclick = (e) => busy(e.currentTarget, async () => {
    if (dirty) await saveProfile();
    const r = await api('/api/schedule/preview?profileId=' + p.id);
    $('#schedPrev').innerHTML = r.slots.map((s) => `<div class="li"><span class="time">${esc(s.time)}</span><div class="grow"><div class="t">${TYPE[s.type]}</div></div></div>`).join('') || '<div class="empty">Nada hoje (confira os dias e as quantidades).</div>';
  });
}
async function paneRedes(p) {
  const tk = p.tiktok || {};
  const ytOn = !!p.youtube.refreshToken, igOn = !!p.instagram.accessToken, tkOn = !!tk.refreshToken;
  const head = (icn, cls, name, on, extra) => `<div class="row nowrap"><span class="net ${cls} ${on ? 'on' : ''}" style="width:32px;height:32px">${ic(icn)}</span><div class="grow"><h3 class="h2">${name}</h3><div class="xs muted">${extra}</div></div>${on ? '<span class="badge ok"><i class="dot"></i>Conectado</span>' : '<span class="badge">Não conectado</span>'}</div>`;
  $('#pane').innerHTML = `<div class="grid cols-3" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
    <div class="card"><div class="card-h">${head('ig', 'ig', 'Instagram', igOn, p.instagram.username ? '@' + esc(p.instagram.username) : 'Reels e carrosséis')}</div><div class="card-b fields">
      ${fld('Postar no Instagram', 'instagram.enabled', 'switch')}
      ${fld('Token da Meta', 'instagram.accessToken', 'secret', { ph: 'EAA… ou IGAA…', help: 'Gerado no app da Meta. Veja o passo a passo no guia.' })}
      ${fld('ID da conta (opcional)', 'instagram.userId', 'text', { ph: 'descoberto sozinho' })}
      <div class="fields">${fld('Postar Reels', 'instagram.reels', 'switch')}${fld('Postar carrosséis', 'instagram.carousels', 'switch')}${fld('Postar imagens', 'instagram.images', 'switch')}</div>
      ${fld('Reels também no feed', 'instagram.shareToFeed', 'switch')}
      <button class="btn" id="bIg">${ic('check', 'sm')}Testar conexão</button></div></div>
    <div class="card"><div class="card-h">${head('tt', 'tt', 'TikTok', tkOn, tk.username ? '@' + esc(tk.username) : 'Vídeos (carrossel vira vídeo de slides)')}</div><div class="card-b fields">
      ${S.settings.tiktokClientKey && S.settings.tiktokClientSecret
        ? `<div class="note ok">${ic('check')}<span>App do TikTok configurado (Client Key e Client Secret salvos em <a href="#/ajustes/integracoes">Ajustes → Integrações</a>).</span></div>`
        : `<div class="note warn">${ic('key')}<span><b>Falta o app do TikTok.</b> O <b>Client Key</b>, o <b>Client Secret</b> e o <b>Redirect URI</b> ficam em Ajustes → Integrações → TikTok (uma vez só, vale para todos os perfis).<br><a class="btn sm mt-8" href="#/ajustes/integracoes">${ic('key', 'sm')}Colar Client Key e Secret</a></span></div>`}
      ${fld('Postar no TikTok', 'tiktok.enabled', 'switch')}
      <div class="row">${tkOn ? `<button class="btn" id="bTkCon">${ic('refresh', 'sm')}Reconectar</button><button class="btn danger" id="bTkOff">Desconectar</button>` : `<button class="btn pri" id="bTkCon">${ic('link', 'sm')}Conectar TikTok</button>`}<button class="btn ghost sm" id="bTkPaste">Colar endereço de retorno</button></div>
      <div id="tkCreator"></div>
      <div class="fields">${fld('Postar vídeos', 'tiktok.videos', 'switch')}${fld('Postar carrosséis (viram vídeo)', 'tiktok.carousels', 'switch')}</div>
      <div class="fields">${fld('Permitir comentários', 'tiktok.allowComment', 'switch')}${fld('Permitir dueto', 'tiktok.allowDuet', 'switch')}${fld('Permitir stitch', 'tiktok.allowStitch', 'switch')}</div>
      ${fld('Conteúdo promove a sua marca', 'tiktok.brandOrganic', 'switch', { help: 'Aparece como “Conteúdo promocional”.' })}
      ${fld('Parceria paga (outra marca)', 'tiktok.brandContent', 'switch', { help: 'Aparece como “Parceria paga”. Não pode ser “Só eu”.' })}
      <small class="help">Ao postar você concorda com a Confirmação de Uso de Música do TikTok. Conteúdo com imagens IA é marcado como gerado por IA.</small></div></div>
    <div class="card"><div class="card-h">${head('yt', 'yt', 'YouTube', ytOn, esc(p.youtube.channelTitle || 'Shorts'))}</div><div class="card-b fields">
      ${fld('Postar no YouTube', 'youtube.enabled', 'switch')}
      <button class="btn ${ytOn ? '' : 'pri'}" id="bYt">${ic('link', 'sm')}${ytOn ? 'Trocar canal' : 'Conectar canal'}</button>
      <div class="fields f2">${fld('Visibilidade', 'youtube.privacy', 'select', { opts: [['public', 'Público'], ['unlisted', 'Não listado'], ['private', 'Privado']] })}${fld('Categoria', 'youtube.categoryId', 'select', { opts: YT_CATS })}</div>
      ${fld('Feito para crianças', 'youtube.madeForKids', 'switch')}
      ${ytOn ? `<div class="field"><span>Vídeos antigos (já produzidos e ainda fora do YouTube)</span><div class="row nowrap"><select id="ytPer" style="width:auto"><option value="2">2 por dia</option><option value="3" selected>3 por dia</option><option value="5">5 por dia</option></select><button class="btn" id="bYtOld">${ic('upload', 'sm')}Enviar ao YouTube</button></div><small>O YouTube limita apps novos a cerca de 6 envios por dia.</small><div id="ytQ" class="list mt-8"></div></div>` : ''}</div></div>
  </div>`;
  $('#bIg').onclick = (e) => busy(e.currentTarget, async () => { if (dirty) await saveProfile(); const r = await api('/api/instagram/test', { body: { profileId: p.id } }); toast(`Instagram ok: @${r.username} · ${nf(r.followers)} seguidores`); await refresh(); });
  const ytQ = (q) => { if ($('#ytQ')) $('#ytQ').innerHTML = q.map((x) => `<div class="li"><span class="time">${esc(fmtDT(x.at))}</span><div class="grow"><div class="t ellip">${esc(x.title || '')}</div>${x.error ? `<div class="s" style="color:var(--bad)">${esc(x.error)}</div>` : ''}</div><span class="badge brand">na fila</span></div>`).join(''); };
  if (ytOn) api('/api/youtube/backfill/' + p.id).then((r) => ytQ(r.queue)).catch(() => {});
  if ($('#bYtOld')) $('#bYtOld').onclick = (e) => busy(e.currentTarget, async () => { const r = await api('/api/youtube/backfill/' + p.id, { body: { perDay: Number($('#ytPer').value) } }); ytQ(r.queue); toast(r.queue.length ? `${r.queue.length} vídeo(s) na fila do YouTube` : 'Nenhum vídeo antigo para enviar'); });
  $('#bYt').onclick = (e) => busy(e.currentTarget, async () => { if (dirty) await saveProfile(); if (!S.settings.youtubeClientId) throw new Error('Cole primeiro o app do YouTube em Ajustes → Integrações'); const r = await api('/api/youtube/auth/' + p.id); window.open(r.url, '_blank'); toast('Faça o login na aba que abriu'); });
  $('#bTkCon').onclick = (e) => busy(e.currentTarget, async () => { if (dirty) await saveProfile(); const r = await api('/api/tiktok/auth/' + p.id); window.open(r.url, '_blank'); toast('Autorize na aba do TikTok que abriu'); });
  if ($('#bTkOff')) $('#bTkOff').onclick = async () => { if (!(await ask('Desconectar o TikTok deste perfil?', 'Desconectar', 'Cancelar', true))) return; await api(`/api/tiktok/${p.id}/disconnect`, { body: {} }); await refresh(); render(); };
  $('#bTkPaste').onclick = () => {
    modal(`<div class="card-h"><div class="grow"><h3 class="h2">Colar endereço de retorno do TikTok</h3><p>Se o KatCod não abriu sozinho depois de autorizar, copie o endereço da página e cole aqui</p></div><button class="btn icon sm ghost" data-close>${ic('x', 'sm')}</button></div>
      <div class="card-b"><input type="text" id="tkUrl" placeholder="https://…?code=…&state=…"></div><div class="card-f"><button class="btn" data-close>Cancelar</button><button class="btn pri" id="tkGo">Conectar</button></div>`);
    $('#tkGo').onclick = (ev) => busy(ev.currentTarget, async () => { const r = await api('/api/tiktok/code', { body: { code: $('#tkUrl').value.trim(), profileId: p.id } }); closeModal(); toast('TikTok conectado' + (r.username ? ': @' + r.username : '')); await refresh(); render(); });
  };
  if (tkOn) {
    // o TikTok exige mostrar a conta e deixar o dono escolher a privacidade (sem padrão)
    api(`/api/tiktok/${p.id}/creator`).then((c) => {
      if (!$('#tkCreator')) return;
      const opts = c.privacy_level_options || [];
      $('#tkCreator').innerHTML = `<div class="note">${ic('user')}<span>Conta: <b>${esc(c.creator_nickname || c.creator_username || '')}</b>${c.max_video_post_duration_sec ? ` · vídeos até ${Math.round(c.max_video_post_duration_sec / 60)} min` : ''}${opts.length === 1 && opts[0] === 'SELF_ONLY' ? '<br>App ainda não aprovado pelo TikTok: os posts saem como “Só eu”.' : ''}</span></div>
        <label class="field mt-12"><span>Quem pode ver os vídeos</span><select data-f="tiktok.privacy"><option value="" ${!tk.privacy ? 'selected' : ''} disabled>Escolha…</option>${opts.map((o) => `<option value="${esc(o)}" ${tk.privacy === o ? 'selected' : ''}>${esc((c.labels || {})[o] || o)}</option>`).join('')}</select></label>`;
      if (c.comment_disabled) $('[data-f="tiktok.allowComment"]').disabled = true;
      if (c.duet_disabled) $('[data-f="tiktok.allowDuet"]').disabled = true;
      if (c.stitch_disabled) $('[data-f="tiktok.allowStitch"]').disabled = true;
    }).catch((e) => { if ($('#tkCreator')) $('#tkCreator').innerHTML = `<div class="note bad">${ic('alert')}<span>${esc(e.message)}</span></div>`; });
  }
}
async function paneAnuncios(p) {
  const a = p.ads || {};
  $('#pane').innerHTML = `<div class="grid cols-2">
    ${card('Conta de anúncios', 'Onde a Meta cobra os anúncios deste perfil', `<div class="fields">
      ${fld('Ativar anúncios neste perfil', 'ads.enabled', 'switch', { help: 'O KatCod sugere os posts que vale impulsionar. Nada é gasto sem você aprovar.' })}
      <div id="adDisc" class="small muted">Buscando contas…</div>
      ${fld('Conta de anúncios (número)', 'ads.adAccountId', 'text', { ph: 'ex.: 1234567890' })}
      ${fld('Página do Facebook ligada ao Instagram (ID)', 'ads.pageId', 'text', { ph: 'ex.: 1029384756' })}
      ${fld('Onde mostrar', 'ads.placements', 'select', { opts: [['instagram', 'Só Instagram'], ['instagram_facebook', 'Instagram e Facebook']] })}
      ${fld('Token só para anúncios (opcional)', 'ads.accessToken', 'secret', { ph: 'vazio = usa o token do Instagram', help: 'Precisa das permissões ads_management, ads_read, pages_show_list e business_management.' })}</div>`)}
    ${card('Como funciona', '', `<div class="stack small">
      <div class="note">${ic('target')}<span>Você escolhe só o <b>valor</b> e os <b>dias</b>. A IA monta o público (idade, região e interesses) a partir do nicho e do post.</span></div>
      <div class="note">${ic('wallet')}<span>O teto de gasto por mês fica em Ajustes → Anúncios. O KatCod nunca passa dele.</span></div>
      <div class="note">${ic('megaphone')}<span>Para impulsionar, vá em <a href="#/anuncios">Anúncios</a> ou clique no megafone de um post publicado.</span></div></div>`)}
  </div>`;
  api('/api/ads/discover/' + p.id).then((d) => {
    if (!$('#adDisc')) return;
    const acc = d.adAccounts || [], pages = d.pages || [];
    $('#adDisc').innerHTML = (acc.length ? `Contas: ${acc.map((x) => `<button class="linkbtn" data-acc="${esc(x.id)}">${esc(x.name)} (${esc(x.id)})</button>`).join(', ')}` : `<span style="color:var(--bad)">Nenhuma conta de anúncios encontrada com este token.</span>`) +
      (pages.length ? `<br>Páginas: ${pages.map((x) => `<button class="linkbtn" data-page="${esc(x.id)}">${esc(x.name)}${x.instagram ? ' · @' + esc(x.instagram) : ''}</button>`).join(', ')}` : '<br><span style="color:var(--bad)">Nenhuma página encontrada (falta a permissão pages_show_list).</span>');
    $$('[data-acc]').forEach((b) => (b.onclick = () => { $('[data-f="ads.adAccountId"]').value = b.dataset.acc; $('[data-f="ads.adAccountId"]').dispatchEvent(new Event('input', { bubbles: true })); }));
    $$('[data-page]').forEach((b) => (b.onclick = () => { $('[data-f="ads.pageId"]').value = b.dataset.page; $('[data-f="ads.pageId"]').dispatchEvent(new Event('input', { bubbles: true })); }));
  }).catch((e) => { if ($('#adDisc')) $('#adDisc').textContent = e.message; });
}

/* =====================================================================
   ANÚNCIOS
   ===================================================================== */
async function viewAnuncios() {
  setHeader('Anúncios', 'Impulsione os melhores posts. A IA monta o público; você define valor e dias.', `<button class="btn" id="bAdRef">${ic('refresh', 'sm')}Atualizar números</button>`);
  let A;
  try { A = await api('/api/ads'); } catch (e) { $('#view').innerHTML = `<div class="note bad">${ic('alert')}<span>${esc(e.message)}</span></div>`; return; }
  const ins = (a) => a.insights || {};
  const totalSpend = A.list.reduce((s, a) => s + (ins(a).spend || 0), 0), totalReach = A.list.reduce((s, a) => s + (ins(a).reach || 0), 0);
  const kpi = (icn, label, val, foot) => `<div class="card kpi"><div class="k-top"><span class="k-ic">${ic(icn, 'sm')}</span>${label}</div><div class="k-val num">${val}</div><div class="k-foot">${foot}</div></div>`;
  const posted = S.jobs.filter((j) => j.status === 'done' && j.results && j.results.instagram).slice(0, 12);
  const adStatus = { ativo: 'ok', pausado: 'warn', terminado: '', erro: 'bad', cancelado: 'strike', criando: 'info' };
  $('#view').innerHTML = `
    ${!A.monthlyCap ? `<div class="note warn mb-16">${ic('alert')}<span>Anúncios desligados: defina o <a href="#/ajustes/anuncios">teto de gasto por mês</a> para liberar.</span></div>` : ''}
    <div class="kpis" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">
      ${kpi('wallet', 'Reservado no mês', brl(A.monthSpend), A.monthlyCap ? `de ${brl(A.monthlyCap)}` : 'sem teto')}
      ${kpi('target', 'Anúncios ativos', nf(A.list.filter((a) => a.status === 'ativo').length), `${nf(A.list.length)} no total`)}
      ${kpi('wallet', 'Gasto real', brl(totalSpend), 'segundo a Meta')}
      ${kpi('users', 'Pessoas alcançadas', compact(totalReach), totalSpend && totalReach ? `${brl((totalSpend / totalReach) * 1000)} por mil` : '—')}
    </div>
    <div class="grid dash-main">
      <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Seus anúncios</h3></div></div>
        <div class="tablewrap"><table class="table"><thead><tr><th>Post</th><th>Situação</th><th class="r">Valor</th><th class="r hide-sm">Gasto</th><th class="r hide-sm">Alcance</th><th class="r hide-sm">Resultado</th><th></th></tr></thead><tbody>
        ${A.list.map((a) => `<tr><td><div class="ellip" style="max-width:280px"><b>${esc(a.title || '')}</b></div><div class="xs muted">${esc(a.profileName)} · ${esc(A.goals[a.goal] || a.goal)} · ${nf(a.days)} dia(s)</div>${a.error ? `<div class="xs" style="color:var(--bad)">${esc(a.error.slice(0, 160))}</div>` : ''}</td>
          <td><span class="badge ${adStatus[a.status] || ''}"><i class="dot"></i>${esc(a.status)}</span></td><td class="r num">${brl(a.budget)}</td><td class="r num hide-sm">${brl(ins(a).spend)}</td><td class="r num hide-sm">${compact(ins(a).reach)}</td>
          <td class="r num hide-sm">${a.goal === 'visualizacoes' ? compact(ins(a).thruplays) + ' views' : a.goal === 'engajamento' ? compact(ins(a).engagement) + ' interações' : compact(ins(a).impressions) + ' exibições'}</td>
          <td class="r"><span class="row nowrap end">${a.status === 'ativo' ? `<button class="btn sm" data-ad="${esc(a.id)}" data-a="pausar">Pausar</button>` : ''}${a.status === 'pausado' ? `<button class="btn sm" data-ad="${esc(a.id)}" data-a="retomar">Retomar</button>` : ''}${['ativo', 'pausado'].includes(a.status) ? `<button class="btn sm danger" data-ad="${esc(a.id)}" data-a="cancelar">Encerrar</button>` : ''}</span></td></tr>`).join('') || `<tr><td colspan="7"><div class="empty">${ic('megaphone')}<div>Nenhum anúncio ainda.</div></div></td></tr>`}
        </tbody></table></div></div>
      <div class="stack gap-16">
        <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Sugestões do KatCod</h3><p>Posts da semana acima da média</p></div></div><div class="card-b tight"><div class="list">
          ${A.suggestions.map((s) => `<div class="li"><div class="grow"><div class="t ellip">${esc(s.title)}</div><div class="s">${esc(s.profileName)} · ${compact(s.score)} pontos (média ${compact(s.avg)})</div></div><button class="btn sm pri" data-boost="${esc(s.jobId)}">Impulsionar</button></div>`).join('') || `<div class="empty">Sem sugestões agora. Ative anúncios no perfil (Perfil → Anúncios).</div>`}</div></div></div>
        <div class="card"><div class="card-h"><div class="grow"><h3 class="h2">Impulsionar um post</h3><p>Últimos publicados no Instagram</p></div></div><div class="card-b tight"><div class="list">
          ${posted.map((j) => `<div class="li"><div class="grow"><div class="t ellip">${esc(j.title || '')}</div><div class="s">${esc(j.profileName)} · ${TYPE[j.type]} · ${fmtDT(j.postedAt || j.createdAt)}</div></div><button class="btn sm" data-boost="${esc(j.id)}">${ic('megaphone', 'sm')}</button></div>`).join('') || '<div class="empty">Nenhum post publicado ainda.</div>'}</div></div></div>
      </div>
    </div>`;
  $('#bAdRef').onclick = (e) => busy(e.currentTarget, async () => { await api('/api/ads/refresh', { body: {} }); viewAnuncios(); toast('Números dos anúncios atualizados'); });
  $$('[data-boost]').forEach((b) => (b.onclick = () => boostDialog(S.jobs.find((j) => j.id === b.dataset.boost) || { id: b.dataset.boost })));
  $$('[data-ad]').forEach((b) => (b.onclick = async () => {
    const act = b.dataset.a;
    if (act === 'cancelar' && !(await ask('Encerrar este anúncio?', 'Encerrar', 'Voltar', true, 'Ele para de rodar e não pode ser reativado. O que já foi gasto não volta.'))) return;
    await busy(b, async () => { await api(`/api/ads/${b.dataset.ad}/${act}`, { body: {} }); toast('Feito'); viewAnuncios(); });
  }));
}
function boostDialog(j) {
  const cap = (S.ads || {}).monthlyCap || 0, used = (S.ads || {}).monthSpend || 0;
  modal(`<div class="card-h"><div class="grow"><h3 class="h2">Impulsionar post</h3><p class="ellip">${esc(j.title || '')}</p></div><button class="btn icon sm ghost" data-close>${ic('x', 'sm')}</button></div>
    <div class="card-b fields">
      <div class="fields f2"><label class="field"><span>Valor total (R$)</span><input type="number" id="adV" min="6" step="1" value="30"></label><label class="field"><span>Por quantos dias</span><input type="number" id="adD" min="1" max="30" value="3"></label></div>
      <label class="field"><span>Objetivo</span><select id="adG"><option value="alcance">Alcance (mais pessoas veem)</option>${j.type === 'video' || j.type === 'edit' ? '<option value="visualizacoes">Visualizações do vídeo</option>' : ''}<option value="engajamento">Engajamento (curtidas e comentários)</option></select></label>
      <div id="adPrev"><button class="btn" id="adPrevBtn">${ic('target', 'sm')}Ver o público que a IA montou</button></div>
      <div class="note">${ic('wallet')}<span id="adSum"></span></div>
      <label class="switch"><span><b>Confirmo o valor</b><small>A Meta cobra na conta de anúncios e no cartão cadastrados por você.</small></span><input type="checkbox" id="adOk"></label>
    </div>
    <div class="card-f"><button class="btn" data-close>Cancelar</button><button class="btn pri" id="adGo" disabled>${ic('megaphone', 'sm')}Criar anúncio</button></div>`, true);
  let preview = null;
  const sum = () => {
    const v = Number($('#adV').value) || 0, d = Math.max(1, Number($('#adD').value) || 1);
    $('#adSum').innerHTML = `${brl(v)} em ${d} dia(s) = cerca de ${brl(v / d)} por dia. ${cap ? `Teto do mês: ${brl(cap)} (já reservado ${brl(used)}).` : '<b>Defina o teto do mês em Ajustes → Anúncios.</b>'}`;
    $('#adGo').disabled = !$('#adOk').checked || !cap || v < 6;
  };
  sum();
  ['adV', 'adD', 'adOk'].forEach((id) => ($('#' + id).oninput = sum));
  $('#adOk').onchange = sum;
  $('#adG').onchange = () => { preview = null; $('#adPrev').innerHTML = `<button class="btn" id="adPrevBtn">${ic('target', 'sm')}Ver o público que a IA montou</button>`; bindPrev(); };
  const bindPrev = () => ($('#adPrevBtn').onclick = (e) => busy(e.currentTarget, async () => {
    preview = await api('/api/ads/preview', { body: { profileId: j.profileId, jobId: j.id, goal: $('#adG').value } });
    const t = preview.targeting, ai = preview.ai;
    $('#adPrev').innerHTML = `<div class="note ok">${ic('target')}<span><b>Público:</b> ${esc(ai.why)}<br>Idade ${t.age_min}–${t.age_max}${t.genders ? (t.genders[0] === 1 ? ' · homens' : ' · mulheres') : ''} · ${preview.regions.length ? esc(preview.regions.map((r) => r.name).join(', ')) : 'Brasil inteiro'}<br>Interesses: ${esc(preview.interests.map((i) => i.name).join(', ') || 'amplo')}</span></div>`;
  }));
  bindPrev();
  $('#adGo').onclick = (ev) => busy(ev.currentTarget, async () => {
    await api('/api/ads', { body: { confirm: true, profileId: j.profileId, jobId: j.id, budget: Number($('#adV').value), days: Number($('#adD').value), goal: $('#adG').value, targeting: preview ? preview.targeting : null, why: preview ? preview.ai.why : '' } });
    closeModal(); toast('Anúncio criado'); await refresh(); location.hash = '#/anuncios'; render();
  });
}

/* =====================================================================
   ASSISTENTE
   ===================================================================== */
function chatHtml() {
  const c = S.conversation || [];
  if (!c.length) return `<div class="empty">${ic('chat')}<div>Peça qualquer coisa: “posta um vídeo extra no Caso Homicida às 21h”, “muda os carrosséis para 12:00 e 18:30”.</div></div>`;
  return c.map((m) => `<div class="msg ${m.role === 'voce' ? 'voce' : 'nara'}">${esc(m.text)}<small>${new Date(m.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</small></div>`).join('');
}
function renderChat() { const c = $('#chat'); if (!c) return; c.innerHTML = chatHtml(); c.scrollTop = c.scrollHeight; }
async function viewAssistente() {
  if (!VOICES) VOICES = await api('/api/voices').catch(() => ({ narration: [], nara: [] }));
  SDRAFT = {};
  const n = S.settings.nara, x = S.system.xiaozhi || {};
  setHeader('Assistente', 'Converse com o KatCod por aqui ou pelo Atom. Ele muda qualquer configuração.', `<button class="btn" id="bBrief">${ic('mic', 'sm')}Resumo falado</button>`);
  $('#view').innerHTML = `<div class="grid dash-main">
    <div class="card" style="display:flex;flex-direction:column"><div class="chat" id="chat"></div>
      <div class="sugs">${['Como estão os perfis hoje?', 'Qual post foi melhor essa semana?', 'Posta um carrossel extra às 20:00', 'Pausa tudo até amanhã'].map((t) => `<button class="sug" data-sug="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <form class="composer" id="chatForm"><input id="chatIn" type="text" placeholder="Escreva para o KatCod…" autocomplete="off"><button class="btn pri icon" aria-label="Enviar">${ic('send', 'sm')}</button></form></div>
    <div class="stack gap-16">
      ${card('Voz e jeito do assistente', 'Voz grátis da Microsoft', `<div class="fields">
        <label class="field"><span>Voz</span><select data-s="nara.voice">${(VOICES.nara || []).map((v) => `<option value="${esc(v.name)}" ${v.name === n.voice ? 'selected' : ''}>${esc(v.label)} · ${esc(v.gender)}</option>`).join('')}</select></label>
        <label class="switch"><span><b>Falar pelas caixas de som do PC</b></span><input type="checkbox" data-s="nara.speakOnPhone" ${n.speakOnPhone ? 'checked' : ''}></label>
        <label class="field"><span>Resumo automático todo dia às</span><input type="time" data-s="nara.briefingTime" value="${esc(n.briefingTime || '')}"></label>
        <label class="field"><span>Como ele te chama</span><input type="text" data-s="nara.ownerName" value="${esc(n.ownerName || '')}"></label>
        <label class="field"><span>Personalidade</span><textarea data-s="nara.persona" rows="3" placeholder="Vazio = despojada e bem-humorada">${esc(n.persona || '')}</textarea></label>
        <button class="btn" id="bVoice">${ic('play', 'sm')}Ouvir a voz</button></div>`)}
      ${card('Atom (xiaozhi)', x.status === 'conectado' ? '<span class="badge ok"><i class="dot"></i>conectado</span>' : esc(x.status || 'desligado'), `<div class="fields">
        <label class="switch"><span><b>Ligar a ponte com o xiaozhi</b></span><input type="checkbox" data-s="xiaozhi.enabled" ${(S.settings.xiaozhi || {}).enabled ? 'checked' : ''}></label>
        <label class="field"><span>Endereço MCP</span><input type="text" class="secret" data-s="xiaozhi.endpoint" placeholder="${esc((S.settings.xiaozhi || {}).endpoint || 'wss://api.xiaozhi.me/mcp/?token=…')}" autocomplete="off" readonly onfocus="this.removeAttribute('readonly')"></label>
        ${x.lastCall ? `<small class="help">Último pedido: ${esc(x.lastTool)} às ${new Date(x.lastCall).toLocaleTimeString('pt-BR')}</small>` : ''}</div>`)}
    </div></div>`;
  renderChat();
  $$('[data-sug]').forEach((b) => (b.onclick = () => { $('#chatIn').value = b.dataset.sug; $('#chatIn').focus(); }));
  $('#chatForm').onsubmit = async (e) => {
    e.preventDefault();
    const t = $('#chatIn').value.trim(); if (!t) return;
    $('#chatIn').value = '';
    S.conversation.push({ role: 'voce', text: t, at: new Date().toISOString() }, { role: 'nara', text: '…', at: new Date().toISOString() });
    renderChat();
    try { await api('/api/nara/command', { body: { text: t } }); } catch (err) { toast(err.message, true); }
    await refresh(); renderChat();
  };
  $('#bBrief').onclick = (e) => busy(e.currentTarget, async () => { await api('/api/nara/briefing', { body: {} }); await refresh(); renderChat(); });
  $('#bVoice').onclick = (e) => busy(e.currentTarget, async () => { if (dirty) await saveSettings(); await api('/api/nara/test-voice', { body: {} }); toast('Ele falou pelas caixas de som'); });
  bindSettings();
}

/* =====================================================================
   AJUSTES
   ===================================================================== */
const ATABS = [['integracoes', 'Integrações', 'key'], ['anuncios', 'Anúncios', 'megaphone'], ['geral', 'Geral', 'gear'], ['fontes', 'Fontes', 'type'], ['sistema', 'Sistema', 'terminal']];
function key(label, f, ph, help) {
  const v = getPath(S.settings, f) || '';
  return `<label class="field"><span>${label} ${v ? '<span class="badge ok" style="height:20px">salva</span>' : ''}</span><input type="text" class="secret" data-s="${f}" placeholder="${esc(v || ph)}" autocomplete="off" spellcheck="false" readonly onfocus="this.removeAttribute('readonly')">${help ? `<small>${help}</small>` : ''}</label>`;
}
function plain(label, f, ph = '', help = '') {
  return `<label class="field"><span>${label}</span><input type="text" data-s="${f}" value="${esc(getPath(S.settings, f) || '')}" placeholder="${esc(ph)}">${help ? `<small>${help}</small>` : ''}</label>`;
}
async function viewAjustes(tab = 'integracoes') {
  if (!ATABS.some((t) => t[0] === tab)) tab = 'integracoes';
  SDRAFT = {};
  const s = S.settings;
  setHeader('Ajustes', 'Configure uma vez. O KatCod roda neste computador 24 h, mesmo com o painel fechado.', `<button class="btn pri" id="bTest">${ic('check', 'sm')}Testar chaves</button>`);
  const tabs = `<nav class="tabs">${ATABS.map(([k, t, i]) => `<a href="#/ajustes/${k}" class="${tab === k ? 'on' : ''}">${ic(i, 'sm')}${t}</a>`).join('')}</nav><div id="testOut"></div>`;
  let body = '';
  if (tab === 'integracoes') body = `<div class="grid cols-2">
    ${card('Claude (motor)', s.anthropicKey ? 'Usando chave de API' : 'Usando a assinatura Claude deste computador', `<div class="fields">${key('Chave de API da Claude (opcional)', 'anthropicKey', 'vazio = assinatura deste PC', 'Para clientes, use a chave de API (console.anthropic.com).')}
      <label class="field"><span>Capricho</span><select data-s="claudeEffort">${[['low', 'Rápido'], ['medium', 'Equilibrado'], ['high', 'Caprichado']].map(([k, t]) => `<option value="${k}" ${s.claudeEffort === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="switch"><span><b>Pesquisar atualidades na internet</b><small>Antes de escolher cada tema.</small></span><input type="checkbox" data-s="webTrends" ${s.webTrends !== false ? 'checked' : ''}></label></div>`)}
    ${card('Voz, imagens e escuta', '', `<div class="fields">${key('Fish Audio (narração)', 'fishKey', 'sk-…', 'fish.audio → API Keys')}${key('fal.ai (imagens por IA)', 'falKey', 'fal_sk_…', 'fal.ai → Keys')}${key('Groq (legendas, edição e voz do Atom)', 'groqKey', 'gsk_…', 'console.groq.com → API Keys (grátis)')}${key('DeepSeek (conversa do KatCod, opcional)', 'deepseekKey', 'sk-…')}</div>`)}
    ${card('TikTok', 'App do TikTok for Developers (Content Posting API)', `<div class="fields">${plain('Client Key', 'tiktokClientKey', 'aw…')}${key('Client Secret', 'tiktokClientSecret', '…')}${plain('Redirect URI', 'tiktokRedirectUri', 'https://…/tiktok-retorno.html', 'O mesmo endereço cadastrado no app do TikTok.')}</div>`)}
    ${card('YouTube', 'App do Google Cloud (YouTube Data API v3)', `<div class="fields">${plain('Client ID', 'youtubeClientId', '…apps.googleusercontent.com')}${key('Client Secret', 'youtubeClientSecret', 'GOCSPX-…')}</div>`)}
  </div>`;
  if (tab === 'anuncios') body = `<div class="grid cols-2">
    ${card('Teto de gasto', 'Somando todos os perfis, por mês', `<div class="fields"><label class="field"><span>Máximo por mês (R$)</span><input type="number" min="0" step="10" data-s="ads.monthlyCap" value="${esc((s.ads || {}).monthlyCap || 0)}"><small>0 = anúncios desligados. O KatCod recusa qualquer anúncio que passe deste valor.</small></label></div>`)}
    ${card('Como liberar', '', `<div class="stack small"><div class="note">${ic('info')}<span>1) Crie uma conta de anúncios no Gerenciador de Negócios da Meta e cadastre o cartão.<br>2) Gere o token com as permissões ads_management, ads_read, pages_show_list, pages_read_engagement e business_management.<br>3) Em cada perfil, aba Anúncios, escolha a conta e a página.</span></div></div>`)}
  </div>`;
  if (tab === 'geral') body = `<div class="grid cols-2">
    ${card('Geral', '', `<div class="fields">${plain('Fuso horário', 'timezone')}${plain('Claude do design (carrossel, capa, animação)', 'claudeModel')}${plain('Claude da escrita (temas, roteiros)', 'claudeWriterModel')}
      <label class="field"><span>Nova senha do painel</span><input type="text" class="secret" data-s="newAdminToken" placeholder="vazio = mantém" autocomplete="off" readonly onfocus="this.removeAttribute('readonly')"></label></div>`)}
  </div>`;
  if (tab === 'fontes') { await loadFonts(); body = card('Fontes', 'Cole o código de incorporação do Google Fonts (fonts.google.com → Get embed code). Ficam disponíveis em todos os perfis.', `<div class="fields"><textarea id="fontCode" class="code" style="min-height:90px" placeholder='&lt;link href="https://fonts.googleapis.com/css2?family=Oswald:wght@400;700&amp;display=swap" rel="stylesheet"&gt;'></textarea>
    <div class="row between"><small class="help">Também aceita só os nomes: “Inter, Oswald”.</small><button class="btn pri" id="fontAdd">Baixar fontes</button></div>
    <div class="chips">${FONTLIB.map((f) => `<span class="chip" style="font-family:'nf-${esc(f.file)}'">${esc(f.label)}<button type="button" data-delfont="${esc(f.file)}" title="Remover">${ic('x', 'sm')}</button></span>`).join('')}</div></div>`); }
  if (tab === 'sistema') body = `<div class="grid cols-2">
    ${card('Acesso', '', `<div class="stack small"><div>Neste PC: <code class="mono">http://localhost:${S.system.port}</code></div>${(S.system.addresses || []).map((a) => `<div>Na rede: <code class="mono">http://${esc(a)}:${S.system.port}</code></div>`).join('')}<div class="muted">Ligado há ${Math.floor(S.system.uptime / 3600)} h · Node ${esc(S.system.node)} · ${nf(S.system.freeMem)} MB livres</div></div>`)}
    ${card('Registro', 'Últimos eventos', `<div class="logs" id="logs">${(S.logs || []).map(esc).join('\n')}</div>`, 'full')}
  </div>`;
  $('#view').innerHTML = tabs + body;
  const lg = $('#logs'); if (lg) lg.scrollTop = lg.scrollHeight;
  bindSettings();
  $('#bTest').onclick = (e) => busy(e.currentTarget, async () => {
    if (dirty) await saveSettings();
    $('#testOut').innerHTML = `<div class="note mb-16">${ic('clock')}<span>Testando… (uns 20 segundos)</span></div>`;
    const r = await api('/api/test/keys', { body: {} });
    $('#testOut').innerHTML = `<div class="card mb-16"><div class="card-b tight"><div class="list">${Object.entries(r).map(([k, v]) => `<div class="li"><div class="grow"><div class="t">${esc(k)}</div></div><span class="badge ${/ok/.test(v) ? 'ok' : /não configurada/.test(v) ? '' : 'bad'}">${esc(String(v).replace(/[✅❌]/g, '').trim())}</span></div>`).join('')}</div></div></div>`;
  });
  const add = $('#fontAdd');
  if (add) add.onclick = (e) => busy(e.currentTarget, async () => { const r = await api('/api/fonts', { body: { code: $('#fontCode').value } }); toast(`${r.added.length} variação(ões) instalada(s)`); render(); });
  $$('[data-delfont]').forEach((b) => (b.onclick = async () => { if (!(await ask('Remover esta fonte?', 'Remover', 'Cancelar', true))) return; await api('/api/fonts/' + encodeURIComponent(b.dataset.delfont), { method: 'DELETE' }); render(); }));
}
function bindSettings() {
  $$('[data-s]').forEach((el) => {
    const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value.trim();
      if (el.classList.contains('secret') && !v) { delete SDRAFT[el.dataset.s]; if (!Object.keys(SDRAFT).length) setDirty(false); return; }
      if (el.classList.contains('secret') && v === TOKEN && el.dataset.s !== 'newAdminToken') { el.value = ''; toast('O navegador colou a senha do painel neste campo. Cole a chave certa.', true); return; }
      setPath(SDRAFT, el.dataset.s, v);
      setDirty(true, saveSettings);
    });
  });
}
async function saveSettings() {
  await api('/api/settings', { body: SDRAFT });
  if (SDRAFT.newAdminToken) { TOKEN = SDRAFT.newAdminToken; store.set('naraToken', TOKEN); }
  SDRAFT = {}; setDirty(false); await refresh(); toast('Ajustes salvos'); render();
}

/* =====================================================================
   início
   ===================================================================== */
let pollTimer = null;
async function start() {
  try { await refresh(); } catch (e) { if (!TOKEN) return; $('#loginErr').textContent = e.message; return; }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  render();
  clearInterval(pollTimer);
  pollTimer = setInterval(async () => {
    if (document.hidden) return;
    const { v } = route();
    try {
      await refresh();
      const busyUi = document.querySelector('.job.open, video, #chatIn:focus, #modal, input:focus, textarea:focus');
      if (['painel', 'esteira', 'conteudos'].includes(v) && !busyUi && !dirty) render();
      else if (v === 'assistente') renderChat();
    } catch (_) {}
  }, 15000);
}
if (TOKEN) start(); else logout();

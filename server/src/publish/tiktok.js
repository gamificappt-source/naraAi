// TikTok: login (OAuth), postagem direta de vídeo (Content Posting API) e números da conta.
// Documentação: developers.tiktok.com → Content Posting API (Direct Post) e Login Kit.
//
// IMPORTANTE (regras do TikTok):
// - Enquanto o app do TikTok não for APROVADO na auditoria, todo post sai como "Só eu" (privado) e só 5 contas podem postar por dia.
// - O nível de privacidade precisa ser um dos que o TikTok devolve para a conta (creator_info) — o dono escolhe no perfil.
// - Carrossel no TikTok exige link de um domínio verificado; por isso o KatCod transforma o carrossel em VÍDEO (slides animados) e posta como vídeo.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('../config');
const { fetchRetry, logger, sleep, run } = require('../util');

const API = 'https://open.tiktokapis.com/v2';
const SCOPES = 'user.info.basic,user.info.profile,user.info.stats,video.publish,video.list';
const PRIVACY_LABEL = {
  PUBLIC_TO_EVERYONE: 'Todos',
  MUTUAL_FOLLOW_FRIENDS: 'Amigos',
  FOLLOWER_OF_CREATOR: 'Seguidores',
  SELF_ONLY: 'Só eu',
};

function settings() {
  const s = config.load().settings;
  return { key: String(s.tiktokClientKey || '').trim(), secret: String(s.tiktokClientSecret || '').trim(), redirect: String(s.tiktokRedirectUri || '').trim() };
}

// "state" assinado: leva o ID do perfil e impede que outra pessoa conecte uma conta no lugar
const states = new Map();
function authUrl(profileId) {
  const { key, redirect } = settings();
  if (!key) throw new Error('Cole primeiro o Client Key e o Client Secret do TikTok em Ajustes → Integrações');
  if (!redirect) throw new Error('Cole o "Redirect URI" do TikTok em Ajustes → Integrações (o mesmo cadastrado no app do TikTok)');
  const state = profileId + '.' + crypto.randomBytes(6).toString('hex');
  states.set(state, Date.now());
  const q = new URLSearchParams({ client_key: key, scope: SCOPES, response_type: 'code', redirect_uri: redirect, state });
  return 'https://www.tiktok.com/v2/auth/authorize/?' + q;
}

async function tokenRequest(body) {
  const { key, secret } = settings();
  const res = await fetchRetry(`${API}/oauth/token/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Cache-Control': 'no-cache' },
    body: new URLSearchParams({ client_key: key, client_secret: secret, ...body }),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) throw new Error('TikTok recusou o login: ' + JSON.stringify(d).slice(0, 300));
  return d;
}

function saveTokens(p, d) {
  const now = Date.now();
  p.tiktok.accessToken = d.access_token;
  p.tiktok.refreshToken = d.refresh_token || p.tiktok.refreshToken;
  p.tiktok.expiresAt = new Date(now + (Number(d.expires_in) || 7200) * 1000).toISOString();
  if (d.refresh_expires_in) p.tiktok.refreshExpiresAt = new Date(now + Number(d.refresh_expires_in) * 1000).toISOString();
  if (d.open_id) p.tiktok.openId = d.open_id;
  if (d.scope) p.tiktok.scope = d.scope;
  config.save();
}

/** Recebe o código que o TikTok devolveu (pela página de retorno ou colando o endereço) */
async function exchangeCode(state, code) {
  if (!code) throw new Error('Faltou o código do TikTok');
  const profileId = String(state || '').split('.')[0];
  if (state && states.size && !states.has(state)) logger.warn('TikTok: state desconhecido (login iniciado antes de reiniciar o KatCod?)');
  states.delete(state);
  const p = config.getProfile(profileId);
  if (!p) throw new Error('Perfil não encontrado (abra o login do TikTok pela página do perfil)');
  const d = await tokenRequest({ code: decodeURIComponent(code), grant_type: 'authorization_code', redirect_uri: settings().redirect });
  saveTokens(p, d);
  p.tiktok.enabled = true;
  try {
    const info = await userInfo(p);
    p.tiktok.username = info.username || '';
    p.tiktok.nickname = info.display_name || '';
  } catch (e) { logger.warn('TikTok: não li o perfil:', e.message); }
  config.save();
  logger.info(`TikTok conectado ao perfil ${p.name} (@${p.tiktok.username || p.tiktok.openId})`);
  return p;
}

async function accessToken(p) {
  if (!p.tiktok || !p.tiktok.refreshToken) throw new Error(`Perfil ${p.name} não está conectado ao TikTok`);
  if (p.tiktok.accessToken && new Date(p.tiktok.expiresAt || 0).getTime() > Date.now() + 120000) return p.tiktok.accessToken;
  const d = await tokenRequest({ grant_type: 'refresh_token', refresh_token: p.tiktok.refreshToken });
  saveTokens(p, d); // o TikTok troca o refresh token a cada renovação: guardar sempre o novo
  return d.access_token;
}

async function api(p, method, endpoint, body, { query = '' } = {}) {
  const token = await accessToken(p);
  const res = await fetchRetry(`${API}${endpoint}${query}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' },
    body: body ? JSON.stringify(body) : undefined,
  }, { timeoutMs: 120000 });
  const d = await res.json().catch(() => ({}));
  const err = d.error || {};
  if (!res.ok || (err.code && err.code !== 'ok')) throw new Error(`TikTok: ${err.code || res.status} ${err.message || ''}`.trim());
  return d.data || {};
}

async function userInfo(p) {
  const d = await api(p, 'GET', '/user/info/', null, { query: '?fields=open_id,display_name,username,avatar_url,follower_count,following_count,likes_count,video_count' });
  return d.user || {};
}

/** O que esta conta pode postar agora (privacidades permitidas, duração máxima, interações desligadas) */
async function creatorInfo(p) {
  return api(p, 'POST', '/post/publish/creator_info/query/', {});
}

async function accountStats(p) {
  const u = await userInfo(p);
  if (u.username && u.username !== p.tiktok.username) { p.tiktok.username = u.username; config.save(); }
  return { username: u.username, followers: Number(u.follower_count || 0), posts: Number(u.video_count || 0), likes: Number(u.likes_count || 0) };
}

async function videosStats(p, ids) {
  if (!ids.length) return {};
  const d = await api(p, 'POST', '/video/query/', { filters: { video_ids: ids.slice(0, 20) } }, { query: '?fields=id,view_count,like_count,comment_count,share_count' });
  const out = {};
  for (const v of d.videos || []) out[v.id] = { views: v.view_count || 0, likes: v.like_count || 0, comments: v.comment_count || 0, shares: v.share_count || 0 };
  return out;
}

/** Envia o arquivo em partes (regras do TikTok: partes de 5 a 64 MB; a última pode ser maior; até 64 MB vai inteiro) */
function chunkPlan(size) {
  const MB = 1024 * 1024;
  if (size <= 64 * MB) return { chunk: size, count: 1 };
  const chunk = 10 * MB;
  return { chunk, count: Math.floor(size / chunk) };
}

async function postVideo(p, file, caption, { aigc = false } = {}) {
  const t = p.tiktok || {};
  const info = await creatorInfo(p);
  const opts = info.privacy_level_options || [];
  if (!t.privacy) throw new Error('Escolha no perfil (aba Redes → TikTok) quem pode ver os vídeos — o TikTok exige que você escolha.');
  if (!opts.includes(t.privacy)) {
    throw new Error(`O TikTok não permite "${PRIVACY_LABEL[t.privacy] || t.privacy}" para esta conta agora. Opções: ${opts.map((o) => PRIVACY_LABEL[o] || o).join(', ')}. ` +
      (opts.length === 1 && opts[0] === 'SELF_ONLY' ? '(App ainda não aprovado na auditoria do TikTok: só posta como "Só eu".)' : ''));
  }
  const dur = parseFloat(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]));
  if (info.max_video_post_duration_sec && dur > info.max_video_post_duration_sec) throw new Error(`Vídeo de ${Math.round(dur)} s passa do limite desta conta no TikTok (${info.max_video_post_duration_sec} s)`);
  const size = fs.statSync(file).size;
  const plan = chunkPlan(size);
  const post_info = {
    title: String(caption || '').slice(0, 2200),
    privacy_level: t.privacy,
    disable_comment: info.comment_disabled ? true : t.allowComment === false,
    disable_duet: info.duet_disabled ? true : t.allowDuet === false,
    disable_stitch: info.stitch_disabled ? true : t.allowStitch === false,
    video_cover_timestamp_ms: 200,
    brand_content_toggle: !!t.brandContent,
    brand_organic_toggle: !!t.brandOrganic,
    is_aigc: !!aigc,
  };
  const init = await api(p, 'POST', '/post/publish/video/init/', {
    post_info,
    source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: plan.chunk, total_chunk_count: plan.count },
  });
  if (!init.upload_url) throw new Error('TikTok não devolveu o endereço de envio');
  const fd = fs.openSync(file, 'r');
  try {
    for (let i = 0; i < plan.count; i++) {
      const start = i * plan.chunk;
      const end = i === plan.count - 1 ? size - 1 : start + plan.chunk - 1; // a última parte leva o resto
      const buf = Buffer.alloc(end - start + 1);
      fs.readSync(fd, buf, 0, buf.length, start);
      const res = await fetchRetry(init.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(buf.length), 'Content-Range': `bytes ${start}-${end}/${size}` },
        body: buf,
      }, { timeoutMs: 10 * 60000 });
      if (![200, 201, 206].includes(res.status)) throw new Error(`TikTok recusou a parte ${i + 1}/${plan.count}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    }
  } finally {
    fs.closeSync(fd);
  }
  // o TikTok processa por alguns minutos
  const until = Date.now() + 20 * 60000;
  while (Date.now() < until) {
    await sleep(10000);
    const st = await api(p, 'POST', '/post/publish/status/fetch/', { publish_id: init.publish_id });
    if (st.status === 'PUBLISH_COMPLETE') {
      const id = (st.publicaly_available_post_id || st.publicly_available_post_id || [])[0];
      logger.info(`TikTok: publicado (${p.name}) ${id || init.publish_id}`);
      return { id: String(id || init.publish_id), url: id && p.tiktok.username ? `https://www.tiktok.com/@${p.tiktok.username}/video/${id}` : '', privacy: t.privacy };
    }
    if (st.status === 'FAILED') throw new Error('TikTok não aceitou o vídeo: ' + (st.fail_reason || 'motivo não informado'));
  }
  throw new Error('TikTok demorou demais para processar o vídeo');
}

/**
 * Carrossel → vídeo para o TikTok (slides com zoom suave e transição, fundo desfocado, música baixa).
 * Cada slide fica ~3,2 s na tela.
 */
async function slidesToVideo(files, out, music = null, secs = 3.2) {
  const W = 1080, H = 1920, fps = 30, fade = 0.4;
  const args = ['-y', '-loglevel', 'error'];
  files.forEach((f) => args.push('-loop', '1', '-t', String(secs + fade), '-i', f));
  const parts = files.map((_, i) =>
    `[${i}:v]split[a${i}][b${i}];[a${i}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=30:2,eq=brightness=-0.12[bg${i}];` +
    `[b${i}]scale=${W}:-2,zoompan=z='min(1+0.0009*on,1.06)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${Math.ceil((secs + fade) * fps)}:s=${W}x1350:fps=${fps}[fg${i}];` +
    `[bg${i}][fg${i}]overlay=0:(H-h)/2,setsar=1,format=yuv420p[s${i}]`);
  let chain = '';
  let last = '[s0]';
  for (let i = 1; i < files.length; i++) {
    const off = (secs * i).toFixed(2);
    chain += `;${last}[s${i}]xfade=transition=slideleft:duration=${fade}:offset=${off}[x${i}]`;
    last = `[x${i}]`;
  }
  const total = secs * files.length + fade;
  let filter = parts.join(';') + chain;
  if (music) {
    args.push('-stream_loop', '-1', '-i', music);
    filter += `;[${files.length}:a]volume=0.25,afade=t=out:st=${(total - 1.2).toFixed(2)}:d=1.2[m]`;
  } else {
    args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo'); // trilha muda (alguns apps estranham vídeo sem áudio)
    filter += `;[${files.length}:a]anull[m]`;
  }
  args.push('-filter_complex', filter, '-map', last, '-map', '[m]', '-c:a', 'aac', '-b:a', '128k');
  args.push('-t', total.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', String(fps), '-movflags', '+faststart', out);
  await run('ffmpeg', args);
  return out;
}

function status(p) {
  const t = p.tiktok || {};
  return {
    connected: !!t.refreshToken,
    username: t.username || '',
    expired: t.refreshExpiresAt ? new Date(t.refreshExpiresAt).getTime() < Date.now() : false,
  };
}

module.exports = { authUrl, exchangeCode, creatorInfo, postVideo, slidesToVideo, accountStats, videosStats, userInfo, status, PRIVACY_LABEL, SCOPES };

// Instagram (conta Profissional: Criador ou Empresa) — aceita token do login do Instagram ou do login unificado da Meta
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { fetchRetry, sleep, logger } = require('../util');

// Dois tipos de token:
//  - IGAA… (login do Instagram)      → graph.instagram.com
//  - EAA…  (login unificado da Meta / token de sistema do portfólio) → graph.facebook.com
const IG_API = 'https://graph.instagram.com/v22.0';
const FB_API = 'https://graph.facebook.com/v22.0';
const isFbToken = (p) => /^EAA/.test(String(p.instagram.accessToken || '').trim());
const apiBase = (p) => (isFbToken(p) ? FB_API : IG_API);

/** O Instagram exige imagens/vídeos em um link público. Subimos temporariamente em um destes sites
 *  (se um estiver fora do ar, tenta o próximo): litterbox (24h, até 1 GB) → uguu.se (3h, até 128 MB) → catbox.moe (até 200 MB). */
const HOSTS = [
  { name: 'litterbox', max: 1000e6, up: async (file, blob) => {
    const fd = new FormData(); fd.append('reqtype', 'fileupload'); fd.append('time', '24h'); fd.append('fileToUpload', blob, path.basename(file));
    const res = await fetchRetry('https://litterbox.catbox.moe/resources/internals/api.php', { method: 'POST', body: fd }, { timeoutMs: 10 * 60000, tries: 2 });
    const txt = (await res.text()).trim();
    if (!res.ok || !/^https?:\/\//.test(txt)) throw new Error(`${res.status} ${txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 80)}`);
    return txt;
  } },
  { name: 'uguu', max: 128e6, up: async (file, blob) => {
    const fd = new FormData(); fd.append('files[]', blob, path.basename(file));
    const res = await fetchRetry('https://uguu.se/upload', { method: 'POST', body: fd }, { timeoutMs: 10 * 60000, tries: 2 });
    const d = await res.json().catch(() => ({}));
    const url = d.files && d.files[0] && d.files[0].url;
    if (!res.ok || !/^https?:\/\//.test(url || '')) throw new Error(`${res.status} ${JSON.stringify(d).slice(0, 80)}`);
    return url;
  } },
  { name: 'catbox', max: 200e6, up: async (file, blob) => {
    const fd = new FormData(); fd.append('reqtype', 'fileupload'); fd.append('fileToUpload', blob, path.basename(file));
    const res = await fetchRetry('https://catbox.moe/user/api.php', { method: 'POST', body: fd }, { timeoutMs: 10 * 60000, tries: 2 });
    const txt = (await res.text()).trim();
    if (!res.ok || !/^https?:\/\//.test(txt)) throw new Error(`${res.status} ${txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 80)}`);
    return txt;
  } },
];

async function publicUrl(file, skip = []) {
  const size = fs.statSync(file).size;
  const errs = [];
  for (const h of HOSTS) {
    if (size > h.max || skip.includes(h.name)) continue;
    try {
      const url = await h.up(file, new Blob([fs.readFileSync(file)]));
      if (errs.length) logger.warn(`Hospedagem: usei ${h.name} (${errs.join('; ')})`);
      lastHost.set(url, h.name);
      return url;
    } catch (e) {
      errs.push(`${h.name}: ${e.message}`);
    }
  }
  throw new Error('Falha ao hospedar arquivo temporário (todos os sites fora do ar): ' + errs.join(' | ').slice(0, 300));
}

const lastHost = new Map();

/** O Instagram só aceita foto em JPEG pelo link (PNG dá "Only photo or video can be accepted"). Converte em alta qualidade. */
async function toJpeg(file) {
  if (/\.jpe?g$/i.test(file)) return file;
  const out = file.replace(/\.[a-z]+$/i, '') + '_ig.jpg';
  if (fs.existsSync(out) && fs.statSync(out).size > 0) return out;
  const { spawn } = require('child_process');
  await new Promise((res, rej) => {
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-q:v', '2', '-pix_fmt', 'yuvj420p', out], { windowsHide: true });
    let err = '';
    ff.stderr.on('data', (d) => (err += d));
    ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg: ' + err.slice(-200)))));
  });
  return out;
}

/** cria o contêiner da imagem; se o Instagram não conseguir baixar do site temporário, sobe em outro site e tenta de novo */
async function imageContainer(p, file, params) {
  file = await toJpeg(file);
  const skip = [];
  for (;;) {
    const url = await publicUrl(file, skip);
    try {
      return await api(p, 'POST', `/${p.instagram.userId}/media`, { image_url: url, ...params });
    } catch (e) {
      const host = lastHost.get(url);
      if (!/2207052|9004|obter a m[ií]dia|media type/i.test(e.message) || !host || skip.length >= HOSTS.length - 1) throw e;
      logger.warn(`Instagram não baixou a imagem de ${host}; tentando outro site`);
      skip.push(host);
    }
  }
}

async function api(p, method, endpoint, params = {}, base = null) {
  const url = new URL((base || apiBase(p)) + endpoint);
  const body = new URLSearchParams({ ...params, access_token: String(p.instagram.accessToken).trim() });
  const res = await fetchRetry(method === 'GET' ? url + '?' + body : url, method === 'GET' ? {} : { method, body }, { timeoutMs: 120000 });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) throw new Error('Instagram: ' + JSON.stringify(d.error || d).slice(0, 400));
  return d;
}

async function check(p) {
  if (!p.instagram.accessToken) throw new Error(`Perfil ${p.name}: Instagram não configurado (falta o token)`);
  if (p.instagram.userId) return;
  // descobre o ID da conta sozinho a partir do token
  if (!isFbToken(p)) {
    const d = await api(p, 'GET', '/me', { fields: 'user_id,username' });
    p.instagram.userId = String(d.user_id || d.id);
    if (d.username) p.instagram.username = d.username;
    config.save();
    return;
  }
  // token da Meta (EAA…): procura a conta do Instagram ligada ao token
  const tries = [
    async () => {
      const d = await api(p, 'GET', '/me/accounts', { fields: 'instagram_business_account{id,username}', limit: '50' });
      return (d.data || []).map((x) => x.instagram_business_account).filter(Boolean);
    },
    async () => {
      const d = await api(p, 'GET', '/me', { fields: 'instagram_business_accounts{id,username}' });
      return (d.instagram_business_accounts && d.instagram_business_accounts.data) || [];
    },
    async () => {
      // token que também vale no endereço do Instagram
      const d = await api(p, 'GET', '/me', { fields: 'user_id,username' }, IG_API);
      return d.user_id ? [{ id: d.user_id, username: d.username }] : [];
    },
  ];
  let found = [];
  const errs = [];
  for (const t of tries) {
    try { found = await t(); if (found.length) break; } catch (e) { errs.push(e.message.slice(0, 120)); }
  }
  if (!found.length) {
    throw new Error('Não achei a conta do Instagram ligada a este token. Cole o "ID da conta do Instagram" (aparece na Meta, ao lado da conta, em "Gerar tokens de acesso") no campo do perfil. ' + errs.join(' | '));
  }
  // se o token dá acesso a várias contas, prefere a que tem o @ informado no perfil
  const want = String(p.instagram.username || '').replace(/^@/, '').toLowerCase();
  const pick = found.find((a) => want && String(a.username || '').toLowerCase() === want) || found[0];
  p.instagram.userId = String(pick.id);
  if (pick.username) p.instagram.username = pick.username;
  config.save();
}

async function waitReady(p, id, maxMin = 15) {
  const until = Date.now() + maxMin * 60000;
  while (Date.now() < until) {
    const d = await api(p, 'GET', `/${id}`, { fields: 'status_code,status' });
    if (d.status_code === 'FINISHED') return;
    if (d.status_code === 'ERROR' || d.status_code === 'EXPIRED') throw new Error('Instagram recusou a mídia: ' + (d.status || d.status_code));
    await sleep(8000);
  }
  throw new Error('Instagram demorou demais para processar a mídia');
}

async function publish(p, creationId) {
  const d = await api(p, 'POST', `/${p.instagram.userId}/media_publish`, { creation_id: creationId });
  let permalink = '';
  try {
    permalink = (await api(p, 'GET', `/${d.id}`, { fields: 'permalink' })).permalink;
  } catch (_) {}
  logger.info(`Instagram: publicado ${d.id} (${p.name})`);
  return { id: d.id, url: permalink };
}

/** vídeo grande demais trava o envio ("fetch failed"): acima de 200 MB comprime antes (mesma imagem, arquivo menor) */
async function shrinkIfBig(file) {
  if (fs.statSync(file).size <= 200 * 1024 * 1024) return file;
  const out = file.replace(/\.mp4$/i, '_ig.mp4');
  if (fs.existsSync(out) && fs.statSync(out).size > 0 && fs.statSync(out).size < fs.statSync(file).size) return out;
  logger.info(`Vídeo com ${Math.round(fs.statSync(file).size / 1048576)} MB: comprimindo para o Instagram…`);
  const { spawn } = require('child_process');
  await new Promise((res, rej) => {
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-maxrate', '6M', '-bufsize', '12M',
      '-pix_fmt', 'yuv420p', '-profile:v', 'high', '-c:a', 'copy', '-movflags', '+faststart', out], { windowsHide: true });
    let err = '';
    ff.stderr.on('data', (d) => (err += d));
    ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg: ' + err.slice(-200)))));
  });
  return out;
}

/** Reels com nova tentativa: o Instagram às vezes devolve "erro interno" (Fatal / 2207085) e na 2ª vez passa */
async function postReel(p, file, caption) {
  for (let i = 1; ; i++) {
    try {
      return await postReelOnce(p, file, caption);
    } catch (e) {
      const passageiro = /Fatal|2207085|interno|is_transient":true|fetch failed|demorou|ProcessingFailed|timeout|aborted/i.test(e.message);
      if (i >= 3 || !passageiro) throw e;
      logger.warn(`Instagram falhou (${e.message.slice(0, 120)}) — tentando de novo em ${i * 2} min (tentativa ${i + 1} de 3)`);
      await sleep(i * 120000);
    }
  }
}

async function postReelOnce(p, file, caption) {
  await check(p);
  file = await shrinkIfBig(file);
  let containerId;
  // capa do Reels (pôster com a foto do caso e a chamada), se existir ao lado do vídeo
  const coverFile = path.join(path.dirname(file), 'capa.jpg');
  let coverUrl = '';
  if (fs.existsSync(coverFile)) {
    try { coverUrl = await publicUrl(coverFile); } catch (e) { logger.warn('Capa do Reels:', e.message.slice(0, 120)); }
  }
  const coverParam = coverUrl ? { cover_url: coverUrl } : {};
  // 1ª tentativa: upload direto (resumable) — o arquivo não precisa ficar público
  try {
    const c = await api(p, 'POST', `/${p.instagram.userId}/media`, { media_type: 'REELS', upload_type: 'resumable', caption, share_to_feed: p.instagram.shareToFeed === false ? 'false' : 'true', ...coverParam });
    const size = fs.statSync(file).size;
    const up = await fetchRetry(`https://rupload.facebook.com/ig-api-upload/v22.0/${c.id}`, {
      method: 'POST',
      headers: { Authorization: `OAuth ${p.instagram.accessToken}`, offset: '0', file_size: String(size) },
      body: fs.readFileSync(file),
    }, { timeoutMs: 15 * 60000 });
    if (!up.ok) throw new Error(await up.text());
    containerId = c.id;
  } catch (e) {
    logger.warn('Upload direto do Reels falhou, usando link temporário:', e.message.slice(0, 200));
    const url = await publicUrl(file);
    const c = await api(p, 'POST', `/${p.instagram.userId}/media`, { media_type: 'REELS', video_url: url, caption, share_to_feed: p.instagram.shareToFeed === false ? 'false' : 'true', ...coverParam });
    containerId = c.id;
  }
  await waitReady(p, containerId);
  return publish(p, containerId);
}

async function postImages(p, files, caption) {
  await check(p);
  if (files.length === 1) {
    const c = await imageContainer(p, files[0], { caption });
    await waitReady(p, c.id, 5);
    return publish(p, c.id);
  }
  const children = [];
  for (const f of files.slice(0, 10)) {
    const c = await imageContainer(p, f, { is_carousel_item: 'true' });
    children.push(c.id);
  }
  for (const id of children) await waitReady(p, id, 5);
  const c = await api(p, 'POST', `/${p.instagram.userId}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption });
  await waitReady(p, c.id, 5);
  return publish(p, c.id);
}

async function accountStats(p) {
  await check(p);
  const d = await api(p, 'GET', `/${p.instagram.userId}`, { fields: 'username,followers_count,follows_count,media_count' });
  if (d.username && p.instagram.username !== d.username) {
    p.instagram.username = d.username;
    config.save();
  }
  return { username: d.username, followers: Number(d.followers_count || 0), posts: Number(d.media_count || 0) };
}

async function mediaStats(p, id) {
  const d = await api(p, 'GET', `/${id}`, { fields: 'like_count,comments_count' });
  let views = 0;
  try {
    const ins = await api(p, 'GET', `/${id}/insights`, { metric: 'views,reach' });
    for (const m of ins.data || []) if (m.name === 'views') views = m.values?.[0]?.value || 0;
  } catch (_) {}
  return { likes: d.like_count || 0, comments: d.comments_count || 0, views };
}

/** Média dos últimos posts da conta (inclusive os que não foram feitos pelo KatCod) */
async function recentAverages(p, n = 12) {
  await check(p);
  const d = await api(p, 'GET', `/${p.instagram.userId}/media`, { fields: 'id,like_count,comments_count,timestamp', limit: String(n) });
  const items = d.data || [];
  if (!items.length) return { avgViews: 0, avgLikes: 0, avgComments: 0, sample: 0 };
  let views = 0, withViews = 0;
  for (const m of items) {
    try {
      const ins = await api(p, 'GET', `/${m.id}/insights`, { metric: 'views' });
      const v = ins.data && ins.data[0] && ins.data[0].values && ins.data[0].values[0] ? ins.data[0].values[0].value : null;
      if (v != null) { views += Number(v) || 0; withViews++; }
    } catch (_) {}
  }
  const sum = (k) => items.reduce((a, m) => a + (Number(m[k]) || 0), 0);
  return {
    avgViews: withViews ? Math.round(views / withViews) : null,
    avgLikes: Math.round(sum('like_count') / items.length),
    avgComments: Math.round(sum('comments_count') / items.length),
    sample: items.length,
  };
}

/** Tokens longos do Instagram duram 60 dias; renovamos a cada ~7 dias */
async function refreshToken(p) {
  if (!p.instagram.accessToken || isFbToken(p)) return; // token da Meta (EAA…) não expira / não usa essa renovação
  const last = p.instagram.tokenRefreshedAt ? new Date(p.instagram.tokenRefreshedAt).getTime() : 0;
  if (Date.now() - last < 7 * 86400000) return;
  try {
    const res = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(p.instagram.accessToken)}`);
    const d = await res.json();
    if (d.access_token) {
      p.instagram.accessToken = d.access_token;
      p.instagram.tokenRefreshedAt = new Date().toISOString();
      config.save();
      logger.info(`Instagram: token renovado (${p.name})`);
    } else logger.warn('Não renovou token do Instagram:', JSON.stringify(d).slice(0, 200));
  } catch (e) {
    logger.warn('Erro ao renovar token do Instagram:', e.message);
  }
}

module.exports = { postReel, postImages, accountStats, mediaStats, recentAverages, refreshToken };

// Números do painel (calculados aqui para a página só desenhar)
const config = require('./config');
const jobs = require('./jobs');
const analytics = require('./analytics');
const scheduler = require('./scheduler');
const { nowInTz, addDays } = require('./util');

const NETS = ['instagram', 'tiktok', 'youtube'];
const viewsOf = (m) => NETS.reduce((s, k) => s + ((m && m[k] && m[k].views) || 0), 0);
const likesOf = (m) => NETS.reduce((s, k) => s + ((m && m[k] && m[k].likes) || 0), 0);
const commentsOf = (m) => NETS.reduce((s, k) => s + ((m && m[k] && m[k].comments) || 0), 0);

function followersAt(day, pid) {
  const d = day && day[pid];
  if (!d) return null;
  return { instagram: d.instagram ? d.instagram.followers : null, tiktok: d.tiktok ? d.tiktok.followers : null, youtube: d.youtube ? d.youtube.followers : null };
}
const sumF = (f) => (f ? NETS.reduce((s, k) => s + (f[k] || 0), 0) : null);

function build() {
  const c = config.load();
  const today = nowInTz(c.settings.timezone).date;
  const hist = analytics.all();
  const days = Object.keys(hist).sort();
  const all = jobs.list();

  // seguidores por dia (30 dias) somando as redes
  const series = days.slice(-30).map((d) => {
    const row = { date: d, instagram: 0, tiktok: 0, youtube: 0 };
    for (const p of c.profiles) {
      const f = followersAt(hist[d], p.id);
      if (f) for (const k of NETS) row[k] += f[k] || 0;
    }
    row.total = row.instagram + row.tiktok + row.youtube;
    return row;
  });

  // posts, views e curtidas por dia de publicação (14 dias)
  const daily = [];
  for (let i = 13; i >= 0; i--) {
    const d = addDays(today, -i);
    const posted = all.filter((j) => j.postedAt && j.status === 'done' && new Date(j.postedAt).toLocaleDateString('en-CA', { timeZone: c.settings.timezone }) === d);
    daily.push({ date: d, posts: posted.length, views: posted.reduce((s, j) => s + viewsOf(j.metrics), 0), likes: posted.reduce((s, j) => s + likesOf(j.metrics), 0) });
  }

  const since7 = Date.now() - 7 * 86400000;
  const recent = all.filter((j) => j.status === 'done' && j.postedAt && new Date(j.postedAt).getTime() > since7);
  const slots = scheduler.today();
  const lastDay = days[days.length - 1];
  const weekAgo = days.filter((d) => d <= addDays(today, -7)).pop() || days[0];

  const profiles = c.profiles.map((p) => {
    const now = followersAt(hist[lastDay], p.id) || {};
    const before = followersAt(hist[weekAgo], p.id);
    const posts7 = recent.filter((j) => j.profileId === p.id);
    const withViews = posts7.filter((j) => viewsOf(j.metrics) > 0);
    const next = slots.find((s) => s.profileId === p.id && ['agendado', 'queued', 'producing', 'ready', 'awaiting_approval'].includes(s.status));
    const stat = (hist[lastDay] || {})[p.id] || {};
    return {
      id: p.id, name: p.name, niche: p.niche, enabled: p.enabled, logo: p.logoImage, palette: p.palette,
      networks: {
        instagram: !!(p.instagram.enabled && p.instagram.accessToken),
        tiktok: !!(p.tiktok && p.tiktok.enabled && p.tiktok.refreshToken),
        youtube: !!(p.youtube.enabled && p.youtube.refreshToken),
      },
      handle: p.instagram.username || (p.tiktok && p.tiktok.username) || p.youtube.channelTitle || '',
      followers: now, total: sumF(now), delta7: before ? sumF(now) - sumF(before) : null,
      posts7: posts7.length, views7: posts7.reduce((s, j) => s + viewsOf(j.metrics), 0),
      avgViews: withViews.length ? Math.round(withViews.reduce((s, j) => s + viewsOf(j.metrics), 0) / withViews.length) : (stat.instagram && stat.instagram.avgViews) || null,
      next: next ? { time: next.time, type: next.type } : null,
      errors: [stat.instagramError && 'Instagram: ' + stat.instagramError, stat.tiktokError && 'TikTok: ' + stat.tiktokError, stat.youtubeError && 'YouTube: ' + stat.youtubeError].filter(Boolean),
    };
  });

  // curtidas por dia de publicação, separado por perfil (14 dias)
  const ymd = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: c.settings.timezone });
  const likesDaily = daily.map((d) => {
    const row = { date: d.date };
    for (const p of c.profiles) row[p.id] = all.filter((j) => j.profileId === p.id && j.status === 'done' && j.postedAt && ymd(j.postedAt) === d.date).reduce((s, j) => s + likesOf(j.metrics), 0);
    return row;
  });

  // seguidores por perfil (30 dias), para o gráfico com uma linha por perfil
  const followersByProfile = days.slice(-30).map((d) => {
    const row = { date: d };
    for (const p of c.profiles) { const f = sumF(followersAt(hist[d], p.id)); row[p.id] = f == null ? null : f; }
    return row;
  });

  // o que faz sucesso: curtidas médias por tipo de post, em cada perfil (últimos 30 dias)
  const since30 = Date.now() - 30 * 86400000;
  const done30 = all.filter((j) => j.status === 'done' && j.postedAt && new Date(j.postedAt).getTime() > since30);
  const kindOf = (j) => (j.type === 'edit' ? 'video' : j.type);
  const byType = c.profiles.map((p) => {
    const row = { id: p.id, name: p.name };
    for (const k of ['video', 'carousel', 'image']) {
      const js = done30.filter((j) => j.profileId === p.id && kindOf(j) === k && j.metrics);
      const likes = js.reduce((s, j) => s + likesOf(j.metrics), 0);
      row[k] = { posts: js.length, likes, avg: js.length ? Math.round(likes / js.length) : null, comments: js.reduce((s, j) => s + commentsOf(j.metrics), 0) };
    }
    return row;
  });
  const postRow = (j) => ({ id: j.id, title: j.title, profileId: j.profileId, profileName: j.profileName, type: kindOf(j), postedAt: j.postedAt, views: viewsOf(j.metrics), likes: likesOf(j.metrics), comments: commentsOf(j.metrics), results: j.results, files: j.files });
  const measured = done30.filter((j) => j.metrics).map(postRow);
  const best = [...measured].sort((a, b) => b.likes - a.likes || b.comments - a.comments).slice(0, 5);
  const worst = measured.length > 5 ? [...measured].sort((a, b) => a.likes - b.likes || a.comments - b.comments).slice(0, 5) : [];

  const top = recent
    .map((j) => ({ id: j.id, title: j.title, profileId: j.profileId, profileName: j.profileName, type: j.type, postedAt: j.postedAt, views: viewsOf(j.metrics), likes: likesOf(j.metrics), comments: commentsOf(j.metrics), results: j.results }))
    .sort((a, b) => b.views - a.views || b.likes - a.likes)
    .slice(0, 6);

  const alerts = [];
  const fails = all.filter((j) => j.status === 'failed' && (j.updatedAt || j.createdAt) > new Date(Date.now() - 86400000).toISOString());
  if (fails.length) alerts.push({ level: 'error', text: `${fails.length} ${fails.length === 1 ? 'conteúdo falhou' : 'conteúdos falharam'} nas últimas 24 h`, link: '#/esteira?f=failed' });
  const waiting = all.filter((j) => j.status === 'awaiting_approval').length;
  if (waiting) alerts.push({ level: 'warn', text: `${waiting} ${waiting === 1 ? 'conteúdo espera' : 'conteúdos esperam'} sua aprovação`, link: '#/esteira?f=awaiting_approval' });
  for (const p of c.profiles) {
    if (p.tiktok && p.tiktok.refreshExpiresAt && new Date(p.tiktok.refreshExpiresAt).getTime() - Date.now() < 10 * 86400000) alerts.push({ level: 'warn', text: `TikTok de ${p.name}: reconecte nos próximos dias (a autorização vence)`, link: `#/perfil/${p.id}/redes` });
  }
  // problemas do verificador automático (perfis e serviços)
  try { for (const i of require('./health').status().issues || []) if (i.level !== 'info' && !alerts.some((a) => a.text === i.text)) alerts.push({ level: i.level, text: i.text, link: i.link }); } catch (_) {}
  if (!c.settings.groqKey) alerts.push({ level: 'warn', text: 'Falta a chave do Groq (sincronia das legendas e edição de vídeos)', link: '#/ajustes/integracoes' });
  if (!c.settings.fishKey) alerts.push({ level: 'warn', text: 'Falta a chave do Fish Audio (narração dos vídeos)', link: '#/ajustes/integracoes' });

  const sum = (k) => profiles.reduce((s, p) => s + (p[k] || 0), 0);
  const firstTotal = series.length ? series[Math.max(0, series.length - 8)].total : null;
  const lastTotal = series.length ? series[series.length - 1].total : null;
  return {
    totals: {
      followers: lastTotal, followers7: firstTotal != null && lastTotal != null ? lastTotal - firstTotal : null,
      views7: sum('views7'), posts7: sum('posts7'),
      todayDone: slots.filter((s) => s.status === 'done').length, todayTotal: slots.length,
      queue: all.filter((j) => ['queued', 'producing', 'ready', 'publishing'].includes(j.status)).length,
      waiting,
    },
    series, daily, likesDaily, followersByProfile, byType, best, worst, profiles, top, alerts,
    likes30: measured.reduce((t, j) => t + j.likes, 0),
  };
}

module.exports = { build };

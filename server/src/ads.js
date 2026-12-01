// Anúncios (tráfego pago) na Meta — impulsiona posts do Instagram que o KatCod publicou.
// O dono só escolhe o VALOR e os DIAS; a IA monta a segmentação (idade, região, interesses) a partir do nicho do perfil e do post.
// Segurança: nada é gasto sem a aprovação do dono na página; teto de gasto mensal em Ajustes (0 = anúncios desligados).
const path = require('path');
const config = require('./config');
const llm = require('./ai/llm');
const { profileBrief } = require('./ai/writer');
const { DATA_DIR, readJSON, writeJSON, fetchRetry, logger, uid, nowInTz } = require('./util');

const FILE = path.join(DATA_DIR, 'ads.json');
const GRAPH = 'https://graph.facebook.com/v22.0';

// objetivo → configuração da Meta (campanhas no formato atual "ODAX")
const GOALS = {
  alcance: { label: 'Alcance (mais pessoas veem)', objective: 'OUTCOME_AWARENESS', optimization: 'REACH' },
  visualizacoes: { label: 'Visualizações do vídeo', objective: 'OUTCOME_ENGAGEMENT', optimization: 'THRUPLAY', videoOnly: true },
  engajamento: { label: 'Engajamento (curtidas, comentários)', objective: 'OUTCOME_ENGAGEMENT', optimization: 'POST_ENGAGEMENT' },
};

const all = () => readJSON(FILE, []);
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const saveAll = (list) => writeJSON(FILE, list);

function tokenOf(p) {
  const t = String((p.ads && p.ads.accessToken) || p.instagram.accessToken || '').trim();
  if (!/^EAA/.test(t)) throw new Error('Anúncios precisam do token da Meta (começa com EAA) com a permissão ads_management. Veja o passo a passo no PDF.');
  return t;
}

async function graph(p, method, endpoint, params = {}) {
  const url = new URL(GRAPH + endpoint);
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) body.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  body.set('access_token', tokenOf(p));
  const res = await fetchRetry(method === 'GET' ? url + '?' + body : url, method === 'GET' ? {} : { method, body }, { timeoutMs: 120000 });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || d.error) {
    const e = d.error || {};
    throw new Error('Meta Ads: ' + (e.error_user_msg || e.message || res.status) + (e.error_subcode ? ` (${e.error_subcode})` : ''));
  }
  return d;
}

function actId(p) {
  const id = String((p.ads && p.ads.adAccountId) || '').replace(/\D/g, '');
  if (!id) throw new Error('Informe a conta de anúncios do perfil (Perfil → Anúncios)');
  return 'act_' + id;
}

/** Contas de anúncio e páginas que o token enxerga (para o dono escolher na página) */
async function discover(p) {
  const out = { adAccounts: [], pages: [] };
  try {
    const d = await graph(p, 'GET', '/me/adaccounts', { fields: 'name,account_id,currency,account_status', limit: 50 });
    out.adAccounts = (d.data || []).map((a) => ({ id: a.account_id, name: a.name, currency: a.currency, active: a.account_status === 1 }));
  } catch (e) { out.adAccountsError = e.message; }
  try {
    const d = await graph(p, 'GET', '/me/accounts', { fields: 'name,id,instagram_business_account{id,username}', limit: 50 });
    out.pages = (d.data || []).map((x) => ({ id: x.id, name: x.name, instagram: x.instagram_business_account ? x.instagram_business_account.username : '' }));
  } catch (e) { out.pagesError = e.message; }
  return out;
}

/** Quanto já foi reservado em anúncios neste mês (todos os perfis) */
function monthSpend() {
  const ym = nowInTz(config.load().settings.timezone).date.slice(0, 7);
  return all().filter((a) => a.createdAt.slice(0, 7) === ym && !['erro', 'cancelado'].includes(a.status)).reduce((s, a) => s + (Number(a.budget) || 0), 0);
}

/** A IA monta o público do anúncio (o dono não precisa escolher nada) */
async function aiTargeting(p, job, goal) {
  const r = await llm.engineJSON(
    'Você é gestor de tráfego pago sênior (Meta Ads) e monta públicos de anúncio que dão resultado com orçamento pequeno.',
    `${profileBrief(p)}\n\nPOST A IMPULSIONAR: "${job.title || job.topic}" (${job.type === 'video' ? 'Reels' : 'carrossel'}).\n` +
      `OBJETIVO: ${GOALS[goal].label}.\n` +
      'Monte o público ideal no Brasil para este post e este perfil. Regras: idade mínima 18 se o tema for adulto/violento (true crime) e mínimo 18 também quando o público for crianças ' +
      '(o anúncio fala com os PAIS — mire em pais e mães); interesses existentes na Meta (nomes em português ou inglês, os mais conhecidos); ' +
      'regiões só se fizer sentido (senão Brasil inteiro).\n' +
      'JSON: {"age_min":18,"age_max":54,"genders":"todos|homens|mulheres","interests":["até 8 interesses curtos (1–3 palavras, como aparecem na Meta, ex.: True crime, Documentário, Ciência)"],"regions":["opcional: estados, ex.: São Paulo"],' +
      '"why":"uma frase simples explicando o público para o dono"}',
    { maxTokens: 2000 }
  );
  return {
    age_min: Math.max(18, Math.min(60, Number(r.age_min) || 18)),
    age_max: Math.max(25, Math.min(65, Number(r.age_max) || 65)),
    genders: r.genders === 'homens' ? [1] : r.genders === 'mulheres' ? [2] : [],
    interests: (r.interests || []).map(String).slice(0, 8),
    regions: (r.regions || []).map(String).slice(0, 5),
    why: String(r.why || ''),
  };
}

/** Procura os IDs dos interesses e regiões na Meta (o que não existir é ignorado) */
async function resolveTargeting(p, t) {
  const interests = [];
  for (const name of t.interests) {
    try {
      const d = await graph(p, 'GET', '/search', { type: 'adinterest', q: name, limit: 5, locale: 'pt_BR' });
      // prefere o interesse cujo nome tem as palavras pedidas (a busca da Meta às vezes devolve algo parecido, mas de outro assunto)
      const words = norm(name).split(' ').filter((w) => w.length > 3);
      const list = (d.data || []).map((x) => ({ ...x, hit: words.filter((w) => norm(x.name).includes(w)).length }));
      const it = list.sort((a, b) => b.hit - a.hit || (b.audience_size_upper_bound || 0) - (a.audience_size_upper_bound || 0))[0];
      if (it && !it.hit && words.length) continue;
      if (it && !interests.some((x) => x.id === it.id)) interests.push({ id: it.id, name: it.name });
    } catch (_) {}
  }
  const regions = [];
  for (const name of t.regions) {
    try {
      const d = await graph(p, 'GET', '/search', { type: 'adgeolocation', location_types: ['region'], q: name, country_code: 'BR', limit: 1 });
      const it = (d.data || [])[0];
      if (it) regions.push({ key: it.key, name: it.name });
    } catch (_) {}
  }
  const targeting = {
    geo_locations: regions.length ? { regions: regions.map((r) => ({ key: r.key })) } : { countries: ['BR'] },
    age_min: t.age_min,
    age_max: t.age_max,
    targeting_automation: { advantage_audience: 0 },
  };
  if (t.genders.length) targeting.genders = t.genders;
  if (interests.length) targeting.flexible_spec = [{ interests: interests.map((i) => ({ id: i.id, name: i.name })) }];
  return { targeting, interests, regions };
}

/** Prévia: a IA monta o público e a página mostra antes do dono aprovar (não gasta nada) */
async function preview({ profileId, jobId, goal = 'alcance' }) {
  const p = config.getProfile(profileId);
  if (!p) throw new Error('Perfil não encontrado');
  const job = require('./jobs').get(jobId);
  if (!job || !job.results || !job.results.instagram) throw new Error('Esse post ainda não está no Instagram');
  if (!GOALS[goal]) goal = 'alcance';
  if (GOALS[goal].videoOnly && job.type !== 'video') goal = 'alcance';
  const t = await aiTargeting(p, job, goal);
  const r = await resolveTargeting(p, t);
  return { goal, goalLabel: GOALS[goal].label, ai: t, targeting: r.targeting, interests: r.interests, regions: r.regions };
}

/**
 * Cria o anúncio (campanha → conjunto → criativo do post → anúncio). Só roda quando o dono aprova na página.
 * budget = valor TOTAL em reais; days = por quantos dias.
 */
async function create({ profileId, jobId, budget, days, goal = 'alcance', targeting = null, why = '' }) {
  const c = config.load();
  const p = config.getProfile(profileId);
  if (!p) throw new Error('Perfil não encontrado');
  const cap = Number(c.settings.ads.monthlyCap) || 0;
  budget = Math.round(Number(budget) * 100) / 100;
  days = Math.max(1, Math.min(30, Math.round(Number(days) || 0)));
  if (!(budget > 0)) throw new Error('Informe o valor do anúncio');
  if (!cap) throw new Error('Anúncios desligados: defina o teto de gasto por mês em Ajustes → Anúncios');
  if (monthSpend() + budget > cap) throw new Error(`Passa do teto do mês (R$ ${cap.toFixed(2)}; já usado R$ ${monthSpend().toFixed(2)})`);
  if (budget / days < 6) throw new Error('A Meta pede no mínimo cerca de R$ 6 por dia: aumente o valor ou diminua os dias');
  const job = require('./jobs').get(jobId);
  if (!job || !job.results || !job.results.instagram) throw new Error('Esse post ainda não está no Instagram');
  if (!p.ads.pageId) throw new Error('Informe a Página do Facebook ligada ao Instagram (Perfil → Anúncios)');
  if (!GOALS[goal] || (GOALS[goal].videoOnly && job.type !== 'video')) goal = 'alcance';
  const g = GOALS[goal];
  if (!targeting) targeting = (await preview({ profileId, jobId, goal })).targeting;

  const rec = { id: uid('ad_'), profileId, profileName: p.name, jobId, title: job.title, mediaId: job.results.instagram.id, goal, budget, days, why,
    targeting, status: 'criando', createdAt: new Date().toISOString(), steps: [] };
  const list = all();
  list.push(rec);
  saveAll(list);
  const upd = (patch) => { Object.assign(rec, patch); const l = all(); const i = l.findIndex((x) => x.id === rec.id); if (i >= 0) l[i] = rec; saveAll(l); };
  const act = actId(p);
  const name = `KatCod · ${p.name} · ${(job.title || '').slice(0, 40)}`;
  const start = new Date(Date.now() + 5 * 60000);
  const end = new Date(start.getTime() + days * 86400000);
  try {
    const camp = await graph(p, 'POST', `/${act}/campaigns`, {
      name, objective: g.objective, status: 'ACTIVE', special_ad_categories: [], is_adset_budget_sharing_enabled: false,
    });
    upd({ campaignId: camp.id });
    const positions = { instagram_positions: job.type === 'video' ? ['stream', 'reels', 'explore', 'story'] : ['stream', 'explore'] };
    const placements = p.ads.placements === 'instagram_facebook'
      ? { publisher_platforms: ['instagram', 'facebook'], facebook_positions: ['feed', 'video_feeds', 'facebook_reels'], ...positions }
      : { publisher_platforms: ['instagram'], ...positions };
    const set = await graph(p, 'POST', `/${act}/adsets`, {
      name, campaign_id: camp.id, status: 'ACTIVE',
      lifetime_budget: Math.round(budget * 100), // centavos
      start_time: start.toISOString(), end_time: end.toISOString(),
      billing_event: 'IMPRESSIONS', optimization_goal: g.optimization, bid_strategy: 'LOWEST_COST_WITHOUT_CAP',
      targeting: { ...targeting, ...placements },
    });
    upd({ adsetId: set.id });
    const creative = await graph(p, 'POST', `/${act}/adcreatives`, {
      name, object_id: p.ads.pageId, instagram_user_id: p.instagram.userId, source_instagram_media_id: rec.mediaId,
    });
    upd({ creativeId: creative.id });
    const ad = await graph(p, 'POST', `/${act}/ads`, { name, adset_id: set.id, creative: { creative_id: creative.id }, status: 'ACTIVE' });
    upd({ adId: ad.id, status: 'ativo', startAt: start.toISOString(), endAt: end.toISOString() });
    logger.info(`Anúncio criado (${p.name}): R$ ${budget} em ${days} dia(s) — ${job.title}`);
    return rec;
  } catch (e) {
    // desfaz o que ficou pela metade (nada fica rodando sem anúncio completo)
    if (rec.campaignId) await graph(p, 'POST', `/${rec.campaignId}`, { status: 'DELETED' }).catch(() => {});
    upd({ status: 'erro', error: e.message });
    throw e;
  }
}

async function setStatus(id, action) {
  const rec = all().find((a) => a.id === id);
  if (!rec) throw new Error('Anúncio não encontrado');
  const p = config.getProfile(rec.profileId);
  if (!p) throw new Error('Perfil apagado');
  const status = action === 'pausar' ? 'PAUSED' : action === 'retomar' ? 'ACTIVE' : 'DELETED';
  if (rec.campaignId) await graph(p, 'POST', `/${rec.campaignId}`, { status });
  const list = all();
  const r = list.find((a) => a.id === id);
  r.status = action === 'pausar' ? 'pausado' : action === 'retomar' ? 'ativo' : 'cancelado';
  saveAll(list);
  return r;
}

/** Atualiza gasto e resultados de cada anúncio (roda junto com as estatísticas) */
async function refresh() {
  const list = all();
  for (const a of list) {
    if (!a.campaignId || ['erro', 'cancelado'].includes(a.status)) continue;
    if (a.endAt && Date.now() - new Date(a.endAt).getTime() > 3 * 86400000 && a.insights) continue; // já terminou e já tem os números finais
    const p = config.getProfile(a.profileId);
    if (!p) continue;
    try {
      const d = await graph(p, 'GET', `/${a.campaignId}/insights`, { fields: 'spend,reach,impressions,cpm,actions,video_thruplay_watched_actions', date_preset: 'maximum' });
      const x = (d.data || [])[0] || {};
      const act = (k) => Number(((x.actions || []).find((y) => y.action_type === k) || {}).value || 0);
      a.insights = {
        spend: Number(x.spend || 0), reach: Number(x.reach || 0), impressions: Number(x.impressions || 0), cpm: Number(x.cpm || 0),
        engagement: act('post_engagement'), thruplays: Number(((x.video_thruplay_watched_actions || [])[0] || {}).value || 0), at: new Date().toISOString(),
      };
      if (a.status === 'ativo' && a.endAt && Date.now() > new Date(a.endAt).getTime()) a.status = 'terminado';
    } catch (e) { logger.warn('Números do anúncio:', e.message.slice(0, 150)); }
  }
  saveAll(list);
  return list;
}

/** Sugestões: posts dos últimos 7 dias que foram melhor que a média e ainda não foram impulsionados */
function suggestions() {
  const jobs = require('./jobs').list();
  const boosted = new Set(all().filter((a) => a.status !== 'erro').map((a) => a.jobId));
  const since = Date.now() - 7 * 86400000;
  const out = [];
  const byProfile = {};
  for (const j of jobs) {
    if (j.status !== 'done' || !j.results.instagram || !j.postedAt || new Date(j.postedAt).getTime() < since) continue;
    (byProfile[j.profileId] = byProfile[j.profileId] || []).push(j);
  }
  for (const [pid, js] of Object.entries(byProfile)) {
    const p = config.getProfile(pid);
    if (!p || !p.ads || !p.ads.enabled) continue;
    const score = (j) => (j.metrics && j.metrics.instagram ? (j.metrics.instagram.views || 0) + 20 * (j.metrics.instagram.likes || 0) + 40 * (j.metrics.instagram.comments || 0) : 0);
    const avg = js.reduce((s, j) => s + score(j), 0) / js.length;
    for (const j of js) if (!boosted.has(j.id) && score(j) > avg * 1.2 && score(j) > 0) out.push({ jobId: j.id, profileId: pid, profileName: p.name, title: j.title, type: j.type, score: score(j), avg: Math.round(avg) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 6);
}

function view() {
  const c = config.load();
  return { list: all().slice(-60).reverse(), monthSpend: monthSpend(), monthlyCap: Number(c.settings.ads.monthlyCap) || 0, goals: Object.fromEntries(Object.entries(GOALS).map(([k, v]) => [k, v.label])), suggestions: suggestions() };
}

module.exports = { discover, preview, create, setStatus, refresh, suggestions, view, monthSpend, GOALS };

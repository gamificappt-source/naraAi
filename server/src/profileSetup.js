// Organiza um perfil sozinho a partir da descrição do dono (usado pela página e pelo KatCod)
const config = require('./config');
const writer = require('./ai/writer');
const topics = require('./topics');
const { logger } = require('./util');

/** Pede à IA para organizar os campos do perfil e salva (só campos conhecidos). Usado pela página e pelo KatCod. */
async function organizeProfile(id, description) {
  const prof = config.getProfile(id);
  if (!prof) throw new Error('Perfil não encontrado');
  description = String(description || '').trim();
  if (!description && !['niche', 'videoPrompt', 'carouselPrompt', 'ownerBrief'].some((k) => String(prof[k] || '').trim())) throw new Error('Escreva nas caixas do perfil (ou descreva aqui) o que você quer');
  const refs = require('./media/refs');
  try { await refs.analyzeAll(prof); } catch (e) { logger.warn('Referências:', e.message); }
  const bv = refs.bibleText(prof, 'video'), bc = refs.bibleText(prof, 'carousel');
  const refsText = [bv && 'VÍDEO:\n' + bv, bc && 'CARROSSEL:\n' + bc].filter(Boolean).join('\n');
  const r = await writer.organizeProfile(prof, String(description).slice(0, 3000), refsText);
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
  for (const [k, max] of [['niche', 1200], ['audience', 300], ['tone', 300], ['avoid', 800], ['videoStyle', 120], ['imagePrompt', 800], ['imageRules', 2500], ['videoPrompt', 5000], ['carouselPrompt', 4000], ['captionPrompt', 800]]) {
    const v = str(r[k], max);
    if (v != null && (v || k === 'imagePrompt')) prof[k] = v;
  }
  if (['web', 'ai', 'mix'].includes(r.imageSource)) prof.imageSource = r.imageSource;
  if (['misto', 'animacao', 'ia'].includes(r.videoMode)) prof.videoMode = r.videoMode;
  if (Number(r.videoSeconds) >= 20 && Number(r.videoSeconds) <= 600) prof.videoSeconds = Math.round(Number(r.videoSeconds));
  if (Array.isArray(r.palette) && r.palette.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).length === 3) prof.palette = r.palette;
  if (description) prof.ownerBrief = description.slice(0, 3000);
  prof.organizedWithRefs = !!refsText;
  config.save();
  try { topics.clearBank(prof.id); } catch (_) {} // temas antigos podem não servir mais
  logger.info(`Perfil ${prof.name} organizado pela IA`);
  return { profile: config.publicView().profiles.find((x) => x.id === prof.id), resumo: r.resumo || 'Perfil organizado.' };
}

/** Depois que o dono sobe referências: analisa e refaz os prompts do perfil com elas (em segundo plano) */
const busy = new Set(), lastAuto = {};
function reorganizeWithRefs(id, { auto = false } = {}) {
  const prof = config.getProfile(id);
  if (!prof || busy.has(id)) return false;
  // automático (referência sem análise): no máximo 1 vez a cada 30 min, para não gastar em repetição se algo falhar
  if (auto && Date.now() - (lastAuto[id] || 0) < 30 * 60 * 1000) return false;
  if (auto) lastAuto[id] = Date.now();
  busy.add(id);
  setTimeout(async () => {
    try {
      try { await organizeProfile(id, ''); } // lê as caixas do perfil + as referências
      catch (e) { if (/Escreva nas caixas/.test(e.message)) await require('./media/refs').analyzeAll(prof); else throw e; }
      logger.info(`[${prof.name}] Referências analisadas e prompts refeitos com elas`);
    } catch (e) { logger.warn(`[${prof.name}] Reorganizar com referências:`, e.message); }
    finally { busy.delete(id); }
  }, 1500);
  return true;
}
const reorganizing = (id) => busy.has(id);

module.exports = { organizeProfile, reorganizeWithRefs, reorganizing };

// Organiza um perfil sozinho a partir da descrição do dono (usado pela página e pelo KatCod)
const config = require('./config');
const writer = require('./ai/writer');
const topics = require('./topics');
const { logger } = require('./util');

/** Pede à IA para organizar os campos do perfil e salva (só campos conhecidos). Usado pela página e pelo KatCod. */
async function organizeProfile(id, description) {
  const prof = config.getProfile(id);
  if (!prof) throw new Error('Perfil não encontrado');
  if (!String(description || '').trim()) throw new Error('Descreva o perfil em poucas palavras');
  const r = await writer.organizeProfile(prof, String(description).slice(0, 3000));
  const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : null);
  for (const [k, max] of [['niche', 1200], ['audience', 300], ['tone', 300], ['avoid', 800], ['videoStyle', 120], ['imagePrompt', 800], ['imageRules', 2500], ['videoPrompt', 5000], ['carouselPrompt', 4000], ['captionPrompt', 800]]) {
    const v = str(r[k], max);
    if (v != null && (v || k === 'imagePrompt')) prof[k] = v;
  }
  if (['web', 'ai', 'mix'].includes(r.imageSource)) prof.imageSource = r.imageSource;
  if (['misto', 'animacao', 'ia'].includes(r.videoMode)) prof.videoMode = r.videoMode;
  if (Number(r.videoSeconds) >= 20 && Number(r.videoSeconds) <= 600) prof.videoSeconds = Math.round(Number(r.videoSeconds));
  if (Array.isArray(r.palette) && r.palette.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).length === 3) prof.palette = r.palette;
  prof.ownerBrief = String(description).slice(0, 3000);
  config.save();
  try { topics.clearBank(prof.id); } catch (_) {} // temas antigos podem não servir mais
  logger.info(`Perfil ${prof.name} organizado pela IA`);
  return { profile: config.publicView().profiles.find((x) => x.id === prof.id), resumo: r.resumo || 'Perfil organizado.' };
}

module.exports = { organizeProfile };

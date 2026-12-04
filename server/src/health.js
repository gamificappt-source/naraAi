// VERIFICADOR AUTOMÁTICO: confere tudo o que o KatCod precisa para rodar sozinho, em TODOS os perfis.
// Roda ao ligar e a cada 3 horas; os problemas aparecem na Visão geral (alertas) e no log.
// Também corrige sozinho o que dá para corrigir sem o dono (sem gastar Claude).
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const config = require('./config');
const { DATA_DIR, readJSON, logger } = require('./util');

let last = { at: '', issues: [] };
const has = (cmd) => { try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore', windowsHide: true }); return true; } catch (_) { return false; } };

function check() {
  const c = config.load(), s = c.settings;
  const issues = [];
  const add = (level, text, link = '#/ajustes/integracoes', fix = '') => issues.push({ level, text, link, fix });
  const fixed = [];

  // ---- serviços do computador ----
  let llm; try { llm = require('./ai/llm'); } catch (_) {}
  if (llm && !llm.claudeAvailable()) add('error', 'Claude não encontrado neste computador (sem ele nada é produzido)');
  for (const b of ['ffmpeg', 'ffprobe']) if (!has(b)) add('error', `Programa ${b} não encontrado (vídeos não saem)`, '#/ajustes/sistema');
  try { const d = require('./media/design'); if (!d.EDGE || !fs.existsSync(d.EDGE)) add('error', 'Navegador Edge não encontrado (vídeos e carrosséis não saem)', '#/ajustes/sistema'); } catch (_) {}
  if (!s.fishKey) add('error', 'Falta a chave do Fish Audio (narração dos vídeos)');
  if (!s.groqKey) add('warn', 'Falta a chave do Groq (sincronia das legendas)');
  if (s.motor3d) { try { if (!require('./system').info().dedicated) add('warn', 'Motor 3D ligado sem placa de vídeo dedicada: os vídeos ficam lentos', '#/perfis'); } catch (_) {} }
  try { for (const m of ['three', 'gsap']) if (!fs.existsSync(path.join(__dirname, '..', 'node_modules', m))) add('error', `Biblioteca ${m} não instalada (rode o instalador de novo)`, '#/ajustes/sistema'); } catch (_) {}
  // correção automática: hotspot do Atom ligado num PC sem suporte só gera erro no log
  if (s.hotspot && s.hotspot.enabled && /exce|elemento|erro|error|not found/i.test(JSON.stringify(require('./hotspot').status() || {}))) {
    config.updateSettings({ hotspot: { ...s.hotspot, enabled: false } });
    fixed.push('rede própria do Atom desligada (este PC não tem suporte; o Atom usa o Wi‑Fi de casa)');
  }

  // ---- cada perfil ativo ----
  const jobs = (() => { const j = readJSON(path.join(DATA_DIR, 'jobs.json'), []); return Array.isArray(j) ? j : j.jobs || []; })();
  for (const p of c.profiles) {
    if (!p.enabled) continue;
    const L = `#/perfil/${p.id}`;
    const net = (p.instagram && p.instagram.accessToken) || (p.tiktok && p.tiktok.refreshToken) || (p.youtube && p.youtube.refreshToken);
    if (!net) add('error', `${p.name}: nenhuma rede conectada (não tem onde postar)`, `${L}/redes`);
    if (!String(p.niche || '').trim()) add('error', `${p.name}: falta o nicho (a IA não sabe sobre o que falar)`, `${L}/identidade`);
    if (!(Number(p.videosPerDay) > 0 || Number(p.carouselsPerDay) > 0 || (p.customTimes || []).length || (p.carouselTimes || []).length)) add('warn', `${p.name}: agenda vazia (nada é produzido sozinho)`, `${L}/agenda`);
    if ((p.imageSource === 'ai' || p.imageSource === 'mix' || p.videoMode === 'ia') && !s.falKey) add('error', `${p.name}: usa imagens por IA mas falta a chave da fal.ai`);
    const recent = jobs.filter((j) => j.profileId === p.id && !j.test).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 3);
    if (recent.length === 3 && recent.every((j) => j.status === 'failed')) add('error', `${p.name}: os 3 últimos conteúdos falharam (${String(recent[0].error || '').slice(0, 80)})`, '#/esteira?f=failed');
    try {
      const r = require('./media/refs').list(p); // também dispara a análise de referência nova, se houver
      const pend = [...r.video.files, ...r.carousel.files].filter((f) => !f.analysed).length;
      if (pend && !r.reorganizing) add('info', `${p.name}: ${pend} referência(s) nova(s) para a IA analisar`, `${L}/video`);
    } catch (_) {}
  }
  last = { at: new Date().toISOString(), issues, fixed };
  if (fixed.length) logger.info('Verificador corrigiu sozinho: ' + fixed.join('; '));
  const bad = issues.filter((i) => i.level !== 'info');
  if (bad.length) logger.warn(`Verificador: ${bad.length} problema(s): ` + bad.map((i) => i.text).join(' | '));
  else logger.info('Verificador: tudo certo para rodar sozinho em todos os perfis');
  return last;
}
const status = () => last;
function start() {
  setTimeout(() => { try { check(); } catch (e) { logger.warn('Verificador:', e.message); } }, 20000);
  setInterval(() => { try { check(); } catch (e) { logger.warn('Verificador:', e.message); } }, 3 * 3600 * 1000);
}
module.exports = { check, status, start };

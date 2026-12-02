// Agenda do dia: decide quando produzir cada vídeo/carrossel de cada perfil
const path = require('path');
const config = require('./config');
const jobs = require('./jobs');
const { DATA_DIR, readJSON, writeJSON, nowInTz, logger } = require('./util');

const STATE_FILE = path.join(DATA_DIR, 'state.json');
let state = readJSON(STATE_FILE, { slots: {}, daily: {} });
state.overrides = state.overrides || {}; // mudanças do dono só para um dia: { chave: { minute } | { skip: true } }

// O horário da agenda é a HORA DE POSTAR. A produção começa antes (vídeo leva ~40 min, carrossel ~10 min).
const LEAD = { video: 60, carousel: 25, image: 15 };

function toMin(t) {
  const m = String(t || '').match(/(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function fmt(min) {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

function countFor(p, type, date) {
  if (type === 'video') {
    const boost = p.boost && p.boost.until && p.boost.until >= date ? Number(p.boost.extraVideos) || 0 : 0;
    return Math.max(0, Number(p.videosPerDay) || 0) + boost;
  }
  if (type === 'carousel') return Math.max(0, Number(p.carouselsPerDay) || 0);
  return Math.max(0, Number(p.imagesPerDay) || 0);
}

/** Horários do dia para um perfil */
function slotsFor(p, date) {
  const out = [];
  // dias da semana em que este perfil posta (0 = domingo)
  if (Array.isArray(p.days) && p.days.length && !p.days.map(Number).includes(new Date(date + 'T12:00:00Z').getUTCDay())) return out;
  const parse = (v) => String(v || '').split(/[,;\s]+/).map(toMin).filter((x) => x != null).sort((a, b) => a - b);
  const customBy = { video: parse(p.customTimes), carousel: parse(p.carouselTimes), image: parse(p.carouselTimes) };
  const start = toMin(p.windowStart) ?? 540;
  const end = Math.max(start + 1, toMin(p.windowEnd) ?? 1260);
  const types = ['video', 'carousel', 'image'];
  types.forEach((type, ti) => {
    const n = countFor(p, type, date);
    for (let i = 0; i < n; i++) {
      let min;
      const custom = customBy[type];
      if (custom.length) min = custom[i % custom.length] + Math.floor(i / custom.length) * 20;
      else min = Math.round(start + ((end - start) * (i + 0.5)) / n) + ti * 25; // espalha e desencontra tipos
      const key = `${date}|${p.id}|${type}|${i}`;
      const ov = state.overrides[key];
      if (ov && ov.skip) continue;
      if (ov && ov.minute != null) min = ov.minute;
      min = Math.min(min, 1439);
      out.push({ key, profileId: p.id, profile: p.name, type, minute: min, time: fmt(min), edited: !!ov });
    }
  });
  return out.sort((a, b) => a.minute - b.minute);
}

function today() {
  const c = config.load();
  const now = nowInTz(c.settings.timezone);
  const all = [];
  for (const p of c.profiles) {
    if (!p.enabled) continue;
    for (const s of slotsFor(p, now.date)) {
      const jobId = state.slots[s.key];
      const j = jobId && jobs.get(jobId);
      all.push({ ...s, jobId: j ? jobId : undefined, status: j ? j.status : jobId === 'cancelado' ? 'cancelado' : s.minute <= now.minutes ? 'atrasado' : 'agendado', title: j && j.title, time: j && j.publishAt ? j.publishAt.slice(11, 16) : s.time });
    }
  }
  return all.sort((a, b) => a.minute - b.minute);
}

function saveState() {
  // guarda só os últimos 3 dias de chaves
  const keep = Object.keys(state.slots).sort().slice(-2000);
  state.slots = Object.fromEntries(keep.map((k) => [k, state.slots[k]]));
  const ko = Object.keys(state.overrides).sort().slice(-500);
  state.overrides = Object.fromEntries(ko.map((k) => [k, state.overrides[k]]));
  writeJSON(STATE_FILE, state);
}

const dailyTasks = [];
/** registra tarefa diária: hora "HH:MM" (ou função que retorna) */
function daily(name, timeFn, fn, maxLateMin = 1440) {
  dailyTasks.push({ name, timeFn, fn, maxLateMin });
}

let lastInbox = 0;
function checkRecordings() {
  if (Date.now() - lastInbox < 120000) return;
  lastInbox = Date.now();
  const editor = require('./media/editor');
  for (const p of config.load().profiles) {
    if (!p.enabled || (p.edit && p.edit.watch === false)) continue;
    try {
      for (const r of editor.pendingRecordings(p)) {
        const job = jobs.enqueue({ profileId: p.id, type: 'edit', topic: r.name, reason: 'vídeo gravado', source: r.file });
        editor.markSeen(r.key, job.id);
      }
    } catch (e) { require('./util').logger.warn('Pasta de gravações:', e.message); }
  }
}

async function tick() {
  try { checkRecordings(); } catch (_) {}
  require('./jobs').youtubeBackfillTick().catch(() => {});
  const c = config.load();
  const now = nowInTz(c.settings.timezone);
  // perfil pausado com data para voltar: religa sozinho quando a data chega
  for (const p of c.profiles) {
    if (!p.enabled && p.pausedUntil && now.date >= p.pausedUntil) {
      p.enabled = true;
      p.pausedUntil = '';
      config.save();
      logger.info(`Perfil ${p.name} voltou da pausa`);
    }
  }
  if (!c.settings.paused) {
    for (const p of c.profiles) {
      if (!p.enabled) continue;
      for (const s of slotsFor(p, now.date)) {
        if (state.slots[s.key]) continue;
        // começa a produzir antes da hora de postar; se o PC ficou desligado, recupera atrasos de até 4h
        const startAt = s.minute - (LEAD[s.type] || 30);
        if (startAt <= now.minutes && now.minutes - s.minute <= 240) {
          try {
            const j = jobs.enqueue({ profileId: p.id, type: s.type, reason: `agenda ${s.time}`, slotKey: s.key, publishAt: `${now.date} ${s.time}` });
            state.slots[s.key] = j.id;
          } catch (e) {
            logger.error('Agenda:', e.message);
          }
        } else if (now.minutes - s.minute > 240) {
          state.slots[s.key] = 'perdido';
        }
      }
    }
  }
  // KatCod parado: também não roda estatísticas/briefing/limpeza (voltam quando iniciar)
  if (c.settings.paused) { saveState(); return; }
  for (const t of dailyTasks) {
    const tm = toMin(typeof t.timeFn === 'function' ? t.timeFn() : t.timeFn);
    if (tm == null) continue;
    const key = `${now.date}|${t.name}`;
    if (state.daily[key] || now.minutes < tm) continue;
    state.daily[key] = true;
    if (now.minutes - tm > t.maxLateMin) continue; // passou da hora (ex.: PC estava desligado)
    Promise.resolve().then(t.fn).catch((e) => logger.error(`Tarefa ${t.name}:`, e.message));
  }
  jobs.publishDue();
  const dk = Object.keys(state.daily).sort();
  while (dk.length > 200) delete state.daily[dk.shift()];
  saveState();
}

function start() {
  tick();
  setInterval(tick, 30 * 1000);
}

/** Muda a hora de UM post de hoje (time "HH:MM") ou tira ele da agenda (skip). Se já foi produzido, muda a hora de postar. */
function editSlot(key, { time, skip } = {}) {
  const c = config.load();
  const now = nowInTz(c.settings.timezone);
  if (!key || !key.startsWith(now.date + '|')) throw new Error('Só dá para mudar os horários de hoje');
  const jobId = state.slots[key];
  const j = jobId && jobs.get(jobId);
  if (skip) {
    if (j) jobs.cancel(j.id);
    else state.slots[key] = 'cancelado';
    state.overrides[key] = { skip: true };
  } else {
    const m = toMin(time);
    if (m == null) throw new Error('Hora inválida (use HH:MM)');
    state.overrides[key] = { minute: m };
    if (j) jobs.setPublishAt(j.id, `${now.date} ${fmt(m)}`);
    else if (state.slots[key] === 'perdido' || state.slots[key] === 'cancelado') delete state.slots[key];
  }
  saveState();
  return today();
}

module.exports = { start, today, slotsFor, daily, tick, editSlot };

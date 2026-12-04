// TRILHA E EFEITOS SONOROS gerados por IA (fal.ai) para cada vídeo: sem pasta de MP3 e sem direitos autorais.
// Música: cassetteai/music-generator (instrumental, combina com o clima pedido pelo roteiro).
// Efeitos: cassetteai/sound-effects-generator (campainha, passos, whoosh…), colocados no segundo certo da cena.
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { fetchRetry, ensureDir, logger, run } = require('../util');

async function fal(model, body, file) {
  const k = String(config.load().settings.falKey || '').trim();
  if (!k) throw new Error('sem chave da fal.ai');
  const res = await fetchRetry(`https://fal.run/${model}`, {
    method: 'POST', headers: { Authorization: 'Key ' + k, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }, { timeoutMs: 240000, tries: 2, retryOn: [429, 500, 502, 503, 504] });
  const d = await res.json().catch(() => ({}));
  const url = (d.audio_file && d.audio_file.url) || (d.audio && d.audio.url) || (d.audio_url && (d.audio_url.url || d.audio_url));
  if (!res.ok || !url) throw new Error(`fal.ai ${res.status}: ${JSON.stringify(d.detail || d).slice(0, 160)}`);
  const a = await fetchRetry(url, {}, { timeoutMs: 60000, tries: 3 });
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, Buffer.from(await a.arrayBuffer()));
  return file;
}

/** Trilha de fundo do tamanho do vídeo (instrumental) */
async function music(prompt, seconds, file) {
  const s = config.load().settings;
  const dur = Math.max(10, Math.min(180, Math.ceil(seconds)));
  return fal(s.falMusicModel || 'cassetteai/music-generator',
    { prompt: `${prompt || 'cinematic background music'}, instrumental, no vocals, background music for a narrated video, smooth and consistent, mixes well under voice`, duration: dur }, file);
}

/** Efeitos sonoros: [{at (segundos no vídeo), prompt}] → [{at, file}] (os que falharem ficam de fora) */
async function effects(list, dir) {
  const s = config.load().settings;
  const out = [];
  await Promise.all(list.slice(0, 3).map(async (x, i) => {
    try {
      const f = await fal(s.falSfxModel || 'cassetteai/sound-effects-generator', { prompt: `${x.prompt}, realistic foley recording, natural, clean, subtle, no music, no cartoon effect`, duration: 3 }, path.join(dir, `sfx_${i + 1}.wav`));
      // corta o silêncio do começo para o som bater no segundo certo
      const t = f.replace(/\.wav$/, '_c.wav');
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', f, '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,afade=t=out:st=2.2:d=0.6', t]);
      out.push({ at: x.at, file: t, prompt: x.prompt });
    } catch (e) { logger.warn('Efeito sonoro:', e.message); }
  }));
  return out.sort((a, b) => a.at - b.at);
}

module.exports = { music, effects };

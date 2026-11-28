// Música de fundo: MP3 sem direitos em server\data\music (todos os perfis) ou server\data\music\<ID-do-perfil> (só aquele)
const fs = require('fs');
const path = require('path');
const { DATA_DIR, ensureDir } = require('../util');

const MUSIC_DIR = ensureDir(path.join(DATA_DIR, 'music'));

/** Escolhe uma música ao acaso (ou null se o perfil não usa música / não há arquivos) */
function pick(profile) {
  if (!profile || !profile.music) return null;
  for (const d of [path.join(MUSIC_DIR, profile.id), MUSIC_DIR]) {
    if (!fs.existsSync(d)) continue;
    const files = fs.readdirSync(d).filter((f) => /\.(mp3|m4a|aac|wav|ogg)$/i.test(f));
    if (files.length) return path.join(d, files[Math.floor(Math.random() * files.length)]);
  }
  return null;
}

module.exports = { pick, MUSIC_DIR };

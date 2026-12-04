// Informações do computador (placa de vídeo, processador, memória) para recomendar o motor 3D
const os = require('os');
const { execFileSync } = require('child_process');
let cache = null;
function info() {
  if (cache) return cache;
  let gpus = [];
  try {
    const out = execFileSync('powershell', ['-NoProfile', '-Command', '(Get-CimInstance Win32_VideoController).Name'], { windowsHide: true, timeout: 15000 }).toString();
    gpus = out.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  } catch (_) {}
  // placa dedicada = NVIDIA GeForce/RTX/Quadro ou AMD Radeon RX/Pro (as integradas Intel/AMD Vega ficam de fora)
  const dedicated = gpus.find((g) => /nvidia|geforce|rtx|gtx|quadro|radeon\s*(rx|pro)|arc\s*a\d/i.test(g)) || '';
  const ramGB = Math.round(os.totalmem() / 1024 ** 3);
  cache = { gpu: dedicated || gpus[0] || 'desconhecida', dedicated: !!dedicated, cpu: (os.cpus()[0] || {}).model || '', cores: os.cpus().length, ramGB,
    recommend3d: !!dedicated && ramGB >= 8 };
  return cache;
}
module.exports = { info };

// (adicionado) Kokoro: a voz local do Jarvis em português, de graça e sem limite. É um servidor pequeno em Python
// (~/Jarvis/kokoro/servidor.py, com o modelo Kokoro-82M) que fala o mesmo protocolo do VoiceStudio, então o
// Jarvis o usa como a voz "VoiceStudio" (voicestudio.mjs). Aqui só o abrimos quando a voz local é a escolhida e
// nada responde na porta, e o fechamos junto com o Jarvis.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KOKORO_DIR = process.env.JARVIS_KOKORO_DIR || path.join(os.homedir(), 'Jarvis', 'kokoro');

export function kokoroPaths(dir = KOKORO_DIR, platform = process.platform) {
  const py = platform === 'win32' ? path.join(dir, 'venv', 'Scripts', 'pythonw.exe') : path.join(dir, 'venv', 'bin', 'python');
  return { dir, py, script: path.join(dir, 'servidor.py') };
}

export function createKokoro({ dir = KOKORO_DIR, base = 'http://127.0.0.1:3900', fetchImpl = fetch, spawnImpl = spawn, exists = fs.existsSync, platform = process.platform, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {} } = {}) {
  const p = kokoroPaths(dir, platform);
  let child = null, starting = null;
  const installed = () => exists(p.py) && exists(p.script);

  // 'ready', 'starting' (answering, model still loading), or null (nothing there, or something else on the port).
  async function health() {
    try {
      const r = await fetchImpl(`${base}/health`, { signal: AbortSignal.timeout(1500) });
      if (!r.headers.get('x-omnivoice-backend')) return null;
      return r.ok ? 'ready' : 'starting';
    } catch { return null; }
  }

  /** Opens the server unless one already answers. Resolves true when it was opened now. */
  function ensure() {
    starting ??= (async () => {
      try {
        if (!installed() || child || await health()) return false;
        // JARVIS_PARENT_PID: the server watches this process and closes with it, even when it's killed.
        child = spawnImpl(p.py, [p.script], { cwd: dir, windowsHide: true, stdio: 'ignore', env: { ...process.env, JARVIS_PARENT_PID: String(process.pid) } });
        const mine = child;
        mine.on?.('exit', (code) => { log('kokoro_exit', { code }); if (child === mine) child = null; });
        mine.on?.('error', (e) => { log('kokoro_error', { message: String(e?.message ?? e).slice(0, 200) }); if (child === mine) child = null; });
        log('kokoro_start', { pid: mine.pid ?? null });
        return true;
      } finally { starting = null; }
    })();
    return starting;
  }

  /** Waits (up to timeoutMs) for the model to load. True once it answers ready. */
  async function waitReady(timeoutMs = 30_000, stepMs = 500) {
    const end = Date.now() + timeoutMs;
    for (;;) {
      if (await health() === 'ready') return true;
      if (Date.now() >= end) return false;
      await sleep(stepMs);
    }
  }

  function stop() { try { child?.kill(); } catch { /* already gone */ } child = null; }

  return { installed, health, ensure, waitReady, stop, get running() { return !!child; } };
}

// (adicionado) Ao ligar o PC (Windows ou Mac): o Jarvis toca baixinho a música que o usuário colocou em ~/Jarvis/inicio enquanto
// lê a agenda do dia. A música é um arquivo do próprio usuário (nada é baixado). Só acontece quando o Jarvis abre
// logo depois do Windows ligar (não a cada vez que é aberto) e no máximo uma vez por dia.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const INICIO_DIR = process.env.JARVIS_INICIO_DIR || path.join(os.homedir(), 'Jarvis', 'inicio');
const AUDIO = /\.(mp3|wav|wma|m4a|aac)$/i;

/** O primeiro arquivo de áudio da pasta (em ordem alfabética), ou null. */
export function findSong(dir = INICIO_DIR, { readdir = fs.readdirSync } = {}) {
  try {
    const f = readdir(dir).filter((n) => AUDIO.test(n)).sort((a, b) => a.localeCompare(b))[0];
    return f ? path.join(dir, f) : null;
  } catch { return null; }
}

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Se é a abertura "do ligar o PC": o Windows ligou há pouco e hoje ainda não teve. */
export function isBootStart({ uptimeSecs = os.uptime(), lastDay = null, today = localDay(), maxUptime = 20 * 60 } = {}) {
  return uptimeSecs <= maxUptime && lastDay !== today;
}

// O tocador: um PowerShell escondido com o MediaPlayer do Windows. O caminho vai por variável de ambiente (nunca
// colado no comando). Para com um arquivo-sinal (abaixando o volume aos poucos) ou ao chegar no limite de tempo.
const PLAYER = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore
$p = New-Object System.Windows.Media.MediaPlayer
$p.Open([Uri]$env:JARVIS_SONG)
$p.Volume = [double]$env:JARVIS_SONG_VOL
Start-Sleep -Milliseconds 300
$p.Play()
$end = (Get-Date).AddSeconds([int]$env:JARVIS_SONG_MAX)
while ((Get-Date) -lt $end -and -not (Test-Path -LiteralPath $env:JARVIS_SONG_STOP)) { Start-Sleep -Milliseconds 200 }
$v = $p.Volume
while ($v -gt 0) { $v = [Math]::Max(0, $v - 0.01); $p.Volume = $v; Start-Sleep -Milliseconds 80 }
[Console]::Out.WriteLine([int]$p.Position.TotalMilliseconds)
$p.Stop(); $p.Close()
Remove-Item -LiteralPath $env:JARVIS_SONG_STOP -ErrorAction SilentlyContinue
exit 0
`;

/** As plataformas em que a abertura toca música: Windows (MediaPlayer) e macOS (afplay, que já vem no sistema). */
export const canPlay = (platform = process.platform) => platform === 'win32' || platform === 'darwin';

export function playSong(file, { volume = 0.15, maxSecs = 240, spawnImpl = spawn, tmp = os.tmpdir(), platform = process.platform, log = () => {} } = {}) {
  const stopFile = path.join(tmp, `jarvis-musica-${process.pid}-${Date.now()}.stop`);
  // macOS: afplay toca o arquivo no volume pedido e para sozinho em maxSecs; parar = fechar o afplay (sem abaixar aos
  // poucos, que o afplay não sabe fazer). O caminho vai como argumento, sem shell no meio.
  const mac = platform === 'darwin';
  const child = mac
    ? spawnImpl('/usr/bin/afplay', ['-v', String(volume), '-t', String(maxSecs), file], { stdio: ['ignore', 'pipe', 'pipe'] })
    : spawnImpl('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PLAYER], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, JARVIS_SONG: file, JARVIS_SONG_VOL: String(volume), JARVIS_SONG_MAX: String(maxSecs), JARVIS_SONG_STOP: stopFile },
    });
  let out = '', err = '';
  child.stdout?.on?.('data', (d) => { out += d; });
  child.stderr?.on?.('data', (d) => { err += d; });
  const done = new Promise((resolve) => {
    child.on?.('exit', (code) => { log('musica_fim', { code, ms: Number(out.trim()) || 0, ...(err ? { err: err.trim().slice(-160) } : {}) }); resolve(code); });
    child.on?.('error', (e) => { log('musica_erro', { message: String(e?.message ?? e).slice(0, 160) }); resolve(-1); });
  });
  let stopped = false;
  return {
    done,
    /** Abaixa o volume aos poucos e para. */
    fade() { if (stopped) return; if (mac) return this.kill(); stopped = true; try { fs.writeFileSync(stopFile, ''); } catch { this.kill(); } },
    kill() { stopped = true; try { child.kill(); } catch { /* já fechou */ } },
  };
}

/** O pedido (de sistema) para o Jarvis dar bom dia e ler a agenda de hoje. */
export function briefingPrompt(userName) {
  return `(System, not ${userName}: the computer was just turned on and you opened with it. In Portuguese, greet them as "senhor" with a short good morning/afternoon/evening fitting the current time, then read today's schedule: use the google-agenda connection's list_events tool for today (from now until the end of the day, local time zone; include all-day events). Say each event briefly as time and title, in order. Say times as plain numbers ("às 9", "às 14 e 30"), never with "h". If there is nothing today, say the day is free. If the agenda can't be reached, say so in one sentence. Keep it under about 40 seconds of speech and don't ask a question at the end.)`;
}

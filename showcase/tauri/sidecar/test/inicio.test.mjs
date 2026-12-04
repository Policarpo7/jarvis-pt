// (adicionado) Ao ligar o PC: achar a música do usuário, decidir se é a abertura do boot, e o pedido da agenda.
// Run: npm test
import assert from 'node:assert/strict';
import path from 'node:path';
import { canPlay, findSong, isBootStart, localDay, briefingPrompt, playSong } from '../inicio.mjs';

// A música: o primeiro arquivo de áudio em ordem alfabética; sem pasta ou sem áudio, nada.
assert.equal(findSong('C:/M', { readdir: () => ['leia-me.txt', 'b.mp3', 'a.WAV'] }), path.join('C:/M', 'a.WAV'));
assert.equal(findSong('C:/M', { readdir: () => ['capa.jpg'] }), null);
assert.equal(findSong('C:/M', { readdir: () => { throw new Error('ENOENT'); } }), null);

// Boot: Windows ligado há pouco e ainda não feito hoje.
assert.equal(isBootStart({ uptimeSecs: 120, lastDay: null, today: '2026-12-04' }), true);
assert.equal(isBootStart({ uptimeSecs: 120, lastDay: '2026-12-04', today: '2026-12-04' }), false, 'uma vez por dia');
assert.equal(isBootStart({ uptimeSecs: 3 * 3600, lastDay: null, today: '2026-12-04' }), false, 'aberto à mão mais tarde');
assert.equal(localDay(new Date(2026, 0, 5)), '2026-01-05');

// O pedido: trata por senhor, usa a agenda e fala as horas sem "h".
const p = briefingPrompt('gusta');
assert.match(p, /senhor/); assert.match(p, /google-agenda/); assert.match(p, /list_events/); assert.match(p, /never with "h"/);

// O tocador: o caminho vai por variável de ambiente, nunca dentro do comando.
const calls = [];
const fake = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { on() {}, stdout: null, stderr: null, kill() {} }; };
const evil = "C:/x/'; Remove-Item C:/ -Recurse; '.mp3";
playSong(evil, { spawnImpl: fake, volume: 0.1, platform: 'win32' });
assert.equal(calls[0].cmd, 'powershell.exe');
assert.ok(!calls[0].args.join(' ').includes('Remove-Item C:/'), 'caminho fora do comando');
assert.equal(calls[0].opts.env.JARVIS_SONG, evil);
assert.equal(calls[0].opts.env.JARVIS_SONG_VOL, '0.1');
assert.equal(calls[0].opts.windowsHide, true);

// macOS: afplay com o caminho como argumento (sem shell), volume e limite de tempo; parar fecha o afplay.
calls.length = 0;
let killed = 0;
const fakeMac = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { on() {}, stdout: null, stderr: null, kill() { killed++; } }; };
const m = playSong('/Users/x/Jarvis/inicio/música (1).mp3', { spawnImpl: fakeMac, volume: 0.15, maxSecs: 200, platform: 'darwin' });
assert.equal(calls[0].cmd, '/usr/bin/afplay');
assert.deepEqual(calls[0].args, ['-v', '0.15', '-t', '200', '/Users/x/Jarvis/inicio/música (1).mp3']);
assert.ok(!calls[0].opts.shell);
m.fade(); assert.equal(killed, 1);
assert.equal(canPlay('darwin'), true); assert.equal(canPlay('win32'), true); assert.equal(canPlay('linux'), false);

console.log('inicio ok');

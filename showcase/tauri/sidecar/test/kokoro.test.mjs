// (adicionado) Kokoro: abre o servidor de voz local só quando precisa, espera o modelo carregar e fecha junto.
// Run: npm test
import assert from 'node:assert/strict';
import { createKokoro, kokoroPaths } from '../kokoro.mjs';

const p = kokoroPaths('C:/K', 'win32');
assert.match(p.py, /venv[\\/]Scripts[\\/]pythonw\.exe$/);
assert.match(p.script, /servidor\.py$/);

const res = (status, header = true) => ({ ok: status === 200, status, headers: { get: (h) => (header && h === 'x-omnivoice-backend' ? 'kokoro' : null) } });
function setup({ installed = true, answers = [] } = {}) {
  const spawned = [], logs = [];
  let n = 0;
  const fetchImpl = async () => { const a = answers[Math.min(n++, answers.length - 1)]; if (a === 'down' || a == null) throw new Error('ECONNREFUSED'); return a; };
  const spawnImpl = (cmd, args, opts) => { const c = { pid: 7, cmd, args, opts, killed: false, kill() { this.killed = true; }, on() {} }; spawned.push(c); return c; };
  const k = createKokoro({ dir: 'C:/K', platform: 'win32', fetchImpl, spawnImpl, exists: () => installed, sleep: async () => {}, log: (kind) => logs.push(kind) });
  return { k, spawned, logs };
}

{ // não instalado: nunca abre nada
  const { k, spawned } = setup({ installed: false, answers: ['down'] });
  assert.equal(await k.ensure(), false);
  assert.equal(spawned.length, 0);
}
{ // já tem um respondendo (o próprio, de antes, ou o VoiceStudio de verdade): não abre outro
  const { k, spawned } = setup({ answers: [res(200)] });
  assert.equal(await k.ensure(), false);
  assert.equal(spawned.length, 0);
}
{ // nada na porta: abre escondido, com o python do venv; duas chamadas juntas abrem um só
  const { k, spawned, logs } = setup({ answers: ['down', res(503), res(503), res(200)] });
  const [a, b] = await Promise.all([k.ensure(), k.ensure()]);
  assert.equal(a, true); assert.equal(b, true, 'mesma promessa');
  assert.equal(spawned.length, 1);
  assert.equal(spawned[0].opts.windowsHide, true);
  assert.match(spawned[0].cmd, /pythonw\.exe$/);
  assert.deepEqual(logs, ['kokoro_start']);
  assert.equal(await k.ensure(), false, 'já aberto: não abre de novo');
  assert.equal(await k.waitReady(10_000), true, 'espera o modelo carregar');
  k.stop();
  assert.equal(spawned[0].killed, true, 'fecha junto com o Jarvis');
  assert.equal(k.running, false);
}
{ // outra coisa na porta (sem o cabeçalho): não conta como pronto
  const { k } = setup({ answers: [res(200, false)] });
  assert.equal(await k.health(), null);
  assert.equal(await k.waitReady(0), false);
}
console.log('kokoro ok');

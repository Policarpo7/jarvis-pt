// Dois monitores (adicionado): qual monitor tem a janela, e como cada um é chamado. Run: npm test
import assert from 'node:assert/strict';
import { monitorName, monitorOf } from '../tools.mjs';

// Como o PC do usuário: o da esquerda fica em x negativo; o principal é o da direita.
const ms = [{ n: 1, primary: false, bounds: [-1920, 4, 1920, 1080] }, { n: 2, primary: true, bounds: [0, 0, 1920, 1080] }];

assert.equal(monitorName(ms, ms[0]), 'monitor 1 (the left one)');
assert.equal(monitorName(ms, ms[1]), 'monitor 2 (the right one, the main one)');
assert.equal(monitorName([ms[1]], ms[1]), 'monitor 2 (the main one)', 'um monitor só: sem esquerda/direita');
const three = [...ms, { n: 3, primary: false, bounds: [1920, 0, 1920, 1080] }];
assert.equal(monitorName(three, three[1]), 'monitor 2 (a middle one, the main one)');

assert.equal(monitorOf(ms, [-1500, 100, 800, 600])?.n, 1, 'janela no da esquerda');
assert.equal(monitorOf(ms, [200, 100, 800, 600])?.n, 2, 'janela no principal');
assert.equal(monitorOf(ms, [-300, 100, 800, 600])?.n, 2, 'entre os dois: vale onde está o meio');
assert.equal(monitorOf(ms, [5000, 100, 100, 100]), null, 'fora de todos');
assert.equal(monitorOf(ms, null), null);
assert.equal(monitorOf([], [0, 0, 10, 10]), null);
console.log('monitors ok');

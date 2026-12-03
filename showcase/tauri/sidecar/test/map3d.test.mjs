// Mapa 3D (adicionado): lê as anotações do segundo cérebro e as ligações entre elas; só abre anotações de dentro dele.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanBrain, notePath } from '../map3d.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-map3d-'));
try {
  fs.mkdirSync(path.join(root, 'Clientes', 'Aena'), { recursive: true });
  fs.mkdirSync(path.join(root, 'vazia'));
  fs.mkdirSync(path.join(root, '.obsidian'));
  fs.mkdirSync(path.join(root, 'node_modules', 'x'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Início.md'), '# Início\nVer [[Rotina]] e [a Aena](Clientes/Aena/Alertas.md).');
  fs.writeFileSync(path.join(root, 'Rotina.md'), '---\ntags: x\n---\nTodo dia: olhar o [[início]].');
  fs.writeFileSync(path.join(root, 'Clientes', 'Aena', 'Alertas.md'), 'Alertas do CrowdStrike.');
  fs.writeFileSync(path.join(root, 'Clientes', 'binario.txt'), Buffer.from([0x1b, 0x00, 0x11, 0x00]));
  fs.writeFileSync(path.join(root, '.obsidian', 'config.md'), 'não entra');
  fs.writeFileSync(path.join(root, 'node_modules', 'x', 'README.md'), 'não entra');
  fs.writeFileSync(path.join(root, 'foto.png'), 'não é anotação');

  const g = await scanBrain(root);
  const notes = g.nodes.filter((n) => n.kind === 'note').map((n) => n.rel).sort();
  assert.deepEqual(notes, ['Clientes/Aena/Alertas.md', 'Início.md', 'Rotina.md'], 'só anotações, sem pastas escondidas, node_modules nem binários');
  const folders = g.nodes.filter((n) => n.kind === 'folder').map((n) => n.rel).sort();
  assert.deepEqual(folders, ['', 'Clientes', 'Clientes/Aena'], 'pastas vazias ficam de fora');
  const id = (rel) => g.nodes.find((n) => n.rel === rel).id;
  const has = (a, b, kind) => g.links.some(([i, j, k]) => k === kind && ((i === a && j === b) || (i === b && j === a)));
  assert.ok(has(id('Início.md'), id('Rotina.md'), 'link'), '[[Rotina]] liga as duas (uma vez só, nos dois sentidos)');
  assert.equal(g.links.filter(([i, j, k]) => k === 'link' && [i, j].includes(id('Início.md')) && [i, j].includes(id('Rotina.md'))).length, 1);
  assert.ok(has(id('Início.md'), id('Clientes/Aena/Alertas.md'), 'link'), 'link markdown pelo caminho');
  assert.ok(has(id('Clientes/Aena'), id('Clientes/Aena/Alertas.md'), 'pasta'), 'cada anotação liga à sua pasta');
  assert.equal(g.nodes.find((n) => n.rel === 'Rotina.md').snippet, 'Todo dia: olhar o início.', 'o resumo tira o cabeçalho e a marcação');
  assert.equal(g.cut, false);

  assert.equal(notePath(root, 'Rotina.md'), path.join(root, 'Rotina.md'));
  assert.equal(notePath(root, '../fora.md'), null, 'nada fora do segundo cérebro');
  assert.equal(notePath(root, 'foto.png'), null, 'só anotações');
  assert.equal(notePath('', 'Rotina.md'), null);
  console.log('map3d ok');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}

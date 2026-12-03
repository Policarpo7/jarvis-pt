// Junta as traduções (tr/*.txt, "índice|texto em português") com os textos em inglês (todo.json) e gera:
//   showcase/jarvis/pt.js          tradução da tela (painel, guia, sobreposição): texto, atributos e canvas
//   showcase/tauri/sidecar/pt-dict.mjs  o mesmo dicionário para o sidecar (menu da bandeja, avisos)
// O código original não é tocado: só lê o que ele mostra e troca pelo português na hora de mostrar.
import fs from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'));
const todo = JSON.parse(fs.readFileSync(path.join(HERE, 'todo.json'), 'utf8'));
const exact = {};
const patterns = [];
const problems = [];
const holes = (s) => (s.match(/\{\d+\}/g) || []).sort().join(',');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function addEntry(en, pt, i) {
  if (pt === en) return;
  if (!(pt.match(/\{\d+\}/g) || []).every((h) => en.includes(h))) { problems.push(`${i} lacunas diferentes: ${JSON.stringify(en)} -> ${JSON.stringify(pt)}`); return; }
  if (!/\{\d+\}/.test(en)) { exact[en] = pt; return; }
  // Template: o texto fixo vira expressão; as lacunas pegam qualquer coisa (o app põe nomes, números, horas).
  const parts = en.split(/\{(\d+)\}/);
  let src = '^';
  const order = [];
  for (let k = 0; k < parts.length; k++) {
    if (k % 2 === 0) src += esc(parts[k]);
    else { order.push(Number(parts[k])); src += '([\\s\\S]*?)'; }
  }
  src += '$';
  const fixed = parts.filter((_, k) => k % 2 === 0).join('');
  if (fixed.replace(/[^A-Za-z]/g, '').length < 3) return; // só lacunas e pontuação: não dá para reconhecer
  patterns.push([src, pt, order, fixed.length]);
}
for (const f of fs.readdirSync(path.join(HERE, 'tr')).filter((f) => f.endsWith('.txt')).sort()) {
  for (const line of fs.readFileSync(path.join(HERE, 'tr', f), 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const bar = line.indexOf('|');
    const i = Number(line.slice(0, bar));
    let pt;
    try { pt = JSON.parse('"' + line.slice(bar + 1).replace(/(?<!\\)"/g, '\\"') + '"'); } catch (e) { problems.push(`${f}:${i} não leu: ${e.message}`); continue; }
    const en = todo[i]?.s;
    if (en == null) { problems.push(`${f}:${i} sem original`); continue; }
    addEntry(en, pt, i);
  }
}
// Textos que o extrator não pega (montados no código, como "now" e "{0}: page {1} of {2}"): inglês -> português.
for (const [en, pt] of Object.entries(JSON.parse(fs.readFileSync(path.join(HERE, 'tr', 'extra.json'), 'utf8')))) addEntry(en, pt, `extra ${en}`);
// Mais texto fixo primeiro: "Ask {0}" não pode ganhar de "Ask {0}, or tap {1} anywhere".
patterns.sort((a, b) => b[3] - a[3]);
const dict = { exact, patterns: patterns.map(([s, p, o]) => [s, p, o]) };
const json = JSON.stringify(dict);

const web = `// Jarvis em português (adicionado; o resto do app é o original de EricTechPro/jarvis).
// Troca na hora de mostrar os textos que o app escreve em inglês: nós de texto, rótulos de acessibilidade, dicas,
// campos e o texto desenhado em canvas. Gerado por pt-tools/build-dict.mjs; não edite à mão.
(() => {
  const D = ${json};
  const exact = new Map(Object.entries(D.exact));
  const pats = D.patterns.map(([s, p, o]) => [new RegExp(s), p, o]);
  const outs = new Set(exact.values());
  const cache = new Map();
  // Frases que o app junta ("descrição. preço"): se o começo até um ". " é conhecido, traduz cada parte.
  function joined(core) {
    for (let at = core.indexOf('. '); at > 0; at = core.indexOf('. ', at + 2)) {
      const left = core.slice(0, at + 1), L = tr(left);
      if (L !== left) return L + ' ' + tr(core.slice(at + 2));
    }
    return core;
  }
  function tr(s) {
    if (typeof s !== 'string' || s.length < 2 || s.length > 600 || outs.has(s)) return s;
    const hit = cache.get(s);
    if (hit !== undefined) return hit;
    let v = exact.get(s);
    if (v === undefined) {
      const m0 = /^(\\s*)([\\s\\S]*?)(\\s*)$/.exec(s);
      const core = m0[2];
      v = core !== s ? exact.get(core) : undefined;
      if (v !== undefined) v = m0[1] + v + m0[3];
      else {
        v = s;
        for (const [re, out, order] of pats) {
          const m = re.exec(core);
          if (!m) continue;
          const got = {};
          order.forEach((n, k) => { got[n] = m[k + 1]; });
          v = m0[1] + out.replace(/\\{(\\d+)\\}/g, (_, n) => tr(got[n] ?? '')) + m0[3];
          break;
        }
        if (v === s) v = m0[1] + joined(core) + m0[3];
      }
    }
    if (cache.size > 5000) cache.clear();
    cache.set(s, v);
    return v;
  }
  window.JarvisPT = { tr };
  // Títulos que a página manda para janelas do sistema (o seletor de pasta).
  const core = window.__TAURI__?.core;
  if (core?.invoke) {
    const inv = core.invoke.bind(core);
    try { core.invoke = (cmd, args, ...r) => inv(cmd, cmd === 'pick_folder' && args?.title ? { ...args, title: tr(args.title) } : args, ...r); } catch {}
  }
  try { document.documentElement.lang = 'pt-BR'; } catch {}

  // Texto desenhado em canvas (rótulos dos botões dos cartões, avisos dos desenhos).
  for (const C of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) {
    if (!C) continue;
    for (const k of ['fillText', 'strokeText', 'measureText']) {
      const f = C.prototype[k];
      C.prototype[k] = function (t, ...a) { return f.call(this, typeof t === 'string' ? tr(t) : t, ...a); };
    }
  }

  const ATTRS = ['aria-label', 'title', 'placeholder', 'alt', 'data-tip', 'data-title', 'aria-description', 'aria-valuetext', 'aria-roledescription'];
  const doAttr = (el, a) => { const v = el.getAttribute(a); if (v) { const t = tr(v); if (t !== v) el.setAttribute(a, t); } };
  function walk(n) {
    if (n.nodeType === 3) { const t = tr(n.data); if (t !== n.data) n.data = t; return; }
    if (n.nodeType !== 1) return;
    const tag = n.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA') { if (tag === 'TEXTAREA') doAttr(n, 'placeholder'); return; }
    if (n.isContentEditable && n.getAttribute('contenteditable') !== null) return; // o que a pessoa digita fica como está
    for (const a of ATTRS) if (n.hasAttribute(a)) doAttr(n, a);
    if (tag === 'INPUT' && (n.type === 'button' || n.type === 'submit') && n.value) { const t = tr(n.value); if (t !== n.value) n.value = t; }
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
  }
  const mo = new MutationObserver((recs) => {
    for (const r of recs) {
      if (r.type === 'characterData') walk(r.target);
      else if (r.type === 'attributes') doAttr(r.target, r.attributeName);
      else for (const n of r.addedNodes) walk(n);
    }
  });
  const start = () => {
    walk(document.documentElement);
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    if (document.title) document.title = tr(document.title);
  };
  if (document.documentElement) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });
})();
`;
fs.writeFileSync(path.join(HERE, '..', 'showcase', 'jarvis', 'pt.js'), web);
fs.writeFileSync(path.join(HERE, '..', 'showcase', 'tauri', 'sidecar', 'pt-dict.mjs'),
  `// Gerado por pt-tools/build-dict.mjs: os textos do app em português. Não edite à mão.\nexport default ${json};\n`);
console.log(`exatos: ${Object.keys(exact).length}  modelos: ${patterns.length}  problemas: ${problems.length}`);
for (const p of problems) console.log('  ' + p);

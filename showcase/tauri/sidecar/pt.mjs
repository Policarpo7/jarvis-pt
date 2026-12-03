// Jarvis em português (adicionado; o resto do sidecar é o original de EricTechPro/jarvis).
// - tr(): troca um texto do app pelo português (o mesmo dicionário da tela, pt-dict.mjs).
// - ptOut(): aplicado no que o sidecar manda para o app: o menu da bandeja (nativo, fora da página) e as mensagens
//   da sobreposição que ela desenha letra por letra (erros, avisos), que a tradução da página não alcança.
// - PT_LINE: a linha do prompt que faz o modelo responder e falar em português do Brasil.
// - As frases curtas faladas antes de algo demorado ("Um segundo.") viram português.
import DICT from './pt-dict.mjs';
import { BEATS } from './speaker.mjs';

const exact = new Map(Object.entries(DICT.exact));
const pats = DICT.patterns.map(([s, p, o]) => [new RegExp(s), p, o]);
const outs = new Set(exact.values());

export function tr(s) {
  if (typeof s !== 'string' || s.length < 2 || s.length > 600 || outs.has(s)) return s;
  const v = exact.get(s);
  if (v !== undefined) return v;
  const m0 = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  const core = m0[2];
  const w = core !== s ? exact.get(core) : undefined;
  if (w !== undefined) return m0[1] + w + m0[3];
  for (const [re, out, order] of pats) {
    const m = re.exec(core);
    if (!m) continue;
    const got = {};
    order.forEach((n, k) => { got[n] = m[k + 1]; });
    return m0[1] + out.replace(/\{(\d+)\}/g, (_, n) => tr(got[n] ?? '')) + m0[3];
  }
  // Frases que o app junta ("descrição. preço"): se o começo até um ". " é conhecido, traduz cada parte.
  for (let at = core.indexOf('. '); at > 0; at = core.indexOf('. ', at + 2)) {
    const left = core.slice(0, at + 1), L = tr(left);
    if (L !== left) return m0[1] + L + ' ' + tr(core.slice(at + 2)) + m0[3];
  }
  return s;
}

// Só campos que são texto para ler; ids, caminhos, teclas e tipos ficam como estão.
const TEXT_KEYS = new Set(['label', 'text', 'message', 'title', 'status', 'note', 'line', 'say', 'hint', 'detail', 'caption', 'question', 'q', 'sub', 'summary', 'done', 'outcome', 'needs']);
function deep(v, key) {
  if (typeof v === 'string') return key && TEXT_KEYS.has(key) ? tr(v) : v;
  if (Array.isArray(v)) return v.map((x) => deep(x, key));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = deep(x, typeof x === 'string' ? k : TEXT_KEYS.has(k) ? k : null);
    return o;
  }
  return v;
}

/** O que vai para o app (send), com os textos de mostrar em português. */
export function ptOut(o) {
  if (!o || typeof o !== 'object') return o;
  if (o.type === 'menu' || o.type === 'ui' || o.type === 'pill') return deep(o, null);
  return o;
}

export const PT_LINE = '\n\nLanguage: the user is Brazilian. Always reply, speak and write in Brazilian Portuguese (pt-BR), natural and '
  + 'informal, unless they clearly ask for another language. Keep names of apps, files and buttons as they appear on screen.';

// As frases de espera: em português, na voz escolhida (feitas uma vez e guardadas, como as originais).
const PT_BEATS = BEATS.map((b) => tr(b));
BEATS.splice(0, BEATS.length, ...new Set(PT_BEATS));

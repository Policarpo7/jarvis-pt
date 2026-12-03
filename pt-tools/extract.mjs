// Tira do código original os textos em inglês que aparecem para a pessoa (literais e templates), sem mudar o código.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const ts = require('C:/Users/gusta/jarvis-pt/showcase/tauri/sidecar/node_modules/typescript');
const ROOT = 'C:/Users/gusta/jarvis-pt/showcase';
const files = process.argv.slice(2);
const SKIP_CALLS = /^(console\.\w+|log\w*|\w*\.log\w*|debug|trace|warn|require|import|querySelector(All)?|getElementById|addEventListener|removeEventListener|classList\.\w+|\w+\.classList\.\w+|setProperty|getPropertyValue|matchMedia|postMessage|invoke|listen|emit|dispatchEvent|createElement|closest|matches|fetch|RegExp|new RegExp|Error|TypeError|RangeError|startsWith|endsWith|includes|split|replace|replaceAll|join|test|exec|match|indexOf|hasAttribute|getAttribute|removeAttribute|toggleAttribute|has|get|delete|send|on|off|once)$/;
const looksText = (s) => {
  if (!/[A-Za-z]{2,}/.test(s)) return false;
  if (/^[a-z0-9_.:\-\/#@]+$/.test(s)) return false;          // ids, classes, chaves
  if (/^[A-Za-z0-9_]+$/.test(s) && /[a-z][A-Z]/.test(s)) return false; // camelCase
  if (/^(https?:|file:|data:|mailto:|\.{0,2}\/|[A-Z]:[\/])/.test(s)) return false;
  if (/^[\s\-#.:\[\]()>*+~=,"'a-z0-9_%]*$/.test(s) && !/ [a-z]{3,} [a-z]{3,}/.test(s)) return false; // seletor/CSS
  if (/^(rgba?|hsla?|var|calc|translate|scale|rotate|cubic-bezier|linear-gradient|radial-gradient)\(/.test(s)) return false;
  if (/^[A-Z_0-9]+$/.test(s)) return false;                   // CONSTANTES
  if (/^\s*$/.test(s)) return false;
  return /^[A-Z¡¿"'“(…\d⌃⌥⌘·•←→↑↓✓✕×\[]/.test(s.trim()) || / /.test(s.trim());
};
const callName = (node) => {
  let p = node.parent;
  while (p && (ts.isBinaryExpression(p) || ts.isConditionalExpression(p) || ts.isParenthesizedExpression(p))) p = p.parent;
  if (p && (ts.isCallExpression(p) || ts.isNewExpression(p))) return p.expression.getText().replace(/\s+/g, '');
  return '';
};
const out = [];
for (const rel of files) {
  const file = path.join(ROOT, rel);
  const src = fs.readFileSync(file, 'utf8');
  if (rel.endsWith('.html')) {
    for (const m of src.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->/g, '').matchAll(/>([^<>]+)</g)) {
      const t = m[1].replace(/\s+/g, ' ').trim(); if (t && looksText(t)) out.push({ k: 's', s: t, f: rel });
    }
    for (const m of src.matchAll(/\b(?:aria-label|title|placeholder|alt|data-tip)="([^"]+)"/g)) if (looksText(m[1])) out.push({ k: 's', s: m[1], f: rel });
    continue;
  }
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const visit = (node) => {
    const cn = (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node)) ? callName(node) : '';
    const inPropKey = node.parent && ts.isPropertyAssignment(node.parent) && node.parent.name === node;
    const inImport = node.parent && (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent));
    if (!inPropKey && !inImport && !SKIP_CALLS.test(cn.split('.').slice(-1)[0]) && !SKIP_CALLS.test(cn)) {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        if (looksText(node.text)) out.push({ k: 's', s: node.text, f: rel, l: sf.getLineAndCharacterOfPosition(node.pos).line + 1 });
      } else if (ts.isTemplateExpression(node)) {
        let s = node.head.text; const parts = [node.head.text];
        node.templateSpans.forEach((sp, i) => { s += `{${i}}` + sp.literal.text; parts.push(sp.literal.text); });
        if (looksText(parts.join(' ')) && /[A-Za-z]{3,}/.test(parts.join(''))) out.push({ k: 't', s, f: rel, l: sf.getLineAndCharacterOfPosition(node.pos).line + 1 });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
}
process.stdout.write(JSON.stringify(out, null, 0));

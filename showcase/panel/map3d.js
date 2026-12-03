// Mapa 3D (adicionado ao Jarvis original): tudo o que o Jarvis sabe, ligado por assunto, girando em 3D.
// - As anotações e pastas do segundo cérebro (o sidecar lê a pasta: map3d.mjs) e as ligações entre elas.
// - O que ele lembra de você, os compromissos e as habilidades (do estado que o painel já recebe).
// Arraste para girar, role para aproximar, clique num ponto para ver o que é; duplo clique abre a anotação.
// Desenhado em canvas 2D com projeção em perspectiva, sem bibliotecas; só anima com a página à vista.
(() => {
  const invoke = window.__TAURI__?.core?.invoke;
  const send = (msg) => (invoke ? invoke('sidecar_send', { msg }).catch(() => {}) : Promise.resolve());

  const KINDS = {
    jarvis: { label: 'Jarvis', color: '#e8fffa', size: 7 },
    hub: { label: 'Grupo', color: '#78ffe2', size: 5 },
    folder: { label: 'Pasta', color: '#6fd6ff', size: 3.2 },
    note: { label: 'Anotação', color: '#78ffe2', size: 2.4 },
    fact: { label: 'Lembrança', color: '#ffd27a', size: 2.6 },
    commitment: { label: 'Compromisso', color: '#ff8a78', size: 2.8 },
    skill: { label: 'Habilidade', color: '#c9a7ff', size: 2.8 },
  };
  const FILTERS = [['note', 'Anotações'], ['folder', 'Pastas'], ['fact', 'Lembranças'], ['commitment', 'Compromissos'], ['skill', 'Habilidades']];

  let state = null; // o estado do painel (lembranças, compromissos, habilidades)
  let brain = null; // { root, nodes, links } do sidecar
  let loading = false, asked = 0;
  const on = { note: true, folder: true, fact: true, commitment: true, skill: true };
  let graph = { nodes: [], links: [] };
  let sel = null, hover = null, query = '';
  const cam = { yaw: 0.6, pitch: -0.25, dist: 520, auto: true };

  // ---------------------------------------------------------------- DOM
  const h = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f);
      else if (k in n && k !== 'list') n[k] = v; else n.setAttribute(k, v);
    }
    for (const c of kids.flat()) if (c != null) n.append(c);
    return n;
  };
  const style = h('style', {}, `
.m3-wrap { display: grid; gap: 10px; min-width: 0; }
.m3-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.m3-bar .px.field { flex: 1 1 160px; min-width: 120px; }
.m3-bar .px.field input { width: 100%; }
.m3-chip { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; font-size: 11px; line-height: 1.3;
  color: var(--ink-3); box-shadow: inset 0 0 0 1.5px var(--line); }
.m3-chip i { width: 7px; height: 7px; display: block; }
.m3-chip[aria-pressed="true"] { color: var(--ink); box-shadow: inset 0 0 0 1.5px var(--line-hot); }
.m3-chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.m3-stage { position: relative; height: 430px; background: radial-gradient(ellipse at 50% 45%, rgba(40,170,150,.16), transparent 70%), #030c0d;
  box-shadow: inset 0 0 0 1.5px var(--line); overflow: hidden; cursor: grab; touch-action: none; }
.m3-stage.drag { cursor: grabbing; }
.m3-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.m3-count { position: absolute; left: 10px; bottom: 8px; font-size: 11px; color: var(--ink-3); pointer-events: none; }
.m3-help { position: absolute; right: 10px; bottom: 8px; font-size: 11px; color: var(--ink-3); pointer-events: none; }
.m3-empty { position: absolute; inset: 0; display: grid; place-items: center; padding: 24px; text-align: center; font-size: 12px; color: var(--ink-3); pointer-events: none; }
.m3-info { display: grid; gap: 4px; min-height: 58px; padding: 10px 12px; box-shadow: inset 0 0 0 1.5px var(--line); }
.m3-info .t { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.m3-info b { font-weight: 600; color: var(--ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.m3-info .k { font-size: 11px; color: var(--ink-3); flex: none; }
.m3-info p { margin: 0; font-size: 11.5px; line-height: 1.45; color: var(--ink-2); overflow-wrap: anywhere; }
.m3-info .acts { display: flex; gap: 8px; margin-top: 4px; }
`);
  document.head.append(style);

  const search = h('input', { type: 'text', placeholder: 'Buscar no mapa…', autocomplete: 'off', spellcheck: false, 'aria-label': 'Buscar no mapa',
    on: { input: (e) => { query = e.target.value.trim().toLowerCase(); focusQuery(); } } });
  const chips = FILTERS.map(([k, label]) => h('button', { className: 'm3-chip', type: 'button', 'aria-pressed': 'true',
    on: { click: (e) => { on[k] = !on[k]; e.currentTarget.setAttribute('aria-pressed', String(on[k])); rebuild(); } } },
  h('i', { style: `background:${KINDS[k].color}` }), label));
  const refresh = h('button', { className: 'px btn ghost mini', type: 'button', textContent: 'Atualizar', on: { click: () => ask(true) } });
  const center = h('button', { className: 'px btn ghost mini', type: 'button', textContent: 'Centralizar', on: { click: () => { sel = null; cam.dist = fitDist(); cam.auto = true; info(); } } });
  const canvas = h('canvas', { 'aria-hidden': 'true' });
  const count = h('div', { className: 'm3-count' });
  const help = h('div', { className: 'm3-help', textContent: 'arraste para girar · role para aproximar · duplo clique abre' });
  const empty = h('div', { className: 'm3-empty' });
  const stage = h('div', { className: 'm3-stage', role: 'img', 'aria-label': 'Mapa 3D do que o Jarvis sabe' }, canvas, empty, count, help);
  const infoBox = h('div', { className: 'm3-info', 'aria-live': 'polite' });
  const root = h('div', { className: 'm3-wrap' },
    h('div', { className: 'group' },
      h('div', { className: 'ghead' }, h('h2', {}, 'Mapa 3D'),
        h('p', { textContent: 'Tudo o que eu sei, ligado por assunto: as anotações do segundo cérebro, o que eu lembro de você, os compromissos e as habilidades.' }))),
    h('div', { className: 'm3-bar' }, h('span', { className: 'px field' }, search), refresh, center),
    h('div', { className: 'm3-bar' }, chips),
    stage, infoBox);

  // ---------------------------------------------------------------- dados
  function ask(force = false) {
    if (loading || (!force && Date.now() - asked < 15000)) return;
    loading = true; asked = Date.now();
    empty.textContent = 'Lendo o seu segundo cérebro…';
    send({ type: 'map3d' });
    setTimeout(() => { loading = false; }, 8000);
  }

  function rebuild() {
    const old = new Map(graph.nodes.map((n) => [n.key, n]));
    const nodes = [], links = [], byKey = new Map();
    const add = (key, kind, name, extra = {}) => {
      if (byKey.has(key)) return byKey.get(key);
      const o = old.get(key);
      const n = { key, kind, name, deg: 0, x: o?.x ?? (Math.random() - 0.5) * 300, y: o?.y ?? (Math.random() - 0.5) * 300, z: o?.z ?? (Math.random() - 0.5) * 300, vx: 0, vy: 0, vz: 0, ...extra };
      n.i = nodes.length; nodes.push(n); byKey.set(key, n); return n;
    };
    const link = (a, b, kind) => { if (a && b && a !== b) { links.push([a.i, b.i, kind]); a.deg++; b.deg++; } };
    const me = add('jarvis', 'jarvis', 'Jarvis');
    me.pin = true; me.x = me.y = me.z = 0;

    // O segundo cérebro: a pasta raiz liga no Jarvis; pastas e anotações seguem a árvore e os links.
    if (brain?.nodes?.length) {
      const ids = new Map();
      for (const b of brain.nodes) {
        if (b.kind === 'folder' && b.rel !== '' && !on.folder) continue;
        if (b.kind === 'note' && !on.note) continue;
        const n = add(`b:${b.rel}`, b.rel === '' ? 'hub' : b.kind, b.rel === '' ? `Segundo cérebro · ${b.name}` : b.name, { rel: b.rel, snippet: b.snippet || '' });
        ids.set(b.id, n);
      }
      link(me, ids.get(0), 'hub');
      for (const [a, b, kind] of brain.links) {
        let A = ids.get(a), B = ids.get(b);
        if (!B) continue;
        // Pastas escondidas: a anotação liga direto na pasta de cima que está à vista (ou na raiz).
        if (!A && kind === 'pasta') A = ids.get(0);
        link(A, B, kind);
      }
    }
    const hub = (key, label, list, kind, text) => {
      if (!on[kind] || !list?.length) return;
      const hb = add(`hub:${key}`, 'hub', label);
      link(me, hb, 'hub');
      for (const x of list.slice(0, 400)) link(hb, add(`${key}:${x.id ?? x.slug ?? text(x)}`, kind, text(x), { snippet: x.when || x.description || '' }), kind);
    };
    hub('fact', 'O que eu lembro', state?.facts, 'fact', (f) => f.text);
    hub('commitment', 'Compromissos', state?.commitments, 'commitment', (c) => c.text);
    hub('skill', 'Habilidades', state?.skills, 'skill', (s) => s.name || s.slug);

    // Ligado por assunto: uma lembrança ou compromisso que cita o nome de uma anotação liga nela.
    const notes = nodes.filter((n) => n.kind === 'note' && n.name.length >= 4).slice(0, 1500);
    for (const n of nodes) {
      if (n.kind !== 'fact' && n.kind !== 'commitment' && n.kind !== 'skill') continue;
      const t = n.name.toLowerCase();
      let hits = 0;
      for (const nt of notes) if (hits < 3 && t.includes(nt.name.toLowerCase())) { link(n, nt, 'assunto'); hits++; }
    }
    graph = { nodes, links };
    heat = 1;
    if (sel && !byKey.has(sel.key)) sel = null; else if (sel) sel = byKey.get(sel.key);
    count.textContent = `${nodes.length} pontos · ${links.length} ligações${brain?.cut ? ' · mostrando as primeiras 2.500 anotações' : ''}`;
    empty.textContent = brain && !brain.root ? 'Sem segundo cérebro ainda: escolha a pasta na página Segundo cérebro para as anotações aparecerem aqui.' : '';
    empty.hidden = !(brain && !brain.root && nodes.length <= 4);
    info();
  }

  // ---------------------------------------------------------------- layout 3D (forças)
  let heat = 1;
  function step() {
    const { nodes, links } = graph, n = nodes.length;
    if (!n || heat < 0.004) return;
    const k = 46, rep = 2600 * heat;
    const sample = n > 700 ? 24 : n;
    for (let i = 0; i < n; i++) {
      const a = nodes[i];
      for (let s = 0; s < sample; s++) {
        const b = sample === n ? nodes[s] : nodes[(Math.random() * n) | 0];
        if (b === a) continue;
        let dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
        let d2 = dx * dx + dy * dy + dz * dz + 0.01;
        if (d2 > 160000) continue;
        const f = (rep * (sample === n ? 1 : n / sample)) / d2 / Math.sqrt(d2);
        a.vx += dx * f; a.vy += dy * f; a.vz += dz * f;
      }
    }
    for (const [i, j, kind] of links) {
      const a = nodes[i], b = nodes[j];
      const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 0.01;
      const want = kind === 'hub' ? k * 2.2 : kind === 'pasta' ? k : k * 1.3;
      const f = ((d - want) / d) * 0.06 * heat;
      a.vx += dx * f; a.vy += dy * f; a.vz += dz * f;
      b.vx -= dx * f; b.vy -= dy * f; b.vz -= dz * f;
    }
    for (const a of nodes) {
      if (a.pin) { a.vx = a.vy = a.vz = 0; continue; }
      a.vx -= a.x * 0.002 * heat; a.vy -= a.y * 0.002 * heat; a.vz -= a.z * 0.002 * heat;
      a.vx *= 0.6; a.vy *= 0.6; a.vz *= 0.6;
      const cap = 30;
      a.x += Math.max(-cap, Math.min(cap, a.vx)); a.y += Math.max(-cap, Math.min(cap, a.vy)); a.z += Math.max(-cap, Math.min(cap, a.vz));
    }
    heat *= 0.992;
  }
  function fitDist() {
    let r = 0;
    for (const a of graph.nodes) r = Math.max(r, Math.hypot(a.x, a.y, a.z));
    return Math.max(260, Math.min(2600, r * 2.1));
  }

  // ---------------------------------------------------------------- desenho
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1, shown = [];
  function project(a, cy, sy, cp, sp) {
    const x1 = a.x * cy - a.z * sy, z1 = a.x * sy + a.z * cy;
    const y2 = a.y * cp - z1 * sp, z2 = a.y * sp + z1 * cp;
    const zc = z2 + cam.dist;
    if (zc < 20) return null;
    const f = (Math.min(W, H) * 0.9) / zc;
    return { x: W / 2 + x1 * f, y: H / 2 + y2 * f, f, z: zc };
  }
  const rgba = (hex, a) => { const v = parseInt(hex.slice(1), 16); return `rgba(${v >> 16},${(v >> 8) & 255},${v & 255},${a})`; };
  function draw(t) {
    const r = stage.getBoundingClientRect();
    DPR = window.devicePixelRatio || 1;
    if (Math.round(r.width * DPR) !== canvas.width || Math.round(r.height * DPR) !== canvas.height) {
      canvas.width = Math.round(r.width * DPR); canvas.height = Math.round(r.height * DPR);
    }
    W = r.width; H = r.height;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const cy = Math.cos(cam.yaw), sy = Math.sin(cam.yaw), cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const { nodes, links } = graph;
    const P = nodes.map((a) => project(a, cy, sy, cp, sp));
    const near = sel ? new Set([sel.i]) : null;
    if (sel) for (const [i, j] of links) { if (i === sel.i) near.add(j); if (j === sel.i) near.add(i); }
    const match = query ? new Set(nodes.filter((a) => a.name.toLowerCase().includes(query)).map((a) => a.i)) : null;
    // Ligações: mais fracas no fundo; as do ponto escolhido acesas, com um pulso andando.
    ctx.lineWidth = 1;
    for (const [i, j, kind] of links) {
      const a = P[i], b = P[j];
      if (!a || !b) continue;
      const lit = near && (i === sel.i || j === sel.i);
      const depth = Math.max(0.05, Math.min(1, 1.4 - (a.z + b.z) / (2 * cam.dist)));
      ctx.strokeStyle = lit ? rgba('#a8ffed', 0.85) : kind === 'assunto' ? rgba('#ffd27a', 0.22 * depth) : kind === 'link' ? rgba('#78ffe2', 0.3 * depth) : rgba('#4fbfa9', 0.16 * depth);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      if (lit) {
        const u = ((t / 900) + (i * 0.37) % 1) % 1, from = i === sel.i ? a : b, to = i === sel.i ? b : a;
        ctx.fillStyle = '#e8fffa';
        ctx.fillRect(from.x + (to.x - from.x) * u - 1.5, from.y + (to.y - from.y) * u - 1.5, 3, 3);
      }
    }
    // Pontos, do fundo para a frente.
    const order = nodes.map((a, i) => i).filter((i) => P[i]).sort((i, j) => P[j].z - P[i].z);
    shown = [];
    for (const i of order) {
      const a = nodes[i], p = P[i], K = KINDS[a.kind] ?? KINDS.note;
      const dim = (near && !near.has(i)) || (match && !match.has(i) && a.kind !== 'jarvis');
      const r0 = Math.max(1.2, (K.size + Math.min(4, Math.sqrt(a.deg) * 0.6)) * p.f * 0.9);
      const alpha = dim ? 0.18 : Math.max(0.35, Math.min(1, 1.5 - p.z / (2 * cam.dist)));
      if (!dim) { ctx.fillStyle = rgba(K.color, 0.16 * alpha); ctx.beginPath(); ctx.arc(p.x, p.y, r0 * 2.6, 0, 7); ctx.fill(); }
      ctx.fillStyle = rgba(K.color, alpha);
      ctx.beginPath(); ctx.arc(p.x, p.y, r0, 0, 7); ctx.fill();
      if (a === sel || a === hover) { ctx.strokeStyle = '#e8fffa'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(p.x, p.y, r0 + 4, 0, 7); ctx.stroke(); ctx.lineWidth = 1; }
      shown.push([i, p.x, p.y, Math.max(r0 + 3, 6)]);
    }
    // Nomes: o escolhido, o do mouse, os da busca, os grupos e os mais ligados que estão perto.
    ctx.font = '500 11px "Martian Mono", ui-monospace, monospace';
    ctx.textBaseline = 'middle';
    const labels = [];
    for (const i of order) {
      const a = nodes[i], p = P[i];
      const want = a === sel || a === hover || (match && match.has(i)) || a.kind === 'jarvis' || a.kind === 'hub' || (near && near.has(i)) || (!near && !match && a.deg >= 6 && p.f > 1.1);
      if (want) labels.push([a, p]);
    }
    for (const [a, p] of labels.slice(-60)) {
      const text = a.name.length > 38 ? `${a.name.slice(0, 36)}…` : a.name;
      const w = ctx.measureText(text).width;
      ctx.fillStyle = 'rgba(3,12,13,.78)'; ctx.fillRect(p.x + 8, p.y - 8, w + 8, 16);
      ctx.fillStyle = a === sel ? '#e8fffa' : rgba((KINDS[a.kind] ?? KINDS.note).color, 0.95);
      ctx.fillText(text, p.x + 12, p.y);
    }
  }

  // ---------------------------------------------------------------- interação
  let drag = null;
  const pick = (e) => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = Infinity;
    for (const [i, px, py, rad] of shown) { const d = Math.hypot(px - x, py - y); if (d <= rad && d < bd) { bd = d; best = graph.nodes[i]; } }
    return best;
  };
  stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; stage.setPointerCapture(e.pointerId); stage.classList.add('drag'); cam.auto = false; });
  stage.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      cam.yaw += dx * 0.008; cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch + dy * 0.008));
      drag.x = e.clientX; drag.y = e.clientY;
    } else hover = pick(e);
  });
  stage.addEventListener('pointerup', (e) => {
    stage.classList.remove('drag');
    if (drag && !drag.moved) { sel = pick(e); info(); }
    drag = null;
  });
  stage.addEventListener('pointerleave', () => { hover = null; });
  stage.addEventListener('dblclick', (e) => { const a = pick(e); if (a?.kind === 'note' && a.rel) send({ type: 'map3d_open', rel: a.rel }); });
  stage.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = Math.max(80, Math.min(6000, cam.dist * Math.exp(e.deltaY * 0.0012))); }, { passive: false });

  function focusQuery() {
    if (!query) return;
    const hit = graph.nodes.find((a) => a.name.toLowerCase().includes(query));
    if (hit) { sel = hit; info(); }
  }
  function info() {
    if (!sel) {
      infoBox.replaceChildren(h('p', { textContent: graph.nodes.length > 1 ? 'Clique num ponto para ver o que é. As cores são os tipos: anotações, pastas, lembranças, compromissos e habilidades.' : 'Ainda não sei muita coisa. Converse comigo, escolha um segundo cérebro ou me peça para lembrar de algo.' }));
      return;
    }
    const K = KINDS[sel.kind] ?? KINDS.note;
    const ligados = graph.links.filter(([i, j]) => i === sel.i || j === sel.i).length;
    const acts = [];
    if (sel.kind === 'note' && sel.rel) acts.push(h('button', { className: 'px btn ghost mini', type: 'button', textContent: 'Abrir', on: { click: () => send({ type: 'map3d_open', rel: sel.rel }) } }));
    acts.push(h('button', { className: 'px btn ghost mini', type: 'button', textContent: 'Soltar', on: { click: () => { sel = null; info(); } } }));
    infoBox.replaceChildren(...[
      h('div', { className: 't' }, h('b', { textContent: sel.name, title: sel.name }), h('span', { className: 'k', textContent: `${K.label} · ${ligados} ligaç${ligados === 1 ? 'ão' : 'ões'}` })),
      sel.rel ? h('p', { textContent: sel.rel }) : null,
      sel.snippet ? h('p', { textContent: sel.snippet }) : null,
      h('div', { className: 'acts' }, acts)].filter(Boolean));
  }

  // ---------------------------------------------------------------- laço
  let running = false;
  function loop(t) {
    const pane = root.closest('.pane');
    if (!root.isConnected || !pane || pane.hidden || document.hidden) { running = false; return; }
    for (let s = 0; s < (heat > 0.3 ? 3 : 1); s++) step();
    if (cam.auto) { cam.yaw += 0.0026; const want = fitDist(); cam.dist += (want - cam.dist) * 0.03; }
    draw(t);
    requestAnimationFrame(loop);
  }
  function wake() { if (!running) { running = true; requestAnimationFrame(loop); } }
  document.addEventListener('visibilitychange', () => { if (!document.hidden && root.isConnected) wake(); });

  // O painel chama page() a cada atualização: devolve sempre o mesmo elemento (o canvas não é refeito).
  window.JarvisMap3D = {
    page(s) {
      ask();
      const sig = (x) => JSON.stringify([x?.facts?.map((f) => f.id), x?.commitments?.map((c) => c.id), x?.skills?.map((k) => k.slug), x?.secondBrain?.using?.root]);
      if (s && sig(s) !== sig(state)) { const moved = s?.secondBrain?.using?.root !== state?.secondBrain?.using?.root; state = s; if (moved && graph.nodes.length) ask(true); rebuild(); }
      else if (!graph.nodes.length) rebuild();
      setTimeout(wake, 0);
      return root;
    },
  };

  // As anotações lidas pelo sidecar chegam como mensagem do app para o painel (o resto segue para o painel).
  const orig = window.__panel;
  if (typeof orig === 'function') {
    window.__panel = (m) => {
      if (m?.kind === 'map3d') { loading = false; brain = m; rebuild(); wake(); return; }
      return orig(m);
    };
  }
})();

'use strict';
/* Faixas: galeria com linha do tempo em faixas paralelas. */

const NATIVE = typeof FaixasNative !== 'undefined';
const $ = s => document.querySelector(s);
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}

/* ---------- Ponte com o Android ---------- */
const nativePending = new Map(); let nativeSeq = 0;
window.__nativeResp = (id, status, text) => { const f = nativePending.get(id); if (f) { nativePending.delete(id); f({ status, text }); } };
window.__nativeCb = (id, data, err) => { const f = nativePending.get(id); if (f) { nativePending.delete(id); f({ data, err }); } };
window.__nativeEvent = (name, data) => {
  if (name === 'update') onUpdateEvent(data);
  else if (name === 'resume') onResume(data);
};
function nativeHttp(method, url, headers, body) {
  return new Promise(ok => { const id = ++nativeSeq; nativePending.set(id, ok); FaixasNative.http(id, method, url, JSON.stringify(headers || {}), body || ''); });
}
function nativeCall(fn, ...args) {
  return new Promise(ok => { const id = ++nativeSeq; nativePending.set(id, ok); FaixasNative[fn](id, ...args); });
}

/* ---------- Datas ---------- */
const WD = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const THIS_YEAR = new Date().getFullYear();
const TODAY = dayKey(Date.now());
const YESTERDAY = dayKey(Date.now() - 86400000);

function dayKey(t) { const d = new Date(t); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); }
const kY = k => Math.floor(k / 10000), kM = k => Math.floor(k / 100) % 100, kD = k => k % 100;
const monthKey = k => Math.floor(k / 100);
function kDate(k) { return new Date(kY(k), kM(k) - 1, kD(k)); }
function monthLabel(k) { const m = MO[kM(k) - 1]; return m[0].toUpperCase() + m.slice(1) + (kY(k) === THIS_YEAR ? '' : ' de ' + kY(k)); }
function shortDay(k, withYear) { return kD(k) + ' ' + MOS[kM(k) - 1] + (withYear || kY(k) !== THIS_YEAR ? ' ' + kY(k) : ''); }
function rangeLabel(from, to) {
  if (from === to) return shortDay(from);
  if (monthKey(from) === monthKey(to)) return kD(from) + '–' + shortDay(to);
  return shortDay(from) + ' – ' + shortDay(to);
}
function longDate(t) {
  const k = dayKey(t), d = new Date(t);
  const day = k === TODAY ? 'Hoje' : k === YESTERDAY ? 'Ontem' : WD[d.getDay()][0].toUpperCase() + WD[d.getDay()].slice(1) + ', ' + shortDay(k, true);
  return day + ' · ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/* ---------- Tipos de foto e IA ---------- */
function kindOf(path, name) {
  const p = path.toLowerCase(), n = name.toLowerCase();
  if (/screenshot|captura|screen_?shot/.test(p) || /^(screenshot|captura)/.test(n)) return 'print';
  if (/whatsapp|telegram|download|messenger|instagram|bluetooth|signal/.test(p)) return 'recv';
  if (p.startsWith('dcim/')) return 'cam';
  return 'other';
}
// Muitos celulares colocam o app no nome do print: Screenshot_20241211_101010_WhatsApp.jpg
const CHAT_APPS = /whatsapp|telegram|messages|mensagens|messenger|signal|discord|messaging|\bsms\b|\bmms\b|orca/;
const SHOP_APPS = /shopee|mercado|ifood|amazon|magalu|magazine|carrefour|assai|atacad|tiendeo|encarte|aliexpress|shein|temu|americanas|casasbahia|rappi|oferta|promo|tabloide/;
function hintOf(name) {
  const m = name.toLowerCase().replace(/\.[a-z0-9]+$/, '').match(/[_-]([a-z][a-z0-9. ]*)$/);
  if (!m) return null;
  if (CHAT_APPS.test(m[1])) return 'c';
  if (SHOP_APPS.test(m[1])) return 'p';
  return null;
}
function classifyText(t) {
  const prices = (t.match(/r\$ ?\d/g) || []).length;
  const promo = /oferta|promo|desconto|leve \d|pague \d|apenas|clube|cupom|frete gr|% ?off|\bkg\b|cada|economize|imperd|black friday|liquida/.test(t);
  const times = (t.match(/\b\d{1,2}:\d{2}\b/g) || []).length;
  const chat = /digitando|online|visto por|mensage|responder|encaminhad|whatsapp|telegram|ontem|grupo|áudio|chamada|apagou esta|reagiu/.test(t);
  if (prices >= 3 || (prices >= 1 && promo)) return 'p';
  if (times >= 3 || (times >= 1 && chat)) return 'c';
  return 'x';
}

/* ---------- Estado ---------- */
let ITEMS = [];                 // {id, t, d (dia), k (tipo), n (nome)}
const BYID = new Map();
let AI = store.get('ai', {});   // id → f (rosto) | n | c (conversa) | p (promoção) | x | e (erro)
let ALBUMS = store.get('albums', []); // {id, name, c, ids: []}
let HIDDEN = new Set(store.get('hidden', []));
let FOCUS = store.get('focus', 'pessoas');
let LANES = [], ALLDAYS = [];
let ACCESS = 'none';
let lastLoad = 0;

const hasFace = it => AI[it.id] === 'f';
const BASE = [
  { id: 'pessoas', name: 'Pessoas', c: '#F2A65A', has: it => it.k !== 'print' && hasFace(it) },
  { id: 'camera', name: 'Câmera', c: '#E9C46A', has: it => it.k === 'cam' && !hasFace(it) },
  { id: 'conversas', name: 'Conversas', c: '#6AA5F7', has: it => it.k === 'print' && AI[it.id] === 'c' },
  { id: 'promocoes', name: 'Promoções', c: '#3CC6B0', has: it => it.k === 'print' && AI[it.id] === 'p' },
  { id: 'prints', name: 'Outros prints', c: '#9AA3B5', has: it => it.k === 'print' && AI[it.id] !== 'c' && AI[it.id] !== 'p' },
  { id: 'recebidas', name: 'Recebidas', c: '#F27BA0', has: it => it.k === 'recv' && !hasFace(it) },
  { id: 'outras', name: 'Outras', c: '#8E93A0', has: it => it.k === 'other' && !hasFace(it) }
];
const ALBUM_COLORS = ['#B48CF2', '#7BD389', '#FF8A65', '#4DD0E1', '#F06292', '#FFD54F'];

function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

function setItems(list) {
  ITEMS = list.sort((a, b) => b.t - a.t);
  BYID.clear(); ITEMS.forEach(it => BYID.set(String(it.id), it));
}

function buildLanes() {
  const defs = BASE.filter(b => !HIDDEN.has(b.id)).map(b => ({ ...b }));
  ALBUMS.forEach(a => {
    const set = new Set(a.ids.map(String));
    defs.push({ id: 'a:' + a.id, name: a.name, c: a.c, album: a, has: it => set.has(String(it.id)) });
  });
  defs.forEach(l => { l.days = new Map(); l.count = 0; });
  const daySet = new Set();
  for (const it of ITEMS) {
    for (const l of defs) {
      if (!l.has(it)) continue;
      let arr = l.days.get(it.d);
      if (!arr) { arr = []; l.days.set(it.d, arr); }
      arr.push(it); l.count++; daySet.add(it.d);
    }
  }
  LANES = defs.filter(l => l.count > 0);
  LANES.forEach(l => { const ks = [...l.days.keys()]; l.max = Math.max(...ks); l.min = Math.min(...ks); });
  ALLDAYS = [...daySet].sort((a, b) => b - a);
  if (LANES.length && !LANES.some(l => l.id === FOCUS)) FOCUS = LANES[0].id;
}

/* ---------- Linhas da faixa em foco ---------- */
function buildView() {
  const fi = LANES.findIndex(l => l.id === FOCUS);
  const F = LANES[fi];
  const rails = [];
  for (let s = 1; s < LANES.length && rails.length < 3; s++) rails.push(LANES[(fi + s) % LANES.length]);
  // faixas próprias (com começo e fim) sempre aparecem como trilho, até 5 trilhos no total
  for (const l of LANES) if (l.album && l !== F && !rails.includes(l) && rails.length < 5) rails.push(l);
  let days = ALLDAYS;
  if (F.album) days = days.filter(k => k >= F.min && k <= F.max);
  const rows = [];
  let run = null, lastMonth = null;
  const month = k => { if (monthKey(k) !== lastMonth) { lastMonth = monthKey(k); rows.push({ type: 'month', from: k, to: k, keys: [] }); } };
  const flush = () => { if (run) { rows.push(run); run = null; } };
  for (const k of days) {
    const its = F.days.get(k);
    if (its) { flush(); month(k); rows.push({ type: 'day', from: k, to: k, keys: [k], items: its }); continue; }
    if (run && monthKey(k) !== monthKey(run.to)) flush();
    if (!run) { month(k); run = { type: 'empty', from: k, to: k, keys: [k] }; }
    else { run.from = k; run.keys.push(k); }
  }
  flush();
  // lista corrida para o visualizador (ordem da tela)
  const flat = [];
  rows.forEach(r => { if (r.items) flat.push(...r.items); });
  return { F, rails, rows, flat };
}

function railHtml(L, r) {
  let n = 0;
  for (const k of r.keys) { const a = L.days.get(k); if (a) n += a.length; }
  let cls = 'rail';
  if (L.album) {
    cls += ' album';
    if (r.type === 'month') {
      if (!(L.min <= r.to && L.max > r.to)) cls += ' off';
    } else if (r.to < L.min || r.from > L.max) cls += ' off';
    else {
      if (r.from <= L.max && L.max <= r.to) cls += ' end';
      if (r.from <= L.min && L.min <= r.to) cls += ' start';
    }
  }
  return `<div class="${cls}" style="--lc:${L.c}"><i></i>${n ? `<b>${n > 99 ? '99+' : n}</b>` : ''}</div>`;
}

const thumbUrl = it => NATIVE ? '/thumb/' + it.id : it.demo;
const imgUrl = it => NATIVE ? '/img/' + it.id : it.demo;

function rowHtml(r, V) {
  const rails = V.rails.map(L => railHtml(L, r)).join('');
  if (r.type === 'month') return `<div class="row month" data-k="${r.to}"><div class="mlabel">${monthLabel(r.to)}</div>${rails}</div>`;
  if (r.type === 'empty') {
    return `<div class="row empty" data-k="${r.to}"><div class="date"></div><div class="none">Nada em ${esc(V.F.name.toLowerCase())} · ${rangeLabel(r.from, r.to)}</div>${rails}</div>`;
  }
  const d = kDate(r.to);
  const top = r.to === TODAY ? 'hoje' : WD[d.getDay()];
  const th = r.items.map(it => `<button class="th${SEL && SEL.has(String(it.id)) ? ' sel' : ''}" data-id="${it.id}"><img loading="lazy" decoding="async" src="${thumbUrl(it)}" alt=""></button>`).join('');
  return `<div class="row" data-k="${r.to}"><div class="date"><b>${kD(r.to)}</b><span>${top}</span></div><div class="grid">${th}</div>${rails}</div>`;
}

let VIEW = null, rendered = 0;
const CHUNK = 24;

function renderTimeline(anchorKey) {
  const tl = $('#timeline'), sc = $('#scroller');
  $('#empty-all').hidden = LANES.length > 0;
  if (!LANES.length) { tl.innerHTML = ''; $('#chips').innerHTML = ''; $('#album-card').hidden = true; VIEW = null; return; }
  VIEW = buildView();
  tl.style.setProperty('--cols', '40px minmax(0, 1fr)' + ' 16px'.repeat(VIEW.rails.length));
  tl.innerHTML = ''; rendered = 0;
  let target = 0;
  if (anchorKey != null) {
    target = VIEW.rows.findIndex(r => r.type !== 'month' && r.from <= anchorKey);
    if (target < 0) target = Math.max(0, VIEW.rows.length - 1);
    if (target > 0 && VIEW.rows[target - 1].type === 'month') target--;
  }
  appendRows(target + CHUNK);
  sc.scrollTop = target > 0 && tl.children[target] ? tl.children[target].offsetTop - 4 : 0;
  renderChips(); renderAlbumCard(); updateMonth();
}

function appendRows(n) {
  if (!VIEW || rendered >= VIEW.rows.length) return;
  const part = VIEW.rows.slice(rendered, rendered + n);
  $('#timeline').insertAdjacentHTML('beforeend', part.map(r => rowHtml(r, VIEW)).join(''));
  rendered += part.length;
}

function topKey() {
  const sc = $('#scroller'), tl = $('#timeline');
  for (const el of tl.children) if (el.offsetTop + el.offsetHeight > sc.scrollTop + 4) return +el.dataset.k;
  return null;
}

function updateMonth() {
  const k = topKey();
  $('#month').textContent = k ? monthLabel(k) + (kY(k) === THIS_YEAR ? ' de ' + kY(k) : '') : '';
}

function renderChips() {
  $('#chips').innerHTML = LANES.map(l =>
    `<button class="chip${l.album ? ' album' : ''}${l.id === FOCUS ? ' on' : ''}" data-lane="${esc(l.id)}" style="--c:${l.c}"><i></i>${esc(l.name)}</button>`
  ).join('');
  const on = $('#chips .chip.on');
  if (on) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

function renderAlbumCard() {
  const F = VIEW && VIEW.F, card = $('#album-card');
  if (!F || !F.album) { card.hidden = true; return; }
  card.hidden = false;
  card.style.setProperty('--c', F.c);
  card.style.setProperty('--tint', hexA(F.c, 0.13));
  const days = F.days.size;
  card.innerHTML = `<span class="k">FAIXA SUA</span><span class="n">${esc(F.name)}</span>
    <span class="s">${rangeLabel(F.min, F.max)} · ${days} ${days === 1 ? 'dia' : 'dias'} com registros · ${F.count} ${F.count === 1 ? 'item' : 'itens'}</span>
    <div class="btns"><button data-act="rename">Renomear</button><button data-act="delete">Excluir faixa</button></div>`;
}

function setFocus(id, dir = 0) {
  if (id === FOCUS || !LANES.some(l => l.id === id)) return;
  const anchor = topKey();
  FOCUS = id; store.set('focus', id);
  const tl = $('#timeline');
  if (!dir) { renderTimeline(anchor); return; }
  tl.classList.add(dir > 0 ? 'out-left' : 'out-right');
  setTimeout(() => {
    tl.classList.remove('out-left', 'out-right');
    tl.classList.add(dir > 0 ? 'in-right' : 'in-left');
    renderTimeline(anchor);
    requestAnimationFrame(() => requestAnimationFrame(() => tl.classList.remove('in-right', 'in-left')));
  }, 140);
}
function stepFocus(dir) {
  const i = LANES.findIndex(l => l.id === FOCUS);
  setFocus(LANES[(i + dir + LANES.length) % LANES.length].id, dir);
}

function refresh() {
  buildLanes();
  if (SEL) return; // não mexe na tela no meio de uma seleção
  renderTimeline(topKey());
}

/* ---------- Gestos na linha do tempo ---------- */
let SEL = null, pressTimer = 0, pressFired = false, swipe = null;

function initTimelineGestures() {
  const sc = $('#scroller'), tl = $('#timeline');

  new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) appendRows(CHUNK); }, { root: sc, rootMargin: '900px' })
    .observe($('#sentinel'));

  let raf = 0;
  sc.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; updateMonth(); }); }, { passive: true });

  sc.addEventListener('touchstart', e => {
    if (e.touches.length > 1) { swipe = null; return; }
    const t = e.touches[0];
    swipe = { x: t.clientX, y: t.clientY, h: null, dx: 0 };
    const th = e.target.closest('.th');
    pressFired = false;
    clearTimeout(pressTimer);
    if (th) pressTimer = setTimeout(() => {
      pressFired = true; swipe = null;
      if (navigator.vibrate) navigator.vibrate(18);
      if (!SEL) startSelection();
      toggleSel(th.dataset.id);
    }, 450);
  }, { passive: true });

  sc.addEventListener('touchmove', e => {
    if (!swipe) return;
    const t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(pressTimer);
    if (swipe.h === null && (Math.abs(dx) > 14 || Math.abs(dy) > 14)) swipe.h = !SEL && Math.abs(dx) > Math.abs(dy) * 1.3;
    if (swipe.h) {
      e.preventDefault();
      swipe.dx = dx;
      tl.style.transition = 'none';
      tl.style.transform = `translateX(${dx * 0.35}px)`;
    }
  }, { passive: false });

  const end = () => {
    clearTimeout(pressTimer);
    if (!swipe) return;
    const s = swipe; swipe = null;
    if (!s.h) return;
    tl.style.transition = ''; tl.style.transform = '';
    if (Math.abs(s.dx) > 70 && LANES.length > 1) stepFocus(s.dx < 0 ? 1 : -1);
  };
  sc.addEventListener('touchend', end);
  sc.addEventListener('touchcancel', end);

  tl.addEventListener('click', e => {
    const th = e.target.closest('.th');
    if (!th) return;
    if (pressFired) { pressFired = false; return; }
    if (SEL) toggleSel(th.dataset.id);
    else openViewer(th.dataset.id);
  });
  tl.addEventListener('contextmenu', e => e.preventDefault());

  $('#chips').addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    const from = LANES.findIndex(l => l.id === FOCUS), to = LANES.findIndex(l => l.id === c.dataset.lane);
    setFocus(c.dataset.lane, to > from ? 1 : -1);
  });

  $('#album-card').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const F = VIEW && VIEW.F; if (!F || !F.album) return;
    if (b.dataset.act === 'rename') renameAlbum(F.album);
    if (b.dataset.act === 'delete') deleteAlbum(F.album);
  });
}

/* ---------- Seleção e faixas próprias ---------- */
function startSelection() {
  SEL = new Set();
  document.body.classList.add('selecting');
  $('#selbar').hidden = false;
  $('#sel-remove').hidden = !(VIEW && VIEW.F.album);
}
function endSelection() {
  SEL = null;
  document.body.classList.remove('selecting');
  $('#selbar').hidden = true;
  document.querySelectorAll('.th.sel').forEach(el => el.classList.remove('sel'));
}
function toggleSel(id) {
  id = String(id);
  if (SEL.has(id)) SEL.delete(id); else SEL.add(id);
  document.querySelectorAll(`.th[data-id="${CSS.escape(id)}"]`).forEach(el => el.classList.toggle('sel', SEL.has(id)));
  $('#sel-count').textContent = SEL.size === 1 ? '1 selecionada' : SEL.size + ' selecionadas';
  if (!SEL.size) endSelection();
}

function saveAlbums() { store.set('albums', ALBUMS); }

function addToAlbum(ids, done) {
  const list = ALBUMS.map(a => `<button class="opt" data-a="${esc(a.id)}" style="--c:${a.c}"><i></i><span>${esc(a.name)}</span><small>${a.ids.length}</small></button>`).join('');
  openSheet(`<h3>Adicionar à faixa</h3>
    <p>${ids.length === 1 ? '1 foto' : ids.length + ' fotos'}. Uma foto pode estar em várias faixas ao mesmo tempo.</p>
    ${list}
    <h4>Nova faixa</h4>
    <input type="text" id="new-album" placeholder="Ex.: Reforma da cozinha" maxlength="40">
    <button class="pill big" id="create-album">Criar faixa com ${ids.length === 1 ? 'esta foto' : 'estas fotos'}</button>`, body => {
    const put = a => {
      const set = new Set(a.ids.map(String)); ids.forEach(i => set.add(String(i)));
      a.ids = [...set]; saveAlbums(); closeSheet();
      buildLanes(); if (done) done();
      toast(`Adicionado a ${a.name}`);
      if (!SEL) renderTimeline(topKey());
    };
    body.querySelectorAll('[data-a]').forEach(b => b.onclick = () => put(ALBUMS.find(a => a.id === b.dataset.a)));
    body.querySelector('#create-album').onclick = () => {
      const name = body.querySelector('#new-album').value.trim();
      if (!name) { body.querySelector('#new-album').focus(); return; }
      const a = { id: Date.now().toString(36), name, c: ALBUM_COLORS[ALBUMS.length % ALBUM_COLORS.length], ids: [] };
      ALBUMS.push(a); put(a);
    };
  });
}

function removeFromAlbum(album, ids) {
  const set = new Set(ids.map(String));
  album.ids = album.ids.filter(i => !set.has(String(i)));
  if (!album.ids.length) ALBUMS = ALBUMS.filter(a => a !== album);
  saveAlbums(); buildLanes();
  toast(`Tirado de ${album.name}`);
}

function renameAlbum(album) {
  openSheet(`<h3>Renomear faixa</h3><input type="text" id="ren" maxlength="40" value="${esc(album.name)}"><button class="pill big" id="ren-ok">Salvar</button>`, body => {
    body.querySelector('#ren-ok').onclick = () => {
      const v = body.querySelector('#ren').value.trim(); if (!v) return;
      album.name = v; saveAlbums(); closeSheet(); buildLanes(); renderTimeline(topKey());
    };
  });
}

function deleteAlbum(album) {
  openSheet(`<h3>Excluir "${esc(album.name)}"?</h3><p>Só a faixa some. As fotos continuam no celular e nas outras faixas.</p>
    <div class="row2"><button class="pill ghost big" id="del-no">Cancelar</button><button class="pill danger big" id="del-yes">Excluir</button></div>`, body => {
    body.querySelector('#del-no').onclick = closeSheet;
    body.querySelector('#del-yes').onclick = () => {
      ALBUMS = ALBUMS.filter(a => a !== album); saveAlbums(); closeSheet();
      buildLanes(); renderTimeline(null);
    };
  });
}

/* ---------- Painel de baixo ---------- */
function openSheet(html, bind) {
  const s = $('#sheet'), body = $('#sheet-body');
  body.innerHTML = html; s.hidden = false;
  if (bind) bind(body);
}
function closeSheet() { $('#sheet').hidden = true; $('#sheet-body').innerHTML = ''; }

/* ---------- Visualizador ---------- */
let V = { list: [], i: 0, s: 1, x: 0, y: 0 };

function openViewer(id) {
  if (!VIEW) return;
  V.list = VIEW.flat;
  V.i = Math.max(0, V.list.findIndex(it => String(it.id) === String(id)));
  $('#viewer').hidden = false; $('#viewer').classList.remove('bare');
  showPhoto();
}
function closeViewer() { $('#viewer').hidden = true; $('#vimg').src = ''; }

function showPhoto() {
  const it = V.list[V.i]; if (!it) return;
  V.s = 1; V.x = 0; V.y = 0; applyZoom(false);
  const img = $('#vimg');
  img.src = thumbUrl(it);
  const big = new Image();
  big.onload = () => { if (V.list[V.i] === it) img.src = big.src; };
  big.src = imgUrl(it);
  $('#v-date').textContent = longDate(it.t);
  const F = VIEW.F;
  $('#v-lane').textContent = F.name + ' · ' + (V.i + 1) + ' de ' + V.list.length;
  $('#v-remove').hidden = !F.album;
}
function applyZoom(anim) {
  const img = $('#vimg');
  img.style.transition = anim ? 'transform .2s ease' : 'none';
  img.style.transform = `translate(${V.x}px, ${V.y}px) scale(${V.s})`;
}
function stepPhoto(d) {
  const n = V.i + d;
  if (n < 0 || n >= V.list.length) { V.x = 0; applyZoom(true); return; }
  V.i = n; showPhoto();
}

function initViewer() {
  const st = $('#vstage');
  let g = null, lastTap = 0;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

  st.addEventListener('touchstart', e => {
    const t = e.touches;
    if (t.length === 2) { g = { pinch: true, d0: dist(t), s0: V.s }; return; }
    g = { x0: t[0].clientX, y0: t[0].clientY, bx: V.x, by: V.y, moved: false, mode: null };
  }, { passive: true });

  st.addEventListener('touchmove', e => {
    if (!g) return;
    const t = e.touches;
    if (g.pinch && t.length === 2) {
      V.s = Math.min(5, Math.max(1, g.s0 * dist(t) / g.d0));
      if (V.s === 1) { V.x = 0; V.y = 0; }
      applyZoom(false); return;
    }
    if (t.length !== 1 || g.pinch) return;
    const dx = t[0].clientX - g.x0, dy = t[0].clientY - g.y0;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) g.moved = true;
    if (V.s > 1) { V.x = g.bx + dx; V.y = g.by + dy; applyZoom(false); return; }
    if (!g.mode && g.moved) g.mode = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
    if (g.mode === 'h') { V.x = dx; applyZoom(false); }
    if (g.mode === 'v' && dy > 0) { V.y = dy; applyZoom(false); $('#viewer').style.background = `rgba(0,0,0,${Math.max(0.3, 1 - dy / 400)})`; }
  }, { passive: true });

  st.addEventListener('touchend', e => {
    if (!g) return;
    const gg = g;
    if (e.touches.length) { if (gg.pinch) g = null; return; }
    g = null;
    $('#viewer').style.background = '';
    if (gg.pinch) { if (V.s < 1.05) { V.s = 1; V.x = 0; V.y = 0; applyZoom(true); } return; }
    if (!gg.moved) {
      const now = Date.now();
      if (now - lastTap < 280) { // dois toques: zoom
        lastTap = 0;
        if (V.s > 1) { V.s = 1; V.x = 0; V.y = 0; } else V.s = 2.5;
        applyZoom(true);
      } else {
        lastTap = now;
        setTimeout(() => { if (lastTap === now) $('#viewer').classList.toggle('bare'); }, 290);
      }
      return;
    }
    if (V.s > 1) return;
    if (gg.mode === 'h') {
      if (V.x < -80) stepPhoto(1); else if (V.x > 80) stepPhoto(-1); else { V.x = 0; applyZoom(true); }
    } else if (gg.mode === 'v') {
      if (V.y > 120) closeViewer(); else { V.y = 0; applyZoom(true); }
    }
  });

  $('#v-back').onclick = closeViewer;
  $('#v-share').onclick = () => { const it = V.list[V.i]; if (it && NATIVE) FaixasNative.share(String(it.id)); };
  $('#v-open').onclick = () => { const it = V.list[V.i]; if (it && NATIVE) FaixasNative.openWith(String(it.id)); };
  $('#v-add').onclick = () => { const it = V.list[V.i]; if (it) addToAlbum([String(it.id)]); };
  $('#v-remove').onclick = () => {
    const it = V.list[V.i], F = VIEW && VIEW.F; if (!it || !F || !F.album) return;
    removeFromAlbum(F.album, [String(it.id)]);
    V.list = V.list.filter(x => x !== it);
    renderTimeline(topKey());
    if (!V.list.length) closeViewer(); else { V.i = Math.min(V.i, V.list.length - 1); showPhoto(); }
  };
}

/* ---------- Botão Voltar do Android ---------- */
window.__nativeBack = () => {
  if (!$('#sheet').hidden) { closeSheet(); return true; }
  if (!$('#viewer').hidden) { closeViewer(); return true; }
  if (SEL) { endSelection(); return true; }
  return false;
};

/* ---------- IA no celular ---------- */
let aiRunning = false, aiSaveTimer = 0;
function saveAI(now) {
  clearTimeout(aiSaveTimer);
  if (now) store.set('ai', AI); else aiSaveTimer = setTimeout(() => store.set('ai', AI), 1500);
}
function aiDone() { let n = 0; for (const it of ITEMS) if (AI[it.id] !== undefined) n++; return n; }
function updatePill() {
  const pill = $('#ai-pill');
  if (!aiRunning) { pill.hidden = true; return; }
  pill.hidden = false;
  pill.textContent = `Organizando ${aiDone().toLocaleString('pt-BR')}/${ITEMS.length.toLocaleString('pt-BR')}`;
}

async function runAI() {
  if (aiRunning || !NATIVE) return;
  aiRunning = true; updatePill();
  let since = 0;
  try {
    while (true) {
      const todo = [];
      for (const it of ITEMS) {
        if (AI[it.id] !== undefined) continue;
        if (it.k === 'print') { const h = hintOf(it.n); if (h) { AI[it.id] = h; since++; continue; } }
        todo.push(it);
        if (todo.length >= 12) break;
      }
      if (!todo.length) break;
      const r = await nativeCall('analyze', JSON.stringify(todo.map(it => [it.id, it.k === 'print' ? 1 : 0])));
      for (const it of todo) {
        const v = r.data && r.data[it.id];
        if (r.err || !v || v.e) AI[it.id] = 'e';
        else if (it.k === 'print') AI[it.id] = classifyText(v.t || '');
        else AI[it.id] = v.f > 0 && v.r >= 0.012 ? 'f' : 'n';
      }
      since += todo.length;
      saveAI(); updatePill();
      if (since >= 150 && !SEL && $('#viewer').hidden && $('#sheet').hidden) { since = 0; refresh(); }
      await sleep(20);
    }
  } finally {
    aiRunning = false; saveAI(true); updatePill();
    if (since) refresh();
  }
}

/* ---------- Carregar fotos ---------- */
async function loadPhotos(ask) {
  if (!NATIVE) { loadDemo(); return; }
  const r = await nativeCall('listPhotos', !!ask);
  if (r.err) { toast('Não consegui ler as fotos: ' + r.err); return; }
  ACCESS = r.data.access;
  lastLoad = Date.now();
  if (ACCESS === 'none') { showGate(!!ask); return; }
  const list = r.data.items.map(a => {
    const [id, t, p, n] = a;
    return { id, t, d: dayKey(t), k: kindOf(p, n), n };
  });
  const changed = list.length !== ITEMS.length || (list[0] && ITEMS[0] && list[0].id !== ITEMS[0].id) || !ITEMS.length;
  setItems(list);
  $('#gate').hidden = true; $('#app').hidden = false;
  if (changed) refresh();
  runAI();
}

function showGate(asked) {
  $('#app').hidden = true; $('#gate').hidden = false;
  $('#gate-settings').hidden = !asked;
  $('#gate-hint').hidden = !asked;
}

function onResume(d) {
  if (!NATIVE || !lastLoad) return;
  if (d.access !== ACCESS || Date.now() - lastLoad > 20000) loadPhotos(false);
}

/* Fora do Android (navegador do PC): fotos de mentira só para ver a interface */
function loadDemo() {
  const cols = ['#3B4A5C', '#5A4636', '#4A3B52', '#2F4A44', '#5C4A3B', '#3D3F5A', '#4E4A44', '#5B3B44'];
  const list = []; let id = 1; const now = Date.now();
  for (let day = 0; day < 70; day++) {
    if (Math.random() < 0.35) continue;
    const n = 1 + Math.floor(Math.random() * 5);
    for (let j = 0; j < n; j++) {
      const r = Math.random();
      const k = r < 0.45 ? 'cam' : r < 0.8 ? 'print' : 'recv';
      const c = cols[id % cols.length];
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="${c}"/><circle cx="5" cy="4" r="1.6" fill="rgba(255,255,255,.3)"/></svg>`;
      const it = { id: id++, t: now - day * 86400000 - j * 3600000, k, n: 'demo', demo: 'data:image/svg+xml,' + encodeURIComponent(svg) };
      it.d = dayKey(it.t);
      AI[it.id] = k === 'print' ? ['c', 'p', 'x'][Math.floor(Math.random() * 3)] : Math.random() < 0.4 ? 'f' : 'n';
      list.push(it);
    }
  }
  if (!ALBUMS.length) {
    const reforma = list.filter(it => it.k === 'cam' && now - it.t > 20 * 86400000 && now - it.t < 34 * 86400000).map(it => String(it.id));
    if (reforma.length) ALBUMS = [{ id: 'demo', name: 'Reforma da cozinha', c: ALBUM_COLORS[0], ids: reforma }];
  }
  setItems(list);
  $('#gate').hidden = true; $('#app').hidden = false;
  refresh();
}

/* ---------- Ajustes ---------- */
function openSettings() {
  const total = ITEMS.length, done = aiDone();
  const counts = {};
  BASE.forEach(b => { counts[b.id] = ITEMS.filter(b.has).length; });
  const lanes = BASE.map(b => `<label class="opt" style="--c:${b.c}"><i></i><span>${b.name} <small>${counts[b.id]}</small></span><input type="checkbox" data-lane="${b.id}"${HIDDEN.has(b.id) ? '' : ' checked'}></label>`).join('');
  const ver = APP_VERSION ? APP_VERSION.name : 'navegador';
  openSheet(`<h3>Ajustes</h3>
    <h4>Faixas automáticas</h4>${lanes}
    <h4>Organização no celular</h4>
    <p>${done.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} fotos analisadas. A análise de rostos e textos roda no próprio celular, sem internet.</p>
    <button class="pill ghost big" id="ai-reset">Analisar tudo de novo</button>
    ${ACCESS === 'partial' ? `<h4>Acesso às fotos</h4><p>Você liberou só algumas fotos.</p><button class="pill ghost big" id="open-perm">Liberar todas nas configurações</button>` : ''}
    <h4>Immich (NAS)</h4>
    <p>Em breve: juntar as fotos do seu servidor Immich às faixas.</p>
    <h4>Sobre</h4>
    <p>Faixas ${esc(ver)}</p>
    <button class="pill ghost big" id="btn-check-update">Verificar atualizações</button>`, body => {
    body.querySelectorAll('input[data-lane]').forEach(cb => cb.onchange = () => {
      if (cb.checked) HIDDEN.delete(cb.dataset.lane); else HIDDEN.add(cb.dataset.lane);
      store.set('hidden', [...HIDDEN]); refresh();
    });
    body.querySelector('#ai-reset').onclick = () => {
      AI = {}; saveAI(true); closeSheet(); refresh(); runAI();
    };
    const op = body.querySelector('#open-perm'); if (op) op.onclick = () => FaixasNative.openAppSettings();
    body.querySelector('#btn-check-update').onclick = () => checkUpdate(true);
  });
}

/* ---------- Atualização do app (APK) ---------- */
const UPDATE_REPO = 'DarwinLeVal/galeria';
const APP_VERSION = NATIVE ? (() => { try { return JSON.parse(FaixasNative.appVersion()); } catch { return { code: 0, name: '' }; } })() : null;
let UPDATE = null;

async function checkUpdate(manual) {
  if (!NATIVE) { if (manual) toast('Só funciona no app instalado'); return; }
  store.set('lastUpdateCheck', Date.now());
  const r = await nativeHttp('GET', `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`,
    { 'Accept': 'application/vnd.github+json', 'User-Agent': 'Faixas-Android' }, '');
  if (r.status === 404) { if (manual) toast('O canal de atualizações ainda não tem versões'); return; }
  if (r.status !== 200) { if (manual) toast('Não consegui verificar agora (' + (r.status || r.text) + ')'); return; }
  const rel = JSON.parse(r.text);
  const code = parseInt(String(rel.tag_name || '').split('.').pop(), 10) || 0;
  const apk = (rel.assets || []).find(a => a.name.toLowerCase().endsWith('.apk'));
  if (!apk || code <= APP_VERSION.code) {
    UPDATE = null; $('#update-banner').hidden = true;
    if (manual) toast('Você já está na versão mais recente');
    return;
  }
  UPDATE = { name: String(rel.tag_name).replace(/^v/, ''), notes: rel.body || '', url: apk.browser_download_url, size: apk.size };
  $('#update-banner').textContent = `Nova versão ${UPDATE.name} disponível · Atualizar`;
  $('#update-banner').hidden = false;
  if (manual) openUpdate();
}

function openUpdate() {
  const u = UPDATE; if (!u) return;
  const notes = u.notes.split('\n').map(l => l.trim()).filter(l => l && !/^(Co-Authored-By|Claude-Session):/i.test(l));
  openSheet(`<h3>Atualizar o Faixas</h3>
    <p>Você tem a ${esc(APP_VERSION.name)} · nova: ${esc(u.name)}${u.size ? ` (${(u.size / 1048576).toFixed(1)} MB)` : ''}</p>
    ${notes.length ? '<h4>Novidades</h4>' + notes.map(l => `<p>${esc(l)}</p>`).join('') : ''}
    <div class="bar" id="up-bar" hidden><div></div></div>
    <p id="up-status" class="small" hidden></p>
    <button class="pill big" id="up-go">Atualizar agora</button>`, body => {
    body.querySelector('#up-go').onclick = runUpdate;
  });
}

async function runUpdate() {
  const btn = $('#up-go'), status = $('#up-status');
  if (btn.textContent === 'Instalar') {
    const i = await nativeCall('installUpdate');
    if (i.data === 'permission') status.textContent = 'Ative "Permitir desta fonte" para o Faixas e volte: a instalação continua sozinha.';
    return;
  }
  btn.disabled = true; btn.textContent = 'Baixando…';
  $('#up-bar').hidden = false; status.hidden = false; status.textContent = 'Baixando a nova versão…';
  const d = await nativeCall('downloadUpdate', UPDATE.url);
  if (d.err) { status.textContent = 'Falha no download: ' + d.err; btn.disabled = false; btn.textContent = 'Tentar de novo'; return; }
  $('#up-bar div').style.width = '100%';
  const i = await nativeCall('installUpdate');
  btn.disabled = false; btn.textContent = 'Instalar';
  if (i.err) { status.textContent = 'Não consegui abrir o instalador: ' + i.err; return; }
  status.textContent = i.data === 'permission'
    ? 'Ative "Permitir desta fonte" para o Faixas e volte: a instalação continua sozinha.'
    : 'Confirme a instalação na tela do Android.';
}

function onUpdateEvent(d) {
  const status = $('#up-status'); if (!status) return;
  if (d.state === 'downloading') {
    const pct = d.total > 0 ? Math.round(d.done / d.total * 100) : 0;
    $('#up-bar div').style.width = pct + '%';
    status.textContent = `Baixando… ${pct}%`;
  } else if (d.state === 'installing') status.textContent = 'Confirme a instalação na tela do Android.';
  else if (d.state === 'denied') status.textContent = 'Sem a permissão "Instalar apps desconhecidos" não dá para atualizar. Toque em Instalar para tentar de novo.';
}

/* ---------- Início ---------- */
function init() {
  initTimelineGestures();
  initViewer();
  $('#btn-settings').onclick = openSettings;
  $('#update-banner').onclick = openUpdate;
  $('.sheet-back').onclick = closeSheet;
  $('#sel-cancel').onclick = endSelection;
  $('#sel-add').onclick = () => { if (SEL && SEL.size) addToAlbum([...SEL], endSelection); };
  $('#sel-remove').onclick = () => {
    const F = VIEW && VIEW.F; if (!SEL || !F || !F.album) return;
    const ids = [...SEL]; endSelection(); removeFromAlbum(F.album, ids); renderTimeline(topKey());
  };
  $('#gate-allow').onclick = () => loadPhotos(true);
  $('#gate-settings').onclick = () => { if (NATIVE) FaixasNative.openAppSettings(); };

  if (NATIVE && FaixasNative.access() === 'none') showGate(false);
  else loadPhotos(false);

  if (NATIVE && Date.now() - store.get('lastUpdateCheck', 0) > 6 * 3600000) setTimeout(() => checkUpdate(false), 4000);
}
init();

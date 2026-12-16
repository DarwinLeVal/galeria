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
const ALBUM_COLORS = ['#B48CF2', '#7BD389', '#FF8A65', '#4DD0E1', '#F06292', '#FFD54F', '#A1887F', '#90A4AE'];

function hexA(hex, a) { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; }

function setItems(list) {
  ITEMS = list.sort((a, b) => b.t - a.t);
  BYID.clear(); ITEMS.forEach(it => BYID.set(String(it.id), it));
}

/*
 * Faixas próprias (ALBUMS): {id, name, c, parent, mode, ids, from, to}
 * - parent: id da faixa de onde ela sai (ramificação), ou nada
 * - mode 'pick': fotos escolhidas (ids) · mode 'period': todas as fotos do período (from–to) da faixa-mãe
 */
const albumLaneId = a => 'a:' + a.id;
const albumById = id => ALBUMS.find(a => a.id === id);

function buildLanes() {
  const defs = BASE.filter(b => !HIDDEN.has(b.id)).map(b => ({ ...b }));
  const byId = new Map(defs.map(d => [d.id, d]));
  // mães antes das filhas, para a regra de período poder usar a faixa-mãe
  const pending = [...ALBUMS];
  let guard = 0;
  while (pending.length && guard++ < 500) {
    const a = pending.shift();
    if (a.parent && !byId.has(a.parent) && pending.some(p => albumLaneId(p) === a.parent)) { pending.push(a); continue; }
    const parent = a.parent ? byId.get(a.parent) : null;
    let has;
    if (a.mode === 'period') {
      const from = a.from, to = a.to || 99999999;
      has = it => it.d >= from && it.d <= to && (!parent || parent.has(it));
    } else {
      const set = new Set((a.ids || []).map(String));
      has = it => set.has(String(it.id));
    }
    const d = { id: albumLaneId(a), name: a.name, c: a.c, album: a, has, parentLane: parent || null };
    defs.push(d); byId.set(d.id, d);
  }
  defs.forEach(l => { l.days = new Map(); l.count = 0; l.children = []; });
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
  LANES.forEach(l => {
    const ks = [...l.days.keys()]; l.max = Math.max(...ks); l.min = Math.min(...ks);
    if (l.parentLane && !LANES.includes(l.parentLane)) l.parentLane = null;
  });
  LANES.forEach(l => { if (l.parentLane) l.parentLane.children.push(l); });
  ALLDAYS = [...daySet].sort((a, b) => b - a);
  if (LANES.length && !LANES.some(l => l.id === FOCUS)) FOCUS = LANES[0].id;
}

const laneById = id => LANES.find(l => l.id === id);
const topLanes = () => LANES.filter(l => !l.parentLane);
function rootOf(l) { while (l.parentLane) l = l.parentLane; return l; }
function pathName(l) { const p = []; for (let x = l; x; x = x.parentLane) p.unshift(x.name); return p.join(' › '); }

/* ---------- Linhas da faixa em foco ---------- */
function buildView() {
  const F = laneById(FOCUS) || LANES[0];
  // trilhos: primeiro a faixa-mãe (tronco), depois os ramos desta faixa, depois as outras faixas
  const rails = [];
  const add = (L, kind) => { if (L && L !== F && !rails.some(r => r.L === L) && rails.length < 5) rails.push({ L, kind }); };
  if (F.parentLane) add(F.parentLane, 'trunk');
  F.children.forEach(c => add(c, 'branch'));
  const tops = topLanes(), root = rootOf(F), ri = tops.indexOf(root);
  let others = 0;
  for (let s = 1; s < tops.length && others < 3 && rails.length < 5; s++) { const L = tops[(ri + s) % tops.length]; if (!rails.some(r => r.L === L)) { add(L, 'lane'); others++; } }
  for (const l of tops) if (l.album) add(l, 'lane');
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
  const flat = [];
  rows.forEach(r => { if (r.items) flat.push(...r.items); });
  return { F, rails, rows, flat };
}

function railHtml(rail, r) {
  const L = rail.L;
  let n = 0;
  for (const k of r.keys) { const a = L.days.get(k); if (a) n += a.length; }
  let cls = 'rail ' + rail.kind;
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
  return `<div class="${cls}" style="--lc:${L.c}" data-lane="${esc(L.id)}"><i></i>${n ? `<b>${n > 99 ? '99+' : n}</b>` : ''}</div>`;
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
  // fotos que também estão num ramo desta faixa ganham a marquinha da cor do ramo
  const branches = V.F.children;
  const th = r.items.map(it => {
    const b = branches.find(c => c.has(it));
    return `<button class="th${SEL && SEL.has(String(it.id)) ? ' sel' : ''}" data-id="${it.id}"><img loading="lazy" decoding="async" src="${thumbUrl(it)}" alt="">${b ? `<i class="tag" style="--lc:${b.c}"></i>` : ''}</button>`;
  }).join('');
  return `<div class="row" data-k="${r.to}"><div class="date"><b>${kD(r.to)}</b><span>${top}</span></div><div class="grid">${th}</div>${rails}</div>`;
}

let VIEW = null, rendered = 0;
const CHUNK = 24;

function renderTimeline(anchorKey) {
  const tl = $('#timeline'), sc = $('#scroller');
  $('#empty-all').hidden = LANES.length > 0;
  if (!LANES.length) { tl.innerHTML = ''; $('#chips').innerHTML = ''; $('#branches').hidden = true; $('#album-card').hidden = true; VIEW = null; return; }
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
  renderChips(); renderBranches(); renderAlbumCard(); updateMonth();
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
  const root = rootOf(laneById(FOCUS) || LANES[0]);
  $('#chips').innerHTML = topLanes().map(l =>
    `<button class="chip${l.album ? ' album' : ''}${l === root ? ' on' : ''}" data-lane="${esc(l.id)}" style="--c:${l.c}"><i></i>${esc(l.name)}${l.children.length ? `<small>⑂${l.children.length}</small>` : ''}</button>`
  ).join('');
  const on = $('#chips .chip.on');
  if (on) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

/* Segunda linha: o tronco, os irmãos e os ramos da faixa em foco */
function renderBranches() {
  const F = VIEW.F, box = $('#branches');
  if (!F.parentLane && !F.children.length) { box.hidden = true; box.innerHTML = ''; return; }
  const list = [];
  if (F.parentLane) {
    list.push({ L: F.parentLane, label: '↰ ' + F.parentLane.name });
    F.parentLane.children.forEach(c => list.push({ L: c, label: c.name }));
  } else list.push({ L: F, label: 'Tudo' });
  F.children.forEach(c => list.push({ L: c, label: '⑂ ' + c.name }));
  box.hidden = false;
  box.innerHTML = list.map(x => `<button class="bchip${x.L === F ? ' on' : ''}" data-lane="${esc(x.L.id)}" style="--c:${x.L.c}">${esc(x.label)}</button>`).join('');
  const on = box.querySelector('.on');
  if (on) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

function renderAlbumCard() {
  const F = VIEW && VIEW.F, card = $('#album-card');
  if (!F || !F.album) { card.hidden = true; return; }
  card.hidden = false;
  card.style.setProperty('--c', F.c);
  card.style.setProperty('--tint', hexA(F.c, 0.13));
  const days = F.days.size, a = F.album;
  const kind = F.parentLane ? 'RAMO DE ' + esc(F.parentLane.name.toUpperCase()) : 'FAIXA SUA';
  const rule = a.mode === 'period' ? ' · entra sozinha toda foto do período' : '';
  card.innerHTML = `<span class="k">${kind}</span><span class="n">${esc(F.name)}</span>
    <span class="s">${rangeLabel(F.min, F.max)} · ${days} ${days === 1 ? 'dia' : 'dias'} · ${F.count} ${F.count === 1 ? 'item' : 'itens'}${rule}</span>
    <div class="btns"><button data-act="branch">⑂ Novo ramo</button><button data-act="rename">Renomear</button><button data-act="delete">Excluir</button></div>`;
}

function setFocus(id, dir = 0) {
  if (id === FOCUS || !laneById(id)) return;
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
/* Deslizar troca entre as faixas principais (os ramos ficam na segunda linha) */
function stepFocus(dir) {
  const tops = topLanes(), i = tops.indexOf(rootOf(laneById(FOCUS)));
  setFocus(tops[(i + dir + tops.length) % tops.length].id, dir);
}

function refresh() {
  buildLanes();
  if (SEL) return; // não mexe na tela no meio de uma seleção
  renderTimeline(topKey());
}

/* ---------- Gestos na linha do tempo ---------- */
let SEL = null, PICK = null, pressTimer = 0, pressFired = false, swipe = null;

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
    if (th && !SEL) pressTimer = setTimeout(() => {
      pressFired = true; swipe = null;
      if (navigator.vibrate) navigator.vibrate(18);
      startSelection();
      toggleSel(th.dataset.id);
    }, 450);
  }, { passive: true });

  sc.addEventListener('touchmove', e => {
    if (!swipe) return;
    const t = e.touches[0], dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) clearTimeout(pressTimer);
    if (swipe.h === null && (Math.abs(dx) > 14 || Math.abs(dy) > 14)) swipe.h = (!SEL || !!PICK) && Math.abs(dx) > Math.abs(dy) * 1.3;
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
    if (Math.abs(s.dx) > 70 && topLanes().length > 1) stepFocus(s.dx < 0 ? 1 : -1);
  };
  sc.addEventListener('touchend', end);
  sc.addEventListener('touchcancel', end);

  tl.addEventListener('click', e => {
    const th = e.target.closest('.th');
    if (th) {
      if (pressFired) { pressFired = false; return; }
      if (SEL) toggleSel(th.dataset.id);
      else openViewer(th.dataset.id);
      return;
    }
    // tocar num trilho leva para aquela faixa
    const rail = e.target.closest('.rail');
    if (rail && (!SEL || PICK)) setFocus(rail.dataset.lane, 1);
  });
  tl.addEventListener('contextmenu', e => e.preventDefault());

  const chipClick = e => {
    const c = e.target.closest('[data-lane]'); if (!c || (SEL && !PICK)) return;
    const tops = topLanes(), cur = tops.indexOf(rootOf(laneById(FOCUS))), to = tops.indexOf(rootOf(laneById(c.dataset.lane)));
    setFocus(c.dataset.lane, to >= cur ? 1 : -1);
  };
  $('#chips').addEventListener('click', chipClick);
  $('#branches').addEventListener('click', chipClick);

  $('#album-card').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    const F = VIEW && VIEW.F; if (!F || !F.album) return;
    if (b.dataset.act === 'branch') openCreate(F.id);
    if (b.dataset.act === 'rename') renameAlbum(F.album);
    if (b.dataset.act === 'delete') deleteAlbum(F.album);
  });
}

/* ---------- Seleção ---------- */
function startSelection(pick) {
  SEL = new Set(); PICK = pick || null;
  document.body.classList.add('selecting');
  $('#selbar').hidden = false;
  $('#sel-add').textContent = PICK ? 'Pronto' : 'Adicionar à faixa';
  $('#sel-remove').hidden = !!PICK || !(VIEW && VIEW.F.album && VIEW.F.album.mode !== 'period');
  updateSelCount();
}
function endSelection() {
  SEL = null; PICK = null;
  document.body.classList.remove('selecting');
  $('#selbar').hidden = true;
  document.querySelectorAll('.th.sel').forEach(el => el.classList.remove('sel'));
}
function updateSelCount() {
  const n = SEL ? SEL.size : 0;
  $('#sel-count').textContent = PICK
    ? `Fotos para ${PICK.name}: ${n}`
    : (n === 1 ? '1 selecionada' : n + ' selecionadas');
}
function toggleSel(id) {
  id = String(id);
  if (SEL.has(id)) SEL.delete(id); else SEL.add(id);
  document.querySelectorAll(`.th[data-id="${CSS.escape(id)}"]`).forEach(el => el.classList.toggle('sel', SEL.has(id)));
  updateSelCount();
  if (!SEL.size && !PICK) endSelection();
}

/* ---------- Faixas próprias e ramificações ---------- */
function saveAlbums() { store.set('albums', ALBUMS); }

/* Colocar numa faixa também coloca nas faixas-mãe escolhidas à mão (o ramo faz parte da mãe) */
function putInAlbum(a, ids) {
  for (let x = a; x; x = x.parent && x.parent.startsWith('a:') ? albumById(x.parent.slice(2)) : null) {
    if (x.mode === 'period') continue;
    const set = new Set((x.ids || []).map(String)); ids.forEach(i => set.add(String(i)));
    x.ids = [...set];
  }
  saveAlbums();
}

function albumOptions() {
  // faixas escolhidas à mão, com os ramos logo abaixo da mãe
  const out = [];
  const walk = (parentId, depth) => ALBUMS.filter(a => (a.parent || null) === parentId).forEach(a => {
    if (a.mode !== 'period') out.push({ a, depth });
    walk(albumLaneId(a), depth + 1);
  });
  walk(null, 0);
  // ramos de faixas automáticas (ex.: saindo de Pessoas)
  ALBUMS.filter(a => a.parent && !a.parent.startsWith('a:') && a.mode !== 'period').forEach(a => {
    if (!out.some(o => o.a === a)) out.push({ a, depth: 1, base: a.parent });
  });
  return out;
}

function addToAlbum(ids, done) {
  const list = albumOptions().map(({ a, depth, base }) => {
    const pre = base ? esc((BASE.find(b => b.id === base) || {}).name || '') + ' › ' : '';
    return `<button class="opt" data-a="${esc(a.id)}" style="--c:${a.c};padding-left:${14 + depth * 18}px">${depth ? '<span class="br">⑂</span>' : '<i></i>'}<span>${pre}${esc(a.name)}</span><small>${(a.ids || []).length}</small></button>`;
  }).join('');
  openSheet(`<h3>Adicionar à faixa</h3>
    <p>${ids.length === 1 ? '1 foto' : ids.length + ' fotos'}. Uma foto pode estar em várias faixas, e colocar num ramo também coloca na faixa de onde ele sai.</p>
    ${list}
    <button class="pill ghost big" id="to-new">＋ Nova faixa com ${ids.length === 1 ? 'esta foto' : 'estas fotos'}</button>`, body => {
    body.querySelectorAll('[data-a]').forEach(b => b.onclick = () => {
      const a = albumById(b.dataset.a);
      putInAlbum(a, ids); closeSheet(); buildLanes(); if (done) done();
      toast(`Adicionado a ${a.name}`);
      if (!SEL) renderTimeline(topKey());
    });
    body.querySelector('#to-new').onclick = () => openCreate(null, ids, done);
  });
}

/*
 * Criar faixa: nome, de onde ela sai (ramificação), cor e como encher
 * (escolhendo fotos ou com todas as fotos de um período).
 */
function openCreate(parentId, presetIds, done) {
  const used = new Set(ALBUMS.map(a => a.c));
  let color = ALBUM_COLORS.find(c => !used.has(c)) || ALBUM_COLORS[ALBUMS.length % ALBUM_COLORS.length];
  let parent = parentId || '';
  let mode = 'pick';
  const parents = LANES.map(l => ({ id: l.id, name: pathName(l), c: l.c }));
  const today = kDate(TODAY), iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const monthAgo = new Date(today.getTime() - 30 * 86400000);
  openSheet(`<h3>${parentId ? 'Novo ramo' : 'Nova faixa'}</h3>
    <input type="text" id="cf-name" maxlength="40" placeholder="${parentId ? 'Ex.: Cozinha' : 'Ex.: Reforma da casa'}">
    <h4>Sai de</h4>
    <div class="swrap" id="cf-parent">
      <button class="bchip${parent ? '' : ' on'}" data-p="" style="--c:#ECEDEF">Nenhuma (faixa nova)</button>
      ${parents.map(p => `<button class="bchip${p.id === parent ? ' on' : ''}" data-p="${esc(p.id)}" style="--c:${p.c}">⑂ ${esc(p.name)}</button>`).join('')}
    </div>
    <h4>Cor</h4>
    <div class="swrap" id="cf-color">${ALBUM_COLORS.map(c => `<button class="sw${c === color ? ' on' : ''}" data-c="${c}" style="--c:${c}" aria-label="Cor ${c}"></button>`).join('')}</div>
    ${presetIds ? `<p>Começa com ${presetIds.length === 1 ? 'a foto escolhida' : 'as ' + presetIds.length + ' fotos escolhidas'}.</p>` : `
    <h4>Como encher</h4>
    <div class="swrap" id="cf-mode">
      <button class="bchip on" data-m="pick" style="--c:#ECEDEF">Escolher as fotos</button>
      <button class="bchip" data-m="period" style="--c:#ECEDEF">Todas de um período</button>
    </div>
    <div id="cf-period" hidden>
      <div class="row2"><label class="dl">De<input type="date" id="cf-from" value="${iso(monthAgo)}"></label><label class="dl">Até<input type="date" id="cf-to" value="${iso(today)}"></label></div>
      <p class="small" id="cf-hint">Toda foto desse período entra sozinha, inclusive as que chegarem depois.</p>
    </div>`}
    <button class="pill big" id="cf-ok">${presetIds ? 'Criar' : 'Criar e escolher as fotos'}</button>`, body => {
    const name = body.querySelector('#cf-name');
    const ok = body.querySelector('#cf-ok');
    const pick = (sel, attr, fn) => body.querySelector(sel).addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      body.querySelectorAll(sel + ' button').forEach(x => x.classList.toggle('on', x === b));
      fn(b.getAttribute(attr));
    });
    const hint = () => {
      const h = body.querySelector('#cf-hint'); if (!h) return;
      const p = parent ? laneById(parent) : null;
      h.textContent = p ? `Toda foto de ${p.name} nesse período entra sozinha, inclusive as que chegarem depois.` : 'Toda foto desse período entra sozinha, inclusive as que chegarem depois.';
    };
    pick('#cf-parent', 'data-p', v => { parent = v; hint(); });
    pick('#cf-color', 'data-c', v => { color = v; });
    if (!presetIds) pick('#cf-mode', 'data-m', v => {
      mode = v;
      body.querySelector('#cf-period').hidden = v !== 'period';
      ok.textContent = v === 'period' ? 'Criar' : 'Criar e escolher as fotos';
    });
    ok.onclick = () => {
      const n = name.value.trim();
      if (!n) { name.focus(); toast('Dê um nome para a faixa'); return; }
      const a = { id: Date.now().toString(36), name: n, c: color, parent: parent || null, mode };
      if (mode === 'period') {
        const f = body.querySelector('#cf-from').value, t = body.querySelector('#cf-to').value;
        if (!f || !t) { toast('Escolha as duas datas'); return; }
        const fk = +f.replace(/-/g, ''), tk = +t.replace(/-/g, '');
        a.from = Math.min(fk, tk); a.to = Math.max(fk, tk);
        ALBUMS.push(a); saveAlbums(); closeSheet(); buildLanes();
        if (!laneById(albumLaneId(a))) { toast(`${n} criada, mas ainda não tem fotos nesse período`); renderTimeline(topKey()); return; }
        FOCUS = albumLaneId(a); store.set('focus', FOCUS); renderTimeline(a.to);
        return;
      }
      a.ids = [];
      ALBUMS.push(a);
      if (presetIds) {
        putInAlbum(a, presetIds); closeSheet(); if (done) done(); buildLanes();
        FOCUS = albumLaneId(a); store.set('focus', FOCUS); renderTimeline(null);
        toast(`${n} criada`);
        return;
      }
      saveAlbums(); closeSheet();
      // escolher as fotos: mostra a faixa-mãe (ou a atual) e entra no modo de escolha
      if (parent && laneById(parent)) { FOCUS = parent; renderTimeline(topKey()); }
      startSelection(a);
      toast('Toque nas fotos e depois em Pronto');
    };
    setTimeout(() => name.focus(), 50);
  });
}

function finishPick() {
  const a = PICK, ids = [...SEL];
  endSelection();
  if (!ids.length) { ALBUMS = ALBUMS.filter(x => x !== a); saveAlbums(); buildLanes(); renderTimeline(topKey()); toast('Nenhuma foto escolhida: a faixa não foi criada'); return; }
  putInAlbum(a, ids); buildLanes();
  FOCUS = albumLaneId(a); store.set('focus', FOCUS);
  renderTimeline(null);
  toast(`${a.name} criada com ${ids.length} ${ids.length === 1 ? 'foto' : 'fotos'}`);
}

function cancelSelection() {
  if (PICK) { const a = PICK; ALBUMS = ALBUMS.filter(x => x !== a); saveAlbums(); }
  endSelection();
}

/* Tirar de uma faixa também tira dos ramos dela (um ramo não tem foto que a mãe não tenha) */
function removeFromAlbum(album, ids) {
  const set = new Set(ids.map(String));
  const strip = a => {
    if (a.mode !== 'period') a.ids = (a.ids || []).filter(i => !set.has(String(i)));
    ALBUMS.filter(c => c.parent === albumLaneId(a)).forEach(strip);
  };
  strip(album);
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

function descendants(album) {
  const out = [];
  const walk = a => ALBUMS.filter(c => c.parent === albumLaneId(a)).forEach(c => { out.push(c); walk(c); });
  walk(album);
  return out;
}

function deleteAlbum(album) {
  const kids = descendants(album);
  openSheet(`<h3>Excluir "${esc(album.name)}"?</h3>
    <p>Só a faixa some. As fotos continuam no celular e nas outras faixas.${kids.length ? ` ${kids.length === 1 ? 'O ramo' : 'Os ' + kids.length + ' ramos'} dela (${kids.map(k => esc(k.name)).join(', ')}) também ${kids.length === 1 ? 'some' : 'somem'}.` : ''}</p>
    <div class="row2"><button class="pill ghost big" id="del-no">Cancelar</button><button class="pill danger big" id="del-yes">Excluir</button></div>`, body => {
    body.querySelector('#del-no').onclick = closeSheet;
    body.querySelector('#del-yes').onclick = () => {
      const gone = new Set([album, ...kids]);
      const back = album.parent;
      ALBUMS = ALBUMS.filter(a => !gone.has(a)); saveAlbums(); closeSheet();
      buildLanes();
      if (back && laneById(back)) FOCUS = back;
      renderTimeline(null);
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
  $('#v-remove').hidden = !F.album || F.album.mode === 'period';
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
  if (SEL) { cancelSelection(); return true; }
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
    if (reforma.length) ALBUMS = [
      { id: 'demo', name: 'Reforma da casa', c: ALBUM_COLORS[0], ids: reforma },
      { id: 'demo2', name: 'Cozinha', c: ALBUM_COLORS[1], parent: 'a:demo', ids: reforma.slice(Math.floor(reforma.length / 3), Math.floor(reforma.length * 2 / 3)) }
    ];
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
  $('#sel-cancel').onclick = cancelSelection;
  $('#sel-add').onclick = () => {
    if (PICK) { finishPick(); return; }
    if (SEL && SEL.size) addToAlbum([...SEL], endSelection);
  };
  $('#btn-new').onclick = () => { if (!SEL) openCreate(null); };
  $('#sel-remove').onclick = () => {
    const F = VIEW && VIEW.F; if (!SEL || PICK || !F || !F.album) return;
    const ids = [...SEL]; endSelection(); removeFromAlbum(F.album, ids); renderTimeline(topKey());
  };
  $('#gate-allow').onclick = () => loadPhotos(true);
  $('#gate-settings').onclick = () => { if (NATIVE) FaixasNative.openAppSettings(); };

  if (NATIVE && FaixasNative.access() === 'none') showGate(false);
  else loadPhotos(false);

  if (NATIVE && Date.now() - store.get('lastUpdateCheck', 0) > 6 * 3600000) setTimeout(() => checkUpdate(false), 4000);
}
init();

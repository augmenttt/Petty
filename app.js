/* إدارة العهد — تصميم وتطوير هاني بشارة
   All data is stored locally on the device (IndexedDB). No server needed. */
'use strict';

/* ================= Constants ================= */
const CATS = [
  { id: 'transport',   name: 'مواصلات',          icon: '🚕', color: '#017E84' },
  { id: 'food',        name: 'وجبات ومشروبات',   icon: '🍽️', color: '#E9A13B' },
  { id: 'supplies',    name: 'أدوات ومستلزمات',  icon: '🧰', color: '#714B67' },
  { id: 'maintenance', name: 'صيانة',            icon: '🔧', color: '#5B8DEF' },
  { id: 'hospitality', name: 'ضيافة',            icon: '☕', color: '#C2185B' },
  { id: 'comm',        name: 'اتصالات وإنترنت',  icon: '📱', color: '#00A09D' },
  { id: 'print',       name: 'طباعة وأوراق',     icon: '🖨️', color: '#8E6C2E' },
  { id: 'fuel',        name: 'وقود',             icon: '⛽', color: '#D44C59' },
  { id: 'salaries',    name: 'مرتبات وأجور',     icon: '💵', color: '#2E7D4F' },
  { id: 'other',       name: 'أخرى',             icon: '📦', color: '#7B8394' },
];
const catOf = id => CATS.find(c => c.id === id) || CATS[CATS.length - 1];

/* ================= Safe storage ================= */
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} },
};

/* ================= IndexedDB ================= */
let db;
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('custody-app', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('custodies')) d.createObjectStore('custodies', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('expenses')) d.createObjectStore('expenses', { keyPath: 'id' });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
const store = (s, mode = 'readonly') => db.transaction(s, mode).objectStore(s);
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const dbAll = s => req(store(s).getAll());
const dbPut = (s, v) => req(store(s, 'readwrite').put(v));
const dbDel = (s, id) => req(store(s, 'readwrite').delete(id));
const dbClear = s => req(store(s, 'readwrite').clear());

/* ================= State ================= */
const S = {
  custodies: [],
  expenses: [],
  activeId: LS.get('activeId'),
  currency: LS.get('currency', 'ج.م'),
  filter: { q: '', cat: 'all' },
  analysisScope: null,
};

/* ================= Helpers ================= */
const $ = (s, el = document) => el.querySelector(s);
const view = () => $('#view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const fmt = n => nf.format(Math.round((+n || 0) * 100) / 100);
const money = n => `${fmt(n)} ${esc(S.currency)}`;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const today = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const fdate = (d, long) => { if (!d) return ''; const x = new Date(d + 'T00:00:00'); return x.toLocaleDateString('ar-EG', long ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: 'numeric', month: 'short' }); };
const daysBetween = (a, b) => Math.max(1, Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5) + 1);
const sum = (arr, f = x => x) => arr.reduce((s, x) => s + (+f(x) || 0), 0);

const received = c => (+c.amount || 0) + sum(c.topups || [], t => t.amount);
const expOf = cid => S.expenses.filter(e => e.custodyId === cid).sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));
const spent = cid => sum(expOf(cid), e => e.amount);
const ops = (c, type) => (c.settlements || []).filter(o => o.type === type);
const returned = c => sum(ops(c, 'return'), o => o.amount);
const reimbursed = c => sum(ops(c, 'reimburse'), o => o.amount);
const balance = c => Math.round((received(c) + reimbursed(c) - spent(c.id) - returned(c)) * 100) / 100;
const isZero = n => Math.abs(n) < 0.005;
async function syncStatus(c) {
  if (c && c.status === 'settled' && !isZero(balance(c))) { c.status = 'open'; delete c.settledAt; await dbPut('custodies', c); return true; }
  return false;
}
const custodyById = id => S.custodies.find(c => c.id === id);
function active() {
  let c = custodyById(S.activeId);
  if (!c) c = S.custodies.find(x => x.status !== 'settled') || S.custodies[0];
  if (c && c.id !== S.activeId) { S.activeId = c.id; LS.set('activeId', c.id); }
  return c;
}
function byCategory(list) {
  const m = {};
  list.forEach(e => { m[e.category] = (m[e.category] || 0) + (+e.amount || 0); });
  return Object.entries(m).map(([id, value]) => ({ ...catOf(id), value, count: list.filter(e => e.category === id).length })).sort((a, b) => b.value - a.value);
}

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), 2200);
}


/* ================= In-app confirm dialog ================= */
function ask(msg, okText = 'تأكيد', danger = true) {
  return new Promise(resolve => {
    const w = document.createElement('div'); w.className = 'ask-wrap';
    w.innerHTML = `<div class="ask" role="alertdialog" aria-modal="true"><p>${esc(msg)}</p><div class="row2">
      <button class="btn btn-ghost" data-r="0">إلغاء</button><button class="btn ${danger ? 'btn-danger-solid' : 'btn-primary'}" data-r="1">${okText}</button></div></div>`;
    w.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b || e.target === w) { e.stopPropagation(); w.remove(); resolve(!!(b && b.dataset.r === '1')); } });
    document.body.appendChild(w); w.querySelector('[data-r="1"]').focus();
  });
}

/* ================= Sheet (modal) ================= */
let onSheetClose = null;
function openSheet(html, onClose) {
  const sh = $('#sheet');
  sh.innerHTML = `<div class="grab"></div>${html}`;
  sh.hidden = false; $('#backdrop').hidden = false;
  document.body.style.overflow = 'hidden';
  onSheetClose = onClose || null;
  const f = sh.querySelector('[autofocus]'); if (f) setTimeout(() => f.focus(), 60);
}
function closeSheet() {
  $('#sheet').hidden = true; $('#backdrop').hidden = true; $('#sheet').innerHTML = '';
  document.body.style.overflow = '';
  if (onSheetClose) { const f = onSheetClose; onSheetClose = null; f(); }
}
const sheetHead = t => `<div class="sheet-head"><h3>${t}</h3><button class="icon-btn" data-action="close-sheet" aria-label="إغلاق"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`;

/* ================= Theme ================= */
function systemDark() { return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches; }
function isDark() { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : systemDark(); }
function applyTheme(t) {
  if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  LS.set('theme', t || null);
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = isDark() ? '#1F222B' : '#714B67';
}

/* ================= Shared fragments ================= */
function expRow(e) {
  const c = catOf(e.category);
  return `<button class="exp-row" data-action="exp-detail" data-id="${e.id}">
    <span class="cat-ic" style="--c:${c.color}">${c.icon}</span>
    <span class="exp-main"><b>${esc(e.desc || c.name)}</b><small>${c.name} · ${fdate(e.date)}${e.vendor ? ' · ' + esc(e.vendor) : ''}</small></span>
    ${e.photo ? `<img class="thumb" src="${e.photo}" alt="صورة">` : ''}
    <span class="exp-amt num">${money(e.amount)}</span>
  </button>`;
}
function catBars(parts, total) {
  if (!parts.length) return `<div class="empty"><div class="em-ic">📊</div>لا توجد مصروفات بعد</div>`;
  return `<div class="cat-bars">${parts.map(p => `
    <div class="cat-bar-row">
      <span class="cat-ic" style="--c:${p.color}">${p.icon}</span>
      <div>
        <div class="cat-bar-top"><span>${p.name}</span><span class="num">${money(p.value)} · ${fmt(pct(p.value, total))}٪</span></div>
        <div class="track"><i style="width:${pct(p.value, total)}%;background:${p.color}"></i></div>
      </div>
    </div>`).join('')}</div>`;
}
function custodySelect(selectedId, cls = 'input', includeAll = false) {
  return `<select class="${cls}" data-action="switch-custody" aria-label="اختيار العهدة">
    ${includeAll ? `<option value="__all" ${selectedId === '__all' ? 'selected' : ''}>كل العهد</option>` : ''}
    ${S.custodies.map(c => `<option value="${c.id}" ${c.id === selectedId ? 'selected' : ''}>${esc(c.title)}${c.status === 'settled' ? ' (مقفولة)' : ''}</option>`).join('')}
  </select>`;
}
const ICONS = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  receipt: '<svg viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
  wallet: '<svg viewBox="0 0 24 24"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M16 13h2M2 10h20"/></svg>',
  chart: '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M4 12l5 5L20 6"/></svg>',
  camera: '<svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
  print: '<svg viewBox="0 0 24 24"><path d="M6 9V3h12v6M6 18H4v-7h16v7h-2M8 14h8v7H8z"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 10l5 5 5-5M4 21h16"/></svg>',
};

/* ================= Views ================= */
function renderLanding() {
  view().innerHTML = `
  <section class="landing">
    <img class="logo" src="icons/icon-192.png" alt="إدارة العهد">
    <h1>كل عهدتك… <mark>في مكان واحد</mark></h1>
    <p>سجّل المبلغ اللي استلمته، وكل مصروف بصورة فاتورته، وشوف تحليل الصرف لحظة بلحظة، وصفِّ العهدة بتقرير جاهز للطباعة.</p>
    <button class="btn btn-primary" data-action="new-custody">${ICONS.plus} ابدأ عهدة جديدة</button>
    <div class="features">
      <div class="feature"><div class="ic" style="background:#714B67">${ICONS.wallet}</div><b>رصيد لحظي</b><small>معاك كام وصرفت كام</small></div>
      <div class="feature"><div class="ic" style="background:#017E84">${ICONS.camera}</div><b>صور الفواتير</b><small>احتفظ بصورة كل مشتريات</small></div>
      <div class="feature"><div class="ic" style="background:#E9A13B">${ICONS.chart}</div><b>تحليل ذكي</b><small>لكل بند ولكل مصروف</small></div>
      <div class="feature"><div class="ic" style="background:#D44C59">${ICONS.check}</div><b>تصفية سهلة</b><small>تقرير جاهز للمحاسب</small></div>
    </div>
  </section>`;
}

function renderHome() {
  const c = active();
  if (!c) return renderLanding();
  const rec = received(c), sp = spent(c.id), rem = balance(c), ret = returned(c), rmb = reimbursed(c);
  const used = pct(sp, rec);
  const list = expOf(c.id);
  const cats = byCategory(list);
  view().innerHTML = `
  <div class="grid grid-2">
    <div>
      <div class="card hero">
        <div class="hero-top">
          ${custodySelect(c.id, '')}
          <span class="badge">${c.status === 'settled' ? 'مقفولة' : 'مفتوحة'}</span>
        </div>
        <div class="label">${c.status === 'settled' && isZero(rem) ? 'العهدة مقفولة، ومفيش مبالغ معاك' : rem >= 0 ? 'المتبقي معاك' : 'مستحق لك من الشركة'}</div>
        <div class="big num">${fmt(Math.abs(rem))} <small>${esc(S.currency)}</small></div>
        <div class="meta">
          <div><span>المستلم</span><b class="num">${money(rec)}</b></div>
          <div><span>المصروف</span><b class="num">${money(sp)}</b></div>
          ${ret ? `<div style="grid-column:1/-1"><span>تم رده للشركة</span><b class="num">${money(ret)}</b></div>` : ''}
          ${rmb ? `<div style="grid-column:1/-1"><span>تم استلامه من الشركة</span><b class="num">${money(rmb)}</b></div>` : ''}
        </div>
        <div class="bar ${used > 100 ? 'over' : ''}"><i style="width:${Math.min(100, used)}%"></i></div>
        <div class="bar-txt"><span>تم صرف ${fmt(used)}٪</span><span>${list.length} مصروف</span></div>
      </div>
      <div class="apps">
        <button class="app-tile" data-action="add-expense"><span class="ic" style="background:#714B67">${ICONS.receipt}</span>مصروف جديد</button>
        ${c.status === 'settled'
          ? `<button class="app-tile" data-action="new-custody"><span class="ic" style="background:#017E84">${ICONS.plus}</span>عهدة جديدة</button>`
          : `<button class="app-tile" data-action="topup" data-id="${c.id}"><span class="ic" style="background:#017E84">${ICONS.wallet}</span>إضافة للعهدة</button>`}
        <a class="app-tile" href="#analysis"><span class="ic" style="background:#E9A13B">${ICONS.chart}</span>التحليل</a>
        <a class="app-tile" href="#settle/${c.id}"><span class="ic" style="background:#D44C59">${ICONS.check}</span>التصفية</a>
      </div>
    </div>
    <div class="card">
      <h2 class="sec" style="margin-top:0">الصرف حسب البند <a href="#analysis">التحليل الكامل ←</a></h2>
      ${catBars(cats.slice(0, 5), sp)}
    </div>
  </div>
  <h2 class="sec">آخر المصروفات ${list.length ? `<a href="#expenses">عرض الكل ←</a>` : ''}</h2>
  <div class="card" style="padding:4px 14px">
    ${list.length ? `<div class="list">${list.slice(0, 6).map(expRow).join('')}</div>`
      : `<div class="empty"><div class="em-ic">🧾</div>لسه مفيش مصروفات — اضغط <b>+</b> لإضافة أول مصروف</div>`}
  </div>`;
}

function renderExpenses() {
  const c = active();
  if (!c) return renderLanding();
  view().innerHTML = `
  <div class="page-head"><div><h1>المصروفات</h1><p>${esc(c.title)}</p></div>
    <button class="btn btn-ghost btn-sm" data-action="export-csv" data-id="${c.id}">${ICONS.down} تصدير Excel</button></div>
  <div class="toolbar">
    <div class="row2">${custodySelect(c.id)}<input class="input" type="search" id="q" placeholder="بحث في الوصف أو المورد…" value="${esc(S.filter.q)}"></div>
    <div class="chips">
      <button class="chip ${S.filter.cat === 'all' ? 'on' : ''}" data-action="filter-cat" data-cat="all">الكل</button>
      ${CATS.map(k => `<button class="chip ${S.filter.cat === k.id ? 'on' : ''}" data-action="filter-cat" data-cat="${k.id}">${k.icon} ${k.name}</button>`).join('')}
    </div>
  </div>
  <div id="exp-list"></div>`;
  renderExpList();
}
function renderExpList() {
  const c = active(); const box = $('#exp-list'); if (!box || !c) return;
  const q = S.filter.q.trim().toLowerCase();
  const list = expOf(c.id).filter(e => (S.filter.cat === 'all' || e.category === S.filter.cat) &&
    (!q || `${e.desc} ${e.vendor} ${catOf(e.category).name}`.toLowerCase().includes(q)));
  if (!list.length) { box.innerHTML = `<div class="card"><div class="empty"><div class="em-ic">🔍</div>لا توجد مصروفات مطابقة</div></div>`; return; }
  const groups = {};
  list.forEach(e => (groups[e.date] = groups[e.date] || []).push(e));
  box.innerHTML = `<div class="kpis" style="margin-bottom:12px">
      <div class="kpi"><span>عدد النتائج</span><b class="num">${fmt(list.length)}</b></div>
      <div class="kpi"><span>الإجمالي</span><b class="num">${money(sum(list, e => e.amount))}</b></div>
    </div>
    <div class="card" style="padding:4px 14px">${Object.entries(groups).map(([d, arr]) => `
      <div class="day-head"><span>${fdate(d, true)}</span><span class="num">${money(sum(arr, e => e.amount))}</span></div>
      <div class="list">${arr.map(expRow).join('')}</div>`).join('')}</div>`;
}

function donut(parts, total) {
  const r = 60, C = 2 * Math.PI * r; let off = 0;
  const segs = parts.map(p => {
    const len = total ? (p.value / total) * C : 0;
    const s = `<circle r="${r}" cx="80" cy="80" fill="none" stroke="${p.color}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}"><title>${p.name}: ${fmt(p.value)}</title></circle>`;
    off += len; return s;
  }).join('');
  return `<svg viewBox="0 0 160 160" class="donut" role="img" aria-label="توزيع المصروفات"><g transform="rotate(-90 80 80)"><circle r="${r}" cx="80" cy="80" fill="none" stroke="var(--track)" stroke-width="22"/>${segs}</g>
    <text x="80" y="80" text-anchor="middle" class="donut-v">${fmt(total)}</text><text x="80" y="100" text-anchor="middle" class="donut-l">${esc(S.currency)}</text></svg>`;
}

function renderAnalysis() {
  const c = active();
  if (!c) return renderLanding();
  const scope = S.analysisScope === '__all' ? '__all' : c.id;
  const list = scope === '__all' ? [...S.expenses] : expOf(c.id);
  const rec = scope === '__all' ? sum(S.custodies, received) : received(c);
  const total = sum(list, e => e.amount);
  const cats = byCategory(list);
  const dates = list.map(e => e.date).sort();
  const span = dates.length ? daysBetween(dates[0], scope === '__all' || c.status === 'settled' ? dates[dates.length - 1] : (today() > dates[dates.length - 1] ? today() : dates[dates.length - 1])) : 0;
  const daily = span ? total / span : 0;
  const avg = list.length ? total / list.length : 0;
  const maxE = list.reduce((m, e) => (!m || +e.amount > +m.amount ? e : m), null);
  const rem = scope === '__all' ? sum(S.custodies, balance) : balance(c);

  // daily bars (last 14 active days)
  const byDay = {};
  list.forEach(e => { byDay[e.date] = (byDay[e.date] || 0) + (+e.amount || 0); });
  const days = Object.keys(byDay).sort().slice(-14);
  const maxDay = Math.max(0, ...days.map(d => byDay[d]));

  // insights
  const ins = [];
  if (cats[0]) ins.push(`أكبر بند صرف هو <b>${cats[0].name}</b> بنسبة <b>${fmt(pct(cats[0].value, total))}٪</b> من إجمالي المصروف (${fmt(cats[0].count)} عملية).`);
  if (maxE) ins.push(`أعلى مصروف منفرد: <b>${esc(maxE.desc || catOf(maxE.category).name)}</b> بقيمة <b>${money(maxE.amount)}</b> يوم ${fdate(maxE.date)}.`);
  if (rem < -0.004) ins.push({ cls: 'warn', t: `المصروف تخطّى العهدة بـ <b>${money(-rem)}</b>، والمبلغ ده مستحق لك من الشركة عند التصفية.` });
  else if (daily > 0 && scope !== '__all' && c.status !== 'settled') {
    const left = Math.floor(rem / daily);
    ins.push({ cls: left < 3 ? 'warn' : 'ok', t: `بمعدل صرفك الحالي (${money(daily)} يومياً) الرصيد المتبقي يكفي حوالي <b>${fmt(left)} يوم</b>.` });
  }
  const noPhoto = list.filter(e => !e.photo).length;
  if (noPhoto) ins.push({ cls: 'warn', t: `فيه <b>${fmt(noPhoto)}</b> مصروف من غير صورة فاتورة — يُفضّل إرفاقها قبل التصفية.` });
  else if (list.length) ins.push({ cls: 'ok', t: 'كل المصروفات مُرفق بها صور — جاهزة للتصفية.' });

  const top = [...list].sort((a, b) => b.amount - a.amount).slice(0, 5);

  view().innerHTML = `
  <div class="page-head"><div><h1>التحليل</h1><p>تحليل الصرف حسب البند واليوم</p></div>
    <div style="min-width:200px">${custodySelect(scope, 'input', true).replace('data-action="switch-custody"', 'data-action="analysis-scope"')}</div></div>
  <div class="kpis">
    <div class="kpi"><span>إجمالي المصروف</span><b class="num">${money(total)}</b></div>
    <div class="kpi"><span>نسبة الصرف من العهدة</span><b class="num ${total > rec ? 'neg' : ''}">${fmt(pct(total, rec))}٪</b></div>
    <div class="kpi"><span>متوسط المصروف</span><b class="num">${money(avg)}</b></div>
    <div class="kpi"><span>متوسط الصرف اليومي</span><b class="num">${money(daily)}</b></div>
  </div>
  <div class="grid grid-2" style="margin-top:14px">
    <div class="card"><h2 class="sec" style="margin-top:0">توزيع المصروفات حسب البند</h2>
      ${list.length ? `<div class="donut-wrap">${donut(cats, total)}${catBars(cats, total)}</div>` : catBars([], 0)}
    </div>
    <div class="card"><h2 class="sec" style="margin-top:0">ملاحظات وتحليل</h2>
      ${ins.length ? `<ul class="insights">${ins.map(i => typeof i === 'string' ? `<li>${i}</li>` : `<li class="${i.cls}">${i.t}</li>`).join('')}</ul>` : `<div class="empty">أضف مصروفات لتظهر التحليلات</div>`}
    </div>
  </div>
  <div class="grid grid-2" style="margin-top:14px">
    <div class="card"><h2 class="sec" style="margin-top:0">الصرف اليومي</h2>
      ${days.length ? `<div class="bars">${days.map(d => `<div class="col" title="${fdate(d)}: ${fmt(byDay[d])}"><em class="num">${fmt(byDay[d])}</em><i class="${byDay[d] === maxDay ? 'max' : ''}" style="height:${Math.max(3, (byDay[d] / maxDay) * 100)}%"></i><small>${fdate(d)}</small></div>`).join('')}</div>` : `<div class="empty">لا بيانات</div>`}
    </div>
    <div class="card" style="padding-bottom:6px"><h2 class="sec" style="margin-top:0">أعلى ٥ مصروفات</h2>
      ${top.length ? `<div class="list">${top.map(expRow).join('')}</div>` : `<div class="empty">لا بيانات</div>`}
    </div>
  </div>`;
}

function renderCustodies() {
  const act = active();
  view().innerHTML = `
  <div class="page-head"><div><h1>العهد</h1><p>كل العهد اللي استلمتها وحالتها</p></div>
    <button class="btn btn-primary" data-action="new-custody">${ICONS.plus} عهدة جديدة</button></div>
  ${S.custodies.length ? `<div class="grid grid-3">${[...S.custodies].sort((a, b) => b.date.localeCompare(a.date)).map(c => {
    const rec = received(c), sp = spent(c.id), rem = balance(c), ret = returned(c);
    return `<div class="card cust-card ${act && act.id === c.id ? 'is-active' : ''}">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start">
        <div><h3>${esc(c.title)}</h3><small style="color:var(--muted)">استلام ${fdate(c.date, true)}</small></div>
        <span class="badge ${c.status === 'settled' ? 'closed' : ''}">${c.status === 'settled' ? 'مقفولة' : 'مفتوحة'}</span>
      </div>
      <div class="row3">
        <div><span>المستلم</span><b class="num">${fmt(rec)}</b></div>
        <div><span>المصروف</span><b class="num">${fmt(sp)}</b></div>
        <div><span>${rem < 0 ? 'مستحق لك' : 'معاك'}</span><b class="num ${rem < 0 ? 'neg' : 'pos'}">${fmt(Math.abs(rem))}</b></div>
      </div>
      ${(c.topups || []).length ? `<small style="color:var(--muted);display:block">تشمل ${fmt(c.topups.length)} إضافة على العهدة</small>` : ''}
      ${ret ? `<small style="color:var(--teal);display:block">تم رد ${money(ret)} للشركة</small>` : ''}
      <div style="height:8px"></div>
      <div class="actions">
        ${act && act.id === c.id ? '' : `<button class="btn btn-ghost btn-sm" data-action="set-active" data-id="${c.id}">فتح</button>`}
        ${c.status !== 'settled' ? `<button class="btn btn-ghost btn-sm" data-action="topup" data-id="${c.id}">+ إضافة مبلغ</button>` : ''}
        <a class="btn btn-ghost btn-sm" href="#settle/${c.id}">التصفية</a>
        <button class="btn btn-ghost btn-sm" data-action="edit-custody" data-id="${c.id}">تعديل</button>
        <button class="btn btn-danger btn-sm" data-action="del-custody" data-id="${c.id}">حذف</button>
      </div>
    </div>`;
  }).join('')}</div>` : `<div class="card"><div class="empty"><div class="em-ic">💼</div>لا توجد عهد بعد</div></div>`}`;
}

function renderSettle(id) {
  const c = custodyById(id) || active();
  if (!c) return renderLanding();
  const list = expOf(c.id).reverse();
  const rec = received(c), sp = sum(list, e => e.amount), ret = returned(c), rmb = reimbursed(c), bal = balance(c);
  const net = Math.round((rec - sp) * 100) / 100;
  const cats = byCategory(list);
  const withPhotos = list.filter(e => e.photo);
  const closed = c.status === 'settled';
  const settlements = [...(c.settlements || [])].sort((a, b) => a.date.localeCompare(b.date));
  let res, action = '';
  if (bal > 0.004) {
    res = { cls: 'refund', t: 'مطلوب رده للشركة', v: bal };
    action = `<button class="btn btn-primary" data-action="settle-op" data-type="return" data-id="${c.id}">${ICONS.check} رد ${money(bal)} للشركة</button>`;
  } else if (bal < -0.004) {
    res = { cls: 'due', t: 'مستحق لك من الشركة', v: -bal };
    action = `<button class="btn btn-primary" data-action="settle-op" data-type="reimburse" data-id="${c.id}">${ICONS.check} استلام ${money(-bal)} من الشركة</button>`;
  } else if (closed) {
    res = { cls: 'zero', t: 'العهدة مقفولة، ومفيش مبالغ معاك', v: 0 };
    action = `<button class="btn btn-ghost" data-action="reopen" data-id="${c.id}">إعادة فتح العهدة</button>`;
  } else {
    res = { cls: 'zero', t: 'الرصيد صفر، والعهدة جاهزة للقفل', v: 0 };
    action = `<button class="btn btn-primary" data-action="settle" data-id="${c.id}">${ICONS.check} قفل العهدة</button>`;
  }
  view().innerHTML = `
  <div class="page-head no-print"><div><h1>تصفية العهدة</h1><p>${closed ? 'العهدة مقفولة' : bal > 0.004 ? 'رد المتبقي معاك للشركة عشان العهدة تتقفل' : bal < -0.004 ? 'استلم المستحق لك من الشركة عشان العهدة تتقفل' : 'راجع الكشف واقفل العهدة'}</p></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      ${action}
      <button class="btn btn-ghost" data-action="print">${ICONS.print} طباعة / PDF</button>
      <button class="btn btn-ghost" data-action="export-csv" data-id="${c.id}">${ICONS.down} Excel</button>
    </div></div>
  <article class="report">
    <div class="report-head">
      <div><h2>كشف تصفية عهدة</h2>
        <div><b>${esc(c.title)}</b> <span class="badge ${closed ? 'closed' : ''}">${closed ? 'مقفولة' : 'مفتوحة'}</span></div>
        <small style="color:var(--muted)">تاريخ الاستلام: ${fdate(c.date, true)}${closed ? ` · تاريخ القفل: ${fdate(c.settledAt, true)}` : ` · تاريخ الكشف: ${fdate(today(), true)}`}</small>
        ${c.note ? `<div style="font-size:13px;color:var(--muted)">${esc(c.note)}</div>` : ''}
      </div>
      <img src="icons/icon-192.png" alt="">
    </div>

    <div class="table-wrap"><table class="statement">
      <tr><td>إجمالي المستلم</td><td class="amt num">${money(rec)}</td></tr>
      <tr><td>(−) إجمالي المصروف (${fmt(list.length)} مصروف)</td><td class="amt num">${money(sp)}</td></tr>
      <tr class="sub"><td>${net >= 0 ? 'المتبقي مع الموظف قبل التسوية' : 'المستحق للموظف قبل التسوية'}</td><td class="amt num">${money(Math.abs(net))}</td></tr>
      ${ret ? `<tr><td>(−) تم رده للشركة</td><td class="amt num">${money(ret)}</td></tr>` : ''}
      ${rmb ? `<tr><td>(+) تم استلامه من الشركة</td><td class="amt num">${money(rmb)}</td></tr>` : ''}
      <tr class="total"><td>الرصيد الحالي مع الموظف</td><td class="amt num">${money(bal)}</td></tr>
    </table></div>
    <div class="result-box ${res.cls}"><span>${res.t}</span><span class="num">${res.v ? money(res.v) : '✔'}</span></div>

    ${settlements.length ? `<h2 class="sec">عمليات التسوية</h2><div class="table-wrap"><table>
      <tr><th>التاريخ</th><th>العملية</th><th>البيان</th><th class="amt">المبلغ</th><th class="no-print"></th></tr>
      ${settlements.map(o => `<tr><td>${fdate(o.date)}</td><td>${o.type === 'return' ? 'رد للشركة' : 'استلام من الشركة'}</td><td>${esc(o.note || '-')}</td><td class="amt num">${money(o.amount)}</td><td class="no-print"><button class="btn btn-danger btn-sm" data-action="del-op" data-id="${c.id}" data-op="${o.id}">حذف</button></td></tr>`).join('')}
    </table></div>` : ''}

    ${(c.topups || []).length ? `<h2 class="sec">المبالغ المستلمة</h2><div class="table-wrap"><table>
      <tr><th>التاريخ</th><th>البيان</th><th class="amt">المبلغ</th></tr>
      <tr><td>${fdate(c.date)}</td><td>المبلغ الأساسي للعهدة</td><td class="amt num">${money(c.amount)}</td></tr>
      ${c.topups.map(t => `<tr><td>${fdate(t.date)}</td><td>${esc(t.note || 'إضافة على العهدة')}</td><td class="amt num">${money(t.amount)}</td></tr>`).join('')}
    </table></div>` : ''}

    <h2 class="sec">ملخص حسب البند</h2>
    <div class="table-wrap"><table>
      <tr><th>البند</th><th>العدد</th><th>النسبة</th><th class="amt">الإجمالي</th></tr>
      ${cats.map(k => `<tr><td>${k.icon} ${k.name}</td><td class="num">${fmt(k.count)}</td><td class="num">${fmt(pct(k.value, sp))}٪</td><td class="amt num">${money(k.value)}</td></tr>`).join('') || '<tr><td colspan="4">لا توجد مصروفات</td></tr>'}
    </table></div>

    <h2 class="sec">تفاصيل المصروفات</h2>
    <div class="table-wrap"><table>
      <tr><th>#</th><th>التاريخ</th><th>البيان</th><th>البند</th><th>المورد</th><th>فاتورة</th><th class="amt">المبلغ</th></tr>
      ${list.map((e, i) => `<tr><td class="num">${fmt(i + 1)}</td><td>${fdate(e.date)}</td><td>${esc(e.desc || '-')}</td><td>${catOf(e.category).name}</td><td>${esc(e.vendor || '-')}</td><td>${e.photo ? '✔' : '—'}</td><td class="amt num">${money(e.amount)}</td></tr>`).join('')}
      <tr><th colspan="6">الإجمالي</th><th class="amt num">${money(sp)}</th></tr>
    </table></div>

    ${withPhotos.length ? `<h2 class="sec">صور الفواتير والمشتريات</h2><div class="receipts">${withPhotos.map(e => `<figure><img src="${e.photo}" alt="" data-action="view-photo" data-id="${e.id}"><figcaption>#${fmt(list.indexOf(e) + 1)} · ${esc(e.desc || catOf(e.category).name)} · ${money(e.amount)}</figcaption></figure>`).join('')}</div>` : ''}

    <div class="signs"><div>توقيع الموظف</div><div>المحاسب / الخزينة</div><div>اعتماد المدير</div></div>
    <div class="report-foot">صادر من تطبيق إدارة العهد · تصميم هاني بشارة</div>
  </article>`;
}

function settleOpForm(c, type) {
  const bal = balance(c); const max = type === 'return' ? bal : -bal;
  const isRet = type === 'return';
  openSheet(`${sheetHead(isRet ? 'رد مبلغ للشركة' : 'استلام المستحق من الشركة')}
  <p style="margin:-4px 0 12px;color:var(--muted)">${esc(c.title)} · ${isRet ? 'المتبقي معاك' : 'المستحق لك'}: <b class="num" style="color:var(--text)">${money(max)}</b></p>
  <form data-form="settleop" data-id="${c.id}" data-type="${type}">
    <div class="field"><label>المبلغ (${esc(S.currency)})</label><input class="input amount-input num" name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" max="${max}" required value="${max}"></div>
    <div class="row2">
      <div class="field"><label>التاريخ</label><input class="input" name="date" type="date" required value="${today()}"></div>
      <div class="field"><label>البيان</label><input class="input" name="note" placeholder="${isRet ? 'مثال: سُلّم للخزينة' : 'مثال: صرف من الخزينة'}"></div>
    </div>
    <p style="margin:0 0 12px;font-size:13px;color:var(--muted)">${isRet ? 'لو رديت المبلغ كله، الرصيد يبقى صفر والعهدة تتقفل لوحدها.' : 'لو استلمت المبلغ كله، الرصيد يبقى صفر والعهدة تتقفل لوحدها.'}</p>
    <button class="btn btn-primary btn-block" type="submit">${isRet ? 'تأكيد رد المبلغ' : 'تأكيد الاستلام'}</button>
  </form>`);
}

/* ================= Forms ================= */
function custodyForm(c) {
  openSheet(`${sheetHead(c ? 'تعديل العهدة' : 'عهدة جديدة')}
  <form data-form="custody" data-id="${c ? c.id : ''}">
    <div class="field"><label>اسم العهدة</label><input class="input" name="title" required placeholder="مثال: عهدة مشروع المعادي – ديسمبر" value="${esc(c?.title || '')}" ${c ? '' : 'autofocus'}></div>
    <div class="field"><label>المبلغ المستلم (${esc(S.currency)})</label><input class="input amount-input num" name="amount" type="number" inputmode="decimal" step="0.01" min="0" required value="${c ? c.amount : ''}" placeholder="0"></div>
    <div class="field"><label>تاريخ الاستلام</label><input class="input" name="date" type="date" required value="${c?.date || today()}"></div>
    <div class="field"><label>ملاحظات (اختياري)</label><textarea class="input" name="note" placeholder="مثال: مستلمة من الأستاذ/ … لشراء خامات">${esc(c?.note || '')}</textarea></div>
    <button class="btn btn-primary btn-block" type="submit">${c ? 'حفظ التعديلات' : 'إنشاء العهدة'}</button>
  </form>`);
}
function topupForm(c) {
  openSheet(`${sheetHead('إضافة مبلغ على العهدة')}
  <p style="margin:-4px 0 12px;color:var(--muted)">${esc(c.title)}</p>
  <form data-form="topup" data-id="${c.id}">
    <div class="field"><label>المبلغ (${esc(S.currency)})</label><input class="input amount-input num" name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required autofocus placeholder="0"></div>
    <div class="row2">
      <div class="field"><label>التاريخ</label><input class="input" name="date" type="date" required value="${today()}"></div>
      <div class="field"><label>البيان</label><input class="input" name="note" placeholder="تعزيز عهدة"></div>
    </div>
    <button class="btn btn-teal btn-block" type="submit">إضافة المبلغ</button>
  </form>`);
}

let pendingPhoto = null;
function expenseForm(e) {
  let c = active();
  if (!c) { toast('ابدأ بإنشاء عهدة أولاً'); return custodyForm(); }
  const openList = S.custodies.filter(x => x.status !== 'settled' || (e && x.id === e.custodyId));
  if (!e && c.status === 'settled') {
    c = openList[0];
    if (!c) { toast('العهدة مقفولة. ابدأ عهدة جديدة لتسجيل مصروفات'); return custodyForm(); }
  }
  pendingPhoto = e ? e.photo || null : null;
  const cat = e ? e.category : 'transport';
  openSheet(`${sheetHead(e ? 'تعديل المصروف' : 'مصروف جديد')}
  <form data-form="expense" data-id="${e ? e.id : ''}">
    <div class="field"><label>المبلغ (${esc(S.currency)})</label><input class="input amount-input num" name="amount" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${e ? e.amount : ''}" placeholder="0" ${e ? '' : 'autofocus'}></div>
    <div class="field"><label>البند</label><div class="cat-pick">
      ${CATS.map(k => `<div><input type="radio" name="category" id="cat-${k.id}" value="${k.id}" ${k.id === cat ? 'checked' : ''}><label for="cat-${k.id}"><span>${k.icon}</span>${k.name}</label></div>`).join('')}
    </div></div>
    <div class="field"><label>الوصف</label><input class="input" name="desc" placeholder="مثال: كابلات كهرباء ٣ ملي" value="${esc(e?.desc || '')}"></div>
    <div class="row2">
      <div class="field"><label>التاريخ</label><input class="input" name="date" type="date" required value="${e?.date || today()}"></div>
      <div class="field"><label>المورد / المحل</label><input class="input" name="vendor" placeholder="اختياري" value="${esc(e?.vendor || '')}"></div>
    </div>
    <div class="field"><label>العهدة</label>
      <select class="input" name="custodyId">${openList.map(x => `<option value="${x.id}" ${(e ? e.custodyId : c.id) === x.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></div>
    <div class="field"><label>صورة الفاتورة أو المنتج</label>
      <div id="photo-box"></div>
      <input type="file" id="photo-input" accept="image/*" hidden>
    </div>
    <button class="btn btn-primary btn-block" type="submit">${e ? 'حفظ التعديلات' : 'حفظ المصروف'}</button>
  </form>`);
  renderPhotoBox();
}
function renderPhotoBox() {
  const box = $('#photo-box'); if (!box) return;
  box.innerHTML = pendingPhoto
    ? `<div class="photo-prev"><img src="${pendingPhoto}" alt="معاينة"><button type="button" class="btn btn-danger btn-sm" data-action="remove-photo">إزالة</button></div>`
    : `<div class="photo-drop" data-action="pick-photo" role="button" tabindex="0">${ICONS.camera}<span>التقط صورة أو اختر من المعرض</span></div>`;
}
function compressImage(file, max = 1400, q = 0.72) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file); const img = new Image();
    img.onload = () => {
      let w = img.naturalWidth, h = img.naturalHeight; const k = Math.min(1, max / Math.max(w, h));
      w = Math.round(w * k); h = Math.round(h * k);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url); res(cv.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    img.src = url;
  });
}

function expenseDetail(e) {
  const c = catOf(e.category); const cust = custodyById(e.custodyId);
  const list = expOf(e.custodyId); const rec = cust ? received(cust) : 0;
  const sameCat = list.filter(x => x.category === e.category);
  const catTotal = sum(sameCat, x => x.amount);
  const catAvg = sameCat.length ? catTotal / sameCat.length : 0;
  const rank = [...list].sort((a, b) => b.amount - a.amount).findIndex(x => x.id === e.id) + 1;
  const diff = catAvg ? ((e.amount - catAvg) / catAvg) * 100 : 0;
  const cmp = sameCat.length < 2 ? 'أول مصروف في هذا البند'
    : Math.abs(diff) < 5 ? 'قريب من متوسط البند' : diff > 0 ? `أعلى من متوسط البند بـ ${fmt(Math.round(diff))}٪` : `أقل من متوسط البند بـ ${fmt(Math.round(-diff))}٪`;
  openSheet(`${sheetHead('تفاصيل المصروف')}
    ${e.photo ? `<img class="detail-photo" src="${e.photo}" alt="صورة الفاتورة" data-action="view-photo" data-id="${e.id}">` : `<div class="photo-drop" data-action="edit-expense" data-id="${e.id}">${ICONS.camera}<span>لا توجد صورة — اضغط لإضافة صورة</span></div>`}
    <div style="display:flex;align-items:center;gap:10px;margin-top:12px"><span class="cat-ic" style="--c:${c.color}">${c.icon}</span><div><b>${esc(e.desc || c.name)}</b><div style="color:var(--muted);font-size:13px">${c.name}</div></div></div>
    <div class="detail-amt num">${money(e.amount)}</div>
    <dl class="kv"><dt>التاريخ</dt><dd>${fdate(e.date, true)}</dd>${e.vendor ? `<dt>المورد</dt><dd>${esc(e.vendor)}</dd>` : ''}<dt>العهدة</dt><dd>${esc(cust?.title || '-')}</dd></dl>
    <h2 class="sec">تحليل المصروف</h2>
    <div class="mini-stats">
      <div><span>من إجمالي العهدة</span><b class="num">${fmt(pct(e.amount, rec))}٪</b></div>
      <div><span>من بند ${c.name}</span><b class="num">${fmt(pct(e.amount, catTotal))}٪</b></div>
      <div><span>ترتيبه بين المصروفات</span><b class="num">#${fmt(rank)} من ${fmt(list.length)}</b></div>
      <div><span>مقارنة بمتوسط البند</span><b style="font-size:13.5px">${cmp}</b></div>
    </div>
    <div class="row2" style="margin-top:14px">
      <button class="btn btn-ghost" data-action="edit-expense" data-id="${e.id}">تعديل</button>
      <button class="btn btn-danger" data-action="del-expense" data-id="${e.id}">حذف</button>
    </div>`);
}

function settingsSheet() {
  const t = LS.get('theme');
  openSheet(`${sheetHead('الإعدادات')}
    <div class="field"><label>المظهر</label><div class="seg">
      <button class="${t === 'light' ? 'on' : ''}" data-action="theme" data-v="light">☀️ نهاري</button>
      <button class="${t === 'dark' ? 'on' : ''}" data-action="theme" data-v="dark">🌙 ليلي</button>
      <button class="${!t ? 'on' : ''}" data-action="theme" data-v="">⚙️ تلقائي</button>
    </div></div>
    <form data-form="currency" class="field"><label>العملة</label>
      <div style="display:flex;gap:8px"><input class="input" name="currency" value="${esc(S.currency)}" maxlength="8"><button class="btn btn-ghost" type="submit">حفظ</button></div></form>
    <div class="field"><label>النسخ الاحتياطي</label>
      <div class="row2"><button class="btn btn-ghost" data-action="backup">${ICONS.down} حفظ نسخة</button><button class="btn btn-ghost" data-action="restore">استرجاع نسخة</button></div>
      <input type="file" id="restore-input" accept="application/json,.json" hidden>
      <small style="color:var(--muted)">البيانات محفوظة على جهازك فقط. احفظ نسخة احتياطية بشكل دوري.</small>
    </div>
    ${deferredInstall ? `<button class="btn btn-primary btn-block" data-action="install" style="margin-bottom:12px">📲 تثبيت التطبيق على الجهاز</button>`
      : `<div class="card" style="box-shadow:none;margin-bottom:12px;font-size:13.5px"><b>📲 تثبيت على الهاتف:</b><br>آيفون: Safari ← زر المشاركة ← «إضافة إلى الشاشة الرئيسية».<br>أندرويد: Chrome ← القائمة ⋮ ← «تثبيت التطبيق».</div>`}
    <button class="btn btn-danger btn-block" data-action="wipe">مسح كل البيانات</button>
    <p style="text-align:center;color:var(--muted);font-size:13px;margin:16px 0 0">إدارة العهد · الإصدار 1.0<br>تصميم وتطوير <b style="color:var(--primary)">هاني بشارة</b></p>`);
}

/* ================= Data ops ================= */
async function load() {
  [S.custodies, S.expenses] = await Promise.all([dbAll('custodies'), dbAll('expenses')]);
}
function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function exportCSV(c) {
  const rows = [['#', 'التاريخ', 'البيان', 'البند', 'المورد', 'المبلغ', 'فاتورة']];
  expOf(c.id).reverse().forEach((e, i) => rows.push([i + 1, e.date, e.desc || '', catOf(e.category).name, e.vendor || '', e.amount, e.photo ? 'نعم' : 'لا']));
  rows.push([], ['', '', 'إجمالي المستلم', '', '', received(c)], ['', '', 'إجمالي المصروف', '', '', spent(c.id)], ['', '', 'تم رده للشركة', '', '', returned(c)], ['', '', 'تم استلامه من الشركة', '', '', reimbursed(c)], ['', '', 'الرصيد الحالي', '', '', balance(c)], ['', '', 'حالة العهدة', '', '', c.status === 'settled' ? 'مقفولة' : 'مفتوحة']);
  const csv = '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  download(`عهدة-${c.title}.csv`.replace(/[\\/:*?"<>|]/g, '-'), csv, 'text/csv;charset=utf-8');
}

/* ================= Router ================= */
const routes = { home: renderHome, expenses: renderExpenses, analysis: renderAnalysis, custodies: renderCustodies, settle: renderSettle };
function render() {
  const [r, arg] = (location.hash.slice(1) || 'home').split('/');
  (routes[r] || renderHome)(arg);
  document.querySelectorAll('[data-nav]').forEach(a => a.classList.toggle('active', a.dataset.nav === (routes[r] ? r : 'home')));
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

/* ================= Events ================= */
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-action]'); if (!el) return;
  const a = el.dataset.action, id = el.dataset.id;
  if (el.tagName === 'SELECT') return;
  switch (a) {
    case 'close-sheet': closeSheet(); break;
    case 'toggle-theme': applyTheme(isDark() ? 'light' : 'dark'); break;
    case 'theme': applyTheme(el.dataset.v || null); settingsSheet(); break;
    case 'settings': settingsSheet(); break;
    case 'new-custody': custodyForm(); break;
    case 'edit-custody': custodyForm(custodyById(id)); break;
    case 'topup': topupForm(custodyById(id)); break;
    case 'set-active': S.activeId = id; LS.set('activeId', id); location.hash = '#home'; toast('تم فتح العهدة'); break;
    case 'del-custody': {
      const c = custodyById(id); const n = expOf(id).length;
      if (!await ask(`حذف «${c.title}»${n ? ` ومعها ${n} مصروف` : ''}؟ لا يمكن التراجع.`)) return;
      await dbDel('custodies', id); for (const e of expOf(id)) await dbDel('expenses', e.id);
      await load(); render(); toast('تم الحذف'); break;
    }
    case 'add-expense': expenseForm(); break;
    case 'exp-detail': expenseDetail(S.expenses.find(e => e.id === id)); break;
    case 'edit-expense': expenseForm(S.expenses.find(e => e.id === id)); break;
    case 'del-expense':
      if (!await ask('حذف هذا المصروف؟')) return;
      { const ce = custodyById(S.expenses.find(x => x.id === id)?.custodyId);
        await dbDel('expenses', id); await load(); const re = await syncStatus(ce); closeSheet(); render(); toast(re ? 'تم الحذف، والعهدة اتفتحت تاني لأن الرصيد اتغير' : 'تم حذف المصروف'); }
      break;
    case 'pick-photo': $('#photo-input').click(); break;
    case 'remove-photo': pendingPhoto = null; renderPhotoBox(); break;
    case 'view-photo': {
      const e = S.expenses.find(x => x.id === id); if (!e?.photo) return;
      const v = document.createElement('div'); v.className = 'viewer'; v.innerHTML = `<img src="${e.photo}" alt="">`;
      v.onclick = () => v.remove(); document.body.appendChild(v); break;
    }
    case 'filter-cat': S.filter.cat = el.dataset.cat; renderExpenses(); break;
    case 'export-csv': exportCSV(custodyById(id)); break;
    case 'print': window.print(); break;
    case 'settle': {
      const c = custodyById(id);
      if (!await ask('الرصيد صفر. تأكيد قفل العهدة؟', 'قفل العهدة', false)) return;
      c.status = 'settled'; c.settledAt = today(); await dbPut('custodies', c); render(); toast('تم قفل العهدة ✔'); break;
    }
    case 'settle-op': settleOpForm(custodyById(id), el.dataset.type); break;
    case 'del-op': {
      const c = custodyById(id);
      if (!await ask('حذف عملية التسوية دي؟ الرصيد هيرجع زي ما كان والعهدة هتتفتح تاني.')) return;
      c.settlements = (c.settlements || []).filter(o => o.id !== el.dataset.op);
      await dbPut('custodies', c); await syncStatus(c); await load(); render(); toast('تم حذف العملية'); break;
    }
    case 'reopen': { const c = custodyById(id); c.status = 'open'; delete c.settledAt; await dbPut('custodies', c); render(); toast('تم إعادة فتح العهدة'); break; }
    case 'backup': {
      const data = JSON.stringify({ app: 'custody-app', version: 1, exportedAt: new Date().toISOString(), currency: S.currency, custodies: S.custodies, expenses: S.expenses });
      download(`نسخة-إدارة-العهد-${today()}.json`, data, 'application/json'); toast('تم حفظ النسخة الاحتياطية'); break;
    }
    case 'restore': $('#restore-input').click(); break;
    case 'install': if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; closeSheet(); } break;
    case 'wipe':
      if (!await ask('سيتم مسح كل العهد والمصروفات والصور نهائياً. متأكد؟')) return;
      await dbClear('custodies'); await dbClear('expenses'); await load(); closeSheet(); location.hash = '#home'; render(); toast('تم مسح البيانات'); break;
  }
});
$('#backdrop').addEventListener('click', closeSheet);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') { const v = $('.viewer'); if (v) v.remove(); else if (!$('#sheet').hidden) closeSheet(); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-action="pick-photo"]')) { e.preventDefault(); $('#photo-input').click(); }
});

document.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.matches('[data-action="switch-custody"]')) { S.activeId = t.value; LS.set('activeId', t.value); render(); return; }
  if (t.matches('[data-action="analysis-scope"]')) {
    if (t.value === '__all') S.analysisScope = '__all'; else { S.analysisScope = null; S.activeId = t.value; LS.set('activeId', t.value); }
    render(); return;
  }
  if (t.id === 'photo-input' && t.files[0]) {
    try { pendingPhoto = await compressImage(t.files[0]); renderPhotoBox(); }
    catch (e) { toast('تعذّر قراءة الصورة — جرّب صورة أخرى'); }
    t.value = ''; return;
  }
  if (t.id === 'restore-input' && t.files[0]) {
    try {
      const data = JSON.parse(await t.files[0].text());
      if (data.app !== 'custody-app' || !Array.isArray(data.custodies)) throw new Error('bad');
      if (!await ask(`استرجاع ${data.custodies.length} عهدة و${data.expenses.length} مصروف؟ سيتم استبدال البيانات الحالية.`)) return;
      await dbClear('custodies'); await dbClear('expenses');
      for (const c of data.custodies) await dbPut('custodies', c);
      for (const e of data.expenses || []) await dbPut('expenses', e);
      if (data.currency) { S.currency = data.currency; LS.set('currency', data.currency); }
      await load(); closeSheet(); render(); toast('تم استرجاع البيانات ✔');
    } catch (e) { toast('الملف غير صالح'); }
    t.value = '';
  }
});
document.addEventListener('input', ev => {
  if (ev.target.id === 'q') { S.filter.q = ev.target.value; renderExpList(); }
});

document.addEventListener('submit', async ev => {
  const f = ev.target.closest('form[data-form]'); if (!f) return;
  ev.preventDefault();
  const d = Object.fromEntries(new FormData(f)); const id = f.dataset.id;
  switch (f.dataset.form) {
    case 'custody': {
      const old = id ? custodyById(id) : null;
      const c = { ...(old || { id: uid(), status: 'open', topups: [], createdAt: new Date().toISOString() }), title: d.title.trim(), amount: +d.amount, date: d.date, note: d.note.trim() };
      await dbPut('custodies', c); if (!old) { S.activeId = c.id; LS.set('activeId', c.id); }
      await load(); closeSheet(); if (!old) location.hash = '#home'; render(); toast(old ? 'تم حفظ التعديلات' : 'تم إنشاء العهدة ✔'); break;
    }
    case 'topup': {
      const c = custodyById(id); c.topups = c.topups || [];
      c.topups.push({ id: uid(), amount: +d.amount, date: d.date, note: d.note.trim() });
      await dbPut('custodies', c); await load(); closeSheet(); render(); toast(`تمت إضافة ${money(d.amount)}`); break;
    }
    case 'expense': {
      const old = id ? S.expenses.find(e => e.id === id) : null;
      const e = { ...(old || { id: uid(), createdAt: new Date().toISOString() }), amount: +d.amount, category: d.category || 'other', desc: d.desc.trim(), date: d.date, vendor: d.vendor.trim(), custodyId: d.custodyId, photo: pendingPhoto };
      await dbPut('expenses', e); pendingPhoto = null; await load(); closeSheet(); render();
      const c = custodyById(e.custodyId); const reopened = await syncStatus(c); const rem = balance(c);
      if (reopened) render();
      toast(reopened ? 'تم الحفظ، والعهدة اتفتحت تاني لأن الرصيد اتغير' : old ? 'تم حفظ التعديلات' : `تم الحفظ ✔ ${rem >= 0 ? 'المتبقي' : 'المستحق لك'} ${fmt(Math.abs(rem))} ${S.currency}`); break;
    }
    case 'settleop': {
      const c = custodyById(id); const type = f.dataset.type; const amt = Math.round(+d.amount * 100) / 100;
      const max = type === 'return' ? balance(c) : -balance(c);
      if (!(amt > 0) || amt > max + 0.004) { toast(`المبلغ أكبر من ${type === 'return' ? 'المتبقي معاك' : 'المستحق لك'} (${fmt(max)})`); return; }
      c.settlements = c.settlements || [];
      c.settlements.push({ id: uid(), type, amount: amt, date: d.date, note: d.note.trim() });
      const done = isZero(balance(c));
      if (done) { c.status = 'settled'; c.settledAt = d.date; }
      await dbPut('custodies', c); await load(); closeSheet(); render();
      toast(done ? (type === 'return' ? `تم رد ${fmt(amt)} ${S.currency} والعهدة اتقفلت ✔` : `تم استلام ${fmt(amt)} ${S.currency} والعهدة اتقفلت ✔`)
        : `تم التسجيل. الباقي ${fmt(Math.abs(balance(c)))} ${S.currency}`); break;
    }
    case 'currency':
      S.currency = (d.currency || '').trim() || 'ج.م'; LS.set('currency', S.currency); closeSheet(); render(); toast('تم حفظ العملة'); break;
  }
});

/* ================= PWA ================= */
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme(LS.get('theme')));

/* ================= Boot ================= */
(async function init() {
  applyTheme(LS.get('theme'));
  try { db = await openDB(); await load(); }
  catch (e) { view().innerHTML = `<div class="card"><div class="empty">تعذّر فتح قاعدة البيانات على هذا المتصفح.</div></div>`; return; }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  render();
})();

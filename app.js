'use strict';

/* ---------- helpers ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const AR_DAYS = ['الأحد', 'الاتنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

const STATUSES = [
  { k: 'todo', label: 'لم تبدأ' },
  { k: 'wip', label: 'جارية' },
  { k: 'done', label: 'خلصت' },
  { k: 'hold', label: 'متوقفة' }
];
const stLabel = (k) => (STATUSES.find((s) => s.k === k) || STATUSES[0]).label;

function ymd(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function parseYmd(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
function fmtDate(s) { if (!s) return 'بدون تاريخ'; const d = parseYmd(s); return `${d.getDate()} ${AR_MONTHS[d.getMonth()]}`; }
function fmtFull(d = new Date()) { return `${AR_DAYS[d.getDay()]} ${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`; }
function dayDiff(a, b) { return Math.round((parseYmd(a) - parseYmd(b)) / 86400000); }

/* ---------- storage ---------- */
const DB_NAME = 'warsha';
let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('orders')) d.createObjectStore('orders', { keyPath: 'id', autoIncrement: true });
        if (!d.objectStoreNames.contains('log')) d.createObjectStore('log', { keyPath: 'id', autoIncrement: true });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  }
  return dbp;
}
async function dbGetAll(store) {
  const d = await db();
  return new Promise((res, rej) => {
    const r = d.transaction(store).objectStore(store).getAll();
    r.onsuccess = () => res(r.result || []);
    r.onerror = () => rej(r.error);
  });
}
async function dbPut(store, val) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, 'readwrite');
    const r = t.objectStore(store).put(val);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbDel(store, id) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, 'readwrite');
    t.objectStore(store).delete(id);
    t.oncomplete = () => res(true);
    t.onerror = () => rej(t.error);
  });
}
async function dbClear(store) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, 'readwrite');
    t.objectStore(store).clear();
    t.oncomplete = () => res(true);
    t.onerror = () => rej(t.error);
  });
}

const SKEY = 'warsha.settings';
function getSettings() {
  try { return Object.assign({ streak: 0, lastDate: '', practice: null, checklist: {} }, JSON.parse(localStorage.getItem(SKEY) || '{}')); }
  catch (e) { return { streak: 0, lastDate: '', practice: null, checklist: {} }; }
}
function saveSettings(s) { try { localStorage.setItem(SKEY, JSON.stringify(s)); } catch (e) {} }

/* ---------- state ---------- */
const state = {
  tab: 'home',
  orders: [],
  log: [],
  orderFilter: 'all',
  orderQ: '',
  logQ: '',
  refView: null,
  refQ: '',
  photoBlob: null,
  photoUrl: null,
  editing: null,
  deferredPrompt: null
};
const urlCache = new Map();
function photoUrlFor(o) {
  if (!o.photo) return null;
  if (urlCache.has(o.id)) return urlCache.get(o.id);
  const u = URL.createObjectURL(o.photo);
  urlCache.set(o.id, u);
  return u;
}

/* ---------- toast ---------- */
let toastT = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- status helpers ---------- */
function dueInfo(o) {
  if (!o.due || o.status === 'done') return { text: '', cls: '' };
  const diff = dayDiff(o.due, ymd());
  if (diff < 0) return { text: `متأخر ${Math.abs(diff)} يوم`, cls: 'late' };
  if (diff === 0) return { text: 'مستحق النهاردة', cls: 'today' };
  if (diff === 1) return { text: 'بكرة', cls: '' };
  return { text: `باقي ${diff} يوم`, cls: '' };
}

/* ---------- render: tab bar ---------- */
const TABS = [
  { k: 'home', label: 'النهاردة', icon: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/>' },
  { k: 'orders', label: 'الأوامر', icon: '<path d="M4 5h16v14H4z"/><path d="M8 9h8M8 13h8M8 17h5"/>' },
  { k: 'log', label: 'السجل', icon: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>' },
  { k: 'practice', label: 'تدريب', icon: '<path d="M12 3v3M12 18v3M4.2 7.2l2.1 2.1M17.7 14.7l2.1 2.1M3 12h3M18 12h3M4.2 16.8l2.1-2.1M17.7 9.3l2.1-2.1"/><circle cx="12" cy="12" r="3.2"/>' },
  { k: 'ref', label: 'المرجع', icon: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H19v3H6.5A2.5 2.5 0 0 1 4 20.5z"/>' }
];
function renderTabs() {
  $('#tabbar').innerHTML = TABS.map((t) => `
    <button data-act="tab" data-tab="${t.k}" class="${state.tab === t.k ? 'on' : ''}" aria-label="${t.label}">
      <svg viewBox="0 0 24 24">${t.icon}</svg><span>${t.label}</span>
    </button>`).join('');
}

/* ---------- render: order row ---------- */
function orderRow(o) {
  const u = photoUrlFor(o);
  const d = dueInfo(o);
  return `
  <div class="card tap order" data-act="open-order" data-id="${o.id}">
    <div class="thumb">${u ? `<img src="${u}" alt="">` : '📷'}</div>
    <div class="body">
      <div class="num">${esc(o.num || 'بدون رقم')}</div>
      <div class="meta">${esc(o.block || 'بدون بلوك')}${o.received ? ' · استلام ' + fmtDate(o.received) : ''}</div>
      <div class="row2">
        <button class="chip s-${o.status}" data-act="status" data-id="${o.id}">${stLabel(o.status)}</button>
        ${o.due ? `<span class="due ${d.cls}">تسليم ${fmtDate(o.due)}${d.text ? ' · ' + d.text : ''}</span>` : ''}
      </div>
    </div>
  </div>`;
}

/* ---------- render: home ---------- */
function renderHome() {
  const open = state.orders.filter((o) => o.status !== 'done');
  const dueSoon = open.filter((o) => o.due && dayDiff(o.due, ymd()) <= 0)
    .sort((a, b) => (a.due < b.due ? -1 : 1));
  const sortedOpen = open.slice().sort((a, b) => {
    const da = a.due || '9999-99-99', db2 = b.due || '9999-99-99';
    return da < db2 ? -1 : da > db2 ? 1 : 0;
  });

  return `
  <div class="top">
    <div class="top-row">
      <div class="grow"><h1>شغل النهاردة</h1><div class="date">${fmtFull()}</div></div>
      <button class="iconbtn" data-act="settings" aria-label="الإعدادات">⚙</button>
    </div>
  </div>

  <div class="actions">
    <button class="bigbtn" data-act="new-order"><span class="ic">＋</span>أمر شغل</button>
    <button class="bigbtn alt" data-act="new-log"><span class="ic">✎</span>سجّل حاجة</button>
  </div>

  ${dueSoon.length ? `
    <div class="sect"><h2>مستحق أو متأخر (${dueSoon.length})</h2></div>
    ${dueSoon.slice(0, 3).map(orderRow).join('')}
  ` : ''}

  <div class="sect">
    <h2>شغل مفتوح (${open.length})</h2>
    ${open.length > 4 ? `<button class="link" data-act="tab" data-tab="orders">شوف الكل</button>` : ''}
  </div>
  ${open.length ? sortedOpen.slice(0, 4).map(orderRow).join('') : `
    <div class="empty"><span class="big">🗂️</span>مفيش أوامر مفتوحة.<br>ابدأ بأمر شغل جديد.</div>`}

  <p class="tiny muted" style="margin-top:20px;text-align:center">بياناتك محفوظة على الموبايل ده بس. النسخة الاحتياطية من الإعدادات</p>`;
}

/* ---------- render: orders ---------- */
function filteredOrders() {
  const q = state.orderQ.trim().toLowerCase();
  return state.orders.filter((o) => {
    if (state.orderFilter !== 'all' && o.status !== state.orderFilter) return false;
    if (!q) return true;
    return [o.num, o.block, o.notes].join(' ').toLowerCase().includes(q);
  }).sort((a, b) => (b.id || 0) - (a.id || 0));
}
function orderListHtml() {
  const list = filteredOrders();
  if (!list.length) {
    return `<div class="empty"><span class="big">🔍</span>مفيش نتايج.<br>جرّب فلتر تاني أو أضف أمر جديد.</div>`;
  }
  return list.map(orderRow).join('');
}
function renderOrders() {
  return `
  <div class="top">
    <div class="top-row">
      <div class="grow"><h1>أوامر الشغل</h1><div class="date">${state.orders.length} أمر · ${state.orders.filter((o) => o.status !== 'done').length} مفتوح</div></div>
    </div>
    <div class="search"><span class="ic">🔍</span><input id="orderSearch" type="search" placeholder="ابحث برقم الأمر أو البلوك" value="${esc(state.orderQ)}"></div>
    <div class="filters">
      <button class="fbtn ${state.orderFilter === 'all' ? 'on' : ''}" data-act="ofilter" data-f="all">الكل</button>
      ${STATUSES.map((s) => `<button class="fbtn ${state.orderFilter === s.k ? 'on' : ''}" data-act="ofilter" data-f="${s.k}">${s.label}</button>`).join('')}
    </div>
  </div>
  <div id="orderList">${orderListHtml()}</div>
  <button class="fab" data-act="new-order" aria-label="أمر شغل جديد">＋</button>`;
}

/* ---------- render: log ---------- */
function filteredLog() {
  const q = state.logQ.trim().toLowerCase();
  return state.log.filter((e) => {
    if (!q) return true;
    return [e.about, e.problem, e.action, e.result].join(' ').toLowerCase().includes(q);
  }).sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.id - a.id));
}
function logListHtml() {
  const list = filteredLog();
  if (!list.length) return `<div class="empty"><span class="big">📝</span>السجل فاضي.<br>سجّل أول حاجة حصلت النهاردة.</div>`;
  return list.map((e) => `
    <div class="card logitem tap" data-act="open-log" data-id="${e.id}">
      <div class="head">
        <span class="about">${esc(e.about)}</span>
        <span class="dt">${fmtDate(e.date)}</span>
      </div>
      ${e.problem ? `<div class="kv"><b>المشكلة</b>${esc(e.problem)}</div>` : ''}
      ${e.action ? `<div class="kv"><b>اللي عملته</b>${esc(e.action)}</div>` : ''}
      ${e.result ? `<div class="kv"><b>النتيجة</b>${esc(e.result)}</div>` : ''}
    </div>`).join('');
}
function renderLog() {
  return `
  <div class="top">
    <div class="top-row">
      <div class="grow"><h1>السجل</h1><div class="date">${state.log.length} مدخل</div></div>
      <button class="iconbtn" data-act="export-log" aria-label="تصدير">⤓</button>
    </div>
    <div class="search"><span class="ic">🔍</span><input id="logSearch" type="search" placeholder="ابحث في السجل" value="${esc(state.logQ)}"></div>
  </div>
  <div id="logList">${logListHtml()}</div>
  <button class="fab" data-act="new-log" aria-label="سجّل حاجة">＋</button>`;
}

/* ---------- practice ---------- */
function seededPick(dateKey, n) {
  let seed = 0;
  for (const ch of dateKey) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const idx = QUIZ.map((_, i) => i);
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, n);
}
function practiceToday() {
  const s = getSettings();
  const key = ymd();
  if (!s.practice || s.practice.date !== key) {
    s.practice = { date: key, ids: seededPick(key, 5), revealed: {}, done: false };
    saveSettings(s);
  }
  return s.practice;
}
function renderPractice() {
  const s = getSettings();
  const p = practiceToday();
  const answered = Object.keys(p.revealed || {}).length;
  const qs = p.ids.map((i) => QUIZ[i]);

  return `
  <div class="top"><div class="top-row"><div class="grow"><h1>تدريب النهاردة</h1><div class="date">5 أسئلة من المرجع</div></div></div></div>

  <div class="streak">
    <div class="big">${s.streak || 0}</div>
    <div>
      <div style="font-weight:700">${s.streak ? 'يوم متواصل' : 'ابدأ السلسلة'}</div>
      <div class="small muted">${answered >= 5 ? 'خلصت الخمسة النهاردة ✅' : `${answered} من 5 اتجاوبوا`}</div>
    </div>
  </div>
  <div class="pbar"><i style="width:${(answered / 5) * 100}%"></i></div>

  ${qs.map((q, i) => {
    const id = p.ids[i];
    const shown = !!(p.revealed || {})[id];
    return `
    <div class="qcard ${shown ? 'done' : ''}">
      <div class="q">${esc(q.q)}</div>
      ${shown ? `
        <div class="a">
          <div class="ans">${esc(q.a)}</div>
          <div class="exp">${esc(q.e)}</div>
        </div>` : `
        <button class="btn ghost" style="margin-top:12px" data-act="reveal" data-id="${id}">شوف الإجابة</button>`}
    </div>`;
  }).join('')}

  <p class="tiny muted" style="text-align:center;margin-top:16px">الأسئلة بتتغير كل يوم. ذاكر المرجع لو حاجة وقفت معاك.</p>`;
}
function checkPracticeComplete() {
  const s = getSettings();
  const p = practiceToday();
  const answered = Object.keys(p.revealed || {}).length;
  if (answered >= 5 && !p.done) {
    p.done = true;
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (s.lastDate === ymd(y)) s.streak = (s.streak || 0) + 1;
    else if (s.lastDate !== ymd()) s.streak = 1;
    s.lastDate = ymd();
    saveSettings(s);
    toast('خلصت تدريب النهاردة 🔥');
  }
}

/* ---------- reference ---------- */
function renderRef() {
  if (state.refView) return renderRefSub();
  return `
  <div class="top"><div class="top-row"><div class="grow"><h1>المرجع</h1><div class="date">لحام وفحص غير إتلافي · BV</div></div></div></div>
  <div class="refnav">
    <button data-act="ref" data-v="symbols"><span class="ic">⌖</span>رموز اللحام</button>
    <button data-act="ref" data-v="glossary"><span class="ic">📖</span>المسرد عربي-إنجليزي</button>
    <button data-act="ref" data-v="lessons"><span class="ic">📚</span>الدروس العشرة</button>
    <button data-act="ref" data-v="ndt"><span class="ic">◉</span>الفحص غير الإتلافي</button>
    <button data-act="ref" data-v="positions"><span class="ic">⟂</span>أوضاع اللحام</button>
    <button data-act="ref" data-v="checklist"><span class="ic">☑</span>قائمة الاستلام</button>
  </div>
  <div class="card">
    <h3 style="margin-bottom:8px">خريطة المراجع</h3>
    ${REFMAP.map(([t, r]) => `<div class="small" style="display:flex;gap:8px;padding:6px 0;border-bottom:1px solid var(--line)"><span style="flex:1">${esc(t)}</span><span class="muted" style="direction:ltr;font-family:monospace;font-size:11px;text-align:left">${esc(r)}</span></div>`).join('')}
  </div>
  <p class="tiny muted" style="text-align:center;margin-top:14px">مرجع تدريبي مبني على NR 467 · NR 216 · NR 476 · IACS Rec.47. القرار الملزم دايمًا نص القاعدة وأي موافقة مكتوبة من المفتش.</p>`;
}
function renderRefSub() {
  const v = state.refView;
  let body = '';
  let title = '';

  if (v === 'symbols') {
    title = 'رموز اللحام';
    body = `<p class="small muted">ISO 2553: خط مرجعي، سهم يشير لخط اللحام، الرمز فوق الخط للوجه المقابل وتحته للوجه القريب، والمقاسات على جنب الرمز.</p>
      <div class="symgrid">${SYMBOLS.map((s) => `
        <div class="sym">${s.svg}<div class="nm">${esc(s.ar)}</div><div class="en">${esc(s.en)}</div><div class="ds">${esc(s.d)}</div></div>`).join('')}</div>`;
  } else if (v === 'glossary') {
    title = 'المسرد';
    body = `<div class="search" style="margin-bottom:14px"><span class="ic">🔍</span><input id="refSearch" type="search" placeholder="ابحث في المصطلحات" value="${esc(state.refQ)}"></div>
      <div class="gloss" id="glossList">${glossHtml()}</div>`;
  } else if (v === 'lessons') {
    title = 'الدروس العشرة';
    body = LESSONS.map((l) => `
      <div class="card lesson">
        <div class="tiny muted">الدرس ${l.n}</div>
        <h3>${esc(l.title)}</h3>
        ${l.body}
      </div>`).join('');
  } else if (v === 'ndt') {
    title = 'الفحص غير الإتلافي';
    body = `
      <div class="card lesson">
        <h3>الطرق وحدودها</h3>
        <table class="tb">
          <tr><th>الطريقة</th><th>بتكشف</th><th>حدودها</th></tr>
          <tr><td>VT بصري</td><td>شكل اللحام، الحز، التحدب، عدم الاستواء، القطع بالقوس، المسام السطحية، الشروخ المفتوحة</td><td>سطح نظيف وإضاءة كافية. بيجري لكل اللحامات بكامل طولها</td></tr>
          <tr><td>PT سوائل نافذة</td><td>عيوب سطحية مفتوحة في كل المواد</td><td>5 إلى 50°C. ما بتكشفش الداخلي أو المغلق</td></tr>
          <tr><td>MT جزيئات مغناطيسية</td><td>عيوب سطحية وقريبة من السطح في المواد المغناطيسية</td><td>للفولاذ فقط. تُفضّل في T والزوايا وفحص الجذور بعد التجويف</td></tr>
          <tr><td>RT راديوغرافي</td><td>العيوب الحجمية: مسامية، خبث، حرق كامل، عدم نفاذ</td><td>أضعف في المستوي (الشروخ، عدم الاندماج). 300 mm لكل نقطة عادة</td></tr>
          <tr><td>UT موجات فوق صوتية</td><td>العيوب المستوية: عدم اندماج، شروخ، تمزق صفحي</td><td>سطح مستوٍ ومشغّل مؤهل. أقوى في المستوي</td></tr>
        </table>
        <h3>ماذا تفحص بأي طريقة</h3>
        <table class="tb">
          <tr><th>الوصلة</th><th>السمك</th><th>الطرق</th></tr>
          <tr><td>تناكب نفاذ كامل</td><td>أقل من 8 mm</td><td>VT، PT، MT، RT</td></tr>
          <tr><td>تناكب نفاذ كامل</td><td>8 mm وأكثر</td><td>VT، PT، MT، UT، RT</td></tr>
          <tr><td>زاوية / T / صليبية نفاذ كامل</td><td>8 mm وأكثر</td><td>VT، PT، MT، UT، RT (بقيود)</td></tr>
          <tr><td>بدون نفاذ كامل + شرائحي</td><td>كل السماكات</td><td>VT، PT، MT، UT، RT بقيود</td></tr>
        </table>
        <div class="note">حجم الفحص: اللحام + 10 mm على الأقل من كل جانب أو عرض HAZ أيهما أكبر. وخطة الفحص بتقدمها الترسانة لمراجعة الهيئة.</div>
      </div>

      <div class="card lesson">
        <h3>مشوار فحص الراديوغرافي (RT) خطوة بخطوة</h3>
        ${RT_STEPS.map(([n, t, d]) => `
          <div style="display:flex;gap:10px;margin-bottom:12px">
            <div style="flex:0 0 26px;height:26px;border-radius:8px;background:rgba(245,165,36,0.15);color:var(--amber);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:13px">${n}</div>
            <div><div style="font-weight:700;font-size:15px">${esc(t)}</div><div class="small muted">${esc(d)}</div></div>
          </div>`).join('')}
        <div class="note">مستوى القبول في RT حسب ISO 10675-1: القبول 1 لمستوى جودة B، و2 لمستوى C، و3 لمستوى D. وأي مؤشر فوق الحد يتسجل بموضعه ومقاسه.</div>
      </div>`;
  } else if (v === 'positions') {
    title = 'أوضاع اللحام';
    body = `
      <div class="card lesson">
        <h3>تصنيف BV (ISO 6947)</h3>
        <table class="tb"><tr><th>الرمز</th><th>الوضع</th><th>ملاحظة عملية</th></tr>
        ${POSITIONS_ISO.map(([c, n, d]) => `<tr><td class="en">${c}</td><td>${esc(n)}</td><td>${esc(d)}</td></tr>`).join('')}</table>
        <div class="note">الاعتماد في وضع مش بيمنح تلقائيًا الوضع الأصعب. BV بتقول إن الاختبار في وضع معين بيقيّد الاعتماد على الوضع ده، ولتأهيل كل الأوضاع تتلحم عينات لأعلى وأدنى وضع من ناحية حرارة الدخل. جداول NR 476 بتسمح بتوسع محدود: الاختبار في PE بيأهل PA وPC وPE وهكذا.</div>
      </div>
      <div class="card lesson">
        <h3>تصنيف الأنابيب (ASME، المستخدم في الاختبارات)</h3>
        <table class="tb"><tr><th>الرمز</th><th>الوضع</th><th>ملاحظة</th></tr>
        ${POSITIONS_ASME.map(([c, n, d]) => `<tr><td class="en">${c}</td><td>${esc(n)}</td><td>${esc(d)}</td></tr>`).join('')}</table>
        <div class="note">شهادات BV بتتكتب بتصنيف ISO 6947 (PA إلى PG وPH)، و1G إلى 6G تصنيف ASME بيتستخدم كمان في الممارسة والاختبارات. لو الشهادة مكتوبة بتصنيف، لازم تعرف يقابل إيه في التصنيف التاني قبل ما تسند اللحام.</div>
      </div>`;
  } else if (v === 'checklist') {
    title = 'قائمة الاستلام';
    const s = getSettings();
    const chk = s.checklist || {};
    body = CHECKLIST.map((g) => `
      <h3 style="margin:16px 0 10px;color:var(--amber)">${esc(g.g)}</h3>
      <ul class="checklist">${g.items.map((it, i) => {
        const k = `${g.g}|${i}`;
        return `<li class="${chk[k] ? 'checked' : ''}" data-act="check" data-k="${esc(k)}"><span class="box"></span><span>${esc(it)}</span></li>`;
      }).join('')}</ul>`).join('');
  }

  return `
  <div class="top">
    <button class="backbtn" data-act="ref-back">→ المرجع</button>
    <h1 style="margin-top:2px">${esc(title)}</h1>
  </div>
  ${body}`;
}
function glossHtml() {
  const q = state.refQ.trim().toLowerCase();
  const list = q ? GLOSSARY.filter((g) => (g.en + ' ' + g.ar + ' ' + g.d).toLowerCase().includes(q)) : GLOSSARY;
  if (!list.length) return `<div class="empty">مفيش مصطلح بالاسم ده.</div>`;
  return list.map((g) => `
    <div class="gitem"><div class="en">${esc(g.en)}</div><div class="ar">${esc(g.ar)}</div><div class="ds">${esc(g.d)}</div></div>`).join('');
}

/* ---------- render root ---------- */
function render() {
  renderTabs();
  const main = $('#main');
  if (state.tab === 'home') main.innerHTML = renderHome();
  else if (state.tab === 'orders') { main.innerHTML = renderOrders(); attachSearch(); }
  else if (state.tab === 'log') { main.innerHTML = renderLog(); attachSearch(); }
  else if (state.tab === 'practice') main.innerHTML = renderPractice();
  else if (state.tab === 'ref') { main.innerHTML = renderRef(); attachRefSearch(); }
  window.scrollTo({ top: 0 });
}
function attachSearch() {
  const os = $('#orderSearch');
  if (os) os.addEventListener('input', () => {
    state.orderQ = os.value;
    $('#orderList').innerHTML = orderListHtml();
  });
  const ls = $('#logSearch');
  if (ls) ls.addEventListener('input', () => {
    state.logQ = ls.value;
    $('#logList').innerHTML = logListHtml();
  });
}
function attachRefSearch() {
  const rs = $('#refSearch');
  if (rs) rs.addEventListener('input', () => {
    state.refQ = rs.value;
    $('#glossList').innerHTML = glossHtml();
  });
}

/* ---------- sheet ---------- */
function openSheet(html) {
  const s = $('#sheet');
  s.innerHTML = `<div class="panel"><div class="grab"></div>${html}</div>`;
  s.hidden = false;
  document.body.style.overflow = 'hidden';
}
function closeSheet() {
  const s = $('#sheet');
  s.hidden = true;
  s.innerHTML = '';
  document.body.style.overflow = '';
  if (state.photoUrl) { URL.revokeObjectURL(state.photoUrl); state.photoUrl = null; }
  state.photoBlob = null;
  state.editing = null;
}

/* ---------- order form ---------- */
function openOrderForm(order) {
  state.editing = order || null;
  state.photoBlob = order && order.photo ? order.photo : null;
  state.photoUrl = state.photoBlob ? URL.createObjectURL(state.photoBlob) : null;
  const o = order || { status: 'todo', received: ymd(), due: '' };
  openSheet(`
    <h2>${order ? 'تعديل أمر شغل' : 'أمر شغل جديد'}</h2>
    <div class="photo-pick">
      <div class="pv" id="pv">${state.photoUrl ? `<img src="${state.photoUrl}" alt="">` : '📷'}</div>
      <div class="pbtns">
        <button data-act="pick-photo" data-cam="1">صوّر بالكاميرا</button>
        <button data-act="pick-photo" data-cam="0">اختار من المعرض</button>
      </div>
    </div>
    <input type="file" id="photoInput" accept="image/*" hidden>
    <label class="field"><span>رقم الأمر *</span><input id="f-num" type="text" inputmode="text" value="${esc(o.num || '')}" placeholder="مثال: 128/2026"></label>
    <label class="field"><span>البلوك أو الشغل</span><input id="f-block" type="text" value="${esc(o.block || '')}" placeholder="مثال: بلوك 12 · جانب يمين"></label>
    <label class="field"><span>تاريخ الاستلام</span><input id="f-received" type="date" value="${esc(o.received || ymd())}"></label>
    <label class="field"><span>تاريخ التسليم</span><input id="f-due" type="date" value="${esc(o.due || '')}"></label>
    <label class="field"><span>الحالة</span>
      <div class="seg">
        ${STATUSES.map((s) => `<label><input type="radio" name="st" value="${s.k}" ${o.status === s.k ? 'checked' : ''}><span>${s.label}</span></label>`).join('')}
      </div>
    </label>
    <label class="field"><span>ملاحظات</span><textarea id="f-notes" placeholder="أي حاجة مهمة: سمك، لحام معين، ملاحظة من المفتش">${esc(o.notes || '')}</textarea></label>
    <button class="btn" data-act="save-order">${order ? 'حفظ التعديل' : 'حفظ الأمر'}</button>
    ${order ? `<button class="btn danger" style="margin-top:10px" data-act="delete-order" data-id="${order.id}">حذف الأمر</button>` : ''}
    <button class="btn ghost" style="margin-top:10px" data-act="close-sheet">إلغاء</button>
  `);
  const pi = $('#photoInput');
  pi.addEventListener('change', async () => {
    const f = pi.files && pi.files[0];
    if (!f) return;
    try {
      const blob = await compressImage(f);
      state.photoBlob = blob;
      if (state.photoUrl) URL.revokeObjectURL(state.photoUrl);
      state.photoUrl = URL.createObjectURL(blob);
      $('#pv').innerHTML = `<img src="${state.photoUrl}" alt="">`;
    } catch (e) { toast('مش قادر أقرأ الصورة'); }
  });
}
function compressImage(file, max = 1280, q = 0.78) {
  return new Promise((res, rej) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob((b) => { URL.revokeObjectURL(url); res(b || file); }, 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('img')); };
    img.src = url;
  });
}
async function saveOrder() {
  const wasEdit = !!state.editing;
  const num = $('#f-num').value.trim();
  const block = $('#f-block').value.trim();
  if (!num && !block) { toast('اكتب رقم الأمر أو البلوك'); return; }
  const st = ($('input[name="st"]:checked') || {}).value || 'todo';
  const o = state.editing ? Object.assign({}, state.editing) : { created: Date.now() };
  o.num = num;
  o.block = block;
  o.received = $('#f-received').value || ymd();
  o.due = $('#f-due').value || '';
  o.status = st;
  o.notes = $('#f-notes').value.trim();
  if (state.photoBlob) o.photo = state.photoBlob;
  else if (!state.editing) delete o.photo;
  if (state.editing && !state.photoBlob) { delete o.photo; if (urlCache.has(o.id)) { URL.revokeObjectURL(urlCache.get(o.id)); urlCache.delete(o.id); } }
  const id = await dbPut('orders', o);
  if (!state.editing) o.id = id;
  closeSheet();
  await loadData();
  render();
  toast(wasEdit ? 'اتحفظ' : 'اتضاف أمر الشغل');
}

/* ---------- status sheet ---------- */
function openStatusSheet(id) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  openSheet(`
    <h2>حالة الأمر ${esc(o.num || '')}</h2>
    ${STATUSES.map((s) => `
      <button class="btn ${o.status === s.k ? '' : 'ghost'}" style="margin-bottom:8px" data-act="set-status" data-id="${id}" data-s="${s.k}">
        ${s.label}${o.status === s.k ? ' ✓' : ''}
      </button>`).join('')}
    <button class="btn ghost" style="margin-top:6px" data-act="close-sheet">إلغاء</button>
  `);
}
async function setStatus(id, st) {
  const o = state.orders.find((x) => x.id === id);
  if (!o) return;
  o.status = st;
  await dbPut('orders', o);
  closeSheet();
  await loadData();
  render();
  toast(`الحالة: ${stLabel(st)}`);
}

/* ---------- log form ---------- */
function openLogForm(entry) {
  state.editing = entry || null;
  const e = entry || { date: ymd() };
  openSheet(`
    <h2>${entry ? 'تعديل مدخل' : 'سجّل حاجة'}</h2>
    <label class="field"><span>التاريخ</span><input id="l-date" type="date" value="${esc(e.date || ymd())}"></label>
    <label class="field"><span>عن إيه *</span><input id="l-about" type="text" value="${esc(e.about || '')}" placeholder="مثال: لحام جذر بلوك 12"></label>
    <label class="field"><span>المشكلة</span><textarea id="l-problem" placeholder="إيه اللي حصل أو وقف">${esc(e.problem || '')}</textarea></label>
    <label class="field"><span>اللي عملته</span><textarea id="l-action" placeholder="الخطوة اللي نفذتها">${esc(e.action || '')}</textarea></label>
    <label class="field"><span>النتيجة</span><textarea id="l-result" placeholder="اتحل؟ اتصعد للمفتش؟ اترفض؟">${esc(e.result || '')}</textarea></label>
    <button class="btn" data-act="save-log">${entry ? 'حفظ التعديل' : 'حفظ'}</button>
    ${entry ? `<button class="btn danger" style="margin-top:10px" data-act="delete-log" data-id="${entry.id}">حذف المدخل</button>` : ''}
    <button class="btn ghost" style="margin-top:10px" data-act="close-sheet">إلغاء</button>
  `);
}
async function saveLog() {
  const about = $('#l-about').value.trim();
  if (!about) { toast('اكتب المدخل عن إيه'); return; }
  const e = state.editing ? Object.assign({}, state.editing) : { created: Date.now() };
  e.date = $('#l-date').value || ymd();
  e.about = about;
  e.problem = $('#l-problem').value.trim();
  e.action = $('#l-action').value.trim();
  e.result = $('#l-result').value.trim();
  const wasNew = !state.editing;
  const id = await dbPut('log', e);
  if (wasNew) e.id = id;
  closeSheet();
  await loadData();
  render();
  toast('اتسجل');
}

/* ---------- settings / backup ---------- */
function openSettings() {
  const s = getSettings();
  openSheet(`
    <h2>الإعدادات والنسخ الاحتياطي</h2>
    <div class="card" style="margin-bottom:14px">
      <div style="font-weight:700;margin-bottom:6px">البيانات على الموبايل ده بس</div>
      <div class="small muted">أوامر الشغل والصور والسجل محفوظين جوه المتصفح على الجهاز ده. مفيش حاجة بتطلع على الإنترنت. لو مسحت بيانات المتصفح أو غيّرت الموبايل، هتحتاج نسخة احتياطية.</div>
    </div>
    <div class="small muted" style="margin-bottom:12px">${state.orders.length} أمر شغل · ${state.log.length} مدخل سجل</div>
    ${state.deferredPrompt ? `<button class="btn" data-act="install" style="margin-bottom:10px">ثبّت التطبيق على الشاشة</button>` : ''}
    <button class="btn ghost" data-act="backup">نسخة احتياطية (ملف JSON)</button>
    <button class="btn ghost" style="margin-top:10px" data-act="restore">استرجاع من نسخة</button>
    <button class="btn ghost" style="margin-top:10px" data-act="export-log">تصدير السجل نص</button>
    <button class="btn danger" style="margin-top:16px" data-act="wipe">مسح كل البيانات</button>
    <button class="btn ghost" style="margin-top:10px" data-act="close-sheet">إغلاق</button>
    <p class="tiny muted" style="margin-top:14px">لو مش لاقي زر التثبيت: افتح القائمة في Chrome (⋮) واختار «إضافة إلى الشاشة الرئيسية».</p>
    <input type="file" id="restoreInput" accept="application/json" hidden>
  `);
  const ri = $('#restoreInput');
  ri.addEventListener('change', async () => {
    const f = ri.files && ri.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      await restoreBackup(data);
      closeSheet();
      await loadData();
      render();
      toast('تم الاسترجاع');
    } catch (e) { toast('الملف مش سليم'); }
  });
}
function blobToB64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(',')[1] || '');
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}
function b64ToBlob(b64, type) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: type || 'image/jpeg' });
}
function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: type || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}
async function backup() {
  const orders = [];
  for (const o of state.orders) {
    const c = Object.assign({}, o);
    if (o.photo) c.photo_b64 = await blobToB64(o.photo);
    delete c.photo;
    orders.push(c);
  }
  const data = { app: 'warsha', version: 1, exported: new Date().toISOString(), orders, log: state.log, settings: getSettings() };
  download(`warsha-backup-${ymd()}.json`, JSON.stringify(data), 'application/json');
  toast('النسخة اتنزلت');
}
async function restoreBackup(data) {
  if (!data || !Array.isArray(data.orders)) throw new Error('bad');
  await dbClear('orders');
  await dbClear('log');
  for (const o of data.orders) {
    const c = Object.assign({}, o);
    if (c.photo_b64) { c.photo = b64ToBlob(c.photo_b64); delete c.photo_b64; }
    delete c.id;
    await dbPut('orders', c);
  }
  for (const e of (data.log || [])) { const c = Object.assign({}, e); delete c.id; await dbPut('log', c); }
  if (data.settings) saveSettings(data.settings);
}
function exportLogText() {
  const list = filteredLog().slice().reverse();
  if (!list.length) { toast('السجل فاضي'); return; }
  let out = `سجل ورشة · تصدير ${fmtFull()}\n${'='.repeat(30)}\n\n`;
  for (const e of list) {
    out += `${fmtDate(e.date)}\nعن: ${e.about}\n`;
    if (e.problem) out += `المشكلة: ${e.problem}\n`;
    if (e.action) out += `اللي عملته: ${e.action}\n`;
    if (e.result) out += `النتيجة: ${e.result}\n`;
    out += '\n';
  }
  download(`warsha-log-${ymd()}.txt`, out, 'text/plain;charset=utf-8');
  toast('السجل اتصدّر');
}

/* ---------- data ---------- */
async function loadData() {
  const [orders, log] = await Promise.all([dbGetAll('orders'), dbGetAll('log')]);
  state.orders = orders;
  state.log = log;
}

/* ---------- events ---------- */
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;

  if (act === 'tab') { state.tab = el.dataset.tab; state.refView = null; render(); return; }
  if (act === 'ref') { state.refView = el.dataset.v; state.refQ = ''; render(); return; }
  if (act === 'ref-back') { state.refView = null; render(); return; }
  if (act === 'new-order') { openOrderForm(null); return; }
  if (act === 'new-log') { openLogForm(null); return; }
  if (act === 'open-order') { const o = state.orders.find((x) => x.id === Number(el.dataset.id)); if (o) openOrderForm(o); return; }
  if (act === 'open-log') { const e = state.log.find((x) => x.id === Number(el.dataset.id)); if (e) openLogForm(e); return; }
  if (act === 'status') { ev.stopPropagation(); openStatusSheet(Number(el.dataset.id)); return; }
  if (act === 'set-status') { await setStatus(Number(el.dataset.id), el.dataset.s); return; }
  if (act === 'save-order') { await saveOrder(); return; }
  if (act === 'save-log') { await saveLog(); return; }
  if (act === 'delete-order') {
    if (!confirm('تحذف الأمر ده؟')) return;
    await dbDel('orders', Number(el.dataset.id));
    if (urlCache.has(Number(el.dataset.id))) { URL.revokeObjectURL(urlCache.get(Number(el.dataset.id))); urlCache.delete(Number(el.dataset.id)); }
    closeSheet(); await loadData(); render(); toast('اتحذف'); return;
  }
  if (act === 'delete-log') {
    if (!confirm('تحذف المدخل ده؟')) return;
    await dbDel('log', Number(el.dataset.id));
    closeSheet(); await loadData(); render(); toast('اتحذف'); return;
  }
  if (act === 'close-sheet') { closeSheet(); return; }
  if (act === 'settings') { openSettings(); return; }
  if (act === 'backup') { await backup(); return; }
  if (act === 'restore') { $('#restoreInput') && $('#restoreInput').click(); return; }
  if (act === 'export-log') { exportLogText(); return; }
  if (act === 'wipe') {
    if (!confirm('هيتمسح كل الأوامر والسجل. متأكد؟')) return;
    await dbClear('orders'); await dbClear('log'); saveSettings({});
    closeSheet(); await loadData(); render(); toast('اتمسح كله'); return;
  }
  if (act === 'install') {
    if (state.deferredPrompt) { state.deferredPrompt.prompt(); state.deferredPrompt = null; }
    return;
  }
  if (act === 'pick-photo') {
    const pi = $('#photoInput');
    if (el.dataset.cam === '1') pi.setAttribute('capture', 'environment'); else pi.removeAttribute('capture');
    pi.click();
    return;
  }
  if (act === 'reveal') {
    const s = getSettings();
    const p = practiceToday();
    p.revealed[el.dataset.id] = true;
    s.practice = p;
    saveSettings(s);
    render();
    checkPracticeComplete();
    return;
  }
  if (act === 'check') {
    const s = getSettings();
    s.checklist = s.checklist || {};
    const k = el.dataset.k;
    s.checklist[k] = !s.checklist[k];
    saveSettings(s);
    el.classList.toggle('checked', !!s.checklist[k]);
    return;
  }
  if (act === 'ofilter') {
    state.orderFilter = el.dataset.f;
    render();
    return;
  }
});

$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredPrompt = e;
});

/* ---------- boot ---------- */
(async function boot() {
  try { await loadData(); } catch (e) { state.orders = []; state.log = []; }
  render();
  if ('serviceWorker' in navigator) {
    try { await navigator.serviceWorker.register('sw.js'); } catch (e) {}
  }
})();

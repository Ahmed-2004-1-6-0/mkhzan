const VERSION = 6;
const DEPTS = ['صالة', 'مطبخ', 'بار'];
const UNITS = ['قطعة', 'كيلو', 'جركن', 'كرتونة', 'بكرة', 'لتر', 'علبة', 'كيس'];
let db, S = {items: [], moves: [], people: [], counts: [], log: [], seq: 1, backup: ''}, IMG = {};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const today = () => iso(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const opts = (list, sel) => list.map(v => `<option ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
const item = id => S.items.find(i => i.id === id);
const movesOf = (id, moves = S.moves) => moves.filter(m => m.itemId === id);
const stock = id => replay(movesOf(id));

function toast(msg, err) {
  const t = $('#toast'), d = $('#sheet'); (d.open ? d : document.body).append(t); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block';
  clearTimeout(t.timer); t.timer = setTimeout(() => t.style.display = 'none', err ? 3000 : 1600);
}
const req = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
function openDB() {
  const r = indexedDB.open('makhzan', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('img'); };
  return req(r);
}
// يحفظ البيانات والصور في عملية واحدة
function save(images = {}) {
  return new Promise((ok, no) => {
    const t = db.transaction(['kv', 'img'], 'readwrite');
    t.objectStore('kv').put(S, 'state');
    for (const [k, v] of Object.entries(images)) {
      if (v) { t.objectStore('img').put(v, k); IMG[k] = v; } else { t.objectStore('img').delete(k); delete IMG[k]; }
    }
    t.oncomplete = ok;
    t.onabort = () => { toast('الحفظ فشل، تأكد من مساحة الموبايل', true); no(t.error); };
  });
}
function check(moves, ids) {
  for (const id of ids) {
    const r = replay(movesOf(id, moves));
    if (r.error) { toast(`الرصيد مش كفاية: ${item(id).name} (${r.error.date} - ${TYPES[r.error.type]})`, true); return false; }
  }
  return true;
}

const idleLimit = i => i?.idle || S.idle || 30;
const soonDays = i => i?.soon || S.soon || 90;
const soonDate = i => addDays(today(), soonDays(i));
const dmy = e => e ? e.split('-').reverse().map(Number).join('/') : 'بدون تاريخ';
const daysSince = d => Math.round((Date.parse(today()) - Date.parse(d)) / 864e5);
function idleDays(i, qty) {
  if (qty <= 0) return 0;
  const ms = movesOf(i.id), last = t => ms.filter(m => t.includes(m.type)).map(m => m.date).sort();
  const from = last(['out']).pop() || last(['open', 'in'])[0];
  const n = from ? daysSince(from) : 0;
  return n >= idleLimit(i) ? n : 0;
}
function status(i) {
  const r = stock(i.id), soon = soonDate(i), t = today(), flags = [];
  if (r.qty <= 0) flags.push(['red', 'خلص']);
  else if (i.min != null && r.qty <= i.min) flags.push(['yellow', 'قرب يخلص']);
  for (const b of r.batches) {
    if (!b.exp || b.exp > soon) continue;
    const d = b.exp.split('-').reverse().map(Number).join('/');
    flags.push(b.exp < t ? ['red', `منتهي ${d}`] : ['orange', `ينتهي ${d}`]);
  }
  const idle = idleDays(i, r.qty);
  if (idle) flags.push(['blue', `راكد ${idle} يوم`]);
  return {...r, flags, idle, low: r.qty <= 0 || (i.min != null && r.qty <= i.min), expiring: r.batches.some(b => b.exp && b.exp <= soon)};
}
const cartons = (i, q) => i.per && q >= i.per ? `${Math.floor(q / i.per)} كرتونة${round(q % i.per) ? ` + ${round(q % i.per)}` : ''}` : '';
function itemCard(i, n = 0) {
  const s = status(i), color = ['red', 'orange', 'yellow', 'blue'].find(c => s.flags.some(f => f[0] === c)) || 'green';
  return `<div class="item ${color}" style="--n:${Math.min(n, 12)}"><a href="#item/${esc(i.id)}">
    ${IMG[i.id] ? `<img class="thumb" src="${esc(IMG[i.id])}" alt="">` : `<span class="thumb">${esc([...i.name][0])}</span>`}
    <div class="info"><b class="name">${esc(i.name)}</b>${s.flags.length ? `<div>${s.flags.map(f => `<span class="badge ${f[0]}">${esc(f[1])}</span>`).join('')}</div>` : ''}</div>
    <div class="amount"><b>${s.qty}</b><small>${esc(i.unit)}</small></div></a>
    <div class="acts"><button data-q="out" data-id="${esc(i.id)}" aria-label="صرف">−</button><button class="plus" data-q="in" data-id="${esc(i.id)}" aria-label="استلام">+</button></div></div>`;
}
const MODES = [['list', 'قائمة'], ['compact', 'مضغوط'], ['grid', 'شبكة']];
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch {} return null; };
const mode = () => MODES.some(m => m[0] === pref('mode')) ? pref('mode') : 'list';
const listHTML = (items, empty) => items.length ? `<div class="list ${mode()}">${items.map(itemCard).join('')}</div>` : `<p class="muted empty">${empty}</p>`;
const ICONS = {list: '☰', compact: '≡', grid: '▦'};
const modeBar = () => `<div class="seg">${MODES.map(([k, t]) => `<button type="button" data-mode="${k}" aria-label="${t}" title="${t}" class="${k === mode() ? 'on' : ''}">${ICONS[k]}</button>`).join('')}</div>`;

// تحقق وحفظ حركات جديدة (من الصفحة أو النافذة السريعة)
async function addMoves(type, lines, meta) {
  const {date, dept, person, note} = meta, needDept = type === 'out' || type === 'retIn';
  if (!date || date > today()) return toast('راجع التاريخ', true);
  if (needDept && (!dept || !person)) return toast('اختار القسم واكتب الاسم', true);
  const add = [], pers = []; let seq = S.seq;
  for (const l of lines) {
    const i = l.item;
    if (!i) return toast('اختار الصنف من القائمة', true);
    let q = num(l.qty);
    if (!(q > 0)) return toast(`اكتب الكمية: ${i.name}`, true);
    if (l.mode === 'c') {
      const per = num(l.per);
      if (!(per > 0)) return toast(`الكرتونة فيها كام؟ ${i.name}`, true);
      q = round(q * per); if (!i.per) pers.push([i, per]);
    }
    add.push({id: uid() + add.length, seq: seq++, itemId: i.id, type, qty: q, date, exp: l.exp || '', dept: needDept ? dept : '', person: needDept ? person : '', note: note || ''});
  }
  const next = [...S.moves, ...add];
  if (!check(next, new Set(add.map(m => m.itemId)))) return;
  S.moves = next; S.seq = seq; pers.forEach(([i, p]) => i.per = p);
  if (needDept && !S.people.includes(person)) S.people.push(person);
  await save(); toast('اتسجل ✅'); return true;
}

function quick(type, id) {
  const i = item(id), out = type === 'out', d = $('#sheet');
  document.body.append($('#toast'));
  d.innerHTML = `<form method="dialog" novalidate><div class="grab"></div>
    <h2>${TYPES[type]} · ${esc(i.name)}</h2><p class="muted">الرصيد: ${stock(id).qty} ${esc(i.unit)}</p>
    <div class="row"><input id="sq" class="grow" inputmode="decimal" placeholder="الكمية" aria-label="الكمية">
    <select id="sm" aria-label="طريقة العد" style="width:40%"><option value="u">${esc(i.unit)}</option><option value="c">كرتونة</option></select></div>
    <input id="sper" inputmode="decimal" placeholder="العدد في الكرتونة" aria-label="العدد في الكرتونة" value="${i.per ?? ''}" hidden>
    ${out ? `<div class="chips">${DEPTS.map(x => `<label><input type="radio" name="dept" value="${x}"><span>${x}</span></label>`).join('')}</div>
    <input id="sp" placeholder="اسم المستلم" aria-label="اسم المستلم" autocomplete="off">`
    : '<label>تاريخ الانتهاء</label><input type="date" id="se"><div id="extra"></div><button type="button" class="alt small" id="sadd">+ تاريخ تاني</button>'}
    <label>التاريخ</label><input type="date" id="sd" value="${today()}" max="${today()}">
    <div class="row"><button type="button" class="grow" id="sok">حفظ</button><button class="alt">إلغاء</button></div></form>`;
  if ($('#sadd')) $('#sadd').onclick = () => $('#extra').insertAdjacentHTML('beforeend', dateRow());
  if ($('#sp')) suggest($('#sp'), () => S.people);
  $('#sm').onchange = e => $('#sper').hidden = e.target.value !== 'c';
  const submit = async () => {
    $('#sok').disabled = true;
    const base = {item: i, mode: $('#sm').value, per: $('#sper').value};
    const more = $$('.drow', d).map(r => ({...base, qty: $('.dq', r).value, exp: $('.de', r).value})).filter(l => l.qty.trim() || l.exp);
    const ok = await addMoves(type, [{...base, qty: $('#sq').value, exp: $('#se')?.value}, ...more],
      {date: $('#sd').value, dept: $('input[name=dept]:checked', d)?.value, person: $('#sp')?.value.trim()});
    if (ok) { d.close(); render(true); } else $('#sok').disabled = false;
  };
  $('#sok').onclick = submit;
  $('form', d).onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); submit(); } };
  d.showModal();
}
document.addEventListener('click', e => {
  const q = e.target.closest('[data-q]'), m = e.target.closest('[data-mode]');
  if (q) quick(q.dataset.q, q.dataset.id);
  if (m) { pref('mode', m.dataset.mode); render(true); }
  if (e.target.id === 'sheet') e.target.close();
  if (e.target.closest('#theme')) { const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; pref('theme', t); setTheme(t); }
});
function setTheme(t) {
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
  $('meta[name=theme-color]').content = t === 'light' ? '#eef4f1' : '#10151f';
}

// داخل تطبيق الأندرويد الملفات بتتحفظ وتتشارك بدل التنزيل
const native = !!window.Capacitor?.isNativePlatform?.();
async function shareFile(name, data, text) {
  try {
    const {Filesystem, Share} = window.Capacitor.Plugins;
    toast('بجهز الملف...');
    const {uri} = await Filesystem.writeFile({path: name, data, directory: 'CACHE', ...(text ? {encoding: 'utf8'} : {})});
    await Share.share({title: name, files: [uri]});
    return true;
  } catch (e) {
    toast(/cancel/i.test(e?.message) ? 'المشاركة اتلغت' : `الملف ماتبعتش: ${e?.message || e}`, true);
    return false;
  }
}

const normAr = s => String(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
// قائمة اقتراحات تحت الخانة (بديل datalist اللي بتبوظ في التطبيق)
function suggest(inp, getList) {
  const box = document.createElement('div'); box.className = 'sugg'; box.hidden = true;
  inp.insertAdjacentElement('afterend', box);
  const show = () => {
    const q = normAr(inp.value.trim()), m = getList().filter(n => normAr(n).includes(q) && n !== inp.value.trim()).slice(0, 8);
    box.innerHTML = m.map(n => `<button type="button">${esc(n)}</button>`).join(''); box.hidden = !m.length;
  };
  inp.addEventListener('input', show); inp.addEventListener('focus', show);
  inp.addEventListener('blur', () => setTimeout(() => box.hidden = true, 200));
  box.addEventListener('pointerdown', e => e.preventDefault());
  box.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    inp.value = b.textContent; box.hidden = true; inp.dispatchEvent(new Event('input', {bubbles: true})); box.hidden = true;
  });
}

const views = {};
views.home = () => {
  const st = S.items.map(i => [i, status(i)]);
  const alerts = st.filter(([, s]) => s.flags.length);
  const stale = S.items.length && (!S.backup || (Date.now() - new Date(S.backup)) > 7 * 864e5);
  const count = f => st.filter(x => f(x[1])).length;
  return ['مخزني', `${stale ? '<a class="card notice" href="#backup">⚠️ خد نسخة احتياطية</a>' : ''}
  <div class="stats"><a class="stat yellow" href="#items/low"><b>${count(s => s.low)}</b>نواقص</a>
  <a class="stat orange" href="#items/exp"><b>${count(s => s.expiring)}</b>صلاحية</a>
  <a class="stat blue" href="#items/idle"><b>${count(s => s.idle)}</b>راكد</a></div>
  <div class="row"><a class="btn grow" href="#edit">+ صنف</a><a class="btn alt grow" href="#order">الطلبيات</a><a class="btn alt" href="#settings" aria-label="مدد التنبيهات">⚙️</a></div>
  <div class="head"><h2>التنبيهات (${alerts.length})</h2>${modeBar()}</div>${listHTML(alerts.map(x => x[0]), 'كله تمام 👌')}`];
};
views.items = filter => {
  const list = S.items.filter(i => filter === 'low' ? status(i).low : filter === 'exp' ? status(i).expiring : filter === 'idle' ? status(i).idle : true)
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const norm = s => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  return [{low: 'النواقص', exp: 'الصلاحية', idle: 'الراكد'}[filter] || 'الأصناف',
    `<div class="row tools"><input id="q" class="grow" type="search" placeholder="🔍 بحث" aria-label="بحث">${modeBar()}</div><div id="list">${listHTML(list, 'مفيش أصناف')}</div><a class="btn wide" href="#edit">+ صنف</a>`,
    () => $('#q').oninput = e => $('#list').innerHTML = listHTML(list.filter(i => norm(i.name).includes(norm(e.target.value.trim()))), 'مفيش نتيجة')];
};
const dateRow = () => `<div class="row drow"><input class="dq grow" inputmode="decimal" placeholder="الكمية" aria-label="الكمية"><input type="date" class="de grow" aria-label="تاريخ الانتهاء"></div>`;
const readDates = el => $$('.drow', el).map(r => ({q: $('.dq', r).value.trim() ? num($('.dq', r).value) : 0, exp: $('.de', r).value}));
function shrink(file) {
  return new Promise((ok, no) => {
    const im = new Image(), url = URL.createObjectURL(file);
    im.onload = () => {
      const k = Math.min(1, 480 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', .7));
    };
    im.onerror = no; im.src = url;
  });
}
views.edit = id => {
  const i = item(id) || {name: '', unit: 'قطعة', per: null, min: null};
  let img;
  return [id ? 'تعديل صنف' : 'صنف جديد', `<form id="f">
  <label>الاسم</label><input name="name" required value="${esc(i.name)}">
  <label>الوحدة</label><select name="unit">${opts([...new Set([...UNITS, i.unit])], i.unit)}</select>
  <label>العدد في الكرتونة</label><input name="per" inputmode="decimal" value="${i.per ?? ''}">
  <label>الحد الأدنى</label><input name="min" inputmode="decimal" value="${i.min ?? ''}">
  ${id ? '' : `<label>الرصيد وتاريخ الانتهاء</label><select name="mode"><option value="u">بالعدد</option><option value="c">بالكرتونة</option></select>
  <div id="dates">${dateRow()}</div><button type="button" class="alt small" id="adddate">+ تاريخ تاني</button>`}
  <div class="row"><div class="grow"><label>تنبيه الانتهاء قبل (يوم)</label><input name="soon" inputmode="numeric" placeholder="${S.soon || 90}" value="${i.soon || ''}"></div>
  <div class="grow"><label>راكد بعد (يوم)</label><input name="idle" inputmode="numeric" placeholder="${S.idle || 30}" value="${i.idle || ''}"></div></div>
  <label>صورة</label><input type="file" accept="image/*" id="pic">
  <img id="prev" class="thumb" src="${esc(IMG[id] || '')}" ${IMG[id] ? '' : 'hidden'} alt="">
  ${IMG[id] ? '<button type="button" class="alt small" id="nopic">شيل الصورة</button>' : ''}
  <button class="wide">حفظ</button></form>`, () => {
    $('#pic').onchange = async e => {
      try { img = await shrink(e.target.files[0]); $('#prev').src = img; $('#prev').hidden = false; } catch { toast('الصورة دي مش مدعومة', true); }
    };
    if ($('#adddate')) $('#adddate').onclick = () => $('#dates').insertAdjacentHTML('beforeend', dateRow());
    if ($('#nopic')) $('#nopic').onclick = () => { img = null; $('#prev').hidden = true; };
    $('#f').onsubmit = async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target)), name = f.name.trim();
      const per = f.per.trim() ? num(f.per) : null, min = f.min.trim() ? num(f.min) : null;
      if (!name) return toast('اكتب اسم المنتج', true);
      if (S.items.some(x => x.id !== id && x.name === name)) return toast('الصنف ده متسجل قبل كده', true);
      if (per !== null && !(per > 0) || Number.isNaN(min)) return toast('راجع الأرقام', true);
      const nid = id || uid(), days = {};
      for (const k of ['soon', 'idle']) {
        const n = f[k].trim() ? num(f[k]) : null;
        if (n !== null && !(n >= 1 && n <= 3650 && Number.isInteger(n))) return toast('عدد الأيام من 1 لـ 3650', true);
        days[k] = n;
      }
      if (id) Object.assign(item(id), {name, unit: f.unit, per, min, ...days});
      else {
        const rows = readDates($('#dates'));
        if (rows.some(r => Number.isNaN(r.q) || (r.exp && !r.q))) return toast('اكتب الكمية قدام كل تاريخ', true);
        if (f.mode === 'c' && rows.some(r => r.q) && !per) return toast('اكتب العدد في الكرتونة', true);
        S.items.push({id: nid, name, unit: f.unit, per, min, ...days});
        for (const r of rows.filter(r => r.q > 0)) S.moves.push({id: uid(), seq: S.seq++, itemId: nid, type: 'open', qty: f.mode === 'c' ? round(r.q * per) : r.q, date: today(), exp: r.exp});
      }
      await save(img === undefined ? {} : {[nid]: img});
      toast('اتحفظ'); location.hash = id ? 'item/' + nid : 'items';
    };
  }];
};
const moveCard = m => `<a class="card" href="#move/${esc(m.id)}" style="display:block;text-decoration:none;color:inherit">
  <b>${TYPES[m.type]}: ${m.type === 'adj' && m.qty > 0 ? '+' : ''}${m.qty} ${esc(item(m.itemId).unit)}</b> — ${esc(item(m.itemId).name)}
  <div class="muted">${esc(m.date)} ${esc([m.dept, m.person].filter(Boolean).join(' - '))} ${m.type === 'redate' ? `من ${esc(dmy(m.fromExp))} إلى ${esc(dmy(m.exp))}` : m.exp ? '| انتهاء ' + esc(dmy(m.exp)) : ''} ${esc(m.note || '')}</div></a>`;
views.item = id => {
  const i = item(id); if (!i) return views.items();
  const s = status(i);
  return [i.name, `${itemCard(i)}${IMG[id] ? `<img class="photo" src="${esc(IMG[id])}" alt="">` : ''}
  <label class="btn alt wide filebtn">📷 ${IMG[id] ? 'تغيير الصورة' : 'إضافة صورة'}<input type="file" accept="image/*" id="addpic" hidden></label>
  ${IMG[id] ? '<button class="alt small wide" id="delpic">مسح الصورة</button>' : ''}
  <p class="muted">الحد الأدنى: ${i.min ?? 'مش محدد'} ${i.per ? `| الكرتونة: ${i.per}` : ''}</p>
  <div class="row" style="flex-wrap:wrap;margin-top:10px"><a class="btn alt small" href="#op/retIn/${esc(id)}">مرتجع من قسم</a><a class="btn alt small" href="#op/retOut/${esc(id)}">مرتجع للمورد</a><a class="btn alt small" href="#op/waste/${esc(id)}">تالف</a><a class="btn alt small" href="#edit/${esc(id)}">✏️ تعديل</a></div>
  <h2>تواريخ الانتهاء</h2>${s.batches.map((b, n) => `<div class="card row"><div class="grow"><b>${b.qty} ${esc(i.unit)}</b><div class="muted">${esc(dmy(b.exp))}</div></div><button class="alt small" data-batch="${n}">تعديل</button></div>`).join('') || '<p class="muted">مفيش رصيد</p>'}
  <button class="alt wide" data-q="in" data-id="${esc(id)}">+ كمية بتاريخ جديد</button>
  <h2>الحركات</h2>${sortMoves(movesOf(id)).reverse().map(moveCard).join('')}
  <button class="danger wide" id="del">مسح الصنف</button>`, () => {
    $('#addpic').onchange = async e => {
      try { const img = await shrink(e.target.files[0]); await save({[id]: img}); toast('الصورة اتحفظت'); render(true); } catch { toast('الصورة ماتحفظتش', true); }
    };
    if ($('#delpic')) $('#delpic').onclick = async () => { if (confirm('تمسح الصورة؟')) { await save({[id]: null}); render(true); } };
    $$('[data-batch]').forEach(btn => btn.onclick = () => redate(id, s.batches[btn.dataset.batch]));
    $('#del').onclick = async () => {
    if (!confirm(`هتمسح "${i.name}" وكل حركاته نهائي. متأكد؟`)) return;
    S.items = S.items.filter(x => x.id !== id); S.moves = S.moves.filter(m => m.itemId !== id); S.counts = S.counts.filter(c => c.itemId !== id);
    S.log.push({at: new Date().toLocaleString('ar-EG'), text: `مسح صنف: ${i.name}`});
    await save({[id]: null}); location.hash = 'items';
    };
  }];
};
function redate(id, b) {
  const i = item(id), d = $('#sheet');
  document.body.append($('#toast'));
  d.innerHTML = `<form method="dialog" novalidate><div class="grab"></div><h2>تعديل تاريخ · ${esc(i.name)}</h2><p class="muted">${b.qty} ${esc(i.unit)} · ${esc(dmy(b.exp))}</p>
    <label>الكمية</label><input id="rq" inputmode="decimal" value="${b.qty}"><label>تاريخ الانتهاء الجديد</label><input type="date" id="re" value="${esc(b.exp)}">
    <div class="row"><button type="button" class="grow" id="rok">حفظ</button><button class="alt">إلغاء</button></div></form>`;
  $('form', d).onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); $('#rok').click(); } };
  $('#rok').onclick = async () => {
    const q = num($('#rq').value), exp = $('#re').value;
    if (!(q > 0) || q > b.qty) return toast(`الكمية من 0 لـ ${b.qty}`, true);
    if (exp === b.exp) return toast('اختار تاريخ مختلف', true);
    $('#rok').disabled = true;
    S.moves.push({id: uid(), seq: S.seq++, itemId: id, type: 'redate', qty: q, date: today(), fromExp: b.exp, exp});
    await save(); toast('اتعدل ✅'); d.close(); render(true);
  };
  d.showModal();
}
views.op = (type = 'out', preset) => {
  if (!S.items.length) return [TYPES[type], '<p class="muted">ضيف أصناف الأول</p><a class="btn wide" href="#edit">➕ إضافة صنف</a>'];
  const dept = type === 'out' || type === 'retIn', sorted = [...S.items].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const row = sel => `<div class="card line"><label>الصنف</label><input class="it" value="${esc(item(sel)?.name || '')}" autocomplete="off">
    <div class="muted info"></div><label>الكمية</label><div class="row"><input class="q grow" inputmode="decimal"><select class="mode" style="width:40%"><option value="u">بالعدد</option><option value="c">بالكرتونة</option></select></div>
    <div class="perbox" hidden><label>العدد في الكرتونة</label><input class="per" inputmode="decimal"></div>
    ${type === 'in' ? '<label>تاريخ الانتهاء</label><input type="date" class="exp">' : ''}
    ${type === 'retOut' || type === 'waste' ? '<label>الدفعة</label><select class="exp"></select>' : ''}
    <button type="button" class="alt small rm" style="margin-top:8px">شيل السطر</button></div>`;
  return [TYPES[type], `<div class="row" style="flex-wrap:wrap">${['in', 'out', 'retIn', 'retOut', 'waste'].map(t => `<a class="btn small ${t === type ? '' : 'alt'}" href="#op/${t}">${TYPES[t]}</a>`).join('')}</div>
  <label>${type === 'in' ? 'تاريخ الاستلام' : 'التاريخ'}</label><input type="date" id="date" value="${today()}" max="${today()}">
  ${dept ? `<label>القسم</label><select id="dept"><option value="">اختار القسم</option>${opts(DEPTS)}</select>
  <label>المستلم</label><input id="person" autocomplete="off">` : ''}
  <label>${type === 'waste' || type === 'retOut' ? 'السبب' : 'ملاحظة'}</label><input id="note">
  <div id="lines" style="margin-top:12px">${row(preset)}</div>
  <button type="button" class="alt wide" id="more">➕ صنف كمان</button><button type="button" class="wide" id="ok">حفظ ${TYPES[type]}</button>`, () => {
    const wire = el => {
      const pick = () => {
        const i = S.items.find(x => x.name === $('.it', el).value.trim()), r = i && stock(i.id);
        $('.info', el).textContent = i ? `الرصيد: ${r.qty} ${i.unit}` : '';
        $('.per', el).value = i?.per || '';
        const sel = $('select.exp', el);
        if (sel) sel.innerHTML = '<option value="">الأقرب انتهاءً</option>' + (r?.batches || []).filter(b => b.exp).map(b => `<option value="${esc(b.exp)}">${esc(b.exp)} (${b.qty})</option>`).join('');
      };
      suggest($('.it', el), () => S.items.map(i => i.name)); $('.it', el).oninput = pick; pick();
      $('.mode', el).onchange = e => $('.perbox', el).hidden = e.target.value !== 'c';
      $('.rm', el).onclick = () => $$('.line').length > 1 && el.remove();
    };
    if ($('#person')) suggest($('#person'), () => S.people);
    wire($('.line'));
    $('#more').onclick = () => { $('#lines').insertAdjacentHTML('beforeend', row()); wire($('#lines').lastElementChild); };
    $('#ok').onclick = async () => {
      $('#ok').disabled = true;
      const lines = $$('.line').map(el => ({item: S.items.find(x => x.name === $('.it', el).value.trim()), qty: $('.q', el).value, mode: $('.mode', el).value, per: $('.per', el).value, exp: $('.exp', el)?.value}));
      if (await addMoves(type, lines, {date: $('#date').value, dept: $('#dept')?.value, person: $('#person')?.value.trim(), note: $('#note').value.trim()})) location.hash = 'items';
      else $('#ok').disabled = false;
    };
  }];
};
views.move = id => {
  const m = S.moves.find(x => x.id === id); if (!m) return views.moves();
  const i = item(m.itemId), dept = m.type === 'out' || m.type === 'retIn';
  if (m.type === 'redate') return ['تعديل تاريخ', `${moveCard(m)}<button class="danger wide" id="del">إلغاء التعديل ده</button>`, () => $('#del').onclick = async () => {
    S.moves = S.moves.filter(x => x !== m); S.log.push({at: new Date().toLocaleString('ar-EG'), text: `إلغاء تعديل تاريخ (${i.name})`});
    await save(); location.hash = 'item/' + m.itemId;
  }];
  return ['تعديل حركة', `<div class="card"><b>${TYPES[m.type]}</b> — ${esc(i.name)}</div>
  <label>الكمية (${esc(i.unit)})</label><input id="q" inputmode="decimal" value="${Math.abs(m.qty)}">
  <label>التاريخ</label><input type="date" id="date" value="${esc(m.date)}" max="${today()}">
  <label>تاريخ الانتهاء</label><input type="date" id="exp" value="${esc(m.exp || '')}">
  ${dept ? `<label>القسم</label><select id="dept">${opts(DEPTS, m.dept)}</select><label>الشخص</label><input id="person" value="${esc(m.person)}">` : ''}
  <label>ملاحظة</label><input id="note" value="${esc(m.note || '')}">
  <button class="wide" id="ok">حفظ التعديل</button><button class="danger wide" id="del">إلغاء الحركة</button>`, () => {
    const commit = async (next, text) => {
      if (!check(next, [m.itemId])) return;
      S.moves = next; S.log.push({at: new Date().toLocaleString('ar-EG'), text}); await save(); toast('تم'); location.hash = 'item/' + m.itemId;
    };
    const desc = x => `${x.qty} | ${x.date}${x.dept ? ` | ${x.dept} - ${x.person}` : ''}${x.exp ? ` | صلاحية ${x.exp}` : ''}`;
    $('#ok').onclick = () => {
      const q = num($('#q').value), date = $('#date').value;
      if (!(q > 0) || !date || date > today()) return toast('راجع الكمية والتاريخ', true);
      const n = {...m, qty: m.qty < 0 ? -q : q, date, exp: $('#exp').value, note: $('#note').value.trim()};
      if (dept) { n.dept = $('#dept').value; n.person = $('#person').value.trim(); }
      commit(S.moves.map(x => x === m ? n : x), `تعديل ${TYPES[m.type]} (${i.name}): من [${desc(m)}] إلى [${desc(n)}]`);
    };
    $('#del').onclick = () => confirm('تلغي الحركة دي؟') && commit(S.moves.filter(x => x !== m), `إلغاء ${TYPES[m.type]} (${i.name}): ${desc(m)}`);
  }];
};
views.moves = () => ['سجل الحركات', sortMoves(S.moves).sort((a, b) => b.date.localeCompare(a.date) || b.seq - a.seq).slice(0, 200).map(moveCard).join('') || '<p class="muted">مفيش حركات</p>'];
views.log = () => ['سجل التعديلات', [...S.log].reverse().map(l => `<div class="card">${esc(l.text)}<div class="muted">${esc(l.at)}</div></div>`).join('') || '<p class="muted">مفيش تعديلات</p>'];
views.more = () => ['المزيد', [['settings', '⚙️ مدد التنبيهات'], ['count', '🧮 الجرد الفعلي'], ['export', '📊 تصدير إكسل'], ['depts', '🏷️ استهلاك الأقسام'], ['order', '📝 قائمة الطلبيات'], ['moves', '🧾 سجل الحركات'], ['log', '🕘 سجل التعديلات'], ['backup', '💾 النسخة الاحتياطية']].map(([h, t]) => `<a class="btn alt wide" href="#${h}">${t}</a>`).join('')];
views.settings = () => ['مدد التنبيهات', `<label>تنبيه الانتهاء قبل (يوم)</label><input id="soon" inputmode="numeric" value="${S.soon || 90}">
  <label>الصنف راكد بعد (يوم)</label><input id="idle" inputmode="numeric" value="${S.idle || 30}"><button class="wide" id="ok">حفظ</button>`,
  () => $('#ok').onclick = async () => {
    const soon = num($('#soon').value), idle = num($('#idle').value);
    if ([soon, idle].some(n => !(n >= 1 && n <= 3650 && Number.isInteger(n)))) return toast('عدد الأيام من 1 لـ 3650', true);
    Object.assign(S, {soon, idle}); await save(); toast('اتحفظ'); location.hash = 'home';
  }];
views.order = () => {
  const low = S.items.map(i => [i, status(i)]).filter(x => x[1].low);
  const text = `طلبية المخزن ${today()}\n` + low.map(([i, s]) => `- ${i.name}: المتبقي ${s.qty} ${i.unit}`).join('\n');
  return ['قائمة الطلبيات', low.length ? `<textarea id="t" rows="12">${esc(text)}</textarea><button class="wide" id="wa">إرسال واتساب</button>` : '<p class="muted">مفيش نواقص</p>',
    () => $('#wa') && ($('#wa').onclick = () => native
      ? window.Capacitor.Plugins.Share.share({text: $('#t').value}).catch(() => {})
      : window.open('https://wa.me/?text=' + encodeURIComponent($('#t').value), '_blank'))];
};
views.count = () => ['الجرد الفعلي', `
  ${S.items.map(i => `<div class="card"><b>${esc(i.name)}</b><div class="muted">رصيد البرنامج: ${stock(i.id).qty} ${esc(i.unit)}</div><input class="c" data-id="${esc(i.id)}" inputmode="decimal" placeholder="العدد الفعلي"></div>`).join('')}
  <button class="wide" id="ok">اعتماد الجرد وتسوية الأرصدة</button>`, () => $('#ok').onclick = async () => {
    const rows = [];
    for (const el of $$('.c').filter(e => e.value.trim())) {
      const actual = num(el.value), id = el.dataset.id;
      if (Number.isNaN(actual)) return toast('فيه رقم غلط: ' + item(id).name, true);
      const system = stock(id).qty; rows.push({itemId: id, date: today(), system, actual, diff: round(actual - system)});
    }
    if (!rows.length) return toast('مكتبتش أي عدد', true);
    const diffs = rows.filter(r => r.diff);
    if (!confirm(`جردت ${rows.length} صنف، منهم ${diffs.length} فيه فرق.\n${diffs.map(r => `${item(r.itemId).name}: ${r.diff > 0 ? '+' : ''}${r.diff}`).join('\n')}\nتعتمد؟`)) return;
    for (const r of diffs) S.moves.push({id: uid() + r.itemId, seq: S.seq++, itemId: r.itemId, type: 'adj', qty: r.diff, date: r.date, exp: ''});
    S.counts.push(...rows); await save(); toast('اتعمل الجرد ✅'); location.hash = 'home';
  }];
const range = () => `<label>من</label><input type="date" id="from" value="${today().slice(0, 8)}01"><label>إلى</label><input type="date" id="to" value="${today()}">`;
function deptRows(from, to) {
  const map = {};
  for (const m of S.moves) {
    if (m.date < from || m.date > to || !['out', 'retIn'].includes(m.type)) continue;
    const k = m.dept + '|' + m.itemId;
    map[k] ??= {dept: m.dept, i: item(m.itemId), out: 0, ret: 0};
    map[k][m.type === 'out' ? 'out' : 'ret'] = round(map[k][m.type === 'out' ? 'out' : 'ret'] + m.qty);
  }
  return Object.values(map).sort((a, b) => a.dept.localeCompare(b.dept, 'ar') || a.i.name.localeCompare(b.i.name, 'ar'));
}
views.depts = () => ['استهلاك الأقسام', range() + '<div id="out"></div>', () => {
  const draw = () => {
    const r = deptRows($('#from').value, $('#to').value);
    $('#out').innerHTML = DEPTS.map(d => `<h2>${d}</h2>` + (r.filter(x => x.dept === d).map(x => `<div class="card"><b>${esc(x.i.name)}</b>: ${round(x.out - x.ret)} ${esc(x.i.unit)} <span class="muted">(صرف ${x.out}، مرتجع ${x.ret})</span></div>`).join('') || '<p class="muted">مفيش صرف</p>')).join('');
  };
  $('#from').onchange = $('#to').onchange = draw; draw();
}];
function buildBook(from, to) {
  const wb = XLSX.utils.book_new(), items = [...S.items].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const sheet = (name, head, rows) => {
    const ws = XLSX.utils.aoa_to_sheet([head, ...rows]);
    ws['!cols'] = head.map((h, n) => ({wch: n ? Math.max(14, h.length + 2) : 24}));
    ws['!autofilter'] = {ref: ws['!ref']};
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  sheet('الأرصدة الحالية', ['المنتج', 'الوحدة', 'الرصيد', 'يعادل كراتين', 'الحد الأدنى', 'أقرب انتهاء', 'الحالة'], items.map(i => {
    const s = status(i);
    return [i.name, i.unit, s.qty, cartons(i, s.qty), i.min ?? '', s.batches.find(b => b.exp)?.exp || '', s.flags.map(f => f[1]).join('، ')];
  }));
  sheet('جرد الفترة', ['المنتج', 'الوحدة', 'أول المدة', 'استلام', 'صرف', 'مرتجع من الأقسام', 'مرتجع للمورد', 'تالف', 'تسوية جرد', 'آخر المدة'], items.map(i => {
    const p = period(movesOf(i.id), from, to);
    return [i.name, i.unit, p.first, p.in, p.out, p.retIn, p.retOut, p.waste, p.adj, p.last];
  }));
  sheet('الحركات', ['التاريخ', 'النوع', 'المنتج', 'الكمية', 'الوحدة', 'القسم', 'الشخص', 'تاريخ الانتهاء', 'ملاحظة'],
    sortMoves(S.moves).filter(m => m.date >= from && m.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)
      .map(m => [m.date, TYPES[m.type], item(m.itemId).name, m.qty, item(m.itemId).unit, m.dept || '', m.person || '', m.exp || '', m.note || '']));
  sheet('استهلاك الأقسام', ['القسم', 'المنتج', 'الوحدة', 'صرف', 'مرتجع', 'الصافي'], deptRows(from, to).map(x => [x.dept, x.i.name, x.i.unit, x.out, x.ret, round(x.out - x.ret)]));
  sheet('الجرد الفعلي', ['التاريخ', 'المنتج', 'رصيد البرنامج', 'الفعلي', 'الفرق'], S.counts.filter(c => c.date >= from && c.date <= to).map(c => [c.date, item(c.itemId).name, c.system, c.actual, c.diff]));
  sheet('الصلاحية', ['المنتج', 'الكمية', 'الوحدة', 'الصلاحية', 'الحالة'], items.flatMap(i => stock(i.id).batches.filter(b => b.exp && b.exp <= soonDate(i)).map(b => [i.name, b.qty, i.unit, b.exp, b.exp < today() ? 'منتهي' : 'قرب'])));
  sheet('النواقص', ['المنتج', 'المتبقي', 'الوحدة', 'الحد الأدنى'], items.filter(i => status(i).low).map(i => [i.name, stock(i.id).qty, i.unit, i.min ?? '']));
  sheet('الراكد', ['المنتج', 'الرصيد', 'الوحدة', 'أيام بدون صرف'], items.map(i => [i, status(i)]).filter(x => x[1].idle).map(([i, s]) => [i.name, s.qty, i.unit, s.idle]));
  wb.Workbook = {Views: [{RTL: true}]};
  return wb;
}
views.export = () => ['تصدير إكسل', `${range()}<button class="wide" id="ok">⬇️ تنزيل شيت الإكسل</button>`, () => $('#ok').onclick = () => {
  const a = $('#from').value, b = $('#to').value;
  if (!a || !b || a > b) return toast('راجع التواريخ', true);
  const name = `makhzan_${a}_${b}.xlsx`;
  if (native) shareFile(name, XLSX.write(buildBook(a, b), {bookType: 'xlsx', type: 'base64'}));
  else XLSX.writeFile(buildBook(a, b), name);
}];
function validBackup(d) {
  const str = v => typeof v === 'string', ids = new Set(d?.state?.items?.map(i => i.id));
  return d?.app === 'makhzan' && Number.isFinite(d.state?.seq) && ['idle', 'soon'].every(k => d.state[k] === undefined || Number.isFinite(d.state[k])) && d.state.items?.every(i => ['idle', 'soon'].every(k => i[k] == null || Number.isFinite(i[k]))) && ['items', 'moves', 'people', 'counts', 'log'].every(k => Array.isArray(d.state[k]))
    && d.state.items.every(i => str(i.id) && str(i.name) && str(i.unit) && (i.per === null || Number.isFinite(i.per)) && (i.min === null || Number.isFinite(i.min)))
    && d.state.moves.every(m => ids.has(m.itemId) && TYPES[m.type] && Number.isFinite(m.qty) && str(m.date) && Number.isFinite(m.seq))
    && d.state.counts.every(c => ids.has(c.itemId) && [c.system, c.actual, c.diff].every(Number.isFinite));
}
views.backup = () => ['النسخة الاحتياطية', `<p class="muted">آخر نسخة: ${S.backup ? esc(S.backup.slice(0, 10)) : 'مفيش'}</p>
  <button class="wide" id="down">⬇️ تنزيل نسخة احتياطية</button>
  <h2>استرجاع نسخة</h2><input type="file" id="up" accept=".json,application/json">
  <p class="muted empty">إصدار ${VERSION} · ${native ? 'تطبيق' : 'متصفح'}</p>`, () => {
  $('#down').onclick = async () => {
    const previous = S.backup, name = `makhzan_backup_${today()}.json`;
    S.backup = new Date().toISOString();
    const text = JSON.stringify({app: 'makhzan', state: S, images: IMG});
    if (native) { if (!await shareFile(name, text, true)) { S.backup = previous; return; } }
    else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], {type: 'application/json'}));
      a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    await save(); render();
  };
  $('#up').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!validBackup(d)) throw 0;
      if (!confirm('البيانات الحالية هتتمسح وتتحط النسخة دي مكانها. متأكد؟')) return;
      const images = Object.fromEntries(Object.keys(IMG).map(k => [k, null]));
      for (const [k, v] of Object.entries(d.images || {})) if (String(v).startsWith('data:image/')) images[k] = v;
      S = d.state; await save(images); toast('اترجعت النسخة ✅'); location.hash = 'home';
    } catch { toast('الملف ده مش نسخة احتياطية سليمة', true); }
  };
}];
function render(keep) {
  keep = keep === true;
  const y = scrollY;
  const [name, ...args] = (location.hash.slice(1) || 'home').split('/');
  const [title, html, after] = (views[name] || views.home)(...args);
  $('#title').textContent = title; const v = $('#view'); v.innerHTML = html; after?.(); scrollTo(0, keep ? y : 0);
  v.classList.remove('enter'); if (!keep) { void v.offsetWidth; v.classList.add('enter'); }
  $$('nav a').forEach(a => a.classList.toggle('on', a.hash === '#' + [name, ...args.slice(0, name === 'op' ? 1 : 0)].join('/') || (name === 'home' && a.hash === '#home')));
}
(async () => {
  setTheme(pref('theme'));
  try {
    db = await openDB();
    S = await req(db.transaction('kv').objectStore('kv').get('state')) || S;
    const store = db.transaction('img').objectStore('img');
    const [keys, vals] = await Promise.all([req(store.getAllKeys()), req(store.getAll())]);
    keys.forEach((k, n) => IMG[k] = vals[n]);
  } catch { $('#view').textContent = 'مش قادر أفتح قاعدة البيانات. افتح البرنامج في Chrome من غير وضع التصفح الخفي.'; return; }
  navigator.storage?.persist?.();
  addEventListener('hashchange', () => { $('#sheet').close(); render(); }); render();
  if (!native && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  // زرار الرجوع في الأندرويد
  if (native) window.Capacitor.Plugins.App.addListener('backButton', () => {
    if ($('#sheet').open) $('#sheet').close();
    else if (!['', '#home'].includes(location.hash)) history.back();
    else window.Capacitor.Plugins.App.exitApp();
  });
})();

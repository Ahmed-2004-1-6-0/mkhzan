const VERSION = 8;
const DEPTS = ['صالة', 'مطبخ', 'بار'];
const UNITS = ['قطعة', 'كيلو', 'جركن', 'كرتونة', 'بكرة', 'لتر', 'علبة', 'كيس'];
let db, S = {items: [], moves: [], people: [], counts: [], log: [], vouchers: [], seq: 1, backup: ''}, IMG = {};

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const today = () => iso(new Date());
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const opts = (list, sel) => list.map(v => `<option ${v === sel ? 'selected' : ''}>${esc(v)}</option>`).join('');
const item = id => S.items.find(i => i.id === id);
const movesOf = (id, moves = S.moves) => moves.filter(m => m.itemId === id);
const memo = new Map();
const stock = id => { let r = memo.get(id); if (!r) memo.set(id, r = replay(movesOf(id))); return r; };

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
    memo.clear();
    const used = new Set(S.moves.map(m => m.vid));
    S.vouchers = (S.vouchers || []).filter(v => used.has(v.id));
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
  const {date, dept, person, note, vid, voucher} = meta, needDept = type === 'out' || type === 'retIn';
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
    add.push({id: uid() + add.length, seq: seq++, itemId: i.id, type, qty: q, date, exp: l.exp || '', dept: needDept ? dept : '', person: needDept ? person : '', note: note || '', ...(vid ? {vid} : {})});
  }
  const next = [...S.moves, ...add];
  if (!check(next, new Set(add.map(m => m.itemId)))) return;
  S.moves = next; S.seq = seq; pers.forEach(([i, p]) => i.per = p);
  if (voucher) S.vouchers.push(voucher);
  if (needDept && !S.people.includes(person)) S.people.push(person);
  await save(); toast('اتسجل ✅'); return true;
}

document.addEventListener('click', e => {
  const q = e.target.closest('[data-q]'), m = e.target.closest('[data-mode]');
  if (q) location.hash = `op/${q.dataset.q}/${q.dataset.id}`;
  if (m) { pref('mode', m.dataset.mode); render(true); }
  if (e.target.id === 'sheet') e.target.close();
  if (e.target.closest('#theme')) { const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; pref('theme', t); setTheme(t); }
});
function setTheme(t) {
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
  $('meta[name=theme-color]').content = '#19383d';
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
const SORTS = [['name', 'أبجدي'], ['low', 'الأقل كمية'], ['high', 'الأكثر كمية'], ['exp', 'الأقرب انتهاءً']];
const sortKey = () => SORTS.some(x => x[0] === pref('sort')) ? pref('sort') : 'name';
// الأقل كمية: اللي وصل للحد الأدنى الأول (بنسبة الرصيد للحد)، وبعدهم الباقي بالعدد
function sortItems(list, how) {
  const byName = (a, b) => a.name.localeCompare(b.name, 'ar');
  if (how === 'name') return list.sort(byName);
  const st = new Map(list.map(i => [i.id, status(i)]));
  const near = i => st.get(i.id).batches.find(b => b.exp)?.exp || '9999';
  const lowRank = i => { const q = st.get(i.id).qty; return i.min > 0 && q <= i.min ? [0, q / i.min] : [1, q]; };
  return list.sort((a, b) => {
    if (how === 'high') return st.get(b.id).qty - st.get(a.id).qty || byName(a, b);
    if (how === 'exp') return near(a).localeCompare(near(b)) || byName(a, b);
    const x = lowRank(a), y = lowRank(b);
    return x[0] - y[0] || x[1] - y[1] || byName(a, b);
  });
}
views.items = filter => {
  const all = S.items.filter(i => filter === 'low' ? status(i).low : filter === 'exp' ? status(i).expiring : filter === 'idle' ? status(i).idle : true);
  const norm = s => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  const draw = () => {
    const q = norm($('#q').value.trim());
    $('#list').innerHTML = listHTML(sortItems(all.filter(i => norm(i.name).includes(q)), sortKey()), q ? 'مفيش نتيجة' : 'مفيش أصناف');
  };
  return [{low: 'النواقص', exp: 'الصلاحية', idle: 'الراكد'}[filter] || 'الأصناف',
    `<div class="row tools"><input id="q" class="grow" type="search" placeholder="🔍 بحث" aria-label="بحث">${modeBar()}</div>
    <div class="row tools"><label for="sort" style="margin:0">ترتيب</label><select id="sort" class="grow" aria-label="ترتيب القائمة">${SORTS.map(([k, t]) => `<option value="${k}" ${k === sortKey() ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div id="list"></div><a class="btn wide" href="#edit">+ صنف</a>`,
    () => { $('#q').oninput = draw; $('#sort').onchange = e => { pref('sort', e.target.value); draw(); }; draw(); }];
};
const dateRow = () => `<div class="row drow"><input class="dq grow" inputmode="decimal" placeholder="الكمية" aria-label="الكمية"><input type="date" class="de grow" aria-label="تاريخ الانتهاء"></div>`;
const readDates = el => $$('.drow', el).map(r => ({q: $('.dq', r).value.trim() ? num($('.dq', r).value) : 0, exp: $('.de', r).value}));
function shrink(src) {
  return new Promise((ok, no) => {
    const blob = typeof src !== 'string', url = blob ? URL.createObjectURL(src) : src, im = new Image();
    im.onload = () => {
      const k = Math.min(1, 480 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      if (blob) URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', .7));
    };
    im.onerror = no; im.src = url;
  });
}
// صورة من الكاميرا أو المعرض: في التطبيق بإضافة الكاميرا، وفي المتصفح بخانة ملف (capture بيفتح الكاميرا)
async function takePhoto(from) {
  const cam = window.Capacitor?.Plugins?.Camera;
  if (native && cam) {
    const p = await cam.getPhoto({quality: 80, width: 900, correctOrientation: true, resultType: 'dataUrl', source: from === 'camera' ? 'CAMERA' : 'PHOTOS'});
    return shrink(p.dataUrl);
  }
  return new Promise((ok, no) => {
    const f = document.createElement('input'); f.type = 'file'; f.accept = 'image/*'; if (from === 'camera') f.setAttribute('capture', 'environment');
    f.onchange = () => f.files[0] ? shrink(f.files[0]).then(ok, no) : no(new Error('cancel'));
    f.oncancel = () => no(new Error('cancel')); f.click();
  });
}
const photoBtns = () => `<div class="row"><button type="button" class="alt grow" data-photo="camera">📷 كاميرا</button><button type="button" class="alt grow" data-photo="gallery">🖼️ معرض</button></div>`;
const photoErr = e => !/cancel/i.test(e?.message || '') && toast('الصورة ماتحفظتش', true);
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
  <label>صورة</label>${photoBtns()}
  <img id="prev" class="thumb" src="${esc(IMG[id] || '')}" ${IMG[id] ? '' : 'hidden'} alt="">
  ${IMG[id] ? '<button type="button" class="alt small" id="nopic">شيل الصورة</button>' : ''}
  <button class="wide">حفظ</button></form>`, () => {
    $$('[data-photo]').forEach(b => b.onclick = async () => {
      try { img = await takePhoto(b.dataset.photo); $('#prev').src = img; $('#prev').hidden = false; } catch (e) { photoErr(e); }
    });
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
const vNo = vid => S.vouchers.find(v => v.id === vid)?.no;
const moveCard = m => `<a class="card" href="#move/${esc(m.id)}" style="display:block;text-decoration:none;color:inherit">
  <b>${TYPES[m.type]}: ${m.type === 'adj' && m.qty > 0 ? '+' : ''}${m.qty} ${esc(item(m.itemId).unit)}</b> — ${esc(item(m.itemId).name)}
  <div class="muted">${m.vid && vNo(m.vid) ? `إذن ${esc(vNo(m.vid))} · ` : ''}${esc(m.date)} ${esc([m.dept, m.person].filter(Boolean).join(' - '))} ${m.type === 'redate' ? `من ${esc(dmy(m.fromExp))} إلى ${esc(dmy(m.exp))}` : m.exp ? '| انتهاء ' + esc(dmy(m.exp)) : ''} ${esc(m.note || '')}</div></a>`;
views.item = id => {
  const i = item(id); if (!i) return views.items();
  const s = status(i);
  return [i.name, `${itemCard(i)}${IMG[id] ? `<img class="photo" src="${esc(IMG[id])}" alt="">` : ''}
  <div style="margin-top:10px">${photoBtns()}</div>
  ${IMG[id] ? '<button class="alt small wide" id="delpic">مسح الصورة</button>' : ''}
  <p class="muted">الحد الأدنى: ${i.min ?? 'مش محدد'} ${i.per ? `| الكرتونة: ${i.per}` : ''}</p>
  <div class="row" style="flex-wrap:wrap;margin-top:10px"><a class="btn alt small" href="#op/retIn/${esc(id)}">مرتجع من قسم</a><a class="btn alt small" href="#op/retOut/${esc(id)}">مرتجع للمورد</a><a class="btn alt small" href="#op/waste/${esc(id)}">تالف</a><a class="btn alt small" href="#edit/${esc(id)}">✏️ تعديل</a></div>
  <h2>تواريخ الانتهاء</h2>${s.batches.map((b, n) => `<div class="card row"><div class="grow"><b>${b.qty} ${esc(i.unit)}</b><div class="muted">${esc(dmy(b.exp))}</div></div><button class="alt small" data-batch="${n}">تعديل</button></div>`).join('') || '<p class="muted">مفيش رصيد</p>'}
  <button class="alt wide" data-q="in" data-id="${esc(id)}">+ كمية بتاريخ جديد</button>
  <h2>الحركات</h2>${sortMoves(movesOf(id)).reverse().map(moveCard).join('')}
  <button class="danger wide" id="del">مسح الصنف</button>`, () => {
    $$('[data-photo]').forEach(b => b.onclick = async () => {
      try { const img = await takePhoto(b.dataset.photo); await save({[id]: img}); toast('الصورة اتحفظت'); render(true); } catch (e) { photoErr(e); }
    });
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
views.more = () => ['المزيد', [['settings', '⚙️ مدد التنبيهات'], ['vouchers', '🧾 الأذونات'], ['count', '🧮 الجرد الفعلي'], ['export', '📊 تصدير إكسل'], ['depts', '🏷️ استهلاك الأقسام'], ['order', '📝 قائمة الطلبيات'], ['moves', '📋 سجل الحركات'], ['log', '🕘 سجل التعديلات'], ['backup', '💾 النسخة الاحتياطية']].map(([h, t]) => `<a class="btn alt wide" href="#${h}">${t}</a>`).join('')];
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
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const ymLabel = ym => `${MONTHS[+ym.slice(5) - 1]} ${ym.slice(0, 4)}`;
const monthEnd = ym => addDays(addMonths(ym + '-01', 1), -1);
const prevYm = ym => addMonths(ym + '-01', -1).slice(0, 7);
const nextYm = ym => addMonths(ym + '-01', 1).slice(0, 7);
// استهلاك كل قسم لكل صنف في شهر (صرف ناقص مرتجع) مع الشهر اللي قبله
function deptCompare(ym) {
  const net = m => { const o = {}; for (const r of deptRows(m + '-01', monthEnd(m))) (o[r.dept] ??= new Map()).set(r.i.id, {i: r.i, q: round(r.out - r.ret)}); return o; };
  const cur = net(ym), prev = net(prevYm(ym)), res = {};
  for (const d of DEPTS) {
    const c = cur[d] || new Map(), p = prev[d] || new Map(), ids = new Set([...c.keys(), ...p.keys()]);
    res[d] = [...ids].map(id => ({i: (c.get(id) || p.get(id)).i, cur: c.get(id)?.q || 0, prev: p.get(id)?.q || 0}))
      .filter(x => x.cur || x.prev).sort((a, b) => b.cur - a.cur || b.prev - a.prev || a.i.name.localeCompare(b.i.name, 'ar'));
  }
  return res;
}
const pctChange = (cur, prev) => prev > 0 ? Math.round((cur - prev) / prev * 100) : null;
const issues = (d, ym) => S.moves.filter(m => m.type === 'out' && m.dept === d && m.date >= ym + '-01' && m.date <= monthEnd(ym)).length;
let deptYm = '', deptAll = {};
views.depts = () => ['استهلاك الأقسام', '<div id="out"></div>', () => {
  deptYm ||= today().slice(0, 7);
  const draw = () => {
    const cmp = deptCompare(deptYm), isNow = deptYm >= today().slice(0, 7);
    $('#out').innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:8px">
      <button class="alt" data-m="-1" aria-label="الشهر اللي قبله">›</button><b>${ymLabel(deptYm)}</b>
      <button class="alt" data-m="1" aria-label="الشهر اللي بعده" ${isNow ? 'style="visibility:hidden"' : ''}>‹</button></div>
      <p class="muted">المقارنة مع ${ymLabel(prevYm(deptYm))}. الكميات صافي الصرف بعد المرتجع.</p>` +
      DEPTS.map(d => {
        const all = cmp[d].filter(x => x.cur > 0), shown = deptAll[d] ? all : all.slice(0, 10), n = issues(d, deptYm), np = issues(d, prevYm(deptYm));
        return `<h2>${d} <span class="muted">· ${n} مرة صرف (الشهر اللي قبله ${np})</span></h2>` + (shown.map(x => {
          const p = pctChange(x.cur, x.prev);
          return `<div class="card row"><div class="grow"><b>${esc(x.i.name)}</b><div class="muted">الشهر اللي قبله: ${x.prev} ${esc(x.i.unit)}</div></div>
          <div style="text-align:left"><b>${x.cur} ${esc(x.i.unit)}</b><div class="muted">${p === null ? 'جديد' : p === 0 ? 'زي ما هو' : p > 0 ? `⬆️ ${p}%` : `⬇️ ${-p}%`}</div></div></div>`;
        }).join('') || '<p class="muted">مفيش صرف الشهر ده</p>') +
          (all.length > 10 ? `<button class="alt small wide" data-all="${d}">${deptAll[d] ? 'عرض أول 10 بس' : `عرض كل الأصناف (${all.length})`}</button>` : '');
      }).join('');
    $$('[data-m]').forEach(b => b.onclick = () => { deptYm = addMonths(deptYm + '-01', +b.dataset.m).slice(0, 7); draw(); });
    $$('[data-all]').forEach(b => b.onclick = () => { deptAll[b.dataset.all] = !deptAll[b.dataset.all]; draw(); });
  };
  draw();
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
  sheet('الحركات', ['التاريخ', 'رقم الإذن', 'النوع', 'المنتج', 'الكمية', 'الوحدة', 'القسم', 'الشخص', 'تاريخ الانتهاء', 'ملاحظة'],
    sortMoves(S.moves).filter(m => m.date >= from && m.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)
      .map(m => [m.date, vNo(m.vid) || '', TYPES[m.type], item(m.itemId).name, m.qty, item(m.itemId).unit, m.dept || '', m.person || '', m.exp || '', m.note || '']));
  sheet('استهلاك الأقسام', ['القسم', 'المنتج', 'الوحدة', 'صرف', 'مرتجع', 'الصافي'], deptRows(from, to).map(x => [x.dept, x.i.name, x.i.unit, x.out, x.ret, round(x.out - x.ret)]));
  {
    const ym = to.slice(0, 7), cmp = deptCompare(ym);
    sheet(`مقارنة ${ymLabel(ym)}`, ['القسم', 'المنتج', 'الوحدة', 'الشهر ده', 'الشهر اللي قبله', 'الفرق', 'نسبة التغيير %'],
      DEPTS.flatMap(d => cmp[d].map(x => [d, x.i.name, x.i.unit, x.cur, x.prev, round(x.cur - x.prev), pctChange(x.cur, x.prev) ?? ''])));
  }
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
  return d?.app === 'makhzan' && Number.isFinite(d.state?.seq) && ['idle', 'soon'].every(k => d.state[k] === undefined || Number.isFinite(d.state[k])) && d.state.items?.every(i => ['idle', 'soon'].every(k => i[k] == null || Number.isFinite(i[k]))) && ['items', 'moves', 'people', 'counts', 'log'].every(k => Array.isArray(d.state[k])) && (d.state.vouchers === undefined || (Array.isArray(d.state.vouchers) && d.state.vouchers.every(v => str(v.id) && str(v.type))))
    && d.state.items.every(i => str(i.id) && str(i.name) && str(i.unit) && (i.per === null || Number.isFinite(i.per)) && (i.min === null || Number.isFinite(i.min)))
    && d.state.moves.every(m => ids.has(m.itemId) && TYPES[m.type] && Number.isFinite(m.qty) && str(m.date) && Number.isFinite(m.seq))
    && d.state.counts.every(c => ids.has(c.itemId) && [c.system, c.actual, c.diff].every(Number.isFinite));
}
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const LN = () => window.Capacitor?.Plugins?.LocalNotifications;
// تذكير أسبوعي بالنسخة الاحتياطية (إشعار على الموبايل)
async function scheduleReminder() {
  const ln = LN(); if (!ln) return false;
  await ln.cancel({notifications: [{id: 1}]}).catch(() => {});
  if (!S.remind?.on) return true;
  const p = await ln.requestPermissions();
  if (p.display !== 'granted') return false;
  await ln.schedule({notifications: [{id: 1, title: 'مخزني', body: 'وقت النسخة الاحتياطية الأسبوعية', schedule: {on: {weekday: S.remind.day + 1, hour: S.remind.hour}, allowWhileIdle: true}}]});
  return true;
}
views.backup = () => ['النسخة الاحتياطية', `<p class="muted">آخر نسخة: ${S.backup ? esc(S.backup.slice(0, 10)) : 'مفيش'}</p>
  <button class="wide" id="down">⬇️ تنزيل نسخة احتياطية</button>
  <h2>استرجاع نسخة</h2><input type="file" id="up" accept=".json,application/json">
  <h2>تذكير أسبوعي</h2>
  ${native ? `<div class="row"><select id="rday" class="grow" aria-label="اليوم">${DAYS.map((d, n) => `<option value="${n}" ${n === (S.remind?.day ?? 5) ? 'selected' : ''}>${d}</option>`).join('')}</select>
  <select id="rhour" class="grow" aria-label="الساعة">${[...Array(24).keys()].map(h => `<option value="${h}" ${h === (S.remind?.hour ?? 10) ? 'selected' : ''}>${h % 12 || 12} ${h < 12 ? 'ص' : 'م'}</option>`).join('')}</select></div>
  <button class="wide" id="rset">${S.remind?.on ? 'تعديل التذكير' : 'تفعيل التذكير'}</button>${S.remind?.on ? '<button class="alt wide" id="roff">إيقاف التذكير</button>' : ''}`
  : '<p class="muted">التذكير بيشتغل في تطبيق الأندرويد بس.</p>'}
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
  const remind = async on => {
    S.remind = {on, day: +$('#rday').value, hour: +$('#rhour').value};
    const ok = await scheduleReminder().catch(() => false);
    if (on && !ok) { S.remind.on = false; await save(); return toast('اسمح للتطبيق بالإشعارات من إعدادات الموبايل', true); }
    await save(); toast(on ? `هنفكرك كل ${DAYS[S.remind.day]} ✅` : 'اتوقف التذكير'); render(true);
  };
  if ($('#rset')) $('#rset').onclick = () => remind(true);
  if ($('#roff')) $('#roff').onclick = () => remind(false);
  $('#up').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!validBackup(d)) throw 0;
      if (!confirm('البيانات الحالية هتتمسح وتتحط النسخة دي مكانها. متأكد؟')) return;
      const images = Object.fromEntries(Object.keys(IMG).map(k => [k, null]));
      for (const [k, v] of Object.entries(d.images || {})) if (String(v).startsWith('data:image/')) images[k] = v;
      S = d.state; S.vouchers ||= []; await save(images); toast('اترجعت النسخة ✅'); location.hash = 'home';
    } catch { toast('الملف ده مش نسخة احتياطية سليمة', true); }
  };
}];
function render(keep) {
  keep = keep === true;
  const y = scrollY;
  document.body.classList.remove('flow', 'kb'); memo.clear();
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
    S = {...S, ...(await req(db.transaction('kv').objectStore('kv').get('state')))}; S.vouchers ||= [];
    const store = db.transaction('img').objectStore('img');
    const [keys, vals] = await Promise.all([req(store.getAllKeys()), req(store.getAll())]);
    keys.forEach((k, n) => IMG[k] = vals[n]);
  } catch { $('#view').textContent = 'مش قادر أفتح قاعدة البيانات. افتح البرنامج في Chrome من غير وضع التصفح الخفي.'; return; }
  navigator.storage?.persist?.();
  addEventListener('hashchange', () => { $('#sheet').close(); render(); }); render();
  if (!native && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  if (native && LN()) {
    if (S.remind?.on) scheduleReminder().catch(() => {});
    LN().addListener('localNotificationActionPerformed', () => { location.hash = 'backup'; });
  }
  // التنقل بين التابات (الرئيسية/الأصناف/صرف/استلام/المزيد) من غير ما يتراكم في سجل الرجوع
  document.addEventListener('click', e => {
    const n = e.target.closest('nav a'); if (!n) return;
    e.preventDefault(); if (location.hash !== n.hash) location.replace(n.hash);
  });
  // زرار الرجوع في الأندرويد
  if (native) window.Capacitor.Plugins.App.addListener('backButton', () => {
    if ($('#sheet').open) $('#sheet').close();
    else if (window.flowBack?.()) return;
    else if (/^#(items|more|op\/[A-Za-z]+)$/.test(location.hash)) location.replace('#home');
    else if (!['', '#home'].includes(location.hash)) history.back();
    else window.Capacitor.Plugins.App.exitApp();
  });
})();

// ================= شاشة الإدخال والأذونات =================
// شاشة الإدخال: إذن صرف / استلام / مرتجع / تالف في ثلاث خطوات (بيانات الإذن ← اختيار الصنف ← الكمية)
// الكمية بتتكتب من لوحة أرقام جوه البرنامج عشان كيبورد الموبايل ما ياكلش الشاشة. وصفحات الأذونات في آخر الملف.
const FLOW = ['out', 'in', 'retIn', 'retOut', 'waste'];
const needDeptT = t => t === 'out' || t === 'retIn';
const DEC = t => t === 'out' || t === 'retOut' || t === 'waste';
const drafts = {};
let curD = null;
const latin = s => String(s ?? '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).trim();
const normA = s => String(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const newDraft = type => ({type, step: 1, lines: [], dept: '', person: '', note: '', date: today(), no: null,
  cur: null, qty: '', per: '', field: 'qty', um: 'u', exp: '', chip: null, q: ''});
const draft = type => drafts[type] ??= newDraft(type);

// قسم الإذن: بيتسجل مع الإذن الجديد، والقديم بيتعرف من حركاته
const vDeptMap = () => { const m = {}; for (const x of S.moves) if (x.vid && !(x.vid in m)) m[x.vid] = x.dept || ''; return m; };
const vDept = (v, map) => v.dept ?? (map || vDeptMap())[v.id] ?? '';
// نفس دفتر الإذن = نفس النوع، ولو النوع بيتصرف لقسم (صرف/مرتجع من قسم) يبقى نفس القسم كمان
const sameBook = (v, type, dept, map) => v.type === type && (!needDeptT(type) || vDept(v, map) === dept);
// رقم الإذن الورقي المقترح = آخر رقم في نفس الدفتر + 1 (بيتعدل لو الورقي مختلف)
function suggestNo(type, dept) {
  if (needDeptT(type) && !dept) return '';
  const map = vDeptMap();
  const last = S.vouchers.filter(v => sameBook(v, type, dept, map) && /\d/.test(v.no || '')).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  const m = last?.no.match(/^(.*?)(\d+)(\D*)$/);
  return m ? m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0') + m[3] : '';
}
const noOf = D => D.no ?? suggestNo(D.type, D.dept);
// المستلمين: أكتر ٣ أسماء استلموا من نفس القسم (ترتيبهم ثابت)، وباقي الأسماء في القايمة المنسدلة
function peopleStats(D) {
  const c = new Map();
  S.moves.forEach((m, k) => { if (!m.person) return; const e = c.get(m.person) || {n: 0, dn: 0, last: 0}; e.n++; if (m.dept === D.dept) e.dn++; e.last = k; c.set(m.person, e); });
  return [...c].map(([p, e]) => ({p, ...e}));
}
const topPeople = D => peopleStats(D).sort((a, b) => b.dn - a.dn || b.n - a.n || b.last - a.last).slice(0, 3).map(x => x.p);
function allPeople(D) {
  const out = peopleStats(D).sort((a, b) => (b.dn > 0) - (a.dn > 0) || b.last - a.last).map(x => x.p);
  for (const p of S.people) if (!out.includes(p)) out.push(p);
  return out;
}
function showSug(D) {
  const box = $('#sugg'); if (!box) return;
  const q = normA(D.person.trim()), list = allPeople(D).filter(p => !q || normA(p).includes(q)).slice(0, 6);
  box.innerHTML = list.map(p => `<button type="button" data-act="pickp" data-v="${esc(p)}">${esc(p)}</button>`).join('');
  box.hidden = !list.length || (list.length === 1 && list[0] === D.person.trim());
}

// ---------- حسابات الكمية والرصيد ----------
const perOf = D => D.cur?.per || num(D.per || '0') || 0;
const unitsOf = D => { const q = num(D.qty || '0'); return D.um === 'c' ? round((q || 0) * perOf(D)) : (q || 0); };
function availOf(D) {
  const i = D.cur, r = stock(i.id), used = D.lines.filter(l => l.item.id === i.id);
  const out = {total: round(r.qty - used.reduce((a, l) => a + l.units, 0))};
  if ((D.type === 'retOut' || D.type === 'waste') && D.exp)
    out.batch = round((r.batches.find(b => b.exp === D.exp)?.qty || 0) - used.filter(l => l.exp === D.exp).reduce((a, l) => a + l.units, 0));
  return out;
}
// تنبيه الرصيد: بيظهر فورًا وإنت بتكتب
function qtyProblem(D) {
  if (!DEC(D.type) || !(num(D.qty || '0') > 0) || (D.um === 'c' && !(perOf(D) > 0))) return '';
  const u = unitsOf(D), a = availOf(D), i = D.cur;
  if (u > a.total) return `الرصيد مش كفاية، المتاح ${Math.max(a.total, 0)} ${i.unit}`;
  if (a.batch !== undefined && u > a.batch) return `الدفعة دي فيها ${Math.max(a.batch, 0)} ${i.unit} بس`;
  return '';
}

// ---------- الرسم ----------
function paint(D) {
  curD = D;
  document.body.classList.add('flow');
  $('#title').textContent = D.step === 1 ? `إذن ${TYPES[D.type]}` : D.step === 2 ? 'اختيار الصنف' : D.cur.name;
  $('#flow').innerHTML = [step1, step2, step3][D.step - 1](D);
  wire(D);
  scrollTo(0, 0);
}
const pill = (t, on, attrs) => `<button type="button" class="pill ${on ? 'on' : ''}" ${attrs}>${t}</button>`;
const lineText = (D, l) => `${l.qty} ${l.mode === 'c' ? 'كرتونة' : esc(l.item.unit)}${l.mode === 'c' ? ` (= ${l.units} ${esc(l.item.unit)})` : ''}${l.exp ? ` · ${D.type === 'in' || D.type === 'retIn' ? 'صلاحية' : 'دفعة'} ${dmy(l.exp)}` : ''}`;

function step1(D) {
  const t = D.type, dept = needDeptT(t);
  return `<div class="flowbox">
  <div class="pills">${FLOW.map(k => pill(TYPES[k], k === t, `data-act="type" data-v="${k}"`)).join('')}</div>
  <div class="row"><div class="grow"><label for="fno">رقم الإذن الورقي</label><input id="fno" inputmode="numeric" autocomplete="off" placeholder="${dept && !D.dept ? 'اختار القسم الأول' : ''}" value="${esc(noOf(D))}"></div>
  <div class="grow"><label for="fdate">${t === 'in' ? 'تاريخ الاستلام' : 'التاريخ'}</label><input type="date" id="fdate" value="${esc(D.date)}" max="${today()}"></div></div>
  ${dept ? `<label>القسم</label><div class="pills">${DEPTS.map(d => pill(d, D.dept === d, `data-act="dept" data-v="${d}"`)).join('')}</div>
  <label for="fperson">المستلم</label>
  <div class="combo"><input id="fperson" autocomplete="off" placeholder="اكتب الاسم أو اختار من القايمة" value="${esc(D.person)}"><div id="sugg" class="sug" hidden></div></div>
  <div class="pills" style="margin-top:8px">${topPeople(D).map(p => pill(esc(p), D.person.trim() === p, `data-act="person" data-v="${esc(p)}"`)).join('')}</div>` : ''}
  <label for="fnote">${t === 'waste' || t === 'retOut' ? 'السبب' : 'ملاحظة'} (اختياري)</label><input id="fnote" autocomplete="off" value="${esc(D.note)}">
  <div class="head"><h2>الأصناف (${D.lines.length})</h2>${D.lines.length ? '<button type="button" class="alt small" data-act="clear">مسح المسودة</button>' : ''}</div>
  ${D.lines.map((l, n) => `<div class="card row"><div class="grow"><b>${esc(l.item.name)}</b><div class="muted">${lineText(D, l)}</div></div>
    <button type="button" class="alt small" data-act="rm" data-v="${n}" aria-label="شيل الصنف">✕</button></div>`).join('')}
  <button type="button" class="alt wide" data-act="add">+ إضافة صنف</button></div>
  <div class="fbar"><button type="button" data-act="save">حفظ الإذن (${D.lines.length} ${D.lines.length === 1 ? 'صنف' : 'أصناف'})</button></div>`;
}

// أكتر الأصناف استخدامًا في نفس النوع آخر 90 يوم
function topItems(D) {
  const cnt = {}, from = addDays(today(), -90);
  for (const m of S.moves) if (m.type === D.type && m.date >= from) cnt[m.itemId] = (cnt[m.itemId] || 0) + 1;
  return S.items.filter(i => cnt[i.id]).sort((a, b) => cnt[b.id] - cnt[a.id] || a.name.localeCompare(b.name, 'ar')).slice(0, 15);
}
function pickRows(D) {
  const q = normA(D.q.trim()), top = topItems(D);
  const list = q ? S.items.filter(i => normA(i.name).includes(q)) : D.chip === 'top' && top.length ? top : S.items;
  return [...list].sort((a, b) => q || D.chip !== 'top' ? a.name.localeCompare(b.name, 'ar') : 0).map(i => {
    const r = stock(i.id), got = D.lines.filter(l => l.item.id === i.id).reduce((a, l) => a + l.units, 0), dim = DEC(D.type) && r.qty - got <= 0;
    return `<button type="button" class="pick ${dim ? 'dim' : ''}" data-act="pick" data-v="${esc(i.id)}"><span>${esc(i.name)}</span>
      <small>${got ? `✓ ${got} · ` : ''}الرصيد ${r.qty} ${esc(i.unit)}</small></button>`;
  }).join('') || '<p class="muted empty">مفيش نتيجة</p>';
}
function step2(D) {
  if (!D.chip) D.chip = topItems(D).length ? 'top' : 'all';
  const hasTop = topItems(D).length > 0;
  return `<div class="flowbox"><div class="row"><button type="button" class="alt small" data-act="back" aria-label="رجوع">→</button>
  <input id="fq" type="search" class="grow" placeholder="🔍 ابحث عن صنف" aria-label="بحث" autocomplete="off" value="${esc(D.q)}"></div>
  ${hasTop ? `<div class="pills" style="margin:8px 0">${pill('الأكثر استخدامًا', D.chip === 'top', 'data-act="chip" data-v="top"')}${pill('الكل', D.chip === 'all', 'data-act="chip" data-v="all"')}</div>` : '<div style="height:8px"></div>'}
  <div id="plist">${pickRows(D)}</div></div>
  <div class="fbar"><button type="button" data-act="done">تم · رجوع للإذن (${D.lines.length})</button></div>`;
}

function step3(D) {
  const i = D.cur, r = stock(i.id), t = D.type, carton = D.um === 'c', needPer = carton && !i.per;
  const extra = t === 'in' || t === 'retIn'
    ? `<label for="fexp">تاريخ الانتهاء (اختياري)</label><input type="date" id="fexp" value="${esc(D.exp)}">`
    : t === 'retOut' || t === 'waste'
      ? `<label for="fbatch">الدفعة</label><select id="fbatch"><option value="">الأقرب انتهاءً</option>${r.batches.filter(b => b.exp).map(b => `<option value="${esc(b.exp)}" ${b.exp === D.exp ? 'selected' : ''}>${esc(dmy(b.exp))} (${b.qty})</option>`).join('')}</select>` : '';
  const f = needPer && D.field === 'per' ? 'per' : 'qty';
  return `<div class="flowbox"><div class="row"><button type="button" class="alt small" data-act="back" aria-label="رجوع">→</button>
  <div class="grow"><b>${esc(i.name)}</b><div class="muted">الرصيد ${r.qty} ${esc(i.unit)}${i.per ? ` · الكرتونة ${i.per}` : ''}</div></div></div>
  ${extra}
  <div class="qd ${f === 'qty' ? 'on' : ''}" data-act="field" data-v="qty" style="margin-top:10px"><small id="dlab">${carton ? 'عدد الكراتين' : 'الكمية'} · ${esc(carton ? 'كرتونة' : i.unit)}</small><b id="dq"></b></div>
  ${needPer ? `<div class="qd ${f === 'per' ? 'on' : ''}" data-act="field" data-v="per"><small>العدد في الكرتونة</small><b id="dp"></b></div>` : ''}
  <div class="row" style="justify-content:space-between"><div class="pills">${pill(esc(i.unit), !carton, 'data-act="um" data-v="u"')}${pill('كرتونة', carton, 'data-act="um" data-v="c"')}</div><span class="muted" id="dcalc"></span></div>
  <div class="derr" id="derr" role="alert"></div>
  <div class="pad">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'b'].map(k => `<button type="button" data-act="key" data-v="${k}" ${k === 'b' ? 'aria-label="مسح"' : ''}>${k === 'b' ? '⌫' : k}</button>`).join('')}</div></div>
  <div class="fbar"><button type="button" data-act="addline">إضافة للإذن</button></div>`;
}
// تحديث العرض من غير إعادة رسم الصفحة
function upd3(D) {
  const i = D.cur, carton = D.um === 'c', needPer = carton && !i.per, f = needPer && D.field === 'per' ? 'per' : 'qty';
  $('#dq').textContent = D.qty || '0'; $('#dq').parentElement.classList.toggle('on', f === 'qty');
  if ($('#dp')) { $('#dp').textContent = D.per || '0'; $('#dp').parentElement.classList.toggle('on', f === 'per'); }
  $('#dcalc').textContent = carton && perOf(D) > 0 && num(D.qty || '0') > 0 ? `= ${unitsOf(D)} ${i.unit}` : '';
  $('#derr').textContent = qtyProblem(D);
}

function press(D, k) {
  const f = D.um === 'c' && !D.cur.per && D.field === 'per' ? 'per' : 'qty';
  let v = D[f];
  if (k === 'b') v = v.slice(0, -1);
  else if (k === '.') { if (v && !v.includes('.')) v += '.'; }
  else if (v.length < 7) v = (v === '0' ? '' : v) + k;
  D[f] = v; upd3(D);
}
function startQty(D, i) { Object.assign(D, {cur: i, qty: '', per: '', field: 'qty', um: 'u', exp: '', step: 3}); }

function addLine(D) {
  const i = D.cur, q = num(D.qty || '');
  if (!(q > 0)) return toast('اكتب الكمية', true);
  if (D.um === 'c' && !(perOf(D) > 0)) { D.field = 'per'; upd3(D); return toast('الكرتونة فيها كام؟', true); }
  const bad = qtyProblem(D); if (bad) return toast(bad, true);
  if (D.um === 'c' && !i.per) i.per = perOf(D);
  D.lines.push({item: i, qty: D.qty, mode: D.um, per: D.um === 'c' ? String(perOf(D)) : '', exp: D.exp, units: unitsOf(D)});
  toast(`اتضاف: ${i.name}`);
  // بعد الإضافة نفتح اختيار الصنف التالي علطول
  Object.assign(D, {cur: null, step: 2, q: ''}); paint(D);
}

async function saveVoucher(D) {
  const type = D.type, no = latin(noOf(D));
  if (!D.lines.length) return toast('ضيف صنف الأول', true);
  const map = vDeptMap();
  if (no && S.vouchers.some(v => sameBook(v, type, D.dept, map) && v.no === no) && !confirm(`رقم ${no} متسجل قبل كده في دفتر ${TYPES[type]}${needDeptT(type) ? ' ' + D.dept : ''}. تكمل؟`)) return;
  const vid = uid();
  const ok = await addMoves(type, D.lines.map(l => ({item: l.item, qty: l.qty, mode: l.mode, per: l.per, exp: l.exp})),
    {date: D.date, dept: D.dept, person: D.person.trim(), note: D.note.trim(), vid, voucher: {id: vid, type, no, date: D.date, at: Date.now(), dept: needDeptT(type) ? D.dept : ''}});
  if (!ok) return;
  delete drafts[type]; paint(draft(type));
  toast(`اتسجل إذن ${TYPES[type]}${no ? ' رقم ' + no : ''} ✅`);
}

function wire(D) {
  const el = $('#flow');
  el.onclick = e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act, v = b.dataset.v;
    if (a === 'type') location.replace('#op/' + v);
    else if (a === 'dept') { D.dept = v; D.no = null; paint(D); }
    else if (a === 'person' || a === 'pickp') { D.person = v; paint(D); }
    else if (a === 'add') { D.step = 2; D.q = ''; paint(D); }
    else if (a === 'rm') { D.lines.splice(+v, 1); paint(D); }
    else if (a === 'clear') { if (confirm('تمسح الأصناف اللي اتضافت؟')) { D.lines = []; paint(D); } }
    else if (a === 'save') saveVoucher(D);
    else if (a === 'back') { D.step--; paint(D); }
    else if (a === 'done') { D.step = 1; paint(D); }
    else if (a === 'chip') { D.chip = v; $('#plist').innerHTML = pickRows(D); $$('.pill', el).forEach(p => p.classList.toggle('on', p.dataset.v === v)); }
    else if (a === 'pick') {
      const i = item(v), got = D.lines.filter(l => l.item.id === v).reduce((s, l) => s + l.units, 0);
      if (DEC(D.type) && stock(v).qty - got <= 0) return toast(`${i.name}: الرصيد خلص`, true);
      startQty(D, i); paint(D); upd3(D);
    }
    else if (a === 'um') { D.um = v; D.field = 'qty'; if (v === 'u') D.per = ''; $$('[data-act=um]', el).forEach(p => p.classList.toggle('on', p.dataset.v === v)); paint(D); upd3(D); }
    else if (a === 'field') { if (v === 'per' && !$('#dp')) return; D.field = v; upd3(D); }
    else if (a === 'key') press(D, v);
    else if (a === 'addline') addLine(D);
  };
  el.oninput = e => {
    const id = e.target.id;
    if (id === 'fno') D.no = latin(e.target.value);
    else if (id === 'fperson') { D.person = e.target.value; showSug(D); $$('[data-act=person]', el).forEach(p => p.classList.toggle('on', p.dataset.v === D.person.trim())); }
    else if (id === 'fnote') D.note = e.target.value;
    else if (id === 'fq') { D.q = e.target.value; $('#plist').innerHTML = pickRows(D); }
  };
  el.onchange = e => {
    const id = e.target.id;
    if (id === 'fdate') D.date = e.target.value;
    else if (id === 'fexp' || id === 'fbatch') { D.exp = e.target.value; upd3(D); }
  };
  el.onfocusin = e => { if (e.target.id === 'fperson') showSug(D); };
  el.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } };
}
// الكيبورد مفتوح: نخفي الزرار الثابت عشان يسيب مساحة للقايمة. وأي لمسة برا الخانة بتقفله.
// الكيبورد مفتوح (الشاشة صغرت وفيه خانة متفعّلة): نخفي الزرار الثابت عشان القايمة تاخد المساحة.
// لو الكيبورد اتقفل بزرار الرجوع الشاشة بترجع لحجمها والزرار بيظهر تاني.
let maxH = innerHeight;
const kbCheck = () => { maxH = Math.max(maxH, innerHeight); document.body.classList.toggle('kb', innerHeight < maxH - 150 && !!document.activeElement?.matches?.('input,textarea')); };
addEventListener('resize', kbCheck);
addEventListener('focusout', () => setTimeout(kbCheck, 150));
addEventListener('pointerdown', e => { const a = document.activeElement; if (a?.matches?.('input,textarea') && !e.target.closest('input,textarea')) a.blur(); if (!e.target.closest('.combo')) $('#sugg')?.setAttribute('hidden', ''); });
window.flowBack = () => {
  if (!curD || !location.hash.startsWith('#op') || curD.step === 1) return false;
  curD.step--; paint(curD); return true;
};

views.op = (type = 'out', preset) => {
  if (!FLOW.includes(type)) type = 'out';
  if (!S.items.length) return [TYPES[type], '<p class="muted">ضيف أصناف الأول</p><a class="btn wide" href="#edit">➕ إضافة صنف</a>'];
  const D = draft(type); D.step = 1; D.cur = null;
  return [`إذن ${TYPES[type]}`, '<div id="flow"></div>', () => {
    if (preset && item(preset)) startQty(D, item(preset));
    paint(D); if (D.step === 3) upd3(D);
  }];
};

// ---------- الأذونات ----------
let vFilter = '', vDeptF = '';
views.vouchers = () => ['الأذونات', `<input id="vq" type="search" inputmode="search" placeholder="🔍 رقم الإذن" aria-label="بحث برقم الإذن" autocomplete="off">
  <div class="pills" id="vt" style="margin:8px 0"></div><div class="pills" id="vd" style="margin:0 0 8px"></div><div id="vl"></div>`, () => {
  const draw = () => {
    const q = latin($('#vq').value), by = {};
    for (const m of S.moves) if (m.vid) (by[m.vid] ??= []).push(m);
    const map = vDeptMap();
    let list = S.vouchers.filter(v => (!vFilter || v.type === vFilter) && (!vDeptF || vDept(v, map) === vDeptF) && (!q || (v.no || '').includes(q)))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
    const total = list.length; if (!q) list = list.slice(0, 100);
    $('#vt').innerHTML = [['', 'الكل'], ...FLOW.map(k => [k, TYPES[k]])].map(([k, t]) => pill(t, k === vFilter, `data-t="${k}"`)).join('');
    $$('#vt [data-t]').forEach(b => b.onclick = () => { vFilter = b.dataset.t; draw(); });
    $('#vd').innerHTML = [['', 'كل الأقسام'], ...DEPTS.map(d => [d, d])].map(([k, t]) => pill(t, k === vDeptF, `data-d="${k}"`)).join('');
    $$('#vd [data-d]').forEach(b => b.onclick = () => { vDeptF = b.dataset.d; draw(); });
    $('#vl').innerHTML = list.map(v => {
      const ms = by[v.id] || [], m0 = ms[0] || {};
      return `<a class="card" href="#voucher/${esc(v.id)}"><b>${TYPES[v.type]}${vDept(v, map) ? ' ' + esc(vDept(v, map)) : ''} · ${v.no ? 'رقم ' + esc(v.no) : 'بدون رقم'}</b>
        <div class="muted">${esc(v.date)} ${esc([m0.dept, m0.person].filter(Boolean).join(' - '))}</div>
        <div class="muted">${ms.length} أصناف: ${esc(ms.slice(0, 3).map(m => item(m.itemId)?.name).join('، '))}${ms.length > 3 ? '…' : ''}</div></a>`;
    }).join('') + (total > list.length ? `<p class="muted empty">آخر 100 إذن. ابحث برقم الإذن للباقي.</p>` : '') || '<p class="muted empty">مفيش أذونات. الأذونات الجديدة بتظهر هنا.</p>';
  };
  $('#vq').oninput = draw; draw();
}];
views.voucher = id => {
  const v = S.vouchers.find(x => x.id === id); if (!v) return views.vouchers();
  const ms = sortMoves(S.moves.filter(m => m.vid === id)), m0 = ms[0] || {};
  return [`إذن ${TYPES[v.type]}`, `<div class="card"><b>${TYPES[v.type]}${m0.dept ? ' ' + esc(m0.dept) : ''}</b>
    <div class="muted">${esc(m0.date || v.date)} ${esc([m0.dept, m0.person].filter(Boolean).join(' - '))} ${esc(m0.note || '')}</div></div>
    <label for="vno">رقم الإذن الورقي</label><div class="row"><input id="vno" class="grow" inputmode="numeric" value="${esc(v.no)}"><button id="vsave">حفظ</button></div>
    <h2>الأصناف (${ms.length})</h2>${ms.map(moveCard).join('')}
    <button class="danger wide" id="vdel">إلغاء الإذن كله</button>`, () => {
    $('#vsave').onclick = async () => {
      const no = latin($('#vno').value);
      const map = vDeptMap();
      if (no && S.vouchers.some(x => x.id !== id && sameBook(x, v.type, vDept(v, map), map) && x.no === no) && !confirm(`رقم ${no} متسجل قبل كده في نفس الدفتر. تكمل؟`)) return;
      S.log.push({at: new Date().toLocaleString('ar-EG'), text: `تعديل رقم إذن ${TYPES[v.type]}: من ${v.no || 'بدون رقم'} إلى ${no || 'بدون رقم'}`});
      v.no = no; await save(); toast('اتحفظ'); render(true);
    };
    $('#vdel').onclick = async () => {
      if (!confirm(`تلغي الإذن كله (${ms.length} أصناف)؟`)) return;
      const next = S.moves.filter(m => m.vid !== id);
      if (!check(next, new Set(ms.map(m => m.itemId)))) return;
      S.moves = next; S.log.push({at: new Date().toLocaleString('ar-EG'), text: `إلغاء إذن ${TYPES[v.type]} رقم ${v.no || 'بدون رقم'} (${ms.length} أصناف)`});
      await save(); toast('اتلغى'); location.hash = 'vouchers';
    };
  }];
};

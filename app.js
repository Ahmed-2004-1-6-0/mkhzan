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
  const t = $('#toast'); t.textContent = msg; t.className = err ? 'err' : ''; t.style.display = 'block';
  clearTimeout(t.timer); t.timer = setTimeout(() => t.style.display = 'none', 3500);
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

function status(i) {
  const r = stock(i.id), soon = addMonths(today(), 3), t = today(), flags = [];
  if (r.qty <= 0) flags.push(['red', 'خلص']);
  else if (i.min != null && r.qty <= i.min) flags.push(['yellow', 'قرب يخلص']);
  for (const b of r.batches) {
    if (!b.exp || b.exp > soon) continue;
    flags.push(b.exp < t ? ['red', `منتهي: ${b.qty} (${b.exp})`] : ['orange', `صلاحية قربت: ${b.qty} (${b.exp})`]);
  }
  return {...r, flags, low: r.qty <= 0 || (i.min != null && r.qty <= i.min), expiring: r.batches.some(b => b.exp && b.exp <= soon)};
}
const cartons = (i, q) => i.per && q >= i.per ? `${Math.floor(q / i.per)} كرتونة${round(q % i.per) ? ` + ${round(q % i.per)}` : ''}` : '';
function itemCard(i) {
  const s = status(i), color = ['red', 'orange', 'yellow'].find(c => s.flags.some(f => f[0] === c)) || '';
  return `<div class="card ${color}"><a class="row" href="#item/${esc(i.id)}" style="text-decoration:none;color:inherit">
    ${IMG[i.id] ? `<img class="thumb" src="${esc(IMG[i.id])}" alt="">` : '<div class="thumb"></div>'}
    <div class="grow"><b>${esc(i.name)}</b><br><span class="qty">${s.qty}</span> ${esc(i.unit)} <span class="muted">${esc(cartons(i, s.qty))}</span><br>
    ${s.flags.map(f => `<span class="badge ${f[0]}">${esc(f[1])}</span>`).join('')}</div></a>
    <div class="row" style="margin-top:8px"><a class="btn small grow" href="#op/in/${esc(i.id)}">استلام</a><a class="btn alt small grow" href="#op/out/${esc(i.id)}">صرف</a></div></div>`;
}

const views = {};
views.home = () => {
  const st = S.items.map(i => [i, status(i)]);
  const alerts = st.filter(([, s]) => s.flags.length);
  const stale = S.items.length && (!S.backup || (Date.now() - new Date(S.backup)) > 7 * 864e5);
  return ['مخزني', `${stale ? '<div class="card orange">⚠️ بقالك فترة من غير نسخة احتياطية <a class="btn small wide" href="#backup">خد نسخة دلوقتي</a></div>' : ''}
  <div class="stats"><a class="stat" href="#items"><b>${S.items.length}</b>صنف</a>
  <a class="stat" href="#items/low"><b>${st.filter(x => x[1].low).length}</b>نواقص</a>
  <a class="stat" href="#items/exp"><b>${st.filter(x => x[1].expiring).length}</b>صلاحية (٣ شهور)</a>
  <a class="stat" href="#order"><b>📝</b>قائمة الطلبيات</a></div>
  <a class="btn wide" href="#edit">➕ إضافة صنف جديد</a>
  <h2>التنبيهات</h2>${alerts.map(x => itemCard(x[0])).join('') || '<p class="muted">مفيش تنبيهات</p>'}`];
};
views.items = filter => {
  const list = S.items.filter(i => filter === 'low' ? status(i).low : filter === 'exp' ? status(i).expiring : true)
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const norm = s => s.toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
  return [filter === 'low' ? 'النواقص' : filter === 'exp' ? 'الصلاحية' : 'الأصناف',
    `<input id="q" type="search" placeholder="🔍 دور على صنف"><a class="btn wide" href="#edit" style="margin-bottom:12px">➕ إضافة صنف</a><div id="list">${list.map(itemCard).join('') || '<p class="muted">مفيش أصناف</p>'}</div>`,
    () => $('#q').oninput = e => $('#list').innerHTML = list.filter(i => norm(i.name).includes(norm(e.target.value.trim()))).map(itemCard).join('') || '<p class="muted">مفيش نتيجة</p>'];
};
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
  <label>اسم المنتج</label><input name="name" required value="${esc(i.name)}">
  <label>وحدة العد (اللي الرصيد بيتحسب بيها)</label><select name="unit">${opts([...new Set([...UNITS, i.unit])], i.unit)}</select>
  <label>بييجي في كرتونة؟ الكرتونة فيها كام (اختياري)</label><input name="per" inputmode="decimal" value="${i.per ?? ''}">
  <label>الحد الأدنى للتنبيه، بوحدة العد (اختياري)</label><input name="min" inputmode="decimal" value="${i.min ?? ''}">
  ${id ? '' : `<label>الرصيد الحالي</label><div class="row"><input name="qty" inputmode="decimal" class="grow"><select name="mode" style="width:40%"><option value="u">بالعدد</option><option value="c">بالكرتونة</option></select></div>
  <label>تاريخ صلاحية الرصيد ده (اختياري)</label><input type="date" name="exp">`}
  <label>صورة المنتج (اختياري)</label><input type="file" accept="image/*" id="pic">
  <img id="prev" class="thumb" src="${esc(IMG[id] || '')}" ${IMG[id] ? '' : 'hidden'} alt="">
  ${IMG[id] ? '<button type="button" class="alt small" id="nopic">شيل الصورة</button>' : ''}
  <button class="wide">حفظ</button></form>`, () => {
    $('#pic').onchange = async e => {
      try { img = await shrink(e.target.files[0]); $('#prev').src = img; $('#prev').hidden = false; } catch { toast('الصورة دي مش مدعومة', true); }
    };
    if ($('#nopic')) $('#nopic').onclick = () => { img = null; $('#prev').hidden = true; };
    $('#f').onsubmit = async e => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target)), name = f.name.trim();
      const per = f.per.trim() ? num(f.per) : null, min = f.min.trim() ? num(f.min) : null;
      if (!name) return toast('اكتب اسم المنتج', true);
      if (S.items.some(x => x.id !== id && x.name === name)) return toast('الصنف ده متسجل قبل كده', true);
      if (per !== null && !(per > 0) || Number.isNaN(min)) return toast('راجع الأرقام', true);
      const nid = id || uid();
      if (id) Object.assign(item(id), {name, unit: f.unit, per, min});
      else {
        let q = f.qty.trim() ? num(f.qty) : 0;
        if (Number.isNaN(q)) return toast('راجع الرصيد', true);
        if (f.mode === 'c') { if (!per) return toast('اكتب الكرتونة فيها كام', true); q = round(q * per); }
        S.items.push({id: nid, name, unit: f.unit, per, min});
        if (q > 0) S.moves.push({id: uid(), seq: S.seq++, itemId: nid, type: 'open', qty: q, date: today(), exp: f.exp});
      }
      await save(img === undefined ? {} : {[nid]: img});
      toast('اتحفظ'); location.hash = id ? 'item/' + nid : 'items';
    };
  }];
};
const moveCard = m => `<a class="card" href="#move/${esc(m.id)}" style="display:block;text-decoration:none;color:inherit">
  <b>${TYPES[m.type]}: ${m.type === 'adj' && m.qty > 0 ? '+' : ''}${m.qty} ${esc(item(m.itemId).unit)}</b> — ${esc(item(m.itemId).name)}
  <div class="muted">${esc(m.date)} ${esc([m.dept, m.person].filter(Boolean).join(' - '))} ${m.exp ? '| صلاحية ' + esc(m.exp) : ''} ${esc(m.note || '')}</div></a>`;
views.item = id => {
  const i = item(id); if (!i) return views.items();
  const s = status(i);
  return [i.name, `${itemCard(i)}${IMG[id] ? `<img src="${esc(IMG[id])}" alt="" style="max-width:100%;border-radius:12px">` : ''}
  <p class="muted">الحد الأدنى: ${i.min ?? 'مش محدد'} ${i.per ? `| الكرتونة: ${i.per}` : ''}</p>
  <div class="row" style="flex-wrap:wrap;margin-top:10px"><a class="btn alt small" href="#op/retIn/${esc(id)}">مرتجع من قسم</a><a class="btn alt small" href="#op/retOut/${esc(id)}">مرتجع للمورد</a><a class="btn alt small" href="#op/waste/${esc(id)}">تالف</a><a class="btn alt small" href="#edit/${esc(id)}">✏️ تعديل</a></div>
  <h2>الدفعات</h2>${s.batches.map(b => `<div class="card">${b.qty} ${esc(i.unit)} — ${b.exp ? 'صلاحية ' + esc(b.exp) : 'من غير تاريخ صلاحية'}</div>`).join('') || '<p class="muted">مفيش رصيد</p>'}
  <h2>الحركات (دوس على حركة لتعديلها)</h2>${sortMoves(movesOf(id)).reverse().map(moveCard).join('')}
  <button class="danger wide" id="del">مسح الصنف</button>`, () => $('#del').onclick = async () => {
    if (!confirm(`هتمسح "${i.name}" وكل حركاته نهائي. متأكد؟`)) return;
    S.items = S.items.filter(x => x.id !== id); S.moves = S.moves.filter(m => m.itemId !== id); S.counts = S.counts.filter(c => c.itemId !== id);
    S.log.push({at: new Date().toLocaleString('ar-EG'), text: `مسح صنف: ${i.name}`});
    await save({[id]: null}); location.hash = 'items';
  }];
};
views.op = (type = 'out', preset) => {
  if (!S.items.length) return [TYPES[type], '<p class="muted">ضيف أصناف الأول</p><a class="btn wide" href="#edit">➕ إضافة صنف</a>'];
  const dept = type === 'out' || type === 'retIn', sorted = [...S.items].sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const row = sel => `<div class="card line"><label>الصنف (اكتب للبحث)</label><input class="it" list="names" value="${esc(item(sel)?.name || '')}" autocomplete="off">
    <div class="muted info"></div><label>الكمية</label><div class="row"><input class="q grow" inputmode="decimal"><select class="mode" style="width:40%"><option value="u">بالعدد</option><option value="c">بالكرتونة</option></select></div>
    <div class="perbox" hidden><label>الكرتونة فيها كام</label><input class="per" inputmode="decimal"></div>
    ${type === 'in' ? '<label>تاريخ الصلاحية (اختياري)</label><input type="date" class="exp">' : ''}
    ${type === 'retOut' || type === 'waste' ? '<label>من أنهي دفعة</label><select class="exp"></select>' : ''}
    <button type="button" class="alt small rm" style="margin-top:8px">شيل السطر</button></div>`;
  return [TYPES[type], `<div class="row" style="flex-wrap:wrap">${['in', 'out', 'retIn', 'retOut', 'waste'].map(t => `<a class="btn small ${t === type ? '' : 'alt'}" href="#op/${t}">${TYPES[t]}</a>`).join('')}</div>
  <datalist id="names">${sorted.map(i => `<option value="${esc(i.name)}">`).join('')}</datalist>
  <label>${type === 'in' ? 'تاريخ الاستلام' : 'التاريخ'}</label><input type="date" id="date" value="${today()}" max="${today()}">
  ${dept ? `<label>القسم</label><select id="dept"><option value="">اختار القسم</option>${opts(DEPTS)}</select>
  <label>اسم الشخص</label><input id="person" list="people" autocomplete="off"><datalist id="people">${S.people.map(p => `<option value="${esc(p)}">`).join('')}</datalist>` : ''}
  <label>ملاحظة ${type === 'waste' || type === 'retOut' ? '(السبب)' : '(اختياري)'}</label><input id="note">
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
      $('.it', el).oninput = pick; pick();
      $('.mode', el).onchange = e => $('.perbox', el).hidden = e.target.value !== 'c';
      $('.rm', el).onclick = () => $$('.line').length > 1 && el.remove();
    };
    wire($('.line'));
    $('#more').onclick = () => { $('#lines').insertAdjacentHTML('beforeend', row()); wire($('#lines').lastElementChild); };
    $('#ok').onclick = async () => {
      const date = $('#date').value, d = $('#dept')?.value, person = $('#person')?.value.trim(), note = $('#note').value.trim();
      if (!date || date > today()) return toast('راجع التاريخ', true);
      if (dept && (!d || !person)) return toast('اختار القسم واكتب اسم الشخص', true);
      const add = []; let seq = S.seq;
      for (const el of $$('.line')) {
        const i = S.items.find(x => x.name === $('.it', el).value.trim());
        if (!i) return toast('اختار الصنف من القائمة في كل سطر', true);
        let q = num($('.q', el).value);
        if (!(q > 0)) return toast(`اكتب كمية صحيحة: ${i.name}`, true);
        if ($('.mode', el).value === 'c') {
          const per = num($('.per', el).value);
          if (!(per > 0)) return toast(`الكرتونة فيها كام؟ ${i.name}`, true);
          q = round(q * per); if (!i.per) i.per = per;
        }
        add.push({id: uid() + add.length, seq: seq++, itemId: i.id, type, qty: q, date, exp: $('.exp', el)?.value || '', dept: d || '', person: person || '', note});
      }
      const next = [...S.moves, ...add];
      if (!check(next, new Set(add.map(m => m.itemId)))) return;
      S.moves = next; S.seq = seq;
      if (person && !S.people.includes(person)) S.people.push(person);
      $('#ok').disabled = true; await save(); toast('اتسجل ✅'); location.hash = 'items';
    };
  }];
};
views.move = id => {
  const m = S.moves.find(x => x.id === id); if (!m) return views.moves();
  const i = item(m.itemId), dept = m.type === 'out' || m.type === 'retIn';
  return ['تعديل حركة', `<div class="card"><b>${TYPES[m.type]}</b> — ${esc(i.name)}</div>
  <label>الكمية (${esc(i.unit)})</label><input id="q" inputmode="decimal" value="${Math.abs(m.qty)}">
  <label>التاريخ</label><input type="date" id="date" value="${esc(m.date)}" max="${today()}">
  <label>الصلاحية</label><input type="date" id="exp" value="${esc(m.exp || '')}">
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
views.more = () => ['المزيد', [['count', '🧮 الجرد الفعلي'], ['export', '📊 تصدير إكسل'], ['depts', '🏷️ استهلاك الأقسام'], ['order', '📝 قائمة الطلبيات'], ['moves', '🧾 سجل الحركات'], ['log', '🕘 سجل التعديلات'], ['backup', '💾 النسخة الاحتياطية']].map(([h, t]) => `<a class="btn alt wide" href="#${h}">${t}</a>`).join('')];
views.order = () => {
  const low = S.items.map(i => [i, status(i)]).filter(x => x[1].low);
  const text = `طلبية المخزن ${today()}\n` + low.map(([i, s]) => `- ${i.name}: المتبقي ${s.qty} ${i.unit}`).join('\n');
  return ['قائمة الطلبيات', low.length ? `<textarea id="t" rows="12">${esc(text)}</textarea><button class="wide" id="wa">إرسال واتساب</button>` : '<p class="muted">مفيش نواقص</p>',
    () => $('#wa') && ($('#wa').onclick = () => window.open('https://wa.me/?text=' + encodeURIComponent($('#t').value), '_blank'))];
};
views.count = () => ['الجرد الفعلي', `<p class="muted">اكتب العدد الموجود فعلاً للأصناف اللي جردتها بس، وسيب الباقي فاضي.</p>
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
  sheet('الأرصدة الحالية', ['المنتج', 'الوحدة', 'الرصيد', 'يعادل كراتين', 'الحد الأدنى', 'أقرب صلاحية', 'الحالة'], items.map(i => {
    const s = status(i);
    return [i.name, i.unit, s.qty, cartons(i, s.qty), i.min ?? '', s.batches.find(b => b.exp)?.exp || '', s.flags.map(f => f[1]).join('، ')];
  }));
  sheet('جرد الفترة', ['المنتج', 'الوحدة', 'أول المدة', 'استلام', 'صرف', 'مرتجع من الأقسام', 'مرتجع للمورد', 'تالف', 'تسوية جرد', 'آخر المدة'], items.map(i => {
    const p = period(movesOf(i.id), from, to);
    return [i.name, i.unit, p.first, p.in, p.out, p.retIn, p.retOut, p.waste, p.adj, p.last];
  }));
  sheet('الحركات', ['التاريخ', 'النوع', 'المنتج', 'الكمية', 'الوحدة', 'القسم', 'الشخص', 'الصلاحية', 'ملاحظة'],
    sortMoves(S.moves).filter(m => m.date >= from && m.date <= to).sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq)
      .map(m => [m.date, TYPES[m.type], item(m.itemId).name, m.qty, item(m.itemId).unit, m.dept || '', m.person || '', m.exp || '', m.note || '']));
  sheet('استهلاك الأقسام', ['القسم', 'المنتج', 'الوحدة', 'صرف', 'مرتجع', 'الصافي'], deptRows(from, to).map(x => [x.dept, x.i.name, x.i.unit, x.out, x.ret, round(x.out - x.ret)]));
  sheet('الجرد الفعلي', ['التاريخ', 'المنتج', 'رصيد البرنامج', 'الفعلي', 'الفرق'], S.counts.filter(c => c.date >= from && c.date <= to).map(c => [c.date, item(c.itemId).name, c.system, c.actual, c.diff]));
  const soon = addMonths(today(), 3);
  sheet('الصلاحية', ['المنتج', 'الكمية', 'الوحدة', 'الصلاحية', 'الحالة'], items.flatMap(i => stock(i.id).batches.filter(b => b.exp && b.exp <= soon).map(b => [i.name, b.qty, i.unit, b.exp, b.exp < today() ? 'منتهي' : 'قرب'])));
  sheet('النواقص', ['المنتج', 'المتبقي', 'الوحدة', 'الحد الأدنى'], items.filter(i => status(i).low).map(i => [i.name, stock(i.id).qty, i.unit, i.min ?? '']));
  wb.Workbook = {Views: [{RTL: true}]};
  return wb;
}
views.export = () => ['تصدير إكسل', `<p class="muted">الفترة الافتراضية من أول الشهر لحد النهارده. الملف هينزل في التنزيلات.</p>${range()}<button class="wide" id="ok">⬇️ تنزيل شيت الإكسل</button>`, () => $('#ok').onclick = () => {
  const a = $('#from').value, b = $('#to').value;
  if (!a || !b || a > b) return toast('راجع التواريخ', true);
  XLSX.writeFile(buildBook(a, b), `makhzan_${a}_${b}.xlsx`);
}];
function validBackup(d) {
  const str = v => typeof v === 'string', ids = new Set(d?.state?.items?.map(i => i.id));
  return d?.app === 'makhzan' && Number.isFinite(d.state?.seq) && ['items', 'moves', 'people', 'counts', 'log'].every(k => Array.isArray(d.state[k]))
    && d.state.items.every(i => str(i.id) && str(i.name) && str(i.unit) && (i.per === null || Number.isFinite(i.per)) && (i.min === null || Number.isFinite(i.min)))
    && d.state.moves.every(m => ids.has(m.itemId) && TYPES[m.type] && Number.isFinite(m.qty) && str(m.date) && Number.isFinite(m.seq))
    && d.state.counts.every(c => ids.has(c.itemId) && [c.system, c.actual, c.diff].every(Number.isFinite));
}
views.backup = () => ['النسخة الاحتياطية', `<p class="muted">آخر نسخة: ${S.backup ? esc(S.backup.slice(0, 10)) : 'مفيش'}</p>
  <button class="wide" id="down">⬇️ تنزيل نسخة احتياطية</button><p class="muted" style="margin-top:8px">بعد التنزيل ارفعها على Drive أو ابعتها لنفسك.</p>
  <h2>استرجاع نسخة</h2><input type="file" id="up" accept=".json,application/json">`, () => {
  $('#down').onclick = async () => {
    S.backup = new Date().toISOString(); await save();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({app: 'makhzan', state: S, images: IMG})], {type: 'application/json'}));
    a.download = `makhzan_backup_${today()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); render();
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
function render() {
  const [name, ...args] = (location.hash.slice(1) || 'home').split('/');
  const [title, html, after] = (views[name] || views.home)(...args);
  $('#title').textContent = title; $('#view').innerHTML = html; after?.(); scrollTo(0, 0);
  $$('nav a').forEach(a => a.classList.toggle('on', a.hash === '#' + [name, ...args.slice(0, name === 'op' ? 1 : 0)].join('/') || (name === 'home' && a.hash === '#home')));
}
(async () => {
  try {
    db = await openDB();
    S = await req(db.transaction('kv').objectStore('kv').get('state')) || S;
    const store = db.transaction('img').objectStore('img');
    const [keys, vals] = await Promise.all([req(store.getAllKeys()), req(store.getAll())]);
    keys.forEach((k, n) => IMG[k] = vals[n]);
  } catch { $('#view').textContent = 'مش قادر أفتح قاعدة البيانات. افتح البرنامج في Chrome من غير وضع التصفح الخفي.'; return; }
  navigator.storage?.persist?.();
  addEventListener('hashchange', render); render();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
})();

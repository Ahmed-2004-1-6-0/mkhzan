// شاشة الإدخال: إذن صرف / استلام / مرتجع / تالف في ثلاث خطوات (بيانات الإذن ← اختيار الصنف ← الكمية)
// الكمية بتتكتب من لوحة أرقام جوه البرنامج عشان كيبورد الموبايل ما ياكلش الشاشة. وصفحات الأذونات في آخر الملف.
const FLOW = ['out', 'in', 'retIn', 'retOut', 'waste'];
const needDeptT = t => t === 'out' || t === 'retIn';
const DEC = t => t === 'out' || t === 'retOut' || t === 'waste';
const drafts = {};
let curD = null;
const latin = s => String(s ?? '').replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).trim();
const normA = s => String(s).toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
const newDraft = type => ({type, step: 1, lines: [], dept: '', person: '', newp: false, note: '', date: today(), no: null,
  cur: null, qty: '', per: '', field: 'qty', um: 'u', exp: '', chip: null, q: ''});
const draft = type => drafts[type] ??= newDraft(type);

// رقم الإذن الورقي المقترح = آخر رقم من نفس النوع + 1 (بيتعدل لو الورقي مختلف)
function suggestNo(type) {
  const last = S.vouchers.filter(v => v.type === type && /\d/.test(v.no || '')).sort((a, b) => (b.at || 0) - (a.at || 0))[0];
  const m = last?.no.match(/^(.*?)(\d+)(\D*)$/);
  return m ? m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0') + m[3] : '';
}
const noOf = D => D.no ?? suggestNo(D.type);
function recentPeople(D) {
  const out = [];
  if (D.person && !D.newp) out.push(D.person);
  for (let k = S.moves.length - 1; k >= 0 && out.length < 8; k--) { const p = S.moves[k].person; if (p && !out.includes(p)) out.push(p); }
  for (const p of S.people) if (out.length < 8 && !out.includes(p)) out.push(p);
  return out;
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
  <div class="row"><div class="grow"><label for="fno">رقم الإذن الورقي</label><input id="fno" inputmode="numeric" autocomplete="off" value="${esc(noOf(D))}"></div>
  <div class="grow"><label for="fdate">${t === 'in' ? 'تاريخ الاستلام' : 'التاريخ'}</label><input type="date" id="fdate" value="${esc(D.date)}" max="${today()}"></div></div>
  ${dept ? `<label>القسم</label><div class="pills">${DEPTS.map(d => pill(d, D.dept === d, `data-act="dept" data-v="${d}"`)).join('')}</div>
  <label>المستلم</label><div class="pills">${recentPeople(D).map(p => pill(esc(p), D.person === p && !D.newp, `data-act="person" data-v="${esc(p)}"`)).join('')}
  ${pill('+ اسم جديد', D.newp, 'data-act="newp"')}</div>
  ${D.newp ? `<input id="fperson" placeholder="اسم المستلم" autocomplete="off" value="${esc(D.person)}" style="margin-top:6px">` : ''}` : ''}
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
  if (no && S.vouchers.some(v => v.type === type && v.no === no) && !confirm(`رقم ${no} متسجل قبل كده في ${TYPES[type]}. تكمل؟`)) return;
  const vid = uid();
  const ok = await addMoves(type, D.lines.map(l => ({item: l.item, qty: l.qty, mode: l.mode, per: l.per, exp: l.exp})),
    {date: D.date, dept: D.dept, person: D.person.trim(), note: D.note.trim(), vid, voucher: {id: vid, type, no, date: D.date, at: Date.now()}});
  if (!ok) return;
  delete drafts[type]; paint(draft(type));
  toast(`اتسجل إذن ${TYPES[type]}${no ? ' رقم ' + no : ''} ✅`);
}

function wire(D) {
  const el = $('#flow');
  el.onclick = e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act, v = b.dataset.v;
    if (a === 'type') location.hash = 'op/' + v;
    else if (a === 'dept') { D.dept = v; paint(D); }
    else if (a === 'person') { D.person = v; D.newp = false; paint(D); }
    else if (a === 'newp') { D.newp = true; D.person = ''; paint(D); $('#fperson').focus(); }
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
    else if (id === 'fperson') D.person = e.target.value;
    else if (id === 'fnote') D.note = e.target.value;
    else if (id === 'fq') { D.q = e.target.value; $('#plist').innerHTML = pickRows(D); }
  };
  el.onchange = e => {
    const id = e.target.id;
    if (id === 'fdate') D.date = e.target.value;
    else if (id === 'fexp' || id === 'fbatch') { D.exp = e.target.value; upd3(D); }
  };
  el.onkeydown = e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); e.target.blur(); } };
}
// الكيبورد مفتوح: نخفي الزرار الثابت عشان يسيب مساحة للقايمة. وأي لمسة برا الخانة بتقفله.
// الكيبورد مفتوح (الشاشة صغرت وفيه خانة متفعّلة): نخفي الزرار الثابت عشان القايمة تاخد المساحة.
// لو الكيبورد اتقفل بزرار الرجوع الشاشة بترجع لحجمها والزرار بيظهر تاني.
let maxH = innerHeight;
const kbCheck = () => { maxH = Math.max(maxH, innerHeight); document.body.classList.toggle('kb', innerHeight < maxH - 150 && !!document.activeElement?.matches?.('input,textarea')); };
addEventListener('resize', kbCheck);
addEventListener('focusout', () => setTimeout(kbCheck, 150));
addEventListener('pointerdown', e => { const a = document.activeElement; if (a?.matches?.('input,textarea') && !e.target.closest('input,textarea')) a.blur(); });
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
let vFilter = '';
views.vouchers = () => ['الأذونات', `<input id="vq" type="search" inputmode="search" placeholder="🔍 رقم الإذن" aria-label="بحث برقم الإذن" autocomplete="off">
  <div class="pills" id="vt" style="margin:8px 0"></div><div id="vl"></div>`, () => {
  const draw = () => {
    const q = latin($('#vq').value), by = {};
    for (const m of S.moves) if (m.vid) (by[m.vid] ??= []).push(m);
    let list = S.vouchers.filter(v => (!vFilter || v.type === vFilter) && (!q || (v.no || '').includes(q)))
      .sort((a, b) => b.date.localeCompare(a.date) || (b.at || 0) - (a.at || 0));
    const total = list.length; if (!q) list = list.slice(0, 100);
    $('#vt').innerHTML = [['', 'الكل'], ...FLOW.map(k => [k, TYPES[k]])].map(([k, t]) => pill(t, k === vFilter, `data-t="${k}"`)).join('');
    $$('#vt [data-t]').forEach(b => b.onclick = () => { vFilter = b.dataset.t; draw(); });
    $('#vl').innerHTML = list.map(v => {
      const ms = by[v.id] || [], m0 = ms[0] || {};
      return `<a class="card" href="#voucher/${esc(v.id)}"><b>${TYPES[v.type]} · ${v.no ? 'رقم ' + esc(v.no) : 'بدون رقم'}</b>
        <div class="muted">${esc(v.date)} ${esc([m0.dept, m0.person].filter(Boolean).join(' - '))}</div>
        <div class="muted">${ms.length} أصناف: ${esc(ms.slice(0, 3).map(m => item(m.itemId)?.name).join('، '))}${ms.length > 3 ? '…' : ''}</div></a>`;
    }).join('') + (total > list.length ? `<p class="muted empty">آخر 100 إذن. ابحث برقم الإذن للباقي.</p>` : '') || '<p class="muted empty">مفيش أذونات. الأذونات الجديدة بتظهر هنا.</p>';
  };
  $('#vq').oninput = draw; draw();
}];
views.voucher = id => {
  const v = S.vouchers.find(x => x.id === id); if (!v) return views.vouchers();
  const ms = sortMoves(S.moves.filter(m => m.vid === id)), m0 = ms[0] || {};
  return [`إذن ${TYPES[v.type]}`, `<div class="card"><b>${TYPES[v.type]}</b>
    <div class="muted">${esc(m0.date || v.date)} ${esc([m0.dept, m0.person].filter(Boolean).join(' - '))} ${esc(m0.note || '')}</div></div>
    <label for="vno">رقم الإذن الورقي</label><div class="row"><input id="vno" class="grow" inputmode="numeric" value="${esc(v.no)}"><button id="vsave">حفظ</button></div>
    <h2>الأصناف (${ms.length})</h2>${ms.map(moveCard).join('')}
    <button class="danger wide" id="vdel">إلغاء الإذن كله</button>`, () => {
    $('#vsave').onclick = async () => {
      const no = latin($('#vno').value);
      if (no && S.vouchers.some(x => x.id !== id && x.type === v.type && x.no === no) && !confirm(`رقم ${no} متسجل قبل كده. تكمل؟`)) return;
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

// منطق المخزن: كل الأرصدة والدفعات بتتحسب من سجل الحركات
const TYPES = {open:'رصيد أول', in:'استلام', out:'صرف', retIn:'مرتجع من قسم', retOut:'مرتجع للمورد', waste:'تالف', adj:'تسوية جرد', redate:'تعديل تاريخ'};
const round = n => Math.round(n * 1000) / 1000;
const sortMoves = a => [...a].sort((x, y) =>
  (x.type === 'open' ? 0 : 1) - (y.type === 'open' ? 0 : 1) || x.date.localeCompare(y.date) || x.seq - y.seq);
const delta = m => m.type === 'redate' ? 0 : ['out', 'retOut', 'waste'].includes(m.type) ? -m.qty : m.qty;

function replay(moves) {
  let batches = [], used = [], qty = 0;
  const add = (exp, q) => {
    const b = batches.find(b => b.exp === exp);
    if (b) b.qty = round(b.qty + q); else batches.push({exp, qty: q});
  };
  for (const m of sortMoves(moves)) {
    if (m.type === 'redate') {
      // نقل كمية من دفعة بتاريخ لدفعة بتاريخ تاني من غير تغيير الرصيد
      const b = batches.find(b => b.exp === m.fromExp), t = Math.min(b?.qty || 0, m.qty);
      if (t) { b.qty = round(b.qty - t); add(m.exp || '', t); batches = batches.filter(b => b.qty > 0); }
      continue;
    }
    const d = delta(m);
    qty = round(qty + d);
    if (qty < 0) return {error: m, qty, batches: []};
    if (d > 0) {
      let left = d;
      if (m.type === 'retIn' && !m.exp) {
        for (let i = used.length - 1; i >= 0 && left > 0; i--) {
          const u = used[i];
          if (u.dept !== m.dept) continue;
          const t = Math.min(u.qty, left);
          add(u.exp, t); u.qty = round(u.qty - t); left = round(left - t);
        }
      }
      if (left > 0) add(m.exp || '', left);
    } else {
      let left = -d;
      // الأقرب انتهاءً يتصرف الأول، إلا لو اتحددت دفعة
      batches.sort((a, b) => (b.exp === m.exp) - (a.exp === m.exp) || (a.exp || '9999').localeCompare(b.exp || '9999'));
      for (const b of batches) {
        const t = Math.min(b.qty, left);
        if (!t) continue;
        b.qty = round(b.qty - t); left = round(left - t);
        if (m.type === 'out') used.push({exp: b.exp, qty: t, dept: m.dept});
      }
      batches = batches.filter(b => b.qty > 0);
    }
  }
  batches.sort((a, b) => (a.exp || '9999').localeCompare(b.exp || '9999'));
  return {qty, batches};
}

function period(moves, from, to) {
  const r = {first: 0, in: 0, out: 0, retIn: 0, retOut: 0, waste: 0, adj: 0};
  for (const m of moves) {
    if (m.date > to) continue;
    if (m.date < from) r.first += delta(m);
    else if (m.type === 'open') r.first += m.qty;
    else if (m.type !== 'redate') r[m.type] += m.qty;
  }
  for (const k in r) r[k] = round(r[k]);
  r.last = round(r.first + r.in - r.out + r.retIn - r.retOut - r.waste + r.adj);
  return r;
}

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function addDays(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  return iso(new Date(y, m - 1, d + n));
}
function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const last = new Date(y, m - 1 + n + 1, 0).getDate();
  return iso(new Date(y, m - 1 + n, Math.min(d, last)));
}
// يقبل الأرقام العربية
function num(s) {
  s = String(s).trim().replace(/[٠-٩]/g, c => '٠١٢٣٤٥٦٧٨٩'.indexOf(c)).replace(/[٫,]/g, '.');
  return /^(\d+(\.\d*)?|\.\d+)$/.test(s) ? round(Number(s)) : NaN;
}
if (typeof module !== 'undefined') module.exports = {replay, period, addMonths, addDays, num};

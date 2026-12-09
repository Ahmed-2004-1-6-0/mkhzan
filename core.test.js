// تشغيل: node core.test.js
const assert = require('assert');
const {replay, period, addMonths, num} = require('./core.js');
let seq = 1;
const mv = (type, qty, date, extra = {}) => ({id: 'x' + seq, seq: seq++, type, qty, date, exp: '', dept: '', person: '', ...extra});

// الصرف بيبدأ من الأقرب انتهاءً
let r = replay([mv('open', 5, '2026-01-01', {exp: '2026-06-01'}), mv('in', 5, '2026-01-02', {exp: '2026-03-01'}), mv('out', 6, '2026-01-03', {dept: 'مطبخ', person: 'أ'})]);
assert.deepStrictEqual(r.batches, [{exp: '2026-06-01', qty: 4}]); assert.strictEqual(r.qty, 4);
// صرف أكتر من الرصيد = خطأ
assert.ok(replay([mv('open', 2, '2026-01-01'), mv('out', 3, '2026-01-02')]).error);
// المرتجع من القسم بيرجع لنفس دفعة الصرف
r = replay([mv('open', 5, '2026-01-01', {exp: '2026-03-01'}), mv('in', 5, '2026-01-02', {exp: '2026-06-01'}), mv('out', 3, '2026-01-03', {dept: 'بار', person: 'ب'}), mv('retIn', 2, '2026-01-04', {dept: 'بار', person: 'ب'})]);
assert.strictEqual(r.qty, 9); assert.deepStrictEqual(r.batches.map(b => [b.exp, b.qty]), [['2026-03-01', 4], ['2026-06-01', 5]]);
// مرتجع للمورد من دفعة محددة
r = replay([mv('open', 4, '2026-01-01', {exp: '2026-03-01'}), mv('in', 4, '2026-01-02', {exp: '2026-06-01'}), mv('retOut', 3, '2026-01-03', {exp: '2026-06-01'})]);
assert.deepStrictEqual(r.batches.map(b => [b.exp, b.qty]), [['2026-03-01', 4], ['2026-06-01', 1]]);
// تعديل تاريخ ما بيغيرش الرصيد
r = replay([mv('open', 5, '2026-01-01', {exp: '2026-03-01'}), mv('redate', 2, '2026-01-02', {fromExp: '2026-03-01', exp: '2026-09-01'})]);
assert.strictEqual(r.qty, 5); assert.deepStrictEqual(r.batches.map(b => [b.exp, b.qty]), [['2026-03-01', 3], ['2026-09-01', 2]]);
// جرد الفترة
const ms = [mv('open', 10, '2026-01-01'), mv('out', 4, '2026-02-10'), mv('in', 6, '2026-02-15'), mv('waste', 1, '2026-03-02')];
assert.deepStrictEqual(period(ms, '2026-02-01', '2026-02-28'), {first: 10, in: 6, out: 4, retIn: 0, retOut: 0, waste: 0, adj: 0, last: 12});
// تواريخ وأرقام
assert.strictEqual(addMonths('2026-01-31', 1), '2026-02-28'); assert.strictEqual(addMonths('2026-12-09', -1), '2026-11-09');
assert.strictEqual(num('٣٫٥'), 3.5); assert.ok(Number.isNaN(num('abc')));
console.log('كل الاختبارات نجحت');

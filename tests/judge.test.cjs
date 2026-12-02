// 判定・一致率・称号・表彰の試験（仕様 docs/01_spec.md §2・§5、D5・D6・D9）
const test = require('node:test');
const assert = require('node:assert/strict');
const J = require('../src/judge.js');

const notes = [{ ms: 1000, lane: 0 }, { ms: 1200, lane: 1 }, { ms: 2000, lane: 2 }];

test('判定の幅: ±70 パーフェクト、±150 OK、外は空打ち', () => {
  const j = new J.Judge(notes);
  assert.deepEqual(j.tap(1070, 0), { kind: 'p', i: 0 });
  assert.deepEqual(j.tap(1350, 1), { kind: 'o', i: 1 });
  assert.deepEqual(j.tap(1700, 2), { kind: 'x' });
  assert.deepEqual(j.counts(), { p: 1, o: 1, m: 1, x: 1, n: 3 });
});

test('判定の幅の境界: 70/71、150/151', () => {
  const one = () => new J.Judge([{ ms: 1000, lane: 0 }]);
  assert.equal(one().tap(1070, 0).kind, 'p'); assert.equal(one().tap(930, 0).kind, 'p');
  assert.equal(one().tap(1071, 0).kind, 'o'); assert.equal(one().tap(929, 0).kind, 'o');
  assert.equal(one().tap(1150, 0).kind, 'o'); assert.equal(one().tap(850, 0).kind, 'o');
  assert.equal(one().tap(1151, 0).kind, 'x'); assert.equal(one().tap(849, 0).kind, 'x');
});

test('レーン違いはミス（音符は使われる）', () => {
  const j = new J.Judge(notes);
  assert.deepEqual(j.tap(1000, 3), { kind: 'm', i: 0 });
  assert.deepEqual(j.tap(1000, 0), { kind: 'x' }); // もう取られている
});

test('一番近い、まだの音符に当たる（同じ近さなら早い方）', () => {
  const j = new J.Judge(notes);
  assert.equal(j.tap(1110, 1).i, 1); // 1200 の方が近い
  const k = new J.Judge(notes);
  assert.equal(k.tap(1100, 0).i, 0); // 等距離→早い方
});

test('同じ時刻の音符（12小節のバスドラム＋シンバル）: 同じレーンを先に当てる・同時押し', () => {
  const two = [{ ms: 500, lane: 0 }, { ms: 500, lane: 3 }];
  const j = new J.Judge(two);
  assert.deepEqual(j.tap(505, 3), { kind: 'p', i: 1 });
  assert.deepEqual(j.tap(506, 0), { kind: 'p', i: 0 });
  const k = new J.Judge(two);
  assert.deepEqual(k.tap(500, 2), { kind: 'm', i: 0 }); // どちらのレーンでもない→近い（同じなら早い番号）をミス
  assert.deepEqual(k.tap(500, 3), { kind: 'p', i: 1 });
  // 同じレーンが遠く、ほかのレーンが近いときも同じレーンを取る
  const m = new J.Judge([{ ms: 1000, lane: 1 }, { ms: 1100, lane: 2 }]);
  assert.deepEqual(m.tap(1090, 1), { kind: 'o', i: 0 });
});

test('expire: 150ms を過ぎた音符はミス', () => {
  const j = new J.Judge(notes);
  assert.deepEqual(j.expire(1150), []);
  assert.deepEqual(j.expire(1151), [0]);
  assert.deepEqual(j.tap(1040, 0), { kind: 'x' }); // 1000 は済み、1200 は幅の外
});

test('judgeAll', () => {
  const c = J.judgeAll(notes, [{ ms: 2010, lane: 2 }, { ms: 990, lane: 0 }, { ms: 1500, lane: 0 }]);
  assert.deepEqual(c, { p: 2, o: 0, m: 1, x: 1, n: 3 });
});

test('一致率: 空打ちも分母に。0件は0（D9）', () => {
  assert.equal(J.rateOf({ p: 2, o: 1, m: 1, x: 0, n: 4 }), 0.75);
  assert.equal(J.rateOf({ p: 2, o: 0, m: 0, x: 2, n: 2 }), 0.5);
  assert.equal(J.rateOf({ p: 0, o: 0, m: 0, x: 0, n: 0 }), 0);
  assert.equal(J.groupRate([]), 0);
  const third = { p: 1, o: 0, m: 2, x: 0, n: 3 };
  assert.equal(J.groupRate([third, third, third]), 33);
  assert.equal(J.groupRate([{ p: 1, o: 0, m: 0, x: 0, n: 1 }, { p: 0, o: 0, m: 1, x: 0, n: 1 }]), 50);
  assert.equal(J.groupRate([{ p: 7, o: 0, m: 3, x: 0, n: 10 }]), 70);
});

test('称号と次の称号', () => {
  assert.equal(J.titleOf(100), '奇跡のオーケストラ');
  assert.equal(J.titleOf(80), '町の人気バンド');
  assert.equal(J.titleOf(79), '学芸会の前日');
  assert.equal(J.titleOf(99), '世界ツアー決定'); assert.equal(J.titleOf(95), '世界ツアー決定'); assert.equal(J.titleOf(94), 'プロの楽団');
  assert.equal(J.titleOf(90), 'プロの楽団'); assert.equal(J.titleOf(89), '町の人気バンド');
  assert.equal(J.titleOf(0), '楽器がかわいそう');
  assert.deepEqual(J.nextTitle(79), { need: 1, title: '町の人気バンド' });
  assert.equal(J.nextTitle(100), null);
});

test('表彰: 合奏マスター（同率は全員）、ノーミス、アドリブ王（空打ち0なら無し）', () => {
  const a = J.awards({
    A: { p: 4, o: 0, m: 0, x: 0, n: 4 },
    B: { p: 2, o: 2, m: 0, x: 0, n: 4 },
    C: { p: 1, o: 0, m: 3, x: 3, n: 4 },
  });
  assert.deepEqual(a.master, ['A', 'B']);
  assert.deepEqual(a.nomiss, ['A', 'B']);
  assert.deepEqual(a.adlib, ['C']);
  assert.deepEqual(J.awards({ A: { p: 1, o: 0, m: 0, x: 0, n: 1 } }).adlib, []);
  assert.deepEqual(J.awards({}), { master: [], nomiss: [], adlib: [] });
});

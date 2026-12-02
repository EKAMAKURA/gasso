// 進行の再生の試験（仕様 docs/01_spec.md §4・受け入れ基準 4）
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/engine.js');
const G = require('../src/songs.js');

const song = G.songById('kirakira');
const T0 = 1_000_000;
const meta = (o) => Object.assign({ players: ['a', 'b'], names: { a: 'A', b: 'B' }, host: 'a', song: 'kirakira', inst: ['piano', 'bass'], tune: true, ver: 1, createdAt: T0 }, o || {});
const to = (f, t) => ({ k: 'to', f, t });
const nOf = (inst) => song.parts[inst].length;
const res = (inst, t, o) => Object.assign({ p: nOf(inst), o: 0, m: 0, x: 0, n: nOf(inst), t }, o || {});

/** tune→draw→trial→play の to を並べる（全員 ok は使わない） */
function toPlay(m) {
  const log = [], times = {};
  let t = m.createdAt;
  if (m.tune) { t += E.T.TUNE; log.push(to('tune', t)); }
  t += E.T.DRAW; log.push(to('draw', t));
  t += E.T.TRIAL; log.push(to('trial', t));
  times.play = t; times.pt = E.playTimes(song, t);
  return { log, times };
}

test('本番の時刻: S＝t0＋5000、カウント4拍、曲の終わり', () => {
  const p = E.playTimes(song, 0);
  assert.deepEqual(p, { beat: 600, S: 5000, S0: 7400, end: 7400 + 48 * 600 });
});

test('場面の並び（tune あり・なし）と締め切り', () => {
  let st = E.replay(meta(), {});
  assert.equal(st.phase, 'tune'); assert.equal(st.deadline, T0 + 60000); assert.equal(st.mark, 'tune');
  st = E.replay(meta({ tune: false }), {});
  assert.equal(st.phase, 'draw'); assert.equal(st.start, T0); assert.equal(st.deadline, T0 + 7000);
  const m = meta();
  const { log, times } = toPlay(m);
  st = E.replay(m, { log });
  assert.equal(st.phase, 'play'); assert.equal(st.start, times.play); assert.equal(st.deadline, times.pt.end + 1500);
  assert.deepEqual(st.done, { a: false, b: false });
  log.push(to('play', times.pt.end + 1500));
  st = E.replay(m, { log });
  assert.equal(st.phase, 'wait'); assert.equal(st.deadline, times.pt.end + 1500 + 10000);
  log.push(to('wait', st.deadline));
  st = E.replay(m, { log });
  assert.equal(st.phase, 'result'); assert.equal(st.mark, null); assert.equal(st.deadline, null);
  assert.equal(st.result.rate, 0, '全員記録なし'); assert.equal(st.result.per[0].c, null);
});

test('締め切り前・印違いの to は無視', () => {
  const m = meta();
  let st = E.replay(m, { log: [to('tune', T0 + 59999)] });
  assert.equal(st.phase, 'tune');
  st = E.replay(m, { log: [to('draw', T0 + 70000)] });
  assert.equal(st.phase, 'tune');
  st = E.replay(m, { log: [{ k: 'next', f: 'tune', t: T0 + 70000 }] });
  assert.equal(st.phase, 'tune');
});

test('早締め: 全員の ok（最後の t）、範囲外・参加者でない ok は無視', () => {
  const m = meta();
  let st = E.replay(m, { ok: { a: { t: T0 + 3000 } } });
  assert.equal(st.phase, 'tune'); assert.deepEqual(st.okd, { a: true, b: false });
  st = E.replay(m, { ok: { a: { t: T0 + 3000 }, b: { t: T0 + 5000 }, z: { t: T0 } } });
  assert.equal(st.phase, 'draw'); assert.equal(st.start, T0 + 5000);
  st = E.replay(m, { ok: { a: { t: T0 + 3000 }, b: { t: T0 - 1 } } });
  assert.equal(st.phase, 'tune', 't0 より前の ok');
  // tune が to で終わったあとの ok は効かない
  st = E.replay(m, { log: [to('tune', T0 + 60000)], ok: { a: { t: T0 + 3000 }, b: { t: T0 + 61000 } } });
  assert.equal(st.phase, 'draw'); assert.equal(st.start, T0 + 60000);
});

test('結果: wait より前に全員の res が届けば wait はすぐ終わる・一致率', () => {
  const m = meta();
  const { log, times } = toPlay(m);
  const end = times.pt.end;
  const r = { a: res('piano', end + 100), b: res('bass', end + 200, { p: nOf('bass') - 4, m: 4 }) };
  let st = E.replay(m, { log, res: r });
  assert.equal(st.phase, 'play'); assert.deepEqual(st.done, { a: true, b: true });
  log.push(to('play', end + 1500));
  st = E.replay(m, { log, res: r });
  assert.equal(st.phase, 'result'); assert.equal(st.start, end + 1500, 'wait の t0 で終わる');
  const rb = (nOf('bass') - 4) / nOf('bass');
  assert.equal(st.result.rate, Math.floor(((1 + rb) / 2) * 100 + 1e-9));
  assert.deepEqual(st.result.awards.master, ['a']);
  assert.deepEqual(st.result.awards.nomiss, ['a']);
});

test('res の検査: 時刻（S より前）・数・形、参加者でない pid', () => {
  const m = meta();
  const { log, times } = toPlay(m);
  const S = times.pt.S;
  log.push(to('play', times.pt.end + 1500), to('wait', times.pt.end + 11500));
  const check = (rb) => E.replay(m, { log, res: { a: res('piano', S + 10), b: rb, z: res('bass', S) } }).result.per[1].c;
  assert.equal(check(res('bass', S - 1)), null, 'S より前');
  assert.equal(check(res('bass', S, { n: nOf('bass') + 1 })), null, '音符の数違い');
  assert.equal(check(res('bass', S, { p: 1 })), null, 'p+o+m≠n');
  assert.equal(check(res('bass', S, { x: 1000 })), null, '999 超');
  assert.equal(check(res('bass', S, { x: 1.5 })), null, '整数でない');
  assert.equal(check(res('piano', S)), null, '別の楽器の数');
  assert.ok(check(res('bass', S, { x: 3 })));
  const st = E.replay(m, { log, res: { a: res('piano', S + 10), z: res('bass', S) } });
  assert.deepEqual(Object.keys(st.result.awards.nomiss), ['0']);
});

test('wait が to で終わったあとに届いた res は入らない（同じ記録なら同じ状態）', () => {
  const m = meta();
  const { log, times } = toPlay(m);
  const wEnd = times.pt.end + 1500 + 10000;
  log.push(to('play', times.pt.end + 1500), to('wait', wEnd));
  const r = { a: res('piano', times.pt.end + 100), b: res('bass', wEnd + 1) };
  const st = E.replay(m, { log, res: r });
  assert.equal(st.result.per[1].c, null);
  assert.equal(st.result.per[0].rate, 1);
  assert.equal(st.result.rate, 100, '記録のある人だけで平均');
  assert.deepEqual(E.replay(m, { log, res: r }), st);
});

test('楽器の割り当て（1・5・6・7・8人）', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const n of [1, 5, 6, 7, 8]) for (let k = 0; k < 30; k++) {
    const inst = E.drawInst(n, rnd);
    assert.equal(inst.length, n);
    assert.equal(new Set(inst).size, Math.min(n, 6), n + '人');
    const ps = Array.from({ length: n }, (_, i) => 'p' + i);
    assert.equal(E.badMeta(meta({ players: ps, host: 'p0', inst })), null);
  }
});

test('不正な meta で止まる', () => {
  const bad = [
    { players: [] }, { players: ['a', 'a'], inst: ['piano', 'bass'] }, { host: 'z' }, { song: 'kaeru' }, { song: 'nope' },
    { inst: ['piano'] }, { inst: ['piano', 'piano'] }, { inst: ['piano', 'flute'] }, { tune: 1 }, { createdAt: 'x' },
    { players: 'abcdefghi'.split(''), host: 'a', inst: 'abcdefghi'.split('').map((_, i) => G.INST_IDS[i % 6]) },
    { players: 'abcdefg'.split(''), host: 'a', inst: ['piano', 'piano', 'bass', 'bass', 'violin', 'guitar', 'trumpet'] },
  ];
  for (const o of bad) { const st = E.replay(meta(o), {}); assert.ok(st.stopped, JSON.stringify(o)); assert.equal(st.deadline, null); }
  assert.ok(E.replay(null, {}).stopped);
});

test('伴奏になる楽器', () => {
  const st = E.replay(meta(), {});
  assert.deepEqual(E.accompOf(st), ['percussion', 'guitar', 'trumpet', 'violin']);
});

// 進行の再生の試験（仕様 docs/01_spec.md §4・受け入れ基準 4）
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/engine.js');
const G = require('../src/songs.js');

const song = G.songById('kirakira');
const T0 = 1_000_000;
const meta = (o) => Object.assign({ players: ['a', 'b'], names: { a: 'A', b: 'B' }, host: 'a', song: 'kirakira', roles: ['melody', 'bass'], inst: ['piano', 'bass'], tune: true, ver: E.ENGINE_VER, createdAt: T0 }, o || {});
const to = (f, t) => ({ k: 'to', f, t });
const nOf = (role) => song.parts[role].length; // 音符の数は役割（パート）で引く（仕様 §2）
const res = (role, t, o) => Object.assign({ p: nOf(role), o: 0, m: 0, x: 0, n: nOf(role), t }, o || {});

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
  assert.deepEqual(E.playTimes(G.songById('kaeru'), 0), { beat: 600, S: 5000, S0: 7400, end: 7400 + 32 * 600 }, '8小節の曲（§15）');
  assert.deepEqual(E.playTimes(G.songById('silent'), 0), { beat: 600, S: 5000, S0: 6800, end: 6800 + 72 * 600 }, '3拍子・カウント3拍（§17）');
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
  const r = { a: res('melody', end + 100), b: res('bass', end + 200, { p: nOf('bass') - 4, m: 4 }) };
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
  const check = (rb) => E.replay(m, { log, res: { a: res('melody', S + 10), b: rb, z: res('bass', S) } }).result.per[1].c;
  assert.equal(check(res('bass', S - 1)), null, 'S より前');
  assert.equal(check(res('bass', S, { n: nOf('bass') + 1 })), null, '音符の数違い');
  assert.equal(check(res('bass', S, { p: 1 })), null, 'p+o+m≠n');
  assert.equal(check(res('bass', S, { x: 1000 })), null, '999 超');
  assert.equal(check(res('bass', S, { x: 1.5 })), null, '整数でない');
  assert.equal(check(res('melody', S)), null, '別の役割の数');
  assert.ok(check(res('bass', S, { x: 3 })));
  const st = E.replay(m, { log, res: { a: res('melody', S + 10), z: res('bass', S) } });
  assert.deepEqual(Object.keys(st.result.awards.nomiss), ['0']);
});

test('wait が to で終わったあとに届いた res は入らない（同じ記録なら同じ状態）', () => {
  const m = meta();
  const { log, times } = toPlay(m);
  const wEnd = times.pt.end + 1500 + 10000;
  log.push(to('play', times.pt.end + 1500), to('wait', wEnd));
  const r = { a: res('melody', times.pt.end + 100), b: res('bass', wEnd + 1) };
  const st = E.replay(m, { log, res: r });
  assert.equal(st.result.per[1].c, null);
  assert.equal(st.result.per[0].rate, 1);
  assert.equal(st.result.rate, 100, '記録のある人だけで平均');
  assert.deepEqual(E.replay(m, { log, res: r }), st);
});

test('役割と楽器の割り当て（1〜8人）: 旋律が必ずいる・配る順・楽器のくじ', () => {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const melodyInst = new Set();
  for (let n = 1; n <= 8; n++) for (let k = 0; k < 40; k++) {
    const { roles, inst } = E.drawRoles(n, rnd);
    assert.equal(roles.length, n); assert.equal(inst.length, n);
    assert.ok(roles.includes('melody'), n + '人でも旋律がいる');
    assert.deepEqual(roles.slice().sort(), G.rolesFor(n).sort(), n + '人の役割');
    roles.forEach((r, i) => { if (G.VOICE_ROLES.includes(r)) assert.ok(G.VOICES.includes(inst[i])); else assert.equal(inst[i], r); });
    melodyInst.add(inst[roles.indexOf('melody')]);
    const ps = Array.from({ length: n }, (_, i) => 'p' + i);
    assert.equal(E.badMeta(meta({ players: ps, host: 'p0', roles, inst })), null);
  }
  assert.deepEqual([...melodyInst].sort(), ['piano', 'trumpet', 'violin'], '旋律の楽器は3つともくじで出る');
});

test('不正な meta で止まる（理由まで確かめる）', () => {
  const bad = [
    [{ players: [] }, '参加者'], [{ players: ['a', 'a'] }, '参加者'], [{ host: 'z' }, '親'], [{ song: 'tengoku' }, '曲'], [{ song: 'nope' }, '曲'], [{ song: 'shogatsu' }, '曲'],
    [{ roles: undefined }, '役割'], [{ roles: ['melody'] }, '役割'], [{ roles: ['bass', 'percussion'], inst: ['bass', 'percussion'] }, '役割'],
    [{ roles: ['melody', 'melody'], inst: ['piano', 'piano'] }, '役割'],
    [{ inst: ['piano'] }, '楽器'], [{ inst: ['guitar', 'bass'] }, '楽器'], [{ inst: ['piano', 'guitar'] }, '楽器'],
    [{ players: ['a', 'b', 'c', 'd', 'e'], roles: ['melody', 'bass', 'percussion', 'guitar', 'harmony'], inst: ['piano', 'bass', 'percussion', 'guitar', 'piano'] }, '楽器'],
    [{ players: 'abcdefg'.split(''), roles: G.rolesFor(7), inst: ['piano', 'bass', 'percussion', 'guitar', 'violin', 'trumpet', 'violin'] }, '楽器'],
    [{ tune: 1 }, '時刻'], [{ createdAt: 'x' }, '時刻'],
    [{ players: 'abcdefghi'.split(''), roles: G.rolesFor(8).concat(['bass']), inst: G.rolesFor(8).concat(['bass']) }, '参加者'],
  ];
  for (const [o, why] of bad) { const st = E.replay(meta(o), {}); assert.equal(st.stopped, why, JSON.stringify(o)); assert.equal(st.deadline, null); }
  assert.ok(E.replay(null, {}).stopped);
  // 準備中（ready:false）の曲も '曲' で止まる（§18 で準備中の曲が無くなったので、試験の中だけ一時的に足す。実装レビュー 低3）
  G.SONGS.push({ id: 'zz_wip', title: '試験用', genre: '童謡', ready: false });
  try { assert.equal(E.replay(meta({ song: 'zz_wip' }), {}).stopped, '曲', '準備中の曲'); } finally { G.SONGS.pop(); }
  assert.equal(G.songById('zz_wip'), null, '試験用の曲は取り除いた');
  assert.equal(E.badMeta(meta({ players: 'abcdefg'.split(''), roles: G.rolesFor(7), inst: ['piano', 'bass', 'percussion', 'guitar', 'violin', 'trumpet', 'piano'] })), null, '7人: 旋律2人は同じ楽器');
});

test('旋律＝トランペット・ハモリ＝ピアノの卓: 楽譜は役割で引き、res の n が合う', () => {
  const m = meta({ players: ['a', 'b', 'c', 'd', 'e'], roles: ['harmony', 'bass', 'melody', 'guitar', 'percussion'], inst: ['piano', 'bass', 'trumpet', 'guitar', 'percussion'] });
  const { log, times } = toPlay(m);
  const end = times.pt.end;
  const r = { a: res('harmony', end), b: res('bass', end), c: res('melody', end), d: res('guitar', end), e: res('percussion', end) };
  log.push(to('play', end + 1500));
  const st = E.replay(m, { log, res: r });
  assert.equal(st.phase, 'result'); assert.equal(st.result.rate, 100);
  assert.deepEqual(st.role, { a: 'harmony', b: 'bass', c: 'melody', d: 'guitar', e: 'percussion' });
  assert.equal(st.inst.c, 'trumpet');
  assert.deepEqual(st.result.per.map((x) => x.role + ':' + x.inst), ['harmony:piano', 'bass:bass', 'melody:trumpet', 'guitar:guitar', 'percussion:percussion']);
  const wrong = E.replay(m, { log: log.concat([to('wait', end + 1500 + 10000)]), res: Object.assign({}, r, { c: res('fills', end) }) });
  assert.equal(wrong.phase, 'result');
  assert.equal(wrong.result.per[2].c, null, '別の役割の音符の数は無効');
  assert.deepEqual(E.accompOf(st), [], '4人以上は伴奏なし');
});

test('伴奏になる役割: 誰も持っていないベース・パーカッション・ギターだけ', () => {
  assert.deepEqual(E.accompOf(E.replay(meta({ players: ['a'], roles: ['melody'], inst: ['violin'] }), {})), ['bass', 'percussion', 'guitar']);
  assert.deepEqual(E.accompOf(E.replay(meta(), {})), ['percussion', 'guitar']);
  assert.deepEqual(E.accompOf(E.replay(meta({ players: ['a', 'b', 'c'], roles: ['percussion', 'melody', 'bass'], inst: ['percussion', 'trumpet', 'bass'] }), {})), ['guitar']);
});

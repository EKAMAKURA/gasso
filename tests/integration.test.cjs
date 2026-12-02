// 模擬 RTDB に実ルール（台帳の全ゲーム分）を載せた結合試験（仕様 §4〜§6、受け入れ基準 6）
// 実行: node --experimental-eventsource --test tests/integration.test.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const F = require('../src/famnet.js');
const G = require('../src/game.js');
const E = require('../src/engine.js');
const S = require('../src/songs.js');
const { createMock } = require('./mock_rtdb.cjs');
const { combinedRules } = require(path.join(__dirname, '..', '..', 'ゲーム仕様書', 'tools', 'make_rules.cjs'));

const PASS = 'gasso結合試験の合言葉-0123456789';
let NOW = 1_000_000;
let mock, base, fk;
const lcg = (seed) => { let x = seed >>> 0; return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; }; };
test.before(async () => {
  fk = await F.familyKey(PASS);
  mock = createMock(combinedRules(fk), { clock: () => NOW });
  base = 'http://127.0.0.1:' + (await mock.listen());
});
test.after(() => mock.close());
test.afterEach(async () => { const c = tree().current; if (c) await G.Actions.abort(client(), c); });
const client = () => new F.DbClient(base, fk + '/' + G.ID);
const tree = () => ((mock.tree() || {})[fk] || {})[G.ID] || {};
const view = () => G.derive(tree());
const people = (n, from) => Array.from({ length: n }, (_, i) => ({ pid: 'p' + (i + (from || 0)), name: 'ひと' + (i + (from || 0)) }));
const nOf = (song, role) => S.songById(song).parts[role].length; // 音符の数は役割で引く（仕様 §2）

/**
 * 1ゲームを通す。countsOf(table, st, pid) → {p,o,m,x}（null なら結果を書かない）。tune は全員 OK で早締め、ほかは duty の to
 */
async function playThrough(db, countsOf) {
  for (let guard = 0; guard < 50; guard++) {
    const { table, st } = view();
    if (st.phase === 'result') return { table, st };
    if (st.phase === 'tune') {
      NOW = st.start + 3000;
      for (const p of st.P) assert.ok(await G.Actions.ok(db, table.id, p), 'OK を書けた');
      assert.equal(view().st.phase, 'draw', '全員の OK で早締め');
      continue;
    }
    if (st.phase === 'play') {
      NOW = st.times.end + 100;
      for (const p of st.P) {
        const c = countsOf(table, st, p);
        if (c) assert.ok(await G.Actions.res(db, table.id, p, Object.assign({ n: nOf(table.meta.song, st.role[p]) }, c)), '結果を書けた');
      }
    }
    NOW = Math.max(NOW, st.deadline + G.TO_GRACE);
    const d = G.duty(tree(), table, st, NOW);
    assert.equal(d && d.kind, 'to', st.mark + ' で時間切れを書く');
    assert.ok(await G.Actions.act(db, table.id, d.n, { p: 'p0', f: d.f }));
  }
  throw new Error('終わらない');
}
const perfect = (table, st, p) => ({ p: nOf(table.meta.song, st.role[p]), o: 0, m: 0, x: 0 });

test('8小節の曲（かえるの合唱・§15）を2人で最後まで通す', async () => {
  const db = client();
  await G.Actions.setSong(db, 'kaeru');
  const on = people(2);
  const tid = await G.Actions.start(db, tree(), on, 'p0', lcg(5), NOW);
  assert.ok(tid);
  assert.equal(view().table.meta.song, 'kaeru');
  const { table, st } = await playThrough(db, perfect);
  assert.equal(st.result.rate, 100);
  assert.deepEqual(st.result.per.map((x) => x.c && x.c.n), on.map((p) => nOf('kaeru', st.role[p.pid])), '音符の数は かえる の役割で');
  assert.equal(st.times.end - st.times.S0, 32 * 600, '32拍');
  await G.Actions.abort(db, table.id);
});

test('16小節の曲（ジングルベル・§16）を3人で最後まで通す（実装レビュー 低1）', async () => {
  const db = client();
  await G.Actions.setSong(db, 'jingle');
  const on = people(3);
  const tid = await G.Actions.start(db, tree(), on, 'p0', lcg(7), NOW);
  assert.ok(tid);
  assert.equal(view().table.meta.song, 'jingle');
  const { table, st } = await playThrough(db, perfect);
  assert.equal(st.result.rate, 100);
  assert.deepEqual(st.result.per.map((x) => x.c && x.c.n), on.map((p) => nOf('jingle', st.role[p.pid])));
  assert.equal(st.times.end - st.times.S0, 64 * 600, '64拍');
  await G.Actions.abort(db, table.id);
});

test('3拍子の曲（きよしこの夜・§17）を2人で最後まで通す', async () => {
  const db = client();
  await G.Actions.setSong(db, 'silent');
  const on = people(2);
  const tid = await G.Actions.start(db, tree(), on, 'p0', lcg(11), NOW);
  assert.ok(tid);
  assert.equal(view().table.meta.song, 'silent');
  const { table, st } = await playThrough(db, perfect);
  assert.equal(st.result.rate, 100);
  assert.deepEqual(st.result.per.map((x) => x.c && x.c.n), on.map((p) => nOf('silent', st.role[p.pid])));
  assert.equal(st.times.end - st.times.S0, 72 * 600, '72拍'); assert.equal(st.times.S0 - st.times.S, 3 * 600, 'カウント3拍');
  await G.Actions.abort(db, table.id);
});

for (const n of [1, 3, 8]) {
  test(n + '人で通し → 殿堂 → もう1回（音合わせを飛ばし、親を引き継ぐ）', async () => {
    const db = client();
    await G.Actions.setSong(db, 'random');
    const on = people(n);
    const host = on[n - 1].pid;
    const tid = await G.Actions.start(db, tree(), on, host, lcg(n), NOW);
    assert.ok(tid);
    let { table, st } = view();
    assert.equal(table.meta.host, host); assert.ok(S.readySongs().some((x) => x.id === table.meta.song), 'おまかせは遊べる曲から');
    const song = table.meta.song;
    assert.equal(table.meta.tune, n > 1, '1人は音合わせなし');
    assert.equal(st.phase, n > 1 ? 'tune' : 'draw');
    assert.equal(new Set(table.meta.inst).size, Math.min(n, 6));
    assert.ok(table.meta.roles.includes('melody'), n + '人でも旋律がいる'); assert.deepEqual(table.meta.roles.slice().sort(), S.rolesFor(n).sort());
    // p0 は全部ぴったり、p1 は半分ミス、ほかは書かない（記録なし）
    ({ table, st } = await playThrough(db, (tb, s, p) => {
      if (p === 'p0') return perfect(tb, s, p);
      if (p === 'p1') { const k = nOf(tb.meta.song, s.role[p]); return { p: k - Math.floor(k / 2), o: 0, m: Math.floor(k / 2), x: 0 }; }
      return null;
    }));
    const k1 = n > 1 ? nOf(song, st.role.p1) : 0;
    const expect = n > 1 ? Math.floor(((1 + (k1 - Math.floor(k1 / 2)) / k1) / 2) * 100 + 1e-9) : 100;
    assert.equal(st.result.rate, expect, '一致率（記録のある人だけ）');
    assert.equal(st.result.per.filter((x) => x.c).length, Math.min(n, 2));
    // 殿堂: duty が1件書く。二度は書けない
    const d = G.duty(tree(), table, st, NOW);
    assert.equal(d.kind, 'hall');
    assert.ok(await G.Actions.writeHall(db, table, st));
    assert.equal(await G.Actions.writeHall(db, table, st), false, '殿堂は一度だけ');
    assert.equal(G.duty(tree(), table, st, NOW), null);
    const h = tree().hall[tid];
    assert.equal(h.rate, expect); assert.equal(h.pass, expect >= 80); assert.equal(Object.keys(h.names).length, n, 'names は全員');
    // もう1回: 押したのは p0 でも、親は前の親。同じ顔ぶれなら音合わせなし
    const t2 = await G.Actions.after(db, tree(), table, st, 'again', 'p0', on, lcg(99), NOW);
    assert.ok(t2 && t2 !== tid);
    const v = view();
    assert.equal(v.table.meta.host, host, 'もう1回は前の親を引き継ぐ');
    assert.equal(v.table.meta.tune, false); assert.equal(v.st.phase, 'draw');
    assert.equal(v.table.meta.song, song, 'もう1回は同じ曲');
    await G.Actions.abort(db, t2);
  });
}

test('もう1回に新しい人が入ると音合わせが入る（D11）', async () => {
  const db = client();
  await G.Actions.start(db, tree(), people(2), 'p0', lcg(21), NOW);
  const { table, st } = await playThrough(db, perfect);
  const t2 = await G.Actions.after(db, tree(), table, st, 'again', 'p1', people(3), lcg(22), NOW);
  assert.ok(t2);
  assert.equal(view().table.meta.tune, true);
  assert.equal(view().st.phase, 'tune');
});

test('全員記録なしなら殿堂に書かない（D16）', async () => {
  const db = client();
  const tid = await G.Actions.start(db, tree(), people(2), 'p0', lcg(31), NOW);
  const { table, st } = await playThrough(db, () => null);
  assert.equal(st.result.rate, 0);
  assert.equal(G.duty(tree(), table, st, NOW), null);
  assert.equal(await G.Actions.after(db, tree(), table, st, 'lobby', 'p0', people(2), lcg(1), NOW), 'lobby');
  assert.equal((tree().hall || {})[tid], undefined);
});

test('殿堂: 結果発表の直後に「曲を変える」を押しても残る・current でないゲームには書けない', async () => {
  const db = client();
  const tidA = await G.Actions.start(db, tree(), people(1), 'p0', lcg(41), NOW);
  const a = await playThrough(db, perfect);
  await db.remove('current'); // 殿堂を書かないまま待合室へ戻った
  const tidB = await G.Actions.start(db, tree(), people(1), 'p0', lcg(42), a.table.meta.createdAt); // 片付けの基準を A の開始時刻に（A を残す）
  assert.ok(tree().tables[tidA]);
  assert.equal(await G.Actions.writeHall(db, a.table, a.st), false, 'current でない A の殿堂');
  assert.equal(tree().current, tidB);
  await G.Actions.abort(db, tidB);
  const tidC = await G.Actions.start(db, tree(), people(2), 'p0', lcg(43), NOW);
  const c = await playThrough(db, perfect);
  assert.equal(await G.Actions.after(db, tree(), c.table, c.st, 'lobby', 'p1', people(2), lcg(4), NOW), 'lobby');
  assert.equal(tree().hall[tidC].rate, 100, 'after を書く端末が先に殿堂を書く');
  assert.equal(tree().current, undefined);
});

test('同時に「音合わせへ」を押しても1つだけ', async () => {
  const a = client(), b = client();
  const snap = tree();
  const [r1, r2] = await Promise.all([G.Actions.start(a, snap, people(2), 'p0', lcg(1), NOW), G.Actions.start(b, snap, people(2), 'p1', lcg(2), NOW)]);
  assert.equal([r1, r2].filter(Boolean).length, 1);
  await G.Actions.abort(a, r1 || r2);
});

test('ルール: 決まっていない場所・形の違う記録は拒否', async () => {
  const db = client();
  const tid = await G.Actions.start(db, tree(), people(2), 'p0', lcg(6), NOW);
  const { table } = view();
  const T = 'tables/' + tid, SV = F.SERVER_TIME;
  await assert.rejects(db.put('junk', 1), F.DeniedError);
  await assert.rejects(db.put('settings', { song: 'x'.repeat(21) }), F.DeniedError);
  await assert.rejects(db.put('settings', { song: 'kirakira', extra: 1 }), F.DeniedError);
  await assert.rejects(db.put(T + '/meta', table.meta), F.DeniedError, 'meta の上書き');
  await assert.rejects(db.put(T + '/other', 1), F.DeniedError);
  await assert.rejects(db.put(T + '/ok/zz', { t: SV }), F.DeniedError, '参加者でない pid の OK');
  await assert.rejects(db.put(T + '/ok/p0', { t: 5 }), F.DeniedError, 't はサーバー時刻');
  assert.ok(await G.Actions.ok(db, tid, 'p0'));
  assert.equal(await G.Actions.ok(db, tid, 'p0'), false, 'OK は一度だけ');
  const r = { p: 1, o: 0, m: 0, x: 0, n: 1, t: SV };
  await assert.rejects(db.put(T + '/res/zz', r), F.DeniedError, '参加者でない pid の結果');
  await assert.rejects(db.put(T + '/res/p0', Object.assign({}, r, { x: 1000 })), F.DeniedError, '999 まで');
  await assert.rejects(db.put(T + '/res/p0', Object.assign({}, r, { y: 1 })), F.DeniedError);
  await assert.rejects(db.put(T + '/log/a0', { p: 'p0', k: 'next', f: 'tune', t: SV }), F.DeniedError, 'k は to だけ');
  await assert.rejects(db.put(T + '/after', { k: 'x', by: 'p0', t: SV }), F.DeniedError);
  // meta: 参加者と楽器の数が違う・9人
  const mt = (o) => Object.assign({ players: ['a', 'b'], names: { a: 'A', b: 'B' }, host: 'a', song: 'kirakira', roles: ['melody', 'bass'], inst: ['piano', 'bass'], tune: true, ver: 1, createdAt: SV }, o);
  await assert.rejects(db.put('tables/zz4/meta', mt({ roles: ['melody'] })), F.DeniedError, '役割の数');
  await assert.rejects(db.put('tables/zz5/meta', mt({ roles: undefined })), F.DeniedError, '役割がない');
  await assert.rejects(db.put('tables/zz1/meta', mt({ inst: ['piano'] })), F.DeniedError, '楽器の数');
  await assert.rejects(db.put('tables/zz2/meta', mt({ players: 'abcdefghi'.split(''), roles: 'abcdefghi'.split('').map(() => 'melody'), inst: 'abcdefghi'.split('').map(() => 'piano') })), F.DeniedError, '9人');
  await assert.rejects(db.put('tables/zz3/meta', mt({ tune: 'yes' })), F.DeniedError);
  await assert.rejects(G.Actions.start(db, Object.assign({}, tree(), { current: null }), people(9), 'p0', lcg(1), NOW), /8人まで/);
  // 殿堂: 曲・pass の不一致、current の tid と違う名前
  const h = { tid, song: table.meta.song, rate: 85, pass: true, names: { 0: 'ひと0' }, t: SV };
  await assert.rejects(db.put('hall/' + tid, Object.assign({}, h, { song: S.readySongs().find((x) => x.id !== table.meta.song).id })), F.DeniedError, '曲が違う');
  await assert.rejects(db.put('hall/' + tid, Object.assign({}, h, { pass: false })), F.DeniedError, 'pass が rate と合わない');
  await assert.rejects(db.put('hall/' + tid, Object.assign({}, h, { rate: 101, pass: true })), F.DeniedError);
  await assert.rejects(db.put('hall/' + tid, Object.assign({}, h, { names: { 8: 'x' } })), F.DeniedError);
  await assert.rejects(db.put('hall/other', h), F.DeniedError, '名前と tid が違う');
  await db.put('hall/' + tid, h);
  await assert.rejects(db.remove('hall/' + tid), F.DeniedError, '殿堂は消せない');
  // 中止後は書けない
  assert.ok(await G.Actions.abort(db, tid));
  assert.equal(await G.Actions.ok(db, tid, 'p1'), false);
  assert.equal(await G.Actions.act(db, tid, 0, { p: 'p0', f: 'tune' }), false);
});

test('after は一度だけ・片付け: after のあと止まったら8秒後に待合室へ', async () => {
  const db = client();
  const tid = await G.Actions.start(db, tree(), people(1), 'p0', lcg(8), NOW);
  await playThrough(db, perfect);
  await db.put('tables/' + tid + '/after', { k: 'again', by: 'p0', t: F.SERVER_TIME }); // 書いた端末がそこで止まった
  await assert.rejects(db.put('tables/' + tid + '/after', { k: 'lobby', by: 'p1', t: F.SERVER_TIME }), F.DeniedError, 'after は一度だけ');
  assert.equal(await G.Actions.res(db, tid, 'p0', { p: 0, o: 0, m: 0, x: 0, n: 0 }), false, 'after のあとは書けない');
  const v = view();
  assert.equal(G.duty(tree(), v.table, v.st, NOW + G.AFTER_STALL - 1), null);
  assert.equal(G.duty(tree(), v.table, v.st, NOW + G.AFTER_STALL).kind, 'cleanup');
  assert.ok(await G.Actions.cleanup(db, tid));
  assert.equal(tree().current, undefined);
});

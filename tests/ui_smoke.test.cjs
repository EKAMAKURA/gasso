// 画面コードの通し試験（ブラウザ無しで実行するため、最小限の DOM 代役を使う。仕様 §8、受け入れ基準 7）
// public/index.html の script をそのまま独立した環境で動かす。DOM 代役は ../この音ドーレだ/tests/ui_smoke.test.cjs と同じもの。
// 加えて模擬の AudioContext（予約した音を数える）を入れ、中止で予約した音が止まること（D14）を確かめる。
// 時計: 画面の Date と模擬サーバーの時計を同じ「ずらし量 SHIFT」で進める（時間切れは画面の当番が書く）。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const F = require('../src/famnet.js');
const G = require('../src/game.js');
const J = require('../src/judge.js');
const SG = require('../src/songs.js');
const { createMock } = require('./mock_rtdb.cjs');
const { combinedRules } = require(path.join(__dirname, '..', '..', 'ゲーム仕様書', 'tools', 'make_rules.cjs'));

let SHIFT = 0;
const RealDate = Date;
class ShiftDate extends RealDate {
  constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + SHIFT); }
  static now() { return RealDate.now() + SHIFT; }
}

// ---- DOM 代役 ----
class Text { constructor(t) { this.nodeType = 3; this.data = String(t); this.parent = null; } get textContent() { return this.data; } }
class El {
  constructor(tag) { this.nodeType = 1; this.tagName = tag.toUpperCase(); this.attrs = {}; this.children = []; this.parent = null; this.ls = {}; this.style = {}; this.value = ''; this.checked = false; this.disabled = false; this._cls = new Set(); }
  get className() { return [...this._cls].join(' '); }
  set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  get classList() { const s = this._cls; return { toggle: (c, on) => (on ?? !s.has(c)) ? s.add(c) : s.delete(c), add: (c) => s.add(c), contains: (c) => s.has(c) }; }
  get id() { return this.attrs.id; }
  set id(v) { this.attrs.id = v; }
  set innerHTML(v) { this.children = []; this.html = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); }
  setAttribute(k, v) { if (k === 'value') this.value = v; else if (k === 'disabled') this.disabled = true; else if (k === 'class') this.className = v; this.attrs[k] = String(v); }
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.replaceChildren(new Text(v)); }
  append(...xs) { for (const x of xs) { const n = (x == null || typeof x !== 'object') ? new Text(String(x)) : x; n.parent = this; this.children.push(n); } }
  replaceChildren(...xs) { this.children = []; this.append(...xs); }
  addEventListener(t, f) { (this.ls[t] = this.ls[t] || []).push(f); }
  fire(t, ev) { for (const f of this.ls[t] || []) f(Object.assign({ type: t, target: this, preventDefault() {}, isComposing: false }, ev)); }
  all() { const out = []; const rec = (n) => { for (const c of n.children) if (c.nodeType === 1) { out.push(c); rec(c); } }; rec(this); return out; }
}
// ---- 模擬 AudioContext（ShiftDate で進む。音源の始まりの時刻とつながりを覚える） ----
function makeAudio() {
  const nodes = [];
  const param = () => ({ setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime(v) { if (v <= 0) throw new Error('指数の変化で 0 以下'); } });
  class Ctx {
    constructor() { this.state = 'running'; this.t0 = ShiftDate.now(); this.sampleRate = 8000; this.destination = this.node(); }
    get currentTime() { return (ShiftDate.now() - this.t0) / 1000; }
    resume() { return Promise.resolve(); }
    node(extra) { const n = Object.assign({ out: [], connect(d) { n.out.push(d); return d; }, disconnect() { n.out = []; } }, extra || {}); nodes.push(n); return n; }
    src(extra) { const n = this.node(extra); n.start = (t) => { if (!Number.isFinite(t)) throw new Error('start が数でない'); n.startT = t; }; n.stop = () => {}; return n; }
    createGain() { return this.node({ gain: param() }); }
    createOscillator() { return this.src({ frequency: param() }); }
    createBiquadFilter() { return this.node({ frequency: param(), Q: param() }); }
    createBuffer(c, len, sr) { return { sampleRate: sr, getChannelData: () => new Float32Array(len) }; }
    createBufferSource() { return this.src({}); }
  }
  let ctx = null;
  class AudioContext extends Ctx { constructor() { super(); ctx = this; } }
  const reaches = (n, seen) => n === ctx.destination || (!seen.has(n) && (seen.add(n), (n.out || []).some((o) => reaches(o, seen))));
  /** これから鳴る（始まりが今より先で、出口までつながっている）音源の数 */
  const future = () => (ctx ? nodes.filter((n) => n.startT != null && n.startT > ctx.currentTime + 0.05 && reaches(n, new Set())).length : 0);
  const started = () => nodes.filter((n) => n.startT != null).length;
  return { AudioContext, future, started };
}
const isLocalUrl = (u) => { const h = new URL(String(u)).hostname; return h === '127.0.0.1' || h === 'localhost'; };
const localOnlyFetch = (u, o) => { if (!isLocalUrl(u)) throw new Error('試験で外部に接続しようとしました: ' + u); return globalThis.fetch(u, o); };
class LocalOnlyEventSource extends globalThis.EventSource {
  constructor(u, o) { if (!isLocalUrl(u)) throw new Error('試験で外部に接続しようとしました: ' + u); super(u, o); }
}
function makeEnv(origin, errors, label) {
  const store = new Map();
  const body = new El('body');
  const appEl = new El('div'); appEl.attrs.id = 'app';
  const toastEl = new El('div'); toastEl.attrs.id = 'toast';
  body.append(appEl, toastEl);
  const timers = [];
  const u = new URL(origin);
  const loc = { hash: u.hash, search: u.search, pathname: u.pathname, origin: u.origin, hostname: u.hostname, href: u.href, reload() {} };
  const au = makeAudio();
  const ctx = {
    console: { log() {}, warn() {}, error: (...a) => errors.push(label + ': ' + a.map((x) => (x && x.stack) || x).join(' ')) },
    document: {
      createElement: (t) => new El(t), createTextNode: (t) => new Text(t),
      getElementById: (id) => body.all().find((e) => e.id === id) || null,
      addEventListener() {}, visibilityState: 'visible', body,
    },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    location: loc,
    history: { replaceState: () => { loc.hash = ''; } },
    navigator: {},
    confirm: () => true, prompt: () => {},
    setTimeout, clearTimeout, clearInterval,
    setInterval: (f, ms) => { const t = setInterval(f, ms); timers.push(t); return t; },
    Date: ShiftDate, performance: { now: () => ShiftDate.now() },
    URL, URLSearchParams, TextEncoder, TextDecoder, crypto: globalThis.crypto, atob, btoa, fetch: localOnlyFetch, EventSource: LocalOnlyEventSource,
    AudioContext: au.AudioContext,
    addEventListener() {},
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  return { ctx, appEl, toastEl, store, au, stop: () => timers.forEach(clearInterval) };
}

const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((x) => x[1]);
async function until(fn, label, ms = 8000) {
  const t0 = RealDate.now();
  while (RealDate.now() - t0 < ms) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 15)); }
  throw new Error('timeout: ' + label);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const btn = (env, re) => env.appEl.all().find((e) => e.tagName === 'BUTTON' && re.test(e.textContent) && !e.disabled);
const anyBtn = (env, re) => env.appEl.all().find((e) => e.tagName === 'BUTTON' && re.test(e.textContent));
const pad = (env, l) => env.appEl.all().find((e) => e.tagName === 'BUTTON' && e.attrs['aria-label'] === 'ボタン' + (l + 1));
const has = (env, re) => re.test(env.appEl.textContent);
const noJunk = (users, where) => users.forEach((u) => assert.ok(!/null|undefined|NaN|\[object/.test(u.appEl.textContent), where + ': ' + u.name + ' の画面に null/undefined/NaN: ' + u.appEl.textContent.slice(0, 300)));

test('画面: 2人で 入口→待合室（曲えらび）→音合わせ→抽選→試し弾き→本番→結果→もう1回（音合わせなし）→伴奏の切り替え→中止、観戦、殿堂', { timeout: 180000 }, async () => {
  const PASS = 'ui-gasso-pass-0123456789';
  const fk = await F.familyKey(PASS);
  const mock = createMock(combinedRules(fk), { clock: () => ShiftDate.now() });
  const dbPort = await mock.listen();
  const db = encodeURIComponent('http://127.0.0.1:' + dbPort);
  const errors = [];
  const origin = 'http://127.0.0.1:8080/gasso/?db=' + db + '&seed=42#' + encodeURIComponent(PASS);
  const boot = (name) => {
    const env = makeEnv(origin, errors, name);
    env.name = name;
    for (const s of scripts) vm.runInContext(s, env.ctx, { filename: 'index.html' });
    return env;
  };
  const enter = (u) => { u.appEl.all().find((e) => e.tagName === 'INPUT').value = u.name; btn(u, /部屋に入る/).fire('click'); };
  const users = ['はは', 'むすこ'].map(boot);
  let watcher = null;
  const onUnhandled = (e) => errors.push('unhandled: ' + (e && e.stack || e));
  process.on('unhandledRejection', onUnhandled);
  const server = () => ((mock.tree() || {})[fk] || {})[G.ID] || {};
  const view = () => G.derive(server());
  const jumpTo = (serverT) => { const d = serverT - ShiftDate.now(); if (d > 0) SHIFT += d; };
  const pids = () => users.map((u) => u.store.get('tu.pid'));
  const toNext = async (phase) => { const st = view().st; jumpTo(st.deadline + G.TO_GRACE + 50); await until(() => view().st.phase === phase, phase + ' へ'); };
  try {
    // 入口
    for (const u of users) {
      assert.ok(has(u, /合奏/) && has(u, /消音モード/) && has(u, /Bluetooth/), '入口の注意');
      enter(u);
    }
    // 待合室: 曲えらび（§18 で準備中の曲は無くなった。外した2曲は出ない）
    await until(() => users.every((u) => has(u, /待合室/) && has(u, /メンバー 2人/)), '待合室に2人');
    btn(users[0], /^クラシック$/).fire('click');
    assert.ok(!anyBtn(users[0], /天国と地獄/) && !has(users[0], /準備中/), '天国と地獄は外した・準備中は無い');
    for (const t of [/メヌエット.*16小節/, /家路.*8小節/]) { const b = anyBtn(users[0], t); assert.ok(b && !b.disabled, '§18 の曲は選べる ' + t); }
    btn(users[0], /メヌエット/).fire('click');
    await until(() => server().settings && server().settings.song === 'menuet', 'メヌエットを選べた');
    btn(users[0], /^おまかせ$/).fire('click');
    btn(users[0], /遊べる曲からくじで/).fire('click');
    await until(() => server().settings && server().settings.song === 'random', 'おまかせ');
    btn(users[0], /^童謡$/).fire('click');
    for (const t of [/かえるの合唱.*100 BPM・8小節/, /メリーさんの羊.*100 BPM・8小節/]) { const b = anyBtn(users[0], t); assert.ok(b && !b.disabled, '§15 の2曲は選べる ' + t); }
    btn(users[0], /^クラシック$/).fire('click');
    for (const t of [/よろこびの歌.*8小節/, /カノン.*8小節/]) { const b = anyBtn(users[0], t); assert.ok(b && !b.disabled, '§16 の曲は選べる ' + t); }
    btn(users[0], /^季節$/).fire('click');
    { const b = anyBtn(users[0], /ジングルベル.*16小節/); assert.ok(b && !b.disabled, '§16 ジングルベルは選べる'); }
    btn(users[0], /ジングルベル/).fire('click');
    await until(() => server().settings && server().settings.song === 'jingle', 'ジングルベルを選べた（実装レビュー 低4）');
    { const b = anyBtn(users[0], /きよしこの夜.*24小節/); assert.ok(b && !b.disabled, '§17 きよしこの夜は選べる'); }
    btn(users[0], /きよしこの夜/).fire('click');
    await until(() => server().settings && server().settings.song === 'silent', 'きよしこの夜を選べた');
    { const b = anyBtn(users[0], /もろびとこぞりて.*8小節/); assert.ok(b && !b.disabled, '§18 もろびとこぞりては選べる'); assert.ok(!anyBtn(users[0], /お正月/), 'お正月は外した'); }
    btn(users[0], /^童謡$/).fire('click');
    { const b = anyBtn(users[0], /ロンドン橋.*8小節/); assert.ok(b && !b.disabled, '§18 ロンドン橋は選べる'); }
    btn(users[0], /かえるの合唱/).fire('click');
    await until(() => server().settings && server().settings.song === 'kaeru', 'かえるの合唱を選べた');
    btn(users[0], /きらきら星/).fire('click');
    await until(() => server().settings && server().settings.song === 'kirakira', 'きらきら星');
    await until(() => users.every((u) => has(u, /えらんだ曲: きらきら星/)), '曲が全員に出る');
    noJunk(users, '待合室');
    btn(users[1], /音合わせへ（2人）/).fire('click');
    // 音合わせ
    await until(() => users.every((u) => has(u, /音合わせ/)) && view().st && view().st.phase === 'tune', '音合わせ');
    const meta = view().table.meta;
    assert.equal(meta.host, pids()[1], '押した人が親'); assert.equal(meta.tune, true);
    assert.ok(has(users[1], /あなたのスマホが基準/) && !anyBtn(users[1], /おそくする/), '親は調整を出さない');
    await until(() => users.every((u) => u.au.future() > 10), 'ピッが予約された');
    btn(users[0], /おそくする/).fire('click'); btn(users[0], /おそくする/).fire('click'); btn(users[0], /はやくする/).fire('click');
    assert.equal(users[0].store.get('gasso.lat'), '10', 'ずらしが端末に残る');
    assert.ok(has(users[0], /ずらし \+10ms/));
    // 前の値に戻しても予約し直される（実装レビュー 高1）
    btn(users[0], /はやくする/).fire('click');
    await until(() => users[0].au.future() > 10, '0ms に戻してもピッが予約される');
    btn(users[0], /おそくする/).fire('click');
    await until(() => users[0].au.future() > 10, '+10ms に戻してもピッが予約される');
    noJunk(users, '音合わせ');
    for (const u of users) btn(u, /これでOK/).fire('click');
    await until(() => view().st.phase === 'draw', '全員の OK で抽選へ');
    // 抽選
    await until(() => users.every((u) => has(u, /あなたの楽器は/)), '抽選の画面');
    jumpTo(view().st.start + 2600);
    const roles = view().st.role;
    await until(() => users.every((u, i) => has(u, /★/) && has(u, new RegExp(SG.roleById(roles[pids()[i]]).name + '担当'))), '自分の役割と★');
    assert.ok(Object.values(roles).includes('melody'), '2人でも旋律がいる');
    assert.ok(has(users[0], /この端末で伴奏する/) && !has(users[1], /この端末で伴奏する/), 'D1 の切り替えは親以外');
    noJunk(users, '抽選');
    // 試し弾き
    await toNext('trial');
    await until(() => users.every((u) => has(u, /試し弾き/)), '試し弾きの画面');
    for (const u of users) assert.ok([0, 1, 2, 3].every((l) => pad(u, l)) && has(u, /4つのボタン/), '4拍子の曲はボタン4つ（§19 で変えない）');
    const before = users[0].au.started();
    pad(users[0], 0).fire('pointerdown', { timeStamp: ShiftDate.now() });
    assert.ok(users[0].au.started() > before, '試し弾きで音が鳴る');
    // 本番
    await toNext('play');
    await until(() => users.every((u) => has(u, /まもなく本番/)), '本番の前');
    await until(() => users[1].au.future() > 50, '親のスマホが伴奏を予約');
    const st = view().st, pt = st.times;
    const song = st.song, mine = st.role[pids()[0]];
    const n0 = song.parts[mine][0];
    // はは はずらし +10ms。イベントは 40ms 前に起きた（event.timeStamp で戻す。D13）
    jumpTo(pt.S0 + n0.t * pt.beat + 10 + 40);
    pad(users[0], n0.lane).fire('pointerdown', { timeStamp: ShiftDate.now() - 40 });
    await until(() => has(users[0], /ぴったり！/), '判定の文字');
    noJunk(users, '本番');
    // 曲の終わり → 結果を送る → 結果を待つ → 結果発表（全員そろっていればすぐ）
    jumpTo(pt.end + J.OK + 400);
    await until(() => { const v = view().st; return v.done[pids()[0]] && v.done[pids()[1]]; }, '2人とも結果を送った');
    const r0 = server().tables[view().table.id].res[pids()[0]];
    assert.equal(r0.p, 1); assert.equal(r0.n, song.parts[mine].length);
    await toNext('result');
    await until(() => users.every((u) => has(u, /結果発表/) && has(u, /もう1回！/)), '結果発表');
    await sleep(1700); // 数字が上がりきる
    const R = view().st.result;
    assert.ok(users.every((u) => has(u, new RegExp(R.rate + '%')) && has(u, /不合格|合格/) && has(u, new RegExp(R.title))), '一致率・合否・称号');
    assert.ok(has(users[0], /コンサートマスター/) && has(users[0], /ノーミス賞/) && has(users[0], /アドリブ王/), '表彰');
    const tid1 = view().table.id;
    await until(() => server().hall && server().hall[tid1], '殿堂に記録');
    await until(() => has(users[0], /殿堂に記録しました/), '殿堂の表示');
    noJunk(users, '結果発表');
    // 時計を一気に進めたので、在席を試験から書き直す（実際には時間どおりに更新される）
    for (const [n, p] of pids().entries()) await fetch('http://127.0.0.1:' + dbPort + '/' + fk + '/' + G.ID + '/presence/' + p + '.json', { method: 'PUT', body: JSON.stringify({ name: users[n].name, lastSeen: { '.sv': 'timestamp' } }) });
    await until(() => Object.values(server().presence || {}).every((x) => x.lastSeen >= ShiftDate.now() - 1000), '在席の書き直し');
    await sleep(100);
    // もう1回（押したのは はは、親は むすこ のまま。同じ顔ぶれなので音合わせなし）
    btn(users[0], /もう1回！/).fire('click');
    await until(() => view().table && view().table.id !== tid1 && view().st.phase === 'draw', 'もう1回は抽選から');
    assert.equal(view().table.meta.host, pids()[1], '親を引き継ぐ');
    // 観戦: 途中から来た人
    watcher = boot('まご'); enter(watcher);
    await until(() => has(watcher, /ただいま合奏中/), '観戦の画面');
    assert.equal(watcher.au.future(), 0, '観戦は鳴らさない');
    // D1: はは が「この端末で伴奏する」
    await until(() => btn(users[0], /この端末で伴奏する（/), 'D1 のボタン');
    btn(users[0], /この端末で伴奏する（/).fire('click');
    await until(() => anyBtn(users[0], /伴奏するのをやめる/), 'D1 を入れた');
    await toNext('trial'); await toNext('play');
    await until(() => users[0].au.future() > 50 && users[1].au.future() > 50, '2台が伴奏を予約');
    // やめると止まり、もう一度入れると予約し直す（実装レビュー 中2）
    btn(users[0], /伴奏するのをやめる/).fire('click');
    await until(() => users[0].au.future() < 10, 'やめると伴奏が止まる');
    btn(users[0], /この端末で伴奏する（/).fire('click');
    await until(() => users[0].au.future() > 50, 'もう一度入れると伴奏が予約される');
    // 中止 → 予約した音が止まる（D14）
    btn(users[1], /ゲームを中止/).fire('click');
    await until(() => users.every((u) => has(u, /メンバー/)), '中止で待合室へ');
    assert.deepEqual(users.map((u) => u.au.future()), [0, 0], '予約した音が止まる');
    // 殿堂
    btn(users[0], /殿堂を見る/).fire('click');
    await until(() => has(users[0], /合格した回数/) && has(users[0], /曲ごとの最高/), '殿堂のページ');
    assert.ok(has(users[0], new RegExp('きらきら星.*' + R.rate + '%')), '曲ごとの最高');
    assert.ok(has(users[0], /100%は、まだ誰も出していない/));
    noJunk(users, '殿堂');
    assert.deepEqual(errors, [], '画面のエラー');
  } finally {
    process.off('unhandledRejection', onUnhandled);
    users.concat(watcher ? [watcher] : []).forEach((u) => u.stop());
    await sleep(50);
    mock.close();
  }
});

test('画面: 3拍子の曲（きよしこの夜）ではリズム担当の「タン」（2番）のボタンが隠れる。試し弾きと本番（仕様 §19）', { timeout: 120000 }, async () => {
  const PASS = 'ui-gasso-pass-3beat-0123456789';
  const fk = await F.familyKey(PASS);
  const mock = createMock(combinedRules(fk), { clock: () => ShiftDate.now() });
  const db = encodeURIComponent('http://127.0.0.1:' + (await mock.listen()));
  const errors = [];
  const origin = 'http://127.0.0.1:8080/gasso/?db=' + db + '&seed=7#' + encodeURIComponent(PASS);
  const boot = (name) => { const env = makeEnv(origin, errors, name); env.name = name; for (const s of scripts) vm.runInContext(s, env.ctx, { filename: 'index.html' }); return env; };
  const users = ['ちち', 'はは', 'むすめ'].map(boot);
  const onUnhandled = (e) => errors.push('unhandled: ' + (e && e.stack || e));
  process.on('unhandledRejection', onUnhandled);
  const server = () => ((mock.tree() || {})[fk] || {})[G.ID] || {};
  const view = () => G.derive(server());
  const jumpTo = (serverT) => { const d = serverT - ShiftDate.now(); if (d > 0) SHIFT += d; };
  const toNext = async (phase) => { const st = view().st; jumpTo(st.deadline + G.TO_GRACE + 50); await until(() => view().st.phase === phase, phase + ' へ'); };
  const pids = () => users.map((u) => u.store.get('tu.pid'));
  const padsOf = (u) => [0, 1, 2, 3].map((l) => !!pad(u, l));
  try {
    for (const u of users) { u.appEl.all().find((e) => e.tagName === 'INPUT').value = u.name; btn(u, /部屋に入る/).fire('click'); }
    await until(() => users.every((u) => has(u, /メンバー 3人/)), '待合室に3人');
    btn(users[0], /^季節$/).fire('click');
    btn(users[0], /きよしこの夜/).fire('click');
    await until(() => server().settings && server().settings.song === 'silent' && btn(users[0], /きよしこの夜/)._cls.has('on'), 'きよしこの夜（ホストの画面にも届く）');
    btn(users[0], /音合わせへ（3人）/).fire('click');
    await until(() => view().st && view().st.phase === 'tune' && users.every((u) => btn(u, /これでOK/)), '音合わせ');
    for (const u of users) btn(u, /これでOK/).fire('click');
    await until(() => view().st.phase === 'draw', '抽選へ');
    const role = view().st.role;
    const drummer = users[pids().indexOf(Object.keys(role).find((p) => role[p] === 'percussion'))];
    assert.ok(drummer, '3人ならリズム担当がいる');
    const others = users.filter((u) => u !== drummer);
    await toNext('trial');
    await until(() => users.every((u) => has(u, /試し弾き/)), '試し弾きの画面');
    assert.deepEqual(padsOf(drummer), [true, false, true, true], 'リズム担当は2番が無い');
    assert.ok(has(drummer, /3つのボタン/) && !/タン/.test(drummer.appEl.all().filter((e) => e.tagName === 'BUTTON').map((e) => e.textContent).join(' ')), '「3つのボタン」・タンのボタンは無い');
    assert.ok(drummer.appEl.all().some((e) => e._cls.has('padgap')), '列はそろえたまま（空きのマス）');
    for (const u of others) { assert.deepEqual(padsOf(u), [true, true, true, true], u.name + ' はボタン4つ'); assert.ok(has(u, /4つのボタン/)); }
    await toNext('play');
    await until(() => users.every((u) => has(u, /いまの一致率/)), '本番の画面');
    assert.deepEqual(padsOf(drummer), [true, false, true, true], '本番もリズム担当は2番が無い');
    for (const u of others) assert.deepEqual(padsOf(u), [true, true, true, true], u.name + ' は本番もボタン4つ');
    noJunk(users, '3拍子');
    assert.deepEqual(errors, [], '画面のエラー');
  } finally {
    process.off('unhandledRejection', onUnhandled);
    users.forEach((u) => u.stop());
    await sleep(50);
    mock.close();
  }
});

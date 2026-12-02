// 音の合成（仕様 §7）。模擬の AudioContext で、楽譜の全音符とほかの音が例外なく組み立てられることを確かめる。
// 模擬は ../この音ドーレだ/tests/audio.test.cjs と同じ考え（本物のブラウザで例外になる使い方を弾く）。
const test = require('node:test');
const assert = require('node:assert/strict');
const AU = require('../src/audio.js');
const G = require('../src/songs.js');

function mockCtx() {
  const log = { nodes: [], started: 0 };
  const num = (v, what) => { if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(what + ' が数でない: ' + v); };
  const param = () => ({
    value: 0,
    setValueAtTime(v, t) { num(v, 'setValueAtTime'); num(t, 't'); if (t < 0) throw new Error('負の時刻'); },
    linearRampToValueAtTime(v, t) { num(v, 'linear'); num(t, 't'); },
    exponentialRampToValueAtTime(v, t) { num(v, 'exp'); num(t, 't'); if (v <= 0) throw new Error('指数の変化で 0 以下: ' + v); },
  });
  const node = (kind, extra) => {
    const n = Object.assign({ kind, out: [], connect(d) { if (!d) throw new Error('つなぎ先が無い'); n.out.push(d); return d; } }, extra || {});
    log.nodes.push(n); return n;
  };
  const src = (kind, extra) => node(kind, Object.assign({
    start(t) { num(t, 'start'); this.startT = t; log.started++; },
    stop(t) { num(t, 'stop'); if (t < this.startT) throw new Error('止める時刻が始まりより前'); },
  }, extra));
  const ctx = {
    sampleRate: 48000, currentTime: 10, destination: node('dest'),
    createGain: () => node('gain', { gain: param() }),
    createOscillator: () => src('osc', { type: 'sine', frequency: param() }),
    createBiquadFilter: () => node('filter', { type: 'lowpass', frequency: param(), Q: param() }),
    createBuffer: (ch, len, sr) => { num(len, 'len'); return { sampleRate: sr, getChannelData: () => new Float32Array(len) }; },
    createBufferSource: () => src('buf', { buffer: null, loop: false }),
  };
  return { ctx, log };
}
const reaches = (ctx, n, seen = new Set()) => n === ctx.destination || (!seen.has(n) && (seen.add(n), (n.out || []).some((o) => reaches(ctx, o, seen))));
function wired(ctx, log, what) {
  assert.ok(log.started > 0, what + ' が鳴る');
  for (const s of log.nodes.filter((n) => n.kind === 'osc' || n.kind === 'buf')) assert.ok(s.out.length, what + ': つないでいない音源');
  assert.ok(log.nodes.filter((n) => n.kind === 'osc' || n.kind === 'buf').some((s) => reaches(ctx, s)), what + ': 出口までつながっていない');
}

test('MIDI → 周波数', () => {
  assert.equal(AU.freq(69), 440);
  assert.ok(Math.abs(AU.freq(60) - 261.6256) < 0.001);
});

test('6楽器すべての作り方があり、きらきら星の全音符が組み立てられる', () => {
  for (const id of G.INST_IDS) assert.ok(AU.INST_KINDS.includes(id), id);
  for (const d of G.DRUMS) assert.ok(AU.DRUM_KINDS.includes(d), d);
  const song = G.songById('kirakira'), sec = G.beatMs(song) / 1000;
  // 楽譜は役割で引き、その役割を受け持てる楽器すべてで鳴らす（仕様 §2: 旋律・ハモリ・合いの手はピアノ・バイオリン・トランペットのくじ）
  for (const role of G.ROLE_IDS) for (const id of (G.VOICE_ROLES.includes(role) ? G.VOICES : [role])) {
    for (const n of song.parts[role]) {
      for (const vol of [1, 0.6]) {
        const { ctx, log } = mockCtx();
        AU.note(ctx, ctx.destination, id, n, 10.5, n.dur * sec, vol);
        wired(ctx, log, role + '/' + id + ' t=' + n.t);
      }
    }
  }
  const { ctx } = mockCtx();
  assert.throws(() => AU.note(ctx, ctx.destination, 'nope', { midi: 60 }, 10, 0.5));
});

test('ごく短い音・長い音でも組み立てられる', () => {
  for (const id of ['piano', 'violin', 'trumpet', 'bass']) for (const len of [0.05, 0.15, 3]) {
    const { ctx, log } = mockCtx();
    AU.note(ctx, ctx.destination, id, { midi: 60 }, 10, len);
    wired(ctx, log, id + ' ' + len);
  }
});

test('ほかの音（ピッ・ポコッ・カウント・拍手・ズコー）', () => {
  for (const k of Object.keys(AU.SFX)) {
    const { ctx, log } = mockCtx();
    AU.SFX[k](ctx, ctx.destination, 10.2, true);
    wired(ctx, log, k);
  }
  assert.deepEqual(Object.keys(AU.SFX).sort(), ['applause', 'beep', 'poko', 'stick', 'zukoo']);
});

test('サーバー時刻 → AudioContext の時刻', () => {
  assert.equal(AU.toCtxTime(10000, 9000, 5), 6);
  assert.equal(AU.toCtxTime(10000, 10300, 5), 5);
  assert.equal(AU.toCtxTime(10000, 10301, 5), null);
});

// 曲と楽譜の試験（仕様 docs/01_spec.md §3）
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../src/songs.js');

const kira = G.songById('kirakira');
// 3拍子対応（§17）の前の4拍子6曲の楽譜の指紋（変更前の parts を保存して計算。全体の比較は実装時に1回行った）
const FP_BEFORE = {"kirakira":"8123:983497545","kaeru":"5744:3167964147","mary":"5498:3818263773","joy":"5542:3220488583","canon":"5256:2220225299","jingle":"10923:3494150771"};

test('楽器は6つ、役割は6つ（配る順）、ドラム・ギターのボタンは4つずつ', () => {
  assert.equal(G.INSTRUMENTS.length, 6);
  assert.deepEqual(G.ROLE_IDS, ['melody', 'bass', 'percussion', 'guitar', 'harmony', 'fills']);
  assert.deepEqual(G.ROLES.map((r) => r.stars), [3, 1, 1, 2, 3, 2]);
  assert.deepEqual(G.rolesFor(1), ['melody']);
  assert.deepEqual(G.rolesFor(3), ['melody', 'bass', 'percussion']);
  assert.deepEqual(G.rolesFor(6), G.ROLE_IDS);
  assert.deepEqual(G.rolesFor(7), G.ROLE_IDS.concat(['melody']));
  assert.deepEqual(G.rolesFor(8), G.ROLE_IDS.concat(['melody', 'bass']));
  assert.deepEqual(G.ACCOMP_ROLES, ['bass', 'percussion', 'guitar']);
  assert.deepEqual(G.DRUMS, ['kick', 'snare', 'hihat', 'cymbal']);
  assert.equal(G.GUITAR_KINDS.length, 4);
});

test('3度下（ハ長調の音階）', () => {
  assert.equal(G.diatonicDown(64, 3), 60); // E4→C4
  assert.equal(G.diatonicDown(60, 3), 57); // C4→A3
  assert.equal(G.diatonicDown(62, 3), 59); // D4→B3
  assert.equal(G.diatonicDown(67, 3), 64);
  assert.throws(() => G.diatonicDown(61, 3));
});

test('三和音（根音を base 以上の最初の音に）', () => {
  assert.deepEqual(G.triad('C', 48), [48, 52, 55]);
  assert.deepEqual(G.triad('F', 48), [53, 57, 60]);
  assert.deepEqual(G.triad('G', 67), [67, 71, 74]);
  assert.deepEqual(G.triad('C', 67), [72, 76, 79]);
});

test('使える曲（D4・§15〜§18）', () => {
  assert.deepEqual(G.readySongs().map((s) => s.id), ['kirakira', 'kaeru', 'mary', 'london', 'joy', 'canon', 'menuet', 'ieji', 'jingle', 'silent', 'morobito']);
  assert.equal(G.SONGS.length, 11, '天国と地獄・お正月は外した（§18）。準備中の曲は無い');
  assert.ok(G.SONGS.every((s) => s.ready));
  assert.deepEqual(G.GENRES.map((g) => G.SONGS.filter((s) => s.genre === g).length), [4, 4, 3]);
  assert.equal(G.beatMs(kira), 600);
  assert.equal(G.songBeats(kira), 48);
});

test('きらきら星: メロディは12小節、各小節4拍', () => {
  assert.equal(kira.melody.length, 12);
  for (const bar of kira.melody) assert.equal(bar.reduce((s, [, d]) => s + d, 0), 4);
  assert.equal(kira.chords.length, 12);
});

test('きらきら星: 全パートの音符が曲の中にあり、時刻順、レーン0〜3', () => {
  const beats = G.songBeats(kira);
  assert.deepEqual(Object.keys(kira.parts).sort(), G.ROLE_IDS.slice().sort(), 'パートは役割ごと');
  for (const id of G.ROLE_IDS) {
    const p = kira.parts[id];
    assert.ok(p.length > 0, id);
    for (let i = 0; i < p.length; i++) {
      const n = p[i];
      assert.ok(n.t >= 0 && n.t < beats, id + ' t');
      assert.ok(n.dur > 0, id + ' dur');
      assert.ok(Number.isInteger(n.lane) && n.lane >= 0 && n.lane <= 3, id + ' lane');
      if (i) assert.ok(p[i - 1].t <= n.t, id + ' 順');
    }
  }
});

test('きらきら星: 音符の数（配置の約束どおり）', () => {
  const P = kira.parts;
  assert.equal(P.melody.length, 42); // 各小節 4/3音: A(14)+B(7)+B(7)+A(14)
  assert.equal(P.harmony.length, 24); // 全部の小節で2拍ずつ（U7）
  assert.equal(P.bass.length, 24); // 小節あたり2
  assert.equal(P.percussion.length, 49); // 4×12＋シンバル1
  assert.equal(P.fills.length, 15); // 5か所×3
  // ギター: ジャーン24＋チャッ（9〜12小節×2=8）＋アルペジオ3
  assert.equal(P.guitar.length, 35);
  assert.equal(P.guitar.filter((n) => n.kind === 'chuck').length, 8);
  assert.equal(P.guitar.filter((n) => n.kind === 'arp').length, 3);
});

test('きらきら星: 旋律はメロディの音だけ、ハモリは全部の小節で3度下か6度下（コードの音）を2拍ずつ', () => {
  const v = kira.parts.harmony, p = kira.parts.melody;
  const inBar = (arr, b) => arr.filter((n) => n.t >= b * 4 && n.t < b * 4 + 4);
  const mel = kira.melody.flat().map(([m]) => m);
  assert.deepEqual(p.map((n) => n.midi), mel, '旋律はメロディそのまま');
  for (let b = 0; b < 12; b++) assert.deepEqual(inBar(v, b).map((n) => [n.t - b * 4, n.dur]), [[0, 2], [2, 2]], b + 1 + '小節');
  // 5小節: G4（C）→3度下 E4、F4（F）→3度下 D4 は F に無い→6度下 A3
  assert.deepEqual(inBar(v, 4).map((n) => n.midi), [64, 57]);
  // 1小節: C4（コードC。3度下 A3 は C に無い→6度下 E3）、G4（C。3度下 E4）
  assert.deepEqual(inBar(v, 0).map((n) => [n.t, n.dur, n.midi]), [[0, 2, 52], [2, 2, 64]]);
  // ハモリの音はすべてその2拍のコードの音
  const PC = { C: [0, 4, 7], F: [5, 9, 0], G: [7, 11, 2] };
  for (const n of v) {
    const b = Math.floor(n.t / 4);
    assert.ok(PC[kira.chords[b][(n.t % 4) / 2]].includes(n.midi % 12), 't=' + n.t);
  }
});

test('同じパートの同じ時刻の音符はレーンが違う（判定 D5 の前提）', () => {
  for (const id of G.ROLE_IDS) {
    const seen = new Map();
    for (const n of kira.parts[id]) { const k = n.t; if (!seen.has(k)) seen.set(k, new Set()); assert.ok(!seen.get(k).has(n.lane), id + ' t=' + k); seen.get(k).add(n.lane); }
  }
});

test('きらきら星: ベースは C2〜B2、ギターのレーンは種類どおり', () => {
  for (const n of kira.parts.bass) assert.ok(n.midi >= 36 && n.midi <= 47);
  for (const n of kira.parts.guitar) assert.equal(n.lane, G.GUITAR_KINDS.indexOf(n.kind));
  for (const n of kira.parts.percussion) assert.equal(n.lane, G.DRUMS.indexOf(n.drum));
  const cym = kira.parts.percussion.filter((n) => n.drum === 'cymbal');
  assert.deepEqual(cym.map((n) => n.t), [44]);
});

test('レーン分け: 種類が4未満なら0から順、同じレーンの5連続は崩す', () => {
  const few = G.assignLanes([{ midi: 60 }, { midi: 64 }, { midi: 60 }]);
  assert.deepEqual(few.map((n) => n.lane), [0, 1, 0]);
  const run = G.assignLanes([60, 60, 60, 60, 60, 62, 64, 65].map((m) => ({ midi: m })));
  assert.deepEqual(run.map((n) => n.lane), [0, 1, 0, 1, 0, 1, 2, 3]);
  // 5つ以上同じレーンが続かない（きらきら星の全パート）
  for (const id of ['melody', 'harmony', 'fills', 'bass']) {
    const p = kira.parts[id]; let r = 1;
    for (let i = 1; i < p.length; i++) { r = p[i].lane === p[i - 1].lane ? r + 1 : 1; assert.ok(r < 5, id); }
  }
});

test('伴奏になりうる役割は、同じ id の楽器がある（伴奏は役割 id で楽器を鳴らす。実装レビュー 低4）', () => {
  for (const r of G.ACCOMP_ROLES) { assert.ok(G.INST_IDS.includes(r), r); assert.ok(!G.VOICE_ROLES.includes(r), r); }
});

// ---- かえるの合唱・メリーさんの羊（仕様 §15） ----
const PCS = { C: [0, 4, 7], F: [5, 9, 0], G: [7, 11, 2], Am: [9, 0, 4], Em: [4, 7, 11] };
for (const [id, mel, notes] of [
  ['kaeru', [60, 62, 64, 65, 64, 62, 60, 64, 65, 67, 69, 67, 65, 64, 60, 60, 60, 60, 60, 60, 62, 62, 64, 64, 65, 65, 64, 62, 60], { melody: 29, guitar: 26, fills: 12, bars: 8 }],
  ['mary', [64, 62, 60, 62, 64, 64, 64, 62, 62, 62, 64, 67, 67, 64, 62, 60, 62, 64, 64, 64, 64, 62, 62, 64, 62, 60], { melody: 26, guitar: 26, fills: 9, bars: 8 }],
  // §16
  ['joy', [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62, 64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 62, 60, 60], { melody: 30, guitar: 26, fills: 6, bars: 8 }],
  ['jingle', [64, 64, 64, 64, 64, 64, 64, 67, 60, 62, 64, 65, 65, 65, 65, 65, 64, 64, 64, 64, 64, 62, 62, 64, 62, 67,
    64, 64, 64, 64, 64, 64, 64, 67, 60, 62, 64, 65, 65, 65, 65, 65, 64, 64, 64, 64, 67, 67, 65, 62, 60], { melody: 51, guitar: 52, fills: 18, bars: 16 }],
  ['canon', [76, 74, 72, 71, 69, 67, 69, 71, 72, 71, 69, 67, 65, 64, 65, 62], { melody: 16, guitar: 26, fills: 12, bars: 8 }],
]) {
  test(id + ': 小節数・各4拍・旋律の音・全パートの形（§15・§16）', () => {
    const so = G.songById(id), beats = G.songBeats(so);
    assert.equal(so.ready, true); assert.equal(so.bars, notes.bars); assert.equal(so.bpm, 100); assert.equal(beats, notes.bars * 4);
    assert.equal(so.melody.length, notes.bars); assert.equal(so.chords.length, notes.bars);
    for (const bar of so.melody) assert.equal(bar.reduce((a, [, d]) => a + d, 0), 4);
    assert.deepEqual(so.parts.melody.map((n) => n.midi), mel, '旋律の音');
    assert.deepEqual(Object.keys(so.parts).sort(), G.ROLE_IDS.slice().sort());
    for (const r of G.ROLE_IDS) {
      const p = so.parts[r]; assert.ok(p.length > 0, r);
      const seen = new Map();
      for (let i = 0; i < p.length; i++) {
        const n = p[i];
        assert.ok(n.t >= 0 && n.t < beats && n.dur > 0 && Number.isInteger(n.lane) && n.lane >= 0 && n.lane <= 3, r + ' t=' + n.t);
        if (i) assert.ok(p[i - 1].t <= n.t, r + ' 順');
        if (!seen.has(n.t)) seen.set(n.t, new Set()); assert.ok(!seen.get(n.t).has(n.lane), r + ' 同時刻のレーン'); seen.get(n.t).add(n.lane);
      }
    }
    for (const r of ['melody', 'harmony', 'fills', 'bass']) { const p = so.parts[r]; let k = 1; for (let i = 1; i < p.length; i++) { k = p[i].lane === p[i - 1].lane ? k + 1 : 1; assert.ok(k < 5, r + ' 5連続'); } }
    assert.equal(so.parts.melody.length, notes.melody);
    assert.equal(so.parts.harmony.length, notes.bars * 2); assert.equal(so.parts.bass.length, notes.bars * 2); assert.equal(so.parts.fills.length, notes.fills);
    assert.equal(so.parts.percussion.length, notes.bars * 4 + 1); assert.equal(so.parts.guitar.length, notes.guitar);
    for (const n of so.parts.harmony) assert.ok(PCS[so.chords[Math.floor(n.t / 4)][(n.t % 4) / 2]].includes(n.midi % 12), 'ハモリはコードの音 t=' + n.t);
    for (const n of so.parts.bass) assert.ok(n.midi >= 36 && n.midi <= 47);
  });
}

test('§15 仕様レビューの反映: かえる2小節目は C C、メリーの合いの手は 2・4・8小節', () => {
  assert.deepEqual(G.songById('kaeru').chords[1], ['C', 'C']);
  assert.deepEqual([...new Set(G.songById('mary').parts.fills.map((n) => Math.floor(n.t / 4) + 1))], [2, 4, 8]);
});

test('§16: 合いの手は旋律がのばしている3〜4拍目に入る（§15 の約束）', () => {
  for (const id of ['kaeru', 'mary', 'joy', 'jingle', 'canon']) {
    const so = G.songById(id);
    for (const b of new Set(so.parts.fills.map((n) => Math.floor(n.t / 4)))) {
      const m = so.parts.melody.find((n) => n.t <= b * 4 + 2 && n.t + n.dur >= b * 4 + 4);
      assert.ok(m, id + ' ' + (b + 1) + '小節の3〜4拍目は のばす音');
    }
  }
});

test('§16: コード・合いの手・チャッ・アルペジオの小節・旋律のリズムを仕様の表どおりに固定（実装レビュー 低2・低3）', () => {
  const C = (str) => str.split('｜').map((x) => x.trim().split(' '));
  const want = {
    joy: { chords: C('C F｜G C｜C G｜C G｜C F｜G C｜C G｜G C'), fills: [4, 8], chuck: 5, arp: [4, 8],
      dur: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5, 0.5, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.5, 0.5, 2] },
    jingle: { chords: C('C C｜C C｜C C｜C C｜F F｜F C｜C G｜G G｜C C｜C C｜C C｜C C｜F F｜F C｜G G｜C C'), fills: [2, 4, 8, 10, 12, 16], chuck: 9, arp: [4, 8, 12, 16],
      dur: [].concat(...Array(2).fill(null).map((_, k) => [1, 1, 2, 1, 1, 2, 1, 1, 1.5, 0.5, 4, 1, 1, 1.5, 0.5, 1, 1, 1, 0.5, 0.5].concat(k ? [1, 1, 1, 1, 4] : [1, 1, 1, 1, 2, 2]))) },
    canon: { chords: C('C G｜Am Em｜F C｜F G｜C G｜Am Em｜F C｜F G'), fills: [2, 4, 6, 8], chuck: 5, arp: [4, 8], dur: Array(16).fill(2) },
  };
  for (const [id, w] of Object.entries(want)) {
    const so = G.songById(id);
    assert.deepEqual(so.chords, w.chords, id + ' コード');
    assert.deepEqual([...new Set(so.parts.fills.map((n) => Math.floor(n.t / 4) + 1))], w.fills, id + ' 合いの手');
    const chuckBars = [...new Set(so.parts.guitar.filter((n) => n.kind === 'chuck').map((n) => Math.floor(n.t / 4) + 1))];
    assert.equal(chuckBars[0], w.chuck, id + ' チャッ'); assert.equal(chuckBars.length, so.bars - w.chuck + 1);
    assert.deepEqual(so.parts.guitar.filter((n) => n.kind === 'arp').map((n) => Math.floor(n.t / 4) + 1), w.arp, id + ' アルペジオ');
    assert.deepEqual(so.parts.melody.map((n) => n.dur), w.dur, id + ' 旋律のリズム');
  }
});

test('§17: 4拍子6曲の楽譜は3拍子対応の前と同じ（指紋）', () => {
  const fp = (p) => { const j = JSON.stringify(p); let h = 0; for (let i = 0; i < j.length; i++) h = (h * 31 + j.charCodeAt(i)) >>> 0; return j.length + ':' + h; };
  assert.deepEqual(Object.fromEntries(['kirakira', 'kaeru', 'mary', 'joy', 'canon', 'jingle'].map((id) => [id, fp(G.songById(id).parts)])), FP_BEFORE);
});

test('§17 きよしこの夜: 3拍子24小節・旋律の音とリズム・コード・各パートの置き方', () => {
  const so = G.songById('silent');
  assert.equal(so.beatsPerBar, 3); assert.equal(so.countIn, 3); assert.equal(so.bars, 24); assert.equal(G.songBeats(so), 72);
  const M = so.parts.melody;
  assert.deepEqual(M.map((n) => n.midi), [67, 69, 67, 64, 67, 69, 67, 64, 74, 74, 71, 72, 72, 67, 69, 69, 72, 71, 69, 67, 69, 67, 64, 69, 69, 72, 71, 69, 67, 69, 67, 64, 74, 74, 77, 74, 71, 72, 76, 72, 67, 64, 67, 65, 62, 60]);
  assert.deepEqual(M.map((n) => n.dur), [1.5, 0.5, 1, 3, 1.5, 0.5, 1, 3, 2, 1, 3, 2, 1, 3, 2, 1, 1.5, 0.5, 1, 1.5, 0.5, 1, 3, 2, 1, 1.5, 0.5, 1, 1.5, 0.5, 1, 3, 2, 1, 1.5, 0.5, 1, 3, 3, 1, 1, 1, 1.5, 0.5, 1, 6]);
  assert.equal(M.reduce((a, n) => a + n.dur, 0), 72);
  for (let i = 1; i < M.length; i++) assert.equal(M[i].t, M[i - 1].t + M[i - 1].dur, '旋律はすき間なく続く');
  assert.equal(so.chords.map((c) => c[0]).join(' '), 'C C C C G G C C F F C C F F C C G G C C C G C C');
  const P = so.parts;
  assert.equal(P.harmony.length, 24); assert.ok(P.harmony.every((n, b) => n.t === b * 3 && n.dur === 3));
  assert.deepEqual(P.harmony.map((n) => n.midi), [64, 60, 64, 60, 71, 67, 64, 64, 65, 69, 64, 60, 65, 69, 64, 60, 71, 74, 64, 72, 64, 59, 52, 52], 'ハモリの音（実装レビュー 低4）');
  assert.deepEqual(P.fills.map((n) => n.midi), Array(6).fill([72, 76, 79]).flat(), '合いの手の音');
  assert.deepEqual(P.bass.map((n) => n.midi), so.chords.map((c) => ({ C: 36, F: 41, G: 43 })[c[0]]), 'ベースは根音');
  const PC = { C: [0, 4, 7], F: [5, 9, 0], G: [7, 11, 2] };
  for (const n of P.harmony) assert.ok(PC[so.chords[n.t / 3][0]].includes(n.midi % 12), 'ハモリはコードの音 t=' + n.t);
  assert.deepEqual(P.bass.map((n) => [n.t, n.dur]), Array.from({ length: 24 }, (_, b) => [b * 3, 2.5]));
  for (const n of P.bass) assert.ok(n.midi >= 36 && n.midi <= 47);
  assert.equal(P.percussion.length, 73);
  for (let b = 0; b < 24; b++) assert.deepEqual(P.percussion.filter((n) => n.t >= b * 3 && n.t < b * 3 + 3 && n.drum !== 'cymbal').map((n) => [n.t - b * 3, n.drum]), [[0, 'kick'], [1, 'hihat'], [2, 'hihat']]);
  assert.deepEqual(P.percussion.filter((n) => n.drum === 'cymbal').map((n) => n.t), [69]);
  assert.deepEqual([...new Set(P.fills.map((n) => Math.floor(n.t / 3) + 1))], [4, 8, 12, 16, 20, 24]);
  for (const n of P.fills) assert.ok(n.t % 3 >= 1, '合いの手は2拍目から');
  for (const b of new Set(P.fills.map((n) => Math.floor(n.t / 3)))) assert.ok(M.find((n) => n.t <= b * 3 + 1 && n.t + n.dur >= b * 3 + 3), (b + 1) + '小節は のばす音');
  assert.equal(P.guitar.filter((n) => n.kind === 'strumLo').length, 24); assert.equal(P.guitar.filter((n) => n.kind === 'strumHi').length, 24);
  assert.ok(P.guitar.filter((n) => n.kind === 'strumHi').every((n) => n.t % 3 === 1 && n.dur === 2));
  assert.deepEqual(P.guitar.filter((n) => n.kind === 'chuck').map((n) => n.t), Array.from({ length: 16 }, (_, k) => (k + 8) * 3 + 2));
  assert.deepEqual(P.guitar.filter((n) => n.kind === 'arp').map((n) => n.t), [23.5, 47.5, 71.5]);
  for (const r of G.ROLE_IDS) {
    const p = P[r], seen = new Set();
    for (let i = 0; i < p.length; i++) {
      const n = p[i];
      assert.ok(n.t >= 0 && n.t < 72 && n.dur > 0 && n.lane >= 0 && n.lane <= 3, r);
      if (i) assert.ok(p[i - 1].t <= n.t, r + ' 順');
      assert.ok(!seen.has(n.t + '/' + n.lane), r + ' 同時刻のレーン'); seen.add(n.t + '/' + n.lane);
    }
  }
  for (const r of ['melody', 'harmony', 'fills', 'bass']) { const p = P[r]; let k = 1; for (let i = 1; i < p.length; i++) { k = p[i].lane === p[i - 1].lane ? k + 1 : 1; assert.ok(k < 5, r + ' 5連続'); } }
});

test('§17: 旋律の拍の合計が合わない楽譜は arrange が止める（実装レビュー 低3）', () => {
  assert.throws(() => G.arrange([[[60, 4]], [[60, 3]]], [['C', 'C'], ['C', 'C']], { fillsBars: [], chuckFrom: 9, arpBars: [] }), /拍の合計/);
  assert.throws(() => G.arrange([[[60, 3]], [[60, 2]]], [['C'], ['C']], { beatsPerBar: 3, fillsBars: [], chuckFrom: 9, arpBars: [] }), /拍の合計/);
});

// ---- §18: メヌエット・家路・もろびとこぞりて・ロンドン橋 ----
test('§18 の4曲: 旋律の音とリズム・コード・合いの手・ハモリ・各パートの形', () => {
  const C = (str) => str.split('｜').map((x) => x.trim().split(' '));
  const PCS18 = { C: [0, 4, 7], F: [5, 9, 0], G: [7, 11, 2] };
  const want = {
    london: { bpb: 4, bars: 8, chords: C('C C｜C C｜G G｜C C｜C C｜C C｜G G｜C C'), fills: [2, 4, 6, 8],
      midi: [67, 69, 67, 65, 64, 65, 67, 62, 64, 65, 64, 65, 67, 67, 69, 67, 65, 64, 65, 67, 62, 67, 64, 60],
      dur: [1.5, 0.5, 1, 1, 1, 1, 2, 1, 1, 2, 1, 1, 2, 1.5, 0.5, 1, 1, 1, 1, 2, 2, 2, 1, 3] },
    menuet: { bpb: 3, bars: 16, chords: 'C C F C F C G G C C F C F C G C'.split(' ').map((c) => [c]), fills: [8, 16],
      midi: [].concat([67, 60, 62, 64, 65, 67, 60, 60, 69, 65, 67, 69, 71, 72, 60, 60], [65, 67, 65, 64, 62, 64, 65, 64, 62, 60], [59, 60, 62, 64, 60, 62],
        [67, 60, 62, 64, 65, 67, 60, 60, 69, 65, 67, 69, 71, 72, 60, 60], [65, 67, 65, 64, 62, 64, 65, 64, 62, 60], [62, 64, 62, 60, 59, 60]),
      dur: [].concat(...Array(2).fill(null).map(() => [1, 0.5, 0.5, 0.5, 0.5, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 1, 1, 1, 1, 0.5, 0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 0.5, 3])) },
    ieji: { bpb: 4, bars: 8, chords: C('C C｜C F｜G C｜G G｜C C｜C F｜G G｜C C'), fills: [2, 4, 6, 8],
      midi: [64, 67, 67, 64, 62, 60, 62, 64, 67, 64, 62, 64, 67, 67, 64, 62, 60, 62, 64, 62, 60, 60],
      dur: [1.5, 0.5, 2, 1.5, 0.5, 2, 1, 1, 1, 1, 4, 1.5, 0.5, 2, 1.5, 0.5, 2, 1, 1, 1, 1, 4] },
    morobito: { bpb: 4, bars: 8, chords: C('C G｜C G｜C G｜C C｜F F｜G G｜C C｜C C'), fills: [3, 8],
      midi: [72, 71, 69, 67, 65, 64, 62, 60, 67, 69, 69, 71, 71, 72], dur: [2, 1.5, 0.5, 3, 1, 2, 2, 3, 1, 3, 1, 3, 1, 8] },
  };
  for (const [id, w] of Object.entries(want)) {
    const so = G.songById(id), P = so.parts, bpb = w.bpb, beats = w.bars * bpb;
    assert.equal(so.beatsPerBar, bpb, id); assert.equal(so.countIn, bpb, id); assert.equal(so.bars, w.bars, id); assert.equal(G.songBeats(so), beats, id); assert.equal(so.bpm, 100, id);
    assert.deepEqual(P.melody.map((n) => n.midi), w.midi, id + ' 旋律の音');
    assert.deepEqual(P.melody.map((n) => n.dur), w.dur, id + ' 旋律のリズム');
    assert.equal(P.melody.reduce((a, n) => a + n.dur, 0), beats, id + ' 拍の合計');
    assert.deepEqual(so.chords, w.chords, id + ' コード');
    const slot = (t) => { const b = Math.floor(t / bpb); return so.chords[b][Math.floor((t - b * bpb) / (bpb / so.chords[b].length))]; };
    for (const n of P.harmony) assert.ok(PCS18[slot(n.t)].includes(n.midi % 12), id + ' ハモリはコードの音 t=' + n.t);
    const fb = [...new Set(P.fills.map((n) => Math.floor(n.t / bpb)))];
    assert.deepEqual(fb.map((b) => b + 1), w.fills, id + ' 合いの手の小節');
    for (const b of fb) assert.ok(P.melody.find((n) => n.t <= b * bpb + bpb - 2 && n.t + n.dur >= b * bpb + bpb), id + ' ' + (b + 1) + '小節は のばす音');
    // チャッ・アルペジオの小節（実装レビュー 低1）
    const want2 = { london: [5, [4, 8]], menuet: [9, [8, 16]], ieji: [5, [4, 8]], morobito: [5, [4, 8]] }[id];
    const chuckBars = [...new Set(P.guitar.filter((n) => n.kind === 'chuck').map((n) => Math.floor(n.t / bpb) + 1))];
    assert.deepEqual(chuckBars, Array.from({ length: w.bars - want2[0] + 1 }, (_, k) => want2[0] + k), id + ' チャッ');
    assert.deepEqual(P.guitar.filter((n) => n.kind === 'arp').map((n) => Math.floor(n.t / bpb) + 1), want2[1], id + ' アルペジオ');
    for (const r of G.ROLE_IDS) {
      const p = P[r], seen = new Set();
      assert.ok(p.length > 0, id + ' ' + r);
      for (let i = 0; i < p.length; i++) {
        const n = p[i];
        assert.ok(n.t >= 0 && n.t < beats && n.dur > 0 && Number.isInteger(n.lane) && n.lane >= 0 && n.lane <= 3, id + ' ' + r);
        if (i) assert.ok(p[i - 1].t <= n.t, id + ' ' + r + ' 順');
        assert.ok(!seen.has(n.t + '/' + n.lane), id + ' ' + r + ' 同時刻のレーン'); seen.add(n.t + '/' + n.lane);
      }
    }
    for (const r of ['melody', 'harmony', 'fills', 'bass']) { const p = P[r]; let k = 1; for (let i = 1; i < p.length; i++) { k = p[i].lane === p[i - 1].lane ? k + 1 : 1; assert.ok(k < 5, id + ' ' + r + ' 5連続'); } }
    for (const n of P.bass) assert.ok(n.midi >= 36 && n.midi <= 47);
  }
});

test('§19: 隠すボタンは3拍子のリズムの「タン」（2番）だけ。隠す列には音符が無い', () => {
  for (const so of G.readySongs()) {
    for (const r of G.ROLE_IDS) {
      const hide = G.hiddenLanes(so, r);
      assert.deepEqual(hide, so.beatsPerBar === 3 && r === 'percussion' ? [1] : [], so.id + ' ' + r);
      for (const l of hide) assert.equal(so.parts[r].filter((n) => n.lane === l).length, 0, so.id + ' ' + r + ' 隠す列に音符が無い');
    }
  }
  assert.deepEqual(G.readySongs().filter((so) => G.hiddenLanes(so, 'percussion').length).map((so) => so.id), ['menuet', 'silent']);
  assert.deepEqual(G.hiddenLanes(null, 'percussion'), []);
});

/* 合奏しまshow: 曲と楽譜（仕様 docs/01_spec.md §3。原本 §4）
 * 楽譜はメロディとコードから決まった手順で作る（各パートの配置は原本 §4 の「きらきら星」の説明どおり）。
 * ブラウザでは window.GSONGS、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;

  const INSTRUMENTS = [
    { id: 'percussion', name: 'パーカッション', stars: 1, role: '拍をきざむ（ドン・タン）', color: '#6CC68A' },
    { id: 'bass', name: 'ベース', stars: 1, role: 'コードの根音を支える', color: '#5FA8E8' },
    { id: 'guitar', name: 'ギター', stars: 2, role: 'コードをジャーンと鳴らす', color: '#F0705A' },
    { id: 'trumpet', name: 'トランペット', stars: 2, role: '合いの手と、フレーズの決めどころ', color: '#E8B84A' },
    { id: 'violin', name: 'バイオリン', stars: 3, role: 'ハモリと、メロディの一部', color: '#C98A4B' },
    { id: 'piano', name: 'ピアノ', stars: 3, role: 'メロディ', color: '#F2F2F2' },
  ];
  const INST_IDS = INSTRUMENTS.map((x) => x.id);
  const DRUMS = ['kick', 'snare', 'hihat', 'cymbal']; // パーカッションのボタン（左から）
  const GUITAR_KINDS = ['strumLo', 'strumHi', 'chuck', 'arp']; // ギターのボタン（左から）
  const GENRES = ['童謡', 'クラシック', '季節'];

  // ハ長調の音階（3度下を数えるため）
  const SCALE = [0, 2, 4, 5, 7, 9, 11];
  /** ハ長調の音階で n 度下（n=3 なら2段下） */
  function diatonicDown(m, n) {
    const oct = Math.floor(m / 12), pc = m % 12, i = SCALE.indexOf(pc);
    if (i < 0) throw new Error('音階にない音: ' + m);
    const j = i - (n - 1);
    return (oct + Math.floor(j / 7)) * 12 + SCALE[((j % 7) + 7) % 7];
  }
  const CHORD_PC = { C: [0, 4, 7], F: [5, 9, 0], G: [7, 11, 2] };
  /** 基本形の和音（根音を base 以上の最初の音に置く） */
  function triad(name, base) {
    const pcs = CHORD_PC[name];
    let r = base; while (r % 12 !== pcs[0]) r++;
    return [r, r + ((pcs[1] - pcs[0] + 12) % 12), r + ((pcs[2] - pcs[0] + 12) % 12)];
  }

  /**
   * レーンを決める（仕様 §3）: 使う音を低い順に4つへほぼ均等に分ける。種類が4未満なら0から順。
   * 同じレーンが5回以上続くところは、続きの偶数番目（2・4…番目）をとなりのレーンへ（3なら2、ほかは+1）
   */
  function assignLanes(notes) {
    const key = (n) => (n.chord ? n.chord[0] : n.midi);
    const pitches = Array.from(new Set(notes.map(key))).sort((a, b) => a - b);
    const k = pitches.length;
    for (const n of notes) { const i = pitches.indexOf(key(n)); n.lane = k < 4 ? i : Math.floor(i * 4 / k); }
    breakRuns(notes);
    return notes;
  }
  function breakRuns(notes) {
    let i = 0;
    while (i < notes.length) {
      let j = i; while (j + 1 < notes.length && notes[j + 1].lane === notes[i].lane) j++;
      if (j - i + 1 >= 5) for (let x = i + 1; x <= j; x += 2) notes[x].lane = notes[x].lane === 3 ? 2 : notes[x].lane + 1;
      i = j + 1;
    }
  }

  /**
   * メロディ（小節ごとに [音, 拍]…）とコード（小節ごとに2拍ずつ2つ）から6パートを作る（原本 §4 のきらきら星の配置）
   * opts: { violinMelodyBars:[小節番号(1から)], trumpetBars:[], chuckFrom: 小節, arpBars:[] }
   */
  function arrange(melody, chords, opts) {
    const bars = melody.length;
    const piano = [], violin = [], trumpet = [], guitar = [], bass = [], percussion = [];
    const chordAt = (bar, half) => chords[bar][half];
    melody.forEach((notes, b) => {
      let t = b * 4;
      for (const [m, d] of notes) { piano.push({ t, dur: d, midi: m }); t += d; }
    });
    // バイオリン: 指定の小節はメロディ、ほかは2拍ごとにその頭の音の3度下か6度下（原本 §4。その2拍のコードの音になる方。3度下を先に、どちらでもなければ3度下）を2拍
    for (let b = 0; b < bars; b++) {
      if (opts.violinMelodyBars.includes(b + 1)) { for (const n of piano.filter((x) => x.t >= b * 4 && x.t < b * 4 + 4)) violin.push(Object.assign({}, n)); continue; }
      for (const h of [0, 2]) {
        const head = piano.find((x) => x.t === b * 4 + h) || piano.filter((x) => x.t < b * 4 + h).pop();
        const pcs = CHORD_PC[chordAt(b, h / 2)], d3 = diatonicDown(head.midi, 3), d6 = diatonicDown(head.midi, 6);
        violin.push({ t: b * 4 + h, dur: 2, midi: pcs.includes(d3 % 12) || !pcs.includes(d6 % 12) ? d3 : d6 });
      }
    }
    // トランペット: 指定の小節の3拍目から「パパパーン」（その2拍のコードの音。根音を G4〜F5 に置く）
    for (const bn of opts.trumpetBars) {
      const b = bn - 1, ch = triad(chordAt(b, 1), 67);
      const t = b * 4 + 2;
      trumpet.push({ t, dur: 0.5, midi: ch[0] }, { t: t + 0.5, dur: 0.5, midi: ch[1] }, { t: t + 1, dur: 1, midi: ch[2] });
    }
    // ギター: 1拍目 ジャーン（低め）・3拍目 ジャーン（高め）、chuckFrom 小節から2・4拍目にチャッ、arpBars の4.5拍目にアルペジオの1音
    for (let b = 0; b < bars; b++) {
      const lo = triad(chordAt(b, 0), 48), hi = triad(chordAt(b, 1), 60);
      guitar.push({ t: b * 4, dur: 2, chord: lo, kind: 'strumLo' }, { t: b * 4 + 2, dur: 2, chord: hi, kind: 'strumHi' });
      if (b + 1 >= opts.chuckFrom) guitar.push({ t: b * 4 + 1, dur: 0.25, chord: triad(chordAt(b, 0), 60), kind: 'chuck' }, { t: b * 4 + 3, dur: 0.25, chord: triad(chordAt(b, 1), 60), kind: 'chuck' });
      if (opts.arpBars.includes(b + 1)) guitar.push({ t: b * 4 + 3.5, dur: 0.5, midi: triad(chordAt(b, 1), 60)[2], kind: 'arp' });
    }
    guitar.sort((a, c) => a.t - c.t);
    for (const n of guitar) n.lane = GUITAR_KINDS.indexOf(n.kind);
    // ベース: 根音（C2〜B2）を1拍目と3拍目
    for (let b = 0; b < bars; b++) for (const h of [0, 1]) bass.push({ t: b * 4 + h * 2, dur: 1.5, midi: triad(chordAt(b, h), 36)[0] });
    // パーカッション: 1・3拍目バスドラム、2・4拍目スネア、最後の小節の1拍目にシンバル
    for (let b = 0; b < bars; b++) {
      percussion.push({ t: b * 4, dur: 0.5, drum: 'kick' }, { t: b * 4 + 1, dur: 0.5, drum: 'snare' }, { t: b * 4 + 2, dur: 0.5, drum: 'kick' }, { t: b * 4 + 3, dur: 0.5, drum: 'snare' });
      if (b === bars - 1) percussion.push({ t: b * 4, dur: 2, drum: 'cymbal' });
    }
    percussion.sort((a, c) => a.t - c.t || DRUMS.indexOf(a.drum) - DRUMS.indexOf(c.drum));
    for (const n of percussion) n.lane = DRUMS.indexOf(n.drum);
    for (const p of [piano, violin, trumpet, bass]) assignLanes(p);
    return { piano, violin, trumpet, guitar, bass, percussion };
  }

  // ---- きらきら星（原本 §4 の表どおり。C4=60） ----
  const C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69;
  const K_A = [[[C4, 1], [C4, 1], [G4, 1], [G4, 1]], [[A4, 1], [A4, 1], [G4, 2]], [[F4, 1], [F4, 1], [E4, 1], [E4, 1]], [[D4, 1], [D4, 1], [C4, 2]]];
  const K_B = [[[G4, 1], [G4, 1], [F4, 1], [F4, 1]], [[E4, 1], [E4, 1], [D4, 2]]];
  const KIRA_MELODY = K_A.concat(K_B, K_B, K_A);
  const KC_A = [['C', 'C'], ['F', 'C'], ['F', 'C'], ['G', 'C']], KC_B = [['C', 'F'], ['C', 'G']];
  const KIRA_CHORDS = KC_A.concat(KC_B, KC_B, KC_A);

  const SONGS = [
    { id: 'kirakira', title: 'きらきら星', genre: '童謡', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 12, ready: true,
      melody: KIRA_MELODY, chords: KIRA_CHORDS,
      parts: arrange(KIRA_MELODY, KIRA_CHORDS, { violinMelodyBars: [5, 6, 7, 8], trumpetBars: [2, 4, 6, 8, 12], chuckFrom: 9, arpBars: [4, 8, 12] }) },
    // 以下は準備中（仕様 D4。聞いて確かめてもらってから足す）
    { id: 'kaeru', title: 'かえるの合唱', genre: '童謡', ready: false },
    { id: 'mary', title: 'メリーさんの羊', genre: '童謡', ready: false },
    { id: 'joy', title: 'よろこびの歌', genre: 'クラシック', ready: false },
    { id: 'canon', title: 'カノン', genre: 'クラシック', ready: false },
    { id: 'tengoku', title: '天国と地獄', genre: 'クラシック', ready: false },
    { id: 'jingle', title: 'ジングルベル', genre: '季節', ready: false },
    { id: 'silent', title: 'きよしこの夜', genre: '季節', ready: false },
    { id: 'shogatsu', title: 'お正月', genre: '季節', ready: false },
  ];
  const songById = (id) => SONGS.find((s) => s.id === id) || null;
  const readySongs = () => SONGS.filter((s) => s.ready);
  const beatMs = (song) => 60000 / song.bpm;
  const songBeats = (song) => song.bars * song.beatsPerBar;
  const instById = (id) => INSTRUMENTS.find((x) => x.id === id) || null;

  const api = { INSTRUMENTS, INST_IDS, DRUMS, GUITAR_KINDS, GENRES, SONGS, SCALE, diatonicDown, triad, assignLanes, arrange, songById, readySongs, beatMs, songBeats, instById };
  if (isNode) module.exports = api;
  else root.GSONGS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

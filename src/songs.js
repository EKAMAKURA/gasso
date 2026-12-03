/* 合奏しまshow: 曲と楽譜（仕様 docs/01_spec.md §3。原本 §4）
 * 楽譜はメロディとコードから決まった手順で作る（各パートの配置は原本 §4 の「きらきら星」の説明どおり）。
 * ブラウザでは window.GSONGS、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;

  // 楽器（音色・絵・名前・色）。楽譜は役割で引く（仕様 §2・§14）
  const INSTRUMENTS = [
    { id: 'percussion', name: 'パーカッション', color: '#6CC68A' },
    { id: 'bass', name: 'ベース', color: '#5FA8E8' },
    { id: 'guitar', name: 'ギター', color: '#F0705A' },
    { id: 'trumpet', name: 'トランペット', color: '#E8B84A' },
    { id: 'violin', name: 'バイオリン', color: '#C98A4B' },
    { id: 'piano', name: 'ピアノ', color: '#F2F2F2' },
  ];
  const INST_IDS = INSTRUMENTS.map((x) => x.id);
  // 役割（パート）。並びは人数が増えるときに配る順（仕様 §2 の表、U5）
  const ROLES = [
    { id: 'melody', name: '旋律', stars: 3, desc: 'メロディを弾く' },
    { id: 'bass', name: 'ベース', stars: 1, desc: 'コードの根音を支える' },
    { id: 'percussion', name: 'リズム', stars: 1, desc: '太鼓で拍をきざむ' },
    { id: 'guitar', name: 'ギター', stars: 2, desc: 'コードをジャーンと鳴らす' },
    { id: 'harmony', name: 'ハモリ', stars: 3, desc: 'メロディの下でハモる' },
    { id: 'fills', name: '合いの手', stars: 2, desc: '決めどころで「パパパーン」' },
  ];
  const ROLE_IDS = ROLES.map((x) => x.id);
  const EXTRA_ROLES = ['melody', 'bass']; // 7人目・8人目に重ねる役割（仕様 §2）
  const VOICES = ['piano', 'violin', 'trumpet']; // 旋律・ハモリ・合いの手の楽器（ゲームごとにくじ。U6）
  const VOICE_ROLES = ['melody', 'harmony', 'fills'];
  const ACCOMP_ROLES = ['bass', 'percussion', 'guitar']; // 伴奏になりうる役割（誰も持っていないときだけ）
  /** n 人のときに配る役割（並びは配る順。くじで人に割り当てる前） */
  const rolesFor = (n) => ROLE_IDS.slice(0, Math.min(n, ROLE_IDS.length)).concat(EXTRA_ROLES.slice(0, Math.max(0, n - ROLE_IDS.length)));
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
  const CHORD_PC = { C: [0, 4, 7], F: [5, 9, 0], G: [7, 11, 2], Am: [9, 0, 4], Em: [4, 7, 11] }; // Am・Em はカノン用（§16）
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
   * メロディ（小節ごとに [音, 拍]…。小節をまたぐ音は始まる小節に書き、続く小節は空。§17）とコード（小節ごとの配列。1小節を等分: 4拍子は2拍ずつ2つ、3拍子は1つ）から6パートを作る（原本 §4 のきらきら星の配置）
   * 役割ごとのパート { melody, harmony, fills, guitar, bass, percussion } を返す。opts: { beatsPerBar: 4|3（省略は4）, fillsBars:[小節番号(1から)], chuckFrom: 小節, arpBars:[] }
   */
  function arrange(melody, chords, opts) {
    const bars = melody.length, bpb = opts.beatsPerBar || 4; // 拍子（4 か 3。仕様 §17）
    const melodyP = [], harmony = [], fills = [], guitar = [], bass = [], percussion = [];
    const slotLen = (b) => bpb / chords[b].length; // コード1つの長さ（4拍子は2拍、3拍子は3拍）
    const lastChord = (b) => chords[b][chords[b].length - 1];
    let t0 = 0;
    melody.forEach((notes) => { // 小節をまたいでのばす音（§17 のきよしこの夜の最後）があるので、時刻は続けて数える
      for (const [m, d] of notes) { melodyP.push({ t: t0, dur: d, midi: m }); t0 += d; }
    });
    if (t0 !== bars * bpb) throw new Error('旋律の拍の合計が小節数×拍子と合わない: ' + t0 + ' / ' + bars * bpb); // 実装レビュー 低3
    // ハモリ: 全部の小節で、コードごとにその頭の音の3度下か6度下（原本 §4。そのコードの音になる方。3度下を先に、どちらでもなければ3度下）をコードの長さ（U7: 旋律は旋律担当だけ）
    for (let b = 0; b < bars; b++) {
      chords[b].forEach((name, k) => {
        const at = b * bpb + k * slotLen(b);
        const head = melodyP.find((x) => x.t === at) || melodyP.filter((x) => x.t < at).pop();
        const pcs = CHORD_PC[name], d3 = diatonicDown(head.midi, 3), d6 = diatonicDown(head.midi, 6);
        harmony.push({ t: at, dur: slotLen(b), midi: pcs.includes(d3 % 12) || !pcs.includes(d6 % 12) ? d3 : d6 });
      });
    }
    // 合いの手: 指定の小節の終わり2拍で「パパパーン」（最後のコードの音。根音を G4〜F5 に置く）。4拍子は3拍目から、3拍子は2拍目から
    for (const bn of opts.fillsBars) {
      const b = bn - 1, ch = triad(lastChord(b), 67);
      const t = b * bpb + bpb - 2;
      fills.push({ t, dur: 0.5, midi: ch[0] }, { t: t + 0.5, dur: 0.5, midi: ch[1] }, { t: t + 1, dur: 1, midi: ch[2] });
    }
    // ギター（4拍子）: 1拍目 ジャーン（低め）・3拍目 ジャーン（高め）、chuckFrom 小節から2・4拍目にチャッ、arpBars の4.5拍目にアルペジオの1音
    // ギター（3拍子）: 1拍目 ジャーン（低め、1拍）・2拍目 ジャーン（高め、2拍）、chuckFrom 小節から3拍目にチャッ、arpBars の3.5拍目にアルペジオ
    for (let b = 0; b < bars; b++) {
      const c0 = chords[b][0], c1 = lastChord(b), T = b * bpb;
      if (bpb === 4) {
        guitar.push({ t: T, dur: 2, chord: triad(c0, 48), kind: 'strumLo' }, { t: T + 2, dur: 2, chord: triad(c1, 60), kind: 'strumHi' });
        if (b + 1 >= opts.chuckFrom) guitar.push({ t: T + 1, dur: 0.25, chord: triad(c0, 60), kind: 'chuck' }, { t: T + 3, dur: 0.25, chord: triad(c1, 60), kind: 'chuck' });
      } else {
        guitar.push({ t: T, dur: 1, chord: triad(c0, 48), kind: 'strumLo' }, { t: T + 1, dur: 2, chord: triad(c1, 60), kind: 'strumHi' });
        if (b + 1 >= opts.chuckFrom) guitar.push({ t: T + 2, dur: 0.25, chord: triad(c1, 60), kind: 'chuck' });
      }
      if (opts.arpBars.includes(b + 1)) guitar.push({ t: T + bpb - 0.5, dur: 0.5, midi: triad(c1, 60)[2], kind: 'arp' });
    }
    guitar.sort((a, c) => a.t - c.t);
    for (const n of guitar) n.lane = GUITAR_KINDS.indexOf(n.kind);
    // ベース: 根音（C2〜B2）。4拍子は1拍目と3拍目（1.5拍）、3拍子は1拍目（2.5拍）
    for (let b = 0; b < bars; b++) {
      if (bpb === 4) for (const h of [0, 1]) bass.push({ t: b * 4 + h * 2, dur: 1.5, midi: triad(chords[b][h], 36)[0] });
      else bass.push({ t: b * bpb, dur: 2.5, midi: triad(chords[b][0], 36)[0] });
    }
    // パーカッション: 4拍子は1・3拍目バスドラム、2・4拍目スネア。3拍子は1拍目バスドラム、2・3拍目ハイハット。最後の小節の1拍目にシンバル
    for (let b = 0; b < bars; b++) {
      const T = b * bpb;
      if (bpb === 4) percussion.push({ t: T, dur: 0.5, drum: 'kick' }, { t: T + 1, dur: 0.5, drum: 'snare' }, { t: T + 2, dur: 0.5, drum: 'kick' }, { t: T + 3, dur: 0.5, drum: 'snare' });
      else percussion.push({ t: T, dur: 0.5, drum: 'kick' }, { t: T + 1, dur: 0.5, drum: 'hihat' }, { t: T + 2, dur: 0.5, drum: 'hihat' });
      if (b === bars - 1) percussion.push({ t: T, dur: 2, drum: 'cymbal' });
    }
    percussion.sort((a, c) => a.t - c.t || DRUMS.indexOf(a.drum) - DRUMS.indexOf(c.drum));
    for (const n of percussion) n.lane = DRUMS.indexOf(n.drum);
    for (const p of [melodyP, harmony, fills, bass]) assignLanes(p);
    return { melody: melodyP, harmony, fills, guitar, bass, percussion };
  }

  // ---- きらきら星（原本 §4 の表どおり。C4=60） ----
  const C4 = 60, D4 = 62, E4 = 64, F4 = 65, G4 = 67, A4 = 69;
  const K_A = [[[C4, 1], [C4, 1], [G4, 1], [G4, 1]], [[A4, 1], [A4, 1], [G4, 2]], [[F4, 1], [F4, 1], [E4, 1], [E4, 1]], [[D4, 1], [D4, 1], [C4, 2]]];
  const K_B = [[[G4, 1], [G4, 1], [F4, 1], [F4, 1]], [[E4, 1], [E4, 1], [D4, 2]]];
  const KIRA_MELODY = K_A.concat(K_B, K_B, K_A);
  const KC_A = [['C', 'C'], ['F', 'C'], ['F', 'C'], ['G', 'C']], KC_B = [['C', 'F'], ['C', 'G']];
  const KIRA_CHORDS = KC_A.concat(KC_B, KC_B, KC_A);

  // ---- かえるの合唱（仕様 §15。休符は使わず「クヮ クヮ」は2分音符） ----
  const KAERU_MELODY = [
    [[C4, 1], [D4, 1], [E4, 1], [F4, 1]], [[E4, 1], [D4, 1], [C4, 2]], [[E4, 1], [F4, 1], [G4, 1], [A4, 1]], [[G4, 1], [F4, 1], [E4, 2]],
    [[C4, 2], [C4, 2]], [[C4, 2], [C4, 2]], [[C4, 0.5], [C4, 0.5], [D4, 0.5], [D4, 0.5], [E4, 0.5], [E4, 0.5], [F4, 0.5], [F4, 0.5]], [[E4, 1], [D4, 1], [C4, 2]],
  ];
  const KAERU_CHORDS = [['C', 'C'], ['C', 'C'], ['C', 'C'], ['G', 'C'], ['C', 'C'], ['C', 'C'], ['C', 'C'], ['G', 'C']];
  // ---- メリーさんの羊（仕様 §15） ----
  const MARY_MELODY = [
    [[E4, 1], [D4, 1], [C4, 1], [D4, 1]], [[E4, 1], [E4, 1], [E4, 2]], [[D4, 1], [D4, 1], [D4, 2]], [[E4, 1], [G4, 1], [G4, 2]],
    [[E4, 1], [D4, 1], [C4, 1], [D4, 1]], [[E4, 1], [E4, 1], [E4, 1], [E4, 1]], [[D4, 1], [D4, 1], [E4, 1], [D4, 1]], [[C4, 4]],
  ];
  const MARY_CHORDS = [['C', 'C'], ['C', 'C'], ['G', 'G'], ['C', 'C'], ['C', 'C'], ['C', 'C'], ['G', 'G'], ['C', 'C']];
  const KAERU_OPTS = { fillsBars: [2, 4, 6, 8], chuckFrom: 5, arpBars: [4, 8] };
  const MARY_OPTS = { fillsBars: [2, 4, 8], chuckFrom: 5, arpBars: [4, 8] }; // 6小節（ミミミミ）は のばす音が無いので合いの手なし

  // ---- よろこびの歌・ジングルベル・カノン（仕様 §16） ----
  const B4 = 71, C5 = 72, D5 = 74, E5 = 76;
  const JOY_A = [[[E4, 1], [E4, 1], [F4, 1], [G4, 1]], [[G4, 1], [F4, 1], [E4, 1], [D4, 1]], [[C4, 1], [C4, 1], [D4, 1], [E4, 1]]];
  const JOY_MELODY = JOY_A.concat([[[E4, 1.5], [D4, 0.5], [D4, 2]]], JOY_A, [[[D4, 1.5], [C4, 0.5], [C4, 2]]]);
  const JOY_CHORDS = [['C', 'F'], ['G', 'C'], ['C', 'G'], ['C', 'G'], ['C', 'F'], ['G', 'C'], ['C', 'G'], ['G', 'C']];
  const JINGLE_A = [[[E4, 1], [E4, 1], [E4, 2]], [[E4, 1], [E4, 1], [E4, 2]], [[E4, 1], [G4, 1], [C4, 1.5], [D4, 0.5]], [[E4, 4]],
    [[F4, 1], [F4, 1], [F4, 1.5], [F4, 0.5]], [[F4, 1], [E4, 1], [E4, 1], [E4, 0.5], [E4, 0.5]]];
  const JINGLE_MELODY = JINGLE_A.concat([[[E4, 1], [D4, 1], [D4, 1], [E4, 1]], [[D4, 2], [G4, 2]]], JINGLE_A, [[[G4, 1], [G4, 1], [F4, 1], [D4, 1]], [[C4, 4]]]);
  const JINGLE_CA = [['C', 'C'], ['C', 'C'], ['C', 'C'], ['C', 'C'], ['F', 'F'], ['F', 'C']];
  const JINGLE_CHORDS = JINGLE_CA.concat([['C', 'G'], ['G', 'G']], JINGLE_CA, [['G', 'G'], ['C', 'C']]);
  const CANON_MELODY = [[[E5, 2], [D5, 2]], [[C5, 2], [B4, 2]], [[A4, 2], [G4, 2]], [[A4, 2], [B4, 2]], [[C5, 2], [B4, 2]], [[A4, 2], [G4, 2]], [[F4, 2], [E4, 2]], [[F4, 2], [D4, 2]]]; // 最後は原曲（ニ長調）の E をハ長調に移した D4（仕様レビュー 中2〔聞いて確かめる〕）
  const CANON_C = [['C', 'G'], ['Am', 'Em'], ['F', 'C'], ['F', 'G']];
  const CANON_CHORDS = CANON_C.concat(CANON_C);

  // ---- きよしこの夜（3拍子。仕様 §17。最後のドは23〜24小節をのばす） ----
  const F5 = 77;
  const SN_A = [[G4, 1.5], [A4, 0.5], [G4, 1]];
  const SILENT_MELODY = [SN_A, [[E4, 3]], SN_A, [[E4, 3]], [[D5, 2], [D5, 1]], [[B4, 3]], [[C5, 2], [C5, 1]], [[G4, 3]],
    [[A4, 2], [A4, 1]], [[C5, 1.5], [B4, 0.5], [A4, 1]], SN_A, [[E4, 3]], [[A4, 2], [A4, 1]], [[C5, 1.5], [B4, 0.5], [A4, 1]], SN_A, [[E4, 3]],
    [[D5, 2], [D5, 1]], [[F5, 1.5], [D5, 0.5], [B4, 1]], [[C5, 3]], [[E5, 3]], [[C5, 1], [G4, 1], [E4, 1]], [[G4, 1.5], [F4, 0.5], [D4, 1]], [[C4, 6]], []];
  const SILENT_CHORDS = 'C C C C G G C C F F C C F F C C G G C C C G C C'.split(' ').map((c) => [c]);

  // ---- メヌエット・家路・もろびとこぞりて・ロンドン橋（仕様 §18） ----
  const B3 = 59;
  const MEN_A = [[[G4, 1], [C4, 0.5], [D4, 0.5], [E4, 0.5], [F4, 0.5]], [[G4, 1], [C4, 1], [C4, 1]], [[A4, 1], [F4, 0.5], [G4, 0.5], [A4, 0.5], [B4, 0.5]], [[C5, 1], [C4, 1], [C4, 1]]];
  const MEN_B = [[[F4, 1], [G4, 0.5], [F4, 0.5], [E4, 0.5], [D4, 0.5]], [[E4, 1], [F4, 0.5], [E4, 0.5], [D4, 0.5], [C4, 0.5]]];
  const MENUET_MELODY = MEN_A.concat(MEN_B, [[[B3, 1], [C4, 0.5], [D4, 0.5], [E4, 0.5], [C4, 0.5]], [[D4, 3]]], MEN_A, MEN_B, [[[D4, 1], [E4, 0.5], [D4, 0.5], [C4, 0.5], [B3, 0.5]], [[C4, 3]]]);
  const MENUET_CHORDS = 'C C F C F C G G C C F C F C G C'.split(' ').map((c) => [c]);
  const IEJI_A = [[[E4, 1.5], [G4, 0.5], [G4, 2]], [[E4, 1.5], [D4, 0.5], [C4, 2]]];
  const IEJI_MELODY = IEJI_A.concat([[[D4, 1], [E4, 1], [G4, 1], [E4, 1]], [[D4, 4]]], IEJI_A, [[[D4, 1], [E4, 1], [D4, 1], [C4, 1]], [[C4, 4]]]);
  const IEJI_CHORDS = [['C', 'C'], ['C', 'F'], ['G', 'C'], ['G', 'G'], ['C', 'C'], ['C', 'F'], ['G', 'G'], ['C', 'C']];
  const MOROBITO_MELODY = [[[C5, 2], [B4, 1.5], [A4, 0.5]], [[G4, 3], [F4, 1]], [[E4, 2], [D4, 2]], [[C4, 3], [G4, 1]], [[A4, 3], [A4, 1]], [[B4, 3], [B4, 1]], [[C5, 8]], []];
  const MOROBITO_CHORDS = [['C', 'G'], ['C', 'G'], ['C', 'G'], ['C', 'C'], ['F', 'F'], ['G', 'G'], ['C', 'C'], ['C', 'C']];
  const LON_A = [[[G4, 1.5], [A4, 0.5], [G4, 1], [F4, 1]], [[E4, 1], [F4, 1], [G4, 2]]];
  const LONDON_MELODY = LON_A.concat([[[D4, 1], [E4, 1], [F4, 2]], [[E4, 1], [F4, 1], [G4, 2]]], LON_A, [[[D4, 2], [G4, 2]], [[E4, 1], [C4, 3]]]);
  const LONDON_CHORDS = [['C', 'C'], ['C', 'C'], ['G', 'G'], ['C', 'C'], ['C', 'C'], ['C', 'C'], ['G', 'G'], ['C', 'C']];

  const SONGS = [
    { id: 'kirakira', title: 'きらきら星', genre: '童謡', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 12, ready: true,
      melody: KIRA_MELODY, chords: KIRA_CHORDS,
      parts: arrange(KIRA_MELODY, KIRA_CHORDS, { fillsBars: [2, 4, 6, 8, 12], chuckFrom: 9, arpBars: [4, 8, 12] }) },
    { id: 'kaeru', title: 'かえるの合唱', genre: '童謡', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 8, ready: true,
      melody: KAERU_MELODY, chords: KAERU_CHORDS, parts: arrange(KAERU_MELODY, KAERU_CHORDS, KAERU_OPTS) },
    { id: 'mary', title: 'メリーさんの羊', genre: '童謡', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 8, ready: true,
      melody: MARY_MELODY, chords: MARY_CHORDS, parts: arrange(MARY_MELODY, MARY_CHORDS, MARY_OPTS) },
    { id: 'london', title: 'ロンドン橋', genre: '童謡', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 8, ready: true,
      melody: LONDON_MELODY, chords: LONDON_CHORDS, parts: arrange(LONDON_MELODY, LONDON_CHORDS, { fillsBars: [2, 4, 6, 8], chuckFrom: 5, arpBars: [4, 8] }) },
    { id: 'joy', title: 'よろこびの歌', genre: 'クラシック', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 8, ready: true,
      melody: JOY_MELODY, chords: JOY_CHORDS, parts: arrange(JOY_MELODY, JOY_CHORDS, { fillsBars: [4, 8], chuckFrom: 5, arpBars: [4, 8] }) },
    { id: 'canon', title: 'カノン', genre: 'クラシック', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 8, ready: true,
      melody: CANON_MELODY, chords: CANON_CHORDS, parts: arrange(CANON_MELODY, CANON_CHORDS, { fillsBars: [2, 4, 6, 8], chuckFrom: 5, arpBars: [4, 8] }) },
    { id: 'menuet', title: 'メヌエット', genre: 'クラシック', bpm: 100, beatsPerBar: 3, countIn: 3, bars: 16, ready: true,
      melody: MENUET_MELODY, chords: MENUET_CHORDS, parts: arrange(MENUET_MELODY, MENUET_CHORDS, { beatsPerBar: 3, fillsBars: [8, 16], chuckFrom: 9, arpBars: [8, 16] }) },
    { id: 'ieji', title: '家路', genre: 'クラシック', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 8, ready: true,
      melody: IEJI_MELODY, chords: IEJI_CHORDS, parts: arrange(IEJI_MELODY, IEJI_CHORDS, { fillsBars: [2, 4, 6, 8], chuckFrom: 5, arpBars: [4, 8] }) },
    { id: 'jingle', title: 'ジングルベル', genre: '季節', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 16, ready: true,
      melody: JINGLE_MELODY, chords: JINGLE_CHORDS, parts: arrange(JINGLE_MELODY, JINGLE_CHORDS, { fillsBars: [2, 4, 8, 10, 12, 16], chuckFrom: 9, arpBars: [4, 8, 12, 16] }) },
    { id: 'silent', title: 'きよしこの夜', genre: '季節', bpm: 100, beatsPerBar: 3, countIn: 3, bars: 24, ready: true,
      melody: SILENT_MELODY, chords: SILENT_CHORDS, parts: arrange(SILENT_MELODY, SILENT_CHORDS, { beatsPerBar: 3, fillsBars: [4, 8, 12, 16, 20, 24], chuckFrom: 9, arpBars: [8, 16, 24] }) },
    { id: 'morobito', title: 'もろびとこぞりて', genre: '季節', bpm: 100, beatsPerBar: 4, countIn: 4, bars: 8, ready: true,
      melody: MOROBITO_MELODY, chords: MOROBITO_CHORDS, parts: arrange(MOROBITO_MELODY, MOROBITO_CHORDS, { fillsBars: [3, 8], chuckFrom: 5, arpBars: [4, 8] }) },
  ];
  const songById = (id) => SONGS.find((s) => s.id === id) || null;
  const readySongs = () => SONGS.filter((s) => s.ready);
  const beatMs = (song) => 60000 / song.bpm;
  const songBeats = (song) => song.bars * song.beatsPerBar;
  const instById = (id) => INSTRUMENTS.find((x) => x.id === id) || null;
  const roleById = (id) => ROLES.find((x) => x.id === id) || null;
  /** 隠すボタン（レーン）。3拍子のリズムは「タン」（2番）を使わないので隠す（仕様 §19） */
  const hiddenLanes = (song, role) => (song && song.beatsPerBar === 3 && role === 'percussion' ? [DRUMS.indexOf('snare')].filter((i) => i >= 0) : []);

  const api = { INSTRUMENTS, INST_IDS, ROLES, ROLE_IDS, EXTRA_ROLES, VOICES, VOICE_ROLES, ACCOMP_ROLES, rolesFor, roleById, hiddenLanes, DRUMS, GUITAR_KINDS, GENRES, SONGS, SCALE, diatonicDown, triad, assignLanes, arrange, songById, readySongs, beatMs, songBeats, instById };
  if (isNode) module.exports = api;
  else root.GSONGS = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

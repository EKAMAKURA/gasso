/* 合奏しまshow: 音の合成（Web Audio。音源ファイルは使わない。仕様 docs/01_spec.md §7）
 * 楽器の作り方は ../この音ドーレだ/src/audio.js（同じ作者・2026-12-02）を写し、長さ（秒）を引数で受けるように直したもの。
 * note(ctx, dest, inst, n, when, len, vol) で楽譜の1音を予約。ブラウザでは window.GAU、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;

  const freq = (m) => 440 * Math.pow(2, (m - 69) / 12); // A4=440Hz の平均律
  const TINY = 0.0001;
  const VOL = { piano: 0.5, violin: 0.28, guitar: 0.22, trumpet: 0.26, bass: 0.6, kick: 0.9, snare: 0.45, hihat: 0.25, cymbal: 0.25 };

  // ---- 部品 ----
  function gainNode(ctx, dest, v) { const g = ctx.createGain(); g.gain.setValueAtTime(v == null ? 1 : v, 0); g.connect(dest); return g; }
  function osc(ctx, type, f, dest, t0, t1) { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); o.connect(dest); o.start(t0); o.stop(t1); return o; }
  function pluck(g, t0, a, p, d) { g.gain.setValueAtTime(TINY, t0); g.gain.linearRampToValueAtTime(p, t0 + a); g.gain.exponentialRampToValueAtTime(TINY, t0 + a + d); }
  function adsr(g, t0, a, s, r, p) { g.gain.setValueAtTime(TINY, t0); g.gain.linearRampToValueAtTime(p, t0 + a); g.gain.setValueAtTime(p, t0 + a + s); g.gain.exponentialRampToValueAtTime(TINY, t0 + a + s + r); }
  function filter(ctx, type, f, q, dest) { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.setValueAtTime(f, 0); if (q != null) b.Q.setValueAtTime(q, 0); b.connect(dest); return b; }
  let noiseBuf = null;
  function noise(ctx, dest, t0, t1) {
    if (!noiseBuf || noiseBuf.sampleRate !== ctx.sampleRate) {
      const n = Math.floor(ctx.sampleRate * 2);
      noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    const s = ctx.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.connect(dest); s.start(t0); s.stop(t1); return s;
  }
  function vibrato(ctx, o, t0, t1, rate, depth, delay) {
    const l = ctx.createOscillator(); l.frequency.setValueAtTime(rate, t0);
    const lg = ctx.createGain(); lg.gain.setValueAtTime(0, t0); lg.gain.linearRampToValueAtTime(depth, t0 + (delay || 0.2));
    l.connect(lg); lg.connect(o.frequency); l.start(t0); l.stop(t1);
  }

  // ---- 楽器（f: 周波数、t: 始まり、len: 長さ（秒）） ----
  const S = {};
  S.piano = (ctx, out, f, t, len) => {
    const d = Math.max(0.4, Math.min(1.6, len + 0.4));
    const g = gainNode(ctx, out, 0); pluck(g, t, 0.005, 1, d);
    const lp = filter(ctx, 'lowpass', Math.min(f * 6, 8000), 0.7, g);
    osc(ctx, 'triangle', f, lp, t, t + d + 0.05);
    const g2 = gainNode(ctx, lp, 0.35); osc(ctx, 'sine', f * 2, g2, t, t + d + 0.05);
    const g3 = gainNode(ctx, lp, 0.6); osc(ctx, 'sine', f, g3, t, t + d + 0.05);
    // 打鍵の明るさ（倍音）。スマホのスピーカーは低い基音が弱く、三角波だけだと伴奏に埋もれる（仕様 §14）
    const gb = gainNode(ctx, g, 0.45);
    const lb = filter(ctx, 'lowpass', Math.min(f * 8, 9000), 1, gb);
    lb.frequency.setValueAtTime(Math.min(f * 8, 9000), t); lb.frequency.exponentialRampToValueAtTime(Math.max(f * 2.5, 400), t + Math.min(0.5, d));
    osc(ctx, 'sawtooth', f, lb, t, t + d + 0.05);
  };
  S.violin = (ctx, out, f, t, len) => {
    const a = Math.min(0.12, len / 3), s = Math.max(0.02, len - a - 0.05);
    const g = gainNode(ctx, out, 0); adsr(g, t, a, s, 0.15, 1);
    const lp = filter(ctx, 'lowpass', Math.min(f * 8, 6000), 1, g);
    const o = osc(ctx, 'sawtooth', f, lp, t, t + a + s + 0.2); vibrato(ctx, o, t, t + a + s + 0.2, 5.5, f * 0.007, Math.min(0.3, len / 2));
  };
  S.trumpet = (ctx, out, f, t, len) => {
    const s = Math.max(0.03, len - 0.08);
    const g = gainNode(ctx, out, 0); adsr(g, t, 0.03, s, 0.1, 1);
    const lp = filter(ctx, 'lowpass', f * 2, 2, g);
    lp.frequency.setValueAtTime(f * 1.5, t); lp.frequency.linearRampToValueAtTime(Math.min(f * 7, 7000), t + 0.05); lp.frequency.linearRampToValueAtTime(Math.min(f * 4.5, 6000), t + 0.3);
    osc(ctx, 'sawtooth', f, lp, t, t + s + 0.15);
  };
  S.bass = (ctx, out, f, t, len) => {
    const d = Math.max(0.2, Math.min(1.2, len)); // 短めの減衰
    const g = gainNode(ctx, out, 0); pluck(g, t, 0.01, 1, d);
    const lp = filter(ctx, 'lowpass', Math.min(f * 5, 900), 1.5, g);
    osc(ctx, 'sawtooth', f, lp, t, t + d + 0.05);
    const g2 = gainNode(ctx, g, 0.5); osc(ctx, 'sine', f, g2, t, t + d + 0.05);
  };
  /** ギターの1音（ずらしたのこぎり波2つ） */
  function guitarString(ctx, out, f, t, d) {
    const g = gainNode(ctx, out, 0); pluck(g, t, 0.003, 1, d);
    const lp = filter(ctx, 'lowpass', Math.min(f * 10, 7000), 1, g);
    lp.frequency.setValueAtTime(Math.min(f * 10, 7000), t); lp.frequency.exponentialRampToValueAtTime(Math.max(f * 2, 300), t + Math.min(0.6, d));
    osc(ctx, 'sawtooth', f * Math.pow(2, 4 / 1200), lp, t, t + d + 0.05);
    osc(ctx, 'sawtooth', f * Math.pow(2, -4 / 1200), lp, t, t + d + 0.05);
  }
  /** ギター: n.kind が strumLo/strumHi（コードを20msずつずらす）、chuck（短く切る）、arp（1音） */
  function guitar(ctx, out, n, t, len) {
    if (n.kind === 'chuck') {
      (n.chord || []).forEach((m) => guitarString(ctx, out, freq(m), t, 0.06));
      const bp = filter(ctx, 'bandpass', 2500, 1, gainNode(ctx, out, 0.5));
      const g = gainNode(ctx, bp, 0); pluck(g, t, 0.001, 1, 0.05); noise(ctx, g, t, t + 0.08);
      return;
    }
    const d = Math.max(0.3, Math.min(1.8, len + 0.3));
    if (n.chord) n.chord.forEach((m, i) => guitarString(ctx, out, freq(m), t + i * 0.02, d));
    else guitarString(ctx, out, freq(n.midi), t, d);
  }
  // ---- ドラム ----
  const D = {};
  D.kick = (ctx, out, t) => {
    const g = gainNode(ctx, out, 0); pluck(g, t, 0.002, 1, 0.35);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + 0.3); o.connect(g); o.start(t); o.stop(t + 0.4);
  };
  D.snare = (ctx, out, t) => {
    const bp = filter(ctx, 'bandpass', 1800, 0.8, out);
    const g = gainNode(ctx, bp, 0); pluck(g, t, 0.001, 1, 0.18); noise(ctx, g, t, t + 0.22);
    const g2 = gainNode(ctx, out, 0); pluck(g2, t, 0.001, 0.5, 0.08); osc(ctx, 'triangle', 190, g2, t, t + 0.1);
  };
  D.hihat = (ctx, out, t) => {
    const hp = filter(ctx, 'highpass', 7000, 0.7, out);
    const g = gainNode(ctx, hp, 0); pluck(g, t, 0.001, 1, 0.05); noise(ctx, g, t, t + 0.07);
  };
  D.cymbal = (ctx, out, t) => {
    const hp = filter(ctx, 'highpass', 5000, 0.5, out);
    const g = gainNode(ctx, hp, 0); pluck(g, t, 0.002, 1, 1.4); noise(ctx, g, t, t + 1.5);
  };

  /** 楽譜の1音を予約する。inst: 楽器の id、n: 音符（midi/chord/kind/drum）、len: 長さ（秒）、vol: 倍率（OK は 0.6） */
  function note(ctx, dest, inst, n, when, len, vol) {
    const v = vol == null ? 1 : vol;
    if (inst === 'percussion') { const out = gainNode(ctx, dest, VOL[n.drum] * v); D[n.drum](ctx, out, when); return; }
    const out = gainNode(ctx, dest, VOL[inst] * v);
    if (inst === 'guitar') { guitar(ctx, out, n, when, len); return; }
    if (!S[inst]) throw new Error('知らない楽器: ' + inst);
    S[inst](ctx, out, freq(n.midi), when, len);
  }

  // ---- ほかの音 ----
  const SFX = {
    /** 音合わせの「ピッ」（hi なら高い。host なら親の端末の音色＝1オクターブ上の三角波。D12） */
    beep(ctx, dest, t, hi, host) { const g = gainNode(ctx, dest, 0); pluck(g, t, 0.002, 0.35, 0.08); osc(ctx, host ? 'triangle' : 'sine', (hi ? 1760 : 880) * (host ? 2 : 1), g, t, t + 0.1); },
    /** ミス・空打ちの「ポコッ」 */
    poko(ctx, dest, t) {
      const g = gainNode(ctx, dest, 0); pluck(g, t, 0.002, 0.4, 0.1);
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.1); o.connect(g); o.start(t); o.stop(t + 0.12);
    },
    /** スティックのカウント */
    stick(ctx, dest, t) {
      const bp = filter(ctx, 'bandpass', 3200, 4, dest);
      const g = gainNode(ctx, bp, 0); pluck(g, t, 0.001, 1.2, 0.04); noise(ctx, g, t, t + 0.06);
      const g2 = gainNode(ctx, dest, 0); pluck(g2, t, 0.001, 0.25, 0.05); osc(ctx, 'square', 1200, g2, t, t + 0.06);
    },
    /** 拍手（合格） */
    applause(ctx, dest, t) {
      const bp = filter(ctx, 'bandpass', 1500, 0.6, dest);
      for (let i = 0; i < 40; i++) { const t0 = t + i * 0.06 + ((i * 37) % 11) * 0.004; const g = gainNode(ctx, bp, 0); pluck(g, t0, 0.001, 0.25 * (1 - i / 50), 0.04); noise(ctx, g, t0, t0 + 0.06); }
    },
    /** ズコー（不合格） */
    zukoo(ctx, dest, t) {
      const g = gainNode(ctx, dest, 0); adsr(g, t, 0.02, 0.6, 0.3, 0.3);
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(330, t); o.frequency.exponentialRampToValueAtTime(70, t + 0.9);
      const lp = filter(ctx, 'lowpass', 1200, 1, g); o.connect(lp); o.start(t); o.stop(t + 0.95);
    },
  };

  /** サーバー時刻 serverT を AudioContext の時刻に直す（この音ドーレだ？ と同じ）。lateOk ms より遅れたら null */
  function toCtxTime(serverT, serverNow, ctxNow, lateOk) {
    const d = (serverT - serverNow) / 1000;
    if (d >= 0) return ctxNow + d;
    return -d * 1000 <= (lateOk == null ? 300 : lateOk) ? ctxNow : null;
  }

  const api = { freq, VOL, note, SFX, toCtxTime, DRUM_KINDS: Object.keys(D), INST_KINDS: Object.keys(S).concat(['guitar', 'percussion']) };
  if (isNode) module.exports = api;
  else root.GAU = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* 合奏しまshow: 進行の再生（純粋な計算。仕様 docs/01_spec.md §4）
 * 全端末が同じ meta と記録から同じ状態を出す。端末の時刻・presence は見ない。形は ../この音ドーレだ/src/engine.js にならう。
 * ブラウザでは window.GEN、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const G = isNode ? require('./songs.js') : root.GSONGS;
  const J = isNode ? require('./judge.js') : root.GJUDGE;

  const ENGINE_VER = 6; // 2: 役割（meta.roles）を入れた（仕様 §14）。3: かえるの合唱・メリーさんの羊（§15。古い画面に読み直しを出す） 4: よろこびの歌・ジングルベル・カノン（§16） 5: きよしこの夜（3拍子。§17） 6: 4曲を足し2曲を外す（§18）
  const MIN_PLAYERS = 1, MAX_PLAYERS = 8;
  // TUNE: 音合わせ、DRAW: 抽選、TRIAL: 試し弾き（画面の残り10秒は TRIAL_SHOW から）、LEAD: play の始まり→演奏の始まり S、
  // TAIL: 曲の終わり→play の締め切り、WAIT: 結果を待つ、BEEP0: 音合わせの最初のピッ
  const T = { TUNE: 60000, DRAW: 7000, TRIAL: 12000, TRIAL_SHOW: 2000, LEAD: 5000, TAIL: 1500, WAIT: 10000, BEEP0: 2000 };
  const PHASES = ['tune', 'draw', 'trial', 'play', 'wait', 'result'];
  const CNT_MAX = 999;

  /**
   * 役割と楽器のくじ（§2）。rnd: 0〜1 の乱数関数。戻り値 { roles: [人ごとの役割], inst: [人ごとの楽器] }
   * 役割は配る順の最初の n 個（7〜8人は重ねる）を人に無作為に。旋律・ハモリ・合いの手の楽器はピアノ・バイオリン・トランペットの並べ替え
   */
  function drawRoles(n, rnd) {
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const roles = shuffle(G.rolesFor(n));
    const v = shuffle(G.VOICES.slice()), voice = {};
    G.VOICE_ROLES.forEach((r, i) => { voice[r] = v[i]; });
    return { roles, inst: roles.map((r) => voice[r] || r) };
  }

  /** meta が正しくなければ理由の文字列 */
  function badMeta(meta) {
    if (!meta) return 'meta';
    const ps = Array.from(meta.players || []), n = ps.length;
    if (n < MIN_PLAYERS || n > MAX_PLAYERS || new Set(ps).size !== n || !ps.every((p) => typeof p === 'string' && p)) return '参加者';
    if (!ps.includes(meta.host)) return '親';
    const song = G.songById(meta.song);
    if (!song || !song.ready) return '曲';
    const roles = Array.from(meta.roles || []), inst = Array.from(meta.inst || []);
    if (roles.length !== n || roles.slice().sort().join() !== G.rolesFor(n).sort().join()) return '役割';
    if (inst.length !== n) return '楽器';
    const voice = {};
    for (let i = 0; i < n; i++) {
      const r = roles[i], x = inst[i];
      if (!G.VOICE_ROLES.includes(r)) { if (x !== r) return '楽器'; continue; } // ベース・パーカッション・ギターは同じ名前の楽器
      if (!G.VOICES.includes(x) || (voice[r] && voice[r] !== x)) return '楽器'; // 同じ役割は同じ楽器
      voice[r] = x;
    }
    const used = Object.values(voice);
    if (new Set(used).size !== used.length) return '楽器'; // 役割どうしは違う楽器
    if (typeof meta.tune !== 'boolean' || typeof meta.createdAt !== 'number') return '時刻';
    return null;
  }

  /** 本番の時刻（サーバー時刻）。t0: play の始まり */
  function playTimes(song, t0) {
    const beat = G.beatMs(song), S = t0 + T.LEAD, S0 = S + song.countIn * beat;
    return { beat, S, S0, end: S0 + G.songBeats(song) * beat };
  }

  const isCnt = (v) => Number.isInteger(v) && v >= 0 && v <= CNT_MAX;
  /** 結果の記録 → 正しければ {p,o,m,x,n,t}、だめなら null。n: その人の役割（パート）の音符の数、S: 演奏の始まり */
  function cleanRes(raw, n, S) {
    if (!raw || typeof raw.t !== 'number' || raw.t < S) return null;
    if (!['p', 'o', 'm', 'x', 'n'].every((k) => isCnt(raw[k]))) return null;
    if (raw.n !== n || raw.p + raw.o + raw.m !== n) return null;
    return { p: raw.p, o: raw.o, m: raw.m, x: raw.x, n: raw.n, t: raw.t };
  }

  /**
   * 記録から状態を出す。rec = { log[], ok{pid:{t}}, res{pid:raw} }
   * st: phase、start、deadline、mark、stopped、P、names、role{pid}（楽譜）、inst{pid}（音色）、song、times（play 以後）、okd{pid}（tune）、done{pid}（play・wait）、result（result）
   */
  function replay(meta, rec) {
    rec = rec || {};
    const st = { phase: 'tune', start: meta && meta.createdAt, stopped: null, P: [], names: {}, role: {}, inst: {}, song: null, times: null, okd: {}, done: {}, result: null };
    const bad = badMeta(meta);
    if (bad) { st.stopped = bad; return finish(st); }
    const P = meta.players.slice(), song = G.songById(meta.song);
    st.P = P; st.names = Object.assign({}, meta.names || {}); st.song = song;
    P.forEach((p, i) => { st.role[p] = meta.roles[i]; st.inst[p] = meta.inst[i]; });
    if (!meta.tune) st.phase = 'draw';
    const log = rec.log || [], okRec = rec.ok || {}, resRec = rec.res || {};
    const begin = (phase, t) => {
      st.phase = phase; st.start = t;
      if (phase === 'play') st.times = playTimes(song, t);
    };
    const validOk = () => { const out = {}; for (const p of P) { const x = okRec[p]; if (x && typeof x.t === 'number' && x.t >= st.start) out[p] = x.t; } return out; };
    const validRes = (until) => {
      const out = {};
      for (const p of P) { const x = cleanRes(resRec[p], song.parts[st.role[p]].length, st.times.S); if (x && x.t <= until) out[p] = x; }
      return out;
    };
    const next = (t) => {
      if (st.phase === 'wait') { st.result = resultOf(st, validRes(t)); begin('result', t); return; }
      begin(PHASES[PHASES.indexOf(st.phase) + 1], t);
    };
    /** 全員がそろった時刻（そろっていなければ null）。場面の始まりより前なら始まり */
    const earlyClose = () => {
      let v;
      if (st.phase === 'tune') v = validOk();
      else if (st.phase === 'wait') v = validRes(Infinity);
      else return null;
      let mx = -Infinity;
      for (const p of P) { if (v[p] == null) return null; mx = Math.max(mx, typeof v[p] === 'number' ? v[p] : v[p].t); }
      return Math.max(mx, st.start);
    };
    const settle = (t) => { const c = earlyClose(); if (c != null && c <= t) next(c); };

    for (const a of log) {
      if (!a || typeof a.t !== 'number' || a.k !== 'to') continue;
      settle(a.t);
      if (st.phase === 'result') break;
      if (a.f !== st.phase || a.t < deadlineOf(st)) continue;
      next(a.t);
    }
    settle(Infinity);
    if (st.phase === 'tune') { const v = validOk(); for (const p of P) st.okd[p] = v[p] != null; }
    if (st.phase === 'play' || st.phase === 'wait') { const v = validRes(Infinity); for (const p of P) st.done[p] = !!v[p]; }
    return finish(st);
  }
  /** to が効く時刻 */
  function deadlineOf(st) {
    if (st.phase === 'tune') return st.start + T.TUNE;
    if (st.phase === 'draw') return st.start + T.DRAW;
    if (st.phase === 'trial') return st.start + T.TRIAL;
    if (st.phase === 'play') return st.times.end + T.TAIL;
    if (st.phase === 'wait') return st.start + T.WAIT;
    return null;
  }
  function finish(st) {
    st.mark = st.stopped || st.phase === 'result' ? null : st.phase;
    st.deadline = st.stopped ? null : deadlineOf(st);
    return st;
  }

  /** 結果発表の中身。res: {pid: counts}（記録のある人だけ） */
  function resultOf(st, res) {
    const counts = st.P.filter((p) => res[p]).map((p) => res[p]);
    const rate = J.groupRate(counts);
    return {
      rate, pass: rate >= J.PASS, title: J.titleOf(rate), next: J.nextTitle(rate),
      per: st.P.map((p) => ({ pid: p, role: st.role[p], inst: st.inst[p], c: res[p] || null, rate: res[p] ? J.rateOf(res[p]) : null })),
      awards: J.awards(res),
    };
  }
  /** 伴奏になる役割（誰も持っていないベース・パーカッション・ギター。楽器も同じ名前。§2） */
  const accompOf = (st) => G.ACCOMP_ROLES.filter((x) => !Object.values(st.role).includes(x));

  const api = { ENGINE_VER, MIN_PLAYERS, MAX_PLAYERS, T, PHASES, CNT_MAX, drawRoles, badMeta, playTimes, cleanRes, replay, deadlineOf, resultOf, accompOf };
  if (isNode) module.exports = api;
  else root.GEN = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

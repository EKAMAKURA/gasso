/* 合奏しまshow: 判定・一致率・称号・表彰（純粋な計算。仕様 docs/01_spec.md §2・§5、D5・D6）
 * 判定は端末の中だけで行う。時刻はすべて「楽譜の t=0 からの ms」。ブラウザでは window.GJUDGE、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;

  const PERFECT = 70, OK = 150; // 判定の幅（ms。原本 §3 の提案）
  const PASS = 80;
  const TITLES = [[100, '奇跡のオーケストラ'], [95, '世界ツアー決定'], [90, 'プロの楽団'], [80, '町の人気バンド'], [70, '学芸会の前日'], [50, 'まだチューニング中'], [30, 'ご近所から苦情'], [0, '楽器がかわいそう']];

  /**
   * 1人ぶんの判定。notes: [{ms, lane, …}]（時刻順）
   * tap(ms, lane) → {kind:'p'|'o'|'m'|'x', i?}（i は当てた音符の番号）、expire(ms) で過ぎた音符をミスに、counts() で集計
   */
  class Judge {
    constructor(notes) { this.notes = notes; this.res = new Array(notes.length).fill(null); this.extra = 0; }
    /** たたいた（D5: ±150ms 以内で、まず同じレーンの一番近いまだの音符。無ければほかのレーンの一番近い音符をミスに。同じ近さなら早い方） */
    tap(ms, lane) {
      let same = -1, sd = Infinity, other = -1, od = Infinity;
      for (let i = 0; i < this.notes.length; i++) {
        if (this.notes[i].ms > ms + OK) break;
        if (this.res[i]) continue;
        const d = Math.abs(ms - this.notes[i].ms);
        if (d > OK) continue;
        if (this.notes[i].lane === lane) { if (d < sd) { same = i; sd = d; } }
        else if (d < od) { other = i; od = d; }
      }
      const best = same >= 0 ? same : other, bd = same >= 0 ? sd : od;
      if (best < 0) { this.extra += 1; return { kind: 'x' }; }
      const kind = same < 0 ? 'm' : bd <= PERFECT ? 'p' : 'o';
      this.res[best] = kind;
      return { kind, i: best };
    }
    /** ms の時点で、もうたたけない音符（ms − 150 より前）をミスにする。戻り値: 新しくミスになった番号 */
    expire(ms) {
      const out = [];
      for (let i = 0; i < this.notes.length; i++) {
        if (this.notes[i].ms >= ms - OK) break;
        if (!this.res[i]) { this.res[i] = 'm'; out.push(i); }
      }
      return out;
    }
    counts() {
      const c = { p: 0, o: 0, m: 0, x: this.extra, n: this.notes.length };
      for (const r of this.res) if (r === 'p') c.p++; else if (r === 'o') c.o++; else c.m++; // まだの音符（たたき忘れ）もミス
      return c;
    }
  }
  /** まとめて判定（試験・確認用）。taps: [{ms, lane}] */
  function judgeAll(notes, taps) {
    const j = new Judge(notes);
    for (const t of taps.slice().sort((a, b) => a.ms - b.ms)) { j.expire(t.ms); j.tap(t.ms, t.lane); }
    return j.counts();
  }

  /** 個人の一致率（0〜1）。D9: 音符も空打ちも0なら0 */
  const rateOf = (c) => (c && c.n + c.x > 0 ? (c.p + c.o) / (c.n + c.x) : 0);
  /** 全員の一致率（％、切り捨て）。counts: 記録のある人だけ */
  function groupRate(counts) {
    if (!counts.length) return 0;
    const avg = counts.reduce((s, c) => s + rateOf(c), 0) / counts.length;
    return Math.floor(avg * 100 + 1e-9); // 1/3×3 などの丸めの誤差で 99 にならないように
  }
  const titleOf = (pct) => { for (const [min, name] of TITLES) if (pct >= min) return name; return TITLES[TITLES.length - 1][1]; };
  /** 次の称号まで。{need, title} か null（最高） */
  function nextTitle(pct) {
    for (let k = TITLES.length - 1; k >= 0; k--) if (TITLES[k][0] > pct) return { need: TITLES[k][0] - pct, title: TITLES[k][1] };
    return null;
  }
  /** 表彰（D6）。byPid: {pid: counts}（記録のある人だけ） */
  function awards(byPid) {
    const ps = Object.keys(byPid);
    const best = (val, better) => {
      let top = null, who = [];
      for (const p of ps) { const v = val(p); if (top == null || better(v, top)) { top = v; who = [p]; } else if (v === top) who.push(p); }
      return { top, who };
    };
    const cm = best((p) => rateOf(byPid[p]), (a, b) => a > b);
    const ad = best((p) => byPid[p].x, (a, b) => a > b);
    return {
      master: ps.length ? cm.who : [],
      nomiss: ps.filter((p) => byPid[p].n > 0 && byPid[p].p + byPid[p].o === byPid[p].n),
      adlib: ad.top > 0 ? ad.who : [],
    };
  }

  const api = { PERFECT, OK, PASS, TITLES, Judge, judgeAll, rateOf, groupRate, titleOf, nextTitle, awards };
  if (isNode) module.exports = api;
  else root.GJUDGE = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

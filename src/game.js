/* 合奏しまshow: Firebase ルール・記録の読み書き・進行の当番（仕様 docs/01_spec.md §4・§6）
 * 進行の計算は engine.js、曲は songs.js、通信の部品は famnet.js。形は ../この音ドーレだ/src/game.js にならう。
 * ブラウザでは window.GAME、Node では module.exports。 */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const F = isNode ? require('./famnet.js') : root.FAMNET;
  const E = isNode ? require('./engine.js') : root.GEN;
  const G = isNode ? require('./songs.js') : root.GSONGS;
  const J = isNode ? require('./judge.js') : root.GJUDGE;
  const ID = 'gasso'; // Firebase 上の置き場所 {家族キー}/gasso （台帳 games.json の id と同じ）

  /** Firebase ルール（{家族キー}/gasso の部分）。共通の道具（ゲーム仕様書/tools/make_rules.cjs）が全ゲーム分にまとめる */
  function rules(fk) {
    const base = fk + '/' + ID;
    const cur = "root.child('" + base + "/current').val() === $tid";
    const open = "!root.child('" + base + "/tables/' + $tid + '/after').exists()";
    const member = "root.child('" + base + "/tables/' + $tid + '/meta/names/' + $pid).exists()";
    const once = (extra) => '!data.exists() && ' + cur + ' && ' + open + (extra ? ' && ' + extra : '');
    const tNow = "newData.child('t').val() === now";
    const str = (p, max) => "newData.child('" + p + "').isString() && newData.child('" + p + "').val().length <= " + max;
    const optStr = (p, max) => "(!newData.child('" + p + "').exists() || (" + str(p, max) + '))';
    const enumOf = (p, vals) => '(' + vals.map((v) => "newData.child('" + p + "').val() === " + JSON.stringify(v)).join(' || ') + ')';
    const num = (p, lo, hi) => "newData.child('" + p + "').isNumber() && newData.child('" + p + "').val() >= " + lo + " && newData.child('" + p + "').val() <= " + hi;
    const only = (names, extra) => { const o = {}; for (const n of names) o[n] = { '.validate': true }; o.$other = { '.validate': false }; return Object.assign(o, extra || {}); };
    // 参加者の数と役割・楽器の数が同じ（n=1〜8 のどれか）
    const sameN = '(' + Array.from({ length: E.MAX_PLAYERS }, (_, i) => "(newData.child('players/" + i + "').exists() && !newData.child('players/" + (i + 1) + "').exists() && newData.child('roles/" + i + "').exists() && !newData.child('roles/" + (i + 1) + "').exists() && newData.child('inst/" + i + "').exists() && !newData.child('inst/" + (i + 1) + "').exists())").join(' || ') + ')';
    const hallTid = "newData.child('tid').val()";
    const cnt = ['p', 'o', 'm', 'x', 'n'];
    return {
      presence: { $pid: Object.assign({ '.write': true, '.validate': "newData.hasChildren(['name','lastSeen']) && " + str('name', 12) + " && newData.child('lastSeen').isNumber() && " + optStr('icon', 20) }, only(['name', 'lastSeen', 'icon'])) },
      settings: Object.assign({ '.write': true, '.validate': "newData.hasChildren(['song']) && " + str('song', 20) }, only(['song'])),
      current: {
        '.write': '!data.exists() || !newData.exists()',
        '.validate': "newData.isString() && root.child('" + base + "/tables/' + newData.val() + '/meta').exists()",
      },
      // 殿堂: 作るだけ（消さない・上書きしない）。current のゲームの分を1件
      hall: {
        $key: Object.assign({
          '.write': '!data.exists()',
          '.validate': "newData.hasChildren(['tid','song','rate','pass','names','t']) && " + str('tid', 40) + ' && $key === ' + hallTid +
            " && root.child('" + base + "/current').val() === " + hallTid +
            " && root.child('" + base + "/tables/' + " + hallTid + " + '/meta/song').val() === newData.child('song').val()" +
            ' && ' + str('song', 20) + ' && ' + num('rate', 0, 100) + " && newData.child('pass').isBoolean() && newData.child('pass').val() === (newData.child('rate').val() >= " + J.PASS + ')' +
            " && newData.child('names/0').exists() && " + tNow,
        }, only(['tid', 'song', 'rate', 'pass', 't'], { names: { $k: { '.validate': '$k.matches(/^[0-7]$/) && newData.isString() && newData.val().length <= 12' } } })),
      },
      tables: {
        $tid: {
          '.write': '!newData.exists()', // テーブルごと消す（中止・片付け）だけ
          meta: Object.assign({
            '.write': '!data.exists()',
            '.validate': "newData.hasChildren(['players','names','host','song','roles','inst','tune','ver','createdAt']) && " + sameN +
              " && newData.child('host').isString() && " + str('song', 20) + " && newData.child('tune').isBoolean() && newData.child('ver').isNumber() && newData.child('createdAt').val() === now",
          }, only(['players', 'names', 'icons', 'host', 'song', 'roles', 'inst', 'tune', 'ver', 'createdAt'])),
          ok: { $pid: Object.assign({ '.write': once(member), '.validate': "newData.hasChildren(['t']) && " + tNow }, only(['t'])) },
          res: {
            $pid: Object.assign({
              '.write': once(member),
              '.validate': "newData.hasChildren(['p','o','m','x','n','t']) && " + cnt.map((k) => num(k, 0, E.CNT_MAX)).join(' && ') + ' && ' + tNow,
            }, only(cnt.concat(['t']))),
          },
          log: {
            $n: Object.assign({
              '.write': once('$n.matches(/^a[0-9]+$/)'),
              '.validate': "newData.hasChildren(['p','k','f','t']) && " + tNow + ' && ' + str('p', 40) + " && newData.child('k').val() === 'to' && " + str('f', 20),
            }, only(['p', 'k', 'f', 't'])),
          },
          after: Object.assign({
            '.write': '!data.exists() && ' + cur,
            '.validate': "newData.hasChildren(['k','by','t']) && " + tNow + ' && ' + enumOf('k', ['lobby', 'again']) + " && newData.child('by').isString()",
          }, only(['k', 'by', 't'])),
          $other: { '.validate': false },
        },
      },
      $other: { '.validate': false },
    };
  }

  // ---- 木を読む ----
  const arr = (v) => F.asArray(v);
  /** DB の tables/{tid} を整える（RTDB は配列を {0:…} で返すことがある）。meta が無ければ null */
  function parseTable(tid, raw) {
    if (!raw || !raw.meta) return null;
    const m = raw.meta;
    const meta = { players: arr(m.players), names: m.names || {}, icons: m.icons || {}, host: m.host, song: m.song, roles: arr(m.roles), inst: arr(m.inst), tune: m.tune, ver: m.ver, createdAt: m.createdAt };
    return { id: tid, meta, log: F.seq(raw.log, 'a'), ok: raw.ok || {}, res: raw.res || {}, after: raw.after || null };
  }
  /** 木から今のテーブルと状態。table が null なら待合室 */
  function derive(tree) {
    const tid = tree && tree.current;
    const table = tid && tree.tables ? parseTable(tid, tree.tables[tid]) : null;
    if (!table) return { table: null, st: null, verMismatch: false };
    if (table.meta.ver !== E.ENGINE_VER) return { table, st: null, verMismatch: true };
    return { table, st: E.replay(table.meta, table), verMismatch: false };
  }
  /** 設定（無い・使えない曲はきらきら星） */
  function cleanSettings(s) {
    const song = s && s.song, x = G.songById(song);
    return { song: song === 'random' || (x && x.ready) ? song : G.readySongs()[0].id };
  }
  /** 設定の曲から、はじめる曲（おまかせは使える曲からくじ） */
  function pickSong(s, rnd) {
    const c = cleanSettings(s).song;
    if (c !== 'random') return c;
    const rs = G.readySongs();
    return rs[Math.floor(rnd() * rs.length)].id;
  }
  const cut = (s, n) => Array.from(String(s)).slice(0, n).join('');
  /** 殿堂に残す1件（result の状態から）。記録のある人がいなければ null（D16） */
  function hallEntry(table, st) {
    if (!st.result || !st.result.per.some((x) => x.c)) return null;
    const names = {};
    st.P.forEach((p, i) => { names[i] = cut(st.names[p] || '？', 12); });
    return { tid: table.id, song: table.meta.song, rate: st.result.rate, pass: st.result.pass, names, t: F.SERVER_TIME };
  }
  /** 音合わせをするか（D11）。prevPlayers: もう1回の前のゲームの参加者（待合室からなら null） */
  function needTune(players, prevPlayers) {
    if (players.length < 2) return false;
    if (!prevPlayers) return true;
    return players.some((p) => !prevPlayers.includes(p));
  }

  // ---- 書く（拒否＝他の人が先に書いた → false） ----
  const tryPut = async (db, path, v) => { try { await db.put(path, v); return true; } catch (e) { return F.ignoreDenied(e); } };
  const Actions = {
    presence(db, pid, name, icon) {
      const v = { name: String(name).slice(0, 12), lastSeen: F.SERVER_TIME };
      if (icon) v.icon = String(icon).slice(0, 20);
      return db.put('presence/' + pid, v);
    },
    setSong: (db, song) => db.put('settings', cleanSettings({ song })),
    /**
     * はじめる。online: 参加者 [{pid,name,icon}]（並びのまま）。host: 親。rnd: 乱数。now: サーバー時刻。
     * prevPlayers: もう1回なら前の参加者（D11）、songId: もう1回なら同じ曲
     * 戻り値: tid（自分が始めた）/ false（先に始められた）
     */
    async start(db, tree, online, host, rnd, now, prevPlayers, songId) {
      const n = online.length;
      if (n < E.MIN_PLAYERS || n > E.MAX_PLAYERS) throw new Error(E.MAX_PLAYERS + '人まで遊べます（いま' + n + '人）');
      const cur = tree && tree.current;
      for (const [old, tv] of Object.entries((tree && tree.tables) || {})) {
        const made = tv && tv.meta && typeof tv.meta.createdAt === 'number' ? tv.meta.createdAt : 0;
        if (old !== cur && (now == null || made < now - 60000)) await db.remove('tables/' + old).catch(F.ignoreDenied);
      }
      const names = {}, icons = {};
      for (const p of online) { names[p.pid] = String(p.name).slice(0, 12); if (p.icon) icons[p.pid] = p.icon; }
      const players = online.map((p) => p.pid);
      const sx = songId && G.songById(songId);
      const song = sx && sx.ready ? songId : pickSong(tree && tree.settings, rnd);
      const lot = E.drawRoles(n, rnd);
      const meta = { players, names, icons, host: players.includes(host) ? host : players[0], song, roles: lot.roles, inst: lot.inst, tune: needTune(players, prevPlayers || null), ver: E.ENGINE_VER, createdAt: F.SERVER_TIME };
      const tid = F.newId();
      await db.put('tables/' + tid + '/meta', meta);
      let ok = false;
      try { await db.put('current', tid); ok = true; } catch (e) { F.ignoreDenied(e); }
      if (!ok) {
        try {
          const c2 = await db.get('current');
          if (c2 && c2 !== tid && !(await db.get('tables/' + c2 + '/meta'))) { await db.remove('current'); await db.put('current', tid); ok = true; }
        } catch (e) { F.ignoreDenied(e); }
      }
      if (!ok) { await db.remove('tables/' + tid).catch(F.ignoreDenied); return false; }
      return tid;
    },
    /** 音合わせの OK（一度だけ） */
    ok: (db, tid, pid) => tryPut(db, 'tables/' + tid + '/ok/' + pid, { t: F.SERVER_TIME }),
    /** 結果（一度だけ）。c: {p,o,m,x,n}。拒否は false、通信の失敗は例外のまま（呼ぶ側が送り直す。D17） */
    res: (db, tid, pid, c) => tryPut(db, 'tables/' + tid + '/res/' + pid, { p: c.p, o: c.o, m: c.m, x: c.x, n: c.n, t: F.SERVER_TIME }),
    /** 記録（to）を n 番に書く */
    act: (db, tid, n, a) => tryPut(db, 'tables/' + tid + '/log/a' + n, { p: a.p, k: 'to', f: a.f, t: F.SERVER_TIME }),
    writeHall(db, table, st) { const h = hallEntry(table, st); return h ? tryPut(db, 'hall/' + table.id, h) : Promise.resolve(false); },
    /**
     * 結果発表のあと: k='lobby'／'again'。殿堂の書き残しを先に書いてから、after を先に書けた1人だけが実行。
     * もう1回は同じ曲・前の親を引き継ぐ（待合室にいれば）。音合わせは D11
     */
    async after(db, tree, table, st, k, pid, online, rnd, now) {
      const hall = (tree && tree.hall) || {};
      if (!hall[table.id]) await Actions.writeHall(db, table, st);
      if (!(await tryPut(db, 'tables/' + table.id + '/after', { k, by: pid, t: F.SERVER_TIME }))) return false;
      if ((await db.get('current')) === table.id) await db.remove('current');
      if (k === 'lobby') return 'lobby';
      const host = online.some((p) => p.pid === table.meta.host) ? table.meta.host : pid;
      return Actions.start(db, Object.assign({}, tree, { current: null }), online, host, rnd, now, table.meta.players, table.meta.song);
    },
    async cleanup(db, tid) {
      if ((await db.get('current')) !== tid) return false;
      await db.remove('current').catch(F.ignoreDenied);
      return true;
    },
    async abort(db, tid) {
      if ((await db.get('current')) !== tid) return false;
      await db.remove('current').catch(F.ignoreDenied);
      await db.remove('tables/' + tid).catch(F.ignoreDenied);
      return true;
    },
  };

  /**
   * この端末が今書くべき進行の記録（誰が書いてもよい）。now はサーバー時刻
   * { kind:'to', n, f } / { kind:'hall' } / { kind:'cleanup' } / null
   */
  const TO_GRACE = 1500, AFTER_STALL = 8000;
  function duty(tree, table, st, now) {
    if (!table || !st || st.stopped) return null;
    if (table.after) return typeof table.after.t === 'number' && now >= table.after.t + AFTER_STALL ? { kind: 'cleanup' } : null;
    if (st.deadline != null && now >= st.deadline + TO_GRACE) return { kind: 'to', n: table.log.length, f: st.mark };
    if (st.phase === 'result' && !((tree && tree.hall) || {})[table.id] && hallEntry(table, st)) return { kind: 'hall' };
    return null;
  }

  const api = { ID, TO_GRACE, AFTER_STALL, rules, parseTable, derive, cleanSettings, pickSong, hallEntry, needTune, Actions, duty };
  if (isNode) module.exports = api;
  else root.GAME = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

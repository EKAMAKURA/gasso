# 合奏しまshow 公開と設定

## A. GitHub に置く（初回だけ）
1. ★ GitHub で新しいリポジトリ **`gasso`**（Public、README なし）を作る。
2. 手元で公開用の枝を作る（Claude が実行）:
   ```
   git remote add origin https://github.com/EKAMAKURA/gasso.git
   git worktree add --orphan -b site .site
   copy public\index.html .site\index.html → .site でコミット → git -C .site push origin site:main
   git push -u origin HEAD:source        # ソースの控え（手元の枝の名前によらない）
   ```
3. ★ GitHub の Settings → Pages → Branch を `main` / `(root)` にして Save。`https://ekamakura.github.io/gasso/` で開ける。
4. 以後の更新は `.\deploy.ps1 "変更の説明"`（verify が通ったときだけ送る）。

## B. Firebase のルール
- ルールは DB 全体で1枚。台帳の全ゲーム分をまとめて作る: `node ../ゲーム仕様書/tools/make_rules.cjs <家族キー>` → `../ゲーム仕様書/firebase.rules.json`
- ★ Firebase コンソール → Realtime Database → ルール に中身を全部貼って「公開」。
- Claude が本物の Firebase で書き込み・拒否を確かめる（確認用データは消す）。

## C. ホーム
- 台帳 `../ゲーム仕様書/games.json` の status を「公開済み」にして、`../ゲームhome` で `.\deploy.ps1`。

## D. 実機で確かめること
| # | 項目 |
|---|---|
| D1 | 2〜5台で同じ画面・同じ進み方になる |
| D2 | iPhone をスリープ→復帰しても続きから遊べる |
| D3 | 🏠 でホームへ、ホームから入れる |
| D4 | 音: 6楽器・ドラム・ピッ・ポコッ・カウント・拍手・ズコーがそれらしく聞こえる。きらきら星の伴奏が曲として聞こえる（バイオリンのハモリ・トランペット・ギター） |
| D5 | iPhone: 最初のタップで音が出る。消音スイッチを入れたままでも鳴るか（無音 WAV・audioSession の効き目）。着信・スリープのあと「タップして音を出す」で戻る |
| D6 | 音合わせ: 親のピッ（高い三角波）と自分のピッを聞き分けられる。「おそくする／はやくする」で2〜5台のずれが気にならない程度まで直るか |
| D7 | 本番: 伴奏とたたいた音のずれ、判定（±70／±150ms）の体感、音符の落ちる速さ（2拍）。合格80%の出やすさ |
| D8 | 「この端末で伴奏する」（親が抜けたとき）で鳴る・やめると止まる。中止で音がすぐ止まる |
| D9 | 本番中に画面が消えない（wakeLock）。同時押し（2本指）が効く |
| D10 | 途中から来た人が観戦になり、次のもう1回で音合わせが入る |

# progress（再開したら最初に読む）

## 完了（2026-12-02）
- 雛形（`../ゲーム仕様書/tools/new_game.cjs`）。
- 仕様 v2（`docs/01_spec.md`）: 仕様レビュー（REVISE・高3件）を反映（§11）。
- 実装: songs（きらきら星の楽譜）・judge（判定）・engine（記録の再生）・audio（合成）・game（ルール・当番）・app.html（画面）。
- `.\verify.ps1` PASS（9段）。実装レビュー（REVISE・高1件）を反映（§12）し、再び PASS。画面の通し試験は3回続けて pass。
- 2026-12-03 GitHub `gasso` に main（公開用 2abca51）と source（6a81e94）を送った。`.site` は worktree。
- 2026-12-03 Firebase ルール貼り直し済み（ユーザー）。本物の Firebase で受付・拒否を22項目確認し全部 pass（presence・settings・meta の人数と楽器数・current・ok・res・log・hall の拒否・after）。settings は元に戻し、試験卓は削除。

## 実行中
- なし。

## ブロック中（ユーザー待ち）
- ★ Pages の設定（Settings → Pages → `main` / `(root)`）。

## 未確認（実機・本物の Firebase）
- hall の受付（一度書くと消せないので本物では試していない。拒否側は確認済み）。
- `docs/02_setup.md` D4〜D10（音の聞こえ方、iPhone の消音スイッチ、音合わせで端末のずれが直るか、判定の体感）。
- 途中で読み直したときの時刻補正（中3）は試験なし。

## 次にやること
1. Pages 設定後に開けることを確認 → 台帳を「公開済み」にしてホームを deploy → 実機確認。
2. 遊んだあと: 判定の幅・落ちる速さ・合格ラインの調整、ほかの8曲（聞いて確かめてもらってから。D4）。

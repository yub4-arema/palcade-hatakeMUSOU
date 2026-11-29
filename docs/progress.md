# 進捗

## 2026-11-28
- 会話で仕様を決めた（docs/design.md の A）。計画レビューで出た論点もユーザーに確認して A に反映した
- README.md をリポジトリの一番上に移した
- 仕様・実装計画・画像依頼を docs にまとめた（design.md / plan.md / image-requests.md）
- Palcade 側の題名・説明（日英）・ジャンル・ひとり用・GitHub 連携（main へ自動 push）を保存した
- ユーザーの指示で、計画づくりまでで一旦停止。実装はまだ始めていない

## 次にやること
- ユーザーが計画（特に design.md の B）を確認 → docs/plan.md の「作業の順番」2 から実装

## 2026-11-28（追記）
- 壁の仕様を決めた：敵は壊さずに通れる最短ルートを通る（壁で誘導できる）。壁を壊すのは新しい敵ビーバーだけ。完全に囲ったときはどの敵も壊して入る。木の柵はまあまあ脆く数の上限なし。上を通れる設置物・撤去で半分戻るも確定

## 2026-11-28（実装開始）
- ユーザーの指示「プランを実行」で実装を始めた（docs/plan.md の作業順）
- 土台：assets/fonts に DotGothic16（OFL）、types/palcade.d.ts、assets/sprites/manifest.json（空）
- 数値は src/config.js に集約。ゲーム本体（game.js・enemies.js・input.js・main.js）を書いた
- grid / sprites / audio / render / ui / arsenal は別々に並行して作成中

## 2026-11-29（実装の第一版）
- 作ったもの：config / grid / spatial / enemies / game / arsenal / sprites（仮のドット絵）/ render / audio（Web Audio 合成）/ ui / i18n（日英）/ input / main、index.html、style.css
- プレビューで確認済み：タイトル → はじめる → 移動・設置（かかし砲台）→ 敵が湧いて倒れる → 経験値 → レベルアップ3択（英語表示）。コンソールのエラー・警告なし
- 直したこと：農家が マス目の端に立つと隣のマスに置けない問題（農家・敵の「中心のマス」だけを判定に）
- デバッグ：`?debug=1`（palcade.preview のときだけ）で `&speed=N`（時間を N 倍）、`&t=秒`、キー `[` +60秒 / `]` +300秒 / `g` 経験値+50
- ユーザーの指示（トークン節約）で、QA の並列実行を途中で止めた。grid.js の性能改善の編集が途中まで入っている（構文チェックとプレイ起動は通過）

## 未確認（次にやること）
- 日本語・英語それぞれで、一時停止 → あきらめる → 結果 → もう一度 まで通す
- スマホ（タッチ、縦持ち・横持ち）での1プレイ
- 壁の迷路（ふつうの敵は壊さず通る／ビーバーは壊す）、畑を完全に囲んだとき
- 敵 300 体以上・設置物 150 個以上の性能、後半（10分〜）の動き
- バランス（10〜20 分でやられる目安）は未調整。数値は src/config.js
- 音の聴感・音量（-24 LUFS 目安）、公開版で ?debug=1 が効かないこと
- サムネイル（thumbnail.png）はユーザーの key_art が届いてから
- 画像は未差し替え（docs/image-requests.md。届いたら assets/sprites/ と manifest.json）

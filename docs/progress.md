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

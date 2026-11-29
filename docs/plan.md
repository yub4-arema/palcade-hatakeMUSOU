# 実装計画

仕様は docs/design.md。開発の進め方はユーザーから任されている（design.md A 参照）。

## 技術
- 素の HTML + JavaScript（ES modules）+ Canvas 2D。ビルドなし。外部ライブラリなし
- Palcade SDK v2.5 を CDN から読み込む（`https://cdn.palcade.ai/sdk/v2.5/palcade.js`）。型は `types/palcade.d.ts`
- フォント：DotGothic16 のファイルを `assets/fonts/` に入れて @font-face で読む（外部 CDN に頼らない）
- UI（タイトル・HUD・3択・一時停止・結果）は DOM。ゲーム画面は Canvas

## ファイル構成
```
index.html            画面の骨組み、SDK の読み込み
style.css             ドット風の UI（枠・影・ボタン）
src/main.js           起動、SDK、画面の切り替え、ゲームループ
src/i18n.js           日本語・英語の辞書（palcade.i18n.create に渡す）
src/config.js         敵・武器・設置物・強化・難易度の数値（調整はここだけ）
src/game.js           1回のプレイの状態と更新
src/grid.js           マス目、設置物の占有、流れ場（敵の道）
src/spatial.js        近くのものを探す格子（空間ハッシュ）
src/entities.js       敵・武器・設置物・弾・粒・パーティクルの振る舞い
src/render.js         描画（地面・畑・キャラ・エフェクト・画面揺れ）
src/sprites.js        コードで描く仮のドット絵と、画像への差し替え
src/input.js          キーボード・タッチ
src/audio.js          Web Audio の BGM シーケンサーと効果音
assets/sprites/       ユーザーの画像（manifest.json に載っているものだけ読む）
assets/fonts/         DotGothic16
thumbnail.png         Palcade のサムネイル（16:10。key_art から切り出す）
docs/                 仕様・計画・進捗・画像依頼
```

## 描画と画面サイズ
- Canvas はデバイスピクセルの大きさで持つ。拡大率 = 「デバイスピクセルでの短い辺 ÷ 270」を切り捨てた整数（最低 1）
- 見える範囲（ドット）= 画面の大きさ ÷ 拡大率。縦持ちでは縦長、横持ちでは横長に見える
- 内部の小さな Canvas に描いてから `imageSmoothingEnabled = false` で拡大して貼る
- 地面はマップ全体を事前にオフスクリーンへ焼く（設置物・敵・エフェクトだけ毎フレーム描く）。画面外は描かない

## 性能
- 敵・弾・粒・パーティクルはオブジェクトプール。消すときは末尾と入れ替える。毎フレームの new を避ける
- 当たり判定と「近くの敵」探しは毎フレーム作り直す格子（空間ハッシュ）で行う
- 敵の道は流れ場を2つ（設置物を通れない道／壊せば通れる重い道。マス目の BFS とダイクストラ）。設置物が増減した時だけ計算し直し、計算は数フレームに分けてもよい
- 数の上限：画面のパーティクルと効果音の同時発音に上限を置く。敵の数は難しさの数値で抑え、同時に約 500 体を上限の目安にする
- 基準：敵 300 体以上・設置物 150 個以上で 60fps 前後（ノート PC）

## 画像の差し替え
- 仮の絵はすべて名前つき（docs/image-requests.md の名前）
- `assets/sprites/manifest.json`（最初は `{}` を置く）に書いた名前だけ画像に置き換わる。書いていない名前は仮の絵のまま。存在しない画像を読みに行かない
- 形：`{ "boar": { "src": "boar.png", "frames": 2 } }`。コマは横1列に等間隔で並べる
- 画像は `fetch` → `createImageBitmap` で読み込む（sandbox で Canvas が汚れて写真やスクショが撮れなくならないように）
- 届いた画像のドット数が指定と違うときは、そのまま縮めずにコンソールに警告を出す（ユーザーはドット数どおりに作る、と決まっているため）

## Palcade との約束ごと
- 起動の順番：① `Palcade.init({ startScreen: true })` ② `palcade.i18n.create` と save の読み込み（自己ベスト・言語）③ タイトルを出して描画ループ開始 ④ フォントと画像の読み込み（進み具合を表示）⑤ `palcade.ready()`
- SDK や i18n の失敗を catch して別の翻訳に逃がさない
- 「はじめる」で `palcade.gameservice.start()` を待ってからプレイ開始。読み込み・タイトル・説明では呼ばない
- 終了時（負け・あきらめる）：止める → `scores.submit(生存秒)`・自己ベスト保存 → 結果表示 → `palcade.gameservice.finish()`。「もう一度」で再び `start()`
- 言語：日本語・英語。タイトルと一時停止に切替。選んだ言語は `gameservice.save` に保存して次回も使う（初回は Palcade の言語）。切り替えても進行は消えない。Canvas に描く文字（ダメージ数字以外の表示）も描くときに翻訳する
- 統計：`logOnboardingFunnelStep` 1 読み込み／2 はじめた／3 動いた／4 初めて置いた／5 初めてレベルアップ／6 初めて結果まで
- 一時停止：Esc/P・ボタン・`blur`・`visibilitychange`。3択の途中で止めたら、解除で3択に戻る。生存時間は一時停止中と3択の間は数えない
- ループの dt は 1/20 秒で切る（タブから戻った時に一気に進まない）
- 入力：プレイ中は Space・矢印・WASD の既定動作を止める。画面が変わったらボタンのフォーカスを外す（スペースでボタンが押されないように）。ホイールは passive:false。ゲーム面は `touch-action: none`、Pointer Events で複数の指（スティックと「置く」の同時押し）
- 音：Web Audio。タイトル・プレイの BGM と結果のジングル。BGM は効果音の約 0.4〜0.5 倍。最後に DynamicsCompressor。同じ効果音は数十 ms に1回までにまとめる。一時停止中は BGM を止める。M とボタンで消音。主音量は作らない（Palcade がかける）。プレビューのログで約 -24 LUFS に合わせる
- Palcade 側の題名・説明（日英）・ジャンル（ストラテジー）・ひとり用（max players 1）・GitHub 連携（main）は 2026-11-28 に保存済み

## デバッグ
- `?debug=1` は `palcade.preview` が真のときだけ効く。時間を早める・経験値を増やす・FPS と敵の数を出す
- debug 中はスコア送信と自己ベスト保存をしない

## 作業の順番（区切りごとにコミット）
1. `docs`：README を一番上へ、docs と AGENTS.md（済）
2. `feat`：骨組み（index.html、SDK 起動、言語、タイトル→プレイ→一時停止→結果の画面遷移、ループ）
3. `feat`：マップ・マス目・カメラ・移動・農家と設置物の当たり・地面と畑の描画
4. `feat`：敵（イノシシ）・流れ場・壊さずに通る道／囲まれたら壊す・畑と農家の HP・負け
5. `feat`：鍬の自動攻撃・経験値の粒・レベル・コスト
6. `feat`：設置（Q/E・スペース・1マス先の枠・撤去）・かかし砲台・木の柵・スマホ操作
7. `feat`：レベルアップ3択、残りの武器・設置物・強化
8. `feat`：残りの敵・ボス・難しさの上がり方
9. `feat`：音（BGM・効果音・消音）
10. `feat`：手ざわり（画面揺れ・ヒットストップ・パーティクル・イージング）
11. `fix`：プレビューで確かめて直す
12. `docs`：進捗・画像依頼の更新

## 確認のしかた
- プレビュー（Playwright）でタイトル・プレイ・3択・一時停止・結果を撮って見る
- 日本語と英語でそれぞれ、タイトル→プレイ→一時停止→レベルアップ→負け→結果→もう一度まで通す。あきらめるも通す
- スマホ（タッチ、縦持ち・横持ち）で1プレイ通す
- debug で後半（10分〜）まで進め、敵 300 体以上・設置物 150 個以上で重くならないか確かめる
- 壁で迷路を作ると、ふつうの敵が壊さずに迷路を通ること。ビーバーは壁を壊して進むこと
- 畑を壁で完全に囲んだとき、敵が壁を壊しに来ること
- コンソールにエラー・警告がないこと。音量のログ
- 公開版で `?debug=1` が効かないこと

---

# 第2段階：レベルアップの拡張・武器と設置物の追加・敵 1.5 倍（2026-11-29 計画）

仕様：docs/design.md の A（2026-11-29 の行）と B-4〜B-6、B-9〜B-13。ここではその作り方を書く。
**この段階の実装は別の AI が行う**（2026-11-29 ユーザー指示「プランとデザインだけして」）。並列で進めない（2026-11-29 ユーザー指示「並列して開発しないでね」）。

## 現状（着手前に読む場所）
- 数値：`src/config.js`（`MAX_LEVEL = 5`、`WEAPONS` / `BUILDINGS` の Lv1〜5 の配列、`xpToNext`、`spawnRate`、`SPAWN.waveCount`）
- 3択：`src/game.js` の `levelUpOptions` / `applyOption` / `applyFarmerStats`。`refreshStructureHp` は `hp[lv-1]` を直接読んでいる（Lv6 以上で壊れるので直す）
- 攻撃：`src/arsenal.js`。値はすべて `at(arr, lv)`（Lv5 で頭打ち）から読む。設置物は `lvOf(game, type)`
- 設置・撤去のコスト：`src/game.js` の `computeTarget` / `placeStructure` / `removeFacing`（`def.cost` を直接使っている）
- 3択のカード・設置物の並び・値段：`src/ui.js`（カードは 450 行付近。`card-pips` が Lv5 までの目盛り）
- 仮の絵：`src/sprites.js`（名前つきでコード描画。`manifest.json` の名前だけ画像に差し替え）
- 描画：`src/render.js`（弾・効果・設置物）。効果音：`src/audio.js`（`SFX_NAMES`）
- 文言：`src/i18n.js`（日英。`weapon.<key>.name/.desc`、`building.<key>.name/.desc` の形）

## 作業の順番（区切りごとにコミット。Conventional Commits）
1. `refactor`：強さの計算を1か所に
   - `src/stats.js` を新しく作る：`stat(game, group, key, field)`（group は `weapon` / `building`）。design B-9 の ①〜⑤ の順に計算
   - 項目の種類を config に書く：`FIELD_KIND = { dmg:'power', beeDmg:'power', dps:'power', r:'area', range:'area', length:'area', cd:'interval', interval:'interval', spawnEvery:'interval', rate:'rate', count:'amount', beeMax:'amount', hp:'hp', healFarmer:'heal', healField:'heal' }`。種類ごとに進化・Lv7 以降・全体の強化のかけ方を決める（rate は interval の逆数でかける）
   - `arsenal.js` の `at(W.xxx, lv)` / `at(B.xxx, lv)` をすべて `stat(...)` に置き換える。`refreshStructureHp` も `stat(game,'building',type,'hp')` に
   - この時点で遊んだ感じが変わらないこと（全体の強化 0・Lv5 以下なら今と同じ値）を確かめる
2. `feat`：上限なし・進化
   - `MAX_LEVEL` を「表の段数 TABLE_LEVELS = 5」と「進化レベル EVO_LEVEL = 6」に分ける。上限のチェックをなくす
   - config の各武器・設置物に `evo: { mul: {dmg:2, r:1.4}, add: {count:2}, flag: 'shockwave' }` の形で B-11 を書く
   - 進化の特別な効果（flag）は arsenal.js に1つずつ足す。数が多いので、**倍率だけで済むもの → 特別な効果**の順に入れる
   - `levelUpOptions`：Lv5 のものは `kind: 'evolve'` にする。進化候補があれば必ず1つ入れる（design B-6）
   - 演出：進化を選んだら画面フラッシュ＋効果音 `evolve`（audio.js に合成音を足す）
3. `feat`：全体の強化（design B-10）
   - `game.passiveLv = { w_power, w_haste, w_area, w_amount, w_xp, b_power, b_haste, b_range, b_multi, b_hp }` を足す。3択の group は `wpassive` / `bpassive`
   - 豊作：`updateGems` で `q.v` を足すところに倍率（端数は `game.xpFrac` にためて整数で足す）
   - 補強：選んだら `refreshStructureHp`
   - 農家・畑の強化の上限をなくし、速さ・拾う範囲は design B-10 の効き目が小さくなる式に
4. `feat`：コストがレベルで上がる（design B-12）
   - `buildCost(game, type)` を game.js に作り、`computeTarget`・`placeStructure`・`removeFacing`（半分戻す）・ui の値段表示をすべてこれに
   - 強化カードの説明に「値段 A → B」を出す
5. `feat`：新しい武器4つ（トマト爆弾・回るひまわり・トウガラシ火炎・雷雲じょうろ）
   - 数値の案（Lv1〜5。config の WEAPONS に足す）：
     - `tomato`：dmg [8,10,13,16,20]（着地）、puddleDps [6,8,10,13,16]、puddleR [16,18,20,23,26]、puddleDur [2.5,2.8,3.1,3.5,4]、cd [2.2,2.0,1.8,1.6,1.4]、count [1,1,2,2,3]、range 120、fuse 0.6
     - `sunflower`：dmg [6,8,10,13,16]、count [2,3,3,4,5]（花びら）、orbitR [24,26,28,30,34]、spin 3.2（ラジアン/秒）、hitCd 0.4
     - `chili`：dmg [9,12,15,19,24]、length [40,46,52,58,66]、angle 0.9（ラジアン）、cd [1.4,1.3,1.2,1.1,1.0]
     - `thunder`：dmg [18,24,31,39,48]、count [1,1,2,2,3]、cd [2.6,2.4,2.2,2.0,1.7]、range 150、splashR 12
   - 実装の形：
     - トマト：今の肥料ボム（`bomb` 弾）と同じ放物線。着地で `arsenal.puddles` に水たまりを足し、0.25 秒ごとに範囲の敵へ `puddleDps × 0.25`。水たまりは上限 60 個（古いものから消す）
     - ひまわり：弾を使わず、毎フレーム花びらの位置を計算して近くの敵と当たり判定。同じ敵への連続ヒットは敵に `e.sunT`（次に当たってよい時刻）を持たせて防ぐ（敵のプールで使い回すときに 0 に戻す）
     - 火炎：cd ごとに扇形の中の敵すべてに当てる。描画は扇形の火の効果 `flame`（0.25 秒）
     - 雷：cd ごとに射程内の敵からランダムに count 体。落ちた所に `lightning` の効果と小さな範囲ダメージ。農家の上に雲を描く
   - 3択の順・ヒント・アイコン（コード描画）・効果音（`tomato` / `petal` / `flame` / `thunder`）も足す
6. `feat`：新しい設置物3つ（トウモロコシ砲台・とうがらし爆弾の木・風車）
   - 数値の案（config の BUILDINGS に足す。BUILD_ORDER の末尾に追加）：
     - `corn_turret`：cost 18、solid、hp [70,85,100,120,145]、dmg [20,27,35,45,58]、rate [0.5,0.55,0.6,0.7,0.8]、range [170,185,200,215,235]、speed 260、pierce（貫通、今のピッチフォークの当たり判定を使う）。狙いは射程内でいちばん体力の多い敵
     - `chili_tree`：cost 22、solid、hp [60,72,86,100,120]、dmg [25,33,42,53,66]、r [24,27,30,33,37]、cd [3.0,2.8,2.6,2.3,2.0]、count [1,1,1,2,2]、range 140、fuse 0.8（肥料ボムの「敵が多い所を選ぶ」処理を使い回す）
     - `windmill`：cost 20、solid、hp [60,72,86,100,120]、boost [0.20,0.27,0.35,0.44,0.55]（攻撃が速くなる割合）、range [40,46,52,58,66]
   - 風車：設置物が増減したとき（`grid.version` が変わったとき）と風車のレベルが変わったときだけ、各設置物の `s.boost` を計算し直す（範囲の中でいちばん大きい値。重ならない）。`updateStructureAttacks` で攻撃の時間を `dt × (1 + s.boost)` で進める
   - 風車の効いている設置物には、ときどき小さな風の粒を出して分かるようにする
7. `feat`：敵 1.5 倍・レベルアップの頻度（design B-13）
   - `spawnRate` と `waveCount` を ×1.5（config に `ENEMY_COUNT_MUL = 1.5` を置く）。`xpToNext` を新しい式に
8. `feat`：3択のカード・HUD の見た目
   - カード：Lv6 以上は「★ Lv N」。進化カードは金色の枠と「進化！ / EVOLVE!」の札。全体の強化はグループ名（武器全体／設置物全体）を出す
   - 左上の武器アイコンに Lv と進化の印。設置物の並びのアイコンにも進化の印
   - 新しい設置物・武器・全体の強化・進化の名前と説明を i18n に日英で全部足す（design B-10・B-11 の名前を使う）
9. `perf`：重さの確認
   - debug（`?debug=1&speed=4`、`g` で経験値）で 15 分以降まで進め、敵 500 体・設置物 150 個・弾が多い状態で fps を見る。重ければ、ひまわりの当たり判定の間引き、水たまりの数の上限、効果の数の上限で抑える
10. `docs`：progress.md と image-requests.md を更新

## 確かめ方（この段階の分）
- Lv5 → 進化 → Lv7 以降と上げて、数値が design B-9 の式どおり伸びること（コンソールで `stat()` を呼んで確かめる）
- 進化が出せるときに3択に必ず進化が入ること。全部を解放する前は解放も1つ入ること（両方あるときは進化と解放が1つずつ）
- 値段がレベルで上がり、撤去で今の値段の半分が戻ること。設置物の並び・カードの値段表示が合っていること
- 風車の範囲の中の設置物だけ攻撃が速くなること。風車が2つ重なっても強い方だけ効くこと
- 新しい武器4つ・設置物3つ・全19の進化が、日本語・英語の両方で名前と説明つきで出ること
- 敵の数が今の約 1.5 倍になっていること（debug 表示の敵の数を同じ時刻で比べる）
- コンソールにエラー・警告がないこと

## 未決（ユーザーに確認すること）
- 音楽を時間とともにだんだん盛り上げたい、という話（2026-11-29「音楽もだんだんヒートアップしたいけどうーん」）。今の BGM には `audio.setIntensity`（0〜1、15 分で 1）がある。→ 2026-11-29 ユーザーが「楽器が増えるだけ」に決めた（BGM 作り直しのとき）

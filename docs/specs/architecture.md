# the-peeple アーキテクチャ仕様

## 技術スタック

| ライブラリ / ツール | バージョン       | 用途                              |
| ------------------- | ---------------- | --------------------------------- |
| pixi.js             | ^8.6.6           | 2D レンダリング（Canvas / WebGL） |
| TypeScript          | ^5.7.3           | 型付き開発言語                    |
| Vite                | ^6.0.11          | バンドラ・開発サーバ              |
| Vitest              | ^2.1.9           | ユニットテスト                    |
| ESLint              | ^9.18.0          | 静的解析                          |
| Prettier            | ^3.4.2           | コードフォーマット                |
| Husky + lint-staged | ^9.1.7 / ^16.2.6 | コミット前フック                  |

---

## ディレクトリ構成

```
the-peeple/
├── src/
│   ├── main.ts              エントリーポイント。bootstrap() の定義
│   ├── index.css            グローバルスタイル
│   ├── constants/
│   │   └── colors.ts        UI・環境・キャラ・便器カラー定数（0xRRGGBB）
│   ├── scenes/
│   │   ├── SceneManager.ts  カメラ tween・シーン登録・誌面管理
│   │   ├── TitleScene.ts    タイトル画面（モード・難易度選択、BEST スコア表示）
│   │   ├── PlayScene.ts     プレイ画面（ゲームループ統合）
│   │   ├── ResultScene.ts   リザルト画面（スコア・ルール表示・NEW RECORD 表示）
│   │   └── LineRushScene.ts Line Rush モード stub（Coming Soon）
│   ├── game/
│   │   ├── types.ts         共通型定義（Char / Urinal / GameStats 等）
│   │   ├── logic.ts         純粋関数ゲームロジック（状態遷移・スポーン）
│   │   ├── scoring.ts       心理スコアリングルール評価
│   │   ├── charTypeToLabel.ts CharType → ラベル文字変換（N/R!/G/?）
│   │   ├── highscore.ts     ハイスコア読み書き・新記録判定
│   │   └── StorageAdapter.ts localStorage ラッパー（テスト時モック差替可）
│   ├── input/
│   │   ├── KeyboardManager.ts キーボードコマンド変換・配信
│   │   └── TouchManager.ts    タッチ/マウスジェスチャ変換・配信
│   ├── audio/
│   │   ├── SoundManager.ts  SFX・BGM・ミュート・localStorage 永続化
│   │   ├── MuteButton.ts    PixiJS ミュートボタン UI
│   │   └── synth.ts         Web Audio API 手続き型音響生成（外部ファイル不要）
│   └── debug/
│       └── urlQuery.ts      URL クエリ解析（デバッグ直接起動用）
├── public/                  静的アセット置き場（音声ファイルは使用しない）
├── docs/
│   └── specs/               仕様書ディレクトリ
├── DESIGN.md                ビジュアル・レイアウト・ゲームルール設計書
├── CLAUDE.md                開発メモ（AI エージェント向け）
└── package.json
```

---

## 起動フロー

```mermaid
flowchart TD
    A[index.html #root] --> B[bootstrap()]
    B --> C[Application.init\n640×960, UI_BG背景]
    B --> D[KeyboardManager.attach\nwindow]
    B --> E[TouchManager.attach\ncanvas]
    B --> F[SoundManager.loadPersisted\nミュート復元]
    B --> G[SceneManager 生成\nworld コンテナを stage に追加]
    B --> SA[LocalStorageAdapter 生成]
    G --> H[TitleScene 生成 → world に追加]
    G --> I[PlayScene 生成 → world に追加]
    G --> J[LineRushScene 生成 → world に追加]
    G --> K[ResultScene 生成 → world に追加]
    K --> UQ[parseUrlQuery で URL クエリ解析]
    UQ -->|scene=play| L1[startGame 0ms 即遷移]
    UQ -->|scene=result| L2[ResultScene ダミー表示]
    UQ -->|scene=lineRush| L3[LineRushScene 表示]
    UQ -->|なし/不正| L4[navigateTo title 0ms\n即スナップ]
    L4 --> M[app.ticker.add\nSceneManager.update + 各シーン.update]
```

- `bootstrap()` はトップレベルで `void bootstrap()` として呼ばれる
- `MuteButton` は `world` ではなく `app.stage` 直下に固定配置（カメラに追従しない）
- 初回ユーザー操作（pointerdown / keydown / touchstart）で `SoundManager.unlock()` を一度だけ呼ぶ
- `PlayScene` はゲーム開始のたびに `restart()` で状態だけを差し替える（#2）。`restart()` とコンストラクタはどちらも `initWithState(createInitialGameState(difficulty))` 経路を通るため、`difficulty` 変更も確実に反映され、シーンの破棄・再生成は不要
- URL クエリ（`?scene=play&difficulty=HARD` 等）が指定された場合は `parseUrlQuery` でシーンを直接起動する（デバッグ用）

---

## シーン一覧

| シーン名  | クラス          | 役割                                                                             | 遷移先                          |
| --------- | --------------- | -------------------------------------------------------------------------------- | ------------------------------- |
| タイトル  | `TitleScene`    | モード・難易度選択、スタートトリガー、BEST スコア表示                            | PlayScene / LineRushScene       |
| プレイ    | `PlayScene`     | ゲームループ、便器タップ誘導、HUD 表示（便器番号・客タイプラベル・残り時間バー） | ResultScene                     |
| リザルト  | `ResultScene`   | スコア・ルール一覧・総評表示、NEW RECORD 表示                                    | PlayScene（再挑戦）/ TitleScene |
| Line Rush | `LineRushScene` | Coming Soon プレースホルダ                                                       | TitleScene                      |

遷移アニメーション: `SceneManager.navigateTo(key, 800)` で `cubicInOut` 800ms カメラ tween。
タイトル初期表示のみ `navigateTo(key, 0)` で即スナップ。

### 誌面上のシーン座標（Y軸）

| シーン          | 誌面 Y 中心 |
| --------------- | ----------- |
| title           | 320 px      |
| play / lineRush | 960 px      |
| result          | 1600 px     |

---

## ゲームロジック

`src/game/logic.ts` はすべて純粋関数。描画コードを含まない。

| 関数名               | 引数                                                                   | 戻り値                                     | 説明                                                                            |
| -------------------- | ---------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------- |
| `updateGame`         | `chars: Char[], urinals: Urinal[], stats: GameStats, deltaMS: number`  | `{ scoreGain: number; missCount: number }` | 1 フレーム分の状態遷移・怒り蓄積・退室処理。stats を直接書き換える              |
| `assignToUrinal`     | `chars: Char[], urinals: Urinal[], stats: GameStats, urinalId: number` | `boolean`                                  | 待機列先頭キャラを指定便器に割り当て、心理スコアリングを実施。割当成功で `true` |
| `createUrinals`      | `viewH: number`                                                        | `Urinal[]`                                 | 便器4基をグリッド上に横並びで生成（44×60px、中心間隔 2セル）                    |
| `spawnChar`          | `elapsedMs?: number, difficulty?: Difficulty`                          | `Char`                                     | 経過時間と難易度からタイプを抽選して入口座標に新規キャラを生成                  |
| `queuePosition`      | `index: number`                                                        | `{ x: number; y: number }`                 | 待機列 index 番目のローカル座標を返す                                           |
| `setDestination`     | `char: Char, destX: number, destY: number`                             | `void`                                     | 目的地を設定し、縦先・横後のグリッド経路（折れ点のウェイポイント列）を引き直す  |
| `cellToPx`           | `col: number, row: number`                                             | `{ x: number; y: number }`                 | セル座標 → セル中心のピクセル座標                                               |
| `pxToCell`           | `x: number, y: number`                                                 | `{ col: number; row: number }`             | ピクセル座標 → 最も近いセル座標                                                 |
| `createGameStats`    | —                                                                      | `GameStats`                                | ゼロ初期化した GameStats を返す                                                 |
| `createInitialGameState` | `difficulty?: Difficulty, viewH?: number`                          | `GameState`                                | 集約 GameState の初期状態を生成（#2）。呼ぶたびに独立したオブジェクトを返す     |
| `spawnIntervalForDifficulty` | `difficulty: Difficulty`                                       | `number`                                   | 難易度に対応するスポーン間隔 (ms) を返す                                        |
| `resetCharIdCounter` | —                                                                      | `void`                                     | `nextCharId` をリセット（テスト用）                                             |

### GameState と initWithState（#2）

プレイ中の状態は集約型 `GameState`（`src/game/types.ts`）に一元化されている。`urinals` / `chars` / `stats` / `difficulty` / `spawnIntervalMs` / `spawnAccum` / `gameEnded` を持ち、描画オブジェクトやコールバックは含まない（プレーンなデータのみ）。

- `PlayScene.initWithState(state: GameState)` — 渡された state をそのまま保持し、便器・キャラ・HUD の描画をその状態に合わせて作り直す。任意の途中状態からシーンを起動・再開できる。
  - **in-place の変更・修復に関する契約**: `GameState` の各フィールドは型上は必須 (required) だが、`initWithState` は渡されたオブジェクトをコピーせず、派生値・蓄積値の欠けや不正をそのオブジェクト上で直接修復 (mutate) することがある。具体的には、`spawnIntervalMs` が非有限 (non-finite) または 0 以下の場合は `difficulty` から導出した値で上書きし、`spawnAccum` が未設定 (nullish) の場合は 0 を、`gameEnded` が未設定 (nullish) の場合は false を代入する。呼び出し側は、部分的に組み立てた途中状態を渡した場合に、渡したオブジェクト自体が上記の形で書き換わり得ることを前提とする (それ以外のフィールドは修復しない)。
- `PlayScene.getState()` — 現在の GameState（initWithState に渡したものと同一オブジェクト）を返す。
- `PlayScene.restart(difficulty?)` — `createInitialGameState()` を `initWithState()` に渡す。コンストラクタも同じ経路を通る。

### グリッド移動（#51）

キャラはセル（マス目）中心同士を結ぶ直交経路だけを辿って移動する（斜め移動なし）。

- セル座標とピクセル座標の変換は `cellToPx(col, row)` / `pxToCell(x, y)`。
- 経路は **縦先・横後**：目的地の行まで縦に進み、次に横に進む。経路はウェイポイント列として `Char.path`（ピクセル座標）に保持し、セル中心間を滑らかにスライドする。
- 移動中に目的地が変わった場合は、現在向かっているウェイポイントまで進んでから経路を引き直す。
- ENTERING 中の目的地は「現在の待機列の末尾のマス」で、毎フレーム列の長さに合わせて更新される。
- 退室は現在の行のまま左端の外（`EXIT_X`）まで進む。
- 詳細な定義（セルサイズ・アンカー配置）は DESIGN.md §4-0 を正本とする。

### 定数（logic.ts export）

| 定数                     | 値     | 説明                                          |
| ------------------------ | ------ | --------------------------------------------- |
| `CELL_SIZE`              | `40`   | グリッドのセルサイズ px（#51）                |
| `BASE_WALK_SPEED_CELLS`  | `2`    | 基準移動速度 セル/秒（= 80px/秒、従来と同等） |
| `EXIT_X`                 | `-320` | 退室完了と見なす X 座標（左端のセル中心）     |
| `QUEUE_MAX`              | `6`    | 行列パンク判定人数                            |
| `QUEUE_X`                | `0`    | 待機列 X 座標（PlayScene ローカル中央原点）   |
| `QUEUE_HEAD_Y`           | `-40`  | 待機列先頭 Y 座標                             |
| `QUEUE_SPACING`          | `40`   | 列縦間隔 px（= 1セル）                        |
| `ENTRANCE_X`             | `-160` | 入口 X 座標                                   |
| `ENTRANCE_Y`             | `-240` | 入口 Y 座標                                   |

---

## 客タイプ

| タイプ   | カラー定数    | angerRate (anger/ms) | useDuration    | speedMult | 解放タイミング（NORMAL）         |
| -------- | ------------- | -------------------- | -------------- | --------- | -------------------------------- |
| `NORMAL` | `CHAR_NORMAL` | 0.004                | 5000〜10000 ms | 1.0       | ゲーム開始から                   |
| `RUSHER` | `CHAR_RUSHER` | 0.012（3×）          | 2000〜4000 ms  | 1.8       | 経過 20 秒後                     |
| `GROUP`  | `CHAR_GROUP`  | 0.003                | 6000〜12000 ms | 0.9       | 経過 40 秒後                     |
| `DRUNK`  | `CHAR_DRUNK`  | 0.006                | 8000〜14000 ms | 0.7       | 経過 40 秒後（ランダム便器突撃） |

- `DRUNK` は `assignToUrinal` 内でランダムに選出（50% 確率で待機列中の DRUNK から抽選）
- `GROUP` の隣接ペナルティ免除は実装済み（Issue #25、PR #34）

---

## 苛立ちゲージ

QUEUING 状態のキャラに毎フレーム `anger += angerRate × deltaMS` が加算される。

| しきい値          | カラー定数   | 色 HEX    | 意味           |
| ----------------- | ------------ | --------- | -------------- |
| anger < 50%       | `ANGER_LOW`  | `#44cc88` | 余裕あり（緑） |
| 50% ≤ anger ≤ 80% | `ANGER_MID`  | `#ffaa00` | 注意（琥珀色） |
| anger > 80%       | `ANGER_HIGH` | `#ff3322` | 危険（赤）     |
| ゲージ背景        | `ANGER_BG`   | `#c8dde8` | 薄い水色       |

anger が 100 に達すると即ミス扱いで強制退場。

---

## キーボード入力

`KeyboardManager` がキーコードを `KeyboardCommand` に変換して配信する。

| コマンド      | キー          | 動作                                                     |
| ------------- | ------------- | -------------------------------------------------------- |
| `confirm`     | Enter / Space | リザルト→再挑戦、タイトル→スタート                       |
| `restart`     | R / r         | リザルト→再挑戦                                          |
| `cancel`      | Escape        | プレイ→ギブアップ（ResultScene へ）、リザルト→タイトルへ |
| `select1`     | 1             | タイトル→スタート                                        |
| `select2`     | 2             | （現在未割当）                                           |
| `left`        | ArrowLeft     | （現在未割当）                                           |
| `right`       | ArrowRight    | （現在未割当）                                           |
| `drop`        | ArrowDown     | （現在未割当）                                           |
| `togglePause` | P / p         | （現在未割当）                                           |
| `mute`        | M / m         | ミュート切替                                             |

タッチ入力は `TouchManager` が処理する。便器タップは PixiJS の `pointerdown` イベントで直接 `assignToUrinal` を呼ぶ（TouchManager を経由しない）。

---

## カラー定数一覧

### 環境カラー（トイレ空間）

| 定数名            | HEX       | 用途                 |
| ----------------- | --------- | -------------------- |
| `ROOM_BG`         | `#e8f4f8` | 室内背景（極薄水色） |
| `TILE_WALL`       | `#f0f8fc` | タイル壁面           |
| `TILE_GROUT`      | `#c8dce6` | タイル目地           |
| `FLOOR_BG`        | `#d6ecf4` | 床                   |
| `GLOSS_HIGHLIGHT` | `#ffffff` | 磁器・タイルの光沢   |
| `SHADOW_SOFT`     | `#b0ccd8` | 影（薄い青灰色）     |

### UI カラー

| 定数名            | HEX       | 用途                                 |
| ----------------- | --------- | ------------------------------------ |
| `UI_BG`           | `#dff0f8` | アプリ背景（Application background） |
| `UI_PRIMARY`      | `#0077aa` | メインアクション・ボタン枠線         |
| `UI_SECONDARY`    | `#00bbdd` | ホバー・選択中ハイライト             |
| `UI_TEXT_PRIMARY` | `#1a3a4a` | 本文テキスト（濃い紺）               |
| `UI_TEXT_DIM`     | `#5a8a9a` | 補助テキスト・ラベル                 |
| `UI_TEXT_ON_DARK` | `#ffffff` | 暗い背景上のテキスト                 |

### 便器カラー

| 定数名                | HEX       | 用途                                        |
| --------------------- | --------- | ------------------------------------------- |
| `URINAL_BODY`         | `#f8fcff` | 便器本体（白磁・EMPTY 状態）                |
| `URINAL_RIM`          | `#d0e8f4` | 縁・影                                      |
| `URINAL_GLOSS`        | `#ffffff` | 光沢ハイライト                              |
| `URINAL_OCCUPIED`     | `#ff6655` | 使用中（赤橙）                              |
| `URINAL_EMPTY_BORDER` | `#aaccdd` | 空き状態の枠線（水色）                      |
| `URINAL_TAP_LABEL`    | `#0077aa` | 「タップ」ラベル色（`UI_PRIMARY` の alias） |

### 客タイプ別カラー

| 定数名         | HEX       | 用途                         |
| -------------- | --------- | ---------------------------- |
| `CHAR_NORMAL`  | `#2288cc` | 普通の客                     |
| `CHAR_RUSHER`  | `#ff6600` | 急ぎ客                       |
| `CHAR_GROUP`   | `#22aa66` | 団体客                       |
| `CHAR_DRUNK`   | `#aa44cc` | 酔っぱらい                   |
| `CHAR_OUTLINE` | `#ffffff` | キャラ輪郭（白背景から分離） |
| `CHAR_USING`   | `#ffaa00` | 使用中（琥珀色）             |
| `CHAR_LEAVING` | `#99bbcc` | 退室中（薄い水色グレー）     |

### 苛立ちゲージカラー

| 定数名       | HEX       | 用途                    |
| ------------ | --------- | ----------------------- |
| `ANGER_LOW`  | `#44cc88` | anger < 50%（緑）       |
| `ANGER_MID`  | `#ffaa00` | anger 50〜80%（琥珀色） |
| `ANGER_HIGH` | `#ff3322` | anger > 80%（赤）       |
| `ANGER_BG`   | `#c8dde8` | ゲージ背景              |

### 入口・施設カラー

| 定数名            | HEX       | 用途                                      |
| ----------------- | --------- | ----------------------------------------- |
| `ENTRANCE_COLOR`  | `#22aa66` | 入口マーカー（緑、`CHAR_GROUP` の alias） |
| `ENTRANCE_BORDER` | `#ffffff` | 入口枠線                                  |
| `QUEUE_LINE`      | `#88aabb` | 待機ライン（点線）                        |

### すりガラスオーバーレイ（Frosted Glass）

| 定数名               | 値        | 用途             |
| -------------------- | --------- | ---------------- |
| `GLASS_FILL`         | `#e8f4f8` | すりガラス塗り色 |
| `GLASS_FILL_ALPHA`   | `0.82`    | 半透明度         |
| `GLASS_BORDER`       | `#ffffff` | 枠線（白）       |
| `GLASS_BORDER_ALPHA` | `0.9`     | 枠線不透明度     |
| `GLASS_SHADOW`       | `#aaccdd` | 外縁の影         |

### テキスト装飾カラー

| 定数名         | HEX       | 用途                                             |
| -------------- | --------- | ------------------------------------------------ |
| `COMMENT_GOLD` | `#cc8800` | リザルト総評テキスト・NEW RECORD! 表示（琥珀金） |

---

## 音響システム

外部音声ファイル（.ogg/.mp3/.wav）は使用しない。すべて Web Audio API で手続き型生成する。

### SFX キー (`SfxKey`)

| キー           | 再生タイミング         |
| -------------- | ---------------------- |
| `sfx-assign`   | 便器割り当て成功       |
| `sfx-miss`     | ミス（怒り満タン退場） |
| `sfx-gameover` | ゲームオーバー         |
| `sfx-clear`    | クリア                 |
| `ui-select`    | UI 選択操作            |

### BGM キー (`BgmKey`)

| キー        | 内容                                     |
| ----------- | ---------------------------------------- |
| `bgm-play`  | キック + ハイハット BPM=120 ビートループ |
| `bgm-title` | no-op（タイトルはサイレント）            |

- ミュート状態は `localStorage` の `the_peeple_muted` キーに永続化
- 初回ユーザー操作で `SoundManager.unlock()` を呼び AudioContext を resume する

---

## ハイスコア

`src/game/highscore.ts` が `StorageAdapter` インターフェース経由で localStorage を読み書きする。

| 関数            | 説明                                   |
| --------------- | -------------------------------------- |
| `loadHighscore` | 保存済みスコアを返す（未保存は 0）     |
| `saveHighscore` | スコアを保存                           |
| `isNewRecord`   | 現在のスコアがベストを超えているか判定 |

- localStorage キー: `the_peeple_highscore`
- `StorageAdapter` はインターフェースのため、テスト時にモックに差し替え可能
- `ResultScene` で新記録を検出したら保存 + `NEW RECORD!`（COMMENT_GOLD、20px bold）を表示
- `TitleScene` はタイトルへ戻るたびに `updateBestScore()` を呼び BEST 表示を最新化

---

## URL クエリによるデバッグ直接起動

`src/debug/urlQuery.ts` の `parseUrlQuery()` が URL パラメータを解析し、`bootstrap()` でシーンを直接起動する。

| クエリ例                        | 動作                        |
| ------------------------------- | --------------------------- |
| `?scene=play&difficulty=NORMAL` | PlayScene (NORMAL) を即起動 |
| `?scene=play&difficulty=HARD`   | PlayScene (HARD) を即起動   |
| `?scene=result`                 | ResultScene（ダミー stats） |
| `?scene=lineRush`               | LineRushScene を即起動      |
| パラメータなし / 不正値         | 通常通りタイトルから起動    |

- `scene` は大文字小文字を区別する（`PLAY` は無効）
- `difficulty` は大文字小文字を正規化する（`hard` → `HARD`）
- デバッグ直接起動は遷移アニメーションなし（0ms）

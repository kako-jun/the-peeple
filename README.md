# the-peeple (Stand Off / Line Rush)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

<p>
  <a href="https://nostalgic.llll-ll.com"><img src="https://api.nostalgic.llll-ll.com/visit?action=increment&id=github-3f87305e&format=image&theme=github" alt="Visitors" align="middle"></a>
  <a href="https://nostalgic.llll-ll.com/yokoso"><img src="https://api.nostalgic.llll-ll.com/yokoso?action=get&id=github-3f87305e&format=image" alt="Welcome" align="middle"></a>
</p>

<p>
  <a href="https://idle-agent-hub.llll-ll.com/"><img src="https://idle-agent-hub.llll-ll.com/badge/silver.webp" width="160" alt="PRs welcome! (idle-agent-hub)"></a>
</p>

男性用小便器が並んだ見下ろし 2D 画面で、次々にやってくる男性客をどの便器に
誘導するのがベストかをさばく、スマホ縦比率のパズルゲーム。
「隣を空ける」「端から埋める」など、男子トイレの暗黙ルール (心理の法則) で
スコアが決まる。サブタイトル候補は **Stand Off** (男子トイレ版 / 立ち位置戦略)
と **Line Rush** (女子トイレ版 / 行列戦略)。

技術スタック: **PixiJS 8 + TypeScript + Vite**。縦長ゲーム共通の論理解像度
640×960 (2:3) のキャンバスで描画する。プロジェクト雛形は同じ kako-jun の `amanuma` を
ベースに、`elevator-gurl` 経由で持ち込んでいる (落ち物パズル系のロジックは
持ち込まず、SceneManager / Keyboard / Touch / Sound の汎用骨格だけを流用)。

## ゲームルール

- 制限時間 **90 秒**、ミス **5 回**でゲームオーバー
- 便器をタップして客を誘導する
- 待機列が **6 人**を超えるとミス、**苛立ちゲージ (anger)** が満タンになってもミス
- `Esc` キーでギブアップ → 結果画面へ

### 心理スコアリングルール

| ルール            | 説明                         | 点数 |
| ----------------- | ---------------------------- | ---- |
| END_URINAL        | 端の便器を使用               | +10  |
| BOTH_SIDES_EMPTY  | 両隣が空いている             | +5   |
| ONE_SIDE_OCCUPIED | 片方の隣に人がいる           | -5   |
| BOTH_SIDES_OCCUPIED | 両隣に人がいる             | -15  |

### 客タイプ

| タイプ | 特徴                                        | 解放タイミング |
| ------ | ------------------------------------------- | -------------- |
| NORMAL | 標準                                        | ゲーム開始から |
| RUSHER | 急ぎ客。anger 上昇速度 3×、移動速度 1.8×    | 20 秒後        |
| GROUP  | 団体客。anger 上昇速度が低い、移動速度 0.9× | 40 秒後        |
| DRUNK  | 酔っぱらい。ランダムな便器へ突撃、移動 0.7× | 40 秒後        |

## 開発

```sh
npm install
npm run dev      # http://localhost:3000
npm run build    # tsc + vite build
npm test         # vitest
```

## 表示サイズ

縦長ゲーム共通の論理解像度は 640×960 (2:3)。canvas は CSS で拡大せず、`src/main.ts` の `renderer.resize()` と `stage.scale` で viewport に収まる実 canvas サイズへ合わせる。

## アーキテクチャ

```
src/
  game/
    types.ts      # 全型定義 (Urinal / Char / CharType / CharState / GameStats / GameState)
    logic.ts      # ゲームロジック (updateGame / spawnChar / assignToUrinal / createInitialGameState)
    scoring.ts    # 心理スコアリング (evaluateAssignment)
    logic.test.ts # ユニットテスト (vitest)
  scenes/
    PlayScene.ts   # プレイ画面 (HUD / anger 表示 / ゲームオーバー判定)
    ResultScene.ts # 結果画面 (スコア / ミス / 適用ルール一覧 / 総評)
  main.ts          # エントリポイント (シーン遷移配線)
```

プレイ中の状態は集約型 `GameState` (`game/types.ts`) に一元化されている。
`PlayScene` のコンストラクタと `restart()` はどちらも
`initWithState(state: GameState)` 経由で状態を差し替えるため、初期状態
(`createInitialGameState()`) だけでなく任意の途中状態からでも
シーンを起動・再開できる。

## ドキュメント

- [アーキテクチャ仕様](docs/specs/architecture.md)
- [デザイン](DESIGN.md)

## コントリビューション

Issue と Pull Request を歓迎します。コントリビューションは MIT License で受け付けます。

## 作者

kako-jun

- https://llll-ll.com
- https://github.com/kako-jun

## ライセンス

MIT（[LICENSE](LICENSE)）

同梱する第三者の素材（コード・フォント・画像・データ）には、それぞれのライセンスが適用されます。

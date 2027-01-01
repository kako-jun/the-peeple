/**
 * the-peeple ゲーム共通型定義 (Issues #11-#18)。
 */

// ---------------------------------------------------------------------------
// ゲームモード / 難易度 (#18)
// ---------------------------------------------------------------------------

/**
 * ゲームモード。
 * - STAND_OFF   : 男子便所版 (デフォルト)。
 * - LINE_RUSH   : 女子トイレ行列版 (#19 stub)。
 */
export type GameMode = 'STAND_OFF' | 'LINE_RUSH'

/**
 * 難易度。
 * - NORMAL : スポーン間隔 3000ms、RUSHER/DRUNK 低確率。
 * - HARD   : スポーン間隔 1800ms、RUSHER/DRUNK 高確率。
 */
export type Difficulty = 'NORMAL' | 'HARD'

// ---------------------------------------------------------------------------
// 便器
// ---------------------------------------------------------------------------

/** 便器の状態。 */
export type UrinalState = 'EMPTY' | 'OCCUPIED'

/** 便器1基の定義。 */
export interface Urinal {
  id: number
  /** PlayScene ローカル座標 (中央原点)。 */
  x: number
  y: number
  width: number
  height: number
  state: UrinalState
  /** 現在使用中の CharId。 */
  occupantId: number | null
}

// ---------------------------------------------------------------------------
// キャラクター
// ---------------------------------------------------------------------------

/**
 * 客タイプ。
 * - NORMAL    : 普通の客。
 * - RUSHER    : 急ぎ客。待ち時間が短く、歩くのが速い。
 * - GROUP     : 団体客 (2人セット)。隣同士を嫌がらない。隣接ペナルティ免除済み。
 * - DRUNK     : 酔っぱらい。ランダムな便器へ突撃しようとする。
 */
export type CharType = 'NORMAL' | 'RUSHER' | 'GROUP' | 'DRUNK'

/**
 * キャラクターの状態。
 * Issue #13 の仕様に合わせて細分化。
 *   ENTERING          : 入口に出現〜中央待機列へ向かう (旧 WALKING_TO_QUEUE)
 *   QUEUING           : 待機列で並んでいる
 *   APPROACHING       : 割当便器へ向かう (旧 WALKING_TO_URINAL)
 *   USING             : 使用中
 *   LEAVING           : 退室中 (旧 WALKING_OUT)
 */
export type CharState =
  | 'ENTERING' // 入口 → 中央待機列
  | 'QUEUING' // 待機列待機
  | 'APPROACHING' // 割当便器へ移動
  | 'USING' // 使用中
  | 'LEAVING' // 退室中 (画面外へ)

/** キャラクター1人の定義。 */
export interface Char {
  id: number
  type: CharType
  x: number
  y: number
  /** 最終目的地の座標 (移動中)。 */
  targetX: number
  targetY: number
  /**
   * 目的地までの経路 (ウェイポイント列、ピクセル座標) (#51)。
   * セル中心同士を結ぶ直交区間だけで構成される。空 = 目的地に到着済み。
   */
  path: { x: number; y: number }[]
  state: CharState
  /** 割当済みの便器 ID。 */
  assignedUrinalId: number | null
  /** 用を足す残り時間 (ms)。USING 状態でのみカウント。 */
  useTimeRemaining: number
  /** 用を足す合計時間 (ms)。spawnChar 時に useDuration と同じ値で初期化。残り時間バー計算用。 */
  useTimeDuration: number
  /**
   * 苛立ちゲージ (0〜100)。QUEUING 中に時間が経つほど増加。
   * 100 になるとミス扱いで強制退場。
   */
  anger: number
  /** 待機時の苛立ち上昇速度 (anger/ms)。タイプ別に異なる。 */
  angerRate: number
  /** 移動速度倍率 (1.0 = 標準)。 */
  speedMult: number
  /**
   * ミス扱いで退場したかどうか。
   * true = anger 満タン退場 or 行列パンク退場 → スコア加算なし。
   * false = 正常に用を足して退場 → スコア加算あり。
   */
  quitByMiss: boolean
}

// ---------------------------------------------------------------------------
// 心理スコアリングルール (#14)
// ---------------------------------------------------------------------------

/** ルール ID。 */
export type RuleId =
  | 'END_URINAL' // 端の便器を使用 (+)
  | 'NEIGHBOR_EMPTY' // 隣を1つ空けた (+)
  | 'NO_NEIGHBOR' // 隣が全員いない状態 (++)
  | 'SAME_COLUMN_TABOO' // 隣に人がいる (-)
  | 'FORCED_ADJACENT' // 両隣が埋まっていて選択肢なし (+-0: ペナルティなし)

/** 適用されたルールの記録。 */
export interface AppliedRule {
  ruleId: RuleId
  urinalId: number
  scoreDelta: number
  /** 短いラベル (Result 画面の集計行用)。 */
  shortLabel: string
  /** 日本語説明 (Result 画面用)。 */
  description: string
}

// ---------------------------------------------------------------------------
// ゲーム状態サマリ (#15 HUD / #17 Result)
// ---------------------------------------------------------------------------

export interface GameStats {
  /** 経過時間 (ms)。 */
  elapsed: number
  /** スコア合計。 */
  score: number
  /** ミス数 (anger 満タン退場 + 行列パンク)。 */
  misses: number
  /** 苛立ち最大値 (= max anger across all current chars)。 */
  maxAnger: number
  /** 適用されたルール履歴。 */
  appliedRules: AppliedRule[]
}

// ---------------------------------------------------------------------------
// ゲーム状態の集約 (#2)
// ---------------------------------------------------------------------------

/**
 * 1 回のプレイのゲーム状態をすべて集約した型 (#2)。
 *
 * PlayScene が個別フィールドに散らして持っていた状態は、この型の
 * 1 オブジェクトに集約する。描画オブジェクト (Graphics / Text 等) や
 * コールバック、SoundManager のような実行時リソースは含めない
 * (プレーンなデータだけ) ため、そのまま保持・受け渡しができ、
 * name-name 基盤との統合時はこの単位で状態を渡せる。
 *
 * `PlayScene.initWithState(state)` に任意の GameState を渡すと、
 * その状態からシーンを起動・再開できる。初期状態の生成は
 * `createInitialGameState()` (game/logic.ts) を使う。
 *
 * 注意 (in-place の変更・修復): GameState の各フィールドは型上は
 * 必須 (required) だが、`initWithState` は渡されたオブジェクトを
 * コピーせずそのまま保持し、派生値・蓄積値の欠けや不正を
 * そのオブジェクト上で直接修復 (mutate) することがある。具体的には:
 * - `spawnIntervalMs` が非有限 (non-finite) または 0 以下の場合、
 *   `difficulty` から導出した値で上書きする。
 * - `spawnAccum` が未設定 (nullish) の場合、0 を代入する (`??= 0`)。
 * - `gameEnded` が未設定 (nullish) の場合、false を代入する (`??= false`)。
 * したがって呼び出し側は、部分的に組み立てた途中状態を渡した場合に、
 * `initWithState` 後に渡したオブジェクト自体が上記の形で書き換わり
 * 得ることを前提としてよい (逆に、それ以外のフィールドは修復しない)。
 */
export interface GameState {
  /** 便器一覧 (配置・使用状態を含む)。 */
  urinals: Urinal[]
  /** 場にいるキャラ一覧。 */
  chars: Char[]
  /** スコア・経過時間などの集計。 */
  stats: GameStats
  /** 難易度。スポーン間隔と客タイプ抽選に使う。 */
  difficulty: Difficulty
  /** スポーン間隔 (ms)。通常は difficulty から導出される。 */
  spawnIntervalMs: number
  /** 次のスポーンまでの蓄積時間 (ms)。 */
  spawnAccum: number
  /** ゲームオーバー / 時間切れで終了済みかどうか。 */
  gameEnded: boolean
}

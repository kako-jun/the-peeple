/**
 * the-peeple ゲームロジック (Issues #11-#16, #18, #51)。
 *
 * 純粋関数として設計し、描画から完全分離する。
 * `updateGame(chars, urinals, stats, deltaMS)` が毎フレーム呼ばれる。
 * キャラの移動はグリッド (マス目) 沿いの直交経路のみ (DESIGN.md §4-0)。
 */
import type {
  Char,
  CharState,
  CharType,
  Difficulty,
  GameState,
  GameStats,
  Urinal,
} from './types'
import { evaluateAssignment } from './scoring'

// ---------------------------------------------------------------------------
// 定数
// ---------------------------------------------------------------------------

/** グリッドのセルサイズ (px) (#51)。セル中心は x・y ともこの倍数に置く。 */
export const CELL_SIZE = 40

/**
 * 基準移動速度 (セル/秒)。speedMult で倍率調整 (#51)。
 * ピクセル換算は 2 × 40 = 80px/秒で、グリッド化前の 0.08px/ms と一致する。
 */
export const BASE_WALK_SPEED_CELLS = 2

/** 退室完了と見なす X 座標 (画面左端のセル中心)。 */
export const EXIT_X = -320

/** NORMAL 難易度のスポーン間隔 (ms)。 */
export const SPAWN_INTERVAL_NORMAL = 3000

/** HARD 難易度のスポーン間隔 (ms)。 */
export const SPAWN_INTERVAL_HARD = 1800

/** 難易度に対応するスポーン間隔 (ms) を返す。 */
export function spawnIntervalForDifficulty(difficulty: Difficulty): number {
  return difficulty === 'HARD' ? SPAWN_INTERVAL_HARD : SPAWN_INTERVAL_NORMAL
}

/** 待機列が何人を超えたらミス (行列パンク) とするか。 */
export const QUEUE_MAX = 6

/** 中央待機列の X 座標 (PlayScene ローカル、中央原点ベース)。 */
export const QUEUE_X = 0

/** 中央待機列の先頭 Y 座標。 */
export const QUEUE_HEAD_Y = -40

/** 待機列の縦間隔 (px)。1 セル分。 */
export const QUEUE_SPACING = CELL_SIZE

/** 各客タイプのパラメータ。 */
const CHAR_PARAMS: Record<
  CharType,
  { angerRate: number; useDuration: [number, number]; speedMult: number }
> = {
  NORMAL: { angerRate: 0.004, useDuration: [5000, 10000], speedMult: 1.0 },
  RUSHER: { angerRate: 0.012, useDuration: [2000, 4000], speedMult: 1.8 },
  GROUP: { angerRate: 0.003, useDuration: [6000, 12000], speedMult: 0.9 },
  DRUNK: { angerRate: 0.006, useDuration: [8000, 14000], speedMult: 0.7 },
}

// ---------------------------------------------------------------------------
// ユーティリティ
// ---------------------------------------------------------------------------

/** セル座標 → セル中心のピクセル座標 (DESIGN.md §4-0)。 */
export function cellToPx(col: number, row: number): { x: number; y: number } {
  return { x: (col - 4) * CELL_SIZE, y: (row - 7) * CELL_SIZE }
}

/** ピクセル座標 → 最も近いセル座標。セル中心にある座標では正確に往復する。 */
export function pxToCell(x: number, y: number): { col: number; row: number } {
  return {
    col: Math.round(x / CELL_SIZE) + 4,
    row: Math.round(y / CELL_SIZE) + 7,
  }
}

/**
 * キャラの目的地を設定し、グリッド経路 (ウェイポイント列) を引き直す (#51)。
 * 経路規則は縦先・横後：まず目的地の行まで縦に進み、次に横に進む。
 * ウェイポイントは折れ点 (コーナー) のセル中心のみで、直線区間上の
 * 中間のセル中心は通過点として扱う (停止しない)。
 * 移動中に目的地が変わった場合は、現在向かっているウェイポイント
 * (現在の区間の終端) までは進み、そこから新しい目的地への経路にする。
 * destX / destY はセル中心の座標であること (呼び出し側で保証する)。
 */
export function setDestination(char: Char, destX: number, destY: number): void {
  char.targetX = destX
  char.targetY = destY
  // 経路の起点セル：移動中なら現在の先頭ウェイポイント、それ以外は現在地。
  const head = char.path[0]
  const start = head ? pxToCell(head.x, head.y) : pxToCell(char.x, char.y)
  const dest = pxToCell(destX, destY)
  const legs: { x: number; y: number }[] = []
  if (dest.row !== start.row) {
    legs.push(cellToPx(start.col, dest.row))
  }
  if (dest.col !== start.col) {
    legs.push(cellToPx(dest.col, dest.row))
  }
  char.path = head ? [head, ...legs] : legs
}

/**
 * キャラを経路 (ウェイポイント列) に沿って deltaMS 分だけ進める (#51)。
 * 移動はセルの中心同士を結ぶ直交区間だけを辿り、斜めには動かない。
 * セル中心間を滑らかにスライドし、1 フレームで複数セル分進む場合は
 * ウェイポイントを順に消化する。
 * 目的地に到着したら true を返す。
 */
function moveAlongPath(char: Char, deltaMS: number): boolean {
  let budget =
    ((BASE_WALK_SPEED_CELLS * CELL_SIZE) / 1000) * char.speedMult * deltaMS
  while (budget > 0 && char.path.length > 0) {
    const wp = char.path[0]
    const dx = wp.x - char.x
    const dy = wp.y - char.y
    // 経路区間は直交するので、進むべき距離はマンハッタン距離に等しい。
    const d = Math.abs(dx) + Math.abs(dy)
    if (d <= budget) {
      char.x = wp.x
      char.y = wp.y
      char.path.shift()
      budget -= d
      // 浮動小数の残差 (1e-13 px オーダー) が次の区間へ漏れて
      // 見かけ上の斜め移動にならないよう、微小な残量は捨てる。
      if (budget < 1e-9) budget = 0
    } else {
      char.x += Math.sign(dx) * budget
      char.y += Math.sign(dy) * budget
      budget = 0
    }
  }
  return char.path.length === 0
}

/**
 * 退室先を設定する。現在の行のまま左端の外まで進む (#51)。
 * 移動中なら現在の先頭ウェイポイントの行を保つ。
 */
function setExitDestination(char: Char): void {
  const head = char.path[0]
  setDestination(char, EXIT_X, head ? head.y : char.y)
}

/** 待機列の位置を計算する (index 番目のキャラの座標)。 */
export function queuePosition(index: number): { x: number; y: number } {
  return {
    x: QUEUE_X,
    y: QUEUE_HEAD_Y - index * QUEUE_SPACING,
  }
}

// ---------------------------------------------------------------------------
// ゲームループ
// ---------------------------------------------------------------------------

/**
 * ゲーム状態を 1 フレーム進める。
 * @returns 今フレームで発生したミス数 (行列パンク + anger 満タン退場)。
 */
export function updateGame(
  chars: Char[],
  urinals: Urinal[],
  stats: GameStats,
  deltaMS: number
): { scoreGain: number; missCount: number } {
  let scoreGain = 0
  let missCount = 0

  // 経過時間更新。
  stats.elapsed += deltaMS

  // 待機列インデックス (QUEUING キャラ順序維持)。
  const queueChars = chars.filter(c => c.state === 'QUEUING')

  // ENTERING キャラの目的地は「現在の待機列の末尾のマス」(#51)。
  // 列の長さが変わったら目的地を引き直す。同時に複数人が入場中の場合は
  // 入場順に末尾の後ろへ並ぶ。
  let enteringIdx = 0
  for (const char of chars) {
    if (char.state !== 'ENTERING') continue
    const pos = queuePosition(queueChars.length + enteringIdx)
    enteringIdx++
    if (char.targetX !== pos.x || char.targetY !== pos.y) {
      setDestination(char, pos.x, pos.y)
    }
  }

  for (const char of chars) {
    switch (char.state as CharState) {
      case 'ENTERING': {
        const arrived = moveAlongPath(char, deltaMS)
        if (arrived) {
          // 行列パンク判定。
          if (queueChars.length >= QUEUE_MAX) {
            // 行列に入れない → ミス扱いで即退場。
            missCount++
            char.quitByMiss = true
            char.state = 'LEAVING'
            setExitDestination(char)
          } else {
            // 目的地のマスがそのまま自分の待機位置になる。
            char.state = 'QUEUING'
            queueChars.push(char)
          }
        }
        break
      }
      case 'QUEUING': {
        moveAlongPath(char, deltaMS)
        // 苛立ちゲージ更新。
        char.anger = Math.min(100, char.anger + char.angerRate * deltaMS)
        if (char.anger >= 100) {
          // 怒って退場 → ミス。
          missCount++
          char.quitByMiss = true
          char.state = 'LEAVING'
          setExitDestination(char)
          // 便器の割当はない (QUEUING 中) ので解放不要。
        }
        break
      }
      case 'APPROACHING': {
        const arrived = moveAlongPath(char, deltaMS)
        if (arrived && char.assignedUrinalId !== null) {
          char.state = 'USING'
        }
        break
      }
      case 'USING': {
        char.useTimeRemaining -= deltaMS
        if (char.useTimeRemaining <= 0) {
          char.state = 'LEAVING'
          setExitDestination(char)
          // 便器を解放。
          if (char.assignedUrinalId !== null) {
            const u = urinals.find(u => u.id === char.assignedUrinalId)
            if (u) {
              u.state = 'EMPTY'
              u.occupantId = null
            }
            char.assignedUrinalId = null
          }
        }
        break
      }
      case 'LEAVING': {
        const exited = moveAlongPath(char, deltaMS)
        if (exited) {
          // 正常退室のみスコア加算 (anger 退場・パンク退場は scoreDelta なし)。
          if (!char.quitByMiss) {
            scoreGain++
          }
        }
        break
      }
    }
  }

  // 退室完了キャラを削除。
  for (let i = chars.length - 1; i >= 0; i--) {
    if (chars[i].state === 'LEAVING' && chars[i].x <= EXIT_X) {
      chars.splice(i, 1)
    }
  }

  // 待機列の目標座標を最新インデックスで更新。
  const updatedQueue = chars.filter(c => c.state === 'QUEUING')
  updatedQueue.forEach((c, i) => {
    const pos = queuePosition(i)
    if (c.targetX !== pos.x || c.targetY !== pos.y) {
      setDestination(c, pos.x, pos.y)
    }
  })

  // 苛立ち最大値を更新。
  stats.maxAnger = chars.reduce((max, c) => Math.max(max, c.anger), 0)

  // ミス数・スコアを stats に反映。
  stats.misses += missCount
  stats.score += scoreGain

  return { scoreGain, missCount }
}

// ---------------------------------------------------------------------------
// 便器割当 (#12 + #14)
// ---------------------------------------------------------------------------

/**
 * 指定便器にキャラを割り当て、心理スコアリングを実施する。
 * QUEUING 先頭のキャラを使用。
 * 割当できた場合 true を返す。
 */
export function assignToUrinal(
  chars: Char[],
  urinals: Urinal[],
  stats: GameStats,
  urinalId: number
): boolean {
  const urinal = urinals.find(u => u.id === urinalId)
  if (!urinal || urinal.state !== 'EMPTY') return false

  const queueChars = chars.filter(c => c.state === 'QUEUING')
  if (queueChars.length === 0) return false

  // DRUNK は最前列ではなくランダムに選ぶ。
  let char: Char
  const drunks = queueChars.filter(c => c.type === 'DRUNK')
  if (drunks.length > 0 && Math.random() < 0.5) {
    char = drunks[Math.floor(Math.random() * drunks.length)]
  } else {
    char = queueChars[0]
  }

  char.state = 'APPROACHING'
  char.assignedUrinalId = urinalId
  // 便器前 = 便器と同じ列の 1 セル上 (セル中心) (#51)。
  setDestination(char, urinal.x, urinal.y - CELL_SIZE)
  urinal.state = 'OCCUPIED'
  urinal.occupantId = char.id

  // 心理スコアリング。
  const { scoreDelta, rules } = evaluateAssignment(urinalId, urinals, char)
  stats.score += scoreDelta
  stats.appliedRules.push(...rules)

  return true
}

// ---------------------------------------------------------------------------
// 便器生成
// ---------------------------------------------------------------------------

/**
 * 便器4基を下部横並びで生成 (#51)。
 * 中心はグリッドのセル中心に置く：列は 1 セルおき (col 1 / 3 / 5 / 7)、
 * 行は従来の配置高さに最も近いセル中心へ揃える。
 */
export function createUrinals(viewH: number): Urinal[] {
  const count = 4
  const uW = 44
  const uH = 60
  const firstCol = 1
  const colStep = 2
  const rawY = viewH / 2 - 80 - uH / 2
  const y = Math.round(rawY / CELL_SIZE) * CELL_SIZE

  return Array.from({ length: count }, (_, i) => ({
    id: i,
    x: (firstCol + i * colStep - 4) * CELL_SIZE,
    y,
    width: uW,
    height: uH,
    state: 'EMPTY' as const,
    occupantId: null,
  }))
}

// ---------------------------------------------------------------------------
// キャラ生成 (#16 バリエーション)
// ---------------------------------------------------------------------------

/**
 * キャラ ID の連番カウンタ。
 * モジュールグローバルなミュータブル状態。
 * テスト時は各 describe ブロックの beforeEach で resetCharIdCounter() を呼ぶこと。
 */
let nextCharId = 0

/** 入口位置 (PlayScene ローカル、中央原点)。左上、セル col 0 / row 1 (#51)。 */
export const ENTRANCE_X = -160
export const ENTRANCE_Y = -240

/**
 * 経過時間に応じた客タイプ抽選 (時間経過でバリエーション増加)。
 * @param elapsedMs ゲーム経過時間 (ms)。
 */
function pickCharType(
  elapsedMs: number,
  difficulty: Difficulty = 'NORMAL'
): CharType {
  const r = Math.random()
  if (difficulty === 'HARD') {
    // HARD: 序盤から RUSHER/DRUNK が登場し、終盤は高確率。
    if (elapsedMs < 10000) {
      return r < 0.3 ? 'RUSHER' : 'NORMAL'
    } else if (elapsedMs < 25000) {
      if (r < 0.25) return 'RUSHER'
      if (r < 0.35) return 'DRUNK'
      return 'NORMAL'
    } else {
      if (r < 0.25) return 'RUSHER'
      if (r < 0.4) return 'GROUP'
      if (r < 0.55) return 'DRUNK'
      return 'NORMAL'
    }
  }
  // NORMAL。
  if (elapsedMs < 20000) {
    // 序盤: NORMAL のみ。
    return 'NORMAL'
  } else if (elapsedMs < 40000) {
    // 中盤: RUSHER 登場。
    return r < 0.25 ? 'RUSHER' : 'NORMAL'
  } else {
    // 終盤: 全バリエーション。
    if (r < 0.15) return 'RUSHER'
    if (r < 0.25) return 'GROUP'
    if (r < 0.35) return 'DRUNK'
    return 'NORMAL'
  }
}

/** 新規キャラを入口に生成。 */
export function spawnChar(
  elapsedMs: number = 0,
  difficulty: Difficulty = 'NORMAL'
): Char {
  const id = nextCharId++
  const type = pickCharType(elapsedMs, difficulty)
  const params = CHAR_PARAMS[type]
  const [dMin, dMax] = params.useDuration
  const useDuration = dMin + Math.random() * (dMax - dMin)
  return {
    id,
    type,
    x: ENTRANCE_X,
    y: ENTRANCE_Y,
    // 目的地は現在地 (入口) で初期化する。updateGame が毎フレーム
    // 待機列の末尾のマスへ引き直すので、初回フレームで経路が組まれる。
    targetX: ENTRANCE_X,
    targetY: ENTRANCE_Y,
    path: [],
    state: 'ENTERING',
    assignedUrinalId: null,
    useTimeRemaining: useDuration,
    useTimeDuration: useDuration,
    anger: 0,
    angerRate: params.angerRate,
    speedMult: params.speedMult,
    quitByMiss: false,
  }
}

/**
 * nextCharId をリセットする（テスト用）。
 * 各テストの beforeEach で呼ぶことで ID の連番をリセットし、テスト間の状態汚染を防ぐ。
 */
export function resetCharIdCounter(): void {
  nextCharId = 0
}

/** 初期 GameStats を生成。 */
export function createGameStats(): GameStats {
  return {
    elapsed: 0,
    score: 0,
    misses: 0,
    maxAnger: 0,
    appliedRules: [],
  }
}

/** PlayScene の論理高さ (px)。createUrinals のデフォルト用。 */
export const DEFAULT_VIEW_H = 960

/**
 * 初期 GameState を生成する (#2)。
 *
 * 呼び出すたびに新しい urinals / chars / stats を作るため、
 * 返り値をそのまま書き換えても他の GameState には影響しない。
 * 任意の途中状態から始めたい場合は、この返り値 (または同型の
 * オブジェクト) を書き換えて `PlayScene.initWithState()` に渡す。
 */
export function createInitialGameState(
  difficulty: Difficulty = 'NORMAL',
  viewH: number = DEFAULT_VIEW_H
): GameState {
  return {
    urinals: createUrinals(viewH),
    chars: [],
    stats: createGameStats(),
    difficulty,
    spawnIntervalMs: spawnIntervalForDifficulty(difficulty),
    spawnAccum: 0,
    gameEnded: false,
  }
}

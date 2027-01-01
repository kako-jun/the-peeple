/**
 * プレイ画面 (Issues #11-#16, #18)。
 *
 * ## レイアウト (640×960、PixiJS ローカル座標: 中央 = 0,0)
 *
 * - 左上 (-160, -240) に入口 (グリッド col 0 / row 1、#51)。
 * - キャラが入口 → 中央待機列 (0, -40) へグリッド沿いに歩く。
 * - プレイヤーが便器をタップ → 先頭キャラを誘導。
 * - 便器は下部に4基横並び。
 * - 上部に HUD (時間 / スコア / ミス / 苛立ちゲージ)。
 * - ミスが MAX_MISSES に達したらゲームオーバー。
 *
 * ## 客タイプ別の色
 * - NORMAL  : 水色系の青 (CHAR_NORMAL)
 * - RUSHER  : オレンジ、白背景に映える (CHAR_RUSHER)
 * - GROUP   : 緑 (CHAR_GROUP)
 * - DRUNK   : 紫 (CHAR_DRUNK)
 */
import { Container, Graphics, Text } from 'pixi.js'
import type { KeyboardCommand, KeyboardManager } from '../input/KeyboardManager'
import type { TouchManager } from '../input/TouchManager'
import {
  UI_TEXT_PRIMARY,
  UI_TEXT_DIM,
  UI_TEXT_ON_DARK,
  GLOSS_HIGHLIGHT,
  URINAL_BODY,
  URINAL_OCCUPIED,
  URINAL_EMPTY_BORDER,
  URINAL_TAP_LABEL,
  CHAR_NORMAL,
  CHAR_RUSHER,
  CHAR_GROUP,
  CHAR_DRUNK,
  CHAR_OUTLINE,
  CHAR_USING,
  CHAR_LEAVING,
  ANGER_LOW,
  ANGER_MID,
  ANGER_HIGH,
  ANGER_BG,
  ENTRANCE_COLOR,
  ENTRANCE_BORDER,
  QUEUE_LINE,
} from '../constants/colors'
import type { SoundManager } from '../audio/SoundManager'
import type {
  Char,
  CharType,
  Difficulty,
  GameState,
  GameStats,
  Urinal,
} from '../game/types'
import {
  spawnChar,
  updateGame,
  assignToUrinal,
  createInitialGameState,
  spawnIntervalForDifficulty,
  ENTRANCE_X,
  ENTRANCE_Y,
} from '../game/logic'
import { charTypeToLabel } from '../game/charTypeToLabel'

// ---------------------------------------------------------------------------
// 定数
// ---------------------------------------------------------------------------

const VIEW_H = 960

/**
 * スポーン間隔 (ms) は game/logic.ts が正本 (#2)。
 * 従来このモジュールから export していたため、互換のため再 export する。
 */
export { SPAWN_INTERVAL_NORMAL, SPAWN_INTERVAL_HARD } from '../game/logic'

/** ゲームオーバーになるミス数。 */
const MAX_MISSES = 5

/** ゲーム時間 (ms)。0 = 無制限。 */
const GAME_DURATION_MS = 90000 // 90秒

/** 入口アイコンのサイズ。 */
const ENTRANCE_W = 40
const ENTRANCE_H = 28

/** キャラ描画半径。 */
const CHAR_R = 10

/** 客タイプ別の色。 */
const CHAR_COLORS: Record<CharType, number> = {
  NORMAL: CHAR_NORMAL,
  RUSHER: CHAR_RUSHER,
  GROUP: CHAR_GROUP,
  DRUNK: CHAR_DRUNK,
}

// ---------------------------------------------------------------------------
// 内部型
// ---------------------------------------------------------------------------

interface UrinalEntry {
  id: number
  gfx: Graphics
  label: Text
  numLabel: Text
}

interface CharEntry {
  id: number
  gfx: Graphics
  angerBar: Graphics
  typeLabel: Text
  useTimeBar: Graphics
}

// ---------------------------------------------------------------------------
// PlayScene
// ---------------------------------------------------------------------------

export class PlayScene extends Container {
  /**
   * ゲーム状態の集約 (#2)。プレイ中の状態はすべてここに入る。
   * 描画オブジェクトやコールバックは状態に含めない (GameState 参照)。
   * コンストラクタ / restart() はどちらも initWithState() 経由で差し替える。
   * (コンストラクタ内で initWithState() が必ず代入するため `!` を付ける。)
   */
  private state!: GameState

  private readonly urinalGfxMap = new Map<number, UrinalEntry>()
  private readonly charGfxMap = new Map<number, CharEntry>()

  private readonly urinalLayer: Container
  private readonly charLayer: Container
  private readonly hudLayer: Container

  // HUD テキスト。
  private hudTimeText!: Text
  private hudScoreText!: Text
  private hudMissText!: Text
  private hudAngerBar!: Graphics
  private hudAngerLabel!: Text

  /** ゲームオーバー / 時間切れ時に呼ばれるコールバック。 */
  private onGameOver: ((stats: GameStats) => void) | null = null

  private readonly soundManager: SoundManager | null

  constructor(difficulty: Difficulty = 'NORMAL', soundManager?: SoundManager) {
    super()

    this.soundManager = soundManager ?? null

    this.urinalLayer = new Container()
    this.charLayer = new Container()
    this.hudLayer = new Container()
    this.addChild(this.urinalLayer)
    this.addChild(this.charLayer)
    this.addChild(this.hudLayer)

    this.buildEntrance()
    this.buildQueueMarker()
    this.buildHud()

    // 初期状態も restart() と同じ initWithState() 経路で入れる (#2)。
    this.initWithState(createInitialGameState(difficulty, VIEW_H))

    // BGM 開始。
    this.soundManager?.playBgm('bgm-play')
  }

  // -------------------------------------------------------------------------
  // 公開 API
  // -------------------------------------------------------------------------

  /**
   * 任意の GameState からシーンを起動・再開する (#2)。
   *
   * 渡された state をそのまま保持する (コピーしない) ため、呼び出し側は
   * getState() で同じオブジェクトを参照でき、update() の進行も見える。
   * 以前の状態のキャラ描画は破棄し、便器・キャラ・HUD の描画を
   * 新しい state に合わせて作り直す。onGameOver コールバックと
   * SoundManager はシーン側の持ち物なので引き継がれる。
   */
  initWithState(state: GameState): void {
    // 途中状態の受け渡しで欠けがちな派生値・蓄積値を補う。
    if (!Number.isFinite(state.spawnIntervalMs) || state.spawnIntervalMs <= 0) {
      state.spawnIntervalMs = spawnIntervalForDifficulty(state.difficulty)
    }
    state.spawnAccum ??= 0
    state.gameEnded ??= false

    this.state = state

    // 前の状態のキャラ描画を破棄する。
    for (const entry of this.charGfxMap.values()) {
      entry.gfx.destroy()
      entry.angerBar.destroy()
      entry.typeLabel.destroy()
      entry.useTimeBar.destroy()
    }
    this.charGfxMap.clear()

    // 便器描画を作り直す (基数・配置が state 側に従うように)。
    for (const entry of this.urinalGfxMap.values()) {
      this.urinalLayer.removeChild(entry.gfx)
      this.urinalLayer.removeChild(entry.label)
      this.urinalLayer.removeChild(entry.numLabel)
      entry.gfx.destroy()
      entry.label.destroy()
      entry.numLabel.destroy()
    }
    this.urinalGfxMap.clear()
    this.buildUrinalGraphics()

    // 描画同期。
    this.syncCharGraphics()
    for (const u of this.state.urinals) {
      this.redrawUrinal(u)
    }
    this.updateHud()
  }

  /**
   * 初期状態でやり直す (#2)。
   * コンストラクタと同じ initWithState() 経路を通るため、
   * シーンを破棄・再生成しなくても difficulty 変更を含め確実に反映される。
   */
  restart(difficulty?: Difficulty): void {
    this.initWithState(
      createInitialGameState(difficulty ?? this.state.difficulty, VIEW_H)
    )
    this.soundManager?.playBgm('bgm-play')
  }

  /** 現在の GameState を取得 (initWithState に渡したものと同一オブジェクト)。 */
  getState(): GameState {
    return this.state
  }

  /** 現在の難易度。 */
  getDifficulty(): Difficulty {
    return this.state.difficulty
  }

  /** 現在の難易度でのスポーン間隔 (ms)。テスト用。 */
  getSpawnIntervalMs(): number {
    return this.state.spawnIntervalMs
  }

  /** ゲームオーバー時に呼ぶコールバックを登録。 */
  setOnGameOver(cb: (stats: GameStats) => void): void {
    this.onGameOver = cb
  }

  /** 最終 stats を取得 (Result 画面用)。 */
  getStats(): GameStats {
    return this.state.stats
  }

  // -------------------------------------------------------------------------
  // 構築ヘルパー
  // -------------------------------------------------------------------------

  private buildUrinalGraphics(): void {
    for (const u of this.state.urinals) {
      const gfx = new Graphics()
      gfx.eventMode = 'static'
      gfx.cursor = 'pointer'
      gfx.on('pointerdown', () => {
        if (this.state.gameEnded) return
        const ok = assignToUrinal(
          this.state.chars,
          this.state.urinals,
          this.state.stats,
          u.id
        )
        if (ok) this.soundManager?.playSfx('sfx-assign')
      })
      this.urinalLayer.addChild(gfx)

      const label = new Text({
        text: '',
        style: {
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 10,
          fill: UI_TEXT_PRIMARY,
          align: 'center',
        },
      })
      label.anchor.set(0.5)
      this.urinalLayer.addChild(label)

      // 便器番号ラベル (常時表示)。
      const numLabel = new Text({
        text: String(u.id + 1),
        style: {
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 10,
          fill: UI_TEXT_DIM,
          align: 'center',
        },
      })
      numLabel.anchor.set(0.5)
      numLabel.x = u.x
      numLabel.y = u.y - u.height / 2 - 8
      this.urinalLayer.addChild(numLabel)

      this.urinalGfxMap.set(u.id, { id: u.id, gfx, label, numLabel })
      this.redrawUrinal(u)
    }
  }

  private redrawUrinal(u: Urinal): void {
    const entry = this.urinalGfxMap.get(u.id)
    if (!entry) return
    const { gfx, label } = entry

    const occupied = u.state === 'OCCUPIED'
    const color = occupied ? URINAL_OCCUPIED : URINAL_BODY
    const fillAlpha = occupied ? 0.9 : 0.95
    const strokeColor = occupied ? GLOSS_HIGHLIGHT : URINAL_EMPTY_BORDER
    const strokeAlpha = occupied ? 0.5 : 0.7

    gfx.clear()
    gfx
      .roundRect(u.x - u.width / 2, u.y - u.height / 2, u.width, u.height, 6)
      .fill({ color, alpha: fillAlpha })
      .stroke({ color: strokeColor, width: 1.5, alpha: strokeAlpha })

    label.x = u.x
    label.y = u.y + u.height / 2 + 10
    label.text = u.state === 'EMPTY' ? 'タップ' : ''
    label.style.fill = URINAL_TAP_LABEL
  }

  private buildEntrance(): void {
    const gfx = new Graphics()
    gfx
      .roundRect(
        ENTRANCE_X - ENTRANCE_W / 2,
        ENTRANCE_Y - ENTRANCE_H / 2,
        ENTRANCE_W,
        ENTRANCE_H,
        4
      )
      .fill({ color: ENTRANCE_COLOR, alpha: 0.9 })
      .stroke({ color: ENTRANCE_BORDER, width: 1, alpha: 0.6 })
    this.addChild(gfx)

    const label = new Text({
      text: '入口',
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 12,
        fill: UI_TEXT_ON_DARK,
        align: 'center',
      },
    })
    label.anchor.set(0.5)
    label.x = ENTRANCE_X
    label.y = ENTRANCE_Y
    this.addChild(label)
  }

  private buildQueueMarker(): void {
    const gfx = new Graphics()
    const x = 0
    // 待機列のマス範囲 (先頭 row 6 〜 末尾 row 1) に合わせる (#51)。
    const yTop = -240
    const yBottom = -40
    const dashLen = 6
    const dashGap = 8
    for (let y = yTop; y < yBottom; y += dashLen + dashGap) {
      gfx.moveTo(x, y).lineTo(x, Math.min(y + dashLen, yBottom))
      gfx.stroke({ color: QUEUE_LINE, width: 1, alpha: 0.4 })
    }
    this.addChild(gfx)

    const qLabel = new Text({
      text: '待機',
      style: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: 10,
        fill: UI_TEXT_DIM,
        align: 'center',
      },
    })
    qLabel.anchor.set(0.5)
    qLabel.x = 28
    qLabel.y = -140
    this.addChild(qLabel)
  }

  /** HUD: 画面上部に時間 / スコア / ミス + 苛立ちゲージ。 */
  private buildHud(): void {
    const TOP = -VIEW_H / 2 + 8
    const textStyle = {
      fontFamily: 'Inter, system-ui, sans-serif',
      fontSize: 14,
      fontWeight: '600' as const,
      fill: UI_TEXT_PRIMARY,
    }

    // 時間 (左)。
    this.hudTimeText = new Text({ text: '90s', style: textStyle })
    this.hudTimeText.anchor.set(0, 0)
    this.hudTimeText.x = -170
    this.hudTimeText.y = TOP
    this.hudLayer.addChild(this.hudTimeText)

    // スコア (中央)。
    this.hudScoreText = new Text({
      text: 'SCORE: 0',
      style: { ...textStyle, fontSize: 16 },
    })
    this.hudScoreText.anchor.set(0.5, 0)
    this.hudScoreText.x = 0
    this.hudScoreText.y = TOP
    this.hudLayer.addChild(this.hudScoreText)

    // ミス (右)。
    this.hudMissText = new Text({
      text: `MISS: 0/${MAX_MISSES}`,
      style: textStyle,
    })
    this.hudMissText.anchor.set(1, 0)
    this.hudMissText.x = 170
    this.hudMissText.y = TOP
    this.hudLayer.addChild(this.hudMissText)

    // 苛立ちゲージ背景。
    const bgBar = new Graphics()
    bgBar
      .roundRect(-80, TOP + 24, 160, 8, 4)
      .fill({ color: ANGER_BG, alpha: 0.8 })
    this.hudLayer.addChild(bgBar)

    // 苛立ちゲージ本体 (毎フレーム更新)。
    this.hudAngerBar = new Graphics()
    this.hudLayer.addChild(this.hudAngerBar)

    // 苛立ちラベル。
    this.hudAngerLabel = new Text({
      text: '苛立ち',
      style: { ...textStyle, fontSize: 10, fill: UI_TEXT_DIM },
    })
    this.hudAngerLabel.anchor.set(0, 0)
    this.hudAngerLabel.x = -80
    this.hudAngerLabel.y = TOP + 34
    this.hudLayer.addChild(this.hudAngerLabel)
  }

  private updateHud(): void {
    // 残り時間。
    const remaining = Math.max(0, GAME_DURATION_MS - this.state.stats.elapsed)
    const sec = Math.ceil(remaining / 1000)
    this.hudTimeText.text = `${sec}s`

    // スコア。
    this.hudScoreText.text = `SCORE: ${this.state.stats.score}`

    // ミス。
    this.hudMissText.text = `MISS: ${this.state.stats.misses}/${MAX_MISSES}`
    this.hudMissText.style.fill =
      this.state.stats.misses >= MAX_MISSES - 1 ? ANGER_HIGH : UI_TEXT_PRIMARY

    // 苛立ちゲージ。
    const angerRatio = Math.min(1, this.state.stats.maxAnger / 100)
    const barW = Math.round(160 * angerRatio)
    const angerColor =
      angerRatio > 0.8 ? ANGER_HIGH : angerRatio > 0.5 ? ANGER_MID : ANGER_LOW
    const TOP = -VIEW_H / 2 + 8
    this.hudAngerBar.clear()
    if (barW > 0) {
      this.hudAngerBar
        .roundRect(-80, TOP + 24, barW, 8, 4)
        .fill({ color: angerColor, alpha: 0.9 })
    }
  }

  // -------------------------------------------------------------------------
  // キャラ描画
  // -------------------------------------------------------------------------

  private getOrCreateCharEntry(char: Char): CharEntry {
    let entry = this.charGfxMap.get(char.id)
    if (!entry) {
      const gfx = new Graphics()
      const angerBar = new Graphics()
      const typeLabel = new Text({
        text: charTypeToLabel(char.type),
        style: {
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: 10,
          fontWeight: 'bold',
          fill: UI_TEXT_ON_DARK,
          align: 'center',
        },
      })
      typeLabel.anchor.set(0.5)
      const useTimeBar = new Graphics()
      this.charLayer.addChild(gfx)
      this.charLayer.addChild(angerBar)
      this.charLayer.addChild(typeLabel)
      this.charLayer.addChild(useTimeBar)
      entry = { id: char.id, gfx, angerBar, typeLabel, useTimeBar }
      this.charGfxMap.set(char.id, entry)
    }
    return entry
  }

  private syncCharGraphics(): void {
    const aliveIds = new Set(this.state.chars.map(c => c.id))

    for (const char of this.state.chars) {
      const entry = this.getOrCreateCharEntry(char)
      const { gfx, angerBar, typeLabel, useTimeBar } = entry

      // キャラ本体。
      const baseColor = CHAR_COLORS[char.type] ?? CHAR_NORMAL
      const color =
        char.state === 'USING'
          ? CHAR_USING
          : char.state === 'LEAVING'
            ? CHAR_LEAVING
            : baseColor
      gfx.clear()
      gfx
        .circle(char.x, char.y, CHAR_R)
        .fill({ color, alpha: 0.9 })
        .stroke({ color: CHAR_OUTLINE, width: 1.5, alpha: 0.7 })

      // 客タイプのイニシャルラベル (char.type は不変のため位置のみ更新)。
      // text は getOrCreateCharEntry で初回セット済み。
      typeLabel.x = char.x
      typeLabel.y = char.y

      // 苛立ちゲージ (キャラ頭上の小さいバー)。
      angerBar.clear()
      if (char.state === 'QUEUING' && char.anger > 0) {
        const barW = CHAR_R * 2
        const ratio = char.anger / 100
        const bColor =
          ratio > 0.8 ? ANGER_HIGH : ratio > 0.5 ? ANGER_MID : ANGER_LOW
        angerBar
          .rect(
            char.x - CHAR_R,
            char.y - CHAR_R - 5,
            Math.round(barW * ratio),
            3
          )
          .fill({ color: bColor, alpha: 0.9 })
      }

      // 残り使用時間バー (USING 状態のキャラ頭上)。
      useTimeBar.clear()
      if (char.state === 'USING' && char.useTimeDuration > 0) {
        const barW = CHAR_R * 2
        const ratio = Math.min(
          1,
          Math.max(0, char.useTimeRemaining / char.useTimeDuration)
        )
        const utColor =
          ratio > 0.5 ? ANGER_LOW : ratio > 0.3 ? ANGER_MID : ANGER_HIGH
        // バー背景。
        useTimeBar
          .rect(char.x - CHAR_R, char.y - CHAR_R - 12, barW, 3)
          .fill({ color: ANGER_BG, alpha: 0.8 })
        // バー本体。
        if (ratio > 0) {
          useTimeBar
            .rect(
              char.x - CHAR_R,
              char.y - CHAR_R - 12,
              Math.round(barW * ratio),
              3
            )
            .fill({ color: utColor, alpha: 0.9 })
        }
      }
    }

    // 退室済みキャラの gfx を削除。
    for (const [id, entry] of this.charGfxMap) {
      if (!aliveIds.has(id)) {
        entry.gfx.destroy()
        entry.angerBar.destroy()
        entry.typeLabel.destroy()
        entry.useTimeBar.destroy()
        this.charGfxMap.delete(id)
      }
    }
  }

  // -------------------------------------------------------------------------
  // 更新 (Ticker から呼ぶ)
  // -------------------------------------------------------------------------

  update(deltaMS: number): void {
    if (this.state.gameEnded) return

    // スポーン。
    this.state.spawnAccum += deltaMS
    if (this.state.spawnAccum >= this.state.spawnIntervalMs) {
      this.state.spawnAccum -= this.state.spawnIntervalMs
      this.state.chars.push(
        spawnChar(this.state.stats.elapsed, this.state.difficulty)
      )
    }

    // ゲームロジック更新。
    const prevMisses = this.state.stats.misses
    updateGame(this.state.chars, this.state.urinals, this.state.stats, deltaMS)
    if (this.state.stats.misses > prevMisses) {
      this.soundManager?.playSfx('sfx-miss')
    }

    // ゲームオーバー判定。
    const timeUp =
      GAME_DURATION_MS > 0 && this.state.stats.elapsed >= GAME_DURATION_MS
    const missOut = this.state.stats.misses >= MAX_MISSES
    if (timeUp || missOut) {
      this.state.gameEnded = true
      if (missOut) {
        this.soundManager?.playSfx('sfx-gameover')
      } else {
        this.soundManager?.playSfx('sfx-clear')
      }
      this.soundManager?.stopBgm(300)
      this.onGameOver?.(this.state.stats)
      // ゲームオーバー確定後は描画同期をスキップ（次フレームから early return）。
      return
    }

    // 描画同期。
    this.syncCharGraphics()
    for (const u of this.state.urinals) {
      this.redrawUrinal(u)
    }
    this.updateHud()
  }

  // -------------------------------------------------------------------------
  // 入力
  // -------------------------------------------------------------------------

  attachInputs(
    keyboard: KeyboardManager,
    _touch: TouchManager,
    onExit: () => void
  ): () => void {
    const handler = (cmd: KeyboardCommand): void => {
      if (cmd === 'cancel') {
        onExit()
      }
    }
    return keyboard.onCommand(handler)
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    super.destroy(options ?? { children: true })
  }
}

/**
 * PlayScene のユニットテスト (Issues #11, #12)。
 *
 * jsdom 環境では PixiJS Graphics が動かないため、
 * `attachInputs` のコマンドハンドリングのみ検証する。
 * ゲームロジック自体は src/game/logic.test.ts で検証する。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  PlayScene,
  SPAWN_INTERVAL_NORMAL,
  SPAWN_INTERVAL_HARD,
} from './PlayScene'
import { KeyboardManager } from '../input/KeyboardManager'
import { TouchManager } from '../input/TouchManager'
import {
  createInitialGameState,
  resetCharIdCounter,
  spawnChar,
} from '../game/logic'

describe('PlayScene', () => {
  let keyboard: KeyboardManager
  let touch: TouchManager
  let scene: PlayScene
  let unsub: () => void
  let onExit: ReturnType<typeof vi.fn>

  beforeEach(() => {
    keyboard = new KeyboardManager()
    keyboard.attach(window)
    touch = new TouchManager()
    scene = new PlayScene()
    onExit = vi.fn()
    unsub = scene.attachInputs(keyboard, touch, onExit)
  })

  afterEach(() => {
    unsub()
    keyboard.detach()
    try {
      scene.destroy()
    } catch {
      /* jsdom では destroy が throws することがある */
    }
  })

  function fire(key: string): void {
    const ev = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
    })
    window.dispatchEvent(ev)
  }

  it('Escape (cancel) で onExit が発火する', () => {
    fire('Escape')
    expect(onExit).toHaveBeenCalledTimes(1)
  })

  it('cancel 以外のコマンドでは onExit は発火しない', () => {
    fire('Enter')
    fire(' ')
    fire('ArrowLeft')
    fire('ArrowRight')
    fire('1')
    expect(onExit).not.toHaveBeenCalled()
  })

  it('attachInputs の戻り値で unsubscribe できる', () => {
    unsub()
    fire('Escape')
    expect(onExit).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// PlayScene - Difficulty (#18)
// ---------------------------------------------------------------------------
describe('PlayScene - Difficulty', () => {
  it('NORMAL 難易度で生成できる', () => {
    const scene = new PlayScene('NORMAL')
    expect(scene).toBeTruthy()
    try {
      scene.destroy()
    } catch {
      /* jsdom */
    }
  })

  it('HARD 難易度で生成できる', () => {
    const scene = new PlayScene('HARD')
    expect(scene).toBeTruthy()
    try {
      scene.destroy()
    } catch {
      /* jsdom */
    }
  })

  it('引数省略時は NORMAL 扱い (デフォルト値)', () => {
    const scene = new PlayScene()
    expect(scene).toBeTruthy()
    try {
      scene.destroy()
    } catch {
      /* jsdom */
    }
  })

  it('NORMAL は SPAWN_INTERVAL_NORMAL (3000ms) を使う', () => {
    const scene = new PlayScene('NORMAL')
    expect(scene.getSpawnIntervalMs()).toBe(SPAWN_INTERVAL_NORMAL)
    try {
      scene.destroy()
    } catch {
      /* jsdom */
    }
  })

  it('HARD は SPAWN_INTERVAL_HARD (1800ms) を使う', () => {
    const scene = new PlayScene('HARD')
    expect(scene.getSpawnIntervalMs()).toBe(SPAWN_INTERVAL_HARD)
    try {
      scene.destroy()
    } catch {
      /* jsdom */
    }
  })
})

// ---------------------------------------------------------------------------
// PlayScene - GameState / initWithState (#2)
// 完了条件はテスト本数ではなく「任意 state からシーンが起動・再開できる」
// ことの機械的証明。ここでは途中状態を組み立てて initWithState に渡し、
// その状態から update() でゲームが続行できることを直接検証する。
// ---------------------------------------------------------------------------
describe('PlayScene - GameState / initWithState (#2)', () => {
  beforeEach(() => resetCharIdCounter())

  function destroyQuietly(scene: PlayScene): void {
    try {
      scene.destroy()
    } catch {
      /* jsdom */
    }
  }

  it('コンストラクタは initWithState 経路で初期 GameState を持つ', () => {
    const scene = new PlayScene('HARD')
    const state = scene.getState()
    expect(state.difficulty).toBe('HARD')
    expect(state.spawnIntervalMs).toBe(SPAWN_INTERVAL_HARD)
    expect(state.urinals).toHaveLength(4)
    expect(state.chars).toEqual([])
    expect(state.stats.score).toBe(0)
    expect(state.gameEnded).toBe(false)
    expect(scene.getStats()).toBe(state.stats)
    destroyQuietly(scene)
  })

  it('initWithState(state) で任意の途中状態から起動できる', () => {
    const scene = new PlayScene('NORMAL')

    // 途中状態を組み立てる: 経過 45 秒・スコア 1234・ミス 2、
    // 待機中のキャラ 1 人、便器 1 基が使用中。
    const state = createInitialGameState('HARD')
    state.stats.elapsed = 45000
    state.stats.score = 1234
    state.stats.misses = 2
    const char = spawnChar(45000, 'HARD')
    char.state = 'QUEUING'
    char.x = 0
    char.y = -40
    state.chars.push(char)
    state.urinals[1].state = 'OCCUPIED'
    state.urinals[1].occupantId = char.id

    scene.initWithState(state)

    // 渡した state がそのままシーンの状態になる (コピーで化けない)。
    expect(scene.getState()).toBe(state)
    expect(scene.getStats().score).toBe(1234)
    expect(scene.getStats().misses).toBe(2)
    expect(scene.getDifficulty()).toBe('HARD')
    expect(scene.getSpawnIntervalMs()).toBe(SPAWN_INTERVAL_HARD)

    // その途中状態のまま update() で続行できることも直接検証する:
    // 既存キャラと使用中の便器が進み / 生き残り、経過時間は
    // 初期値からではなく 45000 の続きから進む。
    const angerBefore = char.anger
    scene.update(100)
    expect(scene.getStats().elapsed).toBe(45100)
    expect(scene.getStats().score).toBe(1234)
    expect(scene.getStats().misses).toBe(2)
    expect(state.chars).toContain(char)
    expect(char.state).toBe('QUEUING')
    expect(char.anger).toBeGreaterThan(angerBefore)
    expect(state.urinals[1].state).toBe('OCCUPIED')
    expect(state.urinals[1].occupantId).toBe(char.id)
    destroyQuietly(scene)
  })

  it('initWithState で渡した状態から update() で再開できる', () => {
    const scene = new PlayScene('NORMAL')
    const state = createInitialGameState('NORMAL')
    state.stats.elapsed = 45000
    state.stats.score = 100
    scene.initWithState(state)

    scene.update(100)
    // 初期値 (0) からではなく、渡した elapsed (45000) の続きから進む。
    expect(scene.getStats().elapsed).toBe(45100)
    expect(scene.getStats().score).toBe(100)

    // スポーン蓄積も state 側の値から続き、間隔を超えるとキャラが増える。
    state.spawnAccum = state.spawnIntervalMs - 50
    scene.update(100)
    expect(state.chars.length).toBeGreaterThanOrEqual(1)
    destroyQuietly(scene)
  })

  it('gameEnded=true の state では update() が進まない', () => {
    const scene = new PlayScene('NORMAL')
    const state = createInitialGameState('NORMAL')
    state.stats.elapsed = 90000
    state.gameEnded = true
    scene.initWithState(state)

    scene.update(100)
    expect(scene.getStats().elapsed).toBe(90000)
    destroyQuietly(scene)
  })

  it('restart() は initWithState 経路で初期状態に戻り、難易度を引き継ぐ', () => {
    const scene = new PlayScene('NORMAL')
    const state = createInitialGameState('HARD')
    state.stats.score = 500
    state.chars.push(spawnChar())
    scene.initWithState(state)

    scene.restart()
    expect(scene.getState()).not.toBe(state)
    expect(scene.getStats().score).toBe(0)
    expect(scene.getState().chars).toEqual([])
    expect(scene.getDifficulty()).toBe('HARD')
    expect(scene.getSpawnIntervalMs()).toBe(SPAWN_INTERVAL_HARD)

    scene.restart('NORMAL')
    expect(scene.getDifficulty()).toBe('NORMAL')
    expect(scene.getSpawnIntervalMs()).toBe(SPAWN_INTERVAL_NORMAL)
    destroyQuietly(scene)
  })
})

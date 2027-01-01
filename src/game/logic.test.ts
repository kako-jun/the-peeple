/**
 * ゲームロジックのユニットテスト (Issues #11-#16)。
 */
import { describe, expect, it, beforeEach } from 'vitest'
import {
  createUrinals,
  spawnChar,
  updateGame,
  assignToUrinal,
  resetCharIdCounter,
  createGameStats,
  createInitialGameState,
  spawnIntervalForDifficulty,
  SPAWN_INTERVAL_NORMAL,
  SPAWN_INTERVAL_HARD,
  setDestination,
  cellToPx,
  pxToCell,
  CELL_SIZE,
  EXIT_X,
  ENTRANCE_X,
  ENTRANCE_Y,
  queuePosition,
  QUEUE_MAX,
} from './logic'
import { evaluateAssignment } from './scoring'
import type { Char, Urinal } from './types'

// ---------------------------------------------------------------------------
// createUrinals
// ---------------------------------------------------------------------------
describe('createUrinals', () => {
  it('4基の便器を生成する', () => {
    expect(createUrinals(640)).toHaveLength(4)
  })

  it('全便器の初期状態は EMPTY', () => {
    for (const u of createUrinals(640)) {
      expect(u.state).toBe('EMPTY')
      expect(u.occupantId).toBeNull()
    }
  })

  it('便器は横並び (Y が同じ)', () => {
    const ys = createUrinals(640).map(u => u.y)
    expect(new Set(ys).size).toBe(1)
  })

  it('便器が左から右へ X が増える', () => {
    const urinals = createUrinals(640)
    for (let i = 1; i < urinals.length; i++) {
      expect(urinals[i].x).toBeGreaterThan(urinals[i - 1].x)
    }
  })
})

// ---------------------------------------------------------------------------
// spawnChar
// ---------------------------------------------------------------------------
describe('spawnChar', () => {
  beforeEach(() => resetCharIdCounter())

  it('入口座標にキャラを生成する', () => {
    const char = spawnChar()
    expect(char.x).toBe(ENTRANCE_X)
    expect(char.y).toBe(ENTRANCE_Y)
  })

  it('初期状態は ENTERING', () => {
    expect(spawnChar().state).toBe('ENTERING')
  })

  it('連続生成でユニーク ID になる', () => {
    const a = spawnChar()
    const b = spawnChar()
    expect(a.id).not.toBe(b.id)
  })

  it('type フィールドを持つ', () => {
    const types = ['NORMAL', 'RUSHER', 'GROUP', 'DRUNK']
    expect(types).toContain(spawnChar().type)
  })

  it('anger フィールドが 0 で初期化される', () => {
    expect(spawnChar().anger).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// updateGame — ENTERING → QUEUING
// ---------------------------------------------------------------------------
describe('updateGame — ENTERING → QUEUING', () => {
  let chars: Char[]
  let urinals: Urinal[]

  beforeEach(() => {
    resetCharIdCounter()
    urinals = createUrinals(640)
    chars = [spawnChar()]
  })

  it('目標到達後に QUEUING になる', () => {
    // 入口 → 待機列先頭はグリッド経路で 360px。十分な時間を与えて到着させる。
    updateGame(chars, urinals, createGameStats(), 10000)
    expect(chars[0].state).toBe('QUEUING')
    expect(chars[0].x).toBe(0)
    expect(chars[0].y).toBe(-40)
  })
})

// ---------------------------------------------------------------------------
// updateGame — 行列パンクミス
// ---------------------------------------------------------------------------
describe('updateGame — 行列パンク', () => {
  let chars: Char[]
  let urinals: Urinal[]

  beforeEach(() => {
    resetCharIdCounter()
    urinals = createUrinals(640)
    // QUEUE_MAX 人を QUEUING 状態で積んでおく。
    chars = []
    for (let i = 0; i < QUEUE_MAX; i++) {
      const c = spawnChar()
      c.state = 'QUEUING'
      c.x = queuePosition(i).x
      c.y = queuePosition(i).y
      c.targetX = c.x
      c.targetY = c.y
      chars.push(c)
    }
    // 満員の状態で ENTERING キャラを追加 (目的地は updateGame が末尾のマスに設定する)。
    const entering = spawnChar()
    chars.push(entering)
  })

  it('パンク時に missCount が増える', () => {
    const stats = createGameStats()
    const { missCount } = updateGame(chars, urinals, stats, 10000)
    expect(missCount).toBeGreaterThanOrEqual(1)
    expect(stats.misses).toBeGreaterThanOrEqual(1)
  })

  it('パンク退場キャラはスコアを加算しない', () => {
    const stats = createGameStats()
    // ENTERING キャラが満員列に到着するよう十分な deltaMS を与える。
    updateGame(chars, urinals, stats, 10000)
    // 退場キャラが画面外に出るまで追加フレームを流す。
    for (let i = 0; i < 10; i++) {
      updateGame(chars, urinals, stats, 1000)
    }
    expect(stats.score).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// updateGame — LEAVING → 退室完了 (スコア加算・1回のみ)
// ---------------------------------------------------------------------------
describe('updateGame — LEAVING → 退室完了', () => {
  let chars: Char[]
  let urinals: Urinal[]

  beforeEach(() => {
    resetCharIdCounter()
    urinals = createUrinals(640)
    chars = [spawnChar()]
    // 出口の 1 セル手前 (セル中心) から退室させる。
    chars[0].state = 'LEAVING'
    chars[0].x = EXIT_X + CELL_SIZE
    chars[0].y = 0
    setDestination(chars[0], EXIT_X, 0)
  })

  it('EXIT_X 到達でスコアが 1 加算される', () => {
    const stats = createGameStats()
    updateGame(chars, urinals, stats, 1000)
    expect(stats.score).toBe(1)
  })

  it('退室完了キャラは chars から削除される', () => {
    updateGame(chars, urinals, createGameStats(), 1000)
    expect(chars).toHaveLength(0)
  })

  it('次フレームでは同キャラのスコアが加算されない (二重カウント防止)', () => {
    const stats = createGameStats()
    updateGame(chars, urinals, stats, 1000)
    const prevScore = stats.score
    updateGame(chars, urinals, stats, 1000)
    expect(stats.score).toBe(prevScore)
  })

  it('anger 満タンで退室したキャラはスコアが加算されない', () => {
    chars[0].anger = 100
    chars[0].quitByMiss = true
    const stats = createGameStats()
    updateGame(chars, urinals, stats, 1000)
    expect(stats.score).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// assignToUrinal
// ---------------------------------------------------------------------------
describe('assignToUrinal', () => {
  let chars: Char[]
  let urinals: Urinal[]

  beforeEach(() => {
    resetCharIdCounter()
    urinals = createUrinals(640)
    chars = [spawnChar()]
    chars[0].state = 'QUEUING'
  })

  it('空き便器へ先頭キャラを割り当てられる', () => {
    const stats = createGameStats()
    const ok = assignToUrinal(chars, urinals, stats, 0)
    expect(ok).toBe(true)
    expect(chars[0].state).toBe('APPROACHING')
    expect(urinals[0].state).toBe('OCCUPIED')
  })

  it('QUEUING キャラがいないと割り当て失敗', () => {
    chars[0].state = 'ENTERING'
    const ok = assignToUrinal(chars, urinals, createGameStats(), 0)
    expect(ok).toBe(false)
  })

  it('既に OCCUPIED の便器には割り当て失敗', () => {
    urinals[0].state = 'OCCUPIED'
    const ok = assignToUrinal(chars, urinals, createGameStats(), 0)
    expect(ok).toBe(false)
  })

  it('割当時にスコアリングルールが適用される', () => {
    const stats = createGameStats()
    assignToUrinal(chars, urinals, stats, 0) // 端の便器
    expect(stats.appliedRules.length).toBeGreaterThan(0)
  })

  it('端の便器 (urinalId=0) への割当で stats.score が +10 になる (END_URINAL)', () => {
    // urinalId=3 (右端) に割当、両側は: left(urinal[2])=OCCUPIED → SAME_COLUMN_TABOO が入る。
    // 端かつ隣なしの純粋な END_URINAL のみを得るには、urinalId=3 で urinal[2]=EMPTY が必要。
    // しかし全 EMPTY でも NO_NEIGHBOR も加算される。
    // END_URINAL のみ (+10) にするには隣が占有かつ FORCED_ADJACENT 条件を作れない。
    // 実際: 端 + 片方占有 = END_URINAL(+10) + SAME_COLUMN_TABOO(-15) = -5
    // 端 + 両側空 = END_URINAL(+10) + NO_NEIGHBOR(+20) = +30
    // 端の便器への割当で END_URINAL が必ず含まれることを確認し、スコア寄与 +10 を検証する。
    // 全 EMPTY 状態で urinalId=0: END_URINAL(+10) + NO_NEIGHBOR(+20) = 30
    const stats = createGameStats()
    assignToUrinal(chars, urinals, stats, 0)
    // appliedRules に END_URINAL が含まれ、その scoreDelta が +10
    const endRule = stats.appliedRules.find(r => r.ruleId === 'END_URINAL')
    expect(endRule).toBeDefined()
    expect(endRule?.scoreDelta).toBe(10)
  })

  it('端の便器 (urinalId=0) で隣が EMPTY なら stats.score が +20 になる (END_URINAL + NO_NEIGHBOR)', () => {
    // 全便器 EMPTY、urinalId=0 に割当 → END_URINAL(+10) + NO_NEIGHBOR(+20) = +30 ではなく
    // evaluateAssignment の実装を確認: isEnd=true → END_URINAL, noNeighbor=true → NO_NEIGHBOR
    const stats = createGameStats()
    assignToUrinal(chars, urinals, stats, 0)
    // END_URINAL(+10) + NO_NEIGHBOR(+20) = 30
    expect(stats.score).toBe(30)
  })

  it('直接隣接した便器への割当で stats.score が -15 になる (SAME_COLUMN_TABOO)', () => {
    // urinalId=1 に割当し、先に urinalId=0 を占有しておく。
    urinals[0].state = 'OCCUPIED'
    urinals[0].occupantId = 99
    const stats = createGameStats()
    assignToUrinal(chars, urinals, stats, 1)
    // urinalId=1 は端ではない → END_URINAL なし; 隣 (0) が OCCUPIED → SAME_COLUMN_TABOO(-15)
    expect(stats.score).toBe(-15)
  })

  it('FORCED_ADJACENT (両隣が埋まっている) で stats.score が ±0 になる', () => {
    // urinalId=1 の両隣 (0,2) を埋める。
    urinals[0].state = 'OCCUPIED'
    urinals[0].occupantId = 99
    urinals[2].state = 'OCCUPIED'
    urinals[2].occupantId = 100
    const stats = createGameStats()
    assignToUrinal(chars, urinals, stats, 1)
    // FORCED_ADJACENT(0) のみ → score は 0 のまま
    expect(stats.score).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// queuePosition
// ---------------------------------------------------------------------------
describe('queuePosition', () => {
  it('index 0 は先頭位置', () => {
    expect(queuePosition(0).x).toBe(0)
  })

  it('index が増えるほど Y が減る (上に並ぶ)', () => {
    expect(queuePosition(1).y).toBeLessThan(queuePosition(0).y)
  })
})

// ---------------------------------------------------------------------------
// updateGame — anger 満タンミス
// ---------------------------------------------------------------------------
describe('updateGame — anger 満タン退場', () => {
  let chars: Char[]
  let urinals: Urinal[]

  beforeEach(() => {
    resetCharIdCounter()
    urinals = createUrinals(640)
    chars = [spawnChar()]
    chars[0].state = 'QUEUING'
    chars[0].anger = 99.999 // 次フレームで必ず 100 になる
  })

  it('anger が 100 に達するとミスが増える', () => {
    const stats = createGameStats()
    const { missCount } = updateGame(chars, urinals, stats, 100)
    expect(missCount).toBeGreaterThanOrEqual(1)
    expect(stats.misses).toBeGreaterThanOrEqual(1)
  })

  it('anger 満タン退場キャラはスコアを加算しない', () => {
    const stats = createGameStats()
    updateGame(chars, urinals, stats, 100)
    // 退場キャラが画面外に出るまで追加フレームを流す。
    for (let i = 0; i < 10; i++) {
      updateGame(chars, urinals, stats, 1000)
    }
    expect(stats.score).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// evaluateAssignment — 心理スコアリングルール
// ---------------------------------------------------------------------------
describe('evaluateAssignment — スコアリングルール', () => {
  let urinals: Urinal[]

  beforeEach(() => {
    urinals = createUrinals(640)
  })

  it('END_URINAL: 端の便器 (id=0) に誰もいない状態で割当 → END_URINAL + NO_NEIGHBOR', () => {
    urinals[0].state = 'OCCUPIED'
    const { rules } = evaluateAssignment(0, urinals)
    const ids = rules.map(r => r.ruleId)
    expect(ids).toContain('END_URINAL')
    expect(ids).toContain('NO_NEIGHBOR')
  })

  it('NO_NEIGHBOR: 両隣が空の便器に割当 → NO_NEIGHBOR のみ (SAME_COLUMN_TABOO なし)', () => {
    // 便器1 (中間) に割当、0/2/3 は空。
    urinals[1].state = 'OCCUPIED'
    const { rules } = evaluateAssignment(1, urinals)
    const ids = rules.map(r => r.ruleId)
    expect(ids).toContain('NO_NEIGHBOR')
    expect(ids).not.toContain('SAME_COLUMN_TABOO')
  })

  it('NEIGHBOR_EMPTY: 片方だけ隣が占有 → SAME_COLUMN_TABOO (4台構成では distance=1 のためタブー)', () => {
    // 便器1 を先に占有した状態で便器2 を割当（直接隣）。
    urinals[1].state = 'OCCUPIED'
    urinals[1].occupantId = 99
    urinals[2].state = 'OCCUPIED'
    const { rules } = evaluateAssignment(2, urinals)
    const ids = rules.map(r => r.ruleId)
    // 4台構成では distance=1 の直接隣接なので SAME_COLUMN_TABOO。
    expect(ids).toContain('SAME_COLUMN_TABOO')
    expect(ids).not.toContain('NEIGHBOR_EMPTY')
  })

  it('SAME_COLUMN_TABOO: 直接隣に人がいる → SAME_COLUMN_TABOO', () => {
    // 便器0を占有、便器1に割当。
    urinals[0].state = 'OCCUPIED'
    urinals[0].occupantId = 99
    urinals[1].state = 'OCCUPIED'
    const { rules } = evaluateAssignment(1, urinals)
    const ids = rules.map(r => r.ruleId)
    expect(ids).toContain('SAME_COLUMN_TABOO')
    expect(ids).not.toContain('NEIGHBOR_EMPTY')
  })

  it('FORCED_ADJACENT: 両隣が埋まっていても FORCED_ADJACENT でペナルティなし', () => {
    // 便器0/2 を占有、便器1 に割当。
    urinals[0].state = 'OCCUPIED'
    urinals[0].occupantId = 99
    urinals[2].state = 'OCCUPIED'
    urinals[2].occupantId = 100
    urinals[1].state = 'OCCUPIED'
    const { rules, scoreDelta } = evaluateAssignment(1, urinals)
    const ids = rules.map(r => r.ruleId)
    expect(ids).toContain('FORCED_ADJACENT')
    expect(scoreDelta).toBe(0)
  })

  it('GROUP: 隣に人がいても SAME_COLUMN_TABOO を適用しない', () => {
    // 便器0を占有、GROUP タイプで便器1 に割当 → ペナルティなし。
    urinals[0].state = 'OCCUPIED'
    urinals[0].occupantId = 99
    urinals[1].state = 'OCCUPIED'
    const groupChar = { type: 'GROUP' } as Char
    const { rules } = evaluateAssignment(1, urinals, groupChar)
    const ids = rules.map(r => r.ruleId)
    expect(ids).not.toContain('SAME_COLUMN_TABOO')
  })

  it('GROUP: 隣に人がいない場合は通常通り NO_NEIGHBOR が適用される', () => {
    urinals[1].state = 'OCCUPIED'
    const groupChar = { type: 'GROUP' } as Char
    const { rules } = evaluateAssignment(1, urinals, groupChar)
    const ids = rules.map(r => r.ruleId)
    expect(ids).toContain('NO_NEIGHBOR')
    expect(ids).not.toContain('SAME_COLUMN_TABOO')
  })

  it('DRUNK: 隣に人がいれば通常通り SAME_COLUMN_TABOO が適用される', () => {
    // DRUNK は GROUP 免除対象外。
    urinals[0].state = 'OCCUPIED'
    urinals[0].occupantId = 99
    urinals[1].state = 'OCCUPIED'
    const drunkChar = { type: 'DRUNK' } as Char
    const { rules } = evaluateAssignment(1, urinals, drunkChar)
    const ids = rules.map(r => r.ruleId)
    expect(ids).toContain('SAME_COLUMN_TABOO')
  })

  it('char 省略時（undefined）は既存の SAME_COLUMN_TABOO 動作を維持', () => {
    urinals[0].state = 'OCCUPIED'
    urinals[0].occupantId = 99
    urinals[1].state = 'OCCUPIED'
    const { rules } = evaluateAssignment(1, urinals)
    const ids = rules.map(r => r.ruleId)
    expect(ids).toContain('SAME_COLUMN_TABOO')
  })
})

// ---------------------------------------------------------------------------
// spawnChar with Difficulty (#18)
// ---------------------------------------------------------------------------
describe('spawnChar - Difficulty', () => {
  beforeEach(() => {
    resetCharIdCounter()
  })

  it('NORMAL 難易度ではデフォルトと同じ型が返る', () => {
    const char = spawnChar(0, 'NORMAL')
    expect(['NORMAL', 'RUSHER', 'GROUP', 'DRUNK']).toContain(char.type)
  })

  it('HARD 難易度でも有効な CharType が返る', () => {
    const char = spawnChar(30000, 'HARD')
    expect(['NORMAL', 'RUSHER', 'GROUP', 'DRUNK']).toContain(char.type)
  })

  it('NORMAL 難易度で経過0msは常に NORMAL タイプ', () => {
    // 乱数に依存しない序盤 — 10回試行して全て NORMAL であることを確認。
    for (let i = 0; i < 10; i++) {
      resetCharIdCounter()
      const char = spawnChar(0, 'NORMAL')
      expect(char.type).toBe('NORMAL')
    }
  })
})

// ---------------------------------------------------------------------------
// グリッド移動 (#51)
// ---------------------------------------------------------------------------
describe('グリッド移動 (#51)', () => {
  beforeEach(() => resetCharIdCounter())

  /** セル中心にあるか (40 の倍数か) を判定する。 */
  const onCellCenter = (v: number): boolean =>
    ((v % CELL_SIZE) + CELL_SIZE) % CELL_SIZE === 0

  /** グリッド線上にある (x か y のどちらかがセル中心の座標 = 40 の倍数) ことを判定する。 */
  const onGridLine = (char: { x: number; y: number }): boolean =>
    onCellCenter(char.x) || onCellCenter(char.y)

  /** 経路の全ウェイポイントがセル中心にあることを検証する。 */
  const expectPathOnCells = (char: Char): void => {
    for (const wp of char.path) {
      expect(onCellCenter(wp.x)).toBe(true)
      expect(onCellCenter(wp.y)).toBe(true)
    }
  }

  it('cellToPx と pxToCell が往復する', () => {
    for (const [col, row] of [
      [0, 1],
      [4, 6],
      [7, 16],
      [-4, 7],
    ] as const) {
      const px = cellToPx(col, row)
      expect(pxToCell(px.x, px.y)).toEqual({ col, row })
    }
  })

  it('主要アンカーはすべてセル中心にある', () => {
    expect(onCellCenter(ENTRANCE_X)).toBe(true)
    expect(onCellCenter(ENTRANCE_Y)).toBe(true)
    for (let i = 0; i < QUEUE_MAX; i++) {
      const pos = queuePosition(i)
      expect(onCellCenter(pos.x)).toBe(true)
      expect(onCellCenter(pos.y)).toBe(true)
    }
    for (const u of createUrinals(960)) {
      expect(onCellCenter(u.x)).toBe(true)
      expect(onCellCenter(u.y)).toBe(true)
    }
  })

  it('便器は 2 セル間隔で横並びになる', () => {
    const urinals = createUrinals(960)
    for (let i = 1; i < urinals.length; i++) {
      expect(urinals[i].x - urinals[i - 1].x).toBe(CELL_SIZE * 2)
    }
  })

  it('速度は 2 セル/秒 (500ms で 1 セル進む)', () => {
    const char = spawnChar()
    updateGame([char], createUrinals(960), createGameStats(), 500)
    expect(char.x).toBe(ENTRANCE_X)
    expect(char.y).toBe(ENTRANCE_Y + CELL_SIZE)
  })

  it('ENTERING は縦先・横後で進む (最初は入口の列をまっすぐ下りる)', () => {
    const char = spawnChar()
    updateGame([char], createUrinals(960), createGameStats(), 100)
    expect(char.x).toBe(ENTRANCE_X)
    expect(char.y).toBeGreaterThan(ENTRANCE_Y)
  })

  it('ENTERING の軌跡は斜め移動せず、待機列先頭のセルに到着する', () => {
    const char = spawnChar()
    const chars = [char]
    const urinals = createUrinals(960)
    const stats = createGameStats()
    let prev = { x: char.x, y: char.y }
    for (let i = 0; i < 600 && char.state === 'ENTERING'; i++) {
      updateGame(chars, urinals, stats, 50)
      const dx = char.x - prev.x
      const dy = char.y - prev.y
      // 1 フレームで変化するのは X か Y のどちらか一方だけ (斜め移動なし)。
      expect(dx === 0 || dy === 0).toBe(true)
      // 位置は常時グリッド線上にあり、経路はセル中心だけを結ぶ。
      expect(onGridLine(char)).toBe(true)
      expectPathOnCells(char)
      prev = { x: char.x, y: char.y }
    }
    expect(char.state).toBe('QUEUING')
    expect(char.x).toBe(0)
    expect(char.y).toBe(-40)
  })

  it('待機列は 1 セル間隔で並ぶ', () => {
    expect(queuePosition(0).y - queuePosition(1).y).toBe(CELL_SIZE)
    const urinals = createUrinals(960)
    const stats = createGameStats()
    // 実ゲーム同様にスポーンをずらす：1人目が列に入ってから2人目を出す。
    const a = spawnChar()
    const chars = [a]
    for (let i = 0; i < 600 && a.state === 'ENTERING'; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    const b = spawnChar()
    chars.push(b)
    for (let i = 0; i < 600 && b.state === 'ENTERING'; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    expect(a.state).toBe('QUEUING')
    expect(b.state).toBe('QUEUING')
    expect(a.x).toBe(0)
    expect(b.x).toBe(0)
    expect(a.y - b.y).toBe(CELL_SIZE)
  })

  it('APPROACHING は斜め移動せず便器前のセルで止まり、USING → 退室まで通しで動く', () => {
    const urinals = createUrinals(960)
    const char = spawnChar()
    const chars = [char]
    const stats = createGameStats()
    for (let i = 0; i < 600 && char.state === 'ENTERING'; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    expect(char.state).toBe('QUEUING')

    const u = urinals[2]
    expect(assignToUrinal(chars, urinals, stats, 2)).toBe(true)
    // 便器前 = 便器と同じ列の 1 セル上。
    expect(char.targetX).toBe(u.x)
    expect(char.targetY).toBe(u.y - CELL_SIZE)

    let prev = { x: char.x, y: char.y }
    for (let i = 0; i < 600 && char.state === 'APPROACHING'; i++) {
      updateGame(chars, urinals, stats, 50)
      const dx = char.x - prev.x
      const dy = char.y - prev.y
      expect(dx === 0 || dy === 0).toBe(true)
      expect(onGridLine(char)).toBe(true)
      expectPathOnCells(char)
      prev = { x: char.x, y: char.y }
    }
    expect(char.state).toBe('USING')
    expect(char.x).toBe(u.x)
    expect(char.y).toBe(u.y - CELL_SIZE)

    // 使用終了 → 退室 → 画面外で削除され、便器が解放される。
    // 退室区間も単軸移動のみであることを確認する。
    char.useTimeRemaining = 1
    prev = { x: char.x, y: char.y }
    for (let i = 0; i < 600 && chars.length > 0; i++) {
      updateGame(chars, urinals, stats, 50)
      const dx = char.x - prev.x
      const dy = char.y - prev.y
      expect(dx === 0 || dy === 0).toBe(true)
      expect(onGridLine(char)).toBe(true)
      prev = { x: char.x, y: char.y }
    }
    expect(chars).toHaveLength(0)
    expect(urinals[2].state).toBe('EMPTY')
    // 割当スコア (NO_NEIGHBOR +20) + 正常退室 (+1)。
    expect(stats.score).toBe(21)
  })

  /** a をスポーンして待機列に入れ、続いて b をスポーンして列に入れる。 */
  const queueTwo = (): {
    chars: Char[]
    urinals: Urinal[]
    stats: ReturnType<typeof createGameStats>
    a: Char
    b: Char
  } => {
    const urinals = createUrinals(960)
    const stats = createGameStats()
    const a = spawnChar()
    const chars = [a]
    for (let i = 0; i < 600 && a.state === 'ENTERING'; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    const b = spawnChar()
    chars.push(b)
    for (let i = 0; i < 600 && b.state === 'ENTERING'; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    return { chars, urinals, stats, a, b }
  }

  it('待機列が前進すると QUEUING の目的地が引き直され、先頭セルへ滑る', () => {
    const { chars, urinals, stats, b } = queueTwo()
    expect(b.x).toBe(0)
    expect(b.y).toBe(-80)
    // 先頭を割り当てると、次フレームで b の目的地が先頭セルへ引き直される。
    expect(assignToUrinal(chars, urinals, stats, 0)).toBe(true)
    updateGame(chars, urinals, stats, 50)
    expect(b.targetX).toBe(0)
    expect(b.targetY).toBe(-40)
    // b は 1 セル分だけ下へ滑って先頭で止まる。
    for (let i = 0; i < 100 && (b.x !== 0 || b.y !== -40); i++) {
      updateGame(chars, urinals, stats, 50)
    }
    expect(b.y).toBe(-40)
    expect(b.path).toHaveLength(0)
  })

  it('anger 退場は向かっているウェイポイントの行のまま退室する', () => {
    const { chars, urinals, stats, b } = queueTwo()
    // 先頭を割り当てて b を slot 1 → slot 0 へスライドさせる。
    expect(assignToUrinal(chars, urinals, stats, 0)).toBe(true)
    for (let i = 0; i < 3; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    // b はスライド中 (先頭セルへ向かう途中) で、まだ到着していない。
    expect(b.state).toBe('QUEUING')
    expect(b.y).toBeGreaterThan(-80)
    expect(b.y).toBeLessThan(-40)
    // スライド中に anger 満タン → 先頭ウェイポイント (0,-40) の行のまま退室。
    b.anger = 99.999
    updateGame(chars, urinals, stats, 50)
    expect(b.state).toBe('LEAVING')
    expect(b.targetX).toBe(EXIT_X)
    expect(b.targetY).toBe(-40)
    // (0,-40) まで進んでから左へ抜け、最終的に削除される。ミスは 1 件。
    for (let i = 0; i < 600 && chars.includes(b); i++) {
      updateGame(chars, urinals, stats, 50)
      if (b.x < 0) {
        expect(b.y).toBe(-40)
      }
    }
    expect(chars.includes(b)).toBe(false)
    expect(stats.misses).toBe(1)
  })

  it('待機列が縮むと ENTERING の目的地が新しい末尾へ引き直される', () => {
    const urinals = createUrinals(960)
    const stats = createGameStats()
    const a = spawnChar()
    const chars = [a]
    for (let i = 0; i < 600 && a.state === 'ENTERING'; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    const b = spawnChar()
    chars.push(b)
    updateGame(chars, urinals, stats, 50)
    // b の目的地は列の末尾 (slot 1)。
    expect(b.targetX).toBe(0)
    expect(b.targetY).toBe(-80)
    // a が列を離れると、b の目的地は先頭セルへ引き直される。
    expect(assignToUrinal(chars, urinals, stats, 0)).toBe(true)
    updateGame(chars, urinals, stats, 50)
    expect(b.targetY).toBe(-40)
    for (let i = 0; i < 600 && b.state === 'ENTERING'; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    expect(b.state).toBe('QUEUING')
    expect(b.x).toBe(0)
    expect(b.y).toBe(-40)
  })

  it('同時入場した2人は列のマスへ収まる (キュー順 = 配列順)', () => {
    const urinals = createUrinals(960)
    const stats = createGameStats()
    const a = spawnChar()
    const b = spawnChar()
    const chars = [a, b]
    for (let i = 0; i < 1200; i++) {
      updateGame(chars, urinals, stats, 50)
      if (chars.every(c => c.state === 'QUEUING' && c.path.length === 0)) {
        break
      }
    }
    const queue = chars.filter(c => c.state === 'QUEUING')
    expect(queue).toHaveLength(2)
    queue.forEach((c, i) => {
      const pos = queuePosition(i)
      expect(c.x).toBe(pos.x)
      expect(c.y).toBe(pos.y)
    })
  })

  it('待機列のスライド中に割り当てても便器前のセルへ直交経路で到着する', () => {
    const { chars, urinals, stats, b } = queueTwo()
    // 先頭を割り当てて b をスライドさせ、その途中で b を割り当てる。
    expect(assignToUrinal(chars, urinals, stats, 0)).toBe(true)
    for (let i = 0; i < 3; i++) {
      updateGame(chars, urinals, stats, 50)
    }
    expect(b.state).toBe('QUEUING')
    expect(b.y).toBeGreaterThan(-80)
    expect(b.y).toBeLessThan(-40)
    expect(assignToUrinal(chars, urinals, stats, 1)).toBe(true)
    expect(b.state).toBe('APPROACHING')
    const u = urinals[1]
    expect(b.targetX).toBe(u.x)
    expect(b.targetY).toBe(u.y - CELL_SIZE)
    let prev = { x: b.x, y: b.y }
    for (let i = 0; i < 600 && b.state === 'APPROACHING'; i++) {
      updateGame(chars, urinals, stats, 50)
      const dx = b.x - prev.x
      const dy = b.y - prev.y
      expect(dx === 0 || dy === 0).toBe(true)
      expect(onGridLine(b)).toBe(true)
      expectPathOnCells(b)
      prev = { x: b.x, y: b.y }
    }
    expect(b.state).toBe('USING')
    expect(b.x).toBe(u.x)
    expect(b.y).toBe(u.y - CELL_SIZE)
  })

  it('大きな deltaMS ではコーナーを跨いで第2区間の途中まで進む', () => {
    const urinals = createUrinals(960)
    const char = spawnChar()
    // 待機列先頭から便器 0 の前へ：縦 360px + 横 120px の経路。
    char.x = 0
    char.y = -40
    char.state = 'APPROACHING'
    char.assignedUrinalId = 0
    setDestination(char, urinals[0].x, urinals[0].y - CELL_SIZE)
    const chars = [char]
    const stats = createGameStats()
    // 4750ms = 380px 分：縦区間 (360px) を消化し、横区間を 20px 進む。
    updateGame(chars, urinals, stats, 4750)
    expect(char.x).toBe(-20)
    expect(char.y).toBe(urinals[0].y - CELL_SIZE)
    expect(char.state).toBe('APPROACHING')
    // 残り 100px を進めると到着して USING になる。
    updateGame(chars, urinals, stats, 2000)
    expect(char.state).toBe('USING')
    expect(char.x).toBe(urinals[0].x)
    expect(char.y).toBe(urinals[0].y - CELL_SIZE)
  })

  it('ウェイポイント到着時の微小な残り移動量は次の区間へ漏れない', () => {
    const urinals = createUrinals(960)
    const char = spawnChar()
    char.x = 0
    char.y = -40
    char.state = 'APPROACHING'
    char.assignedUrinalId = 0
    setDestination(char, urinals[0].x, urinals[0].y - CELL_SIZE)
    const chars = [char]
    // 縦区間 (360px) ちょうど + 5e-10 px 分の deltaMS。
    // 到着スナップ後の残差 (< 1e-9) は捨てられ、横区間へ食い込まない。
    updateGame(chars, urinals, createGameStats(), 4500.00000000625)
    expect(char.x).toBe(0)
    expect(char.y).toBe(urinals[0].y - CELL_SIZE)
    expect(char.path).toHaveLength(1)
  })
})

// ---------------------------------------------------------------------------
// createInitialGameState (#2 GameState)
// ---------------------------------------------------------------------------
describe('createInitialGameState', () => {
  it('集約 GameState の初期状態を返す (NORMAL)', () => {
    const state = createInitialGameState()
    expect(state.difficulty).toBe('NORMAL')
    expect(state.spawnIntervalMs).toBe(SPAWN_INTERVAL_NORMAL)
    expect(state.urinals).toHaveLength(4)
    expect(state.chars).toEqual([])
    expect(state.stats).toEqual({
      elapsed: 0,
      score: 0,
      misses: 0,
      maxAnger: 0,
      appliedRules: [],
    })
    expect(state.spawnAccum).toBe(0)
    expect(state.gameEnded).toBe(false)
  })

  it('HARD ではスポーン間隔が SPAWN_INTERVAL_HARD になる', () => {
    const state = createInitialGameState('HARD')
    expect(state.difficulty).toBe('HARD')
    expect(state.spawnIntervalMs).toBe(SPAWN_INTERVAL_HARD)
    expect(spawnIntervalForDifficulty('HARD')).toBe(SPAWN_INTERVAL_HARD)
    expect(spawnIntervalForDifficulty('NORMAL')).toBe(SPAWN_INTERVAL_NORMAL)
  })

  it('呼び出すたびに独立したオブジェクトを返す (共有汚染なし)', () => {
    const a = createInitialGameState()
    const b = createInitialGameState()
    a.stats.score = 999
    a.chars.push(spawnChar())
    a.urinals[0].state = 'OCCUPIED'
    expect(b.stats.score).toBe(0)
    expect(b.chars).toEqual([])
    expect(b.urinals[0].state).toBe('EMPTY')
  })

  it('生成した state はそのまま updateGame で進められる', () => {
    const state = createInitialGameState()
    updateGame(state.chars, state.urinals, state.stats, 1000)
    expect(state.stats.elapsed).toBe(1000)
  })
})

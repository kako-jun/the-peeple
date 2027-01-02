/**
 * 心理スコアリングルール (Issue #14、隣接3段階化は Issue #32)。
 *
 * 便器割当時にルールを判定し、スコア加算と AppliedRule 記録を返す。
 */
import type { AppliedRule, Char, RuleId, Urinal } from './types'

/** ルール定義テーブル。 */
const RULES: Record<
  RuleId,
  { score: number; description: string; shortLabel: string }
> = {
  END_URINAL: {
    score: 10,
    description: '端の便器を選んだ: +10',
    shortLabel: '端の便器',
  },
  // 隣接スコア3段階 (#32): 直接隣 (distance=1) の両隣の占有数で決まる。
  // 両方いる = 旧タブー値 -15、両方いない = 旧 NEIGHBOR_EMPTY 値 +5 を維持し、
  // 片方はその中間 -5（等間隔）。存在しない隣（端の便器）は空きとして数える。
  BOTH_SIDES_EMPTY: {
    score: 5,
    description: '両隣が空いている: +5',
    shortLabel: '両隣なし',
  },
  ONE_SIDE_OCCUPIED: {
    score: -5,
    description: '片方の隣に人がいる: -5',
    shortLabel: '片隣に人',
  },
  BOTH_SIDES_OCCUPIED: {
    score: -15,
    description: '両隣に人がいる: -15',
    shortLabel: '両隣に人',
  },
}

/**
 * 便器割当時にルールを判定し、スコア差分と適用ルールリストを返す。
 *
 * @param urinalId  割り当てる便器 ID
 * @param urinals   全便器リスト
 * @param char      割り当てるキャラクター（省略可）。GROUP タイプ時は隣接ペナルティ（負の段階）を免除。
 * @returns { scoreDelta, rules }
 */
export function evaluateAssignment(
  urinalId: number,
  urinals: Urinal[],
  char?: Char
): { scoreDelta: number; rules: AppliedRule[] } {
  const applied: AppliedRule[] = []
  let total = 0

  const target = urinals.find(u => u.id === urinalId)
  if (!target) return { scoreDelta: 0, rules: [] }

  // 隣接便器 (左右1つ) を取得。存在しない側は空きとして扱う。
  const left = urinals.find(u => u.id === urinalId - 1)
  const right = urinals.find(u => u.id === urinalId + 1)
  const leftOccupied = left?.state === 'OCCUPIED'
  const rightOccupied = right?.state === 'OCCUPIED'
  const hasLeft = left !== undefined
  const hasRight = right !== undefined

  // 端の便器判定 (左端 or 右端)。
  const isEnd = !hasLeft || !hasRight
  if (isEnd) {
    const r = applyRule('END_URINAL', urinalId)
    applied.push(r)
    total += r.scoreDelta
  }

  // 隣接スコア3段階 (#32): 占有されている直接隣の数で決まる。
  // 0 = 両方いない (+5) / 1 = 片方いる (-5) / 2 = 両方いる (-15)。
  // GROUP タイプは団体客なので負の段階を免除する（正の段階は適用する）。
  const occupiedCount = (leftOccupied ? 1 : 0) + (rightOccupied ? 1 : 0)
  const neighborRule: RuleId =
    occupiedCount === 0
      ? 'BOTH_SIDES_EMPTY'
      : occupiedCount === 1
        ? 'ONE_SIDE_OCCUPIED'
        : 'BOTH_SIDES_OCCUPIED'
  if (occupiedCount === 0 || char?.type !== 'GROUP') {
    const r = applyRule(neighborRule, urinalId)
    applied.push(r)
    total += r.scoreDelta
  }

  return { scoreDelta: total, rules: applied }
}

function applyRule(ruleId: RuleId, urinalId: number): AppliedRule {
  const def = RULES[ruleId]
  return {
    ruleId,
    urinalId,
    scoreDelta: def.score,
    shortLabel: def.shortLabel,
    description: def.description,
  }
}

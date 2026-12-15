// 단서 조합: COMBINE에 단서만 넣으면 여기서 찾는다. 결과 단서의 내용은 입력 단서 값으로 계산하므로
// 조합 규칙은 코드(미션 메커닉)가 등록하고, 문장은 콘텐츠에 둔다(D-26, D-32).
import type { Ctx } from './kit.ts';

export interface ClueInput {
  id: string;
  type: string;
  data: Record<string, unknown>;
}

export interface ClueRecipe {
  /** 입력 단서 유형(각 1개, 순서 무관) */
  inputs: string[];
  output: string;
  /** 결과 단서의 문장과 값 */
  make(ctx: Ctx, byType: Map<string, ClueInput>): { text: string; data: Record<string, unknown> };
}

const recipes: ClueRecipe[] = [];

export function registerClueRecipe(r: ClueRecipe): void {
  recipes.push(r);
}

export function clueRecipeFor(types: string[]): ClueRecipe | undefined {
  const want = [...types].sort().join('+');
  return recipes.find((r) => [...r.inputs].sort().join('+') === want);
}

export function allClueRecipes(): readonly ClueRecipe[] {
  return recipes;
}

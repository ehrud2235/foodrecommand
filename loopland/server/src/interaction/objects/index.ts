// 오브젝트별 처리기 목록. 섬마다 파일 하나(forest.ts, Phase 4에서 harbor.ts, observatory.ts).
import type { ObjectDef } from '../../../../shared/types.ts';
import type { Ctx } from '../kit.ts';

export interface UseOperation {
  operation: string;
  /** 에이전트에게 보여 줄 params 설명 */
  params?: Record<string, string>;
  description: string;
}

export interface ObjectHandler {
  inspect?(ctx: Ctx, obj: ObjectDef): void;
  collect?(ctx: Ctx, obj: ObjectDef, quantity: number): void;
  use?(ctx: Ctx, obj: ObjectDef, params: Record<string, unknown>): void;
  /** PROPOSE의 대상이 될 때: 제안을 검사하고 피드백을 돌려준다(검증 장치, 예: 천구의). */
  propose?(ctx: Ctx, obj: ObjectDef, proposal: { kind: string; text: string; data: Record<string, unknown> }): { feedback: Record<string, unknown>; internal?: Record<string, unknown> };
  /** USE로 할 수 있는 조작(INSPECT 결과의 how_to_use로 알려 준다) */
  operations?: UseOperation[];
  /** 이 처리기가 쓰는 문장 키(콘텐츠 검사용) */
  texts: string[];
}

const handlers = new Map<string, ObjectHandler>();

export function registerObject(id: string, h: ObjectHandler): void {
  handlers.set(id, h);
}

export function handlerFor(id: string): ObjectHandler | undefined {
  return handlers.get(id);
}

export function allHandlers(): Map<string, ObjectHandler> {
  return handlers;
}

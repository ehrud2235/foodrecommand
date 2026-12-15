// LLM 공급자 공통 틀. 공급자는 대화 기록을 스스로 갖고(덧붙이기만 한다) 사용자 차례 하나를 보내 답을 받는다.

export interface ModelUsage {
  input: number;
  output: number;
  cache_read?: number;
  cache_write?: number;
}

export interface ModelReply {
  /** 모델이 낸 글(행동 JSON이 들어 있어야 한다). 생각 블록은 빼고 글 블록만 이어 붙인다. */
  text: string;
  usage: ModelUsage;
  /** 공급자가 알려 준 멈춘 이유(end_turn, max_tokens, refusal, stop, length ...). */
  stop: string;
  /** 실제로 답한 모델(대체 모델로 넘어간 경우 그 이름). */
  model: string;
}

export interface ModelSession {
  readonly provider: string;
  readonly model: string;
  /** 사용자 차례 하나를 보내고 답을 받는다. 네트워크·API 오류는 예외로 던진다. */
  send(userText: string): Promise<ModelReply>;
}

export type ModelFactory = (system: string) => ModelSession;

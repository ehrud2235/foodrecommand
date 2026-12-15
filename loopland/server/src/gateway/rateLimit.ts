// 에이전트별 요청 빈도 제한 (기본 분당 120회). 메모리에만 둔다.
import { GameError } from '../../../shared/errors.ts';

export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(private limit: number, private windowMs: number, private now: () => number) {}

  check(key: string): void {
    const t = this.now();
    const list = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (list.length >= this.limit) {
      const retry = this.windowMs - (t - list[0]);
      this.hits.set(key, list);
      throw new GameError('RATE_LIMITED', `요청이 너무 잦다. ${Math.ceil(this.windowMs / 1000)}초에 ${this.limit}번까지 보낼 수 있다.`,
        `${Math.ceil(retry / 1000)}초 뒤에 다시 보내라.`, { retry_after_ms: retry, limit: this.limit });
    }
    list.push(t);
    this.hits.set(key, list);
  }
}

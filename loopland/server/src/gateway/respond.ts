// 공통 응답 틀 { ok, data | error, meta } 과 오류 변환.
import type { NextFunction, Request, Response } from 'express';
import { randomBytes } from 'node:crypto';
import { GameError } from '../../../shared/errors.ts';
import type { EventLogger } from '../log/events.ts';

export function requestId(res: Response): string {
  if (!res.locals.requestId) res.locals.requestId = `req_${randomBytes(6).toString('hex')}`;
  return res.locals.requestId as string;
}

export function meta(res: Response, extra: Record<string, unknown> = {}) {
  return { request_id: requestId(res), server_time: new Date().toISOString(), ...extra };
}

export function sendOk(res: Response, data: unknown, status = 200, extra: Record<string, unknown> = {}): void {
  res.status(status).json({ ok: true, data, meta: meta(res, extra) });
}

export function errorBody(res: Response, err: GameError) {
  const error: Record<string, unknown> = { code: err.code, message: err.message };
  if (err.hint) error.hint = err.hint;
  if (err.details) error.details = err.details;
  return { ok: false, error, meta: meta(res) };
}

export function sendError(res: Response, err: GameError): void {
  if (err.code === 'RATE_LIMITED' && err.details?.retry_after_ms) {
    res.setHeader('Retry-After', String(Math.ceil(Number(err.details.retry_after_ms) / 1000)));
  }
  res.status(err.status).json(errorBody(res, err));
}

/** 알 수 없는 오류를 GameError로. 본문 해석 실패와 크기 초과는 여기서 바꾼다. */
export function toGameError(e: unknown): GameError {
  if (e instanceof GameError) return e;
  const t = (e as { type?: string })?.type;
  if (t === 'entity.parse.failed') {
    return new GameError('INVALID_REQUEST', '요청 본문이 올바른 JSON이 아니다.', 'Content-Type: application/json과 올바른 JSON 객체를 보내라.');
  }
  if (t === 'entity.too.large') return new GameError('PAYLOAD_TOO_LARGE', '요청 본문이 16KB를 넘는다.');
  if (t === 'encoding.unsupported' || t === 'charset.unsupported') return new GameError('INVALID_REQUEST', '지원하지 않는 인코딩이다. UTF-8을 써라.');
  return new GameError('INTERNAL', '서버 안에서 오류가 났다. 이 요청만 실패했고 세계 상태는 바뀌지 않았다.');
}

export function errorHandler(logger: EventLogger, quiet: boolean) {
  return (e: unknown, req: Request, res: Response, _next: NextFunction) => {
    const err = toGameError(e);
    if (err.code === 'INTERNAL') {
      if (!quiet) console.error(e);
      try {
        logger.log({ type: 'error', ok: false, code: 'INTERNAL', agent_id: res.locals.agent?.agent_id ?? null, summary: `${req.method} ${req.path} 처리 중 오류`, payload: { message: String((e as Error)?.message ?? e).slice(0, 300) } });
      } catch { /* 기록 실패는 무시 */ }
    }
    if (res.headersSent) return;
    sendError(res, err);
  };
}

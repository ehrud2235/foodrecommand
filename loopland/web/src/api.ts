// Operator API 호출. 운영자 키는 이 탭의 sessionStorage에만 둔다(탭을 닫으면 사라짐). 다른 곳으로 보내지 않는다.
const KEY = 'loopland.operatorKey';

export const getKey = (): string | null => sessionStorage.getItem(KEY);
export const setKey = (k: string | null): void => { if (k) sessionStorage.setItem(KEY, k); else sessionStorage.removeItem(KEY); };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public hint?: string, public details?: Record<string, unknown>) {
    super(message);
  }
}

const listeners = new Set<() => void>();
/** 401을 받으면 부른다(로그인 화면으로). */
export const onUnauthorized = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

export async function ops<T = any>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: unknown, key = getKey()): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (key) headers.authorization = `Bearer ${key}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let r: Response;
  try {
    r = await fetch(`/api/ops${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'NETWORK', '서버에 연결할 수 없다.', '서버가 켜져 있는지 확인하라(npm start).');
  }
  let j: any = null;
  try { j = await r.json(); } catch { /* 본문 없음 */ }
  if (!r.ok || !j?.ok) {
    if (r.status === 401) listeners.forEach((f) => f());
    const e = j?.error ?? {};
    throw new ApiError(r.status, e.code ?? 'HTTP', e.message ?? `요청 실패 (${r.status})`, e.hint, e.details);
  }
  return j.data as T;
}

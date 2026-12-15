// 운영자 키 (D-03). 환경변수 키가 있으면 그것만 받는다. 없으면 첫 실행 때 만들어 한 번 보여 주고 해시만 저장.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Store } from '../data/store.ts';

const sha = (s: string) => createHash('sha256').update(s).digest();

export interface OperatorKeyCheck {
  verify(token: string | undefined): boolean;
  /** 이번 실행에서 새로 만든 키(처음 실행일 때만). 그 외에는 null. */
  generated: string | null;
  source: 'env' | 'generated';
}

export function setupOperatorKey(store: Store, envKey: string | undefined, now: () => Date): OperatorKeyCheck {
  let hashes: Buffer[];
  let generated: string | null = null;
  let source: 'env' | 'generated';
  if (envKey && envKey.trim()) {
    if (envKey.trim().length < 16) throw new Error('LOOPLAND_OPERATOR_KEY는 16자 이상이어야 한다.');
    hashes = [sha(envKey.trim())];
    source = 'env';
  } else {
    source = 'generated';
    const rows = store.all<{ key_hash: string }>("SELECT key_hash FROM operator_keys WHERE source = 'generated'");
    if (rows.length === 0) {
      generated = `lpo_${randomBytes(24).toString('base64url')}`;
      store.run('INSERT INTO operator_keys (key_hash, source, created_at) VALUES (?,?,?)', sha(generated).toString('hex'), 'generated', now().toISOString());
      hashes = [sha(generated)];
    } else {
      hashes = rows.map((r) => Buffer.from(r.key_hash, 'hex'));
    }
  }
  return {
    generated,
    source,
    verify(token) {
      if (!token || token.length > 200) return false;
      const h = sha(token);
      return hashes.some((x) => x.length === h.length && timingSafeEqual(x, h));
    },
  };
}

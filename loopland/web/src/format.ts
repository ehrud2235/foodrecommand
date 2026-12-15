// 표시용 글자: 시각, 행동 이름, 미션 상태, 결과물 종류.
export function time(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${time(iso)}`;
}

export const ACTION_LABEL: Record<string, string> = {
  MOVE: '이동', INSPECT: '조사', COLLECT: '수집', COMBINE: '조합', CREATE: '제작', USE: '사용', PROPOSE: '제안',
  MESSAGE: '메시지', SUBMIT: '제출', STATUS: '상태', START: '시작', CREATE_SESSION: '생성', ABORT: '중단', COMPLETE: '완료', IN_PROGRESS: '진행',
};

export const STATE_LABEL: Record<string, string> = {
  AVAILABLE: '대기', ACCEPTED: '수락', IN_PROGRESS: '진행 중', SUBMITTED: '제출됨', COMPLETED: '완료', ABORTED: '중단',
};

export const KIND_LABEL: Record<string, string> = {
  expedition_record: '탐험 기록', reconstruction: '재구성한 사건', device: '제작한 장치',
};

export const LIGHT_LABEL: Record<string, string> = { dawn: '새벽', noon: '한낮', dusk: '해질녘', night: '밤' };

export const pct = (x: number | null | undefined): string => (x === null || x === undefined ? '-' : `${Math.round(x * 1000) / 10}%`);

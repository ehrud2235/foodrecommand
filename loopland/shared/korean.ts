// 한국어 조사: 앞 단어의 받침에 맞춰 고른다. "(으)로" 같은 겹표기를 피하려고 쓴다.
const PAIRS = {
  '으로': ['으로', '로'],
  '은': ['은', '는'],
  '이': ['이', '가'],
  '을': ['을', '를'],
  '과': ['과', '와'],
} as const;

export type Josa = keyof typeof PAIRS;

/** 마지막 글자의 받침 유무. 한글이 아니면(영문·숫자) 받침 없음으로 본다. */
function finalConsonant(word: string): number {
  const ch = word.trim().slice(-1).charCodeAt(0);
  if (ch < 0xac00 || ch > 0xd7a3) return 0;
  return (ch - 0xac00) % 28;
}

export function josa(word: string, j: Josa): string {
  const jong = finalConsonant(word);
  const [withBatchim, without] = PAIRS[j];
  // ㄹ 받침(8) 뒤에는 '로'
  if (j === '으로') return word + (jong === 0 || jong === 8 ? without : withBatchim);
  return word + (jong === 0 ? without : withBatchim);
}

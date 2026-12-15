// 코드로 그린 12×12 픽셀 스프라이트: 오브젝트 30종, 역할 3종, 설치된 장치. 문자 → 색은 palette.ts의 PIXEL.
// 'R'은 역할 색(또는 에이전트 색)으로 바꿔 칠하는 자리.

export const SPRITE_SIZE = 12;

export const OBJECT_SPRITES: Record<string, string[]> = {
  // ---------- 유리숲 ----------
  sun_prism: [
    '....y..y....', '.y...kk...y.', '....kggk....', '...kgUUgk...', '..kgUgggUk..', '.kgggggggUk.',
    'kkkkkkkkkkkk', '...kSssSk...', '...kSssSk...', '..kSSSSSSk..', '..kkkkkkkk..', '............',
  ],
  wayfinder_post: [
    '............', '.....kk.....', '..kkkddkkkk.', '.kbbbbbbbbbk', '..kkkddkkkk.', '.kkkkddkkk..',
    'kbbbbbbbbk..', '.kkkkddkkk..', '.....dd.....', '.....dD.....', '...llkkll...', '..lllllll...',
  ],
  bridge_debris: [
    '............', '............', '..k.......k.', '.kdk.....kdk', '..kdk...kdk.', '...kdkkkdk..',
    '..kkdDDDdkk.', '.kdddkDkdddk', 'kdDDdkkkdDDk', 'kkkkkk.kkkkk', '.PPPP...PPP.', '............',
  ],
  bridge_memorial: [
    '....kkkk....', '..kkqqqqkk..', '.kqqssssqqk.', '.kqsyyyysqk.', '.kqsSSSSsqk.', '.kqsyyyysqk.',
    '.kqsSSSSsqk.', '.kqssssssqk.', '.kqqqqqqqqk.', 'kkpppppppkk.', 'kpppppppppk.', 'kkkkkkkkkkk.',
  ],
  mirror_array: [
    '............', 'kkk..kkk.kkk', 'kgk..kgk.kgk', 'kUk..kUk.kUk', 'kgk..kgk.kgk', 'kkk..kkk.kkk',
    '.e....e...e.', '.e....e...e.', 'keeeeeeeeeek', 'kEEEEEEEEEEk', '.k........k.', '............',
  ],
  moth_nest: [
    '..Y......Y..', '.YyY....YyY.', '..Y..kk..Y..', '....kDDk....', '...kDdDdk...', '..kdDdDdDk..',
    '..kDdkkdDk..', '..kdDkYkDk..', '...kDdDdk...', '....kkkk....', '.....dd.....', '.....D......',
  ],
  dew_spring: [
    '.....U......', '....kUk.....', '....kUk.....', '.....k......', '............', '..kkkkkkkk..',
    '.kqUUUUUUqk.', 'kquUUuuUUuqk', 'kquuuuuuuuqk', '.kquuuuuuqk.', '..kkkkkkkk..', '............',
  ],
  resin_tree: [
    '...kkkkkk...', '..klltllllk.', '.klltllltllk', '.kllllltlllk', '..klltlllkk.', '...kkdakk...',
    '.....dDa....', '.....ddk....', '.....dDa....', '.....dd.....', '...kkddkk...', '..kDDDDDDk..',
  ],
  star_stair: [
    '........y...', '......kkkk.Y', '....y.kssk..', '....kkkssk..', '....kssssk..', '..kkkssSSk..',
    '..kssssSSk..', 'kkkssSSSSk..', 'kssssSSSSk.y', 'kSSSSSSSSk..', 'kkkkkkkkkk..', '............',
  ],
  sluice_gate: [
    '....kkkk....', '...kbkkbk...', '...kkbbkk...', '...kbkkbk...', '....kkkk....', 'kk...ee...kk',
    'kgkkkeekkkgk', 'kggggggggggk', 'kgUgggUggggk', 'kggggggggggk', 'kgggUgggUggk', 'kkkkkkkkkkkk',
  ],
  root_knot: [
    '............', '...kk..kk...', '..kDdk.kDk..', '.kdDkkkdDdk.', '.kDk.kDk.kDk', '..kkDdDdkk..',
    '.kdDkkkkDdk.', 'kDk.kddk.kDk', 'kk.kDkkDk.kk', '..kDk..kDk..', '..kk....kk..', '............',
  ],
  channel_bed: [
    '............', 'kk........kk', 'qk........kq', 'qqk......kqq', 'qpqkkkkkkqpq', 'qpaaaaaaaapq',
    'qpPPPPPPPPpq', 'qpuuuuuuuupq', 'qpPPPPPPPPpq', 'qqppppppppqq', 'kkkkkkkkkkkk', '............',
  ],
  shard_pile: [
    '............', '.....k......', '....kgk.....', '...kgUgk.k..', '..kgUggk.kgk', '..kgggUkkgUk',
    '.kgUggkgkggk', '.kggkgUggkgk', 'kgggkgggUggk', 'kkkkkkkkkkkk', '.SSSSSSSSSS.', '............',
  ],
  // ---------- 기계항구 ----------
  cargo_crane: [
    'kkkkkkkkkkkk', 'kooooooooook', 'kokkkkkkk.kk', 'kok......k..', 'kok......k..', 'kok.....kek.',
    'kok.....kEk.', 'kok......k..', 'kok.........', 'kok.........', 'kcckk.......', 'kkkkkk......',
  ],
  harbor_ledger: [
    '............', '............', 'kkkkkkkkkkkk', 'kwwwwkkwwwwk', 'kwSSwkkwSSwk', 'kwwwwkkwwwwk',
    'kwSSwkkwSwwk', 'kwwwwkkwwwwk', 'kwSSSkkSSSwk', 'kkkkkkkkkkkk', '.kcccccccck.', '..kkkkkkkk..',
  ],
  harbor_clock: [
    '...kkkkkk...', '..kbbbbbbk..', '.kbwwwwwwbk.', '.kbwwkwwwbk.', '.kbwwkwwwbk.', '.kbwwkkkwbk.',
    '.kbwwwwwwbk.', '..kbbbbbbk..', '...kkeekk...', '.....ee.....', '.....ee.....', '...kkEEkk...',
  ],
  ferry_winch: [
    '............', '..kkkkkkkk..', '.kddddddddk.', 'kdDdDdDdDdDk', 'kdDdDdDdDdDk', '.kddddddddk.',
    '..kkkkkkkk..', '..ke....ek..', '..ke....ek..', '.kkkkkkkkkk.', '....aa......', '....aaaaaa..',
  ],
  parts_locker: [
    'kkkkkkkkkkkk', 'keeeeekeeeek', 'keSSSekeSSek', 'keeeeekeeeek', 'keSSSekeSSek', 'keeeeekeeeek',
    'keeebekebeek', 'keeeeekeeeek', 'keeeeekeeeek', 'keeeeekeeeek', 'kEEEEEkEEEEk', 'kkkkkkkkkkkk',
  ],
  scrap_heap: [
    '............', '......kk....', '.....kbek...', '...kkkekk...', '..keEkcckk..', '..kEeekcck..',
    '.kbekkEeek..', '.keEcckeEek.', 'kceeEkbbeEck', 'kkkkkkkkkkkk', '............', '............',
  ],
  bilge_pump: [
    'kkkkk.......', '..keekk.....', '....kek.....', '...kkkkkkk..', '...kcccccck.', 'kkkkcbbbcck.',
    'kuuucccccck.', '.U.kcccccck.', '...kcbbbcck.', '...kcccccck.', '..kEEEEEEEEk', '..kkkkkkkkkk',
  ],
  workbench: [
    '............', '.kk......k..', 'kebk....kek.', '.kk..kk.kek.', '....kcck.k..', 'kkkkkkkkkkkk',
    'kddddddddddk', 'kDDDDDDDDDDk', 'kkdkkkkkkdkk', '.kdk....kdk.', '.kdk....kdk.', '.kkk....kkk.',
  ],
  furnace: [
    '....kkkk....', '....kEEk....', '..kkkEEkkk..', '.kcccccccck.', '.kcrrrrrrck.', '.kcrkkkkrck.',
    '.kcrkyokrck.', '.kcrkoykrck.', '.kcrkkkkrck.', '.kcccccccck.', '.kEEEEEEEEk.', '.kkkkkkkkkk.',
  ],
  lighthouse_lamp: [
    '....kkkk....', '...kbbbbk...', '..kkkkkkkk..', '..kYyyyyYk..', 'Y.kyYYYYyk.Y', '..kYyyyyYk..',
    '..kkkkkkkk..', '...kbbbbk...', '...kcccck...', '...kcbbck...', '..kkcccckk..', '..kkkkkkkk..',
  ],
  cable_lift: [
    'kkkkkkkkkkkk', 'eeeeeeeeeeee', '.....kk.....', '.....ee.....', '..kkkkkkkk..', '.kooooooook.',
    '.kogUkkgUok.', '.kogUkkgUok.', '.kooooooook.', '.kcccccccck.', '..kkkkkkkk..', '............',
  ],
  // ---------- 관측소 ----------
  record_cabinet: [
    'kkkkkkkkkkkk', 'kddddddddddk', 'kdkkkkkkkkdk', 'kdkssbbsskdk', 'kdkkkkkkkkdk', 'kdkssbbsskdk',
    'kdkkkkkkkkdk', 'kdkssbbsskdk', 'kdkkkkkkkkdk', 'kddddddddddk', 'kDkkkkkkkkDk', 'kkk......kkk',
  ],
  observer_logbook: [
    '............', '..kkkkkkkk..', '.kLnnnnnnnk.', '.kLnyyyynnk.', '.kLnnnnnnnk.', '.kLnnkxnnnk.',
    '.kLnnnkxnnk.', '.kLnnnkxnnk.', '.kLnnkxnnnk.', '.kLnnnnnnnk.', '.kLwwwwwwwk.', '..kkkkkkkk..',
  ],
  great_telescope: [
    '..........kk', '........kkSk', '......kkSsSk', '....kkSsSkk.', '..kkSsSkk...', '.kSsSkk.....',
    '.kkSkk......', '...kek......', '...kek......', '..kkekk.....', '.kE.e.Ek....', 'kE..e..Ek...',
  ],
  star_globe: [
    '...kkkkkk...', '..kNnnnNNk..', '.kNnyNNnyNk.', '.knNNyNNNnk.', '.kNyNNNnNyk.', '.knNNNyNNnk.',
    '..kNnyNnNk..', '...kkkkkk...', '.....kk.....', '....kSSk....', '...kSssSk...', '..kkkkkkkk..',
  ],
  silent_bell: [
    '.....kk.....', '....kSSk....', '...kbbbbk...', '..kbbybbbk..', '..kbybbbbk..', '..kbbbbbbk..',
    '.kbbbbbbbbk.', '.kbbbbbbbbk.', 'kbbbbbbbbbbk', 'kkkkkkkkkkkk', '.....kk.....', '....kSSk....',
  ],
  constellation_plaque: [
    'kkkkkkkkkkkk', 'kssssssssssk', 'ksNNNNNNNNSk', 'ksNyvvNNNNSk', 'ksNNNvNNyNSk', 'ksNNNNyvvNSk',
    'ksNNNNNNNNSk', 'ksNyvvvyNNSk', 'ksNNNNNNNNSk', 'kSSSSSSSSSSk', 'kkkkkkkkkkkk', '...kk..kk...',
  ],
};

/** 설치된 장치(M05). */
export const DEVICE_SPRITE = [
  '....kkkk....', '...kbYYbk...', '..kkkkkkkk..', '.kbeeeeeebk.', '.kbeyyyyebk.', '.kbeyuuyebk.',
  '.kbeyyyyebk.', '.kbeeeeeebk.', '..kkkkkkkk..', '...kk..kk...', '..kEk..kEk..', '..kkk..kkk..',
];

const BODY = ['...khhhhk...', '...khkkhk...', '...khhhhk...', '..kRRRRRRk..', '.kRRRRRRRRk.', '.khRRRRRRhk.', '..kRRRRRRk..', '..kDk..kDk..', '..kkk..kkk..'];

/** 역할 스프라이트: 탐험가(챙 모자), 분석가(두건과 안경), 설계자(안전모와 렌치). */
export const ROLE_SPRITES: Record<string, string[]> = {
  explorer: ['....kkkk....', '...kddddk...', '.kkkkkkkkkk.', ...BODY],
  analyst: ['....kkkk....', '...kRRRRk...', '..kRRRRRRk..', BODY[0], '..kkwkkwkk..', ...BODY.slice(2)],
  architect: ['....kkkk....', '...kbbbbk...', '..kbbbbbbk..', ...BODY.slice(0, 5), '.khRRRRRRhe.', '..kRRRRRRke.', ...BODY.slice(7)],
};

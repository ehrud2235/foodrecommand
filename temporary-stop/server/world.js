// 접속·방·위치·상호작용·안전 규칙. 서버가 위치와 접속 상태의 최종 기준이다.
import { randomBytes } from 'node:crypto';
import {
  EV, ST, TRANSITIONS, SPEED, LIMITS, STATUSES, EMOTES, CHEERS, REPORT_REASONS,
  isAppearance, cleanAppearance,
} from '../shared/constants.js';
import { OBJECT_BY_ID, SPAWN, canStand, pathClear, distToRect } from '../shared/map.js';

const ADJ = ['조용한', '느긋한', '따뜻한', '포근한', '잔잔한', '말랑한', '졸린', '반짝이는', '수줍은', '다정한', '차분한', '둥근', '보송한', '작은'];
const NOUN = ['고양이', '여우', '토끼', '부엉이', '곰', '다람쥐', '수달', '펭귄', '고슴도치', '너구리', '참새', '강아지', '거북이', '양'];
const DIRS = new Set(['up', 'down', 'left', 'right']);
const ANIMS = new Set(['idle', 'walk']);
const STATUS_IDS = new Set(STATUSES.map((s) => s.id));
const EMOTE_IDS = new Set(EMOTES.map((e) => e.id));
const CHEER_IDS = new Set(CHEERS.map((c) => c.id));
const REASON_IDS = new Set(REPORT_REASONS.map((r) => r.id));
const DRINKS = ['따뜻한 유자차', '캔커피', '보리차', '코코아', '꿀물'];
const BUS_LINES = [
  '이 정거장에는 정해진 출발 시간이 없어요. 쉬었다 가도 괜찮아요.',
  '다음 버스: 준비되면 와요.',
  '종점은 아직 몰라도 괜찮아요. 오늘은 여기까지 온 걸로 충분해요.',
];

export class Reject extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const kstDay = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(t);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

export function createWorld({ db, now = () => Date.now(), log = () => {} }) {
  const rooms = new Map();
  const byGuest = new Map();
  const ghosts = new Map();
  const lanternAt = new Map();
  let roomSeq = 0;

  const stats = { day: kstDay(now()), visitors: new Set(), visitorCount: 0, lanterns: 0 };
  {
    const d = db.getDay(stats.day);
    stats.visitorCount = d.visitors;
    stats.lanterns = d.lanterns;
  }
  function rollDay() {
    const d = kstDay(now());
    if (d === stats.day) return;
    stats.day = d; stats.visitors = new Set();
    const s = db.getDay(d);
    stats.visitorCount = s.visitors; stats.lanterns = s.lanterns;
  }
  const publicStats = () => ({ visitors: stats.visitorCount, lanterns: stats.lanterns, online: byGuest.size });

  function transition(p, to) {
    if (!TRANSITIONS[p.state].includes(to)) throw new Reject('BAD_STATE', `${p.state}에서 ${to}로 갈 수 없어요`);
    p.state = to;
  }
  const need = (p, ...states) => {
    if (!states.includes(p.state)) throw new Reject('BAD_STATE', '지금은 할 수 없는 동작이에요');
  };

  const visible = (viewer, subject) => !viewer.blocking.has(subject.guestId);
  const pub = (p) => ({
    id: p.pid, alias: p.alias, appearance: p.appearance, status: p.status,
    x: p.x, y: p.y, dir: p.dir, anim: p.anim, sit: p.seat ? { objectId: p.seat.objectId, idx: p.seat.idx } : null,
  });

  function toRoom(room, event, payload, subject, { self = false } = {}) {
    for (const q of room.players.values()) {
      if (!self && q === subject) continue;
      if (subject && q !== subject && !visible(q, subject)) continue;
      q.socket.emit(event, payload);
    }
  }
  function toAll(event, payload) {
    for (const p of byGuest.values()) p.socket.emit(event, payload);
  }

  function newRoom() {
    roomSeq += 1;
    const room = { id: 'stop-' + roomSeq, label: roomSeq + '번 정거장', players: new Map(), seats: new Map(), lamps: new Map() };
    rooms.set(room.id, room);
    return room;
  }
  function pickRoom(prefer) {
    const r = prefer && rooms.get(prefer);
    if (r && r.players.size < LIMITS.roomCap) return r;
    for (const room of rooms.values()) if (room.players.size < LIMITS.roomCap) return room;
    return newRoom();
  }

  function aliasFor(room) {
    const used = new Set([...room.players.values()].map((p) => p.alias));
    for (let i = 0; i < 40; i++) {
      const a = ADJ[(Math.random() * ADJ.length) | 0] + ' ' + NOUN[(Math.random() * NOUN.length) | 0];
      if (!used.has(a)) return a;
    }
    return '지나가는 여행자 ' + ((Math.random() * 900 + 100) | 0);
  }

  function spawnPoint() {
    for (let i = 0; i < 30; i++) {
      const x = SPAWN.x + Math.round((Math.random() - 0.5) * 56);
      const y = SPAWN.y + Math.round((Math.random() - 0.5) * 6);
      if (canStand(x, y)) return { x, y };
    }
    return { ...SPAWN };
  }

  function bad(p, why) {
    const t = now();
    p.bad = p.bad.filter((x) => t - x < 60_000);
    p.bad.push(t);
    if (p.bad.length > LIMITS.badEventsPerMinute) {
      log('kick', p.guestId.slice(0, 8), why);
      p.socket.emit(EV.NOTICE, { level: 'error', text: '비정상적인 요청이 너무 많아서 연결을 끊었어요. 잠시 뒤에 다시 들어와 주세요.' });
      p.socket.disconnect(true);
    }
  }

  function freeSeat(p) {
    if (!p.seat || !p.room) return;
    p.room.seats.delete(p.seat.objectId + ':' + p.seat.idx);
    p.seat = null;
  }

  // 끊긴 사람의 자리를 잠시 기억해 두었다가 다시 들어오면 돌려준다
  function stash(p) {
    if (!p.room) return;
    const s = p.seat && OBJECT_BY_ID.get(p.seat.objectId).seats[p.seat.idx];
    ghosts.set(p.guestId, {
      roomId: p.room.id, alias: p.alias, dir: p.dir,
      x: s ? s.sx : p.x, y: s ? s.sy : p.y,
      until: now() + LIMITS.reconnectGraceMs,
    });
  }

  let statsTimer = null;
  function statsSoon() {
    if (statsTimer) return;
    statsTimer = setTimeout(() => { statsTimer = null; toAll(EV.STATS, publicStats()); }, 1500);
    statsTimer.unref?.();
  }

  function removeFromRoom(p, reason) {
    const room = p.room;
    if (!room) return;
    freeSeat(p);
    room.players.delete(p.pid);
    toRoom(room, reason === 'leave' ? EV.LEAVE_ROOM : EV.USER_DISCONNECTED, { id: p.pid }, p);
    p.room = null;
    if (room.players.size === 0 && rooms.size > 1) rooms.delete(room.id);
    statsSoon();
  }

  // ---------- 핸들러 ----------
  function join(p, msg) {
    need(p, ST.LOBBY);
    rollDay();
    const appearance = msg?.appearance;
    if (!isAppearance(appearance)) throw new Reject('BAD_INPUT', '아바타 정보가 올바르지 않아요');
    const status = STATUS_IDS.has(msg?.status) ? msg.status : 'none';
    const g = ghosts.get(p.guestId);
    const ghost = g && g.until > now() ? g : null;
    ghosts.delete(p.guestId);
    const room = pickRoom(ghost?.roomId);
    p.room = room;
    p.pid = randomBytes(5).toString('hex');
    const usedAlias = ghost && [...room.players.values()].some((q) => q.alias === ghost.alias);
    p.alias = ghost && room.id === ghost.roomId && !usedAlias ? ghost.alias : aliasFor(room);
    p.appearance = cleanAppearance(appearance);
    p.status = status;
    const pos = ghost && room.id === ghost.roomId && canStand(ghost.x, ghost.y) ? { x: ghost.x, y: ghost.y } : spawnPoint();
    Object.assign(p, pos, { dir: ghost?.dir || 'down', anim: 'idle', budget: moveCap(), lastMoveAt: now() });
    p.restrictedUntil = db.restrictedUntil(p.guestId);
    room.players.set(p.pid, p);
    transition(p, ST.IN_ROOM);
    if (!stats.visitors.has(p.guestId)) {
      stats.visitors.add(p.guestId);
      stats.visitorCount += 1;
      db.saveDay(stats.day, stats.visitorCount, stats.lanterns);
    }
    toRoom(room, EV.PLAYER_JOINED, pub(p), p);
    statsSoon();
    const others = [...room.players.values()].filter((q) => q !== p && visible(p, q)).map(pub);
    const lamps = {};
    for (const [id, until] of room.lamps) if (until > now()) lamps[id] = until;
    return { self: pub(p), room: room.label, players: others, lamps, stats: publicStats(), now: now() };
  }

  const moveCap = () => SPEED * LIMITS.moveBudgetSec * LIMITS.moveTolerance + 8;

  function move(p, msg) {
    if (p.state !== ST.IN_ROOM) return; // 앉아 있거나 방 밖이면 무시
    const t = now();
    p.moveTimes = (p.moveTimes || []).filter((x) => t - x < 1000);
    p.moveTimes.push(t);
    if (p.moveTimes.length > 30) { bad(p, 'move flood'); return; }
    const { x, y } = msg || {};
    const dir = DIRS.has(msg?.dir) ? msg.dir : p.dir;
    const anim = ANIMS.has(msg?.anim) ? msg.anim : 'idle';
    if (!num(x) || !num(y)) { bad(p, 'move input'); return correct(p); }
    p.budget = Math.min(moveCap(), p.budget + ((t - p.lastMoveAt) / 1000) * SPEED * LIMITS.moveTolerance);
    p.lastMoveAt = t;
    const dist = Math.hypot(x - p.x, y - p.y);
    if (dist > p.budget + 1) {
      if (dist > 48) bad(p, 'teleport');
      return correct(p);
    }
    if (!canStand(x, y) || !pathClear(p.x, p.y, x, y)) { bad(p, 'wall'); return correct(p); }
    p.budget -= dist;
    p.x = Math.round(x * 10) / 10; p.y = Math.round(y * 10) / 10; p.dir = dir; p.anim = anim;
    toRoom(p.room, EV.PLAYER_MOVED, { id: p.pid, x: p.x, y: p.y, dir, anim }, p);
  }
  function correct(p) {
    p.socket.emit(EV.POSITION_CORRECTED, { x: p.x, y: p.y, dir: p.dir });
    return { corrected: true, x: p.x, y: p.y };
  }

  function cooldown(p, key, ms) {
    const t = now();
    p.cd = p.cd || {};
    if (p.cd[key] && t - p.cd[key] < ms) throw new Reject('TOO_FAST', '조금만 천천히 해 주세요');
    p.cd[key] = t;
  }

  function nearEnough(p, o, extra = 0) {
    let d = distToRect(p.x, p.y, o.rect);
    if (o.seats) for (const s of o.seats) d = Math.min(d, Math.hypot(s.sx - p.x, s.sy - p.y) - 4, Math.hypot(s.x - p.x, s.y - p.y) - 4);
    return d <= 18 + extra;
  }

  function interact(p, msg) {
    need(p, ST.IN_ROOM, ST.INTERACTING);
    const action = msg?.action;
    if (action === 'stand') {
      need(p, ST.INTERACTING);
      const s = OBJECT_BY_ID.get(p.seat.objectId).seats[p.seat.idx];
      freeSeat(p);
      p.x = s.sx; p.y = s.sy; p.anim = 'idle'; p.budget = moveCap(); p.lastMoveAt = now();
      transition(p, ST.IN_ROOM);
      toRoom(p.room, EV.PLAYER_STATE_CHANGED, { id: p.pid, sit: null, x: p.x, y: p.y, dir: p.dir, anim: 'idle' }, p);
      return { x: p.x, y: p.y };
    }
    cooldown(p, 'interact', LIMITS.interactCooldownMs);
    const o = OBJECT_BY_ID.get(msg?.objectId);
    if (!o) throw new Reject('BAD_INPUT', '그런 물건은 없어요');
    if (!nearEnough(p, o)) throw new Reject('TOO_FAR', '조금 더 가까이 가 주세요');

    if (action === 'sit') {
      need(p, ST.IN_ROOM);
      if (!o.seats) throw new Reject('BAD_INPUT', '여기는 앉을 수 없어요');
      const free = o.seats
        .map((s, idx) => ({ s, idx, d: Math.hypot(s.sx - p.x, s.sy - p.y) }))
        .filter(({ idx }) => !p.room.seats.has(o.id + ':' + idx))
        .sort((a, b) => a.d - b.d);
      if (!free.length) throw new Reject('FULL', '자리가 다 찼어요');
      const { s, idx } = free[0];
      p.room.seats.set(o.id + ':' + idx, p.pid);
      p.seat = { objectId: o.id, idx };
      p.x = s.x; p.y = s.y; p.dir = s.dir; p.anim = 'idle';
      transition(p, ST.INTERACTING);
      toRoom(p.room, EV.PLAYER_STATE_CHANGED, { id: p.pid, sit: { ...p.seat }, x: p.x, y: p.y, dir: p.dir, anim: 'idle' }, p);
      return { x: p.x, y: p.y, dir: p.dir, sit: { ...p.seat } };
    }

    if (action !== 'use') throw new Reject('BAD_INPUT', '알 수 없는 동작이에요');
    rollDay();
    switch (o.type) {
      case 'lamp': {
        cooldown(p, 'lamp', LIMITS.lampCooldownMs);
        const until = now() + LIMITS.lampBrightMs;
        p.room.lamps.set(o.id, until);
        toRoom(p.room, EV.OBJECT_STATE, { id: o.id, bright: until, now: now() }, p, { self: true });
        return { text: '가로등 불빛이 조금 더 따뜻해졌어요.' };
      }
      case 'lanternTree': {
        const last = lanternAt.get(p.guestId) || 0;
        if (now() - last < LIMITS.lanternCooldownMs) {
          const left = Math.ceil((LIMITS.lanternCooldownMs - (now() - last)) / 60_000);
          throw new Reject('TOO_FAST', `방금 등불을 달았어요. ${left}분쯤 뒤에 하나 더 달 수 있어요.`);
        }
        lanternAt.set(p.guestId, now());
        stats.lanterns += 1;
        db.saveDay(stats.day, stats.visitorCount, stats.lanterns);
        toAll(EV.STATS, publicStats());
        return { text: '등불 하나를 달았어요. 누군가의 밤이 조금 밝아졌어요.', stats: publicStats() };
      }
      case 'vending':
        return { text: `${DRINKS[(Math.random() * DRINKS.length) | 0]}가 덜컹 나왔어요. 손이 따뜻해요.` };
      case 'busSign':
        return { text: BUS_LINES[(Math.random() * BUS_LINES.length) | 0] };
      case 'board': {
        const s = publicStats();
        return { text: `오늘 이 정거장에 들른 사람 ${s.visitors}명, 함께 단 등불 ${s.lanterns}개. 지금 ${s.online}명이 머물고 있어요.`, stats: s };
      }
      case 'sign':
        return { text: o.text };
      default:
        throw new Reject('BAD_INPUT', '여기서는 할 수 있는 게 없어요');
    }
  }

  function emotion(p, msg) {
    need(p, ST.IN_ROOM, ST.INTERACTING);
    const kind = msg?.kind;
    const id = msg?.id;
    if (!((kind === 'emote' && EMOTE_IDS.has(id)) || (kind === 'cheer' && CHEER_IDS.has(id)))) throw new Reject('BAD_INPUT', '준비된 표현만 보낼 수 있어요');
    if (p.restrictedUntil > now()) throw new Reject('RESTRICTED', '신고가 여러 번 들어와서 잠시 표현을 보낼 수 없어요');
    const t = now();
    p.emotes = (p.emotes || []).filter((x) => t - x < LIMITS.emoteWindowMs);
    if (p.emotes.length && t - p.emotes[p.emotes.length - 1] < LIMITS.emoteCooldownMs) throw new Reject('TOO_FAST', '조금만 천천히 보내 주세요');
    if (p.emotes.length >= LIMITS.emoteBurst) throw new Reject('TOO_FAST', '잠깐 쉬었다가 보내 주세요');
    p.emotes.push(t);
    toRoom(p.room, EV.EMOTION_SENT, { id: p.pid, kind, emote: id }, p);
    return {};
  }

  function changeState(p, msg) {
    need(p, ST.IN_ROOM, ST.INTERACTING);
    const out = { id: p.pid };
    if (msg?.status !== undefined) {
      if (!STATUS_IDS.has(msg.status)) throw new Reject('BAD_INPUT', '준비된 상황만 고를 수 있어요');
      out.status = msg.status;
    }
    if (msg?.appearance !== undefined) {
      if (!isAppearance(msg.appearance)) throw new Reject('BAD_INPUT', '아바타 정보가 올바르지 않아요');
      out.appearance = cleanAppearance(msg.appearance);
    }
    if (!('status' in out) && !('appearance' in out)) throw new Reject('BAD_INPUT', '바꿀 내용이 없어요');
    cooldown(p, 'state', LIMITS.stateCooldownMs);
    if ('status' in out) p.status = out.status;
    if ('appearance' in out) p.appearance = out.appearance;
    toRoom(p.room, EV.PLAYER_STATE_CHANGED, out, p);
    return out;
  }

  function targetIn(p, id) {
    const q = typeof id === 'string' && p.room?.players.get(id);
    if (!q || q === p) throw new Reject('NOT_FOUND', '지금 이 정거장에 없는 사람이에요');
    return q;
  }

  function block(p, msg) {
    need(p, ST.IN_ROOM, ST.INTERACTING);
    if (msg?.clearAll === true) {
      const back = [...p.room.players.values()].filter((q) => q !== p && p.blocking.has(q.guestId));
      p.blocking.clear();
      db.clearBlocks(p.guestId);
      return { restored: back.map(pub) };
    }
    const q = targetIn(p, msg?.targetId);
    p.blocking.add(q.guestId);
    db.addBlock(p.guestId, q.guestId, now());
    return { hidden: q.pid };
  }

  function report(p, msg) {
    need(p, ST.IN_ROOM, ST.INTERACTING);
    const q = targetIn(p, msg?.targetId);
    if (!REASON_IDS.has(msg?.reason)) throw new Reject('BAD_INPUT', '신고 사유를 골라 주세요');
    cooldown(p, 'report', 3000);
    const n = db.addReport(p.guestId, q.guestId, msg.reason, LIMITS.reportWindowMs, now());
    if (n >= LIMITS.reportThreshold && q.restrictedUntil <= now()) {
      q.restrictedUntil = now() + LIMITS.restrictMs;
      db.restrict(q.guestId, q.restrictedUntil);
      q.socket.emit(EV.NOTICE, { level: 'warn', text: '여러 사람이 불편함을 알려 와서 30분 동안 표현을 보낼 수 없어요.' });
      log('restrict', q.guestId.slice(0, 8));
    }
    const out = { ok: true };
    if (msg.alsoBlock) Object.assign(out, block(p, { targetId: q.pid }));
    return out;
  }

  function leave(p) {
    need(p, ST.IN_ROOM, ST.INTERACTING);
    transition(p, ST.LEAVING);
    removeFromRoom(p, 'leave');
    transition(p, ST.LOBBY);
    return {};
  }

  // ---------- 연결 ----------
  function connect(socket) {
    const guestId = socket.data.guestId;
    const old = byGuest.get(guestId);
    if (old) {
      old.replaced = true;
      old.socket.emit(EV.SESSION_REPLACED, { text: '다른 창에서 다시 들어와서 이 창의 연결을 정리했어요.' });
      if (old.room) { stash(old); old.state = ST.LEAVING; removeFromRoom(old, 'disconnect'); }
      old.socket.disconnect(true);
    }
    const p = { guestId, socket, state: ST.DISCONNECTED, blocking: db.blocksOf(guestId), bad: [], room: null, seat: null, restrictedUntil: 0 };
    transition(p, ST.CONNECTING);
    transition(p, ST.LOBBY);
    byGuest.set(guestId, p);

    const on = (event, fn) => socket.on(event, (msg, ack) => {
      try {
        const r = fn(p, msg);
        if (typeof ack === 'function') ack({ ok: true, ...(r || {}) });
      } catch (e) {
        if (!(e instanceof Reject)) { log('error', event, e); }
        else if (e.code === 'BAD_INPUT' || e.code === 'BAD_STATE' || e.code === 'TOO_FAST') bad(p, event);
        if (typeof ack === 'function') ack({ ok: false, code: e.code || 'ERROR', text: e instanceof Reject ? e.message : '잠시 문제가 생겼어요' });
      }
    });
    on(EV.JOIN_ROOM, join);
    on(EV.PLAYER_MOVED, move);
    on(EV.INTERACT, interact);
    on(EV.EMOTION_SENT, emotion);
    on(EV.PLAYER_STATE_CHANGED, changeState);
    on(EV.BLOCK_USER, block);
    on(EV.REPORT_USER, report);
    on(EV.LEAVE_ROOM, leave);
    // 등록되지 않은 이벤트나 지나치게 잦은 이벤트도 비정상으로 센다
    const known = new Set(Object.values(EV));
    let burst = 0, burstAt = 0;
    socket.onAny((event) => {
      const t = now();
      if (t - burstAt > 1000) { burst = 0; burstAt = t; }
      burst += 1;
      if (!known.has(event) || burst > 45) bad(p, 'flood ' + String(event).slice(0, 20));
    });

    socket.on('disconnect', () => {
      if (p.replaced) return;
      if (byGuest.get(guestId) === p) byGuest.delete(guestId);
      if (p.room) {
        stash(p);
        p.state = ST.LEAVING;
        removeFromRoom(p, 'disconnect');
      }
      p.state = ST.DISCONNECTED;
    });
    socket.emit(EV.STATS, publicStats());
  }

  // 오래된 기억 정리
  const sweeper = setInterval(() => {
    const t = now();
    for (const [k, g] of ghosts) if (g.until < t) ghosts.delete(k);
    for (const [k, at] of lanternAt) if (t - at > LIMITS.lanternCooldownMs) lanternAt.delete(k);
    for (const room of rooms.values()) for (const [k, until] of room.lamps) if (until < t) room.lamps.delete(k);
  }, 60_000);
  sweeper.unref?.();

  return {
    connect,
    rooms,
    stats: () => { rollDay(); return publicStats(); },
    close() { clearInterval(sweeper); if (statsTimer) clearTimeout(statsTimer); },
    // 테스트·운영용
    _byGuest: byGuest,
  };
}

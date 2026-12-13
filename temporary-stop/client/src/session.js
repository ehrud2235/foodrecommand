// 서버와의 연결, 익명 세션, 월드 상태를 한곳에서 관리한다.
// 화면(React)과 게임(Phaser)은 이 객체를 구독만 한다.
import { io } from 'socket.io-client';
import { EV, ST } from '../../shared/constants.js';

const TOKEN_KEY = 'ts.token';
const LOOK_KEY = 'ts.look';
const TIMEOUT = { ok: false, code: 'TIMEOUT', text: '응답이 늦어요. 잠시 뒤에 다시 해 주세요.' };

export function loadLook() {
  try { return JSON.parse(localStorage.getItem(LOOK_KEY)); } catch { return null; }
}
export function saveLook(look) {
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch { /* 저장 못 해도 괜찮다 */ }
}

export class Session {
  constructor() {
    this.ls = new Map();
    this.state = ST.DISCONNECTED;
    this.socket = null;
    this.token = null;
    this.self = null;
    this.players = new Map();
    this.lamps = new Map();
    this.stats = { visitors: 0, lanterns: 0, online: 0 };
    this.room = '';
    this.look = loadLook();
    this.wantRoom = false;
    this.online = false;
    this.end = null; // 'replaced' | 'kicked'
  }

  on(type, fn) {
    if (!this.ls.has(type)) this.ls.set(type, new Set());
    this.ls.get(type).add(fn);
    return () => this.ls.get(type)?.delete(fn);
  }
  emit(type, data) {
    for (const fn of this.ls.get(type) || []) {
      try { fn(data); } catch (e) { console.error(e); }
    }
  }
  setState(s) { this.state = s; this.emit('state', s); }

  async fetchToken(reuse = true) {
    const saved = reuse ? localStorage.getItem(TOKEN_KEY) : null;
    const res = await fetch('/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(saved ? { token: saved } : {}),
    });
    if (!res.ok) throw new Error(res.status === 429 ? '잠시 뒤에 다시 들어와 주세요.' : '정거장 문이 잠깐 닫혀 있어요.');
    const j = await res.json();
    this.token = j.token;
    try { localStorage.setItem(TOKEN_KEY, j.token); } catch { /* 사생활 보호 모드 */ }
  }

  // DISCONNECTED → CONNECTING → LOBBY
  async open() {
    if (this.socket?.connected) return;
    this.end = null;
    this.setState(ST.CONNECTING);
    try {
      await this.fetchToken();
    } catch (e) {
      this.setState(ST.DISCONNECTED);
      throw e;
    }
    if (this.socket) { this.socket.removeAllListeners(); this.socket.disconnect(); }
    const s = io({ auth: (cb) => cb({ token: this.token }), transports: ['websocket', 'polling'], reconnectionDelayMax: 4000 });
    this.socket = s;
    this.wire(s);
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('정거장에 닿지 못했어요. 잠시 뒤에 다시 시도해 주세요.')), 10_000);
      s.once('connect', () => { clearTimeout(t); resolve(); });
    }).catch((e) => { this.setState(ST.DISCONNECTED); s.disconnect(); throw e; });
  }

  wire(s) {
    s.on('connect', async () => {
      this.online = true;
      this.emit('connection', true);
      if (this.state === ST.CONNECTING || this.state === ST.DISCONNECTED) this.setState(ST.LOBBY);
      if (this.wantRoom && this.look) {
        // 잠깐 끊겼다가 돌아오면 자동으로 다시 입장 (서버가 자리를 기억해 둔다)
        this.setState(ST.LOBBY);
        const r = await this.join(this.look, true);
        if (!r.ok) this.emit('notice', { level: 'warn', text: r.text });
      }
    });
    s.on('connect_error', async (err) => {
      if (err?.message === 'NO_SESSION') {
        try { await this.fetchToken(false); } catch { /* 다음 재시도 때 다시 */ }
      }
    });
    s.on('disconnect', (reason) => {
      this.online = false;
      if (reason === 'io server disconnect' || reason === 'io client disconnect') {
        if (!this.end && reason === 'io server disconnect') this.end = 'kicked';
        this.wantRoom = false;
        this.setState(ST.DISCONNECTED);
        if (this.end) this.emit('ended', this.end);
      } else {
        this.emit('connection', false);
      }
    });

    s.on(EV.PLAYER_JOINED, (p) => { this.players.set(p.id, p); this.emit('add', p); this.emit('people'); });
    s.on(EV.PLAYER_MOVED, (m) => {
      const p = this.players.get(m.id);
      if (!p) return;
      Object.assign(p, m);
      this.emit('move', m);
    });
    s.on(EV.PLAYER_STATE_CHANGED, (c) => {
      const p = this.players.get(c.id);
      if (!p) return;
      Object.assign(p, c);
      this.emit('change', c);
      if ('status' in c || 'appearance' in c) this.emit('people');
    });
    s.on(EV.EMOTION_SENT, (e) => this.emit('emote', e));
    const gone = (reason) => ({ id }) => {
      if (!this.players.delete(id)) return;
      this.emit('remove', { id, reason });
      this.emit('people');
    };
    s.on(EV.LEAVE_ROOM, gone('leave'));
    s.on(EV.USER_DISCONNECTED, gone('disconnect'));
    s.on(EV.POSITION_CORRECTED, (c) => {
      if (!this.self) return;
      Object.assign(this.self, c);
      this.emit('corrected', c);
    });
    s.on(EV.OBJECT_STATE, (o) => {
      const until = Date.now() + (o.bright - o.now);
      this.lamps.set(o.id, until);
      this.emit('object', { id: o.id, until });
    });
    s.on(EV.STATS, (st) => { this.stats = st; this.emit('stats', st); });
    s.on(EV.NOTICE, (n) => this.emit('notice', n));
    s.on(EV.SESSION_REPLACED, () => { this.end = 'replaced'; });
  }

  request(ev, payload) {
    if (!this.socket?.connected) return Promise.resolve({ ok: false, code: 'OFFLINE', text: '연결이 끊겨 있어요. 다시 연결하는 중이에요.' });
    return new Promise((resolve) => {
      this.socket.timeout(6000).emit(ev, payload, (err, res) => resolve(err ? TIMEOUT : res || TIMEOUT));
    });
  }

  // LOBBY → IN_ROOM
  async join(look, rejoin = false) {
    this.look = look;
    saveLook(look);
    const r = await this.request(EV.JOIN_ROOM, look);
    if (!r.ok) return r;
    this.self = r.self;
    this.players = new Map(r.players.map((p) => [p.id, p]));
    this.lamps = new Map();
    for (const [id, until] of Object.entries(r.lamps || {})) this.lamps.set(id, Date.now() + (until - r.now));
    this.stats = r.stats;
    this.room = r.room;
    this.wantRoom = true;
    this.setState(ST.IN_ROOM);
    this.emit('joined', { rejoin });
    this.emit('people');
    this.emit('stats', this.stats);
    return r;
  }

  move(x, y, dir, anim) {
    if (this.state !== ST.IN_ROOM || !this.socket?.connected) return;
    this.self.x = x; this.self.y = y; this.self.dir = dir; this.self.anim = anim;
    this.socket.emit(EV.PLAYER_MOVED, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, dir, anim });
  }

  async interact(objectId, action) {
    const r = await this.request(EV.INTERACT, { objectId, action });
    if (r.ok && action === 'sit') {
      Object.assign(this.self, { x: r.x, y: r.y, dir: r.dir, sit: r.sit, anim: 'idle' });
      this.setState(ST.INTERACTING);
    }
    if (r.ok && r.stats) { this.stats = r.stats; this.emit('stats', r.stats); }
    return r;
  }

  async stand() {
    const r = await this.request(EV.INTERACT, { action: 'stand' });
    if (r.ok) {
      Object.assign(this.self, { x: r.x, y: r.y, sit: null, anim: 'idle' });
      this.setState(ST.IN_ROOM);
    }
    return r;
  }

  emote(kind, id) { return this.request(EV.EMOTION_SENT, { kind, id }); }

  async change(patch) {
    const r = await this.request(EV.PLAYER_STATE_CHANGED, patch);
    if (r.ok) {
      if ('status' in r) this.self.status = r.status;
      if ('appearance' in r) this.self.appearance = r.appearance;
      this.look = { appearance: this.self.appearance, status: this.self.status };
      saveLook(this.look);
      this.emit('selfChanged', r);
    }
    return r;
  }

  async block(id) {
    const r = await this.request(EV.BLOCK_USER, { targetId: id });
    if (r.ok) this.hide(r.hidden);
    return r;
  }
  hide(id) {
    if (!id || !this.players.delete(id)) return;
    this.emit('remove', { id, reason: 'block' });
    this.emit('people');
  }
  async clearBlocks() {
    const r = await this.request(EV.BLOCK_USER, { clearAll: true });
    if (r.ok) for (const p of r.restored || []) { this.players.set(p.id, p); this.emit('add', p); }
    if (r.ok) this.emit('people');
    return r;
  }
  async report(id, reason, alsoBlock) {
    const r = await this.request(EV.REPORT_USER, { targetId: id, reason, alsoBlock });
    if (r.ok && r.hidden) this.hide(r.hidden);
    return r;
  }

  // IN_ROOM → LEAVING → LOBBY
  async leave() {
    this.wantRoom = false;
    this.setState(ST.LEAVING);
    const r = await this.request(EV.LEAVE_ROOM);
    this.players.clear();
    this.self = null;
    this.setState(this.socket?.connected ? ST.LOBBY : ST.DISCONNECTED);
    this.emit('left');
    return r;
  }

  close() {
    this.wantRoom = false;
    if (this.socket) { this.socket.removeAllListeners(); this.socket.disconnect(); this.socket = null; }
    this.setState(ST.DISCONNECTED);
  }
}

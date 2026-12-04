// 한켠 TMI 게임쇼 · 방장(TV) 화면
// 이 페이지가 PeerJS 호스트가 되어 게임 전체를 진행한다. 서버는 없다.
import {
  CONFIG, $, $$, esc, parseLines, parseBalance, cleanText, normalize, chosung, maskWord,
  editDistance, shuffle, peerId, newPeer, keepAwake,
} from './common.js';
import { Board, COLORS, ERASER, SIZE } from './board.js';

const WORDS = parseLines(window.HANKYEON_WORDS);
const BALANCE = parseBalance(window.HANKYEON_BALANCE);

const SAVE_KEY = 'hankyeon-host-v1';
const SAVE_MAX_AGE = 6 * 60 * 60 * 1000;
const STAGES = ['balance', 'tmi', 'lie', 'draw'];
const META = {
  balance: {
    no: 1, short: '밸런스', title: '밸런스 게임', emoji: '⚖️',
    desc: ['TV에 뜨는 두 가지 중 하나를 휴대폰으로 골라요.', '점수는 없어요. 가볍게 몸풀기!', '결과가 나오면 왜 골랐는지 수다 타임 🗣️'],
  },
  tmi: {
    no: 2, short: '누구게?', title: '이 TMI, 누구게?', emoji: '🕵️',
    desc: ['아까 적은 TMI 답이 하나씩 TV에 떠요.', '누구의 답인지 휴대폰에서 이름을 골라요.', '맞히면 +100점. 내 답이 나오면 포커페이스 🤫'],
  },
  lie: {
    no: 3, short: '진실·거짓', title: '두 개의 진실, 하나의 거짓말', emoji: '🎭',
    desc: ['한 사람씩 문장 3개가 TV에 떠요.', '그중 거짓말 하나를 휴대폰으로 골라요.', '맞히면 +100점, 속인 사람 1명당 주인공 +50점'],
  },
  draw: {
    no: 4, short: '캐치마인드', title: '보너스: 캐치마인드', emoji: '🖌️',
    desc: ['그리는 사람 휴대폰에만 제시어가 보여요.', '나머지는 TV 그림을 보고 휴대폰에 정답 입력!', '빨리 맞힐수록 높은 점수 (50~150점), 그린 사람도 점수'],
  },
};
const VOTE_SEC = { balance: 15, tmi: 20, lie: 30 };
const PICK_SEC = 15;
const PTS = { tmi: 100, lie: 100, fool: 50, guessMin: 50, guessMax: 150, drawer: 150 };
const SETTINGS = [
  { k: 'balanceCount', label: '밸런스 질문', opts: [[3, '3개'], [5, '5개'], [7, '7개']] },
  { k: 'tmiPer', label: 'TMI 문제', opts: [[1, '1인당 1개'], [2, '1인당 2개']] },
  { k: 'drawSec', label: '그림 시간', opts: [[60, '60초'], [80, '80초'], [100, '100초']] },
  { k: 'laps', label: '그림 바퀴', opts: [[1, '1바퀴'], [2, '2바퀴']] },
  { k: 'hint', label: '초성 힌트', opts: [[true, '켜기'], [false, '끄기']] },
  { k: 'work', label: '회사 얘기 카운터', opts: [[false, '숨김'], [true, '켜기']] },
];

// ───────────────────────── 상태 ─────────────────────────
// G는 JSON으로 그대로 저장할 수 있는 값만 담는다(새로고침해도 이어가기 위해).
let G = null;
const conns = new Map(); // 참가자 id → PeerJS 연결
let peer = null;
let netOk = false;
let board = null;
let dynKeyShown = '';
let closeTimer = null;
let lastNextAt = 0;
let lastTickSec = null;

function makeCode() {
  return String(1000 + Math.floor(Math.random() * 9000));
}

function freshState(code) {
  return {
    v: 1, code, nextId: 1,
    phase: 'lobby', stage: null,
    settings: { balanceCount: 5, tmiPer: 2, drawSec: 80, laps: 1, hint: true, work: false, sound: true },
    players: [],
    balance: null, tmi: null, lie: null, draw: null,
    deadline: null, totalMs: 0,
    gains: {}, awards: null,
    usedBalance: [], usedWords: [],
    resumeFrom: null, played: false,
  };
}

function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!s || s.v !== 1 || Date.now() - s.savedAt > SAVE_MAX_AGE) return null;
    return s;
  } catch {
    return null;
  }
}

function save() {
  try {
    G.savedAt = Date.now();
    localStorage.setItem(SAVE_KEY, JSON.stringify(G));
  } catch { /* 저장 공간이 없으면 넘어간다 */ }
}

const P = (id) => G.players.find((p) => p.id === id);
const connected = () => G.players.filter((p) => p.connected);
const rankOf = (p) => 1 + G.players.filter((x) => x.score > p.score).length;

function gain(id, pts) {
  const p = P(id);
  if (!p || !pts) return;
  p.score += pts;
  G.gains[id] = (G.gains[id] || 0) + pts;
}

function setDeadline(sec) {
  G.totalMs = sec * 1000;
  G.deadline = Date.now() + G.totalMs;
  lastTickSec = null;
}

// ───────────────────────── 소리 ─────────────────────────
let actx = null;
function beep(freq, dur = 0.12, type = 'sine', vol = 0.14, when = 0) {
  if (!G.settings.sound) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t = actx.currentTime + when;
    const o = actx.createOscillator();
    const g = actx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(actx.destination);
    o.start(t);
    o.stop(t + dur + 0.02);
  } catch { /* 소리를 못 내도 게임은 계속 */ }
}
const sfx = {
  join: () => beep(660, 0.1),
  ok: () => { beep(784, 0.12); beep(1047, 0.2, 'sine', 0.14, 0.1); },
  start: () => { beep(523, 0.1); beep(784, 0.18, 'sine', 0.14, 0.12); },
  reveal: () => { beep(523, 0.1); beep(659, 0.1, 'sine', 0.14, 0.1); beep(784, 0.25, 'sine', 0.14, 0.2); },
  tick: () => beep(440, 0.05, 'square', 0.04),
  end: () => [523, 659, 784, 1047, 784, 1047].forEach((f, i) => beep(f, 0.22, 'triangle', 0.16, i * 0.16)),
};

// ───────────────────────── 통신 ─────────────────────────
function send(p, msg) {
  const c = conns.get(p.id);
  if (c && c.open) {
    try { c.send(msg); } catch { /* 끊긴 연결은 heartbeat가 정리한다 */ }
  }
}

function openPeer(attempt = 0) {
  peer = newPeer(peerId(G.code));
  const mine = peer;
  peer.on('open', () => { netOk = true; renderNet(); });
  peer.on('connection', onConnection);
  peer.on('disconnected', () => {
    if (mine !== peer) return;
    netOk = false;
    renderNet();
  });
  peer.on('error', (err) => {
    if (mine !== peer) return;
    if (err.type === 'unavailable-id') {
      peer.destroy();
      const untouched = G.phase === 'lobby' && !G.players.length && !G.played;
      if (untouched && attempt >= 1) {
        G.code = makeCode(); // 다른 사람이 쓰는 번호면 새 번호로
        renderLobbyStatic();
        save();
        openPeer(0);
      } else if (attempt < 6) {
        setTimeout(() => openPeer(attempt + 1), 1500); // 새로고침 직후엔 예전 연결이 정리될 때까지 잠깐 걸린다
      } else {
        showBlocker('이 방이 다른 탭이나 창에서 이미 열려 있어요.', '그 창을 닫고 새로고침하거나, 새 방을 만들어 주세요.');
      }
    } else {
      console.warn('[peer]', err.type, err.message);
    }
  });
}

setInterval(() => {
  // 시그널링 서버와 끊기면 다시 붙는다(이미 연결된 참가자는 영향 없음).
  if (peer && peer.disconnected && !peer.destroyed) {
    try { peer.reconnect(); } catch { /* 다음 주기에 다시 */ }
  }
  const now = Date.now();
  for (const p of G.players) {
    if (!p.connected) continue;
    if (now - (p.lastSeen || 0) > 12000) dropConn(conns.get(p.id));
    else send(p, { t: 'ping' });
  }
}, 3000);

function onConnection(conn) {
  conn.on('data', (m) => {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'join') return onJoin(conn, m);
    const p = P(conn._pid);
    if (!p || conns.get(p.id) !== conn) return;
    p.lastSeen = Date.now();
    switch (m.t) {
      case 'pong': break;
      case 'profile': onProfile(p, m); break;
      case 'vote': onVote(p, m); break;
      case 'pick': onPick(p, m); break;
      case 'st': onStroke(p, m); break;
      case 'undo': if (isDrawing(p)) board.undo(); break;
      case 'clear': if (isDrawing(p)) board.clear(); break;
      case 'guess': onGuess(p, m); break;
      default: break;
    }
  });
  conn.on('close', () => dropConn(conn));
  conn.on('error', () => dropConn(conn));
}

function dropConn(conn) {
  if (!conn || conn._dead) return;
  conn._dead = true;
  try { conn.close(); } catch { /* 이미 닫힘 */ }
  const p = P(conn._pid);
  if (!p || conns.get(p.id) !== conn) return;
  conns.delete(p.id);
  p.connected = false;
  // 로비에서 아무것도 안 쓰고 나간 사람은 자리를 비운다.
  if (G.phase === 'lobby' && !p.profile && !p.score) removePlayer(p);
  sync();
  maybeAllVoted();
  maybeAllGuessed();
}

function removePlayer(p) {
  const c = conns.get(p.id);
  conns.delete(p.id);
  if (c) { c._dead = true; try { c.close(); } catch { /* 무시 */ } }
  G.players = G.players.filter((x) => x !== p);
}

function reject(conn, reason) {
  try { conn.send({ t: 'reject', reason }); } catch { /* 무시 */ }
  conn._dead = true;
  setTimeout(() => { try { conn.close(); } catch { /* 무시 */ } }, 600);
}

function onJoin(conn, m) {
  const name = cleanText(m.name, 8);
  const key = String(m.key || '').slice(0, 64);
  if (!name || key.length < 8) return reject(conn, 'bad');

  let p = G.players.find((x) => x.key === key);
  const sameName = G.players.find((x) => x.name === name && x !== p);
  if (p) {
    if (!sameName) p.name = name;
  } else if (sameName) {
    // 같은 이름으로 다시 들어오면(이전 접속이 끊긴 상태일 때) 점수와 답을 이어받는다.
    if (sameName.connected) return reject(conn, 'name');
    p = sameName;
    p.key = key;
  } else {
    if (G.players.length >= CONFIG.maxPlayers) {
      const gone = G.phase === 'lobby' ? G.players.find((x) => !x.connected) : null;
      if (!gone) return reject(conn, 'full');
      removePlayer(gone);
    }
    p = { id: G.nextId++, key, name, score: 0, connected: false, profile: null, work: 0 };
    G.players.push(p);
    sfx.join();
  }

  const old = conns.get(p.id);
  if (old && old !== conn) {
    try { old.send({ t: 'replaced' }); } catch { /* 무시 */ }
    old._dead = true;
    setTimeout(() => { try { old.close(); } catch { /* 무시 */ } }, 300);
  }
  conns.set(p.id, conn);
  conn._pid = p.id;
  p.connected = true;
  p.lastSeen = Date.now();
  send(p, { t: 'joined', id: p.id, name: p.name });
  sync();
  if (isDrawing(p)) send(p, { t: 'strokes', list: board.strokes });
}

function onProfile(p, m) {
  const tmi = (Array.isArray(m.tmi) ? m.tmi : []).slice(0, 5)
    .map((x) => ({ q: cleanText(x && x.q, 60), a: cleanText(x && x.a, 30) }))
    .filter((x) => x.q && x.a);
  const s = (Array.isArray(m.lies && m.lies.s) ? m.lies.s : []).slice(0, 3).map((x) => cleanText(x, 40));
  const lie = Number(m.lies && m.lies.lie);
  if (tmi.length < 3 || s.length !== 3 || s.some((x) => !x) || ![0, 1, 2].includes(lie)) {
    return send(p, { t: 'profileErr' });
  }
  const first = !p.profile;
  p.profile = { tmi, lies: { s, lie } };
  if (first) sfx.join();
  // 캐치마인드 도중에 합류한 사람은 그리는 순서 맨 뒤에 넣는다.
  if (first && G.stage === 'draw' && G.draw && G.phase !== 'intro' && !G.draw.order.includes(p.id)) G.draw.order.push(p.id);
  sync();
}

// ───────────────────────── 진행 ─────────────────────────
function curItem() {
  const d = G.stage && G[G.stage];
  if (!d || G.stage === 'draw') return null;
  return d.list[d.idx] || null;
}

function startShow() {
  if (G.phase !== 'lobby' || connected().length < 2) return;
  G.players.forEach((p) => { p.score = 0; });
  G.balance = G.tmi = G.lie = G.draw = null;
  G.awards = null;
  G.played = true;
  gotoIntro(STAGES[0]);
}

function gotoIntro(stage) {
  clearTimeout(closeTimer);
  G.stage = stage;
  G.phase = 'intro';
  G.deadline = null;
  G.gains = {};
  sfx.start();
  sync();
}

function nextStage() {
  const i = STAGES.indexOf(G.stage) + 1;
  if (i >= STAGES.length) endShow();
  else gotoIntro(STAGES[i]);
}

function beginStage() {
  if (G.stage === 'balance') buildBalance();
  else if (G.stage === 'tmi') buildTmi();
  else if (G.stage === 'lie') buildLie();
  else if (G.stage === 'draw') { buildDraw(); return nextTurn(); }
  nextItem();
}

function buildBalance() {
  let pool = BALANCE.map((_, i) => i).filter((i) => !G.usedBalance.includes(i));
  if (pool.length < G.settings.balanceCount) { G.usedBalance = []; pool = BALANCE.map((_, i) => i); }
  const picks = shuffle(pool).slice(0, G.settings.balanceCount);
  G.usedBalance.push(...picks);
  G.balance = { idx: -1, list: picks.map((i) => ({ a: BALANCE[i].a, b: BALANCE[i].b, votes: {} })) };
}

function buildTmi() {
  const ps = G.players.filter((p) => p.profile);
  const used = {}; // 참가자 id → 이미 쓴 답 번호
  const usedQ = new Set();
  const list = [];
  let last = null;
  for (let round = 0; round < G.settings.tmiPer; round++) {
    const order = shuffle(ps);
    if (order.length > 1 && order[0].id === last) order.push(order.shift()); // 같은 사람이 연달아 나오지 않게
    for (const p of order) {
      used[p.id] = used[p.id] || [];
      const left = p.profile.tmi.map((_, i) => i).filter((i) => !used[p.id].includes(i));
      if (!left.length) continue;
      const fresh = left.filter((i) => !usedQ.has(p.profile.tmi[i].q));
      const pickFrom = fresh.length ? fresh : left;
      const i = pickFrom[Math.floor(Math.random() * pickFrom.length)];
      used[p.id].push(i);
      usedQ.add(p.profile.tmi[i].q);
      list.push({ pid: p.id, q: p.profile.tmi[i].q, a: p.profile.tmi[i].a, votes: {}, correct: 0, total: 0, done: false });
      last = p.id;
    }
  }
  G.tmi = { idx: -1, list };
}

function buildLie() {
  const ps = shuffle(G.players.filter((p) => p.profile));
  G.lie = {
    idx: -1,
    list: ps.map((p) => {
      const perm = shuffle([0, 1, 2]); // 화면에 보이는 순서를 섞는다
      return {
        pid: p.id,
        s: perm.map((i) => p.profile.lies.s[i]),
        lieAt: perm.indexOf(p.profile.lies.lie),
        votes: {}, fooled: 0, total: 0, done: false,
      };
    }),
  };
}

function buildDraw() {
  G.draw = { order: shuffle(connected().filter((p) => p.profile).map((p) => p.id)), lap: 0, pos: -1, turn: null, results: [] };
}

function nextItem() {
  if (G.stage === 'draw') return nextTurn();
  const d = G[G.stage];
  d.idx++;
  if (d.idx >= d.list.length) return nextStage();
  startVote();
}

function startVote() {
  clearTimeout(closeTimer);
  G.phase = 'vote';
  G.gains = {};
  setDeadline(VOTE_SEC[G.stage]);
  sync();
}

function eligibleVoters(it) {
  // 소개를 아직 안 쓴 사람은 휴대폰에 작성 화면이 떠 있으므로 기다리지 않는다.
  return connected().filter((p) => p.profile && (G.stage === 'balance' || p.id !== it.pid));
}

function onVote(p, m) {
  if (G.phase !== 'vote') return;
  const it = curItem();
  if (!it || it.votes[p.id] !== undefined) return;
  let v = m.v;
  if (G.stage === 'balance') {
    if (v !== 'a' && v !== 'b') return;
  } else if (G.stage === 'tmi') {
    v = Number(v);
    if (p.id === it.pid || v === p.id || !P(v)) return;
  } else if (G.stage === 'lie') {
    v = Number(v);
    if (p.id === it.pid || ![0, 1, 2].includes(v)) return;
  } else return;
  it.votes[p.id] = v;
  sync();
  maybeAllVoted();
}

function maybeAllVoted() {
  if (G.phase !== 'vote') return;
  const it = curItem();
  if (!it) return;
  const el = eligibleVoters(it);
  if (el.length && el.every((p) => it.votes[p.id] !== undefined)) {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { if (G.phase === 'vote' && curItem() === it) closeVote(); }, 800);
  }
}

function closeVote() {
  clearTimeout(closeTimer);
  const it = curItem();
  if (!it || G.phase !== 'vote') return;
  G.gains = {};
  const votes = Object.entries(it.votes).map(([id, v]) => [Number(id), v]);
  if (G.stage === 'tmi') {
    for (const [id, v] of votes) if (v === it.pid) { gain(id, PTS.tmi); it.correct++; }
    it.total = Math.max(votes.length, eligibleVoters(it).length);
  } else if (G.stage === 'lie') {
    for (const [id, v] of votes) {
      if (v === it.lieAt) gain(id, PTS.lie);
      else it.fooled++;
    }
    it.total = votes.length;
    gain(it.pid, PTS.fool * it.fooled);
  }
  it.done = true;
  G.phase = 'reveal';
  G.deadline = null;
  sfx.reveal();
  sync();
}

// ── 캐치마인드 ──
const turnNo = () => G.draw.lap * G.draw.order.length + G.draw.pos + 1;
const turnTotal = () => G.draw.order.length * G.settings.laps;
const isDrawing = (p) => G.phase === 'drawing' && G.draw && G.draw.turn && G.draw.turn.drawer === p.id;

function nextTurn() {
  const d = G.draw;
  for (let guard = 0; guard < 200; guard++) {
    d.pos++;
    if (d.pos >= d.order.length) { d.lap++; d.pos = 0; }
    if (!d.order.length || d.lap >= G.settings.laps) break;
    const p = P(d.order[d.pos]);
    if (p && p.connected && p.profile) return startPick(p); // 끊긴 사람 차례는 건너뛴다
  }
  nextStage();
}

function startPick(p) {
  let pool = WORDS.filter((w) => !G.usedWords.includes(w));
  if (pool.length < 3) { G.usedWords = []; pool = WORDS; }
  G.draw.turn = { drawer: p.id, choices: shuffle(pool).slice(0, 3), word: null, startedAt: 0, guessed: {}, hintOn: false };
  G.phase = 'pick';
  G.gains = {};
  setDeadline(PICK_SEC);
  board.clear();
  $('#dvFeed').innerHTML = '';
  sync();
}

function chooseWord(i) {
  const t = G.draw.turn;
  t.word = t.choices[i] || t.choices[0];
  G.usedWords.push(t.word);
  t.startedAt = Date.now();
  G.phase = 'drawing';
  setDeadline(G.settings.drawSec);
  board.clear();
  sfx.start();
  sync();
}

function onPick(p, m) {
  if (G.phase !== 'pick' || G.draw.turn.drawer !== p.id) return;
  const i = Number(m.i);
  if ([0, 1, 2].includes(i)) chooseWord(i);
}

function onStroke(p, m) {
  if (!isDrawing(p) || !Array.isArray(m.p) || m.p.length > 600) return;
  const c = m.c === ERASER ? ERASER : Math.min(COLORS.length - 1, Math.max(0, m.c | 0));
  const w = m.w ? 1 : 0;
  const pts = m.p.map((v) => Math.min(SIZE, Math.max(0, Number(v) || 0)));
  board.add(Number(m.id) || 0, c, w, pts);
}

function onGuess(p, m) {
  if (G.phase !== 'drawing') return;
  const t = G.draw.turn;
  if (t.drawer === p.id || t.guessed[p.id]) return;
  const text = cleanText(m.text, 24);
  if (!text) return;
  const g = normalize(text);
  const ans = normalize(t.word);
  if (g === ans) {
    const frac = Math.min(1, Math.max(0, (G.deadline - Date.now()) / G.totalMs));
    const pts = Math.round(PTS.guessMin + (PTS.guessMax - PTS.guessMin) * frac);
    t.guessed[p.id] = { pts, ms: Date.now() - t.startedAt };
    gain(p.id, pts);
    send(p, { t: 'result', ok: true, pts });
    pushFeed(`✅ <b>${esc(p.name)}</b> 정답! <em>+${pts}</em>`, 'ok');
    sfx.ok();
    sync();
    maybeAllGuessed();
    return;
  }
  // 거의 맞힌 답은 TV에 그대로 보이면 정답이 새니까 가린다.
  const close = g.length >= 2 && ans.length >= 2 && (editDistance(g, ans) <= 1 || g.includes(ans) || (ans.includes(g) && ans.length - g.length <= 1));
  send(p, { t: 'result', ok: false, close, text });
  pushFeed(close ? `<b>${esc(p.name)}</b> 아까워요! 🤏` : `<b>${esc(p.name)}</b> ${esc(text)}`, close ? 'close' : '');
}

function maybeAllGuessed() {
  if (G.phase !== 'drawing') return;
  const t = G.draw.turn;
  const guessers = connected().filter((p) => p.profile && p.id !== t.drawer);
  if (guessers.length && guessers.every((p) => t.guessed[p.id])) {
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => { if (G.phase === 'drawing' && G.draw.turn === t) endTurn(); }, 1200);
  }
}

function endTurn() {
  clearTimeout(closeTimer);
  if (G.phase !== 'drawing') return;
  const t = G.draw.turn;
  const guessers = G.players.filter((p) => p.id !== t.drawer && ((p.connected && p.profile) || t.guessed[p.id]));
  const correct = guessers.filter((p) => t.guessed[p.id]).length;
  t.drawerPts = guessers.length ? Math.round((PTS.drawer * correct) / guessers.length) : 0;
  t.correct = correct;
  t.total = guessers.length;
  gain(t.drawer, t.drawerPts);
  G.draw.results.push({ pid: t.drawer, word: t.word, correct, total: guessers.length });
  G.phase = 'reveal';
  G.deadline = null;
  sfx.reveal();
  sync();
}

// ── 시상 ──
function computeAwards() {
  const A = [];
  const name = (id) => (P(id) ? P(id).name : '?');
  const tl = ((G.tmi && G.tmi.list) || []).filter((x) => x.done && x.total > 0);
  if (tl.length) {
    const b = [...tl].sort((x, y) => x.correct / x.total - y.correct / y.total || x.correct - y.correct)[0];
    A.push({ emoji: '🕵️', title: '오늘의 TMI왕', name: name(b.pid), desc: `“${b.a}”`, sub: `${b.q} · 맞힌 사람 ${b.correct}/${b.total}명` });
  }
  const ll = ((G.lie && G.lie.list) || []).filter((x) => x.done && x.total > 0);
  if (ll.length) {
    const b = [...ll].sort((x, y) => y.fooled - x.fooled || y.fooled / y.total - x.fooled / x.total)[0];
    if (b.fooled > 0) A.push({ emoji: '🎭', title: '속임수 장인', name: name(b.pid), desc: `${b.fooled}명을 감쪽같이 속였어요`, sub: `거짓말: “${b.s[b.lieAt]}”` });
    else A.push({ emoji: '🎭', title: '속임수 장인', name: '수상자 없음', desc: '오늘은 모두 들통났어요', sub: '' });
  }
  const dl = ((G.draw && G.draw.results) || []).filter((x) => x.total > 0);
  if (dl.length) {
    const b = [...dl].sort((x, y) => x.correct / x.total - y.correct / y.total || x.correct - y.correct)[0];
    if (b.correct < b.total) A.push({ emoji: '🖍️', title: '오늘의 똥손상', name: name(b.pid), desc: `“${b.word}”`, sub: `맞힌 사람 ${b.correct}/${b.total}명` });
    else A.push({ emoji: '🖍️', title: '오늘의 똥손상', name: '수상자 없음', desc: '모두 금손! 그림을 전부 맞혔어요', sub: '' });
  }
  if (G.settings.work) {
    const b = [...G.players].sort((x, y) => (y.work || 0) - (x.work || 0))[0];
    if (b && b.work > 0) A.push({ emoji: '🚫', title: '회사 얘기 벌칙왕', name: b.name, desc: `회사 얘기 ${b.work}번`, sub: '' });
  }
  return A;
}

function endShow() {
  clearTimeout(closeTimer);
  G.phase = 'end';
  G.stage = null;
  G.deadline = null;
  G.awards = computeAwards();
  sfx.end();
  sync();
}

function backToLobby() {
  G.phase = 'lobby';
  G.stage = null;
  G.deadline = null;
  G.gains = {};
  G.awards = null;
  G.balance = G.tmi = G.lie = G.draw = null;
  G.players.forEach((p) => { p.score = 0; p.work = 0; });
  G.players = G.players.filter((p) => p.connected || p.profile);
  sync();
}

function continueResume() {
  if (G.phase !== 'resume') return;
  const from = G.resumeFrom;
  G.resumeFrom = null;
  if (G.stage === 'draw') {
    const p = P(G.draw.turn && G.draw.turn.drawer);
    if (p && p.connected) startPick(p);
    else nextTurn();
  } else if (from === 'vote' && curItem()) {
    curItem().votes = {};
    startVote();
  } else {
    G.phase = 'intro';
    sync();
  }
}

/** 방장의 "다음" 버튼(스페이스바). 단계마다 하는 일이 다르다. */
function hostNext() {
  const now = Date.now();
  if (now - lastNextAt < 350) return;
  lastNextAt = now;
  keepAwake();
  switch (G.phase) {
    case 'lobby': startShow(); break;
    case 'intro': beginStage(); break;
    case 'vote': closeVote(); break;
    case 'pick': chooseWord(Math.floor(Math.random() * 3)); break;
    case 'drawing': endTurn(); break;
    case 'reveal': nextItem(); break;
    case 'resume': continueResume(); break;
    default: break;
  }
}

function onDeadline() {
  if (G.phase === 'vote') closeVote();
  else if (G.phase === 'pick') chooseWord(Math.floor(Math.random() * 3));
  else if (G.phase === 'drawing') endTurn();
}

// ───────────────────────── 참가자에게 보내는 화면 정보 ─────────────────────────
function hintText(t) {
  return t.hintOn ? chosung(t.word) : maskWord(t.word);
}

function itemFor(p) {
  const st = G.stage;
  const ph = G.phase;
  const name = (id) => (P(id) ? P(id).name : '?');
  if (ph === 'intro') return { title: META[st].title, emoji: META[st].emoji, no: META[st].no, desc: META[st].desc };
  if (ph === 'end') {
    return {
      ranking: [...G.players].sort((a, b) => b.score - a.score).map((x) => ({ name: x.name, score: x.score, rank: rankOf(x) })),
      awards: G.awards || [],
    };
  }
  if (st === 'draw' && G.draw && G.draw.turn && ['pick', 'drawing', 'reveal'].includes(ph)) {
    const t = G.draw.turn;
    const isDrawer = t.drawer === p.id;
    const q = { n: turnNo(), total: turnTotal(), drawer: name(t.drawer), isDrawer };
    if (ph === 'pick' && isDrawer) q.choices = t.choices;
    if (ph === 'drawing') {
      q.hint = hintText(t);
      q.hintOn = t.hintOn;
      q.guessed = !!t.guessed[p.id];
      q.nCorrect = Object.keys(t.guessed).length;
      if (isDrawer) q.word = t.word;
      if (t.guessed[p.id]) q.gained = t.guessed[p.id].pts;
    }
    if (ph === 'reveal') {
      q.word = t.word;
      q.gained = G.gains[p.id] || 0;
      q.guessed = !!t.guessed[p.id];
      q.nCorrect = t.correct;
      q.nTotal = t.total;
    }
    return q;
  }
  const it = curItem();
  if (!it || (ph !== 'vote' && ph !== 'reveal')) return {};
  const d = G[st];
  const q = { n: d.idx + 1, total: d.list.length, my: it.votes[p.id] === undefined ? null : it.votes[p.id] };
  if (st === 'balance') {
    q.a = it.a;
    q.b = it.b;
    if (ph === 'reveal') {
      const vs = Object.values(it.votes);
      q.na = vs.filter((v) => v === 'a').length;
      q.nb = vs.filter((v) => v === 'b').length;
    }
  } else if (st === 'tmi') {
    q.question = it.q;
    q.answer = it.a;
    q.isAuthor = it.pid === p.id;
    q.options = G.players.filter((x) => x.id !== p.id).map((x) => ({ id: x.id, name: x.name }));
    if (ph === 'reveal') {
      q.author = name(it.pid);
      q.authorId = it.pid;
      q.correct = it.votes[p.id] === it.pid;
      q.gained = G.gains[p.id] || 0;
      q.nCorrect = it.correct;
      q.nTotal = it.total;
    }
  } else if (st === 'lie') {
    q.author = name(it.pid);
    q.isAuthor = it.pid === p.id;
    q.statements = it.s;
    if (ph === 'reveal') {
      q.lieAt = it.lieAt;
      q.correct = it.votes[p.id] === it.lieAt;
      q.gained = G.gains[p.id] || 0;
      q.fooled = it.fooled;
    }
  }
  return q;
}

function stateFor(p) {
  return {
    t: 'state',
    code: G.code,
    phase: G.phase,
    stage: G.stage,
    scored: G.played && !(G.stage === 'balance') && G.phase !== 'lobby',
    you: { id: p.id, name: p.name, score: p.score, rank: rankOf(p), done: !!p.profile },
    players: G.players.map((x) => ({ id: x.id, name: x.name, on: x.connected, done: !!x.profile })),
    remainMs: G.deadline ? Math.max(0, G.deadline - Date.now()) : null,
    totalMs: G.totalMs,
    q: itemFor(p),
  };
}

/** 상태가 바뀔 때마다 부른다: 저장 → TV 다시 그리기 → 참가자에게 전송 */
function sync() {
  save();
  render();
  for (const p of G.players) if (p.connected) send(p, stateFor(p));
}

// ───────────────────────── TV 그리기 ─────────────────────────
function qrSvg(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2},${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="참가 QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#3B2D22"/></svg>`;
}

function joinUrl() {
  const u = new URL('play.html', location.href);
  u.search = '?room=' + G.code;
  u.hash = '';
  return u.href;
}

function renderLobbyStatic() {
  const url = joinUrl();
  const svg = qrSvg(url);
  $('#qr').innerHTML = svg;
  $('#miniQr').innerHTML = svg;
  $('#code').textContent = G.code;
  $('#miniCode').textContent = '방 코드 ' + G.code;
  $('#joinUrl').textContent = url.replace(/^https?:\/\//, '');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  $('#localWarn').hidden = !local;
  if (local) $('#localWarn').textContent = '⚠️ 지금 주소(localhost)는 이 컴퓨터에서만 열려요. 휴대폰으로 들어오려면 GitHub Pages 주소나 같은 와이파이의 컴퓨터 IP 주소로 이 페이지를 여세요.';
}

function chip(name, cls = '') {
  return `<span class="chip ${cls}">${esc(name)}</span>`;
}

function renderLobby() {
  const slots = [];
  for (let i = 0; i < CONFIG.maxPlayers; i++) {
    const p = G.players[i];
    if (!p) { slots.push('<div class="slot empty">빈 자리</div>'); continue; }
    const st = !p.connected ? ['off', '연결 끊김'] : p.profile ? ['ready', '준비 완료 ✅'] : ['writing', '작성 중 ✍️'];
    slots.push(`<button class="slot ${st[0]}" data-act="kick" data-id="${p.id}" title="눌러서 내보내기"><b>${esc(p.name)}</b><span>${st[1]}</span></button>`);
  }
  $('#lobbyPlayers').innerHTML = slots.join('');
  $('#playerCount').textContent = `${G.players.length}/${CONFIG.maxPlayers}`;
  $('#settings').innerHTML = SETTINGS.map((s) => `
    <div class="set-row"><span class="set-label">${s.label}</span><span class="seg">${s.opts.map(([v, l]) =>
      `<button class="${G.settings[s.k] === v ? 'on' : ''}" data-act="set" data-k="${s.k}" data-v='${JSON.stringify(v)}'>${l}</button>`).join('')}</span></div>`).join('');
  const on = connected();
  const writing = on.filter((p) => !p.profile).length;
  $('#startBtn').disabled = on.length < 2;
  $('#startNote').textContent = on.length < 2
    ? '2명 이상 들어오면 시작할 수 있어요. (3명 이상을 추천해요)'
    : writing ? `아직 ${writing}명이 쓰는 중이에요. 다 쓴 뒤에 시작하는 걸 추천해요.` : '모두 준비 완료! 시작해도 좋아요.';
}

function renderStepper() {
  const cur = G.phase === 'end' ? STAGES.length : STAGES.indexOf(G.stage);
  $('#stepper').innerHTML = [...STAGES.map((s) => META[s].short), '시상'].map((label, i) =>
    `<li class="${i < cur ? 'done' : i === cur ? 'on' : ''}"><i>${i + 1}</i>${label}</li>`).join('');
}

function renderScoreboard() {
  const st = G.stage;
  const ph = G.phase;
  const it = curItem();
  const t = st === 'draw' && G.draw ? G.draw.turn : null;
  const showScore = st !== 'balance';
  const list = showScore ? [...G.players].sort((a, b) => b.score - a.score) : G.players;
  $('#scoreboard').innerHTML = list.map((p) => {
    let mark = '';
    if (ph === 'vote' && it) {
      // TMI는 "아직 안 누른 사람 = 주인공"으로 들키지 않게 개인별 표시를 숨긴다.
      if (st === 'lie' && it.pid === p.id) mark = '<span class="mk star">주인공</span>';
      else if (st !== 'tmi' && it.votes[p.id] !== undefined) mark = '<span class="mk ok">✓</span>';
    } else if (t && (ph === 'pick' || ph === 'drawing')) {
      if (t.drawer === p.id) mark = '<span class="mk star">🖌</span>';
      else if (t.guessed[p.id]) mark = '<span class="mk ok">✓</span>';
    }
    if (ph === 'reveal' && G.gains[p.id]) mark = `<span class="mk gain">+${G.gains[p.id]}</span>`;
    return `<li class="${p.connected ? '' : 'off'}">
      <span class="sb-rank">${showScore ? rankOf(p) : '·'}</span>
      <span class="sb-name">${esc(p.name)}${p.connected ? '' : ' <small>끊김</small>'}</span>
      ${mark}<span class="sb-score">${showScore ? p.score : ''}</span></li>`;
  }).join('');
}

function qHead(label, n, total, title, countBind) {
  return `<div class="q-head"><span class="q-no">${label} ${n}/${total}</span><span class="q-title">${title}</span>${countBind ? '<span class="q-count" data-bind="count"></span>' : ''}</div>`;
}

function sizeClass(text, steps) {
  const len = [...String(text)].length;
  for (const [max, cls] of steps) if (len <= max) return cls;
  return steps[steps.length - 1][1];
}

function viewIntro() {
  const m = META[G.stage];
  return `<div class="intro">
    <div class="intro-no">STAGE ${m.no}</div>
    <div class="intro-emoji">${m.emoji}</div>
    <h1>${m.title}</h1>
    <ul>${m.desc.map((d) => `<li>${d}</li>`).join('')}</ul>
    <p class="intro-hint">방장이 <b>시작</b>을 누르면 출발해요</p>
  </div>`;
}

function viewResume() {
  return `<div class="intro">
    <div class="intro-emoji">🔌</div>
    <h1>게임을 이어갑니다</h1>
    <ul><li>화면이 새로고침되어 잠시 멈췄어요.</li><li>참가자 휴대폰이 다시 연결되면 <b>이어서 하기</b>를 눌러 주세요.</li><li>점수와 진행 상황은 그대로예요.</li></ul>
    <div class="chips big">${G.players.map((p) => chip(p.name, p.connected ? 'on' : 'dim')).join('')}</div>
  </div>`;
}

function viewBalance(reveal) {
  const d = G.balance;
  const it = curItem();
  const vs = Object.entries(it.votes);
  const side = (k) => vs.filter(([, v]) => v === k).map(([id]) => P(Number(id))).filter(Boolean);
  const na = side('a').length;
  const nb = side('b').length;
  const tot = na + nb;
  const pctA = tot ? Math.round((na / tot) * 100) : 0;
  const pct = (k) => (tot ? (k === 'a' ? pctA : 100 - pctA) : 0); // 두 쪽 합이 항상 100%가 되게
  const card = (k, text, n) => `
    <div class="bal-card ${k} ${reveal && tot && n === Math.max(na, nb) ? 'win' : ''}" ${reveal ? `style="flex-grow:${tot ? 0.6 + n / tot : 1}"` : ''}>
      <span class="bal-tag">${k.toUpperCase()}</span>
      <p class="${sizeClass(text, [[8, 'xl'], [14, 'lg'], [99, 'md']])}">${esc(text)}</p>
      ${reveal ? `<div class="bal-pct">${pct(k)}<small>%</small></div><div class="chips">${side(k).map((p) => chip(p.name)).join('') || '<span class="none">아무도 없음</span>'}</div>` : ''}
    </div>`;
  return `${qHead('Q', d.idx + 1, d.list.length, reveal ? '결과 공개! 왜 골랐는지 얘기해 봐요' : '둘 중 하나만 고른다면?', !reveal)}
    <div class="bal ${reveal ? 'reveal' : ''}">${card('a', it.a, na)}<div class="vs">VS</div>${card('b', it.b, nb)}</div>`;
}

function viewTmi(reveal) {
  const d = G.tmi;
  const it = curItem();
  const head = qHead('TMI', d.idx + 1, d.list.length, reveal ? '주인공 공개!' : '이 TMI, 누구게?', !reveal);
  const card = `<div class="tmi-card ${reveal ? 'small' : ''}">
      <div class="tmi-q">Q. ${esc(it.q)}</div>
      <div class="tmi-a ${sizeClass(it.a, [[8, 'xl'], [16, 'lg'], [99, 'md']])}">“${esc(it.a)}”</div>
    </div>`;
  if (!reveal) return `${head}${card}<p class="foot-hint">휴대폰에서 이 답의 주인을 골라 주세요 📱</p>`;
  const author = P(it.pid);
  const groups = {};
  for (const [id, v] of Object.entries(it.votes)) (groups[v] = groups[v] || []).push(P(Number(id)));
  const rows = Object.keys(groups).map(Number).sort((a, b) => (b === it.pid) - (a === it.pid) || groups[b].length - groups[a].length)
    .map((target) => `<div class="dist-row ${target === it.pid ? 'right' : ''}">
        <span class="dist-target">${esc(P(target) ? P(target).name : '?')}${target === it.pid ? ' <em>정답</em>' : ''}</span>
        <span class="dist-arrow">←</span>
        <span class="chips">${groups[target].filter(Boolean).map((p) => chip(p.name, target === it.pid ? 'ok' : '')).join('')}</span>
        ${target === it.pid ? `<span class="dist-pts">+${PTS.tmi}</span>` : ''}
      </div>`).join('');
  const many = Object.keys(groups).length > 4 ? 'many' : '';
  return `${head}${card}
    <div class="tmi-reveal ${many}">
      <div class="tmi-author"><span>이 답의 주인은</span><b>${esc(author ? author.name : '?')}</b></div>
      <div class="dist ${many}">${rows || '<p class="none">아무도 고르지 않았어요</p>'}</div>
    </div>`;
}

function viewLie(reveal) {
  const d = G.lie;
  const it = curItem();
  const author = P(it.pid);
  const head = qHead('진실·거짓', d.idx + 1, d.list.length, `<b>${esc(author ? author.name : '?')}</b>님의 세 문장 — ${reveal ? '거짓말은 이것!' : '거짓말은 몇 번?'}`, !reveal);
  const items = it.s.map((text, i) => {
    const voters = Object.entries(it.votes).filter(([, v]) => v === i).map(([id]) => P(Number(id))).filter(Boolean);
    const cls = reveal ? (i === it.lieAt ? 'is-lie' : 'is-true') : '';
    return `<div class="lie-item ${cls}">
      <span class="lie-num">${i + 1}</span>
      <p class="${sizeClass(text, [[18, 'lg'], [99, 'md']])}">${esc(text)}</p>
      ${reveal ? `<span class="stamp">${i === it.lieAt ? '거짓말!' : '진실'}</span>` : ''}
      ${reveal ? `<div class="chips">${voters.map((p) => chip(p.name, i === it.lieAt ? 'ok' : '')).join('')}</div>` : ''}
    </div>`;
  }).join('');
  const foot = reveal
    ? `<p class="foot-hint">${it.fooled ? `${esc(author ? author.name : '?')}님이 <b>${it.fooled}명</b>을 속였어요! <em>+${PTS.fool * it.fooled}</em>` : '아무도 속지 않았어요 👀'}</p>`
    : '<p class="foot-hint">휴대폰에서 거짓말 번호를 골라 주세요 📱</p>';
  return `${head}<div class="lie-list">${items}</div>${foot}`;
}

function viewEnd() {
  const ranking = [...G.players].sort((a, b) => b.score - a.score);
  const medal = ['🥇', '🥈', '🥉'];
  return `<div class="end">
    <h1>🏆 오늘의 결과</h1>
    <div class="end-cols">
      <ol class="rank ${ranking.length > 5 ? 'many' : ''}">${ranking.map((p) => {
        const r = rankOf(p);
        return `<li class="r${r}"><span class="rank-no">${medal[r - 1] || r}</span><span class="rank-name">${esc(p.name)}</span><span class="rank-score">${p.score}<small>점</small></span></li>`;
      }).join('')}</ol>
      <div class="awards ${(G.awards || []).length > 3 ? 'many' : ''}">${(G.awards || []).map((a) => `
        <div class="award"><div class="award-emoji">${a.emoji}</div>
          <div class="award-body"><div class="award-title">${esc(a.title)}</div><div class="award-name">${esc(a.name)}</div>
          <div class="award-desc">${esc(a.desc)}</div>${a.sub ? `<div class="award-sub">${esc(a.sub)}</div>` : ''}</div></div>`).join('') || '<p class="none">시상 내역이 없어요</p>'}
      </div>
    </div>
    <div class="end-actions">
      <button class="btn btn-primary" data-act="again">한 판 더 (로비로)</button>
      <button class="btn btn-ghost" data-act="newroom">새 방 만들기</button>
    </div>
  </div>`;
}

function renderDyn() {
  const it = curItem();
  const key = [G.phase, G.stage, it ? G[G.stage].idx : ''].join(':');
  const el = $('#dynView');
  // 화면 종류가 그대로면 통째로 다시 그리지 않는다(등장 애니메이션이 반복되지 않게).
  if (key !== dynKeyShown || G.phase === 'resume' || G.phase === 'end') {
    dynKeyShown = key;
    let html = '';
    if (G.phase === 'intro') html = viewIntro();
    else if (G.phase === 'resume') html = viewResume();
    else if (G.phase === 'end') html = viewEnd();
    else if (G.stage === 'balance') html = viewBalance(G.phase === 'reveal');
    else if (G.stage === 'tmi') html = viewTmi(G.phase === 'reveal');
    else if (G.stage === 'lie') html = viewLie(G.phase === 'reveal');
    el.innerHTML = html;
  }
  const count = $('[data-bind="count"]', el);
  if (count && it) count.textContent = `응답 ${Object.keys(it.votes).length}/${eligibleVoters(it).length}명`;
}

function renderDraw() {
  const t = G.draw.turn;
  const drawer = P(t.drawer);
  const dn = esc(drawer ? drawer.name : '?');
  $('#dvTurn').textContent = `그림 ${turnNo()}/${turnTotal()}`;
  $('#dvDrawer').innerHTML = `🖌 <b>${dn}</b>님이 그려요`;
  const ov = $('#dvOverlay');
  const banner = $('#dvBanner');
  ov.hidden = G.phase !== 'pick';
  banner.hidden = G.phase !== 'reveal';
  const boxes = (text) => [...text].map((ch) => (ch === ' ' ? '<i class="sp"></i>' : `<i>${esc(ch)}</i>`)).join('');
  if (G.phase === 'pick') {
    ov.innerHTML = `<div class="ov-emoji">🤔</div><p><b>${dn}</b>님이<br>제시어를 고르는 중…</p>`;
    $('#dvHintLabel').textContent = '제시어';
    $('#dvHint').innerHTML = '<i>?</i>';
  } else if (G.phase === 'drawing') {
    const len = [...t.word].filter((c) => c !== ' ').length;
    $('#dvHintLabel').textContent = `제시어 · ${len}글자${t.hintOn ? ' · 초성 힌트!' : ''}`;
    $('#dvHint').innerHTML = boxes(hintText(t));
    $('#dvHint').className = 'dv-hint ' + (len > 8 ? 'tiny' : len > 6 ? 'small' : '');
  } else {
    $('#dvHintLabel').textContent = '정답';
    $('#dvHint').innerHTML = `<span class="answer">${esc(t.word)}</span>`;
    $('#dvHint').className = 'dv-hint';
    banner.innerHTML = `<span>정답은 <b>${esc(t.word)}</b></span><span>맞힌 사람 ${t.correct}/${t.total}명</span><span>${dn} <em>+${t.drawerPts}</em></span>`;
  }
}

function pushFeed(html, cls) {
  const feed = $('#dvFeed');
  const el = document.createElement('div');
  el.className = 'fi ' + (cls || '');
  el.innerHTML = html;
  feed.appendChild(el);
  while (feed.children.length > 9) feed.firstChild.remove();
}

function renderWork() {
  const el = $('#workCounter');
  const show = G.settings.work && G.phase !== 'lobby' && G.phase !== 'end';
  el.hidden = !show;
  document.body.classList.toggle('has-work', show);
  if (!show) return;
  el.innerHTML = `<div class="wc-title" title="이름을 누르면 +1, 오른쪽 클릭하면 -1">🚫 회사 얘기</div>
    <div class="wc-list">${G.players.map((p) => `<button data-act="work" data-id="${p.id}">${esc(p.name)} <b>${p.work || 0}</b></button>`).join('')}</div>`;
}

function renderNet() {
  const el = $('#netBadge');
  el.hidden = netOk;
  el.textContent = '📡 연결 서버에 다시 접속하는 중… (이미 들어온 사람은 계속 할 수 있어요)';
}

function showBlocker(title, body) {
  const el = $('#blocker');
  el.hidden = false;
  el.innerHTML = `<div class="blocker-box"><h2>${esc(title)}</h2><p>${esc(body)}</p><button class="btn btn-primary" data-act="newroom-now">새 방 만들기</button></div>`;
}

function render() {
  const ph = G.phase;
  document.body.dataset.phase = ph;
  document.body.dataset.stage = G.stage || '';
  const drawMode = G.stage === 'draw' && ['pick', 'drawing', 'reveal'].includes(ph);
  $('#lobbyView').hidden = ph !== 'lobby';
  $('#drawView').hidden = !drawMode;
  $('#dynView').hidden = ph === 'lobby' || drawMode;
  renderStepper();
  if (ph === 'lobby') renderLobby();
  else if (drawMode) renderDraw();
  else renderDyn();
  renderScoreboard();
  renderWork();
  $('#nextLabel').textContent = { intro: '시작 ▶', vote: '지금 마감 ⏹', pick: '아무거나 고르기', drawing: '그만 그리기 ⏹', reveal: '다음 ▶', resume: '이어서 하기 ▶' }[ph] || '다음 ▶';
  $('#soundBtn').textContent = G.settings.sound ? '🔊' : '🔇';
  updateTimer();
}

function updateTimer() {
  const el = $('#timer');
  const bar = $('#timerbar i');
  if (!G.deadline) {
    el.hidden = true;
    bar.style.width = '0%';
    return;
  }
  const rem = Math.max(0, G.deadline - Date.now());
  const sec = Math.ceil(rem / 1000);
  el.hidden = false;
  $('#timerNum').textContent = sec;
  el.classList.toggle('hurry', sec <= 5);
  bar.style.width = `${(rem / G.totalMs) * 100}%`;
}

function tick() {
  if (!G.deadline) return;
  updateTimer();
  const rem = G.deadline - Date.now();
  if (G.phase === 'drawing' && G.settings.hint && !G.draw.turn.hintOn && rem <= G.totalMs * 0.5) {
    G.draw.turn.hintOn = true;
    sync();
  }
  if (rem <= 0) return onDeadline();
  const sec = Math.ceil(rem / 1000);
  if (sec <= 5 && sec !== lastTickSec && G.phase !== 'pick') { lastTickSec = sec; sfx.tick(); }
}

// ───────────────────────── 버튼·키보드 ─────────────────────────
function newRoom() {
  try { localStorage.removeItem(SAVE_KEY); } catch { /* 무시 */ }
  location.href = location.pathname + '?new=1';
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  b.blur(); // 버튼에 초점이 남아 스페이스바가 엉뚱한 버튼을 누르지 않게
  const act = b.dataset.act;
  const id = Number(b.dataset.id);
  if (act === 'start' || act === 'next') hostNext();
  else if (act === 'skip') {
    if (G.phase === 'lobby' || G.phase === 'end' || G.phase === 'resume') return;
    if (G.phase === 'intro' || confirm(`"${META[G.stage].title}" 단계를 건너뛸까요?`)) nextStage();
  } else if (act === 'set') {
    G.settings[b.dataset.k] = JSON.parse(b.dataset.v);
    sync();
  } else if (act === 'kick') {
    const p = P(id);
    if (p && G.phase === 'lobby' && confirm(`${p.name}님을 내보낼까요?`)) {
      send(p, { t: 'kicked' });
      setTimeout(() => { removePlayer(p); sync(); }, 150);
    }
  } else if (act === 'work') {
    const p = P(id);
    if (p) { p.work = (p.work || 0) + 1; save(); renderWork(); }
  } else if (act === 'sound') {
    G.settings.sound = !G.settings.sound;
    save();
    render();
  } else if (act === 'fullscreen') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  } else if (act === 'again') {
    backToLobby();
  } else if (act === 'newroom') {
    if (confirm('새 방을 만들까요? 지금 방의 참가자·점수·답변이 모두 지워져요.')) newRoom();
  } else if (act === 'newroom-now') {
    newRoom();
  }
});

// 회사 얘기 카운터: 오른쪽 클릭으로 -1
document.addEventListener('contextmenu', (e) => {
  const b = e.target.closest('[data-act="work"]');
  if (!b) return;
  e.preventDefault();
  const p = P(Number(b.dataset.id));
  if (p) { p.work = Math.max(0, (p.work || 0) - 1); save(); renderWork(); }
});

document.addEventListener('keydown', (e) => {
  if (e.repeat || e.target.closest('input, textarea, select')) return;
  if (e.code === 'Space' || e.code === 'ArrowRight' || e.code === 'Enter') {
    if (G.phase === 'lobby' || G.phase === 'end') return; // 로비·시상 화면에서는 실수 방지를 위해 버튼으로만
    e.preventDefault();
    hostNext();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (G.phase !== 'lobby' && G.phase !== 'end') { e.preventDefault(); e.returnValue = ''; }
});
document.addEventListener('visibilitychange', keepAwake);

// ───────────────────────── 시작 ─────────────────────────
function init() {
  const params = new URLSearchParams(location.search);
  const saved = params.has('new') ? null : loadSaved();
  if (params.has('new')) history.replaceState(null, '', location.pathname);
  if (saved) {
    G = saved;
    G.players.forEach((p) => { p.connected = false; });
    if (['vote', 'pick', 'drawing'].includes(G.phase)) {
      // 시간이 걸린 단계에서 새로고침됐으면, 참가자가 다시 붙을 때까지 멈춰 둔다.
      G.resumeFrom = G.phase;
      G.phase = 'resume';
      G.deadline = null;
    }
    if (G.phase === 'lobby') G.players = G.players.filter((p) => p.profile);
  } else {
    G = freshState(makeCode());
  }
  board = new Board($('#board'));
  renderLobbyStatic();
  save();
  render();
  openPeer();
  setInterval(tick, 200);
  keepAwake();
  window.__hankyeon = { get G() { return G; }, board, render }; // 자동 테스트·점검용
}

init();

// 한켠 게임쇼 · 방장(TV) 화면
// 이 페이지가 PeerJS 호스트가 되어 게임 전체를 진행한다. 서버는 없다.
// 모드 두 가지: 'xmas' 크리스마스 파티(밸런스 게임·캐치마인드, 기본값) / 'full' 전체 게임쇼(TMI·진실거짓 포함)
// 흐름: 로비(입장: 이름 → 취향 3개 → 밸런스 질문 전부) → 게임 고르기 → 고른 게임 → 게임 고르기 → … → 끝내기
//       크리스마스 모드는 로비에서 '밸런스 게임 시작' · '캐치마인드 시작'으로 게임에 바로 들어갈 수 있다.
//       캐치마인드 한 차례: 제시어 고르기(pick) → 그리기(drawing, 답은 가려 둠) → 그리기 끝(closed)
//                          → 답 공개(answers) → 정답 공개(reveal, 이때 점수 반영) → 다음 그림
//       올해 있었던 일: 휴대폰에 적기(write, 몇 명 냈는지만 TV에) → 전체 공개(board, 이름 가린 목록. 항목을 누르면 쓴 사람 공개)
//       로비·게임 고르기에서 "참가자 취향 보기" 화면(TV 공유용)을 열 수 있다.
// 이 파일은 관리자 비밀번호를 통과한 뒤에 gate.js가 불러온다.
import {
  CONFIG, $, $$, esc, NEXT_INFO, parseBalance, checkBalanceText, checkWordsText, wordsToText, WORD_MAX, TOPIC_MAX, cleanText, normalize, chosung, maskWord,
  YEAR_MAX, YEAR_PROMPT_MAX, YEAR_PROMPT_DEFAULT, checkYearText,
  editDistance, shuffle, peerId, newPeer, keepAwake, letItSnow, flySanta,
} from './common.js';
import { Board, COLORS, ERASER, SIZE } from './board.js';
import { relayListen, relayOk } from './relay.js';

const BALANCE_DEFAULT_TEXT = { xmas: String(window.HANKYEON_BALANCE_XMAS || '').trim(), full: String(window.HANKYEON_BALANCE || '').trim() };
// 캐치마인드 제시어: 크리스마스 모드는 크리스마스·겨울·연말 묶음만, 전체 모드는 일반 묶음까지 쓴다.
const WORDS_DEFAULT_TEXT = {
  xmas: String(window.HANKYEON_WORDS_XMAS || '').trim(),
  full: (String(window.HANKYEON_WORDS_XMAS || '').trim() + '\n\n' + String(window.HANKYEON_WORDS || '').trim()).trim(),
};

const SAVE_KEY = 'hankyeon-host-v2';
const BAL_KEY = 'hankyeon-balance-custom-v2'; // 관리자가 로비에서 고친 밸런스 질문(모드별). 기본 질문을 통째로 바꾸면 버전을 올려 예전 저장값을 쓰지 않는다(v1: 12/18까지).
const WORDS_KEY = 'hankyeon-words-custom-v1'; // 관리자가 로비에서 고친 캐치마인드 제시어(모드별)
const YEAR_KEY = 'hankyeon-year-custom-v1'; // 관리자가 로비에서 고친 '올해 있었던 일' 질문 문구(모드별)
const TASTE_MAX = 14; // 취향 한 칸의 글자 수(TV에 8명이 한 화면에 들어가는 길이)
// 로비에서 고칠 수 있는 문항 세 가지
const EDITS = {
  balance: { key: BAL_KEY, defaults: BALANCE_DEFAULT_TEXT, check: checkBalanceText, min: 1 },
  words: { key: WORDS_KEY, defaults: WORDS_DEFAULT_TEXT, check: checkWordsText, min: 3 },
  year: { key: YEAR_KEY, defaults: { xmas: YEAR_PROMPT_DEFAULT, full: YEAR_PROMPT_DEFAULT }, check: checkYearText, min: 1, only: 'xmas' },
};
const SAVE_MAX_AGE = 6 * 60 * 60 * 1000;
const MODES = {
  xmas: { label: '🎄 크리스마스 파티', title: '메리 크리스마스', stages: ['balance', 'draw', 'year'] },
  full: { label: '전체 게임쇼', title: 'TMI 게임쇼', stages: ['balance', 'tmi', 'lie', 'draw'] },
};
const META = {
  balance: {
    short: '밸런스', title: '밸런스 게임', emoji: '⚖️', tag: '입장할 때 고른 답을 하나씩 공개해요',
    desc: ['입장할 때 골라 둔 답을 질문 하나씩 공개해요.', '누가 어느 쪽을 골랐을지 먼저 맞혀 보세요.', '정답도 점수도 없어요. 왜 골랐는지 한마디씩 🗣️'],
  },
  tmi: {
    short: '누구게?', title: '이 TMI, 누구게?', emoji: '🕵️', tag: '이 답의 주인은 누구일까요?',
    desc: ['아까 적은 TMI 답이 하나씩 TV에 떠요.', '누구의 답인지 휴대폰에서 이름을 골라요.', '맞히면 +100점. 내 답이 나오면 포커페이스 🤫'],
  },
  lie: {
    short: '진실·거짓', title: '두 개의 진실, 하나의 거짓말', emoji: '🎭', tag: '세 문장 중 거짓말 하나 찾기',
    desc: ['한 사람씩 문장 3개가 TV에 떠요.', '그중 거짓말 하나를 휴대폰으로 골라요.', '맞히면 +100점, 속인 사람 1명당 주인공 +50점'],
  },
  draw: {
    short: '캐치마인드', title: '캐치마인드', emoji: '🖌️', tag: '한 명이 그리고 나머지가 맞혀요',
    desc: ['그리는 사람 휴대폰에만 제시어가 보여요.', '나머지는 TV 그림을 보고 휴대폰에 답을 적어요. 답은 바꿀 수 있어요.', '모두의 답과 정답은 마지막에 한꺼번에 공개! 빨리 맞힐수록 높은 점수 (50~150점)'],
  },
  year: {
    short: '올해 있었던 일', title: '올해 있었던 일', emoji: '🗓️', tag: '누구의 한 해였을까요?',
    desc: ['올 한 해 있었던 일을 휴대폰에 적어요. 보낸 뒤에도 고칠 수 있어요.', '모두 적으면 TV에 이름을 가린 채 한꺼번에 공개!', '누가 적었는지 맞혀 본 뒤 하나씩 이름을 공개해요 🎁'],
  },
};
const VOTE_SEC = { tmi: 20, lie: 30 };
const PICK_SEC = 15;
const HINT_AT_SEC = 15; // 그리기 시간이 이만큼 남으면 초성 힌트를 보여 준다
const DRAW_PHASES = ['pick', 'drawing', 'closed', 'answers', 'reveal']; // 캐치마인드 화면을 쓰는 단계
const PTS = { tmi: 100, lie: 100, fool: 50, guessMin: 50, guessMax: 150, drawer: 150 };
// 크리스마스 파티 모드에서만 바뀌는 안내 문구
const META_XMAS = {
  balance: { emoji: '🥂' },
  draw: { title: '크리스마스 캐치마인드', emoji: '☃️' },
};
const DRAW_SEC_DEFAULT = 60; // 그림 그리는 시간 기본값(초). 로비 설정에서 60·80·100초로 바꿀 수 있다
const SETTINGS_V = 2; // 설정 기본값 판. 2: 그림 시간 기본 60초(예전 기본 80초)
const SETTINGS = [
  { k: 'tmiPer', label: 'TMI 문제', opts: [[1, '1인당 1개'], [2, '1인당 2개']], only: 'full' },
  { k: 'drawSec', label: '그림 시간', opts: [[60, '60초'], [80, '80초'], [100, '100초']] },
  { k: 'laps', label: '그림 바퀴', opts: [[1, '1바퀴'], [2, '2바퀴']] },
  { k: 'hint', label: '초성 힌트', opts: [[true, `${HINT_AT_SEC}초 남으면`], [false, '끄기']] },
  { k: 'work', label: '회사 얘기 카운터', opts: [[false, '숨김'], [true, '켜기']] },
  { k: 'yearMax', label: '올해 있었던 일', opts: [[1, '1개'], [2, '2개'], [3, '3개'], [4, '4개'], [5, '5개']], only: 'xmas', unit: '1인당 최대' },
];
const YEAR_MAX_DEFAULT = 3; // '올해 있었던 일' 한 사람이 적을 수 있는 개수 기본값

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

/** 리셋 회차 표시. 방을 새로 만들거나 '참가자 전체 리셋'을 할 때마다 새 값이 된다. */
const newEpoch = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function freshState(code) {
  return {
    v: 2, code, nextId: 1,
    epoch: newEpoch(), // 휴대폰에 저장된 값과 다르면 그 휴대폰은 옛 기록을 지우고 처음부터 입장한다
    phase: 'lobby', stage: null,
    setV: SETTINGS_V,
    settings: { mode: 'xmas', tmiPer: 2, drawSec: DRAW_SEC_DEFAULT, laps: 1, hint: true, work: false, sound: true, yearMax: YEAR_MAX_DEFAULT },
    players: [], // { id, key, name, score, connected, tastes: [취향 3개], bal: {질문: 'a'|'b'}, profile, work }
    balance: null, tmi: null, lie: null, draw: null,
    // 올해 있었던 일: { prompt, max, entries: { 참가자 id: [적은 일] }, list: 공개 목록(섞은 순서) [{ id, pid, text }] | null, shown: [이름을 공개한 항목 id] }
    year: null,
    deadline: null, totalMs: 0,
    gains: {},
    counts: {}, // 게임별로 몇 번 했는지
    round: 0, // 지금까지 시작한 게임 수
    balShown: [], // TV에 이미 공개한 밸런스 질문
    usedWords: [],
    drawPlan: null, // 캐치마인드 안내 화면에서 방장이 정한 그리는 순서(참가자 id 목록). null이면 입장 순서대로
    show: null, // 취향 보기 화면: { from: 'lobby'|'menu', tab: 'tastes'|'bal', q: 밸런스 결과에서 보는 문항 번호, who: 고른 사람 이름 공개 여부 }
    tasteOrder: [], // 취향 카드 순서(참가자 id를 섞은 순서). 화면을 다시 열어도 그대로다
    tasteShown: [], // 이름을 공개한 카드(참가자 id)
    resumeFrom: null, played: false,
    next: { open: false, votes: {} }, // 2차 참여 투표: open = 휴대폰에 투표 화면을 띄우는 중, votes = { 참가자 id: 'yes'|'no' }
  };
}

function loadSaved() {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
    if (!s || s.v !== 2 || Date.now() - s.savedAt > SAVE_MAX_AGE) return null;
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
const isXmas = () => G.settings.mode === 'xmas';
const stages = () => MODES[G.settings.mode].stages;
/** 게임 안내(제목·그림·설명) */
const meta = (stage) => ({ ...META[stage], ...(isXmas() ? META_XMAS[stage] : null) });

// ── 문항(관리자가 로비에서 고칠 수 있다): 밸런스 질문 · 캐치마인드 제시어 ──
function loadCustom(kind) {
  try {
    const v = JSON.parse(localStorage.getItem(EDITS[kind].key) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}
/** 관리자가 고쳐서 저장한 목록. 없거나 쓸 수 없으면 null(기본 목록을 쓴다). */
function customText(kind, mode) {
  const t = loadCustom(kind)[mode];
  return typeof t === 'string' && EDITS[kind].check(t).items.length >= EDITS[kind].min ? t : null;
}
const textOf = (kind, mode = G.settings.mode) => customText(kind, mode) ?? EDITS[kind].defaults[mode];
let poolMemo = {};
let wordMemo = {};
/** 지금 모드의 밸런스 질문 전체. 참가자는 입장할 때 이 질문을 전부 고른다. */
function balancePool(mode = G.settings.mode) {
  if (!poolMemo[mode]) poolMemo[mode] = parseBalance(textOf('balance', mode));
  return poolMemo[mode];
}
/**
 * 제시어 글자를 { w, topic, hint } 목록으로 읽는다.
 * [주제] 줄이 하나도 없는 예전 형식(주제 없이 저장해 둔 목록)은 기본 목록에서 같은 제시어의 주제를 찾아 채운다.
 */
function readWords(text, mode = G.settings.mode) {
  const list = checkWordsText(text).list;
  if (!/^\s*\[.*\]\s*$/m.test(text)) {
    const base = new Map(checkWordsText(EDITS.words.defaults[mode]).list.map((x) => [normalize(x.w), x.topic]));
    for (const x of list) x.topic = base.get(normalize(x.w)) || '';
  }
  return list;
}
function wordList(mode = G.settings.mode) {
  if (!wordMemo[mode]) {
    const list = readWords(textOf('words', mode), mode);
    wordMemo[mode] = { list, words: list.map((x) => x.w), by: new Map(list.map((x) => [x.w, x])) };
  }
  return wordMemo[mode];
}
/** 지금 모드의 캐치마인드 제시어 목록(글자만) */
function wordPool(mode = G.settings.mode) {
  return wordList(mode).words;
}
/** 제시어의 주제와 초성 힌트를 보여 줄지(문제별 설정) */
function wordInfo(w) {
  const x = wordList().by.get(w);
  return { topic: x ? x.topic : '', hint: x ? x.hint : true };
}
const balKey = (q) => q.a + '|' + q.b;
const balAnswered = (p) => balancePool().filter((q) => p.bal && p.bal[balKey(q)]).length;
const balLeft = (p) => balancePool().length - balAnswered(p);
/** 게임에 참여할 준비가 됐는지: 취향 3개를 적고, 밸런스 질문을 전부 골랐고, (전체 모드는) 소개도 썼는지 */
const ready = (p) => !!p.tastes && balLeft(p) === 0 && (isXmas() || !!p.profile);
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

// 예비 통로(js/relay.js): 직접 연결이 안 되는 휴대폰이 공개 중계 서버를 거쳐 들어온다. 방 코드가 바뀌면 다시 연다.
let relayHost = null;
let relayCode = '';
function openRelay() {
  if (relayCode === G.code && relayHost) return;
  try {
    if (relayHost) relayHost.close();
    relayHost = null;
    relayCode = G.code;
    if (relayOk()) relayHost = relayListen(G.code, onConnection);
  } catch (e) {
    console.warn('[relay]', e);
  }
}

function openPeer(attempt = 0) {
  openRelay();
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
      case 'tastes': onTastes(p, m); break;
      case 'bal': onBal(p, m); break;
      case 'profile': onProfile(p, m); break;
      case 'vote': onVote(p, m); break;
      case 'pick': onPick(p, m); break;
      case 'st': onStroke(p, m); break;
      case 'undo': if (isDrawing(p)) board.undo(); break;
      case 'clear': if (isDrawing(p)) board.clear(); break;
      case 'guess': onGuess(p, m); break;
      case 'year': onYear(p, m); break;
      case 'next': onNextVote(p, m); break;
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
  // 시작 전 로비에서 아무것도 안 적고 나간 사람은 자리를 비운다.
  if (G.phase === 'lobby' && !G.played && untouched(p)) removePlayer(p);
  sync();
  maybeAllVoted();
}

/** 이름만 넣고 아직 아무것도 적지 않은 사람 */
const untouched = (p) => !p.tastes && !p.profile && !Object.keys(p.bal || {}).length;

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

/** 휴대폰에게 "저장된 이름·취향·답을 지우고 첫 화면으로" 를 알리고 연결을 닫는다. */
function sendReset(conn) {
  try { conn.send({ t: 'reset' }); } catch { /* 무시 */ }
  conn._dead = true;
  setTimeout(() => { try { conn.close(); } catch { /* 무시 */ } }, 1000);
}

/**
 * 참가자 전체 리셋: 참가자·취향·밸런스 답·점수·진행 기록을 모두 비우고 로비로 돌아간다.
 * 방 코드(QR)와 설정, 관리자가 고친 문항·제시어는 그대로 둔다.
 * 연결된 휴대폰은 바로 첫 화면으로 돌아가고, 꺼져 있던 휴대폰은 다시 붙을 때 회차(epoch)가 달라서 처음부터 입장한다.
 */
function resetAll() {
  for (const c of conns.values()) sendReset(c);
  conns.clear();
  G = Object.assign(freshState(G.code), { settings: G.settings, nextId: G.nextId });
  board.clear();
  $('#dvFeed').innerHTML = '';
  $('#dvFeed').dataset.html = '';
  $('#editor').hidden = true;
  $('#order').hidden = true;
  lastTickSec = null;
  sfx.start();
  sync();
}

function openConfirm() {
  if (G.phase !== 'lobby' && G.phase !== 'menu') return;
  const n = G.players.length;
  $('#cfSub').innerHTML = `${n ? `지금 참가자 <b>${n}명</b>의 기록이 사라져요. ` : ''}방 코드 <b>${esc(G.code)}</b>와 QR, 설정, 고쳐 둔 밸런스 질문·제시어는 그대로예요.`;
  $('#confirm').hidden = false;
  $('#cfNo').focus(); // 엔터·스페이스바를 잘못 눌러도 취소가 되게
}
const closeConfirm = () => { $('#confirm').hidden = true; };

// 설문 QR 창: 화면만 덮는다. 게임 상태(G)·타이머·연결은 건드리지 않는다.
function openSurvey() {
  $('#survey').hidden = false;
  $('#svClose').focus(); // 스페이스바·엔터를 눌러도 닫히기만 하게
}
const closeSurvey = () => { $('#survey').hidden = true; };

// ── 2차 안내·참여 투표("next?" 버튼) ──
// 창은 화면만 덮는다(게임 진행·타이머는 그대로). 투표를 시작하면 참가자 휴대폰에 2차 참여 화면이 뜨고, 마감하면 원래 화면으로 돌아간다.
let nextView = 'info'; // 창에 보이는 것: 'info' 안내 글 | 'result' 투표 결과
/** 예전에 저장된 상태에는 next가 없을 수 있어서 여기서 채운다. */
function nextState() {
  if (!G.next || typeof G.next !== 'object' || !G.next.votes) G.next = { open: false, votes: {} };
  return G.next;
}
/** 지금 방에 있는 참가자를 참여 · 불참 · 아직 안 고름으로 나눈다. */
function nextTally() {
  const v = nextState().votes;
  return {
    yes: G.players.filter((p) => v[p.id] === 'yes'),
    no: G.players.filter((p) => v[p.id] === 'no'),
    wait: G.players.filter((p) => v[p.id] !== 'yes' && v[p.id] !== 'no'),
  };
}
function openNext() {
  nextView = 'info';
  $('#next2').hidden = false;
  renderNext();
  $('#nxClose').focus(); // 스페이스바·엔터를 눌러도 닫히기만 하게
}
const closeNext = () => { $('#next2').hidden = true; };
function toggleNextVote() {
  const n = nextState();
  n.open = !n.open;
  sync();
}
function onNextVote(p, m) {
  const n = nextState();
  if (!n.open || (m.v !== 'yes' && m.v !== 'no') || n.votes[p.id] === m.v) return;
  n.votes[p.id] = m.v;
  sync();
}
function renderNext() {
  const n = nextState();
  const t = nextTally();
  const total = G.players.length;
  const done = t.yes.length + t.no.length;
  const btn = $('#nextBtn');
  btn.classList.toggle('live', n.open);
  btn.innerHTML = n.open ? `next? <small>투표 중 ${done}/${total}</small>` : 'next?';
  if ($('#next2').hidden) return;
  const names = (list) => list.map((p) => chip(p.name, p.connected ? '' : 'dim')).join('') || '<span class="nx-none">아직 없어요</span>';
  const col = (k, label, list) => `<div class="nx-col ${k}"><div class="nx-label">${label}</div><div class="nx-n"><b>${list.length}</b>명</div><div class="chips">${names(list)}</div></div>`;
  const body = nextView === 'result'
    ? `<h2 id="nxTitle">🍻 2차 참여 투표 결과</h2>
      <div class="nx-result">${col('yes', '참여 🙋', t.yes)}${col('no', '불참 👋', t.no)}${col('wait', '아직 안 고름', t.wait)}</div>`
    : `<h2 id="nxTitle">${esc(NEXT_INFO.title)}</h2>
      <p class="nx-sub">${esc(NEXT_INFO.sub)}</p>
      <p class="nx-note">${esc(NEXT_INFO.note)}</p>
      <ul class="nx-list">${NEXT_INFO.items.map(([k, v]) => `<li><b>${esc(k)}</b><span>${esc(v)}</span></li>`).join('')}</ul>`;
  const status = n.open ? (total ? `📱 휴대폰에서 투표 중 · <b>${done}/${total}명</b>이 골랐어요` : '📱 투표 중 · 아직 입장한 참가자가 없어요')
    : done ? `투표 마감 · 참여 <b>${t.yes.length}명</b> · 불참 <b>${t.no.length}명</b>`
      : '<b>투표 시작</b>을 누르면 참가자 휴대폰에 2차 참여 화면이 떠요';
  const html = `${body}
    <p class="nx-status ${n.open ? 'live' : ''}">${status}</p>
    <div class="nx-actions">
      <button class="btn ${n.open ? 'nx-stop' : 'btn-primary'}" data-act="next-vote">${n.open ? '투표 마감 ⏹' : done ? '📱 투표 다시 열기' : '📱 투표 시작'}</button>
      <button class="btn nx-view" data-act="next-view">${nextView === 'result' ? '← 안내 보기' : '📊 결과 보기'}</button>
    </div>`;
  const el = $('#nxBody');
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
}

function onJoin(conn, m) {
  const name = cleanText(m.name, 8);
  const key = String(m.key || '').slice(0, 64);
  if (!name || key.length < 8) return reject(conn, 'bad');
  // 리셋 전(또는 예전 방)의 기록으로 다시 붙으려는 휴대폰은 받지 않는다. 저장값을 지우고 이름부터 다시 들어오게 한다.
  if (m.epoch && m.epoch !== G.epoch) return sendReset(conn);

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
    p = { id: G.nextId++, key, name, score: 0, connected: false, tastes: null, bal: {}, profile: null, work: 0 };
    G.players.push(p);
    joinDrawOrder(p);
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
  send(p, { t: 'joined', id: p.id, name: p.name, epoch: G.epoch });
  sync();
  if (isDrawing(p)) send(p, { t: 'strokes', list: board.strokes });
}

/** 입장할 때 적는 "내 취향 3개". 3칸이 모두 차 있어야 받는다. 나중에 고쳐 보내도 된다. */
function onTastes(p, m) {
  const list = (Array.isArray(m.list) ? m.list : []).slice(0, 3).map((x) => cleanText(x, TASTE_MAX)).filter(Boolean);
  if (list.length !== 3) return send(p, { t: 'tastesErr' });
  const was = ready(p);
  p.tastes = list;
  if (!was && ready(p)) { sfx.ok(); joinDrawOrder(p); }
  sync();
}

/** 입장할 때 고르는 밸런스 답. 질문 글자로 받아서, 목록이 바뀌어도 엉뚱한 질문에 들어가지 않게 한다. */
function onBal(p, m) {
  const q = balancePool().find((x) => x.a === m.a && x.b === m.b);
  if (!q || (m.v !== 'a' && m.v !== 'b')) return;
  p.bal = p.bal || {};
  const key = balKey(q);
  if (p.bal[key] === m.v) return;
  // 게임이 시작된 뒤에는 이미 고른 답을 바꾸지 못한다(공개된 결과가 달라지지 않게).
  if (p.bal[key] && G.phase !== 'lobby') return;
  const was = ready(p);
  p.bal[key] = m.v;
  if (!was && ready(p)) { sfx.ok(); joinDrawOrder(p); }
  sync();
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
  if (first) sfx.ok();
  joinDrawOrder(p);
  sync();
}

/** 캐치마인드 도중에 합류한 사람은 그리는 순서 맨 뒤에 넣는다. */
function joinDrawOrder(p) {
  if (!ready(p) || G.stage !== 'draw') return;
  if (G.phase === 'intro') {
    if (G.drawPlan && !G.drawPlan.includes(p.id)) G.drawPlan.push(p.id); // 순서를 정해 둔 뒤에 온 사람
  } else if (G.draw && !G.draw.order.includes(p.id)) G.draw.order.push(p.id);
}

// ───────────────────────── 진행 ─────────────────────────
function curItem() {
  const d = G.stage && G[G.stage];
  if (!d || G.stage === 'draw' || G.stage === 'year') return null;
  return d.list[d.idx] || null;
}

function startShow() {
  if (G.phase !== 'lobby' || connected().length < 2) return;
  G.played = true;
  $('#editor').hidden = true;
  gotoMenu();
}

/** 로비의 '밸런스 게임 시작' · '캐치마인드 시작': 게임 고르기를 거치지 않고 그 게임 안내 화면으로 간다. */
function startGame(stage) {
  if (G.phase !== 'lobby' || connected().length < 2 || !stages().includes(stage) || !gameInfo(stage).ok) return;
  G.played = true;
  $('#editor').hidden = true;
  G.round = (G.round || 0) + 1;
  gotoIntro(stage);
}

/** 게임 고르기 화면. 게임 하나가 끝날 때마다 여기로 돌아온다. */
function gotoMenu() {
  clearTimeout(closeTimer);
  G.phase = 'menu';
  G.stage = null;
  G.deadline = null;
  G.gains = {};
  sync();
}

/** 게임을 지금 할 수 있는지와 게임 고르기 화면에 보일 한 줄 설명 */
function gameInfo(stage) {
  const on = connected().filter(ready).length;
  if (stage === 'balance') {
    const all = balancePool();
    const left = all.filter((q) => !G.balShown.includes(balKey(q))).length;
    if (!G.players.some((p) => balAnswered(p) > 0)) return { ok: false, note: '아직 답을 고른 사람이 없어요' };
    return { ok: true, note: left === all.length ? `질문 ${all.length}개` : left ? `남은 질문 ${left}개 · 이어서 하기` : `질문 ${all.length}개 · 처음부터 다시 보기` };
  }
  if (stage === 'draw') return on >= 2 ? { ok: true, note: `${on}명 · 한 사람당 ${G.settings.laps}번 그려요` } : { ok: false, note: '준비된 사람이 2명 이상 필요해요' };
  if (stage === 'year') return on >= 2 ? { ok: true, note: `${on}명 · 한 사람당 ${yearMax()}개까지 적어요` } : { ok: false, note: '준비된 사람이 2명 이상 필요해요' };
  const n = G.players.filter((p) => p.profile).length;
  if (n < 2 || on < 2) return { ok: false, note: '소개를 쓴 사람이 2명 이상 필요해요' };
  return { ok: true, note: stage === 'tmi' ? `TMI 문제 ${n * G.settings.tmiPer}개` : `${n}명의 세 문장` };
}

function pickGame(stage) {
  if (G.phase !== 'menu' || !stages().includes(stage) || !gameInfo(stage).ok) return;
  G.round = (G.round || 0) + 1;
  gotoIntro(stage);
}

function gotoIntro(stage) {
  clearTimeout(closeTimer);
  if (stage === 'draw') G.drawPlan = null; // 그리는 순서는 판마다 새로 정한다(기본: 입장 순서대로)
  G.stage = stage;
  G.phase = 'intro';
  if (G.next) G.next.open = false; // 2차 투표를 열어 둔 채 새 게임을 시작하면 휴대폰이 투표 화면에 묶이지 않게 마감한다
  G.deadline = null;
  G.gains = {};
  sfx.start();
  sync();
}

/** 게임 하나가 끝나면(또는 방장이 그만하면) 게임 고르기로 돌아간다. */
function finishStage() {
  gotoMenu();
}

function beginStage() {
  if (G.phase !== 'intro') return;
  G.counts[G.stage] = (G.counts[G.stage] || 0) + 1;
  if (G.stage === 'balance') buildBalance();
  else if (G.stage === 'year') return startYear(); // 점수가 없는 게임이라 점수는 그대로 둔다
  else {
    G.players.forEach((p) => { p.score = 0; }); // 점수는 게임마다 새로 센다
    if (G.stage === 'tmi') buildTmi();
    else if (G.stage === 'lie') buildLie();
    else if (G.stage === 'draw') { buildDraw(); return nextTurn(); }
  }
  nextItem();
}

function buildBalance() {
  const all = balancePool();
  // 아직 공개하지 않은 질문부터 이어서 한다. 전부 공개했으면 처음부터 다시.
  let list = all.filter((q) => !G.balShown.includes(balKey(q)));
  if (!list.length) { G.balShown = []; list = all; }
  G.balance = { idx: -1, base: all.length - list.length, total: all.length, list: list.map((q) => ({ t: q.t, a: q.a, b: q.b, votes: {}, done: false })) };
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

/** 그리는 순서의 기본값: 입장한 순서대로, 설정한 바퀴 수만큼 */
function defaultOrder() {
  const ids = connected().filter(ready).map((p) => p.id);
  return Array.from({ length: G.settings.laps }, () => ids).flat();
}

/** order: 차례마다 그릴 사람(같은 사람이 여러 번 나올 수 있다). pos: 지금 차례 */
function buildDraw() {
  const plan = (G.drawPlan || []).filter((id) => { const p = P(id); return !!p && ready(p); });
  G.draw = { order: plan.length ? plan : defaultOrder(), pos: -1, turn: null, results: [] };
  G.drawPlan = null;
}

function nextItem() {
  if (G.stage === 'draw') return nextTurn();
  const d = G[G.stage];
  d.idx++;
  if (d.idx >= d.list.length) return finishStage();
  if (G.stage === 'balance') return showBalance();
  startVote();
}

// ── 밸런스 게임: 미리 받은 답을 질문 하나씩 공개한다(그 자리에서 다시 투표하지 않는다) ──
function showBalance() {
  clearTimeout(closeTimer);
  G.phase = 'show';
  G.deadline = null;
  G.gains = {};
  sync();
}

function revealBalance() {
  const it = curItem();
  if (!it || G.phase !== 'show') return;
  const key = balKey(it);
  it.votes = {};
  for (const p of G.players) if (p.bal && p.bal[key]) it.votes[p.id] = p.bal[key];
  it.done = true;
  if (!G.balShown.includes(key)) G.balShown.push(key);
  G.phase = 'reveal';
  sfx.reveal();
  sync();
}

function startVote() {
  clearTimeout(closeTimer);
  G.phase = 'vote';
  G.gains = {};
  setDeadline(VOTE_SEC[G.stage]);
  sync();
}

function eligibleVoters(it) {
  // 준비가 덜 된 사람은 휴대폰에 입장 화면이 떠 있으므로 기다리지 않는다.
  return connected().filter((p) => ready(p) && p.id !== it.pid);
}

function onVote(p, m) {
  if (G.phase !== 'vote') return;
  const it = curItem();
  if (!it || it.votes[p.id] !== undefined) return;
  let v = m.v;
  if (G.stage === 'tmi') {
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
const turnNo = () => G.draw.pos + 1;
const turnTotal = () => G.draw.order.length;
/** 지금 차례 다음에 그릴 사람(끊긴 사람 차례는 건너뛴다). 없으면 null */
function nextDrawer() {
  const d = G.draw;
  for (let i = d.pos + 1; i < d.order.length; i++) {
    const p = P(d.order[i]);
    if (p && p.connected && ready(p)) return p;
  }
  return null;
}
const isDrawing = (p) => G.phase === 'drawing' && G.draw && G.draw.turn && G.draw.turn.drawer === p.id;

function nextTurn() {
  const d = G.draw;
  while (++d.pos < d.order.length) {
    const p = P(d.order[d.pos]);
    if (p && p.connected && ready(p)) return startPick(p); // 끊긴 사람 차례는 건너뛴다
  }
  d.pos = d.order.length - 1;
  finishStage(); // 정한 순서가 모두 끝났다
}

function startPick(p) {
  const words = wordPool();
  let pool = words.filter((w) => !G.usedWords.includes(w));
  if (pool.length < 3) { G.usedWords = []; pool = words; }
  // answers: 맞히는 사람이 마지막으로 낸 답(그리는 동안에는 아무에게도 보여 주지 않는다). guessed: 정답 공개 때 채운다.
  G.draw.turn = { drawer: p.id, choices: shuffle(pool).slice(0, 3), word: null, startedAt: 0, answers: {}, guessed: {}, hintOn: false };
  G.phase = 'pick';
  G.gains = {};
  setDeadline(PICK_SEC);
  board.clear();
  sync();
}

/** 이번 그림을 맞히는 사람들(그리는 사람 빼고, 지금 연결돼 있거나 답을 낸 사람) */
function turnGuessers(t) {
  return G.players.filter((p) => p.id !== t.drawer && ((p.connected && ready(p)) || t.answers[p.id]));
}

function chooseWord(i) {
  const t = G.draw.turn;
  t.word = t.choices[i] || t.choices[0];
  const info = wordInfo(t.word);
  t.topic = info.topic; // 주제는 그리기 시작부터 TV와 휴대폰에 보인다
  t.hintOk = info.hint; // 이 문제에 초성 힌트를 보여 줄지(문항 편집에서 문제마다 고른다)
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

/**
 * 답 제출. 맞았는지는 여기서 따지지 않고(TV·휴대폰 어디에도 알리지 않는다) 마지막으로 낸 답만 적어 둔다.
 * 그리기가 끝나기 전까지는 몇 번이든 바꿀 수 있다. frac = 그 답을 낸 때 남아 있던 시간 비율(점수 계산용).
 */
function onGuess(p, m) {
  if (G.phase !== 'drawing') return;
  const t = G.draw.turn;
  if (t.drawer === p.id || !ready(p)) return;
  const text = cleanText(m.text, 24);
  if (!text) return;
  const prev = t.answers[p.id];
  if (prev && normalize(prev.text) === normalize(text)) { prev.text = text; return sync(); } // 같은 답을 다시 내면 처음 낸 시간을 그대로 둔다
  const frac = Math.min(1, Math.max(0, (G.deadline - Date.now()) / G.totalMs));
  t.answers[p.id] = { text, frac };
  if (!prev) sfx.join();
  sync();
}

/** 그리기 끝(시간이 다 됐거나 방장이 '그만 그리기'). 답은 아직 가려 둔다. */
function endTurn() {
  clearTimeout(closeTimer);
  if (G.phase !== 'drawing') return;
  G.phase = 'closed';
  G.deadline = null;
  sfx.start();
  sync();
}

/** '답 공개': 참가자들이 적은 답을 한꺼번에 보여 준다. 맞았는지는 아직 표시하지 않는다. */
function showAnswers() {
  if (G.stage !== 'draw' || G.phase !== 'closed') return;
  G.phase = 'answers';
  sfx.start();
  sync();
}

/** '정답 공개': 제시어를 보여 주고, 이때 맞힌 사람을 가려 점수를 준다. */
function revealWord() {
  if (G.stage !== 'draw' || G.phase !== 'answers') return;
  const t = G.draw.turn;
  const ans = normalize(t.word);
  const guessers = turnGuessers(t);
  t.guessed = {};
  for (const p of guessers) {
    const a = t.answers[p.id];
    if (!a) continue;
    const g = normalize(a.text);
    if (g === ans) {
      const pts = Math.round(PTS.guessMin + (PTS.guessMax - PTS.guessMin) * a.frac);
      t.guessed[p.id] = { pts };
      gain(p.id, pts);
    } else {
      a.close = g.length >= 2 && ans.length >= 2 && (editDistance(g, ans) <= 1 || g.includes(ans) || (ans.includes(g) && ans.length - g.length <= 1));
    }
  }
  const correct = guessers.filter((p) => t.guessed[p.id]).length;
  t.drawerPts = guessers.length ? Math.round((PTS.drawer * correct) / guessers.length) : 0;
  t.correct = correct;
  t.total = guessers.length;
  gain(t.drawer, t.drawerPts);
  G.draw.results.push({ pid: t.drawer, word: t.word, correct, total: guessers.length });
  G.phase = 'reveal';
  if (correct) sfx.ok(); else sfx.reveal();
  sync();
}

// ── 올해 있었던 일 ──
// 휴대폰에 올 한 해 있었던 일을 적고(write), 방장이 '전체 공개'를 누르면 이름을 가린 목록을 섞어서 TV에 띄운다(board).
// 방장이 항목을 누르면 쓴 사람 이름이 붙고, 다시 누르면 도로 가린다.
const yearMax = () => (SETTINGS.find((x) => x.k === 'yearMax').opts.some(([v]) => v === G.settings.yearMax) ? G.settings.yearMax : YEAR_MAX_DEFAULT);
const yearPrompt = () => textOf('year');

function startYear() {
  // 한 번 더 할 때는 전에 적은 내용을 그대로 두고(휴대폰에서 고칠 수 있다), 공개 목록만 새로 만든다.
  const entries = (G.year && G.year.entries) || {};
  G.year = { prompt: yearPrompt(), max: yearMax(), entries, list: null, shown: [] };
  for (const id of Object.keys(entries)) entries[id] = entries[id].slice(0, G.year.max);
  G.phase = 'write';
  G.deadline = null;
  G.gains = {};
  sfx.start();
  sync();
}

/** 이번에 적을 사람: 지금 연결돼 있고 입장을 마친 사람 + 이미 적어 낸 사람 */
function yearWriters() {
  const e = G.year ? G.year.entries : {};
  return G.players.filter((p) => (p.connected && ready(p)) || (e[p.id] && e[p.id].length));
}
const yearSent = (p) => !!(G.year && G.year.entries[p.id] && G.year.entries[p.id].length);

/** 휴대폰에서 적어 보낸 목록. 적는 동안에는 몇 번이든 고쳐 보낼 수 있다(마지막에 보낸 목록이 그 사람 것). */
function onYear(p, m) {
  if (G.stage !== 'year' || G.phase !== 'write' || !G.year) return;
  const list = (Array.isArray(m.list) ? m.list : []).slice(0, G.year.max).map((x) => cleanText(x, YEAR_MAX)).filter(Boolean);
  const had = yearSent(p);
  if (list.length) G.year.entries[p.id] = list;
  else delete G.year.entries[p.id];
  if (!had && list.length) sfx.join();
  sync();
}

/** '전체 공개': 모두가 적은 일을 섞어서 한 화면에 보여 준다. 쓴 사람 이름은 가려 둔다. */
function openYearBoard() {
  if (G.stage !== 'year' || G.phase !== 'write') return;
  const items = [];
  for (const p of G.players) for (const text of G.year.entries[p.id] || []) items.push({ pid: p.id, text });
  G.year.list = shuffle(items).map((x, i) => ({ id: i + 1, ...x }));
  G.year.shown = [];
  G.phase = 'board';
  sfx.reveal();
  sync();
}

let yrFlip = new Set(); // 방금 이름이 바뀐 항목(연출용. 한 번 그리면 비운다)

/** 항목 하나의 쓴 사람을 공개한다. 다시 누르면 도로 가린다(잘못 눌렀을 때). */
function toggleYear(id) {
  if (G.phase !== 'board' || !G.year || !G.year.list.some((x) => x.id === id)) return;
  const i = G.year.shown.indexOf(id);
  if (i >= 0) G.year.shown.splice(i, 1);
  else { G.year.shown.push(id); sfx.ok(); }
  yrFlip = new Set([id]);
  sync();
}

/** 공개한 이름을 모두 다시 가린다. */
function hideYearAll() {
  if (G.phase !== 'board' || !G.year || !G.year.shown.length) return;
  yrFlip = new Set(G.year.shown);
  G.year.shown = [];
  sync();
}

// ── 끝내기 ──
function endShow() {
  if (G.phase !== 'menu') return;
  clearTimeout(closeTimer);
  G.phase = 'end';
  G.stage = null;
  G.deadline = null;
  G.gains = {};
  sfx.end();
  sync();
}

// ── 참가자 취향 보기(TV 공유용 화면). 로비나 게임 고르기에서 열고, 닫으면 왔던 곳으로 돌아간다 ──
function openTastes() {
  if (G.phase !== 'lobby' && G.phase !== 'menu') return;
  G.show = { from: G.phase, tab: 'tastes', q: 0, who: false };
  $('#editor').hidden = true;
  G.phase = 'tastes';
  G.stage = null;
  G.deadline = null;
  G.gains = {};
  sync();
}

const cardLabel = (i) => String.fromCharCode(65 + i); // A, B, C …

/**
 * 취향 카드 순서. 입장 순서로 누구인지 짐작하지 못하게 섞어 두고, 한 번 정한 자리는 바꾸지 않는다.
 * 새로 온 사람은 아무 자리에나 끼워 넣는다(취향 보기 화면이 떠 있는 동안에는 보던 카드가 움직이지 않게 맨 뒤에 붙인다).
 */
function tasteOrder() {
  const ids = new Set(G.players.map((p) => p.id));
  G.tasteOrder = (G.tasteOrder || []).filter((id) => ids.has(id));
  G.tasteShown = (G.tasteShown || []).filter((id) => ids.has(id));
  for (const p of G.players) {
    if (G.tasteOrder.includes(p.id)) continue;
    if (G.phase === 'tastes') G.tasteOrder.push(p.id);
    else G.tasteOrder.splice(Math.floor(Math.random() * (G.tasteOrder.length + 1)), 0, p.id);
  }
  return G.tasteOrder.map(P);
}

let ttFlip = new Set(); // 방금 뒤집힌 카드(연출용. 한 번 그리면 비운다)

/** 카드 하나의 이름을 공개한다. 다시 누르면 도로 가린다. */
function toggleTaste(id) {
  if (G.phase !== 'tastes' || !P(id)) return;
  const i = G.tasteShown.indexOf(id);
  if (i >= 0) G.tasteShown.splice(i, 1);
  else { G.tasteShown.push(id); sfx.ok(); }
  ttFlip = new Set([id]);
  sync();
}

/** 전체 공개(all = true) / 다시 가리기(all = false) */
function revealTastes(all) {
  if (G.phase !== 'tastes') return;
  const was = new Set(G.tasteShown);
  ttFlip = new Set(G.players.filter((p) => was.has(p.id) !== all).map((p) => p.id));
  G.tasteShown = all ? G.players.map((p) => p.id) : [];
  if (all && ttFlip.size) sfx.reveal();
  sync();
}

/** 밸런스 결과에서 지금 보는 문항 번호(0부터) */
function balShowIdx() {
  return Math.min(Math.max(0, (G.show && G.show.q) || 0), Math.max(0, balancePool().length - 1));
}
const onBalTab = () => G.phase === 'tastes' && !!G.show && G.show.tab === 'bal';

/** 이전(-1)·다음(+1) 문항으로. 넘어가면 고른 사람 이름은 다시 가린다. */
function balShowMove(d) {
  if (!onBalTab()) return;
  const i = balShowIdx();
  const j = Math.min(Math.max(0, i + d), balancePool().length - 1);
  if (j === i) return;
  G.show.q = j;
  G.show.who = false;
  save();
  render();
}

/** 누가 골랐나 보기 ↔ 이름 가리기 */
function balShowWho() {
  if (!onBalTab()) return;
  G.show.who = !G.show.who;
  if (G.show.who) sfx.reveal();
  save();
  render();
}

function closeTastes() {
  if (G.phase !== 'tastes') return;
  G.phase = G.show && G.show.from === 'menu' ? 'menu' : 'lobby';
  G.show = null;
  sync();
}

/** 게임 고르기에서 로비로 돌아간다(설정·질문 편집용). 참가자와 답은 그대로 둔다. */
function backToLobby() {
  if (G.phase !== 'menu') return;
  G.phase = 'lobby';
  G.stage = null;
  G.deadline = null;
  G.gains = {};
  sync();
}

function continueResume() {
  if (G.phase !== 'resume') return;
  const from = G.resumeFrom;
  G.resumeFrom = null;
  if (G.stage === 'draw') {
    const p = P(G.draw.turn && G.draw.turn.drawer);
    if (p && p.connected && ready(p)) startPick(p);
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
    case 'show': revealBalance(); break;
    case 'vote': closeVote(); break;
    case 'pick': chooseWord(Math.floor(Math.random() * 3)); break;
    case 'drawing': endTurn(); break;
    case 'closed': showAnswers(); break;
    case 'answers': revealWord(); break;
    case 'reveal': nextItem(); break;
    case 'write': openYearBoard(); break;
    case 'board': finishStage(); break;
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
/** 초성 힌트 설정은 켜져 있는데 이 문제만 힌트를 꺼 둔 경우(화면에 "초성 힌트 없음"으로 알린다) */
const noHint = (t) => !!G.settings.hint && t.hintOk === false;

function itemFor(p) {
  const st = G.stage;
  const ph = G.phase;
  const name = (id) => (P(id) ? P(id).name : '?');
  if (ph === 'intro') { const m = meta(st); return { title: m.title, emoji: m.emoji, no: G.round, desc: m.desc }; }
  if (ph === 'menu' || ph === 'end') return {};
  if (st === 'year' && G.year && (ph === 'write' || ph === 'board')) return yearItem(p);
  if (ph === 'tastes') {
    // 휴대폰에도 TV와 같은 카드 순서·공개 상태로 보낸다. 공개하지 않은 카드의 이름은 아예 보내지 않는다.
    const shown = new Set(G.tasteShown);
    return { cards: tasteOrder().map((x, i) => ({ label: cardLabel(i), tastes: x.tastes || null, name: shown.has(x.id) ? x.name : null, me: x.id === p.id })) };
  }
  if (st === 'draw' && G.draw && G.draw.turn && DRAW_PHASES.includes(ph)) {
    const t = G.draw.turn;
    const isDrawer = t.drawer === p.id;
    const q = { n: turnNo(), total: turnTotal(), drawer: name(t.drawer), isDrawer };
    if (ph === 'pick') {
      if (isDrawer) { q.choices = t.choices; q.topics = t.choices.map((w) => wordInfo(w).topic); }
      return q;
    }
    q.topic = t.topic || '';
    // 정답 공개 전에는 맞았는지·남의 답이 무엇인지 휴대폰에 보내지 않는다(내 답과 제출한 사람 수만).
    const list = turnGuessers(t);
    q.mine = t.answers[p.id] ? t.answers[p.id].text : null;
    q.nSent = list.filter((x) => t.answers[x.id]).length;
    q.nGuessers = list.length;
    if (ph === 'drawing') {
      q.hint = hintText(t);
      q.hintOn = t.hintOn;
      q.noHint = noHint(t);
    }
    if (isDrawer && ph !== 'reveal') q.word = t.word;
    if (ph === 'answers' || ph === 'reveal') {
      q.answers = list.map((x) => {
        const a = t.answers[x.id];
        const o = { name: x.name, text: a ? a.text : null, me: x.id === p.id };
        if (ph === 'reveal') {
          o.ok = !!t.guessed[x.id];
          if (o.ok) o.pts = t.guessed[x.id].pts;
        }
        return o;
      });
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
  if (!it || !['show', 'vote', 'reveal'].includes(ph)) return {};
  const d = G[st];
  if (st === 'balance') {
    const q = { n: d.base + d.idx + 1, total: d.total, t: it.t, a: it.a, b: it.b, my: (p.bal && p.bal[balKey(it)]) || null };
    if (ph === 'reveal') {
      const vs = Object.values(it.votes);
      q.my = it.votes[p.id] || null;
      q.na = vs.filter((v) => v === 'a').length;
      q.nb = vs.filter((v) => v === 'b').length;
    }
    return q;
  }
  const q = { n: d.idx + 1, total: d.list.length, my: it.votes[p.id] === undefined ? null : it.votes[p.id] };
  if (st === 'tmi') {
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

/**
 * 올해 있었던 일: 휴대폰에 보내는 정보. 적는 동안에는 질문·개수·내가 낸 목록만,
 * 공개 단계에는 내 항목마다 TV에서 이름이 공개됐는지만 보낸다(남이 적은 내용·이름은 보내지 않는다).
 */
function yearItem(p) {
  const y = G.year;
  const mine = y.entries[p.id] || [];
  const q = { prompt: y.prompt, max: y.max, no: G.round };
  if (G.phase === 'write') {
    const ws = yearWriters();
    return { ...q, mine, nSent: ws.filter(yearSent).length, nWriters: ws.length };
  }
  const shown = new Set(y.shown);
  const list = y.list || [];
  return { ...q, total: list.length, nShown: list.filter((x) => shown.has(x.id)).length, mine: list.filter((x) => x.pid === p.id).map((x) => ({ text: x.text, shown: shown.has(x.id) })) };
}

function stateFor(p) {
  const left = balLeft(p);
  const s = {
    t: 'state',
    code: G.code,
    mode: G.settings.mode,
    phase: G.phase,
    stage: G.stage,
    scored: ['tmi', 'lie', 'draw'].includes(G.stage) && G.phase !== 'intro',
    you: { id: p.id, name: p.name, score: p.score, done: ready(p), tastes: p.tastes || null, balLeft: left, profile: !!p.profile },
    players: G.players.map((x) => ({ id: x.id, name: x.name, on: x.connected, done: ready(x) })),
    remainMs: G.deadline ? Math.max(0, G.deadline - Date.now()) : null,
    totalMs: G.totalMs,
    q: itemFor(p),
  };
  // 밸런스 질문 목록은 아직 고르는 중이거나(입장), 로비에서 답을 고칠 수 있을 때만 보낸다.
  // 2차 참여 투표가 열려 있는 동안에만 보낸다(휴대폰은 이 값이 있으면 2차 참여 화면을 띄운다).
  if (G.next && G.next.open) s.next = { my: G.next.votes[p.id] || null };
  if (left > 0 || G.phase === 'lobby') s.bal = balancePool().map((q) => ({ t: q.t, a: q.a, b: q.b, v: (p.bal && p.bal[balKey(q)]) || null }));
  return s;
}

/** 상태가 바뀔 때마다 부른다: 저장 → TV 다시 그리기 → 참가자에게 전송 */
function sync() {
  tasteOrder();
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
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges" role="img" aria-label="참가 QR"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="${isXmas() ? '#173428' : '#3B2D22'}"/></svg>`;
}

function joinUrl() {
  const u = new URL('play.html', location.href);
  u.search = '?room=' + G.code + (isXmas() ? '' : '&t=f'); // t=f: 전체 게임쇼 모드는 입장 전 화면을 기본 꾸밈으로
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

function slotView(p) {
  if (!p) return { who: '', cls: 'empty', html: '빈 자리' };
  const total = balancePool().length;
  const n = balAnswered(p);
  const st = !p.connected ? ['off', '연결 끊김']
    : !p.tastes ? ['writing', '취향 쓰는 중 ✍️']
      : n < total ? ['writing', `고르는 중 ${n}/${total}`]
        : !isXmas() && !p.profile ? ['writing', '소개 쓰는 중 ✍️']
          : ['ready', isXmas() ? '입장 완료 ✅' : '준비 완료 ✅'];
  // 진행 막대: 취향(1칸) + 밸런스 질문 수
  const pct = Math.round((((p.tastes ? 1 : 0) + n) / (total + 1)) * 100);
  return {
    who: String(p.id), cls: st[0],
    html: `<b>${esc(p.name)}</b><span>${st[1]}</span><i class="slot-bar"><i style="width:${pct}%"></i></i>`,
  };
}

/** 참가자 자리. 새로 들어온 자리만 새로 만들고, 나머지는 글자만 고친다(답을 고를 때마다 깜빡이지 않게). */
function renderSlots() {
  const box = $('#lobbyPlayers');
  for (let i = 0; i < CONFIG.maxPlayers; i++) {
    const p = G.players[i];
    const v = slotView(p);
    let el = box.children[i];
    if (!el || el.dataset.who !== v.who) {
      const neu = document.createElement(p ? 'button' : 'div');
      neu.dataset.who = v.who;
      if (p) { neu.dataset.act = 'kick'; neu.dataset.id = p.id; neu.title = '눌러서 내보내기'; }
      if (el) el.replaceWith(neu); else box.appendChild(neu);
      el = neu;
    }
    if (el.className !== 'slot ' + v.cls) el.className = 'slot ' + v.cls;
    if (el._html !== v.html) { el._html = v.html; el.innerHTML = v.html; }
  }
}

function renderLobby() {
  renderSlots();
  const nq = balancePool().length;
  $('#playerCount').textContent = `${G.players.length}/${CONFIG.maxPlayers}`;
  $('#modeSeg').innerHTML = Object.entries(MODES).map(([k, m]) =>
    `<button class="${G.settings.mode === k ? 'on' : ''}" data-act="mode" data-v="${k}">${m.label}</button>`).join('');
  $('#lobbyNote').innerHTML = isXmas()
    ? `QR로 들어와 <b>이름</b> → <b>취향 3개</b> → <b>밸런스 질문 ${nq}개</b>를 모두 고르면 입장 완료!`
    : `입장: <b>이름</b> → <b>취향 3개</b> → <b>밸런스 ${nq}개</b> → <b>TMI 5개</b>·<b>문장 3개</b>(진실 2 + 거짓 1)`;
  const custom = !!customText('balance', G.settings.mode);
  const customW = !!customText('words', G.settings.mode);
  const customY = !!customText('year', G.settings.mode);
  const nTaste = G.players.filter((p) => p.tastes).length;
  $('#tastesBtn').innerHTML = `🎁 참가자 취향 보기 <small>${nTaste}명 작성</small>`;
  $('#settings').innerHTML = SETTINGS.filter((s) => !s.only || s.only === G.settings.mode).map((s) => `
    <div class="set-row"><span class="set-label">${s.label}${s.unit ? ` <small>${s.unit}</small>` : ''}</span><span class="seg">${s.opts.map(([v, l]) =>
      `<button class="${G.settings[s.k] === v ? 'on' : ''}" data-act="set" data-k="${s.k}" data-v='${JSON.stringify(v)}'>${l}</button>`).join('')}</span></div>`).join('')
    + `<div class="set-row set-edit"><span class="set-label">문항 편집</span><span class="edit-btns">
        <button id="editBalanceBtn" class="edit-btn ${custom ? 'custom' : ''}" data-act="ed-open" data-v="balance">✏️ 밸런스 질문 <small>${nq}개 · ${custom ? '직접 고침' : '기본'}</small></button>
        <button id="editWordsBtn" class="edit-btn ${customW ? 'custom' : ''}" data-act="ed-open" data-v="words">✏️ 캐치마인드 제시어 <small>${wordPool().length}개 · ${customW ? '직접 고침' : '기본'}</small></button>
        ${isXmas() ? `<button id="editYearBtn" class="edit-btn ${customY ? 'custom' : ''}" data-act="ed-open" data-v="year">✏️ 올해 있었던 일 <small>질문 문구 · ${customY ? '직접 고침' : '기본'}</small></button>` : ''}</span></div>`;
  const on = connected();
  const busy = on.filter((p) => !ready(p)).length;
  // 크리스마스 모드: 게임마다 시작 버튼을 따로 둔다(게임 고르기 화면은 작은 버튼으로). 전체 모드는 '게임쇼 시작' 하나.
  const split = isXmas();
  $('#lobbyView').classList.toggle('split', split);
  for (const [sel, stage] of [['#startBalBtn', 'balance'], ['#startDrawBtn', 'draw'], ['#startYearBtn', 'year']]) {
    const b = $(sel);
    const info = gameInfo(stage);
    b.hidden = !split;
    b.disabled = on.length < 2 || !info.ok;
    b.title = info.ok ? '' : info.note;
    b.innerHTML = `${meta(stage).emoji} ${META[stage].title} 시작`;
  }
  $('#startBtn').className = split ? 'btn btn-ghost' : 'btn btn-primary btn-xl';
  $('#startBtn').textContent = G.played ? '게임 고르기로 ▶' : split ? '게임 고르기 ▶' : '게임쇼 시작 ▶';
  $('#startBtn').disabled = on.length < 2;
  $('#startNote').textContent = on.length < 2
    ? '2명 이상 들어오면 시작할 수 있어요. (3명 이상을 추천해요)'
    : busy ? `아직 ${busy}명이 입장하는 중이에요. 다 끝난 뒤에 시작하는 걸 추천해요. (늦게 온 사람은 중간 합류 가능)`
      : `${on.length}명 모두 준비 완료! 다 모였으면 시작해 주세요.`;
}

function renderScoreboard() {
  const st = G.stage;
  const ph = G.phase;
  const it = curItem();
  const t = st === 'draw' && G.draw ? G.draw.turn : null;
  const showScore = st !== 'balance' && st !== 'year';
  $('#sideH').textContent = showScore ? '점수판' : '참가자';
  const list = showScore ? [...G.players].sort((a, b) => b.score - a.score) : G.players;
  $('#scoreboard').innerHTML = list.map((p) => {
    let mark = '';
    if (ph === 'vote' && it) {
      // TMI는 "아직 안 누른 사람 = 주인공"으로 들키지 않게 개인별 표시를 숨긴다.
      if (st === 'lie' && it.pid === p.id) mark = '<span class="mk star">주인공</span>';
      else if (st !== 'tmi' && it.votes[p.id] !== undefined) mark = '<span class="mk ok">✓</span>';
    } else if (t && ['pick', 'drawing', 'closed', 'answers'].includes(ph)) {
      // 그리는 동안에는 답을 냈는지만 표시한다(맞았는지는 정답 공개 때)
      if (t.drawer === p.id) mark = '<span class="mk star">🖌</span>';
      else if (t.answers[p.id]) mark = '<span class="mk ok">✏️</span>';
    }
    if (st === 'year' && ph === 'write' && yearSent(p)) mark = `<span class="mk ok">✏️ ${G.year.entries[p.id].length}</span>`;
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

/** 밸런스 질문의 제목(있을 때만)을 안내 문구 앞에 크게 붙인다. */
const balTitle = (q, text) => (q.t ? `<b class="q-topic">${esc(q.t)}</b><small>${text}</small>` : text);

function sizeClass(text, steps) {
  const len = [...String(text)].length;
  for (const [max, cls] of steps) if (len <= max) return cls;
  return steps[steps.length - 1][1];
}

function viewIntro() {
  const m = meta(G.stage);
  return `<div class="intro">
    <div class="intro-no">GAME ${G.round}</div>
    <div class="intro-emoji">${m.emoji}</div>
    <h1>${m.title}</h1>
    <ul>${m.desc.map((d) => `<li>${d}</li>`).join('')}</ul>
    ${G.stage === 'draw' ? `<div class="intro-order">${introOrder()}</div>` : '<p class="intro-hint">방장이 <b>시작</b>을 누르면 출발해요</p>'}
  </div>`;
}

/** 캐치마인드 안내 화면의 '그리는 순서' 한 줄. 길면 앞쪽만 보여 준다. */
function introOrder() {
  const names = orderList().map((id) => P(id)).filter(Boolean).map((p) => p.name);
  let n = 0;
  let len = 0;
  while (n < names.length && (n < 2 || len + names[n].length <= 30)) { len += names[n].length + 2; n++; }
  const rest = names.length - n;
  return `<span class="io-label">🖌 그리는 순서 <small>${names.length}번</small></span>
    <span class="io-list">${names.slice(0, n).map((x) => `<b>${esc(x)}</b>`).join('<i>→</i>')}${rest ? `<i>…</i><small>외 ${rest}번</small>` : ''}</span>
    <button class="btn btn-ghost io-btn" data-act="ord-open">순서 정하기</button>`;
}

/** 게임 고르기: 방장이 다음에 할 게임을 고른다. 같은 게임을 다시 골라도 된다. */
function viewMenu() {
  const list = stages();
  const cards = list.map((s) => {
    const m = meta(s);
    const info = gameInfo(s);
    const n = G.counts[s] || 0;
    return `<button class="game-card ${n ? 'played' : ''}" data-act="game" data-v="${s}" ${info.ok ? '' : 'disabled'}>
      ${n ? `<span class="gc-done">✓ ${n}번 했어요</span>` : ''}
      <span class="gc-emoji">${m.emoji}</span>
      <b>${m.title}</b>
      <span class="gc-tag">${m.tag}</span>
      <span class="gc-note">${info.note}</span>
    </button>`;
  }).join('');
  const busy = connected().filter((p) => !ready(p));
  return `<div class="menu">
    <div class="menu-head"><h1>다음 게임을 골라 주세요</h1>
      <p>${G.round ? '같은 게임을 한 번 더 해도 좋아요.' : '하고 싶은 게임부터 눌러 주세요.'}</p></div>
    <div class="games n${list.length}">${cards}</div>
    <p class="menu-wait">${busy.length ? `📱 아직 입장 중: ${busy.map((p) => `<b>${esc(p.name)}</b>`).join(', ')} — 다 고르면 바로 합류해요` : `참가자 ${connected().length}명 모두 준비 완료`}</p>
    <div class="menu-foot">
      <button class="btn taste-btn" data-act="tastes">🎁 참가자 취향 보기</button>
      <button class="btn btn-ghost" data-act="lobby">⚙ 로비로 (설정·문항 편집)</button>
      <button class="btn btn-reset" data-act="reset">🔄 참가자 전체 리셋</button>
      <button class="btn btn-ghost" data-act="fullscreen">전체 화면</button>
      <button class="btn btn-end" data-act="end">끝내기</button>
    </div>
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
      ${reveal ? `<div class="bal-score"><div class="bal-pct">${pct(k)}<small>%</small></div><div class="bal-n">${n}<small>표</small></div></div><div class="chips">${side(k).map((p) => chip(p.name)).join('') || '<span class="none">아무도 없음</span>'}</div>` : ''}
    </div>`;
  return `${qHead('Q', d.base + d.idx + 1, d.total, balTitle(it, reveal ? '결과 공개! 왜 골랐는지 얘기해 봐요' : '누가 어느 쪽을 골랐을까요?'), !reveal)}
    <div class="bal ${reveal ? 'reveal' : ''}">${card('a', it.a, na)}<div class="vs ${reveal && tot && na === nb ? 'tie' : ''}">${reveal && tot && na === nb ? '동점' : 'VS'}</div>${card('b', it.b, nb)}</div>
    ${reveal ? '' : '<p class="foot-hint">다 같이 맞혀 본 다음 <em>결과 공개</em>를 눌러 주세요</p>'}`;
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

/**
 * 참가자 취향 보기: 노트북 화면을 TV로 공유해 다 같이 보는 화면.
 * 취향 3개를 보고 누구인지 맞히는 놀이: 카드는 섞은 순서로, 이름은 "누구일까? A"처럼 가려서 보여 준다.
 * 카드를 누르면 그 카드만 이름이 공개되고(다시 누르면 가림), 위쪽 버튼으로 전체 공개·다시 가리기를 한다.
 * 탭을 바꾸면 밸런스 결과를 한 문항씩 본다(몇 표씩 받았는지. 누가 골랐는지는 버튼으로 공개).
 */
function viewTastes() {
  const tab = G.show && G.show.tab === 'bal' ? 'bal' : 'tastes';
  const ps = tasteOrder();
  const shown = new Set(G.tasteShown);
  const nOpen = ps.filter((p) => shown.has(p.id)).length;
  const allOpen = ps.length > 0 && nOpen === ps.length;
  const head = `<div class="tt-head">
      <h1>${tab === 'bal' ? '⚖️ 밸런스 결과' : allOpen ? '🎁 우리의 취향' : '🎁 누구일까?'}</h1>
      <span class="tt-count">${tab === 'bal' ? `질문 ${balancePool().length}개` : `이름 공개 ${nOpen}/${ps.length}`}</span>
      <span class="tt-gap"></span>
      ${tab === 'tastes' ? `<button class="btn tt-all" data-act="tt-all" ${allOpen || !ps.length ? 'disabled' : ''}>전체 공개</button>
      <button class="btn btn-ghost tt-hide" data-act="tt-hide" ${nOpen ? '' : 'disabled'}>다시 가리기</button>` : ''}
      <span class="seg tt-tabs">
        <button class="${tab === 'tastes' ? 'on' : ''}" data-act="tt-tab" data-v="tastes">취향 3개</button>
        <button class="${tab === 'bal' ? 'on' : ''}" data-act="tt-tab" data-v="bal">밸런스 결과</button>
      </span>
      <button class="btn btn-ghost btn-sm" data-act="fullscreen">전체 화면</button>
      <button class="btn btn-primary tt-back" data-act="tt-close">↩ ${G.show && G.show.from === 'menu' ? '게임 고르기로' : '로비로'}</button>
    </div>`;
  if (!ps.length) return `${head}<p class="tt-empty">아직 들어온 사람이 없어요.<br>방 코드 <b>${esc(G.code)}</b></p>`;
  if (tab === 'bal') return head + viewBalResult();
  const n = ps.length;
  const cols = n <= 4 ? 2 : n <= 6 ? 3 : 4;
  return `${head}<div class="tt-grid n${cols * 2}">${ps.map((p, i) => {
    const open = shown.has(p.id);
    const cls = [(i + Math.floor(i / cols)) % 2 ? 'alt' : '', p.tastes ? '' : 'wait', open ? 'open' : 'closed', ttFlip.has(p.id) ? 'flip' : ''].join(' ');
    // 가린 카드에는 이름을 아예 넣지 않는다(화면 어디에도 남지 않게).
    return `
    <div class="tt-card ${cls}" role="button" data-act="tt-card" data-id="${p.id}" title="${open ? '누르면 이름을 다시 가려요' : '누르면 이름을 공개해요'}">
      <div class="tt-name ${open && [...p.name].length >= 8 ? 'long' : ''}"><i class="tt-label">${cardLabel(i)}</i>${open ? `<span>${esc(p.name)}</span>` : '<span class="tt-who">누구일까?</span>'}</div>
      ${p.tastes
    ? `<ol>${p.tastes.map((t) => `<li class="${sizeClass(t, [[6, 'xl'], [8, 'lg'], [99, 'md']])}"><span>${esc(t)}</span></li>`).join('')}</ol>`
    : '<p class="tt-wait">취향 쓰는 중 ✍️</p>'}
    </div>`;
  }).join('')}</div>`;
}

/**
 * 밸런스 결과: 한 번에 한 문항만 보여 준다(다른 문항은 화면에 없다).
 * 양쪽이 몇 표씩 받았는지 크게 보여 주고, 누가 골랐는지는 '누가 골랐나 보기'를 눌러야 나온다.
 */
function viewBalResult() {
  const pool = balancePool();
  if (!pool.length) return '<p class="tt-empty">밸런스 질문이 없어요.</p>';
  const i = balShowIdx();
  const q = pool[i];
  const key = balKey(q);
  const side = (k) => G.players.filter((p) => p.bal && p.bal[key] === k);
  const list = { a: side('a'), b: side('b') };
  const na = list.a.length;
  const nb = list.b.length;
  const tot = na + nb;
  const none = G.players.length - tot;
  const tie = tot > 0 && na === nb;
  const who = !!G.show.who;
  const pctA = tot ? Math.round((na / tot) * 100) : 0;
  const pct = (k) => (tot ? (k === 'a' ? pctA : 100 - pctA) : 0); // 두 쪽 합이 항상 100%가 되게
  const card = (k, text) => {
    const n = list[k].length;
    const names = !n ? '<span class="none">아무도 없음</span>'
      : who ? list[k].map((p) => chip(p.name)).join('')
        : '<span class="br-mask">🙈 누가 골랐을까?</span>';
    return `
    <div class="bal-card ${k} ${tot && n === Math.max(na, nb) ? 'win' : ''}" style="flex-grow:${tot ? 0.6 + n / tot : 1}">
      <span class="bal-tag">${k.toUpperCase()}</span>
      ${tot && !tie && n === Math.max(na, nb) ? '<span class="br-top">👑 더 많아요</span>' : ''}
      <p class="${sizeClass(text, [[8, 'xl'], [14, 'lg'], [99, 'md']])}">${esc(text)}</p>
      <div class="bal-score"><div class="bal-n">${n}<small>표</small></div><div class="bal-pct">${pct(k)}<small>%</small></div></div>
      <div class="chips br-who">${names}</div>
    </div>`;
  };
  const title = !tot ? '아직 답한 사람이 없어요' : tie ? '동점이에요! 🤝' : who ? '이렇게 골랐어요' : '누가 어느 쪽을 골랐을까요?';
  return `<div class="br">
    <div class="q-head"><span class="q-no">Q ${i + 1}/${pool.length}</span><span class="q-title">${balTitle(q, title)}</span>${none ? `<span class="br-none">미응답 ${none}명</span>` : ''}</div>
    <div class="bal reveal">${card('a', q.a)}<div class="vs ${tie ? 'tie' : ''}">${tie ? '동점' : 'VS'}</div>${card('b', q.b)}</div>
    <div class="br-nav">
      <button class="btn btn-ghost" data-act="br-prev" ${i ? '' : 'disabled'}>◀ 이전</button>
      <button class="btn br-who-btn" data-act="br-who" ${tot ? '' : 'disabled'}>${who ? '🙈 이름 가리기' : '👀 누가 골랐나 보기'}</button>
      <button class="btn btn-primary" data-act="br-next" ${i < pool.length - 1 ? '' : 'disabled'}>다음 ▶</button>
      <span class="br-keys">← → 로 이동 · 스페이스바 = 다음</span>
    </div>
  </div>`;
}

/** 올해 있었던 일 · 적는 중: 질문과 누가 냈는지만 보여 준다(적은 내용은 '전체 공개' 전까지 TV에 나오지 않는다). */
function viewYearWrite() {
  const y = G.year;
  const ws = yearWriters();
  const n = ws.filter(yearSent).length;
  const all = ws.length > 0 && n === ws.length;
  const cards = ws.map((p) => {
    const k = yearSent(p) ? y.entries[p.id].length : 0;
    return `<div class="yw-who ${k ? 'sent' : 'wait'} ${p.connected ? '' : 'off'}"><b>${esc(p.name)}</b><span>${k ? `✏️ ${k}개 냈어요` : '쓰는 중…'}</span></div>`;
  }).join('');
  return `<div class="q-head"><span class="q-no">🗓️ 올해 있었던 일</span><span class="q-title">한 사람당 <b>${y.max}개</b>까지 적어요</span></div>
    <div class="yw">
      <p class="yw-prompt ${sizeClass(y.prompt, [[22, 'lg'], [99, 'md']])}">“${esc(y.prompt)}”</p>
      <div class="yw-count ${all ? 'all' : ''}">📱 낸 사람 <b>${n}</b>/${ws.length}명${all ? ' · 모두 냈어요!' : ''}</div>
      <div class="yw-list">${cards || '<p class="none">아직 들어온 사람이 없어요</p>'}</div>
    </div>
    <div class="yw-foot"><p class="foot-hint">적은 내용은 아직 비밀! 다 적으면 <em>전체 공개</em>를 눌러 주세요</p><button class="btn yw-open" data-act="year-open">📜 전체 공개</button></div>`;
}

/**
 * 올해 있었던 일 · 전체 공개: 모두가 적은 일을 섞은 순서로 한 화면에 보여 준다.
 * 쓴 사람 이름은 가려 두고, 항목을 누르면 그 항목만 이름이 붙는다(다시 누르면 가림).
 */
function viewYearBoard() {
  const y = G.year;
  const list = y.list || [];
  const shown = new Set(y.shown);
  const nOpen = list.filter((x) => shown.has(x.id)).length;
  const n = list.length;
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : n <= 24 ? 4 : 5;
  const size = n <= 6 ? 'xl' : n <= 12 ? 'lg' : n <= 24 ? 'md' : 'sm';
  const head = `<div class="tt-head yb-head">
      <h1>🗓️ ${nOpen === n && n ? '우리의 한 해' : '누구의 한 해일까?'}</h1>
      <span class="tt-count">이름 공개 ${nOpen}/${n}</span>
      <p class="yb-prompt">${esc(y.prompt)}</p>
      <span class="tt-gap"></span>
      <button class="btn btn-ghost tt-hide" data-act="year-hide" ${nOpen ? '' : 'disabled'}>🙈 이름 모두 가리기</button>
      <button class="btn btn-ghost btn-sm" data-act="fullscreen">전체 화면</button>
      <button class="btn btn-primary tt-back" data-act="next">다 봤어요 ▶</button>
    </div>`;
  if (!n) return `${head}<p class="tt-empty">아무도 적지 않았어요.<br><small>↩ 게임 고르기로 돌아가 다른 게임을 해 보세요</small></p>`;
  const rows = Math.ceil(n / cols);
  return `${head}<div class="yb-grid ${size}" style="--cols:${cols};--rows:${rows}">${list.map((x, i) => {
    const open = shown.has(x.id);
    const p = P(x.pid);
    const cls = [(i + Math.floor(i / cols)) % 2 ? 'alt' : '', open ? 'open' : 'closed', yrFlip.has(x.id) ? 'flip' : ''].join(' ');
    // 가린 항목에는 이름을 아예 넣지 않는다(화면 어디에도 남지 않게).
    return `<div class="yb-card ${cls}" role="button" data-act="year-card" data-id="${x.id}" title="${open ? '누르면 이름을 다시 가려요' : '누르면 쓴 사람을 공개해요'}">
      <p class="${sizeClass(x.text, [[10, 't1'], [20, 't2'], [99, 't3']])}"><span>${esc(x.text)}</span></p>
      <div class="yb-who"><i>${i + 1}</i>${open ? `<b>${esc(p ? p.name : '나간 사람')}</b>` : '<span>누구일까?</span>'}</div>
    </div>`;
  }).join('')}</div>`;
}

/** 마무리 화면. 순위나 시상 없이 인사만 한다. */
function viewEnd() {
  return `<div class="bye">
    <div class="bye-emoji">${isXmas() ? '🎄' : '👋'}</div>
    <h1>즐거웠어요!</h1>
    <p class="bye-sub">${isXmas() ? '메리 크리스마스 🎁<br>오늘 함께해 주셔서 고마워요.' : '오늘 함께해 주셔서 고마워요.<br>한켠에서 또 만나요.'}</p>
    <div class="chips big">${G.players.map((p) => chip(p.name)).join('')}</div>
    <div class="end-actions">
      <button class="btn btn-ghost" data-act="menu">↩ 게임 더 하기</button>
      <button class="btn btn-ghost" data-act="newroom">새 방 만들기</button>
    </div>
  </div>`;
}

function renderDyn() {
  const it = curItem();
  const key = [G.phase, G.stage, it ? G[G.stage].idx : ''].join(':');
  const el = $('#dynView');
  // 화면 종류가 그대로면 통째로 다시 그리지 않는다(등장 애니메이션이 반복되지 않게).
  const keyChanged = key !== dynKeyShown;
  if (keyChanged || ['resume', 'menu', 'tastes', 'write', 'board'].includes(G.phase)) {
    dynKeyShown = key;
    let html = '';
    if (G.phase === 'intro') html = viewIntro();
    else if (G.phase === 'menu') html = viewMenu();
    else if (G.phase === 'tastes') html = viewTastes();
    else if (G.phase === 'resume') html = viewResume();
    else if (G.phase === 'end') html = viewEnd();
    else if (G.phase === 'write') html = viewYearWrite();
    else if (G.phase === 'board') html = viewYearBoard();
    else if (G.stage === 'balance') html = viewBalance(G.phase === 'reveal');
    else if (G.stage === 'tmi') html = viewTmi(G.phase === 'reveal');
    else if (G.stage === 'lie') html = viewLie(G.phase === 'reveal');
    // 올해 있었던 일은 휴대폰에서 낼 때마다 다시 그리므로, 내용이 바뀐 때만 새로 넣는다(누르던 항목이 깜빡이지 않게).
    const same = (G.phase === 'write' || G.phase === 'board') && !keyChanged && el.dataset.html === html;
    if (!same) el.innerHTML = html;
    el.dataset.html = html;
    ttFlip = new Set();
    yrFlip = new Set();
  }
  if (G.phase === 'board') fitYear();
  // 캐치마인드 안내 화면의 그리는 순서는 순서를 고치거나 사람이 들어올 때마다 그 줄만 다시 그린다.
  const io = $('.intro-order', el);
  if (io && G.phase === 'intro' && G.stage === 'draw') {
    const html = introOrder();
    if (io.dataset.html !== html) { io.dataset.html = html; io.innerHTML = html; }
  }
  const count = $('[data-bind="count"]', el);
  if (count && it) {
    count.textContent = G.stage === 'balance'
      ? `답한 사람 ${G.players.filter((p) => p.bal && p.bal[balKey(it)]).length}명`
      : `응답 ${Object.keys(it.votes).length}/${eligibleVoters(it).length}명`;
  }
}

/**
 * TV의 주제 글자를 들어가는 가장 큰 크기로 맞춘다.
 * "그림 n/m" 옆에 한 줄로 넣어 보고(2.5rem → 1.5rem), 그래도 넘치면 주제만 다음 줄로 내려 줄 너비에 맞춘다.
 */
function fitTopic() {
  const tp = $('#dvTopic');
  const b = tp.querySelector('b');
  if (tp.hidden || !b) return;
  const row = tp.parentElement;
  const over = () => tp.getBoundingClientRect().right > row.getBoundingClientRect().right + 0.5;
  const shrink = (min, max = 2.5) => {
    let fs = max;
    b.style.fontSize = fs + 'rem';
    while (fs > min && over()) {
      fs = Math.round((fs - 0.1) * 10) / 10;
      b.style.fontSize = fs + 'rem';
    }
  };
  row.classList.remove('wrap');
  shrink(1.5);
  if (!over()) return;
  row.classList.add('wrap');
  shrink(1, 1.8); // 한 줄을 더 쓰는 만큼 글자는 조금 작게(답 목록 자리를 남긴다)
}

/** 올해 있었던 일 공개 목록: 칸마다 글자가 넘치면 들어갈 때까지 줄인다(가장 작게 0.7rem). */
function fitYear() {
  for (const p of $$('#dynView .yb-card p')) {
    const span = p.firstElementChild;
    span.style.fontSize = '';
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    let fs = parseFloat(getComputedStyle(span).fontSize) / rem;
    while (fs > 0.7 && (p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1)) {
      fs = Math.round((fs - 0.05) * 100) / 100;
      span.style.fontSize = fs + 'rem';
    }
  }
}

window.addEventListener('resize', fitTopic);
window.addEventListener('resize', () => { if (G && G.phase === 'board') fitYear(); });
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { fitTopic(); if (G && G.phase === 'board') fitYear(); }); // 제목 글꼴이 늦게 오면 다시 맞춘다

function renderDraw() {
  const t = G.draw.turn;
  const drawer = P(t.drawer);
  const dn = esc(drawer ? drawer.name : '?');
  $('#dvTurn').textContent = `그림 ${turnNo()}/${turnTotal()}`;
  $('#dvDrawer').innerHTML = `🖌 <b>${dn}</b>님이 그려요`;
  // 주제: 제시어를 고른 순간부터 정답을 공개하기 전까지 계속 크게 보여 준다(정답이 나오면 정답에 자리를 내준다)
  const topic = G.phase === 'pick' || G.phase === 'reveal' ? '' : t.topic || '';
  const tp = $('#dvTopic');
  tp.hidden = !topic;
  tp.innerHTML = `<small>주제</small><b>${esc(topic)}</b>`;
  fitTopic();
  const ov = $('#dvOverlay');
  const banner = $('#dvBanner');
  const ph = G.phase;
  const list = turnGuessers(t);
  const nSent = list.filter((p) => t.answers[p.id]).length;
  ov.hidden = ph !== 'pick';
  banner.hidden = !['closed', 'answers', 'reveal'].includes(ph);
  banner.className = 'dv-banner' + (ph === 'reveal' ? '' : ' steps');
  // 맞히는 사람 목록: 그리는 동안에는 제출 여부만, '답 공개' 뒤에는 적은 답, '정답 공개' 뒤에는 맞힌 사람 표시
  const feedHead = ph === 'pick' ? ''
    : ph === 'answers' ? '🗣️ 모두의 답'
      : ph === 'reveal' ? `맞힌 사람 <b>${t.correct}</b>/${t.total}명`
        : `✏️ 답 제출 <b>${nSent}</b>/${list.length}명${list.length && nSent === list.length ? ' · 모두 냈어요!' : ''}`;
  const rows = ph === 'pick' ? '' : list.map((p) => {
    const a = t.answers[p.id];
    const nm = `<b>${esc(p.name)}</b>`;
    if (ph === 'drawing' || ph === 'closed') return `<div class="fi ${a ? 'sent' : 'wait'}">${nm}<span>${a ? '✏️ 제출' : ph === 'drawing' ? '생각 중…' : '답 없음'}</span></div>`;
    if (!a) return `<div class="fi wait">${nm}<span>답 없음</span></div>`;
    const g = ph === 'reveal' ? t.guessed[p.id] : null;
    const cls = ph === 'answers' ? 'shown' : g ? 'ok' : a.close ? 'no close' : 'no';
    return `<div class="fi ${cls}">${nm}<span>${esc(a.text)}</span>${g ? `<em>✅ +${g.pts}</em>` : ph === 'reveal' && a.close ? '<em>🤏</em>' : ''}</div>`;
  }).join('');
  const feedHtml = feedHead ? `<div class="dv-count ${ph}">${feedHead}</div><div class="dv-list ${list.length > 5 ? 'many' : list.length <= 4 ? 'few' : ''}">${rows}</div>` : '';
  const feed = $('#dvFeed');
  if (feed.dataset.html !== feedHtml) { feed.dataset.html = feedHtml; feed.innerHTML = feedHtml; } // 바뀐 때만 다시 그린다
  const boxes = (text) => [...text].map((ch) => (ch === ' ' ? '<i class="sp"></i>' : `<i>${esc(ch)}</i>`)).join('');
  if (G.phase === 'pick') {
    ov.innerHTML = `<div class="ov-emoji">🤔</div><p><b>${dn}</b>님이<br>제시어를 고르는 중…</p>`;
    $('#dvHintLabel').textContent = '제시어';
    $('#dvHint').innerHTML = '<i>?</i>';
  } else if (ph !== 'reveal') {
    const len = [...t.word].filter((c) => c !== ' ').length;
    $('#dvHintLabel').textContent = `제시어 · ${len}글자${t.hintOn ? ' · 초성 힌트!' : noHint(t) ? ' · 초성 힌트 없음' : ''}`;
    $('#dvHint').innerHTML = boxes(hintText(t));
    $('#dvHint').className = 'dv-hint ' + (len > 8 ? 'tiny' : len > 6 ? 'small' : '');
    // 그리기가 끝나면 공개 버튼 두 개를 순서대로 누른다: ① 답 공개 → ② 정답 공개
    if (ph !== 'drawing') {
      const open = ph === 'answers';
      const html = `<span class="dv-step-note">${open ? '정답은 무엇일까요? 🥁' : `⏰ 그리기 끝! 답 제출 ${nSent}/${list.length}명`}</span>
        <button id="dvAnsBtn" class="btn ${open ? 'done' : 'btn-primary'}" data-act="show-answers" ${open ? 'disabled' : ''}>${open ? '✓ 답 공개' : '① 답 공개'}</button>
        <button id="dvWordBtn" class="btn ${open ? 'btn-primary' : ''}" data-act="show-word" ${open ? '' : 'disabled'}>② 정답 공개</button>`;
      if (banner.dataset.html !== html) { banner.dataset.html = html; banner.innerHTML = html; }
    }
  } else {
    $('#dvHintLabel').textContent = '정답';
    $('#dvHint').innerHTML = `<span class="answer">${esc(t.word)}</span>`;
    $('#dvHint').className = 'dv-hint';
    const nx = nextDrawer();
    const again = G.draw.order[G.draw.pos + 1] === t.drawer;
    const html = `<span>정답은 <b>${esc(t.word)}</b></span><span>맞힌 사람 ${t.correct}/${t.total}명</span><span>${dn} <em>+${t.drawerPts}</em></span>
      <div class="dv-nextrow"><span class="dv-next">${nx ? `다음 차례 · <b>${esc(nx.name)}</b>` : '마지막 그림이에요'}</span>
        <button id="dvAgainBtn" class="btn" data-act="ord-again" ${again ? 'disabled' : ''}>${again ? '✓' : '🔁'} ${dn} 한 번 더</button>
        <button id="dvOrderBtn" class="btn" data-act="ord-open">🖌 순서 바꾸기</button></div>`;
    if (banner.dataset.html !== html) { banner.dataset.html = html; banner.innerHTML = html; }
  }
}

function renderWork() {
  const el = $('#workCounter');
  const show = G.settings.work && !['lobby', 'end', 'tastes', 'board'].includes(G.phase);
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
  document.body.classList.toggle('xmas', isXmas());
  const title = MODES[G.settings.mode].title;
  $('#brandTitle').textContent = title;
  $('#lobbyTitle').textContent = title;
  document.title = `한켠 ${title} · TV 화면`;
  const drawMode = G.stage === 'draw' && DRAW_PHASES.includes(ph);
  $('#lobbyView').hidden = ph !== 'lobby';
  $('#drawView').hidden = !drawMode;
  $('#dynView').hidden = ph === 'lobby' || drawMode;
  if (ph === 'lobby') renderLobby();
  else if (drawMode) renderDraw();
  else renderDyn();
  renderScoreboard();
  renderWork();
  renderOrder();
  renderNext();
  const lastDraw = drawMode && !nextDrawer();
  $('#nextLabel').textContent = {
    intro: '시작 ▶', show: '결과 공개 ▶', vote: '지금 마감 ⏹', pick: '아무거나 고르기', drawing: '그만 그리기 ⏹',
    closed: '답 공개 ▶', answers: '정답 공개 ▶', reveal: drawMode && !lastDraw ? '다음 그림 ▶' : '다음 ▶', resume: '이어서 하기 ▶',
    write: '전체 공개 ▶', board: '다 봤어요 ▶',
  }[ph] || '다음 ▶';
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
  if (G.phase === 'drawing' && G.settings.hint && G.draw.turn.hintOk !== false && !G.draw.turn.hintOn && rem <= HINT_AT_SEC * 1000) {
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
  else if (act === 'start-game') startGame(b.dataset.v);
  else if (act === 'show-answers') showAnswers();
  else if (act === 'show-word') revealWord();
  else if (act === 'skip') {
    if (!G.stage || G.phase === 'resume') return;
    if (G.phase === 'intro' || confirm(`"${meta(G.stage).title}"은(는) 여기까지만 하고 게임 고르기로 돌아갈까요?`)) finishStage();
  } else if (act === 'game') {
    pickGame(b.dataset.v);
  } else if (act === 'end') {
    endShow();
  } else if (act === 'menu') {
    if (G.phase === 'end') gotoMenu();
  } else if (act === 'lobby') {
    backToLobby();
  } else if (act === 'tastes') {
    openTastes();
  } else if (act === 'tt-close') {
    closeTastes();
  } else if (act === 'tt-card') {
    toggleTaste(id);
  } else if (act === 'tt-all') {
    revealTastes(true);
  } else if (act === 'tt-hide') {
    revealTastes(false);
  } else if (act === 'tt-tab') {
    if (G.phase !== 'tastes' || !G.show) return;
    G.show.tab = b.dataset.v === 'bal' ? 'bal' : 'tastes';
    G.show.who = false;
    save();
    render();
  } else if (act === 'br-prev') {
    balShowMove(-1);
  } else if (act === 'br-next') {
    balShowMove(1);
  } else if (act === 'br-who') {
    balShowWho();
  } else if (act === 'year-open') {
    openYearBoard();
  } else if (act === 'year-card') {
    toggleYear(id);
  } else if (act === 'year-hide') {
    hideYearAll();
  } else if (act === 'reset') {
    openConfirm();
  } else if (act === 'cf-no') {
    closeConfirm();
  } else if (act === 'cf-yes') {
    closeConfirm();
    if (G.phase === 'lobby' || G.phase === 'menu') resetAll();
  } else if (act === 'set') {
    if (G.phase !== 'lobby') return;
    G.settings[b.dataset.k] = JSON.parse(b.dataset.v);
    sync();
  } else if (act === 'mode') {
    if (G.phase !== 'lobby' || !MODES[b.dataset.v]) return;
    G.settings.mode = b.dataset.v;
    renderLobbyStatic(); // QR 주소가 모드에 따라 달라진다
    sync();
  } else if (act === 'ord-open') {
    openOrder();
  } else if (act === 'ord-close') {
    closeOrder();
  } else if (act.startsWith('ord-')) {
    orderAct(act, Number(b.dataset.i));
  } else if (act === 'ed-open') {
    openEditor(b.dataset.v);
  } else if (act === 'ed-tab') {
    switchEditor(b.dataset.v);
  } else if (act === 'ed-view') {
    toggleEditorView();
  } else if (act === 'ed-del') {
    edRows.splice(Number(b.dataset.i), 1);
    renderRows();
    rowsToText();
    editorCheck();
  } else if (act === 'ed-save') {
    saveEditor();
  } else if (act === 'ed-reset') {
    resetEditor();
  } else if (act === 'ed-close') {
    closeEditor();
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
  } else if (act === 'survey-open') {
    openSurvey();
  } else if (act === 'survey-close') {
    closeSurvey();
  } else if (act === 'next-open') {
    openNext();
  } else if (act === 'next-close') {
    closeNext();
  } else if (act === 'next-vote') {
    toggleNextVote();
  } else if (act === 'next-view') {
    nextView = nextView === 'result' ? 'info' : 'result';
    renderNext();
  } else if (act === 'fullscreen') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
  } else if (act === 'newroom') {
    if (confirm('새 방을 만들까요? 지금 방의 참가자·점수·답변이 모두 지워져요.')) newRoom();
  } else if (act === 'newroom-now') {
    newRoom();
  }
});

// ───────────────────────── 그리는 순서(캐치마인드) ─────────────────────────
// 안내 화면에서는 시작 전 순서(G.drawPlan)를, 게임 중에는 남은 차례(G.draw.order의 지금 차례 뒤)를 고친다.
const ORDER_MAX = 40;
const orderEditable = () => G.stage === 'draw' && (G.phase === 'intro' || (!!G.draw && DRAW_PHASES.includes(G.phase)));
const inPlan = () => G.phase === 'intro';
const orderList = () => (inPlan() ? G.drawPlan || defaultOrder() : G.draw.order);
/** 이 번호 앞의 차례는 이미 그렸거나 그리는 중이라 고칠 수 없다. */
const orderLock = () => (inPlan() ? 0 : G.draw.pos + 1);

function setOrder(list) {
  if (inPlan()) G.drawPlan = list;
  else G.draw.order = list;
  sync();
}

function orderAct(act, i) {
  if (!orderEditable()) return;
  const lock = orderLock();
  const list = orderList().slice();
  const swap = (a, b) => { [list[a], list[b]] = [list[b], list[a]]; };
  if (act === 'ord-add') {
    // 차례를 가장 적게 받은 사람(같으면 먼저 입장한 사람)을 맨 뒤에 넣는다. 누구로 할지는 목록에서 바꾼다.
    const all = G.players.filter(ready);
    const cand = all.some((p) => p.connected) ? all.filter((p) => p.connected) : all; // 연결이 끊긴 사람은 되도록 넣지 않는다
    if (list.length >= ORDER_MAX || !cand.length) return;
    const count = (id) => list.filter((x) => x === id).length;
    list.push(cand.slice().sort((a, b) => count(a.id) - count(b.id))[0].id);
  } else if (act === 'ord-again') {
    // 지금 그린 사람을 바로 다음 차례에 한 번 더
    const t = G.draw && G.draw.turn;
    if (inPlan() || !t || list.length >= ORDER_MAX || list[lock] === t.drawer) return;
    list.splice(lock, 0, t.drawer);
  } else if (act === 'ord-del') {
    if (i < lock || i >= list.length) return;
    list.splice(i, 1);
  } else if (act === 'ord-up') {
    if (i <= lock || i >= list.length) return;
    swap(i - 1, i);
  } else if (act === 'ord-down') {
    if (i < lock || i >= list.length - 1) return;
    swap(i, i + 1);
  } else if (act === 'ord-shuffle') {
    list.splice(lock, list.length - lock, ...shuffle(list.slice(lock)));
  } else if (act === 'ord-default') {
    if (!inPlan()) return;
    G.drawPlan = null;
    return sync();
  } else return;
  setOrder(list);
}

/** 차례 하나의 그릴 사람을 바꾼다. */
function orderSet(i, id) {
  if (!orderEditable() || i < orderLock()) return;
  const list = orderList().slice();
  const p = P(id);
  if (i >= list.length || !p || !ready(p)) return;
  list[i] = p.id;
  setOrder(list);
}

function openOrder() {
  if (!orderEditable()) return;
  $('#order').hidden = false;
  $('#orList').dataset.html = '';
  renderOrder();
  const el = $('#orList .or-who') || $('#order [data-act="ord-close"]');
  if (el) el.focus();
}
const closeOrder = () => { $('#order').hidden = true; };

function renderOrder() {
  const box = $('#order');
  if (box.hidden) return;
  if (!orderEditable()) { box.hidden = true; return; }
  const list = orderList();
  const lock = orderLock();
  const plan = inPlan();
  const cand = G.players.filter(ready);
  const label = (p) => esc(p.name) + (p.connected ? '' : ' · 끊김');
  const rows = list.map((id, i) => {
    const p = P(id);
    const name = p ? esc(p.name) : '나간 사람';
    if (i < lock) {
      const now = i === lock - 1;
      return `<div class="or-row ${now ? 'now' : 'done'}" data-i="${i}"><span class="or-no">${i + 1}</span><b class="or-name">${name}</b><em>${now ? (G.phase === 'reveal' ? '방금 그림' : '지금 차례') : '✓ 그림 끝'}</em></div>`;
    }
    const opts = (cand.some((c) => c.id === id) || !p ? cand : [...cand, p]).map((c) => `<option value="${c.id}" ${c.id === id ? 'selected' : ''}>${label(c)}</option>`).join('');
    return `<div class="or-row ${p && p.connected ? '' : 'off'}" data-i="${i}"><span class="or-no">${i + 1}</span>
      <select class="or-who" data-ord="${i}" aria-label="${i + 1}번째로 그릴 사람">${opts}</select>
      <button class="or-btn" data-act="ord-up" data-i="${i}" ${i <= lock ? 'disabled' : ''} aria-label="위로" title="위로">▲</button>
      <button class="or-btn" data-act="ord-down" data-i="${i}" ${i >= list.length - 1 ? 'disabled' : ''} aria-label="아래로" title="아래로">▼</button>
      <button class="or-btn del" data-act="ord-del" data-i="${i}" aria-label="이 차례 빼기" title="이 차례 빼기">✕</button></div>`;
  }).join('') || '<p class="ed-empty">차례가 없어요. <b>＋ 차례 추가</b>를 눌러 주세요.</p>';
  const el = $('#orList');
  const cols = list.length > 7 ? 2 : 1;
  el.style.setProperty('--rows', Math.ceil(list.length / cols) || 1);
  el.classList.toggle('two', cols === 2);
  if (el.dataset.html !== rows) { el.dataset.html = rows; el.innerHTML = rows; }
  const left = list.length - lock;
  $('#orCount').textContent = plan ? `모두 ${list.length}번` : `모두 ${list.length}번 · 남은 차례 ${left}번`;
  $('#orHelp').innerHTML = plan
    ? `차례마다 <b>그릴 사람</b>을 고르세요. 같은 사람을 여러 번 넣을 수 있어요. 정한 차례가 모두 끝나면 캐치마인드가 끝나요.${G.drawPlan ? '' : ' <span class="or-def">지금은 입장 순서대로예요.</span>'}${list.length ? '' : ' <b>차례를 비워 두면 입장 순서대로 진행해요.</b>'}`
    : `<b>남은 차례</b>를 바꿀 수 있어요. 이미 그린 차례는 바뀌지 않아요.${left ? '' : ' 남은 차례가 없으면 이번 그림을 끝으로 캐치마인드가 끝나요.'}`;
  const t = !plan && G.draw.turn;
  const again = $('#orAgain');
  again.hidden = !t;
  if (t) {
    again.disabled = list[lock] === t.drawer;
    again.textContent = `${again.disabled ? '✓' : '🔁'} ${(P(t.drawer) || { name: '' }).name} 한 번 더`;
  }
  $('#orDefault').hidden = !plan;
  $('#orAdd').disabled = list.length >= ORDER_MAX || !cand.length;
  $('#orShuffle').disabled = left < 2;
}

// ───────────────────────── 문항 편집(밸런스 질문 · 캐치마인드 제시어 · 올해 있었던 일 질문 문구) ─────────────────────────
let edKind = 'balance';
// 제시어 탭은 두 가지로 고칠 수 있다: 'rows' 문제마다 주제·초성 힌트를 고르는 목록(기본) / 'text' 글자로 한꺼번에
let edView = 'rows';
let edRows = []; // 목록으로 고칠 때의 제시어: { w, topic, hint }
const rowsMode = () => edKind === 'words' && edView === 'rows';
const TOPIC_IDEAS = ['크리스마스', '겨울', '음식', '동물', '영화', '파티', '스포츠', '일상'];
const ED_TEXT = {
  balance: {
    title: '✏️ 밸런스 질문 편집', name: '밸런스 질문', placeholder: '예) 붕어빵: 팥붕 vs 슈붕',
    help: '한 줄에 질문 하나, <b>A vs B</b> 형식으로 적어 주세요. 앞에 <b>제목:</b>을 붙여 <b>붕어빵: 팥붕 vs 슈붕</b>처럼 적으면 제목이 따로 보여요. <b>#</b>으로 시작하는 줄은 쓰지 않아요(예비 질문은 #만 지우면 켜져요).<br>참가자는 입장할 때 여기 있는 질문을 <b>전부</b> 고릅니다. 저장하면 이 노트북 브라우저에 남아 다음에도 그대로 쓰여요.',
  },
  words: {
    title: '✏️ 제시어 편집', name: '캐치마인드 제시어', placeholder: '[겨울]\n눈사람\n고드름 / 초성 끔',
    help: `문제마다 <b>주제</b>(${TOPIC_MAX}자까지)를 적고 <b>초성 힌트</b>를 켜고 끌 수 있어요. 주제는 그리는 동안 TV와 휴대폰에 크게 보이고, 초성은 켜 둔 문제만 15초 남았을 때 나와요.<br>그리는 사람에게 이 중 <b>3개</b>가 무작위로 나와 하나를 고릅니다. 저장하면 이 노트북 브라우저에 남아 다음에도 그대로 쓰여요.`,
    helpText: `한 줄에 제시어 하나(<b>${WORD_MAX}자까지</b>). <b>[주제]</b> 줄 아래에 적은 제시어는 그 주제가 돼요. 제시어 뒤에 <b>/ 초성 끔</b>을 붙이면 그 문제는 초성 힌트를 보여 주지 않아요.<br><b>#</b>으로 시작하는 줄은 쓰지 않아요. 저장하면 이 노트북 브라우저에 남아 다음에도 그대로 쓰여요.`,
  },
  year: {
    title: '✏️ 질문 문구 편집', name: '올해 있었던 일 질문 문구', placeholder: YEAR_PROMPT_DEFAULT,
    help: `참가자 휴대폰의 적는 화면 맨 위와 TV에 나오는 질문이에요. <b>한 문장</b>으로 적어 주세요(${YEAR_PROMPT_MAX}자까지).<br>기본 문구: “${YEAR_PROMPT_DEFAULT}”. 저장하면 이 노트북 브라우저에 남아 다음에도 그대로 쓰여요.`,
  },
};

/** 제시어 목록 비교용: 메모·빈 줄·순서 차이를 빼고 같은 내용인지 본다. */
const wordsCanon = (text) => wordsToText(readWords(text));

/** 목록으로 고칠 때 쓸 수 없는 칸: 글자·숫자가 하나도 없는 제시어 */
const rowBad = (r) => !!r.w.trim() && !normalize(r.w);
/** 빨간 칸으로 표시할 줄 번호: 글자가 없는 제시어 + 위에 이미 있는 같은 제시어(띄어쓰기만 다른 것 포함) */
function badRows() {
  const seen = new Set();
  const bad = new Set();
  edRows.forEach((r, i) => {
    const key = normalize(r.w);
    if (rowBad(r) || (key && seen.has(key))) bad.add(i);
    if (key) seen.add(key);
  });
  return bad;
}

function renderRows() {
  const bad = badRows();
  $('#edRows').innerHTML = edRows.map((r, i) => `<div class="ed-row ${bad.has(i) ? 'bad' : ''}" data-i="${i}">
    <input class="ed-in ed-w" data-f="w" maxlength="${WORD_MAX}" value="${esc(r.w)}" placeholder="제시어" aria-label="제시어">
    <input class="ed-in ed-t" data-f="topic" maxlength="${TOPIC_MAX}" list="edTopics" value="${esc(r.topic)}" placeholder="주제" aria-label="주제">
    <label class="ed-hint" title="켜 두면 15초 남았을 때 초성을 보여 줘요"><input type="checkbox" data-f="hint" ${r.hint ? 'checked' : ''} aria-label="초성 힌트 보이기"><span class="on">초성 켬</span><span class="off">초성 끔</span></label>
    <button type="button" class="ed-del" data-act="ed-del" data-i="${i}" aria-label="이 제시어 지우기" title="이 제시어 지우기">✕</button>
  </div>`).join('') || '<p class="ed-empty">제시어가 없어요. 위 칸에 적고 <b>＋ 추가</b>를 눌러 주세요.</p>';
  renderTopics();
}

/** 주제 칸의 추천 목록: 지금 쓰고 있는 주제 + 자주 쓰는 주제 */
function renderTopics() {
  const topics = [...new Set([...edRows.map((r) => r.topic.trim()), ...TOPIC_IDEAS].filter(Boolean))];
  $('#edTopics').innerHTML = topics.map((t) => `<option value="${esc(t)}"></option>`).join('');
}

/** 목록에서 고친 내용을 글자 칸(저장·검사에 쓰는 원본)에 옮긴다. */
function rowsToText() {
  $('#edText').value = wordsToText(edRows);
}

/** 새 제시어를 목록 맨 위에 넣는다. 여러 줄을 붙여 넣으면 한 줄에 하나씩 넣는다. 이미 있는 제시어는 넣지 않고 알려 준다. */
function addWords(text, topic) {
  const t = cleanText(topic, TOPIC_MAX);
  const have = new Set(edRows.map((r) => normalize(r.w)).filter(Boolean));
  const fresh = [];
  const dup = [];
  for (const w of String(text || '').split('\n').map((x) => cleanText(x, WORD_MAX)).filter(Boolean)) {
    const key = normalize(w);
    if (key && have.has(key)) { dup.push(w); continue; }
    if (key) have.add(key);
    fresh.push({ w, topic: t, hint: true });
  }
  if (!fresh.length && !dup.length) return;
  edRows.unshift(...fresh);
  renderRows();
  rowsToText();
  editorCheck();
  if (fresh.length) $('#edRows').scrollTop = 0;
  if (dup.length) {
    const st = $('#edStatus');
    st.className = 'ed-status bad';
    st.textContent = `⚠️ 이미 목록에 있는 제시어예요: ${dup.slice(0, 3).join(', ')}${dup.length > 3 ? ` 외 ${dup.length - 3}개` : ''}`;
    shakeStatus();
    // 이미 있는 줄을 보여 준다
    const i = edRows.findIndex((r) => normalize(r.w) === normalize(dup[0]));
    const el = $(`#edRows .ed-row[data-i="${i}"]`);
    if (el) el.scrollIntoView({ block: 'center' });
  }
}

/** 제시어 탭의 두 화면(목록 ↔ 글자)을 지금 상태에 맞게 보여 준다. */
function showEditorView() {
  const rows = rowsMode();
  $('#edText').hidden = rows;
  $('#edWords').hidden = !rows;
  $('.ed-box').classList.toggle('rows', rows);
  const vb = $('#edViewBtn');
  vb.hidden = edKind !== 'words';
  vb.textContent = rows ? '📝 글자로 한꺼번에 고치기' : '📋 목록으로 고치기';
  const tx = ED_TEXT[edKind];
  $('#edHelp').innerHTML = edKind === 'words' && !rows ? tx.helpText : tx.help;
  if (rows) renderRows();
}

/** 목록 ↔ 글자 화면 전환. 글자에 쓸 수 없는 줄이 있으면 목록으로 넘어가지 않는다. */
function toggleEditorView() {
  if (edKind !== 'words') return;
  if (edView === 'rows') {
    edView = 'text';
  } else {
    const res = editorCheck();
    if (res.bad.length) return shakeStatus();
    edRows = readWords($('#edText').value);
    edView = 'rows';
  }
  showEditorView();
  editorCheck();
  focusEditor();
}

function shakeStatus() {
  const st = $('#edStatus');
  st.classList.remove('shake');
  void st.offsetWidth;
  st.classList.add('shake');
}

function editorCheck() {
  const res = EDITS[edKind].check($('#edText').value);
  const st = $('#edStatus');
  if (rowsMode()) {
    const bad = badRows();
    $$('#edRows .ed-row').forEach((el) => el.classList.toggle('bad', bad.has(Number(el.dataset.i))));
    if (bad.size) {
      st.className = 'ed-status bad';
      st.textContent = `⚠️ 쓸 수 없는 제시어가 ${bad.size}개 있어요(빨간 칸). 글자나 숫자가 들어가야 하고, 같은 제시어는 한 번만 쓸 수 있어요.`;
      return { items: res.items, bad: [...bad].map((i) => edRows[i]) };
    }
  }
  const badList = () => `<ul>${res.bad.slice(0, 5).map((x) => `<li>${x.line}번째 줄: “${esc(x.text)}”</li>`).join('')}${res.bad.length > 5 ? `<li>… 외 ${res.bad.length - 5}줄</li>` : ''}</ul>`;
  if (edKind === 'year') {
    const len = [...$('#edText').value.replace(/\s+/g, ' ').trim()].length;
    st.className = 'ed-status ' + (res.items.length ? 'ok' : 'bad');
    st.textContent = res.bad.length ? `⚠️ 너무 길어요(${len}자). ${YEAR_PROMPT_MAX}자까지 적어 주세요.`
      : !res.items.length ? '⚠️ 질문 문구가 비어 있어요.'
        : `✅ ${len}자 · 휴대폰에는 “${res.items[0]}”로 보여요`;
    return res;
  }
  if (res.bad.length) {
    st.className = 'ed-status bad';
    st.innerHTML = (edKind === 'balance'
      ? `⚠️ 형식이 틀린 줄이 ${res.bad.length}개 있어요. <b>A vs B</b>처럼 가운데에 <b>vs</b>를 넣어 주세요.`
      : `⚠️ 쓸 수 없는 줄이 ${res.bad.length}개 있어요. 제시어는 <b>${WORD_MAX}자까지</b>(주제는 ${TOPIC_MAX}자까지), 글자나 숫자가 들어가야 해요. 초성 힌트를 끄려면 <b>제시어 / 초성 끔</b>.`) + badList();
  } else if (res.items.length < EDITS[edKind].min) {
    st.className = 'ed-status bad';
    st.textContent = edKind === 'balance' ? '⚠️ 질문이 하나도 없어요. 한 줄에 하나씩 적어 주세요.' : `⚠️ 제시어가 ${EDITS.words.min}개 이상 필요해요.${rowsMode() ? '' : ' 한 줄에 하나씩 적어 주세요.'}`;
  } else if (edKind === 'balance') {
    st.className = 'ed-status ok';
    st.textContent = `✅ 질문 ${res.items.length}개 · 참가자는 입장할 때 ${res.items.length}개를 모두 골라요`
      + (res.items.length > 15 ? ' · 15개가 넘으면 입장이 오래 걸려요' : '')
      + (res.long ? ` · 글자가 긴 질문 ${res.long}개는 TV에서 글씨가 작아져요` : '');
  } else {
    st.className = 'ed-status ok';
    const list = readWords($('#edText').value);
    const nTopic = new Set(list.map((x) => x.topic).filter(Boolean)).size;
    const nNoTopic = list.filter((x) => !x.topic).length;
    const nOff = list.filter((x) => !x.hint).length;
    st.textContent = `✅ 제시어 ${res.items.length}개 · 주제 ${nTopic}가지`
      + (nNoTopic ? ` · 주제 없는 제시어 ${nNoTopic}개` : '')
      + ` · 초성 힌트 끔 ${nOff}개`
      + (res.items.length < 20 ? ' · 20개보다 적으면 한 판 더 할 때 같은 제시어가 다시 나올 수 있어요' : '');
  }
  return res;
}

const editorDirty = () => (edKind === 'words'
  ? wordsCanon($('#edText').value) !== $('#edText').dataset.orig
  : $('#edText').value !== $('#edText').dataset.orig);

/** 편집 칸에 지금 탭(밸런스 질문·제시어)의 목록을 채운다. */
function loadEditorTab() {
  const ta = $('#edText');
  const tx = ED_TEXT[edKind];
  ta.value = textOf(edKind);
  ta.dataset.orig = edKind === 'words' ? wordsCanon(ta.value) : ta.value;
  ta.placeholder = tx.placeholder;
  ta.scrollTop = 0;
  $('#edTitle').textContent = tx.title;
  edView = 'rows';
  if (edKind === 'words') edRows = readWords(ta.value);
  $('#edNewWord').value = '';
  showEditorView();
  $('#edRows').scrollTop = 0;
  $('.ed-box').setAttribute('aria-label', tx.name + ' 편집');
  $$('#edTabs button').forEach((b) => { b.classList.toggle('on', b.dataset.v === edKind); b.hidden = !editable(b.dataset.v); });
  $('.ed-box').classList.toggle('short', edKind === 'year');
  const n = edKind === 'balance' ? answeredCount() : 0;
  $('#edWarn').hidden = !n;
  $('#edWarn').textContent = `⚠️ 이미 ${n}명이 답을 골랐어요. 그대로 둔 질문의 답은 유지되고, 새로 넣거나 고친 질문만 휴대폰에서 다시 고르게 돼요.`;
  editorCheck();
}

function openEditor(kind) {
  if (G.phase !== 'lobby') return;
  edKind = editable(kind) ? kind : 'balance';
  $('#edMode').textContent = MODES[G.settings.mode].label + ' 모드';
  $('#editor').hidden = false;
  loadEditorTab();
  focusEditor();
}

/** 편집 칸에 초점을 주되, 목록의 맨 위가 보이게 한다. */
function focusEditor() {
  if (rowsMode()) return $('#edNewWord').focus();
  const ta = $('#edText');
  ta.focus();
  ta.setSelectionRange(0, 0);
  ta.scrollTop = 0;
}

function switchEditor(kind) {
  if (!editable(kind) || kind === edKind) return;
  if (editorDirty() && !confirm('저장하지 않은 내용이 있어요. 버리고 다른 목록으로 갈까요?')) return;
  edKind = kind;
  loadEditorTab();
  focusEditor();
}

/** 지금 모드에서 고칠 수 있는 목록인지(올해 있었던 일 질문 문구는 크리스마스 파티 모드에만 있다) */
const editable = (kind) => !!EDITS[kind] && (!EDITS[kind].only || EDITS[kind].only === G.settings.mode);

const answeredCount = () => G.players.filter((p) => Object.keys(p.bal || {}).length).length;

/** 질문 목록이 바뀐 뒤 정리: 없어진 질문의 공개 기록을 지운다. 참가자가 고른 답은 질문 글자로 남아 있어 그대로 유지된다. */
function applyBalanceChange() {
  poolMemo = {};
  const keys = new Set(balancePool().map(balKey));
  G.balShown = G.balShown.filter((k) => keys.has(k));
}

/** 저장·되돌리기 뒤에 바뀐 목록을 게임에 반영한다. */
function applyEdit() {
  if (edKind === 'balance') applyBalanceChange();
  else wordMemo = {};
}

function closeEditor(force) {
  if (!force && editorDirty() && !confirm('저장하지 않은 내용이 있어요. 그냥 닫을까요?')) return;
  $('#editor').hidden = true;
}

function saveEditor() {
  const ta = $('#edText');
  const res = editorCheck();
  if (res.bad.length || res.items.length < EDITS[edKind].min) {
    // 틀린 줄이 있으면 저장하지 않고, 첫 번째 틀린 줄(칸)을 선택해 보여 준다.
    shakeStatus();
    if (rowsMode()) {
      const el = $('#edRows .ed-row.bad .ed-w');
      if (el) { el.scrollIntoView({ block: 'center' }); el.focus(); }
    } else if (res.bad.length) {
      const lines = ta.value.split('\n');
      const start = lines.slice(0, res.bad[0].line - 1).join('\n').length + (res.bad[0].line > 1 ? 1 : 0);
      ta.focus();
      ta.setSelectionRange(start, start + lines[res.bad[0].line - 1].length);
    }
    return;
  }
  if (edKind === 'balance') {
    // 이미 답한 사람이 있는데 질문이 새로 생기면, 그 사람들이 다시 골라야 하므로 한 번 더 확인한다.
    const oldKeys = new Set(balancePool().map(balKey));
    const added = res.items.filter((q) => !oldKeys.has(balKey(q))).length;
    const n = answeredCount();
    if (n && added && !confirm(`이미 ${n}명이 답을 골랐어요.\n새로 넣거나 고친 질문 ${added}개는 참가자 휴대폰에서 다시 고르게 됩니다. 저장할까요?`)) return;
  }
  const all = loadCustom(edKind);
  const text = edKind === 'year' ? res.items[0] : ta.value.trim();
  // 기본 목록과 똑같으면 따로 저장하지 않는다(나중에 기본 목록이 바뀌면 따라가게).
  const def = EDITS[edKind].defaults[G.settings.mode];
  if (edKind === 'words' ? wordsCanon(text) === wordsCanon(def) : text === def) delete all[G.settings.mode];
  else all[G.settings.mode] = text;
  try {
    localStorage.setItem(EDITS[edKind].key, JSON.stringify(all));
  } catch {
    return alert('저장하지 못했어요. 브라우저의 저장 공간(쿠키·사이트 데이터) 설정을 확인해 주세요.');
  }
  applyEdit();
  closeEditor(true);
  sync();
}

function resetEditor() {
  if (!confirm(`${ED_TEXT[edKind].name}을(를) 기본 목록으로 되돌릴까요? 직접 고친 내용은 지워져요.`
    + (edKind === 'balance' && answeredCount() ? '\n(이미 답한 참가자는 달라진 질문만 다시 고르게 돼요.)' : ''))) return;
  const all = loadCustom(edKind);
  delete all[G.settings.mode];
  try { localStorage.setItem(EDITS[edKind].key, JSON.stringify(all)); } catch { /* 무시 */ }
  applyEdit();
  $('#edText').value = EDITS[edKind].defaults[G.settings.mode];
  $('#edText').dataset.orig = edKind === 'words' ? wordsCanon($('#edText').value) : $('#edText').value;
  if (edKind === 'words') { edRows = readWords($('#edText').value); showEditorView(); }
  editorCheck();
  sync();
}

document.addEventListener('input', (e) => {
  if (e.target.id === 'edText') return editorCheck();
  // 제시어 목록: 칸을 고칠 때마다 글자 원본에 옮기고 다시 검사한다(칸은 다시 그리지 않아 입력 중인 글자가 유지된다).
  const row = e.target.closest('#edRows .ed-row');
  if (!row || !e.target.dataset.f) return;
  const r = edRows[Number(row.dataset.i)];
  if (!r) return;
  if (e.target.dataset.f === 'hint') r.hint = e.target.checked;
  else r[e.target.dataset.f] = e.target.value.replace(/\s+/g, ' ');
  rowsToText();
  editorCheck();
});
document.addEventListener('change', (e) => {
  if (e.target.closest('#edRows') && e.target.dataset.f === 'topic') renderTopics();
  if (e.target.closest('#orList') && e.target.dataset.ord != null) orderSet(Number(e.target.dataset.ord), Number(e.target.value));
});
document.addEventListener('submit', (e) => {
  if (e.target.id !== 'edAddForm') return;
  e.preventDefault();
  addWords($('#edNewWord').value, $('#edNewTopic').value);
  $('#edNewWord').value = '';
  $('#edNewWord').focus();
});
// 새 제시어 칸에 여러 줄을 붙여 넣으면 한꺼번에 추가한다.
document.addEventListener('paste', (e) => {
  if (e.target.id !== 'edNewWord') return;
  const text = (e.clipboardData || window.clipboardData).getData('text');
  if (!/\n/.test(text.trim())) return;
  e.preventDefault();
  addWords(text, $('#edNewTopic').value);
});

// 설문 QR 창: 창 바깥(어두운 바탕)을 누르면 닫힌다
$('#survey').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeSurvey(); });
// 2차 안내 창도 같은 방식으로 닫는다
$('#next2').addEventListener('click', (e) => { if (e.target === e.currentTarget) closeNext(); });

// 회사 얘기 카운터: 오른쪽 클릭으로 -1
document.addEventListener('contextmenu', (e) => {
  const b = e.target.closest('[data-act="work"]');
  if (!b) return;
  e.preventDefault();
  const p = P(Number(b.dataset.id));
  if (p) { p.work = Math.max(0, (p.work || 0) - 1); save(); renderWork(); }
});

document.addEventListener('keydown', (e) => {
  if (!$('#survey').hidden) {
    // 설문 QR 창이 떠 있는 동안: Esc = 닫기. 스페이스바로 게임이 넘어가지 않게 한다(타이머는 계속 간다).
    if (e.code === 'Escape') closeSurvey();
    return;
  }
  if (!$('#next2').hidden) {
    // 2차 안내 창이 떠 있는 동안: Esc = 닫기. 스페이스바로 게임이 넘어가지 않게 한다.
    if (e.code === 'Escape') closeNext();
    return;
  }
  if (!$('#confirm').hidden) {
    // 확인 창이 떠 있는 동안: Esc = 취소. 나머지 키는 초점이 있는 버튼(기본은 취소)만 누른다.
    if (e.code === 'Escape') closeConfirm();
    return;
  }
  if (!$('#order').hidden) {
    // 그리는 순서 창이 떠 있는 동안: Esc = 닫기. 스페이스바로 게임이 넘어가지 않게 한다.
    if (e.code === 'Escape') closeOrder();
    return;
  }
  if (e.code === 'Escape' && !$('#editor').hidden) return closeEditor();
  if (e.repeat || e.target.closest('input, textarea, select')) return;
  if (onBalTab()) {
    // 밸런스 결과: ← 이전, → 또는 스페이스바 다음
    if (e.code === 'ArrowLeft') { e.preventDefault(); return balShowMove(-1); }
    if (e.code === 'ArrowRight' || e.code === 'Space') { e.preventDefault(); return balShowMove(1); }
  }
  if (e.code === 'Space' || e.code === 'ArrowRight' || e.code === 'Enter') {
    // 로비·게임 고르기·취향 보기·마무리 화면, 올해 있었던 일 공개 목록에서는 실수 방지를 위해 버튼으로만
    if (['lobby', 'menu', 'tastes', 'end', 'board'].includes(G.phase)) return;
    e.preventDefault();
    hostNext();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (!['lobby', 'end', 'tastes'].includes(G.phase)) { e.preventDefault(); e.returnValue = ''; }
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
    if (!MODES[G.settings.mode]) G.settings.mode = 'xmas';
    if (G.setV !== SETTINGS_V) {
      // 기본값이 80초이던 때 저장된 방: 그림 시간을 새 기본값(60초)으로 한 번만 맞춘다. 그 뒤에 로비에서 고른 값은 그대로 둔다.
      if (G.settings.drawSec === 80) G.settings.drawSec = DRAW_SEC_DEFAULT;
      G.setV = SETTINGS_V;
    }
    if (!SETTINGS.find((s) => s.k === 'drawSec').opts.some(([v]) => v === G.settings.drawSec)) G.settings.drawSec = DRAW_SEC_DEFAULT;
    if (G.settings.yearMax == null) G.settings.yearMax = YEAR_MAX_DEFAULT;
    if (['write', 'board'].includes(G.phase) && (!G.year || (G.phase === 'board' && !G.year.list))) { G.phase = 'menu'; G.stage = null; }
    G.counts = G.counts || {};
    G.balShown = G.balShown || [];
    G.tasteOrder = G.tasteOrder || [];
    G.tasteShown = G.tasteShown || [];
    G.epoch = G.epoch || newEpoch();
    if (G.draw && G.draw.lap != null) {
      // 예전 저장본: 한 바퀴 순서 + 바퀴 수 → 차례 목록으로 바꾼다
      const one = G.draw.order;
      G.draw.order = Array.from({ length: Math.max(1, G.settings.laps) }, () => one).flat();
      G.draw.pos = G.draw.lap * one.length + G.draw.pos;
      delete G.draw.lap;
    }
    if (G.draw && G.draw.turn) { G.draw.turn.answers = G.draw.turn.answers || {}; G.draw.turn.guessed = G.draw.turn.guessed || {}; }
    if (G.phase === 'tastes' && !G.show) G.phase = G.played ? 'menu' : 'lobby';
    if (G.phase === 'lobby' && !G.played) G.players = G.players.filter((p) => !untouched(p));
  } else {
    G = freshState(makeCode());
  }
  board = new Board($('#board'));
  letItSnow(26);
  flySanta($('#sky'));
  renderLobbyStatic();
  save();
  render();
  openPeer();
  setInterval(tick, 200);
  keepAwake();
  window.__hankyeon = { get G() { return G; }, board, render, sync, balancePool, wordPool, wordInfo, tasteOrder, resetAll, tick, yearPrompt }; // 자동 테스트·점검용
}

init();

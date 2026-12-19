// 한켠 게임쇼 · 참가자(휴대폰) 화면
// 방장(TV)이 보내 주는 상태(state)에 맞춰 화면을 그리고, 누른 것을 방장에게 보낸다.
// 입장 순서(고정): 이름 → 내 취향 3개 → 밸런스 질문 전부 → (전체 모드만 소개) → 대기 → 게임
import { $, $$, esc, parseLines, cleanText, shuffle, peerId, newPeer, keepAwake, letItSnow, flySanta, YEAR_MAX, NEXT_INFO } from './common.js';
import { Board, COLORS, COLOR_NAMES, ERASER, SIZE } from './board.js';
import { relayDial, relayOk } from './relay.js';

const TMI_POOL = parseLines(window.HANKYEON_TMI);
const ME_KEY = 'hankyeon-me-v1';
const DRAFT_KEY = 'hankyeon-draft-v1';
const TASTE_KEY = 'hankyeon-tastes-v1';
const YEAR_KEY = 'hankyeon-year-v1'; // '올해 있었던 일'에 쓰는 중인 글자
const NOTE_KEY = 'hankyeon-note-v1'; // 관리자가 리셋해서 첫 화면으로 돌아왔다는 안내(한 번만 보여 준다)
const TMI_COUNT = 5;
const TASTE_MAX = 14;
const TASTE = Object.assign({ guide: '요즘 좋아하는 것 3가지를 짧게 적어 주세요.', examples: ['겨울 바다 산책', '매운 떡볶이', '90년대 발라드'] }, window.HANKYEON_TASTE || {});
const params = new URLSearchParams(location.search);
// 방 코드: QR로 들어오면 주소에 들어 있고, 주소로 직접 들어오면 첫 화면에서 이름과 함께 입력한다.
let room = (params.get('room') || '').replace(/\D/g, '').slice(0, 4);
// 방에 들어가기 전에는 주소의 t 값으로 꾸밈을 정한다(t=f 전체 게임쇼). 들어간 뒤에는 방장이 알려 준 모드를 따른다.
const urlXmas = params.get('t') !== 'f';
const app = $('#app');

// ───────────────────────── 내 정보·임시 저장 ─────────────────────────
function readJson(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch { return null; }
}
function writeJson(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* 저장이 막힌 브라우저면 넘어간다 */ }
}
function randomKey() {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 휴대폰에 저장해 둔 이름·취향·소개를 모두 지운다. */
function wipeSaved() {
  for (const k of [ME_KEY, DRAFT_KEY, TASTE_KEY, YEAR_KEY]) {
    try { localStorage.removeItem(k); } catch { /* 저장이 막힌 브라우저면 넘어간다 */ }
  }
}
// 저장된 기록은 "같은 방에 다시 들어올 때"(새로고침·재접속)만 쓴다.
// 다른 방(새 방 번호)으로 들어오거나 방 코드 없이 들어오면 예전 이름·취향·답을 지우고 처음부터 입장한다.
const savedMe = readJson(ME_KEY) || {};
const resuming = !!(room && savedMe.room === room && savedMe.name);
if (!resuming) wipeSaved();
// epoch: 방장이 알려 준 리셋 회차. 방장이 '참가자 전체 리셋'을 하면 값이 바뀌고, 다르면 다시 붙을 때 처음부터 입장한다.
const me = Object.assign({ room: '', name: '', key: '', epoch: '' }, resuming ? savedMe : {});
if (!me.key) me.key = randomKey();
const saveMe = () => writeJson(ME_KEY, me);
let resetNote = false;
try {
  resetNote = sessionStorage.getItem(NOTE_KEY) === '1';
  sessionStorage.removeItem(NOTE_KEY);
} catch { /* 무시 */ }

function newDraft() {
  return { at: Date.now(), qs: shuffle(TMI_POOL).slice(0, TMI_COUNT), a: Array(TMI_COUNT).fill(''), s: ['', '', ''], lie: null, sentRoom: null };
}
let draft = readJson(DRAFT_KEY);
if (!draft || !Array.isArray(draft.qs) || draft.qs.length !== TMI_COUNT || Date.now() - draft.at > 24 * 3600e3) draft = newDraft();
const saveDraft = () => writeJson(DRAFT_KEY, draft);

// 내 취향 3개(쓰는 중인 글자를 휴대폰에 남겨 새로고침해도 이어 쓴다)
let tasteDraft = readJson(TASTE_KEY);
if (!tasteDraft || !Array.isArray(tasteDraft.list) || tasteDraft.list.length !== 3 || Date.now() - tasteDraft.at > 24 * 3600e3) tasteDraft = { at: Date.now(), list: ['', '', ''], sentRoom: null };
const saveTastes = () => writeJson(TASTE_KEY, tasteDraft);
const tasteList = () => tasteDraft.list.map((x) => cleanText(x, TASTE_MAX));
const tasteCount = () => tasteList().filter(Boolean).length;

// 올해 있었던 일(쓰는 중인 글자를 휴대폰에 남겨 새로고침해도 이어 쓴다). filled: 방장이 알고 있는 내 목록으로 칸을 채웠는지
let yearDraft = readJson(YEAR_KEY);
if (!yearDraft || !Array.isArray(yearDraft.list) || Date.now() - yearDraft.at > 24 * 3600e3) yearDraft = { at: Date.now(), list: [], room: '' };
const saveYear = () => writeJson(YEAR_KEY, yearDraft);
const yearList = (max) => Array.from({ length: max }, (_, i) => cleanText(yearDraft.list[i], YEAR_MAX)).filter(Boolean);

// ───────────────────────── 상태 ─────────────────────────
let mode = 'form'; // 'form' 이름 입력 | 'live' 방에 연결(시도) 중
let S = null; // 방장이 보낸 최신 상태
let joinErr = '';
let stopped = '';
let hostMissing = false;
let peer = null;
let conn = null;
let gen = 0;
let retryT = null;
let openT = null;
// 예비 통로(js/relay.js): 직접 연결이 RELAY_AFTER 안에 안 열리면 공개 중계 서버를 거쳐 붙는다.
const RELAY_AFTER = 3000;
let relay = null; // 예비 통로로 붙는 중이거나 붙어 있는 연결
let relayT = null;
let relayTries = 0;
let offSince = 0; // 연결을 시도하기 시작한 때(붙으면 0)
let online = false;
let lastPing = 0;
let deadlineAt = null;
let totalMs = 0;
let viewKey = null;
let unmount = null;
let editing = false;
let tasteEditing = false; // 대기 화면에서 "내 취향 고치기"를 누른 상태
let pad = null;
let pendingStrokes = null;
const local = { item: '', acted: false, clearArmed: 0 };
// 입장할 때 고르는 밸런스 답
let balLocal = {}; // 질문 → 'a'|'b' (누르자마자 화면에 반영하고, 방장에게도 보낸다)
let balPending = {}; // 방장 확인을 기다리는 답
let balIdx = null; // 지금 보여 주는 질문 번호(null이면 아직 안 고른 첫 질문)
let balSig = '';
let balEditing = false;
let balWasDone = false; // 한 번 다 골랐는데 다시 고를 게 생겼다면 방장이 질문을 바꾼 것
const balKey = (q) => q.a + '|' + q.b;
const isXmas = () => (S ? S.mode === 'xmas' : urlXmas);

// ───────────────────────── 통신 ─────────────────────────
function send(msg) {
  if (conn && conn.open) {
    try { conn.send(msg); return true; } catch { /* 아래에서 false */ }
  }
  return false;
}

function teardown() {
  const c = conn;
  const p = peer;
  conn = null;
  peer = null;
  if (c && c === relay) relay = null;
  try { if (c) c.close(); } catch { /* 무시 */ }
  try { if (p) p.destroy(); } catch { /* 무시 */ }
}

/** 예비 통로 시도까지 모두 그만둔다(첫 화면으로 돌아가거나 멈출 때). */
function dropRelay() {
  clearTimeout(relayT);
  relayT = null;
  const r = relay;
  relay = null;
  if (r && r !== conn) { try { r.close(); } catch { /* 무시 */ } }
}

window.__hkConn = () => (!online ? 'offline' : conn && conn.relay ? 'relay' : 'direct'); // 자동 테스트·점검용: 지금 붙어 있는 통로

/** 직접 연결이 안 열리면 예비 통로로 붙는다. 열쇠 교환이 끝나면 직접 연결 시도를 접고 이 통로로 입장한다. */
function tryRelay() {
  relayT = null;
  if (relay || online || stopped || mode !== 'live' || !relayOk()) return;
  let r;
  try { r = relayDial(room, relayTries++); } catch { return; }
  relay = r;
  r.on('open', () => {
    if (relay !== r) { try { r.close(); } catch { /* 무시 */ } return; }
    // 그 사이 직접 연결이 열렸으면(입장 메시지를 이미 보냈으면) 예비 통로는 닫는다.
    if (online || stopped || mode !== 'live' || (conn && conn.open)) return dropRelay();
    const my = ++gen;
    clearTimeout(retryT);
    retryT = null;
    clearTimeout(openT);
    teardown();
    conn = r;
    try { r.send({ t: 'join', name: me.name, key: me.key, epoch: me.epoch || '' }); } catch { /* 닫혔으면 아래 close에서 다시 붙는다 */ }
    openT = setTimeout(() => { if (my === gen && !online) lost(my); }, 12000);
  });
  r.on('data', (m) => { if (conn === r) onData(m); });
  r.on('close', () => {
    if (relay === r) relay = null;
    if (conn === r) { conn = null; lost(gen); } else if (mode === 'live' && !online && !stopped && !relayT) relayT = setTimeout(tryRelay, 1500);
  });
}

function connect() {
  const my = ++gen;
  clearTimeout(retryT);
  retryT = null;
  clearTimeout(openT);
  teardown();
  online = false;
  renderNet();
  if (!offSince) offSince = Date.now();
  if (!relay && !relayT) relayT = setTimeout(tryRelay, Math.max(0, RELAY_AFTER - (Date.now() - offSince)));
  let p;
  try { p = newPeer(); } catch { return lost(my); }
  peer = p;
  openT = setTimeout(() => { if (my === gen && !online) lost(my); }, 12000);
  p.on('open', () => {
    if (my !== gen) return;
    const c = p.connect(peerId(room), { reliable: true, serialization: 'json' });
    conn = c;
    c.on('open', () => { if (my === gen && conn === c) c.send({ t: 'join', name: me.name, key: me.key, epoch: me.epoch || '' }); });
    c.on('data', (m) => { if (my === gen && conn === c) onData(m); });
    c.on('close', () => lost(my));
    c.on('error', () => lost(my));
  });
  p.on('error', (err) => {
    if (my !== gen) return;
    if (err.type === 'peer-unavailable') { hostMissing = true; render(); }
    lost(my);
  });
  p.on('disconnected', () => { if (my === gen && !online) lost(my); });
}

function lost(my) {
  if (my !== gen || stopped || mode !== 'live') return;
  online = false;
  renderNet();
  if (!retryT) retryT = setTimeout(() => { retryT = null; if (mode === 'live' && !stopped) connect(); }, 2000);
}

function stop(text) {
  stopped = text;
  gen++;
  clearTimeout(retryT);
  dropRelay();
  teardown();
  render();
}

function onData(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.t) {
    case 'joined':
      online = true;
      offSince = 0;
      dropRelay(); // 직접 연결로 붙었으면 예비 통로 시도를 접는다(예비 통로로 붙었으면 그대로 둔다)
      hostMissing = false;
      lastPing = Date.now();
      me.name = m.name;
      me.room = room;
      me.epoch = m.epoch || '';
      saveMe();
      joinErr = '';
      resetNote = false;
      renderNet();
      break;
    case 'reject':
      joinErr = {
        full: '방이 꽉 찼어요 (최대 8명).',
        name: '같은 이름이 이미 들어와 있어요. 본인이라면 10초쯤 뒤에 다시 눌러 주세요.',
        bad: '이름을 다시 확인해 주세요.',
      }[m.reason] || '들어갈 수 없어요. 다시 시도해 주세요.';
      mode = 'form';
      S = null;
      gen++;
      dropRelay();
      teardown();
      render();
      break;
    case 'state':
      S = m;
      totalMs = m.totalMs || 0;
      deadlineAt = m.remainMs == null ? null : performance.now() + m.remainMs;
      afterState();
      render();
      break;
    case 'ping':
      lastPing = Date.now();
      send({ t: 'pong' });
      break;
    case 'strokes':
      if (pad) pad.board.load(m.list);
      else pendingStrokes = m.list;
      break;
    case 'tastesErr':
      tasteDraft.sentRoom = null;
      saveTastes();
      toast('취향 3개가 제대로 전달되지 않았어요. 다시 확인해 주세요.');
      viewKey = null;
      render();
      break;
    case 'profileErr':
      draft.sentRoom = null;
      saveDraft();
      editing = true;
      toast('답이 제대로 전달되지 않았어요. 다시 확인해 주세요.');
      render();
      break;
    case 'reset':
      // 관리자가 '참가자 전체 리셋'을 눌렀다(또는 리셋 전 기록으로 다시 붙으려 했다).
      // 저장된 이름·취향·답을 지우고 첫 화면(이름 입력)으로 돌아간다. 방 코드는 주소에 남아 있다.
      wipeSaved();
      try { sessionStorage.setItem(NOTE_KEY, '1'); } catch { /* 무시 */ }
      mode = 'form';
      gen++;
      clearTimeout(retryT);
      dropRelay();
      teardown();
      location.reload(); // 쓰던 답·그림 같은 화면 속 기록까지 깨끗이 비운다
      break;
    case 'replaced':
      stop('다른 화면에서 같은 이름으로 접속했어요. 이 화면은 닫아도 돼요.');
      break;
    case 'kicked':
      me.room = '';
      saveMe();
      stop('방장이 내보냈어요. 다시 들어오려면 QR을 다시 찍어 주세요.');
      break;
    default:
      break;
  }
}

function profilePayload() {
  return {
    t: 'profile',
    tmi: draft.qs.map((q, i) => ({ q, a: cleanText(draft.a[i], 30) })),
    lies: { s: draft.s.map((x) => cleanText(x, 40)), lie: draft.lie },
  };
}

function afterState() {
  // 방장 화면이 새로 열려 내 답이 사라졌으면, 예전에 보낸 답을 자동으로 다시 보낸다.
  if (!S.you.tastes && tasteDraft.sentRoom === room && tasteCount() === 3) send({ t: 'tastes', list: tasteList() });
  if (S.mode === 'full' && !S.you.profile && draft.sentRoom === room && !editing) send(profilePayload());
  syncBal();
  if (S.phase !== 'lobby') { balEditing = false; editing = false; tasteEditing = false; }
  const turnKey = [S.stage, S.q && S.q.n].join(':');
  if (local.item !== turnKey) {
    local.item = turnKey;
    local.acted = false;
  }
}

/** 방장이 알고 있는 내 밸런스 답과 휴대폰의 답을 맞춘다. */
function syncBal() {
  const list = S.bal || [];
  const sig = list.map(balKey).join('\n');
  if (sig !== balSig) { balSig = sig; balIdx = null; } // 질문 목록이 바뀌면 처음부터 다시 찾는다
  if (S.you.balLeft === 0) balWasDone = true;
  for (const q of list) {
    const k = balKey(q);
    if (q.v && (!balPending[k] || q.v === balLocal[k])) {
      balLocal[k] = q.v;
      delete balPending[k];
    } else if (!q.v && balLocal[k]) {
      send({ t: 'bal', a: q.a, b: q.b, v: balLocal[k] }); // 끊긴 사이에 고른 답을 다시 보낸다
    }
  }
}

const balList = () => (S && S.bal) || [];
const balFirstOpen = (from = 0) => {
  const list = balList();
  for (let n = 0; n < list.length; n++) {
    const i = (from + n) % list.length;
    if (!balLocal[balKey(list[i])]) return i;
  }
  return -1;
};

function pickBal(i, v) {
  const q = balList()[i];
  if (!q) return;
  const k = balKey(q);
  balLocal[k] = v;
  balPending[k] = true;
  if (!send({ t: 'bal', a: q.a, b: q.b, v })) toast('연결되면 자동으로 보낼게요.');
}

setInterval(() => {
  if (mode === 'live' && online && Date.now() - lastPing > 10000) lost(gen);
}, 2000);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  keepAwake();
  // 화면을 껐다 켜면 연결이 죽어 있을 수 있다. 바로 다시 붙는다.
  if (mode === 'live' && !stopped && (!online || Date.now() - lastPing > 6000)) connect();
});

// ───────────────────────── 화면 조각 ─────────────────────────
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.hidden = true; }, 2600);
}

function renderNet() {
  const el = $('#net');
  const show = mode === 'live' && !online && !!S && !stopped;
  el.hidden = !show;
  if (show) el.textContent = '📡 연결이 끊겼어요. 다시 연결하는 중…';
}

const hero = (inner) => `<div class="hero">${isXmas()
  ? '<div class="logo xmas"><span>한켠</span><b>메리 크리스마스</b></div>'
  : '<div class="logo"><span>한켠</span> TMI 게임쇼</div>'}${inner}</div>`;
const tv = '<p class="tv-hint">📺 TV 화면을 봐 주세요</p>';

/** 맨 처음 화면: 이름 입력(주소에 방 코드가 없으면 방 코드도). 맨 아래에 관리자 모드 버튼. */
function viewForm() {
  return hero(`
    ${resetNote ? '<p class="reset-note">🔄 <b>새로 시작했어요.</b> 이름부터 다시 입장해 주세요.</p>' : ''}
    <form id="nameForm" class="stack">
      <label for="nameInput">오늘 불릴 이름 <small>(8자까지)</small></label>
      <input id="nameInput" class="text-input" maxlength="8" autocomplete="off" autocapitalize="off" enterkeyhint="${room ? 'go' : 'next'}" placeholder="예) 가정동 불주먹" value="${esc(me.name)}">
      ${room
    ? `<p class="sub room-line">방 코드 <b>${esc(room)}</b></p>`
    : `<label for="roomInput">방 코드 <small>(TV에 보이는 숫자 4자리)</small></label>
       <input id="roomInput" class="code-input" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0000" autocomplete="off" enterkeyhint="go">`}
      ${joinErr ? `<p class="err">${esc(joinErr)}</p>` : ''}
      <button class="btn btn-primary btn-block">입장하기</button>
    </form>
    <p class="fine">이름 다음에 <b>내 취향 3개</b>와 <b>밸런스 질문</b>을 고르면 입장 완료!<br>중간에 끊겨도 같은 이름으로 다시 들어오면 그대로 이어져요.</p>`)
    + '<a class="admin-link" href="host.html">🔒 관리자 모드</a>';
}

function viewConnecting() {
  return hero(`
    <div class="spinner"></div>
    <p class="sub">${hostMissing ? `방 <b>${esc(room)}</b>을 찾는 중이에요…<br>TV에 보이는 방 코드가 맞는지 확인해 주세요.` : '방에 들어가는 중…'}</p>
    ${hostMissing ? `<a class="btn btn-ghost btn-block" href="play.html${urlXmas ? '' : '?t=f'}">방 코드 다시 입력</a>` : ''}`);
}

function viewStopped() {
  return hero(`<p class="sub">${esc(stopped)}</p><button class="btn btn-primary btn-block" data-act="reload">다시 들어가기</button>`);
}

/** 입장 순서 표시: 이름 → 취향 → 밸런스 */
function entrySteps(cur) {
  return `<ol class="steps">${['이름', '취향 3개', '밸런스'].map((t, i) => `<li class="${i < cur ? 'done' : i === cur ? 'on' : ''}"><i>${i < cur ? '✓' : i + 1}</i>${t}</li>`).join('')}</ol>`;
}

/** 입장: 내 취향 3개를 적는다. 3칸을 모두 채워야 다음(밸런스 질문)으로 넘어간다. */
function viewTastes() {
  const has = !!S.you.tastes;
  const n = tasteCount();
  return `<div class="profile tastes">
    ${has ? '' : entrySteps(1)}
    <h1>내 취향 3개 ${has ? '✏️' : '🎁'}</h1>
    <p class="sub">${esc(TASTE.guide)}</p>
    <form id="tasteForm" class="stack">
      ${[0, 1, 2].map((i) => `
      <div class="taste-field"><i>${i + 1}</i>
        <input class="text-input" data-taste="${i}" maxlength="${TASTE_MAX}" autocomplete="off" autocapitalize="off" enterkeyhint="${i < 2 ? 'next' : 'done'}" placeholder="예) ${esc(TASTE.examples[i] || '')}" aria-label="취향 ${i + 1}" value="${esc(tasteDraft.list[i])}">
      </div>`).join('')}
      <p class="guide">📺 적은 취향은 이따가 TV에 보여요. <b>누구 취향인지 맞혀 볼 거예요!</b> (한 칸에 ${TASTE_MAX}자까지)</p>
      <button id="tasteGo" class="btn btn-primary btn-block" ${n === 3 ? '' : 'disabled'}>${tasteLabel(n, has)}</button>
    </form>
    ${has ? '<button class="btn btn-ghost btn-block" data-act="taste-cancel">고치지 않고 돌아가기</button>' : ''}
  </div>`;
}
const tasteLabel = (n, has) => (n < 3 ? `3개 중 ${n}개 썼어요` : has ? '고친 취향 보내기' : '다음 →');

/** 관리자가 TV에 "참가자 취향 보기"를 띄운 동안 */
function viewTastesShow() {
  return `<div class="center">
    <h1>🎁 누구의 취향일까?</h1>
    <p class="sub">TV에서 이름이 공개되면 여기에도 보여요.</p>
    ${tv}
    <div class="tcards" data-bind="tcards"></div>
  </div>`;
}
/** 취향 카드들. 이름은 TV에서 공개된 카드만 온다(가린 카드의 이름은 휴대폰에 오지 않는다). 내 카드는 '나'. */
function tasteCards(cards) {
  return (cards || []).map((c) => {
    const who = c.name ? esc(c.name) : c.me ? '나 <small>아직 비밀 🤫</small>' : '<span class="who">누구일까?</span>';
    return `<div class="tcard ${c.me ? 'me' : ''} ${c.name ? 'open' : 'closed'}">
      <div class="tcard-head"><i>${esc(c.label)}</i><b>${who}</b>${c.me && c.name ? '<em>나</em>' : ''}</div>
      ${c.tastes ? `<ol>${c.tastes.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : '<p class="tcard-wait">취향 쓰는 중 ✍️</p>'}
    </div>`;
  }).join('');
}

/** 입장: 밸런스 질문을 하나씩 전부 고른다(건너뛰기 없음). */
function viewBal() {
  const list = balList();
  const i = balIdx === null ? balFirstOpen() : balIdx;
  const q = list[i];
  const done = list.filter((x) => balLocal[balKey(x)]).length;
  if (!q) {
    return `<div class="center"><div class="spinner"></div><h1>답을 보내는 중…</h1><p class="sub">잠시만 기다려 주세요.</p></div>`;
  }
  const mine = balLocal[balKey(q)] || null;
  // 게임이 시작된 뒤에는 이미 보낸 답을 바꿀 수 없다.
  const locked = S.phase !== 'lobby' && !!q.v;
  const b = (k, text) => `<button class="choice bal ${k} ${mine === k ? 'picked' : ''}" data-act="bal" data-i="${i}" data-v="${k}" ${locked ? 'disabled' : ''}><i>${k.toUpperCase()}</i><span>${esc(text)}</span></button>`;
  return `<div class="vote balq">
    ${balWasDone ? '' : entrySteps(2)}
    <div class="bal-prog"><span>${i + 1} / ${list.length}</span><div class="bal-progbar"><i style="width:${Math.round((done / list.length) * 100)}%"></i></div></div>
    <h1>${q.t ? esc(q.t) : '둘 중 하나만 고른다면?'}</h1>
    ${i === 0 && !mine ? `<p class="guide">입장 전에 질문 <b>${list.length}개</b>를 모두 골라 주세요. 고른 답은 이따가 <b>밸런스 게임에서 TV에 공개</b>돼요!</p>` : ''}
    ${balWasDone ? '<p class="guide"><b>질문이 바뀌었어요.</b> 새 질문만 더 골라 주세요.</p>' : ''}
    ${b('a', q.a)}<div class="vs-mini">VS</div>${b('b', q.b)}
    ${locked ? '<p class="guide">게임이 시작돼서 이 답은 바꿀 수 없어요.</p>' : ''}
    <div class="bal-nav">
      ${i > 0 ? `<button class="btn btn-ghost" data-act="bal-go" data-i="${i - 1}">← 이전 질문</button>` : '<span></span>'}
      ${mine && i < list.length - 1 ? `<button class="btn btn-ghost" data-act="bal-go" data-i="${i + 1}">다음 →</button>` : ''}
    </div>
  </div>`;
}

/** 로비에서 내 밸런스 답을 한눈에 보고 고친다. */
function viewBalEdit() {
  return `<div class="profile baledit">
    <h1>내 밸런스 답 ✏️</h1>
    <p class="sub">바꾸고 싶은 쪽을 누르면 바로 바뀌어요.</p>
    ${balList().map((q, i) => {
    const mine = balLocal[balKey(q)];
    return `${q.t ? `<div class="bal-row-t">${esc(q.t)}</div>` : ''}<div class="bal-row"><button class="${mine === 'a' ? 'on' : ''}" data-act="bal-set" data-i="${i}" data-v="a">${esc(q.a)}</button><span>vs</span><button class="${mine === 'b' ? 'on' : ''}" data-act="bal-set" data-i="${i}" data-v="b">${esc(q.b)}</button></div>`;
  }).join('')}
    <button class="btn btn-primary btn-block" data-act="bal-done">다 고쳤어요</button>
  </div>`;
}

function viewProfile() {
  const started = S.phase !== 'lobby';
  return `<div class="profile">
    <h1>나를 소개해요 ✍️</h1>
    <p class="sub">${started ? '게임이 이미 시작됐어요! 얼른 쓰고 합류해요.' : '게임에 쓰일 답이에요. 누가 썼는지는 비밀로 진행돼요 🤫'}</p>
    <h2><i>1</i> TMI 질문 ${TMI_COUNT}개</h2>
    <p class="guide">짧게 한 줄! 답하기 어려우면 질문을 바꿔도 돼요.</p>
    ${draft.qs.map((q, i) => `
      <div class="field">
        <div class="field-q"><span>Q. ${esc(q)}</span><button type="button" class="swap" data-act="swap" data-i="${i}" aria-label="질문 바꾸기">🔄 바꾸기</button></div>
        <input class="text-input" data-tmi="${i}" maxlength="30" autocomplete="off" enterkeyhint="next" placeholder="짧게 한 줄" value="${esc(draft.a[i])}">
      </div>`).join('')}
    <h2><i>2</i> 나에 대한 문장 3개</h2>
    <p class="guide"><b>진실 2개 + 거짓말 1개</b>를 적고, 거짓말에 표시해 주세요. 그럴듯한 거짓말일수록 점수가 올라요!</p>
    ${[0, 1, 2].map((i) => `
      <div class="field lie-field ${draft.lie === i ? 'is-lie' : ''}">
        <textarea class="text-input" data-lie="${i}" rows="2" maxlength="40" placeholder="${['예) 나는 번지점프를 해 봤다', '예) 라면을 한 번에 5개 먹은 적이 있다', '예) 고양이 세 마리와 산다'][i]}">${esc(draft.s[i])}</textarea>
        <label class="lie-check"><input type="radio" name="lie" value="${i}" ${draft.lie === i ? 'checked' : ''}><span>이게 거짓말</span></label>
      </div>`).join('')}
    <p id="profileErr" class="err" hidden></p>
    <button class="btn btn-primary btn-block" data-act="submit-profile">${S.you.profile ? '고친 답 보내기' : '다 썼어요!'}</button>
    ${S.you.profile ? '<button class="btn btn-ghost btn-block" data-act="cancel-edit">고치지 않고 돌아가기</button>' : ''}
  </div>`;
}

function viewLobby() {
  return `<div class="center">
    <div class="big-emoji">${isXmas() ? '🎄' : '✅'}</div>
    <h1>${isXmas() ? '입장 완료!' : '준비 완료!'}</h1>
    <p class="sub">다 모이면 방장이 게임을 시작해요.</p>
    ${tv}
    <div class="card"><div class="card-label">지금 모인 사람</div><div class="chips" data-bind="players"></div></div>
    <button class="btn btn-ghost btn-block" data-act="taste-edit">내 취향 고치기</button>
    <button class="btn btn-ghost btn-block" data-act="bal-edit">밸런스 답 고치기</button>
    ${S.mode === 'full' ? '<button class="btn btn-ghost btn-block" data-act="edit">내 소개 고치기</button>' : ''}
  </div>`;
}

function viewMenu() {
  return `<div class="center"><div class="big-emoji">🎲</div><h1>다음 게임을<br>고르는 중…</h1><p class="sub">방장이 TV에서 고르고 있어요.</p>${tv}</div>`;
}

function viewIntro() {
  const q = S.q;
  return `<div class="center">
    <div class="stage-no">GAME ${q.no}</div>
    <div class="big-emoji">${q.emoji}</div>
    <h1>${esc(q.title)}</h1>
    <ul class="rules">${(q.desc || []).map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
    ${tv}
  </div>`;
}

/** 밸런스 게임: TV에 질문이 떠 있는 동안. 내가 골랐던 답만 조용히 보여 준다. */
function viewShow() {
  const q = S.q;
  const b = (k, text) => `<div class="choice bal static ${k} ${q.my === k ? 'picked' : 'dim'}"><i>${k.toUpperCase()}</i><span>${esc(text)}</span>${q.my === k ? '<em>내가 고른 답</em>' : ''}</div>`;
  return `<div class="vote">${qno('Q')}<h1>누가 어느 쪽을 골랐을까요?</h1>
    ${b('a', q.a)}<div class="vs-mini">VS</div>${b('b', q.b)}
    <p class="guide">내 답은 아직 비밀! 곧 TV에 공개돼요 🤫</p>${tv}</div>`;
}

function viewResume() {
  return `<div class="center"><div class="big-emoji">🔌</div><h1>잠시만요!</h1><p class="sub">방장이 게임을 다시 이어가는 중이에요.</p>${tv}</div>`;
}

const qno = (label) => `<div class="qno">${label} ${S.q.n}/${S.q.total}${S.q.t ? ` · ${esc(S.q.t)}` : ''}</div>`;
const sec = '<span class="sec" data-bind="sec"></span>';

function viewVote() {
  const q = S.q;
  const voted = q.my !== null && q.my !== undefined;
  if (S.stage === 'tmi') {
    const card = `<div class="card tmi"><div class="card-label">Q. ${esc(q.question)}</div><div class="tmi-a">“${esc(q.answer)}”</div></div>`;
    if (q.isAuthor) {
      return `<div class="vote">${qno('TMI')}<h1>🤫 내 답이에요!</h1>${card}
        <p class="guide">들키지 않게, 아무 이름이나 누르는 척해 주세요. (점수와는 상관없어요)</p>
        <div class="names">${q.options.map((o) => `<button class="choice name ${local.acted === o.id ? 'picked' : ''}" data-act="decoy" data-v="${o.id}">${esc(o.name)}</button>`).join('')}</div>
        ${local.acted ? '<p class="done-note">연기 완료 🎭 포커페이스 유지!</p>' : ''}</div>`;
    }
    return `<div class="vote">${qno('TMI')}<h1>이 답의 주인은? ${sec}</h1>${card}
      <div class="names">${q.options.map((o) => `<button class="choice name ${q.my === o.id ? 'picked' : ''}" data-act="vote" data-v="${o.id}" ${voted ? 'disabled' : ''}>${esc(o.name)}</button>`).join('')}</div>
      ${voted ? `<p class="done-note">선택 완료!</p>${tv}` : ''}</div>`;
  }
  // 두 개의 진실, 하나의 거짓말
  if (q.isAuthor) {
    return `<div class="vote">${qno('진실·거짓')}<h1>🎭 내 문장이에요!</h1>
      <p class="guide">다들 고민 중이에요. 표정 관리!</p>
      ${q.statements.map((s, i) => `<div class="choice lie static"><i>${i + 1}</i><span>${esc(s)}</span></div>`).join('')}${tv}</div>`;
  }
  return `<div class="vote">${qno('진실·거짓')}<h1><b>${esc(q.author)}</b>님의 거짓말은? ${sec}</h1>
    ${q.statements.map((s, i) => `<button class="choice lie ${q.my === i ? 'picked' : ''}" data-act="vote" data-v="${i}" ${voted ? 'disabled' : ''}><i>${i + 1}</i><span>${esc(s)}</span></button>`).join('')}
    ${voted ? `<p class="done-note">선택 완료!</p>${tv}` : ''}</div>`;
}

const gainBadge = (n) => (n ? `<div class="gain">+${n}점</div>` : '');

function viewReveal() {
  const q = S.q;
  if (S.stage === 'balance') {
    const tot = q.na + q.nb;
    const pctA = tot ? Math.round((q.na / tot) * 100) : 0;
    const pct = (k) => (tot ? (k === 'a' ? pctA : 100 - pctA) : 0);
    const row = (k, text) => `<div class="bar ${k} ${q.my === k ? 'mine' : ''}"><div class="bar-fill" style="width:${pct(k)}%"></div><span class="bar-text">${esc(text)}${q.my === k ? ' <em>나</em>' : ''}</span><b><small>${k === 'a' ? q.na : q.nb}표</small>${pct(k)}%</b></div>`;
    return `<div class="center">${qno('Q')}<h1>결과 공개!</h1>${row('a', q.a)}${row('b', q.b)}
      <p class="sub">${q.my ? '왜 골랐는지 얘기해 봐요 🗣️' : '이 질문은 고르기 전이었어요'}</p>${tv}</div>`;
  }
  if (S.stage === 'tmi') {
    const body = q.isAuthor
      ? `<div class="big-emoji">😎</div><h1>내 답이었어요!</h1><p class="sub">${q.nTotal}명 중 <b>${q.nCorrect}명</b>이 맞혔어요.</p>`
      : q.my === null
        ? `<div class="big-emoji">⏰</div><h1>시간 초과</h1><p class="sub">주인공은 <b>${esc(q.author)}</b>님!</p>`
        : q.correct
          ? `<div class="big-emoji">🎯</div><h1>정답!</h1><p class="sub">주인공은 <b>${esc(q.author)}</b>님!</p>${gainBadge(q.gained)}`
          : `<div class="big-emoji">🙈</div><h1>땡!</h1><p class="sub">주인공은 <b>${esc(q.author)}</b>님이었어요.</p>`;
    return `<div class="center">${qno('TMI')}${body}<div class="card tmi"><div class="card-label">Q. ${esc(q.question)}</div><div class="tmi-a">“${esc(q.answer)}”</div></div>${tv}</div>`;
  }
  if (S.stage === 'lie') {
    const lieText = `<div class="card"><div class="card-label">${esc(q.author)}님의 거짓말 · ${q.lieAt + 1}번</div><div class="tmi-a small">${esc(q.statements[q.lieAt])}</div></div>`;
    const body = q.isAuthor
      ? `<div class="big-emoji">${q.fooled ? '😏' : '😅'}</div><h1>${q.fooled ? `${q.fooled}명을 속였어요!` : '모두 눈치챘어요'}</h1>${gainBadge(q.gained)}`
      : q.my === null
        ? '<div class="big-emoji">⏰</div><h1>시간 초과</h1>'
        : q.correct
          ? `<div class="big-emoji">🎯</div><h1>정답!</h1>${gainBadge(q.gained)}`
          : '<div class="big-emoji">🙈</div><h1>속았다!</h1>';
    return `<div class="center">${qno('진실·거짓')}${body}${lieText}${tv}</div>`;
  }
  // 캐치마인드: 정답 공개(이때 처음으로 맞았는지 알려 준다)
  const body = q.isDrawer
    ? `<div class="big-emoji">🖌️</div><h1>${q.nTotal}명 중 ${q.nCorrect}명이 맞혔어요</h1>${gainBadge(q.gained)}`
    : q.guessed
      ? `<div class="big-emoji">🎉</div><h1>정답!</h1>${gainBadge(q.gained)}`
      : q.mine
        ? '<div class="big-emoji">😵</div><h1>아쉬워요!</h1>'
        : '<div class="big-emoji">⏰</div><h1>답을 내지 못했어요</h1>';
  return `<div class="center">${qno('그림')}${body}<div class="card"><div class="card-label">정답${q.topic ? ` · 주제 ${esc(q.topic)}` : ''}</div><div class="tmi-a">${esc(q.word)}</div></div>${answerList(q, true)}${tv}</div>`;
}

/** 모두가 적은 답. marks = 정답 공개 뒤(맞힌 사람 ✅ 표시) */
function answerList(q, marks) {
  const list = q.answers || [];
  if (!list.length) return '';
  return `<div class="ans-list">${list.map((a) => `<div class="ans-row ${a.me ? 'me' : ''} ${marks ? (a.ok ? 'ok' : 'no') : ''} ${a.text ? '' : 'empty'}">
    <span class="ans-name">${esc(a.name)}${a.me ? ' <em>나</em>' : ''}</span>
    <span class="ans-text">${a.text ? esc(a.text) : '답 없음'}</span>${marks && a.ok ? `<span class="ans-mark">✅ +${a.pts}</span>` : ''}</div>`).join('')}</div>`;
}

/** 그리기 끝: 답 공개를 기다린다(아직 아무 답도 보여 주지 않는다) */
function viewClosed() {
  const q = S.q;
  if (q.isDrawer) {
    return `<div class="center">${qno('그림')}<div class="big-emoji">🖌️</div><h1>그리기 끝!<br>수고했어요</h1>
      <p class="sub">답을 낸 사람 <b>${q.nSent}/${q.nGuessers}명</b></p>
      <div class="card"><div class="card-label">내가 그린 제시어 (아직 비밀!)</div><div class="tmi-a">${esc(q.word)}</div></div>${tv}</div>`;
  }
  return `<div class="center">${qno('그림')}<div class="big-emoji">⏰</div><h1>그리기 끝!</h1>
    <div class="card"><div class="card-label">내가 낸 답${q.topic ? ` · 주제 ${esc(q.topic)}` : ''}</div><div class="tmi-a ${q.mine ? '' : 'none'}">${q.mine ? esc(q.mine) : '답을 내지 못했어요'}</div></div>
    <p class="sub">곧 모두의 답을 공개해요. 맞았는지는 그다음에!</p>${tv}</div>`;
}

/** 답 공개: 모두가 적은 답을 본다. 맞았는지는 아직 모른다. */
function viewAnswers() {
  const q = S.q;
  return `<div class="center">${qno('그림')}<div class="big-emoji">🗣️</div><h1>모두의 답 공개!</h1>
    ${topicCard(q)}
    ${answerList(q, false) || '<p class="sub">답을 낸 사람이 없어요</p>'}
    <p class="sub">${q.isDrawer ? '정답은 아직 비밀! 🤫' : '정답은 곧 공개돼요 🥁'}</p>${tv}</div>`;
}

function viewPick() {
  const q = S.q;
  if (!q.isDrawer) {
    return `<div class="center">${qno('그림')}<div class="big-emoji">🤔</div><h1><b>${esc(q.drawer)}</b>님이<br>제시어를 고르는 중…</h1>${tv}</div>`;
  }
  return `<div class="vote">${qno('그림')}<h1>🖌️ 내가 그릴 차례! ${sec}</h1>
    <p class="guide">그릴 제시어를 하나 골라 주세요. 다른 사람에게 보여 주면 안 돼요!</p>
    ${(q.choices || []).map((w, i) => `<button class="choice word" data-act="pick" data-i="${i}"><b>${esc(w)}</b>${(q.topics || [])[i] ? `<small>주제 · ${esc(q.topics[i])}</small>` : ''}</button>`).join('')}</div>`;
}

/** 주제: 답을 적는 동안 계속 크게 보여 준다(정답은 숨긴 채로). */
const topicCard = (q) => (q.topic ? `<div class="topic"><span>주제</span><b>${esc(q.topic)}</b></div>` : '');

function hintBoxes(text) {
  return [...String(text || '')].map((ch) => (ch === ' ' ? '<i class="sp"></i>' : `<i>${esc(ch)}</i>`)).join('');
}

function viewDrawing() {
  const q = S.q;
  if (q.isDrawer) {
    return `<div class="pad-wrap">
      <div class="pad-head"><span class="pad-word">${esc(q.word)}${q.topic ? `<small>${esc(q.topic)}</small>` : ''}</span><span class="pad-meta"><span data-bind="nsent"></span>${sec}</span></div>
      <div class="pad-canvas"><canvas id="pad"></canvas></div>
      <div class="tools">
        <div class="tool-row colors">${COLORS.map((c, i) => `<button class="swatch" data-act="color" data-i="${i}" style="--c:${c}" aria-label="${COLOR_NAMES[i]}"></button>`).join('')}
          <button class="tool eraser" data-act="eraser" aria-label="지우개">🧽<small>지우개</small></button></div>
        <div class="tool-row">
          <button class="tool w" data-act="width" data-i="0" aria-label="가는 선"><span class="dot thin"></span><small>가늘게</small></button>
          <button class="tool w" data-act="width" data-i="1" aria-label="굵은 선"><span class="dot thick"></span><small>굵게</small></button>
          <button class="tool" data-act="undo">↩️<small>되돌리기</small></button>
          <button class="tool danger" data-act="clear">🗑️<small data-bind="clear">전체 지우기</small></button>
        </div>
      </div>
    </div>`;
  }
  // 맞히는 사람: 답을 내도 맞았는지는 알려 주지 않는다. 그리기가 끝나기 전까지 몇 번이든 바꿀 수 있다.
  return `<div class="vote guess">${qno('그림')}<h1><b>${esc(q.drawer)}</b>님의 그림은? ${sec}</h1>
    ${topicCard(q)}
    <div class="hint" data-bind="hint"></div>
    <form id="guessForm" class="guess-form">
      <input id="guessInput" class="text-input" maxlength="24" autocomplete="off" autocapitalize="off" autocorrect="off" enterkeyhint="send" placeholder="답을 입력하세요">
      <button class="btn btn-primary" data-bind="sendlabel">보내기</button>
    </form>
    <div class="mine" data-bind="mine"></div>
    <p class="guide">📺 그림은 TV에 나와요. 모두의 답과 정답은 그리기가 끝난 뒤에 공개돼요. 띄어쓰기는 틀려도 괜찮아요.</p></div>`;
}

/** 올해 있었던 일 · 적기: 칸 여러 개(관리자가 정한 개수까지). 하나 이상 적으면 보낼 수 있고, 보낸 뒤에도 고쳐서 다시 보낸다. */
function viewYearWrite() {
  const q = S.q;
  // 이 방에서 쓰던 글자가 없으면 방장이 알고 있는 내 목록으로 채운다(새로고침·다른 휴대폰으로 다시 들어온 경우).
  if (yearDraft.room !== room || !yearDraft.list.some((x) => cleanText(x, YEAR_MAX))) {
    yearDraft = { at: Date.now(), list: [...(q.mine || [])], room };
    saveYear();
  }
  return `<div class="profile year">
    <h1>올해 있었던 일 🗓️</h1>
    <p class="year-q">${esc(q.prompt)}</p>
    <form id="yearForm" class="stack">
      ${Array.from({ length: q.max }, (_, i) => `
      <div class="taste-field year-field"><i>${i + 1}</i>
        <textarea class="text-input" data-year="${i}" rows="2" maxlength="${YEAR_MAX}" enterkeyhint="${i < q.max - 1 ? 'next' : 'done'}" placeholder="${i === 0 ? '예) 처음으로 마라톤 완주' : '더 있으면 적어 주세요(선택)'}" aria-label="올해 있었던 일 ${i + 1}">${esc(yearDraft.list[i] || '')}</textarea>
      </div>`).join('')}
      <p class="guide">📺 <b>전체 공개</b> 때 이름을 가리고 TV에 나와요. 누가 적었는지 맞혀 볼 거예요! (${q.max}개까지 · 한 칸에 ${YEAR_MAX}자까지)</p>
      <div data-bind="yearSent"></div>
      <button id="yearGo" class="btn btn-primary btn-block">보내기</button>
    </form>
  </div>`;
}

/** 올해 있었던 일 · 전체 공개: TV를 보게 하고, 내가 적은 항목이 공개됐는지만 보여 준다. */
function viewYearBoard() {
  return `<div class="center">
    <div class="big-emoji">🗓️</div>
    <h1>누구의 한 해일까?</h1>
    <p class="sub">TV에 모두가 적은 일이 공개됐어요.<br>누가 적었는지 맞혀 보세요!</p>
    ${tv}
    <div class="year-mine" data-bind="yearMine"></div>
  </div>`;
}

/** 마무리: 순위·시상 없이 인사만 */
function viewEnd() {
  return `<div class="center end">
    <div class="big-emoji">${isXmas() ? '🎄' : '👋'}</div>
    <h1>즐거웠어요!</h1>
    <p class="sub">${isXmas() ? '메리 크리스마스 🎁<br>오늘 함께해 주셔서 고마워요.' : '오늘 함께해 주셔서 고마워요.<br>한켠에서 또 만나요 🤎'}</p>
  </div>`;
}

/** 2차 참여 투표: 방장이 TV에서 투표를 열어 둔 동안 뜬다. 고른 뒤에도 다시 고를 수 있다. */
function viewNext() {
  const my = S.next.my;
  const b = (k) => `<button class="next-choice ${k} ${my === k ? 'picked' : my ? 'dim' : ''}" data-act="next-vote" data-v="${k}">${esc(NEXT_INFO[k])}${my === k ? '<em>내가 고른 답</em>' : ''}</button>`;
  return `<div class="center next2">
    <div class="big-emoji">🍻</div>
    <h1>${esc(NEXT_INFO.ask)}</h1>
    <p class="sub">${esc(NEXT_INFO.sub)}<br><b class="next-short">💬 ${esc(NEXT_INFO.short)}</b></p>
    <ul class="next-info">${NEXT_INFO.items.map(([k, v]) => `<li><b>${esc(k)}</b>${esc(v)}</li>`).join('')}</ul>
    ${b('yes')}${b('no')}
    <p class="guide">${my ? `<b>“${esc(NEXT_INFO[my])}”</b>로 골랐어요. 마음이 바뀌면 다른 쪽을 눌러 주세요.` : '둘 중 하나를 눌러 주세요. 고른 뒤에도 바꿀 수 있어요.'}</p>
  </div>`;
}

// ───────────────────────── 화면 고르기·그리기 ─────────────────────────
function currentView() {
  if (stopped) return ['stopped', viewStopped];
  if (mode === 'form') return [['form', joinErr, room, resetNote].join(':'), viewForm];
  if (!S) return ['connecting:' + hostMissing, viewConnecting];
  // 2차 참여 투표가 열려 있으면 어느 단계에 있든 그 화면을 먼저 보여 준다(마감하면 원래 화면으로 돌아온다).
  if (S.next) return ['next:' + (S.next.my || ''), viewNext];
  // 입장(순서 고정): 취향 3개를 적고 → 밸런스 질문을 전부 고르고 → (전체 모드는) 소개를 쓴다
  if (!S.you.tastes || (tasteEditing && S.phase === 'lobby')) return ['tastes:' + !!S.you.tastes, viewTastes];
  if (S.bal && (S.you.balLeft > 0 || balFirstOpen() >= 0)) {
    const i = balIdx === null ? balFirstOpen() : balIdx;
    const cur = balList()[i];
    return [['bal', i, cur ? balKey(cur) : '', S.phase === 'lobby'].join(':'), viewBal];
  }
  if (balEditing && S.bal && S.phase === 'lobby') return ['baledit', viewBalEdit];
  if (S.mode === 'full' && (!S.you.profile || editing)) return ['profile:' + S.you.profile, viewProfile];
  const q = S.q || {};
  switch (S.phase) {
    case 'lobby': return ['lobby:' + S.mode, viewLobby];
    case 'menu': return ['menu', viewMenu];
    case 'tastes': return ['tastesShow', viewTastesShow];
    case 'intro': return ['intro:' + S.stage + q.no, viewIntro];
    case 'resume': return ['resume', viewResume];
    case 'show': return [['show', q.n, q.my].join(':'), viewShow];
    case 'vote': return [['vote', S.stage, q.n, q.my, q.isAuthor, local.acted].join(':'), viewVote];
    case 'reveal': return [['reveal', S.stage, q.n].join(':'), viewReveal];
    case 'pick': return [['pick', q.n, q.isDrawer].join(':'), viewPick];
    case 'drawing': return [['drawing', q.n, q.isDrawer].join(':'), viewDrawing];
    case 'closed': return [['closed', q.n, q.isDrawer].join(':'), viewClosed];
    case 'answers': return [['answers', q.n].join(':'), viewAnswers];
    case 'end': return ['end', viewEnd];
    case 'write': return [['write', q.no, q.max].join(':'), viewYearWrite];
    case 'board': return ['board:' + q.no, viewYearBoard];
    default: return ['resume', viewResume];
  }
}

function render() {
  document.body.classList.toggle('xmas', isXmas());
  const title = isXmas() ? '메리 크리스마스' : '한켠 TMI 게임쇼';
  if (document.title !== title) {
    document.title = title;
    const tc = $('meta[name="theme-color"]');
    if (tc) tc.content = isXmas() ? '#1f4d3a' : '#584536';
  }
  const [key, build] = currentView();
  if (key !== viewKey) {
    // 화면 종류가 바뀔 때만 통째로 새로 그린다(입력 중인 글자나 그림이 지워지지 않게).
    if (unmount) { unmount(); unmount = null; }
    viewKey = key;
    document.body.dataset.view = key.split(':')[0]; // 화면 종류(꾸밈을 화면별로 켜고 끄는 데 쓴다)
    app.innerHTML = build();
    app.scrollTop = 0;
    window.scrollTo(0, 0);
    document.body.classList.toggle('drawing-mode', key.startsWith('drawing:') && !!(S && S.q && S.q.isDrawer));
    if ($('#pad')) mountPad();
    const auto = [$('#nameInput'), $('#roomInput')].find((el) => el && !el.value);
    if (auto) auto.focus();
  }
  update();
  renderNet();
}

/** 화면을 새로 만들지 않고 바뀐 숫자·글자만 고친다. */
function update() {
  const top = $('#top');
  top.hidden = !S || mode !== 'live' || !!stopped;
  if (S) {
    $('#topName').textContent = S.you.name;
    $('#topScore').textContent = S.scored ? `${S.you.score}점` : `방 ${S.code}`;
  }
  if (!S) return;
  const q = S.q || {};
  const set = (name, fn) => { const el = $(`[data-bind="${name}"]`, app); if (el) fn(el); };
  set('tcards', (el) => { const html = tasteCards(q.cards); if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; } });
  set('players', (el) => { el.innerHTML = S.players.map((p) => `<span class="chip ${p.done ? 'on' : ''} ${p.on ? '' : 'dim'}">${esc(p.name)}${p.done ? ' ✓' : ' ✍️'}</span>`).join(''); });
  set('hint', (el) => { el.innerHTML = hintBoxes(q.hint) + (q.hintOn ? '<small>초성 힌트!</small>' : q.noHint ? '<small class="off">초성 힌트 없는 문제예요</small>' : ''); });
  set('yearSent', (el) => {
    const n = (q.mine || []).length;
    const html = n
      ? `<div class="sent-card"><span class="sent-tag">✅ ${n}개 보냈어요 <small>(고쳐서 다시 보낼 수 있어요)</small></span></div>`
      : '<p class="sent-none">아직 보내지 않았어요</p>';
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
    const go = $('#yearGo');
    if (go && !go.dataset.busy) go.textContent = n ? '고쳐서 다시 보내기' : '보내기';
  });
  set('yearMine', (el) => {
    const list = q.mine || [];
    const html = list.length
      ? `<div class="card"><div class="card-label">내가 적은 일 · TV 이름 공개 ${list.filter((x) => x.shown).length}/${list.length}</div>
        <ul class="year-list">${list.map((x) => `<li class="${x.shown ? 'open' : ''}"><span>${esc(x.text)}</span><em>${x.shown ? '🎉 공개됐어요' : '🤫 아직 비밀'}</em></li>`).join('')}</ul></div>`
      : '<p class="sub">이번에는 적은 일이 없어요.</p>';
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  });
  set('nsent', (el) => { el.textContent = q.nGuessers ? `✏️ 제출 ${q.nSent}/${q.nGuessers}명 ` : ''; });
  set('sendlabel', (el) => { el.textContent = q.mine ? '바꾸기' : '보내기'; });
  set('mine', (el) => {
    const html = q.mine
      ? `<div class="sent-card"><span class="sent-tag">✅ 제출 완료 <small>(바꿀 수 있어요)</small></span><b>${esc(q.mine)}</b></div>`
      : '<p class="sent-none">아직 답을 내지 않았어요</p>';
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  });
  updateTimer();
}

function updateTimer() {
  const bar = $('#tbar i');
  if (!S || deadlineAt === null || !totalMs) {
    bar.style.width = '0%';
    $$('[data-bind="sec"]', app).forEach((el) => { el.textContent = ''; });
    return;
  }
  const rem = Math.max(0, deadlineAt - performance.now());
  bar.style.width = `${(rem / totalMs) * 100}%`;
  const s = Math.ceil(rem / 1000);
  $$('[data-bind="sec"]', app).forEach((el) => { el.textContent = `${s}초`; el.classList.toggle('hurry', s <= 5); });
}
setInterval(updateTimer, 200);

// ───────────────────────── 그림판(그리는 사람) ─────────────────────────
function mountPad() {
  const canvas = $('#pad');
  const board = new Board(canvas);
  pad = { board, color: 0, width: 0, eraser: false, sid: Math.floor(Math.random() * 1e6), cur: null, buf: [], pointer: null, last: [0, 0] };
  if (pendingStrokes) { board.load(pendingStrokes); pendingStrokes = null; }
  const clamp = (v) => Math.min(SIZE, Math.max(0, Math.round(v)));
  const pos = (e) => {
    const r = canvas.getBoundingClientRect();
    return [clamp(((e.clientX - r.left) / r.width) * SIZE), clamp(((e.clientY - r.top) / r.height) * SIZE)];
  };
  const flush = () => {
    if (!pad || !pad.cur || !pad.buf.length) return;
    send({ t: 'st', id: pad.cur.id, c: pad.cur.c, w: pad.cur.w, p: pad.buf });
    pad.buf = [];
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (pad.pointer !== null) return; // 두 번째 손가락은 무시
    e.preventDefault();
    pad.pointer = e.pointerId;
    try { canvas.setPointerCapture(e.pointerId); } catch { /* 무시 */ }
    pad.cur = { id: ++pad.sid, c: pad.eraser ? ERASER : pad.color, w: pad.width };
    const [x, y] = pos(e);
    board.add(pad.cur.id, pad.cur.c, pad.cur.w, [x, y]);
    pad.buf.push(x, y);
    pad.last = [x, y];
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pad.pointer || !pad.cur) return;
    e.preventDefault();
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    const pts = [];
    for (const ev of evs.length ? evs : [e]) {
      const [x, y] = pos(ev);
      if (Math.abs(x - pad.last[0]) + Math.abs(y - pad.last[1]) < 4) continue;
      pts.push(x, y);
      pad.last = [x, y];
    }
    if (pts.length) {
      board.add(pad.cur.id, pad.cur.c, pad.cur.w, pts);
      pad.buf.push(...pts);
    }
  });
  const up = (e) => {
    if (e.pointerId !== pad.pointer) return;
    flush();
    pad.pointer = null;
    pad.cur = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  // 그리는 동안 화면이 스크롤·확대되지 않게 기본 동작을 막는다.
  const block = (e) => e.preventDefault();
  canvas.addEventListener('touchstart', block, { passive: false });
  canvas.addEventListener('touchmove', block, { passive: false });
  document.addEventListener('gesturestart', block);
  const timer = setInterval(flush, 45);
  syncTools();
  unmount = () => {
    clearInterval(timer);
    document.removeEventListener('gesturestart', block);
    pad = null;
  };
}

function syncTools() {
  if (!pad) return;
  $$('[data-act="color"]', app).forEach((b) => b.classList.toggle('on', !pad.eraser && Number(b.dataset.i) === pad.color));
  $$('[data-act="width"]', app).forEach((b) => b.classList.toggle('on', Number(b.dataset.i) === pad.width));
  const er = $('[data-act="eraser"]', app);
  if (er) er.classList.toggle('on', pad.eraser);
}

// ───────────────────────── 누르기·입력 ─────────────────────────
function validateDraft() {
  if (draft.a.some((x) => !cleanText(x, 30))) return 'TMI 질문 5개에 모두 답해 주세요. 어려운 질문은 🔄로 바꿀 수 있어요.';
  if (draft.s.some((x) => !cleanText(x, 40))) return '나에 대한 문장 3개를 모두 적어 주세요.';
  if (![0, 1, 2].includes(draft.lie)) return '어느 문장이 거짓말인지 표시해 주세요.';
  return '';
}

app.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  keepAwake();
  if (act === 'vote') {
    if (send({ t: 'vote', v: Number(b.dataset.v) })) {
      $$('[data-act="vote"]', app).forEach((x) => { x.disabled = true; });
      b.classList.add('picked');
    } else toast('연결을 확인하는 중이에요. 잠시 뒤 다시 눌러 주세요.');
  } else if (act === 'next-vote') {
    if (!send({ t: 'next', v: b.dataset.v })) toast('연결을 확인하는 중이에요. 잠시 뒤 다시 눌러 주세요.');
  } else if (act === 'bal') {
    // 입장 질문: 고르면 잠깐 표시한 뒤 다음(아직 안 고른) 질문으로 넘어간다.
    const i = Number(b.dataset.i);
    pickBal(i, b.dataset.v);
    $$('[data-act="bal"]', app).forEach((x) => { x.classList.toggle('picked', x === b); x.disabled = true; });
    setTimeout(() => {
      const next = balFirstOpen(i + 1);
      balIdx = next < 0 ? null : next;
      render();
    }, 230);
  } else if (act === 'taste-edit') {
    // 방장이 알고 있는 내 취향으로 칸을 채워서 고친다
    if (S.you.tastes) { tasteDraft.list = [...S.you.tastes, '', '', ''].slice(0, 3); saveTastes(); }
    tasteEditing = true;
    render();
  } else if (act === 'taste-cancel') {
    tasteEditing = false;
    render();
  } else if (act === 'bal-go') {
    balIdx = Number(b.dataset.i);
    render();
  } else if (act === 'bal-edit') {
    balEditing = true;
    render();
  } else if (act === 'bal-set') {
    pickBal(Number(b.dataset.i), b.dataset.v);
    $$('button', b.closest('.bal-row')).forEach((x) => x.classList.toggle('on', x === b));
  } else if (act === 'bal-done') {
    balEditing = false;
    render();
  } else if (act === 'decoy') {
    local.acted = Number(b.dataset.v);
    render();
  } else if (act === 'pick') {
    if (send({ t: 'pick', i: Number(b.dataset.i) })) $$('[data-act="pick"]', app).forEach((x) => { x.disabled = true; });
  } else if (act === 'edit') {
    editing = true;
    render();
  } else if (act === 'cancel-edit') {
    editing = false;
    render();
  } else if (act === 'swap') {
    const i = Number(b.dataset.i);
    const pool = TMI_POOL.filter((q) => !draft.qs.includes(q));
    if (!pool.length) return toast('바꿀 질문이 더 없어요.');
    draft.qs[i] = pool[Math.floor(Math.random() * pool.length)];
    draft.a[i] = '';
    saveDraft();
    const field = b.closest('.field');
    $('.field-q span', field).textContent = 'Q. ' + draft.qs[i];
    const input = $('input', field);
    input.value = '';
    input.focus();
  } else if (act === 'submit-profile') {
    const err = validateDraft();
    const errEl = $('#profileErr');
    errEl.hidden = !err;
    errEl.textContent = err;
    if (err) return errEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
    draft.sentRoom = room;
    saveDraft();
    editing = false;
    if (!send(profilePayload())) toast('연결되면 자동으로 보낼게요.');
    b.disabled = true;
    b.textContent = '보내는 중…';
    if (S.you.profile) render();
  } else if (act === 'color') {
    pad.color = Number(b.dataset.i);
    pad.eraser = false;
    syncTools();
  } else if (act === 'width') {
    pad.width = Number(b.dataset.i);
    syncTools();
  } else if (act === 'eraser') {
    pad.eraser = !pad.eraser;
    syncTools();
  } else if (act === 'undo') {
    pad.board.undo();
    send({ t: 'undo' });
  } else if (act === 'clear') {
    // 실수로 누르지 않게 두 번 눌러야 지워진다.
    const label = $('[data-bind="clear"]', app);
    if (Date.now() - local.clearArmed < 2500) {
      local.clearArmed = 0;
      pad.board.clear();
      send({ t: 'clear' });
      label.textContent = '전체 지우기';
    } else {
      local.clearArmed = Date.now();
      label.textContent = '한 번 더 누르기';
      setTimeout(() => { if (label.isConnected) label.textContent = '전체 지우기'; }, 2500);
    }
  } else if (act === 'reload') {
    location.reload();
  }
});

app.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.taste !== undefined) {
    tasteDraft.list[Number(t.dataset.taste)] = t.value;
    tasteDraft.at = Date.now();
    saveTastes();
    const go = $('#tasteGo');
    const n = tasteCount();
    go.disabled = n < 3;
    go.textContent = tasteLabel(n, !!(S && S.you.tastes));
    return;
  }
  if (t.dataset.year !== undefined) {
    yearDraft.list[Number(t.dataset.year)] = t.value.replace(/\n/g, ' ');
    yearDraft.at = Date.now();
    yearDraft.room = room;
    saveYear();
    return;
  }
  if (t.dataset.tmi !== undefined) draft.a[Number(t.dataset.tmi)] = t.value;
  else if (t.dataset.lie !== undefined) draft.s[Number(t.dataset.lie)] = t.value;
  else return;
  draft.at = Date.now();
  saveDraft();
});

// 취향 칸에서 엔터(다음)를 누르면 다음 칸으로 넘어간다.
app.addEventListener('keydown', (e) => {
  // 올해 있었던 일: 칸 안에서 엔터는 줄바꿈 대신 다음 칸(마지막 칸이면 보내기)
  const y = e.target.dataset && e.target.dataset.year;
  if (e.key === 'Enter' && y !== undefined && !e.isComposing) {
    e.preventDefault();
    const nextEl = $(`[data-year="${Number(y) + 1}"]`);
    if (nextEl) nextEl.focus();
    else $('#yearForm').requestSubmit();
    return;
  }
  const i = e.target.dataset && e.target.dataset.taste;
  if (e.key !== 'Enter' || i === undefined || e.isComposing) return;
  const nextEl = $(`[data-taste="${Number(i) + 1}"]`);
  if (nextEl) { e.preventDefault(); nextEl.focus(); }
});

app.addEventListener('change', (e) => {
  const t = e.target;
  if (t.name !== 'lie') return;
  draft.lie = Number(t.value);
  saveDraft();
  $$('.lie-field', app).forEach((f, i) => f.classList.toggle('is-lie', i === draft.lie));
});

app.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = e.target.id;
  if (id === 'nameForm') {
    const name = cleanText($('#nameInput').value, 8);
    if (!name) { $('#nameInput').focus(); return toast('이름을 입력해 주세요.'); }
    me.name = name;
    saveMe();
    if (!room) {
      // 주소에 방 코드가 없으면 여기서 받은 코드를 주소에 넣는다(새로고침해도 같은 방으로).
      const code = $('#roomInput').value.replace(/\D/g, '');
      if (code.length !== 4) { $('#roomInput').focus(); return toast('방 코드는 숫자 4자리예요.'); }
      room = code;
      try { history.replaceState(null, '', 'play.html?room=' + code + (urlXmas ? '' : '&t=f')); } catch { /* 주소를 못 바꿔도 진행 */ }
    }
    joinErr = '';
    mode = 'live';
    keepAwake();
    render();
    connect();
  } else if (id === 'tasteForm') {
    // 3칸을 모두 채워야 넘어간다. 빈 칸이 있으면 그 칸으로 보낸다.
    const list = tasteList();
    const empty = list.findIndex((x) => !x);
    if (empty >= 0) {
      $(`[data-taste="${empty}"]`).focus();
      return toast('취향 3개를 모두 적어 주세요.');
    }
    tasteDraft.list = list;
    tasteDraft.sentRoom = room;
    saveTastes();
    if (!send({ t: 'tastes', list })) toast('연결되면 자동으로 보낼게요.');
    const go = $('#tasteGo');
    go.disabled = true;
    go.textContent = '보내는 중…';
    if (tasteEditing) { tasteEditing = false; render(); }
  } else if (id === 'yearForm') {
    const list = yearList(S.q.max);
    if (!list.length) {
      $('[data-year="0"]').focus();
      return toast('하나 이상 적어 주세요.');
    }
    if (!send({ t: 'year', list })) return toast('연결을 확인하는 중이에요. 잠시 뒤 다시 눌러 주세요.');
    const go = $('#yearGo');
    go.dataset.busy = '1';
    go.textContent = '보내는 중…';
    setTimeout(() => { delete go.dataset.busy; update(); }, 600);
    if (navigator.vibrate) navigator.vibrate(40);
  } else if (id === 'guessForm') {
    const input = $('#guessInput');
    const text = cleanText(input.value, 24);
    if (!text) return;
    if (send({ t: 'guess', text })) {
      input.value = '';
      if (navigator.vibrate) navigator.vibrate(40);
    } else toast('연결을 확인하는 중이에요.');
    input.focus();
  }
});

// ───────────────────────── 시작 ─────────────────────────
if (resuming) {
  // 같은 방에 들어온 적이 있으면(새로고침·재접속) 이름을 다시 묻지 않는다.
  mode = 'live';
  connect();
}
letItSnow(14);
flySanta(document.body);
render();
window.__play = { get S() { return S; }, get online() { return online; } };

// 한켠 TMI 게임쇼 · 참가자(휴대폰) 화면
// 방장(TV)이 보내 주는 상태(state)에 맞춰 화면을 그리고, 누른 것을 방장에게 보낸다.
import { $, $$, esc, parseLines, cleanText, shuffle, peerId, newPeer, keepAwake } from './common.js';
import { Board, COLORS, COLOR_NAMES, ERASER, SIZE } from './board.js';

const TMI_POOL = parseLines(window.HANKYEON_TMI);
const ME_KEY = 'hankyeon-me-v1';
const DRAFT_KEY = 'hankyeon-draft-v1';
const TMI_COUNT = 5;
const room = (new URLSearchParams(location.search).get('room') || '').replace(/\D/g, '').slice(0, 4);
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

const me = Object.assign({ room: '', name: '', key: '' }, readJson(ME_KEY) || {});
if (!me.key) me.key = randomKey();
const saveMe = () => writeJson(ME_KEY, me);

function newDraft() {
  return { at: Date.now(), qs: shuffle(TMI_POOL).slice(0, TMI_COUNT), a: Array(TMI_COUNT).fill(''), s: ['', '', ''], lie: null, sentRoom: null };
}
let draft = readJson(DRAFT_KEY);
if (!draft || !Array.isArray(draft.qs) || draft.qs.length !== TMI_COUNT || Date.now() - draft.at > 24 * 3600e3) draft = newDraft();
const saveDraft = () => writeJson(DRAFT_KEY, draft);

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
let online = false;
let lastPing = 0;
let deadlineAt = null;
let totalMs = 0;
let viewKey = null;
let unmount = null;
let editing = false;
let pad = null;
let pendingStrokes = null;
const local = { item: '', acted: false, log: [], clearArmed: 0 };

// ───────────────────────── 통신 ─────────────────────────
function send(msg) {
  if (conn && conn.open) {
    try { conn.send(msg); return true; } catch { /* 아래에서 false */ }
  }
  return false;
}

function teardown() {
  try { if (conn) conn.close(); } catch { /* 무시 */ }
  try { if (peer) peer.destroy(); } catch { /* 무시 */ }
  conn = null;
  peer = null;
}

function connect() {
  const my = ++gen;
  clearTimeout(retryT);
  retryT = null;
  clearTimeout(openT);
  teardown();
  online = false;
  renderNet();
  let p;
  try { p = newPeer(); } catch { return lost(my); }
  peer = p;
  openT = setTimeout(() => { if (my === gen && !online) lost(my); }, 12000);
  p.on('open', () => {
    if (my !== gen) return;
    const c = p.connect(peerId(room), { reliable: true, serialization: 'json' });
    conn = c;
    c.on('open', () => { if (my === gen) c.send({ t: 'join', name: me.name, key: me.key }); });
    c.on('data', (m) => { if (my === gen) onData(m); });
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
  teardown();
  render();
}

function onData(m) {
  if (!m || typeof m !== 'object') return;
  switch (m.t) {
    case 'joined':
      online = true;
      hostMissing = false;
      lastPing = Date.now();
      me.name = m.name;
      me.room = room;
      saveMe();
      joinErr = '';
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
    case 'result':
      if (m.ok) {
        if (navigator.vibrate) navigator.vibrate([60, 40, 120]);
      } else {
        local.log.unshift({ text: m.text, close: !!m.close });
        local.log = local.log.slice(0, 6);
        if (navigator.vibrate) navigator.vibrate(40);
        update();
      }
      break;
    case 'strokes':
      if (pad) pad.board.load(m.list);
      else pendingStrokes = m.list;
      break;
    case 'profileErr':
      draft.sentRoom = null;
      saveDraft();
      editing = true;
      toast('답이 제대로 전달되지 않았어요. 다시 확인해 주세요.');
      render();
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
  if (!S.you.done && draft.sentRoom === room && !editing) send(profilePayload());
  const turnKey = [S.stage, S.q && S.q.n].join(':');
  if (local.item !== turnKey) {
    local.item = turnKey;
    local.acted = false;
    local.log = [];
  }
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

const hero = (inner) => `<div class="hero"><div class="logo"><span>한켠</span> TMI 게임쇼</div>${inner}</div>`;
const tv = '<p class="tv-hint">📺 TV 화면을 봐 주세요</p>';

function viewRoom() {
  return hero(`
    <p class="sub">TV에 보이는 <b>방 코드 4자리</b>를 입력해 주세요</p>
    <form id="roomForm" class="stack">
      <input id="roomInput" class="code-input" inputmode="numeric" pattern="[0-9]*" maxlength="4" placeholder="0000" autocomplete="off">
      <button class="btn btn-primary btn-block">들어가기</button>
    </form>`);
}

function viewForm() {
  return hero(`
    <p class="sub">방 코드 <b>${esc(room)}</b></p>
    <form id="nameForm" class="stack">
      <label for="nameInput">오늘 불릴 이름 <small>(8자까지)</small></label>
      <input id="nameInput" class="text-input" maxlength="8" autocomplete="off" autocapitalize="off" enterkeyhint="go" placeholder="예) 가정동 불주먹" value="${esc(me.name)}">
      ${joinErr ? `<p class="err">${esc(joinErr)}</p>` : ''}
      <button class="btn btn-primary btn-block">입장하기</button>
    </form>
    <p class="fine">중간에 끊겨도 같은 이름으로 다시 들어오면 점수가 이어져요.</p>`);
}

function viewConnecting() {
  return hero(`
    <div class="spinner"></div>
    <p class="sub">${hostMissing ? `방 <b>${esc(room)}</b>을 찾는 중이에요…<br>TV에 보이는 방 코드가 맞는지 확인해 주세요.` : '방에 들어가는 중…'}</p>
    ${hostMissing ? '<a class="btn btn-ghost btn-block" href="play.html">방 코드 다시 입력</a>' : ''}`);
}

function viewStopped() {
  return hero(`<p class="sub">${esc(stopped)}</p><button class="btn btn-primary btn-block" data-act="reload">다시 들어가기</button>`);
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
    <button class="btn btn-primary btn-block" data-act="submit-profile">${S.you.done ? '고친 답 보내기' : '다 썼어요!'}</button>
    ${S.you.done ? '<button class="btn btn-ghost btn-block" data-act="cancel-edit">고치지 않고 돌아가기</button>' : ''}
  </div>`;
}

function viewLobby() {
  return `<div class="center">
    <div class="big-emoji">✅</div>
    <h1>준비 완료!</h1>
    ${tv}
    <div class="card"><div class="card-label">지금 모인 사람</div><div class="chips" data-bind="players"></div></div>
    <button class="btn btn-ghost btn-block" data-act="edit">내 답 고치기</button>
  </div>`;
}

function viewIntro() {
  const q = S.q;
  return `<div class="center">
    <div class="stage-no">STAGE ${q.no}</div>
    <div class="big-emoji">${q.emoji}</div>
    <h1>${esc(q.title)}</h1>
    <ul class="rules">${(q.desc || []).map((d) => `<li>${esc(d)}</li>`).join('')}</ul>
    ${tv}
  </div>`;
}

function viewResume() {
  return `<div class="center"><div class="big-emoji">🔌</div><h1>잠시만요!</h1><p class="sub">방장이 게임을 다시 이어가는 중이에요.</p>${tv}</div>`;
}

const qno = (label) => `<div class="qno">${label} ${S.q.n}/${S.q.total}</div>`;
const sec = '<span class="sec" data-bind="sec"></span>';

function viewVote() {
  const q = S.q;
  const voted = q.my !== null && q.my !== undefined;
  if (S.stage === 'balance') {
    const b = (k, text) => `<button class="choice bal ${k} ${q.my === k ? 'picked' : ''}" data-act="vote" data-v="${k}" ${voted ? 'disabled' : ''}><i>${k.toUpperCase()}</i><span>${esc(text)}</span></button>`;
    return `<div class="vote">${qno('Q')}<h1>둘 중 하나만 고른다면? ${sec}</h1>
      ${b('a', q.a)}<div class="vs-mini">VS</div>${b('b', q.b)}
      ${voted ? `<p class="done-note">선택 완료!</p>${tv}` : ''}</div>`;
  }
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
    const row = (k, text) => `<div class="bar ${k} ${q.my === k ? 'mine' : ''}"><div class="bar-fill" style="width:${pct(k)}%"></div><span class="bar-text">${esc(text)}${q.my === k ? ' <em>나</em>' : ''}</span><b>${pct(k)}%</b></div>`;
    return `<div class="center">${qno('Q')}<h1>결과 공개!</h1>${row('a', q.a)}${row('b', q.b)}
      <p class="sub">${q.my ? '왜 골랐는지 얘기해 봐요 🗣️' : '이번엔 고르지 못했어요'}</p>${tv}</div>`;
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
  // 캐치마인드
  const body = q.isDrawer
    ? `<div class="big-emoji">🖌️</div><h1>${q.nTotal}명 중 ${q.nCorrect}명이 맞혔어요</h1>${gainBadge(q.gained)}`
    : q.guessed
      ? `<div class="big-emoji">🎉</div><h1>정답!</h1>${gainBadge(q.gained)}`
      : '<div class="big-emoji">😵</div><h1>아쉬워요!</h1>';
  return `<div class="center">${qno('그림')}${body}<div class="card"><div class="card-label">정답</div><div class="tmi-a">${esc(q.word)}</div></div>${tv}</div>`;
}

function viewPick() {
  const q = S.q;
  if (!q.isDrawer) {
    return `<div class="center">${qno('그림')}<div class="big-emoji">🤔</div><h1><b>${esc(q.drawer)}</b>님이<br>제시어를 고르는 중…</h1>${tv}</div>`;
  }
  return `<div class="vote">${qno('그림')}<h1>🖌️ 내가 그릴 차례! ${sec}</h1>
    <p class="guide">그릴 제시어를 하나 골라 주세요. 다른 사람에게 보여 주면 안 돼요!</p>
    ${(q.choices || []).map((w, i) => `<button class="choice word" data-act="pick" data-i="${i}">${esc(w)}</button>`).join('')}</div>`;
}

function hintBoxes(text) {
  return [...String(text || '')].map((ch) => (ch === ' ' ? '<i class="sp"></i>' : `<i>${esc(ch)}</i>`)).join('');
}

function viewDrawing() {
  const q = S.q;
  if (q.isDrawer) {
    return `<div class="pad-wrap">
      <div class="pad-head"><span class="pad-word">${esc(q.word)}</span><span class="pad-meta"><span data-bind="ncorrect"></span>${sec}</span></div>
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
  if (q.guessed) {
    return `<div class="center">${qno('그림')}<div class="big-emoji">🎉</div><h1>정답!</h1>${gainBadge(q.gained)}
      <p class="sub">다른 사람이 맞힐 때까지 쉿 🤫</p>${tv}</div>`;
  }
  return `<div class="vote guess">${qno('그림')}<h1><b>${esc(q.drawer)}</b>님의 그림은? ${sec}</h1>
    <div class="hint" data-bind="hint"></div>
    <form id="guessForm" class="guess-form">
      <input id="guessInput" class="text-input" maxlength="24" autocomplete="off" autocapitalize="off" autocorrect="off" enterkeyhint="send" placeholder="정답을 입력하세요">
      <button class="btn btn-primary">보내기</button>
    </form>
    <div class="log" data-bind="log"></div>
    <p class="guide">📺 그림은 TV에 나와요. 띄어쓰기는 틀려도 괜찮아요.</p></div>`;
}

function viewEnd() {
  const q = S.q;
  const medal = ['🥇', '🥈', '🥉'];
  return `<div class="center end">
    <div class="big-emoji">${medal[S.you.rank - 1] || '👏'}</div>
    <h1>${S.you.rank}위 · ${S.you.score}점</h1>
    <ol class="rank">${(q.ranking || []).map((r) => `<li class="${r.name === S.you.name ? 'me' : ''}"><span>${medal[r.rank - 1] || r.rank}</span><b>${esc(r.name)}</b><em>${r.score}점</em></li>`).join('')}</ol>
    ${(q.awards || []).map((a) => `<div class="card award"><div class="card-label">${a.emoji} ${esc(a.title)}</div><div class="award-name">${esc(a.name)}</div><div class="award-desc">${esc(a.desc)}</div></div>`).join('')}
    <p class="sub">오늘 즐거웠어요! 한켠에서 또 만나요 🤎</p>
  </div>`;
}

// ───────────────────────── 화면 고르기·그리기 ─────────────────────────
function currentView() {
  if (!room) return ['room', viewRoom];
  if (stopped) return ['stopped', viewStopped];
  if (mode === 'form') return ['form:' + joinErr, viewForm];
  if (!S) return ['connecting:' + hostMissing, viewConnecting];
  if (!S.you.done || editing) return ['profile:' + S.you.done, viewProfile];
  const q = S.q || {};
  switch (S.phase) {
    case 'lobby': return ['lobby', viewLobby];
    case 'intro': return ['intro:' + S.stage, viewIntro];
    case 'resume': return ['resume', viewResume];
    case 'vote': return [['vote', S.stage, q.n, q.my, q.isAuthor, local.acted].join(':'), viewVote];
    case 'reveal': return [['reveal', S.stage, q.n].join(':'), viewReveal];
    case 'pick': return [['pick', q.n, q.isDrawer].join(':'), viewPick];
    case 'drawing': return [['drawing', q.n, q.isDrawer, q.guessed].join(':'), viewDrawing];
    case 'end': return ['end', viewEnd];
    default: return ['resume', viewResume];
  }
}

function render() {
  const [key, build] = currentView();
  if (key !== viewKey) {
    // 화면 종류가 바뀔 때만 통째로 새로 그린다(입력 중인 글자나 그림이 지워지지 않게).
    if (unmount) { unmount(); unmount = null; }
    viewKey = key;
    app.innerHTML = build();
    app.scrollTop = 0;
    window.scrollTo(0, 0);
    document.body.classList.toggle('drawing-mode', key.startsWith('drawing:') && !!(S && S.q && S.q.isDrawer));
    if ($('#pad')) mountPad();
    const auto = $('#nameInput') || $('#roomInput');
    if (auto && !auto.value) auto.focus();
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
    $('#topScore').textContent = S.scored ? `${S.you.score}점 · ${S.you.rank}위` : `방 ${S.code}`;
  }
  if (!S) return;
  const q = S.q || {};
  const set = (name, fn) => { const el = $(`[data-bind="${name}"]`, app); if (el) fn(el); };
  set('players', (el) => { el.innerHTML = S.players.map((p) => `<span class="chip ${p.done ? 'on' : ''} ${p.on ? '' : 'dim'}">${esc(p.name)}${p.done ? ' ✓' : ' ✍️'}</span>`).join(''); });
  set('hint', (el) => { el.innerHTML = hintBoxes(q.hint) + (q.hintOn ? '<small>초성 힌트!</small>' : ''); });
  set('ncorrect', (el) => { el.textContent = q.nCorrect ? `✅ ${q.nCorrect}명 정답 ` : ''; });
  set('log', (el) => { el.innerHTML = local.log.map((g) => `<div class="log-item ${g.close ? 'close' : ''}">${esc(g.text)} <em>${g.close ? '아까워요! 🤏' : '땡'}</em></div>`).join(''); });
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
    const raw = b.dataset.v;
    const v = S.stage === 'balance' ? raw : Number(raw);
    if (send({ t: 'vote', v })) {
      $$('[data-act="vote"]', app).forEach((x) => { x.disabled = true; });
      b.classList.add('picked');
    } else toast('연결을 확인하는 중이에요. 잠시 뒤 다시 눌러 주세요.');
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
    if (S.you.done) render();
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
  if (t.dataset.tmi !== undefined) draft.a[Number(t.dataset.tmi)] = t.value;
  else if (t.dataset.lie !== undefined) draft.s[Number(t.dataset.lie)] = t.value;
  else return;
  draft.at = Date.now();
  saveDraft();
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
  if (id === 'roomForm') {
    const code = $('#roomInput').value.replace(/\D/g, '');
    if (code.length === 4) location.href = 'play.html?room=' + code;
    else toast('방 코드는 숫자 4자리예요.');
  } else if (id === 'nameForm') {
    const name = cleanText($('#nameInput').value, 8);
    if (!name) return toast('이름을 입력해 주세요.');
    me.name = name;
    saveMe();
    joinErr = '';
    mode = 'live';
    keepAwake();
    render();
    connect();
  } else if (id === 'guessForm') {
    const input = $('#guessInput');
    const text = cleanText(input.value, 24);
    if (!text) return;
    if (send({ t: 'guess', text })) input.value = '';
    else toast('연결을 확인하는 중이에요.');
    input.focus();
  }
});

// ───────────────────────── 시작 ─────────────────────────
if (room && me.room === room && me.name) {
  // 같은 방에 들어온 적이 있으면(새로고침·재접속) 이름을 다시 묻지 않는다.
  mode = 'live';
  connect();
}
render();
window.__play = { get S() { return S; }, get online() { return online; } };

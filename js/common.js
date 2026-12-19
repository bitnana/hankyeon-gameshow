// 방장(TV)과 참가자(휴대폰)가 함께 쓰는 도구 모음

export const CONFIG = Object.assign(
  { prefix: 'hankyeon-tmi-show-', maxPlayers: 8, peer: null, adminPassword: '' },
  window.HANKYEON_CONFIG || {},
);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** 사용자가 입력한 글자를 화면에 넣기 전에 반드시 거친다. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** 목록 파일(words.js, questions.js)의 여러 줄 글자를 배열로 바꾼다. */
export function parseLines(text) {
  return String(text || '')
    .split('\n')
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'));
}

/**
 * "A vs B"(또는 "제목: A vs B") 형식의 여러 줄 글자를 검사한다.
 * items: 쓸 수 있는 질문, bad: 형식이 틀린 줄(몇 번째 줄인지 포함), long: 한쪽이 너무 긴 질문 수
 */
export function checkBalanceText(text) {
  const items = [];
  const bad = [];
  const seen = new Set();
  let long = 0;
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || line.startsWith('#')) return;
    const parts = line.split(/\s+vs\.?\s+/i).map((x) => x.trim());
    if (parts.length !== 2 || !parts[0] || !parts[1]) return bad.push({ line: i + 1, text: line });
    // "제목: A vs B"처럼 앞에 제목을 붙일 수 있다(쌍점 뒤에 띄어쓰기). 제목은 선택지와 따로 보여 준다.
    const head = parts[0].match(/^(.+?)\s*[:：]\s+(.+)$/);
    const t = head ? head[1].trim().slice(0, 20) : '';
    const a = (head ? head[2].trim() : parts[0]).slice(0, 40);
    const b = parts[1].slice(0, 40);
    const key = a + '|' + b;
    if (seen.has(key)) return; // 같은 질문이 두 번 있으면 한 번만
    seen.add(key);
    if ([...a].length > 18 || [...b].length > 18) long++;
    items.push(t ? { t, a, b } : { a, b });
  });
  return { items, bad, long };
}

export function parseBalance(text) {
  return checkBalanceText(text).items;
}

/**
 * 캐치마인드 제시어(한 줄에 하나)를 검사한다.
 *   [주제]            ← 이 줄 아래의 제시어는 모두 이 주제
 *   제시어
 *   제시어 / 초성 끔   ← 이 문제는 초성 힌트를 보여 주지 않는다
 * items: 쓸 수 있는 제시어(같은 말은 한 번만), list: 제시어별 { w, topic, hint }, bad: 쓸 수 없는 줄
 */
// 2차 안내: TV의 "next?" 창과 참가자 휴대폰의 2차 참여 화면이 같이 쓴다
export const NEXT_INFO = {
  title: '🍻 2차 안내',
  sub: '원하는 분만 참여해요!',
  note: '2차는 게임 없이, 도란도란 이야기 나누는 시간이에요.',
  short: '게임 없이 도란도란 이야기', // 휴대폰 화면의 한 줄 요약
  items: [['장소', '지금 이 공간, 한켠에서 그대로'], ['시간', '2시간'], ['공간 이용료', '1인 5,000원'], ['배달 음식', '먹고 싶은 걸 시켜서 n분의 1'], ['음료·술', '각자 준비']],
  ask: '2차 참여하시겠어요?',
  yes: '참여할게요 🙋',
  no: '오늘은 여기까지 👋',
};

// '올해 있었던 일' 게임: 한 줄 글자 수와 휴대폰에 보이는 질문 문구(관리자가 문항 편집에서 바꿀 수 있다)
export const YEAR_MAX = 30;
export const YEAR_PROMPT_MAX = 60;
export const YEAR_PROMPT_DEFAULT = '올해 있었던 일 중에 기억에 남는 일을 적어 주세요';
/** '올해 있었던 일' 질문 문구를 검사한다. 여러 줄로 적어도 한 줄로 이어 붙인다. */
export function checkYearText(text) {
  const line = String(text || '').replace(/\s+/g, ' ').trim();
  if (!line) return { items: [], bad: [] };
  if ([...line].length > YEAR_PROMPT_MAX) return { items: [], bad: [{ line: 1, text: line }] };
  return { items: [line], bad: [] };
}

export const WORD_MAX = 12;
export const TOPIC_MAX = 8;
const HINT_OFF = /^(초성|힌트)\s*(힌트)?\s*(끔|끄기|없음|안\s*보이기|x|off)$/i;
export function checkWordsText(text) {
  const items = [];
  const list = [];
  const bad = [];
  const seen = new Set();
  let topic = '';
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || line.startsWith('#')) return;
    const head = line.match(/^\[(.*)\]$/);
    if (head) {
      const t = head[1].trim();
      if ([...t].length > TOPIC_MAX) return bad.push({ line: i + 1, text: line });
      topic = t;
      return;
    }
    const [w, ...opts] = line.split('/').map((x) => x.trim());
    const key = normalize(w);
    if (!key || [...w].length > WORD_MAX || opts.length > 1 || (opts.length && !HINT_OFF.test(opts[0]))) return bad.push({ line: i + 1, text: line });
    if (seen.has(key)) return;
    seen.add(key);
    items.push(w);
    list.push({ w, topic, hint: !opts.length });
  });
  return { items, list, bad };
}

/** 제시어 목록({ w, topic, hint })을 위 형식의 글자로 바꾼다. 같은 주제끼리 묶는다. */
export function wordsToText(list) {
  const groups = new Map();
  for (const x of list) {
    const w = String(x.w ?? '').replace(/[\/\[\]]/g, ' ').replace(/^[#\s]+/, '').replace(/\s+/g, ' ').trim();
    if (!w) continue;
    const t = String(x.topic ?? '').replace(/[\[\]]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(w + (x.hint === false ? ' / 초성 끔' : ''));
  }
  return [...groups].map(([t, ws]) => `[${t}]\n${ws.join('\n')}`).join('\n\n');
}

export function cleanText(s, max) {
  return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** 정답 비교용: 띄어쓰기·기호·대소문자를 무시한다. */
export function normalize(s) {
  return String(s ?? '').toLowerCase().replace(/[^0-9a-z가-힣ㄱ-ㅎㅏ-ㅣ]/g, '');
}

const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
export function chosung(word) {
  return [...String(word)]
    .map((ch) => {
      const code = ch.charCodeAt(0) - 0xac00;
      if (code >= 0 && code <= 11171) return CHO[Math.floor(code / 588)];
      return ch;
    })
    .join('');
}

export function maskWord(word) {
  return [...String(word)].map((ch) => (ch === ' ' ? ' ' : '○')).join('');
}

export function editDistance(a, b) {
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const peerId = (code) => CONFIG.prefix + code;

/** PeerJS 연결 객체를 만든다. id를 주면 그 이름으로(방장), 안 주면 임의 이름으로(참가자). */
export function newPeer(id) {
  const opts = Object.assign({ debug: 1 }, CONFIG.peer || {});
  return id ? new window.Peer(id, opts) : new window.Peer(opts);
}

let wakeLock = null;
/** 화면이 꺼지지 않게 한다(지원하는 브라우저에서만). */
export async function keepAwake() {
  try {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (wakeLock && !wakeLock.released) return;
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    /* 지원하지 않거나 거절된 경우 그냥 넘어간다 */
  }
}

/** 크리스마스 화면용 눈송이를 만든다(보이기·숨기기는 CSS가 body.xmas 여부로 정한다). */
export function letItSnow(count) {
  if (document.getElementById('snow')) return;
  const box = document.createElement('div');
  box.id = 'snow';
  box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < count; i++) {
    const f = document.createElement('i');
    const size = 0.5 + Math.random() * 0.7;
    const dur = 11 + Math.random() * 12;
    f.style.cssText = `left:${(Math.random() * 100).toFixed(1)}%;--s:${size.toFixed(2)};--drift:${(Math.random() * 6 - 3).toFixed(1)}vw;animation-duration:${dur.toFixed(1)}s;animation-delay:-${(Math.random() * dur).toFixed(1)}s;opacity:${(0.55 + Math.random() * 0.4).toFixed(2)}`;
    box.appendChild(f);
  }
  document.body.prepend(box);
}

// 산타 썰매 그림(그림 파일 없이 SVG). 오른쪽으로 날아간다: 반짝이 → 선물 자루·산타·썰매 → 순록 → 루돌프
const deer = (x, y, rudolph) => `<g transform="translate(${x} ${y})">
<path d="M-10 4-22 13M-6 6-15 17M10 4 22 12M7 6 17 16" fill="none" stroke="#a06a3a" stroke-width="3.2" stroke-linecap="round"/>
<path d="M-16-3-22-7" stroke="#a06a3a" stroke-width="3" stroke-linecap="round"/>
<ellipse rx="17" ry="8.5" fill="#bd8552"/>
<path d="M8-5 19-20 27-15 17 3Z" fill="#bd8552"/>
<ellipse cx="27" cy="-18" rx="8.5" ry="5.6" transform="rotate(-8 27 -18)" fill="#bd8552"/>
<path d="M21-22l-5-4.5 6.5-.5Z" fill="#a06a3a"/>
<path d="M24-23l-2-10M23-28l-5-3M22.500-31l4-4M28-23l3-9M29.500-27.500l5-2" fill="none" stroke="#e2bf8a" stroke-width="1.9" stroke-linecap="round"/>
<circle cx="29" cy="-19.500" r="1.1" fill="#173428"/>
${rudolph ? '<circle cx="35.500" cy="-17" r="6" fill="#ff3b30" opacity=".3"/><circle cx="35.500" cy="-17" r="3" fill="#ff3b30"/>' : '<circle cx="35.500" cy="-17" r="2" fill="#3a2a1e"/>'}
<path d="M11-9 20-1" stroke="#c0392b" stroke-width="2.6" stroke-linecap="round"/>
<circle cx="17" cy="0" r="2" fill="#ffd166"/>
</g>`;
const SANTA_SVG = `<svg viewBox="0 0 320 90" xmlns="http://www.w3.org/2000/svg" focusable="false">
<g fill="#ffd166"><circle cx="6" cy="64" r="2"/><circle cx="17" cy="54" r="2.6"/><circle cx="27" cy="68" r="1.8"/><path d="M36 50l1.700 4.300 4.300 1.700-4.300 1.700-1.700 4.300-1.700-4.300-4.300-1.700 4.300-1.700z"/></g>
<path d="M118 45Q150 57 181 44M200 45Q228 55 257 41" fill="none" stroke="#ffd166" stroke-width="1.8" stroke-linecap="round"/>
<path d="M52 56C40 36 52 21 65 24 78 27 81 44 75 58Z" fill="#a8743f"/>
<rect x="56" y="14" width="12" height="11" rx="1.5" fill="#ffd166"/><path d="M62 14v11M56 19.500h12" stroke="#c0392b" stroke-width="2.200"/>
<ellipse cx="91" cy="50" rx="13" ry="15" fill="#c0392b"/>
<path d="M97 46Q108 41 117 45" fill="none" stroke="#c0392b" stroke-width="7" stroke-linecap="round"/>
<circle cx="118.500" cy="45" r="3.700" fill="#fff"/>
<circle cx="94" cy="28" r="8.500" fill="#f6d2b8"/>
<path d="M85.500 29Q87 44 95 44 103.500 44 103 32 99 36 94 35 89 34 85.500 29Z" fill="#fff"/>
<path d="M102 23C100 10 88 6 76 13 84 13 86 18 85.500 23Z" fill="#c0392b"/>
<rect x="84" y="21" width="19.500" height="5.500" rx="2.750" fill="#fff"/>
<circle cx="75" cy="13.500" r="3.700" fill="#fff"/>
<circle cx="98.500" cy="29.500" r="1.200" fill="#173428"/>
<circle cx="103.500" cy="32" r="1.700" fill="#e58f7c"/>
<path d="M46 40C46 62 52 71 70 71H112C123 71 129 62 129 51 129 45.500 122 45 120.500 50 118.500 56 114 58 108 58H76C67 58 62 52 60 40Z" fill="#c0392b"/>
<path d="M47.500 40.500h11" stroke="#ffd166" stroke-width="3.400" stroke-linecap="round"/>
<circle cx="125" cy="49.500" r="3" fill="#ffd166"/>
<path d="M66 71v10M104 71v10" stroke="#ffd166" stroke-width="2.600"/>
<path d="M52 81H114C126 81 131 76 132.500 68" fill="none" stroke="#ffd166" stroke-width="3.200" stroke-linecap="round"/>
${deer(190, 49, false)}${deer(266, 44, true)}
</svg>`;

/** 산타 썰매를 box 안에 넣는다. 지나가는 움직임·보이기·숨기기는 CSS(#santa, .santa-fly)가 맡는다. */
export function flySanta(box) {
  if (!box || document.getElementById('santa')) return;
  const el = document.createElement('div');
  el.id = 'santa';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<div class="santa-fly">${SANTA_SVG}</div>`;
  box.appendChild(el);
}

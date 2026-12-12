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
 * "A vs B" 형식의 여러 줄 글자를 검사한다.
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
    const a = parts[0].slice(0, 40);
    const b = parts[1].slice(0, 40);
    const key = a + '|' + b;
    if (seen.has(key)) return; // 같은 질문이 두 번 있으면 한 번만
    seen.add(key);
    if ([...a].length > 18 || [...b].length > 18) long++;
    items.push({ a, b });
  });
  return { items, bad, long };
}

export function parseBalance(text) {
  return checkBalanceText(text).items;
}

/**
 * 캐치마인드 제시어(한 줄에 하나)를 검사한다.
 * items: 쓸 수 있는 제시어(같은 말은 한 번만), bad: 너무 길거나 글자가 없는 줄
 */
export const WORD_MAX = 12;
export function checkWordsText(text) {
  const items = [];
  const bad = [];
  const seen = new Set();
  String(text || '').split('\n').forEach((raw, i) => {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || line.startsWith('#')) return;
    const key = normalize(line);
    if (!key || [...line].length > WORD_MAX) return bad.push({ line: i + 1, text: line });
    if (seen.has(key)) return;
    seen.add(key);
    items.push(line);
  });
  return { items, bad };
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

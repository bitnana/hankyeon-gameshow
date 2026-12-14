// 8명 + 긴 글자일 때 TV 화면이 넘치지 않는지 확인하는 점검 스크립트.
// 실제 연결 없이 방장 화면에 가짜 상태를 넣고, 화면마다 넘침을 검사한 뒤 tests/out/ 에 스크린샷을 남긴다.
//   cd tests && node layout8.mjs            (기본 1920x1080)
//   SIZE=1366x768 node layout8.mjs          (다른 화면 크기)
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { unlockAdmin } from './lib.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tests', 'out');
const DOCS = path.join(ROOT, 'docs', 'xmas'); // 8명 취향 보기 화면은 여기에도 남긴다(기본 크기일 때만)
const PORT = 8766;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
fs.mkdirSync(OUT, { recursive: true });
const server = http.createServer((req, res) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const size = process.env.SIZE ? process.env.SIZE.split('x').map(Number) : [1920, 1080];
const tag = `${size[0]}x${size[1]}`;
const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] } });
await unlockAdmin(ctx); // 관리자 비밀번호는 통과한 상태로
const page = await ctx.newPage();
page.on('pageerror', (e) => { console.log('pageerror:', e.message); process.exitCode = 1; });
page.on('dialog', (d) => d.accept()); // '저장하지 않은 내용을 버릴까요?' 같은 확인 창은 그대로 진행
await page.goto(`http://localhost:${PORT}/host.html?new=1`);
await page.waitForFunction(() => window.__hankyeon);
const names = ['가정동 불주먹', '한켠지기', '민지', '철수', '루돌프사슴코', '붕어빵 장인', '영희', '퇴근요정'];
// 취향: 짧은 것부터 한 칸을 꽉 채운 것(14자)까지 섞는다
const tastes = [
  ['겨울 바다 산책', '매운 떡볶이에 치즈 추가요', '90년대 발라드'],
  ['와인', '보드게임', '새벽 러닝'],
  ['고양이 영상', '뜨개질', '핫초코'],
  ['심야 영화 혼자 보기', 'LP 모으기', '동네 빵집 탐방'],
  ['크리스마스 캐럴 듣기', '눈 오는 날 산책하기', '귤 까먹으며 만화책'],
  ['붕어빵', '호떡', '군고구마'],
  ['퇴근길 편의점 신상 털기', '맥주', '드라마 몰아 보기'],
  null, // 아직 쓰는 중
];
const set = (fn, arg) => page.evaluate(fn, arg);
let bad = 0;

/** 8명을 넣는다: 7번째는 연결 끊김, 8번째는 아직 취향·밸런스 질문을 쓰는 중 */
const fill = () => set(({ names, tastes }) => {
  const H = window.__hankyeon;
  const G = H.G;
  const pool = H.balancePool();
  G.players = names.map((name, i) => {
    const bal = {};
    pool.forEach((q, j) => { if (i !== 7 || j < 5) bal[q.a + '|' + q.b] = (i + j) % 3 ? 'a' : 'b'; });
    return { id: i + 1, key: 'k' + i, name, score: [1250, 1100, 1100, 980, 760, 640, 400, 150][i], connected: i !== 6, work: i % 3, bal, tastes: tastes[i],
      profile: { tmi: [], lies: { s: [], lie: 0 } } };
  });
  G.settings.work = true;
  H.render();
}, { names, tastes });

/** 넘침 검사: 본문·옆 칸·편집 창 밖으로 나간 요소가 있는지 */
const overflow = () => set(() => {
  const out = [];
  const inside = (box, sel, label) => {
    const m = box.getBoundingClientRect();
    for (const el of box.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height && (r.bottom > m.bottom + 2 || r.right > m.right + 2 || r.top < m.top - 2 || r.left < m.left - 2)) out.push(label + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : el.tagName));
    }
  };
  inside(document.querySelector('#main'), 'section:not([hidden]) *', 'main ');
  const side = document.querySelector('#side');
  if (side.getBoundingClientRect().height) inside(side, '*', 'side ');
  const ed = document.querySelector('#editor');
  if (!ed.hidden) inside(document.documentElement, '.ed-box, .ed-box *:not(.ed-rows *)', 'editor '); // 제시어 목록(.ed-rows)은 안에서 스크롤된다
  if (!document.querySelector('#order').hidden) inside(document.documentElement, '.or-box, .or-box *:not(.or-list *)', 'order '); // 차례 목록(.or-list)은 안에서 스크롤된다
  if (!document.querySelector('#confirm').hidden) inside(document.documentElement, '.cf-box, .cf-box *', 'confirm ');
  // 글자가 잘린 이름·제목이 있는지(말줄임 허용 요소는 제외)
  for (const el of document.querySelectorAll('.yb-head h1, .tt-count, .yw-count, .yw-open, .yb-who b, .game-card b, .bal-card p, .q-title, .lobby-title, .menu-head h1, .bye h1, .tt-head h1, .tt-name span, .br .q-title, .br-nav .btn, .btn-game, .lobby-actions .btn, .dv-banner .btn, .dv-count, .dv-step-note, .dv-topic b, .ed-hint span, .ed-add .btn, .ed-actions .btn, .io-btn, .io-label, .or-count')) {
    if (el.getBoundingClientRect().width && el.scrollWidth > el.clientWidth + 2) out.push('잘림 ' + el.className);
  }
  // 취향 카드·밸런스 답 표: 글자가 제 칸 밖으로 나가거나 잘리지 않는지
  for (const box of document.querySelectorAll('.yb-card, .yb-card p, .yw-who, .yw-foot, .tt-card, .tt-card li, .bal-card, .cf-box, .lobby-actions, .dv-feed, .dv-list, .dv-banner, .dv-head, .dv-head-row, .ed-row, .ed-add, .ed-actions, .dv-nextrow, .or-row, .intro-order')) {
    const m = box.getBoundingClientRect();
    for (const el of box.children) {
      const r = el.getBoundingClientRect();
      if (r.width && r.height && (r.bottom > m.bottom + 1 || r.right > m.right + 1 || r.top < m.top - 1 || r.left < m.left - 1)) out.push('칸 밖 ' + box.className.split(' ')[0] + '>' + (el.className || el.tagName));
    }
  }
  return [...new Set(out)].slice(0, 8);
});

async function scene(name, fn, keep) {
  if (fn) await set(`(${fn.toString()})(window.__hankyeon.G, window.__hankyeon); window.__hankyeon.render();`);
  await page.waitForTimeout(700);
  const over = await overflow();
  if (over.length) bad++;
  console.log(`${tag} ${name.padEnd(22)} ${over.length ? '넘침: ' + over.join(', ') : 'OK'}`);
  await page.screenshot({ path: path.join(OUT, `8-${name}.png`) });
  if (keep && !process.env.SIZE) await page.screenshot({ path: path.join(DOCS, keep + '.png') });
}
const longBal = { a: '크리스마스 영화는 나 홀로 집에', b: '크리스마스 영화는 해리 포터', votes: { 1: 'a', 2: 'a', 3: 'b', 4: 'a', 5: 'b', 6: 'a', 7: 'a', 8: 'b' } };

// ───────── 크리스마스 파티 모드 ─────────
await fill();
await scene('xmas-lobby', null, '08-tv-lobby-8p');
{
  // 로비: 게임마다 시작 버튼이 따로, 한 줄에 나란히
  const info = await set(() => {
    const r = (sel) => document.querySelector(sel).getBoundingClientRect();
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const a = r('#startBalBtn');
    const b = r('#startDrawBtn');
    const c = r('#startYearBtn');
    const m = r('#startBtn');
    const btn = document.querySelector('#startYearBtn');
    return { texts: ['#startBalBtn', '#startDrawBtn', '#startYearBtn', '#startBtn'].map((s) => document.querySelector(s).textContent.trim()), sameRow: Math.abs(a.top - b.top) < 2 && Math.abs(a.top - c.top) < 2 && b.left > a.right && c.left > b.right, below: m.top > a.bottom - 1, font: parseFloat(getComputedStyle(btn).fontSize) / rem, cut: btn.scrollWidth > btn.clientWidth + 1, scroll: document.documentElement.scrollHeight > innerHeight + 1 };
  });
  const ok = info.texts[0].endsWith('밸런스 게임 시작') && info.texts[1].endsWith('캐치마인드 시작') && info.texts[2].endsWith('올해 있었던 일 시작') && info.texts[3].startsWith('게임 고르기') && info.sameRow && info.below && info.font >= 1.3 && !info.cut && !info.scroll;
  if (!ok) bad++;
  console.log(`${tag} 로비 시작 버튼 세 개: ${info.texts.join(' | ')}, 글자 ${info.font.toFixed(2)}rem${info.cut ? ', 잘림' : ''} ${ok ? 'OK' : '확인 필요'}`);
}
await page.click('#editBalanceBtn');
await scene('xmas-editor');
await page.fill('#edText', (await page.inputValue('#edText')) + '\n틀린 줄 하나\n또 틀린 줄\nA vs B vs C');
await scene('xmas-editor-error');
await page.click('[data-act="ed-tab"][data-v="words"]');
await scene('xmas-editor-words', null, '08-tv-editor-words-rows');
{
  // 제시어 목록: 문제마다 주제 칸과 초성 힌트 켬/끔
  const info = await set(() => {
    const rows = [...document.querySelectorAll('#edRows .ed-row')];
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const box = document.querySelector('#edRows').getBoundingClientRect();
    return { rows: rows.length, topics: rows.filter((r) => r.querySelector('.ed-t').value).length, on: rows.filter((r) => r.querySelector('[data-f="hint"]').checked).length, font: parseFloat(getComputedStyle(rows[0].querySelector('.ed-w')).fontSize) / rem, shown: rows.filter((r) => { const b = r.getBoundingClientRect(); return b.top >= box.top - 1 && b.bottom <= box.bottom + 1; }).length, scroll: document.querySelector('#edRows').scrollHeight > document.querySelector('#edRows').clientHeight };
  });
  const ok = info.rows === 63 && info.topics === 63 && info.on === 63 && info.font >= 1 && info.shown >= 12 && info.scroll;
  if (!ok) bad++;
  console.log(`${tag} 제시어 편집 목록: ${info.rows}줄(주제 ${info.topics}개, 초성 켬 ${info.on}개), 한 화면에 ${info.shown}줄, 글자 ${info.font.toFixed(2)}rem ${ok ? 'OK' : '확인 필요'}`);
}
await page.click('#edRows .ed-row:nth-child(2) .ed-hint');
await page.fill('#edRows .ed-row:nth-child(3) .ed-w', '!!!');
await scene('xmas-editor-words-bad');
await page.fill('#edRows .ed-row:nth-child(3) .ed-w', '크리스마스 트리 장식 별');
await page.fill('#edRows .ed-row:nth-child(3) .ed-t', '크리스마스 영화');
await page.click('[data-act="ed-view"]');
await scene('xmas-editor-words-text');
await page.click('[data-act="ed-tab"][data-v="year"]');
await scene('xmas-editor-year', null, '08-tv-editor-year');
{
  const info = await set(() => ({ title: document.querySelector('#edTitle').textContent, text: document.querySelector('#edText').value, status: document.querySelector('#edStatus').textContent, tabs: [...document.querySelectorAll('#edTabs button')].filter((b) => !b.hidden).map((b) => b.textContent).join('|') }));
  const ok = info.title.includes('질문 문구') && info.text === '올해 있었던 일 중에 기억에 남는 일을 적어 주세요' && info.status.startsWith('✅') && info.tabs === '밸런스 질문|캐치마인드 제시어|올해 있었던 일';
  if (!ok) bad++;
  console.log(`${tag} 문항 편집 · 올해 있었던 일 질문 문구: "${info.text}", 탭 ${info.tabs} ${ok ? 'OK' : '확인 필요'}`);
}
await set(() => { document.querySelector('#editor').hidden = true; });
// 참가자 전체 리셋 확인 창
await page.click('.lobby-actions [data-act="reset"]');
await scene('xmas-reset-confirm');
await page.keyboard.press('Escape');
// 참가자 취향 보기: 8명(한 명은 쓰는 중). 이름을 가린 상태 → 일부 공개 → 전체 공개, 밸런스 답 표, 6명·4명일 때
await scene('xmas-tastes-8-hidden', (G) => { G.phase = 'tastes'; G.stage = null; G.show = { from: 'lobby', tab: 'tastes' }; G.tasteShown = []; }, '08-tv-tastes-8p-hidden');
{
  const info = await set(() => ({ cards: document.querySelectorAll('.tt-card.closed').length, labels: [...document.querySelectorAll('.tt-label')].map((el) => el.textContent).join(''), names: window.__hankyeon.G.players.filter((p) => document.querySelector('#dynView').innerHTML.includes(p.name)).length }));
  const ok = info.cards === 8 && info.labels === 'ABCDEFGH' && info.names === 0;
  if (!ok) bad++;
  console.log(`${tag} 취향 8명 가린 상태: 카드 ${info.cards}장(${info.labels}), 화면에 보이는 이름 ${info.names}개 ${ok ? 'OK' : '확인 필요'}`);
}
// 일부 공개(B·E·G). 이름이 가장 긴 경우(8자)도 한 장 넣어 본다
await scene('xmas-tastes-8-partial', (G) => { G._name = G.players[4].name; G.players[4].name = '크리스마스이브밤'; G.tasteShown = [1, 4, 6].map((i) => G.tasteOrder[i]); }, '08-tv-tastes-8p-partial');
await scene('xmas-tastes-8', (G) => { G.tasteShown = G.players.map((p) => p.id); }, '08-tv-tastes-8p');
{
  const info = await set(() => {
    const px = (el) => parseFloat(getComputedStyle(el).fontSize);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const min = (sel) => Math.min(...[...document.querySelectorAll(sel)].map(px)) / rem;
    return { cards: document.querySelectorAll('.tt-card.open').length, name: min('.tt-name:not(.long) span'), long: min('.tt-name.long span'), item: min('.tt-card li span'), scroll: document.documentElement.scrollHeight > innerHeight + 1 };
  });
  const ok = info.cards === 8 && info.name >= 2 && info.long >= 1.79 && info.item >= 1.19 && !info.scroll; // 1080p에서 이름 48px(8자 이름은 43px), 취향 28px 이상
  if (!ok) bad++;
  console.log(`${tag} 취향 8명 전체 공개 한 화면: 카드 ${info.cards}장, 이름 ${info.name.toFixed(2)}rem(8자 이름 ${info.long.toFixed(2)}rem), 취향 ${info.item.toFixed(2)}rem 이상 ${ok ? 'OK' : '확인 필요'}`);
}
await set(() => { const G = window.__hankyeon.G; G.players[4].name = G._name; delete G._name; });
// 밸런스 결과(한 문항씩): 이름 가린 상태, 이름 공개, 8명이 한쪽으로 몰린 경우, 동점 + 미응답
await scene('xmas-tastes-bal-8', (G) => { G.show.tab = 'bal'; G.show.q = 0; G.show.who = false; }, '08-tv-tastes-balance-8p');
await scene('xmas-tastes-bal-8-names', (G) => { G.show.who = true; }, '08-tv-tastes-balance-8p-names');
await scene('xmas-tastes-bal-8-oneside', (G, H) => { const q = H.balancePool()[1]; const k = q.a + '|' + q.b; G._bal = G.players.map((p) => p.bal[k]); G.players.forEach((p) => { p.bal[k] = 'a'; }); G.show.q = 1; G.show.who = true; });
await scene('xmas-tastes-bal-8-tie', (G, H) => { const q = H.balancePool()[1]; const k = q.a + '|' + q.b; G.players.forEach((p, i) => { if (i >= 6) delete p.bal[k]; else p.bal[k] = i % 2 ? 'a' : 'b'; }); G.show.who = true; }, '08-tv-tastes-balance-8p-tie');
{
  const info = await set(() => {
    const t = (sel) => [...document.querySelectorAll(sel)].map((el) => el.textContent.trim());
    const px = (sel) => Math.min(...[...document.querySelectorAll(sel)].map((el) => parseFloat(getComputedStyle(el).fontSize))) / parseFloat(getComputedStyle(document.documentElement).fontSize);
    return { cards: document.querySelectorAll('.br .bal-card').length, votes: t('.br .bal-n').join('/'), vs: t('.br .vs')[0], none: t('.br-none')[0] || '', chips: document.querySelectorAll('.br .chip').length, n: px('.br .bal-n'), text: px('.br .bal-card p'), chip: px('.br .chip') };
  });
  const ok = info.cards === 2 && info.votes === '3표/3표' && info.vs === '동점' && info.none === '미응답 2명' && info.chips === 6 && info.n >= 5 && info.text >= 2.4 && info.chip >= 1.4;
  if (!ok) bad++;
  console.log(`${tag} 밸런스 결과 8명 한 문항: 카드 ${info.cards}장, ${info.votes} ${info.vs} ${info.none}, 이름 ${info.chips}개, 표 수 ${info.n.toFixed(1)}rem·문구 ${info.text.toFixed(1)}rem·이름 ${info.chip.toFixed(1)}rem ${ok ? 'OK' : '확인 필요'}`);
}
await set(() => { const H = window.__hankyeon; const G = H.G; const q = H.balancePool()[1]; const k = q.a + '|' + q.b; G.players.forEach((p, i) => { if (G._bal[i]) p.bal[k] = G._bal[i]; else delete p.bal[k]; }); delete G._bal; G.show.q = 0; G.show.who = false; });
await scene('xmas-tastes-6', (G) => { G.show.tab = 'tastes'; G._all = G.players; G.players = G._all.slice(0, 6); G.tasteShown = [1, 3]; });
await scene('xmas-tastes-4', (G) => { G.players = G._all.slice(0, 4); G.tasteShown = [2]; });
await scene('xmas-tastes-menu', (G) => { G.players = G._all; delete G._all; G.show.from = 'menu'; G.tasteShown = []; });
await scene('xmas-menu', (G) => { G.phase = 'menu'; G.stage = null; G.played = true; G.round = 2; G.counts = { balance: 1, draw: 1 }; G.balShown = ['레드 와인|화이트 와인']; });
await scene('xmas-intro', (G) => { G.phase = 'intro'; G.stage = 'draw'; G.round = 3; });
await scene('xmas-balance-show', (G) => { G.stage = 'balance'; G.phase = 'show'; G.balance = { idx: 0, base: 4, total: 12, list: [{ a: '크리스마스 영화는 나 홀로 집에', b: '크리스마스 영화는 해리 포터', votes: {} }] }; });
await set(`window.__hankyeon.G.balance.list[0].votes = ${JSON.stringify(longBal.votes)};`);
await scene('xmas-balance-reveal', (G) => { G.phase = 'reveal'; });
await scene('xmas-balance-onesided', (G) => { G.balance.list[0] = { a: '예쁜 잔에 평범한 술', b: '종이컵에 비싼 술', votes: { 1: 'a', 2: 'a', 3: 'a', 4: 'a', 5: 'a', 6: 'a', 7: 'a', 8: 'a' } }; });
// 캐치마인드 안내 화면의 그리는 순서(8명 × 2바퀴 = 16번)와 순서 정하기 창
await scene('xmas-draw-intro-order', (G) => { G.stage = 'draw'; G.phase = 'intro'; G.round = 2; G.settings.laps = 2; G.drawPlan = null; G.deadline = null; });
await page.click('.intro-order [data-act="ord-open"]');
await scene('xmas-order-plan', null, '08-tv-draw-order-16');
{
  const info = await set(() => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const rows = [...document.querySelectorAll('#orList .or-row')];
    const list = document.querySelector('#orList');
    return { rows: rows.length, cols: new Set(rows.map((r) => Math.round(r.getBoundingClientRect().left))).size, font: parseFloat(getComputedStyle(rows[0].querySelector('select')).fontSize) / rem, scroll: list.scrollHeight > list.clientHeight + 1, strip: document.querySelector('.intro-order .io-label').textContent.trim(), count: document.querySelector('#orCount').textContent };
  });
  const ok = info.rows === 12 && info.cols === 2 && info.font >= 1.1 && !info.scroll && info.strip.includes('12번') && info.count === '모두 12번'; // 연결이 끊긴 1명, 아직 입장 중인 1명은 기본 순서에서 빠진다(6명 × 2바퀴)
  if (!ok) bad++;
  console.log(`${tag} 그리는 순서 창(시작 전): ${info.rows}번, ${info.cols}줄, 글자 ${info.font.toFixed(2)}rem, 스크롤 ${info.scroll ? '있음' : '없음'} ${ok ? 'OK' : '확인 필요'}`);
}
for (let i = 0; i < 9; i++) await page.click('[data-act="ord-add"]');
await scene('xmas-order-plan-many');
await page.click('[data-act="ord-close"]');
await scene('xmas-draw-intro-order-many');
{
  const strip = await set(() => document.querySelector('.intro-order').textContent.replace(/\s+/g, ' ').trim());
  const ok = strip.includes('21번') && strip.includes('외') && strip.includes('순서 정하기');
  if (!ok) bad++;
  console.log(`${tag} 안내 화면 그리는 순서 줄(21번): "${strip}" ${ok ? 'OK' : '확인 필요'}`);
}
await set(() => { const G = window.__hankyeon.G; G.settings.laps = 1; G.drawPlan = null; });
// 캐치마인드: 그리는 사람 1명 + 맞히는 사람 7명(가장 많은 경우). 그리는 중 → 그리기 끝 → 답 공개 → 정답 공개
await set((G) => { const g = window.__hankyeon.G; g.stage = 'draw'; g.phase = 'drawing'; g.deadline = Date.now() + 12000; g.totalMs = 60000; g.draw = { order: [1, 2, 3, 4, 5, 6, 7, 8], pos: 2, results: [], turn: { drawer: 3, choices: [], word: '크리스마스 케이크', topic: '크리스마스 음식', hintOk: true, answers: { 1: { text: '크리스마스케이크', frac: 0.7 }, 4: { text: '크리스마스 케이크', frac: 0.4 }, 5: { text: '생일 케이크', frac: 0.5 }, 8: { text: '크리스마스 케익', frac: 0.2 } }, guessed: {}, hintOn: true } }; g.gains = {}; window.__hankyeon.render(); });
await scene('xmas-draw');
{
  const info = await set(() => ({ rows: document.querySelectorAll('#dvFeed .fi').length, sent: document.querySelectorAll('#dvFeed .fi.sent').length, count: document.querySelector('.dv-count').textContent.trim(), leak: ['케이크', '케익'].some((w) => document.querySelector('#drawView').textContent.includes(w)), hint: document.querySelector('#dvHint').textContent.replace(/\s/g, '') }));
  const ok = info.rows === 6 && info.sent === 4 && info.count.includes('4/6명') && !info.leak && info.hint === 'ㅋㄹㅅㅁㅅㅋㅇㅋ';
  if (!ok) bad++;
  console.log(`${tag} 캐치마인드 그리는 중: ${info.count}, 답 글자 노출 ${info.leak ? '있음' : '없음'}, 초성 ${info.hint} ${ok ? 'OK' : '확인 필요'}`);
}
{
  // 주제: 가장 긴 주제(8자)도 잘리지 않고, 짧은 주제는 더 크게
  const size = () => set(() => { const rem = parseFloat(getComputedStyle(document.documentElement).fontSize); const el = document.querySelector('#dvTopic'); return { text: el.hidden ? '' : el.textContent, font: parseFloat(getComputedStyle(el.querySelector('b')).fontSize) / rem }; });
  const long = await size();
  await scene('xmas-draw-topic-short', (G) => { G.draw.turn.topic = '음식'; G.draw.turn.hintOn = false; G.draw.turn.hintOk = false; });
  const short = await size();
  const label = await set(() => document.querySelector('#dvHintLabel').textContent);
  // 가장 좁은 경우: 2바퀴 8명("그림 10/16") + 8자 주제도 줄 밖으로 나가지 않는다
  const tight = await set(() => {
    const G = window.__hankyeon.G;
    G.draw.turn.topic = '크리스마스 음식';
    window.__hankyeon.render();
    document.querySelector('#dvTurn').textContent = '그림 10/16';
    window.dispatchEvent(new Event('resize'));
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const tp = document.querySelector('#dvTopic');
    return { fits: tp.getBoundingClientRect().right <= tp.parentElement.getBoundingClientRect().right + 1, font: parseFloat(getComputedStyle(tp.querySelector('b')).fontSize) / rem };
  });
  const ok = long.text === '주제크리스마스 음식' && long.font >= 1.2 && short.text === '주제음식' && short.font >= 2.4 && label.includes('초성 힌트 없음') && tight.fits && tight.font >= 1.4;
  if (!ok) bad++;
  console.log(`${tag} 캐치마인드 주제: "${long.text}" ${long.font.toFixed(2)}rem / "${short.text}" ${short.font.toFixed(2)}rem / 그림 10/16일 때 ${tight.font.toFixed(2)}rem(${tight.fits ? '한 줄에 들어감' : '넘침'}), 힌트 끈 문제 "${label}" ${ok ? 'OK' : '확인 필요'}`);
  await set(() => { const t = window.__hankyeon.G.draw.turn; t.topic = '크리스마스 음식'; t.hintOn = true; t.hintOk = true; window.__hankyeon.render(); });
}
await scene('xmas-draw-closed', (G) => { G.phase = 'closed'; G.deadline = null; Object.assign(G.draw.turn.answers, { 2: { text: '눈사람', frac: 0.6 }, 6: { text: '케이크 위에 딸기가 올라간 크리스마스 선물', frac: 0.3 }, 7: { text: '트리', frac: 0.9 } }); }, '08-tv-draw-closed-8p');
await scene('xmas-draw-answers', (G) => { G.phase = 'answers'; }, '08-tv-draw-answers-8p');
{
  const info = await set(() => {
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    return { rows: document.querySelectorAll('#dvFeed .fi').length, marks: document.querySelectorAll('#dvFeed .fi.ok, #dvFeed .fi em').length, word: document.querySelector('#drawView').textContent.includes('크리스마스 케이크') && document.querySelector('#dvHint .answer') !== null, font: Math.min(...[...document.querySelectorAll('#dvFeed .fi span')].map((el) => parseFloat(getComputedStyle(el).fontSize))) / rem, btns: [...document.querySelectorAll('.dv-banner .btn')].map((b) => b.textContent.trim() + (b.disabled ? '(꺼짐)' : '')).join(' / ') };
  });
  const ok = info.rows === 7 && info.marks === 0 && !info.word && info.font >= 1.1 && info.btns === '✓ 답 공개(꺼짐) / ② 정답 공개';
  if (!ok) bad++;
  console.log(`${tag} 캐치마인드 답 공개 7명: 답 ${info.rows}개, 맞힘 표시 ${info.marks}개, 답 글자 ${info.font.toFixed(2)}rem, 버튼 ${info.btns} ${ok ? 'OK' : '확인 필요'}`);
}
await scene('xmas-draw-reveal', (G) => { G.phase = 'reveal'; const t = G.draw.turn; t.guessed = { 1: { pts: 120 }, 4: { pts: 90 } }; t.answers[8].close = true; t.correct = 2; t.total = 7; t.drawerPts = 43; G.gains = { 1: 120, 4: 90, 3: 43 }; }, '08-tv-draw-reveal-8p');
// 정답 공개 화면의 "다음 차례 · 한 번 더 · 순서 바꾸기" 줄: 긴 이름일 때 + 게임 중 순서 창
// (그리는 사람 이름이 8자면 옆 칸의 "…님이 그려요"가 두 줄이 되므로, 이 장면에서는 세 줄짜리 긴 답을 짧게 바꿔 둔다)
await scene('xmas-draw-reveal-next', (G) => { G._n3 = G.players[2].name; G.players[2].name = '산타할아버지최고'; G._a6 = G.draw.turn.answers[6].text; G.draw.turn.answers[6].text = '딸기 케이크'; G.draw.order = [1, 2, 3, 1, 5, 6, 8, 3, 4]; });
{
  const info = await set(() => { const rem = parseFloat(getComputedStyle(document.documentElement).fontSize); const b = document.querySelector('#dvBanner').getBoundingClientRect(); const c = document.querySelector('#board').getBoundingClientRect(); return { next: document.querySelector('.dv-next').textContent, again: document.querySelector('#dvAgainBtn').textContent.trim(), font: parseFloat(getComputedStyle(document.querySelector('#dvAgainBtn')).fontSize) / rem, cover: b.height / c.height, turn: document.querySelector('#dvTurn').textContent }; });
  const ok = info.next === '다음 차례 · 가정동 불주먹' && info.again === '🔁 산타할아버지최고 한 번 더' && info.font >= 0.9 && info.cover < 0.3 && info.turn === '그림 3/9';
  if (!ok) bad++;
  console.log(`${tag} 정답 공개 화면 다음 차례 줄: "${info.next}" / "${info.again}", 글자 ${info.font.toFixed(2)}rem, 그림을 가리는 높이 ${(info.cover * 100).toFixed(0)}% ${ok ? 'OK' : '확인 필요'}`);
}
await page.click('#dvOrderBtn');
await scene('xmas-order-game');
await page.click('[data-act="ord-close"]');
await set(() => { const G = window.__hankyeon.G; G.players[2].name = G._n3; delete G._n3; G.draw.turn.answers[6].text = G._a6; delete G._a6; G.draw.order = [1, 2, 3, 4, 5, 6, 7, 8]; window.__hankyeon.render(); });
// 맞히는 사람이 적을 때(3명)는 한 줄에 한 명씩 크게
await scene('xmas-draw-answers-4', (G) => { G._all = G.players; G.players = G._all.slice(0, 4); G.phase = 'answers'; const t = G.draw.turn; t.guessed = {}; G.gains = {}; });
await set(() => { const G = window.__hankyeon.G; G.players = G._all; delete G._all; });
// 올해 있었던 일: 안내 → 적는 중(누가 냈는지만) → 전체 공개(8명 × 3개 = 24개, 이름 가림 → 일부 공개) → 5개씩(40개)
// 글자는 한 칸에 30자까지(가장 긴 글도 섞는다)
const YEAR_TEXTS = [
  '처음으로 마라톤 완주', '이사', '고양이 두 마리 입양했어요', '회사에서 상 받음',
  '제주도 한 달 살기를 드디어 해 봤다', '운전면허 땄다', '조카가 태어났어요', '퇴사하고 석 달 만에 같은 회사에 다시 입사한 이야기',
  '피아노 학원 등록', '매일 만 보 걷기 100일 성공', '결혼', '첫 해외 출장으로 독일에 갔는데 비행기를 놓칠 뻔함',
  '다이어트 성공(잠깐)', '캠핑 장비 풀세트 장만', '유튜브 채널 개설', '집들이만 일곱 번',
  '오로라 보러 핀란드', '자격증 시험 합격', '반려 식물 30개 돌파', '동생 결혼식에서 축가 부르다가 울어 버렸어요 진짜로',
  '야구장 직관 20번', '첫 차 구입', '친구들과 밴드 결성해서 공연까지 했다', '새벽 수영 6개월째',
];
const yearSet = (per) => set(({ texts, per }) => {
  const G = window.__hankyeon.G;
  G.year = { prompt: '올해 있었던 일 중에 기억에 남는 일을 적어 주세요', max: per, entries: {}, list: null, shown: [] };
  G.players.forEach((p, i) => { G.year.entries[p.id] = Array.from({ length: per }, (_, j) => texts[(i * per + j) % texts.length] + (i * per + j >= texts.length ? ' 또' : '')).map((t) => t.slice(0, 30)); });
}, { texts: YEAR_TEXTS, per });
await scene('xmas-menu-3', (G) => { G.phase = 'menu'; G.stage = null; G.counts = { balance: 1, draw: 1 }; });
await scene('xmas-year-intro', (G) => { G.stage = 'year'; G.phase = 'intro'; G.round = 3; G.deadline = null; });
await yearSet(3);
await scene('xmas-year-write', (G) => { G.phase = 'write'; [3, 5, 8].forEach((id) => { delete G.year.entries[id]; }); }, '08-tv-year-write');
{
  const info = await set(() => ({ count: document.querySelector('.yw-count').textContent.trim(), sent: document.querySelectorAll('.yw-who.sent').length, leak: ['마라톤', '이사', '고양이'].some((w) => document.querySelector('#dynView').textContent.includes(w)), next: document.querySelector('#nextLabel').textContent }));
  const ok = info.count.includes('5/7명') && info.sent === 5 && !info.leak && info.next === '전체 공개 ▶';
  if (!ok) bad++;
  console.log(`${tag} 올해 있었던 일 적는 중: ${info.count}, 적은 내용 노출 ${info.leak ? '있음' : '없음'} ${ok ? 'OK' : '확인 필요'}`);
}
const boardCheck = async (label, n) => {
  const info = await set(() => {
    const cards = [...document.querySelectorAll('.yb-card')];
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const cutList = cards.filter((c) => { const p = c.querySelector('p'); return p.scrollHeight > p.clientHeight + 1 || p.scrollWidth > p.clientWidth + 1; });
    const cut = cutList.length;
    const detail = cutList.map((c) => { const p = c.querySelector('p'); return `${p.textContent} ${p.scrollWidth}/${p.clientWidth} ${p.scrollHeight}/${p.clientHeight} ${p.firstElementChild.style.fontSize}`; }).join(' | ');
    const font = Math.min(...cards.map((c) => parseFloat(getComputedStyle(c.querySelector('p span')).fontSize) / rem));
    const names = window.__hankyeon.G.players.filter((p) => cards.some((c) => c.textContent.includes(p.name))).length;
    return { detail, n: cards.length, cut, font, open: document.querySelectorAll('.yb-card.open').length, names, count: document.querySelector('.tt-count').textContent };
  });
  const ok = info.n === n && info.cut === 0 && info.font >= (n > 24 ? 0.7 : 0.85) - 0.001;
  if (!ok) bad++;
  if (info.cut) console.log('   잘린 칸: ' + info.detail);
  console.log(`${tag} ${label}: ${info.n}개, 글자 잘린 칸 ${info.cut}개, 가장 작은 글자 ${info.font.toFixed(2)}rem, ${info.count} ${ok ? 'OK' : '확인 필요'}`);
  return info;
};
await yearSet(3);
await scene('xmas-year-board-24', (G, H) => { G.phase = 'board'; const items = []; G.players.forEach((p) => G.year.entries[p.id].forEach((text) => items.push({ pid: p.id, text }))); G.year.list = items.map((x, i) => ({ id: i + 1, ...x })).sort((a, b) => ((a.id * 7) % 24) - ((b.id * 7) % 24)); G.year.shown = []; }, '08-tv-year-board-24');
{
  const info = await boardCheck('올해 있었던 일 전체 공개 24개(이름 가림)', 24);
  if (info.names !== 0 || info.open !== 0) { bad++; console.log(`${tag}   이름이 보임(${info.names}명)`); }
}
await scene('xmas-year-board-24-open', (G) => { G.year.shown = G.year.list.filter((x, i) => i % 3 === 0 || x.pid === 1 || x.pid === 5).map((x) => x.id); }, '08-tv-year-board-24-open');
await boardCheck('올해 있었던 일 24개(일부 공개, 긴 이름)', 24);
await yearSet(5);
await scene('xmas-year-board-40', (G) => { const items = []; G.players.forEach((p) => G.year.entries[p.id].forEach((text) => items.push({ pid: p.id, text }))); G.year.list = items.map((x, i) => ({ id: i + 1, ...x })); G.year.shown = G.year.list.filter((x, i) => i % 4 === 0).map((x) => x.id); });
await boardCheck('올해 있었던 일 40개(1인당 5개)', 40);
await yearSet(1);
await scene('xmas-year-board-8', (G) => { const items = []; G.players.forEach((p) => G.year.entries[p.id].forEach((text) => items.push({ pid: p.id, text }))); G.year.list = items.map((x, i) => ({ id: i + 1, ...x })); G.year.shown = [1, 2]; });
await boardCheck('올해 있었던 일 8개(1인당 1개)', 8);
await set(() => { const G = window.__hankyeon.G; G.year = null; });
await scene('xmas-bye', (G) => { G.stage = null; G.phase = 'end'; G.deadline = null; });

// ───────── 전체 게임쇼 모드 ─────────
await set(() => { const g = window.__hankyeon.G; g.phase = 'lobby'; g.stage = null; g.show = null; g.played = false; g.counts = {}; g.balShown = []; g.gains = {}; window.__hankyeon.render(); });
await page.click('[data-act="mode"][data-v="full"]');
await fill();
await set(() => { window.__hankyeon.G.players[5].profile = null; window.__hankyeon.render(); }); // 한 명은 소개 쓰는 중
await scene('full-lobby');
await scene('full-tastes-bal', (G) => { G.phase = 'tastes'; G.show = { from: 'lobby', tab: 'bal', q: 0, who: true }; });
await scene('full-menu', (G) => { G.phase = 'menu'; G.played = true; G.round = 1; G.counts = { balance: 1 }; });
await scene('full-tmi-vote', (G) => { G.stage = 'tmi'; G.phase = 'vote'; G.deadline = Date.now() + 12000; G.totalMs = 20000; G.tmi = { idx: 0, list: [{ pid: 2, q: '남들은 별로라는데 나만 좋아하는 것은?', a: '비 오는 날 창문 열고 듣는 빗소리와 눅눅한 과자 조합', votes: { 1: 2, 3: 4 }, correct: 0, total: 0 }] }; });
await scene('full-tmi-reveal', (G) => { G.phase = 'reveal'; G.deadline = null; G.gains = { 1: 100, 5: 100 }; G.tmi.list[0].votes = { 1: 2, 3: 4, 4: 1, 5: 2, 6: 8, 7: 4, 8: 3 }; G.tmi.list[0].correct = 2; G.tmi.list[0].total = 7; });
await scene('full-lie-vote', (G) => { G.stage = 'lie'; G.phase = 'vote'; G.deadline = Date.now() + 25000; G.totalMs = 30000; G.lie = { idx: 0, list: [{ pid: 1, s: ['나는 번지점프를 두 번이나 해 봤고 또 하고 싶다고 생각한 적이 있다', '라면을 한 번에 5개 끓여 먹은 적이 있다', '고양이 세 마리와 강아지 한 마리와 함께 살고 있다'], lieAt: 1, votes: { 2: 1, 3: 0, 4: 0 }, fooled: 0, total: 0 }] }; });
await scene('full-lie-reveal', (G) => { G.phase = 'reveal'; G.deadline = null; G.lie.list[0].votes = { 2: 1, 3: 0, 4: 0, 5: 2, 6: 0, 7: 1, 8: 2 }; G.lie.list[0].fooled = 5; G.gains = { 1: 250, 2: 100, 7: 100 }; });
await scene('full-bye', (G) => { G.stage = null; G.phase = 'end'; G.deadline = null; });

console.log(bad ? `\n${tag}: 넘친 화면 ${bad}개` : `\n${tag}: 모든 화면 OK`);
await browser.close();
server.close();
process.exit(bad || process.exitCode ? 1 : 0);

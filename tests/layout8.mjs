// 8명 + 긴 글자일 때 TV 화면이 넘치지 않는지 확인하는 점검 스크립트.
// 실제 연결 없이 방장 화면에 가짜 상태를 넣고, 화면마다 넘침을 검사한 뒤 tests/out/ 에 스크린샷을 남긴다.
//   cd tests && node layout8.mjs            (기본 1920x1080)
//   SIZE=1366x768 node layout8.mjs          (다른 화면 크기)
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tests', 'out');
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
const page = await (await browser.newContext({ viewport: { width: size[0], height: size[1] } })).newPage();
page.on('pageerror', (e) => { console.log('pageerror:', e.message); process.exitCode = 1; });
await page.goto(`http://localhost:${PORT}/host.html?new=1`);
await page.waitForFunction(() => window.__hankyeon);
const names = ['가정동 불주먹', '한켠지기', '민지', '철수', '루돌프사슴코', '붕어빵 장인', '영희', '퇴근요정'];
const set = (fn, arg) => page.evaluate(fn, arg);
let bad = 0;

/** 8명을 넣는다: 7번째는 연결 끊김, 8번째는 아직 밸런스 질문을 고르는 중 */
const fill = () => set((names) => {
  const H = window.__hankyeon;
  const G = H.G;
  const pool = H.balancePool();
  G.players = names.map((name, i) => {
    const bal = {};
    pool.forEach((q, j) => { if (i !== 7 || j < 5) bal[q.a + '|' + q.b] = (i + j) % 3 ? 'a' : 'b'; });
    return { id: i + 1, key: 'k' + i, name, score: [1250, 1100, 1100, 980, 760, 640, 400, 150][i], connected: i !== 6, work: i % 3, bal,
      profile: { tmi: [], lies: { s: [], lie: 0 } } };
  });
  G.settings.work = true;
  H.render();
}, names);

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
  if (!ed.hidden) inside(document.documentElement, '.ed-box, .ed-box *', 'editor ');
  // 글자가 잘린 이름·제목이 있는지(말줄임 허용 요소는 제외)
  for (const el of document.querySelectorAll('.game-card b, .bal-card p, .q-title, .lobby-title, .menu-head h1, .bye h1')) {
    if (el.getBoundingClientRect().width && el.scrollWidth > el.clientWidth + 2) out.push('잘림 ' + el.className);
  }
  return [...new Set(out)].slice(0, 8);
});

async function scene(name, fn) {
  if (fn) await set(`(${fn.toString()})(window.__hankyeon.G, window.__hankyeon); window.__hankyeon.render();`);
  await page.waitForTimeout(700);
  const over = await overflow();
  if (over.length) bad++;
  console.log(`${tag} ${name.padEnd(22)} ${over.length ? '넘침: ' + over.join(', ') : 'OK'}`);
  await page.screenshot({ path: path.join(OUT, `8-${name}.png`) });
}
const feed = () => set(() => { for (const t of ['<b>민지</b> 크리스마스 리스', '<b>철수</b> 아까워요! 🤏', '✅ <b>가정동 불주먹</b> 정답! <em>+120</em>', '<b>퇴근요정</b> 산타 할아버지']) { const el = document.createElement('div'); el.className = 'fi'; el.innerHTML = t; document.querySelector('#dvFeed').appendChild(el); } });
const longBal = { a: '크리스마스 영화는 나 홀로 집에', b: '크리스마스 영화는 해리 포터', votes: { 1: 'a', 2: 'a', 3: 'b', 4: 'a', 5: 'b', 6: 'a', 7: 'a', 8: 'b' } };

// ───────── 크리스마스 파티 모드 ─────────
await fill();
await scene('xmas-lobby');
await page.click('#editBalanceBtn');
await scene('xmas-editor');
await page.fill('#edText', (await page.inputValue('#edText')) + '\n틀린 줄 하나\n또 틀린 줄\nA vs B vs C');
await scene('xmas-editor-error');
await set(() => { document.querySelector('#editor').hidden = true; });
await scene('xmas-menu', (G) => { G.phase = 'menu'; G.stage = null; G.played = true; G.round = 2; G.counts = { balance: 1, draw: 1 }; G.balShown = ['레드 와인|화이트 와인']; });
await scene('xmas-intro', (G) => { G.phase = 'intro'; G.stage = 'draw'; G.round = 3; });
await scene('xmas-balance-show', (G) => { G.stage = 'balance'; G.phase = 'show'; G.balance = { idx: 0, base: 4, total: 12, list: [{ a: '크리스마스 영화는 나 홀로 집에', b: '크리스마스 영화는 해리 포터', votes: {} }] }; });
await set(`window.__hankyeon.G.balance.list[0].votes = ${JSON.stringify(longBal.votes)};`);
await scene('xmas-balance-reveal', (G) => { G.phase = 'reveal'; });
await scene('xmas-balance-onesided', (G) => { G.balance.list[0] = { a: '예쁜 잔에 평범한 술', b: '종이컵에 비싼 술', votes: { 1: 'a', 2: 'a', 3: 'a', 4: 'a', 5: 'a', 6: 'a', 7: 'a', 8: 'a' } }; });
await set((G) => { const g = window.__hankyeon.G; g.stage = 'draw'; g.phase = 'drawing'; g.deadline = Date.now() + 30000; g.totalMs = 80000; g.draw = { order: [1, 2, 3, 4, 5, 6, 7, 8], lap: 0, pos: 2, results: [], turn: { drawer: 3, choices: [], word: '크리스마스 케이크', guessed: { 1: { pts: 120 }, 4: { pts: 90 } }, hintOn: true } }; g.gains = {}; window.__hankyeon.render(); });
await feed();
await scene('xmas-draw');
await scene('xmas-draw-reveal', (G) => { G.phase = 'reveal'; G.deadline = null; G.draw.turn.correct = 2; G.draw.turn.total = 6; G.draw.turn.drawerPts = 50; G.gains = { 1: 120, 4: 90, 3: 50 }; });
await scene('xmas-bye', (G) => { G.stage = null; G.phase = 'end'; G.deadline = null; });

// ───────── 전체 게임쇼 모드 ─────────
await set(() => { const g = window.__hankyeon.G; g.phase = 'lobby'; g.stage = null; g.played = false; g.counts = {}; g.balShown = []; g.gains = {}; window.__hankyeon.render(); });
await page.click('[data-act="mode"][data-v="full"]');
await fill();
await set(() => { window.__hankyeon.G.players[5].profile = null; window.__hankyeon.render(); }); // 한 명은 소개 쓰는 중
await scene('full-lobby');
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

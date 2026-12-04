// 8명 + 긴 글자일 때 TV 화면이 넘치지 않는지 눈으로 확인하기 위한 점검 스크립트.
// 실제 연결 없이 방장 화면에 가짜 상태를 넣고 tests/out/ 에 스크린샷을 남긴다.
//   cd tests && node layout8.mjs   (다른 터미널에서 저장소 루트에 `python3 -m http.server 8765` 실행 필요 없음: 자체 서버 사용)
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
const page = await (await browser.newContext({ viewport: { width: size[0], height: size[1] } })).newPage();
await page.goto(`http://localhost:${PORT}/host.html?new=1`);
await page.waitForFunction(() => window.__hankyeon);
const names = ['가정동 불주먹', '한켠지기', '민지', '철수', '루돌프사슴코', '붕어빵 장인', '영희', '퇴근요정'];
const set = (fn, arg) => page.evaluate(fn, arg);
await set((names) => {
  const G = window.__hankyeon.G;
  G.players = names.map((name, i) => ({ id: i + 1, key: 'k' + i, name, score: [1250, 1100, 1100, 980, 760, 640, 400, 150][i], connected: i !== 6, work: i % 3,
    profile: i === 7 ? null : { tmi: [], lies: { s: [], lie: 0 } } }));
  G.settings.work = true;
  window.__hankyeon.render();
}, names);
const shot = async (name) => { await page.waitForTimeout(1900); await page.screenshot({ path: path.join(OUT, `${name}.png`) }); };
await shot('8-lobby');

const scenes = {
  'balance-reveal': (G) => { G.stage = 'balance'; G.phase = 'reveal'; G.balance = { idx: 0, list: [{ a: '로또 1등인데 평생 비밀', b: '로또 3등인데 동네방네 자랑', votes: { 1: 'a', 2: 'a', 3: 'b', 4: 'a', 5: 'b', 6: 'a', 7: 'a', 8: 'b' } }] }; },
  'tmi-vote': (G) => { G.stage = 'tmi'; G.phase = 'vote'; G.deadline = Date.now() + 12000; G.totalMs = 20000; G.tmi = { idx: 0, list: [{ pid: 2, q: '남들은 별로라는데 나만 좋아하는 것은?', a: '비 오는 날 창문 열고 듣는 빗소리와 눅눅한 과자 조합', votes: { 1: 2, 3: 4 }, correct: 0, total: 0 }] }; },
  'tmi-reveal': (G) => { G.phase = 'reveal'; G.deadline = null; G.gains = { 1: 100, 5: 100 }; G.tmi.list[0].votes = { 1: 2, 3: 4, 4: 1, 5: 2, 6: 8, 7: 4, 8: 3 }; G.tmi.list[0].correct = 2; G.tmi.list[0].total = 7; },
  'lie-vote': (G) => { G.stage = 'lie'; G.phase = 'vote'; G.deadline = Date.now() + 25000; G.totalMs = 30000; G.lie = { idx: 0, list: [{ pid: 1, s: ['나는 번지점프를 두 번이나 해 봤고 또 하고 싶다고 생각한 적이 있다', '라면을 한 번에 5개 끓여 먹은 적이 있다', '고양이 세 마리와 강아지 한 마리와 함께 살고 있다'], lieAt: 1, votes: { 2: 1, 3: 0, 4: 0 }, fooled: 0, total: 0 }] }; },
  'lie-reveal': (G) => { G.phase = 'reveal'; G.deadline = null; G.lie.list[0].votes = { 2: 1, 3: 0, 4: 0, 5: 2, 6: 0, 7: 1, 8: 2 }; G.lie.list[0].fooled = 5; G.gains = { 1: 250, 2: 100, 7: 100 }; },
  'draw': (G) => { G.stage = 'draw'; G.phase = 'drawing'; G.deadline = Date.now() + 30000; G.totalMs = 80000; G.draw = { order: [1, 2, 3, 4, 5, 6, 7, 8], lap: 0, pos: 2, results: [], turn: { drawer: 3, choices: [], word: '다이어트는 내년부터', guessed: { 1: { pts: 120 }, 4: { pts: 90 } }, hintOn: true } }; G.gains = {}; },
  'end': (G) => { G.stage = null; G.phase = 'end'; G.deadline = null; G.awards = [
    { emoji: '🕵️', title: '오늘의 TMI왕', name: '가정동 불주먹', desc: '“비 오는 날 창문 열고 듣는 빗소리와 눅눅한 과자 조합”', sub: '남들은 별로라는데 나만 좋아하는 것은? · 맞힌 사람 0/7명' },
    { emoji: '🎭', title: '속임수 장인', name: '루돌프사슴코', desc: '6명을 감쪽같이 속였어요', sub: '거짓말: “라면을 한 번에 5개 끓여 먹은 적이 있다”' },
    { emoji: '🖍️', title: '오늘의 똥손상', name: '붕어빵 장인', desc: '“다이어트는 내년부터”', sub: '맞힌 사람 1/7명' },
    { emoji: '🚫', title: '회사 얘기 벌칙왕', name: '퇴근요정', desc: '회사 얘기 4번', sub: '' }]; },
};
for (const [name, fn] of Object.entries(scenes)) {
  await set(`(${fn.toString()})(window.__hankyeon.G); window.__hankyeon.render();`);
  if (name === 'draw') await set(() => { for (const t of ['<b>민지</b> 다이어리', '<b>철수</b> 아까워요! 🤏', '✅ <b>가정동 불주먹</b> 정답! <em>+120</em>', '<b>퇴근요정</b> 헬스장 등록']) { const el = document.createElement('div'); el.className = 'fi'; el.innerHTML = t; document.querySelector('#dvFeed').appendChild(el); } });
  await shot('8-' + name);
  // 넘침 검사: 본문 영역 밖으로 나간 요소가 있는지
  const over = await set(() => {
    const m = document.querySelector('#main').getBoundingClientRect();
    const bad = [];
    for (const el of document.querySelectorAll('#main section:not([hidden]) *')) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.bottom > m.bottom + 2 || r.right > m.right + 2 || r.top < m.top - 2)) bad.push(el.className || el.tagName);
    }
    const sb = document.querySelector('#side'); const side = sb.getBoundingClientRect();
    if (side.height && document.querySelector('#controls').getBoundingClientRect().bottom > side.bottom + 2) bad.push('side-controls');
    return [...new Set(bad)].slice(0, 8);
  });
  console.log(name, over.length ? '넘침: ' + over.join(', ') : 'OK');
}
await browser.close();
server.close();

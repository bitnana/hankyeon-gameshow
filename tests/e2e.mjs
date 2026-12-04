// 한켠 TMI 게임쇼 자동 테스트
// 방장(TV) 1 + 참가자(휴대폰 크기) 4명을 실제 브라우저로 띄워 0~5단계를 끝까지 돌린다.
// 실제 공개 PeerJS 서버로 연결하므로 인터넷이 필요하다.
//   cd tests && npm install && npm test
// 스크린샷은 ../docs/ 에 저장된다. (HEADED=1 로 실행하면 창이 보인다)
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = path.join(ROOT, 'docs');
const PORT = 8765;
const BASE = `http://localhost:${PORT}`;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };

const NAMES = ['민지', '철수', '영희', '한켠지기'];
const LIE_AT = [2, 0, 1, 2];
const results = [];
const problems = [];
let failed = 0;

function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
}
const step = (t) => console.log(`\n■ ${t}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve() {
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, BASE).pathname);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(PORT, () => r(server)));
}

function watch(page, label) {
  page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/PeerJS|peer-unavailable|Failed to load resource|ERR_/i.test(t)) return; // 재접속 시도 중 나오는 예상된 로그
    problems.push(`[${label}] console.error: ${t}`);
  });
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: !process.env.HEADED,
  args: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
});
const server = await serve();
fs.mkdirSync(DOCS, { recursive: true });

const shot = async (page, name) => { await sleep(450); await page.screenshot({ path: path.join(DOCS, name + '.png') }); }; // 등장 애니메이션이 끝난 뒤 찍는다

async function newPhone(label) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  const page = await ctx.newPage();
  watch(page, label);
  return { ctx, page };
}

try {
  // ───────── 0. 로비 ─────────
  step('0. 로비: 방 만들기, 입장, 소개 작성');
  const hostCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'ko-KR' });
  const host = await hostCtx.newPage();
  watch(host, 'TV');
  host.on('dialog', (d) => d.accept());
  await host.goto(`${BASE}/host.html?new=1`);
  await host.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code));
  const G = () => host.evaluate(() => JSON.parse(JSON.stringify(window.__hankyeon.G)));
  const waitHost = (fn, arg, timeout = 30000) => host.waitForFunction(fn, arg, { timeout });
  const waitPhase = (phase, stage) => waitHost(([ph, st]) => { const g = window.__hankyeon.G; return g.phase === ph && (!st || g.stage === st); }, [phase, stage]);
  // 방장 버튼은 연타 방지(0.35초)가 있어서, 사람처럼 잠깐 쉬었다 누른다.
  const next = async () => { await sleep(450); await host.click('[data-act="next"]'); };
  const code = (await G()).code;
  check('방 코드 4자리 생성', /^\d{4}$/.test(code), code);
  check('QR 코드 표시', (await host.locator('#qr svg path').getAttribute('d')).length > 500);
  check('참가 주소에 방 코드 포함', (await host.locator('#joinUrl').textContent()).includes(`play.html?room=${code}`));

  const phones = [];
  for (const [i, name] of NAMES.entries()) {
    const ph = await newPhone(name);
    await ph.page.goto(`${BASE}/play.html?room=${code}`);
    await ph.page.fill('#nameInput', name);
    if (i === 0) await shot(ph.page, '00-phone-join');
    await ph.page.click('#nameForm button');
    await ph.page.waitForSelector('.profile', { timeout: 30000 });
    phones.push({ name, ...ph });
  }
  check('참가자 4명 입장', (await G()).players.length === 4);
  await host.waitForSelector('.slot.writing');
  check('TV에 "작성 중" 표시', (await host.locator('.slot.writing').count()) === 4);

  // 질문 바꾸기 버튼
  {
    const p = phones[0].page;
    const before = await p.locator('.field-q span').first().textContent();
    await p.locator('[data-act="swap"]').first().click();
    const after = await p.locator('.field-q span').first().textContent();
    check('TMI 질문 바꾸기', before !== after, `${before} → ${after}`);
    await p.click('[data-act="submit-profile"]');
    check('빈 칸이 있으면 제출 막힘', await p.locator('#profileErr').isVisible());
  }

  async function fillProfile(ph, i) {
    const p = ph.page;
    for (let k = 0; k < 5; k++) await p.fill(`[data-tmi="${k}"]`, `${ph.name}의 답 ${k + 1}`);
    const lieAt = LIE_AT[i];
    let t = 0;
    for (let k = 0; k < 3; k++) await p.fill(`[data-lie="${k}"]`, k === lieAt ? `${ph.name}의 거짓말` : `${ph.name}의 진실 ${++t}`);
    await p.check(`input[name="lie"][value="${lieAt}"]`);
  }
  for (const [i, ph] of phones.entries()) {
    await fillProfile(ph, i);
    if (i === 0) {
      await ph.page.evaluate(() => window.scrollTo(0, 0));
      await shot(ph.page, '00-phone-profile-1');
      await ph.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await shot(ph.page, '00-phone-profile-2');
    }
    if (i === 3) { await sleep(300); await shot(host, '00-tv-lobby'); } // 3명 준비 완료 + 1명 작성 중
    await ph.page.click('[data-act="submit-profile"]');
    await ph.page.waitForSelector('[data-act="edit"]');
  }
  await waitHost(() => window.__hankyeon.G.players.every((p) => p.profile));
  check('4명 모두 소개 작성 완료(TV 표시)', (await host.locator('.slot.ready').count()) === 4);
  await shot(phones[0].page, '00-phone-ready');

  // 최대 인원: 5~8번째는 들어오고 9번째는 거절
  {
    const extra = [];
    for (let i = 5; i <= 9; i++) {
      const ph = await newPhone('extra' + i);
      await ph.page.goto(`${BASE}/play.html?room=${code}`);
      await ph.page.fill('#nameInput', `손님${i}`);
      await ph.page.click('#nameForm button');
      extra.push(ph);
      if (i <= 8) await ph.page.waitForSelector('.profile', { timeout: 30000 });
    }
    await extra[4].page.waitForSelector('.err', { timeout: 30000 });
    check('9번째 참가자는 "꽉 찼어요"로 거절', (await extra[4].page.locator('.err').textContent()).includes('꽉 찼'));
    check('TV 참가자 8/8', (await host.locator('#playerCount').textContent()) === '8/8');
    for (const ph of extra) await ph.ctx.close();
    await waitHost(() => window.__hankyeon.G.players.length === 4, null, 40000);
    check('소개를 안 쓰고 나간 손님은 로비에서 자동 정리', (await G()).players.length === 4);
  }

  // 설정 바꾸기: 밸런스 3개, 회사 얘기 카운터 켜기
  await host.click(`[data-act="set"][data-k="balanceCount"][data-v='3']`);
  await host.click(`[data-act="set"][data-k="work"][data-v='true']`);
  check('설정 변경 반영', (await G()).settings.balanceCount === 3 && (await G()).settings.work === true);

  const expected = Object.fromEntries(NAMES.map((n) => [n, 0]));
  const idOf = async (name) => (await G()).players.find((p) => p.name === name).id;
  const ids = {};
  for (const n of NAMES) ids[n] = await idOf(n);
  const phoneById = (id) => phones.find((ph) => ids[ph.name] === id);
  const scoresMatch = async (label) => {
    const g = await G();
    const actual = Object.fromEntries(g.players.map((p) => [p.name, p.score]));
    check(`${label}: 점수가 예상과 일치`, NAMES.every((n) => actual[n] === expected[n]), JSON.stringify(actual));
  };

  // ───────── 1. 밸런스 게임 ─────────
  step('1. 밸런스 게임');
  await host.click('#startBtn');
  await waitPhase('intro', 'balance');
  await phones[0].page.waitForSelector('.stage-no');
  await shot(host, '01-tv-balance-intro');
  await shot(phones[0].page, '01-phone-balance-intro');
  await host.keyboard.press('Space'); // 스페이스바로 진행
  for (let q = 0; q < 3; q++) {
    await waitPhase('vote', 'balance');
    for (const ph of phones) await ph.page.waitForSelector('[data-act="vote"]:not([disabled])');
    if (q === 0) { await shot(host, '01-tv-balance-vote'); await shot(phones[0].page, '01-phone-balance-vote'); }
    const picks = q === 1 ? ['a', 'a', 'b'] : ['a', 'a', 'a', 'b']; // 두 번째 질문은 1명이 안 고름 → 방장이 마감
    for (const [i, v] of picks.entries()) await phones[i].page.click(`[data-act="vote"][data-v="${v}"]`);
    if (q === 1) {
      await waitHost(() => Object.keys(window.__hankyeon.G.balance.list[1].votes).length === 3);
      check('밸런스: 응답 수 표시', (await host.locator('[data-bind="count"]').textContent()) === '응답 3/4명');
      await next();
    }
    await waitPhase('reveal', 'balance');
    const g = await G();
    const votes = Object.values(g.balance.list[q].votes);
    check(`밸런스 Q${q + 1}: 투표 집계`, votes.filter((v) => v === 'a').length === 2 + (q !== 1) && votes.filter((v) => v === 'b').length === 1);
    if (q === 0) {
      const pcts = await host.locator('.bal-pct').allTextContents();
      check('밸런스: 비율 표시 75% / 25%', pcts.join(',') === '75%,25%', pcts.join(','));
      const aNames = await host.locator('.bal-card.a .chip').allTextContents();
      check('밸런스: 어느 쪽인지 이름 공개', aNames.join(',') === '민지,철수,영희', aNames.join(','));
      await phones[3].page.waitForSelector('.bar.mine');
      await sleep(700);
      await shot(host, '01-tv-balance-result');
      await shot(phones[3].page, '01-phone-balance-result');
    }
    await next();
  }
  await waitPhase('intro', 'tmi');
  await scoresMatch('밸런스(점수 없음)');

  // ───────── 2. 이 TMI, 누구게? ─────────
  step('2. 이 TMI, 누구게?');
  await shot(host, '02-tv-tmi-intro');
  await next();
  await waitPhase('vote', 'tmi');
  {
    const g = await G();
    const authors = g.tmi.list.map((x) => x.pid);
    const counts = Object.values(ids).map((id) => authors.filter((a) => a === id).length);
    check('TMI: 한 사람당 2개씩 고르게 출제', g.tmi.list.length === 8 && counts.every((c) => c === 2), counts.join(','));
    check('TMI: 같은 사람이 연달아 나오지 않음', authors.every((a, i) => i === 0 || a !== authors[i - 1]), authors.join(','));
  }
  const tmiTotal = 8;
  for (let q = 0; q < tmiTotal; q++) {
    await waitHost((n) => { const g = window.__hankyeon.G; return g.phase === 'vote' && g.stage === 'tmi' && g.tmi.idx === n; }, q);
    const g = await G();
    const it = g.tmi.list[q];
    const author = phoneById(it.pid);
    const voters = phones.filter((ph) => ph !== author);
    // (테스트용 답에는 이름이 들어 있으므로 답 글자를 뺀 나머지 화면에서 이름을 찾는다)
    const tvText = (await host.locator('#dynView').textContent()).replace(it.a, '');
    check(`TMI ${q + 1}: TV에 답만 보이고 작성자는 숨김`, (await host.locator('.tmi-a').textContent()).includes(it.a) && !tvText.includes(author.name) && (await host.locator('.tmi-author').count()) === 0);
    await author.page.waitForSelector('[data-act="decoy"]');
    for (const v of voters) await v.page.waitForSelector('[data-act="vote"]:not([disabled])');
    if (q === 0) {
      await shot(host, '02-tv-tmi-vote');
      await shot(voters[0].page, '02-phone-tmi-vote');
      await author.page.locator('[data-act="decoy"]').first().click();
      await author.page.waitForSelector('.done-note');
      await shot(author.page, '02-phone-tmi-author');
      check('TMI: 주인공 휴대폰은 "고르는 척" 화면(투표 반영 안 됨)', Object.keys((await G()).tmi.list[0].votes).length === 0);
      check('TMI: 점수판에 개인별 응답 표시 숨김', (await host.locator('#scoreboard .mk').count()) === 0);
    }

    // 3번째 문제 공개 전에 참가자 1명이 새로고침해도 이어지는지 확인
    if (q === 2) {
      const ph = voters[2];
      const before = (await G()).players.find((p) => p.name === ph.name).score;
      await ph.page.reload();
      await ph.page.waitForSelector('[data-act="vote"]:not([disabled])', { timeout: 30000 });
      const top = await ph.page.locator('#topScore').textContent();
      check('참가자 새로고침 → 이름 다시 묻지 않고 점수 이어받음', top.startsWith(`${before}점`), top);
    }

    // 첫 번째 투표자만 정답, 나머지는 일부러 오답
    for (const [i, v] of voters.entries()) {
      const wrong = Object.values(ids).find((id) => id !== it.pid && id !== ids[v.name]);
      const target = i === 0 ? it.pid : wrong;
      await v.page.click(`[data-act="vote"][data-v="${target}"]`);
    }
    expected[voters[0].name] += 100;
    await waitHost((n) => { const g2 = window.__hankyeon.G; return g2.phase === 'reveal' && g2.tmi.idx === n; }, q);
    check(`TMI ${q + 1}: 공개 시 작성자 이름 크게`, (await host.locator('.tmi-author b').textContent()) === author.name);
    if (q === 0) {
      await voters[0].page.waitForSelector('.gain');
      await sleep(700);
      await shot(host, '02-tv-tmi-reveal');
      await shot(voters[0].page, '02-phone-tmi-reveal');
    }

    // 5번째 문제 공개 화면에서 TV를 새로고침해도 그대로 이어지는지 확인
    if (q === 4) {
      await host.reload();
      await waitHost(() => window.__hankyeon && window.__hankyeon.G.phase === 'reveal');
      await waitHost(() => window.__hankyeon.G.players.filter((p) => p.connected).length === 4, null, 60000);
      const g3 = await G();
      check('TV 새로고침(공개 화면) → 같은 방 코드·점수·진행 그대로, 참가자 자동 재접속', g3.code === code && g3.tmi.idx === 4 && g3.players.every((p) => p.connected));
    }
    await next();
  }
  await waitPhase('intro', 'lie');
  await scoresMatch('TMI');

  // ───────── 3. 두 개의 진실, 하나의 거짓말 ─────────
  step('3. 두 개의 진실, 하나의 거짓말');
  await shot(host, '03-tv-lie-intro');
  await next();
  for (let q = 0; q < 4; q++) {
    await waitHost((n) => { const g = window.__hankyeon.G; return g.phase === 'vote' && g.stage === 'lie' && g.lie.idx === n; }, q);
    let g = await G();
    const it = g.lie.list[q];
    let author = phoneById(it.pid);
    check(`거짓말 ${q + 1}: 표시된 거짓 위치가 작성자가 고른 문장`, it.s[it.lieAt] === `${author.name}의 거짓말`, it.s.join(' / '));

    // 2번째 문제: 투표 중에 TV 새로고침 → "이어서 하기" 화면 → 같은 문제 다시
    if (q === 1) {
      await host.reload();
      await waitHost(() => window.__hankyeon && window.__hankyeon.G.phase === 'resume');
      await waitHost(() => window.__hankyeon.G.players.filter((p) => p.connected).length === 4, null, 60000);
      await shot(host, '03-tv-resume');
      await next();
      await waitHost(() => { const g2 = window.__hankyeon.G; return g2.phase === 'vote' && g2.stage === 'lie' && g2.lie.idx === 1; });
      check('TV 새로고침(투표 중) → 이어서 하기로 같은 문제 재개', true);
    }

    // 3번째 문제: 한 명이 브라우저를 닫고, 새 브라우저에서 같은 이름으로 다시 입장
    if (q === 2) {
      const victim = phones.find((ph) => ph !== author);
      const before = (await G()).players.find((p) => p.name === victim.name).score;
      await victim.ctx.close();
      await waitHost((n) => !window.__hankyeon.G.players.find((p) => p.name === n).connected, victim.name, 40000);
      check('연결 끊김이 TV 점수판에 표시', (await host.locator('#scoreboard li.off').count()) === 1);
      const fresh = await newPhone(victim.name + '(재입장)');
      await fresh.page.goto(`${BASE}/play.html?room=${code}`);
      await fresh.page.fill('#nameInput', victim.name);
      await fresh.page.click('#nameForm button');
      await fresh.page.waitForSelector('[data-act="vote"]:not([disabled])', { timeout: 30000 });
      const top = await fresh.page.locator('#topScore').textContent();
      check('같은 이름으로 재입장 → 점수·소개 이어받음(다시 쓰지 않음)', top.startsWith(`${before}점`) && (await G()).players.length === 4, top);
      victim.ctx = fresh.ctx;
      victim.page = fresh.page;
    }

    const voters = phones.filter((ph) => ph !== author);
    await author.page.waitForSelector('.choice.static');
    for (const v of voters) await v.page.waitForSelector('[data-act="vote"]:not([disabled])');
    if (q === 0) {
      await shot(host, '03-tv-lie-vote');
      await shot(voters[0].page, '03-phone-lie-vote');
      await shot(author.page, '03-phone-lie-author');
    }
    // 첫 번째 투표자만 거짓을 맞히고, 나머지 2명은 속는다
    for (const [i, v] of voters.entries()) {
      const pick = i === 0 ? it.lieAt : (it.lieAt + 1) % 3;
      await v.page.click(`[data-act="vote"][data-v="${pick}"]`);
    }
    expected[voters[0].name] += 100;
    expected[author.name] += 100; // 2명 속임 × 50
    await waitHost((n) => { const g2 = window.__hankyeon.G; return g2.phase === 'reveal' && g2.lie.idx === n; }, q);
    check(`거짓말 ${q + 1}: 거짓 문장 강조 + 속인 수`, (await host.locator('.lie-item.is-lie p').textContent()) === `${author.name}의 거짓말` && (await G()).lie.list[q].fooled === 2);
    if (q === 0) {
      await author.page.waitForSelector('.gain');
      await sleep(700);
      await shot(host, '03-tv-lie-reveal');
      await shot(author.page, '03-phone-lie-reveal');
    }
    await next();
  }
  await waitPhase('intro', 'draw');
  await scoresMatch('진실·거짓');

  // 회사 얘기 카운터
  await host.locator('#workCounter [data-act="work"]').first().click();
  await host.locator('#workCounter [data-act="work"]').first().click();
  check('회사 얘기 카운터 +1씩 증가', (await G()).players[0].work === 2);

  // ───────── 4. 보너스: 캐치마인드 ─────────
  step('4. 보너스: 캐치마인드');
  await shot(host, '04-tv-draw-intro');
  await next();
  const inkOnTv = () => host.evaluate(() => {
    const c = document.querySelector('#board');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 235) n++;
    return n;
  });
  for (let turn = 0; turn < 4; turn++) {
    await waitHost((n) => { const g = window.__hankyeon.G; return g.phase === 'pick' && g.stage === 'draw' && g.draw.pos === n; }, turn);
    let g = await G();
    const drawer = phoneById(g.draw.turn.drawer);
    const guessers = phones.filter((ph) => ph !== drawer);
    await drawer.page.waitForSelector('[data-act="pick"]');
    check(`그림 ${turn + 1}: 제시어 3개는 그리는 사람 휴대폰에만`, (await drawer.page.locator('[data-act="pick"]').count()) === 3 && (await guessers[0].page.locator('[data-act="pick"]').count()) === 0);
    if (turn === 0) { await shot(host, '04-tv-draw-pick'); await shot(drawer.page, '04-phone-draw-pick'); }
    await drawer.page.locator('[data-act="pick"]').nth(1).click();
    await waitPhase('drawing', 'draw');
    g = await G();
    const word = g.draw.turn.word;
    check(`그림 ${turn + 1}: 고른 제시어가 정답으로 설정`, word === g.draw.turn.choices[1], word);
    await drawer.page.waitForSelector('#pad');
    check(`그림 ${turn + 1}: TV에는 제시어 대신 글자 수만`, !(await host.locator('#drawView').textContent()).includes(word));

    // 그리기: 마우스 포인터로 집 모양
    const box = await drawer.page.locator('#pad').boundingBox();
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    const line = async (pts) => {
      await drawer.page.mouse.move(...at(...pts[0]));
      await drawer.page.mouse.down();
      for (const p of pts.slice(1)) await drawer.page.mouse.move(...at(...p), { steps: 6 });
      await drawer.page.mouse.up();
    };
    await line([[0.25, 0.5], [0.25, 0.85], [0.75, 0.85], [0.75, 0.5], [0.25, 0.5]]);
    await drawer.page.click('[data-act="color"][data-i="1"]');
    await drawer.page.click('[data-act="width"][data-i="1"]');
    await line([[0.2, 0.5], [0.5, 0.2], [0.8, 0.5]]);
    await sleep(400);
    const ink1 = await inkOnTv();
    check(`그림 ${turn + 1}: 휴대폰 획이 TV에 실시간 반영`, ink1 > 300, `픽셀 표본 ${ink1}`);

    if (turn === 0) {
      // 도구 확인: 되돌리기, 지우개, 전체 지우기(두 번 눌러야), 터치로 그릴 때 스크롤 안 됨
      await drawer.page.click('[data-act="undo"]');
      await sleep(300);
      const ink2 = await inkOnTv();
      check('되돌리기: 마지막 획이 TV에서도 사라짐', ink2 < ink1, `${ink1} → ${ink2}`);
      await drawer.page.click('[data-act="eraser"]');
      await line([[0.25, 0.85], [0.75, 0.85]]);
      await sleep(300);
      const ink3 = await inkOnTv();
      check('지우개: TV 그림이 지워짐', ink3 < ink2, `${ink2} → ${ink3}`);
      await drawer.page.click('[data-act="clear"]');
      await sleep(200);
      check('전체 지우기: 한 번만 누르면 안 지워짐', (await inkOnTv()) === ink3);
      await drawer.page.click('[data-act="clear"]');
      await sleep(300);
      check('전체 지우기: 두 번 누르면 TV도 빈 화면', (await inkOnTv()) === 0);

      await drawer.page.click('[data-act="color"][data-i="0"]'); // 지우개 끄고 검정으로
      const cdp = await drawer.ctx.newCDPSession(drawer.page);
      const tp = (fx, fy) => { const [x, y] = at(fx, fy); return [{ x, y }]; };
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(0.5, 0.2) });
      for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(0.5, 0.2 + k * 0.06) });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(300);
      const scrolled = await drawer.page.evaluate(() => window.scrollY + document.scrollingElement.scrollTop + (window.visualViewport ? window.visualViewport.scale - 1 : 0));
      check('손가락(터치)으로 세로로 그어도 화면이 스크롤·확대되지 않고 획이 그려짐', scrolled === 0 && (await inkOnTv()) > 20, `scroll=${scrolled}`);
      await drawer.page.click('[data-act="color"][data-i="4"]');
      await line([[0.25, 0.5], [0.25, 0.85], [0.75, 0.85], [0.75, 0.5], [0.25, 0.5]]);
      await drawer.page.click('[data-act="color"][data-i="1"]');
      await line([[0.2, 0.5], [0.5, 0.2], [0.8, 0.5]]);
      await drawer.page.click('[data-act="color"][data-i="3"]');
      await drawer.page.click('[data-act="width"][data-i="0"]');
      await line([[0.45, 0.85], [0.45, 0.65], [0.58, 0.65], [0.58, 0.85]]);
    }

    for (const gph of guessers) await gph.page.waitForSelector('#guessInput');
    const guess = async (ph, text) => { await ph.page.fill('#guessInput', text); await ph.page.press('#guessInput', 'Enter'); };
    // 오답 → TV에 흘러감
    await guess(guessers[0], '전혀다른답');
    await host.waitForSelector('.fi:has-text("전혀다른답")');
    check(`그림 ${turn + 1}: 틀린 답이 TV에 표시`, true);
    // 아까운 답 → TV에는 가려서 표시
    const near = [...word.replace(/ /g, '')].slice(0, -1).join('') + '훗';
    await guess(guessers[1], near);
    await host.waitForSelector('.fi.close');
    check(`그림 ${turn + 1}: 거의 맞힌 답은 TV에 가려서 표시`, !(await host.locator('#dvFeed').textContent()).includes(near));
    await guessers[1].page.waitForSelector('.log-item.close');
    if (turn === 0) {
      await sleep(300);
      await shot(host, '04-tv-draw-drawing');
      await shot(drawer.page, '04-phone-draw-pad');
      await shot(guessers[1].page, '04-phone-draw-guess');
    }
    // 정답: 띄어쓰기를 빼고 입력해도 인정
    await guess(guessers[0], word.replace(/ /g, ''));
    await guessers[0].page.waitForSelector('.gain');
    await guess(guessers[1], word);
    await guessers[1].page.waitForSelector('.gain');
    if (turn === 0) await shot(guessers[0].page, '04-phone-draw-correct');
    if (turn % 2 === 0) {
      // 한 명은 못 맞힘 → 방장이 마감
      await sleep(300);
      await next();
    } else {
      await guess(guessers[2], word);
    }
    await waitPhase('reveal', 'draw');
    g = await G();
    const t = g.draw.turn;
    const nCorrect = turn % 2 === 0 ? 2 : 3;
    const pts = Object.values(t.guessed).map((x) => x.pts);
    check(`그림 ${turn + 1}: 맞힌 사람 ${nCorrect}/3, 빨리 맞힐수록 높은 점수(50~150)`, t.correct === nCorrect && t.total === 3 && pts.every((x) => x >= 50 && x <= 150) && pts[0] >= pts[pts.length - 1], pts.join(','));
    check(`그림 ${turn + 1}: 그린 사람 점수 = 150 × 맞힌 비율`, t.drawerPts === Math.round((150 * nCorrect) / 3), String(t.drawerPts));
    for (const ph of phones) expected[ph.name] += g.gains[ids[ph.name]] || 0;
    check(`그림 ${turn + 1}: 공개 화면에 정답 표시`, (await host.locator('#dvBanner').textContent()).includes(word));
    if (turn === 0) {
      await drawer.page.waitForSelector('.gain');
      await sleep(400);
      await shot(host, '04-tv-draw-reveal');
      await shot(drawer.page, '04-phone-draw-reveal');
    }
    await next();
  }
  await waitPhase('end');
  await scoresMatch('캐치마인드');

  // ───────── 5. 시상 ─────────
  step('5. 시상 화면');
  {
    const g = await G();
    const titles = g.awards.map((a) => a.title);
    check('시상: TMI왕·속임수 장인·똥손상(+회사 얘기 벌칙왕)', ['오늘의 TMI왕', '속임수 장인', '오늘의 똥손상', '회사 얘기 벌칙왕'].every((t) => titles.includes(t)), titles.join(', '));
    const tmiKing = g.awards.find((a) => a.title === '오늘의 TMI왕');
    const worst = [...g.tmi.list].sort((x, y) => x.correct / x.total - y.correct / y.total)[0];
    check('TMI왕 = 가장 적게 맞힌 답의 주인', tmiKing.name === g.players.find((p) => p.id === worst.pid).name, `${tmiKing.name} ${tmiKing.sub}`);
    const poo = g.awards.find((a) => a.title === '오늘의 똥손상');
    const worstDraw = [...g.draw.results].sort((x, y) => x.correct / x.total - y.correct / y.total)[0];
    check('똥손상 = 맞힌 사람이 가장 적은 그림의 주인', poo.name === g.players.find((p) => p.id === worstDraw.pid).name && poo.sub === '맞힌 사람 2/3명', `${poo.name} ${poo.desc} ${poo.sub}`);
    const rankNames = await host.locator('.rank .rank-name').allTextContents();
    const sorted = [...g.players].sort((a, b) => b.score - a.score).map((p) => p.name);
    check('순위표가 총점 순서', rankNames.join(',') === sorted.join(','), rankNames.map((n) => `${n}:${expected[n]}`).join(' '));
    await phones[0].page.waitForSelector('.end .rank');
    await sleep(2200);
    await shot(host, '05-tv-awards');
    await shot(phones[0].page, '05-phone-end');
  }

  // 한 판 더: 로비로 돌아가고 점수 초기화, 참가자·소개 유지
  await host.click('[data-act="again"]');
  await waitPhase('lobby');
  {
    const g = await G();
    check('한 판 더 → 로비, 점수 0, 참가자·소개 유지', g.players.length === 4 && g.players.every((p) => p.score === 0 && p.profile));
  }

  // 단계 건너뛰기
  await host.click('#startBtn');
  await waitPhase('intro', 'balance');
  await host.click('[data-act="skip"]');
  await waitPhase('intro', 'tmi');
  await host.click('[data-act="skip"]');
  await waitPhase('intro', 'lie');
  await host.click('[data-act="skip"]');
  await waitPhase('intro', 'draw');
  await next();
  await waitPhase('pick', 'draw');
  await host.click('[data-act="skip"]'); // 진행 중 건너뛰기(확인 창 자동 수락)
  await waitPhase('end');
  check('단계별 건너뛰기(안내 화면·진행 중 모두)', true);
} catch (err) {
  failed++;
  console.error('\n테스트 중단:', err);
} finally {
  console.log('\n──────── 결과 ────────');
  console.log(`통과 ${results.filter((r) => r.ok).length} / 실패 ${results.filter((r) => !r.ok).length}${failed > results.filter((r) => !r.ok).length ? ' (+중단 1)' : ''}`);
  if (problems.length) {
    console.log(`브라우저 콘솔 오류 ${problems.length}건:`);
    for (const p of [...new Set(problems)]) console.log('  - ' + p);
  } else console.log('브라우저 콘솔 오류 없음');
  await browser.close();
  server.close();
  process.exit(failed || problems.length ? 1 : 0);
}

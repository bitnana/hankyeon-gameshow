// 초성 힌트 없앰 + 캐치마인드 도중 TV 새로고침 확인: TV 1 + 휴대폰 2(크롬 직접 연결, WebKit iPhone 예비 통로)
//   cd tests && node nohint-reload.mjs [사이트 주소]
// 1) 예전 저장값처럼 초성 힌트가 켜져 있어도 15초 아래에서 초성이 TV·휴대폰에 안 나오는지
// 2) 정답 공개 화면에서 TV를 새로고침해도 방 코드·점수·순서·차례가 그대로이고 휴대폰이 저절로 다시 붙는지
// 3) 그리는 도중 새로고침하면 '이어서 하기'로 같은 사람 차례부터 다시 시작하는지(점수 유지)
import { chromium, webkit, devices } from 'playwright-core';
import { ADMIN_PASSWORD, sleep, answerBalance, fillTastes } from './lib.mjs';

const SITE = (process.argv[2] || 'https://bitnana.github.io/hankyeon-gameshow/').replace(/\/?$/, '/');
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const NO_P2P = () => {
  const O = window.RTCPeerConnection;
  window.RTCPeerConnection = function (cfg) { return new O({ ...(cfg || {}), iceTransportPolicy: 'relay' }); };
  window.RTCPeerConnection.prototype = O.prototype;
};
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const hasChosung = (s) => [...s].some((c) => CHO.includes(c));
const errors = [];
const watch = (page, label) => page.on('pageerror', (e) => errors.push(`[${label}] ${e.message}`));

const chrome = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
const wk = await webkit.launch({ headless: true });
const hctx = await chrome.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'ko-KR' });
const host = await hctx.newPage();
watch(host, 'TV');
host.on('dialog', (d) => d.accept());
await host.goto(`${SITE}host.html?new=1`);
await host.waitForSelector('#gateInput');
await host.fill('#gateInput', ADMIN_PASSWORD);
await host.press('#gateInput', 'Enter');
await host.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code), null, { timeout: 30000 });
const code = await host.evaluate(() => window.__hankyeon.G.code);
console.log(`■ ${SITE} · 방 ${code}`);
check('로비 설정에 초성 힌트 칸 없음', (await host.locator('[data-k="hint"]').count()) === 0);
await sleep(1500);

const actx = await chrome.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
const a = await actx.newPage();
watch(a, '크롬폰');
const bctx = await wk.newContext({ ...devices['iPhone 14'], locale: 'ko-KR' });
await bctx.addInitScript(NO_P2P);
const b = await bctx.newPage();
watch(b, '사과폰');
const phones = { 크롬폰: a, 사과폰: b };
for (const [page, name, tastes] of [[a, '크롬폰', ['산책', '라면', '재즈']], [b, '사과폰', ['겨울 바다', '떡볶이', '발라드']]]) {
  await page.goto(`${SITE}play.html?room=${code}`);
  await page.fill('#nameInput', name);
  await page.click('#nameForm button');
  await fillTastes(page, tastes);
}
await answerBalance(a, () => 'a', 17);
await answerBalance(b, (i) => (i % 2 ? 'a' : 'b'), 17);
await sleep(1500);
const via = async (page) => page.evaluate(() => window.__hkConn());
console.log(`  연결: 크롬폰 ${await via(a)}, 사과폰 ${await via(b)}`);

const G = () => host.evaluate(() => JSON.parse(JSON.stringify(window.__hankyeon.G)));
const waitHost = (fn, arg, timeout = 30000) => host.waitForFunction(fn, arg, { timeout });
const waitPhase = (phase) => waitHost((ph) => window.__hankyeon.G.phase === ph, phase);
const next = async () => { await sleep(450); await host.click('[data-act="next"]'); };
const allOn = () => waitHost(() => window.__hankyeon.G.players.length === 2 && window.__hankyeon.G.players.every((p) => p.connected), null, 60000);
const tvHint = () => host.evaluate(() => ({ hint: document.querySelector('#dvHint').textContent.replace(/\s/g, ''), label: document.querySelector('#dvHintLabel').textContent }));

// 예전 저장값처럼 초성 힌트 설정을 켜 둔다
await host.evaluate(() => { window.__hankyeon.G.settings.hint = true; window.__hankyeon.sync(); });
await host.click('#startBtn'); // 로비 → 게임 고르기
await waitPhase('menu');
await host.click('[data-act="game"][data-v="draw"]');
await waitPhase('intro');
await next();
await waitPhase('pick');

/** 한 차례: 제시어 고르기 → 15초 아래로 → 초성이 안 나오는지 본다. 그리는 중 상태로 돌려준다. */
async function turnNoHint(label) {
  const g0 = await G();
  const drawerName = g0.players.find((p) => p.id === g0.draw.turn.drawer).name;
  const drawer = phones[drawerName];
  const guesser = drawer === a ? b : a;
  await drawer.waitForSelector('[data-act="pick"]', { timeout: 20000 });
  await drawer.locator('[data-act="pick"]').first().click();
  await waitPhase('drawing');
  // 예전 저장값·문제별 값이 켜져 있는 최악의 경우를 만든다
  await host.evaluate(() => { const g = window.__hankyeon.G; g.settings.hint = true; g.draw.turn.hintOk = true; g.deadline = Date.now() + 14000; });
  await sleep(2500);
  const g = await G();
  const word = g.draw.turn.word;
  const tv = await tvHint();
  const rem = await host.evaluate(() => window.__hankyeon.G.deadline - Date.now());
  const ph = await guesser.evaluate(() => { const el = document.querySelector('.hint'); return el ? { text: el.textContent.replace(/\s/g, ''), small: !!el.querySelector('small') } : null; });
  check(`${label}: ${Math.round(rem / 1000)}초 남음, TV에 초성 없음`, rem < 15000 && !g.draw.turn.hintOn && !tv.label.includes('초성') && !hasChosung(tv.hint), `제시어 "${word}" · TV 칸 "${tv.hint}" · ${tv.label}`);
  check(`${label}: 휴대폰(${drawer === a ? '사과폰' : '크롬폰'})에도 초성 없음`, !!ph && !ph.small && !hasChosung(ph.text) && !(await guesser.locator('#app').textContent()).includes('초성'), ph ? `칸 "${ph.text}"` : '힌트 칸 없음');
  return { word, drawerName, guesser };
}

// ── 1번째 그림: 초성 안 나옴 → 맞히기 → 정답 공개까지
const t1 = await turnNoHint('1번째 그림');
await host.evaluate(() => { window.__hankyeon.G.deadline = Date.now() + 60000; });
await t1.guesser.fill('#guessInput', t1.word);
await t1.guesser.press('#guessInput', 'Enter');
await waitHost(() => Object.keys(window.__hankyeon.G.draw.turn.answers).length === 1);
if ((await G()).phase === 'drawing') await next();
await waitPhase('closed'); await next();
await waitPhase('answers'); await next();
await waitPhase('reveal');
await sleep(800);
const pick = (g) => ({ code: g.code, phase: g.phase, stage: g.stage, pos: g.draw.pos, order: g.draw.order, word: g.draw.turn.word, scores: g.players.map((p) => `${p.name}:${p.score}`), used: g.usedWords, bal: g.players.map((p) => Object.keys(p.bal).length) });
const before = pick(await G());
check('정답 공개 화면, 점수가 올라감', before.phase === 'reveal' && before.scores.some((s) => !s.endsWith(':0')), before.scores.join(' '));

console.log('■ 정답 공개 화면에서 TV 새로고침');
await host.reload();
await host.waitForFunction(() => window.__hankyeon && window.__hankyeon.G, null, { timeout: 30000 });
await allOn();
const after = pick(await G());
check('새로고침 뒤 방 코드·단계·차례·그리는 순서·점수·밸런스 답 그대로', JSON.stringify(after) === JSON.stringify(before), JSON.stringify(after));
check('새로고침 뒤 초성 설정이 꺼져 있음(예전 저장값 무시)', (await G()).settings.hint === false);
await sleep(1500);
check('휴대폰 둘 다 저절로 다시 붙음', (await via(a)) !== null && (await via(b)) !== null && await a.evaluate(() => document.querySelector('#net').hidden) && await b.evaluate(() => document.querySelector('#net').hidden), `크롬폰 ${await via(a)}, 사과폰 ${await via(b)}`);

// ── 2번째 그림: 새로고침 뒤에도 이어서 진행, 초성 안 나옴
await next();
await waitPhase('pick');
const g2 = await G();
check('다음 그림: 2번째 차례, 그리는 사람이 바뀜', g2.draw.pos === before.pos + 1 && g2.players.find((p) => p.id === g2.draw.turn.drawer).name !== t1.drawerName, `차례 ${g2.draw.pos + 1}/${g2.draw.order.length}`);
const t2 = await turnNoHint('2번째 그림(새로고침 뒤)');

console.log('■ 그리는 도중 TV 새로고침(권장하지 않는 때)');
const mid = pick(await G());
await host.reload();
await host.waitForFunction(() => window.__hankyeon && window.__hankyeon.G, null, { timeout: 30000 });
await allOn();
const g3 = await G();
check("그리는 도중 새로고침 → '이어서 하기' 화면, 점수·차례 그대로", g3.phase === 'resume' && g3.code === code && g3.draw.pos === mid.pos && JSON.stringify(g3.players.map((p) => `${p.name}:${p.score}`)) === JSON.stringify(mid.scores), g3.phase);
await next();
await waitPhase('pick');
const g4 = await G();
check('이어서 하기 → 같은 사람이 제시어를 다시 고름(그 그림만 다시)', g4.draw.pos === mid.pos && g4.players.find((p) => p.id === g4.draw.turn.drawer).name === t2.drawerName);
check('화면 오류 없음', errors.length === 0, errors.join(' | '));
await wk.close();
await chrome.close();
console.log(failed ? `\n실패 ${failed}건` : '\n모두 통과');
process.exit(failed ? 1 : 0);

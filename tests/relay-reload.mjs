// 예비 통로 + TV 새로고침 확인: 직접 연결 휴대폰 1대(크롬) + 직접 연결이 막힌 휴대폰 1대(WebKit, iPhone)
//   cd tests && node relay-reload.mjs [사이트 주소]
// 두 휴대폰이 취향·밸런스 답을 보낸 뒤 TV 화면을 새로고침해도 기록이 남고, 둘 다 저절로 다시 붙는지 본다.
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
await sleep(1500);

const actx = await chrome.newContext({ viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
const a = await actx.newPage();
watch(a, '크롬폰');
const bctx = await wk.newContext({ ...devices['iPhone 14'], locale: 'ko-KR' });
await bctx.addInitScript(NO_P2P);
const b = await bctx.newPage();
watch(b, '사과폰');

for (const [page, name, tastes] of [[a, '크롬폰', ['산책', '라면', '재즈']], [b, '사과폰', ['겨울 바다', '떡볶이', '발라드']]]) {
  await page.goto(`${SITE}play.html?room=${code}`);
  await page.fill('#nameInput', name);
  await page.click('#nameForm button');
  await fillTastes(page, tastes);
}
await answerBalance(a, () => 'a', 5);
await answerBalance(b, (i) => (i % 2 ? 'a' : 'b'), 17);
await sleep(1500);
const via = async (page) => page.evaluate(() => window.__hkConn());
check('크롬폰은 직접 연결', (await via(a)) === 'direct', await via(a));
check('사과폰(직접 연결 막힘)은 예비 통로', (await via(b)) === 'relay', await via(b));
const snap = () => host.evaluate(() => window.__hankyeon.G.players.map((p) => ({ name: p.name, on: p.connected, tastes: (p.tastes || []).join(','), bal: Object.keys(p.bal || {}).length, key: p.key })));
const before = await snap();
check('TV가 두 사람의 취향·밸런스 답을 받음', before.length === 2 && before[0].bal === 5 && before[1].bal === 17 && before.every((p) => p.on && p.tastes), JSON.stringify(before.map(({ key, ...r }) => r)));
check('사과폰은 입장 완료(대기 화면)', await b.evaluate(() => !document.querySelector('.balq') && !document.querySelector('#tasteForm')));

console.log('■ TV 화면 새로고침');
await host.reload();
await host.waitForFunction(() => window.__hankyeon && window.__hankyeon.G.players.length === 2 && window.__hankyeon.G.players.every((p) => p.connected), null, { timeout: 60000 });
const after = await snap();
check('새로고침 뒤에도 방 코드 그대로', (await host.evaluate(() => window.__hankyeon.G.code)) === code);
check('참가자 기록(이름·취향·밸런스 답·열쇠) 그대로', JSON.stringify(after.map(({ on, ...r }) => r)) === JSON.stringify(before.map(({ on, ...r }) => r)), JSON.stringify(after.map(({ key, ...r }) => r)));
await sleep(1500);
check('크롬폰 다시 붙음(직접 연결)', (await via(a)) === 'direct', await via(a));
check('사과폰 다시 붙음(예비 통로)', (await via(b)) === 'relay', await via(b));
// 새로고침 뒤에도 답이 오가는지: 크롬폰이 한 문제 더 고르고, 사과폰은 화면이 그대로인지
await answerBalance(a, () => 'b', 1);
await host.waitForFunction(() => Object.keys(window.__hankyeon.G.players[0].bal || {}).length === 6, null, { timeout: 15000 }).catch(() => {});
check('새로고침 뒤 크롬폰 답이 TV에 도착', (await snap())[0].bal === 6);
check('사과폰 화면에 끊김 안내 없음', await b.evaluate(() => document.querySelector('#net').hidden));
// 예비 통로로 붙은 휴대폰이 사라지면(탭 닫기) TV가 알아챈다
await b.close();
await host.waitForFunction(() => !window.__hankyeon.G.players.find((p) => p.name === '사과폰').connected, null, { timeout: 20000 }).catch(() => {});
check('사과폰이 닫히면 TV에서 접속 끊김으로 바뀜(기록은 남음)', await host.evaluate(() => { const p = window.__hankyeon.G.players.find((x) => x.name === '사과폰'); return !!p && !p.connected && Object.keys(p.bal).length === 17; }));
check('화면 오류 없음', errors.length === 0, errors.join(' | '));
await wk.close();
await chrome.close();
console.log(failed ? `\n실패 ${failed}건` : '\n모두 통과');
process.exit(failed ? 1 : 0);

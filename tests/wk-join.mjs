// 배포된 사이트에 WebKit(iPhone 에뮬레이션)으로 입장해 본다: 이름 → 취향 3개 → 밸런스 1/17
//   cd tests && node wk-join.mjs [사이트 주소] [chromium|webkit(방장 브라우저)]
import { chromium, webkit, devices } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ADMIN_PASSWORD, sleep } from './lib.mjs';

const SITE = (process.argv[2] || 'https://bitnana.github.io/hankyeon-gameshow/').replace(/\/?$/, '/');
const PHONE = process.argv[3] || 'webkit';
const BLOCK = process.argv[4] === 'block'; // 휴대폰의 직접 연결(WebRTC)을 막아 예비 통로로만 붙게 한다
const NO_P2P = () => {
  const O = window.RTCPeerConnection;
  window.RTCPeerConnection = function (cfg) { return new O({ ...(cfg || {}), iceTransportPolicy: 'relay' }); };
  window.RTCPeerConnection.prototype = O.prototype;
};
const OUT = path.join(ROOT, 'tests', 'out');
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 23), ...a);

const RTC_SPY = () => {
  const O = window.RTCPeerConnection;
  if (!O) { console.log('[spy] RTCPeerConnection 없음'); return; }
  window.RTCPeerConnection = function (...a) {
    const pc = new O(...a);
    console.log('[spy] new PC ' + JSON.stringify(a[0] && a[0].iceServers));
    pc.addEventListener('icecandidate', (e) => console.log('[spy] cand ' + (e.candidate ? e.candidate.candidate : 'END')));
    pc.addEventListener('iceconnectionstatechange', () => console.log('[spy] ice ' + pc.iceConnectionState));
    pc.addEventListener('connectionstatechange', () => console.log('[spy] conn ' + pc.connectionState));
    pc.addEventListener('icecandidateerror', (e) => console.log('[spy] canderr ' + e.errorCode + ' ' + e.url + ' ' + e.errorText));
    return pc;
  };
  window.RTCPeerConnection.prototype = O.prototype;
  window.addEventListener('error', (e) => console.log('[spy] error ' + e.message + ' @' + e.filename + ':' + e.lineno));
  window.addEventListener('unhandledrejection', (e) => console.log('[spy] unhandled ' + (e.reason && e.reason.message)));
};

const chrome = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
const hctx = await chrome.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'ko-KR' });
await hctx.addInitScript(RTC_SPY);
const host = await hctx.newPage();
host.on('console', (m) => { const t = m.text(); if (/spy|peer|Peer|error/i.test(t)) log('[host]', t); });
host.on('pageerror', (e) => log('[host] pageerror', e.message));
host.on('dialog', (d) => d.accept());
await host.goto(`${SITE}host.html?new=1`);
await host.waitForSelector('#gateInput');
await host.fill('#gateInput', ADMIN_PASSWORD);
await host.press('#gateInput', 'Enter');
await host.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code), null, { timeout: 30000 });
const code = await host.evaluate(() => window.__hankyeon.G.code);
log('방 코드', code);
await sleep(1500);

const wk = PHONE === 'webkit' ? await webkit.launch({ headless: true }) : await chromium.launch({ channel: 'chrome', headless: true });
const pctx = await wk.newContext(PHONE === 'webkit' ? { ...devices['iPhone 14'], locale: 'ko-KR' } : { viewport: { width: 390, height: 844 }, locale: 'ko-KR' });
if (BLOCK) await pctx.addInitScript(NO_P2P);
await pctx.addInitScript(RTC_SPY);
const ph = await pctx.newPage();
ph.on('console', (m) => { const t = m.text(); if (!/cand |preconnect/.test(t)) log('[iphone]', m.type(), t); });
ph.on('pageerror', (e) => log('[iphone] pageerror', e.message, e.stack || ''));
ph.on('requestfailed', (r) => log('[iphone] requestfailed', r.url(), r.failure() && r.failure().errorText));
ph.on('websocket', (ws) => { log('[iphone] ws', ws.url()); ws.on('close', () => log('[iphone] ws close')); ws.on('socketerror', (e) => log('[iphone] ws error', e)); });
await ph.goto(`${SITE}play.html?room=${code}`);
await ph.waitForSelector('#nameInput');
log('UA', await ph.evaluate(() => navigator.userAgent));
log('Peer 로드', await ph.evaluate(() => typeof window.Peer));
await ph.fill('#nameInput', '사과폰');
await ph.click('#nameForm button');
let ok = true;
try {
  await ph.waitForSelector('#tasteForm', { timeout: 25000 });
  log('✓ 취향 화면');
  const ins = ph.locator('[data-taste]');
  for (let i = 0; i < 3; i++) await ins.nth(i).fill(['겨울 바다', '떡볶이', '발라드'][i]);
  await ph.click('#tasteGo');
  await ph.waitForSelector('.balq', { timeout: 15000 });
  log('✓ 밸런스 화면', (await ph.locator('.bal-prog span').textContent()).trim(), '·', (await ph.locator('.balq h1').textContent()).trim());
} catch (e) {
  ok = false;
  log('✗ 다음 화면으로 못 넘어감:', e.message.split('\n')[0]);
  log('화면 글자:', (await ph.locator('#app').innerText()).replace(/\s+/g, ' ').slice(0, 200));
}
await ph.screenshot({ path: path.join(OUT, 'wk-join-phone.png') });
log('방장이 아는 참가자', JSON.stringify(await host.evaluate(() => window.__hankyeon.G.players.map((p) => ({ name: p.name, connected: p.connected, tastes: !!p.tastes })))));
log('휴대폰 연결 통로', await ph.evaluate(() => (window.__hkConn ? window.__hkConn() : '?')));
await wk.close();
await chrome.close();
process.exit(ok ? 0 : 1);

// 배포된 사이트에서 설문 QR 버튼·창을 확인한다(1920×1080, 관리자 비밀번호를 실제로 입력).
//   cd tests && node deployed-survey.mjs [사이트 주소]      스크린샷은 tests/out/deployed-survey-*.png
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ADMIN_PASSWORD, sleep } from './lib.mjs';

const SITE = (process.argv[2] || 'https://bitnana.github.io/hankyeon-gameshow/').replace(/\/?$/, '/');
const OUT = path.join(ROOT, 'tests', 'out');
const LINK = 'https://naver.me/xAfS9KxP';
fs.mkdirSync(OUT, { recursive: true });
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`); };

const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'ko-KR' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const requests = [];
  page.on('request', (r) => requests.push(r.url()));
  const shot = async (name) => { await sleep(450); const f = path.join(OUT, `deployed-survey-${name}.png`); await page.screenshot({ path: f }); console.log(`    스크린샷 ${f}`); };
  const isOpen = () => page.evaluate(() => !document.querySelector('#survey').hidden);

  await page.goto(`${SITE}host.html?new=1`);
  await page.waitForSelector('#gateInput');
  check('비밀번호를 넣기 전에는 설문 버튼이 보이지 않음', !(await page.locator('#surveyBtn').isVisible()));
  await page.fill('#gateInput', ADMIN_PASSWORD);
  await page.press('#gateInput', 'Enter');
  await page.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code), null, { timeout: 30000 });
  await page.waitForFunction(() => document.querySelector('#qr').children.length > 0);
  const before = await page.evaluate(() => JSON.stringify(window.__hankyeon.G));

  const btn = await page.evaluate(() => {
    const b = document.querySelector('#surveyBtn');
    const r = b.getBoundingClientRect();
    const bar = document.querySelector('#topbar').getBoundingClientRect();
    const others = [...document.querySelectorAll('#topbar > *:not(#surveyBtn)')].map((el) => el.getBoundingClientRect()).filter((x) => x.width > 0);
    return { text: b.textContent.trim(), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), gap: Math.round(innerWidth - r.right), inBar: r.top >= bar.top && r.bottom <= bar.bottom, rightmost: others.every((x) => x.right <= r.left + 1), hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b, vw: innerWidth, vh: innerHeight };
  });
  check('1920×1080: 맨 오른쪽 위에 "📝 설문" 버튼(다른 것과 겹치지 않음)', btn.vw === 1920 && btn.vh === 1080 && btn.text === '📝 설문' && btn.inBar && btn.rightmost && btn.gap >= 0 && btn.gap <= 48 && btn.hit, JSON.stringify(btn));
  await shot('1-button');

  await page.click('#surveyBtn');
  await page.waitForFunction(() => { const i = document.querySelector('#svQr'); return i.complete && i.naturalWidth > 0; });
  const m = await page.evaluate(async () => {
    const img = document.querySelector('#svQr');
    const q = img.getBoundingClientRect();
    const box = document.querySelector('.sv-box').getBoundingClientRect();
    let read = null;
    if ('BarcodeDetector' in window) { try { read = (await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(img)).map((x) => x.rawValue); } catch { /* 지원 안 함 */ } }
    return { title: document.querySelector('#svTitle').textContent.trim(), sub: document.querySelector('#svSub').textContent.trim(), link: document.querySelector('.sv-link').textContent.trim(), src: img.currentSrc, nat: img.naturalWidth, qr: [Math.round(q.width), Math.round(q.height)], inside: box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth, read };
  });
  check('버튼을 누르면 설문 창: 제목·부제·링크', (await isOpen()) && m.title === '1분 설문 📝' && m.sub === '오늘 어떻게 오셨는지 알려 주세요' && m.link === LINK, `${m.title} / ${m.sub} / ${m.link}`);
  check('QR이 크게 표시(배포된 img/survey-qr.png)', m.src === `${SITE}img/survey-qr.png` && m.nat === 1230 && m.qr[0] === m.qr[1] && m.qr[0] >= 540 && m.inside, `${m.qr.join('×')}px · ${m.src}`);
  check('화면의 QR을 읽으면 설문 링크', !!m.read && m.read[0] === LINK, m.read ? m.read.join(', ') : 'QR 읽기를 지원하지 않는 브라우저');
  check('외부 QR 생성 서비스를 부르지 않음', !requests.some((u) => /qrserver|chart\.googleapis|quickchart|goqr|naver\.me/i.test(u)));
  await shot('2-modal');

  await page.click('#svClose');
  check('✕ 로 닫힘', !(await isOpen()));
  await page.click('#surveyBtn');
  await page.mouse.click(60, 700);
  check('창 바깥을 누르면 닫힘', !(await isOpen()));
  await page.click('#surveyBtn');
  check('다시 열림', await isOpen());
  await page.keyboard.press('Escape');
  check('Esc 로 닫힘', !(await isOpen()));
  check('열고 닫아도 방 상태 그대로', (await page.evaluate(() => JSON.stringify(window.__hankyeon.G))) === before);
  await shot('3-closed');

  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  const pp = await phone.newPage();
  await pp.goto(`${SITE}play.html?room=${JSON.parse(before).code}`);
  await pp.waitForSelector('#nameInput');
  check('참가자 휴대폰 화면에는 설문 버튼이 없음', (await pp.locator('#surveyBtn, #survey').count()) === 0 && !(await pp.locator('body').innerText()).includes('설문'));
  check('브라우저 오류 없음', errors.length === 0, errors.join(' | '));
} catch (err) {
  failed++;
  console.error('중단:', err);
}
await browser.close();
console.log(failed ? `\n실패 ${failed}건` : '\n모두 통과');
process.exit(failed ? 1 : 0);

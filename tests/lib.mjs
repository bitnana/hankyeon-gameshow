// 자동 테스트 공통 도구: 작은 웹 서버, 브라우저 띄우기, 결과 기록
import { chromium } from 'playwright-core';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 테스트 한 벌(서버 + 브라우저 + 결과표)을 준비한다. shots: 스크린샷을 둘 폴더(저장소 기준) */
export async function setup({ port, shots }) {
  const BASE = `http://localhost:${port}`;
  const DOCS = path.join(ROOT, shots);
  const results = [];
  const problems = [];
  let failed = 0;

  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, BASE).pathname);
    const file = path.join(ROOT, p === '/' ? 'index.html' : p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(port, r));

  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !process.env.HEADED,
    args: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
  });
  fs.mkdirSync(DOCS, { recursive: true });

  function check(name, ok, detail = '') {
    results.push({ name, ok: !!ok, detail });
    if (!ok) failed++;
    console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  }
  const step = (t) => console.log(`\n■ ${t}`);

  function watch(page, label) {
    page.on('pageerror', (e) => problems.push(`[${label}] pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      const t = m.text();
      if (/PeerJS|peer-unavailable|Failed to load resource|ERR_/i.test(t)) return; // 재접속 시도 중 나오는 예상된 로그
      problems.push(`[${label}] console.error: ${t}`);
    });
  }

  // 등장 애니메이션이 끝난 뒤 찍는다
  const shot = async (page, name) => { await sleep(450); await page.screenshot({ path: path.join(DOCS, name + '.png') }); };

  async function newPhone(label) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    const page = await ctx.newPage();
    watch(page, label);
    return { ctx, page };
  }

  async function newHost() {
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'ko-KR' });
    const page = await ctx.newPage();
    watch(page, 'TV');
    return { ctx, page };
  }

  /** 끝: 결과를 찍고 종료 코드를 정한다. err가 있으면 중간에 멈춘 것 */
  async function finish(err) {
    if (err) { failed++; console.error('\n테스트 중단:', err); }
    const bad = results.filter((r) => !r.ok).length;
    console.log('\n──────── 결과 ────────');
    console.log(`통과 ${results.length - bad} / 실패 ${bad}${err ? ' (+중단 1)' : ''}`);
    if (problems.length) {
      console.log(`브라우저 콘솔 오류 ${problems.length}건:`);
      for (const p of [...new Set(problems)]) console.log('  - ' + p);
    } else console.log('브라우저 콘솔 오류 없음');
    await browser.close();
    server.close();
    process.exit(failed || problems.length ? 1 : 0);
  }

  return { BASE, browser, check, step, shot, newPhone, newHost, finish };
}

/**
 * 휴대폰 입장 화면에서 밸런스 질문을 끝까지 고른다.
 * pick(질문 번호) → 'a' | 'b'.  limit를 주면 그 개수만 고르고 멈춘다.
 */
export async function answerBalance(page, pick, limit = Infinity) {
  let n = 0;
  while (n < limit) {
    // 고를 수 있는 질문이 뜨거나, 입장 화면이 끝날 때까지 기다린다
    const h = await page.waitForFunction(() => {
      if (!document.querySelector('.balq')) return 'done';
      const b = document.querySelector('.balq [data-act="bal"]:not([disabled])');
      return b ? 'q' + b.dataset.i : false;
    }, null, { timeout: 20000 });
    const state = await h.jsonValue();
    if (state === 'done') break;
    const i = Number(state.slice(1));
    await page.click(`.balq [data-act="bal"][data-i="${i}"][data-v="${pick(i)}"]`);
    n++;
  }
  return n;
}

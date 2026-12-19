// 배포된 사이트에서 "next?" 버튼(2차 안내 창 + 2차 참여 투표)을 확인한다.
//   cd tests && node deployed-next.mjs [사이트 주소] [스크린샷 이름 앞머리]      스크린샷은 tests/out/<앞머리>-*.png
// TV 1개 + 참가자 2명(서로 다른 브라우저 프로필). 관리자 비밀번호는 실제로 입력한다.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ADMIN_PASSWORD, sleep, answerBalance, fillTastes } from './lib.mjs';

const SITE = (process.argv[2] || 'https://bitnana.github.io/hankyeon-gameshow/').replace(/\/?$/, '/');
const TAG = process.argv[3] || 'deployed-next';
const OUT = path.join(ROOT, 'tests', 'out');
fs.mkdirSync(OUT, { recursive: true });

const INFO = ['🍻 2차 안내', '원하는 분만 참여해요!', '2차는 게임 없이, 도란도란 이야기 나누는 시간이에요.', '장소|지금 이 공간, 한켠에서 그대로', '시간|2시간', '공간 이용료|1인 5,000원', '배달 음식|먹고 싶은 걸 시켜서 n분의 1', '음료·술|각자 준비'];

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const shot = async (page, name) => { await sleep(500); const f = path.join(OUT, `${TAG}-${name}.png`); await page.screenshot({ path: f }); console.log(`    스크린샷 ${f}`); };

const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--mute-audio'] });
const errors = [];
try {
  console.log(`\n■ next? 버튼 · ${SITE}`);
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'ko-KR' });
  const host = await ctx.newPage();
  host.on('pageerror', (e) => errors.push('[TV] ' + e.message));
  host.on('dialog', (d) => d.accept());
  await host.goto(`${SITE}host.html?new=1`);
  await host.waitForSelector('#gateInput');
  check('비밀번호를 넣기 전에는 next? 버튼이 보이지 않음', !(await host.locator('#nextBtn').isVisible()));
  await host.fill('#gateInput', ADMIN_PASSWORD);
  await host.press('#gateInput', 'Enter');
  await host.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code), null, { timeout: 30000 });
  await host.waitForFunction(() => document.querySelector('#qr').children.length > 0);
  const code = await host.evaluate(() => window.__hankyeon.G.code);
  const G = () => host.evaluate(() => JSON.parse(JSON.stringify(window.__hankyeon.G)));

  const btn = await host.evaluate(() => {
    const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; };
    const n = document.querySelector('#nextBtn');
    const nb = box(n);
    const sb = box(document.querySelector('#surveyBtn'));
    const bar = box(document.querySelector('#topbar'));
    return { text: n.textContent.trim(), nb, sb, apart: nb.r <= sb.l, inBar: nb.t >= bar.t && nb.b <= bar.b, hit: document.elementFromPoint(nb.l + nb.w / 2, (nb.t + nb.b) / 2) === n, surveyHit: document.elementFromPoint(sb.l + sb.w / 2, (sb.t + sb.b) / 2) === document.querySelector('#surveyBtn') };
  });
  check('TV 위쪽 띠에 "next?" 버튼, 설문 버튼과 겹치지 않고 둘 다 눌림', btn.text === 'next?' && btn.apart && btn.inBar && btn.hit && btn.surveyHit, `next ${Math.round(btn.nb.l)}~${Math.round(btn.nb.r)} · 설문 ${Math.round(btn.sb.l)}~${Math.round(btn.sb.r)}`);
  await shot(host, '1-tv-lobby-button');

  // 참가자 2명(서로 다른 프로필): 이름 → 취향 → 밸런스 17개
  const phones = [];
  for (const [i, name] of ['하나', '두리'].entries()) {
    const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
    const page = await pctx.newPage();
    page.on('pageerror', (e) => errors.push(`[${name}] ` + e.message));
    await page.goto(`${SITE}play.html?room=${code}`);
    await page.fill('#nameInput', name);
    await page.click('#nameForm button');
    await fillTastes(page, ['겨울 바다 산책', '매운 떡볶이', '90년대 발라드']);
    await page.waitForSelector('.balq', { timeout: 30000 });
    if (i === 0) await answerBalance(page, (n) => (n % 2 ? 'a' : 'b')); // 하나: 입장 완료 / 두리: 밸런스 고르는 중(입장 도중에도 투표 화면이 떠야 한다)
    phones.push({ name, page, ctx: pctx });
  }
  await host.waitForFunction(() => window.__hankyeon.G.players.length === 2 && window.__hankyeon.G.players.filter((p) => p.connected).length === 2);
  await phones[0].page.waitForFunction(() => document.querySelector('#app h1') && document.querySelector('#app h1').textContent.includes('입장 완료'), null, { timeout: 20000 });
  check('참가자 2명 입장(하나: 입장 완료, 두리: 밸런스 고르는 중)', (await host.locator('.slot.ready').count()) === 1);

  // 1. next? → 2차 안내 창
  await host.click('#nextBtn');
  await host.waitForSelector('#next2:not([hidden])');
  const info = await host.evaluate(() => {
    const t = (sel) => [...document.querySelectorAll(sel)].map((el) => el.textContent.trim());
    const px = (sel) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize);
    const box = document.querySelector('.nx-box').getBoundingClientRect();
    return {
      lines: [t('#nxTitle')[0], t('.nx-sub')[0], t('.nx-note')[0], ...[...document.querySelectorAll('.nx-list li')].map((li) => li.querySelector('b').textContent.trim() + '|' + li.querySelector('span').textContent.trim())],
      font: { h2: px('#nxTitle'), sub: px('.nx-sub'), note: px('.nx-note'), li: px('.nx-list li') },
      fits: box.top >= 0 && box.bottom <= innerHeight && document.querySelector('.nx-box').scrollHeight <= document.querySelector('.nx-box').clientHeight + 1,
      btns: t('.nx-actions .btn'),
    };
  });
  check('안내 글이 요청한 문구 그대로(제목·부제·도란도란 한 줄·5개 항목)', info.lines.join('\n') === INFO.join('\n'), info.lines.join(' / '));
  check('TV에서 멀리서도 읽히는 크기(1920×1080에서 항목 45px 이상), 창이 화면 안에 다 들어옴', info.font.li >= 45 && info.font.note >= 38 && info.font.h2 >= 70 && info.fits, JSON.stringify(info.font));
  check('창에 "투표 시작" · "결과 보기" 버튼', info.btns.join('|') === '📱 투표 시작|📊 결과 보기', info.btns.join(' | '));
  await shot(host, '2-tv-modal-info');

  // 닫기 3가지: Esc · 바깥 · ✕
  const isOpen = () => host.evaluate(() => !document.querySelector('#next2').hidden);
  const phase0 = (await G()).phase;
  await host.keyboard.press('Space');
  check('창이 떠 있는 동안 스페이스바로 게임이 넘어가지 않음', (await G()).phase === phase0);
  await host.keyboard.press('Escape');
  const c1 = !(await isOpen());
  await host.click('#nextBtn');
  await host.mouse.click(20, 600);
  const c2 = !(await isOpen());
  await host.click('#nextBtn');
  await host.click('#nxClose');
  const c3 = !(await isOpen());
  check('닫기: Esc · 바깥 누르기 · ✕(설문 창과 같은 방식)', c1 && c2 && c3, `${c1}/${c2}/${c3}`);
  check('투표를 시작하기 전에는 휴대폰에 2차 화면이 뜨지 않음', (await phones[0].page.locator('.next2').count()) === 0 && (await phones[1].page.locator('.next2').count()) === 0);

  // 2. 투표 시작 → 참가자 휴대폰
  await host.click('#nextBtn');
  await host.click('[data-act="next-vote"]');
  for (const ph of phones) await ph.page.waitForSelector('.next2', { timeout: 15000 });
  const pv = await phones[0].page.evaluate(() => ({ h1: document.querySelector('.next2 h1').textContent.trim(), text: document.querySelector('.next2').textContent, btns: [...document.querySelectorAll('.next-choice')].map((b) => b.textContent.trim()), items: document.querySelectorAll('.next-info li').length, scroll: document.documentElement.scrollHeight <= innerHeight + 1 }));
  check('휴대폰 2명 모두에 "2차 참여하시겠어요?" 화면(입장 도중인 사람 포함)', pv.h1 === '2차 참여하시겠어요?' && (await phones[1].page.locator('.next2 h1').textContent()) === '2차 참여하시겠어요?');
  check('휴대폰 화면에 안내 요약(도란도란 한 줄 + 5개 항목)과 버튼 2개', pv.text.includes('게임 없이 도란도란 이야기') && pv.text.includes('원하는 분만 참여해요!') && pv.items === 5 && pv.text.includes('1인 5,000원') && pv.text.includes('n분의 1') && pv.btns.join('|') === '참여할게요 🙋|오늘은 여기까지 👋', pv.btns.join(' | '));
  check('휴대폰 한 화면에 다 들어옴(스크롤 없음)', pv.scroll);
  await shot(phones[0].page, '3-phone-vote');
  const live = await host.evaluate(() => ({ btn: document.querySelector('#nextBtn').textContent.trim(), status: document.querySelector('.nx-status').textContent.trim(), vote: document.querySelector('[data-act="next-vote"]').textContent.trim() }));
  check('TV: 투표 중 표시(버튼 · 창)', live.btn.includes('투표 중 0/2') && live.status.includes('0/2명') && live.vote.includes('투표 마감'), JSON.stringify(live));
  await shot(host, '4-tv-modal-voting');

  // 3. 결과 보기(실시간)
  await host.click('[data-act="next-view"]');
  const res = () => host.evaluate(() => {
    const col = (k) => ({ n: document.querySelector(`.nx-col.${k} .nx-n`).textContent.trim(), names: [...document.querySelectorAll(`.nx-col.${k} .chip`)].map((c) => c.textContent.trim()) });
    return { title: document.querySelector('#nxTitle').textContent.trim(), yes: col('yes'), no: col('no'), wait: col('wait') };
  });
  let r = await res();
  check('결과 보기: 참여 0명 / 불참 0명 / 아직 안 고름 2명(이름)', r.yes.n === '0명' && r.no.n === '0명' && r.wait.n === '2명' && r.wait.names.join(',') === '하나,두리', JSON.stringify(r));

  await phones[0].page.click('.next-choice.yes');
  await phones[0].page.waitForSelector('.next-choice.yes.picked');
  await host.waitForFunction(() => document.querySelector('.nx-col.yes .nx-n').textContent.trim() === '1명');
  r = await res();
  check('하나 "참여할게요" → 창을 열어 둔 채로 결과가 바로 바뀜(참여 1명: 하나)', r.yes.names.join(',') === '하나' && r.no.n === '0명' && r.wait.names.join(',') === '두리', JSON.stringify(r));
  const picked = await phones[0].page.evaluate(() => ({ em: document.querySelector('.next-choice.yes em').textContent.trim(), dim: document.querySelector('.next-choice.no').classList.contains('dim'), guide: document.querySelector('.next2 .guide').textContent.trim() }));
  check('휴대폰: 고른 뒤 내가 고른 것이 보임', picked.em === '내가 고른 답' && picked.dim && picked.guide.includes('참여할게요'), picked.guide);
  await shot(phones[0].page, '5-phone-voted-yes');

  await phones[1].page.click('.next-choice.no');
  await phones[1].page.waitForSelector('.next-choice.no.picked');
  await host.waitForFunction(() => document.querySelector('.nx-col.no .nx-n').textContent.trim() === '1명');
  r = await res();
  check('두리 "오늘은 여기까지" → 참여 1명(하나) / 불참 1명(두리) / 아직 안 고름 0명', r.yes.names.join(',') === '하나' && r.no.names.join(',') === '두리' && r.wait.n === '0명', JSON.stringify(r));
  await shot(phones[1].page, '6-phone-voted-no');
  await shot(host, '7-tv-modal-result');

  await phones[1].page.click('.next-choice.yes');
  await phones[1].page.waitForSelector('.next-choice.yes.picked');
  await host.waitForFunction(() => document.querySelector('.nx-col.yes .nx-n').textContent.trim() === '2명');
  r = await res();
  check('두리가 마음을 바꿔 다시 고름 → 참여 2명(하나, 두리) / 불참 0명', r.yes.names.join(',') === '하나,두리' && r.no.n === '0명' && r.wait.n === '0명', JSON.stringify(r));
  await shot(host, '8-tv-modal-result-changed');

  // 새로고침해도 투표가 남는다
  await phones[0].page.reload();
  await phones[0].page.waitForSelector('.next-choice.yes.picked', { timeout: 30000 });
  check('휴대폰을 새로고침해도 투표 화면과 내가 고른 답 그대로', true);

  // 투표 마감 → 휴대폰은 원래 화면으로
  await host.click('[data-act="next-vote"]');
  await phones[0].page.waitForFunction(() => !document.querySelector('.next2'), null, { timeout: 15000 });
  await phones[1].page.waitForFunction(() => !document.querySelector('.next2'), null, { timeout: 15000 });
  const after = { p0: await phones[0].page.locator('#app h1').textContent(), p1: await phones[1].page.locator('.balq').count(), status: (await host.locator('.nx-status').textContent()).trim(), btn: (await host.locator('#nextBtn').textContent()).trim() };
  check('투표 마감 → 휴대폰은 하던 화면으로 돌아감(입장 완료 / 밸런스 고르는 중), TV 결과는 남음', after.p0.includes('입장 완료') && after.p1 === 1 && after.status.includes('참여 2명') && after.btn === 'next?', JSON.stringify(after));
  r = await res();
  check('마감 뒤에도 결과 보기에 참여 2명 이름이 남음', r.yes.names.join(',') === '하나,두리');

  // 다른 기능은 그대로
  await host.click('#nxClose');
  await host.click('#surveyBtn');
  check('설문 버튼·창은 그대로 열림', await host.evaluate(() => !document.querySelector('#survey').hidden && document.querySelector('#svQr').naturalWidth > 0));
  await host.keyboard.press('Escape');
  const g = await G();
  check('게임 상태는 그대로(로비, 참가자 2명, 밸런스 17개)', g.phase === 'lobby' && g.players.length === 2 && (await host.evaluate(() => window.__hankyeon.balancePool().length)) === 17);
  check('브라우저 오류 없음', errors.length === 0, errors.join(' / '));
} catch (e) {
  failed++;
  console.error('\n중단:', e);
} finally {
  await browser.close();
}
console.log(failed ? `\n실패 ${failed}건` : '\n모두 통과');
process.exit(failed ? 1 : 0);

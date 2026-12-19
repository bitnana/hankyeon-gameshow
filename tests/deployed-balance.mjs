// 배포된 사이트에서 밸런스 질문 17개가 보이는지 확인한다(관리자 비밀번호를 실제로 입력, 휴대폰 1대 입장).
//   cd tests && node deployed-balance.mjs [사이트 주소] [스크린샷 이름 앞머리]      스크린샷은 tests/out/<앞머리>-*.png
// 두 가지 브라우저 상태를 본다.
//   fresh: 저장값이 하나도 없는 새 브라우저
//   old  : 예전(12/18까지) 밸런스 편집본과 캐치마인드 제시어 편집본이 저장돼 있는 브라우저
//          → 밸런스는 새 17개가 보이고, 제시어 편집본은 그대로 남아 쓰여야 한다.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, ADMIN_PASSWORD, sleep, answerBalance, fillTastes } from './lib.mjs';

const SITE = (process.argv[2] || 'https://bitnana.github.io/hankyeon-gameshow/').replace(/\/?$/, '/');
const TAG = process.argv[3] || 'deployed-balance';
const OUT = path.join(ROOT, 'tests', 'out');
fs.mkdirSync(OUT, { recursive: true });

const WANT = [
  ['크리스마스 선물', '갖고 싶던 걸 정확히 받기', '생각도 못 한 깜짝 선물'],
  ['캐롤', '12월 내내 듣기', '25일 하루만 듣기'],
  ['붕어빵', '팥붕', '슈붕'],
  ['크리스마스 당일', '집에서 OTT 정주행', '사람 많은 핫플 구경'],
  ['연락 스타일', '하루 종일 짧게 자주', '하루 한 번 길게 통화'],
  ['소개팅 상대', '대화는 잘 통하는데 취향이 정반대', '취향은 똑같은데 대화가 어색'],
  ['기념일', '100일·1년 다 챙기기', '기념일 없이 아무 날 깜짝 이벤트'],
  ['첫 만남', '술집', '카페'],
  ['답장', '1분 만에 오는 짧은 답장', '1시간 뒤에 오는 정성스러운 답장'],
  ['연말 모임', '친한 친구 3명', '처음 보는 사람 8명'],
  ['술자리', '1차에서 깔끔하게 끝내기', '끝까지 2·3차 가기'],
  ['연말 보상', '보너스 100만 원', '휴가 5일'],
  ['새해 계획', '거창하게 10개 세우기', '아예 안 세우기'],
  ['여행', '계획 꽉 채운 여행', '발길 닿는 대로'],
  ['휴일 아침', '일찍 일어나 하루를 길게', '오후까지 푹 자기'],
  ['평생 한 계절만', '여름', '겨울'],
  ['탕수육', '부먹', '찍먹'],
];
const WANT_TEXT = WANT.map((q) => q.join('|')).join('\n');
const OLD_BAL = { xmas: '레드 와인 vs 화이트 와인\n눈사람 vs 눈싸움\n트리 vs 리스', full: '산 vs 바다\n여름 vs 겨울' };
const OLD_WORDS = { xmas: '[겨울]\n눈사람\n고드름\n붕어빵\n군고구마' };

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`); };
const shot = async (page, name) => { await sleep(500); const f = path.join(OUT, `${TAG}-${name}.png`); await page.screenshot({ path: f }); console.log(`    스크린샷 ${f}`); };

const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED, args: ['--mute-audio'] });

async function run(kind) {
  console.log(`\n■ ${kind === 'old' ? '예전 저장값이 있는 브라우저' : '저장값 없는 새 브라우저'} · ${SITE}`);
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: 'ko-KR' });
  const host = await ctx.newPage();
  const errors = [];
  host.on('pageerror', (e) => errors.push(e.message));
  host.on('dialog', (d) => d.accept());

  await host.goto(`${SITE}index.html`);
  if (kind === 'old') {
    await host.evaluate(([bal, words]) => {
      localStorage.setItem('hankyeon-balance-custom-v1', JSON.stringify(bal));
      localStorage.setItem('hankyeon-words-custom-v1', JSON.stringify(words));
    }, [OLD_BAL, OLD_WORDS]);
  }
  const stored = await host.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('hankyeon-')).sort());
  check(kind === 'old' ? '예전 저장값을 넣어 둠(밸런스 v1 · 제시어 v1)' : '저장값이 하나도 없음', kind === 'old' ? stored.includes('hankyeon-balance-custom-v1') && stored.includes('hankyeon-words-custom-v1') : stored.length === 0, stored.join(', ') || '없음');

  await host.goto(`${SITE}host.html?new=1`);
  await host.waitForSelector('#gateInput');
  await host.fill('#gateInput', ADMIN_PASSWORD);
  await host.press('#gateInput', 'Enter');
  await host.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code), null, { timeout: 30000 });
  await host.waitForFunction(() => document.querySelector('#qr').children.length > 0);
  const code = await host.evaluate(() => window.__hankyeon.G.code);

  const pool = await host.evaluate(() => window.__hankyeon.balancePool());
  const got = pool.map((q) => [q.t, q.a, q.b].join('|')).join('\n');
  check('밸런스 질문 17개, 제목·선택지·순서 그대로', pool.length === 17 && got === WANT_TEXT, `${pool.length}개`);
  if (got !== WANT_TEXT) console.log(got);
  const btn = (await host.locator('#editBalanceBtn').textContent()).replace(/\s+/g, ' ').trim();
  check('로비 편집 버튼 "17개 · 기본"', btn.includes('17개 · 기본'), btn);
  if (kind === 'old') {
    const w = await host.evaluate(() => ({ pool: window.__hankyeon.wordPool(), raw: localStorage.getItem('hankyeon-words-custom-v1'), oldBal: localStorage.getItem('hankyeon-balance-custom-v1'), btn: document.querySelector('#editWordsBtn').textContent.replace(/\s+/g, ' ').trim() }));
    check('캐치마인드 제시어 편집본은 그대로 쓰임(건드리지 않음)', w.pool.join(',') === '눈사람,고드름,붕어빵,군고구마' && w.raw === JSON.stringify(OLD_WORDS) && w.btn.includes('직접 고침'), `${w.pool.join(',')} · ${w.btn}`);
    check('예전 밸런스 저장값은 지우지 않고 쓰지만 않음', w.oldBal === JSON.stringify(OLD_BAL));
  }
  await shot(host, `${kind}-1-tv-lobby`);

  await host.click('#editBalanceBtn');
  await host.waitForSelector('#editor:not([hidden])');
  const text = await host.inputValue('#edText');
  const lines = text.split('\n').filter((l) => / vs /.test(l) && !l.trim().startsWith('#'));
  check('문항 편집 창에 17줄(제목: A vs B)', lines.length === 17 && lines[2] === '붕어빵: 팥붕 vs 슈붕' && lines[16] === '탕수육: 부먹 vs 찍먹', `${lines.length}줄`);
  await shot(host, `${kind}-2-tv-editor`);
  await host.click('[data-act="ed-close"]');

  // 휴대폰 1대: 이름 → 취향 3개 → 밸런스 17개
  const pctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  const phone = await pctx.newPage();
  phone.on('pageerror', (e) => errors.push('[phone] ' + e.message));
  await phone.goto(`${SITE}play.html?room=${code}`);
  await phone.fill('#nameInput', '확인용');
  await phone.click('#nameForm button');
  await fillTastes(phone, ['겨울 바다 산책', '매운 떡볶이', '90년대 발라드']);
  await phone.waitForSelector('.balq', { timeout: 30000 });
  const q1 = await phone.evaluate(() => ({ prog: document.querySelector('.bal-prog span').textContent.trim(), h1: document.querySelector('.balq h1').textContent.trim(), ab: [...document.querySelectorAll('.balq .choice.bal span')].map((x) => x.textContent.trim()) }));
  check('휴대폰: 취향 다음에 밸런스 1/17, 제목과 두 선택지', q1.prog === '1 / 17' && q1.h1 === WANT[0][0] && q1.ab.join('|') === WANT[0].slice(1).join('|'), `${q1.prog} · ${q1.h1} · ${q1.ab.join(' vs ')}`);
  await shot(phone, `${kind}-3-phone-q1`);
  const seen = [];
  for (let i = 0; i < 17; i++) {
    await phone.waitForFunction((n) => { const b = document.querySelector('.balq [data-act="bal"]:not([disabled])'); return b && Number(b.dataset.i) === n; }, i, { timeout: 20000 });
    seen.push(await phone.evaluate(() => [document.querySelector('.balq h1').textContent.trim(), ...[...document.querySelectorAll('.balq .choice.bal span')].map((x) => x.textContent.trim())].join('|')));
    if (i === 2) await shot(phone, `${kind}-4-phone-q3`);
    await answerBalance(phone, (n) => (n % 3 === 0 ? 'b' : 'a'), 1);
  }
  check('휴대폰: 17문항을 순서대로 하나씩 고름', seen.join('\n') === WANT_TEXT, `${seen.length}문항`);
  await phone.waitForFunction(() => !document.querySelector('.balq') && document.querySelector('#app h1') && document.querySelector('#app h1').textContent.includes('입장 완료'), null, { timeout: 20000 });
  await host.waitForSelector('.slot.ready', { timeout: 20000 });
  check('17개를 다 고르면 "입장 완료"', (await host.locator('.slot.ready span').first().textContent()).includes('입장 완료'));

  // TV: 밸런스 결과(한 문항씩 표 수 공개)
  await host.click('#tastesBtn');
  await host.click('[data-act="tt-tab"][data-v="bal"]');
  await host.waitForSelector('.br .bal-card');
  const br = () => host.evaluate(() => {
    const t = (sel) => [...document.querySelectorAll(sel)].map((el) => el.textContent.trim());
    return { no: t('.br .q-no')[0], topic: t('.br .q-topic')[0] || '', cards: t('.br .bal-card p'), votes: t('.br .bal-n') };
  });
  let r = await br();
  check('TV 밸런스 결과 Q 1/17: 제목 + 두 선택지 + 표 수', r.no === 'Q 1/17' && r.topic === WANT[0][0] && r.cards.join('|') === WANT[0].slice(1).join('|') && r.votes.join(',') === '0표,1표', JSON.stringify(r));
  await shot(host, `${kind}-5-tv-result-q1`);
  await host.keyboard.press('ArrowRight');
  await host.keyboard.press('ArrowRight');
  r = await br();
  check('TV 밸런스 결과 Q 3/17: 붕어빵 · 팥붕 vs 슈붕', r.no === 'Q 3/17' && r.topic === '붕어빵' && r.cards.join('|') === '팥붕|슈붕' && r.votes.join(',') === '1표,0표', JSON.stringify(r));
  await shot(host, `${kind}-6-tv-result-q3`);
  for (let i = 0; i < 16; i++) await host.keyboard.press('ArrowRight');
  r = await br();
  check('TV 밸런스 결과 마지막 Q 17/17: 탕수육 · 부먹 vs 찍먹', r.no === 'Q 17/17' && r.topic === '탕수육' && r.cards.join('|') === '부먹|찍먹', JSON.stringify(r));
  await shot(host, `${kind}-7-tv-result-q17`);
  check('브라우저 오류 없음', errors.length === 0, errors.join(' / '));
  await pctx.close();
  await ctx.close();
}

try {
  await run('fresh');
  await run('old');
} catch (e) {
  failed++;
  console.error('\n중단:', e);
} finally {
  await browser.close();
}
console.log(failed ? `\n실패 ${failed}건` : '\n모두 통과');
process.exit(failed ? 1 : 0);

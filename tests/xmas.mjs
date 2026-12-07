// 크리스마스 파티 모드("솔로들의 미리 크리스마스") 자동 테스트
// 방장(TV) 1 + 참가자(휴대폰 크기) 4명(+늦게 온 1명)을 실제 브라우저로 띄운다.
//  - 모드 전환, 밸런스 질문 편집·저장·되돌리기
//  - 입장하며 밸런스 질문 전부 고르기 → 게임 고르기 → 밸런스 게임(미리 받은 답 공개) → 캐치마인드(크리스마스 제시어만) → 끝내기
// 실제 공개 PeerJS 서버로 연결하므로 인터넷이 필요하다.   cd tests && npm install && npm test
// 스크린샷은 ../docs/xmas/ 에 저장된다. (HEADED=1 로 실행하면 창이 보인다)
import { setup, sleep, answerBalance } from './lib.mjs';

const T = await setup({ port: 8767, shots: 'docs/xmas' });
const { BASE, check, step, shot, newPhone } = T;
const NAMES = ['민지', '철수', '영희', '한켠지기'];
// 질문 j에 대한 참가자 i의 답: 짝수 번째 질문은 a,a,a,b / 홀수 번째 질문은 a,b,b,b
const PICK = (i) => (j) => (i === 0 ? 'a' : i === 3 ? 'b' : j % 2 === 0 ? 'a' : 'b');

try {
  // ───────── 0. 로비: 모드, 질문 편집 ─────────
  step('0. 로비: 기본 모드, 모드 전환');
  const { page: host } = await T.newHost();
  const dialogs = [];
  host.on('dialog', (d) => { dialogs.push(d.message()); d.accept(); });
  await host.goto(`${BASE}/host.html?new=1`);
  await host.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code));
  const G = () => host.evaluate(() => JSON.parse(JSON.stringify(window.__hankyeon.G)));
  const pool = () => host.evaluate(() => window.__hankyeon.balancePool());
  const waitHost = (fn, arg, timeout = 30000) => host.waitForFunction(fn, arg, { timeout });
  const waitPhase = (phase, stage) => waitHost(([ph, st]) => { const g = window.__hankyeon.G; return g.phase === ph && (!st || g.stage === st); }, [phase, stage]);
  // 방장 버튼은 연타 방지(0.35초)가 있어서, 사람처럼 잠깐 쉬었다 누른다.
  const next = async () => { await sleep(450); await host.click('[data-act="next"]'); };
  const hasClass = (page, c) => page.evaluate((x) => document.body.classList.contains(x), c);
  let code = (await G()).code;

  check('기본 모드가 크리스마스 파티', (await G()).settings.mode === 'xmas' && (await hasClass(host, 'xmas')));
  check('제목 "솔로들의 미리 크리스마스"(로비·위쪽 띠)', (await host.locator('#lobbyTitle').textContent()) === '솔로들의 미리 크리스마스' && (await host.locator('#brandTitle').textContent()) === '솔로들의 미리 크리스마스');
  check('크리스마스 모드 게임은 밸런스·캐치마인드 두 가지', (await host.locator('#stepper li').allTextContents()).map((x) => x.replace(/^./, '')).join(',') === '밸런스,캐치마인드');
  check('"밸런스 질문 수" 설정 없음(질문을 전부 씀)', (await host.locator('[data-k="balanceCount"]').count()) === 0 && !(await host.locator('#settings').textContent()).includes('질문 수'));
  check('크리스마스 모드 설정에 TMI 항목 없음', (await host.locator('[data-k="tmiPer"]').count()) === 0);
  check('전구 줄·눈 꾸밈 표시', await host.evaluate(() => getComputedStyle(document.querySelector('#layout'), '::before').backgroundImage.includes('svg') && document.querySelectorAll('#snow i').length > 10 && getComputedStyle(document.querySelector('#snow')).display !== 'none'));

  await host.click('[data-act="mode"][data-v="full"]');
  {
    const g = await G();
    const steps = (await host.locator('#stepper li').allTextContents()).length;
    check('전체 게임쇼 모드로 전환: 제목·게임 4가지·TMI 설정', g.settings.mode === 'full' && !(await hasClass(host, 'xmas')) && (await host.locator('#lobbyTitle').textContent()) === 'TMI 게임쇼' && steps === 4 && (await host.locator('[data-k="tmiPer"]').count()) > 0);
    check('전체 모드에서는 눈 꾸밈 숨김, 참가 주소에 t=f', (await host.evaluate(() => getComputedStyle(document.querySelector('#snow')).display)) === 'none' && (await host.locator('#joinUrl').textContent()).endsWith(`play.html?room=${code}&t=f`));
    check('전체 모드 밸런스 질문은 다른 목록(10개)', (await pool()).length === 10);
  }
  await host.click('[data-act="mode"][data-v="xmas"]');
  check('다시 크리스마스 모드로 전환', (await G()).settings.mode === 'xmas' && (await hasClass(host, 'xmas')) && (await host.locator('#joinUrl').textContent()).endsWith(`play.html?room=${code}`));

  step('0. 로비: 밸런스 질문 편집 · 저장 · 되돌리기');
  const defaults = await pool();
  check('크리스마스 기본 밸런스 질문 12개 켜짐(예비 포함 20개 이상)', defaults.length === 12 && (await host.evaluate(() => window.HANKYEON_BALANCE_XMAS.split('\n').filter((l) => / vs /.test(l)).length)) >= 20, `${defaults.length}개`);
  check('편집 버튼에 "12개 · 기본" 표시', (await host.locator('#editBalanceBtn').textContent()).includes('12개 · 기본'));
  await host.click('#editBalanceBtn');
  await host.waitForSelector('#editor:not([hidden])');
  check('편집 칸에 지금 질문이 한 줄에 하나씩', (await host.inputValue('#edText')).includes('레드 와인 vs 화이트 와인\n'));
  await shot(host, '00-tv-editor');
  await host.fill('#edText', '레드 와인 vs 화이트 와인\n형식이 틀린 줄\n눈사람 vs 눈싸움\n하나 vs 둘 vs 셋');
  check('형식이 틀린 줄을 저장 전에 알려 줌(줄 번호 포함)', await host.evaluate(() => { const t = document.querySelector('#edStatus'); return t.classList.contains('bad') && t.textContent.includes('2번째 줄') && t.textContent.includes('4번째 줄'); }), (await host.locator('#edStatus').textContent()).slice(0, 60));
  await shot(host, '00-tv-editor-error');
  await host.click('[data-act="ed-save"]');
  await sleep(300);
  check('틀린 줄이 있으면 저장되지 않음', (await host.locator('#editor').isVisible()) && (await pool()).length === 12 && (await host.evaluate(() => localStorage.getItem('hankyeon-balance-custom-v1'))) === null);
  await host.fill('#edText', '레드 와인 vs 화이트 와인\n눈사람 vs 눈싸움\n# 메모는 무시\n\n트리 vs 리스\n귤 vs 군고구마');
  check('고치면 "질문 4개"로 확인', (await host.locator('#edStatus').textContent()).includes('질문 4개') && (await host.evaluate(() => document.querySelector('#edStatus').classList.contains('ok'))));
  await host.click('[data-act="ed-save"]');
  await host.waitForSelector('#editor', { state: 'hidden' });
  {
    const p = await pool();
    const saved = await host.evaluate(() => JSON.parse(localStorage.getItem('hankyeon-balance-custom-v1')));
    check('저장: 질문 목록이 고친 내용으로 바뀜', p.length === 4 && p[1].a === '눈사람' && p[3].b === '군고구마' && typeof saved.xmas === 'string');
    check('편집 버튼에 "4개 · 직접 고침" 표시', (await host.locator('#editBalanceBtn').textContent()).includes('4개 · 직접 고침'));
  }
  await host.reload();
  await host.waitForFunction(() => window.__hankyeon);
  check('새로고침해도 고친 질문 유지(브라우저에 저장)', (await pool()).length === 4 && (await G()).code === code);
  await host.goto(`${BASE}/host.html?new=1`);
  await host.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code));
  code = (await G()).code;
  check('새 방을 만들어도 고친 질문 유지', (await pool()).length === 4);
  await host.click('#editBalanceBtn');
  await host.click('[data-act="ed-reset"]');
  await sleep(200);
  check('기본값으로 되돌리기: 확인 뒤 기본 12개로 복구', dialogs.some((m) => m.includes('기본 목록으로 되돌릴까요')) && (await pool()).length === 12 && (await host.inputValue('#edText')).includes('뱅쇼 vs 핫초코') && (await host.evaluate(() => localStorage.getItem('hankyeon-balance-custom-v1'))) === '{}');
  await host.click('[data-act="ed-close"]');
  await host.waitForSelector('#editor', { state: 'hidden' });
  check('되돌린 뒤 편집 버튼 "12개 · 기본"', (await host.locator('#editBalanceBtn').textContent()).includes('12개 · 기본'));

  // ───────── 0. 입장: 이름 → 밸런스 질문 전부 고르기 ─────────
  step('0. 입장: 이름 입력 → 밸런스 질문 전부 고르기');
  const phones = [];
  for (const [i, name] of NAMES.entries()) {
    const ph = await newPhone(name);
    await ph.page.goto(`${BASE}/play.html?room=${code}`);
    await ph.page.fill('#nameInput', name);
    if (i === 0) {
      check('휴대폰 입장 화면도 크리스마스 꾸밈·제목', (await hasClass(ph.page, 'xmas')) && (await ph.page.locator('.logo').textContent()).includes('미리 크리스마스'));
      await shot(ph.page, '00-phone-join');
    }
    await ph.page.click('#nameForm button');
    await ph.page.waitForSelector('.balq', { timeout: 30000 });
    phones.push({ name, ...ph });
  }
  check('참가자 4명 입장', (await G()).players.length === 4);
  {
    const p = phones[0].page;
    check('TMI·진실거짓 작성 화면 없이 바로 밸런스 질문', (await p.locator('.profile').count()) === 0 && (await p.locator('.bal-prog span').textContent()) === '1 / 12');
    check('건너뛰기 버튼 없음(이전 질문만)', !(await p.locator('#app').textContent()).includes('건너뛰기') && (await p.locator('[data-act="bal-go"]').count()) === 0);
    check('고른 답이 TV에 공개된다고 미리 안내', (await p.locator('.balq .guide').textContent()).includes('TV에 공개'));
    await shot(p, '00-phone-balance-pick');
    check('TV 로비에 "고르는 중 0/12"', (await host.locator('.slot.writing').count()) === 4 && (await host.locator('.slot.writing span').first().textContent()) === '고르는 중 0/12');
    check('시작 전 안내: 아직 고르는 중', (await host.locator('#startNote').textContent()).includes('4명이 고르는 중'));

    await answerBalance(p, PICK(0), 5);
    await waitHost(() => Object.keys(window.__hankyeon.G.players[0].bal).length === 5);
    await host.waitForFunction(() => document.querySelector('.slot span').textContent === '고르는 중 5/12');
    check('고를 때마다 TV에 진행 표시(5/12)', true);
    // 이전 질문으로 돌아가 답 바꾸기
    await p.waitForSelector('.balq [data-act="bal"][data-i="5"]:not([disabled])');
    await p.click('[data-act="bal-go"][data-i="4"]');
    await p.waitForSelector('.balq [data-act="bal"][data-i="4"].picked');
    await p.click('.balq [data-act="bal"][data-i="4"][data-v="b"]');
    await waitHost(() => { const g = window.__hankyeon.G; const q = window.__hankyeon.balancePool()[4]; return g.players[0].bal[q.a + '|' + q.b] === 'b'; });
    check('이전 질문으로 돌아가 답을 바꿀 수 있음', true);
    await p.waitForSelector('.balq [data-act="bal"][data-i="5"]:not([disabled])');
    await p.click('[data-act="bal-go"][data-i="4"]');
    await p.waitForSelector('.balq [data-act="bal"][data-i="4"].picked');
    await p.click('.balq [data-act="bal"][data-i="4"][data-v="a"]');
    await p.waitForSelector('.balq [data-act="bal"][data-i="5"]:not([disabled])');
    // 고르는 도중 새로고침해도 이어서
    await p.reload();
    await p.waitForSelector('.balq [data-act="bal"]:not([disabled])', { timeout: 30000 });
    check('고르는 도중 새로고침 → 이름 다시 묻지 않고 6번째 질문부터', (await p.locator('.bal-prog span').textContent()) === '6 / 12');
    await shot(host, '00-tv-lobby-joining');
  }
  for (const [i, ph] of phones.entries()) {
    await answerBalance(ph.page, PICK(i));
    await ph.page.waitForSelector('[data-act="bal-edit"]', { timeout: 30000 });
    if (i === 1) { await sleep(300); await shot(host, '00-tv-lobby'); } // 2명 입장 완료 + 2명 고르는 중
  }
  await waitHost(() => document.querySelectorAll('.slot.ready').length === 4);
  check('12개를 다 골라야 "입장 완료"(TV 표시)', (await host.locator('.slot.ready span').first().textContent()) === '입장 완료 ✅' && (await G()).players.every((p) => Object.keys(p.bal).length === 12));
  check('휴대폰 "입장 완료!" 화면', (await phones[0].page.locator('#app h1').textContent()) === '입장 완료!');
  check('시작 안내: 모두 준비 완료', (await host.locator('#startNote').textContent()).includes('4명 모두 준비 완료'));
  await shot(phones[0].page, '00-phone-ready');

  // 로비에서 내 답 고치기
  {
    const p = phones[0].page;
    await p.click('[data-act="bal-edit"]');
    await p.waitForSelector('.bal-row');
    check('로비에서 내 밸런스 답 목록 보기', (await p.locator('.bal-row').count()) === 12 && (await p.locator('.bal-row button.on').count()) === 12);
    await shot(p, '00-phone-balance-edit');
    await p.locator('.bal-row').nth(1).locator('button').nth(1).click();
    await waitHost(() => { const q = window.__hankyeon.balancePool()[1]; return window.__hankyeon.G.players[0].bal[q.a + '|' + q.b] === 'b'; });
    await p.locator('.bal-row').nth(1).locator('button').nth(0).click();
    await waitHost(() => { const q = window.__hankyeon.balancePool()[1]; return window.__hankyeon.G.players[0].bal[q.a + '|' + q.b] === 'a'; });
    check('로비에서 답을 고치면 방장에게 바로 반영', true);
    await p.click('[data-act="bal-done"]');
    await p.waitForSelector('[data-act="bal-edit"]');
  }

  // 최대 인원: 5~8번째는 들어오고 9번째는 거절
  {
    const extra = [];
    for (let i = 5; i <= 9; i++) {
      const ph = await newPhone('extra' + i);
      await ph.page.goto(`${BASE}/play.html?room=${code}`);
      await ph.page.fill('#nameInput', `손님${i}`);
      await ph.page.click('#nameForm button');
      extra.push(ph);
      if (i <= 8) await ph.page.waitForSelector('.balq', { timeout: 30000 });
    }
    await extra[4].page.waitForSelector('.err', { timeout: 30000 });
    check('9번째 참가자는 "꽉 찼어요"로 거절', (await extra[4].page.locator('.err').textContent()).includes('꽉 찼'));
    check('TV 참가자 8/8', (await host.locator('#playerCount').textContent()) === '8/8');
    for (const ph of extra) await ph.ctx.close();
    await waitHost(() => window.__hankyeon.G.players.length === 4, null, 40000);
    check('아무것도 안 고르고 나간 손님은 로비에서 자동 정리', (await G()).players.length === 4);
  }

  // 이미 답한 뒤에 방장이 질문을 바꾸면: 경고 → 바뀐 질문만 다시 고름
  step('0. 참가자가 답한 뒤 질문 편집(안전 처리)');
  {
    await host.click('#editBalanceBtn');
    await host.waitForSelector('#editor:not([hidden])');
    check('편집 창에 "이미 4명이 답을 골랐어요" 경고', (await host.locator('#edWarn').isVisible()) && (await host.locator('#edWarn').textContent()).includes('이미 4명'));
    const text = await host.inputValue('#edText');
    dialogs.length = 0;
    await host.fill('#edText', text.replace('뱅쇼 vs 핫초코', '산타 vs 루돌프'));
    await host.click('[data-act="ed-save"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
    check('저장 전에 한 번 더 확인(다시 골라야 하는 질문 수)', dialogs.some((m) => m.includes('이미 4명') && m.includes('질문 1개')), dialogs.join(' / ').slice(0, 80));
    await waitHost(() => document.querySelectorAll('.slot.writing').length === 4);
    check('TV: 모두 "고르는 중 11/12"로 바뀜', (await host.locator('.slot.writing span').first().textContent()) === '고르는 중 11/12');
    const p = phones[1].page;
    await p.waitForSelector('.balq [data-act="bal"]:not([disabled])');
    const q = await p.locator('.balq .choice.bal span').allTextContents();
    check('휴대폰: 바뀐 질문 하나만 다시 물어봄', q.join('|') === '산타|루돌프' && (await p.locator('.balq').textContent()).includes('질문이 바뀌었어요'), q.join(' vs '));
    await shot(p, '00-phone-balance-changed');
    for (const [i, ph] of phones.entries()) {
      const n = await answerBalance(ph.page, () => (i < 2 ? 'a' : 'b'));
      if (i === 0) check('다시 고르는 건 1개뿐(나머지 답은 유지)', n === 1, `${n}개`);
      await ph.page.waitForSelector('[data-act="bal-edit"]', { timeout: 30000 });
    }
    await waitHost(() => document.querySelectorAll('.slot.ready').length === 4);
    const g = await G();
    check('그대로 둔 질문의 답은 유지, 새 질문 답 추가', g.players.every((x) => x.bal['레드 와인|화이트 와인'] && x.bal['산타|루돌프']) && g.players[0].bal['산타|루돌프'] === 'a' && g.players[3].bal['산타|루돌프'] === 'b');
  }
  const questions = await pool(); // 지금부터 쓰이는 질문(3번째가 "산타 vs 루돌프")
  // 질문 j의 예상 결과: 3번째(바뀐 질문)는 a,a,b,b / 그 밖에는 PICK 규칙
  const votesOf = (j) => NAMES.map((_, i) => (j === 2 ? (i < 2 ? 'a' : 'b') : PICK(i)(j)));

  await host.click(`[data-act="set"][data-k="work"][data-v='true']`);
  check('설정 변경 반영(회사 얘기 카운터)', (await G()).settings.work === true);

  // ───────── 1. 게임 고르기 ─────────
  step('1. 게임 고르기 화면');
  await host.click('#startBtn');
  await waitPhase('menu');
  {
    const titles = await host.locator('.game-card b').allTextContents();
    check('로비 다음은 "게임 고르기"(순서 고정 없음)', titles.join(',') === '밸런스 게임,크리스마스 캐치마인드', titles.join(','));
    check('게임 카드에 질문 수·인원 표시', (await host.locator('.game-card .gc-note').allTextContents()).join('|') === '질문 12개|4명 · 한 사람당 1번 그려요');
    check('"끝내기" 버튼 있음', (await host.locator('[data-act="end"]').count()) === 1);
    await phones[0].page.waitForSelector('.big-emoji');
    check('휴대폰: "다음 게임을 고르는 중"', (await phones[0].page.locator('#app h1').textContent()).includes('고르는 중'));
    await host.keyboard.press('Space');
    await sleep(500);
    check('게임 고르기에서는 스페이스바로 넘어가지 않음', (await G()).phase === 'menu');
    await shot(host, '01-tv-menu');
    await shot(phones[0].page, '01-phone-menu');
  }

  // ───────── 2. 밸런스 게임: 미리 받은 답 공개 ─────────
  step('2. 밸런스 게임(입장할 때 받은 답을 하나씩 공개)');
  await host.click('[data-act="game"][data-v="balance"]');
  await waitPhase('intro', 'balance');
  await phones[0].page.waitForSelector('.stage-no');
  check('안내 화면 "GAME 1 · 밸런스 게임"', (await host.locator('.intro-no').textContent()) === 'GAME 1' && (await host.locator('.intro h1').textContent()) === '밸런스 게임');
  await shot(host, '02-tv-balance-intro');
  await host.keyboard.press('Space'); // 스페이스바로 진행
  for (let q = 0; q < 3; q++) {
    await waitHost((n) => { const g = window.__hankyeon.G; return g.phase === 'show' && g.balance.idx === n; }, q);
    const it = questions[q];
    if (q === 0) {
      check('질문은 목록 순서대로, 전부(1/12)', (await host.locator('#dynView .q-no').textContent()) === 'Q 1/12' && (await host.locator('.bal-card.a p').textContent()) === it.a);
      check('공개 전에는 비율·이름을 숨김', (await host.locator('.bal-pct').count()) === 0 && (await host.locator('.bal-card .chip').count()) === 0);
      const p = phones[3].page;
      await p.waitForSelector('.choice.bal.static');
      check('그 자리에서 다시 투표하지 않음(휴대폰에 고르기 버튼 없음)', (await p.locator('[data-act="vote"], [data-act="bal"]').count()) === 0 && (await G()).deadline === null);
      check('휴대폰에는 내가 골랐던 답만 표시', (await p.locator('.choice.bal.static.picked').textContent()).includes(it.b) && (await p.locator('.choice.bal.static.picked').textContent()).includes('내가 고른 답'));
      await shot(host, '02-tv-balance-question');
      await shot(p, '02-phone-balance-question');
    }
    await next();
    await waitPhase('reveal', 'balance');
    const want = votesOf(q);
    const g = await G();
    const got = g.players.map((p) => g.balance.list[q].votes[p.id]);
    check(`밸런스 Q${q + 1}: 입장 때 고른 답 그대로 집계`, got.join('') === want.join(''), `${it.a} vs ${it.b} → ${got.join(',')}`);
    const na = want.filter((v) => v === 'a').length;
    const pcts = await host.locator('.bal-pct').allTextContents();
    check(`밸런스 Q${q + 1}: 비율 ${na * 25}% / ${100 - na * 25}%`, pcts.join(',') === `${na * 25}%,${100 - na * 25}%`, pcts.join(','));
    const aNames = await host.locator('.bal-card.a .chip').allTextContents();
    check(`밸런스 Q${q + 1}: 누가 어느 쪽인지 이름 공개`, aNames.join(',') === NAMES.filter((_, i) => want[i] === 'a').join(','), aNames.join(','));
    if (q === 0) {
      await phones[3].page.waitForSelector('.bar.mine');
      await sleep(700);
      await shot(host, '02-tv-balance-result');
      await shot(phones[3].page, '02-phone-balance-result');
    }
    await next();
  }
  await waitHost(() => { const g = window.__hankyeon.G; return g.phase === 'show' && g.balance.idx === 3; });
  dialogs.length = 0;
  await host.click('[data-act="skip"]'); // 3개만 하고 게임 고르기로(확인 창 자동 수락)
  await waitPhase('menu');
  check('밸런스 도중 "게임 고르기로" → 확인 뒤 돌아감', dialogs.some((m) => m.includes('게임 고르기로 돌아갈까요')));
  check('점수 없음(밸런스 게임)', (await G()).players.every((p) => p.score === 0));
  check('게임 고르기: 밸런스 "1번 했어요 · 남은 질문 9개"', (await host.locator('.game-card.played .gc-done').textContent()).includes('1번') && (await host.locator('.game-card .gc-note').first().textContent()) === '남은 질문 9개 · 이어서 하기');

  // ───────── 3. 캐치마인드(크리스마스 제시어만) ─────────
  step('3. 크리스마스 캐치마인드');
  const ids = {};
  for (const p of (await G()).players) ids[p.name] = p.id;
  const phoneById = (id) => phones.find((ph) => ids[ph.name] === id);
  const words = await host.evaluate(() => {
    const lines = (t) => t.split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    return { xmas: lines(window.HANKYEON_WORDS_XMAS), general: lines(window.HANKYEON_WORDS), pool: window.__hankyeon.wordPool() };
  });
  check('크리스마스 제시어 40개 이상', words.xmas.length >= 40, `${words.xmas.length}개`);
  check('크리스마스 모드 제시어 목록 = 크리스마스 묶음만', words.pool.length === words.xmas.length && words.pool.every((w) => words.xmas.includes(w)) && !words.pool.some((w) => words.general.includes(w)));
  await host.click('[data-act="game"][data-v="draw"]');
  await waitPhase('intro', 'draw');
  check('안내 화면 "GAME 2 · 크리스마스 캐치마인드"', (await host.locator('.intro-no').textContent()) === 'GAME 2' && (await host.locator('.intro h1').textContent()) === '크리스마스 캐치마인드');
  await shot(host, '03-tv-draw-intro');
  await next();
  const inkOnTv = () => host.evaluate(() => {
    const c = document.querySelector('#board');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] < 240 || d[i + 1] < 240 || d[i + 2] < 235) n++;
    return n;
  });
  const seenChoices = [];
  const usedWords = [];
  const expected = Object.fromEntries(NAMES.map((n) => [n, 0]));
  for (let turn = 0; turn < 4; turn++) {
    await waitHost((n) => { const g = window.__hankyeon.G; return g.phase === 'pick' && g.stage === 'draw' && g.draw.pos === n; }, turn);
    let g = await G();
    const drawer = phoneById(g.draw.turn.drawer);
    const guessers = phones.filter((ph) => ph !== drawer);
    await drawer.page.waitForSelector('[data-act="pick"]');
    const choices = await drawer.page.locator('[data-act="pick"]').allTextContents();
    seenChoices.push(...choices);
    check(`그림 ${turn + 1}: 제시어 3개 모두 크리스마스·겨울·연말 목록`, choices.length === 3 && choices.every((w) => words.xmas.includes(w)) && !choices.some((w) => usedWords.includes(w)), choices.join(', '));
    if (turn === 0) { await shot(host, '03-tv-draw-pick'); await shot(drawer.page, '03-phone-draw-pick'); }
    await drawer.page.locator('[data-act="pick"]').nth(1).click();
    await waitPhase('drawing', 'draw');
    g = await G();
    const word = g.draw.turn.word;
    usedWords.push(word);
    await drawer.page.waitForSelector('#pad');
    check(`그림 ${turn + 1}: TV에는 제시어 대신 글자 수만`, word === choices[1] && !(await host.locator('#drawView').textContent()).includes(word));

    // 그리기: 트리 모양
    const box = await drawer.page.locator('#pad').boundingBox();
    const at = (fx, fy) => [box.x + box.width * fx, box.y + box.height * fy];
    const line = async (pts) => {
      await drawer.page.mouse.move(...at(...pts[0]));
      await drawer.page.mouse.down();
      for (const p of pts.slice(1)) await drawer.page.mouse.move(...at(...p), { steps: 6 });
      await drawer.page.mouse.up();
    };
    await drawer.page.click('[data-act="color"][data-i="3"]');
    await drawer.page.click('[data-act="width"][data-i="1"]');
    await line([[0.5, 0.12], [0.24, 0.45], [0.76, 0.45], [0.5, 0.12]]);
    await line([[0.5, 0.32], [0.16, 0.72], [0.84, 0.72], [0.5, 0.32]]);
    await drawer.page.click('[data-act="color"][data-i="1"]');
    await line([[0.45, 0.72], [0.45, 0.9], [0.55, 0.9], [0.55, 0.72]]);
    await sleep(400);
    const ink = await inkOnTv();
    check(`그림 ${turn + 1}: 휴대폰 획이 TV에 실시간 반영`, ink > 300, `픽셀 표본 ${ink}`);

    for (const gph of guessers) await gph.page.waitForSelector('#guessInput');
    const guess = async (ph, text) => { await ph.page.fill('#guessInput', text); await ph.page.press('#guessInput', 'Enter'); };
    await guess(guessers[0], '전혀다른답');
    await host.waitForSelector('.fi:has-text("전혀다른답")');
    if (turn === 0) {
      check('틀린 답이 TV에 흘러감', true);
      await sleep(300);
      await shot(host, '03-tv-draw-drawing');
      await shot(drawer.page, '03-phone-draw-pad');
      await shot(guessers[0].page, '03-phone-draw-guess');
    }
    if (turn === 1) {
      // 맞히는 사람이 새로고침해도 이어서 맞힐 수 있음
      await guessers[2].page.reload();
      await guessers[2].page.waitForSelector('#guessInput', { timeout: 30000 });
      check('참가자 새로고침 → 이름·밸런스 답을 다시 묻지 않고 바로 이어서', (await guessers[2].page.locator('.balq').count()) === 0);
    }
    await guess(guessers[0], word.replace(/ /g, '')); // 띄어쓰기를 빼도 정답
    await guessers[0].page.waitForSelector('.gain');
    await guess(guessers[1], word);
    await guessers[1].page.waitForSelector('.gain');
    if (turn % 2 === 0) { await sleep(300); await next(); } // 한 명은 못 맞힘 → 방장이 마감
    else await guess(guessers[2], word);
    await waitPhase('reveal', 'draw');
    g = await G();
    const t = g.draw.turn;
    const nCorrect = turn % 2 === 0 ? 2 : 3;
    const pts = Object.values(t.guessed).map((x) => x.pts);
    check(`그림 ${turn + 1}: 맞힌 사람 ${nCorrect}/3, 점수 50~150, 그린 사람 ${Math.round((150 * nCorrect) / 3)}점`, t.correct === nCorrect && t.total === 3 && pts.every((x) => x >= 50 && x <= 150) && t.drawerPts === Math.round((150 * nCorrect) / 3), pts.join(','));
    for (const ph of phones) expected[ph.name] += g.gains[ids[ph.name]] || 0;
    if (turn === 0) {
      await drawer.page.waitForSelector('.gain');
      await sleep(400);
      await shot(host, '03-tv-draw-reveal');
      await shot(drawer.page, '03-phone-draw-reveal');
    }
    await next();
  }
  await waitPhase('menu');
  {
    const g = await G();
    check('캐치마인드가 끝나면 시상 없이 "게임 고르기"로', g.phase === 'menu' && g.awards === undefined && (await host.locator('.rank, .award, .awards').count()) === 0);
    check('옆 점수판 점수 = 맞힌 점수 합', NAMES.every((n) => g.players.find((p) => p.name === n).score === expected[n]), JSON.stringify(expected));
    check('게임 고르기: 두 게임 모두 "1번 했어요"', (await host.locator('.game-card.played').count()) === 2);
    await shot(host, '01-tv-menu-played');
  }

  // TV 새로고침(게임 고르기 화면) → 그대로 이어짐
  await host.reload();
  await waitHost(() => window.__hankyeon && window.__hankyeon.G.phase === 'menu');
  await waitHost(() => window.__hankyeon.G.players.filter((p) => p.connected).length === 4, null, 60000);
  check('TV 새로고침 → 같은 방·게임 고르기 그대로, 참가자 자동 재접속', (await G()).code === code && (await G()).players.every((p) => p.connected && Object.keys(p.bal).length >= 12));

  // 같은 게임 한 판 더
  step('3-2. 캐치마인드 한 판 더(같은 게임 다시 고르기)');
  await host.click('[data-act="game"][data-v="draw"]');
  await waitPhase('intro', 'draw');
  check('같은 게임을 다시 고를 수 있음(GAME 3)', (await host.locator('.intro-no').textContent()) === 'GAME 3');
  await next();
  await waitPhase('pick', 'draw');
  {
    const g = await G();
    check('한 판 더: 점수는 0부터 다시', g.players.every((p) => p.score === 0) && g.counts.draw === 2);
    const drawer = phoneById(g.draw.turn.drawer);
    await drawer.page.waitForSelector('[data-act="pick"]');
    const choices = await drawer.page.locator('[data-act="pick"]').allTextContents();
    check('한 판 더: 제시어는 여전히 크리스마스 목록, 이미 나온 정답은 안 나옴', choices.every((w) => words.xmas.includes(w)) && !choices.some((w) => usedWords.includes(w)), choices.join(', '));
    seenChoices.push(...choices);
    check(`지금까지 나온 제시어 ${seenChoices.length}개 모두 크리스마스 묶음`, seenChoices.every((w) => words.xmas.includes(w) && !words.general.includes(w)));
  }
  await host.click('[data-act="skip"]');
  await waitPhase('menu');
  check('진행 중에도 "게임 고르기로" 돌아갈 수 있음', true);

  // ───────── 4. 늦게 온 사람 + 밸런스 이어서 ─────────
  step('4. 늦게 온 참가자, 밸런스 게임 이어서');
  const late = await newPhone('늦은이');
  await late.page.goto(`${BASE}/play.html?room=${code}`);
  await late.page.fill('#nameInput', '늦은이');
  await late.page.click('#nameForm button');
  await late.page.waitForSelector('.balq', { timeout: 30000 });
  await host.waitForFunction(() => document.querySelector('.menu-wait').textContent.includes('늦은이'));
  check('늦게 온 사람도 밸런스 질문부터(TV에 "아직 입장 중" 표시)', (await late.page.locator('.bal-prog span').textContent()) === '1 / 12');
  await shot(host, '01-tv-menu-late');
  await answerBalance(late.page, () => 'b');
  await host.waitForFunction(() => document.querySelector('.menu-wait').textContent.includes('5명 모두 준비 완료'));
  await late.page.waitForFunction(() => document.querySelector('#app h1') && document.querySelector('#app h1').textContent.includes('고르는 중'));
  check('다 고르면 바로 합류(게임 고르기 대기 화면)', true);
  await host.click('[data-act="game"][data-v="balance"]');
  await waitPhase('intro', 'balance');
  await next();
  await waitPhase('show', 'balance');
  check('밸런스 다시 고르면 안 한 질문부터 이어서(Q 4/12)', (await host.locator('#dynView .q-no').textContent()) === 'Q 4/12' && (await host.locator('.bal-card.a p').textContent()) === questions[3].a);
  await next();
  await waitPhase('reveal', 'balance');
  {
    const want = [...votesOf(3), 'b'];
    const na = want.filter((v) => v === 'a').length;
    const pctA = Math.round((na / 5) * 100);
    const pcts = await host.locator('.bal-pct').allTextContents();
    check('늦게 온 사람의 답도 공개에 포함(5명)', pcts.join(',') === `${pctA}%,${100 - pctA}%` && (await host.locator('.bal-card.b .chip').allTextContents()).includes('늦은이'), pcts.join(','));
  }
  await host.click('[data-act="skip"]');
  await waitPhase('menu');

  // 로비로 돌아갔다가 다시
  await host.click('[data-act="lobby"]');
  await waitPhase('lobby');
  check('게임 고르기 → 로비(설정·질문 편집용), 참가자·답 유지', (await G()).players.length === 5 && (await host.locator('.slot.ready').count()) === 5 && (await host.locator('#startBtn').textContent()).includes('게임 고르기로'));
  await sleep(450); // 연타 방지 시간만큼 쉬었다가
  await host.click('#startBtn');
  await waitPhase('menu');

  // ───────── 5. 끝내기 ─────────
  step('5. 끝내기(시상·순위 없이 마무리 인사)');
  await host.click('[data-act="end"]');
  await waitPhase('end');
  await phones[0].page.waitForSelector('.end');
  {
    const tv = await host.locator('#dynView').textContent();
    check('TV 마무리 화면 "즐거웠어요!"', (await host.locator('.bye h1').textContent()) === '즐거웠어요!' && tv.includes('메리 미리 크리스마스'));
    check('순위·시상·점수 화면 없음(TV)', (await host.locator('.rank, .award, .awards, .rank-score').count()) === 0 && !/\d+점|\d위|상$/.test(tv));
    const ph = await phones[0].page.locator('#app').textContent();
    check('휴대폰도 "즐거웠어요!"만(순위·점수 없음)', ph.includes('즐거웠어요') && !/\d+점|\d위/.test(ph) && (await phones[0].page.locator('.rank').count()) === 0);
    await sleep(600);
    await shot(host, '04-tv-bye');
    await shot(phones[0].page, '04-phone-bye');
  }
  await host.click('[data-act="menu"]');
  await waitPhase('menu');
  check('마무리 화면에서 "게임 더 하기"로 돌아갈 수 있음', true);
  await host.click('[data-act="end"]');
  await waitPhase('end');
  await T.finish();
} catch (err) {
  await T.finish(err);
}

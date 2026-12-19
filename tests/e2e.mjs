// "전체 게임쇼" 모드 자동 테스트 (TMI·진실거짓 포함)
// 방장(TV) 1 + 참가자(휴대폰 크기) 4명을 실제 브라우저로 띄워
// 입장(이름 → 취향 3개 → 밸런스 답 → 소개 작성) → 게임 고르기 → 밸런스 · TMI · 진실거짓 · 캐치마인드 → 끝내기 까지 돌린다.
// 크리스마스 파티 모드 테스트는 xmas.mjs. 실제 공개 PeerJS 서버로 연결하므로 인터넷이 필요하다.
//   cd tests && npm install && npm test
// 스크린샷은 ../docs/full/ 에 저장된다. (HEADED=1 로 실행하면 창이 보인다)
import { setup, sleep, answerBalance, fillTastes } from './lib.mjs';

const T = await setup({ port: 8765, shots: 'docs/full' });
const { BASE, check, step, shot, newPhone } = T;
const NAMES = ['민지', '철수', '영희', '한켠지기'];
const LIE_AT = [2, 0, 1, 2];
const TASTES = NAMES.map((n) => [`${n}의 취향 하나`, `${n}의 취향 둘`, `${n}의 취향 셋`]);
// 밸런스 질문 j에 대한 참가자 i의 답: 민지·철수·영희는 a, 한켠지기는 b (2번째 질문만 영희도 b)
const PICK = (i) => (j) => (i === 3 || (i === 2 && j === 1) ? 'b' : 'a');

try {
  // ───────── 0. 로비 ─────────
  step('0. 로비: 방 만들기, 입장, 소개 작성');
  const { page: host } = await T.newHost();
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
  await host.click('[data-act="mode"][data-v="full"]');
  check('전체 게임쇼 모드로 전환(기본은 크리스마스 파티)', (await G()).settings.mode === 'full' && (await host.locator('#lobbyTitle').textContent()) === 'TMI 게임쇼' && !(await host.evaluate(() => document.body.classList.contains('xmas'))));
  check('참가 주소에 방 코드 포함', (await host.locator('#joinUrl').textContent()).includes(`play.html?room=${code}&t=f`));
  const NQ = await host.evaluate(() => window.__hankyeon.balancePool().length);
  check('전체 모드 밸런스 질문 17개(크리스마스 파티 모드와 같은 목록)', NQ === 17, `${NQ}개`);

  const phones = [];
  for (const [i, name] of NAMES.entries()) {
    const ph = await newPhone(name);
    await ph.page.goto(`${BASE}/play.html?room=${code}&t=f`);
    await ph.page.fill('#nameInput', name);
    if (i === 0) {
      check('전체 모드 휴대폰은 기본(한켠) 꾸밈', !(await ph.page.evaluate(() => document.body.classList.contains('xmas'))) && (await ph.page.locator('.logo').textContent()).includes('TMI 게임쇼'));
      await shot(ph.page, '00-phone-join');
    }
    await ph.page.click('#nameForm button');
    await ph.page.waitForSelector('#tasteForm', { timeout: 30000 });
    if (i === 0) {
      check('전체 모드도 이름 다음은 "내 취향 3개"', (await ph.page.locator('#app h1').textContent()).includes('내 취향 3개') && (await ph.page.locator('#tasteGo').isDisabled()));
      await shot(ph.page, '00-phone-tastes');
    }
    await fillTastes(ph.page, TASTES[i]);
    await ph.page.waitForSelector('.balq', { timeout: 30000 });
    phones.push({ name, ...ph });
  }
  check('참가자 4명 입장(취향 3개씩 전달)', (await G()).players.length === 4 && (await G()).players.every((p, i) => p.tastes.join('|') === TASTES[i].join('|')));
  await host.waitForSelector('.slot.writing');
  check('TV에 "고르는 중" 표시', (await host.locator('.slot.writing').count()) === 4 && (await host.locator('.slot.writing span').first().textContent()) === `고르는 중 0/${NQ}`);
  // 입장 1단계: 밸런스 질문 전부 고르기 → 2단계: 소개 작성
  await shot(phones[0].page, '00-phone-balance-pick');
  for (const [i, ph] of phones.entries()) {
    await answerBalance(ph.page, PICK(i));
    await ph.page.waitForSelector('.profile', { timeout: 30000 });
  }
  await host.waitForFunction(() => [...document.querySelectorAll('.slot.writing span')].every((x) => x.textContent.includes('소개 쓰는 중')));
  check('밸런스를 다 고르면 소개 작성으로(TV "소개 쓰는 중")', (await host.locator('.slot.writing').count()) === 4 && (await G()).players.every((p) => Object.keys(p.bal).length === NQ && !p.profile));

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
      if (i <= 8) await ph.page.waitForSelector('#tasteForm', { timeout: 30000 });
    }
    await extra[4].page.waitForSelector('.err', { timeout: 30000 });
    check('9번째 참가자는 "꽉 찼어요"로 거절', (await extra[4].page.locator('.err').textContent()).includes('꽉 찼'));
    check('TV 참가자 8/8', (await host.locator('#playerCount').textContent()) === '8/8');
    for (const ph of extra) await ph.ctx.close();
    await waitHost(() => window.__hankyeon.G.players.length === 4, null, 40000);
    check('아무것도 안 하고 나간 손님은 로비에서 자동 정리', (await G()).players.length === 4);
  }

  // 설정 바꾸기: 회사 얘기 카운터 켜기
  await host.click(`[data-act="set"][data-k="work"][data-v='true']`);
  check('설정 변경 반영', (await G()).settings.work === true && (await host.locator('[data-k="balanceCount"]').count()) === 0);

  // 점수는 게임마다 0부터 다시 센다.
  const expected = Object.fromEntries(NAMES.map((n) => [n, 0]));
  const resetExpected = () => { for (const n of NAMES) expected[n] = 0; };
  const pickGame = async (stage) => { await sleep(450); await host.click(`[data-act="game"][data-v="${stage}"]`); await waitPhase('intro', stage); };
  const idOf = async (name) => (await G()).players.find((p) => p.name === name).id;
  const ids = {};
  for (const n of NAMES) ids[n] = await idOf(n);
  const phoneById = (id) => phones.find((ph) => ids[ph.name] === id);
  const scoresMatch = async (label) => {
    const g = await G();
    const actual = Object.fromEntries(g.players.map((p) => [p.name, p.score]));
    check(`${label}: 점수가 예상과 일치`, NAMES.every((n) => actual[n] === expected[n]), JSON.stringify(actual));
  };

  // ───────── 1. 게임 고르기 + 밸런스 게임 ─────────
  step('1. 게임 고르기 → 밸런스 게임');
  check('전체 모드 로비에는 크리스마스 전용 "올해 있었던 일"(시작 버튼·설정·문항 편집)이 없음', !(await host.locator('#startYearBtn').isVisible()) && (await host.locator('[data-k="yearMax"]').count()) === 0 && (await host.locator('#editYearBtn').count()) === 0);
  await host.click('#startBtn');
  await waitPhase('menu');
  {
    const titles = await host.locator('.game-card b').allTextContents();
    check('게임 고르기: 전체 모드는 게임 4가지', titles.join(',') === '밸런스 게임,이 TMI, 누구게?,두 개의 진실, 하나의 거짓말,캐치마인드', titles.join(' / '));
    await shot(host, '01-tv-menu');
  }
  await pickGame('balance');
  await phones[0].page.waitForSelector('.stage-no');
  await shot(host, '01-tv-balance-intro');
  await shot(phones[0].page, '01-phone-balance-intro');
  await host.keyboard.press('Space'); // 스페이스바로 진행
  for (let q = 0; q < 3; q++) {
    await waitHost((n) => { const g = window.__hankyeon.G; return g.phase === 'show' && g.balance.idx === n; }, q);
    if (q === 0) {
      await phones[0].page.waitForSelector('.choice.bal.static');
      check('밸런스: 다시 투표하지 않고 질문만 먼저 보여 줌', (await host.locator('.bal-pct').count()) === 0 && (await phones[0].page.locator('[data-act="vote"]').count()) === 0);
      await shot(host, '01-tv-balance-question');
      await shot(phones[0].page, '01-phone-balance-question');
    }
    await next();
    await waitPhase('reveal', 'balance');
    const g = await G();
    const votes = Object.values(g.balance.list[q].votes);
    check(`밸런스 Q${q + 1}: 입장 때 고른 답 집계`, votes.filter((v) => v === 'a').length === (q === 1 ? 2 : 3) && votes.filter((v) => v === 'b').length === (q === 1 ? 2 : 1));
    if (q === 0) {
      const pcts = await host.locator('.bal-pct').allTextContents();
      check('밸런스: 비율 표시 75% / 25%', pcts.join(',') === '75%,25%', pcts.join(','));
      check('밸런스: 몇 표인지도 표시(3표 / 1표)', (await host.locator('.bal .bal-n').allTextContents()).join(',') === '3표,1표');
      const aNames = await host.locator('.bal-card.a .chip').allTextContents();
      check('밸런스: 어느 쪽인지 이름 공개', aNames.join(',') === '민지,철수,영희', aNames.join(','));
      await phones[3].page.waitForSelector('.bar.mine');
      await sleep(700);
      await shot(host, '01-tv-balance-result');
      await shot(phones[3].page, '01-phone-balance-result');
    }
    await next();
  }
  await waitHost(() => { const g = window.__hankyeon.G; return g.phase === 'show' && g.balance.idx === 3; });
  await host.click('[data-act="skip"]'); // 3개만 하고 게임 고르기로(확인 창 자동 수락)
  await waitPhase('menu');
  await scoresMatch('밸런스(점수 없음)');

  // ───────── 2. 이 TMI, 누구게? ─────────
  step('2. 이 TMI, 누구게?');
  await pickGame('tmi');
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
  await waitPhase('menu');
  await scoresMatch('TMI');
  check('TMI가 끝나면 게임 고르기로(다음 게임이 자동으로 이어지지 않음)', (await G()).phase === 'menu' && (await G()).counts.tmi === 1);

  // ───────── 3. 두 개의 진실, 하나의 거짓말 ─────────
  step('3. 두 개의 진실, 하나의 거짓말');
  resetExpected();
  await pickGame('lie');
  check('새 게임을 시작하면 점수는 0부터', true);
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
      await fresh.page.goto(`${BASE}/play.html?room=${code}&t=f`);
      await fresh.page.fill('#nameInput', victim.name);
      await fresh.page.click('#nameForm button');
      await fresh.page.waitForSelector('[data-act="vote"]:not([disabled])', { timeout: 30000 });
      const top = await fresh.page.locator('#topScore').textContent();
      check('같은 이름으로 재입장 → 점수·취향·밸런스 답·소개 이어받음(다시 쓰지 않음)', top.startsWith(`${before}점`) && (await G()).players.length === 4, top);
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
  await waitPhase('menu');
  await scoresMatch('진실·거짓');

  // 회사 얘기 카운터
  await host.locator('#workCounter [data-act="work"]').first().click();
  await host.locator('#workCounter [data-act="work"]').first().click();
  check('회사 얘기 카운터 +1씩 증가', (await G()).players[0].work === 2);

  // ───────── 4. 보너스: 캐치마인드 ─────────
  step('4. 캐치마인드');
  resetExpected();
  await pickGame('draw');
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
    if (turn === 0) check('그리는 순서 기본값: 입장 순서대로 한 번씩', JSON.stringify(g.draw.order) === JSON.stringify(g.players.map((p) => p.id)) && g.draw.turn.drawer === g.players[0].id && (await host.locator('#dvTurn').textContent()) === '그림 1/4');
    if (turn === 0) check('그리는 시간 기본값 60초', g.settings.drawSec === 60 && g.totalMs === 60000 && g.deadline - g.savedAt <= 60000, `${g.totalMs / 1000}초`);
    await drawer.page.waitForSelector('#pad');
    check(`그림 ${turn + 1}: TV에는 제시어 대신 글자 수만`, !(await host.locator('#drawView').textContent()).includes(word));
    {
      const topic = await host.evaluate((w) => window.__hankyeon.wordInfo(w).topic, word);
      await guessers[0].page.waitForSelector('#guessInput');
      check(`그림 ${turn + 1}: 주제 "${topic}"가 TV와 답 적는 휴대폰에 표시(정답은 숨김)`, !!topic && (await host.locator('#dvTopic').isVisible()) && (await host.locator('#dvTopic b').textContent()) === topic && (await guessers[0].page.locator('.topic b').textContent()) === topic && !(await guessers[0].page.locator('#app').textContent()).includes(word));
    }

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
    const scoreBefore = (await G()).players.map((p) => p.score).join(',');
    const plain = word.replace(/ /g, '');
    const sentCount = (n) => waitHost((k) => Object.keys(window.__hankyeon.G.draw.turn.answers).length === k, n);
    // 답을 내면 TV에는 제출 여부만 나온다(무엇을 적었는지, 맞았는지는 가림)
    await guess(guessers[0], '전혀다른답');
    await sentCount(1);
    await host.waitForSelector('.fi.sent');
    check(`그림 ${turn + 1}: 낸 답은 TV에 보이지 않고 제출 여부만`, !(await host.locator('#drawView').textContent()).includes('전혀다른답') && (await host.locator('.dv-count').textContent()).includes('1/3명'));
    // 거의 맞힌 답도 그리는 동안에는 아무 표시가 없다
    const near = [...plain].slice(0, -1).join('') + '훗';
    await guess(guessers[1], near);
    await sentCount(2);
    await guessers[1].page.waitForSelector('.sent-card');
    check(`그림 ${turn + 1}: 휴대폰에는 "제출 완료"만(아까운 답·정답 여부를 알려 주지 않음)`, (await guessers[1].page.locator('.sent-card b').textContent()) === near && !/정답!|아까워요|땡/.test(await guessers[1].page.locator('#app').innerText()) && !(await host.locator('#drawView').textContent()).includes(near));
    if (turn === 0) {
      await sleep(300);
      await shot(host, '04-tv-draw-drawing');
      await shot(drawer.page, '04-phone-draw-pad');
      await shot(guessers[1].page, '04-phone-draw-guess');
    }
    // 답 바꾸기 → 정답(띄어쓰기를 빼도 인정). 마지막으로 낸 답이 그 사람 답
    await guess(guessers[0], plain);
    await waitHost(([id, x]) => { const a = window.__hankyeon.G.draw.turn.answers[id]; return !!a && a.text === x; }, [ids[guessers[0].name], plain]);
    await sleep(2000); // 먼저 낸 사람이 더 높은 점수를 받는지 보려고 간격을 둔다
    await guess(guessers[1], word);
    await waitHost(([id, x]) => { const a = window.__hankyeon.G.draw.turn.answers[id]; return !!a && a.text === x; }, [ids[guessers[1].name], word]);
    // 세 번째 사람: 짝수 번째 그림은 아까운 답(오답), 홀수 번째 그림은 정답
    await guess(guessers[2], turn % 2 === 0 ? near : word);
    await sentCount(3);
    await sleep(1500);
    check(`그림 ${turn + 1}: 모두 답을 내도 저절로 끝나지 않고, 점수도 아직 그대로`, (await G()).phase === 'drawing' && (await G()).players.map((p) => p.score).join(',') === scoreBefore && (await guessers[0].page.locator('.gain').count()) === 0);
    await next(); // 그만 그리기
    await waitPhase('closed', 'draw');
    check(`그림 ${turn + 1}: 그리기 끝 → 답은 아직 가림, 다음 버튼 "답 공개"`, (await host.locator('#nextLabel').textContent()) === '답 공개 ▶' && !(await host.locator('#drawView').textContent()).includes(near) && !(await host.locator('#drawView').textContent()).includes(word));
    await next(); // 답 공개
    await waitPhase('answers', 'draw');
    await guessers[2].page.waitForSelector('.ans-row');
    {
      const rows = await host.locator('#dvFeed .fi span').allTextContents();
      check(`그림 ${turn + 1}: 답 공개 → 적은 답이 모두 보이고 맞았는지는 표시하지 않음, 점수 그대로`, rows.length === 3 && rows.includes(plain) && rows.includes(word) && (await host.locator('#dvFeed .fi.ok, #dvFeed .fi em').count()) === 0 && (await host.locator('#dvHint .answer').count()) === 0 && (await host.locator('#nextLabel').textContent()) === '정답 공개 ▶' && (await G()).players.map((p) => p.score).join(',') === scoreBefore && (await guessers[2].page.locator('.ans-row.ok, .gain').count()) === 0, rows.join(' / '));
      if (turn === 0) { await shot(host, '04-tv-draw-answers'); await shot(guessers[2].page, '04-phone-draw-answers'); }
    }
    await next(); // 정답 공개
    await waitPhase('reveal', 'draw');
    await guessers[0].page.waitForSelector('.gain');
    if (turn === 0) await shot(guessers[0].page, '04-phone-draw-correct');
    g = await G();
    const t = g.draw.turn;
    const nCorrect = turn % 2 === 0 ? 2 : 3;
    const pts = [guessers[0], guessers[1]].map((ph) => t.guessed[ids[ph.name]].pts);
    check(`그림 ${turn + 1}: 정답 공개 때 점수 반영 — 맞힌 사람 ${nCorrect}/3, 빨리 낸 사람이 높은 점수(50~150)`, t.correct === nCorrect && t.total === 3 && Object.values(t.guessed).every((x) => x.pts >= 50 && x.pts <= 150) && pts[0] > pts[1], pts.join(','));
    check(`그림 ${turn + 1}: 그린 사람 점수 = 150 × 맞힌 비율`, t.drawerPts === Math.round((150 * nCorrect) / 3), String(t.drawerPts));
    check(`그림 ${turn + 1}: TV에 맞힌 사람 ✅ 표시${turn % 2 === 0 ? ', 아까운 답은 🤏' : ''}`, (await host.locator('#dvFeed .fi.ok').count()) === nCorrect && (await host.locator('#dvFeed .fi.close').count()) === (turn % 2 === 0 && plain.length >= 2 ? 1 : 0) && (await host.locator('#dvHint .answer').textContent()) === word);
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
  await waitPhase('menu');
  await scoresMatch('캐치마인드');
  check('전체 모드 제시어는 크리스마스 + 일반 묶음 모두', await host.evaluate(() => {
    const lines = (t) => t.split('\n').map((x) => x.split('/')[0].trim()).filter((x) => x && !x.startsWith('#') && !x.startsWith('[')); // [주제] 줄과 "/ 초성 끔"은 뺀다
    const pool = window.__hankyeon.wordPool();
    return pool.length === lines(window.HANKYEON_WORDS_XMAS).length + lines(window.HANKYEON_WORDS).length;
  }));

  // ───────── 5. 끝내기 ─────────
  step('5. 끝내기(시상·순위 없음)');
  {
    check('게임 고르기: 네 게임 모두 "했어요" 표시', (await host.locator('.game-card.played').count()) === 4);
    await shot(host, '05-tv-menu-played');
    await sleep(450);
    await host.click('[data-act="end"]');
    await waitPhase('end');
    await phones[0].page.waitForSelector('.end');
    const tv = await host.locator('#dynView').textContent();
    check('마무리 화면 "즐거웠어요!"만(순위·시상 없음)', (await host.locator('.bye h1').textContent()) === '즐거웠어요!' && (await host.locator('.rank, .award, .awards').count()) === 0 && !/\d+점|\d위/.test(tv) && (await G()).awards === undefined);
    const ph = await phones[0].page.locator('#app').textContent();
    check('휴대폰 마무리 화면에도 순위·점수 없음', ph.includes('즐거웠어요') && !/\d+점|\d위/.test(ph));
    await sleep(600);
    await shot(host, '05-tv-bye');
    await shot(phones[0].page, '05-phone-bye');
  }

  // 게임 더 하기 → 로비 → 다시 게임 고르기
  await host.click('[data-act="menu"]');
  await waitPhase('menu');
  await host.click('[data-act="lobby"]');
  await waitPhase('lobby');
  {
    const g = await G();
    check('게임 고르기 → 로비: 참가자·밸런스 답·소개 유지', g.players.length === 4 && g.players.every((p) => p.profile && Object.keys(p.bal).length === NQ) && (await host.locator('.slot.ready').count()) === 4);
  }
  await sleep(450);
  await host.click('#startBtn');
  await waitPhase('menu');

  // 안내 화면·진행 중 모두 "게임 고르기로" 돌아가기
  await pickGame('tmi');
  await host.click('[data-act="skip"]');
  await waitPhase('menu');
  await pickGame('draw');
  await next();
  await waitPhase('pick', 'draw');
  await host.click('[data-act="skip"]'); // 진행 중(확인 창 자동 수락)
  await waitPhase('menu');
  check('안내 화면·진행 중 모두 "게임 고르기로" 돌아가기', true);

  // ───────── 6. 참가자 전체 리셋(전체 게임쇼 모드) ─────────
  step('6. 참가자 전체 리셋');
  {
    const before = await G();
    await host.click('.menu-foot [data-act="reset"]');
    await host.waitForSelector('#confirm:not([hidden])');
    await host.click('#cfYes');
    await waitHost(() => window.__hankyeon.G.players.length === 0);
    const g = await G();
    check('리셋: 참가자·점수·소개·진행 기록이 비워지고 로비로, 방 코드·모드는 그대로', g.phase === 'lobby' && g.code === before.code && g.settings.mode === 'full' && g.tmi === null && g.lie === null && g.draw === null && !g.played && g.epoch !== before.epoch);
    for (const ph of phones) await ph.page.waitForSelector('.reset-note', { timeout: 30000 });
    const ls = await phones[0].page.evaluate(() => ['hankyeon-me-v1', 'hankyeon-draft-v1', 'hankyeon-tastes-v1'].map((k) => localStorage.getItem(k)));
    check('리셋: 휴대폰은 첫 화면으로, 저장된 이름·취향·소개가 지워짐', ls.every((x) => x === null) && (await phones[0].page.inputValue('#nameInput')) === '' && (await phones[0].page.locator('.logo').textContent()).includes('TMI 게임쇼') && (await phones[0].page.locator('.room-line').textContent()).includes(before.code));
    await phones[0].page.fill('#nameInput', '민지');
    await phones[0].page.click('#nameForm button');
    await phones[0].page.waitForSelector('#tasteForm', { timeout: 30000 });
    const again = await G();
    check('리셋 후 같은 이름으로 들어오면 새 참가자(소개·점수 없음)', again.players.length === 1 && again.players[0].score === 0 && !again.players[0].profile && !again.players[0].tastes);
  }
  await T.finish();
} catch (err) {
  await T.finish(err);
}

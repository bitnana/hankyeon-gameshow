// 크리스마스 파티 모드("메리 크리스마스") 자동 테스트
// 방장(TV) 1 + 참가자(휴대폰 크기) 4명(+늦게 온 1명)을 실제 브라우저로 띄운다.
//  - 첫 화면(이름 입력) 맨 아래 "관리자 모드" → 비밀번호 → 관리자(TV) 화면
//  - 모드 전환, 문항 편집·저장·되돌리기(밸런스 질문, 캐치마인드 제시어)
//  - 입장: 이름 → 내 취향 3개 → 밸런스 질문 전부 → 대기
//  - 산타 썰매(SVG) 지나가기, 참가자 취향 보기(이름을 가렸다가 공개) → 게임 고르기 → 밸런스 게임(미리 받은 답 공개) → 캐치마인드(크리스마스 제시어만) → 끝내기
// 실제 공개 PeerJS 서버로 연결하므로 인터넷이 필요하다.   cd tests && npm install && npm test
// 스크린샷은 ../docs/xmas/ 에 저장된다. (HEADED=1 로 실행하면 창이 보인다)
import { setup, sleep, answerBalance, fillTastes, ADMIN_PASSWORD } from './lib.mjs';

const T = await setup({ port: 8767, shots: 'docs/xmas' });
const { BASE, check, step, shot, newPhone } = T;
const NAMES = ['민지', '철수', '영희', '한켠지기'];
const TASTES = [['겨울 바다 산책', '매운 떡볶이', '90년대 발라드'], ['와인', '보드게임', '새벽 러닝'], ['고양이 영상', '뜨개질', '핫초코'], ['심야 영화', 'LP 모으기', '동네 빵집 탐방']];
// 질문 j에 대한 참가자 i의 답: 짝수 번째 질문은 a,a,a,b / 홀수 번째 질문은 a,b,b,b
const PICK = (i) => (j) => (i === 0 ? 'a' : i === 3 ? 'b' : j % 2 === 0 ? 'a' : 'b');

// 산타 썰매: 움직임을 멈추고 한 바퀴 중 원하는 지점(0~1)으로 옮긴 뒤 그때의 위치를 돌려준다.
const sledAt = (page, prog) => page.evaluate((prog) => {
  const fly = document.querySelector('#santa .santa-fly');
  if (!fly) return null;
  const a = fly.getAnimations()[0];
  let cycle = 0;
  if (a) { const t = a.effect.getComputedTiming(); cycle = t.duration; a.pause(); a.currentTime = t.delay + t.duration * prog; }
  const r = fly.querySelector('svg').getBoundingClientRect();
  return { x: r.left, y: r.top, r: r.right, b: r.bottom, cycle };
}, prog);
const sledGo = (page) => page.evaluate(() => document.querySelector('#santa .santa-fly').getAnimations().forEach((a) => a.play()));
// 지금 썰매가 있는 자리가 sels(글자·버튼)와 겹치는지, 눌림을 가로채는지
const sledInfo = (page, sels) => page.evaluate((sels) => {
  const box = document.querySelector('#santa');
  const svg = box.querySelector('svg');
  const s = svg.getBoundingClientRect();
  const hit = (sel) => [...document.querySelectorAll(sel)].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.left < s.right && r.right > s.left && r.top < s.bottom && r.bottom > s.top; });
  const top = document.elementFromPoint(s.left + s.width / 2, s.top + s.height / 2);
  return { display: getComputedStyle(box).display, pe: getComputedStyle(box).pointerEvents, imgs: box.querySelectorAll('img, image').length, svg: !!svg, aria: box.getAttribute('aria-hidden'), overlaps: sels.filter(hit), through: !top || !box.contains(top), vw: innerWidth };
}, sels);
const sledShown = (page) => page.evaluate(() => { const el = document.querySelector('#santa'); return !!el && getComputedStyle(el).display !== 'none'; });

try {
  // ───────── 0. 첫 화면 → 관리자 모드(비밀번호) ─────────
  step('0. 첫 화면(이름 입력) → 맨 아래 "관리자 모드" → 비밀번호');
  {
    const first = await newPhone('첫 화면');
    await first.page.goto(`${BASE}/`);
    await first.page.waitForSelector('#nameInput');
    check('사이트 첫 화면 = 참가자 이름 입력(play.html)', first.page.url().endsWith('/play.html') && (await first.page.evaluate(() => document.activeElement && document.activeElement.id)) === 'nameInput');
    const pos = await first.page.evaluate(() => {
      const r = (sel) => document.querySelector(sel).getBoundingClientRect();
      return { link: r('.admin-link'), form: r('#nameForm'), vh: innerHeight, text: document.querySelector('.admin-link').textContent };
    });
    check('첫 화면 맨 아래에 "관리자 모드" 버튼', pos.text.includes('관리자 모드') && pos.link.top > pos.form.bottom && pos.link.bottom > pos.vh * 0.8 && pos.link.bottom <= pos.vh, `위치 ${Math.round(pos.link.top)}~${Math.round(pos.link.bottom)} / 화면 ${pos.vh}`);
    check('주소에 방 코드가 없으면 이름 아래에 방 코드 칸', (await first.page.locator('#roomInput').count()) === 1);
    check('휴대폰 첫 화면 큰 제목 "메리 크리스마스"', (await first.page.locator('.logo b').textContent()) === '메리 크리스마스' && (await first.page.title()) === '메리 크리스마스' && !(await first.page.locator('body').innerText()).includes('솔로들의'));
    {
      const s0 = await sledAt(first.page, 0);
      const s1 = await sledAt(first.page, 0.1);
      const s3 = await sledAt(first.page, 0.4);
      const s2 = await sledAt(first.page, 0.22); // 지나가는 중(이 상태로 스크린샷을 찍는다)
      const si = await sledInfo(first.page, ['.logo', '#nameForm', '.fine', '.admin-link']);
      check('휴대폰 첫 화면에 산타 썰매(그림 파일 없이 SVG)', si.svg && si.imgs === 0 && si.display === 'block' && si.aria === 'true', JSON.stringify(si));
      check('썰매는 화면 밖 왼쪽에서 나와 오른쪽 밖으로 지나감', s0.r <= 1 && s1.x > s0.x + 20 && s2.x > s1.x && s2.x > 0 && s2.r < si.vw && s3.x >= si.vw - 1, [s0, s1, s2, s3].map((v) => Math.round(v.x)).join(' → '));
      check('가끔 지나감(한 바퀴 20~40초)', s2.cycle >= 20000 && s2.cycle <= 40000, `${s2.cycle / 1000}초`);
      check('썰매가 제목·입력 칸·버튼을 가리지 않고 눌림도 가로채지 않음', si.overlaps.length === 0 && si.pe === 'none' && si.through, JSON.stringify(si.overlaps));
    }
    await shot(first.page, '00-phone-first');
    await first.page.emulateMedia({ reducedMotion: 'reduce' });
    check('움직임 줄이기(prefers-reduced-motion)면 썰매가 멈춤', await first.page.evaluate(() => { const f = document.querySelector('.santa-fly'); const r = f.querySelector('svg').getBoundingClientRect(); return getComputedStyle(f).animationName === 'none' && getComputedStyle(f.querySelector('svg')).animationName === 'none' && f.getAnimations().length === 0 && r.left >= 0 && r.right <= innerWidth; }));
    await first.ctx.close();

    const { ctx, page } = await T.newHost({ locked: true });
    await page.goto(`${BASE}/`);
    await page.click('.admin-link');
    await page.waitForSelector('#gate:not([hidden])');
    check('관리자 모드 → 비밀번호 입력 화면(관리자 화면은 아직 안 열림)', page.url().endsWith('/host.html') && (await page.evaluate(() => !window.__hankyeon && getComputedStyle(document.querySelector('#layout')).visibility === 'hidden')));
    await shot(page, '00-tv-admin-gate');
    await page.fill('#gateInput', '0000');
    await page.press('#gateInput', 'Enter');
    await page.waitForSelector('#gateErr:not([hidden])');
    check('틀린 비밀번호는 거절', (await page.locator('#gateErr').textContent()).includes('비밀번호가 달라요') && (await page.evaluate(() => !window.__hankyeon)) && (await page.locator('#gate').isVisible()));
    check('비밀번호는 config.js 의 adminPassword 값 하나(1234)', ADMIN_PASSWORD === '1234' && (await page.evaluate(() => window.HANKYEON_CONFIG.adminPassword)) === '1234');
    await page.fill('#gateInput', ADMIN_PASSWORD);
    await page.click('#gateForm button');
    await page.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code));
    check('맞는 비밀번호(1234) → 관리자 화면(로비) 열림', !(await page.locator('#gate').isVisible()) && (await page.locator('#lobbyView').isVisible()) && (await page.locator('#qr svg').count()) === 1);
    await page.reload();
    await page.waitForFunction(() => window.__hankyeon);
    check('같은 창에서 새로고침하면 비밀번호를 다시 묻지 않음', !(await page.locator('#gate').isVisible()));
    await ctx.close();
  }

  // ───────── 0. 로비: 모드, 문항 편집 ─────────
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
  // 설문 QR 버튼: 위쪽 띠 맨 오른쪽 끝에 보이고, 타이머와 겹치지 않고, 눌리는지
  const surveyBtnOk = async (label) => {
    const v = await host.evaluate(() => {
      const b = document.querySelector('#surveyBtn');
      const r = b.getBoundingClientRect();
      const bar = document.querySelector('#topbar').getBoundingClientRect();
      const t = document.querySelector('#timer');
      const tr = t.hidden ? null : t.getBoundingClientRect();
      return { shown: r.width > 0 && getComputedStyle(b).visibility === 'visible', inBar: r.top >= bar.top && r.bottom <= bar.bottom, gap: Math.round(innerWidth - r.right), clear: !tr || tr.right <= r.left, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b, timer: !!tr, phase: document.body.dataset.phase };
    });
    check(`설문 버튼: ${label} 화면에서도 맨 오른쪽 위에 보이고 눌림`, v.shown && v.inBar && v.gap >= 0 && v.gap <= 48 && v.clear && v.hit, JSON.stringify(v));
    return v;
  };
  let code = (await G()).code;

  check('기본 모드가 크리스마스 파티', (await G()).settings.mode === 'xmas' && (await hasClass(host, 'xmas')));
  check('제목 "메리 크리스마스"(로비·위쪽 띠·창 제목)', (await host.locator('#lobbyTitle').textContent()) === '메리 크리스마스' && (await host.locator('#brandTitle').textContent()) === '메리 크리스마스' && (await host.title()) === '한켠 메리 크리스마스 · TV 화면' && !(await host.locator('body').innerText()).includes('솔로들의'));
  check('위쪽 띠에는 제목과 next?·설문 버튼만(게임 이름 알약 없음)', (await host.locator('#stepper').count()) === 0 && (await host.locator('#topbar').innerText()).replace(/\s+/g, ' ').trim() === '한켠 메리 크리스마스 next? 📝 설문', await host.locator('#topbar').innerText());
  {
    const s0 = await sledAt(host, 0);
    const s1 = await sledAt(host, 0.1);
    const s3 = await sledAt(host, 0.4);
    const s2 = await sledAt(host, 0.2);
    const si = await sledInfo(host, ['.brand', '#timer', 'button', '#lobbyTitle', '#qr']);
    const bar = await host.evaluate(() => { const r = document.querySelector('#topbar').getBoundingClientRect(); const k = document.querySelector('#sky').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, l: k.left, r: k.right }; });
    check('TV 위쪽 띠 하늘에 산타 썰매(그림 파일 없이 SVG)', si.svg && si.imgs === 0 && si.display === 'block' && s2.y >= bar.top - 1 && s2.b <= bar.bottom + 1, JSON.stringify({ y: s2.y, b: s2.b, bar }));
    check('TV 썰매: 제목 옆에서 나와 오른쪽 끝으로 지나감(한 바퀴 20~40초)', s0.r <= bar.l + 1 && s1.x > s0.x + 20 && s2.x > s1.x && s3.x >= bar.r - 1 && s2.cycle >= 20000 && s2.cycle <= 40000, `${[s0, s1, s2, s3].map((v) => Math.round(v.x)).join(' → ')} · ${s2.cycle / 1000}초`);
    check('TV 썰매가 제목·버튼을 가리지 않고 눌림도 가로채지 않음', si.overlaps.length === 0 && si.pe === 'none' && si.through, JSON.stringify(si.overlaps));
    await sledGo(host);
  }
  {
    const btns = await host.evaluate(() => ['#startBalBtn', '#startDrawBtn', '#startBtn'].map((sel) => { const b = document.querySelector(sel); return { text: b.textContent.trim(), shown: b.getBoundingClientRect().width > 0, off: b.disabled }; }));
    check('로비에 게임마다 시작 버튼: "밸런스 게임 시작" · "캐치마인드 시작"("파티 게임 시작" 한 개가 아님)', btns[0].shown && btns[0].text.endsWith('밸런스 게임 시작') && btns[1].shown && btns[1].text.endsWith('캐치마인드 시작') && !(await host.locator('#lobbyView').textContent()).includes('파티 게임 시작'), btns.map((b) => b.text).join(' | '));
    check('참가자가 없을 때는 시작 버튼이 모두 꺼져 있음', btns.every((b) => b.off));
    check('"게임 고르기" 화면으로 가는 버튼도 남아 있음', btns[2].shown && btns[2].text === '게임 고르기 ▶');
    check('초성 힌트 설정: "15초 남으면" / "끄기"', (await host.locator('[data-k="hint"]').allTextContents()).join('|') === '15초 남으면|끄기' && (await G()).settings.hint === true);
  }
  {
    // 그림 시간: 기본 60초, 관리자가 80·100초로 바꿀 수 있다
    const drawSet = () => host.evaluate(() => ({ sec: window.__hankyeon.G.settings.drawSec, btns: [...document.querySelectorAll('[data-k="drawSec"]')].map((b) => b.textContent).join('|'), on: [...document.querySelectorAll('[data-k="drawSec"].on')].map((b) => b.textContent).join('|') }));
    let d = await drawSet();
    check('그림 시간 기본값 60초(60·80·100초 중 "60초"가 켜져 있음)', d.sec === 60 && d.btns === '60초|80초|100초' && d.on === '60초', `${d.sec}초`);
    await host.click(`[data-act="set"][data-k="drawSec"][data-v='100']`);
    d = await drawSet();
    check('관리자가 그림 시간을 100초로 바꿀 수 있음', d.sec === 100 && d.on === '100초');
    await host.reload();
    await waitHost(() => window.__hankyeon && window.__hankyeon.G.phase === 'lobby');
    d = await drawSet();
    check('직접 고른 그림 시간은 TV를 새로고침해도 그대로(100초)', d.sec === 100 && d.on === '100초' && (await G()).code === code);
    // 기본값이 80초이던 때 저장된 방(표시 없음)은 새 기본값 60초로 한 번 맞춘다
    await host.evaluate(() => { const g = window.__hankyeon.G; g.settings.drawSec = 80; delete g.setV; window.__hankyeon.sync(); });
    await host.reload();
    await waitHost(() => window.__hankyeon && window.__hankyeon.G.phase === 'lobby');
    d = await drawSet();
    check('예전 기본값(80초)으로 저장돼 있던 방 → 새 기본값 60초로', d.sec === 60 && d.on === '60초' && (await G()).code === code);
    await host.click(`[data-act="set"][data-k="drawSec"][data-v='80']`);
    await host.reload();
    await waitHost(() => window.__hankyeon && window.__hankyeon.G.phase === 'lobby');
    d = await drawSet();
    check('그 뒤에 고른 80초는 다시 60초로 바뀌지 않음', d.sec === 80 && d.on === '80초');
    await host.click(`[data-act="set"][data-k="drawSec"][data-v='60']`);
    check('다시 60초로', (await drawSet()).sec === 60);
  }
  check('"밸런스 질문 수" 설정 없음(질문을 전부 씀)', (await host.locator('[data-k="balanceCount"]').count()) === 0 && !(await host.locator('#settings').textContent()).includes('질문 수'));
  check('크리스마스 모드 설정에 TMI 항목 없음', (await host.locator('[data-k="tmiPer"]').count()) === 0);
  check('전구 줄·눈 꾸밈 표시', await host.evaluate(() => getComputedStyle(document.querySelector('#layout'), '::before').backgroundImage.includes('svg') && document.querySelectorAll('#snow i').length > 10 && getComputedStyle(document.querySelector('#snow')).display !== 'none'));

  await host.click('[data-act="mode"][data-v="full"]');
  {
    const g = await G();
    check('전체 게임쇼 모드로 전환: 제목·TMI 설정', g.settings.mode === 'full' && !(await hasClass(host, 'xmas')) && (await host.locator('#lobbyTitle').textContent()) === 'TMI 게임쇼' && (await host.locator('#brandTitle').textContent()) === 'TMI 게임쇼' && (await host.locator('[data-k="tmiPer"]').count()) > 0);
    check('전체 모드에서는 눈·썰매 꾸밈 숨김, 참가 주소에 t=f', (await host.evaluate(() => getComputedStyle(document.querySelector('#snow')).display)) === 'none' && !(await sledShown(host)) && (await host.locator('#joinUrl').textContent()).endsWith(`play.html?room=${code}&t=f`));
    check('전체 모드 밸런스 질문도 같은 17개', (await pool()).length === 17);
    check('전체 모드는 "게임쇼 시작" 버튼 하나(게임별 시작 버튼 숨김)', (await host.locator('#startBtn').textContent()) === '게임쇼 시작 ▶' && !(await host.locator('#startBalBtn').isVisible()) && !(await host.locator('#startDrawBtn').isVisible()));
  }
  await host.click('[data-act="mode"][data-v="xmas"]');
  check('다시 크리스마스 모드로 전환', (await G()).settings.mode === 'xmas' && (await hasClass(host, 'xmas')) && (await host.locator('#joinUrl').textContent()).endsWith(`play.html?room=${code}`));

  step('0. 로비: 밸런스 질문 편집 · 저장 · 되돌리기');
  const defaults = await pool();
  check('크리스마스 기본 밸런스 질문 17개(제목 포함, 순서 그대로)', defaults.length === 17 && defaults.every((q) => q.t && q.a && q.b) && defaults[0].t === '크리스마스 선물' && defaults[2].a === '팥붕' && defaults[16].t === '탕수육' && defaults[16].b === '찍먹', `${defaults.length}개`);
  check('편집 버튼에 "17개 · 기본" 표시', (await host.locator('#editBalanceBtn').textContent()).includes('17개 · 기본'));
  await host.click('#editBalanceBtn');
  await host.waitForSelector('#editor:not([hidden])');
  check('편집 칸에 지금 질문이 한 줄에 하나씩', (await host.inputValue('#edText')).includes('붕어빵: 팥붕 vs 슈붕\n'));
  await shot(host, '00-tv-editor');
  await host.fill('#edText', '레드 와인 vs 화이트 와인\n형식이 틀린 줄\n눈사람 vs 눈싸움\n하나 vs 둘 vs 셋');
  check('형식이 틀린 줄을 저장 전에 알려 줌(줄 번호 포함)', await host.evaluate(() => { const t = document.querySelector('#edStatus'); return t.classList.contains('bad') && t.textContent.includes('2번째 줄') && t.textContent.includes('4번째 줄'); }), (await host.locator('#edStatus').textContent()).slice(0, 60));
  await shot(host, '00-tv-editor-error');
  await host.click('[data-act="ed-save"]');
  await sleep(300);
  check('틀린 줄이 있으면 저장되지 않음', (await host.locator('#editor').isVisible()) && (await pool()).length === 17 && (await host.evaluate(() => localStorage.getItem('hankyeon-balance-custom-v2'))) === null);
  await host.fill('#edText', '레드 와인 vs 화이트 와인\n눈사람 vs 눈싸움\n# 메모는 무시\n\n트리 vs 리스\n귤 vs 군고구마');
  check('고치면 "질문 4개"로 확인', (await host.locator('#edStatus').textContent()).includes('질문 4개') && (await host.evaluate(() => document.querySelector('#edStatus').classList.contains('ok'))));
  await host.click('[data-act="ed-save"]');
  await host.waitForSelector('#editor', { state: 'hidden' });
  {
    const p = await pool();
    const saved = await host.evaluate(() => JSON.parse(localStorage.getItem('hankyeon-balance-custom-v2')));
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
  check('기본값으로 되돌리기: 확인 뒤 기본 17개로 복구', dialogs.some((m) => m.includes('기본 목록으로 되돌릴까요')) && (await pool()).length === 17 && (await host.inputValue('#edText')).includes('붕어빵: 팥붕 vs 슈붕') && (await host.evaluate(() => localStorage.getItem('hankyeon-balance-custom-v2'))) === '{}');
  await host.click('[data-act="ed-close"]');
  await host.waitForSelector('#editor', { state: 'hidden' });
  check('되돌린 뒤 편집 버튼 "17개 · 기본"', (await host.locator('#editBalanceBtn').textContent()).includes('17개 · 기본'));

  step('0. 로비: 캐치마인드 제시어 편집 · 저장 · 되돌리기');
  {
    const wpool = () => host.evaluate(() => window.__hankyeon.wordPool());
    const nDefault = (await wpool()).length;
    check('제시어 편집 버튼에 "N개 · 기본" 표시', (await host.locator('#editWordsBtn').textContent()).includes(`${nDefault}개 · 기본`), `${nDefault}개`);
    await host.click('#editWordsBtn');
    await host.waitForSelector('#editor:not([hidden])');
    // 기본 화면: 문제마다 주제 칸과 초성 힌트 켬/끔이 있는 목록
    const edRows = () => host.evaluate(() => [...document.querySelectorAll('#edRows .ed-row')].map((r) => ({ w: r.querySelector('.ed-w').value, topic: r.querySelector('.ed-t').value, hint: r.querySelector('[data-f="hint"]').checked, bad: r.classList.contains('bad') })));
    const edStatus = async () => (await host.locator('#edStatus').textContent()).trim();
    let rows = await edRows();
    const nTopics = new Set(rows.map((r) => r.topic)).size;
    check('제시어 편집 창: 문제마다 주제 칸 + "초성 힌트 보이기" 켬/끔(기본은 모두 켬)', (await host.locator('#edTitle').textContent()).includes('제시어 편집') && (await host.locator('#edTabs button.on').textContent()) === '캐치마인드 제시어' && rows.length === nDefault && rows[0].w === '루돌프' && rows.every((r) => r.topic && r.hint) && !(await host.locator('#edText').isVisible()), `${rows.length}줄 · 주제 ${nTopics}가지`);
    check('기존 제시어에 주제가 채워져 있음(크리스마스·음식·영화·동물 등)', ['크리스마스', '음식', '영화', '동물'].every((t) => rows.some((r) => r.topic === t)) && (await edStatus()).includes(`제시어 ${nDefault}개 · 주제 ${nTopics}가지 · 초성 힌트 끔 0개`), await edStatus());
    await shot(host, '00-tv-editor-words');
    await host.click('#edRows .ed-row:nth-child(1) .ed-hint');
    await host.fill('#edRows .ed-row:nth-child(2) .ed-t', '산타 마을');
    rows = await edRows();
    check('목록에서 문제별로 초성 힌트 끄기 · 주제 고치기', !rows[0].hint && rows[1].topic === '산타 마을' && (await edStatus()).includes(`주제 ${nTopics + 1}가지 · 초성 힌트 끔 1개`) && (await host.locator('#edRows .ed-row:nth-child(1) .ed-hint .off').isVisible()) && !(await host.locator('#edRows .ed-row:nth-child(1) .ed-hint .on').isVisible()), await edStatus());
    await host.fill('#edNewWord', '눈 사람');
    await host.fill('#edNewTopic', '겨울');
    await host.click('#edAddForm button');
    check('이미 있는 제시어는 다시 넣지 않고 알려 줌(띄어쓰기만 달라도)', (await edRows()).length === nDefault && (await edStatus()).includes('이미 목록에 있는 제시어예요: 눈 사람'), await edStatus());
    await host.fill('#edNewWord', '붕어빵 트럭');
    await host.fill('#edNewTopic', '겨울 간식');
    await host.click('#edAddForm button');
    rows = await edRows();
    check('새 제시어 추가: 주제와 함께 맨 위에(초성 힌트 켬)', rows.length === nDefault + 1 && rows[0].w === '붕어빵 트럭' && rows[0].topic === '겨울 간식' && rows[0].hint && (await edStatus()).includes(`제시어 ${nDefault + 1}개`), await edStatus());
    await host.fill('#edRows .ed-row:nth-child(1) .ed-w', '루돌프');
    check('목록에서 고치다 같은 제시어가 두 번 되면 빨간 칸으로 알려 줌', (await edRows()).filter((r) => r.bad).length === 1 && (await edStatus()).includes('같은 제시어는 한 번만'), await edStatus());
    await host.fill('#edRows .ed-row:nth-child(1) .ed-w', '!!!');
    check('글자가 없는 제시어는 빨간 칸으로 알려 줌', (await edRows())[0].bad && (await host.evaluate(() => document.querySelector('#edStatus').classList.contains('bad'))));
    await host.click('#edRows .ed-row:nth-child(1) [data-act="ed-del"]');
    rows = await edRows();
    check('제시어 지우기', rows.length === nDefault && rows[0].w === '루돌프' && !rows[0].hint && !(await host.evaluate(() => document.querySelector('#edStatus').classList.contains('bad'))));
    await shot(host, '00-tv-editor-words-edit');
    // 글자로 한꺼번에 고치기: [주제] 줄과 "/ 초성 끔"
    await host.click('[data-act="ed-view"]');
    {
      const text = await host.inputValue('#edText');
      check('"글자로 한꺼번에 고치기": [주제] 줄 아래 제시어, 끈 문제는 "/ 초성 끔"', (await host.locator('#edText').isVisible()) && !(await host.locator('#edWords').isVisible()) && text.startsWith('[크리스마스]\n루돌프 / 초성 끔\n') && text.includes('\n\n[산타 마을]\n') && (await host.locator('#edViewBtn').textContent()).includes('목록으로 고치기'), text.slice(0, 30).replace(/\n/g, '⏎'));
    }
    await shot(host, '00-tv-editor-words-text');
    await host.fill('#edText', '눈사람\n이것은열두글자가넘는아주긴제시어\n트리\n산타');
    check('너무 긴 제시어는 저장 전에 알려 줌(줄 번호 포함)', await host.evaluate(() => { const t = document.querySelector('#edStatus'); return t.classList.contains('bad') && t.textContent.includes('2번째 줄'); }));
    await host.click('[data-act="ed-view"]');
    check('틀린 줄이 있으면 목록 화면으로 넘어가지 않음', (await host.locator('#edText').isVisible()) && !(await host.locator('#edWords').isVisible()));
    await host.click('[data-act="ed-save"]');
    await sleep(300);
    check('틀린 줄이 있으면 제시어도 저장되지 않음', (await host.locator('#editor').isVisible()) && (await wpool()).length === nDefault);
    await host.fill('#edText', '눈사람\n트리');
    check('제시어가 3개보다 적으면 저장 불가 안내', await host.evaluate(() => { const t = document.querySelector('#edStatus'); return t.classList.contains('bad') && t.textContent.includes('3개 이상'); }));
    await host.fill('#edText', '눈사람\n트리\n# 메모는 무시\n\n산타\n눈 사람\n루돌프');
    check('고치면 "제시어 4개"(같은 말은 한 번만)', (await host.locator('#edStatus').textContent()).includes('제시어 4개'));
    await host.click('[data-act="ed-save"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
    check('저장: 제시어 목록이 고친 내용으로 바뀜', (await wpool()).join(',') === '눈사람,트리,산타,루돌프' && (await host.locator('#editWordsBtn').textContent()).includes('4개 · 직접 고침') && typeof (await host.evaluate(() => JSON.parse(localStorage.getItem('hankyeon-words-custom-v1')).xmas)) === 'string');
    check('주제 줄이 없는 예전 목록: 기본 목록에서 주제를 찾아 채움(없으면 주제 없이, 초성은 켬)', await host.evaluate(() => { const H = window.__hankyeon; return H.wordInfo('눈사람').topic === '겨울' && H.wordInfo('루돌프').topic === '크리스마스' && H.wordInfo('트리').topic === '' && ['눈사람', '트리', '산타', '루돌프'].every((w) => H.wordInfo(w).hint === true); }));
    await host.click('#editBalanceBtn');
    await host.waitForSelector('#editor:not([hidden])');
    await host.click('[data-act="ed-tab"][data-v="words"]');
    check('편집 창 안에서 밸런스 질문 ↔ 제시어 탭 전환', (await host.inputValue('#edText')) === '눈사람\n트리\n# 메모는 무시\n\n산타\n눈 사람\n루돌프' && (await host.locator('#edTitle').textContent()).includes('제시어') && (await edRows()).map((r) => `${r.w}:${r.topic}`).join(',') === '눈사람:겨울,트리:,산타:,루돌프:크리스마스');
    dialogs.length = 0;
    await host.click('[data-act="ed-reset"]');
    await sleep(200);
    check('제시어 기본값으로 되돌리기', dialogs.some((m) => m.includes('캐치마인드 제시어') && m.includes('되돌릴까요')) && (await wpool()).length === nDefault);
    await host.click('[data-act="ed-close"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
    check('밸런스 질문은 제시어 편집의 영향을 받지 않음', (await pool()).length === 17 && (await host.locator('#editWordsBtn').textContent()).includes(`${nDefault}개 · 기본`));
  }

  // ───────── 0. 입장: 이름 → 취향 3개 → 밸런스 질문 전부 고르기 ─────────
  step('0. 입장: 이름 → 내 취향 3개 → 밸런스 질문 전부 고르기');
  const phones = [];
  for (const [i, name] of NAMES.entries()) {
    const ph = await newPhone(name);
    await ph.page.goto(`${BASE}/play.html?room=${code}`);
    await ph.page.fill('#nameInput', name);
    if (i === 0) {
      check('휴대폰 입장 화면도 크리스마스 꾸밈·제목', (await hasClass(ph.page, 'xmas')) && (await ph.page.locator('.logo').textContent()).includes('메리 크리스마스'));
      await shot(ph.page, '00-phone-join');
    }
    await ph.page.click('#nameForm button');
    await ph.page.waitForSelector('#tasteForm', { timeout: 30000 });
    if (i === 0) {
      const p = ph.page;
      check('이름 다음 화면은 "내 취향 3개"(칸 3개), 밸런스 질문은 아직 안 나옴', (await p.locator('#app h1').textContent()).includes('내 취향 3개') && (await p.locator('[data-taste]').count()) === 3 && (await p.locator('.balq').count()) === 0);
      check('입장 순서 표시: 이름 ✓ → 취향 3개 → 밸런스', (await p.locator('.steps li').allTextContents()).join('>') === '✓이름>2취향 3개>3밸런스' && (await p.locator('.steps li.on').textContent()).includes('취향'));
      check('취향이 TV에 보인다고 미리 안내', (await p.locator('.tastes .guide').textContent()).includes('TV'));
      check('빈 칸이면 다음으로 못 감(버튼 꺼짐)', await p.locator('#tasteGo').isDisabled());
      await host.waitForSelector('.slot.writing');
      check('TV 로비에 "취향 쓰는 중"', (await host.locator('.slot.writing span').first().textContent()) === '취향 쓰는 중 ✍️');
      await p.fill('[data-taste="0"]', TASTES[0][0]);
      await p.fill('[data-taste="1"]', TASTES[0][1]);
      check('2개만 쓰면 아직 못 넘어감("3개 중 2개 썼어요")', (await p.locator('#tasteGo').isDisabled()) && (await p.locator('#tasteGo').textContent()) === '3개 중 2개 썼어요');
      await p.fill('[data-taste="2"]', '   ');
      check('띄어쓰기만 넣은 칸은 빈 칸으로 봄', await p.locator('#tasteGo').isDisabled());
      await p.reload();
      await p.waitForSelector('#tasteForm', { timeout: 30000 });
      check('쓰는 도중 새로고침 → 이름 다시 묻지 않고 쓰던 취향 그대로', (await p.inputValue('[data-taste="0"]')) === TASTES[0][0] && (await p.inputValue('[data-taste="1"]')) === TASTES[0][1]);
      await p.fill('[data-taste="2"]', TASTES[0][2]);
      check('3개를 다 쓰면 "다음" 버튼 켜짐', !(await p.locator('#tasteGo').isDisabled()) && (await p.locator('#tasteGo').textContent()).includes('다음'));
      await shot(p, '00-phone-tastes');
      check('3개 다 쓰기 전에는 방장에게 취향이 없음', (await G()).players[0].tastes === null);
      await p.click('#tasteGo');
    } else {
      await fillTastes(ph.page, TASTES[i]);
    }
    await ph.page.waitForSelector('.balq', { timeout: 30000 });
    phones.push({ name, ...ph });
  }
  check('참가자 4명 입장, 취향 3개씩 방장에게 전달', (await G()).players.length === 4 && (await G()).players.every((p, i) => p.tastes.join('|') === TASTES[i].join('|')));
  {
    const p = phones[0].page;
    check('취향 다음 화면은 밸런스 질문(TMI·진실거짓 작성 화면 없음)', (await p.locator('.profile').count()) === 0 && (await p.locator('.bal-prog span').textContent()) === '1 / 17' && (await p.locator('.steps li.on').textContent()).includes('밸런스'));
    check('건너뛰기 버튼 없음(이전 질문만)', !(await p.locator('#app').textContent()).includes('건너뛰기') && (await p.locator('[data-act="bal-go"]').count()) === 0);
    check('고른 답이 TV에 공개된다고 미리 안내', (await p.locator('.balq .guide').textContent()).includes('TV에 공개'));
    await shot(p, '00-phone-balance-pick');
    check('TV 로비에 "고르는 중 0/17"', (await host.locator('.slot.writing').count()) === 4 && (await host.locator('.slot.writing span').first().textContent()) === '고르는 중 0/17');
    check('시작 전 안내: 아직 입장하는 중', (await host.locator('#startNote').textContent()).includes('4명이 입장하는 중'));

    await answerBalance(p, PICK(0), 5);
    await waitHost(() => Object.keys(window.__hankyeon.G.players[0].bal).length === 5);
    await host.waitForFunction(() => document.querySelector('.slot span').textContent === '고르는 중 5/17');
    check('고를 때마다 TV에 진행 표시(5/17)', true);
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
    check('고르는 도중 새로고침 → 이름 다시 묻지 않고 6번째 질문부터', (await p.locator('.bal-prog span').textContent()) === '6 / 17');
    await shot(host, '00-tv-lobby-joining');
  }
  for (const [i, ph] of phones.entries()) {
    await answerBalance(ph.page, PICK(i));
    await ph.page.waitForSelector('[data-act="bal-edit"]', { timeout: 30000 });
    if (i === 1) { await sleep(300); await sledAt(host, 0.2); await shot(host, '00-tv-lobby'); await sledGo(host); } // 2명 입장 완료 + 2명 고르는 중(썰매가 지나가는 순간)
  }
  await waitHost(() => document.querySelectorAll('.slot.ready').length === 4);
  check('취향 3개 + 밸런스 17개를 다 해야 "입장 완료"(TV 표시)', (await host.locator('.slot.ready span').first().textContent()) === '입장 완료 ✅' && (await G()).players.every((p) => Object.keys(p.bal).length === 17));
  check('휴대폰 "입장 완료!" 화면', (await phones[0].page.locator('#app h1').textContent()) === '입장 완료!');
  check('시작 안내: 모두 준비 완료', (await host.locator('#startNote').textContent()).includes('4명 모두 준비 완료'));
  await shot(phones[0].page, '00-phone-ready');

  // 대기 화면에서 내 취향 고치기
  {
    const p = phones[0].page;
    await p.click('[data-act="taste-edit"]');
    await p.waitForSelector('#tasteForm');
    check('대기 화면에서 내 취향 고치기(적었던 내용이 채워져 있음)', (await p.inputValue('[data-taste="0"]')) === TASTES[0][0] && (await p.inputValue('[data-taste="2"]')) === TASTES[0][2]);
    await p.fill('[data-taste="0"]', '겨울 바다');
    await p.click('#tasteGo');
    await waitHost(() => window.__hankyeon.G.players[0].tastes[0] === '겨울 바다');
    await p.waitForSelector('[data-act="taste-edit"]');
    check('고친 취향이 방장에게 반영되고 대기 화면으로 돌아옴', (await G()).players[0].tastes.join('|') === ['겨울 바다', TASTES[0][1], TASTES[0][2]].join('|'));
    TASTES[0][0] = '겨울 바다';
  }

  // 로비에서 내 답 고치기
  {
    const p = phones[0].page;
    await p.click('[data-act="bal-edit"]');
    await p.waitForSelector('.bal-row');
    check('로비에서 내 밸런스 답 목록 보기', (await p.locator('.bal-row').count()) === 17 && (await p.locator('.bal-row button.on').count()) === 17);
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
      if (i <= 8) await ph.page.waitForSelector('#tasteForm', { timeout: 30000 });
    }
    await extra[4].page.waitForSelector('.err', { timeout: 30000 });
    check('9번째 참가자는 "꽉 찼어요"로 거절', (await extra[4].page.locator('.err').textContent()).includes('꽉 찼'));
    check('TV 참가자 8/8', (await host.locator('#playerCount').textContent()) === '8/8');
    for (const ph of extra) await ph.ctx.close();
    await waitHost(() => window.__hankyeon.G.players.length === 4, null, 40000);
    check('아무것도 안 적고 나간 손님은 로비에서 자동 정리', (await G()).players.length === 4);
  }

  // 이미 답한 뒤에 방장이 질문을 바꾸면: 경고 → 바뀐 질문만 다시 고름
  step('0. 참가자가 답한 뒤 질문 편집(안전 처리)');
  {
    await host.click('#editBalanceBtn');
    await host.waitForSelector('#editor:not([hidden])');
    check('편집 창에 "이미 4명이 답을 골랐어요" 경고', (await host.locator('#edWarn').isVisible()) && (await host.locator('#edWarn').textContent()).includes('이미 4명'));
    const text = await host.inputValue('#edText');
    dialogs.length = 0;
    await host.fill('#edText', text.replace('붕어빵: 팥붕 vs 슈붕', '산타 vs 루돌프'));
    await host.click('[data-act="ed-save"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
    check('저장 전에 한 번 더 확인(다시 골라야 하는 질문 수)', dialogs.some((m) => m.includes('이미 4명') && m.includes('질문 1개')), dialogs.join(' / ').slice(0, 80));
    await waitHost(() => document.querySelectorAll('.slot.writing').length === 4);
    check('TV: 모두 "고르는 중 16/17"로 바뀜', (await host.locator('.slot.writing span').first().textContent()) === '고르는 중 16/17');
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
    check('그대로 둔 질문의 답은 유지, 새 질문 답 추가', g.players.every((x) => x.bal['갖고 싶던 걸 정확히 받기|생각도 못 한 깜짝 선물'] && x.bal['산타|루돌프']) && g.players[0].bal['산타|루돌프'] === 'a' && g.players[3].bal['산타|루돌프'] === 'b');
  }
  const questions = await pool(); // 지금부터 쓰이는 질문(3번째가 "산타 vs 루돌프")
  // 질문 j의 예상 결과: 3번째(바뀐 질문)는 a,a,b,b / 그 밖에는 PICK 규칙
  const votesOf = (j) => NAMES.map((_, i) => (j === 2 ? (i < 2 ? 'a' : 'b') : PICK(i)(j)));

  await host.click(`[data-act="set"][data-k="work"][data-v='true']`);
  check('설정 변경 반영(회사 얘기 카운터)', (await G()).settings.work === true);

  // ───────── 1. 참가자 취향 보기(TV 공유용 화면) ─────────
  step('1. 관리자: 참가자 취향 보기 화면(이름을 가렸다가 공개)');
  {
    check('로비에 "참가자 취향 보기" 버튼(4명 작성)', (await host.locator('#tastesBtn').textContent()).includes('참가자 취향 보기') && (await host.locator('#tastesBtn').textContent()).includes('4명 작성'));
    // 카드 순서: 비우고 다시 만들 때마다 섞인다(입장 순서 그대로가 아니다)
    const mix = await host.evaluate(() => {
      const H = window.__hankyeon;
      const keep = [...H.G.tasteOrder];
      const seen = new Set();
      for (let i = 0; i < 40; i++) { H.G.tasteOrder = []; seen.add(H.tasteOrder().map((p) => p.id).join(',')); }
      H.G.tasteOrder = keep;
      H.sync();
      return { kinds: seen.size, keep };
    });
    check('카드 순서는 섞어서 정함(40번 다시 섞으면 여러 가지 순서)', mix.kinds >= 5 && mix.keep.length === 4, `${mix.kinds}가지`);
    const players = (await G()).players;
    const idx = Object.fromEntries(players.map((p, i) => [p.id, i])); // 참가자 id → 입장 순서
    const order = (await G()).tasteOrder;
    const LABELS = 'ABCD';
    const tvCards = () => host.evaluate(() => [...document.querySelectorAll('.tt-card')].map((c) => ({ id: Number(c.dataset.id), label: c.querySelector('.tt-label').textContent, name: c.querySelector('.tt-name span').textContent, open: c.classList.contains('open'), list: [...c.querySelectorAll('li')].map((li) => li.textContent) })));
    const phoneCards = (page) => page.evaluate(() => [...document.querySelectorAll('.tcard')].map((c) => ({ label: c.querySelector('.tcard-head i').textContent, who: c.querySelector('.tcard-head b').textContent.trim(), me: c.classList.contains('me'), open: c.classList.contains('open'), badge: !!c.querySelector('.tcard-head em'), list: [...c.querySelectorAll('li')].map((li) => li.textContent) })));
    const noNames = async (page, sel, except = []) => { const html = await page.locator(sel).innerHTML(); return NAMES.filter((n) => !except.includes(n)).every((n) => !html.includes(n)); };
    const me = phones[1].page; // 철수의 휴대폰
    const mine = order.indexOf(players[1].id); // 철수 카드가 놓인 자리
    const other = mine === 0 ? 1 : 0; // 철수가 아닌 카드 하나
    const other2 = [0, 1, 2, 3].find((i) => i !== mine && i !== other);
    const nameAt = (i) => NAMES[idx[order[i]]];

    await host.click('#tastesBtn');
    await waitPhase('tastes');
    await host.waitForSelector('.tt-card');
    let cards = await tvCards();
    check('처음에는 이름 대신 "누구일까?" + 카드 글자 A·B·C·D', cards.length === 4 && cards.every((c, i) => !c.open && c.label === LABELS[i] && c.name === '누구일까?') && (await host.locator('.tt-head h1').textContent()).includes('누구일까'), cards.map((c) => `${c.label} ${c.name}`).join(' / '));
    check('가린 동안에는 TV 화면 어디에도 이름이 없음', await noNames(host, '#dynView'));
    check('카드는 섞어 둔 순서대로, 카드마다 그 사람의 취향 3개', cards.map((c) => c.id).join(',') === order.join(',') && cards.every((c) => c.list.join('|') === TASTES[idx[c.id]].join('|')), cards.map((c) => `${c.label}: ${c.list.join(', ')}`).join(' / '));
    check('위쪽에 "전체 공개"·"다시 가리기" 버튼(이름 공개 0/4)', (await host.locator('.tt-count').textContent()) === '이름 공개 0/4' && (await host.locator('[data-act="tt-all"]').isEnabled()) && (await host.locator('[data-act="tt-hide"]').isDisabled()));
    await me.waitForFunction(() => document.querySelectorAll('.tcard').length === 4);
    let pc = await phoneCards(me);
    check('휴대폰: TV와 같은 순서·글자로 취향만 보임(남의 이름 없음)', pc.every((c, i) => c.label === LABELS[i] && c.list.join('|') === cards[i].list.join('|') && !c.open) && (await noNames(me, '#app')), pc.map((c) => `${c.label} ${c.who}`).join(' / '));
    check('휴대폰: 내 카드만 "나"로 표시', pc.filter((c) => c.me).length === 1 && pc[mine].me && pc[mine].who.startsWith('나') && pc[mine].list.join('|') === TASTES[1].join('|') && pc.filter((c, i) => i !== mine).every((c) => c.who === '누구일까?'));
    check('휴대폰으로 가는 데이터에도 가린 이름은 들어 있지 않음', await me.evaluate(() => window.__play.S.q.cards.every((c) => c.name === null)));
    await shot(host, '01-tv-tastes-hidden');
    await surveyBtnOk('취향 보기');
    await shot(me, '01-phone-tastes-hidden');
    await host.keyboard.press('Space');
    await sleep(400);
    check('취향 보기 화면에서는 스페이스바로 넘어가지 않음', (await G()).phase === 'tastes');

    // 카드 하나 공개 → 다시 누르면 가림
    const flips = await host.evaluate((i) => { document.querySelectorAll('.tt-card')[i].click(); return [...document.querySelectorAll('.tt-card')].map((c) => c.classList.contains('flip')); }, other);
    cards = await tvCards();
    check('카드를 누르면 그 카드만 이름 공개(뒤집히는 연출)', cards.filter((c) => c.open).length === 1 && cards[other].open && cards[other].name === nameAt(other) && flips.filter(Boolean).length === 1 && flips[other] && (await noNames(host, '#dynView', [nameAt(other)])) && (await host.locator('.tt-count').textContent()) === '이름 공개 1/4', `${cards[other].label} = ${cards[other].name}`);
    await me.waitForFunction(() => document.querySelectorAll('.tcard.open').length === 1);
    pc = await phoneCards(me);
    check('휴대폰도 TV에서 공개된 카드만 이름이 보임', pc[other].open && pc[other].who === nameAt(other) && pc.filter((c) => c.open).length === 1 && (await noNames(me, '#app', [nameAt(other)])));
    await host.click(`.tt-card >> nth=${other}`);
    await waitHost(() => window.__hankyeon.G.tasteShown.length === 0);
    await me.waitForFunction(() => document.querySelectorAll('.tcard.open').length === 0);
    check('공개한 카드를 다시 누르면 그 카드만 다시 가림(휴대폰도)', (await tvCards()).every((c) => !c.open && c.name === '누구일까?') && (await noNames(host, '#dynView')) && (await noNames(me, '#app')));

    // 일부 공개: 남의 카드 하나 + 내 카드
    await host.click(`.tt-card >> nth=${other}`);
    await host.click(`.tt-card >> nth=${mine}`);
    await waitHost(() => window.__hankyeon.G.tasteShown.length === 2);
    await me.waitForFunction(() => document.querySelectorAll('.tcard.open').length === 2);
    cards = await tvCards();
    pc = await phoneCards(me);
    check('일부 공개: 누른 두 장만 이름, 나머지는 그대로 "누구일까?"', cards.filter((c) => c.open).length === 2 && cards[other].name === nameAt(other) && cards[mine].name === NAMES[1] && cards[other2].name === '누구일까?' && (await noNames(host, '#dynView', [nameAt(other), NAMES[1]])) && (await host.locator('.tt-count').textContent()) === '이름 공개 2/4');
    check('휴대폰: 내 카드가 공개되면 내 이름 + "나" 표시', pc[mine].open && pc[mine].who === NAMES[1] && pc[mine].badge && pc[other].who === nameAt(other) && pc[other2].who === '누구일까?' && (await noNames(me, '#app', [nameAt(other), NAMES[1]])));
    await shot(host, '01-tv-tastes-partial');
    await shot(me, '01-phone-tastes-partial');

    // 전체 공개
    await host.click('[data-act="tt-all"]');
    await waitHost(() => window.__hankyeon.G.tasteShown.length === 4);
    cards = await tvCards();
    check('"전체 공개" → 모든 카드에 이름(카드마다 그 사람의 취향)', cards.every((c) => c.open && c.name === NAMES[idx[c.id]] && c.list.join('|') === TASTES[idx[c.id]].join('|')) && (await host.locator('.tt-count').textContent()) === '이름 공개 4/4' && (await host.locator('[data-act="tt-all"]').isDisabled()) && (await host.locator('[data-act="tt-hide"]').isEnabled()), cards.map((c) => `${c.label} ${c.name}`).join(' / '));
    await sleep(650); // 뒤집히는 연출이 끝난 뒤에 잰다
    const sizes = await host.evaluate(() => {
      const px = (el) => parseFloat(getComputedStyle(el).fontSize);
      const main = document.querySelector('#main').getBoundingClientRect();
      const inside = [...document.querySelectorAll('.tt-card')].every((c) => { const r = c.getBoundingClientRect(); return r.top >= main.top && r.bottom <= main.bottom + 1 && r.left >= main.left && r.right <= main.right + 1; });
      return { name: Math.min(...[...document.querySelectorAll('.tt-name span')].map(px)), item: Math.min(...[...document.querySelectorAll('.tt-card li span')].map(px)), inside, side: getComputedStyle(document.querySelector('#side')).display };
    });
    check('멀리서도 읽히는 글자 크기(1080p 기준 이름 48px↑, 취향 28px↑), 스크롤 없이 한 화면', sizes.name >= 48 && sizes.item >= 28 && sizes.inside && sizes.side === 'none', JSON.stringify(sizes));
    await me.waitForFunction(() => document.querySelectorAll('.tcard.open').length === 4);
    pc = await phoneCards(me);
    check('휴대폰도 전체 공개(이름 4명)', pc.every((c, i) => c.who === nameAt(i)) && pc.filter((c) => c.badge).length === 1);
    await shot(host, '01-tv-tastes');
    await shot(me, '01-phone-tastes-show');

    // 밸런스 결과 탭: 한 번에 한 문항만, 양쪽이 몇 표인지. 고른 사람 이름은 버튼으로 공개
    await host.click('[data-act="tt-tab"][data-v="bal"]');
    await host.waitForSelector('.br');
    const br = () => host.evaluate(() => {
      const t = (sel) => [...document.querySelectorAll(sel)].map((el) => el.textContent.trim());
      return {
        no: t('.br .q-no').join('|'), cards: t('.br .bal-card p'), votes: t('.br .bal-n'), pcts: t('.br .bal-pct'),
        win: [...document.querySelectorAll('.br .bal-card')].map((c) => c.classList.contains('win')),
        a: t('.br .bal-card.a .chip'), b: t('.br .bal-card.b .chip'), mask: document.querySelectorAll('.br-mask').length,
        vs: t('.br .vs')[0], none: t('.br-none')[0] || '', title: t('.br .q-title')[0],
        prev: document.querySelector('[data-act="br-prev"]').disabled, next: document.querySelector('[data-act="br-next"]').disabled,
        text: document.querySelector('#dynView').textContent,
      };
    });
    const sideNames = (j, k) => NAMES.filter((_, i) => votesOf(j)[i] === k);
    const onlyQ = (r, j) => r.cards.join('|') === `${questions[j].a}|${questions[j].b}` && questions.every((q, i) => i === j || !(r.text.includes(q.a) && r.text.includes(q.b)));
    let r = await br();
    check('밸런스 결과: 처음엔 1번 문항, 한 번에 한 문항만 보임(전체 표 없음)', r.no === 'Q 1/17' && onlyQ(r, 0) && r.cards.length === 2 && r.prev && !r.next && (await host.locator('.tb, .tb-row').count()) === 0, r.cards.join(' vs '));
    check('밸런스 결과 Q1: 3표 / 1표(75% / 25%), 표가 많은 쪽 강조', r.votes.join(',') === '3표,1표' && r.pcts.join(',') === '75%,25%' && r.win.join(',') === 'true,false' && r.vs === 'VS' && r.none === '', `${r.votes.join(' / ')} · ${r.pcts.join(' / ')}`);
    check('고른 사람 이름은 기본으로 가림', r.a.length + r.b.length === 0 && r.mask === 2 && (await noNames(host, '#dynView')) && (await host.locator('[data-act="tt-all"], [data-act="tt-hide"]').count()) === 0);
    await shot(host, '01-tv-tastes-balance');
    await host.click('[data-act="br-who"]');
    r = await br();
    check('"누가 골랐나 보기" → 양쪽에 고른 사람 이름', r.a.join(',') === sideNames(0, 'a').join(',') && r.b.join(',') === sideNames(0, 'b').join(',') && r.mask === 0 && (await host.locator('[data-act="br-who"]').textContent()).includes('이름 가리기'), `A: ${r.a.join(', ')} / B: ${r.b.join(', ')}`);
    await shot(host, '01-tv-tastes-balance-names');
    await host.click('[data-act="br-next"]');
    r = await br();
    check('"다음" → 2번 문항만, 이름은 다시 가림(1표 / 3표)', r.no === 'Q 2/17' && onlyQ(r, 1) && r.votes.join(',') === '1표,3표' && r.pcts.join(',') === '25%,75%' && r.win.join(',') === 'false,true' && r.mask === 2 && r.a.length + r.b.length === 0 && !r.prev);
    {
      const seq = [];
      for (const key of ['ArrowRight', 'Space', 'ArrowLeft']) { await host.keyboard.press(key); seq.push((await br()).no); }
      check('키보드: → · 스페이스바 = 다음, ← = 이전', seq.join(',') === 'Q 3/17,Q 4/17,Q 3/17' && (await G()).phase === 'tastes', seq.join(' → '));
    }
    // 동점·미응답: 답을 잠깐 바꿔서 확인하고 되돌린다(3번을 2:2로, 4번에서 한 명을 미응답으로)
    const qk = (j) => `${questions[j].a}|${questions[j].b}`;
    await host.evaluate(([k3, k4]) => {
      const H = window.__hankyeon;
      const ps = H.G.players;
      H.G._keep = ps.map((p) => [p.bal[k3], p.bal[k4]]);
      ['a', 'a', 'b', 'b'].forEach((v, i) => { ps[i].bal[k3] = v; });
      ['a', 'b', null, 'b'].forEach((v, i) => { if (v) ps[i].bal[k4] = v; else delete ps[i].bal[k4]; });
      H.render();
    }, [qk(2), qk(3)]);
    r = await br();
    check('동점이면 "동점" 표시(2표 / 2표, 50% / 50%)', r.no === 'Q 3/17' && r.votes.join(',') === '2표,2표' && r.pcts.join(',') === '50%,50%' && r.vs === '동점' && r.title.includes('동점') && r.win.join(',') === 'true,true', `${r.votes.join(' / ')} · ${r.vs}`);
    await shot(host, '01-tv-tastes-balance-tie');
    await host.keyboard.press('ArrowRight');
    r = await br();
    check('아직 답 안 한 사람은 "미응답 n명"(1표 / 2표)', r.no === 'Q 4/17' && r.none === '미응답 1명' && r.votes.join(',') === '1표,2표' && r.pcts.join(',') === '33%,67%', `${r.votes.join(' / ')} · ${r.none}`);
    await host.evaluate(([k3, k4]) => { const H = window.__hankyeon; H.G.players.forEach((p, i) => { [p.bal[k3], p.bal[k4]] = H.G._keep[i]; }); delete H.G._keep; H.sync(); }, [qk(2), qk(3)]);
    for (let i = 0; i < 14; i++) await host.keyboard.press('ArrowRight');
    r = await br();
    check('마지막 문항(Q 17/17)에서는 더 넘어가지 않음', r.no === 'Q 17/17' && r.next && onlyQ(r, 16) && r.votes.join(',') === '3표,1표');
    await host.click('[data-act="tt-tab"][data-v="tastes"]');
    await host.waitForSelector('.tt-card');

    // 새로고침·다시 열기: 순서와 공개 상태 유지
    await host.reload();
    await waitHost(() => window.__hankyeon && window.__hankyeon.G.phase === 'tastes');
    await waitHost(() => window.__hankyeon.G.players.filter((p) => p.connected).length === 4, null, 60000);
    cards = await tvCards();
    check('취향 보기 중 TV 새로고침 → 그대로 이어짐(취향·카드 순서·공개 상태 유지)', cards.length === 4 && cards.map((c) => c.id).join(',') === order.join(',') && cards.every((c) => c.open) && (await G()).players.every((p) => p.tastes && p.tastes.length === 3));
    await host.click('[data-act="tt-close"]');
    await waitPhase('lobby');
    check('"로비로" 누르면 로비로 돌아감(참가자·답 그대로)', (await host.locator('.slot.ready').count()) === 4);
    await phones[0].page.waitForSelector('[data-act="taste-edit"]');
    await host.click('#tastesBtn');
    await waitPhase('tastes');
    await host.waitForSelector('.tt-card');
    cards = await tvCards();
    check('화면을 다시 열어도 같은 카드 순서(글자 A~D가 같은 사람)', cards.map((c) => c.id).join(',') === order.join(',') && cards.every((c, i) => c.label === LABELS[i]));
    await host.click('[data-act="tt-tab"][data-v="bal"]');
    await host.waitForSelector('.br');
    check('다시 열면 밸런스 결과는 1번 문항부터', (await br()).no === 'Q 1/17');
    await host.click('[data-act="tt-tab"][data-v="tastes"]');
    await host.waitForSelector('.tt-card');

    // 다시 가리기
    await host.click('[data-act="tt-hide"]');
    await waitHost(() => window.__hankyeon.G.tasteShown.length === 0);
    await me.waitForFunction(() => document.querySelectorAll('.tcard').length === 4 && document.querySelectorAll('.tcard.open').length === 0);
    check('"다시 가리기" → 모든 이름을 다시 가림(TV·휴대폰)', (await tvCards()).every((c) => !c.open && c.name === '누구일까?') && (await noNames(host, '#dynView')) && (await noNames(me, '#app')) && (await host.locator('.tt-count').textContent()) === '이름 공개 0/4');
    await host.click('[data-act="tt-close"]');
    await waitPhase('lobby');
    await phones[0].page.waitForSelector('[data-act="taste-edit"]');
  }

  // ───────── 1. 게임 고르기 ─────────
  step('1. 게임 고르기 화면');
  check('4명이 준비되면 "밸런스 게임 시작" · "캐치마인드 시작" · "올해 있었던 일 시작" 버튼이 켜짐', !(await host.locator('#startBalBtn').isDisabled()) && !(await host.locator('#startDrawBtn').isDisabled()) && !(await host.locator('#startYearBtn').isDisabled()) && !(await host.locator('#startBtn').isDisabled()));
  await host.click('#startBtn');
  await waitPhase('menu');
  {
    const titles = await host.locator('.game-card b').allTextContents();
    check('로비 다음은 "게임 고르기"(순서 고정 없음): 밸런스 · 캐치마인드 · 올해 있었던 일', titles.join(',') === '밸런스 게임,크리스마스 캐치마인드,올해 있었던 일', titles.join(','));
    check('게임 카드에 질문 수·인원 표시', (await host.locator('.game-card .gc-note').allTextContents()).join('|') === '질문 17개|4명 · 한 사람당 1번 그려요|4명 · 한 사람당 3개까지 적어요');
    check('"끝내기" 버튼 있음', (await host.locator('[data-act="end"]').count()) === 1);
    await phones[0].page.waitForSelector('.big-emoji');
    check('휴대폰: "다음 게임을 고르는 중"', (await phones[0].page.locator('#app h1').textContent()).includes('고르는 중'));
    await host.keyboard.press('Space');
    await sleep(500);
    check('게임 고르기에서는 스페이스바로 넘어가지 않음', (await G()).phase === 'menu');
    check('게임 고르기 화면에서는 썰매가 지나감(TV), 휴대폰은 첫 화면에서만', (await sledShown(host)) && !(await sledShown(phones[0].page)));
    await shot(host, '01-tv-menu');
    await surveyBtnOk('게임 고르기');
    await shot(phones[0].page, '01-phone-menu');
    await host.click('.menu [data-act="tastes"]');
    await waitPhase('tastes');
    check('게임 고르기에서도 "참가자 취향 보기"를 열 수 있음', (await host.locator('.tt-card').count()) === 4 && (await host.locator('[data-act="tt-close"]').textContent()).includes('게임 고르기로'));
    await host.click('[data-act="tt-close"]');
    await waitPhase('menu');
    check('닫으면 게임 고르기로 돌아옴', (await host.locator('.game-card').count()) === 3);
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
      check('질문은 목록 순서대로, 전부(1/17)', (await host.locator('#dynView .q-no').textContent()) === 'Q 1/17' && (await host.locator('.bal-card.a p').textContent()) === it.a);
      check('공개 전에는 비율·이름을 숨김', (await host.locator('.bal-pct').count()) === 0 && (await host.locator('.bal-card .chip').count()) === 0);
      const p = phones[3].page;
      await p.waitForSelector('.choice.bal.static');
      check('그 자리에서 다시 투표하지 않음(휴대폰에 고르기 버튼 없음)', (await p.locator('[data-act="vote"], [data-act="bal"]').count()) === 0 && (await G()).deadline === null);
      check('휴대폰에는 내가 골랐던 답만 표시', (await p.locator('.choice.bal.static.picked').textContent()).includes(it.b) && (await p.locator('.choice.bal.static.picked').textContent()).includes('내가 고른 답'));
      check('문제 화면에서는 썰매를 끔(TV·휴대폰)', !(await sledShown(host)) && !(await sledShown(p)));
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
    const nvotes = await host.locator('.bal .bal-n').allTextContents();
    check(`밸런스 Q${q + 1}: 몇 표인지도 표시(${na}표 / ${4 - na}표)`, nvotes.join(',') === `${na}표,${4 - na}표`, nvotes.join(','));
    const aNames = await host.locator('.bal-card.a .chip').allTextContents();
    check(`밸런스 Q${q + 1}: 누가 어느 쪽인지 이름 공개`, aNames.join(',') === NAMES.filter((_, i) => want[i] === 'a').join(','), aNames.join(','));
    if (q === 0) {
      await phones[3].page.waitForSelector('.bar.mine');
      check('휴대폰 결과에도 몇 표인지 표시', (await phones[3].page.locator('.bar b').allTextContents()).join(',') === `${na}표${na * 25}%,${4 - na}표${100 - na * 25}%`);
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
  check('게임 고르기: 밸런스 "1번 했어요 · 남은 질문 14개"', (await host.locator('.game-card.played .gc-done').textContent()).includes('1번') && (await host.locator('.game-card .gc-note').first().textContent()) === '남은 질문 14개 · 이어서 하기');

  // ───────── 3. 캐치마인드(크리스마스 제시어만) ─────────
  step('3. 크리스마스 캐치마인드');
  const ids = {};
  for (const p of (await G()).players) ids[p.name] = p.id;
  const phoneById = (id) => phones.find((ph) => ids[ph.name] === id);
  const words = await host.evaluate(() => {
    const lines = (t) => t.split('\n').map((s) => s.split('/')[0].trim()).filter((s) => s && !s.startsWith('#') && !s.startsWith('[')); // [주제] 줄과 "/ 초성 끔"은 뺀다
    return { xmas: lines(window.HANKYEON_WORDS_XMAS), general: lines(window.HANKYEON_WORDS), pool: window.__hankyeon.wordPool() };
  });
  check('크리스마스 제시어 40개 이상', words.xmas.length >= 40, `${words.xmas.length}개`);
  check('크리스마스 모드 제시어 목록 = 크리스마스 묶음만', words.pool.length === words.xmas.length && words.pool.every((w) => words.xmas.includes(w)) && !words.pool.some((w) => words.general.includes(w)));
  await host.click('[data-act="game"][data-v="draw"]');
  await waitPhase('intro', 'draw');
  check('안내 화면 "GAME 2 · 크리스마스 캐치마인드"', (await host.locator('.intro-no').textContent()) === 'GAME 2' && (await host.locator('.intro h1').textContent()) === '크리스마스 캐치마인드');
  check('안내 화면에 그리는 순서: 기본은 입장 순서대로 한 번씩 + "순서 정하기" 버튼', (await host.locator('.intro-order .io-list').textContent()).replace(/\s/g, '') === NAMES.join('→') && (await host.locator('.intro-order .io-label').textContent()).includes('4번') && (await host.locator('.intro-order [data-act="ord-open"]').isVisible()) && (await G()).drawPlan === null);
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
  // TV 캐치마인드 화면에 지금 보이는 것
  const tvDraw = () => host.evaluate(() => {
    const t = (sel) => { const el = document.querySelector(sel); return el ? el.textContent.trim() : ''; };
    const banner = document.querySelector('#dvBanner');
    return {
      text: document.querySelector('#drawView').innerText + '\n' + document.querySelector('#side').innerText,
      count: t('.dv-count'),
      rows: [...document.querySelectorAll('#dvFeed .fi')].map((el) => ({ cls: el.className.replace(/^fi\s*/, '').trim(), name: el.querySelector('b').textContent, text: el.querySelector('span').textContent, em: el.querySelector('em') ? el.querySelector('em').textContent : '' })),
      banner: banner.hidden ? '' : banner.innerText,
      btns: banner.hidden ? [] : [...banner.querySelectorAll('.btn')].map((b) => ({ text: b.textContent.trim(), off: b.disabled })),
      answer: t('#dvHint .answer') || null,
      hint: t('#dvHint').replace(/\s/g, ''),
      label: t('#dvHintLabel'),
      next: t('#nextLabel'),
    };
  });
  // 휴대폰에 지금 보이는 것
  const phoneSees = (page) => page.evaluate(() => ({
    text: document.querySelector('#app').innerText,
    h1: document.querySelector('#app h1') ? document.querySelector('#app h1').textContent.trim() : '',
    gain: document.querySelectorAll('.gain').length,
    mine: document.querySelector('.sent-card b') ? document.querySelector('.sent-card b').textContent : null,
    send: document.querySelector('#guessForm button') ? document.querySelector('#guessForm button').textContent : '',
    rows: [...document.querySelectorAll('.ans-row')].map((el) => ({ name: el.querySelector('.ans-name').firstChild.textContent.trim(), text: el.querySelector('.ans-text').textContent, ok: el.classList.contains('ok'), me: el.classList.contains('me'), mark: el.querySelector('.ans-mark') ? el.querySelector('.ans-mark').textContent : '' })),
  }));
  const scores = async () => (await G()).players.map((p) => p.score).join(',');
  // 주제: 제시어 목록에 적어 둔 주제 / TV에 보이는 주제 / 답 적는 휴대폰에 보이는 주제
  const topicOf = (w) => host.evaluate((x) => window.__hankyeon.wordInfo(x).topic, w);
  const tvTopic = () => host.evaluate(() => {
    const el = document.querySelector('#dvTopic');
    const b = el.querySelector('b');
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const box = el.getBoundingClientRect();
    const row = el.parentElement.getBoundingClientRect();
    return { shown: !el.hidden && box.width > 0, text: b ? b.textContent : '', font: b && !el.hidden ? parseFloat(getComputedStyle(b).fontSize) / rem : 0, inside: box.right <= row.right + 1 };
  });
  const phoneTopic = (page) => page.evaluate(() => { const b = document.querySelector('.topic b'); return b ? { text: b.textContent, px: parseFloat(getComputedStyle(b).fontSize) } : null; });
  const chosungOf = (w) => host.evaluate(async (x) => (await import('./js/common.js')).chosung(x).replace(/\s/g, ''), w);
  for (let turn = 0; turn < 4; turn++) {
    await waitHost((n) => { const g = window.__hankyeon.G; return g.phase === 'pick' && g.stage === 'draw' && g.draw.pos === n; }, turn);
    let g = await G();
    const drawer = phoneById(g.draw.turn.drawer);
    const guessers = phones.filter((ph) => ph !== drawer);
    if (turn === 0) check('순서를 안 건드리면 입장 순서대로 한 번씩(그림 1/4, 첫 차례는 먼저 입장한 사람)', JSON.stringify(g.draw.order) === JSON.stringify(NAMES.map((n) => ids[n])) && drawer.name === NAMES[0] && (await host.locator('#dvTurn').textContent()) === '그림 1/4');
    else check(`그림 ${turn + 1}: ${turn + 1}번째로 입장한 사람 차례`, drawer.name === NAMES[turn] && (await host.locator('#dvTurn').textContent()) === `그림 ${turn + 1}/4`);
    await drawer.page.waitForSelector('[data-act="pick"]');
    const choices = await drawer.page.locator('[data-act="pick"] b').allTextContents();
    seenChoices.push(...choices);
    {
      const shown = await drawer.page.locator('[data-act="pick"] small').allTextContents();
      const want = await Promise.all(choices.map(topicOf));
      check(`그림 ${turn + 1}: 고르는 화면에 제시어마다 주제, TV에는 아직 주제 없음`, shown.length === 3 && want.every((t, i) => t && shown[i] === `주제 · ${t}`) && !(await tvTopic()).shown, shown.join(', '));
    }
    check(`그림 ${turn + 1}: 제시어 3개 모두 크리스마스·겨울·연말 목록`, choices.length === 3 && choices.every((w) => words.xmas.includes(w)) && !choices.some((w) => usedWords.includes(w)), choices.join(', '));
    if (turn === 0) { await shot(host, '03-tv-draw-pick'); await shot(drawer.page, '03-phone-draw-pick'); }
    await drawer.page.locator('[data-act="pick"]').nth(1).click();
    await waitPhase('drawing', 'draw');
    g = await G();
    const word = g.draw.turn.word;
    usedWords.push(word);
    await drawer.page.waitForSelector('#pad');
    {
      const left = await host.evaluate(() => { const x = window.__hankyeon.G; return { total: x.totalMs, rem: x.deadline - Date.now(), clock: document.querySelector('#clock') ? document.querySelector('#clock').textContent.trim() : '' }; });
      check(`그림 ${turn + 1}: 그리는 시간 60초(기본값)`, left.total === 60000 && left.rem <= 60000 && left.rem > 50000 && g.settings.drawSec === 60, `남은 시간 ${(left.rem / 1000).toFixed(1)}초`);
    }
    check(`그림 ${turn + 1}: TV에는 제시어 대신 글자 수만`, word === choices[1] && !(await host.locator('#drawView').textContent()).includes(word));
    if (turn === 0) {
      // 설문 QR 창: 타이머가 도는 중에 열어도 게임은 그대로 간다
      const sb = await surveyBtnOk('캐치마인드 그리는 중(타이머 켜짐)');
      const snap = () => host.evaluate(() => { const x = window.__hankyeon.G; return { phase: x.phase, deadline: x.deadline, total: x.totalMs, word: x.draw.turn.word, on: x.players.filter((p) => p.connected).length, sec: Number(document.querySelector('#timerNum').textContent), open: !document.querySelector('#survey').hidden }; });
      const s0 = await snap();
      await host.click('#surveyBtn');
      await sleep(1300);
      const s1 = await snap();
      check('설문 창: 그리는 중에 열어도 타이머·연결·단계 그대로(시간은 계속 흐름)', sb.timer && !s0.open && s1.open && s1.phase === 'drawing' && s1.deadline === s0.deadline && s1.total === s0.total && s1.word === s0.word && s1.on === s0.on && s1.on === 4 && s1.sec < s0.sec, `${s0.sec}초 → ${s1.sec}초, 연결 ${s1.on}명`);
      await host.keyboard.press('ArrowRight');
      await sleep(300);
      const s2 = await snap();
      check('설문 창이 떠 있는 동안 → 키로 게임이 넘어가지 않음', s2.open && s2.phase === 'drawing' && s2.deadline === s0.deadline, s2.phase);
      await host.keyboard.press('Space'); // 초점이 ✕(닫기)에 있어서 창만 닫힌다
      await sleep(300);
      const s3 = await snap();
      check('설문 창: 스페이스바는 창만 닫고 게임은 넘기지 않음', !s3.open && s3.phase === 'drawing' && s3.deadline === s0.deadline, s3.phase);
      await host.click('#surveyBtn');
      await host.keyboard.press('Escape');
      const s4 = await snap();
      check('설문 창: Esc 로 닫고 나서도 그리는 중 그대로', !s4.open && s4.phase === 'drawing' && s4.deadline === s0.deadline && s4.on === 4);
    }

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
    const topic = await topicOf(word);
    {
      const tv = await tvTopic();
      const phs = await Promise.all(guessers.map((ph) => phoneTopic(ph.page)));
      check(`그림 ${turn + 1}: 주제 "${topic}"가 TV에 처음부터 크게(정답은 숨김)`, !!topic && g.draw.turn.topic === topic && tv.shown && tv.text === topic && tv.font >= 1.5 && tv.inside && !(await host.locator('#drawView').textContent()).includes(word), `${tv.font.toFixed(2)}rem`);
      check(`그림 ${turn + 1}: 답 적는 휴대폰 3대 모두 주제를 처음부터 크게(정답은 숨김)`, phs.every((x) => x && x.text === topic && x.px >= 28) && !(await guessers[0].page.locator('#app').textContent()).includes(word), phs.map((x) => x && `${x.text} ${x.px}px`).join(', '));
      check(`그림 ${turn + 1}: 그리는 사람 휴대폰에도 제시어 옆에 주제`, (await drawer.page.locator('.pad-word small').textContent()) === topic);
    }
    const guess = async (ph, text) => { await ph.page.fill('#guessInput', text); await ph.page.press('#guessInput', 'Enter'); };
    const sentCount = (n) => waitHost((k) => Object.keys(window.__hankyeon.G.draw.turn.answers).length === k, n);
    const answerIs = (ph, text) => waitHost(([id, x]) => { const a = window.__hankyeon.G.draw.turn.answers[id]; return !!a && a.text === x; }, [ids[ph.name], text]);
    const scoreBefore = await scores();
    const plain = word.replace(/ /g, ''); // 띄어쓰기를 빼도 정답

    if (turn === 0) {
      // 초성 힌트는 시간 비율이 아니라 "남은 시간 15초"에 나온다
      await host.evaluate(() => { window.__hankyeon.G.deadline = Date.now() + 25000; }); // 60초 중 25초 남음(절반 아래)
      await sleep(1200);
      let tv = await tvDraw();
      check('초성 힌트: 시간이 절반 아래(25초 남음)여도 아직 안 보임', !(await G()).draw.turn.hintOn && !tv.label.includes('초성') && tv.hint !== (await chosungOf(word)), tv.label);
      await host.evaluate(() => { window.__hankyeon.G.deadline = Date.now() + 16300; });
      await sleep(500);
      const early = (await G()).draw.turn.hintOn; // 15초보다 조금 더 남았을 때
      await waitHost(() => window.__hankyeon.G.draw.turn.hintOn, null, 6000);
      const rem = await host.evaluate(() => window.__hankyeon.G.deadline - Date.now());
      tv = await tvDraw();
      check('초성 힌트: 남은 시간이 15초가 되면 TV에 초성 공개', !early && rem <= 15000 && rem > 13000 && tv.label.includes('초성 힌트') && tv.hint === (await chosungOf(word)), `남은 시간 ${(rem / 1000).toFixed(1)}초 · ${tv.hint}`);
      await guessers[0].page.waitForFunction(() => document.querySelector('.hint small'));
      check('초성 힌트: 휴대폰에도 같이 표시', (await guessers[0].page.locator('.hint').textContent()).replace(/\s/g, '').startsWith(await chosungOf(word)) && !(await guessers[0].page.locator('#app').textContent()).includes(word));
      await host.evaluate(() => { window.__hankyeon.G.deadline = Date.now() + 70000; });
    }
    if (turn === 1) {
      // 초성 힌트 "끄기"
      await host.evaluate(() => { const g = window.__hankyeon.G; g.settings.hint = false; g.deadline = Date.now() + 9000; });
      await sleep(1000);
      check('초성 힌트를 꺼 두면 15초 아래로 내려가도 안 보임', !(await G()).draw.turn.hintOn && !(await tvDraw()).label.includes('초성'));
      await host.evaluate(() => { const g = window.__hankyeon.G; g.deadline = Date.now() + 70000; g.settings.hint = true; });
    }

    // 답 제출: 무엇을 적었는지, 맞았는지는 TV·휴대폰 어디에도 나오지 않는다
    await guess(guessers[0], '전혀다른답');
    await sentCount(1);
    await guessers[0].page.waitForSelector('.sent-card');
    {
      const tv = await tvDraw();
      const ph = await phoneSees(guessers[0].page);
      const sent = tv.rows.filter((r) => r.cls === 'sent');
      check(`그림 ${turn + 1}: 그리는 동안 TV에는 답 글자 대신 제출 여부만("답 제출 1/3명")`, !tv.text.includes('전혀다른답') && tv.count.includes('1/3명') && tv.rows.length === 3 && sent.length === 1 && sent[0].name === guessers[0].name && sent[0].text === '✏️ 제출' && tv.rows.filter((r) => r.cls === 'wait').every((r) => r.text === '생각 중…'), tv.count);
      check(`그림 ${turn + 1}: 휴대폰은 "제출 완료 (바꿀 수 있어요)"만, 맞았는지 알려 주지 않음`, ph.mine === '전혀다른답' && ph.text.includes('제출 완료') && ph.text.includes('바꿀 수 있어요') && ph.send === '바꾸기' && !/정답!|땡|아까워요/.test(ph.text) && ph.gain === 0, ph.mine);
    }
    if (turn === 0) {
      await sleep(300);
      check('그리는 중에는 썰매를 끔(TV·그리는 사람·맞히는 사람 휴대폰)', !(await sledShown(host)) && !(await sledShown(drawer.page)) && !(await sledShown(guessers[0].page)));
      check('그리는 사람 휴대폰에는 제출한 사람 수', (await drawer.page.locator('[data-bind="nsent"]').textContent()).includes('제출 1/3명'));
      await shot(host, '03-tv-draw-drawing');
      await shot(drawer.page, '03-phone-draw-pad');
      await shot(guessers[0].page, '03-phone-draw-guess');
    }
    if (turn === 1) {
      // 맞히는 사람이 새로고침해도 이어서 맞힐 수 있음
      await guessers[2].page.reload();
      await guessers[2].page.waitForSelector('#guessInput', { timeout: 30000 });
      check('참가자 새로고침 → 이름·취향·밸런스 답을 다시 묻지 않고 바로 이어서', (await guessers[2].page.locator('.balq, #tasteForm, #nameForm').count()) === 0);
    }
    // 답 바꾸기: 정답으로 바꿔도 공개 전에는 "정답!"이 뜨지 않는다. 마지막으로 낸 답이 그 사람 답.
    await guess(guessers[0], plain);
    await answerIs(guessers[0], plain);
    await guess(guessers[1], word);
    await sentCount(2);
    const third = turn % 2 === 1 ? word : turn === 2 ? '루돌프의 빨간 코' : null; // 1·3번째: 정답, 3번째 그림: 틀린 답, 1번째 그림: 답을 못 냄
    if (third) { await guess(guessers[2], third); await sentCount(3); }
    await guessers[0].page.waitForFunction((w) => { const b = document.querySelector('.sent-card b'); return !!b && b.textContent === w; }, plain);
    {
      const tv = await tvDraw();
      const ph = await phoneSees(guessers[0].page);
      const g2 = await G();
      check(`그림 ${turn + 1}: 정답을 내도 공개 전에는 "정답!"·점수 없음(휴대폰·TV·점수판)`, ph.gain === 0 && !/정답!/.test(ph.text) && ph.text.includes('제출 완료') && !tv.text.includes(word) && !tv.text.includes(plain) && !tv.text.includes('✅') && (await scores()) === scoreBefore && Object.keys(g2.gains).length === 0 && Object.keys(g2.draw.turn.guessed).length === 0, ph.mine);
      check(`그림 ${turn + 1}: 마지막으로 낸 답이 그 사람 답`, g2.draw.turn.answers[ids[guessers[0].name]].text === plain && ph.mine === plain);
      if (third) {
        await sleep(1600);
        check(`그림 ${turn + 1}: 모두 답을 내도 저절로 끝나지 않음("모두 냈어요", 방장이 마감)`, (await G()).phase === 'drawing' && (await tvDraw()).count.includes('3/3명 · 모두 냈어요'));
      }
    }

    // 그리기 끝(방장 '그만 그리기'): 답은 아직 가려 둔다
    await next();
    await waitPhase('closed', 'draw');
    await guessers[0].page.waitForFunction(() => document.querySelector('#app h1') && document.querySelector('#app h1').textContent.includes('그리기 끝'));
    await drawer.page.waitForFunction(() => document.querySelector('#app h1') && document.querySelector('#app h1').textContent.includes('그리기 끝'));
    const nSent = third ? 3 : 2;
    {
      const tv = await tvDraw();
      const ph = await phoneSees(guessers[0].page);
      check(`그림 ${turn + 1}: 그리기 끝 → 공개 버튼 두 개("① 답 공개"만 켜짐), 답은 아직 가림`, tv.btns.length === 2 && tv.btns[0].text === '① 답 공개' && !tv.btns[0].off && tv.btns[1].text === '② 정답 공개' && tv.btns[1].off && tv.next === '답 공개 ▶' && tv.banner.includes(`답 제출 ${nSent}/3명`) && !tv.text.includes(word) && !tv.text.includes(plain) && tv.answer === null && (await G()).deadline === null, JSON.stringify(tv.btns));
      check(`그림 ${turn + 1}: 휴대폰 "그리기 끝!" + 내가 낸 답만(맞았는지 모름)`, ph.h1.includes('그리기 끝') && ph.text.includes(plain) && !/정답!/.test(ph.text) && ph.gain === 0 && ph.rows.length === 0 && (await drawer.page.locator('#pad').count()) === 0);
      if (turn === 0) {
        check('답을 못 낸 사람 휴대폰: "답을 내지 못했어요"', (await phoneSees(guessers[2].page)).text.includes('답을 내지 못했어요'));
        await shot(host, '03-tv-draw-closed');
        await shot(guessers[0].page, '03-phone-draw-closed');
      }
    }

    // ① 답 공개: 버튼(1·3번째 그림) 또는 스페이스바(2·4번째 그림)
    await sleep(450);
    if (turn % 2 === 0) await host.click('#dvAnsBtn'); else await host.keyboard.press('Space');
    await waitPhase('answers', 'draw');
    await guessers[1].page.waitForSelector('.ans-row');
    {
      const tv = await tvDraw();
      const ph = await phoneSees(guessers[1].page);
      const g2 = await G();
      const want = { [guessers[0].name]: plain, [guessers[1].name]: word, [guessers[2].name]: third || '답 없음' };
      check(`그림 ${turn + 1}: "답 공개" → 모두가 적은 답이 TV에(맞았는지 표시 없음, 정답은 아직)`, tv.rows.length === 3 && tv.rows.every((r) => r.text === want[r.name] && !r.em && !r.cls.includes('ok')) && !tv.text.includes('✅') && tv.answer === null && !tv.banner.includes('맞힌 사람') && tv.banner.includes('정답은 무엇일까요') && tv.label.startsWith('제시어'), JSON.stringify(tv.rows));
      check(`그림 ${turn + 1}: 답 공개 때는 아직 점수 없음, "② 정답 공개" 버튼이 켜짐`, (await scores()) === scoreBefore && Object.keys(g2.gains).length === 0 && Object.keys(g2.draw.turn.guessed).length === 0 && tv.btns[0].off && tv.btns[1].text === '② 정답 공개' && !tv.btns[1].off && tv.next === '정답 공개 ▶' && (await host.locator('#scoreboard .mk.gain').count()) === 0);
      check(`그림 ${turn + 1}: 휴대폰도 모두의 답만(맞았는지·점수 없음)`, ph.h1.includes('모두의 답') && ph.rows.length === 3 && ph.rows.every((r) => r.text === want[r.name] && !r.ok && !r.mark) && ph.rows.filter((r) => r.me).length === 1 && ph.rows.find((r) => r.me).name === guessers[1].name && ph.gain === 0 && !/정답!/.test(ph.text), JSON.stringify(ph.rows));
      {
        const tt = await tvTopic();
        const pt = await phoneTopic(guessers[1].page);
        check(`그림 ${turn + 1}: 그리기가 끝나고 답을 공개할 때도 주제는 계속 표시(TV·휴대폰)`, tt.shown && tt.text === topic && !!pt && pt.text === topic);
      }
      if (turn === 0) {
        await shot(host, '03-tv-draw-answers');
        await shot(guessers[1].page, '03-phone-draw-answers');
      }
    }

    // ② 정답 공개: 이때 맞힌 사람 표시와 점수 반영
    await sleep(450);
    if (turn % 2 === 0) await host.click('#dvWordBtn'); else await host.keyboard.press('Space');
    await waitPhase('reveal', 'draw');
    g = await G();
    const t = g.draw.turn;
    const nCorrect = turn % 2 === 0 ? 2 : 3;
    const pts = Object.values(t.guessed).map((x) => x.pts);
    check(`그림 ${turn + 1}: "정답 공개" 때 점수 반영 — 맞힌 사람 ${nCorrect}/3, 점수 50~150, 그린 사람 ${Math.round((150 * nCorrect) / 3)}점`, t.correct === nCorrect && t.total === 3 && pts.length === nCorrect && pts.every((x) => x >= 50 && x <= 150) && t.drawerPts === Math.round((150 * nCorrect) / 3) && (await scores()) !== scoreBefore, pts.join(','));
    for (const ph of phones) expected[ph.name] += g.gains[ids[ph.name]] || 0;
    await guessers[0].page.waitForSelector('.gain');
    {
      const tv = await tvDraw();
      const ok = tv.rows.filter((r) => r.cls === 'ok');
      check(`그림 ${turn + 1}: TV에 정답 크게 + 맞힌 사람 ✅ +점수, 점수판 갱신`, tv.answer === word && tv.banner.includes(word) && tv.label === '정답' && ok.length === nCorrect && ok.every((r) => r.em === `✅ +${t.guessed[ids[r.name]].pts}`) && (await host.locator('#scoreboard .mk.gain').count()) === nCorrect + 1 && tv.next === (turn < 3 ? '다음 그림 ▶' : '다음 ▶'), JSON.stringify(tv.rows));
      check(`그림 ${turn + 1}: 정답이 나오면 TV는 주제 대신 정답, 휴대폰은 "정답 · 주제 ${topic}"`, !(await tvTopic()).shown && (await guessers[0].page.locator('#app').textContent()).includes(`정답 · 주제 ${topic}`));
      const ph = await phoneSees(guessers[0].page);
      check(`그림 ${turn + 1}: 휴대폰은 이때 처음 "정답!" + 점수`, ph.h1 === '정답!' && ph.gain === 1 && ph.text.includes(`+${t.guessed[ids[guessers[0].name]].pts}점`) && ph.text.includes(word) && ph.rows.filter((r) => r.ok).length === nCorrect);
      if (turn % 2 === 0) {
        const ph2 = await phoneSees(guessers[2].page);
        check(`그림 ${turn + 1}: 못 맞힌 사람 휴대폰은 점수 없이 "${third ? '아쉬워요!' : '답을 내지 못했어요'}"`, ph2.h1 === (third ? '아쉬워요!' : '답을 내지 못했어요') && ph2.gain === 0 && ph2.text.includes(word));
      }
    }
    if (turn === 0) {
      await drawer.page.waitForSelector('.gain');
      await sleep(400);
      await shot(host, '03-tv-draw-reveal');
      await shot(drawer.page, '03-phone-draw-reveal');
      await shot(guessers[0].page, '03-phone-draw-correct');
    }
    await next();
  }
  await waitPhase('menu');
  {
    const g = await G();
    check('캐치마인드가 끝나면 시상 없이 "게임 고르기"로', g.phase === 'menu' && g.awards === undefined && (await host.locator('.rank, .award, .awards').count()) === 0);
    check('옆 점수판 점수 = 맞힌 점수 합', NAMES.every((n) => g.players.find((p) => p.name === n).score === expected[n]), JSON.stringify(expected));
    check('게임 고르기: 두 게임 모두 "1번 했어요"', (await host.locator('.game-card.played').count()) === 2 && !(await host.locator('.game-card[data-v="year"]').evaluate((el) => el.classList.contains('played'))));
    await shot(host, '01-tv-menu-played');
  }

  // TV 새로고침(게임 고르기 화면) → 그대로 이어짐
  await host.reload();
  await waitHost(() => window.__hankyeon && window.__hankyeon.G.phase === 'menu');
  await waitHost(() => window.__hankyeon.G.players.filter((p) => p.connected).length === 4, null, 60000);
  check('TV 새로고침 → 같은 방·게임 고르기 그대로, 참가자 자동 재접속', (await G()).code === code && (await G()).players.every((p) => p.connected && p.tastes.length === 3 && Object.keys(p.bal).length >= 17));

  // 같은 게임 한 판 더
  step('3-2. 캐치마인드 한 판 더: 그리는 순서 정하기');
  await host.click('[data-act="game"][data-v="draw"]');
  await waitPhase('intro', 'draw');
  check('같은 게임을 다시 고를 수 있음(GAME 3)', (await host.locator('.intro-no').textContent()) === 'GAME 3');
  {
    const idsOf = (names) => JSON.stringify(names.map((n) => ids[n]));
    const strip = async () => (await host.locator('.intro-order .io-list').textContent()).replace(/\s/g, '');
    const stripN = () => host.locator('.intro-order .io-label').textContent();
    const orRows = () => host.evaluate(() => [...document.querySelectorAll('#orList .or-row')].map((r) => { const sel = r.querySelector('select'); return { who: sel ? sel.selectedOptions[0].textContent : r.querySelector('.or-name').textContent, locked: !sel, cls: r.className.replace('or-row', '').trim(), note: r.querySelector('em') ? r.querySelector('em').textContent : '' }; }));
    const who = async () => (await orRows()).map((r) => r.who).join(',');
    const plan = async () => JSON.stringify((await G()).drawPlan);
    const orderOpen = () => host.locator('#order').isVisible();
    const tvNext = () => host.evaluate(() => ({ next: document.querySelector('.dv-next').textContent, again: document.querySelector('#dvAgainBtn').textContent.trim(), againOff: document.querySelector('#dvAgainBtn').disabled, turn: document.querySelector('#dvTurn').textContent, label: document.querySelector('#nextLabel').textContent }));

    // 기본 순서
    await host.evaluate(() => { window.__hankyeon.G.settings.laps = 2; window.__hankyeon.sync(); });
    check('기본 순서: "그림 바퀴"가 2바퀴면 입장 순서대로 두 번씩(8번)', (await stripN()).includes('8번') && (await strip()).startsWith('민지→철수→영희→한켠지기→민지'), await strip());
    await host.evaluate(() => { window.__hankyeon.G.settings.laps = 1; window.__hankyeon.sync(); });
    check('1바퀴면 입장 순서대로 한 번씩(4번)', (await strip()) === '민지→철수→영희→한켠지기' && (await stripN()).includes('4번') && (await plan()) === 'null');

    // 시작 전에 순서 정하기
    await host.click('.intro-order [data-act="ord-open"]');
    await host.waitForSelector('#order:not([hidden])');
    check('"그리는 순서" 창: 차례마다 참가자를 고르는 목록', (await who()) === '민지,철수,영희,한켠지기' && (await orRows()).every((r) => !r.locked) && (await host.locator('#orList .or-row:nth-child(1) select option').allTextContents()).join(',') === '민지,철수,영희,한켠지기' && (await host.locator('#orCount').textContent()) === '모두 4번' && !(await host.locator('#orAgain').isVisible()));
    check('맨 위 차례는 ▲, 맨 아래 차례는 ▼를 누를 수 없음', (await host.locator('#orList .or-row:nth-child(1) [data-act="ord-up"]').isDisabled()) && (await host.locator('#orList .or-row:nth-child(4) [data-act="ord-down"]').isDisabled()) && !(await host.locator('#orList .or-row:nth-child(2) [data-act="ord-up"]').isDisabled()));
    await host.evaluate(() => document.activeElement && document.activeElement.blur());
    await sleep(450);
    await host.keyboard.press('Space');
    await sleep(400);
    check('순서 창이 떠 있는 동안 스페이스바로 게임이 시작되지 않음', (await G()).phase === 'intro' && (await orderOpen()));
    await host.click('[data-act="ord-shuffle"]');
    check('🔀 섞기: 사람은 그대로, 순서만 바뀜(직접 정한 순서가 됨)', (await who()).split(',').sort().join(',') === [...NAMES].sort().join(',') && (await plan()) !== 'null');
    await host.click('[data-act="ord-default"]');
    check('↺ 입장 순서대로: 기본 순서로 돌아감', (await who()) === '민지,철수,영희,한켠지기' && (await plan()) === 'null');
    await host.click('[data-act="ord-add"]');
    check('＋ 차례 추가: 5번째 차례가 생김', (await who()) === '민지,철수,영희,한켠지기,민지' && (await plan()) === idsOf(['민지', '철수', '영희', '한켠지기', '민지']) && (await host.locator('#orCount').textContent()) === '모두 5번');
    await host.selectOption('#orList .or-row:nth-child(5) select', { label: '영희' });
    check('차례마다 그릴 사람 고르기: 같은 사람을 두 번 넣을 수 있음', (await who()) === '민지,철수,영희,한켠지기,영희' && (await plan()) === idsOf(['민지', '철수', '영희', '한켠지기', '영희']));
    await shot(host, '03-tv-draw-order');
    await host.click('#orList .or-row:nth-child(5) [data-act="ord-up"]');
    check('▲ 위로 옮기기', (await who()) === '민지,철수,영희,영희,한켠지기');
    await host.click('#orList .or-row:nth-child(1) [data-act="ord-down"]');
    check('▼ 아래로 옮기기', (await who()) === '철수,민지,영희,영희,한켠지기');
    await host.click('#orList .or-row:nth-child(5) [data-act="ord-del"]');
    await host.click('#orList .or-row:nth-child(1) [data-act="ord-del"]');
    check('✕ 차례 빼기', (await who()) === '민지,영희,영희' && (await host.locator('#orCount').textContent()) === '모두 3번');
    await host.click('#orList .or-row:nth-child(2) [data-act="ord-up"]');
    check('정한 순서: 영희 → 민지 → 영희', (await who()) === '영희,민지,영희' && (await plan()) === idsOf(['영희', '민지', '영희']));
    await host.evaluate(() => document.activeElement && document.activeElement.blur());
    await host.keyboard.press('Escape');
    await sleep(200);
    check('Esc로 창 닫기', !(await orderOpen()) && (await G()).phase === 'intro');
    await host.click('.intro-order [data-act="ord-open"]');
    await host.waitForSelector('#order:not([hidden])');
    check('다시 열어도 정한 순서 그대로', (await who()) === '영희,민지,영희');
    await host.click('[data-act="ord-close"]');
    await sleep(200);
    check('"완료" → 안내 화면에 정한 순서(3번)', !(await orderOpen()) && (await strip()) === '영희→민지→영희' && (await stripN()).includes('3번'));
    await shot(host, '03-tv-draw-intro-order');

    // 시작: 정한 순서대로
    await next();
    await waitPhase('pick', 'draw');
    let g = await G();
    check('한 판 더: 점수는 0부터 다시', g.players.every((p) => p.score === 0) && g.counts.draw === 2);
    check('정한 순서대로 시작: 그림 1/3, 첫 차례 영희', JSON.stringify(g.draw.order) === idsOf(['영희', '민지', '영희']) && g.draw.turn.drawer === ids['영희'] && (await host.locator('#dvTurn').textContent()) === '그림 1/3' && g.drawPlan === null);
    const first = phoneById(g.draw.turn.drawer);
    await first.page.waitForSelector('[data-act="pick"]');
    const choices = await first.page.locator('[data-act="pick"] b').allTextContents();
    check('한 판 더: 제시어는 여전히 크리스마스 목록, 이미 나온 정답은 안 나옴', choices.every((w) => words.xmas.includes(w)) && !choices.some((w) => usedWords.includes(w)), choices.join(', '));
    seenChoices.push(...choices);
    check(`지금까지 나온 제시어 ${seenChoices.length}개 모두 크리스마스 묶음`, seenChoices.every((w) => words.xmas.includes(w) && !words.general.includes(w)));

    /** 지금 차례(그릴 사람 name)를 정답 공개까지 빠르게 넘긴다. 휴대폰이 그리기/답 적기 화면으로 나뉘는지도 본다. */
    const quick = async (name) => {
      const ph = phones.find((x) => x.name === name);
      const others = phones.filter((x) => x !== ph);
      await ph.page.waitForSelector('[data-act="pick"]');
      const onlyDrawerPicks = (await Promise.all(others.map((o) => o.page.locator('[data-act="pick"]').count()))).every((n) => n === 0);
      await ph.page.locator('[data-act="pick"]').first().click();
      await waitPhase('drawing', 'draw');
      await ph.page.waitForSelector('#pad');
      for (const o of others) await o.page.waitForSelector('#guessInput');
      const split = onlyDrawerPicks && (await ph.page.locator('#guessInput').count()) === 0 && (await Promise.all(others.map((o) => o.page.locator('#pad').count()))).every((n) => n === 0);
      await next();
      await waitPhase('closed', 'draw');
      await next();
      await waitPhase('answers', 'draw');
      await next();
      await waitPhase('reveal', 'draw');
      await host.waitForSelector('#dvAgainBtn');
      return split;
    };

    // 그림 1(영희) → 정답 공개 화면에서 "한 번 더"와 순서 바꾸기
    check('그림 1: 영희 휴대폰만 그리기 화면, 나머지는 답 적는 화면', await quick('영희'));
    let tv = await tvNext();
    check('그림 사이 화면: "다음 차례 · 민지" + "🔁 영희 한 번 더" · "순서 바꾸기" 버튼', tv.next === '다음 차례 · 민지' && tv.again === '🔁 영희 한 번 더' && !tv.againOff && tv.label === '다음 그림 ▶' && (await host.locator('#dvOrderBtn').isVisible()), JSON.stringify(tv));
    await host.click('#dvAgainBtn');
    await waitHost(() => window.__hankyeon.G.draw.order.length === 4);
    tv = await tvNext();
    g = await G();
    check('"한 번 더": 같은 사람이 바로 다음 차례에 다시(그림 1/4, 다음 차례 · 영희)', JSON.stringify(g.draw.order) === idsOf(['영희', '영희', '민지', '영희']) && tv.next === '다음 차례 · 영희' && tv.turn === '그림 1/4' && tv.againOff && tv.again === '✓ 영희 한 번 더', JSON.stringify(tv));
    await shot(host, '03-tv-draw-reveal-next');
    await host.click('#dvOrderBtn');
    await host.waitForSelector('#order:not([hidden])');
    {
      const rows = await orRows();
      check('게임 중 순서 창: 이미 그린 차례는 잠기고 남은 차례만 고칠 수 있음', rows.length === 4 && rows[0].locked && rows[0].who === '영희' && rows[0].note === '방금 그림' && rows.slice(1).every((r) => !r.locked) && rows.slice(1).map((r) => r.who).join(',') === '영희,민지,영희' && (await host.locator('#orCount').textContent()) === '모두 4번 · 남은 차례 3번' && !(await host.locator('#orDefault').isVisible()) && (await host.locator('#orAgain').isDisabled()) && (await host.locator('#orList .or-row:nth-child(2) [data-act="ord-up"]').isDisabled()), JSON.stringify(rows));
    }
    await shot(host, '03-tv-draw-order-game');
    await host.click('#orList .or-row:nth-child(4) [data-act="ord-del"]');
    await host.selectOption('#orList .or-row:nth-child(3) select', { label: '철수' });
    g = await G();
    check('게임 중에 남은 차례 빼기 · 다음에 그릴 사람 바꾸기', JSON.stringify(g.draw.order) === idsOf(['영희', '영희', '철수']) && (await who()) === '영희,영희,철수' && g.phase === 'reveal');
    await host.click('[data-act="ord-close"]');
    await sleep(200);
    tv = await tvNext();
    check('창을 닫으면 TV 차례 표시가 정한 순서 길이에 맞음(그림 1/3)', !(await orderOpen()) && tv.turn === '그림 1/3' && tv.next === '다음 차례 · 영희');

    // 그림 2: 같은 사람(영희)이 한 번 더
    await next();
    await waitHost(() => { const x = window.__hankyeon.G; return x.phase === 'pick' && x.draw.pos === 1; });
    g = await G();
    check('그림 2/3: 같은 사람(영희)이 한 번 더 그림', g.draw.turn.drawer === ids['영희'] && (await host.locator('#dvTurn').textContent()) === '그림 2/3');
    check('그림 2: 영희 휴대폰만 그리기 화면, 나머지는 답 적는 화면', await quick('영희'));
    tv = await tvNext();
    check('그림 2 뒤: "다음 차례 · 철수", "한 번 더"는 다시 누를 수 있음', tv.next === '다음 차례 · 철수' && !tv.againOff && tv.label === '다음 그림 ▶');

    // 그림 3: 바꿔 넣은 사람(철수) → 마지막
    await next();
    await waitHost(() => { const x = window.__hankyeon.G; return x.phase === 'pick' && x.draw.pos === 2; });
    g = await G();
    check('그림 3/3: 바꿔 넣은 철수 차례', g.draw.turn.drawer === ids['철수'] && (await host.locator('#dvTurn').textContent()) === '그림 3/3');
    check('그림 3: 철수 휴대폰만 그리기 화면, 나머지는 답 적는 화면', await quick('철수'));
    tv = await tvNext();
    check('마지막 차례 뒤: "마지막 그림이에요", 버튼은 "다음 ▶"', tv.next === '마지막 그림이에요' && tv.label === '다음 ▶');
    await next();
    await waitPhase('menu');
    g = await G();
    check('정한 순서(3번)가 모두 끝나면 캐치마인드 종료 → 게임 고르기', g.phase === 'menu' && JSON.stringify(g.draw.results.map((r) => r.pid)) === idsOf(['영희', '영희', '철수']) && (await host.locator('.game-card').count()) === 3);
  }

  // ───────── 4. 늦게 온 사람 + 밸런스 이어서 ─────────
  step('4. 늦게 온 참가자, 밸런스 게임 이어서');
  const late = await newPhone('늦은이');
  await late.page.goto(`${BASE}/play.html`); // QR 없이: 첫 화면에서 이름 + 방 코드를 함께 입력
  await late.page.fill('#nameInput', '늦은이');
  await late.page.click('#nameForm button');
  await sleep(300);
  check('방 코드를 안 넣으면 입장하지 않음', (await late.page.locator('#nameForm').count()) === 1 && (await G()).players.length === 4);
  await late.page.fill('#roomInput', code);
  await late.page.click('#nameForm button');
  await late.page.waitForSelector('#tasteForm', { timeout: 30000 });
  check('QR 없이 이름 + 방 코드로 입장(주소에 방 코드가 들어감)', late.page.url().endsWith(`play.html?room=${code}`));
  await host.waitForFunction(() => document.querySelector('.menu-wait').textContent.includes('늦은이'));
  check('늦게 온 사람도 이름 → 취향 3개부터(TV에 "아직 입장 중" 표시)', (await late.page.locator('.balq').count()) === 0);
  await fillTastes(late.page, ['늦잠', '야식', '막차']);
  check('늦게 온 사람도 취향 카드 순서에 섞여 들어감(5장)', await host.evaluate(() => { const g = window.__hankyeon.G; return g.tasteOrder.length === 5 && g.players.every((p) => g.tasteOrder.includes(p.id)); }));
  await late.page.waitForSelector('.balq', { timeout: 30000 });
  check('늦게 온 사람: 취향 다음에 밸런스 질문', (await late.page.locator('.bal-prog span').textContent()) === '1 / 17');
  await shot(host, '01-tv-menu-late');
  await answerBalance(late.page, () => 'b');
  await host.waitForFunction(() => document.querySelector('.menu-wait').textContent.includes('5명 모두 준비 완료'));
  await late.page.waitForFunction(() => document.querySelector('#app h1') && document.querySelector('#app h1').textContent.includes('고르는 중'));
  check('다 고르면 바로 합류(게임 고르기 대기 화면)', true);
  await host.click('[data-act="game"][data-v="balance"]');
  await waitPhase('intro', 'balance');
  await next();
  await waitPhase('show', 'balance');
  check('밸런스 다시 고르면 안 한 질문부터 이어서(Q 4/17)', (await host.locator('#dynView .q-no').textContent()) === 'Q 4/17' && (await host.locator('.bal-card.a p').textContent()) === questions[3].a);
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
  // 문제마다 주제를 고치고 초성 힌트를 끈 목록으로 캐치마인드
  step('4-2. 문제별 주제 · 초성 힌트 켜고 끄기');
  await host.click('#editWordsBtn');
  await host.waitForSelector('#editor:not([hidden])');
  await host.click('[data-act="ed-view"]');
  await host.fill('#edText', '[음식]\n붕어빵\n[동물]\n펭귄\n나 홀로 집에');
  await host.click('[data-act="ed-view"]');
  await host.waitForSelector('#edRows .ed-row');
  {
    const rows = () => host.evaluate(() => [...document.querySelectorAll('#edRows .ed-row')].map((r) => `${r.querySelector('.ed-w').value}:${r.querySelector('.ed-t').value}:${r.querySelector('[data-f="hint"]').checked ? '켬' : '끔'}`).join(','));
    check('글자로 적은 [주제]가 목록의 주제 칸으로', (await rows()) === '붕어빵:음식:켬,펭귄:동물:켬,나 홀로 집에:동물:켬', await rows());
    await host.fill('#edRows .ed-row:nth-child(3) .ed-t', '영화');
    await host.click('#edRows .ed-row:nth-child(1) .ed-hint');
    check('문제별로 주제를 고치고 초성 힌트를 끔', (await rows()) === '붕어빵:음식:끔,펭귄:동물:켬,나 홀로 집에:영화:켬' && (await host.locator('#edStatus').textContent()).includes('제시어 3개 · 주제 3가지 · 초성 힌트 끔 1개'), await host.locator('#edStatus').textContent());
    await host.click('[data-act="ed-save"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
    const saved = await host.evaluate(() => JSON.parse(localStorage.getItem('hankyeon-words-custom-v1')).xmas);
    const info = await host.evaluate(() => ['붕어빵', '펭귄', '나 홀로 집에'].map((w) => window.__hankyeon.wordInfo(w)));
    check('저장: 주제와 초성 힌트 설정이 이 브라우저에 남음', saved === '[음식]\n붕어빵 / 초성 끔\n\n[동물]\n펭귄\n\n[영화]\n나 홀로 집에' && JSON.stringify(info) === JSON.stringify([{ topic: '음식', hint: false }, { topic: '동물', hint: true }, { topic: '영화', hint: true }]) && (await host.locator('#editWordsBtn').textContent()).includes('3개 · 직접 고침'), saved.replace(/\n/g, '⏎'));
    await host.click('#editWordsBtn');
    await host.waitForSelector('#editor:not([hidden])');
    check('다시 열어도 그대로(붕어빵은 초성 끔)', (await rows()) === '붕어빵:음식:끔,펭귄:동물:켬,나 홀로 집에:영화:켬');
    await host.click('[data-act="ed-close"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
  }
  // 로비에서 게임 고르기를 거치지 않고 바로 원하는 게임으로
  await host.click('#startDrawBtn');
  await waitPhase('intro', 'draw');
  check('로비 "캐치마인드 시작" → 게임 고르기 없이 캐치마인드 안내로(GAME 5)', (await host.locator('.intro h1').textContent()) === '크리스마스 캐치마인드' && (await host.locator('.intro-no').textContent()) === 'GAME 5' && (await G()).played === true);
  await phones[0].page.waitForSelector('.stage-no');
  await shot(host, '03-tv-draw-intro-direct');
  await next();
  await waitPhase('pick', 'draw');
  check('안내에서 "시작" → 바로 첫 그림(5명)', (await G()).draw.order.length === 5 && (await host.locator('#dvTurn').textContent()) === '그림 1/5');
  {
    // 그림 1: 초성 힌트를 끈 문제(붕어빵 · 주제 음식) / 그림 2: 켠 문제(나 홀로 집에 · 주제 영화)
    const all = [...phones, { ...late, name: '늦은이' }];
    const pickWord = async (w) => {
      const g = await G();
      const drawer = all.find((ph) => g.players.find((p) => p.id === g.draw.turn.drawer).name === ph.name);
      await drawer.page.waitForSelector('[data-act="pick"]');
      const btns = await drawer.page.locator('[data-act="pick"]').evaluateAll((els) => els.map((b) => ({ w: b.querySelector('b').textContent, topic: b.querySelector('small') ? b.querySelector('small').textContent : '' })));
      await drawer.page.locator('[data-act="pick"]').nth(btns.findIndex((b) => b.w === w)).click();
      await waitPhase('drawing', 'draw');
      const guessers = all.filter((ph) => ph !== drawer);
      for (const ph of guessers) await ph.page.waitForSelector('#guessInput');
      return { drawer, guessers, btns };
    };
    let r = await pickWord('붕어빵');
    check('고친 주제가 고르는 화면에 그대로', r.btns.map((b) => `${b.w}=${b.topic}`).sort().join(',') === ['붕어빵=주제 · 음식', '펭귄=주제 · 동물', '나 홀로 집에=주제 · 영화'].sort().join(','), r.btns.map((b) => `${b.w}=${b.topic}`).join(','));
    let g = await G();
    let tv = await tvDraw();
    check('초성 끈 문제: TV에 주제 "음식" + "초성 힌트 없음" 안내', g.draw.turn.topic === '음식' && g.draw.turn.hintOk === false && (await tvTopic()).text === '음식' && (await tvTopic()).shown && tv.label.includes('3글자') && tv.label.includes('초성 힌트 없음'), tv.label);
    check('초성 끈 문제: 휴대폰에 주제 "음식" + "초성 힌트 없는 문제예요"', (await phoneTopic(r.guessers[0].page)).text === '음식' && (await r.guessers[0].page.locator('.hint small.off').textContent()).includes('초성 힌트 없는 문제'));
    await shot(host, '03-tv-draw-nohint');
    await shot(r.guessers[0].page, '03-phone-draw-nohint');
    await host.evaluate(() => { window.__hankyeon.G.deadline = Date.now() + 9000; }); // 15초 아래로
    await sleep(1500);
    g = await G();
    tv = await tvDraw();
    check('초성 끈 문제: 15초 아래로 내려가도 초성이 끝까지 안 나옴(TV·휴대폰)', g.settings.hint === true && !g.draw.turn.hintOn && !tv.label.includes('초성 힌트!') && !tv.hint.includes('ㅂ') && !(await r.guessers[0].page.locator('.hint').textContent()).includes('ㅂ') && (await r.guessers[0].page.locator('.hint small').textContent()).includes('없는 문제'), tv.label);
    await host.evaluate(() => { window.__hankyeon.G.deadline = Date.now() + 70000; });
    await r.guessers[0].page.fill('#guessInput', '붕어빵');
    await r.guessers[0].page.press('#guessInput', 'Enter');
    await waitHost(() => Object.keys(window.__hankyeon.G.draw.turn.answers).length === 1);
    await next();
    await waitPhase('closed', 'draw');
    check('초성 끈 문제: 그리기가 끝나도 초성 없이 주제만', !(await G()).draw.turn.hintOn && (await tvTopic()).text === '음식' && !(await tvDraw()).hint.includes('ㅂ'));
    await next();
    await waitPhase('answers', 'draw');
    await next();
    await waitPhase('reveal', 'draw');
    g = await G();
    check('초성 끈 문제도 점수·정답 공개는 그대로', (await tvDraw()).answer === '붕어빵' && g.draw.turn.correct === 1 && Object.keys(g.draw.turn.guessed).length === 1);
    await next();
    await waitHost(() => { const x = window.__hankyeon.G; return x.phase === 'pick' && x.draw.pos === 1; });
    r = await pickWord('나 홀로 집에');
    g = await G();
    check('초성 켠 문제: 주제 "영화", 처음에는 초성 없이 글자 수만', g.draw.turn.topic === '영화' && g.draw.turn.hintOk === true && (await tvTopic()).text === '영화' && (await phoneTopic(r.guessers[0].page)).text === '영화' && !(await tvDraw()).label.includes('초성') && !g.draw.turn.hintOn);
    await host.evaluate(() => { window.__hankyeon.G.deadline = Date.now() + 16300; });
    await waitHost(() => window.__hankyeon.G.draw.turn.hintOn, null, 6000);
    const rem = await host.evaluate(() => window.__hankyeon.G.deadline - Date.now());
    tv = await tvDraw();
    await r.guessers[0].page.waitForFunction(() => document.querySelector('.hint small') && document.querySelector('.hint small').textContent.includes('초성 힌트!'));
    check('초성 켠 문제: 15초 남으면 지금처럼 초성 공개(TV·휴대폰)', rem <= 15000 && rem > 13000 && tv.label.includes('초성 힌트!') && tv.hint === 'ㄴㅎㄹㅈㅇ' && (await r.guessers[0].page.locator('.hint').textContent()).replace(/\s/g, '').startsWith('ㄴㅎㄹㅈㅇ'), `남은 시간 ${(rem / 1000).toFixed(1)}초 · ${tv.hint}`);
    await host.evaluate(() => { window.__hankyeon.G.deadline = Date.now() + 70000; });
  }
  await host.click('[data-act="skip"]');
  await waitPhase('menu');
  check('게임에서 나오면 "게임 고르기"로', (await host.locator('.game-card').count()) === 3);
  await host.click('[data-act="lobby"]');
  await waitPhase('lobby');
  await host.click('#startBalBtn');
  await waitPhase('intro', 'balance');
  check('로비 "밸런스 게임 시작" → 밸런스 게임 안내로(GAME 6)', (await host.locator('.intro h1').textContent()) === '밸런스 게임' && (await host.locator('.intro-no').textContent()) === 'GAME 6');
  await next();
  await waitPhase('show', 'balance');
  check('밸런스 게임은 안 한 질문부터 이어서(Q 5/17)', (await host.locator('#dynView .q-no').textContent()) === 'Q 5/17');
  await host.click('[data-act="skip"]');
  await waitPhase('menu');
  await host.click('[data-act="lobby"]');
  await waitPhase('lobby');
  await sleep(450); // 연타 방지 시간만큼 쉬었다가
  await host.click('#startBtn');
  await waitPhase('menu');
  check('로비 "게임 고르기로" 버튼 → 게임 고르기 화면', (await host.locator('.game-card').count()) === 3);

  // ───────── 4-3. 올해 있었던 일 ─────────
  step('4-3. 올해 있었던 일: 적기 → 전체 공개(이름 가림) → 하나씩 이름 공개·되돌리기');
  {
    const yp = [phones[0], phones[1], phones[2], phones[3], late]; // 민지, 철수, 영희, 한켠지기, 늦은이
    const PROMPT = '올해 가장 기억에 남는 순간은?';
    const card = host.locator('.game-card[data-v="year"]');
    check('게임 고르기에 "올해 있었던 일" 카드(5명 · 한 사람당 3개까지)', (await card.locator('b').textContent()) === '올해 있었던 일' && (await card.locator('.gc-note').textContent()) === '5명 · 한 사람당 3개까지 적어요' && !(await card.isDisabled()));
    await shot(host, '07-tv-menu-year');
    await host.click('[data-act="lobby"]');
    await waitPhase('lobby');
    // 관리자 설정: 한 사람이 적을 수 있는 개수(기본 3개)
    const ySet = () => host.evaluate(() => ({ v: window.__hankyeon.G.settings.yearMax, btns: [...document.querySelectorAll('[data-k="yearMax"]')].map((b) => b.textContent).join('|'), on: (document.querySelector('[data-k="yearMax"].on') || {}).textContent }));
    let ys = await ySet();
    check('로비 설정 "올해 있었던 일 · 1인당 최대": 기본 3개(1~5개)', ys.v === 3 && ys.btns === '1개|2개|3개|4개|5개' && ys.on === '3개' && (await host.locator('.set-row:not(.set-edit)', { hasText: '올해 있었던 일' }).textContent()).includes('1인당 최대'));
    await host.click(`[data-act="set"][data-k="yearMax"][data-v='2']`);
    ys = await ySet();
    check('개수를 2개로 바꿀 수 있음', ys.v === 2 && ys.on === '2개');
    check('로비에 "올해 있었던 일 시작" 버튼(밸런스·캐치마인드와 한 줄)', (await host.locator('#startYearBtn').textContent()).trim() === '🗓️ 올해 있었던 일 시작' && !(await host.locator('#startYearBtn').isDisabled()) && (await host.evaluate(() => { const a = document.querySelector('#startBalBtn').getBoundingClientRect(); const c = document.querySelector('#startYearBtn').getBoundingClientRect(); return Math.abs(a.top - c.top) < 2; })));
    await shot(host, '07-tv-lobby-year');
    // 문항 편집: 질문 문구
    check('문항 편집에 "올해 있었던 일 · 질문 문구 · 기본" 버튼', (await host.locator('#editYearBtn').textContent()).includes('질문 문구 · 기본'));
    await host.click('#editYearBtn');
    await host.waitForSelector('#editor:not([hidden])');
    check('질문 문구 편집: 기본 문구 "올해 있었던 일 중에 기억에 남는 일을 적어 주세요"', (await host.inputValue('#edText')) === '올해 있었던 일 중에 기억에 남는 일을 적어 주세요' && (await host.locator('#edTitle').textContent()).includes('질문 문구') && (await host.locator('#edTabs [data-v="year"]').evaluate((b) => b.classList.contains('on'))));
    await host.fill('#edText', '');
    check('비우면 저장할 수 없음', (await host.locator('#edStatus').textContent()).includes('비어 있어요'));
    await host.fill('#edText', '가'.repeat(61));
    check('60자가 넘으면 저장할 수 없음', (await host.locator('#edStatus').textContent()).includes('60자까지'));
    await host.click('[data-act="ed-save"]');
    check('틀린 문구는 저장되지 않음(창이 그대로)', await host.locator('#editor').isVisible());
    await host.fill('#edText', PROMPT);
    await shot(host, '07-tv-editor-year');
    await host.click('[data-act="ed-save"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
    check('저장하면 "직접 고침"으로 표시, 문구가 바뀜', (await host.locator('#editYearBtn').textContent()).includes('직접 고침') && (await host.evaluate(() => window.__hankyeon.yearPrompt())) === PROMPT);
    await host.click('#editBalanceBtn');
    await host.waitForSelector('#editor:not([hidden])');
    check('편집 창 탭: 밸런스 질문 · 캐치마인드 제시어 · 올해 있었던 일', (await host.locator('#edTabs button:visible').allTextContents()).join('|') === '밸런스 질문|캐치마인드 제시어|올해 있었던 일');
    await host.click('[data-act="ed-close"]');

    // 시작 → 안내
    await host.click('#startYearBtn');
    await waitPhase('intro', 'year');
    check('로비 "올해 있었던 일 시작" → 안내 화면(GAME 7)', (await host.locator('.intro h1').textContent()) === '올해 있었던 일' && (await host.locator('.intro-no').textContent()) === 'GAME 7' && (await host.locator('#nextLabel').textContent()) === '시작 ▶');
    await yp[0].page.waitForFunction(() => (document.querySelector('#app h1') || {}).textContent === '올해 있었던 일');
    await shot(host, '07-tv-year-intro');
    await shot(yp[0].page, '07-phone-year-intro');
    await next();
    await waitPhase('write', 'year');
    for (const ph of yp) await ph.page.waitForSelector('#yearForm', { timeout: 30000 });
    {
      const f = await yp[0].page.evaluate(() => ({ n: document.querySelectorAll('[data-year]').length, q: document.querySelector('.year-q').textContent, max: document.querySelector('[data-year]').maxLength }));
      check('휴대폰: 적는 칸 2개(설정한 개수), 맨 위에 고친 질문 문구, 한 칸 30자까지', f.n === 2 && f.q === PROMPT && f.max === 30, JSON.stringify(f));
      check('TV: 질문 문구와 "낸 사람 0/5명", 다음 버튼은 "전체 공개"', (await host.locator('.yw-prompt').textContent()).includes(PROMPT) && (await host.locator('.yw-count').textContent()).includes('0/5명') && (await host.locator('#nextLabel').textContent()) === '전체 공개 ▶' && (await host.locator('.yw-who.wait').count()) === 5);
    }
    await shot(yp[0].page, '07-phone-year-write');
    // 빈 칸으로는 보낼 수 없다
    await yp[0].page.click('#yearGo');
    await sleep(300);
    check('하나도 안 적으면 보내지 않음(안내만)', (await yp[0].page.locator('#toast').textContent()).includes('하나 이상') && !(await host.evaluate(() => { const g = window.__hankyeon.G; return g.year.entries[g.players[0].id]; })));
    await yp[0].page.fill('[data-year="0"]', '처음으로 마라톤 완주');
    await yp[0].page.fill('[data-year="1"]', '이사를 두 번 했다');
    await yp[0].page.click('#yearGo');
    await yp[1].page.fill('[data-year="0"]', '고양이 입양');
    await yp[1].page.press('[data-year="0"]', 'Enter'); // 엔터 = 다음 칸
    check('칸에서 엔터를 누르면 다음 칸으로', (await yp[1].page.evaluate(() => document.activeElement && document.activeElement.dataset.year)) === '1');
    await yp[1].page.press('[data-year="1"]', 'Enter'); // 마지막 칸에서 엔터 = 보내기
    await yp[3].page.fill('[data-year="1"]', '회사에서 상 받음'); // 두 번째 칸에만 적어도 된다
    await yp[3].page.click('#yearGo');
    await waitHost(() => Object.keys(window.__hankyeon.G.year.entries).length === 3);
    {
      const g = await G();
      const ids = Object.fromEntries(g.players.map((p) => [p.name, p.id]));
      check('방장이 받은 목록: 민지 2개, 철수 1개, 한켠지기 1개(빈 칸은 빼고)', JSON.stringify(g.year.entries[ids['민지']]) === '["처음으로 마라톤 완주","이사를 두 번 했다"]' && JSON.stringify(g.year.entries[ids['철수']]) === '["고양이 입양"]' && JSON.stringify(g.year.entries[ids['한켠지기']]) === '["회사에서 상 받음"]');
      await host.waitForFunction(() => document.querySelector('.yw-count').textContent.includes('3/5명'));
      const tv = await host.locator('#dynView').textContent();
      check('TV: 제출 현황만(낸 사람 3/5명 · 민지 "2개 냈어요"), 적은 내용은 보이지 않음', tv.includes('3/5명') && (await host.locator('.yw-who.sent', { hasText: '민지' }).textContent()).includes('2개 냈어요') && !['마라톤', '이사를', '고양이', '회사에서'].some((w) => tv.includes(w)) && (await host.locator('#scoreboard .mk.ok').count()) === 3);
      check('점수판 대신 "참가자"(점수 없는 게임)', (await host.locator('#sideH').textContent()) === '참가자');
    }
    await yp[0].page.waitForFunction(() => document.querySelector('[data-bind="yearSent"]').textContent.includes('2개 보냈어요') && document.querySelector('#yearGo').textContent === '고쳐서 다시 보내기', null, { timeout: 5000 }).catch(() => {});
    check('휴대폰: "2개 보냈어요(고쳐서 다시 보낼 수 있어요)" + 버튼 "고쳐서 다시 보내기"', (await yp[0].page.locator('[data-bind="yearSent"]').textContent()).includes('고쳐서 다시 보낼 수 있어요') && (await yp[0].page.locator('#yearGo').textContent()) === '고쳐서 다시 보내기');
    await shot(host, '07-tv-year-write');
    await surveyBtnOk('올해 있었던 일(적는 중)');
    await shot(yp[0].page, '07-phone-year-sent');
    // 보낸 뒤 고치기 + 새로고침해도 쓰던 글자 유지
    await yp[0].page.fill('[data-year="1"]', '이사를 두 번이나 했다');
    await yp[0].page.click('#yearGo');
    await waitHost(() => { const g = window.__hankyeon.G; return g.year.entries[g.players[0].id][1] === '이사를 두 번이나 했다'; });
    check('보낸 뒤에도 고쳐서 다시 보내면 바뀜(마지막에 보낸 것)', true);
    await yp[1].page.reload();
    await yp[1].page.waitForSelector('#yearForm', { timeout: 30000 });
    check('휴대폰을 새로고침해도 적은 글자가 그대로', (await yp[1].page.inputValue('[data-year="0"]')) === '고양이 입양');
    await yp[4].page.fill('[data-year="0"]', '첫 차 구입');
    await yp[4].page.click('#yearGo');
    await waitHost(() => Object.keys(window.__hankyeon.G.year.entries).length === 4);
    // 전체 공개
    await host.click('.yw-open');
    await waitPhase('board', 'year');
    const items = ['처음으로 마라톤 완주', '이사를 두 번이나 했다', '고양이 입양', '회사에서 상 받음', '첫 차 구입'];
    {
      const texts = await host.locator('.yb-card p').allTextContents();
      const tv = await host.locator('#dynView').textContent();
      const g = await G();
      check('전체 공개: 모두가 적은 5개가 한 화면에', texts.length === 5 && items.every((t) => texts.includes(t)) && (await host.locator('.yb-head .tt-count').textContent()) === '이름 공개 0/5', texts.join(' | '));
      check('적은 사람 이름은 숨김(TV 어디에도 이름 없음), 옆 참가자 칸도 숨김', !g.players.some((p) => tv.includes(p.name)) && (await host.locator('.yb-card.closed').count()) === 5 && !(await host.locator('#side').isVisible()));
      check('순서를 섞어서 보여 줌(방장이 정한 목록 순서 = 화면 순서)', JSON.stringify(g.year.list.map((x) => x.text)) === JSON.stringify(texts));
      check('휴대폰에 남이 적은 내용·이름은 보내지 않음', await yp[2].page.evaluate(() => { const q = window.__play.S.q; return !JSON.stringify(q).includes('마라톤') && Array.isArray(q.mine) && q.mine.length === 0; }));
    }
    await yp[0].page.waitForSelector('[data-bind="yearMine"] li');
    check('휴대폰(공개 단계): "TV 화면을 봐 주세요" + 내가 적은 2개는 "아직 비밀"', (await yp[0].page.locator('#app').textContent()).includes('TV 화면을 봐 주세요') && (await yp[0].page.locator('.year-list li').count()) === 2 && (await yp[0].page.locator('.year-list li.open').count()) === 0);
    check('적지 않은 사람 휴대폰: "이번에는 적은 일이 없어요"', (await yp[2].page.locator('[data-bind="yearMine"]').textContent()).includes('적은 일이 없어요'));
    await host.keyboard.press('Space');
    await sleep(500);
    check('공개 목록에서는 스페이스바로 넘어가지 않음(실수 방지)', (await G()).phase === 'board');
    await shot(host, '07-tv-year-board');
    await surveyBtnOk('올해 있었던 일(전체 공개)');
    await shot(yp[0].page, '07-phone-year-board');
    // 하나씩 공개 → 되돌리기
    const at = async (text) => host.locator('.yb-card', { hasText: text });
    await (await at('처음으로 마라톤 완주')).click();
    await host.waitForFunction(() => document.querySelectorAll('.yb-card.open').length === 1);
    check('항목을 누르면 그 항목만 쓴 사람 이름 공개("민지")', (await (await at('처음으로 마라톤 완주')).locator('.yb-who b').textContent()) === '민지' && (await host.locator('.yb-head .tt-count').textContent()) === '이름 공개 1/5' && (await host.locator('.yb-card.closed').count()) === 4);
    await yp[0].page.waitForSelector('.year-list li.open');
    check('휴대폰: 내 항목이 공개되면 "공개됐어요"', (await yp[0].page.locator('.year-list li.open').textContent()).includes('처음으로 마라톤 완주') && (await yp[0].page.locator('.year-list li.open em').textContent()).includes('공개됐어요'));
    await (await at('고양이 입양')).click();
    await host.waitForFunction(() => document.querySelectorAll('.yb-card.open').length === 2);
    await (await at('고양이 입양')).click(); // 잘못 눌렀을 때: 다시 누르면 가림
    await host.waitForFunction(() => document.querySelectorAll('.yb-card.open').length === 1);
    check('다시 누르면 이름을 도로 가림(되돌리기)', !(await host.locator('#dynView').textContent()).includes('철수') && (await (await at('고양이 입양')).locator('.yb-who').textContent()).includes('누구일까'));
    await (await at('회사에서 상 받음')).click();
    await (await at('첫 차 구입')).click();
    await host.waitForFunction(() => document.querySelectorAll('.yb-card.open').length === 3);
    check('공개한 항목은 이름이 붙은 채 남음(3개)', (await host.locator('.yb-card.open .yb-who b').allTextContents()).sort().join(',') === ['민지', '한켠지기', '늦은이'].sort().join(','));
    await shot(host, '07-tv-year-board-open');
    await shot(yp[0].page, '07-phone-year-board-open');
    await host.click('[data-act="year-hide"]');
    await host.waitForFunction(() => document.querySelectorAll('.yb-card.open').length === 0);
    check('"이름 모두 가리기"로 전부 다시 가림', (await host.locator('.yb-head .tt-count').textContent()) === '이름 공개 0/5');
    await yp[0].page.waitForFunction(() => !document.querySelector('.year-list li.open'));
    await (await at('이사를 두 번이나 했다')).click();
    await host.waitForFunction(() => document.querySelectorAll('.yb-card.open').length === 1);
    // 공개 단계에 휴대폰이 보내도 목록은 바뀌지 않는다
    check('공개 단계에는 휴대폰 입력 화면이 없음(목록 고정)', (await yp[2].page.locator('#yearForm').count()) === 0);
    await host.click('.yb-head [data-act="next"]');
    await waitPhase('menu');
    check('"다 봤어요" → 게임 고르기("1번 했어요")', (await host.locator('.game-card[data-v="year"] .gc-done').textContent()).includes('1번'));
    // 한 번 더 하면 적었던 내용이 그대로 남아 있고(휴대폰에서 고칠 수 있다), 공개 목록은 새로 섞는다
    await host.click('[data-act="game"][data-v="year"]');
    await waitPhase('intro', 'year');
    await next();
    await waitPhase('write', 'year');
    await yp[0].page.waitForSelector('#yearForm');
    check('한 번 더: 전에 적은 내용이 휴대폰 칸과 TV 제출 현황에 그대로(4/5명)', (await yp[0].page.inputValue('[data-year="1"]')) === '이사를 두 번이나 했다' && (await host.locator('.yw-count').textContent()).includes('4/5명') && (await G()).year.shown.length === 0);
    await next();
    await waitPhase('board', 'year');
    check('스페이스바·다음 버튼("전체 공개 ▶")으로도 공개', (await host.locator('.yb-card').count()) === 5 && (await host.locator('.yb-card.open').count()) === 0);
    await sleep(450);
    await host.click('.yb-head [data-act="next"]');
    await waitPhase('menu');
  }

  // ───────── 5. 끝내기 ─────────
  step('5. 끝내기(시상·순위 없이 마무리 인사)');
  await host.click('[data-act="end"]');
  await waitPhase('end');
  await phones[0].page.waitForSelector('.end');
  {
    const tv = await host.locator('#dynView').textContent();
    check('TV 마무리 화면 "즐거웠어요!"', (await host.locator('.bye h1').textContent()) === '즐거웠어요!' && tv.includes('메리 크리스마스') && !tv.includes('미리'));
    check('순위·시상·점수 화면 없음(TV)', (await host.locator('.rank, .award, .awards, .rank-score').count()) === 0 && !/\d+점|\d위|상$/.test(tv));
    const ph = await phones[0].page.locator('#app').textContent();
    check('휴대폰도 "즐거웠어요!"·"메리 크리스마스"만(순위·점수 없음)', ph.includes('즐거웠어요') && ph.includes('메리 크리스마스') && !ph.includes('미리') && !/\d+점|\d위/.test(ph) && (await phones[0].page.locator('.rank').count()) === 0);
    await sleep(600);
    await shot(host, '04-tv-bye');
    await surveyBtnOk('마무리');
    await shot(phones[0].page, '04-phone-bye');
  }
  await host.click('[data-act="menu"]');
  await waitPhase('menu');
  check('마무리 화면에서 "게임 더 하기"로 돌아갈 수 있음', true);
  await host.click('[data-act="end"]');
  await waitPhase('end');

  // ───────── 6. 참가자 전체 리셋 ─────────
  step('6. 참가자 전체 리셋');
  await host.click('[data-act="menu"]');
  await waitPhase('menu');
  {
    const KEYS = ['hankyeon-me-v1', 'hankyeon-draft-v1', 'hankyeon-tastes-v1', 'hankyeon-year-v1'];
    const stored = (page) => page.evaluate((keys) => keys.map((k) => localStorage.getItem(k)), KEYS);
    const firstScreen = (page) => page.evaluate(() => ({ name: document.querySelector('#nameInput').value, note: (document.querySelector('.reset-note') || {}).textContent || '', room: (document.querySelector('.room-line') || {}).textContent || '', url: location.search }));
    const tasteBoxes = (page) => page.evaluate(() => [...document.querySelectorAll('[data-taste]')].map((el) => el.value).join('|'));
    const words = () => host.evaluate(() => window.__hankyeon.wordPool().map((w) => (typeof w === 'string' ? w : w.word || w.text || JSON.stringify(w))));
    const openReset = async () => { await host.click('.lobby-actions [data-act="reset"]'); await host.waitForSelector('#confirm:not([hidden])'); };
    const closed = async () => { await sleep(250); return !(await host.locator('#confirm').isVisible()) && (await G()).players.length === 5; };

    check('게임 고르기 화면에 "참가자 전체 리셋" 버튼', (await host.locator('.menu-foot [data-act="reset"]').textContent()).includes('참가자 전체 리셋'));
    await shot(host, '06-tv-reset-button-menu');
    await host.click('[data-act="lobby"]');
    await waitPhase('lobby');
    check('대기 화면(로비)에도 "참가자 전체 리셋" 버튼', (await host.locator('.lobby-actions [data-act="reset"]').isVisible()) && (await host.locator('.lobby-actions [data-act="reset"]').textContent()).includes('참가자 전체 리셋'));
    await shot(host, '06-tv-reset-button');

    // 문항을 고쳐 둔다(리셋해도 남아야 한다)
    await host.click('#editBalanceBtn');
    await host.waitForSelector('#editor:not([hidden])');
    await host.fill('#edText', '산타 vs 루돌프\n눈사람 vs 눈싸움\n트리 vs 리스');
    await host.click('[data-act="ed-save"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
    await host.click('#editWordsBtn');
    await host.waitForSelector('#editor:not([hidden])');
    await host.click('[data-act="ed-view"]');
    await host.fill('#edText', '산타\n루돌프\n눈사람\n트리');
    await host.click('[data-act="ed-save"]');
    await host.waitForSelector('#editor', { state: 'hidden' });
    check('리셋 전: 밸런스 질문 3개·제시어 4개로 고쳐 둠', (await pool()).length === 3 && (await words()).length === 4);

    // 한 명(영희)은 화면이 꺼져 연결이 끊긴 상태로 만든다. 휴대폰에는 예전 기록이 그대로 남아 있다.
    const off = phones[2].page;
    const offStored = await stored(off);
    await off.goto('about:blank');
    await waitHost(() => !window.__hankyeon.G.players.find((p) => p.name === '영희').connected, null, 40000);
    const before = await G();
    const beforeQr = await host.locator('#qr').innerHTML();
    const beforeUrl = await host.locator('#joinUrl').textContent();
    check('리셋 전: 올해 있었던 일에 적은 기록이 있음(TV·휴대폰)', !!before.year && Object.keys(before.year.entries).length >= 3 && before.year.list.length >= 4 && offStored[3] !== null);
    check('리셋 전: 참가자 5명(1명은 연결 끊김), 휴대폰에 기록이 남아 있음', before.players.length === 5 && before.players.filter((p) => p.connected).length === 4 && JSON.parse(offStored[0]).name === '영희' && JSON.parse(offStored[0]).epoch === before.epoch);

    // 확인 창: 실수로 눌러도 바로 지워지지 않는다
    await openReset();
    const cf = (await host.locator('.cf-box').innerText()).replace(/\s+/g, ' ');
    check('확인 창: "참가자·취향·밸런스 답·올해 있었던 일·점수가 모두 지워지고 모두 처음부터 다시 입장해요"', cf.includes('참가자·취향·밸런스 답·올해 있었던 일·점수가 모두 지워지고 모두 처음부터 다시 입장해요') && cf.includes(`방 코드 ${before.code}`) && cf.includes('5명'), cf);
    check('확인 창의 초점은 "취소"(실수 방지)', (await host.evaluate(() => document.activeElement && document.activeElement.id)) === 'cfNo');
    await shot(host, '06-tv-reset-confirm');
    await host.keyboard.press('Space');
    const viaSpace = await closed();
    await openReset();
    await host.keyboard.press('Enter');
    const viaEnter = await closed();
    await openReset();
    await host.keyboard.press('Escape');
    const viaEsc = await closed();
    await openReset();
    await host.click('#cfNo');
    const viaCancel = await closed();
    check('스페이스바·엔터·Esc·"취소"로는 리셋되지 않음(참가자 그대로)', viaSpace && viaEnter && viaEsc && viaCancel && (await G()).epoch === before.epoch, [viaSpace, viaEnter, viaEsc, viaCancel].join(','));

    // 리셋
    await openReset();
    await host.click('#cfYes');
    await waitHost(() => window.__hankyeon.G.players.length === 0);
    const after = await G();
    check('리셋(TV): 참가자·취향·밸런스 답·올해 있었던 일·점수·진행 기록이 비워지고 대기 화면으로', after.phase === 'lobby' && after.players.length === 0 && !after.played && after.round === 0 && Object.keys(after.counts).length === 0 && after.balShown.length === 0 && after.usedWords.length === 0 && after.tasteOrder.length === 0 && after.balance === null && after.draw === null && after.year === null && (await host.locator('#playerCount').textContent()).startsWith('0/') && (await host.locator('.slot.ready').count()) === 0 && !(await host.locator('#confirm').isVisible()));
    check('리셋(TV): 방 코드·QR·참가 주소는 그대로', after.code === before.code && (await host.locator('#code').textContent()) === before.code && (await host.locator('#qr').innerHTML()) === beforeQr && (await host.locator('#joinUrl').textContent()) === beforeUrl);
    check('리셋 뒤에도 그림 시간은 60초', after.settings.drawSec === 60 && (await host.locator('[data-k="drawSec"].on').textContent()) === '60초');
    check('리셋(TV): 설정과 고친 밸런스 질문·제시어는 유지', JSON.stringify(after.settings) === JSON.stringify(before.settings) && (await pool()).map((q) => q.a).join(',') === '산타,눈사람,트리' && (await words()).length === 4 && (await host.locator('#editBalanceBtn').textContent()).includes('3개 · 직접 고침'));
    check('리셋 회차(epoch)가 바뀜', !!after.epoch && after.epoch !== before.epoch);
    await shot(host, '06-tv-reset-done');

    // 연결돼 있던 휴대폰 4대
    const live = [phones[0], phones[1], phones[3], late];
    for (const ph of live) await ph.page.waitForSelector('.reset-note', { timeout: 30000 });
    const screens = [];
    const stores = [];
    for (const ph of live) { screens.push(await firstScreen(ph.page)); stores.push(await stored(ph.page)); }
    check('리셋(휴대폰): 연결된 폰 모두 첫 화면(이름 입력)으로, 이름 칸은 비어 있고 "새로 시작했어요" 안내', screens.every((v) => v.name === '' && v.note.includes('새로 시작했어요')), JSON.stringify(screens[0]));
    check('리셋(휴대폰): 방 코드는 채워 둔 채로', screens.every((v) => v.room.includes(before.code) && v.url.includes(`room=${before.code}`)));
    check('리셋(휴대폰): 저장된 이름·취향·답·올해 있었던 일(localStorage)이 지워짐', stores.every((v) => v.every((x) => x === null)), JSON.stringify(stores[0]));
    await shot(phones[0].page, '06-phone-reset-first');

    // 같은 휴대폰·같은 이름으로 다시 입장 → 새 참가자
    const p0 = phones[0].page;
    await p0.fill('#nameInput', NAMES[0]);
    await p0.click('#nameForm button');
    await p0.waitForSelector('#tasteForm', { timeout: 30000 });
    {
      const g = await G();
      const np = g.players[0] || {};
      const oldP = before.players.find((p) => p.name === NAMES[0]);
      check('리셋 후 같은 휴대폰·같은 이름으로 들어오면 새 참가자로 받음(취향·답·점수 없음)', g.players.length === 1 && np.name === NAMES[0] && np.id !== oldP.id && np.key !== oldP.key && !np.tastes && Object.keys(np.bal || {}).length === 0 && np.score === 0, JSON.stringify({ id: np.id, old: oldP.id }));
      check('휴대폰 취향 칸도 비어 있음(예전 글자가 미리 채워지지 않음)', (await tasteBoxes(p0)) === '||' && (await p0.locator('.reset-note').count()) === 0);
      await fillTastes(p0, ['새 취향 하나', '새 취향 둘', '새 취향 셋']);
      await p0.waitForSelector('.balq', { timeout: 30000 });
      check('밸런스 질문도 1번부터 새로 고름(고친 질문 3개)', (await p0.locator('.bal-prog span').textContent()) === '1 / 3' && (await p0.locator('.balq [data-act="bal"].picked, .balq [data-act="bal"].on').count()) === 0);
    }

    // 리셋 때 꺼져 있던 휴대폰(영희): 예전 기록을 든 채로 다시 붙는다
    await off.goto(`${BASE}/play.html?room=${before.code}`);
    await off.waitForSelector('.reset-note', { timeout: 60000 });
    {
      const v = await firstScreen(off);
      const g = await G();
      check('리셋 때 끊겨 있던 휴대폰: 다시 붙어도 옛 기록으로 이어지지 않고 첫 화면부터', v.name === '' && v.note.includes('새로 시작했어요') && v.room.includes(before.code) && (await stored(off)).every((x) => x === null) && g.players.length === 1 && !g.players.some((p) => p.name === '영희'), JSON.stringify(v));
      await off.fill('#nameInput', '영희');
      await off.click('#nameForm button');
      await off.waitForSelector('#tasteForm', { timeout: 30000 });
      check('그 휴대폰도 이름부터 다시 입장하면 새 참가자', (await G()).players.length === 2 && (await tasteBoxes(off)) === '||');
    }

    // 새 방 만들기 → 예전 방 기록을 가진 휴대폰이 새 방에 들어올 때
    const p0Stored = await stored(p0);
    await host.click('[data-act="newroom"]'); // 확인 창은 자동 수락
    await host.waitForFunction((old) => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code) && window.__hankyeon.G.code !== old, before.code, { timeout: 30000 });
    const fresh = await G();
    check('새 방 만들기: 새 방 코드·새 회차, 고친 문항은 유지', fresh.code !== before.code && fresh.epoch !== after.epoch && fresh.players.length === 0 && (await pool()).length === 3);
    await p0.goto(`${BASE}/play.html?room=${fresh.code}`);
    await p0.waitForSelector('#nameInput');
    {
      const v = await firstScreen(p0);
      check('새 방에 들어온 휴대폰: 예전 이름이 미리 채워지지 않고 예전 기록은 지워짐', JSON.parse(p0Stored[0]).name === NAMES[0] && v.name === '' && v.note === '' && v.room.includes(fresh.code) && (await stored(p0)).every((x) => x === null), JSON.stringify(v));
      await p0.fill('#nameInput', NAMES[0]);
      await p0.click('#nameForm button');
      await p0.waitForSelector('#tasteForm', { timeout: 30000 });
      const g = await G();
      check('새 방에서도 취향·답 없이 처음부터 입장', g.players.length === 1 && !g.players[0].tastes && Object.keys(g.players[0].bal || {}).length === 0 && (await tasteBoxes(p0)) === '||');
    }
    await off.goto(`${BASE}/play.html`); // 방 코드 없이(QR 없이) 연 경우
    await off.waitForSelector('#roomInput');
    check('방 코드 없이 열어도 예전 이름이 미리 채워지지 않음', (await off.inputValue('#nameInput')) === '' && (await off.inputValue('#roomInput')) === '');
  }
  await T.finish();
} catch (err) {
  await T.finish(err);
}

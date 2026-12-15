// 설문 QR 버튼·창 자동 테스트 (TV 화면 전용 기능)
//  - 위쪽 띠 맨 오른쪽 끝의 "📝 설문" 버튼 → 설문 QR 창(제목·부제·QR·링크)
//  - 닫기: ✕ · 창 바깥 누르기 · Esc.  열고 닫아도 방 상태·연결은 그대로
//  - 참가자 휴대폰 화면에는 없음, QR은 저장소 안의 그림 파일(외부 QR 서비스 호출 없음)
//   cd tests && node survey.mjs          스크린샷은 ../docs/xmas/09-tv-survey*.png
import { setup, sleep } from './lib.mjs';

const T = await setup({ port: 8768, shots: 'docs/xmas' });
const { BASE, check, step, shot, newPhone } = T;
const LINK = 'https://naver.me/xAfS9KxP';

try {
  step('설문 QR 버튼: TV 위쪽 띠 맨 오른쪽 끝');
  const { page: host } = await T.newHost();
  const requests = [];
  host.on('request', (r) => requests.push(r.url()));
  await host.goto(`${BASE}/host.html?new=1`);
  await host.waitForFunction(() => window.__hankyeon && /^\d{4}$/.test(window.__hankyeon.G.code));
  const state = () => host.evaluate(() => JSON.stringify(window.__hankyeon.G));
  const isOpen = () => host.evaluate(() => !document.querySelector('#survey').hidden);

  const btn = await host.evaluate(() => {
    const b = document.querySelector('#surveyBtn');
    const r = b.getBoundingClientRect();
    const bar = document.querySelector('#topbar').getBoundingClientRect();
    const others = [...document.querySelectorAll('#topbar > *:not(#surveyBtn)')].map((el) => el.getBoundingClientRect()).filter((x) => x.width > 0);
    return { text: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height), gap: Math.round(innerWidth - r.right), inBar: r.top >= bar.top && r.bottom <= bar.bottom, rightmost: others.every((x) => x.right <= r.left + 1), n: document.querySelectorAll('[data-act="survey-open"]').length, hit: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b, vw: innerWidth };
  });
  check('위쪽 띠 맨 오른쪽 끝에 작은 "📝 설문" 버튼 하나', btn.text === '📝 설문' && btn.n === 1 && btn.inBar && btn.rightmost && btn.gap >= 0 && btn.gap <= 48 && btn.hit && btn.w <= 160 && btn.h <= 72, JSON.stringify(btn));
  check('처음에는 설문 창이 닫혀 있음', !(await isOpen()));
  await shot(host, '09-tv-survey-button');

  step('설문 QR 창 열기');
  const before = await state();
  await host.click('#surveyBtn');
  await host.waitForFunction(() => { const i = document.querySelector('#svQr'); return i.complete && i.naturalWidth > 0; });
  await sleep(300); // 등장 애니메이션
  const m = await host.evaluate(() => {
    const box = document.querySelector('.sv-box').getBoundingClientRect();
    const img = document.querySelector('#svQr');
    const q = img.getBoundingClientRect();
    const fs = (sel) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize);
    const below = (a, b) => document.querySelector(a).getBoundingClientRect().bottom <= document.querySelector(b).getBoundingClientRect().top + 1;
    return {
      title: document.querySelector('#svTitle').textContent.trim(), sub: document.querySelector('#svSub').textContent.trim(), link: document.querySelector('.sv-link').textContent.trim(),
      src: img.currentSrc, nat: [img.naturalWidth, img.naturalHeight], qr: [Math.round(q.width), Math.round(q.height)], bg: getComputedStyle(img).backgroundColor,
      inside: box.top >= 0 && box.left >= 0 && box.right <= innerWidth && box.bottom <= innerHeight && q.top >= box.top && q.bottom <= box.bottom,
      order: below('#svTitle', '#svSub') && below('#svSub', '#svQr') && below('#svQr', '.sv-link'),
      fonts: { title: fs('#svTitle'), sub: fs('#svSub'), link: fs('.sv-link') }, z: Number(getComputedStyle(document.querySelector('#survey')).zIndex),
      focus: document.activeElement && document.activeElement.id, vh: innerHeight,
    };
  });
  check('제목 "1분 설문 📝" · 부제 "오늘 어떻게 오셨는지 알려 주세요"', m.title === '1분 설문 📝' && m.sub === '오늘 어떻게 오셨는지 알려 주세요', `${m.title} / ${m.sub}`);
  check('QR 아래 작은 글씨로 설문 링크', m.link === LINK && m.order && m.fonts.link < m.fonts.sub && m.fonts.sub < m.fonts.title, JSON.stringify(m.fonts));
  check('QR이 크게(화면 높이의 절반 이상, 정사각형, 흰 바탕) 창 안에 들어옴', m.qr[0] === m.qr[1] && m.qr[0] >= m.vh * 0.5 && m.inside && m.bg === 'rgb(255, 255, 255)', `${m.qr.join('×')}px / 화면 높이 ${m.vh}px`);
  check('QR은 저장소 안의 그림 파일(img/survey-qr.png)', m.src === `${BASE}/img/survey-qr.png` && m.nat[0] === 1230 && m.nat[1] === 1230, m.src);
  check('외부 QR 생성 서비스를 부르지 않음', !requests.some((u) => /qrserver|chart\.googleapis|quickchart|qr-code|goqr|naver\.me/i.test(u)), [...new Set(requests.filter((u) => !u.startsWith(BASE)).map((u) => new URL(u).host))].join(', '));
  {
    // 화면에 뜬 QR을 실제로 읽어 본다(브라우저가 QR 읽기를 지원할 때만)
    const read = await host.evaluate(async () => {
      if (!('BarcodeDetector' in window)) return null;
      try { const r = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(document.querySelector('#svQr')); return r.map((x) => x.rawValue); } catch { return null; }
    });
    if (read && read.length) check('화면의 QR을 읽으면 설문 링크', read[0] === LINK, read[0]);
    else console.log('  · QR 읽기(BarcodeDetector)를 지원하지 않는 브라우저라 건너뜀');
  }
  check('설문 창이 다른 창들보다 위, 초점은 닫기 버튼', m.z > 10 && m.focus === 'svClose', `z-index ${m.z}`);
  await shot(host, '09-tv-survey-qr');

  step('닫기: ✕ · 바깥 누르기 · Esc');
  await host.click('#svTitle');
  await host.click('#svQr');
  check('창 안쪽(제목·QR)을 눌러도 닫히지 않음', await isOpen());
  await host.click('#svClose');
  check('✕ 버튼으로 닫힘', !(await isOpen()));
  await host.click('#surveyBtn');
  await host.mouse.click(40, 600); // 창 바깥(어두운 바탕)
  check('창 바깥을 누르면 닫힘', !(await isOpen()));
  await host.click('#surveyBtn');
  check('다시 열림', await isOpen());
  await host.keyboard.press('Escape');
  check('Esc 키로 닫힘', !(await isOpen()));
  check('열고 닫아도 방 상태(방 코드·참가자·설정·단계)는 그대로', (await state()) === before);

  step('열어 둔 채로도 참가자 입장(연결 유지)');
  await host.click('#surveyBtn');
  const code = JSON.parse(before).code;
  const ph = await newPhone('참가자');
  await ph.page.goto(`${BASE}/play.html?room=${code}`);
  await ph.page.waitForSelector('#nameInput');
  check('참가자 휴대폰 화면에는 설문 버튼·창이 없음', (await ph.page.locator('#surveyBtn, #survey, [data-act="survey-open"]').count()) === 0 && !(await ph.page.locator('body').innerText()).includes('설문'));
  await ph.page.fill('#nameInput', '민지');
  await ph.page.click('#nameForm button');
  await ph.page.waitForSelector('#tasteForm', { timeout: 30000 });
  await host.waitForFunction(() => window.__hankyeon.G.players.some((p) => p.name === '민지' && p.connected), null, { timeout: 30000 });
  check('설문 창이 떠 있어도 새 참가자가 들어옴', await isOpen());
  await host.keyboard.press('Escape');
  check('닫으면 로비에 그 참가자가 보임', !(await isOpen()) && (await host.locator('#lobbyPlayers').innerText()).includes('민지'));

  step('작은 화면(1366×768)에서도 창이 화면 안에');
  await host.setViewportSize({ width: 1366, height: 768 });
  await host.click('#surveyBtn');
  await sleep(300);
  const sm = await host.evaluate(() => { const b = document.querySelector('.sv-box').getBoundingClientRect(); const q = document.querySelector('#svQr').getBoundingClientRect(); const s = document.querySelector('#surveyBtn').getBoundingClientRect(); return { inside: b.top >= 0 && b.bottom <= innerHeight && b.left >= 0 && b.right <= innerWidth, qr: Math.round(q.width), sq: Math.abs(q.width - q.height) < 1, btnGap: Math.round(innerWidth - s.right) }; });
  check('1366×768: 창이 화면 안, QR 정사각형', sm.inside && sm.sq && sm.qr >= 380 && sm.btnGap >= 0, JSON.stringify(sm));
  await host.keyboard.press('Escape');
  await T.finish();
} catch (err) {
  await T.finish(err);
}

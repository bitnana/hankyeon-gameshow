// 관리자 모드 입구: 비밀번호(config.js의 adminPassword)가 맞아야 TV 진행 화면(host.js)을 불러온다.
// 화면을 가리는 용도일 뿐, 보안 장치는 아니다(정적 사이트라 소스를 보면 알 수 있다).
import { CONFIG, $, letItSnow } from './common.js';

const KEY = 'hankyeon-admin-v1';
const password = String(CONFIG.adminPassword ?? '');
const remembered = () => {
  try { return sessionStorage.getItem(KEY) === password; } catch { return false; }
};

function enter() {
  try { sessionStorage.setItem(KEY, password); } catch { /* 저장이 막혀 있으면 새로고침할 때 다시 묻는다 */ }
  $('#gate').hidden = true;
  document.body.classList.remove('locked');
  import('./host.js?v=nohint1'); // v: 예전에 받아 둔 host.js 대신 새 파일을 받게 한다
}

if (!password || remembered()) {
  enter();
} else {
  letItSnow(26);
  $('#gate').hidden = false;
  const input = $('#gateInput');
  input.focus();
  $('#gateForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value === password) return enter();
    const err = $('#gateErr');
    err.hidden = false;
    err.classList.remove('shake');
    void err.offsetWidth;
    err.classList.add('shake');
    input.value = '';
    input.focus();
  });
}

// 한켠 게임쇼 설정. 관리자 비밀번호 말고는 보통 고칠 필요가 없습니다.
window.HANKYEON_CONFIG = {
  // 방 ID 앞에 붙는 이름. 다른 모임과 겹치지 않게 하는 용도입니다.
  prefix: 'hankyeon-tmi-show-',
  // 최대 참가 인원
  maxPlayers: 8,
  // PeerJS 서버 설정. null이면 공개 서버(0.peerjs.com)를 씁니다.
  // 직접 서버를 띄웠다면 예: { host: 'my.server.com', port: 443, path: '/', secure: true }
  peer: null,
  // 관리자 모드(TV 진행 화면) 비밀번호. 여기 한 곳만 바꾸면 됩니다. ''(빈 값)이면 묻지 않습니다.
  // 주의: 화면을 가리는 용도예요. 주소를 아는 사람이 소스를 보면 알 수 있으니 중요한 비밀번호는 쓰지 마세요.
  adminPassword: '1234',
};

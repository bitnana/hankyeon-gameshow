// 한켠 TMI 게임쇼 설정. 보통은 고칠 필요가 없습니다.
window.HANKYEON_CONFIG = {
  // 방 ID 앞에 붙는 이름. 다른 모임과 겹치지 않게 하는 용도입니다.
  prefix: 'hankyeon-tmi-show-',
  // 최대 참가 인원
  maxPlayers: 8,
  // PeerJS 서버 설정. null이면 공개 서버(0.peerjs.com)를 씁니다.
  // 직접 서버를 띄웠다면 예: { host: 'my.server.com', port: 443, path: '/', secure: true }
  peer: null,
};

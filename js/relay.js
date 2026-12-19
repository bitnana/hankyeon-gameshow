// 예비 통로: 휴대폰과 TV가 직접(PeerJS/WebRTC) 연결되지 못할 때 공개 중계 서버(MQTT over WebSocket)를 거쳐 주고받는다.
// - 직접 연결이 되는 휴대폰은 이 통로를 쓰지 않는다. 몇 초 안에 직접 연결이 안 열릴 때만 쓴다.
// - 중계 서버는 누구나 쓰는 공개 서버라서, 주고받는 내용은 휴대폰과 TV만 아는 열쇠로 암호화한다(ECDH → AES-GCM).
// - 방장·참가자 코드에는 PeerJS 연결과 같은 모양(open, send, close, on('open'|'data'|'close'))의 연결을 돌려준다.
import { peerId } from './common.js';

// 방장은 두 곳 모두에서 기다리고, 참가자는 차례로 시도한다.
const URLS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const HELLO = 1; // 열쇠 교환(공개 키)
const DATA = 2; // 암호화한 메시지
const BYE = 3; // 연결을 닫는다

const te = new TextEncoder();
const td = new TextDecoder();
const base = (room) => `hankyeon-relay-v1/${peerId(room)}`;
const randHex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');

function concat(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
const mqStr = (s) => { const b = te.encode(s); return concat([Uint8Array.of(b.length >> 8, b.length & 255), b]); };
function mqPacket(head, parts) {
  const body = concat(parts);
  const len = [];
  let n = body.length;
  do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; len.push(d); } while (n);
  return concat([Uint8Array.of(head, ...len), body]);
}

/**
 * 아주 작은 MQTT 3.1.1 클라이언트(QoS 0만). topics를 구독한 뒤 onOpen, 메시지마다 onMessage(topic, bytes),
 * 끊기면 onClose를 한 번 부른다. close()로 직접 닫으면 onClose는 부르지 않는다.
 */
function mqOpen(url, { topics, onOpen, onMessage, onClose }) {
  let buf = new Uint8Array(0);
  let ready = false;
  let done = false;
  let ws;
  const finish = (notify) => {
    if (done) return;
    done = true;
    ready = false;
    clearTimeout(openT);
    clearInterval(pingT);
    try { ws.close(); } catch { /* 무시 */ }
    if (notify) onClose();
  };
  const openT = setTimeout(() => { if (!ready) finish(true); }, 10000);
  const pingT = setInterval(() => { if (ready) { try { ws.send(Uint8Array.of(0xc0, 0)); } catch { /* 무시 */ } } }, 25000);
  try {
    ws = new WebSocket(url, 'mqtt');
  } catch {
    setTimeout(() => finish(true), 0);
    return { publish() {}, close() { finish(false); }, get ready() { return false; } };
  }
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => ws.send(mqPacket(0x10, [mqStr('MQTT'), Uint8Array.of(4, 2, 0, 60), mqStr('hk' + randHex(8))]));
  ws.onerror = () => finish(true);
  ws.onclose = () => finish(true);
  ws.onmessage = (e) => {
    buf = buf.length ? concat([buf, new Uint8Array(e.data)]) : new Uint8Array(e.data);
    for (;;) {
      if (buf.length < 2) return;
      let len = 0;
      let mul = 1;
      let at = 1;
      let d;
      do {
        if (at >= buf.length) return; // 길이 바이트가 아직 다 안 왔다
        d = buf[at++];
        len += (d & 127) * mul;
        mul *= 128;
      } while (d & 128);
      if (buf.length < at + len) return; // 패킷이 아직 다 안 왔다
      const head = buf[0];
      const body = buf.subarray(at, at + len);
      buf = buf.slice(at + len);
      const type = head >> 4;
      if (type === 2) { // CONNACK
        if (body[1] !== 0) return finish(true);
        if (!topics.length) { ready = true; onOpen(); } else ws.send(mqPacket(0x82, [Uint8Array.of(0, 1), ...topics.flatMap((t) => [mqStr(t), Uint8Array.of(0)])]));
      } else if (type === 9) { // SUBACK
        if (body.subarray(2).some((rc) => rc === 0x80)) return finish(true);
        ready = true;
        onOpen();
      } else if (type === 3) { // PUBLISH
        const tlen = (body[0] << 8) | body[1];
        const topic = td.decode(body.subarray(2, 2 + tlen));
        const skip = (head & 6) ? 2 : 0; // QoS가 붙어 오면 패킷 번호 2바이트를 건너뛴다
        try { onMessage(topic, body.slice(2 + tlen + skip)); } catch { /* 한 메시지가 잘못돼도 계속 받는다 */ }
      }
    }
  };
  return {
    publish(topic, bytes) { if (ready) ws.send(mqPacket(0x30, [mqStr(topic), bytes])); },
    close() { finish(false); },
    get ready() { return ready; },
  };
}

// ───────────────────────── 암호화 ─────────────────────────
const EC = { name: 'ECDH', namedCurve: 'P-256' };
async function newKeys() {
  const pair = await crypto.subtle.generateKey(EC, false, ['deriveBits']);
  return { priv: pair.privateKey, pub: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)) };
}
async function sharedKey(priv, otherPub) {
  const other = await crypto.subtle.importKey('raw', otherPub, EC, false, []);
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: other }, priv, 256);
  return crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
async function seal(key, msg) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify(msg))));
  return concat([Uint8Array.of(DATA), iv, ct]);
}
async function unseal(key, bytes) {
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(1, 13) }, key, bytes.subarray(13));
  return JSON.parse(td.decode(pt));
}

/** PeerJS 연결과 같은 모양의 빈 연결. _emit으로 이벤트를 알린다. */
function makeConn() {
  const on = {};
  return {
    open: false,
    relay: true,
    on(ev, fn) { (on[ev] = on[ev] || []).push(fn); },
    _emit(ev, arg) { for (const fn of on[ev] || []) { try { fn(arg); } catch (e) { console.warn('[relay]', e); } } },
  };
}

export const relayOk = () => typeof WebSocket === 'function' && !!(window.crypto && crypto.subtle);

/**
 * 참가자: 방장에게 예비 통로로 붙는다. 열쇠 교환이 끝나면 'open', 메시지가 오면 'data', 끊기면 'close'.
 * 방장이 응답하지 않으면(예비 통로를 모르는 예전 화면이거나 TV가 꺼져 있으면) 얼마 뒤 'close'로 끝난다.
 */
export function relayDial(room, attempt = 0) {
  const conn = makeConn();
  const cid = randHex(8);
  const up = `${base(room)}/up/${cid}`;
  let key = null;
  let mine = null;
  let dead = false;
  let closing = false;
  let helloT = null;
  let inQ = Promise.resolve();
  let outQ = Promise.resolve();
  const hello = () => { if (mine && !key) link.publish(up, concat([Uint8Array.of(HELLO), mine.pub])); };
  const end = (notify) => {
    if (dead) return;
    dead = true;
    conn.open = false;
    clearInterval(helloT);
    clearTimeout(giveUpT);
    link.close();
    if (notify) conn._emit('close');
  };
  const giveUpT = setTimeout(() => { if (!key) end(true); }, 20000);
  const link = mqOpen(URLS[attempt % URLS.length], {
    topics: [`${base(room)}/dn/${cid}`],
    onOpen: async () => {
      try { mine = await newKeys(); } catch { return end(true); }
      if (dead) return;
      hello();
      helloT = setInterval(hello, 2500); // 방장이 아직 구독 전이었을 수 있으니 답이 올 때까지 다시 보낸다
    },
    onMessage: (topic, bytes) => {
      inQ = inQ.then(async () => {
        if (dead || closing) return;
        if (bytes[0] === HELLO && !key && mine) {
          key = await sharedKey(mine.priv, bytes.subarray(1));
          if (dead || closing) return;
          clearInterval(helloT);
          clearTimeout(giveUpT);
          conn.open = true;
          conn._emit('open');
        } else if (bytes[0] === DATA && key) {
          const msg = await unseal(key, bytes);
          if (!dead && !closing) conn._emit('data', msg);
        } else if (bytes[0] === BYE && key) {
          end(true);
        }
      }).catch(() => {});
    },
    onClose: () => end(true),
  });
  conn.send = (msg) => {
    if (!conn.open) throw new Error('relay closed');
    outQ = outQ.then(async () => { const frame = await seal(key, msg); if (!dead) link.publish(up, frame); }).catch(() => {});
  };
  conn.close = () => {
    if (dead || closing) return;
    closing = true;
    conn.open = false;
    clearInterval(helloT);
    clearTimeout(giveUpT);
    // 앞서 보낸 메시지가 다 나간 뒤에 닫는다고 알린다
    outQ = outQ.then(() => {
      try { if (key) link.publish(up, Uint8Array.of(BYE)); } catch { /* 무시 */ }
      end(false);
    });
  };
  return conn;
}

/**
 * 방장: 예비 통로로 들어오는 참가자를 기다린다. 참가자가 붙으면 onConnection(연결)을 부른다.
 * 돌려주는 값의 close()로 그만 기다린다(방 코드가 바뀔 때).
 */
export function relayListen(room, onConnection) {
  let closed = false;
  const stops = URLS.map((url) => {
    const conns = new Map(); // 참가자 연결 번호 → 연결
    let link = null;
    let retryT = null;
    let inQ = Promise.resolve();
    const dn = (cid) => `${base(room)}/dn/${cid}`;
    const drop = (cid, notify) => {
      const c = conns.get(cid);
      if (!c) return;
      conns.delete(cid);
      c.open = false;
      if (notify) c._emit('close');
    };
    async function handle(cid, bytes, from) {
      let c = conns.get(cid);
      if (bytes[0] === HELLO) {
        if (!c) {
          if (conns.size >= 64) return;
          const mine = await newKeys();
          const key = await sharedKey(mine.priv, bytes.subarray(1));
          if (closed || from !== link) return;
          c = makeConn();
          c._hello = concat([Uint8Array.of(HELLO), mine.pub]);
          c._last = Date.now();
          let outQ = Promise.resolve();
          const me = c;
          c.send = (msg) => {
            if (!me.open) throw new Error('relay closed');
            outQ = outQ.then(async () => { const frame = await seal(key, msg); if (from === link) from.publish(dn(cid), frame); }).catch(() => {});
          };
          c.close = () => {
            if (!me.open) return;
            if (conns.get(cid) === me) drop(cid, false); else me.open = false;
            // 앞서 보낸 메시지(내보냄·다른 화면 접속 안내 등)가 다 나간 뒤에 닫는다고 알린다
            outQ = outQ.then(() => { if (from === link) from.publish(dn(cid), Uint8Array.of(BYE)); }).catch(() => {});
          };
          c._key = key;
          c.open = true;
          conns.set(cid, c);
          from.publish(dn(cid), c._hello);
          onConnection(c);
        } else {
          from.publish(dn(cid), c._hello); // 답이 안 닿았던 모양이니 다시 보낸다
        }
      } else if (c && bytes[0] === DATA) {
        const msg = await unseal(c._key, bytes);
        c._last = Date.now();
        if (c.open) c._emit('data', msg);
      } else if (c && bytes[0] === BYE) {
        drop(cid, true);
      }
    }
    const start = () => {
      if (closed) return;
      const mineLink = mqOpen(url, {
        topics: [`${base(room)}/up/+`],
        onOpen: () => {},
        onMessage: (topic, bytes) => {
          const cid = topic.slice(topic.lastIndexOf('/') + 1);
          inQ = inQ.then(() => handle(cid, bytes, mineLink)).catch(() => {});
        },
        onClose: () => {
          if (link !== mineLink) return;
          for (const cid of [...conns.keys()]) drop(cid, true);
          if (!closed) retryT = setTimeout(start, 3000);
        },
      });
      link = mineLink;
    };
    // 입장 메시지를 보내지 않고 사라진 연결을 치운다(입장한 참가자는 3초마다 응답을 보낸다).
    const sweepT = setInterval(() => {
      const now = Date.now();
      for (const [cid, c] of conns) if (now - c._last > 45000) drop(cid, true);
    }, 15000);
    start();
    return () => {
      clearTimeout(retryT);
      clearInterval(sweepT);
      for (const cid of [...conns.keys()]) drop(cid, false);
      const l = link;
      link = null;
      if (l) l.close();
    };
  });
  return { close() { closed = true; stops.forEach((stop) => stop()); } };
}

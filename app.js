/* 화면·진행 (혼자 연습 모드) */
(function () {
  'use strict';

  const $app = document.getElementById('app');
  const bgm = (m) => { if (window.Bgm) window.Bgm[m](); }; // 배경음악: 'menu' 켜기 / 'game' 끄기
  let S = null; // 게임 상태 (Core.createState)
  let ticker = null;
  const setup = { name: '나', n: 5, rounds: 3, ai: Core.randomAIs(7) };
  const practiceAI = Core.randomAIs(3); // '게임 하나만 연습'에 나오는 AI

  // AI 난이도(하/중/상) 버튼 묶음. act: 클릭 핸들러 이름, id: 어떤 AI인지
  const lvBtns = (act, id, cur) =>
    `<span class="lv-seg">${Object.entries(Core.AI_LEVELS).map(([k, l]) => `<button class="${k === cur ? 'on' : ''}" data-act="${act}" data-id="${id}" data-v="${k}">${l.label}</button>`).join('')}</span>`;
  const lvLabel = (lv) => (Core.AI_LEVELS[lv] || Core.AI_LEVELS.mid).label;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const byId = (id) => S.players.find((p) => p.id === id);
  const me = () => S.players[0];

  let stepTimer = null;
  let hsMounted = false; // HIT, STAY 화면이 떠 있는지
  let hsSolo = null; // 혼자 연습 중인 엔진 { G, driver }
  let hsFlashT = null;
  const hsCfg = { mode: 'quick', n: 3, ai: Core.randomAIs(5) };
  const hsSoloStop = () => { if (hsSolo) { hsSolo.driver.stop(); hsSolo = null; } };
  const clProofHandlers = {}; // 컬러 링크 증명 화면의 칸 입력 (게임 시작 시 연결)
  function stopTicker() {
    if (ticker) clearInterval(ticker);
    ticker = null;
    if (stepTimer) clearTimeout(stepTimer);
    stepTimer = null;
  }
  function show(html) {
    stopTicker();
    hsMounted = false;
    if (window.HSUI) HSUI.stop();
    hsSoloStop();
    $app.innerHTML = html;
    window.scrollTo(0, 0);
  }

  /* ---------- 카드 표시 ---------- */
  // 트럼프 카드: 코드로 그린 카드(핍) 위에 cards/ 폴더의 CC0 이미지(Dmitry Fomin, Wikimedia Commons)를 덮는다.
  // 이미지가 없거나 못 불러오면 이미지를 지우고 코드로 그린 카드가 그대로 보인다.
  const PIP_POS = (() => {
    const L = 28, C = 50, R = 72;
    const six = [[L, 12], [R, 12], [L, 50], [R, 50], [L, 88], [R, 88]];
    const four = [[L, 12], [R, 12], [L, 88], [R, 88]];
    const eight = [[L, 12], [R, 12], [L, 37], [R, 37], [L, 63], [R, 63], [L, 88], [R, 88]];
    return {
      2: [[C, 12], [C, 88]], 3: [[C, 12], [C, 50], [C, 88]], 4: four, 5: four.concat([[C, 50]]),
      6: six, 7: six.concat([[C, 31]]), 8: six.concat([[C, 31], [C, 69]]),
      9: eight.concat([[C, 50]]), 10: eight.concat([[C, 25], [C, 75]]),
    };
  })();
  const RANK_FILE = { 11: 'jack', 12: 'queen', 13: 'king', 14: 'ace' };
  const SUIT_FILE = { '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs' };
  function cardHtml(c, cls) {
    const red = c.suit === '♥' || c.suit === '♦';
    const lb = Poker.label(c.rank);
    let body;
    if (c.rank === 14) body = `<span class="ace">${c.suit}</span>`;
    else if (c.rank >= 11) body = `<span class="court"><b>${lb}</b><i>${c.suit}</i></span>`;
    else body = PIP_POS[c.rank].map(([x, y]) => `<i class="${y > 50 ? 'f' : ''}" style="left:${x}%;top:${y}%">${c.suit}</i>`).join('');
    const idx = `<b>${lb}</b><i>${c.suit}</i>`;
    const file = `cards/${RANK_FILE[c.rank] || c.rank}_of_${SUIT_FILE[c.suit]}.svg`;
    return `<div class="pcard face ${red ? 'red' : ''} ${cls || ''}"><span class="ci">${idx}</span><span class="ci br">${idx}</span><div class="pips">${body}</div><img class="cimg" src="${file}" alt="" draggable="false" onerror="this.remove()"></div>`;
  }

  /* ---------- 홈 / 규칙 / 설정 ---------- */

  function home() {
    bgm('menu');
    netReset();
    show(`
      <h1 class="main-logo">
        <img src="./logo.png" alt="데블스 플랜">
      </h1>

      <div class="card-box">
        <button class="btn" data-act="setup">혼자 연습 (나 + AI)</button>
        <button class="btn secondary" data-act="practiceMenu">게임 하나만 연습</button>
        <button class="btn secondary" data-act="createRoom">방 만들기</button>
        <button class="btn secondary" data-act="joinMenu">방 코드 입력</button>
        <button class="btn secondary" data-act="rules">규칙 보기</button>
      </div>
    `);
  }

  /* ---------- 방 만들기 / 방 코드 입력 ---------- */
  // 영문 대문자 + 숫자 4자리 (헷갈리는 O/0, I/1/L 제외). 글자와 숫자가 둘 다 들어가게 만든다. 예: DJ43, 3GH4
  const ROOM_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
  const ROOM_DIGITS = '23456789';
  function makeRoomCode() {
    const pick = (s) => s[Math.floor(Math.random() * s.length)];
    const chars = [pick(ROOM_LETTERS), pick(ROOM_DIGITS)];
    while (chars.length < 4) chars.push(pick(ROOM_LETTERS + ROOM_DIGITS));
    return Core.shuffle(chars).join('');
  }
  const isRoomCode = (s) => /^[A-Z0-9]{4}$/.test(s);
  const roomLink = (code) => `${location.origin}${location.pathname}?room=${code}`;

  /* ---------- 온라인 방 (PeerJS: 방장 브라우저가 서버 역할) ---------- */
  const NET_PREFIX = 'dvp26-';
  const MAX_ROOM = 8;
  const ONLINE_GAMES = ['memorypoker', 'gradation', 'colorlink', 'hitstay', 'heavy13', 'wallgo', 'codebreak']; // 온라인(같이 하기)으로 할 수 있는 게임. 나머지는 준비 중
  const HS_ROUND_CAP = 8; // 토너먼트 한 판에서 HIT, STAY를 최대 몇 핸드까지 하는지
  const HS_MAX_PLAYERS = 6;
  const onlineName = (id) => (id === 'hitstay' ? 'HIT, STAY' : Core.GAMES[id].name);
  const DUEL_GAMES = ['gradation', 'colorlink']; // 남은 인원이 2명일 때만 하는 1:1 게임
  // 방장이 정하는 방 설정: 최대 인원, 판 수, 게임 정하기(랜덤 / 판마다 직접 선택)
  const roomCfg = { max: 5, rounds: 3, mode: 'random', games: [], kind: 'tournament', hsMax: 5, hsMode: 'quick' };
  const net = { role: null, peer: null, conns: {}, hostConn: null, myId: null, code: null, players: [], phase: 'lobby', seq: 0, game: null, chat: [], draft: '', token: null, tokens: {}, hs: null, hsOver: false, settings: { max: 5, rounds: 3, mode: 'random', games: [], kind: 'tournament' } };
  let ol = null; // 온라인 기억포커 진행 상태
  let cbo = null; // 온라인 비밀 코드 해독 화면
  let wgo = null; // 온라인 벽바둑 화면 상태 { v, at, sel, mv, flash }
  let hvo = null; // 온라인 무거운 13 화면 상태 { v, at, sel, flash }
  let gdo = null; // 온라인 그라데이션 화면 상태 { v: 방장이 보낸 화면 데이터, at, myArr, selBin, flash }

  const myName = () => {
    const n = (setup.name || '').trim();
    return n && n !== '나' ? n.slice(0, 8) : '';
  };
  const cleanName = (n) => String(n || '').trim().slice(0, 8) || '참가자';
  const send = (conn, m) => { try { conn.send(m); } catch (e) { /* 연결 끊김 */ } };
  const broadcast = (m) => Object.values(net.conns).forEach((c) => send(c, m));

  function netReset() {
    const { peer, hostConn, conns } = net;
    if (net.game && net.game.botTimers) net.game.botTimers.forEach(clearTimeout);
    if (net.game && net.game.introTimer) clearTimeout(net.game.introTimer);
    if (net.game && net.game.duelTimer) clearInterval(net.game.duelTimer);
    if (net.game && net.game.hsr) { net.game.hsr.driver.stop(); net.game.hsr = null; }
    if (net.game && net.game.h13Timer) clearInterval(net.game.h13Timer);
    if (net.game && net.game.cbTimer) clearInterval(net.game.cbTimer);
    cbo = null;
    if (net.game && net.game.wgTimer) clearInterval(net.game.wgTimer);
    gdo = null;
    hvo = null;
    wgo = null;
    if (net.hs && net.hs.driver) net.hs.driver.stop();
    hsMounted = false;
    Object.assign(net, { role: null, peer: null, conns: {}, hostConn: null, myId: null, code: null, players: [], phase: 'lobby', seq: 0, game: null, chat: [], draft: '', token: null, tokens: {}, hs: null, hsOver: false, settings: { max: 5, rounds: 3, mode: 'random', games: [], kind: 'tournament' } });
    ol = null;
    Object.values(conns).forEach((c) => { try { c.close(); } catch (e) { /* ignore */ } });
    if (hostConn) { try { hostConn.close(); } catch (e) { /* ignore */ } }
    if (peer) { try { peer.destroy(); } catch (e) { /* ignore */ } }
  }

  function nameField() {
    return `<label class="field">내 이름
      <input type="text" id="nameInput" maxlength="8" value="${esc(myName())}" placeholder="이름 (8자까지)" autocomplete="off">
    </label>`;
  }

  /* 방 만들기: 이름 입력 → 방 생성 */
  function createRoomScreen(err) {
    bgm('menu');
    roomCfg.max = Math.min(MAX_ROOM, Math.max(2, roomCfg.max));
    roomCfg.hsMax = Math.min(6, Math.max(2, roomCfg.hsMax));
    const hsKind = roomCfg.kind === 'hitstay';
    roomCfg.rounds = Math.min(roomCfg.max - 1, Math.max(1, roomCfg.rounds));
    while (roomCfg.games.length < roomCfg.rounds) roomCfg.games.push(ONLINE_GAMES[0]);
    roomCfg.games.length = roomCfg.rounds;
    const pickRows = roomCfg.games
      .map((gid, i) => `<div class="pick-row"><span class="pk-n">${i + 1}판</span><div class="game-seg">${Object.values(Core.GAMES)
        .map((g) => ONLINE_GAMES.includes(g.id)
          ? `<button class="${g.id === gid ? 'on' : ''}" data-act="roomGame" data-i="${i}" data-v="${g.id}">${g.name}</button>`
          : `<button class="soon" disabled>${g.name}<small>준비 중</small></button>`)
        .join('')}<button class="${gid === 'hitstay' ? 'on' : ''}" data-act="roomGame" data-i="${i}" data-v="hitstay">HIT, STAY</button></div></div>`)
      .join('');
    const seg = (from, to, cur, act) => {
      let h = '';
      for (let i = from; i <= to; i++) h += `<button class="${i === cur ? 'on' : ''}" data-act="${act}" data-v="${i}">${i}</button>`;
      return `<div class="seg">${h}</div>`;
    };
    const hsBody = `<label class="field">최대 인원 (방장 포함, 2~6명)</label>
        ${seg(2, 6, roomCfg.hsMax, 'roomHsMax')}
        <label class="field">모드</label>
        <div class="seg">${Object.entries(HS.MODES).map(([k, m]) => `<button class="${k === roomCfg.hsMode ? 'on' : ''}" data-act="roomHsMode" data-v="${k}">${m.name} (칩 ${m.chips})</button>`).join('')}</div>
        <p class="muted">칩이 0이 되면 탈락, 마지막 1명이 남으면 끝나요. 참가자가 모두 준비하면 시작할 수 있고 AI도 추가할 수 있어요.</p>`;
    show(`
      <h2>방 만들기</h2>
      <div class="card-box">
        ${nameField()}
        <label class="field">게임 정하기</label>
        <div class="seg">
          <button class="${roomCfg.mode === 'random' ? 'on' : ''}" data-act="roomMode" data-v="random">랜덤</button>
          <button class="${roomCfg.mode === 'pick' ? 'on' : ''}" data-act="roomMode" data-v="pick">판마다 직접 선택</button>
        </div>
        ${hsKind ? hsBody : `<label class="field">최대 인원 (방장 포함)</label>
        ${seg(2, MAX_ROOM, roomCfg.max, 'roomMax')}
        <label class="field">판 수 (1~${roomCfg.max - 1})</label>
        ${seg(1, roomCfg.max - 1, roomCfg.rounds, 'roomRounds')}
        <p class="muted">판별 탈락 인원: ${Core.plan(roomCfg.max, roomCfg.rounds).join(' → ')}명 (마지막에 1명 생존)<br>모인 인원이 적으면 판 수가 자동으로 줄어요.</p>
        ${roomCfg.mode === 'pick' ? `<div class="pick-list">${pickRows}</div>` : '<p class="muted">판마다 게임이 무작위로 정해져요.</p>'}
        <p class="muted">지금 같이 할 수 있는 게임: ${ONLINE_GAMES.map(onlineName).join(', ')}<br>그라데이션·컬러 링크는 1:1 게임이라 남은 인원이 2명인 판에서만, HIT, STAY는 ${HS_MAX_PLAYERS}명 이하인 판에서만 열려요. 조건이 안 맞으면 기억포커로 진행돼요.</p>`}
        ${err ? `<p class="notice">${esc(err)}</p>` : ''}
        <button class="btn" data-act="createRoomGo">방 만들기</button>
      </div>
      <button class="btn secondary" data-act="home">돌아가기</button>
    `);
  }

  function hostCreate(tries) {
    if (!window.Peer) return createRoomScreen('온라인 연결 모듈을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.');
    netReset();
    const code = makeRoomCode();
    const peer = new window.Peer(NET_PREFIX + code);
    Object.assign(net, { peer, role: 'host', code, myId: 'h', settings: roomCfg.kind === 'hitstay' ? { kind: 'hitstay', max: roomCfg.hsMax, rounds: 1, mode: 'random', games: [], hsMode: roomCfg.hsMode } : { kind: 'tournament', max: roomCfg.max, rounds: roomCfg.rounds, mode: roomCfg.mode, games: roomCfg.games.slice() }, players: [{ id: 'h', name: cleanName(myName() || '방장') }] });
    show('<p class="sub center">방을 만드는 중…</p>');
    peer.on('open', () => { if (net.peer === peer) lobbyScreen(); });
    peer.on('error', (err) => {
      if (net.peer !== peer) return;
      if (err.type === 'unavailable-id' && tries < 5) return hostCreate(tries + 1);
      netReset();
      createRoomScreen('방을 만들지 못했어요. 잠시 후 다시 시도해 주세요.');
    });
    peer.on('disconnected', () => { if (net.peer === peer && !peer.destroyed) { try { peer.reconnect(); } catch (e) { /* ignore */ } } });
    peer.on('connection', onGuestConn);
  }

  function onGuestConn(conn) {
    let gid = null;
    conn.on('data', (m) => {
      if (net.role !== 'host' || !m) return;
      if (m.t === 'hello') {
        if (gid) return;
        const back = m.token && net.tokens[m.token];
        if (back && net.phase === 'hs' && net.players.some((p) => p.id === back)) { // 끊겼다 돌아온 참가자: 자리 그대로
          gid = back;
          const prev = net.conns[gid];
          net.conns[gid] = conn;
          if (prev && prev !== conn) { try { prev.close(); } catch (e) { /* ignore */ } }
          send(conn, { t: 'welcome', id: gid, token: m.token });
          send(conn, { t: 'chatlog', log: net.chat });
          addChat({ sys: true, text: `${(net.players.find((p) => p.id === gid) || {}).name}님이 다시 연결됐어요` });
          return hsPush();
        }
        if (net.phase !== 'lobby') return send(conn, { t: 'reject', reason: '이미 게임이 진행 중이에요.' });
        if (net.players.length >= net.settings.max) return send(conn, { t: 'reject', reason: `방이 가득 찼어요 (최대 ${net.settings.max}명).` });
        gid = 'g' + ++net.seq;
        net.conns[gid] = conn;
        net.players.push({ id: gid, name: cleanName(m.name) });
        const token = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
        net.tokens[token] = gid;
        send(conn, { t: 'welcome', id: gid, token });
        send(conn, { t: 'chatlog', log: net.chat });
        addChat({ sys: true, text: `${net.players[net.players.length - 1].name}님이 입장했어요` });
        broadcastLobby();
      } else if (gid && m.t === 'submit') hostOnSubmit(gid, m);
      else if (gid && m.t === 'ready') {
        const p = net.players.find((x) => x.id === gid);
        if (p && net.phase === 'lobby') { p.ready = !!m.v; broadcastLobby(); }
      } else if (gid && m.t === 'hsact') hsHostAct(gid, m.a);
      else if (gid && m.t === 'gdact') duelAct(gid, m.a);
      else if (gid && m.t === 'hvact') h13Act(gid, m.a);
      else if (gid && m.t === 'cbact') cbAct(gid, m.a);
      else if (gid && m.t === 'wgact') wgAct(gid, m.a);
      else if (gid && m.t === 'chat') {
        const text = String(m.text || '').trim().slice(0, 200);
        const p = net.players.find((x) => x.id === gid);
        if (text && p) addChat({ id: gid, name: p.name, text });
      }
    });
    conn.on('close', () => { if (gid && net.conns[gid] === conn) removeGuest(gid); });
  }

  function removeGuest(gid) {
    if (net.role !== 'host' || !net.conns[gid]) return;
    delete net.conns[gid];
    const left = net.players.find((p) => p.id === gid);
    if (net.phase === 'hs') { // 게임 중 연결이 끊기면 자리는 유지하고, 시간이 지나면 자동 행동
      if (left) addChat({ sys: true, text: `${left.name}님의 연결이 끊겼어요 (자리는 유지돼요)` });
      return;
    }
    net.players = net.players.filter((p) => p.id !== gid);
    if (left) addChat({ sys: true, text: `${left.name}님이 나갔어요` });
    if (net.phase === 'lobby') broadcastLobby();
    else hostMaybeFinish();
  }

  /* 대기실 채팅: 방장이 받아서 모두에게 다시 보내 준다 */
  const chatLine = (m) =>
    m.sys
      ? `<div class="chat-line sys">${esc(m.text)}</div>`
      : `<div class="chat-line ${m.id === net.myId ? 'me' : ''}"><b>${esc(m.name)}</b>${esc(m.text)}</div>`;

  function showChat(m) {
    net.chat.push(m);
    if (net.chat.length > 60) net.chat.shift();
    const box = document.getElementById('chatLog');
    if (box) {
      box.insertAdjacentHTML('beforeend', chatLine(m));
      box.scrollTop = box.scrollHeight;
    }
  }

  function addChat(m) { // 방장 전용: 기록하고 모두에게 전달
    showChat(m);
    broadcast({ t: 'chat', m });
  }

  function chatSend() {
    const input = document.getElementById('chatInput');
    const text = input ? input.value.trim().slice(0, 200) : '';
    if (!text) return;
    input.value = '';
    net.draft = '';
    input.focus();
    if (net.role === 'host') addChat({ id: 'h', name: net.players[0].name, text });
    else send(net.hostConn, { t: 'chat', text });
  }

  function broadcastLobby() {
    broadcast({ t: 'lobby', players: net.players.map((p) => ({ id: p.id, name: p.name, ai: !!p.ai, level: p.level, ready: !!p.ready })), settings: net.settings });
    if (net.role === 'host' && net.phase === 'lobby') lobbyScreen();
  }

  function lobbyScreen() {
    bgm('menu');
    const host = net.role === 'host';
    const hs = net.settings.kind === 'hitstay';
    const meP = net.players.find((p) => p.id === net.myId) || {};
    const allReady = net.players.every((p) => p.id === 'h' || p.ai || p.ready);
    const link = roomLink(net.code);
    const rows = net.players
      .map((p, i) => `<div class="row ${p.id === net.myId ? 'me' : ''}"><span class="rk">${i + 1}</span><span class="nm">${esc(p.name)}</span>${p.id === 'h' ? '<span class="meta">방장</span>' : ''}${hs && p.id !== 'h' && !p.ai ? `<span class="meta ${p.ready ? 'ok' : ''}">${p.ready ? '준비 완료' : '대기 중'}</span>` : ''}${p.ai ? (host ? lvBtns('aiLevel', p.id, p.level) : `<span class="meta">AI · ${lvLabel(p.level)}</span>`) : ''}${p.ai && host ? `<button class="row-x" data-act="removeAI" data-v="${p.id}" aria-label="AI 빼기">✕</button>` : ''}</div>`)
      .join('');
    show(`
      <h2>대기실</h2>
      <div class="card-box">
        <p class="sub">방 번호</p>
        <div class="room-code">${net.code}</div>
        <input type="text" id="roomLinkInput" value="${esc(link)}" readonly onclick="this.select()">
        <button class="btn secondary" data-act="copyRoom" data-v="${net.code}">방 번호 복사</button>
        <button class="btn secondary" data-act="copyRoom" data-v="${esc(link)}">링크 복사</button>
      </div>
      <div class="card-box">
        <h3>참가자 (${net.players.length}/${net.settings.max})</h3>
        <div class="list">${rows}</div>
        ${host ? `<button class="btn secondary" data-act="addAI" ${net.players.length >= net.settings.max ? 'disabled' : ''}>AI 추가</button>` : ''}
        ${hs ? `<p class="muted">최대 ${net.settings.max}명 · HIT, STAY · ${HS.MODES[net.settings.hsMode].name}</p>` : ''}
        <p class="muted" ${hs ? 'hidden' : ''}>최대 ${net.settings.max}명 · ${net.settings.rounds}판 · 게임 ${net.settings.mode === 'pick' ? net.settings.games.map((id, i) => `${i + 1}판 ${onlineName(id)}`).join(' / ') : '랜덤'}${net.players.length >= 2 && Math.min(net.settings.rounds, net.players.length - 1) < net.settings.rounds ? ` (지금 인원이면 ${Math.min(net.settings.rounds, net.players.length - 1)}판)` : ''}</p>
      </div>
      <div class="card-box">
        <h3>채팅</h3>
        <div class="chat-log" id="chatLog">${net.chat.map(chatLine).join('')}</div>
        <div class="chat-form">
          <input type="text" id="chatInput" maxlength="200" placeholder="메시지 입력 후 Enter" autocomplete="off" value="${esc(net.draft)}">
          <button class="chat-send" data-act="chatSend">보내기</button>
        </div>
      </div>
      ${host
        ? (hs
          ? `<button class="btn" data-act="netStart" ${net.players.length >= 2 && allReady ? '' : 'disabled'}>${net.players.length < 2 ? '2명 이상 모이면 시작할 수 있어요' : allReady ? '게임 시작' : '모두 준비하면 시작할 수 있어요'}</button>`
          : `<button class="btn" data-act="netStart" ${net.players.length >= 2 ? '' : 'disabled'}>${net.players.length >= 2 ? '게임 시작' : '2명 이상 모이면 시작할 수 있어요'}</button>`)
        : (hs
          ? `<button class="btn ${meP.ready ? 'secondary' : ''}" data-act="hsReady">${meP.ready ? '준비 해제' : '준비 완료'}</button><p class="sub center">방장이 시작하기를 기다리는 중…</p>`
          : '<p class="sub center">방장이 시작하기를 기다리는 중…</p>')}
      <button class="btn secondary" data-act="netLeave">나가기</button>
    `);
    const box = document.getElementById('chatLog');
    if (box) box.scrollTop = box.scrollHeight;
  }

  /* 방 코드 입력: 이름 + 방 번호 → 접속 */
  function joinScreen(code, err) {
    bgm('menu');
    show(`
      <h2>방 코드 입력</h2>
      <div class="card-box">
        ${nameField()}
        <label class="field">방 번호 (영문 + 숫자 4자리)
          <input type="text" id="roomInput" class="room-input" maxlength="4" value="${esc(code || '')}" autocomplete="off" autocapitalize="characters" placeholder="DJ43">
        </label>
        ${err ? `<p class="notice">${esc(err)}</p>` : ''}
        <button class="btn" data-act="joinRoom">입장하기</button>
      </div>
      <button class="btn secondary" data-act="home">돌아가기</button>
    `);
  }

  function leftScreen(msg) {
    bgm('menu');
    show(`
      <h2>방에서 나왔어요</h2>
      <div class="card-box"><p class="notice">${esc(msg)}</p></div>
      <button class="btn" data-act="home">홈으로</button>
    `);
  }

  function guestJoin(code) {
    if (!window.Peer) return joinScreen(code, '온라인 연결 모듈을 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.');
    netReset();
    const peer = new window.Peer();
    Object.assign(net, { peer, role: 'guest', code });
    show('<p class="sub center">방에 접속하는 중…</p>');
    let joined = false;
    const fail = (msg) => {
      if (net.peer !== peer) return;
      clearTimeout(timer);
      if (joined && net.phase === 'hs' && net.token && hsMounted) return hsRejoin(code, 0); // 게임 중 끊김: 자동 재접속
      netReset();
      if (joined) leftScreen(msg);
      else joinScreen(code, msg);
    };
    const timer = setTimeout(() => fail('연결 시간이 초과됐어요. 방 번호를 확인하거나 다시 시도해 주세요.'), 15000);
    peer.on('error', (err) => fail(err.type === 'peer-unavailable' ? '해당 방을 찾을 수 없어요. 방 번호를 확인해 주세요.' : '연결에 실패했어요. 다시 시도해 주세요.'));
    peer.on('open', () => {
      if (net.peer !== peer) return;
      const conn = peer.connect(NET_PREFIX + code, { reliable: true });
      net.hostConn = conn;
      conn.on('open', () => send(conn, { t: 'hello', name: cleanName(myName() || '참가자'), token: loadToken(code) }));
      conn.on('data', (m) => {
        if (net.peer !== peer || !m) return;
        if (m.t === 'welcome') { joined = true; clearTimeout(timer); net.myId = m.id; net.token = m.token || null; saveToken(code, m.token); }
        else if (m.t === 'reject') fail(m.reason || '입장할 수 없어요.');
        else guestOnMsg(m);
      });
      conn.on('close', () => fail('방장과의 연결이 끊겼어요.'));
    });
  }

  const loadToken = (code) => { try { return localStorage.getItem('dvp-token-' + code) || undefined; } catch (e) { return undefined; } };
  const saveToken = (code, t) => { try { if (t) localStorage.setItem('dvp-token-' + code, t); } catch (e) { /* ignore */ } };

  /* 게임 중 연결이 끊기면 같은 자리로 다시 접속을 시도한다 (방장 브라우저가 서버라서 방장이 나가면 돌아갈 수 없다) */
  function hsRejoin(code, tries) {
    if (net.role !== 'guest' || !window.Peer) return;
    if (tries > 8) { netReset(); return leftScreen('방장과 다시 연결하지 못했어요. 방이 닫혔을 수 있어요.'); }
    if (hsMounted) HSUI.setStatus(`연결이 끊겼어요. 다시 연결하는 중… (${tries + 1})`);
    const old = net.peer;
    const peer = new window.Peer();
    net.peer = peer;
    if (old) { try { old.destroy(); } catch (e) { /* ignore */ } }
    let ok = false;
    let again = false;
    const retry = () => {
      if (again || net.peer !== peer) return;
      again = true;
      clearTimeout(t);
      setTimeout(() => { if (net.peer === peer) hsRejoin(code, tries + 1); }, 2000);
    };
    const t = setTimeout(retry, 10000);
    peer.on('error', retry);
    peer.on('open', () => {
      if (net.peer !== peer) return;
      const conn = peer.connect(NET_PREFIX + code, { reliable: true });
      net.hostConn = conn;
      conn.on('open', () => send(conn, { t: 'hello', name: cleanName(myName() || '참가자'), token: loadToken(code) }));
      conn.on('data', (m) => {
        if (net.peer !== peer || !m) return;
        if (m.t === 'welcome') { ok = true; clearTimeout(t); net.myId = m.id; net.token = m.token || net.token; saveToken(code, m.token); if (hsMounted) HSUI.setStatus(''); }
        else if (m.t === 'reject') { clearTimeout(t); netReset(); leftScreen(m.reason || '다시 들어갈 수 없어요.'); }
        else guestOnMsg(m);
      });
      conn.on('close', () => { if (net.peer !== peer) return; if (ok) hsRejoin(code, 0); else retry(); });
    });
  }

  function guestOnMsg(m) {
    if (m.t === 'chatlog') net.chat = Array.isArray(m.log) ? m.log : [];
    else if (m.t === 'chat') showChat(m.m);
    else if (m.t === 'hsv') { if (net.settings.kind === 'hitstay') net.phase = 'hs'; net.hsOver = m.v.phase === 'over'; hsEnsure(m.v); }
    else if (m.t === 'hsspec') hsSpecRender(m.v);
    else if (m.t === 'hserr') hsFlash(m.err);
    else if (m.t === 'gdv') { net.phase = 'playing'; bgm('game'); gdoOnView(m.v); }
    else if (m.t === 'gderr') gdoFlash(m.err);
    else if (m.t === 'hvv') { net.phase = 'playing'; bgm('game'); hvoOnView(m.v); }
    else if (m.t === 'hverr') hvoFlash(m.err);
    else if (m.t === 'cbv') { net.phase = 'playing'; bgm('game'); cboView(m.v); }
    else if (m.t === 'wgv') { net.phase = 'playing'; bgm('game'); wgoOnView(m.v); }
    else if (m.t === 'wgerr') wgoFlash(m.err);
    else if (m.t === 'lobby') {
      net.players = m.players;
      if (m.settings) net.settings = m.settings;
      net.phase = 'lobby';
      ol = null;
      lobbyScreen();
    } else if (m.t === 'start') {
      net.phase = 'playing';
      bgm('game');
      runPokerOnline(m.dealt, m);
    } else if (m.t === 'progress') {
      if (ol) { ol.done = new Set(m.done); olRefresh(); }
    } else if (m.t === 'intro') olIntro(m);
    else if (m.t === 'cd') hxCountdown();
    else if (m.t === 'final') olFinal(m);
    else if (m.t === 'result') olResult(m);
  }

  /* ---------- HIT, STAY ---------- */
  function hsFlash(msg) {
    HSUI.setStatus(msg);
    clearTimeout(hsFlashT);
    hsFlashT = setTimeout(() => HSUI.setStatus(''), 2500);
  }

  // 온라인: 화면이 없으면 띄우고, 있으면 상태만 갱신
  function hsEnsure(view) {
    if (hsMounted) return HSUI.update(view);
    bgm('game');
    stopTicker();
    hsMounted = true;
    const host = net.role === 'host';
    HSUI.mount({
      view,
      el: $app,
      send: host ? (a) => hsHostAct('h', a) : (a) => send(net.hostConn, { t: 'hsact', a }),
      onExit: net.settings.kind === 'tournament' ? () => { netReset(); home(); } : host ? hsBackLobby : () => {
        if (net.hsOver) { net.phase = 'lobby'; lobbyScreen(); } else { netReset(); home(); }
      },
      onReplay: host && net.settings.kind !== 'tournament' ? hsHostStart : null,
      replayHint: '방장이 다시 시작하기를 기다리는 중…',
    });
  }

  function hsPush() {
    const h = net.hs;
    if (!h || net.role !== 'host') return;
    Object.entries(net.conns).forEach(([gid, c]) => send(c, { t: 'hsv', v: HS.view(h.G, gid) }));
    hsEnsure(HS.view(h.G, 'h'));
  }

  function hsHostAct(id, action) {
    const rd = net.game && net.game.hsr && !net.game.finished ? net.game.hsr : null; // 토너먼트 한 판
    const h = rd || net.hs;
    if (net.role !== 'host' || (!rd && net.phase !== 'hs') || !h) return;
    if (rd && rd.ending) return;
    const r = HS.act(h.G, id, action);
    if (!r.ok) {
      if (id === 'h') hsFlash(r.err);
      else if (net.conns[id]) send(net.conns[id], { t: 'hserr', err: r.err });
      return;
    }
    if (rd) hsRoundPush(); else hsPush();
  }

  function hsHostStart() {
    if (net.role !== 'host' || net.settings.kind !== 'hitstay' || net.players.length < 2) return;
    if (net.phase === 'lobby' && !net.players.every((p) => p.id === 'h' || p.ai || p.ready)) return;
    bgm('game');
    if (net.hs && net.hs.driver) net.hs.driver.stop();
    net.phase = 'hs';
    hsMounted = false;
    const G = HS.create({ mode: net.settings.hsMode, players: net.players.map((p) => ({ id: p.id, name: p.name, ai: !!p.ai, level: p.level || 'mid' })) });
    HS.startRound(G);
    net.hs = { G, driver: HS.drive(G, hsPush) };
    hsPush();
  }

  function hsBackLobby() {
    if (net.role !== 'host') return;
    if (net.hs && net.hs.driver) net.hs.driver.stop();
    net.hs = null;
    net.phase = 'lobby';
    net.players.forEach((p) => { p.ready = false; });
    addChat({ sys: true, text: '대기실로 돌아왔어요' });
    broadcastLobby();
  }

  // 혼자 연습
  function hsSoloScreen() {
    bgm('menu');
    hsCfg.n = Math.min(5, Math.max(1, hsCfg.n));
    const seg = (items, cur, act) => `<div class="seg">${items.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" data-act="${act}" data-v="${v}">${l}</button>`).join('')}</div>`;
    show(`
      <h2>HIT, STAY 혼자 연습</h2>
      <div class="card-box">
        <label class="field">모드</label>
        ${seg(Object.entries(HS.MODES).map(([k, m]) => [k, `${m.name} (칩 ${m.chips})`]), hsCfg.mode, 'hsSoloMode')}
        <label class="field">AI 수</label>
        ${seg([1, 2, 3, 4, 5].map((n) => [n, `${n}명`]), hsCfg.n, 'hsSoloN')}
        <h3>AI 난이도 (하 · 중 · 상)</h3>
        <div class="list">${hsCfg.ai.slice(0, hsCfg.n).map((a, i) => `<div class="row"><span class="nm">${esc(a.name)}</span>${lvBtns('hsSoloLv', i, a.level)}</div>`).join('')}</div>
        <button class="btn" data-act="hsSoloGo">시작하기</button>
      </div>
      <details class="card-box hs-rules"><summary>규칙 요약</summary>
        <p>매 라운드 기본 베팅을 내고 주사위로 <b>한계 숫자</b>(5~12)가 정해져요. 카드 3장을 받아 1장만 공개하고, 베팅 → HIT/STAY → 베팅 후 합이 한계를 넘지 않는 가장 큰 사람이 팟을 가져가요. -1 카드는 합을 줄여요. 칩이 0이 되면 탈락, 마지막 1명이 우승이에요.</p>
      </details>
      <button class="btn secondary" data-act="home">돌아가기</button>
    `);
  }

  function hsSoloStart() {
    bgm('game');
    hsSoloStop();
    const players = [{ id: 'me', name: cleanName((setup.name || '').trim() || '나'), ai: false }]
      .concat(hsCfg.ai.slice(0, hsCfg.n).map((a, i) => ({ id: 'a' + i, name: a.name, ai: true, level: a.level || 'mid' })));
    const G = HS.create({ mode: hsCfg.mode, players });
    HS.startRound(G);
    stopTicker();
    const push = () => HSUI.update(HS.view(G, 'me'));
    hsSolo = { G, driver: HS.drive(G, push) };
    hsMounted = true;
    HSUI.mount({
      view: HS.view(G, 'me'),
      el: $app,
      send: (a) => { const r = HS.act(G, 'me', a); if (!r.ok) hsFlash(r.err); push(); },
      onExit: hsSoloScreen,
      onReplay: hsSoloStart,
    });
  }

  /* ---------- 온라인 1:1 대결 (그라데이션) ---------- */
  // 방장 브라우저가 규칙을 판정하고(GradDuel), 각자에게는 "그 사람이 봐도 되는 정보"만 보낸다.
  const DUEL_LV = { low: 'easy', mid: 'normal', high: 'hard' };

  const duelEng = () => (net.game && net.game.curGame === 'colorlink' ? CLDuel : GradDuel);

  function duelBegin(g) {
    const pl = g.alive.map((id) => g.players.find((p) => p.id === id));
    const mk = (p) => ({ id: p.id, name: p.name, ai: !!p.ai, level: DUEL_LV[p.level] || 'normal' });
    g.finished = false;
    g.subs = {};
    g.hard = Infinity;
    g.duel = duelEng().create(mk(pl[0]), mk(pl[1]), Date.now());
    gdo = null;
    duelPush();
    g.duelTimer = setInterval(duelTick, 250);
  }

  function duelPush() {
    const g = net.game;
    if (!g || !g.duel) return;
    const now = Date.now();
    Object.entries(net.conns).forEach(([id, c]) => send(c, { t: 'gdv', v: duelEng().view(g.duel, id, now) }));
    gdoOnView(duelEng().view(g.duel, 'h', now));
  }

  function duelTick() {
    const g = net.game;
    if (!g || !g.duel || g.finished) return;
    const D = g.duel;
    [D.side.a, D.side.b].forEach((p) => { if (!p.ai && p.id !== 'h' && !net.conns[p.id]) duelEng().forfeit(D, p.id); }); // 연결이 끊기면 기권패
    const changed = duelEng().tick(D, Date.now());
    if (D.over) return duelConclude(g); // 끝난 대결은 화면을 다시 그리지 않고 바로 결과로
    if (changed) duelPush();
  }

  function duelConclude(g) {
    if (g.duelTimer) clearInterval(g.duelTimer);
    g.duelTimer = null;
    const sm = duelEng().summary(g.duel);
    const nameOf = (id) => (g.players.find((p) => p.id === id) || {}).name;
    hostConclude([sm.winnerId, sm.loserId].map((id, i) => ({ id, name: nameOf(id), rank: i + 1 })), { duel: sm });
  }

  function duelAct(id, a) {
    const g = net.game;
    if (!g || !g.duel || g.finished) return;
    const r = duelEng().act(g.duel, id, a, Date.now());
    if (!r.ok) {
      if (id === 'h') gdoFlash(r.err);
      else if (net.conns[id]) send(net.conns[id], { t: 'gderr', err: r.err });
      return;
    }
    if (g.duel.over) return duelConclude(g);
    duelPush();
  }

  function duelResultBody(m) {
    const d = m.duel;
    const nm = (id) => esc((m.results.find((r) => r.id === id) || {}).name || '');
    const w = d.winnerId, l = d.loserId;
    if (d.game === 'colorlink') return `<div class="card-box hist"><h3>대결 기록</h3><p>판: ${esc(d.map)}</p><p>${esc(d.reason)}</p></div>`;
    const hist = d.history.length
      ? d.history.map((h) => `<p>R${h.round} · ${nm(w)} <b>${h[w]}</b> vs <b>${h[l]}</b> ${nm(l)} · ${h.winner ? nm(h.winner) + ' 1점' : '무승부'}</p>`).join('')
      : '<p class="muted">기록 없음</p>';
    return `<div class="card-box hist"><h3>대결 기록</h3>${hist}${d.forfeit ? `<p class="muted">${nm(d.forfeit)}님의 연결이 끊겨 기권패 처리됐어요.</p>` : ''}</div>`;
  }

  /* --- 화면 --- */
  const gdoSend = (a) => (net.role === 'host' ? duelAct('h', a) : send(net.hostConn, { t: 'gdact', a }));
  const gdoLeft = () => Math.max(0, gdo.v.left - (Date.now() - gdo.at));

  function gdoOnView(v) {
    if (v.phase === 'done') return; // 결과 화면이 곧 뜬다
    if (v.kind === 'colorlink') return cloOnView(v);
    const prev = gdo;
    const fresh = !prev || prev.games !== v.games || (prev.phase !== 'arrange' && v.phase === 'arrange');
    gdo = prev || { myArr: [], selBin: null, flash: '' };
    if (fresh) { gdo.myArr = []; gdo.selBin = null; }
    if (!v.myTurn || (gdo.selBin !== null && v.myUsed && v.myUsed[gdo.selBin])) gdo.selBin = null;
    const phaseChanged = !prev || prev.phase !== v.phase;
    gdo.v = v;
    gdo.at = Date.now();
    gdo.games = v.games;
    gdo.phase = v.phase;
    if (!prev) { stopTicker(); ticker = setInterval(gdoTick, 250); }
    gdoRender();
    if (phaseChanged) window.scrollTo(0, 0);
  }

  /* ---------- 온라인 1:1 대결 (컬러 링크) 화면 ---------- */
  // 판·말은 모두 공개 정보. 증명 경로는 증명하는 사람이 화면에서 그리고, "증명 완료"를 누를 때만 방장에게 보낸다.
  function cloSt() {
    const v = gdo.v;
    if (!gdo.board || gdo.boardId !== v.mapId) { gdo.board = ColorLink.makeBoard(v.mapId); gdo.boardId = v.mapId; }
    return { cells: v.cells, counts: v.counts, board: gdo.board };
  }

  function cloOnView(v) {
    const prev = gdo && gdo.v && gdo.v.kind === 'colorlink' ? gdo : null;
    const was = prev ? prev.v : null;
    gdo = prev || { pending: [], selColor: null, msg: '', proof: { paths: {}, sel: null }, flash: '', dragging: false, dragLast: -1 };
    if (!was || was.moves !== v.moves || was.phase !== v.phase || !v.myTurn) { gdo.pending = []; gdo.selColor = null; }
    if (!was || (was.phase !== 'proof' && v.phase === 'proof')) { gdo.proof = { paths: {}, sel: null }; gdo.msg = ''; gdo.liveSent = ''; }
    const phaseChanged = !was || was.phase !== v.phase;
    gdo.v = v;
    gdo.at = Date.now();
    gdo.phase = v.phase;
    if (!prev) {
      stopTicker();
      ticker = setInterval(gdoTick, 250);
      clProofHandlers.down = (e, idx) => {
        if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.v.iProve || gdo.v.phase !== 'proof') return;
        gdo.dragging = e.pointerType === 'mouse';
        gdo.dragLast = idx;
        cloProofTap(idx, false);
      };
      clProofHandlers.move = (e, idx) => {
        if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.dragging || idx === gdo.dragLast || gdo.v.phase !== 'proof') return;
        gdo.dragLast = idx;
        cloProofTap(idx, true);
      };
      clProofHandlers.up = () => { if (gdo) { gdo.dragging = false; gdo.dragLast = -1; } };
    }
    cloRender();
    if (phaseChanged) window.scrollTo(0, 0);
  }

  function cloTick() {
    const v = gdo.v, sec = Math.ceil(gdoLeft() / 1000);
    const t = document.getElementById('timer');
    if (t) {
      t.textContent = v.phase === 'proof' ? fmtTime(sec) : sec;
      t.classList.toggle('low', sec <= (v.phase === 'proof' ? 15 : 10));
    }
  }

  function cloBoardSvg(mode, paths) {
    const v = gdo.v, St = cloSt(), B = St.board, CLN = ColorLink;
    const CELL = Math.min(64, Math.floor(600 / Math.max(B.R, B.C))), PADD = 10;
    const W = B.C * CELL + PADD * 2, H = B.R * CELL + PADD * 2;
    const X = (i) => PADD + (i % B.C) * CELL + CELL / 2, Y = (i) => PADD + Math.floor(i / B.C) * CELL + CELL / 2;
    const letterFill = (c) => (CL_DARK_TEXT.includes(c) ? '#14161c' : '#fff');
    let s = `<svg class="board" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" rx="10" fill="#2b2358"/>${clDefs()}`;
    for (let i = 0; i < B.N; i++) {
      if (!B.mask[i]) continue;
      const attr = mode === 'place' ? `data-act="cloCell" data-i="${i}"` : mode === 'proof' ? `data-cl-proof data-i="${i}"` : '';
      s += `<rect x="${PADD + (i % B.C) * CELL}" y="${PADD + Math.floor(i / B.C) * CELL}" width="${CELL}" height="${CELL}" fill="#cfd3da" stroke="#8b919d" ${attr}/>`;
    }
    if (paths) {
      const pcs = CLN.piecesOf(St);
      Object.keys(paths).forEach((c) => {
        const p = paths[c];
        if (!p || p.length < 2) return;
        const pts = p.map((i) => `${X(i)},${Y(i)}`).join(' ');
        s += `<polyline points="${pts}" fill="none" stroke="${CL_COLORS[c]}" stroke-width="${CELL * 0.3}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.85" pointer-events="none"/>`;
        if (mode === 'result') s += `<polyline points="${pts}" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="clflow" pointer-events="none"/>`;
        const end = p[p.length - 1];
        if (pcs[c].length === 1 && p.length > 1 && St.cells[end] === -1) s += `<circle cx="${X(end)}" cy="${Y(end)}" r="${CELL * 0.3}" fill="none" stroke="${CL_COLORS[c]}" stroke-width="3" stroke-dasharray="4 3" pointer-events="none"/><text x="${X(end)}" y="${Y(end) + 4}" text-anchor="middle" font-size="${CELL * 0.3}" font-weight="800" fill="${CL_COLORS[c]}" pointer-events="none">${CLN.LETTERS[c]}</text>`;
      });
    }
    for (let i = 0; i < B.N; i++) {
      const c = St.cells[i];
      if (c < 0) continue;
      const ring = v.flash.includes(i) ? `<circle cx="${X(i)}" cy="${Y(i)}" r="${CELL * 0.46}" fill="none" stroke="#fff" stroke-width="3" class="clpulse" pointer-events="none"/>` : '';
      s += `${ring}<circle cx="${X(i)}" cy="${Y(i)}" r="${CELL * 0.36}" fill="url(#clb${c})" stroke="rgba(0,0,0,0.25)" stroke-width="1" pointer-events="none"/><text x="${X(i)}" y="${Y(i) + CELL * 0.12}" text-anchor="middle" font-size="${CELL * 0.36}" font-weight="800" fill="${letterFill(c)}" pointer-events="none">${CLN.LETTERS[c]}</text>`;
    }
    gdo.pending.forEach((p) => {
      s += `<circle cx="${X(p.cell)}" cy="${Y(p.cell)}" r="${CELL * 0.36}" fill="url(#clb${p.color})" fill-opacity="0.8" stroke="#fff" stroke-width="2.5" stroke-dasharray="5 3" pointer-events="none"/><text x="${X(p.cell)}" y="${Y(p.cell) + CELL * 0.12}" text-anchor="middle" font-size="${CELL * 0.36}" font-weight="800" fill="${letterFill(p.color)}" pointer-events="none">${CLN.LETTERS[p.color]}</text>`;
    });
    if (mode === 'proof' && gdo.proof.sel !== null) {
      const p = gdo.proof.paths[gdo.proof.sel];
      if (p && p.length) s += `<circle cx="${X(p[p.length - 1])}" cy="${Y(p[p.length - 1])}" r="${CELL * 0.14}" fill="#fff" pointer-events="none"/>`;
    }
    return s + '</svg>';
  }

  function cloPalette(selectable) {
    const v = gdo.v;
    return `<div class="clpal">${ColorLink.LETTERS.split('').map((L, c) => {
      const left = ColorLink.CFG.PER_COLOR - v.counts[c] - gdo.pending.filter((p) => p.color === c).length;
      const dis = !selectable || left <= 0;
      return `<button class="clchip ${gdo.selColor === c ? 'sel' : ''}" style="--c:${CL_COLORS[c]};color:${CL_DARK_TEXT.includes(c) ? '#14161c' : '#fff'}" data-act="cloColor" data-v="${c}" ${dis ? 'disabled' : ''}>${L}<small>×${Math.max(0, left)}</small></button>`;
    }).join('')}</div>`;
  }

  function cloProofComplete(c) {
    const p = gdo.proof.paths[c];
    if (!p || p.length < ColorLink.CFG.MIN_LEN) return false;
    const St = cloSt(), pieces = ColorLink.piecesOf(St)[c];
    if (pieces.length === 2) return St.cells[p[p.length - 1]] === c && p[p.length - 1] !== p[0];
    return true;
  }

  function cloProofTap(i, fromDrag) {
    const St = cloSt(), proof = gdo.proof, board = St.board;
    gdo.msg = '';
    const c0 = St.cells[i];
    const sel = proof.sel;
    if (c0 >= 0 && c0 !== sel) {
      proof.sel = c0;
      if (!(proof.paths[c0] && proof.paths[c0].length)) proof.paths[c0] = [i];
      return cloRender();
    }
    if (sel === null) { gdo.msg = '먼저 색을 고르거나 말을 누르세요'; return cloRender(); }
    let path = proof.paths[sel] || [];
    if (!path.length) {
      if (c0 === sel) proof.paths[sel] = [i];
      else gdo.msg = '이 색의 말에서 시작하세요';
      return cloRender();
    }
    const idx = path.indexOf(i);
    if (idx >= 0) {
      if (fromDrag) return;
      path = idx === path.length - 1 ? path.slice(0, -1) : path.slice(0, idx + 1);
      proof.paths[sel] = path;
      return cloRender();
    }
    const lastCell = path[path.length - 1];
    if (!board.adj[lastCell].includes(i)) { if (!fromDrag) { gdo.msg = '바로 옆 칸으로만 이을 수 있어요'; cloRender(); } return; }
    if (path.length > 1 && St.cells[lastCell] === sel) { gdo.msg = '이미 연결됐어요. 마지막 칸을 눌러 되돌리세요'; return cloRender(); }
    for (const k of Object.keys(proof.paths)) {
      if (+k !== sel && proof.paths[k].includes(i)) { gdo.msg = `${ColorLink.LETTERS[+k]} 경로와 겹쳐요`; return cloRender(); }
    }
    proof.paths[sel] = path.concat(i);
    cloRender();
  }

  function cloRender() {
    const v = gdo.v, CLN = ColorLink, CFG = CLN.CFG;
    if (v.phase === 'proof' && v.iProve) { // 그리는 경로를 상대 화면에도 실시간으로 보낸다
      const j = JSON.stringify(gdo.proof.paths);
      if (j !== gdo.liveSent) { gdo.liveSent = j; gdoSend({ type: 'proofProgress', paths: gdo.proof.paths }); }
    }
    const me = esc(v.names.me), op = esc(v.names.opp);
    const sec = Math.ceil(gdoLeft() / 1000);
    const St = cloSt();
    const bn = esc(gdo.board.name);
    const note = [gdo.flash, gdo.msg].filter(Boolean).map((t) => `<div class="notice">${esc(t)}</div>`).join('');
    const declName = v.declarer === 'me' ? me : op;
    const tm = (low, t) => `<div class="timer ${low ? 'low' : ''}" id="timer">${t}</div>`;
    const spec = v.spectator ? '<p class="muted center">관전 중</p>' : '';

    if (v.phase === 'place') {
      const mine = v.myTurn, need = v.need;
      const myT = v.turnIsMe;
      $app.innerHTML = `${clHead({ name: me, act: myT, status: myT ? '배치 중' : '' }, { name: op, act: !myT, status: myT ? '' : '배치 중' }, `${mine ? '내 차례' : (myT ? me : op) + ' 차례'} · ${bn}`, tm(sec <= 10, sec))}
        <p class="sub">${mine ? `서로 다른 색의 말 <b>${need}개</b>를 배치하세요` : v.spectator ? '두 사람의 대결을 지켜보는 중' : `${op} 생각 중…`}</p>
        ${note}${spec}
        <div class="clplay">${cloBoardSvg(mine ? 'place' : null)}
          ${v.spectator ? '' : `<div class="clside"><div class="clsidehd"><span>남은 말</span><span>배치 <b>${gdo.pending.length} / ${need}</b></span></div>
            ${cloPalette(mine)}
            <div class="seg"><button data-act="cloUndo" ${mine && gdo.pending.length ? '' : 'disabled'}>초기화</button><button class="primary" data-act="cloConfirm" ${mine && gdo.pending.length === need ? '' : 'disabled'}>배치 확정</button></div>
            <button class="btn danger" data-act="cloDecl" ${mine && v.moves > 0 ? '' : 'disabled'}>불가능 선언</button>
            <p class="muted">연결이 불가능해 보이면 말을 놓는 대신 선언하세요. 선언하면 상대가 ${CFG.PROOF_SEC}초 안에 증명해야 해요.</p></div>`}</div>`;
    } else if (v.phase === 'proof') {
      const proverMe = v.proverIsMe;
      const head = clHead({ name: me, act: proverMe, status: proverMe ? '증명 중' : '선언' }, { name: op, act: !proverMe, status: proverMe ? '선언' : '증명 중' }, `${declName}: 불가능 선언! · ${bn}`, tm(sec <= 15, fmtTime(sec)));
      if (v.iProve) {
        const pres = CLN.piecesOf(St).map((p, c) => (p.length ? c : -1)).filter((c) => c >= 0);
        const doneN = pres.filter(cloProofComplete).length;
        const chips = pres.map((c) => {
          const p = gdo.proof.paths[c] || [];
          return `<button class="clchip ${gdo.proof.sel === c ? 'sel' : ''}" style="--c:${CL_COLORS[c]};color:${CL_DARK_TEXT.includes(c) ? '#14161c' : '#fff'}" data-act="cloProofColor" data-v="${c}">${CLN.LETTERS[c]}<small>${cloProofComplete(c) ? '✓' : p.length}</small></button>`;
        }).join('');
        $app.innerHTML = `${head}
          <p class="sub">모든 색을 이어 증명하세요 · 연결 완료 ${doneN}/${pres.length}</p>
          ${note}
          <div class="clplay">${cloBoardSvg('proof', gdo.proof.paths)}
            <div class="clside"><div class="clsidehd"><span>색을 눌러 이어요</span><span>${doneN}/${pres.length}</span></div>
              <div class="clpal">${chips}</div>
              <p class="muted">말을 누르고 이웃 칸을 차례로 누르세요(마우스는 드래그). 마지막 칸을 누르면 한 칸 되돌려요. 말이 하나뿐인 색은 ${CFG.MIN_LEN}칸 이상 이으면 끝칸이 가상의 짝이에요.</p>
              <div class="seg"><button data-act="cloProofDel" ${gdo.proof.sel !== null ? '' : 'disabled'}>선택 경로 삭제</button><button data-act="cloProofReset">전체 초기화</button></div>
              <button class="btn" data-act="cloProofDone" ${doneN === pres.length && pres.length ? '' : 'disabled'}>증명 완료</button>
              <button class="btn danger" data-act="cloProofGiveUp">기권 (증명 포기)</button></div></div>`;
      } else {
        $app.innerHTML = `${head}
          <p class="sub">${v.spectator ? `${proverMe ? me : op}이(가) 연결을 증명하는 중…` : `${op}이(가) 연결 경로를 증명하는 중…`}</p>${spec}
          <div class="clplay">${cloBoardSvg(null, v.live)}</div>`;
      }
    } else if (v.phase === 'result') {
      const head = v.spectator ? `${v.winner === 'me' ? me : op} 승리` : v.winner === 'me' ? '승리!' : '패배';
      $app.innerHTML = `${clHead({ name: me, act: v.winner === 'me', status: '' }, { name: op, act: v.winner === 'opp', status: '' }, bn, '')}
        <h2 class="center ${v.winner === 'opp' && !v.spectator ? 'boom' : ''}">${head}</h2>
        <p class="sub">${esc(v.reason)}</p>
        <div class="clplay">${cloBoardSvg('result', v.resultPaths)}</div>
        <p class="muted center">잠시 후 결과 화면으로 넘어가요.</p>`;
    }
  }

  function gdoFlash(msg) {
    if (!gdo) return;
    gdo.flash = msg;
    gdoRender();
    clearTimeout(gdo.flashT);
    gdo.flashT = setTimeout(() => { if (gdo) { gdo.flash = ''; gdoRender(); } }, 2500);
  }

  function gdoTick() {
    if (!gdo) return;
    if (gdo.v.kind === 'colorlink') return cloTick();
    const v = gdo.v, sec = Math.ceil(gdoLeft() / 1000);
    const t = document.getElementById('timer');
    if (t) {
      t.textContent = v.phase === 'arrange' ? fmtTime(sec) : sec;
      t.classList.toggle('low', v.phase === 'arrange' ? sec <= 30 : sec <= 10);
    }
    // 배치 시간이 끝났는데 아직 안 냈다면, 놓은 데까지 유효하게 채워서 낸다
    if (v.phase === 'arrange' && !v.spectator && !v.arranged.me && gdoLeft() <= 0 && !gdo.autoSent) {
      gdo.autoSent = true;
      const arr = !Gradation.validate(gdo.myArr) ? gdo.myArr : Gradation.completePrefix(gdo.myArr) || Gradation.randomArrangement();
      gdoSend({ type: 'arrange', arr });
    }
    if (v.phase !== 'arrange') gdo.autoSent = false;
  }

  function gdoRender() {
    if (!gdo) return;
    if (gdo.v.kind === 'colorlink') return cloRender();
    const v = gdo.v, GE = Gradation, V = GradView;
    const me = esc(v.names.me), op = esc(v.names.opp);
    const sec = Math.ceil(gdoLeft() / 1000);
    const flash = gdo.flash ? `<p class="notice">${esc(gdo.flash)}</p>` : '';
    const pillsDone = `<div class="seg" style="gap:6px"><span class="pill ${v.arranged.me ? 'ok' : ''}">${me} ${v.arranged.me ? '✓' : '…'}</span><span class="pill ${v.arranged.opp ? 'ok' : ''}">${op} ${v.arranged.opp ? '✓' : '…'}</span></div>`;

    if (v.phase === 'arrange') {
      if (v.spectator) {
        $app.innerHTML = `<div class="topbar"><span class="pill">그라데이션</span><span class="pill warn">관전 중</span></div>
          <div class="card-box center"><div class="big-emoji">👀</div><p class="sub">${me} · ${op} 두 사람이 숫자를 배치하는 중…</p>${pillsDone}</div>`;
        return;
      }
      const a = gdo.myArr, done = v.arranged.me;
      const cnt = Array(10).fill(2);
      a.forEach((d) => cnt[d]--);
      const total = a.reduce((x, y) => x + y, 0);
      const last = a.length ? a[a.length - 1] : 0;
      const err = a.length === 7 ? GE.validate(a) : null;
      const bins = [...Array(7)].map((_, i) => V.bin({ level: GE.LEVEL[i], value: i < a.length ? a[i] : null, open: i < a.length })).join('');
      const digits = [...Array(10).keys()].map((d) => `<button data-act="gdoDigit" data-v="${d}" ${done || cnt[d] === 0 || a.length >= 7 || d < last ? 'disabled' : ''}>${d}<small>×${cnt[d]}</small></button>`).join('');
      $app.innerHTML = `
        <div class="topbar"><span class="pill">그라데이션 · ${me} vs ${op}</span><span class="pill">숫자 배치</span></div>
        <div class="timer ${sec <= 30 ? 'low' : ''}" id="timer">${fmtTime(sec)}</div>
        <div class="card-box"><div class="gbins">${bins}</div>
          <div class="gsum ${total > 30 ? 'bad' : ''}">합계 ${total} / 30</div>
          <p class="muted center">${done ? '배치를 냈어요. 상대를 기다리는 중…' : `남은 큐브 ${20 - a.length}개 · 왼쪽→오른쪽 오름차순으로 놓아요${err ? `<br><b style="color:#ff6b6b">${err}</b>` : ''}`}</p></div>
        ${done ? pillsDone : `<div class="gnums">${digits}</div>
        <div class="seg"><button data-act="gdoUndo">되돌리기</button><button data-act="gdoReset">배치 초기화</button><button data-act="gdoAuto">자동 배치</button></div>
        <button class="btn" data-act="gdoDone" ${a.length === 7 && !err ? '' : 'disabled'}>배치 완료</button>`}
        ${flash}`;
      return;
    }

    // 대결 / 공개 / 재대결
    const rec = v.rec, lvl = GE.LEVEL;
    let oppSlot, meSlot;
    if (rec) {
      oppSlot = `<div class="gslot">${V.bin({ level: lvl[rec.oppBin], value: rec.opp, open: true, big: true, win: rec.winner === 'opp', lose: rec.winner === 'me' })}<small>${op}</small></div>`;
      meSlot = `<div class="gslot">${V.bin({ level: lvl[rec.myBin], value: rec.my, open: true, big: true, win: rec.winner === 'me', lose: rec.winner === 'opp' })}<small>${me}</small></div>`;
    } else {
      oppSlot = v.pending.opp !== null ? `<div class="gslot">${V.bin({ level: v.pending.opp, big: true })}<small>${op} 제출</small></div>` : V.emptySlot(op);
      meSlot = v.pending.me !== null ? `<div class="gslot">${V.bin({ level: v.pending.me, big: true })}<small>${me} 제출</small></div>` : V.emptySlot(me);
    }
    const oppBins = v.oppVisible.map((vis, i) => V.bin({ level: lvl[i], used: !vis })).join('');
    const mine = v.spectator ? '' : [...Array(7)].map((_, i) => V.bin({ tag: 'button', level: lvl[i], value: v.myArr[i], open: true, used: v.myUsed[i], selected: gdo.selBin === i, attrs: `data-act="gdoBin" data-i="${i}" ${!v.myTurn || v.myUsed[i] ? 'disabled' : ''}` })).join('');
    let note;
    if (v.phase === 'rematch') note = '동점! 잠시 후 숫자를 다시 배치해 재대결합니다.';
    else if (rec) note = rec.winner === 'me' ? (v.spectator ? `${me}이(가) 이겼어요! +1점` : '내가 이겼어요! +1점') : rec.winner === 'opp' ? (v.spectator ? `${op}이(가) 이겼어요! +1점` : '상대가 이겼어요. +1점') : '무승부 – 점수 없음';
    else if (v.spectator) note = '대결을 지켜보는 중';
    else if (v.myTurn) note = v.iLead ? '먼저 낼 통을 고르세요. 상대에게는 색만 보여요.' : '상대가 낸 통의 색을 보고 내 통을 고르세요.';
    else note = v.pending.me !== null ? '상대가 통을 고르는 중…' : '상대가 먼저 통을 고르는 중…';
    const hist = v.history.length
      ? v.history.map((h) => `<p>R${h.round} · ${me} <b>${h.my}</b> vs <b>${h.opp}</b> ${op} · ${h.winner === 'me' ? me + ' 1점' : h.winner === 'opp' ? op + ' 1점' : '무승부'}</p>`).join('')
      : '<p class="muted">아직 없음</p>';
    const roundShown = Math.min(v.round + (rec ? 0 : 1), v.rounds);
    $app.innerHTML = `
      <div class="topbar"><span class="pill">라운드 ${roundShown}/${v.rounds}</span><span class="pill">${v.iLead ? '선공: ' + me : '선공: ' + op}</span><span class="pill">${me} ${v.score.me} : ${v.score.opp} ${op}</span>${v.spectator ? '<span class="pill warn">관전 중</span>' : ''}</div>
      <div class="card-box"><p class="muted center">${op}의 남은 통</p><div class="gbins">${oppBins}</div></div>
      <div class="duel">${oppSlot}${meSlot}</div>
      ${v.phase === 'play' && v.myTurn ? `<div class="timer ${sec <= 10 ? 'low' : ''}" id="timer">${sec}</div>` : ''}
      <p class="sub">${note}</p>
      ${flash}
      ${v.spectator ? '' : `<div class="card-box"><p class="muted center">내 통 (숫자는 나만 보여요)</p><div class="gbins">${mine}</div></div>
      <button class="btn" data-act="gdoSubmit" ${v.myTurn && gdo.selBin !== null ? '' : 'disabled'}>선택한 통 제출</button>`}
      <div class="card-box hist"><h3>라운드 기록</h3>${hist}</div>`;
  }

  /* ---------- 토너먼트의 한 판: HIT, STAY ---------- */
  // 칩 게임을 하다가, 이번 판 탈락 인원만큼 칩이 0이 되면(또는 ${HS_ROUND_CAP}핸드가 지나면) 칩 순으로 순위를 매긴다.
  function hsRoundBegin(g) {
    g.finished = false;
    g.subs = {};
    g.hard = Infinity;
    const pl = g.alive.map((id) => g.players.find((p) => p.id === id));
    const G = HS.create({ mode: 'quick', players: pl.map((p) => ({ id: p.id, name: p.name, ai: !!p.ai, level: p.level || 'mid' })) });
    HS.startRound(G);
    g.hsr = { G, drop: Core.dropCount(g.alive.length, g.total - g.round + 1), ending: false };
    g.hsr.driver = HS.drive(G, hsRoundPush);
    hsMounted = false;
    hsRoundPush();
  }

  function hsRoundPush() {
    const g = net.game;
    if (!g || !g.hsr || g.finished) return;
    const G = g.hsr.G;
    const inRound = (id) => G.players.some((p) => p.id === id);
    Object.entries(net.conns).forEach(([id, c]) => send(c, inRound(id) ? { t: 'hsv', v: HS.view(G, id) } : { t: 'hsspec', v: HS.view(G, '') }));
    if (inRound('h')) hsEnsure(HS.view(G, 'h')); else hsSpecRender(HS.view(G, ''));
    if (g.hsr.ending || (G.phase !== 'roundEnd' && G.phase !== 'over')) return;
    const zero = G.players.filter((p) => p.chips <= 0).length;
    const left = G.players.filter((p) => p.chips > 0).length;
    if (G.phase === 'over' || zero >= g.hsr.drop || left <= 1 || G.round >= HS_ROUND_CAP) {
      g.hsr.ending = true;
      g.hsr.driver.stop(); // 다음 핸드로 넘어가지 않게 멈추고, 결과 화면을 보여 준 뒤 판을 마친다
      setTimeout(() => { if (net.game === g && g.hsr) hsRoundConclude(g); }, G.phase === 'over' ? 0 : Math.max(0, (G.endAt || 0) - Date.now()));
    }
  }

  function hsRoundConclude(g) {
    const G = g.hsr.G;
    const val = (p) => (p.chips > 0 ? 1e6 + p.chips : p.alive ? 5e5 : p.elimRound || 0);
    const order = G.players.slice().sort((a, b) => val(b) - val(a));
    const results = order.map((p, i) => ({ id: p.id, name: p.name, rank: i + 1 }));
    const chips = {};
    G.players.forEach((p) => { chips[p.id] = Math.max(0, p.chips); });
    g.hsr.driver.stop();
    g.hsr = null;
    hostConclude(results, { hsr: { hands: G.round, chips } });
  }

  function hsSpecRender(v) {
    const name = { init: '준비', reveal: '카드 공개', bet1: '1차 베팅', hitstay: 'HIT / STAY', bet2: '2차 베팅', showdown: '승부', roundEnd: '결과', over: '종료' }[v.phase] || '';
    const rows = v.players.map((p) => `<p>${esc(p.name)} · 칩 <b>${Math.max(0, p.chips)}</b></p>`).join('');
    show(`<div class="topbar"><span class="pill">HIT, STAY</span><span class="pill warn">관전 중</span></div>
      <div class="card-box center"><div class="big-emoji">👀</div><p class="sub">${v.round}번째 핸드 · ${name}</p></div>
      <div class="card-box hist"><h3>참가자 칩</h3>${rows}</div>`);
  }

  function hsResultBody(m) {
    return `<div class="card-box hist"><h3>HIT, STAY 결과</h3><p class="muted">${m.hsr.hands}핸드 진행 · 칩이 많은 순서로 순위를 정했어요.</p>${m.results.map((r) => `<p>${r.rank}위 ${esc(r.name)} · 칩 ${m.hsr.chips[r.id]}</p>`).join('')}</div>`;
  }

  /* ---------- 토너먼트의 한 판: 무거운 13 (온라인) ---------- */
  // 방장 브라우저가 판정(H13Online)하고, 각자에게는 "그 사람이 봐도 되는 정보"만 보낸다. 제출한 카드·칩은 순서가 공개될 때까지 비밀.
  function h13Begin(g) {
    const pl = g.alive.map((id) => g.players.find((p) => p.id === id));
    g.finished = false;
    g.subs = {};
    g.hard = Infinity;
    g.h13 = H13Online.create(pl.map((p) => ({ id: p.id, name: p.name, ai: !!p.ai })), Date.now());
    hvo = null;
    wgo = null;
    h13Push();
    g.h13Timer = setInterval(h13Tick, 250);
  }

  function h13Push() {
    const g = net.game;
    if (!g || !g.h13) return;
    const now = Date.now();
    Object.entries(net.conns).forEach(([id, c]) => send(c, { t: 'hvv', v: H13Online.view(g.h13, id, now) }));
    hvoOnView(H13Online.view(g.h13, 'h', now));
  }

  function h13Tick() {
    const g = net.game;
    if (!g || !g.h13 || g.finished) return;
    const D = g.h13;
    D.ids.forEach((id) => { if (id !== 'h' && !D.ai[id] && !net.conns[id]) H13Online.setAuto(D, id); }); // 연결이 끊기면 자동 행동
    const changed = H13Online.tick(D, Date.now());
    if (D.over) return h13Conclude(g);
    if (changed) h13Push();
  }

  function h13Conclude(g) {
    if (g.h13Timer) clearInterval(g.h13Timer);
    g.h13Timer = null;
    const sm = H13Online.summary(g.h13);
    const nameOf = (id) => (g.players.find((p) => p.id === id) || {}).name;
    g.h13 = null;
    hostConclude(sm.order.map((id, i) => ({ id, name: nameOf(id), rank: i + 1 })), { h13: { penalty: sm.penalty } });
  }

  function h13Act(id, a) {
    const g = net.game;
    if (!g || !g.h13 || g.finished) return;
    const r = H13Online.act(g.h13, id, a, Date.now());
    if (!r.ok) {
      if (id === 'h') hvoFlash(r.err);
      else if (net.conns[id]) send(net.conns[id], { t: 'hverr', err: r.err });
      return;
    }
    h13Push();
  }

  function h13ResultBody(m) {
    const rows = m.results.map((r) => `<p>${r.rank}위 ${esc(r.name)} · 벌점 ${m.h13.penalty[r.id]}</p>`).join('');
    return `<div class="card-box hist"><h3>무거운 13 결과</h3><p class="muted">14라운드 · 벌점이 적은 순서로 순위를 정했어요.</p>${rows}</div>`;
  }

  /* --- 화면 --- */
  const hvoSend = (a) => (net.role === 'host' ? h13Act('h', a) : send(net.hostConn, { t: 'hvact', a }));
  const hvoLeft = () => Math.max(0, hvo.v.left - (Date.now() - hvo.at));

  function hvoOnView(v) {
    if (v.phase === 'done') return; // 결과 화면이 곧 뜬다
    const prev = hvo;
    hvo = prev || { sel: { card: null, chip: null }, flash: '' };
    if (!prev || prev.v.phase !== 'submit' || v.phase !== 'submit' || prev.v.round !== v.round) hvo.sel = { card: null, chip: null };
    const phaseChanged = !prev || prev.v.phase !== v.phase;
    hvo.v = v;
    hvo.at = Date.now();
    if (!prev) { stopTicker(); ticker = setInterval(hvoTick, 250); }
    hvoRender();
    if (phaseChanged) window.scrollTo(0, 0);
  }

  function hvoFlash(msg) {
    if (!hvo) return;
    hvo.flash = msg;
    hvoRender();
    clearTimeout(hvo.flashT);
    hvo.flashT = setTimeout(() => { if (hvo) { hvo.flash = ''; hvoRender(); } }, 2500);
  }

  function hvoTick() {
    if (!hvo) return;
    const t = document.getElementById('timer');
    if (t) {
      const sec = Math.ceil(hvoLeft() / 1000);
      t.textContent = sec;
      t.classList.toggle('low', sec <= (hvo.v.phase === 'submit' ? 10 : 5));
      h13Bar(hvoLeft());
    }
  }

  function hvoRender() {
    if (!hvo) return;
    const v = hvo.v, H = Heavy13;
    const nmv = (id) => esc(v.names[id] || '');
    const m = {
      pre: 'hvo', roundText: `${Math.min(v.round + 1, v.rounds)}/${v.rounds}R (세트 ${v.set}/2)${v.spectator ? ' · 관전 중' : ''}`,
      spectator: v.spectator, peds: v.peds, order: v.order, nm: nmv, lead: v.lead, penalty: v.penalty, me: v.me, phase: v.phase === 'submit' ? 'submit' : 'place',
      left: hvoLeft(), feedHtml: '', extra: hvo.flash ? `<p class="notice">${esc(hvo.flash)}</p>` : '', seat: {},
    };
    const feedLine = (f) => {
      if (f.t === 'order') return `<b>라운드 ${f.round}</b> 공개 순서: ${f.ids.map(nmv).join(' → ')}`;
      if (f.t === 'pass') return `${nmv(f.id)} 패스`;
      return `${nmv(f.id)}: ${H.NAME[f.color]}에 ${f.value}${f.exploded ? ` → <b class="boom">폭발! 큐브 ${f.taken}개 가져가 벌점 +${f.taken}</b>` : ` (합 ${f.total})`}`;
    };
    m.feedHtml = v.feed.map((f) => `<p>${feedLine(f)}</p>`).join('');
    if (v.phase === 'submit') {
      m.total = 40000;
      m.hand = v.hand;
      m.sel = hvo.sel;
      m.done = !!(v.submitted && v.submitted[v.me]);
      v.order.forEach((id) => {
        m.seat[id] = id === v.me ? { card: hvo.sel.card, chip: hvo.sel.chip, status: '' } : { card: null, chip: null, status: v.submitted[id] ? '제출 완료' : '고르는 중' };
      });
    } else {
      m.total = 20000;
      const pl = v.place, cur = pl.cur;
      m.cur = cur;
      pl.rows.forEach((r) => {
        m.seat[r.id] = { card: r.card, chip: r.color || (r.chip === 'rainbow' ? 'rainbow' : r.chip), turn: r.status === 'turn', status: { done: '완료', turn: '차례', pass: '패스', wait: '대기' }[r.status] };
      });
    }
    $app.innerHTML = h13Html(m);
  }

  /* ---------- 토너먼트의 한 판: 벽바둑 (온라인, 2~3명) ---------- */
  // 방장 브라우저가 판정(WGOnline)하고, 모두에게 같은 판을 보낸다. 한 수(이동+벽)는 한 번에 보내서 판정한다.
  function wgBegin(g) {
    const pl = g.alive.map((id) => g.players.find((p) => p.id === id));
    g.finished = false;
    g.subs = {};
    g.hard = Infinity;
    g.wg = WGOnline.create(pl.map((p) => ({ id: p.id, name: p.name, ai: !!p.ai })), Date.now());
    wgo = null;
    wgPush();
    g.wgTimer = setInterval(wgTick, 250);
  }

  function wgPush() {
    const g = net.game;
    if (!g || !g.wg) return;
    const now = Date.now();
    Object.entries(net.conns).forEach(([id, c]) => send(c, { t: 'wgv', v: WGOnline.view(g.wg, id, now) }));
    wgoOnView(WGOnline.view(g.wg, 'h', now));
  }

  function wgTick() {
    const g = net.game;
    if (!g || !g.wg || g.finished) return;
    const D = g.wg;
    D.ids.forEach((id) => { if (id !== 'h' && !D.ai[id] && !net.conns[id]) WGOnline.setAuto(D, id); }); // 연결이 끊기면 자동으로 둔다
    const changed = WGOnline.tick(D, Date.now());
    if (D.over) return wgConclude(g);
    if (changed) wgPush();
  }

  function wgConclude(g) {
    if (g.wgTimer) clearInterval(g.wgTimer);
    g.wgTimer = null;
    const sm = WGOnline.summary(g.wg);
    const nameOf = (id) => (g.players.find((p) => p.id === id) || {}).name;
    g.wg = null;
    hostConclude(sm.order.map((id, i) => ({ id, name: nameOf(id), rank: i + 1 })), { wg: { score: sm.score, max: sm.max, single: sm.single } });
  }

  function wgAct(id, a) {
    const g = net.game;
    if (!g || !g.wg || g.finished) return;
    const r = WGOnline.act(g.wg, id, a, Date.now());
    if (!r.ok) {
      if (id === 'h') wgoFlash(r.err);
      else if (net.conns[id]) send(net.conns[id], { t: 'wgerr', err: r.err });
      return;
    }
    wgPush();
  }

  function wgResultBody(m) {
    const rows = m.results.map((r) => `<p>${r.rank}위 ${esc(r.name)} · ${m.wg.score[r.id]}칸 (최대 ${m.wg.max[r.id]})</p>`).join('');
    return `<div class="card-box hist"><h3>벽바둑 결과</h3><p class="muted">자기 말만 있는 구역의 칸 수가 점수예요.${m.wg.single ? '' : ' 더 이상 움직일 수 없어 끝났어요. (말이 섞인 구역은 점수 없음)'}</p>${rows}</div>`;
  }

  /* --- 화면 --- */
  const wgoSend = (a) => (net.role === 'host' ? wgAct('h', a) : send(net.hostConn, { t: 'wgact', a }));
  const wgoLeft = () => Math.max(0, wgo.v.left - (Date.now() - wgo.at));
  const wgoMine = () => !!wgo && !wgo.v.spectator && wgo.v.actor === wgo.v.me && (wgo.v.phase === 'place' || wgo.v.phase === 'play');

  function wgoOnView(v) {
    if (v.over) return; // 결과 화면이 곧 뜬다
    const prev = wgo;
    wgo = prev || { sel: null, mv: null, flash: '' };
    if (!prev || prev.v.actor !== v.actor || prev.v.seqIdx !== v.seqIdx || JSON.stringify(prev.v.last) !== JSON.stringify(v.last)) { wgo.sel = null; wgo.mv = null; }
    wgo.v = v;
    wgo.at = Date.now();
    if (!prev) { stopTicker(); ticker = setInterval(wgoTick, 250); }
    wgoRender();
    if (!prev) window.scrollTo(0, 0);
  }

  function wgoFlash(msg) {
    if (!wgo) return;
    wgo.flash = msg;
    wgoRender();
    clearTimeout(wgo.flashT);
    wgo.flashT = setTimeout(() => { if (wgo) { wgo.flash = ''; wgoRender(); } }, 2500);
  }

  function wgoTick() {
    if (!wgo) return;
    const t = document.getElementById('timer');
    if (t && wgoMine()) {
      const sec = Math.ceil(wgoLeft() / 1000);
      t.textContent = fmtTime(sec);
      t.classList.toggle('low', sec <= 15);
    }
  }

  function wgoRender() {
    if (!wgo) return;
    const v = wgo.v, WG = Wallgo;
    const W = { order: v.order, walls: new Set(v.walls), pieces: v.pieces.map((p) => ({ ...p })), breaks: { ...v.breaks }, phase: v.phase === 'place' ? 'place' : 'play', over: false };
    const COLORS = ['#e5484d', '#4c8dff', '#e8b93c'];
    const colorOf = (pid) => COLORS[v.order.indexOf(pid)];
    const nm = (id) => esc(v.names[id] || '');
    const mine = wgoMine();
    let sel = null, selMoves = [], moved = null, sub = 'select';
    if (mine && v.phase === 'play' && wgo.sel) {
      const p = W.pieces.find((q) => q.id === wgo.sel);
      if (p && wgo.mv) { WG.applyMove(W, p, wgo.mv); moved = p; sub = 'wall'; }
      else if (p) { sel = p; selMoves = WG.moves(W, p); }
    }
    const lastP = v.last && v.last.kind === 'turn' ? { r: v.last.to[0], c: v.last.to[1] } : null;
    const flash = v.last ? (v.last.kind === 'turn' ? { piece: lastP, wall: v.last.wall } : { piece: { r: v.last.r, c: v.last.c }, wall: null }) : null;
    const board = wgBoardSvg({ pre: 'wgo', W, interactive: mine, sub, sel, selMoves, moved, flash, colorOf });
    const pills = v.order.map((id) => `<span class="pill" style="border-left:6px solid ${colorOf(id)}">${nm(id)}${id === v.me ? ' (나)' : ''} ${v.phase !== 'place' ? v.scores[id] + '칸' : ''}${v.order.length === 3 ? ` · 부수기 ${v.breaks[id]}` : ''}</span>`).join('');
    let info;
    if (v.phase === 'ended') info = '게임 종료! 결과를 정리하는 중…';
    else if (v.phase === 'place') {
      const t = v.placeType === 'circle' ? '동그라미 ●' : '네모 ■';
      info = mine ? `내 말(${t})을 놓을 빈 칸을 누르세요` : `${nm(v.actor)}: ${t} 말을 놓는 중…`;
    } else if (!mine) info = v.spectator ? `${nm(v.actor)} 차례…` : `${nm(v.actor)} 차례… (기다리는 중)`;
    else if (sub === 'wall') info = '벽을 세울 면(노란 선)을 누르세요';
    else if (!sel) info = '움직일 내 말을 누르세요';
    else info = `이동할 칸을 누르세요${selMoves.some((m) => m.broke) ? ' (점선 원 = 벽 부수기)' : ''}`;
    const sec = Math.ceil(wgoLeft() / 1000);
    const back = mine && v.phase === 'play' && (wgo.mv ? '<button class="btn secondary" data-act="wgoCancel">이동 취소</button>' : wgo.sel ? '<button class="btn secondary" data-act="wgoCancel">말 선택 취소</button>' : '');
    $app.innerHTML = `
      <div class="topbar"><span class="pill">벽바둑 ${v.order.length}인</span>${v.spectator ? '<span class="pill warn">관전 중</span>' : ''}</div>
      <div class="timer ${sec <= 15 ? 'low' : ''}" id="timer">${mine ? fmtTime(sec) : '·'}</div>
      <p class="sub">${info}</p>
      ${board}
      <div class="seg" style="gap:6px">${pills}</div>
      ${back || ''}
      ${wgo.flash ? `<p class="notice">${esc(wgo.flash)}</p>` : ''}
      <p class="muted center">● 동그라미: 1칸 또는 1칸+90° 꺾기 · ■ 네모: 직진 1~2칸<br>이동 후 그 말의 네 면 중 한 곳에 벽을 세웁니다.</p>`;
  }

  /* ---------- 온라인 기억포커 ---------- */
  function hostStart() {
    if (net.role !== 'host' || net.phase !== 'lobby' || net.players.length < 2) return;
    bgm('game');
    const n = net.players.length;
    net.game = {
      players: net.players.map((p) => ({ id: p.id, name: p.name, ai: !!p.ai, memory: p.memory, level: p.level })),
      alive: net.players.map((p) => p.id),
      round: 0,
      total: Math.min(net.settings.rounds, Math.max(1, n - 1)),
      over: false,
      finished: true,
      subs: {},
      history: [],
    };
    // 판마다 할 게임 정하기 (직접 선택 or 랜덤, 랜덤은 같은 게임이 연속되지 않게)
    net.game.gameList = [];
    for (let i = 0; i < net.game.total; i++) {
      let id = net.settings.mode === 'pick' ? net.settings.games[i] : null;
      if (!id) {
        const pool = ONLINE_GAMES.filter((x) => x !== net.game.gameList[i - 1]);
        const list = pool.length ? pool : ONLINE_GAMES;
        id = list[Math.floor(Math.random() * list.length)];
      }
      net.game.gameList.push(id);
    }
    net.phase = 'playing';
    hostIntro();
  }

  // 이번 판에 할 게임: 1:1 게임은 남은 인원이 2명일 때만. 아니면 기억포커로 바꾼다.
  function resolveOnlineGame(g) {
    const planned = g.gameList[g.round - 1];
    const duelOk = g.alive.length === 2;
    const ok = (id) => (duelOk || !DUEL_GAMES.includes(id)) && (id !== 'hitstay' || g.alive.length <= HS_MAX_PLAYERS) && (id !== 'wallgo' || (g.alive.length >= 2 && g.alive.length <= 3));
    const prev = g.curGame;
    if (net.settings.mode === 'pick') return ok(planned) ? planned : 'memorypoker';
    const pool = ONLINE_GAMES.filter((id) => ok(id) && id !== prev);
    const list = pool.length ? pool : ONLINE_GAMES.filter(ok);
    return list[Math.floor(Math.random() * list.length)];
  }

  // 판 소개 화면 (결승이면 '플레이어 vs 플레이어') → 5초 뒤 자동으로 게임 시작
  function hostIntro() {
    const g = net.game;
    if (!g || g.over) return;
    g.round++;
    g.finished = true;
    if (g.duelTimer) clearInterval(g.duelTimer);
    g.duelTimer = null;
    g.duel = null;
    if (g.hsr) { g.hsr.driver.stop(); g.hsr = null; }
    if (g.h13Timer) clearInterval(g.h13Timer);
    g.h13Timer = null;
    g.h13 = null;
    if (g.wgTimer) clearInterval(g.wgTimer);
    g.wgTimer = null;
    g.wg = null;
    if (g.cbTimer) clearInterval(g.cbTimer);
    g.cbTimer = null;
    g.cb = null;
    cbo = null;
    g.curGame = resolveOnlineGame(g);
    const final = g.round === g.total;
    const msg = {
      t: 'intro',
      round: g.round,
      total: g.total,
      final,
      game: onlineName(g.curGame),
      names: g.alive.map((id) => g.players.find((p) => p.id === id).name),
      alive: g.alive.slice(),
      drop: Core.dropCount(g.alive.length, g.total - g.round + 1),
    };
    broadcast(msg);
    olIntro(msg);
    g.introTimer = setTimeout(() => {
      if (net.game === g) hostBegin();
    }, 5000);
  }

  // 모든 게임 공통: 시작 전 "GAME START 3·2·1" 을 모두에게 보여 준 뒤 시작한다
  function hostBegin() {
    const g = net.game;
    if (!g || g.over) return;
    broadcast({ t: 'cd' });
    hxCountdown();
    g.introTimer = setTimeout(() => { if (net.game === g) hostBeginNow(); }, HX_COUNT_MS);
  }

  function hostBeginNow() {
    const g = net.game;
    if (!g || g.over) return;
    net.phase = 'playing';
    if (DUEL_GAMES.includes(g.curGame)) return duelBegin(g);
    if (g.curGame === 'hitstay') return hsRoundBegin(g);
    if (g.curGame === 'heavy13') return h13Begin(g);
    if (g.curGame === 'wallgo') return wgBegin(g);
    if (g.curGame === 'codebreak') return cbBegin(g);
    g.dealt = Poker.deal();
    g.subs = {};
    g.finished = false;
    g.hard = Date.now() + 20000 + 30000 + 6000;
    const meta = { t: 'start', game: 'memorypoker', players: g.players.map((p) => ({ id: p.id, name: p.name, ai: p.ai })), alive: g.alive.slice(), round: g.round, total: g.total };
    Object.entries(net.conns).forEach(([id, c]) => send(c, { ...meta, dealt: g.alive.includes(id) ? g.dealt : null }));
    runPokerOnline(g.alive.includes('h') ? g.dealt : null, meta);
    scheduleBots();
  }

  // AI는 암기 20초가 끝난 뒤 선택 시간 안에 무작위 시각에 제출한다
  function scheduleBots() {
    const g = net.game;
    (g.botTimers || []).forEach(clearTimeout);
    g.botTimers = [];
    const round = g.round;
    g.alive.forEach((id) => {
      const bot = g.players.find((p) => p.id === id);
      if (!bot || !bot.ai) return;
      const wait = 20000 + 3000 + Math.random() * 19000;
      g.botTimers.push(setTimeout(() => {
        if (net.game !== g || g.round !== round || g.finished || g.subs[id]) return;
        g.subs[id] = { picks: Poker.aiChoose(g.dealt, bot.memory), t: (wait - 20000) / 1000 };
        hostProgress();
      }, wait));
    });
  }

  function hostOnSubmit(gid, m) {
    const g = net.game;
    if (!g || g.curGame !== 'memorypoker' || g.finished || g.subs[gid] || !g.alive.includes(gid)) return;
    const p = m.picks;
    if (!Array.isArray(p) || p.length !== 2 || p[0] === p[1] || !p.every((i) => Number.isInteger(i) && i >= 0 && i < 16)) return;
    g.subs[gid] = { picks: p.slice(), t: Math.min(60, Math.max(0, +m.sec || 0)) };
    hostProgress();
  }

  function hostProgress() {
    const g = net.game;
    if (!g) return;
    const done = Object.keys(g.subs);
    broadcast({ t: 'progress', done });
    if (ol) { ol.done = new Set(done); olRefresh(); }
    hostMaybeFinish();
  }

  function hostMaybeFinish() {
    const g = net.game;
    if (!g || g.finished || g.duel || g.hsr || g.h13 || g.wg || g.cb) return; // 1:1 대결·HIT, STAY는 자체 진행(끊기면 자동 행동)
    const isHere = (id) => id === 'h' || net.conns[id] || (g.players.find((p) => p.id === id) || {}).ai;
    const connected = g.alive.filter(isHere);
    if (connected.every((id) => g.subs[id])) hostFinish();
  }

  function hostFinish() {
    const g = net.game;
    if (!g || g.finished) return;
    g.finished = true;
    const list = g.alive.map((id) => {
      const p = g.players.find((x) => x.id === id);
      const s = g.subs[id];
      if (!s) return { id, name: p.name, picks: null, hand: null, key: null, t: 999 };
      const h = Poker.handFor(g.dealt, s.picks);
      return { id, name: p.name, picks: s.picks, hand: h.name, key: h.key, t: s.t };
    });
    list.sort((a, b) => (a.key && b.key ? Poker.cmpKey(b.key, a.key) || a.t - b.t : a.key ? -1 : b.key ? 1 : 0));
    const results = list.map((r, i) => ({ id: r.id, name: r.name, picks: r.picks, hand: r.hand, rank: i + 1 }));
    hostConclude(results, { dealt: g.dealt });
  }

  // 한 판의 순위(results, 1등부터)를 받아 탈락자를 정하고 모두에게 결과를 보낸다 (게임 종류와 무관)
  function hostConclude(results, extra) {
    const g = net.game;
    if (!g) return;
    g.finished = true;
    const drop = Core.dropCount(g.alive.length, g.total - g.round + 1);
    const eliminated = drop > 0 ? results.slice(results.length - drop).map((r) => r.id) : [];
    const before = g.alive.slice();
    g.alive = before.filter((id) => !eliminated.includes(id) && (id === 'h' || net.conns[id] || (g.players.find((p) => p.id === id) || {}).ai));
    const nameOf = (id) => (g.players.find((p) => p.id === id) || {}).name;
    const prevOut = g.history.flatMap((h) => h.eliminated).map(nameOf);
    g.history.push({ round: g.round, order: results.map((r) => r.id), eliminated: before.filter((id) => !g.alive.includes(id)) });
    const finished = g.round >= g.total || g.alive.length <= 1;
    g.over = finished;
    const msg = Object.assign({ t: 'result', results, eliminated, alive: g.alive.slice(), round: g.round, total: g.total, finished, prevOut, game: onlineName(g.curGame || 'memorypoker') }, extra);
    broadcast(msg);
    olResult(msg);
  }

  function runPokerOnline(dealt, meta) {
    stopTicker();
    ol = {
      dealt,
      players: meta.players.filter((p) => meta.alive.includes(p.id)),
      alive: meta.alive,
      round: meta.round,
      total: meta.total,
      phase: dealt ? 'memorize' : 'watch',
      deadline: Date.now() + 20000,
      selStart: 0,
      myPicks: [],
      submitted: false,
      done: new Set(),
    };
    olRefresh();
    ticker = setInterval(olTick, 250);
  }

  const olSec = () => Math.max(0, Math.ceil((ol.deadline - Date.now()) / 1000));
  const olTimer = () => `<div class="timer ${olSec() <= 5 ? 'low' : ''}" id="timer">${olSec()}</div>`;
  const olHeader = (t) => `<div class="topbar"><span class="pill">${ol.round} / ${ol.total}판</span><span class="pill">생존 ${ol.alive.length}명</span><span class="pill">${t}</span></div>`;

  function olRefresh() {
    if (!ol) return;
    if (ol.phase === 'watch') {
      const status = ol.players.map((p) => `<span class="pill ${ol.done.has(p.id) ? 'ok' : ''}">${esc(p.name)} ${ol.done.has(p.id) ? '✓' : '…'}</span>`).join('');
      $app.innerHTML = `
        ${olHeader('관전 중')}
        <div class="card-box center"><div class="big-emoji">👀</div><p class="sub">탈락해서 이번 판은 관전합니다.<br>결과가 나올 때까지 기다려 주세요.</p></div>
        <div class="seg" style="gap:6px">${status}</div>`;
    } else if (ol.phase === 'memorize') {
      $app.innerHTML = `
        ${olHeader('기억포커 · 암기')}
        <p class="sub">카드 16장을 외우세요!</p>
        ${olTimer()}
        <div class="grid4">${ol.dealt.grid.map((c) => cardHtml(c)).join('')}</div>
        <button class="btn secondary" data-act="olSkipMem">다 외웠어요</button>`;
    } else if (ol.phase === 'select') {
      const cells = ol.dealt.grid
        .map((_, i) => {
          const k = ol.myPicks.indexOf(i);
          return `<button class="pcard back ${k >= 0 ? 'pick' : ''}" ${k >= 0 ? `data-n="${k + 1}"` : ''} data-act="olPick" data-i="${i}" ${ol.submitted ? 'disabled' : ''}>.</button>`;
        })
        .join('');
      const status = ol.players.map((p) => `<span class="pill ${ol.done.has(p.id) ? 'ok' : ''}">${esc(p.name)} ${ol.done.has(p.id) ? '✓' : '…'}</span>`).join('');
      const action = ol.submitted
        ? '<button class="btn secondary" disabled>제출 완료 · 다른 참가자 대기 중</button>'
        : `<button class="btn" data-act="olSubmit" ${ol.myPicks.length === 2 ? '' : 'disabled'}>선택 제출 (${ol.myPicks.length}/2)</button>`;
      $app.innerHTML = `
        ${olHeader('기억포커 · 선택')}
        <p class="sub">공유 카드 3장 + 내가 고른 2장으로 족보를 겨룹니다.</p>
        ${olTimer()}
        <div class="shared">${ol.dealt.shared.map((c) => cardHtml(c)).join('')}</div>
        <div class="grid4">${cells}</div>
        ${action}
        <div class="seg" style="gap:6px">${status}</div>`;
    }
    window.scrollTo(0, 0);
  }

  function olToSelect() {
    ol.phase = 'select';
    ol.selStart = Date.now();
    ol.deadline = ol.selStart + 30000;
    olRefresh();
  }

  function olSubmit(auto) {
    if (!ol || ol.phase !== 'select' || ol.submitted) return;
    if (ol.myPicks.length !== 2) {
      if (!auto) return;
      ol.submitted = true; // 시간 초과: 미제출 처리
      return olRefresh();
    }
    ol.submitted = true;
    const picks = ol.myPicks.slice();
    const sec = (Date.now() - ol.selStart) / 1000;
    if (net.role === 'host') {
      net.game.subs.h = { picks, t: sec };
      hostProgress();
    } else {
      ol.done.add(net.myId);
      send(net.hostConn, { t: 'submit', picks, sec });
      olRefresh();
    }
  }

  function olTick() {
    if (!ol) return;
    const t = document.getElementById('timer');
    if (t) {
      t.textContent = olSec();
      t.classList.toggle('low', olSec() <= 5);
    }
    if (ol.phase === 'memorize' && Date.now() >= ol.deadline) olToSelect();
    else if (ol.phase === 'select' && !ol.submitted && Date.now() >= ol.deadline) olSubmit(true);
    if (net.role === 'host' && net.game && Date.now() >= net.game.hard) hostFinish();
  }

  function olResult(m) {
    stopTicker();
    const { results, dealt, eliminated, alive, round, total, finished } = m;
    ol = ol || {};
    ol.phase = 'result';
    cbo = null;
    gdo = null;
    hvo = null;
    wgo = null;
    const host = net.role === 'host';
    const mine = (results.find((r) => r.id === net.myId) || {}).picks || [];
    const amIn = results.some((r) => r.id === net.myId);
    const meOut = eliminated.includes(net.myId);
    const rows = results
      .map((r) => `<div class="row ${r.id === net.myId ? 'me' : ''} ${eliminated.includes(r.id) ? 'out' : ''}">
        <span class="rk">${r.rank}</span>
        <span class="nm">${esc(r.name)}</span>
        ${m.cb ? `<span class="meta">${r.left ? '연결 끊김' : r.solved ? fmtTime(r.t / 1000) : '실패'} · 오답 ${r.wrong}</span>` : m.wg ? `<span class="meta">${m.wg.score[r.id]}칸</span>` : m.h13 ? `<span class="meta">벌점 ${m.h13.penalty[r.id]}</span>` : m.hsr ? `<span class="meta">칩 ${m.hsr.chips[r.id]}</span>` : m.duel ? `<span class="meta">${m.duel.score[r.id] || 0}점${m.duel.forfeit === r.id ? ' · 기권' : ''}</span>` : r.picks ? `<span class="cards">${r.picks.map((i) => cardHtml(dealt.grid[i], 'sm')).join('')}</span><span class="meta">${r.hand}</span>` : '<span class="meta">미제출</span>'}
        ${eliminated.includes(r.id) ? '<span class="badge-out">탈락</span>' : ''}
      </div>`)
      .join('');
    const headline = finished ? '<p class="sub">마지막 판이 끝났어요</p>' : '';
    const prevOutHtml = m.prevOut && m.prevOut.length ? `<p class="muted center">이전 판 탈락: ${m.prevOut.map(esc).join(', ')}</p>` : '';
    let footer;
    if (host) footer = finished ? '<button class="btn" data-act="netFinal">최종 순위 보기</button>' : '<button class="btn" data-act="netNext">다음 판</button>';
    else footer = `<p class="sub center">방장이 ${finished ? '최종 순위를 공개하기를' : '다음 판을 시작하기를'} 기다리는 중…</p>`;
    show(`
      <div class="topbar"><span class="pill">${round} / ${total}판 결과</span><span class="pill">${esc(m.game || '기억포커')}</span></div>
      <div class="center">${headline}</div>
      ${amIn && meOut && !finished ? '<div class="notice">탈락했습니다. 남은 판은 관전합니다.</div>' : ''}
      ${m.cb ? cbResultBody(m) : m.wg ? wgResultBody(m) : m.h13 ? h13ResultBody(m) : m.hsr ? hsResultBody(m) : m.duel ? duelResultBody(m) : `<div class="card-box">
        <h3>공유 카드</h3>
        <div class="shared">${dealt.shared.map((c) => cardHtml(c)).join('')}</div>
        <h3>정답 격자</h3>
        <div class="grid4">${dealt.grid.map((c, i) => cardHtml(c, mine.includes(i) ? 'hit' : '')).join('')}</div>
      </div>`}
      <div class="card-box"><h3>${round}판 순위</h3><div class="list">${rows}</div>${prevOutHtml}</div>
      ${footer}
      <button class="btn secondary" data-act="netLeave">나가기</button>
    `);
  }

  // 판 소개 (결승이면 < A vs B >)
  function olIntro(m) {
    ol = { phase: 'intro' };
    gdo = null;
    hvo = null;
    const meIn = m.alive.includes(net.myId);
    const until = Date.now() + 5000;
    const sec = () => Math.max(0, Math.ceil((until - Date.now()) / 1000));
    show(`
      <div class="topbar"><span class="pill">${m.round} / ${m.total}판</span>${m.final ? '<span class="pill ok">결승</span>' : ''}${meIn ? '<span class="pill ok">참가 중</span>' : '<span class="pill warn">관전 중</span>'}</div>
      <div class="card-box center">
        <p class="muted">${m.final ? '결승전' : '이번 판 게임'}</p>
        <h1>${esc(m.game)}</h1>
        ${m.final ? `<p class="vs">&lt; ${m.names.map(esc).join(' vs ')} &gt;</p>` : ''}
        <p>남은 인원 ${m.alive.length}명 · 이번 판 탈락 ${m.drop}명</p>
        ${meIn ? '' : '<p class="muted">탈락했으므로 관전만 합니다.</p>'}
        <p class="sub" id="introCount">${sec()}초 후 시작합니다</p>
      </div>`);
    ticker = setInterval(() => {
      const el = document.getElementById('introCount');
      if (el) el.textContent = `${sec()}초 후 시작합니다`;
    }, 250);
  }

  // 최종 순위
  function hostFinal() {
    const g = net.game;
    if (net.role !== 'host' || !g || !g.over) return;
    const nameOf = (id) => (g.players.find((p) => p.id === id) || {}).name;
    const order = g.alive.slice();
    for (let i = g.history.length - 1; i >= 0; i--) {
      const h = g.history[i];
      h.order.filter((id) => h.eliminated.includes(id)).forEach((id) => order.push(id));
    }
    const standings = order.map((id, i) => {
      const h = g.history.find((x) => x.eliminated.includes(id));
      return { id, name: nameOf(id), rank: i + 1, elimRound: h ? h.round : null };
    });
    const msg = { t: 'final', standings };
    broadcast(msg);
    olFinal(msg);
  }

  function olFinal(m) {
    stopTicker();
    ol = { phase: 'final' };
    const medal = ['🥇', '🥈', '🥉'];
    const [first, second] = m.standings;
    const mine = m.standings.find((s) => s.id === net.myId);
    const rows = m.standings
      .map((s) => `<div class="row ${s.id === net.myId ? 'me' : ''}">
        <span class="rk">${medal[s.rank - 1] || s.rank}</span>
        <span class="nm">${esc(s.name)}</span>
        <span class="meta">${s.elimRound ? s.elimRound + '판 탈락' : '생존'}</span>
      </div>`)
      .join('');
    show(`
      <h1>최종 순위</h1>
      <div class="center"><div class="big-emoji">${mine && mine.rank === 1 ? '🏆' : '🎮'}</div>
        <p class="sub">🥇 1등 ${esc(first.name)}${second ? ` · 🥈 2등 ${esc(second.name)}` : ''}</p>
        ${mine ? `<p class="sub">내 순위 ${mine.rank}위</p>` : ''}</div>
      <div class="card-box"><div class="list">${rows}</div></div>
      ${net.role === 'host' ? '<button class="btn" data-act="netBackLobby">대기실로</button>' : '<p class="sub center">방장이 대기실로 돌아가기를 기다리는 중…</p>'}
      <button class="btn secondary" data-act="netLeave">나가기</button>
    `);
  }

  function rules() {
    bgm('menu');
    show(`
      <h2>규칙 보기</h2>
      <div class="card-box rules">
        <h3>탈락제</h3>
        <ul>
          <li>3~8명이 참가, 부족하면 AI가 채웁니다.</li>
          <li>방장(나)이 판 수 R을 정합니다. (2 ≤ R ≤ 인원−1)</li>
          <li>매 판 하위 ceil((남은 인원−1)/남은 판 수)명이 탈락합니다.</li>
          <li>탈락자는 관전만 하고, 마지막 1명이 우승합니다.</li>
          <li>최하위 동점이면 이전 판 성적이 나쁜 쪽이 탈락합니다.</li>
        </ul>
      </div>
      <div class="card-box rules">
        <h3>기억포커</h3>
        <ul>
          <li>4×4 격자의 카드 16장이 20초간 공개됩니다.</li>
          <li>카드가 가려지고 공유 카드 3장이 공개됩니다.</li>
          <li>격자에서 서로 다른 2곳을 고르면 공유 3장과 합쳐 5장 족보로 겨룹니다.</li>
          <li>포카드 &gt; 풀하우스 &gt; 트리플 &gt; 투페어 &gt; 원페어 &gt; 하이카드, 문양 무관, A가 가장 높음.</li>
          <li>선택 제한 시간 30초. 미제출은 최하위.</li>
        </ul>
      </div>
      <div class="card-box rules">
        <h3>비밀 코드 해독</h3>
        <ul>
          <li>카드 26장(A~Z)은 각각 숫자·색·도형을 가집니다.</li>
          <li>조건을 모두 만족하는 카드 4장 조합은 단 하나입니다. (조건 중 하나는 "○ 카드가 포함된다"로 확실히 알려 줍니다.)</li>
          <li>4장을 골라 제출하세요. 오답은 3회까지, 제한 시간 3분.</li>
          <li>빨리 맞힌 순으로 순위가 정해지고, 못 맞힌 사람은 오답이 적은 순입니다.</li>
        </ul>
      </div>
      <div class="card-box rules">
        <h3>무거운 13</h3>
        <ul>
          <li>공용 받침대 3개(빨강·초록·파랑). 14라운드(7라운드 × 2세트)를 진행합니다.</li>
          <li>매 라운드 카드(0~6) 1장과 칩 1개를 몰래 내고, 레인보우 칩은 받침대 색을 고를 수 있습니다.</li>
          <li>레인보우 먼저, 이후 높은 카드 순으로 큐브를 올립니다. 동순위는 선 기준 시계방향.</li>
          <li>라운드당 1회 패스로 차례를 뒤로 미룰 수 있습니다. (여럿이면 늦게 패스한 사람부터)</li>
          <li>합이 13 이상이면 폭발! 방금 올린 큐브는 남고, 기존 큐브 개수만큼 벌점을 받습니다.</li>
          <li>14라운드 후 벌점이 적은 순. 동점이면 최근에 벌점을 받은 사람이 아래.</li>
        </ul>
      </div>
      <div class="card-box rules">
        <h3>컬러 링크 (남은 인원 2명일 때만 등장)</h3>
        <ul>
          <li>A~N 14색 말(색마다 2개)을 번갈아 놓습니다. 선공은 1개, 이후 매 차례 서로 다른 색 2개.</li>
          <li>모든 색을 6칸 이상 경로로 이을 수 있어야 하고 경로끼리는 겹치거나 교차하면 안 됩니다.</li>
          <li>상대가 연결 불가능한 판을 만들었다고 생각하면 불가능 선언! 직전에 놓은 사람이 시간 안에 증명하지 못하면 선언한 사람이 승리합니다.</li>
        </ul>
      </div>
      <div class="card-box rules">
        <h3>그라데이션 (남은 인원 2명일 때만 등장)</h3>
        <ul>
          <li>0~9 큐브 중 7개를 오름차순으로 7개 통에 숨기고(합계 30 이하) 1:1로 겨룹니다.</li>
          <li>선공이 통을 내면 후공은 통의 색만 보고 응수합니다. 큰 숫자가 1점, 7라운드 뒤 점수가 높은 쪽 승리.</li>
        </ul>
      </div>
      <div class="card-box rules">
        <h3>벽바둑 (남은 인원 2~3명일 때만 등장)</h3>
        <ul>
          <li>7×7 보드. 말을 놓은 뒤, 차례마다 말 1개를 움직이고 그 말의 네 면 중 한 곳에 벽을 세웁니다.</li>
          <li>● 동그라미: 1칸 또는 1칸 이동 후 좌/우 90° 꺾어 1칸. ■ 네모: 직진 1~2칸.</li>
          <li>다른 말이나 벽을 넘을 수 없습니다. 3인전은 각자 1번 벽을 부수고 지나갈 수 있습니다.</li>
          <li>모든 구역에 한 플레이어의 말만 남으면 종료. 자기 말이 있는 구역의 칸 수 합이 많은 순(동률은 가장 큰 구역).</li>
          <li>2인: 동그라미 2 + 네모 2 / 3인: 동그라미 1 + 네모 1. 차례당 90초.</li>
        </ul>
      </div>
      <button class="btn secondary" data-act="home">돌아가기</button>
    `);
  }

  function clampSetup() {
    setup.n = Math.min(8, Math.max(3, setup.n));
    const r = Core.roundsRange(setup.n);
    setup.rounds = Math.min(r.max, Math.max(r.min, setup.rounds));
  }

  function setupScreen() {
    bgm('menu');
    clampSetup();
    const r = Core.roundsRange(setup.n);
    const seg = (from, to, cur, act) => {
      let h = '';
      for (let i = from; i <= to; i++) h += `<button class="${i === cur ? 'on' : ''}" data-act="${act}" data-v="${i}">${i}</button>`;
      return `<div class="seg">${h}</div>`;
    };
    const p = Core.plan(setup.n, setup.rounds);
    show(`
      <h2>혼자 연습 설정</h2>
      <div class="card-box">
        <label class="field">이름
          <input type="text" id="nameInput" maxlength="8" value="${esc(setup.name)}" autocomplete="off">
        </label>
        <label class="field">참가 인원 (나 포함, 나머지는 AI)</label>
        ${seg(3, 8, setup.n, 'setN')}
        <label class="field">판 수 (${r.min}~${r.max})</label>
        ${seg(r.min, r.max, setup.rounds, 'setR')}
        <p class="muted">판별 탈락 인원: ${p.join(' → ')}명 (마지막에 1명 생존)</p>
      </div>
      <div class="card-box">
        <h3>AI 난이도 (하 · 중 · 상)</h3>
        <div class="list">${setup.ai.slice(0, setup.n - 1).map((a, i) => `<div class="row"><span class="nm">${esc(a.name)}</span>${lvBtns('setupAiLv', i, a.level)}</div>`).join('')}</div>
      </div>
      <button class="btn" data-act="start">시작하기</button>
      <button class="btn secondary" data-act="home">돌아가기</button>
    `);
  }

  /* ---------- 진행 ---------- */
  function startGame() {
    bgm('game');
    clampSetup();
    S = Core.createState(setup.name.trim() || '나', setup.n, setup.rounds, setup.ai.slice(0, setup.n - 1));
    roundIntro();
  }

  function roundIntro() {
    S.currentGame = Core.pickGame(S);
    const g = Core.GAMES[S.currentGame];
    const alive = Core.alivePlayers(S).length;
    const roundNo = S.round + 1;
    const drop = Core.dropCount(alive, S.totalRounds - S.round);
    show(`
      <div class="topbar"><span class="pill">${roundNo} / ${S.totalRounds}판</span><span class="pill ${me().alive ? 'ok' : 'warn'}">${me().alive ? '참가 중' : '관전 중'}</span></div>
      <div class="card-box center">
        <p class="muted">이번 판 게임</p>
        <h1>${g.name}</h1>
        <p>남은 인원 ${alive}명 · 이번 판 탈락 ${drop}명</p>
        ${g.implemented ? '' : '<div class="notice">아직 구현 전인 게임입니다. 임시로 무작위 순위가 정해집니다.</div>'}
        ${me().alive ? '' : '<p class="muted">탈락했으므로 관전만 합니다.</p>'}
      </div>
      <button class="btn" data-act="playGame">시작</button>
    `);
  }

  let playCdT = null;
  const withCd = (fn) => () => { hxCountdown(); clearTimeout(playCdT); playCdT = setTimeout(fn, HX_COUNT_MS); };
  function playGame() {
    hxCountdown();
    clearTimeout(playCdT);
    playCdT = setTimeout(playGameNow, HX_COUNT_MS);
  }
  function playGameNow() {
    if (S.currentGame === 'memorypoker') runPoker();
    else if (S.currentGame === 'codebreak') runCode();
    else if (S.currentGame === 'heavy13') runHeavy();
    else if (S.currentGame === 'wallgo') runWall();
    else if (S.currentGame === 'gradation') startGradationRound();
    else if (S.currentGame === 'colorlink') startColorLinkRound();
    else runPlaceholder();
  }

  function runPlaceholder() {
    const g = Core.GAMES[S.currentGame];
    show(`
      <h2>${g.name} (임시)</h2>
      <div class="card-box center">
        <div class="big-emoji">🎲</div>
        <p>무작위로 순위를 정합니다.</p>
      </div>
      <button class="btn" data-act="placeholderDone">순위 정하기</button>
    `);
  }

  function placeholderDone() {
    const entries = Core.alivePlayers(S).map((p) => ({ id: p.id, key: [Math.floor(Math.random() * 1000)], tb: 0 }));
    finishRound(entries, null);
  }

  function finishRound(entries, extra) {
    stopTicker();
    const res = Core.resolveRound(S, entries);
    S.lastGame = S.currentGame;
    S.lastWinner = res.order[0].id;
    roundResult(res, extra);
  }

  function roundResult(res, extra) {
    const g = Core.GAMES[S.currentGame];
    const meOut = res.eliminated.includes('p0');
    const rows = res.order
      .map((o) => {
        const p = byId(o.id);
        const out = res.eliminated.includes(o.id);
        const detail = extra && extra.detail ? extra.detail(o.id) : '';
        return `<div class="row ${o.id === 'p0' ? 'me' : ''} ${out ? 'out' : ''}">
          <span class="rk">${o.rank}</span>
          <span class="nm">${esc(p.name)}</span>
          ${detail}
          ${out ? '<span class="badge-out">탈락</span>' : ''}
        </div>`;
      })
      .join('');
    show(`
      <div class="topbar"><span class="pill">${res.round} / ${S.totalRounds}판 결과</span><span class="pill">${g.name}</span></div>
      ${extra && extra.top ? extra.top : ''}
      ${meOut ? '<div class="notice">탈락했습니다. 남은 판은 관전합니다.</div>' : ''}
      <div class="card-box">
        <h3>순위</h3>
        <div class="list">${rows}</div>
        ${res.boundaryTie ? '<p class="muted">탈락선 동점 → 이전 판 성적(첫 판은 제출 시각)으로 결정했습니다.</p>' : ''}
      </div>
      ${S.practice
        ? `<button class="btn" data-act="practiceStart" data-v="${S.practice}">한 번 더</button><button class="btn secondary" data-act="practiceMenu">다른 게임 고르기</button><button class="btn secondary" data-act="home">홈으로</button>`
        : res.finished
        ? '<button class="btn" data-act="final">최종 순위 보기</button>'
        : '<button class="btn" data-act="next">다음 판</button>'}
    `);
  }

  // 게임 하나만 따로 연습 (탈락제 없이 한 판)
  function practiceMenu() {
    bgm('menu');
    const list = Object.values(Core.GAMES)
      .filter((g) => g.implemented)
      .map((g) =>
        g.id === 'wallgo'
          ? `<button class="btn secondary" data-act="practiceStart" data-v="wallgo2">벽바둑 2인 (나 + AI 1)</button><button class="btn secondary" data-act="practiceStart" data-v="wallgo3">벽바둑 3인 (나 + AI 2)</button>`
          : `<button class="btn secondary" data-act="practiceStart" data-v="${g.id}">${g.name}</button>`
      )
      .join('');
    show(`
      <h2>게임 하나만 연습</h2>
      <p class="sub">나 + AI 3명과 한 판만 해 봅니다. (탈락 처리는 연습용)</p>
      <div class="card-box">
        <h3>AI 난이도 (하 · 중 · 상)</h3>
        <div class="list">${practiceAI.map((a, i) => `<div class="row"><span class="nm">${esc(a.name)}</span>${lvBtns('practiceAiLv', i, a.level)}</div>`).join('')}</div>
      </div>
      <div class="card-box">${list}<button class="btn secondary" data-act="hsSolo">HIT, STAY</button></div>
      <button class="btn secondary" data-act="home">돌아가기</button>
    `);
  }
  function practiceStart(id) {
    bgm('game');
    const lvMap = { low: 'easy', mid: 'normal', high: 'hard' };
    if (id === 'colorlink') {
      clCfg.level = lvMap[practiceAI[0].level] || 'normal'; // 이 게임의 난이도 설정은 AI 1의 난이도로 시작
      S = Core.createState(setup.name.trim() || '나', 2, 2, practiceAI.slice(0, 1));
      S.practice = id;
      S.currentGame = id;
      return clStart();
    }
    if (id === 'gradation') {
      gradCfg.level = lvMap[practiceAI[0].level] || 'normal';
      S = Core.createState(setup.name.trim() || '나', 2, 2, practiceAI.slice(0, 1));
      S.practice = id;
      S.currentGame = id;
      return gradStart();
    }
    const wall = id === 'wallgo2' || id === 'wallgo3';
    const total = wall ? +id.slice(-1) : 4;
    S = Core.createState(setup.name.trim() || '나', total, wall ? 2 : 3, practiceAI.slice(0, total - 1));
    S.practice = id;
    S.currentGame = wall ? 'wallgo' : id;
    playGame();
  }

  function finalScreen() {
    const st = Core.finalStandings(S);
    const medal = ['🥇', '🥈', '🥉'];
    const winner = st[0];
    const rows = st
      .map(
        (s) => `<div class="row ${s.id === 'p0' ? 'me' : ''}">
        <span class="rk">${medal[s.rank - 1] || s.rank}</span>
        <span class="nm">${esc(s.name)}</span>
        <span class="meta">${s.elimRound ? s.elimRound + '판 탈락' : '생존'}</span>
      </div>`
      )
      .join('');
    const myRank = st.find((s) => s.id === 'p0').rank;
    show(`
      <h1>최종 순위</h1>
      <div class="center"><div class="big-emoji">${myRank === 1 ? '🏆' : '🎮'}</div>
        <p class="sub">${winner.id === 'p0' ? '우승했습니다!' : esc(winner.name) + ' 우승 · 내 순위 ' + myRank + '위'}</p></div>
      <div class="card-box"><div class="list">${rows}</div></div>
      <button class="btn" data-act="setup">다시 하기</button>
      <button class="btn secondary" data-act="home">홈으로</button>
    `);
  }

  /* ---------- 기억포커 ---------- */
  function runPoker() {
    const dealt = Poker.deal();
    const alive = Core.alivePlayers(S);
    const meAlive = me().alive;
    const sub = {}; // id -> { picks, t }
    let myPicks = [];
    let phase = 'memorize';
    let deadline = Date.now() + 20000;
    let selStart = 0;
    const aiPlan = {}; // id -> { picks, at(ms) }

    const secLeft = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const submittedCount = () => alive.filter((p) => sub[p.id]).length;
    const timerHtml = () => `<div class="timer ${secLeft() <= 5 ? 'low' : ''}" id="timer">${secLeft()}</div>`;
    const header = (t) =>
      `<div class="topbar"><span class="pill">${S.round + 1} / ${S.totalRounds}판</span><span class="pill">${t}</span>${meAlive ? '' : '<span class="pill warn">관전 중</span>'}</div>`;

    function renderMemorize() {
      $app.innerHTML = `
        ${header('기억포커 · 암기')}
        <p class="sub">카드 16장을 외우세요!</p>
        ${timerHtml()}
        <div class="grid4">${dealt.grid.map((c) => cardHtml(c)).join('')}</div>
        <button class="btn secondary" data-act="pkSkipMem">${meAlive ? '다 외웠어요' : '건너뛰기'}</button>`;
    }

    function renderSelect() {
      const cells = dealt.grid
        .map((_, i) => {
          const k = myPicks.indexOf(i);
          const locked = !meAlive || sub.p0;
          return `<button class="pcard back ${k >= 0 ? 'pick' : ''}" ${k >= 0 ? `data-n="${k + 1}"` : ''} data-act="pkPick" data-i="${i}" ${locked ? 'disabled' : ''}>.</button>`;
        })
        .join('');
      const status = alive
        .map((p) => `<span class="pill ${sub[p.id] ? 'ok' : ''}">${esc(p.name)} ${sub[p.id] ? '✓' : '…'}</span>`)
        .join('');
      let action;
      if (!meAlive) action = '<button class="btn secondary" data-act="pkSkipSel">결과로 건너뛰기</button>';
      else if (sub.p0) action = '<button class="btn secondary" disabled>제출 완료 · 다른 참가자 대기 중</button>';
      else action = `<button class="btn" data-act="pkSubmit" ${myPicks.length === 2 ? '' : 'disabled'}>선택 제출 (${myPicks.length}/2)</button>`;
      $app.innerHTML = `
        ${header('기억포커 · 선택')}
        <p class="sub">공유 카드 3장 + 내가 고른 2장으로 족보를 겨룹니다.</p>
        ${timerHtml()}
        <div class="shared">${dealt.shared.map((c) => cardHtml(c)).join('')}</div>
        <div class="grid4">${cells}</div>
        ${action}
        <div class="seg" style="gap:6px">${status}</div>`;
    }

    function toSelect() {
      phase = 'select';
      selStart = Date.now();
      deadline = selStart + 30000;
      alive.forEach((p) => {
        if (p.isAI) aiPlan[p.id] = { picks: Poker.aiChoose(dealt, p.memory), at: 3000 + Math.random() * 22000 };
      });
      renderSelect();
    }

    function submitMine() {
      if (sub.p0 || myPicks.length !== 2) return;
      sub.p0 = { picks: myPicks.slice(), t: (Date.now() - selStart) / 1000 };
      renderSelect();
    }

    function toReveal() {
      stopTicker();
      phase = 'reveal';
      const elapsed = (Date.now() - selStart) / 1000;
      const hands = {};
      const entries = alive.map((p) => {
        let s = sub[p.id];
        if (!s && p.id === 'p0' && myPicks.length === 1) {
          // 부분 제출은 무효 처리하고 무작위로 채움
          const rest = Poker.shuffle([...Array(16).keys()].filter((i) => i !== myPicks[0]));
          s = { picks: [myPicks[0], rest[0]], t: elapsed };
        }
        if (!s) return { id: p.id, key: [-1], tb: 999 };
        const h = Poker.handFor(dealt, s.picks);
        hands[p.id] = { picks: s.picks, hand: h };
        return { id: p.id, key: h.key, tb: s.t };
      });

      const myHit = hands.p0 ? hands.p0.picks : [];
      const top = `
        <div class="card-box">
          <h3>공유 카드</h3>
          <div class="shared">${dealt.shared.map((c) => cardHtml(c)).join('')}</div>
          <h3>정답 격자</h3>
          <div class="grid4">${dealt.grid.map((c, i) => cardHtml(c, myHit.includes(i) ? 'hit' : '')).join('')}</div>
        </div>`;
      const detail = (id) => {
        const h = hands[id];
        if (!h) return '<span class="meta">미제출</span>';
        return `<span class="cards">${h.picks.map((i) => cardHtml(dealt.grid[i], 'sm')).join('')}</span><span class="meta">${h.hand.name}</span>`;
      };
      finishRound(entries, { top, detail });
    }

    function tick() {
      const t = document.getElementById('timer');
      if (t) {
        t.textContent = secLeft();
        t.classList.toggle('low', secLeft() <= 5);
      }
      if (phase === 'memorize') {
        if (Date.now() >= deadline) toSelect();
      } else if (phase === 'select') {
        const el = Date.now() - selStart;
        let changed = false;
        alive.forEach((p) => {
          const a = aiPlan[p.id];
          if (a && !sub[p.id] && el >= a.at) {
            sub[p.id] = { picks: a.picks, t: a.at / 1000 };
            changed = true;
          }
        });
        if (alive.every((p) => sub[p.id]) || Date.now() >= deadline) return toReveal();
        if (changed) renderSelect();
      }
    }

    // 이 판에서만 쓰는 클릭 핸들러
    A.pkSkipMem = () => phase === 'memorize' && toSelect();
    A.pkPick = (el) => {
      if (phase !== 'select' || !meAlive || sub.p0) return;
      const i = +el.dataset.i;
      const k = myPicks.indexOf(i);
      if (k >= 0) myPicks.splice(k, 1);
      else if (myPicks.length < 2) myPicks.push(i);
      renderSelect();
    };
    A.pkSubmit = submitMine;
    A.pkSkipSel = () => {
      if (phase !== 'select') return;
      alive.forEach((p) => {
        const a = aiPlan[p.id];
        if (a && !sub[p.id]) sub[p.id] = { picks: a.picks, t: a.at / 1000 };
      });
      toReveal();
    };

    renderMemorize();
    window.scrollTo(0, 0);
    stopTicker();
    ticker = setInterval(tick, 250);
  }

  /* ---------- 비밀 코드 해독 ---------- */
  const fmtTime = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

  function chipHtml(c, cls, attrs) {
    return `<button class="chip c${c.color} ${cls || ''}" ${attrs || ''}><b>${c.letter}</b><i>${c.num}</i><span>${CODE_DECK.shapes[c.shape]}</span></button>`;
  }

  /* 온라인 비밀 코드 해독 */
  function cbBegin(g) {
    const used = g.cbUsed || (g.cbUsed = []);
    let pool = CODE_PUZZLES.map((_,i)=>i).filter(i=>!used.includes(i));
    if (!pool.length) { used.length = 0; pool = CODE_PUZZLES.map((_,i)=>i); }
    const i = pool[Math.floor(Math.random()*pool.length)], p = CODE_PUZZLES[i];
    used.push(i);
    g.finished = false; g.subs = {}; g.hard = Infinity;
    g.cb = CodebreakOnline.create(g.alive.map(id=>g.players.find(p=>p.id===id)), p, p.answer[Math.floor(Math.random()*4)], Date.now(), g.round);
    cbo = null; cbPush(); g.cbTimer = setInterval(cbTick, 250);
  }
  function cbPush() {
    const g = net.game, now = Date.now();
    if (!g || !g.cb) return;
    const v = id => ({...CodebreakOnline.view(g.cb,id,now),total:g.total});
    Object.entries(net.conns).forEach(([id,c])=>send(c,{t:'cbv',v:v(id)}));
    cboView(v('h'));
  }
  function cbTick() {
    const g = net.game;
    if (!g || !g.cb || g.finished) return;
    const changed = CodebreakOnline.tick(g.cb,Date.now(),id=>id==='h'||!!net.conns[id]);
    if (CodebreakOnline.over(g.cb)) {
      clearInterval(g.cbTimer); g.cbTimer = null;
      const results = CodebreakOnline.results(g.cb), answer = g.cb.puzzle.answer;
      g.cb = null; return hostConclude(results,{cb:{answer}});
    }
    if (changed) cbPush();
  }
  function cbAct(id,a) {
    const g = net.game;
    if (!g || !g.cb || g.finished) return;
    if (CodebreakOnline.submit(g.cb,id,a,Date.now())) { cbPush(); cbTick(); }
  }
  function cbResultBody(m) {
    return `<div class="card-box"><h3>정답</h3><div class="chips four">${m.cb.answer.split('').map(l=>chipHtml(CODE_DECK.cards[l.charCodeAt(0)-65],'sel','disabled')).join('')}</div></div>`;
  }
  const cboSec = () => Math.max(0,Math.ceil((cbo.v.left-Date.now()+cbo.at)/1000));
  function cboView(v) {
    const fresh = !cbo || cbo.v.round !== v.round;
    if (fresh) {
      cbo = { v, at:Date.now(), picks:[], xs:new Set(), xMode:false, pending:false, msg:'' };
      stopTicker(); ticker = setInterval(()=>{ if (!cbo) return; const t=document.getElementById('timer'); if(t){t.textContent=fmtTime(cboSec());t.classList.toggle('low',cboSec()<=15);} },250);
    } else {
      if (v.me && cbo.v.me && (v.me.wrong !== cbo.v.me.wrong || v.me.done !== cbo.v.me.done)) {
        cbo.pending=false; cbo.picks=[];
        cbo.msg=v.me.solved?'정답입니다!':v.me.wrong<3?`오답입니다. 남은 기회 ${3-v.me.wrong}회`:'';
      }
      cbo.v=v; cbo.at=Date.now();
    }
    cboRender();
  }
  const cboCan = () => cbo && cbo.v.me && !cbo.v.me.done && !cbo.pending && cboSec()>0;
  function cboRender() {
    if(!cbo) return;
    const v=cbo.v, deck=CODE_DECK.cards, locked=!cboCan();
    const chips=deck.map((c,i)=>chipHtml(c,(cbo.picks.includes(i)?'sel':'')+(cbo.xs.has(i)?' x':''),`data-act="cboPick" data-i="${i}" ${locked?'disabled':''}`)).join('');
    const status=v.players.map(p=>`<span class="pill ${p.solved?'ok':p.done?'warn':''}">${esc(p.name)} ${p.solved?'✓':p.done?'✗':'…'}</span>`).join('');
    const action=!v.me?'<p class="sub">관전 중 · 결과를 기다려 주세요.</p>':v.me.solved?'<button class="btn secondary" disabled>정답! 다른 참가자 대기 중</button>':v.me.done?'<button class="btn secondary" disabled>제출 종료</button>':`<div class="seg"><button class="${cbo.xMode?'':'on'}" data-act="cboMode" data-v="pick">선택</button><button class="${cbo.xMode?'on':''}" data-act="cboMode" data-v="x">✕</button><button data-act="cboClear">선택 취소</button></div><button class="btn" data-act="cboSubmit" ${locked||cbo.picks.length!==4?'disabled':''}>제출 (${cbo.picks.length}/4)</button>`;
    $app.innerHTML=`<div class="topbar"><span class="pill">${v.round} / ${v.total}판</span><span class="pill">비밀 코드 해독</span>${v.me?`<span class="pill">오답 ${v.me.wrong}/3</span>`:'<span class="pill warn">관전 중</span>'}</div><div class="timer" id="timer">${fmtTime(cboSec())}</div><div class="card-box"><h3>조건을 모두 만족하는 카드 4장은?</h3><ol class="conds"><li><b>${esc(v.hint)} 카드가 포함된다</b></li>${v.conds.map(t=>`<li>${esc(t)}</li>`).join('')}</ol></div>${cbo.msg?`<div class="notice">${esc(cbo.msg)}</div>`:''}<div class="chips">${chips}</div><div class="pickline">${cbo.picks.length?cbo.picks.slice().sort((a,b)=>a-b).map(i=>deck[i].letter).join(' '):'카드 4장을 고르세요'}</div>${action}<div class="seg" style="gap:6px">${status}</div><button class="btn secondary" data-act="netLeave">나가기</button>`;
  }

  function runCode() {
    const deck = CODE_DECK.cards;
    const used = S.usedPuzzles || (S.usedPuzzles = []);
    let pool = CODE_PUZZLES.map((_, i) => i).filter((i) => !used.includes(i));
    if (!pool.length) { used.length = 0; pool = CODE_PUZZLES.map((_, i) => i); }
    const pz = CODE_PUZZLES[pool[Math.floor(Math.random() * pool.length)]];
    used.push(CODE_PUZZLES.indexOf(pz));

    // 확실한 조건 1개: 정답에 반드시 포함된 카드 (조건 목록 맨 위에 추가)
    const hintIdx = pz.answer.charCodeAt(Math.floor(Math.random() * 4)) - 65;
    const alive = Core.alivePlayers(S);
    const meAlive = me().alive;
    const st = {}; // id -> { solved, t, wrong, done }
    const plan = {};
    alive.forEach((p) => {
      st[p.id] = { solved: false, t: 0, wrong: 0, done: false };
      if (p.isAI) {
        const ok = Math.random() < 0.88;
        const r = Math.random();
        plan[p.id] = {
          at: 25 + (1 - p.memory) * 300 * Math.random() + Math.random() * 90, // 초
          ok,
          wrong: ok ? (r < 0.7 ? 0 : r < 0.95 ? 1 : 2) : 3,
        };
        plan[p.id].at = Math.min(plan[p.id].at, 172);
      }
    });
    const start = Date.now();
    const deadline = start + 180000;
    let picks = [];
    let msg = '';
    let ended = false;
    const xs = new Set(); // 내가 직접 ✕로 표시한(제외한) 카드
    let xMode = false;

    const secLeft = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const elapsed = () => (Date.now() - start) / 1000;

    function render() {
      const mst = st.p0;
      const locked = !meAlive || mst.done;
      const chips = deck
        .map((c, i) => chipHtml(c, (picks.includes(i) ? 'sel' : '') + (xs.has(i) ? ' x' : ''), `data-act="cdPick" data-i="${i}" ${locked ? 'disabled' : ''}`))
        .join('');
      const pickText = picks.length ? picks.slice().sort((a, b) => a - b).map((i) => deck[i].letter).join(' ') : '카드 4장을 고르세요';
      const status = alive
        .map((p) => {
          const s = st[p.id];
          return `<span class="pill ${s.solved ? 'ok' : s.done ? 'warn' : ''}">${esc(p.name)} ${s.solved ? '✓' : s.done ? '✗' : '…'}</span>`;
        })
        .join('');
      let action;
      if (!meAlive) action = '<button class="btn secondary" data-act="cdSkip">결과로 건너뛰기</button>';
      else if (mst.solved) action = '<button class="btn secondary" disabled>정답! 다른 참가자 대기 중</button>';
      else if (mst.done) action = '<button class="btn secondary" disabled>오답 3회 · 제출 불가</button>';
      else
        action = `<div class="seg"><button class="${xMode ? '' : 'on'}" data-act="cdMode" data-v="pick">선택</button><button class="${xMode ? 'on' : ''}" data-act="cdMode" data-v="x">✕</button><button data-act="cdClear">선택 취소</button></div>
        <button class="btn" data-act="cdSubmit" ${picks.length === 4 ? '' : 'disabled'}>제출 (${picks.length}/4)</button>`;
      $app.innerHTML = `
        <div class="topbar"><span class="pill">${S.round + 1} / ${S.totalRounds}판</span><span class="pill">비밀 코드 해독</span>${meAlive ? `<span class="pill ${mst.wrong ? 'warn' : ''}">오답 ${mst.wrong}/3</span>` : '<span class="pill warn">관전 중</span>'}</div>
        <div class="timer ${secLeft() <= 15 ? 'low' : ''}" id="timer">${fmtTime(secLeft())}</div>
        <div class="card-box"><h3>조건을 모두 만족하는 카드 4장은?</h3>
          <ol class="conds"><li><b>${deck[hintIdx].letter} 카드가 포함된다</b></li>${pz.conds.map((t) => `<li>${t}</li>`).join('')}</ol></div>
        ${msg ? `<div class="notice">${msg}</div>` : ''}
        <div class="chips">${chips}</div>
        <div class="pickline">${pickText}</div>
        ${action}
        <div class="seg" style="gap:6px">${status}</div>`;
    }

    function end() {
      if (ended) return;
      ended = true;
      stopTicker();
      const entries = alive.map((p) => {
        const s = st[p.id];
        return { id: p.id, key: s.solved ? [2, -s.t] : [1, -s.wrong], tb: 0 };
      });
      const top = `<div class="card-box"><h3>정답</h3><div class="chips four">${pz.answer
        .split('')
        .map((l) => chipHtml(deck[l.charCodeAt(0) - 65], 'sel', 'disabled'))
        .join('')}</div></div>`;
      const detail = (id) => {
        const s = st[id];
        return `<span class="meta">${s.solved ? fmtTime(s.t) : '실패'}<br>오답 ${s.wrong}</span>`;
      };
      finishRound(entries, { top, detail });
    }

    function tick() {
      const t = document.getElementById('timer');
      if (t) {
        t.textContent = fmtTime(secLeft());
        t.classList.toggle('low', secLeft() <= 15);
      }
      let changed = false;
      const el = elapsed();
      alive.forEach((p) => {
        const a = plan[p.id];
        const s = st[p.id];
        if (a && !s.done && el >= a.at) {
          s.done = true;
          s.solved = a.ok;
          s.t = a.at;
          s.wrong = a.wrong;
          changed = true;
        }
      });
      if (alive.every((p) => st[p.id].done) || Date.now() >= deadline) return end();
      if (changed) render();
    }

    A.cdPick = (e) => {
      const i = +e.dataset.i;
      if (xMode) {
        // 제외 모드: ✕ 표시 토글 (선택돼 있던 카드는 선택 해제)
        if (xs.has(i)) xs.delete(i);
        else { xs.add(i); const p = picks.indexOf(i); if (p >= 0) picks.splice(p, 1); }
      } else {
        const k = picks.indexOf(i);
        xs.delete(i); // ✕였던 카드를 고르면 표시를 지움
        if (k >= 0) picks.splice(k, 1);
        else if (picks.length < 4) picks.push(i);
      }
      msg = '';
      render();
    };
    A.cdMode = (e) => { xMode = e.dataset.v === 'x'; render(); };
    A.cdClear = () => { picks = []; msg = ''; render(); };
    A.cdSubmit = () => {
      const s = st.p0;
      if (picks.length !== 4 || s.done) return;
      const guess = picks.slice().sort((a, b) => a - b).map((i) => deck[i].letter).join('');
      if (guess === pz.answer) {
        s.solved = true; s.done = true; s.t = elapsed();
      } else {
        s.wrong += 1;
        if (s.wrong >= 3) { s.done = true; msg = ''; } else msg = `오답입니다. 남은 기회 ${3 - s.wrong}회`;
      }
      picks = [];
      render();
    };
    A.cdSkip = () => {
      alive.forEach((p) => {
        const a = plan[p.id], s = st[p.id];
        if (a && !s.done) { s.done = true; s.solved = a.ok; s.t = a.at; s.wrong = a.wrong; }
      });
      end();
    };

    render();
    window.scrollTo(0, 0);
    stopTicker();
    ticker = setInterval(tick, 250);
  }

  /* ---------- 무거운 13 공용 화면 (혼자 하기·온라인이 같이 씀) ---------- */
  // m: { pre:'hv'|'hvo', roundText, spectator, peds, order, nm(id), lead, penalty, me, seat:{id:{card,chip,hidden,status,turn}},
  //      phase:'submit'|'place', total(ms), left(ms), hand, sel, done, cur, feedHtml, extra }
  const h13Anim = {};
  const HX_COUNT_MS = 3300;
  // 게임 시작 전 "GAME START 3·2·1" 연출 (화면 전체를 덮어서 그동안은 조작 불가)
  function hxCountdown() {
    const old = document.getElementById('hxcount');
    if (old) old.remove();
    const el = document.createElement('div');
    el.id = 'hxcount';
    el.innerHTML = '<div class="hxc-box"><small>GAME START</small><b></b></div>';
    document.body.appendChild(el);
    const b = el.querySelector('b');
    const t0 = Date.now();
    const iv = setInterval(() => {
      const n = 3 - Math.floor((Date.now() - t0) / 1000);
      if (n <= 0 || !el.isConnected) { clearInterval(iv); el.remove(); return; }
      if (b.textContent !== String(n)) { b.textContent = n; b.style.animation = 'none'; void b.offsetWidth; b.style.animation = ''; }
    }, 60);
    b.textContent = '3';
    setTimeout(() => { clearInterval(iv); el.remove(); }, HX_COUNT_MS);
  }
  const HX_INIT ={ red: 2, green: 2, blue: 2, rainbow: 1 };
  function h13Html(m) {
    const H = Heavy13, act = (n) => m.pre + n;
    const cname = (c) => H.NAME[c];
    const sumOf = (c) => m.peds[c].reduce((a, b) => a + b, 0);
    const sec = Math.ceil(m.left / 1000);
    // 새로 올라온 큐브는 위에서 떨어진다 (다시 그려져도 남은 시간만큼 이어서 재생)
    const an = (h13Anim[m.pre] = h13Anim[m.pre] || { cnt: {}, t: {} }), nowT = Date.now();
    H.COLORS.forEach((c) => {
      const n = m.peds[c].length, prev = an.cnt[c];
      if (prev !== undefined && n > prev) for (let i = prev; i < n; i++) an.t[c + i] = nowT;
      if (prev !== undefined && n < prev) for (let i = n; i < prev; i++) delete an.t[c + i];
      an.cnt[c] = n;
    });
    const cubeHtml = (c, v, i) => {
      const el = nowT - (an.t[c + i] || 0);
      return an.t[c + i] && el < 800 ? `<div class="hx-cube hx-drop" style="animation-delay:-${el}ms">${v}</div>` : `<div class="hx-cube">${v}</div>`;
    };
    const pedHtml = (c) => `<div class="hx-ped"><div class="hx-top">${m.peds[c].map((v, i) => cubeHtml(c, v, i)).join('')}</div><div class="hx-box ${c}"></div><div class="hx-sum">${sumOf(c)}<small>/13</small></div></div>`;
    const peds = `<div class="hx-peds">${H.COLORS.map(pedHtml).join('')}</div>`;
    const seat = (id) => {
      const s = m.seat[id] || {};
      const card = s.card !== null && s.card !== undefined ? `<div class="hx-pcard">${s.card}</div>` : '<div class="hx-pcard back"></div>';
      const dot = s.chip ? `<div class="hx-dot ${s.chip}"></div>` : '<div class="hx-dot q"></div>';
      const cls = `${id === m.me ? 'me' : ''} ${s.turn ? 'turn' : ''}`;
      return `<div class="hx-seat ${cls}"><div class="hx-picks">${card}${dot}</div><div class="hx-avatar"></div>${id === m.lead ? '<span class="hx-lead">선</span>' : ''}<div class="hx-nm">${m.nm(id)}</div><span class="hx-coin">${m.penalty[id]}</span>${s.status ? `<br><span class="hx-status ${s.turn ? 'on' : ''}">${s.status}</span>` : ''}</div>`;
    };
    const seats = `<div class="hx-seats">${m.order.map(seat).join('')}</div>`;
    const badge = `<div class="hx-badge"><small>${m.roundText}</small><b>무거운 13</b></div>`;
    const bar = (total) => `<div class="hx-bar"><i id="hxbar" data-total="${total}" style="width:${Math.min(100, Math.round((m.left / total) * 100))}%"></i></div>`;
    const timer = (low) => `<span class="hx-time ${low ? 'low' : ''}" id="timer">${sec}</span>`;
    const feed = ''; // 진행 기록은 보여주지 않는다

    if (m.phase === 'submit') {
      let panel;
      if (m.spectator || m.done) {
        panel = `<div class="hx-panel"><div class="hx-say">${m.spectator ? '다들 낼 카드를 고르는 중…' : '제출했어요. 다른 사람을 기다리는 중…'} ${timer(sec <= 10)}초</div>${bar(m.total)}</div>`;
      } else {
        const h = m.hand, sel = m.sel;
        const cards = [0, 1, 2, 3, 4, 5, 6].map((c) => `<button class="hx-card ${sel.card === c ? 'sel' : ''}" data-act="${act('Card')}" data-v="${c}" ${h.cards.includes(c) ? '' : 'disabled'}>${c}</button>`).join('');
        const chips = ['red', 'green', 'blue', 'rainbow'].map((k) => [...Array(HX_INIT[k])].map((_, i) => {
          const avail = i < h.chips[k];
          return `<button class="hx-chip ${k} ${avail && i === 0 && sel.chip === k ? 'sel' : ''}" title="${cname(k)}" data-act="${act('Chip')}" data-v="${k}" ${avail ? '' : 'disabled'}></button>`;
        }).join('')).join('');
        panel = `<div class="hx-panel"><div class="hx-say">바위 카드와 색깔 칩을 제출해주세요. ${timer(sec <= 10)}초</div>${bar(m.total)}
          <div class="hx-cards">${cards}</div><div class="hx-chips">${chips}</div>
          <button class="hx-go" data-act="${act('Submit')}" ${sel.card !== null && sel.chip ? '' : 'disabled'}>제출</button></div>`;
      }
      return `<div class="hx-stage">${badge}${peds}${seats}${panel}${feed}${m.extra || ''}</div>`;
    }

    // 올리는 단계 / 라운드 사이
    const cur = m.cur;
    let who;
    if (cur) {
      const s = m.seat[cur.id] || {};
      const dotCls = cur.chip === 'rainbow' ? 'rainbow' : cur.chip;
      who = `<div class="hx-curwho"><div class="hx-avatar"></div><span class="hx-status on">${cur.id === m.me ? '내 차례' : '차례'}</span><div class="hx-nm">${m.nm(cur.id)} · 벌점 <span class="hx-coin">${m.penalty[cur.id]}</span></div></div>
        <div class="hx-bigcard">${cur.card}</div><div class="hx-bigdot ${dotCls}"></div>`;
    } else who = '<div class="hx-curwho"><p class="hx-say">라운드 종료</p></div>';
    let btns = '';
    if (cur && cur.id === m.me) {
      const list = cur.chip === 'rainbow' ? H.COLORS : [cur.chip];
      btns = `<div class="hx-btns">${list.map((c) => `<button class="b-${c}" data-act="${act('Place')}" data-v="${c}">${cname(c)}에 올리기</button>`).join('')}${cur.canPass ? `<button class="b-pass" data-act="${act('Pass')}">패스</button>` : ''}</div>`;
    }
    const tline = cur ? `<div class="hx-say center">${timer(sec <= 5)}초</div>${bar(m.total)}` : '';
    return `<div class="hx-stage">${badge}<div class="hx-center">${who}${peds}</div>${tline}${btns}${seats}${feed}${m.extra || ''}</div>`;
  }
  function h13Bar(leftMs) {
    const b = document.getElementById('hxbar');
    if (b) b.style.width = Math.max(0, Math.min(100, (leftMs / +b.dataset.total) * 100)) + '%';
  }

  /* ---------- 무거운 13 ---------- */
  function runHeavy() {
    const H = Heavy13;
    const alive = Core.alivePlayers(S);
    const meAlive = me().alive;
    const seatIds = Core.shuffle(alive.map((p) => p.id)); // 시계방향 좌석(무작위 고정)
    const hostId = meAlive ? 'p0' : seatIds[0];
    const lead = S.round === 0 ? hostId : seatIds.includes(S.lastWinner) ? S.lastWinner : seatIds[0];
    const G = H.create(seatIds, lead);
    let P = null;
    let phase = 'submit';
    let subs = {};
    let sel = { card: null, chip: null };
    let feed = [];
    let deadline = 0;
    let fast = false;

    const nm = (id) => esc(byId(id).name);
    const cname = (c) => H.NAME[c];
    const secLeft = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const push = (t) => { feed.push(t); if (feed.length > 6) feed.shift(); };

    const nmKey = nm;
    const skipBtn = () => (!meAlive && !fast ? '<button class="btn secondary" data-act="hvFast">끝까지 건너뛰기</button>' : '');

    function modelBase(phase_) {
      const penalty = {};
      G.order.forEach((id) => { penalty[id] = G.penalty[id]; });
      return {
        pre: 'hv', roundText: `${S.round + 1} / ${S.totalRounds}판 · ${Math.min(G.round + 1, H.ROUNDS)}/${H.ROUNDS}R (세트 ${Math.floor(Math.min(G.round, H.ROUNDS - 1) / H.SET) + 1}/2)${meAlive ? '' : ' · 관전 중'}`,
        spectator: !meAlive, peds: G.pedestals, order: G.order, nm, lead: G.lead, penalty, me: 'p0', phase: phase_,
        left: Math.max(0, deadline - Date.now()), feedHtml: feed.map((f) => `<p>${f}</p>`).join(''), extra: skipBtn(),
      };
    }

    function renderSubmit() {
      const m = modelBase('submit');
      m.total = 45000;
      m.hand = G.hands.p0;
      m.sel = sel;
      m.done = !!subs.p0;
      m.seat = {};
      G.order.forEach((id) => {
        m.seat[id] = id === 'p0' ? { card: sel.card, chip: sel.chip, status: '' } : { card: null, chip: null, status: subs[id] ? '제출 완료' : '고르는 중' };
      });
      $app.innerHTML = h13Html(m);
    }

    function renderPlace(cur) {
      const m = modelBase('place');
      m.total = 20000;
      m.cur = cur ? { id: cur.id, card: cur.card, chip: cur.chip, canPass: cur.canPass } : null;
      m.seat = {};
      P.order.forEach((id) => {
        const s = P.subs[id];
        m.seat[id] = { card: s.card, chip: P.placedColor[id] || (s.chip === 'rainbow' ? 'rainbow' : s.chip), turn: !!(cur && cur.id === id), status: P.done[id] ? '완료' : cur && cur.id === id ? '차례' : P.passed[id] ? '패스' : '대기' };
      });
      $app.innerHTML = h13Html(m);
    }

    function startRound() {
      H.startRound(G);
      subs = {};
      sel = { card: null, chip: null };
      alive.forEach((p) => { if (p.isAI) subs[p.id] = H.aiSubmit(G, p.id); });
      if (!meAlive) return beginPlace();
      phase = 'submit';
      deadline = Date.now() + 45000;
      renderSubmit();
    }
    function submitMine(auto) {
      if (phase !== 'submit') return;
      let { card, chip } = sel;
      if (!(card !== null && chip && H.validSubmit(G, 'p0', card, chip))) {
        // 시간 초과 등: 고른 것은 살리고 나머지는 무작위
        const o = H.options(G, 'p0');
        const m = o.filter((x) => (card === null || x.card === card) && (!chip || x.chip === chip));
        const pick = (m.length ? m : o)[Math.floor(Math.random() * (m.length ? m.length : o.length))];
        card = pick.card;
        chip = pick.chip;
      }
      subs.p0 = { card, chip };
      beginPlace();
    }
    function beginPlace() {
      P = H.beginPlacement(G, subs);
      phase = 'place';
      push(`<b>라운드 ${G.round + 1}</b> 공개 순서: ${P.order.map((id) => nm(id)).join(' → ')}`);
      step();
    }
    function apply(id, act) {
      if (act.type === 'pass') {
        H.pass(G, P, id);
        push(`${nm(id)} 패스`);
      } else {
        const ev = H.place(G, P, id, act.color);
        push(`${nm(id)}: ${cname(ev.color)}에 ${ev.value}${ev.exploded ? ` → <b class="boom">폭발! 큐브 ${ev.taken}개 가져가 벌점 +${ev.taken}</b>` : ` (합 ${ev.total})`}`);
      }
    }
    function step() {
      const cur = H.current(G, P);
      if (!cur) return endRoundH();
      if (byId(cur.id).isAI) {
        if (!fast) renderPlace(cur);
        stepTimer = setTimeout(() => {
          apply(cur.id, H.aiAct(G, P, cur.id));
          step();
        }, fast ? 0 : 2200);
      } else {
        deadline = Date.now() + 20000;
        renderPlace(cur);
      }
    }
    function endRoundH() {
      H.endRound(G, P);
      if (H.finished(G)) return finish();
      if (!fast) renderPlace(null);
      stepTimer = setTimeout(startRound, fast ? 0 : 4500);
    }
    function finish() {
      stopTicker();
      const entries = alive.map((p) => ({ id: p.id, key: [-G.penalty[p.id], -G.lastPen[p.id]], tb: 0 }));
      const detail = (id) => `<span class="meta">벌점 ${G.penalty[id]}</span>`;
      finishRound(entries, { detail });
    }

    function tick() {
      const t = document.getElementById('timer');
      const cur = phase === 'place' && P ? H.current(G, P) : null;
      if (t && (phase === 'submit' || (cur && cur.id === 'p0'))) {
        t.textContent = secLeft();
        t.classList.toggle('low', secLeft() <= 10);
        h13Bar(deadline - Date.now());
      }
      if (Date.now() < deadline) return;
      if (phase === 'submit' && meAlive && !subs.p0) submitMine(true);
      else if (cur && cur.id === 'p0') {
        apply('p0', H.aiAct(G, P, 'p0'));
        step();
      }
    }

    A.hvCard = (e) => { sel.card = +e.dataset.v; renderSubmit(); };
    A.hvChip = (e) => { sel.chip = e.dataset.v; renderSubmit(); };
    A.hvSubmit = () => submitMine(false);
    A.hvPlace = (e) => {
      const cur = H.current(G, P);
      if (!cur || cur.id !== 'p0') return;
      apply('p0', { type: 'place', color: e.dataset.v });
      step();
    };
    A.hvPass = () => {
      const cur = H.current(G, P);
      if (!cur || cur.id !== 'p0' || !cur.canPass) return;
      apply('p0', { type: 'pass' });
      step();
    };
    A.hvFast = () => { fast = true; };

    stopTicker();
    ticker = setInterval(tick, 250);
    startRound();
    window.scrollTo(0, 0);
  }

  // 벽바둑 판 그리기 (혼자 하기·온라인 공용)
  function wgBoardSvg(m) {
    const WG = Wallgo, { pre, W, interactive, sub, sel, selMoves, moved, flash, colorOf } = m;
    const CELL = 44, PAD = 8, SIZE = WG.N * CELL + PAD * 2;
      const a = WG.analyze(W);
      const X = (c) => PAD + c * CELL, Y = (r) => PAD + r * CELL;
      let s = `<svg class="board" viewBox="0 0 ${SIZE} ${SIZE}" xmlns="http://www.w3.org/2000/svg">`;
      s += `<rect x="0" y="0" width="${SIZE}" height="${SIZE}" rx="10" fill="#2b2358"/>${clDefs()}`;
      for (let r = 0; r < WG.N; r++) {
        for (let c = 0; c < WG.N; c++) {
          const reg = a.regions[a.cellRegion[r][c]];
          const owners = Object.keys(reg.counts);
          const tint = W.phase === 'play' && owners.length === 1 ? colorOf(owners[0]) : null;
          s += `<rect x="${X(c)}" y="${Y(r)}" width="${CELL}" height="${CELL}" fill="${tint || '#272b38'}" fill-opacity="${tint ? 0.3 : 1}" stroke="#14161c" stroke-width="1" ${interactive ? `data-act="${pre}Cell" data-r="${r}" data-c="${c}"` : ''}/>`;
        }
      }
      // 이동 가능 칸
      if (interactive && sub === 'select' && sel) {
        selMoves.forEach((m) => {
          const cx = X(m.to[1]) + CELL / 2, cy = Y(m.to[0]) + CELL / 2;
          s += `<circle cx="${cx}" cy="${cy}" r="${m.broke ? 9 : 6}" fill="${m.broke ? 'none' : '#fff'}" stroke="#fff" stroke-width="${m.broke ? 3 : 0}" stroke-dasharray="${m.broke ? '3 3' : ''}" fill-opacity="0.85" pointer-events="none"/>`;
        });
      }
      // 방금 세운 벽 / 움직인 말: 옅은 빛 (2초)
      if (flash && flash.wall) {
        const k = flash.wall;
        const [r, c] = k.slice(1).split(',').map(Number);
        const [x1, y1, x2, y2] = k[0] === 'H' ? [X(c), Y(r + 1), X(c + 1), Y(r + 1)] : [X(c + 1), Y(r), X(c + 1), Y(r + 1)];
        s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#ffe9a8" stroke-width="16" stroke-linecap="round" stroke-opacity="0.4" pointer-events="none" class="glow"/>`;
      }
      if (flash && flash.piece) {
        s += `<circle cx="${X(flash.piece.c) + CELL / 2}" cy="${Y(flash.piece.r) + CELL / 2}" r="23" fill="#ffe9a8" fill-opacity="0.4" pointer-events="none" class="glow"/>`;
      }
      // 벽
      W.walls.forEach((k) => {
        const [t, rest] = [k[0], k.slice(1)];
        const [r, c] = rest.split(',').map(Number);
        if (t === 'H') s += `<line x1="${X(c)}" y1="${Y(r + 1)}" x2="${X(c + 1)}" y2="${Y(r + 1)}" stroke="#f5f5f0" stroke-width="6" stroke-linecap="round" pointer-events="none"/>`;
        else s += `<line x1="${X(c + 1)}" y1="${Y(r)}" x2="${X(c + 1)}" y2="${Y(r + 1)}" stroke="#f5f5f0" stroke-width="6" stroke-linecap="round" pointer-events="none"/>`;
      });
      // 말
      W.pieces.forEach((p) => {
        const cx = X(p.c) + CELL / 2, cy = Y(p.r) + CELL / 2;
        const on = (sel && sel === p) || (moved && moved === p);
        const stroke = on ? '#fff' : '#14161c';
        if (p.type === 'circle') s += `<circle cx="${cx}" cy="${cy}" r="14" fill="${colorOf(p.owner)}" stroke="${stroke}" stroke-width="${on ? 3 : 2}" pointer-events="none"/>`;
        else s += `<rect x="${cx - 13}" y="${cy - 13}" width="26" height="26" rx="3" fill="${colorOf(p.owner)}" stroke="${stroke}" stroke-width="${on ? 3 : 2}" pointer-events="none"/>`;
      });
      // 벽 설치 후보 면
      if (interactive && sub === 'wall' && moved) {
        WG.wallFaces(W, moved.r, moved.c).forEach((d) => {
          const r = moved.r, c = moved.c;
          let x1, y1, x2, y2;
          if (d === 0) { x1 = X(c); y1 = Y(r); x2 = X(c + 1); y2 = y1; }
          else if (d === 2) { x1 = X(c); y1 = Y(r + 1); x2 = X(c + 1); y2 = y1; }
          else if (d === 3) { x1 = X(c); y1 = Y(r); x2 = x1; y2 = Y(r + 1); }
          else { x1 = X(c + 1); y1 = Y(r); x2 = x1; y2 = Y(r + 1); }
          s += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#e8b93c" stroke-width="9" stroke-linecap="round" stroke-opacity="0.9" data-act="${pre}Wall" data-d="${d}" style="cursor:pointer"/>`;
        });
      }
      s += '</svg>';
      return s;
  }

  /* ---------- 벽바둑 ---------- */
  function runWall() {
    const WG = Wallgo;
    const alive = Core.alivePlayers(S);
    const meAlive = me().alive;
    const G = WG.create(Core.shuffle(alive.map((p) => p.id)));
    const COLORS = ['#e5484d', '#4c8dff', '#e8b93c'];
    const colorOf = (pid) => COLORS[G.order.indexOf(pid)];
    const isAI = (pid) => byId(pid).isAI;
    const nm = (pid) => esc(byId(pid).name);
    const CELL = 44, PAD = 8, SIZE = WG.N * CELL + PAD * 2;

    let sub = 'select'; // 내 차례의 단계: select(말 선택/이동) → wall(벽 설치)
    let sel = null;
    let selMoves = [];
    let moved = null;
    let fast = false;
    let deadline = 0;
    let flash = null; // 방금 둔 수 표시: { piece, wall }
    let flashTimer = null;

    const secLeft = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const myTurnPid =() => (G.phase === 'place' ? G.seq[G.seqIdx].pid : G.order[G.turn]);
    const isMyTurn = () => !G.over && meAlive && myTurnPid() === 'p0';

    function boardSvg(interactive) {
      return wgBoardSvg({ pre: 'wg', W: G, interactive, sub, sel, selMoves, moved, flash, colorOf });
    }

    function infoText() {
      if (G.over) return '게임 종료';
      const pid = myTurnPid();
      if (G.phase === 'place') {
        const t = G.seq[G.seqIdx].type === 'circle' ? '동그라미 ●' : '네모 ■';
        return pid === 'p0' && meAlive ? `내 말(${t})을 놓을 빈 칸을 누르세요` : `${nm(pid)}: ${t} 말을 놓는 중…`;
      }
      if (pid !== 'p0' || !meAlive) return `${nm(pid)} 차례…`;
      if (sub === 'wall') return '벽을 세울 면(노란 선)을 누르세요';
      if (!sel) return '움직일 내 말을 누르세요';
      return `이동할 칸을 누르세요${selMoves.some((m) => m.broke) ? ' (점선 원 = 벽 부수기)' : ''}`;
    }

    function render() {
      if (fast) return;
      const a = WG.analyze(G);
      const pills = G.order
        .map((id) => `<span class="pill" style="border-left:6px solid ${colorOf(id)}">${nm(id)} ${G.phase === 'play' ? a.scores[id].score + '칸' : ''}${G.order.length === 3 ? ` · 부수기 ${G.breaks[id]}` : ''}</span>`)
        .join('');
      const actor = G.over ? false : isMyTurn();
      $app.innerHTML = `
        <div class="topbar"><span class="pill">${S.round + 1} / ${S.totalRounds}판</span><span class="pill">벽바둑 ${G.order.length}인</span>${meAlive ? '' : '<span class="pill warn">관전 중</span>'}</div>
        <div class="timer ${secLeft() <= 15 ? 'low' : ''}" id="timer">${actor ? fmtTime(secLeft()) : '·'}</div>
        <p class="sub">${infoText()}</p>
        ${boardSvg(actor)}
        <div class="seg" style="gap:6px">${pills}</div>
        ${actor && sub === 'select' && sel ? '<button class="btn secondary" data-act="wgCancel">말 선택 취소</button>' : ''}
        ${!meAlive && !fast ? '<button class="btn secondary" data-act="wgFast">끝까지 건너뛰기</button>' : ''}
        <p class="muted center">● 동그라미: 1칸 또는 1칸+90° 꺾기 · ■ 네모: 직진 1~2칸<br>이동 후 그 말의 네 면 중 한 곳에 벽을 세웁니다.</p>`;
    }

    function showFlash(t) {
      const f = { piece: t.piece, wall: t.face === null ? null : WG.edgeKey(t.piece.r, t.piece.c, t.face) };
      flash = f;
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => {
        if (flash !== f || G.over) return;
        flash = null;
        render();
      }, 2000);
    }

    function advance() {
      if (G.over) return finish();
      const pid = myTurnPid();
      if (isAI(pid) || !meAlive || pid !== 'p0') {
        render();
        stepTimer = setTimeout(() => {
          if (G.phase === 'place') {
            const [r, c] = WG.aiPlace(G, pid);
            WG.place(G, r, c);
          } else {
            const t = WG.aiTurn(G, pid);
            WG.applyTurn(G, t);
            if (!fast) showFlash(t);
          }
          advance();
        }, fast ? 0 : G.phase === 'place' ? 700 : 1800);
      } else {
        sub = 'select';
        sel = null;
        selMoves = [];
        moved = null;
        deadline = Date.now() + 90000;
        render();
      }
    }

    function finishTurn() {
      sel = null; selMoves = []; moved = null; sub = 'select';
      WG.endTurn(G);
      advance();
    }

    function finish() {
      stopTicker();
      if (flashTimer) clearTimeout(flashTimer);
      flash = null;
      const a = WG.analyze(G);
      const entries = alive.map((p) => ({ id: p.id, key: [a.scores[p.id].score, a.scores[p.id].max], tb: 0 }));
      const top = `<div class="card-box"><h3>최종 보드</h3>${boardSvg(false)}${a.single ? '' : '<p class="muted">더 이상 움직일 수 없어 종료했습니다. (말이 섞인 구역은 점수 없음)</p>'}</div>`;
      const detail = (id) => `<span class="meta">${a.scores[id].score}칸<br>최대 ${a.scores[id].max}</span>`;
      finishRound(entries, { top, detail });
    }

    function tick() {
      const t = document.getElementById('timer');
      if (t && isMyTurn()) {
        t.textContent = fmtTime(secLeft());
        t.classList.toggle('low', secLeft() <= 15);
      }
      if (!isMyTurn() || Date.now() < deadline) return;
      // 시간 초과: 무작위 합법 수
      if (G.phase === 'place') {
        const cells = WG.emptyCells(G);
        const [r, c] = cells[Math.floor(Math.random() * cells.length)];
        WG.place(G, r, c);
        advance();
      } else if (sub === 'wall' && moved) {
        const f = WG.wallFaces(G, moved.r, moved.c);
        WG.applyWall(G, moved.r, moved.c, f[Math.floor(Math.random() * f.length)]);
        finishTurn();
      } else {
        const t2 = WG.randomTurn(G, 'p0');
        if (t2) WG.applyTurn(G, t2);
        else WG.endTurn(G);
        sel = null; selMoves = []; moved = null; sub = 'select';
        advance();
      }
    }

    A.wgCell = (el) => {
      if (!isMyTurn()) return;
      const r = +el.dataset.r, c = +el.dataset.c;
      if (G.phase === 'place') {
        if (WG.place(G, r, c)) advance();
        return;
      }
      if (sub !== 'select') return;
      const p = WG.pieceAt(G, r, c);
      if (p && p.owner === 'p0') {
        sel = p;
        selMoves = WG.moves(G, p);
        render();
        return;
      }
      const mv = sel && selMoves.find((m) => m.to[0] === r && m.to[1] === c);
      if (!mv) return;
      WG.applyMove(G, sel, mv);
      moved = sel;
      sel = null;
      selMoves = [];
      if (!WG.wallFaces(G, moved.r, moved.c).length) return finishTurn();
      sub = 'wall';
      render();
    };
    A.wgWall = (el) => {
      if (!isMyTurn() || sub !== 'wall' || !moved) return;
      WG.applyWall(G, moved.r, moved.c, +el.dataset.d);
      finishTurn();
    };
    A.wgCancel = () => { sel = null; selMoves = []; render(); };
    A.wgFast = () => { fast = true; };

    stopTicker();
    ticker = setInterval(tick, 250);
    advance();
    window.scrollTo(0, 0);
  }

  /* ---------- 그라데이션 ---------- */
  const gradCfg = { level: 'normal', mode: 'single' };
  const GRAD_LEVELS = [['easy', '쉬움'], ['normal', '보통'], ['hard', '어려움']];

  function gradStart() {
    const seg = (items, cur, act) =>
      `<div class="seg">${items.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" data-act="${act}" data-v="${v}">${l}</button>`).join('')}</div>`;
    show(`
      <h2>그라데이션</h2>
      <div class="card-box rules">
        <p>숫자 큐브를 통에 숨기고 겨루는 1:1 심리전입니다.</p>
        <ul>
          <li>0~9 큐브(각 2개) 중 7개를 골라 7개 통에 <b>왼쪽→오른쪽 오름차순</b>으로 배치. 합계 30 이하, 제한 5분.</li>
          <li>통 색: 검정·진한 회색·밝은 회색·흰색·밝은 회색·진한 회색·검정. 가운데로 갈수록 중간 숫자예요.</li>
          <li>선공이 통 1개를 내면 후공은 <b>색만 보고</b> 자기 통을 냅니다. 큰 숫자가 1점, 같으면 0점.</li>
          <li>이긴 사람이 다음 선공. 7라운드 뒤 점수가 높은 쪽이 승리하고, 동점이면 다시 배치해 재대결합니다.</li>
        </ul>
      </div>
      <div class="card-box"><h3>AI 난이도</h3>${seg(GRAD_LEVELS, gradCfg.level, 'gdLevel')}
        <h3>게임 모드</h3>${seg([['single', '단판'], ['streak', '2연승']], gradCfg.mode, 'gdMode')}
        <p class="muted">2연승: 먼저 연속으로 두 판을 이기는 쪽이 최종 승리</p></div>
      <button class="btn" data-act="gdBegin">게임 시작</button>
      <button class="btn secondary" data-act="practiceMenu">돌아가기</button>
    `);
  }

  function startGradationRound() {
    const alive = Core.alivePlayers(S);
    const opp = alive.find((p) => p.id !== 'p0');
    if (!me().alive) return runGradation({ watch: true, ids: alive.map((p) => p.id) });
    // 탈락제에서는 단판, AI 난이도는 AI의 실력치로 결정
    const level = opp.memory < 0.78 ? 'easy' : opp.memory < 0.88 ? 'normal' : 'hard';
    runGradation({ practice: false, level, mode: 'single', oppId: opp.id });
  }

  function runGradation(cfg) {
    const GE = Gradation, AI = GradAI, V = GradView;

    // 관전(내가 탈락): AI끼리 바로 진행해 결과만 보여 줌
    if (cfg.watch) {
      for (;;) {
        const g = GE.create(AI.arrange('normal'), AI.arrange('normal'), Math.random() < 0.5 ? 'a' : 'b');
        while (!g.over) {
          const L = g.lead, F = GE.other(L);
          GE.lead(g, L, AI.choose('normal', GE.viewFor(g, L)));
          GE.follow(g, AI.choose('normal', GE.viewFor(g, F)));
        }
        const w = GE.winner(g);
        if (!w) continue;
        const [ida, idb] = cfg.ids;
        const entries = [
          { id: ida, key: [w === 'a' ? 1 : 0, g.score.a], tb: 0 },
          { id: idb, key: [w === 'b' ? 1 : 0, g.score.b], tb: 0 },
        ];
        return finishRound(entries, { detail: (id) => `<span class="meta">${id === ida ? g.score.a : g.score.b}점</span>` });
      }
    }

    const level = cfg.level;
    const oppName = esc(byId(cfg.oppId).name);
    const meName = esc(me().name);
    const streak = { a: 0, b: 0 };
    let G = null;
    let myArr = [];
    let selBin = null;
    let lock = false;
    let lastRec = null;
    let deadline = 0;

    const secLeft = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const histHtml = () =>
      `<div class="card-box hist"><h3>라운드 기록</h3>${
        G.history.length
          ? G.history.map((h) => `<p>R${h.round} · ${meName} <b>${h.vals.a}</b> vs <b>${h.vals.b}</b> ${oppName} · ${h.winner === 'a' ? '내가 1점' : h.winner === 'b' ? 'AI 1점' : '무승부'}</p>`).join('')
          : '<p class="muted">아직 없음</p>'
      }</div>`;

    /* --- 숫자 배치 --- */
    function newGame() {
      myArr = [];
      selBin = null;
      lock = false;
      lastRec = null;
      deadline = Date.now() + 5 * 60 * 1000;
      renderArrange();
      stopTicker();
      ticker = setInterval(() => {
        const t = document.getElementById('timer');
        if (t) {
          t.textContent = fmtTime(secLeft());
          t.classList.toggle('low', secLeft() <= 30);
        }
        if (Date.now() >= deadline) finishArrange();
      }, 250);
    }

    function renderArrange() {
      const cnt = Array(10).fill(2);
      myArr.forEach((d) => cnt[d]--);
      const sum = myArr.reduce((s, x) => s + x, 0);
      const last = myArr.length ? myArr[myArr.length - 1] : 0;
      const err = myArr.length === 7 ? GE.validate(myArr) : null;
      const bins = [...Array(7)]
        .map((_, i) => V.bin({ level: GE.LEVEL[i], value: i < myArr.length ? myArr[i] : null, open: i < myArr.length }))
        .join('');
      const digits = [...Array(10).keys()]
        .map((d) => `<button data-act="gdDigit" data-v="${d}" ${cnt[d] === 0 || myArr.length >= 7 || d < last ? 'disabled' : ''}>${d}<small>×${cnt[d]}</small></button>`)
        .join('');
      $app.innerHTML = `
        <div class="topbar"><span class="pill">그라데이션 · ${GRAD_LEVELS.find((x) => x[0] === level)[1]}</span><span class="pill">숫자 배치</span></div>
        <div class="timer ${secLeft() <= 30 ? 'low' : ''}" id="timer">${fmtTime(secLeft())}</div>
        <div class="card-box"><div class="gbins">${bins}</div>
          <div class="gsum ${sum > 30 ? 'bad' : ''}">합계 ${sum} / 30</div>
          <p class="muted center">남은 큐브 ${20 - myArr.length}개 · 왼쪽→오른쪽 오름차순으로 놓아요${err ? `<br><b style="color:#ff6b6b">${err}</b>` : ''}</p></div>
        <div class="gnums">${digits}</div>
        <div class="seg"><button data-act="gdUndo">되돌리기</button><button data-act="gdReset">배치 초기화</button><button data-act="gdAuto">자동 배치</button></div>
        <button class="btn" data-act="gdDone" ${myArr.length === 7 && !err ? '' : 'disabled'}>배치 완료</button>`;
    }

    function finishArrange() {
      const arr = !GE.validate(myArr) ? myArr : GE.completePrefix(myArr) || GE.randomArrangement(); // 시간 초과: 유효한 조합으로 자동 완성
      startPlay(arr);
    }

    /* --- 대결 --- */
    function startPlay(arr) {
      stopTicker();
      myArr = arr.slice();
      G = GE.create(myArr, AI.arrange(level), Math.random() < 0.5 ? 'a' : 'b'); // 첫 선공은 무작위
      selBin = null;
      lastRec = null;
      step();
    }

    function remainingAiBins() {
      // 상대 통의 "위치"는 비공개이므로 색상별 남은 개수만으로 표시
      const left = [0, 0, 0, 0];
      GE.LEVEL.forEach((lv, i) => { if (!G.used.b[i]) left[lv]++; });
      const vis = [left[0] >= 1, left[1] >= 1, left[2] >= 1, left[3] >= 1, left[2] >= 2, left[1] >= 2, left[0] >= 2];
      return vis.map((v, i) => V.bin({ level: GE.LEVEL[i], used: !v })).join('');
    }

    function renderPlay(note) {
      let aiSlot, meSlot;
      if (lastRec) {
        const r = lastRec;
        aiSlot = `<div class="gslot">${V.bin({ level: GE.LEVEL[r.bins.b], value: r.vals.b, open: true, big: true, win: r.winner === 'b', lose: r.winner === 'a' })}<small>${oppName}</small></div>`;
        meSlot = `<div class="gslot">${V.bin({ level: GE.LEVEL[r.bins.a], value: r.vals.a, open: true, big: true, win: r.winner === 'a', lose: r.winner === 'b' })}<small>${meName}</small></div>`;
      } else {
        const p = G.pending;
        aiSlot = p && p.who === 'b' ? `<div class="gslot">${V.bin({ level: GE.LEVEL[p.bin], big: true })}<small>${oppName} 제출</small></div>` : V.emptySlot(oppName);
        meSlot = p && p.who === 'a' ? `<div class="gslot">${V.bin({ level: GE.LEVEL[p.bin], big: true })}<small>${meName} 제출</small></div>` : V.emptySlot(meName);
      }
      const mine = [...Array(7)]
        .map((_, i) =>
          V.bin({ tag: 'button', level: GE.LEVEL[i], value: myArr[i], open: true, used: G.used.a[i], selected: selBin === i, attrs: `data-act="gdBin" data-i="${i}" ${lock || G.used.a[i] ? 'disabled' : ''}` })
        )
        .join('');
      const roundShown = Math.min(G.round + (lastRec ? 0 : 1), 7);
      $app.innerHTML = `
        <div class="topbar"><span class="pill">라운드 ${roundShown}/7</span><span class="pill">${G.lead === 'a' ? '선공: 나' : '선공: ' + oppName}</span><span class="pill">${meName} ${G.score.a} : ${G.score.b} ${oppName}</span></div>
        <div class="card-box"><p class="muted center">${oppName}의 남은 통</p><div class="gbins">${remainingAiBins()}</div></div>
        <div class="duel">${aiSlot}${meSlot}</div>
        <p class="sub">${note || ''}</p>
        <div class="card-box"><p class="muted center">내 통 (숫자는 나만 보여요)</p><div class="gbins">${mine}</div></div>
        <button class="btn" data-act="gdSubmit" ${lock || selBin === null ? 'disabled' : ''}>선택한 통 제출</button>
        ${histHtml()}`;
    }

    function step() {
      if (G.over) return endGame();
      selBin = null;
      if (G.lead === 'b') {
        lock = true;
        renderPlay('AI가 통을 고르는 중…');
        stepTimer = setTimeout(() => {
          GE.lead(G, 'b', AI.choose(level, GE.viewFor(G, 'b')));
          lock = false;
          renderPlay('AI가 통을 냈어요. 색을 보고 내 통을 고르세요.');
        }, 1200);
      } else {
        lock = false;
        renderPlay('먼저 낼 통을 고르세요. 상대에게는 색만 보여요.');
      }
    }

    function reveal(rec) {
      lastRec = rec;
      lock = true;
      renderPlay(rec.winner === 'a' ? '내가 이겼어요! +1점' : rec.winner === 'b' ? 'AI가 이겼어요. +1점' : '무승부 – 점수 없음');
      stepTimer = setTimeout(() => {
        lastRec = null;
        step();
      }, 2600);
    }

    function submit() {
      if (lock || selBin === null || G.used.a[selBin]) return;
      lock = true;
      const bin = selBin;
      if (G.lead === 'a') {
        GE.lead(G, 'a', bin);
        selBin = null;
        renderPlay('AI가 통을 고르는 중…');
        stepTimer = setTimeout(() => reveal(GE.follow(G, AI.choose(level, GE.viewFor(G, 'b')))), 1200);
      } else {
        reveal(GE.follow(G, bin));
      }
    }

    /* --- 종료 --- */
    function endGame() {
      const w = GE.winner(G);
      if (w === null) {
        return show(`
          <h2>동점! 재대결</h2>
          <p class="sub">${G.score.a} : ${G.score.b} — 숫자를 다시 배치해 재대결합니다.</p>
          ${histHtml()}
          <button class="btn" data-act="gdRematch">다시 배치하기</button>`);
      }
      if (!cfg.practice) {
        const entries = [
          { id: 'p0', key: [w === 'a' ? 1 : 0, G.score.a], tb: 0 },
          { id: cfg.oppId, key: [w === 'b' ? 1 : 0, G.score.b], tb: 0 },
        ];
        return finishRound(entries, { top: histHtml(), detail: (id) => `<span class="meta">${id === 'p0' ? G.score.a : G.score.b}점</span>` });
      }
      streak[w] += 1;
      streak[GE.other(w)] = 0;
      const decided = cfg.mode === 'single' || streak[w] >= 2;
      const winText = w === 'a' ? '승리!' : '패배';
      show(`
        <h1>${decided ? (w === 'a' ? '최종 승리!' : '최종 패배') : `이번 판 ${winText}`}</h1>
        <p class="sub">${meName} ${G.score.a} : ${G.score.b} ${oppName}${cfg.mode === 'streak' ? ` · 연승 ${meName} ${streak.a} / ${oppName} ${streak.b}` : ''}</p>
        ${histHtml()}
        ${decided
          ? '<button class="btn" data-act="practiceStart" data-v="gradation">다시 플레이하기</button><button class="btn secondary" data-act="home">메인 화면으로</button>'
          : '<button class="btn" data-act="gdRematch">다음 판 (2연승 모드)</button>'}`);
    }

    A.gdDigit = (e) => {
      const d = +e.dataset.v;
      const cnt = myArr.filter((x) => x === d).length;
      if (myArr.length >= 7 || cnt >= 2 || (myArr.length && d < myArr[myArr.length - 1])) return;
      myArr.push(d);
      renderArrange();
    };
    A.gdUndo = () => { myArr.pop(); renderArrange(); };
    A.gdReset = () => { myArr = []; renderArrange(); };
    A.gdAuto = () => { myArr = GE.randomArrangement(); renderArrange(); };
    A.gdDone = () => { if (!GE.validate(myArr)) finishArrange(); };
    A.gdBin = (e) => {
      if (lock) return;
      const i = +e.dataset.i;
      if (G.used.a[i]) return;
      selBin = i;
      renderPlay(G.lead === 'a' ? '이 통을 제출할까요?' : renderNote());
    };
    const renderNote = () => 'AI가 낸 통의 색을 보고 내 통을 고르세요.';
    A.gdSubmit = submit;
    A.gdRematch = newGame;

    newGame();
    window.scrollTo(0, 0);
  }

  /* ---------- 컬러 링크 ---------- */
  const clCfg = { level: 'normal', map: 'random', mode: 'single' };
  const CL_COLORS = ['#e5484d', '#f76b15', '#f5d90a', '#99d52a', '#30a46c', '#12a594', '#05a2c2', '#3e63dd', '#6e56cf', '#ab4aba', '#d6409f', '#a18072', '#8b8d98', '#eeeeee'];
  const CL_DARK_TEXT = [2, 3, 13, 12];
  // 컬러 링크 공용 머리글: 두 선수 카드 + 가운데 타이머
  function clHead(L, R, label, timerHtml) {
    const card = (p) => `<div class="clplayer ${p.act ? 'act' : ''}"><b>${p.name}</b><small>${p.status || ''}</small></div>`;
    return `<div class="clhead">${card(L)}<div class="cltimer"><small>${label || ''}</small>${timerHtml || ''}</div>${card(R)}</div>`;
  }
  function clDefs() {
    const mix = (hex, t, to) => '#' + [1, 3, 5].map((k) => Math.round(parseInt(hex.substr(k, 2), 16) * (1 - t) + to * t).toString(16).padStart(2, '0')).join('');
    return '<defs>' + CL_COLORS.map((h, c) => `<radialGradient id="clb${c}" cx="38%" cy="30%" r="75%"><stop offset="0" stop-color="${mix(h, 0.6, 255)}"/><stop offset="0.45" stop-color="${h}"/><stop offset="1" stop-color="${mix(h, 0.45, 0)}"/></radialGradient>`).join('') + '</defs>';
  } // 밝은 색은 어두운 글자

  function clStart() {
    const seg = (items, cur, act) =>
      `<div class="seg">${items.map(([v, l]) => `<button class="${v === cur ? 'on' : ''}" data-act="${act}" data-v="${v}">${l}</button>`).join('')}</div>`;
    const C = ColorLink.CFG;
    show(`
      <h2>컬러 링크</h2>
      <div class="card-box rules">
        <p>같은 색 말끼리 이을 수 있는 판인지 겨루는 1:1 전략 대결입니다.</p>
        <ul>
          <li>A~N 14가지 색, 색마다 말 2개를 두 사람이 함께 씁니다. 선공은 1개, 이후 매 차례 <b>서로 다른 색 2개</b>를 빈칸에 놓아요. (${C.PLACE_SEC}초)</li>
          <li>모든 색을 상하좌우로 <b>${C.MIN_LEN}칸 이상</b> 경로로 이을 수 있어야 하고, 경로끼리는 겹치거나 교차하면 안 돼요.</li>
          <li>연결이 불가능해지는 배치도 놓을 수 있어요. 상대가 만든 판이 불가능하다고 생각하면 <b>불가능 선언</b>!</li>
          <li>선언하면 직전에 놓은 사람이 ${C.PROOF_SEC}초 안에 모든 경로를 그려 증명해요. 증명하면 증명자 승, 못하면 선언한 사람 승.</li>
          <li>하나만 놓인 색은 짝이 놓일 빈칸(가상의 짝)까지 ${C.MIN_LEN}칸 이상 경로를 만들어야 해요.</li>
        </ul>
      </div>
      <div class="card-box"><h3>AI 난이도</h3>${seg(GRAD_LEVELS, clCfg.level, 'clLevel')}
        <h3>판</h3>${seg([['random', '랜덤']].concat(ColorLink.MAPS.map((m) => [m.id, `${m.name}`])), clCfg.map, 'clMap')}
        <p class="muted">${clCfg.map === 'random' ? '매 라운드 무작위 판' : ColorLink.MAPS.find((m) => m.id === clCfg.map).name + ' · ' + ColorLink.MAPS.find((m) => m.id === clCfg.map).level}</p>
        <h3>게임 모드</h3>${seg([['single', '단판'], ['first3', '3점 선취']], clCfg.mode, 'clMode')}</div>
      <button class="btn" data-act="clBegin">게임 시작</button>
      <button class="btn secondary" data-act="practiceMenu">돌아가기</button>
    `);
  }

  function startColorLinkRound() {
    const alive = Core.alivePlayers(S);
    const opp = alive.find((p) => p.id !== 'p0');
    const level = opp && opp.memory < 0.78 ? 'easy' : opp && opp.memory < 0.88 ? 'normal' : 'hard';
    if (!me().alive) return runColorLink({ watch: true, ids: alive.map((p) => p.id), level: 'normal' });
    runColorLink({ practice: false, level, map: 'random', mode: 'single', oppId: opp.id });
  }

  function runColorLink(cfg) {
    const CLN = ColorLink, AIc = ColorLinkAI, CFG = CLN.CFG;
    const level = cfg.level;

    // 관전(내가 탈락): AI끼리 진행 후 결과만 표시
    if (cfg.watch) {
      show(`<h2>컬러 링크</h2><div class="card-box center"><div class="big-emoji">⏳</div><p>AI끼리 대결하는 중…</p></div>`);
      const mine = [];
      const t = Core.shuffle(cfg.ids);
      const simRound = (done) => {
        const S2 = CLN.newState(CLN.makeBoard(CLN.MAPS[Math.floor(Math.random() * CLN.MAPS.length)].id));
        let turn = Math.random() < 0.5 ? 0 : 1, moves = 0, last = null;
        const declare = (who) => AIc.prove(S2, 'normal', (paths) => done(paths && CLN.validateProof(S2, paths).ok ? last : who));
        const step = () => {
          const need = moves === 0 ? 1 : 2;
          if (!CLN.canPlace(S2, need)) return declare(turn);
          const go = () => AIc.chooseTurn(S2, need, 'normal', (pl) => { CLN.applyPlacement(S2, pl); moves++; last = turn; turn = 1 - turn; step(); });
          if (moves > 0) AIc.shouldDeclare(S2, 'normal', (d) => (d ? declare(turn) : go()));
          else go();
        };
        step();
      };
      const sc = [0, 0];
      (function loop() {
        simRound((w) => {
          sc[w]++;
          if (sc[0] === 0 && sc[1] === 0) return loop();
          const entries = t.map((id, k) => ({ id, key: [sc[k] > sc[1 - k] ? 1 : 0, sc[k]], tb: 0 }));
          finishRound(entries, { detail: (id) => `<span class="meta">${sc[t.indexOf(id)]}점</span>` });
        });
      })();
      return mine;
    }

    const oppName = esc(byId(cfg.oppId).name);
    const meName = esc(me().name);
    const sc = { me: 0, ai: 0 };
    const history = [];
    const stats = { meOk: 0, meFail: 0, aiOk: 0, aiFail: 0 };
    let roundNo = 0, board = null, St = null;
    let turn = 'me', moves = 0, last = null, declarer = null;
    let pending = [], selColor = null, msg = '';
    let phase = 'place';
    let deadline = 0, token = 0;
    let flash = [];
    let flashSeq = 0;
    let proof = { paths: {}, sel: null };
    let resultInfo = null;
    let dragging = false, dragLast = -1;

    const other = (w) => (w === 'me' ? 'ai' : 'me');
    const secLeft = () => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    const needNow = () => (moves === 0 ? 1 : 2);
    const nameOf = (w) => (w === 'me' ? meName : oppName);
    const pickMap = () => (cfg.map && cfg.map !== 'random' ? cfg.map : CLN.MAPS[Math.floor(Math.random() * CLN.MAPS.length)].id);

    /* ---------- 그리기 ---------- */
    function boardSvg(mode, paths) {
      const B = board;
      const CELL = Math.min(64, Math.floor(600 / Math.max(B.R, B.C))), PADD = 10;
      const W = B.C * CELL + PADD * 2, H = B.R * CELL + PADD * 2;
      const X = (i) => PADD + (i % B.C) * CELL + CELL / 2, Y = (i) => PADD + Math.floor(i / B.C) * CELL + CELL / 2;
      let s = `<svg class="board" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" rx="10" fill="#2b2358"/>${clDefs()}`;
      for (let i = 0; i < B.N; i++) {
        if (!B.mask[i]) continue;
        const attr = mode === 'place' ? `data-act="clCell" data-i="${i}"` : mode === 'proof' ? `data-cl-proof data-i="${i}"` : '';
        s += `<rect x="${PADD + (i % B.C) * CELL}" y="${PADD + Math.floor(i / B.C) * CELL}" width="${CELL}" height="${CELL}" fill="#cfd3da" stroke="#8b919d" ${attr}/>`;
      }
      // 경로 (코드로 실시간 생성)
      if (paths) {
        const pcs = CLN.piecesOf(St);
        Object.keys(paths).forEach((c) => {
          const p = paths[c];
          if (!p || p.length < 2) return;
          const pts = p.map((i) => `${X(i)},${Y(i)}`).join(' ');
          s += `<polyline points="${pts}" fill="none" stroke="${CL_COLORS[c]}" stroke-width="${CELL * 0.3}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.85" pointer-events="none"/>`;
          if (mode === 'result') s += `<polyline points="${pts}" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="clflow" pointer-events="none"/>`;
          const end = p[p.length - 1];
          if (pcs[c].length === 1 && p.length > 1 && St.cells[end] === -1) s += `<circle cx="${X(end)}" cy="${Y(end)}" r="${CELL * 0.3}" fill="none" stroke="${CL_COLORS[c]}" stroke-width="3" stroke-dasharray="4 3" pointer-events="none"/><text x="${X(end)}" y="${Y(end) + 4}" text-anchor="middle" font-size="${CELL * 0.3}" font-weight="800" fill="${CL_COLORS[c]}" pointer-events="none">${CLN.LETTERS[c]}</text>`;
        });
      }
      // 말
      for (let i = 0; i < B.N; i++) {
        const c = St.cells[i];
        if (c < 0) continue;
        const ring = flash.includes(i) ? `<circle cx="${X(i)}" cy="${Y(i)}" r="${CELL * 0.46}" fill="none" stroke="#fff" stroke-width="3" class="clpulse" pointer-events="none"/>` : '';
        s += `${ring}<circle cx="${X(i)}" cy="${Y(i)}" r="${CELL * 0.36}" fill="url(#clb${c})" stroke="rgba(0,0,0,0.25)" stroke-width="1" pointer-events="none"/><text x="${X(i)}" y="${Y(i) + CELL * 0.12}" text-anchor="middle" font-size="${CELL * 0.36}" font-weight="800" fill="${CL_DARK_TEXT.includes(c) ? '#14161c' : '#fff'}" pointer-events="none">${CLN.LETTERS[c]}</text>`;
      }
      // 배치 대기 중인 말 (아직 확정 전)
      pending.forEach((p) => {
        s += `<circle cx="${X(p.cell)}" cy="${Y(p.cell)}" r="${CELL * 0.36}" fill="url(#clb${p.color})" fill-opacity="0.8" stroke="#fff" stroke-width="2.5" stroke-dasharray="5 3" pointer-events="none"/><text x="${X(p.cell)}" y="${Y(p.cell) + CELL * 0.12}" text-anchor="middle" font-size="${CELL * 0.36}" font-weight="800" fill="${CL_DARK_TEXT.includes(p.color) ? '#14161c' : '#fff'}" pointer-events="none">${CLN.LETTERS[p.color]}</text>`;
      });
      // 증명 중 선택한 색의 마지막 칸 강조
      if (mode === 'proof' && proof.sel !== null) {
        const p = proof.paths[proof.sel];
        if (p && p.length) s += `<circle cx="${X(p[p.length - 1])}" cy="${Y(p[p.length - 1])}" r="${CELL * 0.14}" fill="#fff" pointer-events="none"/>`;
      }
      return s + '</svg>';
    }

    const scoreBar = () =>
      `<div class="topbar"><span class="pill">라운드 ${roundNo}</span><span class="pill">${meName} ${sc.me} : ${sc.ai} ${oppName}</span><span class="pill ${phase === 'place' ? 'ok' : ''}">${board ? board.name : ''}</span></div>`;

    function palette(selectable) {
      return `<div class="clpal">${CLN.LETTERS.split('')
        .map((L, c) => {
          const left = CLN.CFG.PER_COLOR - St.counts[c] - pending.filter((p) => p.color === c).length;
          const dis = !selectable || left <= 0;
          return `<button class="clchip ${selColor === c ? 'sel' : ''}" style="--c:${CL_COLORS[c]};color:${CL_DARK_TEXT.includes(c) ? '#14161c' : '#fff'}" data-act="clColor" data-v="${c}" ${dis ? 'disabled' : ''}>${L}<small>×${Math.max(0, left)}</small></button>`;
        })
        .join('')}</div>`;
    }

    function render() {
      const me_ = (act, status) => ({ name: meName, act, status });
      const op_ = (act, status) => ({ name: oppName, act, status });
      const bn = board ? esc(board.name) : '';
      const tm = (cls, v) => `<div class="timer ${cls}" id="timer">${v}</div>`;
      if (phase === 'place') {
        const mineTurn = turn === 'me';
        const need = needNow();
        $app.innerHTML = `${clHead(me_(mineTurn, `${sc.me}점${mineTurn ? ' · 배치 중' : ''}`), op_(!mineTurn, `${sc.ai}점${mineTurn ? '' : ' · 배치 중'}`), `${mineTurn ? '내 차례' : oppName + ' 차례'} · ${bn}`, tm(secLeft() <= 10 ? 'low' : '', mineTurn ? secLeft() : '·'))}
          <p class="sub">${mineTurn ? `서로 다른 색의 말 <b>${need}개</b>를 배치하세요` : `${oppName} 생각 중…`}</p>
          ${msg ? `<div class="notice">${msg}</div>` : ''}
          <div class="clplay">${boardSvg(mineTurn ? 'place' : null)}
            <div class="clside"><div class="clsidehd"><span>남은 말</span><span>배치 <b>${pending.length} / ${need}</b></span></div>
              ${palette(mineTurn)}
              <div class="seg"><button data-act="clUndo" ${mineTurn && pending.length ? '' : 'disabled'}>초기화</button><button class="primary" data-act="clConfirm" ${mineTurn && pending.length === need ? '' : 'disabled'}>배치 확정</button></div>
              <button class="btn danger" data-act="clDecl" ${mineTurn && moves > 0 ? '' : 'disabled'}>불가능 선언</button>
              <p class="muted">연결이 불가능해 보이면 말을 놓는 대신 선언하세요. 선언하면 상대가 ${CFG.PROOF_SEC}초 안에 증명해야 해요.</p></div></div>`;
      } else if (phase === 'proof') {
        const pres = CLN.piecesOf(St).map((p, c) => (p.length ? c : -1)).filter((c) => c >= 0);
        const complete = (c) => proofComplete(c);
        const doneN = pres.filter(complete).length;
        const chips = pres
          .map((c) => {
            const p = proof.paths[c] || [];
            return `<button class="clchip ${proof.sel === c ? 'sel' : ''}" style="--c:${CL_COLORS[c]};color:${CL_DARK_TEXT.includes(c) ? '#14161c' : '#fff'}" data-act="clProofColor" data-v="${c}">${CLN.LETTERS[c]}<small>${complete(c) ? '✓' : p.length}</small></button>`;
          })
          .join('');
        $app.innerHTML = `${clHead(me_(true, `${sc.me}점 · 증명 중`), op_(false, `${sc.ai}점 · 선언`), `${nameOf(declarer)}: 불가능 선언! · ${bn}`, tm(secLeft() <= 15 ? 'low' : '', fmtTime(secLeft())))}
          <p class="sub">모든 색을 이어 증명하세요 · 연결 완료 ${doneN}/${pres.length}</p>
          ${msg ? `<div class="notice">${msg}</div>` : ''}
          <div class="clplay">${boardSvg('proof', proof.paths)}
            <div class="clside"><div class="clsidehd"><span>색을 눌러 이어요</span><span>${doneN}/${pres.length}</span></div>
              <div class="clpal">${chips}</div>
              <p class="muted">말을 누르고 이웃 칸을 차례로 누르세요(마우스는 드래그). 마지막 칸을 누르면 한 칸 되돌려요. 말이 하나뿐인 색은 ${CFG.MIN_LEN}칸 이상 이으면 끝칸이 가상의 짝이에요.</p>
              <div class="seg"><button data-act="clProofDel" ${proof.sel !== null ? '' : 'disabled'}>선택 경로 삭제</button><button data-act="clProofReset">전체 초기화</button></div>
              <button class="btn" data-act="clProofDone" ${doneN === pres.length && pres.length ? '' : 'disabled'}>증명 완료</button>
              <button class="btn danger" data-act="clProofGiveUp">기권 (증명 포기)</button></div></div>`;
      } else if (phase === 'aiProving') {
        $app.innerHTML = `${clHead(me_(false, `${sc.me}점 · 선언`), op_(true, `${sc.ai}점 · 증명 중`), `${nameOf(declarer)}: 불가능 선언! · ${bn}`, '')}
          <p class="sub">${oppName}: 연결 경로를 찾는 중…</p>
          <div class="clplay">${boardSvg(null)}</div>`;
      } else if (phase === 'result') {
        const r = resultInfo;
        const decided = cfg.mode === 'single' || sc[r.winner] >= CFG.WIN_SCORE;
        const loser = other(r.winner);
        let nextHtml;
        if (decided) nextHtml = `<button class="btn" data-act="clEnd">결과 보기</button>`;
        else if (loser === 'me') nextHtml = `<p class="sub">내가 졌으니 다음 라운드 순서를 고를 수 있어요</p><div class="seg"><button data-act="clNext" data-v="me">선공으로 시작</button><button data-act="clNext" data-v="ai">후공으로 시작</button></div>`;
        else nextHtml = `<p class="sub">${oppName}: 순서 선택 완료</p><button class="btn" data-act="clNext" data-v="${Math.random() < 0.5 ? 'ai' : 'me'}">다음 라운드</button>`;
        $app.innerHTML = `${clHead(me_(r.winner === 'me', `${sc.me}점`), op_(r.winner === 'ai', `${sc.ai}점`), `라운드 ${roundNo} · ${bn}`, '')}
          <h2 class="center ${r.winner === 'me' ? '' : 'boom'}">${r.winner === 'me' ? '라운드 승리!' : '라운드 패배'}</h2>
          <p class="sub">${r.reason}</p>
          <div class="clplay">${boardSvg('result', r.paths)}<div class="clside">${nextHtml}</div></div>`;
      }
    }

    function startTick() {
      stopTicker();
      ticker = setInterval(() => {
        const t = document.getElementById('timer');
        if (t) {
          t.textContent = phase === 'proof' ? fmtTime(secLeft()) : secLeft();
          t.classList.toggle('low', secLeft() <= (phase === 'proof' ? 15 : 10));
        }
        if (Date.now() < deadline) return;
        if (phase === 'place' && turn === 'me') roundEnd('ai', `${meName}: 배치 시간 초과`);
        else if (phase === 'proof') finishProof(false, null, '증명 시간이 지났어요');
      }, 250);
    }

    /* ---------- 라운드 진행 ---------- */
    function startRound(first) {
      roundNo++;
      board = CLN.makeBoard(pickMap());
      St = CLN.newState(board);
      moves = 0; last = null; declarer = null;
      pending = []; selColor = null; msg = ''; flash = [];
      proof = { paths: {}, sel: null };
      turn = first;
      phase = 'place';
      beginTurn();
    }

    function beginTurn() {
      const my = ++token;
      msg = '';
      pending = [];
      selColor = null;
      const need = needNow();
      if (!CLN.canPlace(St, need)) return declare(turn); // 더 놓을 수 없으면 불가능 선언으로 처리
      phase = 'place';
      if (turn === 'me') {
        deadline = Date.now() + CFG.PLACE_SEC * 1000;
        render();
        startTick();
      } else {
        stopTicker();
        render();
        const place = () =>
          AIc.chooseTurn(St, need, level, (pl) => {
            if (my !== token) return;
            CLN.applyPlacement(St, pl);
            flash = pl.map((p) => p.cell); // 방금 놓은 말을 잠깐 강조
            const ft = ++flashSeq;
            setTimeout(() => { if (flashSeq === ft && flash.length) { flash = []; render(); } }, 2000);
            moves++; last = 'ai'; turn = 'me';
            render();
            stepTimer = setTimeout(() => { if (my === token) beginTurn(); }, 400);
          });
        stepTimer = setTimeout(() => {
          if (my !== token) return;
          if (moves > 0) AIc.shouldDeclare(St, level, (d) => { if (my !== token) return; d ? declare('ai') : place(); });
          else place();
        }, 700);
      }
    }

    function declare(who) {
      token++;
      stopTicker();
      declarer = who;
      const prover = last;
      msg = '';
      if (prover === 'me') {
        phase = 'proof';
        proof = { paths: {}, sel: null };
        deadline = Date.now() + CFG.PROOF_SEC * 1000;
        render();
        startTick();
      } else {
        phase = 'aiProving';
        render();
        const my = token;
        const t0 = Date.now();
        AIc.prove(St, level, (paths) => {
          const ok = paths ? CLN.validateProof(St, paths).ok : false;
          setTimeout(() => { if (my === token) finishProof(ok, paths, ok ? null : `${oppName}: 연결 증명 실패`); }, Math.max(0, 1500 - (Date.now() - t0)));
        });
      }
    }

    function finishProof(ok, paths, why) {
      token++;
      stopTicker();
      const prover = last;
      const winner = ok ? prover : declarer;
      if (declarer === 'me') (ok ? stats.meFail++ : stats.meOk++);
      else (ok ? stats.aiFail++ : stats.aiOk++);
      const reason = ok ? `${nameOf(prover)}: 연결 증명 성공 — ${nameOf(declarer)}의 불가능 선언 실패` : `${why || '증명 실패'} — ${nameOf(declarer)}의 불가능 선언 성공`;
      roundEnd(winner, reason, ok ? paths : null, true);
    }

    function roundEnd(winner, reason, paths, byDecl) {
      token++;
      stopTicker();
      sc[winner]++;
      history.push({ n: roundNo, winner, reason, map: board.name, decl: !!byDecl });
      resultInfo = { winner, reason, paths: paths || null };
      phase = 'result';
      render();
    }

    /* ---------- 증명(경로 그리기) ---------- */
    function proofComplete(c) {
      const p = proof.paths[c];
      if (!p || p.length < CFG.MIN_LEN) return false;
      const pieces = CLN.piecesOf(St)[c];
      if (pieces.length === 2) return p.length >= CFG.MIN_LEN && St.cells[p[p.length - 1]] === c && p[p.length - 1] !== p[0];
      return true;
    }
    function proofTap(i, fromDrag) {
      msg = '';
      const c0 = St.cells[i];
      let sel = proof.sel;
      if (c0 >= 0 && c0 !== sel) {
        proof.sel = c0;
        if (!(proof.paths[c0] && proof.paths[c0].length)) proof.paths[c0] = [i];
        return render();
      }
      if (sel === null) { msg = '먼저 색을 고르거나 말을 누르세요'; return render(); }
      let path = proof.paths[sel] || [];
      if (!path.length) {
        if (c0 === sel) proof.paths[sel] = [i];
        else msg = '이 색의 말에서 시작하세요';
        return render();
      }
      const idx = path.indexOf(i);
      if (idx >= 0) {
        if (fromDrag) return;
        if (idx === path.length - 1) path = path.slice(0, -1);
        else path = path.slice(0, idx + 1);
        proof.paths[sel] = path;
        return render();
      }
      const lastCell = path[path.length - 1];
      if (!board.adj[lastCell].includes(i)) { if (!fromDrag) { msg = '바로 옆 칸으로만 이을 수 있어요'; render(); } return; }
      if (path.length > 1 && St.cells[lastCell] === sel) { msg = '이미 연결됐어요. 마지막 칸을 눌러 되돌리세요'; return render(); }
      for (const k of Object.keys(proof.paths)) {
        if (+k !== sel && proof.paths[k].includes(i)) { msg = `${CLN.LETTERS[+k]} 경로와 겹쳐요`; return render(); }
      }
      proof.paths[sel] = path.concat(i);
      render();
    }

    function proofDone() {
      const v = CLN.validateProof(St, proof.paths);
      if (!v.ok) { msg = v.errors.slice(0, 3).join(' / '); return render(); }
      finishProof(true, proof.paths);
    }

    /* ---------- 종료 ---------- */
    function endGame() {
      token++;
      stopTicker();
      const w = sc.me > sc.ai ? 'me' : 'ai';
      if (!cfg.practice) {
        const entries = [
          { id: 'p0', key: [w === 'me' ? 1 : 0, sc.me], tb: 0 },
          { id: cfg.oppId, key: [w === 'ai' ? 1 : 0, sc.ai], tb: 0 },
        ];
        return finishRound(entries, { detail: (id) => `<span class="meta">${id === 'p0' ? sc.me : sc.ai}점</span>` });
      }
      show(`
        <h1>${w === 'me' ? '최종 승리!' : '최종 패배'}</h1>
        <p class="sub">${meName} ${sc.me} : ${sc.ai} ${oppName}</p>
        <div class="card-box hist"><h3>라운드 기록</h3>${history.map((h) => `<p>R${h.n} · ${h.map} · ${h.winner === 'me' ? '승' : '패'} — ${h.reason}</p>`).join('')}</div>
        <div class="card-box hist"><h3>불가능 선언 기록</h3>
          <p>내 선언: 성공 ${stats.meOk} · 실패 ${stats.meFail}</p><p>${oppName} 선언: 성공 ${stats.aiOk} · 실패 ${stats.aiFail}</p></div>
        <button class="btn" data-act="practiceStart" data-v="colorlink">다시 플레이하기</button>
        <button class="btn secondary" data-act="home">메인 화면으로</button>`);
    }

    /* ---------- 입력 ---------- */
    A.clColor = (e) => {
      if (phase !== 'place' || turn !== 'me') return;
      selColor = +e.dataset.v;
      msg = '';
      render();
    };
    A.clCell = (e) => {
      if (phase !== 'place' || turn !== 'me') return;
      const i = +e.dataset.i;
      msg = '';
      const k = pending.findIndex((p) => p.cell === i);
      if (k >= 0) { pending.splice(k, 1); return render(); }
      if (St.cells[i] !== -1) { msg = '이미 말이 있는 칸이에요'; return render(); }
      if (selColor === null) { msg = '먼저 아래에서 색을 고르세요'; return render(); }
      const same = pending.findIndex((p) => p.color === selColor);
      if (same >= 0) pending.splice(same, 1); // 같은 색을 다시 고르면 위치만 옮김(같은 차례 같은 색 2개는 불가)
      if (pending.length >= needNow()) { msg = `이번 차례에는 ${needNow()}개만 놓아요`; return render(); }
      pending.push({ cell: i, color: selColor });
      selColor = null;
      render();
    };
    A.clUndo = () => { if (phase === 'place' && turn === 'me') { pending = []; selColor = null; msg = ''; render(); } };
    A.clConfirm = () => {
      if (phase !== 'place' || turn !== 'me') return;
      const err = CLN.checkPlacement(St, pending, needNow());
      if (err) { msg = err; return render(); }
      token++;
      stopTicker();
      CLN.applyPlacement(St, pending);
      flash = [];
      moves++; last = 'me'; turn = 'ai';
      beginTurn();
    };
    A.clDecl = () => {
      if (phase !== 'place' || turn !== 'me' || moves === 0) return;
      declare('me');
    };
    A.clProofColor = (e) => {
      if (phase !== 'proof') return;
      proof.sel = +e.dataset.v;
      const pieces = CLN.piecesOf(St)[proof.sel];
      if (!(proof.paths[proof.sel] && proof.paths[proof.sel].length)) proof.paths[proof.sel] = [pieces[0]];
      msg = '';
      render();
    };
    A.clProofDel = () => { if (phase === 'proof' && proof.sel !== null) { delete proof.paths[proof.sel]; msg = ''; render(); } };
    A.clProofReset = () => { if (phase === 'proof') { proof = { paths: {}, sel: null }; msg = ''; render(); } };
    A.clProofDone = () => { if (phase === 'proof') proofDone(); };
    A.clProofGiveUp = () => { if (phase === 'proof') finishProof(false, null, `${meName}: 증명을 포기했어요`); };
    A.clNext = (e) => startRound(e.dataset.v);
    A.clEnd = endGame;

    // 증명 화면의 칸 입력: 터치는 한 칸씩 탭, 마우스는 드래그 지원
    clProofHandlers.down = (e, idx) => {
      if (phase !== 'proof') return;
      dragging = e.pointerType === 'mouse';
      dragLast = idx;
      proofTap(idx, false);
    };
    clProofHandlers.move = (e, idx) => {
      if (phase !== 'proof' || !dragging || idx === dragLast) return;
      dragLast = idx;
      proofTap(idx, true);
    };
    clProofHandlers.up = () => { dragging = false; dragLast = -1; };

    startRound(Math.random() < 0.5 ? 'me' : 'ai'); // 첫 선공은 무작위
    window.scrollTo(0, 0);
  }

  /* ---------- 이벤트 ---------- */
  const A = {
    cboPick: el=>{if(!cboCan())return;const i=+el.dataset.i,k=cbo.picks.indexOf(i);if(cbo.xMode){if(cbo.xs.has(i))cbo.xs.delete(i);else{cbo.xs.add(i);if(k>=0)cbo.picks.splice(k,1);}}else{cbo.xs.delete(i);if(k>=0)cbo.picks.splice(k,1);else if(cbo.picks.length<4)cbo.picks.push(i);}cbo.msg='';cboRender();},
    cboMode: el=>{if(cboCan()){cbo.xMode=el.dataset.v==='x';cboRender();}},
    cboClear: ()=>{if(cboCan()){cbo.picks=[];cbo.msg='';cboRender();}},
    cboSubmit: ()=>{if(!cboCan()||cbo.picks.length!==4)return;const a={round:cbo.v.round,picks:cbo.picks.slice()};cbo.pending=true;cboRender();if(net.role==='host')cbAct('h',a);else send(net.hostConn,{t:'cbact',a});},
    home,
    rules,
    createRoom: () => createRoomScreen(),
    createRoomGo: () => hostCreate(0),
    joinMenu: () => joinScreen(''),
    joinRoom: () => {
      const input = document.getElementById('roomInput');
      const code = (input ? input.value : '').trim().toUpperCase();
      if (!isRoomCode(code)) return joinScreen(code, '방 번호는 영문과 숫자 4자리입니다. 예: DJ43');
      guestJoin(code);
    },
    chatSend,
    roomMax: (el) => { roomCfg.max = +el.dataset.v; createRoomScreen(); },
    roomMode: (el) => { roomCfg.mode = el.dataset.v; roomCfg.kind = 'tournament'; createRoomScreen(); },
    roomGame: (el) => { roomCfg.games[+el.dataset.i] = el.dataset.v; createRoomScreen(); },
    roomRounds: (el) => { roomCfg.rounds = +el.dataset.v; createRoomScreen(); },
    netNext: () => net.role === 'host' && net.game && !net.game.over && net.game.finished && hostIntro(),
    netFinal: hostFinal,
    gdoDigit: (el) => {
      if (!gdo || gdo.v.phase !== 'arrange' || gdo.v.arranged.me) return;
      const d = +el.dataset.v, a = gdo.myArr;
      if (a.length >= 7 || a.filter((x) => x === d).length >= 2 || (a.length && d < a[a.length - 1])) return;
      a.push(d);
      gdoRender();
    },
    gdoUndo: () => { if (gdo && !gdo.v.arranged.me) { gdo.myArr.pop(); gdoRender(); } },
    gdoReset: () => { if (gdo && !gdo.v.arranged.me) { gdo.myArr = []; gdoRender(); } },
    gdoAuto: () => { if (gdo && !gdo.v.arranged.me) { gdo.myArr = Gradation.randomArrangement(); gdoRender(); } },
    gdoDone: () => {
      if (!gdo || gdo.v.phase !== 'arrange' || gdo.v.arranged.me || Gradation.validate(gdo.myArr)) return;
      gdoSend({ type: 'arrange', arr: gdo.myArr.slice() });
    },
    gdoBin: (el) => {
      if (!gdo || !gdo.v.myTurn) return;
      const i = +el.dataset.i;
      if (gdo.v.myUsed[i]) return;
      gdo.selBin = i;
      gdoRender();
    },
    wgoCell: (el) => {
      if (!wgoMine()) return;
      const v = wgo.v, r = +el.dataset.r, c = +el.dataset.c, WG = Wallgo;
      if (v.phase === 'place') return wgoSend({ type: 'place', r, c });
      if (wgo.mv) return;
      const W = { order: v.order, walls: new Set(v.walls), pieces: v.pieces.map((p) => ({ ...p })), breaks: { ...v.breaks }, phase: 'play', over: false };
      const at = W.pieces.find((p) => p.r === r && p.c === c);
      if (at && at.owner === v.me) { wgo.sel = at.id; wgoRender(); return; }
      const p = wgo.sel && W.pieces.find((q) => q.id === wgo.sel);
      const mv = p && WG.moves(W, p).find((m) => m.to[0] === r && m.to[1] === c);
      if (!mv) return;
      const from = [p.r, p.c];
      WG.applyMove(W, p, mv);
      if (!WG.wallFaces(W, p.r, p.c).length) { wgo.sel = null; return wgoSend({ type: 'turn', from, to: mv.to, face: null }); }
      wgo.mv = mv;
      wgoRender();
    },
    wgoWall: (el) => {
      if (!wgoMine() || !wgo.sel || !wgo.mv) return;
      const p = wgo.v.pieces.find((q) => q.id === wgo.sel);
      const a = { type: 'turn', from: [p.r, p.c], to: wgo.mv.to, face: +el.dataset.d };
      wgo.sel = null;
      wgo.mv = null;
      wgoSend(a);
    },
    wgoCancel: () => { if (!wgo) return; if (wgo.mv) wgo.mv = null; else wgo.sel = null; wgoRender(); },
    hvoCard: (el) => { if (hvo && hvo.v.phase === 'submit' && hvo.v.hand) { hvo.sel.card = +el.dataset.v; hvoRender(); } },
    hvoChip: (el) => { if (hvo && hvo.v.phase === 'submit' && hvo.v.hand) { hvo.sel.chip = el.dataset.v; hvoRender(); } },
    hvoSubmit: () => {
      if (!hvo || hvo.v.phase !== 'submit' || hvo.sel.card === null || !hvo.sel.chip) return;
      const { card, chip } = hvo.sel;
      hvo.sel = { card: null, chip: null };
      hvoSend({ type: 'submit', card, chip });
    },
    hvoPlace: (el) => { if (hvo && hvo.v.phase === 'place') hvoSend({ type: 'place', color: el.dataset.v }); },
    hvoPass: () => { if (hvo && hvo.v.phase === 'place') hvoSend({ type: 'pass' }); },
    cloColor: (el) => {
      if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.v.myTurn) return;
      gdo.selColor = +el.dataset.v;
      gdo.msg = '';
      cloRender();
    },
    cloCell: (el) => {
      if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.v.myTurn) return;
      const i = +el.dataset.i, v = gdo.v;
      gdo.msg = '';
      const k = gdo.pending.findIndex((q) => q.cell === i);
      if (k >= 0) { gdo.pending.splice(k, 1); return cloRender(); }
      if (v.cells[i] !== -1) { gdo.msg = '이미 말이 있는 칸이에요'; return cloRender(); }
      if (gdo.selColor === null) { gdo.msg = '먼저 아래에서 색을 고르세요'; return cloRender(); }
      const same = gdo.pending.findIndex((q) => q.color === gdo.selColor);
      if (same >= 0) gdo.pending.splice(same, 1);
      if (gdo.pending.length >= v.need) { gdo.msg = `이번 차례에는 ${v.need}개만 놓아요`; return cloRender(); }
      gdo.pending.push({ cell: i, color: gdo.selColor });
      gdo.selColor = null;
      cloRender();
    },
    cloUndo: () => { if (gdo && gdo.v.kind === 'colorlink' && gdo.v.myTurn) { gdo.pending = []; gdo.selColor = null; gdo.msg = ''; cloRender(); } },
    cloConfirm: () => {
      if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.v.myTurn) return;
      const err = ColorLink.checkPlacement(cloSt(), gdo.pending, gdo.v.need);
      if (err) { gdo.msg = err; return cloRender(); }
      gdoSend({ type: 'place', list: gdo.pending.map((q) => ({ cell: q.cell, color: q.color })) });
    },
    cloDecl: () => {
      if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.v.myTurn || gdo.v.moves === 0) return;
      gdoSend({ type: 'declare' });
    },
    cloProofColor: (el) => {
      if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.v.iProve) return;
      const c = +el.dataset.v;
      gdo.proof.sel = c;
      const pieces = ColorLink.piecesOf(cloSt())[c];
      if (!(gdo.proof.paths[c] && gdo.proof.paths[c].length)) gdo.proof.paths[c] = [pieces[0]];
      gdo.msg = '';
      cloRender();
    },
    cloProofDel: () => { if (gdo && gdo.v.kind === 'colorlink' && gdo.v.iProve && gdo.proof.sel !== null) { delete gdo.proof.paths[gdo.proof.sel]; gdo.msg = ''; cloRender(); } },
    cloProofReset: () => { if (gdo && gdo.v.kind === 'colorlink' && gdo.v.iProve) { gdo.proof = { paths: {}, sel: null }; gdo.msg = ''; cloRender(); } },
    cloProofGiveUp: () => {
      if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.v.iProve) return;
      gdoSend({ type: 'giveUp' });
    },
    cloProofDone: () => {
      if (!gdo || gdo.v.kind !== 'colorlink' || !gdo.v.iProve) return;
      const r = ColorLink.validateProof(cloSt(), gdo.proof.paths);
      if (!r.ok) { gdo.msg = r.errors.slice(0, 3).join(' / '); return cloRender(); }
      gdoSend({ type: 'proofDone', paths: gdo.proof.paths });
    },
    gdoSubmit: () => {
      if (!gdo || !gdo.v.myTurn || gdo.selBin === null) return;
      const bin = gdo.selBin;
      gdo.selBin = null;
      gdoSend({ type: 'pick', bin });
    },
    setupAiLv: (el) => {
      setup.ai[+el.dataset.id].level = el.dataset.v;
      setupScreen();
    },
    practiceAiLv: (el) => {
      practiceAI[+el.dataset.id].level = el.dataset.v;
      practiceMenu();
    },
    aiLevel: (el) => {
      if (net.role !== 'host' || net.phase !== 'lobby') return;
      const bot = net.players.find((p) => p.id === el.dataset.id && p.ai);
      if (!bot) return;
      bot.level = el.dataset.v;
      bot.memory = Core.aiMemory(bot.level);
      broadcastLobby();
    },
    addAI: () => {
      if (net.role !== 'host' || net.phase !== 'lobby' || net.players.length >= net.settings.max) return;
      const free = Core.AI_NAMES.filter((n) => !net.players.some((p) => p.name === n));
      const name = free.length ? free[Math.floor(Math.random() * free.length)] : `AI ${net.players.length}`;
      net.players.push({ id: 'a' + ++net.seq, name, ai: true, level: 'mid', memory: Core.aiMemory('mid') });
      addChat({ sys: true, text: `${name}이(가) 참가했어요` });
      broadcastLobby();
    },
    removeAI: (el) => {
      if (net.role !== 'host' || net.phase !== 'lobby') return;
      const bot = net.players.find((p) => p.id === el.dataset.v && p.ai);
      if (!bot) return;
      net.players = net.players.filter((p) => p !== bot);
      addChat({ sys: true, text: `${bot.name}이(가) 나갔어요` });
      broadcastLobby();
    },
    netStart: () => (net.settings.kind === 'hitstay' ? hsHostStart() : hostStart()),
    hsReady: () => {
      if (net.role !== 'guest' || net.phase !== 'lobby') return;
      const me = net.players.find((p) => p.id === net.myId);
      send(net.hostConn, { t: 'ready', v: !(me && me.ready) });
    },
    roomKind: (el) => { roomCfg.kind = el.dataset.v; createRoomScreen(); },
    roomHsMax: (el) => { roomCfg.hsMax = +el.dataset.v; createRoomScreen(); },
    roomHsMode: (el) => { roomCfg.hsMode = el.dataset.v; createRoomScreen(); },
    hsSolo: hsSoloScreen,
    hsSoloMode: (el) => { hsCfg.mode = el.dataset.v; hsSoloScreen(); },
    hsSoloN: (el) => { hsCfg.n = +el.dataset.v; hsSoloScreen(); },
    hsSoloLv: (el) => { hsCfg.ai[+el.dataset.id].level = el.dataset.v; hsSoloScreen(); },
    hsSoloGo: withCd(hsSoloStart),
    netLeave: () => {
      netReset();
      home();
    },
    netBackLobby: () => {
      if (net.role !== 'host') return;
      net.phase = 'lobby';
      net.game = null;
      ol = null;
      broadcastLobby();
    },
    olSkipMem: () => ol && ol.phase === 'memorize' && olToSelect(),
    olPick: (el) => {
      if (!ol || ol.phase !== 'select' || ol.submitted) return;
      const i = +el.dataset.i;
      const k = ol.myPicks.indexOf(i);
      if (k >= 0) ol.myPicks.splice(k, 1);
      else if (ol.myPicks.length < 2) ol.myPicks.push(i);
      olRefresh();
    },
    olSubmit: () => olSubmit(false),
    copyRoom: (el) => {
      const text = el.dataset.v;
      const done = () => { el.textContent = '복사됨!'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, () => {});
      else {
        const t = document.getElementById('roomLinkInput');
        if (t) { t.value = text; t.select(); document.execCommand('copy'); done(); }
      }
    },
    setup: setupScreen,
    start: startGame,
    next: roundIntro,
    playGame,
    placeholderDone,
    final: finalScreen,
    practiceMenu,
    gdLevel: (el) => { gradCfg.level = el.dataset.v; gradStart(); },
    gdMode: (el) => { gradCfg.mode = el.dataset.v; gradStart(); },
    clLevel: (el) => { clCfg.level = el.dataset.v; clStart(); },
    clMap: (el) => { clCfg.map = el.dataset.v; clStart(); },
    clMode: (el) => { clCfg.mode = el.dataset.v; clStart(); },
    clBegin: withCd(() => runColorLink({ practice: true, level: clCfg.level, map: clCfg.map, mode: clCfg.mode, oppId: 'p1' })),
    gdBegin: withCd(() => runGradation({ practice: true, level: gradCfg.level, mode: gradCfg.mode, oppId: 'p1' })),
    practiceStart: (el) => practiceStart(el.dataset.v),
    setN: (el) => {
      setup.n = +el.dataset.v;
      setupScreen();
    },
    setR: (el) => {
      setup.rounds = +el.dataset.v;
      setupScreen();
    },
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = A[el.dataset.act];
    if (fn) fn(el);
  });
  // 컬러 링크 증명: 터치는 탭, 마우스는 드래그
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest && e.target.closest('[data-cl-proof]');
    if (el && clProofHandlers.down) { e.preventDefault(); clProofHandlers.down(e, +el.dataset.i); }
  });
  document.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || !clProofHandlers.move) return;
    const el = document.elementFromPoint(e.clientX, e.clientY);
    const c = el && el.closest && el.closest('[data-cl-proof]');
    if (c) clProofHandlers.move(e, +c.dataset.i);
  });
  document.addEventListener('pointerup', () => clProofHandlers.up && clProofHandlers.up());
  document.addEventListener('keydown', (e) => {
    // 한글 입력 중(조합 중)의 Enter는 무시
    if (e.target.id === 'chatInput' && e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      chatSend();
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'nameInput') setup.name = e.target.value;
    if (e.target.id === 'chatInput') net.draft = e.target.value;
    if (e.target.id === 'roomInput') e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  });

  // 방 링크(?room=DJ43)로 들어오면 방 코드가 채워진 입력 화면을 보여 준다
  const linkedRoom = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
  if (isRoomCode(linkedRoom)) joinScreen(linkedRoom);
  else home();
})();

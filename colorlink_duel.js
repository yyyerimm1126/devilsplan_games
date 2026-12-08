/* 컬러 링크 온라인 1:1 대결 엔진 (DOM·네트워크 없음). 한 판(1라운드)으로 승부를 가른다.
   방장 브라우저가 이 엔진을 돌리며 판정한다. 판은 모두에게 공개되는 정보라 view()는 판 전체를 보내되,
   증명 도중의 경로는 증명하는 사람의 화면에만 있고 서버(방장)는 "증명 완료" 때만 받는다.
   AI의 탐색은 비동기라, 결과는 콜백으로 반영하고 D.dirty로 알린다. 'a'·'b'는 두 편. */
(function (root) {
  'use strict';
  const CL = root.ColorLink || (typeof require !== 'undefined' ? require('./colorlink.js') : null);
  const AI = root.ColorLinkAI || (typeof require !== 'undefined' ? require('./colorlink_ai.js') : null);

  const TIMING = {
    PLACE_MS: CL.CFG.PLACE_SEC * 1000,
    PROOF_MS: CL.CFG.PROOF_SEC * 1000,
    RESULT_MS: 7000, // 결과(증명 경로)를 보여 주는 시간
    AI_THINK_MS: 700,
    AI_PROOF_MIN_MS: 1500,
    FLASH_MS: 2000,
  };

  const other = (s) => (s === 'a' ? 'b' : 'a');
  const sideOf = (D, id) => (D.side.a.id === id ? 'a' : D.side.b.id === id ? 'b' : null);
  const needNow = (D) => (D.moves === 0 ? 1 : 2);
  const nameOf = (D, s) => D.side[s].name;

  function create(a, b, now, rng, opts) {
    rng = rng || Math.random;
    opts = opts || {};
    const mapId = opts.map || CL.MAPS[Math.floor(rng() * CL.MAPS.length)].id;
    const board = CL.makeBoard(mapId);
    const D = {
      side: { a: { id: a.id, name: a.name, ai: !!a.ai, level: a.level || 'normal' }, b: { id: b.id, name: b.name, ai: !!b.ai, level: b.level || 'normal' } },
      T: Object.assign({}, TIMING, opts.timing || {}),
      rng,
      mapId,
      board,
      S: CL.newState(board),
      phase: 'place', // place → (proof) → result → done
      turn: rng() < 0.5 ? 'a' : 'b',
      moves: 0,
      last: null,
      declarer: null,
      deadline: 0,
      aiAt: 0,
      aiBusy: false,
      token: 0, // 상태가 바뀔 때마다 올려서, 늦게 도착한 AI 결과를 버린다
      dirty: false,
      flash: [],
      flashUntil: 0,
      aiProof: null,
      aiProofAt: 0,
      resultUntil: 0,
      over: false,
      winnerSide: null,
      reason: '',
      resultPaths: null,
      forfeit: null,
      live: {},
    };
    beginTurn(D, now);
    return D;
  }

  function beginTurn(D, now) {
    D.token++;
    D.aiBusy = false;
    if (!CL.canPlace(D.S, needNow(D))) return declare(D, D.turn, now); // 더 놓을 수 없으면 불가능 선언으로 처리
    D.phase = 'place';
    D.deadline = now + D.T.PLACE_MS;
    D.aiAt = now + D.T.AI_THINK_MS;
  }

  function place(D, s, list, now) {
    CL.applyPlacement(D.S, list);
    D.flash = list.map((p) => p.cell);
    D.flashUntil = now + D.T.FLASH_MS;
    D.moves++;
    D.last = s;
    D.turn = other(s);
    beginTurn(D, now);
  }

  function declare(D, who, now) {
    D.token++;
    D.declarer = who;
    D.phase = 'proof';
    D.deadline = now + D.T.PROOF_MS;
    D.aiBusy = false;
    D.aiProof = null;
    D.live = {};
    const prover = D.last;
    const p = D.side[prover];
    if (p.ai) {
      const tk = D.token;
      D.aiBusy = true;
      AI.prove(D.S, p.level, (paths) => {
        if (tk !== D.token) return;
        D.aiProof = { paths: paths || null };
        D.aiProofAt = now + D.T.AI_PROOF_MIN_MS;
        D.dirty = true;
      });
    }
  }

  function roundEnd(D, winner, reason, paths, now) {
    D.token++;
    D.phase = 'result';
    D.winnerSide = winner;
    D.reason = reason;
    D.resultPaths = paths || null;
    D.resultUntil = now + D.T.RESULT_MS;
  }

  function finishProof(D, ok, paths, why, now) {
    const prover = D.last;
    const winner = ok ? prover : D.declarer;
    const reason = ok
      ? `${nameOf(D, prover)}: 연결 증명 성공 — ${nameOf(D, D.declarer)}의 불가능 선언 실패`
      : `${why || '증명 실패'} — ${nameOf(D, D.declarer)}의 불가능 선언 성공`;
    roundEnd(D, winner, reason, ok ? paths : null, now);
  }

  // 받은 경로를 { 색: [칸...] } 정수 배열로만 정리 (이상한 값은 걸러냄)
  function cleanPaths(p) {
    const out = {};
    if (!p || typeof p !== 'object') return out;
    for (let c = 0; c < CL.CFG.COLORS; c++) {
      const arr = p[c];
      if (Array.isArray(arr) && arr.length <= 200 && arr.every((x) => Number.isInteger(x) && x >= 0 && x < 400)) out[c] = arr.slice();
    }
    return out;
  }

  /** 사람의 행동. 반환: { ok } 또는 { ok:false, err } */
  function act(D, id, a, now) {
    const s = sideOf(D, id);
    if (!s) return { ok: false, err: '참가자가 아니에요' };
    if (D.over || !a || (D.phase !== 'place' && D.phase !== 'proof')) return { ok: false, err: '지금은 할 수 없어요' };
    if (a.type === 'place') {
      if (D.phase !== 'place' || D.turn !== s) return { ok: false, err: '내 차례가 아니에요' };
      const err = CL.checkPlacement(D.S, a.list, needNow(D));
      if (err) return { ok: false, err };
      place(D, s, a.list.map((p) => ({ cell: p.cell, color: p.color })), now);
      return { ok: true };
    }
    if (a.type === 'declare') {
      if (D.phase !== 'place' || D.turn !== s || D.moves === 0) return { ok: false, err: '지금은 선언할 수 없어요' };
      declare(D, s, now);
      return { ok: true };
    }
    if (a.type === 'proofProgress') { // 증명하는 사람이 그리는 경로를 상대에게 실시간으로 보여 주기 위한 중간 상태 (판정과 무관)
      if (D.phase !== 'proof' || D.last !== s) return { ok: false, err: '증명하는 사람이 아니에요' };
      D.live = cleanPaths(a.paths);
      return { ok: true };
    }
    if (a.type === 'giveUp') { // 증명 포기(기권): 선언한 사람의 승리
      if (D.phase !== 'proof' || D.last !== s) return { ok: false, err: '증명하는 사람이 아니에요' };
      finishProof(D, false, null, `${nameOf(D, s)}: 증명을 포기했어요`, now);
      return { ok: true };
    }
    if (a.type === 'proofDone') {
      if (D.phase !== 'proof' || D.last !== s) return { ok: false, err: '증명하는 사람이 아니에요' };
      const paths = cleanPaths(a.paths);
      const v = CL.validateProof(D.S, paths);
      if (!v.ok) return { ok: false, err: v.errors.slice(0, 3).join(' / ') };
      finishProof(D, true, paths, null, now);
      return { ok: true };
    }
    return { ok: false, err: '알 수 없는 행동' };
  }

  /** 접속이 끊긴 사람은 기권패 */
  function forfeit(D, id) {
    const s = sideOf(D, id);
    if (!s || D.over) return;
    D.token++;
    D.forfeit = s;
    D.over = true;
    D.phase = 'done';
    D.winnerSide = other(s);
    D.reason = `${nameOf(D, s)}님의 연결이 끊겨 기권패 처리됐어요`;
    D.resultPaths = null;
  }

  /** 시간이 흐를 때마다 호출: AI 행동, 제한 시간, 장면 전환. 바뀐 게 있으면 true */
  function tick(D, now) {
    if (D.over) return false;
    let changed = false;
    if (D.dirty) { D.dirty = false; changed = true; }
    if (D.flash.length && now >= D.flashUntil) { D.flash = []; changed = true; }

    if (D.phase === 'place') {
      const s = D.turn, p = D.side[s];
      if (!p.ai && now >= D.deadline) {
        roundEnd(D, other(s), `${p.name}: 배치 시간 초과`, null, now);
        return true;
      }
      if (p.ai && !D.aiBusy && now >= D.aiAt) {
        D.aiBusy = true;
        const tk = D.token, need = needNow(D);
        const doPlace = () => AI.chooseTurn(D.S, need, p.level, (pl) => {
          if (tk !== D.token) return;
          place(D, s, pl, Date.now());
          D.dirty = true;
        });
        if (D.moves > 0) {
          AI.shouldDeclare(D.S, p.level, (d) => {
            if (tk !== D.token) return;
            if (d) { declare(D, s, Date.now()); D.dirty = true; } else doPlace();
          });
        } else doPlace();
      }
    } else if (D.phase === 'proof') {
      const prover = D.last, p = D.side[prover];
      if (p.ai && D.aiProof && now >= D.aiProofAt) {
        const paths = D.aiProof.paths;
        const ok = !!paths && CL.validateProof(D.S, paths).ok;
        finishProof(D, ok, paths, ok ? null : `${p.name}: 연결 증명 실패`, now);
        return true;
      }
      if (now >= D.deadline) {
        finishProof(D, false, null, '증명 시간이 지났어요', now);
        return true;
      }
    } else if (D.phase === 'result') {
      if (now >= D.resultUntil) {
        D.over = true;
        D.phase = 'done';
        return true;
      }
    }
    return changed;
  }

  /** id 본인(또는 관전자)이 봐도 되는 화면 데이터 */
  function view(D, id, now) {
    const s = sideOf(D, id);
    const me = s || 'a';
    const op = other(me);
    const timed = D.phase === 'place' || D.phase === 'proof';
    return {
      kind: 'colorlink',
      phase: D.phase,
      spectator: !s,
      names: { me: D.side[me].name, opp: D.side[op].name },
      mapId: D.mapId,
      cells: D.S.cells.slice(),
      counts: D.S.counts.slice(),
      need: needNow(D),
      moves: D.moves,
      left: timed ? Math.max(0, D.deadline - now) : 0,
      myTurn: D.phase === 'place' && !!s && D.turn === s,
      turnIsMe: D.turn === me,
      iProve: D.phase === 'proof' && !!s && D.last === s,
      proverIsMe: D.last === me,
      declarer: D.declarer ? (D.declarer === me ? 'me' : 'opp') : null,
      flash: D.flash.slice(),
      over: D.over,
      winner: D.winnerSide ? (D.winnerSide === me ? 'me' : 'opp') : null,
      reason: D.reason,
      resultPaths: D.phase === 'result' || D.phase === 'done' ? D.resultPaths : null,
      forfeit: D.forfeit ? (D.forfeit === me ? 'me' : 'opp') : null,
      live: D.phase === 'proof' ? D.live : null,
      games: 0, // 화면 상태 초기화용(그라데이션과 같은 모양)
    };
  }

  function summary(D) {
    const w = D.winnerSide, l = other(w);
    return {
      game: 'colorlink',
      winnerId: D.side[w].id,
      loserId: D.side[l].id,
      score: { [D.side[w].id]: 1, [D.side[l].id]: 0 },
      reason: D.reason,
      map: D.board.name,
      declarerId: D.declarer ? D.side[D.declarer].id : null,
      forfeit: D.forfeit ? D.side[D.forfeit].id : null,
    };
  }

  const api = { create, act, tick, view, forfeit, summary, sideOf, TIMING };
  root.CLDuel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

/* 비밀 코드 해독 온라인: 방장만 판정, 참가자별 공개 상태 */
(function(root) {
  'use strict';
  function create(players, puzzle, hint, now, round) {
    const state = Object.create(null);
    players.forEach(p => {
      const s = state[p.id] = { solved: false, done: false, wrong: 0, t: 0, left: false };
      if (p.ai) {
        const ok = Math.random() < .88, r = Math.random();
        s.bot = { at: Math.min(172, 25 + (1 - (p.memory || .82)) * 300 * Math.random() + Math.random() * 90) * 1000, ok, wrong: ok ? (r < .7 ? 0 : r < .95 ? 1 : 2) : 3 };
      }
    });
    return { players, puzzle, hint, start: now, deadline: now + 180000, round, state };
  }
  function submit(g, id, a, now) {
    const s = g.state[id];
    if (!s || s.done || s.bot || now >= g.deadline || !a || a.round !== g.round) return false;
    const p = a.picks;
    if (!Array.isArray(p) || p.length !== 4 || new Set(p).size !== 4 || !p.every(i => Number.isInteger(i) && i >= 0 && i < 26)) return false;
    const guess = p.slice().sort((a,b)=>a-b).map(i=>String.fromCharCode(65+i)).join('');
    if (guess === g.puzzle.answer) { s.solved = s.done = true; s.t = Math.max(0, now - g.start); }
    else { s.wrong++; s.done = s.wrong >= 3; }
    return true;
  }
  function tick(g, now, connected) {
    let changed = false;
    for (const p of g.players) {
      const s = g.state[p.id];
      if (!p.ai && !connected(p.id) && !s.left) { s.left = s.done = true; changed = true; }
      if (s.done) continue;
      if (s.bot && now - g.start >= s.bot.at) { s.done = true; s.solved = s.bot.ok; s.wrong = s.bot.wrong; s.t = s.bot.at; changed = true; }
      else if (now >= g.deadline) { s.done = true; changed = true; }
    }
    return changed;
  }
  function view(g, id, now) {
    const s = g.state[id];
    return { round: g.round, left: Math.max(0,g.deadline-now), hint: g.hint, conds: g.puzzle.conds.slice(), me: s ? { solved:s.solved, done:s.done, wrong:s.wrong } : null,
      players: g.players.map(p=>({id:p.id,name:p.name,solved:g.state[p.id].solved,done:g.state[p.id].done})) };
  }
  function results(g) {
    return g.players.map(p=>({id:p.id,name:p.name,solved:g.state[p.id].solved,wrong:g.state[p.id].wrong,t:g.state[p.id].t,left:g.state[p.id].left}))
      .sort((a,b)=>Number(a.left)-Number(b.left) || Number(b.solved)-Number(a.solved) || (a.solved && b.solved ? a.t-b.t : a.wrong-b.wrong))
      .map((r,i)=>({...r,rank:i+1}));
  }
  const api = {create,submit,tick,view,results,over:g=>g.players.every(p=>g.state[p.id].done)};
  root.CodebreakOnline = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);

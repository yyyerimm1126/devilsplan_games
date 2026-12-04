/* HIT, STAY 화면 (혼자 연습 / 온라인 공용)
 *
 * HSUI.mount({ view, send(action), onExit(), onReplay() | null, replayHint, el })
 * HSUI.update(view)      새 상태가 올 때마다 호출
 * HSUI.setStatus(text)   연결 상태 표시 (없으면 '')
 * HSUI.stop()            화면을 떠날 때 (타이머 정리)
 *
 * 이 모듈은 상태를 직접 바꾸지 않는다. 모든 버튼은 send(action)으로 엔진에 요청만 한다.
 * 효과음(주사위·카드·칩)은 Web Audio로 합성한다 (파일 없음).
 */
(function (root) {
  'use strict';

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ctx = null;
  let ticker = null;
  let diceTimer = null;
  let listening = false;
  const timeouts = [];
  const later = (fn, ms) => { timeouts.push(setTimeout(fn, ms)); };

  /* ---------- 효과음 ---------- */
  let AC = null;
  let master = null;
  let noise = null;
  function ac() {
    if (!AC) {
      const C = root.AudioContext || root.webkitAudioContext;
      if (!C) return null;
      try {
        AC = new C();
        noise = AC.createBuffer(1, AC.sampleRate, AC.sampleRate);
        const d = noise.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { AC = null; return null; }
    }
    if (!master) { // 화면을 나갈 때 master를 끊어서, 예약된 소리도 함께 멈춘다
      master = AC.createGain();
      master.gain.value = 0.55;
      master.connect(AC.destination);
    }
    if (AC.state === 'suspended') AC.resume();
    return AC;
  }
  function burst(t, o) {
    const src = AC.createBufferSource();
    src.buffer = noise;
    const f = AC.createBiquadFilter();
    f.type = o.type || 'bandpass';
    f.Q.value = o.q || 1;
    f.frequency.setValueAtTime(o.f, t);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    const g = AC.createGain();
    if (o.attack) {
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(o.gain, t + o.attack);
    } else g.gain.setValueAtTime(o.gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random() * 0.5, o.dur + 0.03);
  }
  function tone(t, o) {
    const osc = AC.createOscillator();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(o.f2, t + o.dur);
    const g = AC.createGain();
    g.gain.setValueAtTime(o.gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + o.dur);
    osc.connect(g); g.connect(master);
    osc.start(t);
    osc.stop(t + o.dur + 0.02);
  }
  const SFX = {
    chip(n) { // 묵직한 플라스틱(클레이) 칩이 '탁, 타닥' 부딪히는 소리: 짧은 충격 + 몸통 공명
      const a = ac(); if (!a) return;
      const hits = Math.min(5, 1 + Math.max(1, n));
      let t = a.currentTime;
      for (let i = 0; i < hits; i++) {
        const k = 0.85 + Math.random() * 0.35; // 칩마다 조금씩 다른 음
        const vol = i === 0 ? 1 : 0.65 + Math.random() * 0.3;
        // 1) 충격음: 아주 짧은 노이즈
        const src = AC.createBufferSource();
        src.buffer = noise;
        const hp = AC.createBiquadFilter();
        hp.type = 'lowpass';
        hp.frequency.value = 6000;
        const ig = AC.createGain();
        ig.gain.setValueAtTime(0.9 * vol, t);
        ig.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
        src.connect(hp); hp.connect(ig);
        // 2) 몸통 공명: 높은 Q의 필터 여러 개 (플라스틱 원반이 울리는 소리)
        [[620, 0.9, 0.09], [1150, 1, 0.07], [1900, 0.7, 0.05], [3100, 0.4, 0.035]].forEach(([f, amp, dec]) => {
          const bp = AC.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = f * k;
          bp.Q.value = 14;
          const g = AC.createGain();
          g.gain.setValueAtTime(amp * vol * 2.2, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + dec);
          ig.connect(bp); bp.connect(g); g.connect(master);
        });
        ig.connect(master);
        src.start(t, Math.random() * 0.4, 0.02);
        // 3) 묵직함: 낮은 '툭'
        tone(t, { f: 210 * k, f2: 120, dur: 0.07, gain: 0.3 * vol });
        t += 0.05 + Math.random() * 0.055;
      }
    },
    card() { // 종이 카드가 스르륵 미끄러지는 소리
      const a = ac(); if (!a) return;
      const t = a.currentTime;
      burst(t, { dur: 0.16, f: 2000, f2: 5000, q: 0.6, gain: 0.32, attack: 0.03 });
    },
    flip() { // 카드를 뒤집는 짧은 종이 소리
      const a = ac(); if (!a) return;
      const t = a.currentTime;
      burst(t, { dur: 0.09, f: 2600, f2: 6000, q: 0.7, gain: 0.3, attack: 0.012 });
    },
    dice() { // 주사위 구르는 소리 (화면의 숫자 굴림과 같은 길이)
      const a = ac(); if (!a) return;
      const t0 = a.currentTime;
      for (let i = 0; i < 9; i++) {
        const t = t0 + i * 0.09 + Math.random() * 0.02;
        const k = 1 - i / 10;
        burst(t, { dur: 0.045, f: 700 + Math.random() * 2200, q: 1.5, gain: 0.35 * k + 0.05 });
        tone(t, { f: 180 + Math.random() * 160, f2: 100, dur: 0.06, gain: 0.12 * k + 0.02, type: 'triangle' });
      }
      tone(t0 + 0.86, { f: 130, f2: 70, dur: 0.14, gain: 0.25 });
      burst(t0 + 0.86, { dur: 0.06, f: 1200, q: 1, gain: 0.3 });
    },
  };
  // 브라우저 정책상 첫 클릭/터치에서 소리를 켠다
  if (typeof document !== 'undefined') {
    const unlock = () => { ac(); };
    document.addEventListener('pointerdown', unlock, { capture: true });
    document.addEventListener('keydown', unlock, { capture: true });
  }

  const cardCount = (v) => v.players.reduce((s, p) => s + p.cards.length, 0);
  const commitTotal = (v) => v.players.reduce((s, p) => s + p.commit, 0);
  function sounds(prev, v) {
    if (!prev || prev.round !== v.round) return; // 새 라운드는 주사위/나눠주기 소리에서 처리
    if (prev.phase === 'reveal' && v.phase !== 'reveal') { SFX.flip(); }
    else if (cardCount(v) > cardCount(prev) && v.phase !== 'reveal') SFX.card();
    const dc = commitTotal(v) - commitTotal(prev);
    if (dc > 0 && v.phase !== 'roundEnd') SFX.chip(Math.ceil(dc / 2));
    if (prev.phase !== 'roundEnd' && v.phase === 'roundEnd') later(() => SFX.chip(4), 350); // 팟을 가져가는 소리
  }

  /* ---------- 마운트 ---------- */
  function mount(opts) {
    stop();
    ctx = {
      send: opts.send, onExit: opts.onExit, onReplay: opts.onReplay || null, replayHint: opts.replayHint || '',
      view: null, prev: null, raise: 1, status: '', tEnd: 0, total: 1, lastRound: -1, el: opts.el || document.getElementById('app'),
    };
    if (!listening) {
      document.addEventListener('click', onClick);
      document.addEventListener('input', onInput);
      listening = true;
    }
    ticker = setInterval(tickBar, 120);
    update(opts.view);
  }

  function stop() {
    if (ticker) clearInterval(ticker);
    if (diceTimer) clearInterval(diceTimer);
    timeouts.splice(0).forEach(clearTimeout);
    if (master) { try { master.disconnect(); } catch (e) { /* ignore */ } master = null; }
    document.querySelectorAll('i.hs-chipd.fly').forEach((n) => n.remove());
    ticker = null;
    diceTimer = null;
    ctx = null;
  }

  function setStatus(t) {
    if (!ctx) return;
    ctx.status = t || '';
    render();
  }

  function update(view) {
    if (!ctx || !view) return;
    ctx.prev = ctx.view;
    ctx.view = view;
    ctx.tEnd = Date.now() + (view.phase === 'roundEnd' ? view.endLeft : view.left);
    ctx.total = Math.max(1, view.phase === 'roundEnd' ? 7000 : view.turnSec * 1000);
    if (view.legal && view.legal.bet) ctx.raise = Math.max(1, Math.min(ctx.raise, view.legal.bet.raiseMax || 1));
    else ctx.raise = 1;
    const newRound = view.round !== ctx.lastRound && view.phase !== 'init';
    ctx.deal = newRound;
    ctx.fresh = true;
    render();
    if (newRound) {
      ctx.lastRound = view.round;
      rollDice(view.limit);
      SFX.dice();
      const ins = view.players.filter((p) => p.in).length;
      for (let i = 0; i < ins * 3; i++) later(SFX.card, 1150 + i * 100); // 카드 한 장이 날아갈 때마다 소리 한 번
      later(() => SFX.chip(Math.max(1, ins - 1)), 600);
    } else sounds(ctx.prev, view);
  }

  /* ---------- 클릭 처리: 엔진에 요청만 보낸다 ---------- */
  function onClick(e) {
    const el = e.target.closest && e.target.closest('[data-hs]');
    if (!el || !ctx || el.disabled) return;
    const v = ctx.view;
    const k = el.dataset.hs;
    if (k === 'reveal') ctx.send({ t: 'reveal', i: +el.dataset.i });
    else if (k === 'bet') {
      const a = el.dataset.a;
      ctx.send(a === 'raise' ? { t: 'bet', a, amt: ctx.raise } : { t: 'bet', a });
    } else if (k === 'hs') ctx.send({ t: 'hs', a: el.dataset.a });
    else if (k === 'raiseDelta' && v && v.legal.bet) {
      ctx.raise = Math.max(1, Math.min(v.legal.bet.raiseMax, ctx.raise + +el.dataset.d));
      refreshRaise();
    } else if (k === 'exit') {
      if (v && v.phase !== 'over' && !confirm('게임에서 나갈까요?')) return;
      ctx.onExit();
    } else if (k === 'replay' && ctx.onReplay) ctx.onReplay();
  }

  function onInput(e) {
    if (!ctx || !ctx.view || !e.target.matches || !e.target.matches('[data-hs-slider]')) return;
    const b = ctx.view.legal.bet;
    if (!b) return;
    ctx.raise = Math.max(1, Math.min(b.raiseMax, +e.target.value || 1));
    refreshRaise();
  }

  // 슬라이더를 끌 때 화면 전체를 다시 그리지 않고 숫자만 갱신한다
  function refreshRaise() {
    const v = ctx.view;
    const b = v.legal.bet;
    if (!b) return;
    const me = v.players.find((p) => p.id === v.me);
    const target = v.betCur + ctx.raise;
    const set = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
    set('hsTarget', target);
    set('hsPay', `+${target - me.commit}`);
    set('hsRaiseAmt', `+${target - me.commit}`);
    const sl = document.getElementById('hsSlider');
    if (sl) { sl.value = ctx.raise; sl.style.setProperty('--p', b.raiseMax > 1 ? ((ctx.raise - 1) / (b.raiseMax - 1)) * 100 + '%' : '100%'); }
    document.querySelectorAll('[data-hs=raiseDelta]').forEach((el) => {
      const d = +el.dataset.d;
      el.disabled = d < 0 ? ctx.raise <= 1 : ctx.raise >= b.raiseMax;
    });
  }

  /* ---------- 남은 시간 / 주사위 ---------- */
  function tickBar() {
    if (!ctx || !ctx.view) return;
    const left = Math.max(0, ctx.tEnd - Date.now());
    const sec = Math.ceil(left / 1000);
    const t = document.getElementById('hsSec');
    const b = document.getElementById('hsBar');
    if (t) { t.textContent = sec; t.parentNode.classList.toggle('low', sec <= 5 && ctx.view.phase !== 'roundEnd'); }
    if (b) b.style.width = Math.min(100, (left / ctx.total) * 100) + '%';
  }

  function rollDice(limit) {
    if (diceTimer) clearInterval(diceTimer);
    let n = 0;
    diceTimer = setInterval(() => {
      const el = document.getElementById('hsLimit');
      if (!el) { clearInterval(diceTimer); diceTimer = null; return; }
      n++;
      if (n >= 9) { el.textContent = limit; el.parentNode.classList.remove('rolling'); clearInterval(diceTimer); diceTimer = null; return; }
      el.parentNode.classList.add('rolling');
      el.textContent = 5 + Math.floor(Math.random() * 8);
    }, 90);
  }

  /* ---------- 그리기 ---------- */
  const SLOTS = {
    1: [[50, 14]],
    2: [[15, 44], [85, 44]],
    3: [[12, 50], [50, 14], [88, 50]],
    4: [[11, 58], [30, 15], [70, 15], [89, 58]],
    5: [[10, 64], [16, 24], [50, 12], [84, 24], [90, 64]],
  };

  const smallCard = (c, pid, ci) => (c.v === null
    ? `<span class="hs-card sm back" data-pid="${pid}" data-ci="${ci}"></span>`
    : `<span class="hs-card sm up ${c.v < 0 ? 'neg' : ''}" data-pid="${pid}" data-ci="${ci}"><b>${c.v}</b></span>`);

  function seatHtml(p, v, slot) {
    const isTurn = v.turn === p.id && (v.phase === 'hitstay' || v.phase === 'bet1' || v.phase === 'bet2');
    const win = v.result && v.result.winners && v.result.winners.includes(p.id);
    const sums = v.result && v.result.sums && v.result.sums[p.id];
    const badges = [];
    if (v.dealer === p.id && p.alive) badges.push('<span class="hs-badge dealer">선</span>');
    if (!p.alive) badges.push('<span class="hs-badge off">탈락</span>');
    else if (p.folded) badges.push('<span class="hs-badge off">포기</span>');
    else if (win) badges.push('<span class="hs-badge win">WIN</span>');
    let note = '';
    if (sums) note = `<div class="hs-note">${sums.sum} · ${sums.count}장</div>`;
    else if (isTurn) note = '<div class="hs-note gold">생각 중…</div>';
    else if (v.phase === 'reveal' && p.in && !p.chosen) note = '<div class="hs-note">카드 고르는 중…</div>';
    else if (p.staying && !p.folded && p.alive && v.phase !== 'roundEnd') note = '<div class="hs-note">STAY</div>';
    return `<div class="hs-seat ${isTurn ? 'turn' : ''} ${!p.alive ? 'dead' : ''} ${p.folded ? 'folded' : ''} ${win ? 'win' : ''}" data-sid="${p.id}" style="left:${slot[0]}%;top:${slot[1]}%">
      ${badges.join('')}
      <div class="hs-name"><i class="hs-dot ${p.ai ? 'ai' : ''}"></i>${esc(p.name)}</div>
      ${p.in ? `<div class="hs-cards ${p.cards.length > 4 ? 'many' : ''}">${p.cards.map((c, i) => smallCard(c, p.id, i)).join('')}</div>` : ''}
      ${note}
      <div class="hs-stack"><i class="hs-ico"></i><b>${p.chips}</b>${p.in && p.commit ? `<span class="hs-bet">${p.commit}</span>` : ''}</div>
    </div>`;
  }

  function potChips(v) {
    const n = Math.min(24, v.pot);
    const prevN = ctx.prev && ctx.prev.round === v.round && ctx.prev.phase !== 'roundEnd' ? Math.min(24, ctx.prev.pot) : n;
    let h = '';
    for (let i = 0; i < n; i++) {
      const ang = i * 2.4;
      const r = 6 + Math.sqrt(i) * 11;
      h += `<i class="hs-chipd ${i >= prevN ? 'new' : ''}" style="left:calc(50% + ${(Math.cos(ang) * r).toFixed(1)}px);top:calc(50% + ${(Math.sin(ang) * r * 0.62).toFixed(1)}px)"></i>`;
    }
    return h;
  }

  function resultText(v) {
    const r = v.result;
    if (!r) return '';
    const name = (id) => esc((v.players.find((p) => p.id === id) || {}).name || '');
    if (r.type === 'single') return `${name(r.winners[0])} 승리 · 칩 ${r.pot} (모두 포기)`;
    if (r.type === 'draw') return `모두 한계(${r.limit}) 초과 · 무승부 · 팟 ${r.pot} 균등 분배`;
    if (r.winners.length > 1) return `${r.winners.map(name).join(', ')} 공동 승리 · 칩 ${r.pot} 분배`;
    return `${name(r.winners[0])} 승리 · 칩 ${r.pot}`;
  }

  function myCardsHtml(v, me) {
    return me.cards.map((c, i) => {
      const neg = c.v < 0 ? 'neg' : '';
      if (v.legal.reveal) return `<button class="hs-card big priv pick ${neg}" data-hs="reveal" data-i="${i}" data-pid="${me.id}" data-ci="${i}"><b>${c.v}</b></button>`;
      return `<span class="hs-card big ${c.up ? '' : 'priv'} ${neg}" data-pid="${me.id}" data-ci="${i}"><b>${c.v}</b></span>`;
    }).join('');
  }

  function actionsHtml(v, me) {
    const L = v.legal;
    if (!me.alive) return '<p class="hs-hint">탈락했어요. 관전 중입니다.</p>';
    if (v.phase === 'reveal') {
      return L.reveal
        ? '<p class="hs-hint gold">공개할 카드 한 장을 눌러 선택하세요. 나머지 두 장은 끝까지 비공개예요.</p>'
        : '<p class="hs-hint">다른 플레이어가 고르기를 기다리는 중…</p>';
    }
    if (v.phase === 'bet1' || v.phase === 'bet2') {
      if (!L.bet) {
        const who = v.players.find((p) => p.id === v.turn);
        return me.folded ? '<p class="hs-hint">포기했어요. 이번 라운드가 끝나기를 기다려요.</p>' : `<p class="hs-hint">${esc(who ? who.name : '')} 님의 ${v.phase === 'bet1' ? '1차' : '2차'} 베팅 차례예요.</p>`;
      }
      const b = L.bet;
      const target = v.betCur + ctx.raise;
      const pct = b.raiseMax > 1 ? ((ctx.raise - 1) / (b.raiseMax - 1)) * 100 : 100;
      return `<div class="hs-bet-panel">
        <div class="hs-bet-info">
          <div><small>베팅 목표</small><div class="hs-target"><b id="hsTarget">${b.raise ? target : v.betCur}</b><span>칩까지</span></div><small>이번에 낼 칩 <span id="hsPay">+${b.raise ? target - me.commit : b.toCall}</span></small></div>
          <div class="hs-slide"><div class="hs-slide-top"><span>${v.betCur + 1}</span><span>상한 ${v.cap}</span></div>
            <input type="range" id="hsSlider" data-hs-slider min="1" max="${Math.max(1, b.raiseMax)}" value="${ctx.raise}" ${b.raise ? '' : 'disabled'} style="--p:${pct}%"></div>
        </div>
        <div class="hs-deltas">
          <button class="hs-d" data-hs="raiseDelta" data-d="-1" ${b.raise && ctx.raise > 1 ? '' : 'disabled'}>−1</button>
          <button class="hs-d" data-hs="raiseDelta" data-d="1" ${b.raise && ctx.raise < b.raiseMax ? '' : 'disabled'}>+1</button>
          <button class="hs-d" data-hs="raiseDelta" data-d="3" ${b.raise && ctx.raise < b.raiseMax ? '' : 'disabled'}>+3</button>
          <button class="hs-d" data-hs="raiseDelta" data-d="6" ${b.raise && ctx.raise < b.raiseMax ? '' : 'disabled'}>+6</button>
        </div>
      </div>
      <div class="hs-btns">
        <button class="hs-btn fold" data-hs="bet" data-a="fold">포기</button>
        <button class="hs-btn" data-hs="bet" data-a="${b.check ? 'check' : 'call'}">${b.check ? '체크' : `콜 <em>${b.toCall}</em>`}</button>
        <button class="hs-btn go" data-hs="bet" data-a="raise" ${b.raise ? '' : 'disabled'}>베팅 <em id="hsRaiseAmt">+${b.raise ? target - me.commit : 0}</em></button>
      </div>`;
    }
    if (v.phase === 'hitstay') {
      if (!L.hs) {
        const who = v.players.find((p) => p.id === v.turn);
        return me.folded ? '<p class="hs-hint">포기했어요.</p>' : me.staying ? '<p class="hs-hint">STAY했어요. 이제 카드를 받을 수 없어요.</p>' : `<p class="hs-hint">${esc(who ? who.name : '')} 님의 HIT / STAY 차례예요.</p>`;
      }
      return `<div class="hs-btns">
        <button class="hs-btn go" data-hs="hs" data-a="hit" ${L.hs.hit ? '' : 'disabled'}>HIT</button>
        <button class="hs-btn" data-hs="hs" data-a="stay">STAY</button>
      </div>`;
    }
    return '';
  }

  function finalHtml(v) {
    const rows = v.final
      .map((r) => `<tr class="${r.id === v.me ? 'me' : ''}"><td>${r.rank}</td><td>${esc(r.name)}</td><td>${r.rounds}</td><td>${r.chips}</td><td>${r.wins}</td><td>${r.potWon}</td></tr>`)
      .join('');
    const first = v.final[0];
    const mine = v.final.find((r) => r.id === v.me);
    return `<div class="hs-final">
      <h2>최종 결과</h2>
      <p class="hs-sub center">🥇 ${esc(first.name)} 최후의 생존${mine ? ` · 내 순위 ${mine.rank}위` : ''}</p>
      <table class="hs-res"><thead><tr><th>순위</th><th>이름</th><th>생존 라운드</th><th>칩</th><th>승리</th><th>획득 팟</th></tr></thead><tbody>${rows}</tbody></table>
      ${ctx.onReplay ? '<button class="btn" data-hs="replay">다시 플레이</button>' : `<p class="hs-hint center">${esc(ctx.replayHint || '방장이 다시 시작하기를 기다리는 중…')}</p>`}
      <button class="btn secondary" data-hs="exit">게임 선택 화면으로 돌아가기</button>
    </div>`;
  }

  function render() {
    if (!ctx || !ctx.view) return;
    const v = ctx.view;
    const me = v.players.find((p) => p.id === v.me);
    const idx = v.players.findIndex((p) => p.id === v.me);
    const others = v.players.slice(idx + 1).concat(v.players.slice(0, idx)); // 내 왼쪽부터 시계 방향
    const phaseName = { init: '준비', reveal: '카드 공개', bet1: '1차 베팅', hitstay: 'HIT / STAY', bet2: '2차 베팅', showdown: '승부', roundEnd: '결과', over: '종료' }[v.phase] || '';
    const slots = SLOTS[Math.min(5, others.length)] || SLOTS[5];
    if (v.phase === 'over') {
      ctx.el.innerHTML = `<div class="hs-wrap">${ctx.status ? `<div class="hs-status">${esc(ctx.status)}</div>` : ''}<div class="hs-info"><b>HIT, STAY</b> · ${esc(v.modeName)} · ${v.round}라운드</div>${finalHtml(v)}</div>`;
      return;
    }
    ctx.el.innerHTML = `
      <div class="hs-wrap">
        ${ctx.status ? `<div class="hs-status">${esc(ctx.status)}</div>` : ''}
        <div class="hs-info"><b>${v.round}라운드</b> · ${phaseName} <span>${esc(v.modeName)} · 기본 베팅 ${v.base} · 덱 ${v.deck}장</span></div>
        <div class="hs-table">
          ${others.map((p, i) => seatHtml(p, v, slots[i] || slots[slots.length - 1])).join('')}
          <div class="hs-mid">
            <div class="hs-die"><b id="hsLimit">${v.limit}</b></div>
            <small>한계 숫자</small>
            <div class="hs-pile">
              <span class="hs-deck"></span>
              <div class="hs-pot-area">${potChips(v)}</div>
            </div>
            <div class="hs-pot">POT <b>${v.pot}</b></div>
            ${v.phase === 'roundEnd' && v.result ? `<div class="hs-pill">${resultText(v)}</div>` : ''}
          </div>
          <button class="hs-exit" data-hs="exit">나가기</button>
        </div>
        <div class="hs-timer"><div class="hs-track"><i id="hsBar"></i></div><div class="hs-time">${v.phase === 'roundEnd' ? '다음 라운드 ' : ''}<span id="hsSec">${Math.ceil((v.phase === 'roundEnd' ? v.endLeft : v.left) / 1000)}</span>초</div></div>
        <div class="hs-me ${v.turn === v.me ? 'turn' : ''} ${me.folded ? 'folded' : ''}">
          <div class="hs-me-head">
            <b>내 카드</b>
            ${v.dealer === me.id ? '<span class="hs-badge dealer in">선</span>' : ''}
            ${me.folded ? '<span class="hs-badge off in">포기</span>' : ''}${me.staying && !me.folded ? '<span class="hs-badge in">STAY</span>' : ''}
            <span class="hs-stack"><i class="hs-ico"></i><b>${me.chips}</b>${me.in && me.commit ? `<span class="hs-bet">${me.commit}</span>` : ''}</span>
          </div>
          <div class="hs-hand ${me.cards.length > 6 ? "dense" : ""}">${myCardsHtml(v, me) || '<span class="hs-empty">—</span>'}</div>
          ${actionsHtml(v, me)}
        </div>
      </div>`;
    tickBar();
    afterRender();
  }

  /* ---------- 카드·칩 이동 애니메이션 ---------- */
  function chipFly(src, dst, n, delay) {
    if (!src || !dst) return;
    const a = src.getBoundingClientRect();
    const b = dst.getBoundingClientRect();
    for (let i = 0; i < n; i++) {
      const c = document.createElement('i');
      c.className = 'hs-chipd fly';
      c.style.cssText = `position:fixed;left:${a.left + a.width / 2}px;top:${a.top + a.height / 2}px;margin:-15px 0 0 -15px;z-index:50;pointer-events:none;opacity:0`;
      document.body.appendChild(c);
      const dx = b.left + b.width / 2 + (Math.random() - 0.5) * 50 - (a.left + a.width / 2);
      const dy = b.top + b.height / 2 + (Math.random() - 0.5) * 30 - (a.top + a.height / 2);
      const an = c.animate([
        { transform: 'translate(0,0) scale(1.1)', opacity: 0, offset: 0 },
        { transform: 'translate(0,0) scale(1.1)', opacity: 1, offset: 0.08 },
        { transform: `translate(${dx}px,${dy}px) scale(0.9)`, opacity: 1, offset: 1 },
      ], { duration: 520, delay: (delay || 0) + i * 70, easing: 'cubic-bezier(.3,.6,.3,1)', fill: 'both' });
      an.onfinish = () => c.remove();
    }
  }

  function afterRender() {
    if (!ctx || !ctx.fresh) return;
    ctx.fresh = false;
    const v = ctx.view;
    const prev = ctx.prev;
    const el = ctx.el;
    const deck = el.querySelector('.hs-deck');
    const pot = el.querySelector('.hs-pot-area');
    const seatOf = (id) => (id === v.me ? el.querySelector('.hs-me .hs-ico') : el.querySelector(`[data-sid="${id}"] .hs-ico`));
    const fly = (node, delay) => {
      if (!node || !deck) return;
      const r = node.getBoundingClientRect();
      const d = deck.getBoundingClientRect();
      node.style.setProperty('--dx', (d.left + d.width / 2 - (r.left + r.width / 2)) + 'px');
      node.style.setProperty('--dy', (d.top + d.height / 2 - (r.top + r.height / 2)) + 'px');
      node.style.animation = `hsFly 0.5s cubic-bezier(.2,.7,.3,1) ${delay}ms backwards`;
    };
    const cardEl = (id, ci) => el.querySelector(`[data-pid="${id}"][data-ci="${ci}"]`);
    if (ctx.deal) {
      ctx.deal = false;
      const ins = v.players.filter((p) => p.in);
      for (let ci = 0; ci < 3; ci++) ins.forEach((p, j) => fly(cardEl(p.id, ci), 1100 + (ci * ins.length + j) * 100));
      ins.forEach((p) => chipFly(seatOf(p.id), pot, Math.min(3, v.base), 500));
      return;
    }
    if (!prev || prev.round !== v.round) return;
    v.players.forEach((p) => {
      const pp = prev.players.find((x) => x.id === p.id);
      if (!pp) return;
      for (let ci = pp.cards.length; ci < p.cards.length; ci++) fly(cardEl(p.id, ci), 0);
      const d = p.commit - pp.commit;
      if (d > 0 && v.phase !== 'roundEnd') chipFly(seatOf(p.id), pot, Math.min(6, d), 0);
    });
    if (prev.phase !== 'roundEnd' && v.phase === 'roundEnd' && v.result) {
      v.result.winners.forEach((id) => chipFly(pot, seatOf(id), Math.min(6, Math.ceil((v.result.gain[id] || 1) / 2)), 350));
    }
  }

  root.HSUI = { mount, update, setStatus, stop };
})(typeof window !== 'undefined' ? window : globalThis);

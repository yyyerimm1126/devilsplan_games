/* 배경음악(YouTube 임베드, 실패 시 합성음) + 클릭 효과음.
   메뉴 화면(Bgm.menu())에서만 재생하고, 게임이 시작되면(Bgm.game()) 서서히 꺼진다.
   브라우저 정책상 첫 터치/클릭 이후에 시작되며, 우측 상단 버튼으로 끄고 켤 수 있다. */
(function (root) {
  'use strict';

  const KEY = 'dvp-bgm-muted';
  const VOL = 0.26;
  const BEAT = 3.4; // 낮은 맥박 간격(초)
  const SFX_VOL = 0.55;
  const YT_ID = 'Ej4LBg3EZ5k'; // 데블스 플랜, 유배지 (안초안 there's no draft)
  const YT_VOL = 55; // 0~100

  let ctx = null, master = null, bus = null, sfx = null;
  let scene = 'menu';
  let unlocked = false;
  let muted = false;
  let sched = null, offT = null, btn = null;
  let nextBeat = 0, nextPing = 0;
  try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* 저장소 사용 불가 */ }

  const wantOn = () => unlocked && !muted && scene === 'menu' && !document.hidden;

  // 아주 부드러운 저음 맥박 (긴장은 살짝, 무섭지 않게)
  function thump(t, vol) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.3);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
    o.connect(g); g.connect(bus);
    o.start(t); o.stop(t + 0.8);
  }

  // 맑고 낮은 종소리 (A 마이너 펜타토닉)
  function ping(t) {
    const notes = [440, 523.25, 659.25, 783.99];
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = notes[Math.floor(Math.random() * notes.length)];
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.02, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.6);
    o.connect(g);
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.random() * 1.2 - 0.6;
      g.connect(p); p.connect(bus);
    } else g.connect(bus);
    o.start(t); o.stop(t + 3.8);
  }

  function tick() {
    if (!ctx) return;
    const horizon = ctx.currentTime + 1.2;
    while (nextBeat < horizon) {
      thump(nextBeat, 0.16);
      nextBeat += BEAT;
    }
    if (nextPing < horizon) {
      ping(Math.max(nextPing, ctx.currentTime + 0.05));
      nextPing = ctx.currentTime + 9 + Math.random() * 8;
    }
  }

  function lfo(freq, depth, target) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = freq;
    g.gain.value = depth;
    o.connect(g); g.connect(target);
    o.start();
  }

  function build() {
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0;

    // 공간감: 어두운 에코
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1400;
    const delay = ctx.createDelay(1.5); delay.delayTime.value = 0.43;
    const fb = ctx.createGain(); fb.gain.value = 0.3;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 900;
    bus = ctx.createGain();
    bus.connect(lp);
    bus.connect(delay); delay.connect(dlp); dlp.connect(fb); fb.connect(delay); dlp.connect(lp);
    lp.connect(master); master.connect(ctx.destination);

    // 따뜻한 저음 드론 (부드러운 사인/삼각파)
    const df = ctx.createBiquadFilter();
    df.type = 'lowpass'; df.frequency.value = 200; df.Q.value = 0.7;
    const dg = ctx.createGain(); dg.gain.value = 0.2;
    [['sine', 55, 0, 1], ['triangle', 110, -4, 0.5], ['triangle', 110, 4, 0.5]].forEach(([type, f, d, vol]) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = f; o.detune.value = d;
      g.gain.value = vol;
      o.connect(g); g.connect(df); o.start();
    });
    df.connect(dg); dg.connect(bus);
    lfo(0.05, 50, df.frequency);

    // 잔잔한 A 마이너 화음(A - E - A - C): 느리게 부풀었다 가라앉아요
    [110, 164.81, 220, 261.63].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = f;
      g.gain.value = 0.035;
      lfo(0.035 + i * 0.019, 0.03, g.gain);
      o.connect(g); g.connect(bus); o.start();
    });

    nextBeat = ctx.currentTime + 1;
    nextPing = ctx.currentTime + 6;
    return true;
  }

  function fade(v, sec) {
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(master.gain.value, t);
    master.gain.linearRampToValueAtTime(v, t + sec);
  }

  function updateBtn() {
    if (!btn) return;
    const on = unlocked && !muted;
    btn.hidden = scene !== 'menu';
    btn.classList.toggle('off', !on && unlocked);
    btn.classList.toggle('hint', !unlocked && !muted);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    btn.title = on ? '배경음악 끄기' : '배경음악 켜기';
  }

  /* ---------- 메인 음악: YouTube 플레이어를 화면 밖에 숨겨 재생 ----------
     음원 파일을 사이트에 넣지 않고 YouTube 임베드로 재생한다. 못 불러오면(오프라인 등) 합성음으로 대신한다. */
  let yt = null, ytReady = false, ytFailed = false, ytBlocked = false, ytErr = null;
  let ytVol = 0, ytFadeT = null, ytOffT = null, ytTimeout = null;

  function ytFail() {
    if (ytFailed) return;
    ytFailed = true;
    clearTimeout(ytTimeout);
    stopYt(true);
    apply();
  }

  function ytInit() {
    const box = document.createElement('div');
    box.id = 'bgm-yt';
    box.innerHTML = '<div id="bgm-yt-p"></div>';
    document.body.appendChild(box);
    const make = () => {
      const vars = { controls: 0, disablekb: 1, loop: 1, playlist: YT_ID, playsinline: 1, rel: 0, modestbranding: 1 };
      if (/^https?:/.test(location.protocol)) vars.origin = location.origin;
      yt = new root.YT.Player('bgm-yt-p', {
        width: '200', height: '200', videoId: YT_ID, playerVars: vars,
        events: {
          onReady: () => { ytReady = true; clearTimeout(ytTimeout); yt.setVolume(0); apply(); },
          onError: (e) => { ytErr = e && e.data; ytFail(); },
          onAutoplayBlocked: () => { ytBlocked = true; },
          onStateChange: (e) => { if (e.data === 0) yt.playVideo(); }, // 끝나면 처음부터 다시
        },
      });
    };
    if (root.YT && root.YT.Player) make();
    else {
      const prev = root.onYouTubeIframeAPIReady;
      root.onYouTubeIframeAPIReady = () => { if (prev) prev(); make(); };
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = ytFail;
      document.head.appendChild(s);
    }
    ytTimeout = setTimeout(() => { if (!ytReady) ytFail(); }, 12000);
  }

  function ytFade(target, ms) {
    clearInterval(ytFadeT);
    const from = ytVol, n = 20;
    let i = 0;
    ytFadeT = setInterval(() => {
      i++;
      ytVol = from + (target - from) * (i / n);
      try { yt.setVolume(Math.round(ytVol)); } catch (e) { /* 무시 */ }
      if (i >= n) clearInterval(ytFadeT);
    }, ms / n);
  }

  function startYt() {
    if (!ytReady) return; // 준비되면 onReady에서 다시 호출된다
    clearTimeout(ytOffT);
    ytBlocked = false;
    try { yt.unMute(); yt.playVideo(); } catch (e) { /* 무시 */ }
    ytFade(YT_VOL, 2400);
  }

  function stopYt(now) {
    if (!ytReady) return;
    ytFade(0, now ? 50 : (scene === 'game' ? 900 : 600));
    clearTimeout(ytOffT);
    ytOffT = setTimeout(() => { if (!wantOn() || ytFailed) { try { yt.pauseVideo(); } catch (e) { /* 무시 */ } } }, now ? 120 : 1100);
  }

  /* ---------- 합성 음악(대체용) ---------- */
  function startSynth() {
    if (!ctx && !build()) return;
    clearTimeout(offT);
    ctx.resume();
    if (!sched) { nextBeat = ctx.currentTime + 1; sched = setInterval(tick, 300); }
    fade(VOL, 2.6);
  }

  function stopSynth() {
    if (!ctx) return;
    fade(0, scene === 'game' ? 0.9 : 0.6);
    clearTimeout(offT);
    offT = setTimeout(() => {
      if (wantOn() && ytFailed) return;
      clearInterval(sched); sched = null;
      ctx.suspend();
    }, 1200);
  }

  function apply() {
    if (unlocked) {
      if (wantOn()) {
        if (ytFailed) startSynth(); else startYt();
      } else {
        stopSynth();
        stopYt();
      }
    }
    updateBtn();
  }

  /* ---------- 첫 입장 화면: 브라우저는 터치 전에 소리를 막기 때문에 한 번 눌러야 시작된다 ---------- */
  function showGate() {
    if (unlocked || muted || scene !== 'menu') return;
    const g = document.createElement('div');
    g.id = 'bgm-gate';
    g.innerHTML = '<button type="button" class="gate-btn">입장하기</button>';
    g.addEventListener('click', () => {
      unlock();
      g.classList.add('out');
      setTimeout(() => g.remove(), 600);
    });
    document.body.appendChild(g);
  }

  function unlock() {
    if (unlocked) return;
    unlocked = true;
    root.removeEventListener('pointerdown', onFirst, true);
    root.removeEventListener('keydown', onFirst, true);
    apply();
  }
  function onFirst(e) {
    if (e.target && e.target.closest && e.target.closest('#bgm-btn')) return; // 버튼은 click에서 처리
    unlock();
  }
  // 자동재생이 막혔다면 다음 터치에서 다시 시도
  function retryBlocked() { if (ytBlocked && wantOn()) startYt(); }

  function onBtn() {
    if (!unlocked) muted = false;
    else muted = !muted;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { /* 무시 */ }
    if (!unlocked) unlock(); else apply();
  }

  /* ---------- 클릭 효과음: 묵직한 "쿵" ---------- */
  let sctx = null, noiseBuf = null;
  function sfxCtx() {
    if (sctx) return sctx;
    const AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    sctx = new AC();
    const len = Math.floor(sctx.sampleRate * 0.08);
    noiseBuf = sctx.createBuffer(1, len, sctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return sctx;
  }

  function clickSound() {
    if (muted) return;
    const c = sfxCtx();
    if (!c) return;
    if (c.state === 'suspended') c.resume();
    const t = c.currentTime + 0.005;
    const out = c.createGain();
    out.gain.value = SFX_VOL;
    out.connect(c.destination);

    // 낮은 몸통: 사인파가 뚝 떨어지며 "쿵"
    const body = c.createOscillator(), bg = c.createGain();
    body.type = 'sine';
    body.frequency.setValueAtTime(135, t);
    body.frequency.exponentialRampToValueAtTime(48, t + 0.2);
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.exponentialRampToValueAtTime(1, t + 0.008);
    bg.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
    body.connect(bg); bg.connect(out);
    body.start(t); body.stop(t + 0.4);

    // 작은 스피커에서도 들리도록 한 옥타브 위 배음
    const mid = c.createOscillator(), mg = c.createGain();
    mid.type = 'triangle';
    mid.frequency.setValueAtTime(190, t);
    mid.frequency.exponentialRampToValueAtTime(85, t + 0.14);
    mg.gain.setValueAtTime(0.0001, t);
    mg.gain.exponentialRampToValueAtTime(0.5, t + 0.006);
    mg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    mid.connect(mg); mg.connect(out);
    mid.start(t); mid.stop(t + 0.22);

    // 묵직한 "탁" 하는 타격감: 짧은 노이즈를 낮게 걸러서
    const ns = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain();
    ns.buffer = noiseBuf;
    nf.type = 'lowpass'; nf.frequency.value = 520;
    ng.gain.setValueAtTime(0.35, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    ns.connect(nf); nf.connect(ng); ng.connect(out);
    ns.start(t);
  }

  function onClick(e) {
    const el = e.target && e.target.closest && e.target.closest('button, .btn, [data-act]');
    if (!el || el.disabled || el.id === 'bgm-btn') return;
    clickSound();
  }

  function init() {
    root.addEventListener('click', onClick, true);
    root.addEventListener('pointerdown', retryBlocked, true);
    ytInit();
    showGate();
    btn = document.createElement('button');
    btn.id = 'bgm-btn';
    btn.type = 'button';
    btn.setAttribute('aria-label', '배경음악');
    btn.innerHTML =
      '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M4 9.5v5h3.6L12 18.5v-13L7.6 9.5z" fill="currentColor" fill-opacity=".25"/>' +
      '<g class="w"><path d="M15.2 9.2a4 4 0 0 1 0 5.6"/><path d="M17.8 6.8a7.6 7.6 0 0 1 0 10.4"/></g>' +
      '<path class="x" d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>';
    btn.addEventListener('click', onBtn);
    document.body.appendChild(btn);
    root.addEventListener('pointerdown', onFirst, true);
    root.addEventListener('keydown', onFirst, true);
    document.addEventListener('visibilitychange', apply);
    updateBtn();
  }

  const setScene = (s) => { if (scene === s) return; scene = s; apply(); };
  root.Bgm = { menu: () => setScene('menu'), game: () => setScene('game'), toggle: onBtn,
    status: () => ({ unlocked, muted, scene, ytReady, ytFailed, ytErr, ytVol: Math.round(ytVol), ytState: yt && yt.getPlayerState ? yt.getPlayerState() : null }) };

  if (document.body) init(); else document.addEventListener('DOMContentLoaded', init);
})(window);

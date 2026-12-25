/* ============================================================
   国民股东计划 · shareholder.js
   领取流程：资格核验 → 份额计算 → 揭晓负债
   所有数据来自公开披露，计算结果仅为算术演示。
   ============================================================ */
(function () {
  'use strict';

  /* ---------- 数据口径 ---------- */
  var DEBT = 2388200 * 1e6;          // 中国恒大 2023-06-30 负债总额（元）
  var POP = 140489 * 1e4;            // 2025 年末全国人口（人）
  var CHILD_POP = 23015 * 1e4;       // 2025 年末 0–15 岁人口（人）
  var BORROW = 62477 * 1e7;          // 借款总额 6,247.7 亿元（元）
  var RATE = 0.0797;                 // 平均借款利率
  var PER_CAPITA = DEBT / POP;       // 1699.919566…
  var CHILD_SHARE = DEBT / CHILD_POP; // 10376.710840…
  var PER_SEC = BORROW * RATE / (365 * 86400); // 1578.962740…

  var STORE_KEY = 'shareholder.claim.v1';
  var SERIAL_PLACEHOLDER = 'EG-00000000-0000';
  var reducedMotion = false;
  try {
    reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch (e) { reducedMotion = false; }

  /* ---------- 小工具 ---------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtInt(n) {
    return Math.round(n).toLocaleString('en-US');
  }
  function fmtMoney(n) {
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function fmtDate(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
      ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function makeSerial(ts) {
    var d = new Date(ts);
    var ymd = '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
    var hex = Math.floor(Math.random() * 0xffff).toString(16).toUpperCase();
    while (hex.length < 4) hex = '0' + hex;
    return 'EG-' + ymd + '-' + hex;
  }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function easeOutCubic(t) { return 1 - Math.pow(1 - t, 3); }

  /* ---------- 存储 ---------- */
  function loadClaim() {
    try {
      var raw = window.localStorage.getItem(STORE_KEY);
      if (!raw) return null;
      var rec = JSON.parse(raw);
      if (!rec || typeof rec.serial !== 'string' || typeof rec.ts !== 'number') return null;
      return rec;
    } catch (e) { return null; }
  }
  function saveClaim(rec) {
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(rec)); } catch (e) { /* 隐私模式忽略 */ }
  }
  function clearClaim() {
    try { window.localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
  }

  /* ---------- DOM 引用 ---------- */
  var root = document.documentElement;
  var page = $('#page');
  var nav = $('#nav');
  var claim = $('#claim');
  var claimScroll = $('#claimScroll');
  var claimCert = $('#claimCert');
  var claimClose = $('#claimClose');
  var skipFlow = $('#skipFlow');
  var revealExtra = $('#revealExtra');
  var claimEyebrow = $('#claimEyebrow');
  var claimTitle = $('#claimTitle');
  var claimLead = $('#claimLead');
  var panelVerify = $('#panelVerify');
  var panelCalc = $('#panelCalc');
  var panelResult = $('#panelResult');
  var verifyList = $('#verifyList');
  var verifyStatus = $('#verifyStatus');
  var verifyItems = $$('#verifyList li');
  var calcDebt = $('#calcDebt');
  var calcPop = $('#calcPop');
  var calcShare = $('#calcShare');
  var certCaption = $('#certCaption');
  var skipHidden = skipFlow;
  var verifyStatusValue = verifyStatus;
  var progressSteps = $$('.p-step');
  var ctaLabels = $$('[data-cta-label]');
  var serialNodes = $$('[data-serial]');
  var claimTimeNodes = $$('[data-claim-time]');
  var dock = $('#claimDock');
  var dockAmount = $('#dockAmount');
  var resetBtn = $('#resetClaim');
  var toastEl = $('#toast');
  var liveDebt = $('#liveDebt');
  var liveAdded = $('#liveAdded');
  var saveCardBtn = $('#saveCardBtn');
  var copyBtn = $('#copyBtn');
  var shareBtn = $('#shareBtn');
  var replayBtn = $('#replayBtn');
  var methodClose = $('#methodClose');
  var audio = $('#claimAudio');
  var soundToggle = $('#soundToggle');

  /* ---------- 状态 ---------- */
  var state = {
    claimed: loadClaim(),
    current: null,
    phase: 'idle',          // idle | verify | calc | result
    timers: [],
    raf: 0,
    opener: null,
    pageStart: (window.performance && performance.now) ? performance.now() : Date.now(),
    liveTimer: 0,
    soundOn: true,
    audioFade: 0,
    audioWarm: false
  };

  var COPY = {
    verify: {
      step: '01', label: '资格核验',
      html: '正在确认，<br>你是不是个孩子。',
      lead: '不需要户口本，不需要出生证明。你说你是，我们原则上相信。'
    },
    calc: {
      step: '02', label: '份额计算',
      html: '正在计算，<br>你分到了什么。',
      lead: '请稍候。我们正在把一个很大的数字，除以另一个很大的数字。'
    },
    result: {
      step: '03', label: '领取结果',
      html: '恭喜，<br>你分到了一份负债。',
      lead: '股票没有，债有一份。下面是它的来历、算法，和每天增加的速度。'
    }
  };

  function setHeading(phase) {
    var c = COPY[phase];
    if (!c) return;
    claimEyebrow.innerHTML = '<span>' + c.step + '</span>' + c.label;
    claimTitle.innerHTML = c.html;
    claimLead.textContent = c.lead;
    $$('.p-step').forEach(function (el, i) {
      var n = i + 1;
      el.classList.toggle('is-active', n === Number(c.step));
      el.classList.toggle('is-done', n < Number(c.step));
    });
  }

  function after(ms, fn) {
    var id = window.setTimeout(function () {
      state.timers = state.timers.filter(function (t) { return t !== id; });
      fn();
    }, ms);
    state.timers.push(id);
    return id;
  }
  function clearTimers() {
    state.timers.forEach(function (id) { clearTimeout(id); });
    state.timers = [];
    if (state.raf) { cancelAnimationFrame(state.raf); state.raf = 0; }
  }

  /* ---------- 装饰：机刻花环（无位图、无 Emoji） ---------- */
  function rosetteSVG() {
    var s = '<svg viewBox="0 0 200 200" fill="none" stroke="currentColor" stroke-width=".55" aria-hidden="true">';
    [97, 93, 62, 57, 50, 34, 29, 22].forEach(function (r) {
      s += '<circle cx="100" cy="100" r="' + r + '"/>';
    });
    var i;
    for (i = 0; i < 24; i++) {
      s += '<ellipse cx="100" cy="63" rx="8.5" ry="37" transform="rotate(' + (i * 15) + ' 100 100)"/>';
    }
    for (i = 0; i < 24; i++) {
      s += '<ellipse cx="100" cy="76" rx="4.5" ry="24" transform="rotate(' + (i * 15 + 7.5) + ' 100 100)"/>';
    }
    for (i = 0; i < 12; i++) {
      s += '<ellipse cx="100" cy="82" rx="5" ry="18" transform="rotate(' + (i * 30) + ' 100 100)"/>';
    }
    s += '</svg>';
    return s;
  }
  $$('[data-rosette]').forEach(function (el) { el.innerHTML = rosetteSVG(); });

  /* ---------- 滚动入场 / 顶栏 ---------- */
  function initReveal() {
    var nodes = $$('[data-reveal]');
    if (!('IntersectionObserver' in window) || reducedMotion) {
      nodes.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    nodes.forEach(function (el) { io.observe(el); });
  }
  function initNav() {
    var onScroll = function () {
      if (nav) nav.classList.toggle('scrolled', window.scrollY > 24);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* ---------- 证书倾斜 ---------- */
  function initTilt() {
    var tilt = $('#certTilt');
    var heroCert = $('#heroCert');
    if (!tilt || !heroCert) return;
    var fine = false;
    try { fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { fine = false; }
    if (!fine || reducedMotion) return;
    var host = tilt.parentElement;
    host.addEventListener('pointermove', function (ev) {
      var r = heroCert.getBoundingClientRect();
      if (!r.width) return;
      var x = (ev.clientX - r.left) / r.width;
      var y = (ev.clientY - r.top) / r.height;
      heroCert.style.setProperty('--ry', clamp((x - 0.5) * 12, -6, 6).toFixed(2) + 'deg');
      heroCert.style.setProperty('--rx', clamp((0.5 - y) * 10, -5, 5).toFixed(2) + 'deg');
      heroCert.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
      heroCert.style.setProperty('--my', (y * 100).toFixed(1) + '%');
    });
    host.addEventListener('pointerleave', function () {
      heroCert.style.setProperty('--ry', '0deg');
      heroCert.style.setProperty('--rx', '0deg');
    });
  }

  /* ---------- 提示条 ---------- */
  var toastTimer = 0;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { toastEl.classList.remove('is-show'); }, 2600);
  }

  /* ---------- 领取态 UI ---------- */
  function applyClaimedUI(rec) {
    var has = !!rec;
    document.body.classList.toggle('has-claim', has);
    ctaLabels.forEach(function (el) { el.textContent = has ? '查看我的负债' : (el.dataset.defaultLabel || '领取我的那一股'); });
    if (resetBtn) resetBtn.hidden = !has;
    if (dock) {
      dock.classList.toggle('is-visible', has);
      dock.setAttribute('aria-hidden', has ? 'false' : 'true');
      dock.tabIndex = has ? 0 : -1;
    }
    if (has) {
      serialNodes.forEach(function (el) { el.textContent = rec.serial; });
      claimTimeNodes.forEach(function (el) { el.textContent = fmtDate(rec.ts); });
      if (dockAmount) dockAmount.textContent = '¥' + fmtMoney(PER_CAPITA);
    }
  }
  /* 保存按钮/CTA 的初始文案（区分导航与正文按钮） */
  ctaLabels.forEach(function (el) {
    el.dataset.defaultLabel = el.textContent.trim();
  });

  /* ---------- 流程面板 ---------- */
  function resetPanels() {
    clearTimers();
    claimCert.classList.remove('flipped', 'scanning', 'no-anim');
    panelVerify.hidden = false;
    panelCalc.hidden = true;
    panelResult.hidden = true;
    revealExtra.hidden = true;
    revealExtra.classList.remove('is-shown');
    verifyItems.forEach(function (li) { li.classList.remove('on'); });
    if (verifyStatusValue) verifyStatusValue.textContent = '核验中';
    calcDebt.textContent = '¥0';
    calcPop.textContent = '0 人';
    calcShare.textContent = '¥0.00';
    if (skipFlow) skipFlow.hidden = false;
    certCaption.textContent = '持股凭证（待核验）';
    setHeading('verify');
  }

  function startVerify() {
    resetPanels();
    state.phase = 'verify';
    claimCert.classList.add('scanning');
    var gap = reducedMotion ? 30 : 330;
    verifyItems.forEach(function (li, i) {
      after(gap * (i + 1), function () { li.classList.add('on'); });
    });
    after(gap * verifyItems.length + (reducedMotion ? 40 : 520), function () {
      if (verifyStatusValue) verifyStatusValue.textContent = '核验通过';
      startCalc();
    });
  }

  function startCalc() {
    state.phase = 'calc';
    panelVerify.hidden = true;
    panelCalc.hidden = false;
    setHeading('calc');
    certCaption.textContent = '持股凭证（计算份额中）';
    var dur = reducedMotion ? 60 : 1800;
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    function frame(now) {
      var p = clamp((now - t0) / dur, 0, 1);
      var e = easeOutCubic(p);
      calcDebt.textContent = '¥' + fmtInt(DEBT * e);
      calcPop.textContent = fmtInt(POP * e) + ' 人';
      calcShare.textContent = '¥' + fmtMoney(PER_CAPITA * e);
      if (p < 1) {
        state.raf = requestAnimationFrame(frame);
      } else {
        state.raf = 0;
        calcDebt.textContent = '¥' + fmtInt(DEBT);
        calcPop.textContent = fmtInt(POP) + ' 人';
        calcShare.textContent = '¥' + fmtMoney(PER_CAPITA);
        after(reducedMotion ? 60 : 700, function () {
          if (state.phase === 'calc') reveal({ persist: true });
        });
      }
    }
    state.raf = requestAnimationFrame(frame);
  }

  function reveal(opts) {
    opts = opts || {};
    var persist = opts.persist !== false;
    clearTimers();
    state.phase = 'result';
    var rec = opts.record;
    if (!rec) {
      var now = Date.now();
      rec = {
        serial: makeSerial(now),
        ts: now,
        amount: Math.round(PER_CAPITA * 100) / 100
      };
    }
    state.current = rec;
    if (persist) {
      state.claimed = rec;
      saveClaim(rec);
    }
    serialNodes.forEach(function (el) { el.textContent = rec.serial; });
    claimTimeNodes.forEach(function (el) { el.textContent = fmtDate(rec.ts); });

    panelVerify.hidden = true;
    panelCalc.hidden = true;
    panelResult.hidden = false;
    claimCert.classList.remove('scanning');
    claimCert.classList.add('flipped');
    certCaption.textContent = '负债确认书（已揭晓）';
    if (skipFlow) skipFlow.hidden = true;
    setHeading('result');

    revealExtra.hidden = false;
    // 强制一帧后再淡入
    requestAnimationFrame(function () { revealExtra.classList.add('is-shown'); });

    if (persist) applyClaimedUI(rec);
    startLiveClock();
    if (claimScroll && opts.scrollTop !== false) claimScroll.scrollTop = 0;
    if (claim) claim.scrollTop = 0;
  }

  function jumpToResult() {
    if (state.phase === 'result') return;
    reveal({ persist: true });
  }

  /* ---------- 领取配乐（点击领取时同帧触发播放，符合自动播放策略） ---------- */
  var AUDIO_VOL = 0.55;
  function syncSoundUI() {
    if (!soundToggle) return;
    var on = !!(audio && state.soundOn && !audio.paused && !audio.muted);
    soundToggle.setAttribute('aria-pressed', on ? 'true' : 'false');
    soundToggle.setAttribute('aria-label', on ? '关闭背景音乐' : '开启背景音乐');
    soundToggle.title = on ? '背景音乐：开（点击关闭）' : '背景音乐：关（点击开启）';
  }
  function stopAudioFade() {
    if (state.audioFade) { cancelAnimationFrame(state.audioFade); state.audioFade = 0; }
  }
  function fadeAudioIn() {
    if (!audio) return;
    stopAudioFade();
    if (reducedMotion) { audio.volume = AUDIO_VOL; return; }
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    var dur = 1100;
    audio.volume = 0.02;
    function step(now) {
      var p = clamp((now - t0) / dur, 0, 1);
      audio.volume = Math.max(0.02, AUDIO_VOL * p);
      if (p < 1) {
        state.audioFade = requestAnimationFrame(step);
      } else {
        audio.volume = AUDIO_VOL;
        state.audioFade = 0;
      }
    }
    state.audioFade = requestAnimationFrame(step);
  }
  // 音频默认 preload="none"，不拖慢首屏；鼠标悬停 / 按下 / 聚焦领取入口时才开始加载
  function warmClaimAudio() {
    if (!audio || state.audioWarm) return;
    state.audioWarm = true;
    try { audio.load(); } catch (e) { /* ignore */ }
  }
  function startClaimAudio() {
    if (!audio || !state.soundOn) { syncSoundUI(); return; }
    warmClaimAudio();
    audio.muted = false;
    stopAudioFade();
    try {
      var p = audio.play();
      if (p && typeof p.catch === 'function') {
        p.catch(function () { stopAudioFade(); syncSoundUI(); });
      }
      fadeAudioIn();
    } catch (e) { /* 不支持播放时静默 */ }
    syncSoundUI();
  }
  function pauseClaimAudio() {
    stopAudioFade();
    if (audio && !audio.paused) {
      try { audio.pause(); } catch (e) { /* ignore */ }
    }
    syncSoundUI();
  }
  function restartClaimAudio() {
    stopAudioFade();
    if (audio) {
      try { audio.currentTime = 0; } catch (e) { /* ignore */ }
    }
    startClaimAudio();
  }
  function toggleSound() {
    if (!audio) return;
    if (state.soundOn && !audio.paused) {
      state.soundOn = false;
      audio.muted = true;
      stopAudioFade();
      try { audio.pause(); } catch (e) { /* ignore */ }
      syncSoundUI();
    } else {
      state.soundOn = true;
      startClaimAudio();
    }
  }

  /* ---------- 打开 / 关闭浮层 ---------- */
  var focusableSel = 'a[href],button:not([disabled]),summary,input,select,textarea,[tabindex]:not([tabindex="-1"])';
  function getFocusable() {
    return $$(focusableSel, claim).filter(function (el) {
      if (el.hidden || el.closest('[hidden]')) return false;
      return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    });
  }

  function openClaim(opts) {
    opts = opts || {};
    if (state.phase !== 'idle') return;
    state.opener = document.activeElement;
    // 必须在点击事件的同步调用栈里 play()，否则会被浏览器自动播放策略拦截
    startClaimAudio();
    if (!claim.classList.contains('is-open')) {
      claim.classList.add('is-open');
      claim.setAttribute('aria-hidden', 'false');
      root.classList.add('claim-open');
      if (claimScroll) claimScroll.scrollTop = 0;
      claim.scrollTop = 0;
      // 背景不可聚焦
      if (page) page.setAttribute('inert', '');
      if (nav) nav.setAttribute('inert', '');
    }
    if (opts.direct === 'result') {
      resetPanels();
      reveal({ persist: false });
      return;
    }
    if (opts.direct === 'verify') {
      resetPanels();
      state.phase = 'verify';
      skipFlow.hidden = true;
      return;
    }
    if (state.claimed) {
      resetPanels();
      reveal({ persist: false, record: state.claimed });
    } else {
      startVerify();
    }
    var target = claimClose || claim;
    if (target && target.focus) {
      try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
    }
  }

  function closeClaim() {
    if (!claim.classList.contains('is-open')) return;
    pauseClaimAudio();
    clearTimers();
    claimCert.classList.remove('scanning');
    state.phase = 'idle';
    claim.classList.remove('is-open');
    claim.setAttribute('aria-hidden', 'true');
    root.classList.remove('claim-open');
    if (page) page.removeAttribute('inert');
    if (nav) nav.removeAttribute('inert');
    revealExtra.hidden = true;
    revealExtra.classList.remove('is-shown');
    // 如果未揭晓就关闭，下次重新开始
    if (!state.claimed) {
      panelVerify.hidden = false;
      panelCalc.hidden = true;
      panelResult.hidden = true;
      claimCert.classList.remove('flipped');
    }
    var op = state.opener;
    state.opener = null;
    if (op && op.focus && document.contains(op)) {
      try { op.focus({ preventScroll: true }); } catch (e) { op.focus(); }
    }
  }

  function onKeydown(ev) {
    if (!claim.classList.contains('is-open')) return;
    if (ev.key === 'Escape' || ev.key === 'Esc') {
      ev.preventDefault();
      closeClaim();
      return;
    }
    if (ev.key === 'Tab') {
      var list = getFocusable();
      if (!list.length) { ev.preventDefault(); return; }
      var first = list[0];
      var last = list[list.length - 1];
      var active = document.activeElement;
      if (ev.shiftKey) {
        if (active === first || !claim.contains(active)) { ev.preventDefault(); last.focus(); }
      } else if (active === last || !claim.contains(active)) {
        ev.preventDefault(); first.focus();
      }
    }
  }

  /* ---------- 模拟实时负债 ---------- */
  function startLiveClock() {
    if (state.liveTimer) return;
    function tick() {
      var now = (window.performance && performance.now) ? performance.now() : Date.now();
      var sec = Math.max(0, (now - state.pageStart) / 1000);
      var added = PER_SEC * sec;
      if (liveDebt) liveDebt.textContent = '¥' + fmtMoney(DEBT + added);
      if (liveAdded) liveAdded.textContent = '¥' + fmtMoney(added);
    }
    tick();
    state.liveTimer = window.setInterval(tick, 100);
  }

  /* ---------- 分享文案 ---------- */
  function buildShareText() {
    var rec = state.current || state.claimed || { serial: 'EG-00000000-0000', ts: Date.now() };
    var url = location.href.split('#')[0];
    return [
      '我领到的不是股票，是 ¥' + fmtMoney(PER_CAPITA) + ' 的人均负债。',
      '¥2,388,200,000,000（中国恒大集团 2023 年 6 月末负债总额）÷ 1,404,890,000（2025 年末全国人口）= ¥' + fmtMoney(PER_CAPITA) + ' / 人',
      '负债确认书 No.' + rec.serial + ' · 国民股东计划（讽刺互动作品）',
      url
    ].join('\n');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '-1000px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand && document.execCommand('copy');
      document.body.removeChild(ta);
      return !!ok;
    } catch (e) { return false; }
  }

  /* ============================================================
     分享卡片：Canvas 2D 手绘（1080 × 1440）
     ============================================================ */
  var FONT_SERIF = '"Songti SC","STSong","Source Han Serif SC","SimSun",serif';
  var FONT_NUM = '"Didot","Bodoni 72","Baskerville","Georgia","Times New Roman",serif';
  var FONT_SANS = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';
  var FONT_MONO = '"SF Mono","Menlo","Consolas","Courier New",monospace';

  function arcText(ctx, text, cx, cy, r, centerAngle, spacing, rotationOffset) {
    var chars = Array.from ? Array.from(text) : text.split('');
    var n = chars.length;
    if (!n) return;
    var step = spacing / r;
    var start = centerAngle - (n - 1) / 2 * step;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    chars.forEach(function (ch, i) {
      var a = start + i * step;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
      ctx.rotate(a + rotationOffset);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    });
    ctx.restore();
  }

  function drawSeal(ctx, cx, cy, rr, scale) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-7 * Math.PI / 180);
    ctx.globalAlpha = 0.86;
    ctx.strokeStyle = '#b43a2e';
    ctx.fillStyle = '#b43a2e';
    ctx.lineWidth = 6 * scale;
    ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 2 * scale;
    ctx.beginPath(); ctx.arc(0, 0, rr - 10 * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.font = '700 ' + (31 * scale).toFixed(1) + 'px ' + FONT_SERIF;
    arcText(ctx, '国民股东计划', 0, 0, rr - 30 * scale, -Math.PI / 2, 34 * scale, Math.PI / 2);
    ctx.font = '600 ' + (15.5 * scale).toFixed(1) + 'px ' + FONT_SERIF;
    arcText(ctx, '人均分担专用章', 0, 0, rr - 23 * scale, Math.PI / 2, 17.5 * scale, -Math.PI / 2);
    // 中心菱形与文字
    ctx.save();
    ctx.translate(0, -rr * 0.3);
    ctx.rotate(Math.PI / 4);
    ctx.fillRect(-5 * scale, -5 * scale, 10 * scale, 10 * scale);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 ' + (37 * scale).toFixed(1) + 'px ' + FONT_SERIF;
    ctx.fillText('负债', 0, -rr * 0.14);
    ctx.fillText('确认', 0, -rr * 0.14 + 40 * scale);
    ctx.restore();
  }

  function drawCoin(ctx, cx, cy, r) {
    ctx.save();
    ctx.strokeStyle = '#87652f';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeRect(cx - r * 0.32, cy - r * 0.32, r * 0.64, r * 0.64);
    ctx.restore();
  }

  function drawCard(record) {
    var W = 1080, H = 1440;
    var canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    var ctx = canvas.getContext('2d');
    if (!ctx) return canvas;
    var rec = record || state.current || state.claimed || { serial: SERIAL_PLACEHOLDER, ts: Date.now() };

    // 纸底
    ctx.fillStyle = '#f2ebdc';
    ctx.fillRect(0, 0, W, H);
    var g = ctx.createRadialGradient(180, 60, 40, 180, 60, 1100);
    g.addColorStop(0, 'rgba(255,252,244,.95)');
    g.addColorStop(0.55, 'rgba(255,252,244,0)');
    g.addColorStop(1, 'rgba(135,101,47,.14)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 细斜纹
    ctx.strokeStyle = 'rgba(135,101,47,.055)';
    ctx.lineWidth = 1;
    for (var x = -H; x < W; x += 16) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + H, H); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(18,37,31,.035)';
    for (var x2 = -H; x2 < W; x2 += 31) {
      ctx.beginPath(); ctx.moveTo(x2, H); ctx.lineTo(x2 + H, 0); ctx.stroke();
    }

    // 边框
    ctx.strokeStyle = '#87652f';
    ctx.lineWidth = 3;
    ctx.strokeRect(44, 44, W - 88, H - 88);
    ctx.lineWidth = 1;
    ctx.strokeRect(60, 60, W - 120, H - 120);

    // 四角装饰
    [[60, 60], [W - 60, 60], [60, H - 60], [W - 60, H - 60]].forEach(function (p) {
      ctx.save();
      ctx.translate(p[0], p[1]);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#87652f';
      ctx.fillRect(-4, -4, 8, 8);
      ctx.restore();
    });

    // 页眉
    drawCoin(ctx, 112, 132, 24);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#12251f';
    ctx.font = '700 38px ' + FONT_SERIF;
    ctx.fillText('国民股东计划', 150, 133);
    ctx.fillStyle = 'rgba(18,37,31,.5)';
    ctx.font = '13px ' + FONT_MONO;
    ctx.fillText('EVERY CHILD A SHAREHOLDER', 151, 158);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#5e6b62';
    ctx.font = '20px ' + FONT_MONO;
    ctx.fillText('No. ' + rec.serial, W - 96, 136);

    // 红线
    ctx.strokeStyle = 'rgba(18,37,31,.16)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(96, 188); ctx.lineTo(W - 96, 188); ctx.stroke();

    // 印章
    drawSeal(ctx, W - 190, 318, 98, 1.0);

    // 标题区
    ctx.textAlign = 'left';
    ctx.fillStyle = '#8c2b22';
    ctx.font = '19px ' + FONT_MONO;
    ctx.fillText('DEBT CONFIRMATION', 112, 268);
    ctx.fillStyle = '#12251f';
    ctx.font = '800 84px ' + FONT_SERIF;
    ctx.fillText('负债确认书', 106, 372);
    ctx.strokeStyle = '#c6a15b';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(112, 402); ctx.lineTo(420, 402); ctx.stroke();

    // 引导句
    ctx.fillStyle = '#5e6b62';
    ctx.font = '27px ' + FONT_SANS;
    ctx.fillText('你领取到的不是股票，是', 112, 476);

    // 金额
    var amountStr = fmtMoney(PER_CAPITA);
    ctx.textBaseline = 'alphabetic';
    ctx.font = '700 58px ' + FONT_NUM;
    var curW = ctx.measureText('¥').width;
    ctx.font = '700 154px ' + FONT_NUM;
    var amtW = ctx.measureText(amountStr).width;
    var startX = 112;
    ctx.fillStyle = '#8c2b22';
    ctx.font = '700 58px ' + FONT_NUM;
    ctx.fillText('¥', startX, 626);
    ctx.font = '700 154px ' + FONT_NUM;
    ctx.fillText(amountStr, startX + curW + 6, 626);

    ctx.fillStyle = '#12251f';
    ctx.font = '700 34px ' + FONT_SERIF;
    ctx.fillText('人均负债 · 每位中国人', 112, 682);

    // 公式盒
    ctx.fillStyle = 'rgba(18,37,31,.055)';
    ctx.fillRect(112, 726, W - 224, 112);
    ctx.fillStyle = '#87652f';
    ctx.fillRect(112, 726, 5, 112);
    ctx.fillStyle = '#5e6b62';
    ctx.font = '24px ' + FONT_MONO;
    ctx.fillText('¥2,388,200,000,000 ÷ 1,404,890,000 人', 144, 772);
    ctx.fillStyle = '#12251f';
    ctx.font = '700 28px ' + FONT_MONO;
    ctx.fillText('= ¥' + amountStr + ' / 人', 144, 814);

    // 字段表
    var rows = [
      ['持有人', '每一位中国人（含儿童）'],
      ['标的', '中国恒大集团（清盘中）'],
      ['口径', '2.3882 万亿元 ÷ 14.0489 亿人'],
      ['领取于', fmtDate(rec.ts)],
      ['编号', rec.serial]
    ];
    var y0 = 900;
    rows.forEach(function (row, i) {
      var y = y0 + i * 64;
      ctx.strokeStyle = 'rgba(18,37,31,.15)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(112, y); ctx.lineTo(W - 112, y); ctx.stroke();
      ctx.fillStyle = '#5e6b62';
      ctx.font = '24px ' + FONT_SANS;
      ctx.fillText(row[0], 118, y + 41);
      ctx.fillStyle = '#12251f';
      ctx.font = (i === rows.length - 1 ? '600 27px ' + FONT_MONO : '700 31px ' + FONT_SERIF);
      ctx.fillText(row[1], 330, y + 41);
    });
    ctx.strokeStyle = 'rgba(18,37,31,.15)';
    ctx.beginPath(); ctx.moveTo(112, y0 + rows.length * 64); ctx.lineTo(W - 112, y0 + rows.length * 64); ctx.stroke();

    // 页脚声明
    ctx.textAlign = 'center';
    ctx.fillStyle = '#5e6b62';
    ctx.font = '23px ' + FONT_SANS;
    ctx.fillText('本页面为讽刺性互动作品，不构成债权凭证或任何还款承诺。', W / 2, 1296);
    ctx.fillStyle = 'rgba(18,37,31,.46)';
    ctx.font = '18px ' + FONT_SANS;
    ctx.fillText('数据：中国恒大 2023 中期业绩公告 · 国家统计局 2025 年统计公报', W / 2, 1332);

    // 底角小字
    ctx.fillStyle = 'rgba(18,37,31,.36)';
    ctx.font = '13px ' + FONT_MONO;
    ctx.textAlign = 'left';
    ctx.fillText('SATIRE · NOT A FINANCIAL PRODUCT', 96, 1366);
    ctx.textAlign = 'right';
    ctx.fillText('2026.12', W - 96, 1366);

    return canvas;
  }

  function saveCard() {
    var rec = state.current || state.claimed || { serial: SERIAL_PLACEHOLDER, ts: Date.now() };
    var canvas;
    try {
      canvas = drawCard(rec);
    } catch (e) {
      toast('生成图片失败，请改用「复制我的负债」');
      return;
    }
    var filename = '国民股东计划-负债凭证-' + rec.serial + '.png';
    function download(url, revoke) {
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        if (a.parentNode) a.parentNode.removeChild(a);
        if (revoke) URL.revokeObjectURL(url);
      }, 1500);
    }
    try {
      if (canvas.toBlob && window.URL && URL.createObjectURL) {
        canvas.toBlob(function (blob) {
          if (!blob) { toast('生成图片失败，请改用「复制我的负债」'); return; }
          download(URL.createObjectURL(blob), true);
          toast('凭证已生成：' + filename);
        }, 'image/png');
      } else {
        download(canvas.toDataURL('image/png'), false);
        toast('凭证已生成：' + filename);
      }
    } catch (e) {
      toast('当前浏览器不支持保存图片，请改用「复制我的负债」');
    }
  }

  function copyResult() {
    copyText(buildShareText()).then(function (ok) {
      toast(ok ? '已复制：你的负债与算法' : '复制失败，请手动选择文字复制');
    });
  }

  function shareResult() {
    var text = buildShareText();
    var url = location.href.split('#')[0];
    if (navigator.share) {
      navigator.share({ title: '国民股东计划 — 我领到的不是股票', text: text, url: url }).then(function () {
        // 用户完成分享，无需提示
      }, function (err) {
        if (err && err.name === 'AbortError') return;
        copyText(url).then(function (ok) {
          toast(ok ? '已复制页面链接，去发给下一位股东' : '分享失败，请手动复制地址栏链接');
        });
      });
    } else {
      copyText(url).then(function (ok) {
        toast(ok ? '已复制页面链接，去发给下一位股东' : '分享失败，请手动复制地址栏链接');
      });
    }
  }

  function replay() {
    if (state.phase === 'verify' || state.phase === 'calc') return;
    startVerify();
    restartClaimAudio();
    if (claimScroll) claimScroll.scrollTop = 0;
    if (claim) claim.scrollTop = 0;
  }

  function resetClaim() {
    clearClaim();
    state.claimed = null;
    state.current = null;
    serialNodes.forEach(function (el) { el.textContent = SERIAL_PLACEHOLDER; });
    claimTimeNodes.forEach(function (el) { el.textContent = '—'; });
    applyClaimedUI(null);
    verifyStatusValue && (verifyStatusValue.textContent = '核验中');
    if (claim.classList.contains('is-open')) {
      resetPanels();
      state.phase = 'verify';
      skipFlow.hidden = false;
      startVerify();
      restartClaimAudio();
    } else if (audio) {
      try { audio.currentTime = 0; } catch (e) { /* ignore */ }
    }
    toast('已清除领取记录，可以重新领取');
  }

  /* ---------- 事件绑定 ---------- */
  function bind() {
    // 所有领取入口
    document.addEventListener('click', function (ev) {
      var trigger = ev.target.closest ? ev.target.closest('[data-claim]') : null;
      if (trigger) {
        ev.preventDefault();
        openClaim();
        return;
      }
      var anchor = ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
      if (anchor && !claim.classList.contains('is-open')) {
        var id = anchor.getAttribute('href');
        if (id && id.length > 1) {
          var target = document.querySelector(id);
          if (target) {
            ev.preventDefault();
            target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
            try { history.replaceState(null, '', id); } catch (e) { /* ignore */ }
          }
        }
      }
    });

    if (claimClose) claimClose.addEventListener('click', closeClaim);
    if (soundToggle) soundToggle.addEventListener('click', toggleSound);
    if (audio) {
      audio.addEventListener('play', syncSoundUI);
      audio.addEventListener('pause', syncSoundUI);
      audio.addEventListener('error', syncSoundUI);
    }
    // 预热点：指向或触碰领取入口时提前加载配乐（不播放）
    ['pointerover', 'pointerdown', 'touchstart', 'focusin'].forEach(function (evt) {
      document.addEventListener(evt, function (ev) {
        var t = ev.target && ev.target.closest ? ev.target.closest('[data-claim]') : null;
        if (t) warmClaimAudio();
      }, { capture: true, passive: true });
    });
    if (skipFlow) skipFlow.addEventListener('click', jumpToResult);
    if (methodClose) methodClose.addEventListener('click', closeClaim);
    if (replayBtn) replayBtn.addEventListener('click', replay);
    if (resetBtn) resetBtn.addEventListener('click', resetClaim);
    if (dock) dock.addEventListener('click', function () { openClaim(); });
    if (saveCardBtn) saveCardBtn.addEventListener('click', saveCard);
    if (copyBtn) copyBtn.addEventListener('click', copyResult);
    if (shareBtn) shareBtn.addEventListener('click', shareResult);

    document.addEventListener('keydown', onKeydown);

    // 点击遮罩空白处不关闭，避免误触；仅 Esc / 按钮关闭
    if (claim) {
      claim.addEventListener('click', function (ev) {
        if (ev.target === claim) ev.preventDefault();
      });
    }

    window.addEventListener('beforeunload', function () {
      if (state.liveTimer) clearInterval(state.liveTimer);
    });
  }

  /* ---------- 调试 / 预览参数 ---------- */
  function handlePreview() {
    var q = '';
    try { q = new URLSearchParams(location.search).get('preview') || ''; } catch (e) { q = ''; }
    if (!q) return;
    if (q === 'result') {
      openClaim({ direct: 'result' });
    } else if (q === 'verify') {
      openClaim({ direct: 'verify' });
    } else if (q === 'calc') {
      openClaim({ direct: 'verify' });
      panelVerify.hidden = true;
      panelCalc.hidden = false;
      setHeading('calc');
      state.phase = 'calc';
      calcDebt.textContent = '¥1,912,450,000,000';
      calcPop.textContent = '1,124,560,000 人';
      calcShare.textContent = '¥1,700.44';
      claimCert.classList.remove('scanning');
      claimCert.classList.add('scanning');
      if (skipFlow) skipFlow.hidden = false;
    } else {
      openClaim();
    }
  }

  /* ---------- 启动 ---------- */
  function init() {
    initReveal();
    initNav();
    initTilt();
    bind();
    applyClaimedUI(state.claimed);
    syncSoundUI();
    if (!state.claimed) {
      serialNodes.forEach(function (el) { el.textContent = SERIAL_PLACEHOLDER; });
    }
    // 预先启动实时时钟，让「自打开本页」的秒数连续
    startLiveClock();
    handlePreview();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // 测试与调试钩子
  window.__shareholder = {
    DEBT: DEBT, POP: POP, CHILD_POP: CHILD_POP, BORROW: BORROW, RATE: RATE,
    PER_CAPITA: PER_CAPITA, CHILD_SHARE: CHILD_SHARE, PER_SEC: PER_SEC,
    openClaim: openClaim, closeClaim: closeClaim, reveal: reveal, jumpToResult: jumpToResult,
    startVerify: startVerify, startCalc: startCalc, resetClaim: resetClaim, replay: replay,
    saveCard: saveCard, drawCard: drawCard, buildShareText: buildShareText,
    copyResult: copyResult, shareResult: shareResult,
    toggleSound: toggleSound, startClaimAudio: startClaimAudio, pauseClaimAudio: pauseClaimAudio,
    getState: function () { return { phase: state.phase, claimed: state.claimed, current: state.current, soundOn: state.soundOn }; }
  };
})();

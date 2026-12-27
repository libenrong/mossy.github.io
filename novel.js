/* =========================================================
   苔石阅读 · 小说页交互
   - 字号 / 字形 / 行距 / 护眼底色（localStorage 持久化）
   - 十章目录切换、上下章翻页、键盘 ← →、#chN 直链
   ========================================================= */
(function () {
  'use strict';

  var PREFIX = 'mossy-novel:';
  var TOTAL = 10;

  var MIN_FS = 15;
  var MAX_FS = 28;
  var DEFAULT_FS = 19;

  var MIN_LH = 1.5;
  var MAX_LH = 2.4;
  var DEFAULT_LH = 2.0;

  var FONTS = {
    song: { label: '宋体', stack: '"Songti SC", "STSong", "SimSun", "Noto Serif SC", serif' },
    kai:  { label: '楷体', stack: '"Kaiti SC", "STKaiti", "KaiTi", "楷体", "Noto Serif SC", serif' },
    hei:  { label: '黑体', stack: '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", sans-serif' }
  };
  var BGS = ['green', 'paper', 'mint'];

  var root = document.documentElement;

  function $(sel, ctx) { return (ctx || document).querySelector(sel); }
  function $all(sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); }
  function clamp(n, min, max) { return Math.min(max, Math.max(min, n)); }

  var store = {
    get: function (key, fallback) {
      try {
        var v = localStorage.getItem(PREFIX + key);
        return v === null ? fallback : v;
      } catch (e) { return fallback; }
    },
    set: function (key, value) {
      try { localStorage.setItem(PREFIX + key, String(value)); } catch (e) { /* 忽略隐私模式 */ }
    }
  };

  function readNumber(key, fallback) {
    var n = parseFloat(store.get(key, ''));
    return isFinite(n) ? n : fallback;
  }

  var savedFont = store.get('ff', 'song');
  var savedBg = store.get('bg', 'green');

  var state = {
    fs: clamp(Math.round(readNumber('fs', DEFAULT_FS)), MIN_FS, MAX_FS),
    lh: clamp(Math.round(readNumber('lh', DEFAULT_LH) * 10) / 10, MIN_LH, MAX_LH),
    ff: FONTS[savedFont] ? savedFont : 'song',
    bg: BGS.indexOf(savedBg) >= 0 ? savedBg : 'green',
    ch: 1
  };

  var chapters = $all('.chapter');
  var tocButtons = $all('#tocList button');
  var fsVal = $('#fsVal');
  var lhVal = $('#lhVal');
  var chInd = $('#chInd');
  var prevBtn = $('#prevBtn');
  var nextBtn = $('#nextBtn');
  var reader = $('#reader');
  var topbar = $('#topbar');
  var tocToggle = $('#tocToggle');
  var live = $('#live');

  /* ---------------- 外观设置 ---------------- */

  function applyPrefs() {
    root.style.setProperty('--fs', state.fs + 'px');
    root.style.setProperty('--lh', state.lh.toFixed(1));
    root.style.setProperty('--ff', FONTS[state.ff].stack);
    root.setAttribute('data-bg', state.bg);

    fsVal.textContent = state.fs;
    lhVal.textContent = state.lh.toFixed(1);

    $all('.ff-btn').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-ff') === state.ff ? 'true' : 'false');
    });
    $all('.bg-btn').forEach(function (btn) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-bg') === state.bg ? 'true' : 'false');
    });

    $('#fsDown').disabled = state.fs <= MIN_FS;
    $('#fsUp').disabled = state.fs >= MAX_FS;
    $('#lhDown').disabled = state.lh <= MIN_LH + 0.001;
    $('#lhUp').disabled = state.lh >= MAX_LH - 0.001;

    var themeMeta = $('meta[name="theme-color"]');
    if (themeMeta) {
      var colors = { green: '#c9ebcd', paper: '#f2e8ce', mint: '#cfeae6' };
      themeMeta.setAttribute('content', colors[state.bg] || '#c9ebcd');
    }
  }

  function setFs(next) {
    state.fs = clamp(next, MIN_FS, MAX_FS);
    store.set('fs', state.fs);
    applyPrefs();
  }

  function setLh(next) {
    state.lh = clamp(Math.round(next * 10) / 10, MIN_LH, MAX_LH);
    store.set('lh', state.lh);
    applyPrefs();
  }

  $('#fsDown').addEventListener('click', function () { setFs(state.fs - 1); });
  $('#fsUp').addEventListener('click', function () { setFs(state.fs + 1); });

  $('#lhDown').addEventListener('click', function () { setLh(state.lh - 0.1); });
  $('#lhUp').addEventListener('click', function () { setLh(state.lh + 0.1); });

  $all('.ff-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.getAttribute('data-ff');
      if (!FONTS[key]) return;
      state.ff = key;
      store.set('ff', key);
      applyPrefs();
    });
  });

  $all('.bg-btn').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var key = btn.getAttribute('data-bg');
      if (BGS.indexOf(key) < 0) return;
      state.bg = key;
      store.set('bg', key);
      applyPrefs();
    });
  });

  /* ---------------- 目录与章节 ---------------- */

  function setTocOpen(open) {
    document.body.classList.toggle('toc-open', open);
    if (tocToggle) {
      tocToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      tocToggle.textContent = open ? '收起目录' : '目录';
    }
  }

  if (tocToggle) {
    tocToggle.addEventListener('click', function () {
      setTocOpen(!document.body.classList.contains('toc-open'));
    });
  }

  function scrollToReader() {
    var sticky = topbar ? topbar.offsetHeight : 0;
    var y = reader.getBoundingClientRect().top + window.pageYOffset - sticky - 14;
    window.scrollTo(0, Math.max(0, y));
  }

  function renderChapter(n) {
    chapters.forEach(function (sec) {
      sec.hidden = Number(sec.getAttribute('data-index')) !== n;
    });

    tocButtons.forEach(function (btn) {
      if (Number(btn.getAttribute('data-ch')) === n) {
        btn.setAttribute('aria-current', 'true');
      } else {
        btn.removeAttribute('aria-current');
      }
    });

    chInd.textContent = '第 ' + n + ' / ' + TOTAL + ' 章';
    prevBtn.disabled = n <= 1;
    nextBtn.disabled = n >= TOTAL;

    var chapter = chapters[n - 1];
    var title = chapter ? chapter.getAttribute('data-title') : '';
    prevBtn.setAttribute('aria-label', n > 1 ? '上一章：' + chapters[n - 2].getAttribute('data-title') : '已经是第一章');
    nextBtn.setAttribute('aria-label', n < TOTAL ? '下一章：' + chapters[n].getAttribute('data-title') : '已经是最后一章');

    if (live && title) live.textContent = '已切换到第 ' + n + ' 章：' + title;
  }

  function showChapter(n, opts) {
    opts = opts || {};
    n = clamp(Math.round(n), 1, TOTAL);
    state.ch = n;

    renderChapter(n);

    if (opts.writeHash !== false) {
      var hash = '#ch' + n;
      if (location.hash !== hash) {
        try { history.replaceState(null, '', hash); } catch (e) { location.hash = hash; }
      }
    }
    store.set('ch', n);

    if (opts.closeToc) setTocOpen(false);
    if (opts.scroll) scrollToReader();
  }

  tocButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      showChapter(Number(btn.getAttribute('data-ch')), { scroll: true, closeToc: true });
    });
  });

  prevBtn.addEventListener('click', function () {
    if (state.ch > 1) showChapter(state.ch - 1, { scroll: true });
  });

  nextBtn.addEventListener('click', function () {
    if (state.ch < TOTAL) showChapter(state.ch + 1, { scroll: true });
  });

  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    var tag = (e.target && e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'button' || tag === 'a') return;

    if (e.key === 'ArrowLeft' && state.ch > 1) {
      showChapter(state.ch - 1, { scroll: true });
    } else if (e.key === 'ArrowRight' && state.ch < TOTAL) {
      showChapter(state.ch + 1, { scroll: true });
    }
  });

  window.addEventListener('hashchange', function () {
    var m = /^#ch(\d+)$/.exec(location.hash);
    if (!m) return;
    var n = clamp(parseInt(m[1], 10), 1, TOTAL);
    if (n !== state.ch) showChapter(n, { writeHash: false, scroll: false });
  });

  /* ---------------- 初始化 ---------------- */

  function initialChapter() {
    var m = /^#ch(\d+)$/.exec(location.hash);
    if (m) return clamp(parseInt(m[1], 10), 1, TOTAL);
    return clamp(Math.round(readNumber('ch', 1)), 1, TOTAL);
  }

  state.ch = initialChapter();
  applyPrefs();
  showChapter(state.ch, { scroll: false });
})();

/* shareholder.html 冒烟：口径、流程、持久化、分享与卡片导出 */
import fs from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const root = dirname(fileURLToPath(import.meta.url));
const HTML = fs.readFileSync(join(root, 'shareholder.html'), 'utf8');
const CSS = fs.readFileSync(join(root, 'shareholder.css'), 'utf8');
const JS = fs.readFileSync(join(root, 'shareholder.js'), 'utf8');
const STORE_KEY = 'shareholder.claim.v1';

const fail = (m) => { console.log('SMOKE_FAIL', m); process.exitCode = 1; };
const assert = (cond, m) => { if (!cond) fail(m); };
const tick = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- 1) 静态检查 ---------- */
assert(/<link rel="stylesheet" href="shareholder\.css">/.test(HTML), 'html 引用 shareholder.css');
assert(/<script src="shareholder\.js"><\/script>/.test(HTML), 'html 引用 shareholder.js');
for (const text of [
  '每个中国孩子', '领取我的那一股', '查看我的负债', '持股凭证', '负债确认书',
  '¥2,388,200,000,000 ÷ 1,404,890,000 人', '¥1,699.92', '¥10,376.71', '+¥0.10',
  '每秒利息（模拟）', '+¥1,578.96', '模拟实时负债',
  'role="dialog"', 'aria-modal="true"', '本页面为讽刺性互动作品',
  'https://www.hkexnews.hk/listedco/listconews/sehk/2023/0827/2023082700150_c.pdf',
  'https://www.stats.gov.cn/xxgk/sjfb/tjgb2020/202602/t20260228_1962662.html',
  'https://evergrandeliquidation.com/wp-content/uploads/2026/10/261022-China-Evergrande-Group-In-Liquidation-Second-Progress-Report.pdf'
]) {
  if (!HTML.includes(text)) fail('html 缺少: ' + text);
}
// 不引用外部脚本 / 样式 / 图片 / 字体
assert(!/<script[^>]+src="https?:/.test(HTML), '无外部脚本');
assert(!/<link[^>]+href="https?:/.test(HTML), '无外部样式');
assert(!/<img\b/i.test(HTML), '不使用位图 img');
assert(!/@import|url\(\s*["']?https?:/.test(CSS), 'CSS 不引用外部资源');
for (const text of ['prefers-reduced-motion:reduce', '.claim.is-open', '.cert--claim.flipped', '.claim-dock.is-visible', '.verify-list li.on']) {
  if (!CSS.includes(text)) fail('css 缺少: ' + text);
}
// 配乐与虚化背景图
assert(/<audio id="claimAudio" src="resource\/shareholder-bgm\.mp3" loop preload="none"/.test(HTML), '音频标签接线（默认不预加载）');
assert(HTML.includes('class="claim-photo"'), '背景图层存在');
assert(HTML.includes('id="soundToggle"'), '音乐开关存在');
assert(HTML.includes('<use href="#icon-sound"/>'), '扬声器图标存在');
assert(HTML.includes('https://www.bilibili.com/video/BV1MmyaziEkG/'), '配乐来源标注');
// 资源体积：首屏只加载约 38KB 的背景图；配乐 64kbps 约 1.8MB 且延迟到悬停/点击时再加载
for (const [f, min, max] of [['resource/shareholder-bgm.mp3', 1000000, 2000000], ['resource/xujiayin.webp', 10000, 60000]]) {
  const st = fs.existsSync(join(root, f)) ? fs.statSync(join(root, f)) : null;
  assert(st && st.size >= min && st.size <= max, `资源文件大小合理: ${f} = ${st && st.size}`);
}
assert(!fs.existsSync(join(root, 'resource/xujiayin.png')), '未优化的 xujiayin.png 已移除');
for (const [name, text] of [['html', HTML], ['css', CSS], ['js', JS]]) {
  assert(!text.includes('xujiayin.png'), `${name} 仍引用未压缩的 xujiayin.png`);
}
for (const text of ['.claim-photo', 'resource/xujiayin.webp', '.claim.is-open .claim-photo', 'filter:blur(', 'transition:opacity 2.2s', '.claim-sound[aria-pressed="false"]']) {
  if (!CSS.includes(text)) fail('css 缺少配乐/背景样式: ' + text);
}
for (const text of ['startClaimAudio', 'pauseClaimAudio', 'restartClaimAudio', 'toggleSound', 'audio.play()', 'warmClaimAudio', 'audio.load()']) {
  if (!JS.includes(text)) fail('js 缺少音频逻辑: ' + text);
}
// 无 Emoji
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/u;
for (const [name, text] of [['shareholder.html', HTML], ['shareholder.css', CSS], ['shareholder.js', JS]]) {
  const m = text.match(EMOJI);
  if (m) fail(`${name} 含 emoji/符号字符: U+${m[0].codePointAt(0).toString(16)}`);
}
// id 唯一
const ids = [...HTML.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const dup = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
assert(!dup.length, '重复 id: ' + dup.join(','));
// 所有 data-claim 入口都在浮层外部
const claimIdx = HTML.indexOf('<section class="claim"');
assert(claimIdx > 0, '浮层存在');
assert(!/data-claim(?=[\s>])/.test(HTML.slice(claimIdx)), 'data-claim 只在浮层外');
// 站内入口与构建接线
const TOOLS = fs.readFileSync(join(root, 'tools.html'), 'utf8');
assert(TOOLS.includes('href="shareholder.html"'), 'tools.html 已加入卡片');
const BUILD = fs.readFileSync(join(root, 'scripts/build-static.mjs'), 'utf8');
for (const f of ['shareholder.html', 'shareholder.css', 'shareholder.js']) {
  assert(BUILD.includes("'" + f + "'"), 'build-static.mjs 复制 ' + f);
}

/* ---------- 2) 口径与算术 ---------- */
const DEBT = 2388200e6, POP = 140489e4, CHILD_POP = 23015e4, BORROW = 62477e7, RATE = 0.0797;
const perCapita = DEBT / POP;
const childShare = DEBT / CHILD_POP;
const perSec = BORROW * RATE / (365 * 86400);
const perDay = perSec * 86400 / POP;
const perYear = perDay * 365;
assert(Math.abs(perCapita - 1699.9195666564642) < 1e-9, 'perCapita 数值');
assert(perCapita.toFixed(2) === '1699.92', 'perCapita 显示 1699.92');
assert(childShare.toFixed(2) === '10376.71', 'childShare 显示 10376.71');
assert(Math.abs(perSec - 1578.962740994419) < 1e-9, 'perSec 数值');
assert(perDay.toFixed(3) === '0.097', 'perDay ≈ 0.097，实际: ' + perDay);
assert(perYear.toFixed(2) === '35.44', 'perYear ≈ 35.44');
assert((2437412e6 / POP).toFixed(2) === '1734.95', '2022 备选口径 1734.95');

/* ---------- 3) jsdom 交互 ---------- */
function makeDom({ url = 'http://localhost/shareholder.html', preStore = null } = {}) {
  let html = HTML
    .replace(/<link rel="stylesheet" href="shareholder\.css">/, () => '<style>' + CSS + '</style>')
    .replace(/<script src="shareholder\.js"><\/script>/, () => '<script>' + JS + '</script>');
  if (/<link rel="stylesheet"|<script src=/.test(html)) throw new Error('内联 css/js 失败');

  const errors = [];
  const clipboard = [];
  const downloads = [];
  const ctxOps = [];
  const media = { play: 0, pause: 0, load: 0, option: 'default' };
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => errors.push('jsdomError: ' + e.message));
  vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));

  const dom = new JSDOM(html, {
    url,
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      window.matchMedia = (q) => ({
        matches: /reduce/.test(q), media: q, onchange: null,
        addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}
      });
      Object.defineProperty(window.navigator, 'clipboard', {
        configurable: true,
        value: { writeText: (t) => { clipboard.push(t); return Promise.resolve(); } }
      });
      Object.defineProperty(window.navigator, 'share', { configurable: true, value: undefined });
      window.HTMLElement.prototype.scrollIntoView = function () {};
      // 模拟 HTMLMediaElement：jsdom 不实现 play/pause
      window.HTMLMediaElement.prototype.play = function () {
        media.play += 1;
        if (media.option === 'reject') return Promise.reject(new Error('NotAllowedError'));
        Object.defineProperty(this, 'paused', { configurable: true, value: false });
        this.dispatchEvent(new window.Event('play'));
        return Promise.resolve();
      };
      window.HTMLMediaElement.prototype.load = function () { media.load += 1; };
      window.HTMLMediaElement.prototype.pause = function () {
        media.pause += 1;
        Object.defineProperty(this, 'paused', { configurable: true, value: true });
        this.dispatchEvent(new window.Event('pause'));
      };
      Object.defineProperty(window.HTMLMediaElement.prototype, 'currentTime', {
        configurable: true,
        get() { return this.__ct || 0; },
        set(v) { this.__ct = v; }
      });
      window.HTMLAnchorElement.prototype.click = function () {
        downloads.push({ download: this.download, href: this.href });
      };
      window.URL.createObjectURL = () => 'blob:mock-card';
      window.URL.revokeObjectURL = () => {};
      const ctx = new Proxy({}, {
        get(target, key) {
          if (key === 'measureText') return (t) => ({ width: String(t).length * 18 });
          if (key === 'createRadialGradient' || key === 'createLinearGradient') {
            return () => ({ addColorStop() {} });
          }
          if (typeof key === 'symbol') return undefined;
          if (key in target) return target[key];
          return (...args) => { ctxOps.push([key, ...args]); };
        },
        set(target, key, value) { target[key] = value; return true; }
      });
      window.HTMLCanvasElement.prototype.getContext = function () { return ctx; };
      window.HTMLCanvasElement.prototype.toBlob = function (cb) {
        cb(new window.Blob(['mock-png'], { type: 'image/png' }));
      };
      if (preStore) window.localStorage.setItem(STORE_KEY, JSON.stringify(preStore));
      window.addEventListener('error', (e) => errors.push('window error: ' + e.message));
    }
  });
  const w = dom.window;
  if (preStore) w.localStorage.setItem(STORE_KEY, JSON.stringify(preStore));
  return { dom, w, errors, clipboard, downloads, ctxOps, media, $: (sel) => w.document.querySelector(sel), $$: (sel) => [...w.document.querySelectorAll(sel)] };
}

async function run() {
  /* ---- 3.1 首次领取全流程（reduced motion 加速） ---- */
  {
    const env = makeDom();
    const { w, $, $$, errors } = env;
    await tick(30);
    const api = w.__shareholder;
    assert(!!api, '暴露 __shareholder');
    assert(Math.abs(api.PER_CAPITA - perCapita) < 1e-9, '页面 PER_CAPITA 一致');
    assert(Math.abs(api.PER_SEC - perSec) < 1e-9, '页面 PER_SEC 一致');
    assert(Math.abs(api.CHILD_SHARE - childShare) < 1e-9, '页面 CHILD_SHARE 一致');

    const claim = $('#claim');
    const labels = () => $$('[data-cta-label]').map((el) => el.textContent.trim());
    assert(claim.getAttribute('aria-hidden') === 'true', '初始浮层隐藏');
    assert(!claim.classList.contains('is-open'), '初始浮层未打开');
    assert(w.localStorage.getItem(STORE_KEY) === null, '初始无存储');
    assert(labels().every((t) => t === '领取我的那一股' || t === '领取那一股'), '初始 CTA 文案: ' + labels().join('/'));
    assert(!$('#claimDock').classList.contains('is-visible'), '初始无悬浮条');
    assert($('#resetClaim').hidden, '初始无清除按钮');

    // 配乐默认不加载；指向领取入口时才预热
    const audioEl = $('#claimAudio');
    assert(audioEl.getAttribute('preload') === 'none', '音频默认 preload=none');
    assert(env.media.load === 0, '首屏不加载音频');
    $('.hero-cta [data-claim]').dispatchEvent(new w.Event('pointerover', { bubbles: true }));
    assert(env.media.load === 1, '指向领取入口时预热音频，当前: ' + env.media.load);

    // 点击首屏 CTA
    $('.hero-cta [data-claim]').click();
    assert(claim.classList.contains('is-open'), '点击后浮层打开');
    assert(env.media.play === 1 && !audioEl.paused, '点击领取即播放配乐');
    assert($('#soundToggle').getAttribute('aria-pressed') === 'true', '音乐开关显示为开');
    $('#soundToggle').click();
    assert(audioEl.paused && $('#soundToggle').getAttribute('aria-pressed') === 'false', '点击开关暂停配乐');
    $('#soundToggle').click();
    assert(!audioEl.paused && env.media.play === 2 && $('#soundToggle').getAttribute('aria-pressed') === 'true', '再次点击恢复配乐');
    assert(claim.getAttribute('aria-hidden') === 'false', '浮层 aria-hidden=false');
    assert(w.document.documentElement.classList.contains('claim-open'), '滚动锁定 class');
    assert($('#page').hasAttribute('inert'), '背景 inert');
    assert(!$('#panelVerify').hidden, '核验面板可见');
    assert($('#panelCalc').hidden && $('#panelResult').hidden, '计算/结果面板隐藏');
    assert(api.getState().phase === 'verify', '初始 phase=verify');

    // 等待 核验 → 计算 → 揭晓
    for (let i = 0; i < 40 && api.getState().phase !== 'result'; i++) await tick(30);
    assert(api.getState().phase === 'result', '流程走到 result，当前: ' + api.getState().phase);
    await tick(40); // 等 rAF 给延展区加 is-shown
    const st = api.getState();
    assert(/^EG-\d{8}-[0-9A-F]{4}$/.test(st.current.serial), '编号格式: ' + st.current.serial);
    assert($('#panelResult').hidden === false, '结果面板可见');
    assert($('#panelVerify').hidden && $('#panelCalc').hidden, '前两面板隐藏');
    assert($('#claimCert').classList.contains('flipped'), '证书翻面');
    assert(!$('#claimCert').classList.contains('scanning'), '扫描线停止');
    assert($('#revealExtra').hidden === false && $('#revealExtra').classList.contains('is-shown'), '延展区显示');
    assert($('#skipFlow').hidden, '结果页隐藏跳过按钮');
    assert($('#claimTitle').textContent.includes('负债'), '结果标题含负债');
    assert($('#resultDigits').textContent === '1,699.92', '结果数字 1,699.92');
    assert($('#resultEq').textContent.includes('2,388,200,000,000') && $('#resultEq').textContent.includes('1,404,890,000'), '结果公式');
    assert($('#liveDebt').textContent.startsWith('¥2,388,200,00'), '实时负债数字: ' + $('#liveDebt').textContent);
    assert($$('[data-serial]').every((el) => el.textContent === st.current.serial), '所有编号同步');
    assert($$('[data-claim-time]').every((el) => /\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(el.textContent)), '领取时间同步');
    assert(labels().every((t) => t === '查看我的负债'), '领取后 CTA 文案: ' + labels().join('/'));
    const stored = JSON.parse(w.localStorage.getItem(STORE_KEY));
    assert(stored && stored.serial === st.current.serial && stored.ts === st.current.ts && stored.amount === 1699.92, 'localStorage 记录');
    const dock = $('#claimDock');
    assert(dock.classList.contains('is-visible') && dock.getAttribute('aria-hidden') === 'false' && dock.tabIndex === 0, '悬浮条显示');
    assert(!$('#resetClaim').hidden, '清除按钮显示');

    // 保存凭证
    $('#saveCardBtn').click();
    await tick(20);
    const filename = '国民股东计划-负债凭证-' + st.current.serial + '.png';
    assert(env.downloads.length === 1, '触发一次下载');
    assert(env.downloads[0] && env.downloads[0].download === filename, '下载文件名: ' + (env.downloads[0] && env.downloads[0].download));
    assert(env.ctxOps.some((op) => op[0] === 'fillText' && op[1] === '负债确认书'), 'Canvas 写入标题');
    assert(env.ctxOps.some((op) => op[0] === 'fillText' && op[1] === '1,699.92'), 'Canvas 写入金额');
    assert(env.ctxOps.some((op) => op[0] === 'fillText' && op[1] === st.current.serial), 'Canvas 写入编号');
    const canvas = api.drawCard(st.current);
    assert(canvas.width === 1080 && canvas.height === 1440, '卡片尺寸 1080×1440');

    // 复制
    $('#copyBtn').click();
    await tick(20);
    assert(env.clipboard.length === 1, '复制一次');
    const copiedText = env.clipboard[0] || '';
    for (const part of ['¥1,699.92', '2,388,200,000,000', '1,404,890,000', st.current.serial, 'http://localhost/shareholder.html']) {
      assert(copiedText.includes(part), '复制文本含 ' + part);
    }
    assert($('#toast').classList.contains('is-show'), '复制后 toast 显示');

    // 分享（无 navigator.share → 复制链接）
    $('#shareBtn').click();
    await tick(20);
    assert(env.clipboard.length === 2 && env.clipboard[1] === 'http://localhost/shareholder.html', '分享回退为复制链接');

    // Esc 关闭
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert(!claim.classList.contains('is-open'), 'Esc 关闭浮层');
    assert(claim.getAttribute('aria-hidden') === 'true', '关闭后 aria-hidden=true');
    assert(!w.document.documentElement.classList.contains('claim-open'), '解除滚动锁定');
    assert(!$('#page').hasAttribute('inert'), '解除背景 inert');
    assert(api.getState().phase === 'idle', '关闭后 phase=idle');
    assert(audioEl.paused, '关闭浮层暂停配乐');

    // 再打开：直接到结果，且复用同一编号/时间（不重新随机）
    const prevSerial = st.current.serial, prevTs = st.current.ts;
    $('.nav-cta').click();
    assert(claim.classList.contains('is-open'), '再次打开');
    assert(!audioEl.paused && env.media.play === 3, '再次打开恢复配乐');
    assert(env.media.load === 1, '音频只加载一次');
    assert(api.getState().phase === 'result', '已领取直接进入结果');
    assert($('#panelResult').hidden === false, '直接显示结果');
    assert(api.getState().current.serial === prevSerial && api.getState().current.ts === prevTs, '复用已保存的编号与时间');
    assert($('#claimCert').classList.contains('flipped'), '再次打开即翻面');
    assert($$('[data-serial]').every((el) => el.textContent === prevSerial), '编号未被重新生成');
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    // 重新体验：回到核验，且最终换新编号
    $('#claimDock').click();
    $('#replayBtn').click();
    assert(api.getState().phase === 'verify' || api.getState().phase === 'calc', '重播回到流程前段: ' + api.getState().phase);
    assert($('#panelResult').hidden, '重播时结果隐藏');
    assert(!$('#claimCert').classList.contains('flipped'), '重播时证书翻回正面');
    for (let i = 0; i < 40 && api.getState().phase !== 'result'; i++) await tick(30);
    assert(api.getState().phase === 'result', '重播后再次到结果');
    const stored2 = JSON.parse(w.localStorage.getItem(STORE_KEY));
    assert(stored2.serial === api.getState().current.serial, '重播后存储同步为新编号');

    // 清除记录
    $('#claimDock').click();
    w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    $('#resetClaim').click();
    await tick(20);
    assert(w.localStorage.getItem(STORE_KEY) === null, '清除后无存储');
    assert(!$('#claimDock').classList.contains('is-visible') && $('#claimDock').getAttribute('aria-hidden') === 'true', '清除后悬浮条隐藏');
    assert($('#resetClaim').hidden, '清除后清除按钮隐藏');
    assert(labels().every((t) => t === '领取我的那一股' || t === '领取那一股'), '清除后 CTA 复原: ' + labels().join('/'));
    assert($$('[data-serial]').every((el) => el.textContent === 'EG-00000000-0000'), '清除后编号复位');

    assert(errors.length === 0, '运行时无错误: ' + errors.join(' | '));
    w.close();
  }

  /* ---- 3.2 已领取用户再次访问 ---- */
  {
    const rec = { serial: 'EG-20261225-ABCD', ts: Date.UTC(2026, 11, 25, 10, 30), amount: 1699.92 };
    const env = makeDom({ preStore: rec });
    const { w, $ } = env;
    await tick(30);
    const labels = [...w.document.querySelectorAll('[data-cta-label]')].map((el) => el.textContent.trim());
    assert(labels.every((t) => t === '查看我的负债'), '回访 CTA: ' + labels.join('/'));
    assert($('#claimDock').classList.contains('is-visible'), '回访悬浮条显示');
    assert([...w.document.querySelectorAll('[data-serial]')].every((el) => el.textContent === rec.serial), '回访编号回填');
    assert(!$('#resetClaim').hidden, '回访清除按钮显示');
    $('.hero-cta [data-claim]').click();
    assert(w.__shareholder.getState().phase === 'result', '回访直接展示结果');
    assert(w.__shareholder.getState().current.serial === rec.serial, '回访复用编号');
    assert(JSON.parse(w.localStorage.getItem(STORE_KEY)).serial === rec.serial, '回访不改写存储');
    assert(env.errors.length === 0, '回访无错误: ' + env.errors.join(' | '));
    w.close();
  }

  /* ---- 3.3 跳过演示 ---- */
  {
    const env = makeDom();
    const { w, $ } = env;
    await tick(30);
    $('.hero-cta [data-claim]').click();
    assert(env.w.__shareholder.getState().phase === 'verify', '跳过前在 verify');
    $('#skipFlow').click();
    assert(w.__shareholder.getState().phase === 'result', '跳过后到 result');
    assert(JSON.parse(w.localStorage.getItem(STORE_KEY)).amount === 1699.92, '跳过也写入存储');
    assert(env.errors.length === 0, '跳过无错误: ' + env.errors.join(' | '));
    w.close();
  }

  /* ---- 3.4 ?preview=result 预览不落盘 ---- */
  {
    const env = makeDom({ url: 'http://localhost/shareholder.html?preview=result' });
    const { w, $ } = env;
    await tick(30);
    assert(w.__shareholder.getState().phase === 'result', 'preview=result 直接展示');
    assert($('#panelResult').hidden === false, 'preview 显示结果面板');
    assert(w.localStorage.getItem(STORE_KEY) === null, 'preview 不写 localStorage');
    assert(!$('#claimDock').classList.contains('is-visible'), 'preview 不显示悬浮条');
    assert(env.errors.length === 0, 'preview 无错误: ' + env.errors.join(' | '));
    w.close();
  }

  /* ---- 3.5 交互入口的键盘可达性：按钮而非 div ---- */
  {
    const env = makeDom();
    await tick(30);
    for (const sel of ['.nav-cta', '.hero-cta [data-claim]', '.process-cta [data-claim]', '#heroCert', '#claimDock', '#claimClose', '#skipFlow', '#saveCardBtn', '#copyBtn', '#shareBtn', '#resetClaim', '#replayBtn', '#methodClose']) {
      const el = env.$(sel);
      assert(el && el.tagName === 'BUTTON', sel + ' 应为 button');
      assert(el && el.type === 'button', sel + ' 应有 type=button');
    }
    assert(env.$$('[data-claim]').length >= 4, '至少 4 个领取入口');
    env.w.close();
  }
}

run().then(() => {
  if (process.exitCode) {
    console.log('bytes html=' + Buffer.byteLength(HTML) + ' css=' + Buffer.byteLength(CSS) + ' js=' + Buffer.byteLength(JS));
  } else {
    console.log('SMOKE_OK shareholder formula=1699.92 child=10376.71 perSec=1578.96');
  }
  process.exit(process.exitCode ? 1 : 0);
}).catch((e) => {
  console.log('SMOKE_FAIL exception', e && e.stack || e);
  process.exit(1);
});

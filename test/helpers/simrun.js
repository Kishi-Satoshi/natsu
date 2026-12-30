/*
 * simrun.js — 画面の <script> を最小DOM上で実際に走らせる
 *
 * 見るのは「文字列があるか」ではなく「初期化が最後まで走るか」。
 * IPC（window.koeApp / koeOverlay）は preload.js の exposeInMainWorld から
 * 名前を自動抽出して偽物を作るので、APIが増えてもここは手を入れなくてよい。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { parseHTML, Element, textNode } = require('./simdom.js');

const ROOT = path.join(__dirname, '..', '..');

/*
 * 非同期の初期化で出た例外は unhandledRejection でしか拾えないが、
 * これはプロセス全体の合図なので、そのままだと別のテストの例外を
 * 拾ってしまう（実際に、app.html の変異が overlay.html のテストを
 * 巻き添えで落とした）。実行ごとに sourceURL を振り、
 * スタックにその印が無い例外は自分のものとして数えない。
 */
let runSeq = 0;
const openRuns = new Map();   // mark -> log
process.on('unhandledRejection', (e) => {
  const stack = (e && e.stack) || '';
  for (const [mark, log] of openRuns) if (stack.includes(mark)) { log.errors.push(e); return; }
  // 印が無いもの（スタックを持たない値など）は、今開いている最後の実行に付ける
  const last = [...openRuns.values()].pop();
  if (last) last.errors.push(e);
});

/** preload.js から公開APIの名前を読む（テスト側で二重管理しない） */
function preloadApis(src) {
  if (src === undefined) src = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
  const out = {};
  const re = /exposeInMainWorld\(\s*'([^']+)'\s*,\s*\{/g;
  let m;
  while ((m = re.exec(src))) {
    let i = re.lastIndex, depth = 1;
    while (i < src.length && depth > 0) { const c = src[i]; if (c === '{') depth++; else if (c === '}') depth--; i++; }
    const body = src.slice(re.lastIndex, i - 1);
    const names = [];
    let d = 0;
    for (const line of body.split('\n')) {
      const t = line.trim();
      const k = d === 0 && /^([A-Za-z_$][\w$]*)\s*:/.exec(t);
      if (k) names.push(k[1]);
      for (const c of line) { if ('{(['.includes(c)) d++; else if ('})]'.includes(c)) d--; }
      d = Math.max(0, d);
    }
    out[m[1]] = names;
  }
  return out;
}

/* ---- 偽の音（#36）。decode / render が返す AudioBuffer 風は実機と同じ形にする ---- */
/** MediaRecorder の 1 chunk が表すバイト数／秒。chunk 1 つ = 1 秒ぶんの音 */
const BYTES_PER_SEC = 4000;
const RECORDED_CHUNK = Uint8Array.from({ length: BYTES_PER_SEC }, (_, i) => (i * 7 + 3) & 0xff);
/** Float32Array を AudioBuffer 風に包む（getChannelData(0) がその配列） */
function audioBufferOf(data, sampleRate) {
  return {
    duration: data.length / sampleRate, sampleRate, length: data.length, numberOfChannels: 1,
    getChannelData(ch) { if (ch !== 0) throw new RangeError(`channel ${ch} は無い（mono）`); return data; },
  };
}
/** 決定的で非無音の AudioBuffer 風: 440Hz・振幅 0.5 の正弦波 */
function sineBuffer(frames, sampleRate = 48000) {
  const data = new Float32Array(Math.max(1, frames));
  for (let i = 0; i < data.length; i++) data[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
  return audioBufferOf(data, sampleRate);
}

/** IPC の既定の戻り値。初期化を最後まで通すのに要るものだけ書く */
const RETURNS = {
  getSettings: () => ({
    localServerExe: 'C:\\srv\\whisper.exe', localModelPath: 'C:\\m\\ggml.bin', localThreads: 4, localPort: 8990,
    vadModelPath: '', useVad: true, suppressNst: true,
    sumServerExe: 'C:\\srv\\sum.exe', sumModelPath: 'C:\\m\\sum.gguf', sumThreads: 4, sumPort: 8991,
    hotkey: 'Control+Shift+Space', meetingHotkey: 'Alt+M', segmentSec: 75, pillPos: 'bottom',
    language: 'ja', autoPaste: true, removeFillers: true, soundFeedback: true, autoLaunch: false,
    dictionary: ['固有名詞'], useBuiltinTerms: true, stayInTray: false, theme: 'system',
    micId: '',
  }),
  saveSettings: () => ({ ok: true }),
  appVersion: () => ({ version: '0.10.4' }),
  vadStatus: () => ({ path: 'C:\\m\\vad.onnx', auto: true }),
  meetingStatus: () => ({ active: false }),
  meetingTypes: () => [],
  pagesSearch: () => [],
  pagesSearchFull: () => [],
  openActions: () => [],
  assigneeList: () => [],
  pageGet: () => null,
  testApi: () => ({ ok: true, info: 'OK' }),
  testSum: () => ({ ok: true, info: 'OK' }),
  engineStatus: () => ({ ok: true, whisper: '', sum: '' }),
  updateCheck: () => ({ ok: true, update: false, version: '0.10.4', applyable: true }),
  pickFile: () => 'C:\\選んだ\\path.bin',
  copy: () => ({ ok: true }),
};

async function load(htmlPath, opt = {}) {
  const src = opt.html !== undefined ? opt.html : fs.readFileSync(htmlPath, 'utf8');
  const { root, errors } = parseHTML(src);
  const log = { errors: [], missingIds: [], calls: [], consoleErrors: [], parseErrors: errors, root, created: [], paints: [], lookups: new Set() };

  const docListeners = {};
  const docCapture = new Set();   // 0.17.1 OD-1: 捕まえる段（capture）で付けた document の受け口（l.press が押した部品より先に呼ぶ。l.key の呼ぶ順は今のまま）
  const winListeners = {};        // 0.17.1 OD-1: window の受け口（l.blurWindow で blur を起こす）
  const byId = new Map();
  for (const el of root._walk([])) if (el.id && !byId.has(el.id)) byId.set(el.id, el);
  log.byId = byId;

  const document = {
    _root: root,
    documentElement: root.querySelector('html') || new Element('html'),
    body: root.querySelector('body') || new Element('body'),
    head: root.querySelector('head') || new Element('head'),
    getElementById(id) {
      // 本物と同じく「今の木」を引く。あとから作って挿した要素も見つかる。
      log.lookups.add(String(id));
      const hit = byId.get(id);
      if (hit && hit._inTree === undefined) return hit;
      const live = root._walk([]).find((e) => e.id === String(id));
      if (live) { byId.set(String(id), live); return live; }
      log.missingIds.push(String(id));
      return null;
    },
    createElement(tag) { const e = new Element(String(tag).toLowerCase()); log.created.push(e); return e; },
    // 0.17.0 IV-1（F185）: 名前空間を持つ要素（SVG のアイコン）。名前は大小をそのまま（svg・path）。作った数は log.createdNS で数える（F186: 2回目からは写す）
    createElementNS(ns, tag) { const e = new Element(String(tag)); e.namespaceURI = String(ns); (log.createdNS = log.createdNS || []).push(e); return e; },
    createTextNode: (s) => textNode(s),
    createDocumentFragment: () => new Element('#fragment'),
    querySelector: (s) => root.querySelector(s),
    querySelectorAll: (s) => root.querySelectorAll(s),
    // document の受け口は覚える（l.key で呼ぶ）。泡立ちは無いので、要素の事象が document へ上がることは無い
    addEventListener(t, fn, o) { (docListeners[t] = docListeners[t] || []).push(fn); if (o === true || (o && o.capture)) docCapture.add(fn); },
    removeEventListener(t, fn) { const a = docListeners[t]; if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
    execCommand: () => true,
    /** 今の木の中で focus() された要素（無ければ null）。木から外した要素は数えない */
    get activeElement() {
      const f = Element.focused;
      if (!f) return null;
      for (let n = f; n; n = n.parentNode) if (n === root) return f;
      return null;
    },
  };

  /* ---- 偽 IPC ---- */
  const apis = preloadApis(opt.preloadSrc);
  const cbs = {};
  const win = {};
  for (const [name, methods] of Object.entries(apis)) {
    const obj = {};
    for (const mth of methods) {
      if (/^on[A-Z]/.test(mth)) {
        obj[mth] = (cb) => { (cbs[mth] = cbs[mth] || []).push(cb); log.calls.push({ api: name, method: mth, args: [] }); };
      } else {
        obj[mth] = (...args) => {
          log.calls.push({ api: name, method: mth, args });
          const r = (opt.returns && opt.returns[mth]) || RETURNS[mth];
          const v = r ? r(...args) : { ok: true };
          return name === 'koeApp' ? Promise.resolve(v) : v;
        };
      }
    }
    win[name] = obj;
  }
  log.apis = apis;
  /** メイン側から送られてくるイベント（onStart など）を発火する */
  log.fire = (name, ...a) => { const l = cbs[name] || []; for (const cb of l) cb(...a); return l.length; };
  /** 0.14.0 EK-6: メイン側からのイベントを発火し、受け口の答え（返した値）を並びで返す（onDictationWhere の { ok } を preload が main へ返す形） */
  log.answer = (name, ...a) => (cbs[name] || []).map((cb) => cb(...a));
  log.called = (m) => log.calls.filter((c) => c.method === m);
  /**
   * キーの事象を起こす。target があればその要素の受け口を先に、次に document の受け口を呼ぶ
   * （本物の泡立ちの順。偽 DOM は泡立たないので、ここでだけ順に呼ぶ）。作った事象を返す（defaultPrevented を見られる）
   */
  log.key = (o = {}, target) => {
    const ev = { type: 'keydown', key: '', code: '', ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, isComposing: false,
      ...o, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {} };
    if (target) {
      ev.target = target; ev.currentTarget = target;
      const on = target['on' + ev.type];
      try {
        if (typeof on === 'function') on.call(target, ev);
        for (const fn of [...(target._listeners[ev.type] || [])]) fn.call(target, ev);
      } catch (e) { log.errors.push(e); }
    } else ev.target = document.activeElement || document.body;
    ev.currentTarget = document;
    for (const fn of [...(docListeners[ev.type] || [])]) { try { fn.call(document, ev); } catch (e) { log.errors.push(e); } }
    return ev;
  };
  /*
   * 0.17.1 OD-1（計画 docs/plans/2026-11-18-171.md の「調べた結果」の 6・M7）: マウスの押しを本物の順で起こす。事象ごとに、捕まえる段の document の受け口 →
   * 押した部品から根までの受け口（泡の段。on… と addEventListener）→ 泡の段の document の受け口の順に呼び、stopPropagation・stopImmediatePropagation・
   * preventDefault を守る。mousedown が止められなければ、押した所からいちばん近いフォーカスできる部品へフォーカスを移す（blur・focusout と focus・focusin を起こす。
   * 無ければフォーカスを外す）。pointerdown の既定が止められたら、本物と同じく mousedown・mouseup は起こさない（click は起こす。R31）。o: { button（0 左・1 中・2 右）, detail, pointerId, pointerType（既定 'mouse'）, clientX・clientY（既定 0）, types（起こす事象の並びを替える）, ctrlKey など }
   * 答え: { got（押した部品の受け口に届いた事象の名前の並び）, events（事象の名前 → 作った事象） }
   */
  const FOCUSABLE = new Set(['button', 'input', 'select', 'textarea']);
  const focusableOf = (el) => {
    for (let n = el; n && n !== root; n = n.parentNode) {
      if (n.tagName.startsWith('#')) continue;
      if (FOCUSABLE.has(n.tagName) && !n.disabled) return n;
      if (n.tagName === 'a' && n.hasAttribute('href')) return n;
      if (n.hasAttribute('tabindex') || typeof n.tabIndex === 'number') return n;
      if (n.contentEditable === 'true' || n.getAttribute('contenteditable') === 'true') return n;
    }
    return null;
  };
  const fireOn = (target, type, extra, path) => {
    const ev = { type, bubbles: true, cancelable: true, ...extra, target, defaultPrevented: false, _stop: false, _stopNow: false,
      preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this._stop = true; }, stopImmediatePropagation() { this._stop = true; this._stopNow = true; } };
    let reached = false;
    const call = (node, fns) => { for (const fn of fns) { if (ev._stopNow) return; try { fn.call(node, ev); } catch (e) { log.errors.push(e); } } };
    ev.currentTarget = document;
    call(document, (docListeners[type] || []).filter((fn) => docCapture.has(fn)));
    const chain = path || (() => { const a = []; for (let n = target; n && n !== root; n = n.parentNode) a.push(n); return a; })();
    for (const n of chain) {
      if (ev._stop) break;
      if (n === target) reached = true;
      ev.currentTarget = n;
      const on = n['on' + type];
      call(n, [...(typeof on === 'function' ? [on] : []), ...(n._listeners[type] || [])]);
    }
    if (!ev._stop) { ev.currentTarget = document; call(document, (docListeners[type] || []).filter((fn) => !docCapture.has(fn))); }
    return { ev, reached };
  };
  const moveFocus = (to) => {
    const was = document.activeElement;
    if (was === to) return;
    if (was) {
      fireOn(was, 'blur', { relatedTarget: to }, [was]);
      fireOn(was, 'focusout', { relatedTarget: to });
    }
    if (to) { to.focus(); fireOn(to, 'focus', { relatedTarget: was }, [to]); fireOn(to, 'focusin', { relatedTarget: was }); }
    else if (was && Element.focused === was) Element.focused = null;   // blur と focusout は上で起こした（blur() は二度起こすので呼ばない）
  };
  // 0.17.1 直し（R24）: l.press の押しの間は、この実行の木の中の要素の blur() が、本物の Chromium と同じく blur と focusout（行き先なし）を起こす
  //（帳面が外の押しで欄の blur を呼んだときの focusout の受け口を、テストでも通す: 計画の F228）。押しの外の blur() は今までどおり何も起こさない
  //（今のテストには、blur() で受け口を動かさずにフォーカスだけ外す形がある: stage130 の ED-5・EQ22 (a)）
  const inRun = (el) => { for (let n = el; n; n = n.parentNode) if (n === root) return true; return false; };
  let inPress = false;
  Element.blurHooks.add((el) => {
    if (!inPress || !inRun(el)) return;
    fireOn(el, 'blur', { relatedTarget: null }, [el]);
    fireOn(el, 'focusout', { relatedTarget: null });
  });
  log.press = (target, o = {}) => {
    const button = o.button === undefined ? 0 : o.button;
    const pointerId = o.pointerId === undefined ? 1 : o.pointerId;
    const detail = o.detail === undefined ? 1 : o.detail;
    const types = o.types || (button === 2 ? ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'contextmenu', 'auxclick']
      : button === 1 ? ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'auxclick']
        : ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', ...(detail >= 2 ? ['dblclick'] : [])]);
    const got = []; const events = {};
    const mods = { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false };
    for (const k of Object.keys(mods)) if (o[k] !== undefined) mods[k] = Boolean(o[k]);
    inPress = true;
    try {
      let quiet = false;   // 0.17.1 直し（R31）: pointerdown の既定を止めると、本物の Chromium は互換のマウスの事象（mousedown・mouseup）を出さない（click は出す）
      for (const type of types) {
        if (quiet && (type === 'mousedown' || type === 'mouseup')) continue;
        const ptr = type.startsWith('pointer') || type === 'click' || type === 'auxclick' || type === 'contextmenu';
        const extra = { button, buttons: type.endsWith('down') ? [1, 4, 2][button] || 0 : 0, detail, clientX: Number(o.clientX) || 0, clientY: Number(o.clientY) || 0, ...mods,
          ...(ptr ? { pointerId, pointerType: o.pointerType || 'mouse', isPrimary: true } : {}) };
        const { ev, reached } = fireOn(target, type, extra);
        events[type] = ev;
        if (reached) got.push(type);
        if (type === 'mousedown' && !ev.defaultPrevented) moveFocus(focusableOf(target));
        if (type === 'pointerdown' && ev.defaultPrevented) quiet = true;
      }
    } finally { inPress = false; }
    return { got, events };
  };
  /** 0.17.1 OD-1: 窓のフォーカスが外れた（ほかのアプリへ移った・タイトルバーを押した）。window の blur の受け口を呼ぶ */
  log.focusWindow = () => log.blurWindow('focus');   // 窓が前に戻った
  log.blurWindow = (type = 'blur') => {
    const ev = { type, target: window, currentTarget: window, preventDefault() {}, stopPropagation() {} };
    for (const fn of [...(winListeners[type] || [])]) { try { fn.call(window, ev); } catch (e) { log.errors.push(e); } }
    return ev;
  };

  /* ---- 画面まわりの最小スタブ ---- */
  const noop = () => {};
  /*
   * 偽の時計と時限（#37）。setTimeout / setInterval は記録するだけで、進めなければ発火しない
   * （以前と同じ）。log.clock.advance(ms) が期限の来たものを順に発火し、Date.now もこの
   * 時計に追従する。log.clock.jump(ms) は発火させずに時刻だけ進める＝画面が隠れて
   * setTimeout が間引かれた状態（区切りの見張り onTick はそのために在る）。
   */
  const clockState = { now: opt.now === undefined ? Date.now() : opt.now };
  const timerQ = new Map();   // id -> { fn, args, at, every }
  let timerSeq = 0;
  const addTimer = (fn, ms, every, args) => {
    const id = ++timerSeq;
    const delay = Math.max(0, Number(ms) || 0);
    timerQ.set(id, { fn, args, at: clockState.now + delay, every: every ? Math.max(1, delay) : 0 });
    return id;
  };
  // Date.now だけを偽の時計に向けた Date。new Date() も追従し、それ以外は本物のまま
  class FakeDate extends Date {
    constructor(...a) { super(...(a.length ? a : [clockState.now])); }
    static now() { return clockState.now; }
  }
  const rafQ = [];
  let rafId = 0;
  let rafLeft = opt.frames === undefined ? 4 : opt.frames;   // 描画ループは有限回だけ回す
  function fakeStream() {
    const track = { stop: noop, kind: 'audio', enabled: true, addEventListener: noop, onended: null };
    return { getTracks: () => [track], getAudioTracks: () => [track], addTrack: noop, active: true };
  }
  /*
   * 音の経路は「本物のバイト列」を通す（#36）。
   *   MediaRecorder が止まると決定的なバイト列の chunk が届き、Blob はそれを連結して
   *   本物の ArrayBuffer を返し、decodeAudioData はその長さぶんの正弦波（非無音）を返し、
   *   OfflineAudioContext は繋いで start() した音源を間引いてレンダリングする。
   *   以前は decode が {duration} だけを返し、レンダリングは全部 0 だったので、
   *   0 バイトを送る壊れ方でも「区間が送られた」検査が通っていた。
   */
  // 0.20.0 IM-3: URL は本物のまま（new URL(…) は使える）、createObjectURL・revokeObjectURL だけを偽に（本物は Node の Blob しか受けない）
  log.objectUrls = new Map();
  log.revokedUrls = [];
  let urlSeq = 0;
  class SimURL extends URL {
    static createObjectURL(blob) { const u = `blob:natsu-sim/${++urlSeq}`; log.objectUrls.set(u, blob); return u; }
    static revokeObjectURL(u) { log.revokedUrls.push(u); log.objectUrls.delete(u); }
  }
  class FakeBlob {
    constructor(parts, o) {
      this.parts = parts || [];
      this.type = (o && o.type) || '';
      this._bytes = concatBytes(this.parts);
      this.size = this._bytes.length;
    }
    arrayBuffer() { return Promise.resolve(this._bytes.slice().buffer); }
  }
  function concatBytes(parts) {
    const bs = parts.map((p) => {
      if (p instanceof FakeBlob) return p._bytes;
      if (p instanceof ArrayBuffer) return new Uint8Array(p);
      if (ArrayBuffer.isView(p)) return new Uint8Array(p.buffer, p.byteOffset, p.byteLength);
      return new Uint8Array(Buffer.from(String(p), 'utf8'));
    });
    const out = new Uint8Array(bs.reduce((n, b) => n + b.length, 0));
    let off = 0;
    for (const b of bs) { out.set(b, off); off += b.length; }
    return out;
  }
  // 鳴らす側（残した録音の再生）: 始めた音・止めた音・左右の大きさを log.audioLog に残す。時計は advance で進める
  const played = { starts: [], live: new Set(), split: null, ctx: null };
  log.hideWindow = (hidden) => { document.visibilityState = hidden ? 'hidden' : 'visible'; for (const fn of docListeners.visibilitychange || []) fn.call(document, { type: 'visibilitychange' }); };   // 窓を隠す・出す
  log.audioLog = { starts: played.starts, playing: () => played.live.size, gains: () => played.split.outs.map((n) => n.gain.value), finish: () => { for (const s of [...played.live]) { played.live.delete(s); if (s.onended) s.onended(); } }, advance: (sec) => { played.ctx.currentTime += sec; } };
  class FakeAudioContext {
    createBuffer(ch, frames, rate) { const data = Array.from({ length: ch }, () => new Float32Array(frames)); return { numberOfChannels: ch, length: frames, sampleRate: rate, duration: frames / rate, getChannelData: (i) => data[i] }; }
    createChannelSplitter() { const n = { outs: [], connect: (to, i) => { n.outs[i] = to; return to; }, disconnect: noop }; played.split = n; played.ctx = this; return n; }
    createBufferSource() {
      const src = { buffer: null, onended: null, connect: (x) => x, disconnect: noop, stop: () => { played.live.delete(src); },
        start: (_when, offset = 0) => { const b = src.buffer; played.live.add(src); played.starts.push({ offset, channels: b.numberOfChannels, first: [...Array(b.numberOfChannels).keys()].map((i) => b.getChannelData(i)[0]) }); } };
      return src;
    }
    constructor() { this.currentTime = 0; this.destination = {}; this.state = 'running'; this.sampleRate = 48000; }
    createOscillator() { return { type: '', frequency: { value: 0 }, connect: () => ({ connect: noop }), start: noop, stop: noop }; }
    createGain() { return { gain: { value: 1, setValueAtTime: noop, exponentialRampToValueAtTime: noop, linearRampToValueAtTime: noop }, connect: (x) => x || { connect: noop }, disconnect: noop }; }
    createAnalyser() { return { fftSize: 2048, frequencyBinCount: 1024, smoothingTimeConstant: 0, getByteTimeDomainData: (a) => a.fill(128), getByteFrequencyData: (a) => a.fill(0), connect: (x) => x, disconnect: noop }; }
    createMediaStreamSource() { return { connect: (x) => x || { connect: noop }, disconnect: noop }; }
    createMediaStreamDestination() { return { stream: fakeStream(), connect: noop }; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
    // 実機と同じく ArrayBuffer 以外は TypeError、0 バイトは EncodingError で失敗する。
    // 中身は見ず、長さに比例した正弦波を返す（録れたバイト列が空なら変換は失敗する）。
    decodeAudioData(arr) {
      if (!(arr instanceof ArrayBuffer)) return Promise.reject(new TypeError('decodeAudioData: ArrayBuffer ではない'));
      if (arr.byteLength === 0) return Promise.reject(Object.assign(new Error('Unable to decode audio data'), { name: 'EncodingError' }));
      return Promise.resolve(sineBuffer(Math.round(arr.byteLength / BYTES_PER_SEC * 48000), 48000));
    }
  }
  class FakeOfflineAudioContext {
    constructor(ch, len, rate) { this.numberOfChannels = ch; this.length = len; this.sampleRate = rate; this.destination = { _offline: this }; this._sources = []; }
    createBufferSource() {
      const dest = this.destination;
      const src = { buffer: null, _connected: false, _started: false, connect(node) { if (node === dest) src._connected = true; return node; }, start() { src._started = true; }, stop: noop };
      this._sources.push(src);
      return src;
    }
    startRendering() {
      const out = new Float32Array(this.length);
      // 実機どおり、destination に繋いで start() した音源だけが音になる。素朴な間引きで再標本化する
      for (const s of this._sources) {
        if (!s._connected || !s._started || !s.buffer) continue;
        const inp = s.buffer.getChannelData(0), ratio = s.buffer.sampleRate / this.sampleRate;
        for (let i = 0; i < out.length; i++) { const j = Math.floor(i * ratio); if (j < inp.length) out[i] += inp[j]; }
      }
      return Promise.resolve(audioBufferOf(out, this.sampleRate));
    }
  }
  class FakeMediaRecorder {
    constructor(stream, o) { this.stream = stream; this.mimeType = (o && o.mimeType) || 'audio/webm'; this.state = 'inactive'; this.ondataavailable = null; this.onstop = null; this.onerror = null; }
    start() { this.state = 'recording'; }
    // 実機と同じく、止めると（state が inactive になってから）溜まっていたデータが先に届き、その後に onstop
    stop() { this.state = 'inactive'; this._flush(); if (this.onstop) this.onstop(); }
    pause() { this.state = 'paused'; }
    resume() { this.state = 'recording'; }
    requestData() { this._flush(); }
    /** 録れたデータを1つの chunk として届ける（決定的なバイト列。1 chunk = 1 秒ぶん） */
    _flush() { if (this.ondataavailable) this.ondataavailable({ data: new FakeBlob([RECORDED_CHUNK], { type: this.mimeType }) }); }
    static isTypeSupported() { return true; }
  }

  const window = Object.assign(win, {
    document,
    setTimeout: (fn, ms, ...args) => addTimer(fn, ms, false, args),
    clearTimeout: (id) => { timerQ.delete(id); },
    setInterval: (fn, ms, ...args) => addTimer(fn, ms, true, args),
    clearInterval: (id) => { timerQ.delete(id); },
    Date: FakeDate,
    requestAnimationFrame: (fn) => { if (rafLeft > 0) { rafLeft--; rafQ.push(fn); } return ++rafId; },
    cancelAnimationFrame: () => { rafQ.length = 0; },
    // 0.17.1 OD-1: window の受け口は覚える（l.blurWindow で blur を起こす。ほかの事象は今までどおり起こさない）
    addEventListener: (t, fn) => { (winListeners[t] = winListeners[t] || []).push(fn); },
    removeEventListener: (t, fn) => { const a = winListeners[t]; if (a) { const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); } },
    AudioContext: FakeAudioContext, webkitAudioContext: FakeAudioContext, OfflineAudioContext: FakeOfflineAudioContext,
    MediaRecorder: FakeMediaRecorder,
    Blob: FakeBlob,
    // 0.20.0 IM-3（計画 docs/plans/2026-12-02-200.md の決めたこと 5）: メモの画像の blob: の URL。作った URL と放した URL を l.objectUrls・l.revokedUrls で見る
    URL: SimURL,
    navigator: {
      mediaDevices: {
        getUserMedia: () => Promise.resolve(fakeStream()),
        getDisplayMedia: () => Promise.resolve(fakeStream()),
        enumerateDevices: () => Promise.resolve([{ kind: 'audioinput', deviceId: 'default', label: 'マイク (既定)' }]),
        addEventListener: noop,
      },
      clipboard: { writeText: () => Promise.resolve() },
    },
    // opt.matchMedia で答えを替えられる（0.7.0 U-2: 外観の「システム設定を使用」のときの今の配色を偽る）
    matchMedia: typeof opt.matchMedia === 'function' ? opt.matchMedia : () => ({ matches: false, addEventListener: noop, addListener: noop }),
    prompt: () => null, confirm: () => false, alert: noop,
    getComputedStyle: () => new Proxy({}, { get: () => '' }),
    location: { href: '', reload: noop },
    Option: function Option(text, value) { const e = new Element('option'); e.textContent = text === undefined ? '' : text; e.value = value === undefined ? '' : value; return e; },
  });
  window.window = window;
  window.self = window;
  /*
   * 0.13.0 ED-4（計画 docs/plans/2026-10-24-130.md の決めたこと 15）: カーソルの位置の継ぎ目。偽の DOM に getSelection は足さない
   * （本物の動きを偽ると嘘の緑になる）。opt.caret なら、画面の継ぎ目 window.__natsuCaret を台の表に差し替える。
   * 位置はフォーカスのある要素でだけ読める（本物と同じ）。l.caret.set(el, start, end = start) で置き、l.caret.get(el) で読む
   */
  if (opt.caret) {
    const at = new Map();
    window.__natsuCaret = {
      range: (el) => (Element.focused === el && at.has(el) ? at.get(el).slice() : null),
      set: (el, n) => { at.set(el, [n, n]); },
      select: (el, a, b) => { at.set(el, [a, b]); },   // 0.14.0 EB-4: 範囲を選ぶ（飾りを付けた後も選んだ所を残す）
      point: (el) => (pt.has(el) ? pt.get(el) : null),   // 0.14.0 EB-5 直し: 落とした所（本物は caretRangeFromPoint）。l.caret.point(el, n) で置く
      // 0.18.0 XE-3（計画 docs/plans/2026-11-18-180.md の決めたこと 59）: 見た目の行の四角（本物は Range.getClientRects）。台が l.caret.geom(el, fn) で
      // 置いたときだけ答える（fn はカーソルの位置 → { caret, lines }）。置かなければ持たない（見た目の行は1つ: 今の偽の DOM と同じ）
      geom: (el) => (geo.has(el) && Element.focused === el && at.has(el) ? geo.get(el)(at.get(el)[0]) : null),
      chars: (el, which) => (chs.has(el) ? chs.get(el)(which) : null),
    };
    const pt = new Map();
    const geo = new Map();
    const chs = new Map();
    log.caret = { set: (el, s, e = s) => { at.set(el, [s, e]); }, get: (el) => (at.has(el) ? at.get(el).slice() : null), point: (el, n) => { pt.set(el, n); },
      geom: (el, fn) => { geo.set(el, fn); }, chars: (el, fn) => { chs.set(el, fn); } };
  }
  // 0.22.0 AUDIT AU-8: ページの選んだ文字の継ぎ目（app.html の copySeam。本物は getSelection）。opt.copySel（{ take() → { text, html, editable } | null, remove() }）を
  // window.__natsuCopySel に置く（偽の DOM に getSelection は足さない: 上の caret と同じ）
  if (opt.copySel) window.__natsuCopySel = opt.copySel;
  // D260: 開いているタブの中身の選びの継ぎ目（app.html の paneSel。本物は getSelection）。opt.paneSel（{ all, isAll, empty, rows }）を置く
  if (opt.paneSel) window.__natsuPaneSel = opt.paneSel;
  const console2 = { log: noop, warn: noop, info: noop, debug: noop, error: (...a) => log.consoleErrors.push(a.map((x) => (x && x.message) || String(x)).join(' ')) };

  /* ---- 実行 ---- */
  const mark = `natsu-run-${++runSeq}.js`;
  log.mark = mark;
  openRuns.set(mark, log);
  const scripts = root.querySelectorAll('script').filter((s) => !s.getAttribute('src'));
  if (!scripts.length) throw new Error(`${htmlPath}: 実行できる <script> が無い（検査が空振りしている）`);
  const names = ['window','document','navigator','console','setTimeout','clearTimeout','setInterval','clearInterval',
    'requestAnimationFrame','cancelAnimationFrame','AudioContext','webkitAudioContext','MediaRecorder','Blob','Option',
    'alert','confirm','prompt','getComputedStyle','matchMedia','self','location','Date'];
  for (const s of scripts) {
    try {
      const fn = new Function(...names, `with (window) {\n${s._raw}\n}\n//# sourceURL=${mark}`);
      fn(window, document, window.navigator, console2, window.setTimeout, window.clearTimeout, window.setInterval,
        window.clearInterval, window.requestAnimationFrame, window.cancelAnimationFrame, window.AudioContext,
        window.webkitAudioContext, window.MediaRecorder, window.Blob, window.Option, window.alert, window.confirm,
        window.prompt, window.getComputedStyle, window.matchMedia, window, window.location, window.Date);
    } catch (e) { log.errors.push(e); }
  }
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setImmediate(r));
    const fn = rafQ.shift();
    if (fn) { try { fn(i); } catch (e) { log.errors.push(e); } }
  }

  /** 偽の時計。now / advance(ms): 期限の来た時限を順に発火して進める / jump(ms): 発火させずに進める */
  log.clock = {
    get now() { return clockState.now; },
    async advance(ms) {
      const target = clockState.now + Math.max(0, Number(ms) || 0);
      for (let fired = 0; ; fired++) {
        let next = null;
        for (const [id, t] of timerQ) if (t.at <= target && (!next || t.at < next.t.at)) next = { id, t };   // 同時刻は登録順
        if (!next) break;
        if (fired >= 100000) { log.errors.push(new Error(`時限が止まらない（advance(${ms}) の間に発火が 10 万回を超えた）`)); break; }
        clockState.now = Math.max(clockState.now, next.t.at);
        if (next.t.every) next.t.at += next.t.every; else timerQ.delete(next.id);
        try { next.t.fn(...next.t.args); } catch (e) { log.errors.push(e); }
        await new Promise((r) => setImmediate(r));   // 実機と同じく、時限の間で非同期（onstop など）が進む
      }
      clockState.now = target;
      return clockState.now;
    },
    jump(ms) { clockState.now += Math.max(0, Number(ms) || 0); return clockState.now; },
    /** まだ発火していない時限（期限の昇順） */
    pending: () => [...timerQ.entries()].map(([id, t]) => ({ id, at: t.at, every: t.every })).sort((a, b) => a.at - b.at || a.id - b.id),
  };

  log.window = window;
  log.document = document;
  log.wired = () => wired(root);
  /** イベントを起こした後に、非同期と描画ループをもう一度進める */
  log.drain = async (n = 40) => {
    for (let i = 0; i < n; i++) {
      await new Promise((r) => setImmediate(r));
      const fn = rafQ.shift();
      if (fn) { try { fn(i); } catch (e) { log.errors.push(e); } }
    }
    log.paints = [...new Set(root._walk([]).flatMap((e) => e._paints || []))];
    return log;
  };
  /** canvas に実際に設定された fillStyle / strokeStyle（描画を走らせた結果） */
  log.paints = [...new Set(root._walk([]).flatMap((e) => e._paints || []))];
  /** 画面が自分で作った id は「HTMLに無くて当然」なので除外候補になる */
  // 画面が自分で作った id（innerHTML で作った中身も含む）は「HTMLに無くて当然」
  log.createdIds = new Set(log.created.flatMap((e) => [e.id, ...e._walk([]).map((x) => x.id)]).filter(Boolean));
  /** 結線されたハンドラを全部叩く（計算で作る id の破壊もここで出る） */
  log.clickAll = async (types = ['click', 'change', 'input']) => {
    for (const w of wired(root)) {
      for (const t of types) {
        const has = typeof w.el['on' + t] === 'function' || (w.el._listeners[t] || []).length;
        if (!has) continue;
        try { w.el.dispatchEvent({ type: t, key: 'a', keyCode: 65 }); } catch (e) { log.errors.push(e); }
      }
    }
    for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
    return log;
  };
  return log;
}

/** 初期化後に実際にハンドラが付いた要素を列挙する（文字列照合ではなく観測値） */
function wired(root) {
  const out = [];
  for (const el of root._walk([])) {
    const on = Object.keys(el).filter((k) => /^on[a-z]+$/.test(k) && typeof el[k] === 'function');
    const ls = Object.keys(el._listeners || {}).filter((t) => el._listeners[t].length);
    if (on.length || ls.length) out.push({ id: el.id, tag: el.tagName, on, listeners: ls, el });
  }
  return out;
}

module.exports = { load, preloadApis, wired, RETURNS, sineBuffer, audioBufferOf, BYTES_PER_SEC };

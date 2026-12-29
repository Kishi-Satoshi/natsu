'use strict';
// データベースのビューの純粋な部品（0.16.0 Task DS-1。計画 docs/plans/2026-11-04-160.md の決めたこと 15〜23・30〜32）。
// ビューの照らし（normalizeView: 壊れた項目だけ既定に戻し、ほかは残す）・絞り込み（かつ／または・入れ子 3 段）・並べ替え（空はいつも最後）・
// グループ・表の下の集計・データベースの中の検索・見える行の切り出し（windowOf）を、DB の読む命令 db.view と画面の写しが同じ表で行う。
// 並べ替えと絞り込みは SQL でなくここの JS で行う（列の種類ごとの比べ方を1か所に持つ: 決めたこと 4）。
// 行の形と列の形は src/dbModel.js の頭の注のとおり。日付の「今日」はその PC の時刻の日（now はミリ秒）。
const DM = require('./dbModel');
const { searchFold } = require('./cite');

const FILTER_DEPTH = 3;          // 絞り込みのグループの入れ子（一番外のグループを 1 段と数える: V-T20）
const WIDTH_MIN = 80;
const WIDTH_MAX = 800;
const VIEW_NAME_MAX = 100;
const FILTER_TEXT_MAX = 200;
const DAYS_MAX = 3650;
const VIEW_KEYS = ['id', 'name', 'layout', 'props', 'sort', 'filter', 'group', 'agg'];
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const collator = new Intl.Collator('ja');

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isEmpty = (v) => v === null || v === undefined || (Array.isArray(v) && v.length === 0);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------- 日（その PC の時刻）
const pad2 = (n) => String(n).padStart(2, '0');
const dayOfDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return dayOfDate(new Date(y, m - 1, d + n, 12));
}
function realDay(s) {
  if (typeof s !== 'string' || !DAY_RE.test(s)) return false;
  return addDays(s, 0) === s;
}
const daysBetween = (a, b) => {
  const [y1, m1, d1] = a.split('-').map(Number); const [y2, m2, d2] = b.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
};
// 日付の値か作成日時・最終更新日時の値 → { start, end, time? }（日は YYYY-MM-DD）か null
function spanOf(col, v) {
  if (isEmpty(v)) return null;
  if (col.type === 'ctime' || col.type === 'mtime') {
    const d = new Date(v);
    if (Number.isNaN(d.getTime())) return null;
    const day = dayOfDate(d);
    return { start: day, end: day, time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}` };
  }
  if (!isObj(v) || typeof v.start !== 'string') return null;
  return { start: v.start, end: typeof v.end === 'string' ? v.end : v.start, time: v.time || '' };
}

// ---------------------------------------------------------------- 絞り込みの条件（決めたこと 18）
const TEXT_OPS = ['contains', 'notContains', 'is', 'startsWith', 'endsWith', 'empty', 'notEmpty'];
const NUM_OPS = ['eq', 'ne', 'gt', 'lt', 'ge', 'le', 'empty'];
const DATE_OPS = ['before', 'after', 'on', 'between', 'today', 'pastDays', 'nextDays', 'empty'];
const FILTER_OPS = Object.freeze({
  title: TEXT_OPS, text: TEXT_OPS, person: TEXT_OPS, url: TEXT_OPS, email: TEXT_OPS, phone: TEXT_OPS,
  number: NUM_OPS, no: NUM_OPS,
  select: ['any', 'none', 'empty'], status: ['any', 'none', 'empty'], cby: ['any', 'none'], mby: ['any', 'none'], mtype: ['any', 'none', 'empty'],
  multi: ['anyOf', 'allOf', 'empty'],
  date: DATE_OPS, ctime: DATE_OPS, mtime: DATE_OPS,
  check: ['yes', 'no'],
  mdate: DATE_OPS, msum: TEXT_OPS, mco: TEXT_OPS,   // 0.17.0 MG-1: 議事録から読む列（日付と同じ・テキストと同じ）
  rel: ['contains', 'empty'],
  secret: ['empty', 'notEmpty'],   // パスワード: 値では絞れない・並べ替えとグループにも使えない
});
// 決まった鍵の種類（選択肢を列に持たない）→ 鍵の並び。並べ替えとグループもこの順
const KEYS_OF = Object.freeze({ cby: DM.WHO, mby: DM.WHO, mtype: Object.freeze(Object.keys(DM.MEETING_TYPES)) });
const NO_VALUE = ['empty', 'notEmpty', 'today', 'yes', 'no'];
const filterText = (v) => typeof v === 'string' && v !== '' && v.length <= FILTER_TEXT_MAX && !/[\u0000-\u001f]/.test(v);
// 条件の値の形がよいか
function condValueOk(col, cmp, v) {
  if (NO_VALUE.includes(cmp)) return v === undefined;
  const t = col.type;
  if (FILTER_OPS[t] === TEXT_OPS) return filterText(v) && searchFold(v) !== '';   // 寄せると空になる語（記号だけ）は全部に当たるので落とす（DS-1 直し F4）
  if (FILTER_OPS[t] === NUM_OPS) return typeof v === 'number' && Number.isFinite(v);
  if (FILTER_OPS[t] === DATE_OPS) {
    if (cmp === 'between') return isObj(v) && realDay(v.from) && realDay(v.to) && v.from <= v.to && Object.keys(v).length === 2;
    if (cmp === 'pastDays' || cmp === 'nextDays') return Number.isInteger(v) && v >= 1 && v <= DAYS_MAX;
    return realDay(v);
  }
  if (t === 'rel') return typeof v === 'string' && ID_RE.test(v);
  if (KEYS_OF[t]) return Array.isArray(v) && v.length > 0 && v.every((x) => KEYS_OF[t].includes(x)) && new Set(v).size === v.length;
  // 選択肢の種類: 今ある選択肢の ID の並び
  return Array.isArray(v) && v.length > 0 && v.length <= 200 && new Set(v).size === v.length &&
    v.every((id) => (col.opts || []).some((o) => o.id === id));
}
// 列の値の文字（テキストの条件と検索のため）
function textValue(col, v) {
  if (isEmpty(v)) return '';
  if (Array.isArray(v)) return v.join(', ');
  return typeof v === 'string' ? v : String(v);
}
// memo（applyView の1回の中だけ）: 行と列ごとの寄せた文字（同じ行の同じ列を何度も寄せない: DS-1 直し F10）
function foldedText(col, row, v, memo) {
  if (!memo) return searchFold(textValue(col, v));
  const k = `${row.id}\u0000${col.id}`;
  let s = memo.get(k);
  if (s === undefined) { s = searchFold(textValue(col, v)); memo.set(k, s); }
  return s;
}
function matchCond(c, row, byId, now, memo) {
  const col = byId.get(c.col);
  if (!col || !isObj(c) || !(FILTER_OPS[col.type] || []).includes(c.cmp)) return true;   // 無い列・消した列・知らない条件は無いのと同じ
  const v = DM.cellValue(row, col);
  const empty = isEmpty(v);
  if (c.cmp === 'empty') return col.type === 'check' ? v !== true : empty;
  if (c.cmp === 'notEmpty') return !empty;
  switch (col.type) {
    case 'title': case 'text': case 'person': case 'url': case 'email': case 'phone': case 'msum': case 'mco': {
      const s = foldedText(col, row, v, memo); const w = searchFold(c.value);
      if (c.cmp === 'contains') return s.includes(w);
      if (c.cmp === 'notContains') return !s.includes(w);
      if (c.cmp === 'is') return s === w;
      if (c.cmp === 'startsWith') return s.startsWith(w);
      return s.endsWith(w);
    }
    case 'number': case 'no': {
      if (empty) return c.cmp === 'ne';
      const x = c.value;
      return { eq: v === x, ne: v !== x, gt: v > x, lt: v < x, ge: v >= x, le: v <= x }[c.cmp];
    }
    case 'select': case 'status': case 'cby': case 'mby': case 'mtype': {
      const hit = !empty && c.value.includes(v);
      return c.cmp === 'any' ? hit : !hit;
    }
    case 'multi': {
      const have = Array.isArray(v) ? v : [];
      return c.cmp === 'anyOf' ? c.value.some((id) => have.includes(id)) : c.value.every((id) => have.includes(id));
    }
    case 'check': return c.cmp === 'yes' ? v === true : v !== true;
    case 'rel': return Array.isArray(v) && v.includes(c.value);
    default: {   // 日付・作成日時・最終更新日時
      const s = spanOf(col, v);
      if (!s) return false;
      const today = dayOfDate(new Date(now));
      switch (c.cmp) {
        case 'before': return s.start < c.value;
        case 'after': return s.end > c.value;
        case 'on': return s.start <= c.value && c.value <= s.end;
        case 'between': return c.value.from <= s.start && s.start <= c.value.to;
        case 'today': return s.start <= today && today <= s.end;
        case 'pastDays': return addDays(today, -(c.value - 1)) <= s.start && s.start <= today;
        case 'nextDays': return today <= s.start && s.start <= addDays(today, c.value - 1);
        default: return true;
      }
    }
  }
}
function matchTree(tree, row, byId, now, memo) {
  if (!isObj(tree)) return true;
  if (!Array.isArray(tree.items)) return matchCond(tree, row, byId, now, memo);
  const items = tree.items;
  if (items.length === 0) return true;
  const one = (it) => matchTree(it, row, byId, now, memo);
  return tree.op === 'or' ? items.some(one) : items.every(one);
}
const liveCols = (cols) => (Array.isArray(cols) ? cols.filter((c) => c && !c.gone && Object.hasOwn(DM.COLS, c.type)) : []);
const colMap = (cols) => new Map(liveCols(cols).map((c) => [c.id, c]));
// 行が絞り込みに当たるか（tree が無ければ通る。now が無ければ今の時刻: DS-1 直し F12）
function matchFilter(tree, row, cols, now) {
  return matchTree(tree, row, colMap(cols), Number.isFinite(now) ? now : Date.now());
}

// ---------------------------------------------------------------- 並べ替え（決めたこと 17）
const optIndex = (col, id) => { const i = (col.opts || []).findIndex((o) => o.id === id); return i < 0 ? (col.opts || []).length : i; };
function cmpPlain(col, a, b) {
  switch (col.type) {
    case 'number': case 'no': return a < b ? -1 : a > b ? 1 : 0;
    case 'select': case 'status': return optIndex(col, a) - optIndex(col, b);
    case 'multi': {
      const x = a.map((id) => optIndex(col, id)); const y = b.map((id) => optIndex(col, id));
      for (let i = 0; i < Math.min(x.length, y.length); i += 1) if (x[i] !== y[i]) return x[i] - y[i];
      return x.length - y.length;
    }
    case 'date': case 'mdate': { const x = `${a.start} ${a.time || ''}`; const y = `${b.start} ${b.time || ''}`; return x < y ? -1 : x > y ? 1 : 0; }
    case 'ctime': case 'mtime': return a < b ? -1 : a > b ? 1 : 0;
    case 'cby': case 'mby': case 'mtype': return KEYS_OF[col.type].indexOf(a) - KEYS_OF[col.type].indexOf(b);
    case 'rel': return a.length - b.length;
    default: return collator.compare(textValue(col, a), textValue(col, b));
  }
}
// 2つの値の並び（-1・0・1）。空はいつも最後（昇順でも降順でも）。チェックは偽（空）が先
function compareCells(col, a, b, dir = 'asc') {
  const s = dir === 'desc' ? -1 : 1;
  if (col.type === 'check') return s * ((a === true ? 1 : 0) - (b === true ? 1 : 0));
  const ea = isEmpty(a); const eb = isEmpty(b);
  if (ea || eb) return ea && eb ? 0 : ea ? 1 : -1;
  return Math.sign(s * cmpPlain(col, a, b));
}
const byOrd = (x, y) => (x.ord < y.ord ? -1 : x.ord > y.ord ? 1 : x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0);

// ---------------------------------------------------------------- 集計（決めたこと 21）
const FILL_AGG = ['count', 'empty', 'filled', 'emptyPct', 'filledPct'];   // パスワードは件数だけ（値の種類の数も出さない）
const COMMON_AGG = ['count', 'values', 'unique', 'empty', 'filled', 'emptyPct', 'filledPct'];
function AGG_KINDS(col) {
  if (!col) return [];
  if (col.type === 'number' || col.type === 'no') return [...COMMON_AGG, 'sum', 'avg', 'median', 'min', 'max', 'range'];
  if (col.type === 'date' || col.type === 'ctime' || col.type === 'mtime' || col.type === 'mdate') return [...COMMON_AGG, 'earliest', 'latest', 'range'];
  if (col.type === 'check') return ['count', 'checked', 'unchecked', 'checkedPct', 'uncheckedPct'];
  return col.type === 'secret' ? FILL_AGG : COMMON_AGG;
}
const pct = (n, d) => (d === 0 ? 0 : (n / d) * 100);
// 列の値の並び → 集計の値（数か日の文字。数えるものが無ければ null）
function aggregate(col, values, kind) {
  const all = Array.isArray(values) ? values : [];
  const filled = all.filter((v) => !isEmpty(v));
  switch (kind) {
    case 'count': return all.length;
    case 'values': return filled.reduce((n, v) => n + (Array.isArray(v) ? v.length : 1), 0);
    case 'empty': return all.length - filled.length;
    case 'filled': return filled.length;
    case 'emptyPct': return pct(all.length - filled.length, all.length);
    case 'filledPct': return pct(filled.length, all.length);
    case 'unique': return new Set(filled.flatMap((v) => (Array.isArray(v) ? v : [JSON.stringify(v)]))).size;
    case 'checked': return all.filter((v) => v === true).length;
    case 'unchecked': return all.filter((v) => v !== true).length;
    case 'checkedPct': return pct(all.filter((v) => v === true).length, all.length);
    case 'uncheckedPct': return pct(all.filter((v) => v !== true).length, all.length);
    default: break;
  }
  if (col.type === 'date' || col.type === 'ctime' || col.type === 'mtime' || col.type === 'mdate') {
    const spans = filled.map((v) => spanOf(col, v)).filter(Boolean);
    if (!spans.length) return null;
    const first = spans.reduce((m, s) => (s.start < m ? s.start : m), spans[0].start);
    const last = spans.reduce((m, s) => (s.end > m ? s.end : m), spans[0].end);
    if (kind === 'earliest') return first;
    if (kind === 'latest') return last;
    if (kind === 'range') return daysBetween(first, last);
    return null;
  }
  const nums = filled.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (!nums.length) return kind === 'sum' ? 0 : null;
  switch (kind) {
    case 'sum': return nums.reduce((a, b) => a + b, 0);
    case 'avg': return nums.reduce((a, b) => a + b, 0) / nums.length;
    case 'median': { const m = nums.length >> 1; return nums.length % 2 ? nums[m] : (nums[m - 1] + nums[m]) / 2; }
    case 'min': return nums[0];
    case 'max': return nums[nums.length - 1];
    case 'range': return nums[nums.length - 1] - nums[0];
    default: return null;
  }
}

// ---------------------------------------------------------------- グループ（決めたこと 19）
const GROUP_BY = Object.freeze({ status: ['group', 'option'], date: ['day', 'week', 'month', 'year'], ctime: ['day', 'week', 'month', 'year'], mtime: ['day', 'week', 'month', 'year'] });
const GROUP_TYPES = Object.freeze(['title', 'text', 'number', 'select', 'multi', 'status', 'date', 'person', 'check', 'url', 'email', 'phone', 'ctime', 'mtime', 'cby', 'mby', 'no', 'mtype']);
const STATUS_GROUPS = ['todo', 'doing', 'done'];
function dateKey(by, day) {
  if (by === 'year') return day.slice(0, 4);
  if (by === 'month') return day.slice(0, 7);
  if (by === 'week') {
    const [y, m, d] = day.split('-').map(Number);
    const wd = (new Date(y, m - 1, d, 12).getDay() + 6) % 7;   // 月曜を週の頭に
    return addDays(day, -wd);
  }
  return day;
}
// 行の値 → グループの鍵の並び（空は ['']）
function groupKeys(col, g, v) {
  if (col.type === 'check') return [v === true ? 'true' : 'false'];
  if (col.type === 'status' && (g.by || 'group') === 'group') {
    const gs = col.groups || {};
    if (isEmpty(v)) return ['todo'];
    return [STATUS_GROUPS.find((k) => (gs[k] || []).includes(v)) || 'todo'];
  }
  if (isEmpty(v)) return [''];
  if (col.type === 'multi' || col.type === 'person') return [...new Set(v)];
  if (col.type === 'date' || col.type === 'ctime' || col.type === 'mtime') { const s = spanOf(col, v); return s ? [dateKey(g.by || 'month', s.start)] : ['']; }
  return [String(v)];
}
// 鍵の自然な並び（選択肢の並び・値の昇順。空は最後）と、行が無くても出す鍵
function naturalKeys(col, g, seen) {
  if (col.type === 'check') return ['false', 'true'];
  if (col.type === 'status' && (g.by || 'group') === 'group') return [...STATUS_GROUPS];
  if (col.type === 'select' || col.type === 'multi' || col.type === 'status') return [...(col.opts || []).map((o) => o.id), ''];
  const keys = [...seen].filter((k) => k !== '');
  if (col.type === 'number' || col.type === 'no') keys.sort((a, b) => Number(a) - Number(b));
  else if (KEYS_OF[col.type]) keys.sort((a, b) => KEYS_OF[col.type].indexOf(a) - KEYS_OF[col.type].indexOf(b));
  else if (col.type === 'date' || col.type === 'ctime' || col.type === 'mtime') keys.sort();
  else keys.sort(collator.compare);
  if (seen.has('')) keys.push('');
  return keys;
}

// ---------------------------------------------------------------- ビュー（決めたこと 15）
function defaultView(id, layout, cols, name) {
  const lay = layout === 'list' ? 'list' : 'table';
  return {
    id, name: typeof name === 'string' && name ? name : (lay === 'list' ? 'リスト' : '表'), layout: lay,
    props: liveCols(cols).map((c) => ({ col: c.id, show: lay === 'table' || c.type === 'title', wrap: false })),
    sort: [], filter: null, group: null, agg: {},
  };
}
const nameOk = (s) => typeof s === 'string' && s.trim() !== '' && s === s.trim() && s.length <= VIEW_NAME_MAX && !/[\u0000-\u001f]/.test(s);
// 絞り込みのグループを照らす（depth は今のグループの段）→ 照らしたグループ | null（中身が無い）
function normGroup(g, byId, depth, bad) {
  if (!isObj(g) || (g.op !== 'and' && g.op !== 'or') || !Array.isArray(g.items) || Object.keys(g).some((k) => k !== 'op' && k !== 'items')) { bad(); return null; }
  const items = [];
  for (const it of g.items) {
    if (isObj(it) && Array.isArray(it.items)) {
      if (depth + 1 > FILTER_DEPTH) { bad(); continue; }
      const sub = normGroup(it, byId, depth + 1, bad);
      if (sub) items.push(sub);
      continue;
    }
    const col = isObj(it) ? byId.get(it.col) : null;
    const keysOk = isObj(it) && Object.keys(it).every((k) => k === 'col' || k === 'cmp' || k === 'value');
    if (!col || !keysOk || !(FILTER_OPS[col.type] || []).includes(it.cmp) || !condValueOk(col, it.cmp, it.value)) { bad(); continue; }
    items.push(it.value === undefined ? { col: it.col, cmp: it.cmp } : { col: it.col, cmp: it.cmp, value: it.value });
  }
  return items.length ? { op: g.op, items } : null;
}
function normGroupBy(g, byId, bad) {
  const col = isObj(g) ? byId.get(g.col) : null;
  if (!col || !GROUP_TYPES.includes(col.type)) { bad(); return null; }
  const out = { col: g.col };
  // 隠す・手で並べるグループの鍵（グループの鍵はテキストの値そのままなので、セルと同じ長さまで。悪い鍵と重なりだけを落とす: DS-1 直し F1）
  const keysOf = (a) => {
    const keep = [];
    for (const x of a.slice(0, 1000)) { if (typeof x === 'string' && x.length <= DM.MAX.text && !keep.includes(x)) keep.push(x); else bad(); }
    if (a.length > 1000) bad();
    return keep;
  };
  for (const k of Object.keys(g)) {
    if (k === 'col') continue;
    if (k === 'by' && (GROUP_BY[col.type] || []).includes(g.by)) out.by = g.by;
    else if ((k === 'hide' || k === 'order') && Array.isArray(g[k])) { const keep = keysOf(g[k]); if (keep.length) out[k] = keep; }
    else if (k === 'hideEmpty' && typeof g.hideEmpty === 'boolean') { if (g.hideEmpty) out.hideEmpty = true; }
    else bad();
  }
  return out;
}
// ビューを照らす → { view, repaired（落とした・既定に戻した項目の名前） }。壊れた項目だけを直し、ほかの設定は残す（試作の項目ごとの照らし）
function normalizeView(v, cols) {
  const repaired = [];
  const mark = (k) => () => { if (!repaired.includes(k)) repaired.push(k); };
  const src = isObj(v) ? v : (mark('view')(), {});
  for (const k of Object.keys(src)) if (!VIEW_KEYS.includes(k)) mark(k)();
  const byId = colMap(cols);
  const layout = src.layout === 'table' || src.layout === 'list' ? src.layout : (mark('layout')(), 'table');
  const id = typeof src.id === 'string' && ID_RE.test(src.id) ? src.id : (mark('id')(), 'v1');
  const out = defaultView(id, layout, cols);
  if (nameOk(src.name)) out.name = src.name; else mark('name')();
  // 列の表示・幅・折り返し（無い列・消した列・重なりは落とす。ビューに無い列は後ろに足す）
  if (src.props !== undefined) {
    if (!Array.isArray(src.props)) mark('props')();
    else {
      const props = [];
      const bad = mark('props');
      for (const p of src.props) {
        const col = isObj(p) ? byId.get(p.col) : null;
        if (!col || props.some((x) => x.col === p.col)) { bad(); continue; }
        const one = { col: p.col, show: true, wrap: false };
        if (p.show !== undefined) { if (typeof p.show === 'boolean') one.show = p.show; else bad(); }
        if (col.type === 'title' && !one.show) { one.show = true; bad(); }
        if (p.width !== undefined) { if (Number.isInteger(p.width) && p.width >= WIDTH_MIN && p.width <= WIDTH_MAX) one.width = p.width; else bad(); }
        if (p.wrap !== undefined) { if (typeof p.wrap === 'boolean') one.wrap = p.wrap; else bad(); }
        if (Object.keys(p).some((k) => !['col', 'show', 'width', 'wrap'].includes(k))) bad();
        props.push(one);
      }
      for (const d of out.props) if (!props.some((x) => x.col === d.col)) props.push(d);
      out.props = props;
    }
  }
  if (src.sort !== undefined) {
    const bad = mark('sort');
    if (!Array.isArray(src.sort)) bad();
    else {
      for (const s of src.sort) {
        if (!isObj(s) || !byId.has(s.col) || byId.get(s.col).type === 'secret' || (s.dir !== 'asc' && s.dir !== 'desc') || Object.keys(s).length !== 2 || out.sort.some((x) => x.col === s.col)) { bad(); continue; }
        out.sort.push({ col: s.col, dir: s.dir });
      }
    }
  }
  if (src.filter !== undefined && src.filter !== null) out.filter = normGroup(src.filter, byId, 1, mark('filter'));
  if (src.group !== undefined && src.group !== null) out.group = normGroupBy(src.group, byId, mark('group'));
  if (src.agg !== undefined) {
    const bad = mark('agg');
    if (!isObj(src.agg)) bad();
    else {
      for (const [k, kind] of Object.entries(src.agg)) {
        if (!byId.has(k) || !AGG_KINDS(byId.get(k)).includes(kind)) { bad(); continue; }
        out.agg[k] = kind;
      }
    }
  }
  return { view: out, repaired };
}

// ---------------------------------------------------------------- ビューを当てる（決めたこと 30）
// rows（ゴミ箱でない行）→ { order: [{ id, depth, hasKids, dim?, g? }], groups: [{ key, count, hidden? }] | null, agg, total }
// opts.sub: { parent: 親アイテムの列の ID }（サブアイテムの入ったデータベース: 0.16.0 DR-1）・opts.open: 開いた行の ID の並び（ビューごとの窓のメモリ）
function applyView(rows, view, cols, opts = {}) {
  const byId = colMap(cols);
  const live = liveCols(cols);
  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const memo = new Map();
  const all = Array.isArray(rows) ? rows : [];
  let list = all.filter((r) => matchTree(view && view.filter, r, byId, now, memo));
  const q = typeof opts.q === 'string' ? searchFold(opts.q) : '';
  // 欄ごとに寄せて \u0001 でつなぐ（欄をまたいで当たらない: DS-1 直し F3。行の検索の欄 fold と同じ形）
  // 社名（mco）は行の欄から読む列なので foldCells に入らない
  const cos = live.some((c) => c.type === 'mco');
  if (q) list = list.filter((r) => [r.title || '', ...DM.foldCells(live, r.cells).split('\n'), ...(cos && Array.isArray(r.companies) ? r.companies : [])].map(searchFold).join('\u0001').includes(q));
  const narrowed = list.length !== all.length;
  const pcol = isObj(opts.sub) && typeof opts.sub.parent === 'string' ? byId.get(opts.sub.parent) : null;
  // 0.16.0 DR-1（決めたこと 38・R98 (3)）: 絞り込み・検索に当たった子の親（当たらない）も、どこにあるかが分かるように灰色（dim）で並べる
  let dim = null;
  if (pcol && narrowed && !(view && view.group)) {
    const rowOf = new Map(all.map((r) => [r.id, r]));
    const hit = new Set(list.map((r) => r.id));
    dim = new Set();
    for (const r of list) {
      let p = subParent(r, pcol);
      for (let k = 0; p && rowOf.has(p) && !hit.has(p) && !dim.has(p) && k < all.length; k += 1) { dim.add(p); p = subParent(rowOf.get(p), pcol); }
    }
    list = all.filter((r) => hit.has(r.id) || dim.has(r.id));
  }
  // 並べ替え（重ねた列の順。同じなら並びの鍵）。並べ替えの無いビューは並びの鍵の順（手で並べる: 決めたこと 17）
  const sorts = (view && Array.isArray(view.sort) ? view.sort : []).map((s) => ({ col: byId.get(s.col), dir: s.dir })).filter((s) => s.col);
  if (sorts.length) {
    const keyed = list.map((r) => ({ r, k: sorts.map((s) => DM.cellValue(r, s.col)) }));
    keyed.sort((x, y) => {
      for (let i = 0; i < sorts.length; i += 1) {
        const c = compareCells(sorts[i].col, x.k[i], y.k[i], sorts[i].dir);
        if (c) return c;
      }
      return byOrd(x.r, y.r);
    });
    list = keyed.map((x) => x.r);
  } else {
    list = [...list].sort(byOrd);
  }
  // 集計は絞り込んだ後の行で数える（灰色の親は数えない）
  const counted = dim ? list.filter((r) => !dim.has(r.id)) : list;
  const agg = {};
  for (const [k, kind] of Object.entries((view && view.agg) || {})) {
    const col = byId.get(k);
    if (col) agg[k] = aggregate(col, counted.map((r) => DM.cellValue(r, col)), kind);
  }
  const g = view && view.group;
  const gcol = g ? byId.get(g.col) : null;
  // total は絞り込んだ行の数、shown は並べる行の数（グループでは1つの行がいくつものグループに出る・隠したグループの行は出ない。窓は shown で切る: DS-1 直し F2）
  if (!gcol && pcol) {
    const order = subTree(list, pcol, dim, new Set(Array.isArray(opts.open) ? opts.open : []));
    return { order, groups: null, agg, total: counted.length, shown: order.length };
  }
  if (!gcol) return { order: list.map((r) => ({ id: r.id, depth: 0, hasKids: false })), groups: null, agg, total: list.length, shown: list.length };
  // グループ: 鍵ごとに行を分ける（複数選択とユーザーは、どの値のグループにも行が出る）
  const members = new Map();
  for (const r of list) {
    for (const k of groupKeys(gcol, g, DM.cellValue(r, gcol))) {
      if (!members.has(k)) members.set(k, []);
      members.get(k).push(r);
    }
  }
  const natural = naturalKeys(gcol, g, new Set(members.keys()));
  for (const k of members.keys()) if (!natural.includes(k)) natural.push(k);
  const manual = Array.isArray(g.order) ? g.order.filter((k) => natural.includes(k)) : [];
  const keys = [...manual, ...natural.filter((k) => !manual.includes(k))];
  const hide = new Set(Array.isArray(g.hide) ? g.hide : []);
  const groups = [];
  const order = [];
  for (const key of keys) {
    const rs = members.get(key) || [];
    if (g.hideEmpty && rs.length === 0) continue;
    const at = groups.length;
    if (hide.has(key)) { groups.push({ key, count: rs.length, hidden: true }); continue; }   // 隠したグループは数だけ（目のアイコン）
    groups.push({ key, count: rs.length });
    for (const r of rs) order.push({ id: r.id, depth: 0, hasKids: false, g: at });
  }
  return { order, groups, agg, total: list.length, shown: order.length };
}

// ---------------------------------------------------------------- サブアイテムの木（0.16.0 DR-1。決めたこと 38・R98 (3)）
// 行の親（親アイテムの列の1つ目の ID）
function subParent(r, pcol) {
  const v = DM.cellValue(r, pcol);
  return Array.isArray(v) && typeof v[0] === 'string' ? v[0] : null;
}
// 並べた行（並べ替えた後）→ 木の順の [{ id, depth, hasKids, dim? }]。親が並びに無い行は最上位。子は親のすぐ後ろに、並びの順（並べ替えは同じ親の中で効く）。
// 閉じた行（open に無い）の子は出さない。絞り込みのとき（dim がある）は、当たった行と灰色の親を全部開いて出す（どこにあるかが分かるように）。
// 輪になった値（古い控えなど）でも、1つの行は1度だけ
function subTree(list, pcol, dim, open) {
  const ids = new Set(list.map((r) => r.id));
  const kids = new Map();
  const roots = [];
  for (const r of list) {
    const p = subParent(r, pcol);
    if (p && p !== r.id && ids.has(p)) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(r.id); } else roots.push(r.id);
  }
  // 親をたどっても最上位に着かない行（輪の中）は、並びの順で最初の行を最上位にする
  const reached = new Set();
  const reach = (start) => { const st = [start]; while (st.length) { const id = st.pop(); if (reached.has(id)) continue; reached.add(id); for (const k of kids.get(id) || []) st.push(k); } };
  for (const id of roots) reach(id);
  for (const r of list) if (!reached.has(r.id)) { roots.push(r.id); reach(r.id); }
  const out = [];
  const seen = new Set();
  const walk = (start) => {
    const stack = [{ id: start, depth: 0 }];
    while (stack.length) {
      const { id, depth } = stack.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const ks = (kids.get(id) || []).filter((k) => !seen.has(k));
      const one = { id, depth, hasKids: ks.length > 0 };
      if (dim && dim.has(id)) one.dim = true;
      out.push(one);
      if (!ks.length || (!dim && !open.has(id))) continue;
      for (let i = ks.length - 1; i >= 0; i -= 1) stack.push({ id: ks[i], depth: depth + 1 });
    }
  };
  for (const id of roots) walk(id);
  return out;
}

// ---------------------------------------------------------------- 新しい行の値（0.16.0 DS-3。決めたこと 24・52）
// 絞り込みのあるビューで行を足す（［＋ 新しい行］・貼り付けで足りない行）とき、足した行がすぐ見えなくならないように、絞り込みの一番外の
// グループが「かつ」（か条件が1つだけ）なら、その中の条件の「等しい」「どれか」「どれかを含む」「全部を含む」「はい」の値を入れる → { <列の ID>: 値 }。
// 「または」・入れ子のグループ・ほかの条件・書けない列は見ない（どの値が見える行になるか1つに決まらない）
function filterDefaults(view, cols) {
  const f = isObj(view) ? view.filter : null;
  if (!isObj(f) || !Array.isArray(f.items) || (f.op !== 'and' && f.items.length !== 1)) return {};
  const byId = colMap(cols);
  const out = {};
  for (const it of f.items) {
    const col = isObj(it) && !Array.isArray(it.items) ? byId.get(it.col) : null;
    if (!col || col.type === 'title' || Object.hasOwn(out, col.id)) continue;
    let v;
    if (it.cmp === 'is' && ['text', 'url', 'email', 'phone'].includes(col.type)) v = it.value;
    else if (it.cmp === 'is' && col.type === 'person') v = [it.value];
    else if (it.cmp === 'eq' && col.type === 'number') v = it.value;
    else if (it.cmp === 'any' && (col.type === 'select' || col.type === 'status') && Array.isArray(it.value)) v = it.value[0];
    else if (it.cmp === 'anyOf' && col.type === 'multi' && Array.isArray(it.value)) v = it.value.slice(0, 1);
    else if (it.cmp === 'allOf' && col.type === 'multi') v = it.value;
    else if (it.cmp === 'yes' && col.type === 'check') v = true;
    else continue;
    try { const x = DM.cellOf(col, v); if (x !== null) out[col.id] = x; } catch (_) { /* 列に合わない値は入れない */ }
  }
  return out;
}

// ---------------------------------------------------------------- 見える行の切り出し（決めたこと 32）
// heights（Map か配列: 行の番号 → 読んだ高さ）・defaultHeight（まだ読んでいない行）・total（行の数）
// → { from, count, before（from より上の行の高さの和）, after（from + count から下の和） }
function windowOf(opts = {}) {
  const { scrollTop = 0, viewHeight = 0, heights, defaultHeight = 32, pad = 50 } = opts;
  const n = Math.max(0, Math.floor(Number(opts.total) || 0));   // 行の数（画面の写しで名前 total を宣言しない: tools/risk.js の数の名前の照らし）
  if (n === 0) return { from: 0, count: 0, before: 0, after: 0 };
  const hOf = (i) => {
    const h = heights && (typeof heights.get === 'function' ? heights.get(i) : heights[i]);
    return Number.isFinite(h) && h > 0 ? h : defaultHeight;
  };
  const tops = new Float64Array(n + 1);
  for (let i = 0; i < n; i += 1) tops[i + 1] = tops[i] + hOf(i);
  let first = -1;
  for (let i = 0; i < n; i += 1) if (tops[i + 1] > scrollTop) { first = i; break; }
  if (first < 0) first = n - 1;
  let last = first + 1;
  while (last < n && tops[last] < scrollTop + viewHeight) last += 1;
  const from = Math.max(0, first - pad);
  const end = Math.min(n, last + pad);
  return { from, count: end - from, before: tops[from], after: tops[n] - tops[end] };
}

module.exports = { FILTER_OPS, FILTER_DEPTH, GROUP_TYPES, AGG_KINDS, defaultView, normalizeView, matchFilter, compareCells, aggregate, applyView, filterDefaults, windowOf };

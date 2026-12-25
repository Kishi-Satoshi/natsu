// 「聞くこと」の項目（秘密の欄 SALES_ASKS。計画 docs/plans/2026-12-25-type-asks.md の決めたこと 16）。
// このリポジトリは公開なので、項目の字はここにもテストにも書かない。持ち主が Cloudflare の画面で1行の JSON を入れる:
//   {"v":1,"groups":[{"name":"…","items":[{"name":"…","ex":"…"}]}]}
// readAsks(秘密の字) → 整えた値 | null（入っていない） | undefined（形が違う・上限を越える）
// checkAsks は src/asks.js の写し（アプリも同じ照らしをもう一度通す。同じ答えになることは test/stage225.asks.test.js が見る）

export const LIMITS = Object.freeze({ groups: 10, items: 40, name: 40, ex: 200 });

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
// 前後の空白を落とした1行の字。形が違えば null
function line(v, max) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return [...s].length <= max && !/[\p{Cc}\u2028\u2029]/u.test(s) ? s : null;
}

export function checkAsks(v) {
  if (!isObj(v) || v.v !== 1 || !Array.isArray(v.groups) || !v.groups.length || v.groups.length > LIMITS.groups) return null;
  const seen = new Set();
  const groups = [];
  for (const g of v.groups) {
    const name = isObj(g) ? line(g.name, LIMITS.name) : null;
    if (!name || !Array.isArray(g.items) || !g.items.length) return null;
    const items = [];
    for (const i of g.items) {
      const n = isObj(i) ? line(i.name, LIMITS.name) : null;
      const ex = n && i.ex !== undefined ? line(i.ex, LIMITS.ex) : '';
      if (!n || ex === null || seen.has(n) || seen.size >= LIMITS.items) return null;   // 同じ名前が2つあると、チェックがどちらのものか分からない
      seen.add(n);
      items.push({ name: n, ex });
    }
    groups.push({ name, items });
  }
  return { v: 1, groups };
}

export function readAsks(secret) {
  const s = typeof secret === 'string' ? secret.trim() : '';
  if (!s) return null;
  try { return checkAsks(JSON.parse(s)) || undefined; } catch (_) { return undefined; }
}

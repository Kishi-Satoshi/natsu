// 中継の記録の1行（第1d回 RL7・F9）。中継の中で console を呼ぶのはこのファイルだけ。
// 残すのは決まった名前の欄だけで、値は数か、小文字・数字・ハイフンの短い符号だけ（ほかは捨てる）。
// メール・IP・札・確認コード・認識ヒント・文字起こしの文・例外の文は、どの欄に入れても残らない。
//   st（状態の番号）・r（結果の符号）・ms・sec・n・left・scope・v
// 2026-12-23（計画 docs/plans/2026-12-23-stt-model.md の決めたこと 4）: 文字起こしの行に m（使ったモデルの名前。m だけ「.」と 64 字までを許す）と、
// OpenAI が 400 で断ったときの p（断られた欄の名前）・c（断りの符号）を足した。p・c は stt.mjs の決まった一覧に当たるものだけが来る。

const KEYS = ['st', 'r', 'ms', 'sec', 'n', 'left', 'scope', 'v', 'm', 'p', 'c'];
const WORD = /^[a-z0-9-]{1,32}$/;
const MODEL = /^[a-z0-9][a-z0-9.-]{0,63}$/;
const EV = /^[a-z0-9.-]{1,32}$/;

export function logEvent(ev, fields = {}) {
  const out = { ev: EV.test(String(ev)) ? String(ev) : 'event' };
  const f = fields && typeof fields === 'object' ? fields : {};
  for (const k of KEYS) {
    const v = f[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = v;
    else if (typeof v === 'string' && (k === 'm' ? MODEL : WORD).test(v)) out[k] = v;
  }
  console.log(JSON.stringify(out));
}

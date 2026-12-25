/*
 * pack.js — 残した音声を持ち出すファイル（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 13・14）
 *
 *  - 相談用のファイル（makeHtml）: 窓口の人が、NaTsu の無い PC のブラウザで開ける1枚の HTML。合い言葉で開く。
 *  - PC を替える時のファイル（writeMove・readMove）: 残した物の全部を入れた .natsu-hc。量が多いので、少しずつ書き、少しずつ読む。
 *
 * 決まり:
 *  - 平文は、どちらのファイルにも、途中のファイルにも書かない。見えてよいのは、相談用のファイルであることと、断り書きだけ。
 *  - 合い言葉は NaTsu が作る。画面の外（記録・設定）には残さない。
 *  - HTML の中の題名・文字・一言は、合い言葉で開いた後に textContent で置く。HTML として読ませない。
 *  - Electron は読み込まない。
 */
'use strict';

const crypto = require('node:crypto');
const { promisify } = require('node:util');

const pbkdf2 = promisify(crypto.pbkdf2);

const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';   // 読み違えやすい 0・1・I・O を外した 32 字
const ROUNDS = 600000;
const SALT = 16;
const NONCE = 12;
const TAG = 16;
const FILE_MAX = 80 * 1024 * 1024;                     // 1枚に入れる中身
const B64_CHUNK = 3 * 256 * 1024;                      // 1つの塊。長い字を一度に解かせない

/** 読み違えにくい 16 字の合い言葉。4 字ずつ4つ */
const makePass = () => Array.from(crypto.randomBytes(16), (b) => LETTERS[b % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
/** 打ち方の違い（小文字・全角・すき間・つなぎの線）をそろえる */
const flatPass = (t) => String(t || '').normalize('NFKC').toUpperCase().replace(/[^0-9A-Z]/g, '');
const keyOf = (pass, salt) => pbkdf2(flatPass(pass), salt, ROUNDS, 32, 'sha256');

function seal(key, plain, aad) {
  const nonce = crypto.randomBytes(NONCE);
  const c = crypto.createCipheriv('aes-256-gcm', key, nonce);
  if (aad) c.setAAD(aad);
  const body = c.update(plain);
  c.final();
  return Buffer.concat([nonce, body, c.getAuthTag()]);  // ブラウザの Web Crypto と同じ並び（印は後ろ）
}
function unseal(key, raw, aad) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, NONCE), { authTagLength: TAG });
  if (aad) d.setAAD(aad);
  d.setAuthTag(raw.subarray(raw.length - TAG));
  return Buffer.concat([d.update(raw.subarray(NONCE, raw.length - TAG)), d.final()]);
}

// ---------------------------------------------------------------- 相談用のファイル
const STYLE = `body{font:16px/1.7 "Yu Gothic UI",Meiryo,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem;color:#1a1a1a;background:#fff}
h1{font-size:1.4rem}h2{font-size:1.1rem;margin:0 0 .3rem}section{border:1px solid #767676;border-radius:8px;padding:1rem;margin:1rem 0}
input{font:inherit;padding:.4rem;width:16rem;max-width:100%;border:1px solid #767676;border-radius:4px}button{font:inherit;padding:.4rem 1rem}
audio{width:100%;margin:.5rem 0}.t{display:inline-block;min-width:9.5rem;color:#555}.on{font-weight:700}.sub{color:#555}.note{white-space:pre-wrap}ul{padding-left:1.2rem}[hidden]{display:none}`;

const TERMS = [
  'AI が挙げたか、本人が手で選んだ候補です。ハラスメントと認定したものではありません。',
  '文字は誤ることがあります。音声が正しい記録です。',
  '声の主は、人が確かめてください。「マイク」は録音した人の側、「PC の音」は相手の側で、誰の声かまでは分かりません。',
  'AI が挙げた候補を処分の材料にする時は、分かる人が音声を聞いて確かめ、相手にも AI を使ったと伝えてください。',
  '作った本人は、このファイルの中身を変えられます。原本は本人の PC にあります。',
];

// 相談先のブラウザで動く。外とは通信しない（CSP でも止める）
const SCRIPT = `'use strict';
const $=(i)=>document.getElementById(i);
const el=(t,c,x)=>{const e=document.createElement(t);if(c)e.className=c;if(x!==undefined)e.textContent=x;return e;};
const b64=(t)=>{const s=atob(t.trim()),u=new Uint8Array(s.length);for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);return u;};
const two=(n)=>String(n).padStart(2,'0');
const clock=(ms)=>{const s=Math.max(0,Math.floor(ms/1000)),h=Math.floor(s/3600);return (h?h+':':'')+two(Math.floor(s/60)%60)+':'+two(s%60);};
const day=(t)=>{const d=new Date(t);return d.getFullYear()+'/'+(d.getMonth()+1)+'/'+d.getDate()+' '+two(d.getHours())+':'+two(d.getMinutes());};
async function open(pass){
  const parts=[...document.querySelectorAll('script.d')].map((s)=>b64(s.textContent));
  const all=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){all.set(p,at);at+=p.length;}
  const raw=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:all.subarray(0,${SALT}),iterations:${ROUNDS}},raw,{name:'AES-GCM',length:256},false,['decrypt']);
  return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:all.subarray(${SALT},${SALT + NONCE})},key,all.subarray(${SALT + NONCE})));
}
function show(u){
  const n=new DataView(u.buffer).getUint32(0,true),v=JSON.parse(new TextDecoder().decode(u.subarray(4,4+n))),box=$('out');
  if(v.of>1)box.append(el('p','sub','全部で '+v.of+' つのファイルの '+v.no+' つ目です。'));
  box.append(el('p','sub',day(v.madeAt)+' に作成'));
  if(v.note){const s=el('section');s.append(el('h2','','本人の一言'),el('div','note',v.note));box.append(s);}
  let at=4+n;
  for(const i of v.items){
    const s=el('section');
    s.append(el('h2','',i.title),el('div','sub','会議の始まり '+day(i.startedAt)),el('div','',(i.by==='ai'?'AI が挙げた候補: '+i.kind:'本人が手で残した所')+'（'+clock(i.atMs)+' ごろ）'));
    s.append(el('div','sub','入っている範囲 '+clock(i.from)+'〜'+clock(i.to)+(i.cut?'（本人が縮めました。元の範囲は '+clock(i.fullFrom)+'〜'+clock(i.fullTo)+'）':'')));
    if(i.bytes){const a=el('audio');a.controls=true;a.src=URL.createObjectURL(new Blob([u.subarray(at,at+i.bytes)],{type:'audio/wav'}));at+=i.bytes;s.append(a,el('div','sub','左がマイク、右が PC の音です。'));}
    else s.append(el('div','','この所の音声はありません。'));
    if(i.bad)s.append(el('div','','開けなかった音声があります。その所は無音です。'));
    for(const l of i.lines){const p=el('div',l.atMs===i.atMs?'on':'');p.append(el('span','t',clock(l.atMs)+(l.src==='mic'?' マイク':l.src==='loopback'?' PC の音':'')),el('span','',l.text));s.append(p);}
    box.append(s);
  }
  $('ask').hidden=true;box.hidden=false;
}
$('ask').addEventListener('submit',async(e)=>{
  e.preventDefault();
  const go=$('go'),msg=$('msg');go.disabled=true;msg.textContent='開いています…';
  let u=null;
  if(!globalThis.crypto||!crypto.subtle)msg.textContent='このブラウザでは開けません。Microsoft Edge か Google Chrome で開いてください。';
  else{try{u=await open($('pass').value.normalize('NFKC').toUpperCase().replace(/[^0-9A-Z]/g,''));}catch(_){msg.textContent='開けませんでした。合い言葉を確かめてください。';}}
  go.disabled=false;
  if(u)show(u);
});`;

const hashOf = (t) => `'sha256-${crypto.createHash('sha256').update(t).digest('base64')}'`;
const CSP = `default-src 'none'; script-src ${hashOf(SCRIPT)}; style-src ${hashOf(STYLE)}; media-src blob:; base-uri 'none'; form-action 'none'`;

/** 1枚に入る分ずつに分ける（items の bytes は、入れる音声の大きさ）。1つだけで上限を超える物があれば null（範囲を縮めてもらう） */
function groupsOf(items, max = FILE_MAX) {
  const out = [];
  let size = 0;
  for (const i of items) {
    if (i.bytes > max) return null;
    if (!out.length || size + i.bytes > max) { out.push([]); size = 0; }
    out[out.length - 1].push(i);
    size += i.bytes;
  }
  return out;
}

/** 1枚の HTML。items は [{ title, startedAt, atMs, by, kind, from, to, fullFrom, fullTo, cut, bad, lines, wav }] */
async function makeHtml({ items, note = '', pass, madeAt, no = 1, of = 1 }) {
  const head = Buffer.from(JSON.stringify({ v: 1, madeAt, note, no, of, items: items.map(({ wav, ...i }) => ({ ...i, bytes: wav ? wav.length : 0 })) }));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  const salt = crypto.randomBytes(SALT);
  const body = Buffer.concat([salt, seal(await keyOf(pass, salt), Buffer.concat([size, head, ...items.map((i) => i.wav).filter(Boolean)]))]);
  const chunks = [];
  for (let at = 0; at < body.length; at += B64_CHUNK) chunks.push(`<script type="text/plain" class="d">${body.toString('base64', at, Math.min(body.length, at + B64_CHUNK))}</script>`);
  return ['<!doctype html>', '<html lang="ja"><head><meta charset="utf-8">', `<meta http-equiv="Content-Security-Policy" content="${CSP}">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer">', '<title>相談用のファイル</title>', `<style>${STYLE}</style></head><body>`,
    '<h1>相談用のファイル</h1>', '<p>NaTsu で作った、音声と文字の記録です。合い言葉は、渡した本人から聞いてください。このファイルは外と通信しません。</p>',
    `<ul>${TERMS.map((t) => `<li>${t}</li>`).join('')}</ul>`,
    '<form id="ask"><label for="pass">合い言葉</label><br><input id="pass" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false"> <button id="go" type="submit">開く</button><p id="msg" role="status"></p></form>',
    '<main id="out" hidden></main>', ...chunks, `<script>${SCRIPT}</script>`, '</body></html>', ''].join('\n');
}

// ---------------------------------------------------------------- PC を替える時のファイル
// 形: 'NHM1' 4・塩 16・（長さ 4・閉じた1件）の並び。1件ごとに「塩と何番目か」を改ざんの照らしに入れ、並べ替え・抜きを見破る。
// 最後の1件は end。無ければ、途中で切れたファイル。
const MOVE = Buffer.from('NHM1');
const RECORD_MAX = 64 * 1024 * 1024;
const placeOf = (salt, n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return Buffer.concat([MOVE, salt, b]); };

/** 書く側。write(buf) は1つずつ待つ。返す put(head, wav) で1件足し、close() で終わりの印を書く */
async function moveWriter({ pass, write }) {
  const salt = crypto.randomBytes(SALT);
  const key = await keyOf(pass, salt);
  let n = 0;
  await write(Buffer.concat([MOVE, salt]));
  const put = async (head, wav = Buffer.alloc(0)) => {
    const h = Buffer.from(JSON.stringify(head));
    const size = Buffer.alloc(4);
    size.writeUInt32LE(h.length);
    const row = seal(key, Buffer.concat([size, h, wav]), placeOf(salt, n));
    n += 1;
    const len = Buffer.alloc(4);
    len.writeUInt32LE(row.length);
    await write(Buffer.concat([len, row]));
  };
  return { put, close: () => put({ t: 'end', n }) };
}

/** 読む側。read(at, len) → Buffer（足りなければ短い）。1件ごとに each(head, wav)。→ { ok } か { ok: false, code: 'not-ours' | 'pass' | 'broken' } */
async function readMove({ pass, read, each }) {
  const head = await read(0, 4 + SALT);
  if (head.length < 4 + SALT || !head.subarray(0, 4).equals(MOVE)) return { ok: false, code: 'not-ours' };
  const salt = head.subarray(4);
  const key = await keyOf(pass, salt);
  let at = 4 + SALT;
  for (let n = 0; ; n += 1) {
    const size = await read(at, 4);
    const len = size.length === 4 ? size.readUInt32LE(0) : 0;
    if (len <= NONCE + TAG || len > RECORD_MAX) return { ok: false, code: 'broken' };
    const raw = await read(at + 4, len);
    if (raw.length < len) return { ok: false, code: 'broken' };
    let row;
    let info;
    try {
      row = unseal(key, raw, placeOf(salt, n));
      info = JSON.parse(row.toString('utf8', 4, 4 + row.readUInt32LE(0)));
    } catch (_) { return { ok: false, code: n ? 'broken' : 'pass' }; }
    if (info.t === 'end') return { ok: info.n === n, code: info.n === n ? '' : 'broken' };
    await each(info, row.subarray(4 + row.readUInt32LE(0)));
    at += 4 + len;
  }
}

module.exports = { makePass, flatPass, makeHtml, groupsOf, moveWriter, readMove, FILE_MAX, TERMS };

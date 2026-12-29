/*
 * actions.js — アクションアイテムから担当者と期限を取り出す
 *
 * LLM は指示した書式（担当: ○○ / 期限: ○○）に必ずしも従わない。
 * 「山田さん - 来週金曜まで」のような自然な書き方に崩れることが多いので、
 * 複数の表記を受け止められるようにしている。
 *
 * 期限は「来週金曜」のような相対表現のまま持っていても絞り込みに使えないため、
 * 会議日を基準に実日付へ正規化する。解釈できないものは raw のまま残し、
 * 推測で誤った日付を入れることはしない。
 */
'use strict';

const HONORIFICS = /(?:さん|サン|様|さま|氏|くん|君|ちゃん|部長|課長|次長|係長|主任|社長|専務|常務|取締役|マネージャー|リーダー)$/;
const WEEKDAYS = { 日: 0, 月: 1, 火: 2, 水: 3, 木: 4, 金: 5, 土: 6 };

function pad(n) { return String(n).padStart(2, '0'); }
function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function endOfMonth(d) { return new Date(d.getFullYear(), d.getMonth() + 1, 0); }

function cleanName(name) {
  let n = String(name || '').trim().replace(/^[@＠]/, '');
  // 「山田さん」→「山田」。役職付きは役職ごと落として姓だけ残す
  let prev;
  do { prev = n; n = n.replace(HONORIFICS, ''); } while (n !== prev && n.length > 0);
  return n.trim();
}

/**
 * 日本語の期限表現を実日付へ。
 * @param {string} raw 「来週金曜」「8/30」「今月末」など
 * @param {Date}   base 会議の日付
 * @returns {{date:string, approx:boolean}} date は 'YYYY-MM-DD'、解釈不能なら ''
 */
function parseDue(raw, base) {
  const s = String(raw || '').trim();
  if (!s) return { date: '', approx: false };
  if (/(未定|なし|特になし|TBD|未設定|随時)/i.test(s)) return { date: '', approx: false };
  const b = base instanceof Date ? new Date(base) : new Date();
  b.setHours(0, 0, 0, 0);

  // 「再来週」「再来月」は「来週」「来月」を文字列として含む。左境界の無い
  // /来週/ で拾うと 1 週間早い日付で確定してしまうので、先に「再来」の有無で
  // 何個先か（1 or 2）を決め、来週系・来月系はそれぞれ nx ぶん進める。
  const nx = /再来/.test(s) ? 2 : 1;

  let m;

  // --- 絶対日付 ---
  // 2026年8月30日 / 2026/8/30
  if ((m = s.match(/(\d{4})\s*[年/\-.]\s*(\d{1,2})\s*[月/\-.]\s*(\d{1,2})/))) {
    return { date: toISO(new Date(+m[1], +m[2] - 1, +m[3])), approx: false };
  }
  // 8月30日 / 8/30 （年が無い＝基準日以降で最も近い年）
  if ((m = s.match(/(\d{1,2})\s*[月/\-]\s*(\d{1,2})\s*日?/))) {
    const mo = +m[1]; const da = +m[2];
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
      let d = new Date(b.getFullYear(), mo - 1, da);
      if (d < b) d = new Date(b.getFullYear() + 1, mo - 1, da);
      return { date: toISO(d), approx: false };
    }
  }
  // 今月10日 / 来月10日 （「来月」だけを見ると日付が捨てられる）
  if ((m = s.match(/(今月|来月|再来月)\s*(\d{1,2})\s*日/))) {
    const off = m[1] === '今月' ? 0 : m[1] === '来月' ? 1 : 2;
    const da = +m[2];
    if (da >= 1 && da <= 31) {
      return { date: toISO(new Date(b.getFullYear(), b.getMonth() + off, da)), approx: false };
    }
  }
  // 30日（今月または来月）
  // 「3日後」「10日間」「3日以内」などの期間表現を月内日付と誤読しないよう除外する
  if ((m = s.match(/^(\d{1,2})\s*日(?!後|間|以内|以降|程度|ほど|ぐらい|くらい)/))) {
    const da = +m[1];
    let d = new Date(b.getFullYear(), b.getMonth(), da);
    if (d < b) d = new Date(b.getFullYear(), b.getMonth() + 1, da);
    return { date: toISO(d), approx: false };
  }

  // --- 相対（日数・週数） ---
  if ((m = s.match(/(\d+)\s*日以内/))) return { date: toISO(addDays(b, +m[1])), approx: false };
  if ((m = s.match(/(\d+)\s*(?:日後|営業日)/))) return { date: toISO(addDays(b, +m[1])), approx: false };
  if ((m = s.match(/(\d+)\s*週間?後/))) return { date: toISO(addDays(b, +m[1] * 7)), approx: false };
  if ((m = s.match(/(\d+)\s*(?:ヶ月|カ月|か月|ケ月)後/))) {
    const d = new Date(b); d.setMonth(d.getMonth() + +m[1]);
    return { date: toISO(d), approx: false };
  }

  if (/本日|今日/.test(s)) return { date: toISO(b), approx: false };
  if (/明日/.test(s)) return { date: toISO(addDays(b, 1)), approx: false };
  if (/明後日/.test(s)) return { date: toISO(addDays(b, 2)), approx: false };

  // --- 曜日指定 ---
  const wd = s.match(/([日月火水木金土])\s*曜/);
  if (wd) {
    const target = WEEKDAYS[wd[1]];
    const cur = b.getDay();
    if (/来週|翌週/.test(s)) {
      // 翌週の該当曜日（週の起点は月曜）
      const toNextMonday = ((8 - cur) % 7) || 7;
      const nextMon = addDays(b, toNextMonday + (nx - 1) * 7);
      const offset = (target === 0 ? 6 : target - 1);
      return { date: toISO(addDays(nextMon, offset)), approx: false };
    }
    // 今週／指定なし: 基準日以降で最も近いその曜日
    let diff = (target - cur + 7) % 7;
    // 同じ曜日なら次の週。ただし「今週◯曜」と明示されている場合は当日を指す
    if (diff === 0 && !/今週|本週/.test(s)) diff = 7;
    return { date: toISO(addDays(b, diff)), approx: false };
  }

  // --- 期間の終わり ---
  // 「来週末」を先に見ること。「週末まで」は「来週末まで」の一部でもあるため、
  // 順序を逆にすると「来週末まで」が今週の金曜になる。
  if (/来週末/.test(s)) {
    const diff = (5 - b.getDay() + 7) % 7;
    return { date: toISO(addDays(b, (diff === 0 ? 0 : diff) + nx * 7)), approx: false };
  }
  if (/(今週中|週内|今週末|週末まで)/.test(s)) {
    const diff = (5 - b.getDay() + 7) % 7; // 直近の金曜
    return { date: toISO(addDays(b, diff === 0 ? 0 : diff)), approx: false };
  }
  // 「9月末」のように月を明示した月末。下の「月末」より先に見ること。
  // 順序を逆にすると 9月末 が『基準日の月の末日』になる。
  if ((m = s.match(/(?:^|[^\d])(\d{1,2})\s*月末/))) {
    const mo = +m[1];
    if (mo >= 1 && mo <= 12) {
      let d = endOfMonth(new Date(b.getFullYear(), mo - 1, 1));
      if (d < b) d = endOfMonth(new Date(b.getFullYear() + 1, mo - 1, 1));
      return { date: toISO(d), approx: false };
    }
  }
  if (/(来月末|翌月末)/.test(s)) {
    return { date: toISO(endOfMonth(new Date(b.getFullYear(), b.getMonth() + nx, 1))), approx: false };
  }
  if (/(今月末|月末)/.test(s)) return { date: toISO(endOfMonth(b)), approx: false };
  if (/(月初|来月初)/.test(s)) return { date: toISO(new Date(b.getFullYear(), b.getMonth() + 1, 1)), approx: true };

  // 「上旬・中旬・下旬」は幅のある表現なので実日付にしない。
  // 下の「来月」「来週」より先に判定すること。順序を逆にすると
  // 「来月中旬」が『来月の同じ日』という無関係な日付になる。
  if (/(上旬|中旬|下旬)/.test(s)) return { date: '', approx: true };

  if (/来月/.test(s)) { const d = new Date(b); d.setMonth(d.getMonth() + nx); return { date: toISO(d), approx: true }; }
  if (/来週/.test(s)) return { date: toISO(addDays(b, nx * 7)), approx: true };
  if (/今週/.test(s)) {
    const diff = (5 - b.getDay() + 7) % 7;
    return { date: toISO(addDays(b, diff === 0 ? 0 : diff)), approx: true };
  }

  return { date: '', approx: false };
}

/**
 * アクションアイテム1行から担当・期限・本文を切り出す。
 * @param {string} text
 * @param {Date} base 会議の日付（相対期限の基準）
 */
function parseAction(text, base) {
  let body = String(text || '').trim();
  let assignee = '';
  let dueRaw = '';
  let m;

  // (1) 括弧つきの定型: （担当: 山田 / 期限: 来週金曜）
  //     値は「次のキーの直前」までとする。こうしないと「8/30」がスラッシュで切れる。
  const KEY = '(?:担当者?|期限|締切|〆切|assignee|due)';
  const paren = body.match(/[（(]([^）)]*(?:担当|期限|担当者|締切|〆切)[^）)]*)[）)]\s*$/);
  if (paren) {
    const inner = paren[1];
    const grab = (keys) => {
      const re = new RegExp(`(?:${keys})\\s*[:：]\\s*(.+?)(?=\\s*[/｜|,、]?\\s*${KEY}\\s*[:：]|$)`, 'i');
      const g = inner.match(re);
      return g ? g[1].replace(/[\s/｜|,、]+$/, '').trim() : '';
    };
    assignee = grab('担当者?|assignee');
    dueRaw = grab('期限|締切|〆切|due');
    if (assignee || dueRaw) body = body.slice(0, paren.index).trim();
  }

  // モデルは「（担当なし）」「（担当: なし / 期限: 未定）」とも書いてくる。
  // 「なし」は情報ゼロなので本文から落とすだけにする（推測で埋めない）。
  body = body.replace(/[（(]\s*(?:担当|期限)[^）)]{0,14}[）)]\s*$/,
    (mm) => (/なし|無し|未定|不明|TBD/i.test(mm) ? '' : mm)).trim();
  const isNone = (v) => /^(?:なし|無し|未定|不明|TBD|-|－)$/i.test(String(v).trim());
  if (isNone(assignee)) assignee = '';
  if (isNone(dueRaw)) dueRaw = '';

  // (2) 括弧なしの定型: 担当: 山田 期限: 8/30
  if (!assignee && (m = body.match(/(?:担当者?)\s*[:：]\s*([^\s/,、|）)]+)/))) {
    assignee = m[1].trim(); body = body.replace(m[0], ' ').trim();
  }
  if (!dueRaw && (m = body.match(/(?:期限|締切|〆切)\s*[:：]\s*([^\s,、|）)]+)/))) {
    dueRaw = m[1].trim(); body = body.replace(m[0], ' ').trim();
  }

  // (3) @メンション形式
  if (!assignee && (m = body.match(/[@＠]\s*([^\s、,/|]+)/))) {
    assignee = m[1].trim(); body = body.replace(m[0], ' ').trim();
  }

  // (4) 自然文からの推定: 「山田さんが〜」「山田さんは〜」「山田さんに依頼」
  //     名前の文字にひらがなを含めない。姓の直前はたいてい助詞なので、含めると
  //     最左貪欲が「今週中に山田」を担当者にしてしまう。長音符「ー」（ジョーンズ）や
  //     異体字「﨑」（U+FA11、[一-龥] の外）を落とさないよう Unicode 文字集合で受ける。
  if (!assignee && (m = body.match(/([\p{scx=Han}\p{scx=Katakana}A-Za-z々]{1,8}(?:さん|氏|様|部長|課長|主任))\s*(?:が|は|に|へ)/u))) {
    assignee = m[1];
  }
  // (4b) 漢字・カタカナで取れなかったときだけ、ひらがな表記の名前を許す（「たなかさんが」）。
  //      文字起こしは聞き慣れない姓や下の名前をひらがなで出すことがある。
  //      行頭・句読点・空白の直後だけから取る。助詞と名前の境目はひらがな同士では
  //      決められない（「今週中にたなか」→「にたなか」）ので、曖昧な位置では取らない。
  if (!assignee && (m = body.match(/(?:^|[、。，,\s「」（）()])([ぁ-ん]{2,5}(?:さん|氏|様|部長|課長|主任))\s*(?:が|は|に|へ)/))) {
    assignee = m[1];
  }

  // (5) 自然文からの期限推定: 「来週金曜までに」「8/30まで」
  //     「再来週」「再来月」は「来週」「来月」より前に並べる。後ろに置くと
  //     最左一致で「来月末」が取れ、dueRaw の原文から「再」が落ちる。
  if (!dueRaw && (m = body.match(/((?:今日|本日|明日|明後日|今週|再来週|来週|今月|再来月|来月|\d{1,2}\s*[月/]\s*\d{1,2}日?|\d{1,2}日|\d+\s*(?:日|週間?|ヶ月)後)(?:末|中)?(?:[日月火水木金土]曜日?)?)\s*(?:まで|迄)/))) {
    dueRaw = m[1].trim();
  }
  // 「まで／迄／中に」を必須にする。無くても拾うと「月末処理の手順を作る」や
  // 「先月末の請求書を確認する」に期限が付いてしまう。
  // (5) の推定も「まで」を必須にしており、そちらと揃える。
  if (!dueRaw && (m = body.match(/(?<![先前昨])(\d{1,2}\s*月末|(?:今|再来|来)?[週月]末|週内)\s*(?:まで|迄|中に)/))) {
    dueRaw = m[1].trim();
  }

  // 値を抜いたあとに「（ / ）」のような殻が残ることがあるので畳む
  body = body.replace(/[（(][\s/｜|,、]*[）)]/g, ' ')
    .replace(/\s{2,}/g, ' ').replace(/^[-–—・\s]+/, '').trim();
  const parsed = parseDue(dueRaw, base);

  return {
    text: body,
    assignee: cleanName(assignee),
    dueRaw,
    due: parsed.date,
    dueApprox: parsed.approx,
  };
}

/**
 * ブロック配列の todo に担当・期限を付与する（破壊的）。
 */
function enrichActionBlocks(blocks, base) {
  let withAssignee = 0; let withDue = 0; let total = 0;
  for (const b of blocks) {
    if (b.type !== 'todo' || !b.text) continue;
    total++;
    const p = parseAction(b.text, base);
    b.text = p.text || b.text;
    b.assignee = p.assignee;
    b.dueRaw = p.dueRaw;
    b.due = p.due;
    b.dueApprox = p.dueApprox;
    if (p.assignee) withAssignee++;
    if (p.due) withDue++;
  }
  return { total, withAssignee, withDue };
}

// ---------------------------------------------------------------- 担当・期限の裏付け
// 要約のモデル（手元の 3B など）は、指示に反して文字起こしに無い担当・期限を書くことがある
// （実機: 発言に無い担当と期限が付き、画面に担当と期限の札が出た）。担当・期限は
// 推測で埋めないので、文字起こしとメモに出てこないものは外す。本文（何をするか）は残し、
// その裏付けは出典の照合（「根拠なし」の札）に任せる。

// 漢数字（月・日・週・か月の直前だけ）を算用数字に。whisper は「二十三日」「一週間」と書くことがある。
// 前に別の漢数字があるもの（「二三日」= 2〜3 日）は変えない。名前（五十嵐・一ノ瀬）は両辺とも同じに変わるので害は無い
const KNUM = { 〇: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function kanjiNum(k) {
  const i = k.indexOf('十');
  if (i < 0) return KNUM[k];
  return (i === 0 ? 1 : KNUM[k[i - 1]]) * 10 + (i === k.length - 1 ? 0 : KNUM[k[i + 1]]);
}

// 比べる前にそろえる: 全角英数を半角に、漢数字の日付を算用数字に、空白を除く。
// 数字と数字の間の空白は区切りとして残す（「10/23 17:00」が「10/2317:00」になって日付が読めなくならないように）
const fold = (s) => String(s || '').normalize('NFKC')
  .replace(/(?<![〇一二三四五六七八九十百])(?:[〇一二三四五六七八九]?十[一二三四五六七八九]?|[〇一二三四五六七八九])(?=[月日週]|[かヶカケ]月)/g,
    (m) => String(kanjiNum(m)))
  .replace(/(\d)\s+(?=\d)/g, '$1|')
  .replace(/\s+/g, '');

// 期限の言い方のうち、言い換えても残る芯（長いものから先に見る）。同じ組の言い方は、どれで書かれていても通す
const DUE_WORDS = [['再来週'], ['今週末'], ['来週末'], ['今週'], ['来週'], ['週明け'], ['今月末'], ['来月末'], ['月末'],
  ['今月'], ['来月'], ['明後日', 'あさって'], ['明日', 'あした'], ['本日', '今日'], ['年内'], ['年度末'], ['期末'],
  ['月内'], ['週内'], ['月初'], ['次回', '次の会議', '次の定例', '次のミーティング']];

// 期限の文字列から、文字起こしと突き合わせる芯を取り出す。
// 返り値の要素は「どれか一つでも source にあれば足りる言い方」の配列
function dueAnchors(raw) {
  let s = fold(raw);
  const out = [];
  // 年: 会議の日付はモデルに渡していないので、書かれた年は発言にあるときだけ通す（「2023年10月23日」の作り話を外す）
  s = s.replace(/(?<!\d)(\d{4})(?:年(?!度)|(?=\/\d))\/?/g, (_m, y) => { out.push([`${y}年`, `${y}/`, `${y}-`]); return ' '; });
  // 月日: 「10/23」「10月23日」はどちらの書き方でも通す
  s = s.replace(/(?<!\d)(\d{1,2})(?:\/|月)(\d{1,2})(?!\d)日?/g, (_m, mo, d) => {
    out.push([`${Number(mo)}月${Number(d)}日`, `${Number(mo)}/${Number(d)}`]);
    return ' ';
  });
  // 月末: 「11月末」は月ごと照らす（「月末」だけを芯にすると、別の月の月末で通ってしまう）
  s = s.replace(/(?<!\d)(\d{1,2})月末/g, (_m, mo) => { out.push([`${Number(mo)}月末`]); return ' '; });
  // 日だけ: 「23日」
  s = s.replace(/(?<!\d)(\d{1,2})日/g, (_m, d) => { out.push([`${Number(d)}日`]); return ' '; });
  // 曜日: 「金曜」「金曜日」
  s = s.replace(/([月火水木金土日])曜日?/g, (_m, w) => { out.push([`${w}曜`]); return ' '; });
  for (const group of DUE_WORDS) {
    for (const w of group) {
      if (s.includes(w)) { out.push(group); s = s.split(w).join(' '); break; }
    }
  }
  return out;
}

// 芯が source にあるか。数字で始まる・終わる芯は、前後に数字が続かないところだけを数える
// （作り話の「3日」が、発言の「23日」で通らないように）
const escRe = (a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function anchorFound(src, a) {
  const f = fold(a);
  return new RegExp(`${/^\d/.test(f) ? '(?<!\\d)' : ''}${escRe(f)}${/\d$/.test(f) ? '(?!\\d)' : ''}`).test(src);
}

// 期限が文字起こし（とメモ）で裏付けられるか。芯が取れない言い方は、そのままの文字列で探す。
// 「月末まで」「週末まで」は、今月末・今週末と同じ日になる（parseDue）ので、そう読み替えて照らす
function dueGrounded(raw, source) {
  const src = fold(source)
    .replace(/(?<![今来先翌前毎\d])月末/g, '今月末')
    .replace(/(?<![今来先翌前毎])週末/g, '今週末');
  const anchors = dueAnchors(raw);
  if (!anchors.length) return src.includes(fold(raw));
  return anchors.every((alts) => alts.some((a) => anchorFound(src, a)));
}

// 担当（敬称を外した名前）が文字起こし（とメモ）に出てくるか。
// 「山田、佐藤」「山田・佐藤」のような複数の担当は、一人ずつ照らして全員が出てくれば通す
// （「と」では割らない。「さとう」のような名前が割れる）
function assigneeGrounded(name, source) {
  const src = fold(source);
  const parts = String(name || '').split(/[、,，・/／&＆]+/).map((p) => fold(cleanName(p))).filter(Boolean);
  return parts.length > 0 && parts.every((n) => src.includes(n));
}

/**
 * todo の担当・期限のうち、source（文字起こし＋メモ）に出てこないものを外す（破壊的）。
 * who は出席者の氏名（担当だけの裏付けになる。期限には使わない）。
 * enrichActionBlocks の後に呼ぶ。返り値は外した数と、外した後の数え直し
 * （enrichActionBlocks の返り値と同じ形。actionStat に使う）。
 */
function groundActionFields(blocks, source, who = '') {
  let droppedAssignee = 0; let droppedDue = 0;
  let withAssignee = 0; let withDue = 0; let total = 0;
  for (const b of blocks) {
    if (b.type !== 'todo') continue;
    if (b.assignee && !assigneeGrounded(b.assignee, who ? `${source}\n${who}` : source)) { b.assignee = ''; droppedAssignee++; }
    if ((b.dueRaw || b.due) && !dueGrounded(b.dueRaw || '', source)) {
      b.dueRaw = ''; b.due = ''; b.dueApprox = false; droppedDue++;
    }
    if (!b.text) continue;
    total++;
    if (b.assignee) withAssignee++;
    if (b.due) withDue++;
  }
  return { droppedAssignee, droppedDue, stat: { total, withAssignee, withDue } };
}

module.exports = { parseAction, parseDue, cleanName, enrichActionBlocks, dueAnchors, dueGrounded, assigneeGrounded, groundActionFields };

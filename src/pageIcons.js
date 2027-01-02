'use strict';
// ページのアイコン（0.17.0 IG-1。計画 docs/plans/2026-11-13-170.md の決めたこと 1・2・10・26 と付録の表）。純粋な部品で、画面にも写す。
// 値の形は 'ic:<名前>'（色なし）か 'ic:<名前>:<色>'。出どころは値に入れず、この表に持つ。
// 名前（n）とよみ（y）は NaTsu が書いたもの（持ち主が 2026-11-14 に IQ13 で承認した付録の表のまま）。絵は tools/page-icons.js が
// assets/page-icons/ の元の SVG から src/pageIconPaths.js に書く（手で直さない）。
// 絵の差し替え・色・会議の種類のアイコンは計画 docs/plans/2026-12-26-icon-color.md。
// 画面は部品を読めないので、app.html に写す（pageIconView。test/stage170.icons.lib.test.js が字と答えを照らす。写しでは E が emojiView）

const E = require('./emojiDict.js');

// 選びの窓の分類（並びはこの順。10 個目の「矢印と操作」は IQ4 の答えで足した）
const ICON_CATS = Object.freeze([
  { key: 'doc', label: '書類と仕事' },
  { key: 'people', label: '人と会議' },
  { key: 'time', label: '予定と時間' },
  { key: 'chart', label: 'グラフと分析' },
  { key: 'money', label: 'お金と買い物' },
  { key: 'sign', label: '知らせと印' },
  { key: 'tool', label: '道具と機器' },
  { key: 'place', label: '場所と移動' },
  { key: 'life', label: '自然と暮らし' },
  { key: 'arrow', label: '矢印と操作' },
].map((c) => Object.freeze(c)));

// 線の絵（187。Lucide の絵。assets/page-icons/lucide/<Lucide の名前>.svg）。1行は「名前 Lucide の名前 日本語の名前 よみ」。並びはこの順のまま窓に出す。
// 名前は 0.17.0 のまま（ページに保存した値を書き替えないため。前はデジタル庁の絵と Material Symbols の名前だった）
const ICONS = {
  doc: `
certification_with_seal file-text 書類 しょるい
application file-check チェックした書類 ちぇっくしたしょるい
documents folder フォルダ ふぉるだ
fillable_card square-pen 記入 きにゅう
invoice receipt-japanese-yen 請求書 せいきゅうしょ
work briefcase 仕事 しごと
laws gavel きまり きまり
stamp stamp はんこ はんこ
certification id-card 名札 なふだ
e_application file-up 電子申請 でんししんせい
seal_certificate file-badge 証明書 しょうめいしょ
privacy_protection file-lock 個人情報 こじんじょうほう
draft file 白紙 はくし
article newspaper 記事 きじ
note_stack files メモの束 めものたば
sticky_note_2 sticky-note 付せん ふせん
edit_note notebook-pen 書き込み かきこみ
checklist list-checks やること やること
task_alt circle-check-big 済み すみ
assignment clipboard-list 課題 かだい
inventory_2 box 箱 はこ
table_chart table 表 ひょう
database database データベース でーたべーす
view_kanban square-kanban かんばん かんばん
format_list_bulleted list 箇条書き かじょうがき
summarize clipboard-check まとめ まとめ
menu_book book-open 開いた本 ひらいたほん
book book 本 ほん
bookmark bookmark しおり しおり
label tag 札 ふだ
sell tags 値札 ねふだ
push_pin pin 画びょう がびょう
attach_file paperclip クリップ くりっぷ
link link リンク りんく
translate languages 翻訳 ほんやく
dashboard layout-dashboard ダッシュボード だっしゅぼーど
category shapes 分類 ぶんるい
widgets blocks 部品 ぶひん
extension puzzle 拡張 かくちょう
work_history briefcase-business 職歴 しょくれき
home_work house-wifi 在宅勤務 ざいたくきんむ
quiz message-circle-question-mark 問題 もんだい
feedback message-square-warning ご意見 ごいけん
`,
  people: `
me user 人 ひと
family persons-holding-hands 人たち ひとたち
specialist graduation-cap 学ぶ人 まなぶひと
child baby 子ども こども
mother_and_child house-heart 親子 おやこ
fast_track person-running 急ぐ人 いそぐひと
mic mic マイク まいく
record_voice_over speech 話す人 はなすひと
groups users-round 集まり あつまり
group users 二人 ふたり
diversity_3 users-round-collaboration チーム ちーむ
handshake handshake 握手 あくしゅ
forum messages-square 話し合い はなしあい
chat message-square 吹き出し ふきだし
co_present presentation 発表 はっぴょう
school school 学校 がっこう
support_agent headset 窓口 まどぐち
badge id-card-lanyard 社員証 しゃいんしょう
waving_hand hand 手を振る てをふる
psychology brain 考える かんがえる
`,
  time: `
history history 履歴 りれき
calendar_month calendar-days カレンダー かれんだー
event calendar 予定 よてい
event_repeat calendar-sync 繰り返しの予定 くりかえしのよてい
today calendar-check 今日 きょう
date_range calendar-range 期間 きかん
schedule clock 時計 とけい
alarm alarm-clock 目覚まし めざまし
timer timer タイマー たいまー
hourglass_empty hourglass 砂時計 すなどけい
`,
  chart: `
bar_chart chart-column 棒グラフ ぼうぐらふ
pie_chart chart-pie 円グラフ えんぐらふ
trending_up trending-up 上向き うわむき
monitoring chart-line 推移 すいい
analytics file-chart-column 分析 ぶんせき
query_stats scan-search 調べる しらべる
insights waypoints 気づき きづき
science flask-conical 実験 じっけん
`,
  money: `
money japanese-yen お金 おかね
bank_account wallet-cards 口座 こうざ
income hand-coins 収入 しゅうにゅう
expenditure wallet 支出 ししゅつ
tax percent 税金 ぜいきん
pension coins 年金 ねんきん
payments banknote 支払い しはらい
receipt_long receipt-text レシート れしーと
shopping_cart shopping-cart 買い物かご かいものかご
storefront store お店 おみせ
account_balance landmark 銀行 ぎんこう
savings piggy-bank 貯金 ちょきん
credit_card credit-card カード かーど
calculate calculator 電卓 でんたく
`,
  sign: `
attention circle-alert 注意 ちゅうい
complete circle-check 完了 かんりょう
help circle-question-mark はてな はてな
information info お知らせ おしらせ
notification bell ベル べる
public_offering flag 旗 はた
health heart ハート はーと
authentication shield-check 守り まもり
password lock パスワード ぱすわーど
transactions arrow-left-right やりとり やりとり
star star 星 ほし
thumb_up thumbs-up いいね いいね
verified badge-check 確認済み かくにんずみ
new_releases badge-alert 新着 しんちゃく
emoji_events trophy トロフィー とろふぃー
celebration party-popper お祝い おいわい
campaign megaphone 告知 こくち
flag_circle flag-triangle-right 目標 もくひょう
target target 的 まと
lightbulb lightbulb 電球 でんきゅう
tips_and_updates sparkle ひらめき ひらめき
auto_awesome sparkles きらめき きらめき
rocket_launch rocket ロケット ろけっと
bolt zap いなずま いなずま
key key-round 鍵 かぎ
`,
  tool: `
personal_computer monitor パソコン ぱそこん
smartphone smartphone スマホ すまほ
printer printer プリンター ぷりんたー
inbox mail メール めーる
code_reader qr-code 二次元コード にじげんこーど
mailing mailbox 郵便受け ゆうびんうけ
laptop_windows laptop ノートパソコン のーとぱそこん
call phone 電話 でんわ
videocam video ビデオ びでお
headphones headphones ヘッドホン へっどほん
photo_camera camera カメラ かめら
send send 送る おくる
inbox_text inbox 受信箱 じゅしんばこ
image image 画像 がぞう
movie clapperboard 映画 えいが
music_note music 音符 おんぷ
code code コード こーど
terminal square-terminal 端末 たんまつ
bug_report bug 不具合 ふぐあい
build wrench 工具 こうぐ
construction construction 工事 こうじ
design_services pencil-ruler デザイン でざいん
palette palette パレット ぱれっと
brush brush 筆 ふで
`,
  place: `
house house 家 いえ
itinerary plane 飛行機 ひこうき
municipality building 役所 やくしょ
arrival plane-landing 到着 とうちゃく
departure plane-takeoff 出発 しゅっぱつ
luggage luggage 荷物 にもつ
apartment hotel ビル びる
corporate_fare building-2 会社 かいしゃ
meeting_room door-open 会議室 かいぎしつ
location_on map-pin 場所 ばしょ
map map 地図 ちず
public earth 地球 ちきゅう
language globe 言語 げんご
directions_car car 車 くるま
train train-front 電車 でんしゃ
directions_bus bus バス ばす
directions_walk person-walking 歩く あるく
restaurant utensils 食事 しょくじ
coffee coffee コーヒー こーひー
local_hospital hospital 病院 びょういん
`,
  life: `
immunization syringe 予防接種 よぼうせっしゅ
medicine pill 薬 くすり
eco leaf 葉 は
park tree-pine 木 き
local_florist flower 花 はな
pets paw-print 足あと あしあと
sunny sun 晴れ はれ
cloud cloud 雲 くも
water_drop droplet しずく しずく
recycling recycle リサイクル りさいくる
sports_soccer goal サッカー さっかー
fitness_center dumbbell 運動 うんどう
`,
  arrow: `
add plus 足す たす
arrow_up chevron-up 上向きの矢印 うわむきのやじるし
arrow_down chevron-down 下向きの矢印 したむきのやじるし
arrow_left chevron-left 左向きの矢印 ひだりむきのやじるし
arrow_right chevron-right 右向きの矢印 みぎむきのやじるし
copy copy 写し うつし
download download ダウンロード だうんろーど
menu menu メニュー めにゅー
new_window external-link 新しい窓 あたらしいまど
search search 虫めがね むしめがね
update refresh-cw 更新 こうしん
`,
};

// 画面の飾りだけに使う絵（選びの窓に出さない・ページのアイコンにできない: 決めたこと 23・26）。名前とよみは持たない（読み上げに出さない飾り）
const UI_ONLY = Object.freeze({ settings: 'settings', delete: 'trash-2', library_books: 'library',
  block_text: 'type', block_numbered: 'list-ordered', block_todo: 'square-check', block_toggle: 'list-collapse', block_quote: 'text-quote', block_divider: 'minus' });

const rowsOf = (text) => String(text || '').trim().split('\n').filter(Boolean).map((line) => line.trim().split(/\s+/));
// [{ id, src, file, cat, n, y, en, ui? }]（窓の並びの順。src は出どころ、file は元の絵の Lucide の名前）
const ICON_LIST = Object.freeze((() => {
  const out = [];
  const add = (cat, id, file, n, y, ui) => out.push(Object.freeze({ id, src: 'lucide', file, cat, n, y, en: id.replace(/_/g, ' '), ...(ui ? { ui: true } : {}) }));
  for (const c of ICON_CATS) for (const [id, file, n, y] of rowsOf(ICONS[c.key])) add(c.key, id, file, n, y);
  for (const [id, file] of Object.entries(UI_ONLY)) add(null, id, file, '', '', true);
  return out;
})());

// アイコンの色（窓の丸の並び。先頭は色なし）。画面の色は app.html の --ic-<鍵>（明暗で別の値）。色なしの値は 'ic:<名前>'、色付きは 'ic:<名前>:<鍵>'
const ICON_COLORS = Object.freeze([
  { key: '', label: '色なし' },
  { key: 'gray', label: '灰' },
  { key: 'red', label: '赤' },
  { key: 'orange', label: 'オレンジ' },
  { key: 'yellow', label: '黄' },
  { key: 'green', label: '緑' },
  { key: 'teal', label: '青緑' },
  { key: 'blue', label: '青' },
  { key: 'purple', label: '紫' },
  { key: 'pink', label: 'ピンク' },
].map((c) => Object.freeze(c)));

// 名前 → 表の行（持ち物の名前の無い凍った入れ物を Object.hasOwn で引く: ic:__proto__・ic:constructor を通さない。決めたこと 12）
const BY_ID = Object.freeze(Object.assign(Object.create(null), Object.fromEntries(ICON_LIST.map((x) => [x.id, x]))));
const ICON_RE = /^ic:([a-z0-9_]{1,40})(?::([a-z]{1,10}))?$/;
// 値を名前と色に分ける1か所 → { row: 表の行, color: 色の鍵（色なしは ''） } か null（表に無い名前・知らない色・飾りだけの絵に色）
const partsOf = (v) => {
  const m = typeof v === 'string' ? ICON_RE.exec(v) : null;
  if (!m || !Object.hasOwn(BY_ID, m[1])) return null;
  const row = BY_ID[m[1]];
  const color = m[2] || '';
  if (m[2] !== undefined && (row.ui || !ICON_COLORS.some((c) => c.key === color))) return null;
  return { row, color };
};
const rowOf = (v) => { const p = partsOf(v); return p ? p.row : null; };

// 'ic:' ＋ 名前（英小文字・数字・_ の 1〜40 字）＋ あれば ':' と色の鍵で、表にある絵か（画面の飾りの絵も真）
function isIconId(v) {
  return rowOf(v) !== null;
}

// 値の名前と色 → { base: 'ic:<名前>', id, color } か null（絵文字と、表に無い値）
function iconParts(v) {
  const p = partsOf(v);
  return p ? { base: `ic:${p.row.id}`, id: p.row.id, color: p.color } : null;
}

// 色の無い絵の値に色を付けた値（色の鍵が '' なら絵の値のまま）
function withColor(base, color) {
  return color ? `${base}:${color}` : base;
}

// ページのアイコンにできる値か: 辞書の絵文字ちょうど1つ、か、表にある絵（画面の飾りだけの絵は除く）
function isPageIconValue(v) {
  if (E.isPageIcon(v)) return true;
  const x = rowOf(v);
  return x !== null && !x.ui;
}

// 既定のアイコン（決めたこと 3。IQ2: 議事録はマイク・白紙のページとデータベースの行のページは書類・データベースは表）
const DEFAULT_ICON = Object.freeze({ meeting: 'ic:mic', blank: 'ic:certification_with_seal', database: 'ic:table_chart' });

// 会議の種類のアイコン（持ち主が 2026-12-26 に見本で選んだ組み合わせ）。鍵は meetingType.SELECTABLE とちょうど同じ
const TYPE_ICON = Object.freeze({
  sales: 'ic:forum:red',
  standup: 'ic:event_repeat:teal',
  present: 'ic:co_present:orange',
  review: 'ic:bar_chart:blue',
  interview: 'ic:me:purple',
  oneonone: 'ic:diversity_3:pink',
  brainstorm: 'ic:record_voice_over:yellow',
});

// 選んでいないときのアイコン。議事録は、手で選んだ種類（iconType。meetingType.pickedType の答え）があればその絵
function defaultIconOf(entry) {
  const e = entry && typeof entry === 'object' ? entry : {};
  if (e.kind === 'row' || e.kind === 'blank') return DEFAULT_ICON.blank;
  if (e.kind === 'database') return DEFAULT_ICON.database;
  return typeof e.iconType === 'string' && Object.hasOwn(TYPE_ICON, e.iconType) ? TYPE_ICON[e.iconType] : DEFAULT_ICON.meeting;
}

// 一覧の1行（か、ページ）のアイコンの値: データベースの行のページはいつも書類（アイコンは選べない: 0.16.0 の R92）。選んだ値がページのアイコンに
// できる値ならそれ、無ければ（'' も、表に無い ic: も、形の悪い値も。値は書き替えない: 決めたこと 4・5）kind の既定
function pageIconOf(entry) {
  const e = entry && typeof entry === 'object' ? entry : {};
  return e.kind !== 'row' && isPageIconValue(e.icon) ? e.icon : defaultIconOf(e);
}

// 名前（寄せた字）・よみ・元の英語の名前（_ を空白にした物を寄せた字）で探す → ['ic:<名前>']（前方一致が先・どちらも表の順。空の語は []。
// 画面の飾りだけの絵と絵文字は混ぜない。語は正規表現や文法として扱わない: 決めたこと 14）
const FOLDED = ICON_LIST.filter((x) => !x.ui).map((x) => ({ v: `ic:${x.id}`, keys: [E.fold(x.n), x.y, E.fold(x.en)] }));
function findIcons(q) {
  const k = E.fold(q);
  if (!k) return [];
  const head = [];
  const part = [];
  for (const x of FOLDED) {
    if (x.keys.some((s) => s.startsWith(k))) head.push(x.v);
    else if (x.keys.some((s) => s.includes(k))) part.push(x.v);
  }
  return [...head, ...part];
}

// 値の日本語の名前（ボタンの aria-label と title。決めたこと 18）。アイコンは表の名前・絵文字は辞書の名前・どちらでもなければ ''
const EMOJI_NAME = new Map(E.EMOJI.map((x) => [x.e, x.n]));
function iconNameOf(v) {
  const x = rowOf(v);
  if (x) return x.n;
  return E.isPageIcon(v) ? EMOJI_NAME.get(v) : '';
}

module.exports = { ICON_CATS, ICON_LIST, ICON_COLORS, DEFAULT_ICON, TYPE_ICON, iconParts, withColor, defaultIconOf, isIconId, isPageIconValue, pageIconOf, findIcons, iconNameOf };

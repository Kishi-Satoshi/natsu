'use strict';
// 公開する文と、このリポジトリに書かない名前（ほかの会社の製品・社名）の確かめ。名前そのものは書かず、英字の語の SHA-256 で照らす
const crypto = require('node:crypto');
const PRODUCTS = new Set(['31f61ed3e6e210c5', 'c33f0d7eef6153bb', '143ea17f6a47a30b']);
const COMPANY = new Set(['f55bb08429692063']);
const ACCOUNT = new Set(['ff4bbd508ab5c4a5']);
const seen = new Map();
const hash = (w) => { let h = seen.get(w); if (!h) { h = crypto.createHash('sha256').update(w).digest('hex').slice(0, 16); seen.set(w, h); } return h; };
const words = (t) => new Set(String(t).toLowerCase().match(/[a-z]+/g) || []);
const hit = (set) => (t) => [...words(t)].some((w) => set.has(hash(w)));
// 見張りが働くことを確かめる見本（字を逆に並べて置く）
const SAMPLE_COMPANY = [...'navhcet'].reverse().join('');
module.exports = { productNames: hit(PRODUCTS), companyName: hit(COMPANY), accountName: hit(ACCOUNT), SAMPLE_COMPANY };

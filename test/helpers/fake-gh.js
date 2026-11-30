'use strict';
// 偽の gh（0.19.0 DS-2・DS-3 の流れの場面のテスト。test/stage190.flow.test.js）。
// 本物の GitHub の代わりに、FAKE_GH_STATE の JSON に2つのリポジトリ（ソースと配る側）のリリース・札・枝を持つ。
// 鍵（GH_TOKEN）は FAKE_GH_STATE の tokens で引く: { 鍵: { write: [書けるリポジトリ], expired: true|false } }。
//   書けるリポジトリでは下書きも見える（本物も、push の権限が無いと下書きは見えない）。ほかのリポジトリは公開済みだけを読める。
// 流れが使う形だけを持つ:
//   gh api [-i] [-X 方法] [--paginate] [-f k=v]... [--jq 式] <道>
//   gh release create|edit|upload|download|view <札> --repo <リポジトリ> …
// 呼ばれた書き込みは state.log に積む（テストが「何も書かなかった」を見る）。--jq は本物の jq -r に渡す。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const STATE = process.env.FAKE_GH_STATE;
const st = JSON.parse(fs.readFileSync(STATE, 'utf8'));
const save = () => fs.writeFileSync(STATE, JSON.stringify(st, null, 1));
const tok = process.env.GH_TOKEN || '';
const who = st.tokens[tok] || { write: [] };
// 鍵の無い要求は、作業機の IP ごとの上限（1 時間 60 回）に当たっている場面にできる（anonLimited。latest の確かめは github.token で読む: CR8）
if (!tok && st.anonLimited) { process.stderr.write('gh: API rate limit exceeded (HTTP 403)\n'); process.exit(1); }

function die(code, msg) {
  const words = { 401: 'Bad credentials', 403: 'Forbidden', 404: 'Not Found', 422: 'Validation Failed' }[code] || 'Error';
  process.stderr.write(`gh: ${msg || words} (HTTP ${code})\n`);
  save();
  process.exit(1);
}
function repoOf(name) { const r = st.repos[name]; if (!r) die(404); return r; }
const canWrite = (name) => !who.expired && who.write.includes(name);
function visible(name) { const r = repoOf(name); return r.releases.filter((x) => !x.draft || canWrite(name)); }
function findRel(name, tag) { return visible(name).find((x) => x.tag_name === tag); }
function needWrite(name) { if (who.expired) die(401); if (!canWrite(name)) die(403, 'Resource not accessible by personal access token'); }
function log(what) { st.log.push({ token: tok, ...what }); }
function jsonOut(obj, jq) {
  const text = JSON.stringify(obj);
  if (!jq) { process.stdout.write(`${text}\n`); return; }
  process.stdout.write(execFileSync('jq', ['-r', '-c', jq], { input: text, encoding: 'utf8' }));   // gh の --jq も、文字はそのまま・ほかは1行の JSON
}
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function addAsset(repo, rel, file, clobber) {
  const name = path.basename(file);
  const r = st.repos[repo];
  if (!rel.draft && r.immutable) die(422, 'Cannot upload assets to an immutable release');
  const at = rel.assets.findIndex((a) => a.name === name);
  if (at >= 0 && !clobber) die(422, `asset ${name} already exists`);
  const buf = fs.readFileSync(file);
  const id = crypto.randomBytes(6).toString('hex');
  const keep = path.join(path.dirname(STATE), 'blobs', id);
  fs.mkdirSync(path.dirname(keep), { recursive: true });
  fs.writeFileSync(keep, buf);
  const a = { name, size: buf.length, digest: st.noDigest ? null : `sha256:${sha256(buf)}`, blob: keep };
  if (at >= 0) rel.assets[at] = a; else rel.assets.push(a);
  log({ op: 'upload', repo, tag: rel.tag_name, name });
}
function latestOf(name) {
  const r = repoOf(name);
  const pub = r.releases.filter((x) => !x.draft && !x.prerelease);
  return pub.find((x) => x.tag_name === r.latest) || null;
}
function publicRel(x) {
  return { tag_name: x.tag_name, draft: x.draft, prerelease: x.prerelease, name: x.name, target_commitish: x.target_commitish, body: x.body,
    assets: x.assets.map((a) => ({ name: a.name, size: a.size, digest: a.digest })) };
}
function setTagRef(repo, tag, sha) { const r = st.repos[repo]; if (!r.refs[`tags/${tag}`]) r.refs[`tags/${tag}`] = { type: 'commit', sha }; }

// ---------------------------------------------------------------- gh api
function api(args) {
  let method = 'GET'; let jq = null; let include = false; const fields = {}; let p = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-X') method = args[++i];
    else if (a === '--jq') jq = args[++i];
    else if (a === '-i') include = true;
    else if (a === '--paginate') { /* 1 ページで足りる */ }
    else if (a === '-f') { const kv = args[++i]; const k = kv.indexOf('='); fields[kv.slice(0, k)] = kv.slice(k + 1); }
    else if (a === '-H') i++;
    else p = a;
  }
  if (method === 'GET' && Object.keys(fields).length) method = 'POST';
  if (who.expired) die(401);
  const m = /^repos\/([^/]+\/[^/?]+)(?:\/([^?]*))?(?:\?.*)?$/.exec(p || '');
  if (!m) die(404);
  const repo = m[1]; const rest = m[2] || ''; repoOf(repo);
  const r = st.repos[repo];
  if (method === 'GET' && rest === '') {
    if (include) {
      process.stdout.write(`HTTP/2.0 200 OK\nContent-Type: application/json\n${st.expiration ? `Github-Authentication-Token-Expiration: ${st.expiration}\n` : ''}\n`);
    }
    return jsonOut({ full_name: repo }, include ? null : jq);
  }
  if (method === 'GET' && rest === 'releases') return jsonOut(visible(repo).slice().reverse().map(publicRel), jq);
  if (method === 'GET' && rest === 'releases/latest') {
    if ((st.latestFails || 0) > 0) { st.latestFails--; die(503, 'Service Unavailable'); }
    const l = latestOf(repo); if (!l) die(404); return jsonOut(publicRel(l), jq);
  }
  let t = /^releases\/tags\/(.+)$/.exec(rest);
  if (method === 'GET' && t) { const x = r.releases.find((y) => y.tag_name === t[1] && !y.draft); if (!x) die(404); return jsonOut(publicRel(x), jq); }
  if (method === 'POST' && rest === 'git/tags') {
    needWrite(repo);
    const sha = crypto.randomBytes(20).toString('hex');
    r.tagObjects[sha] = { tag: fields.tag, message: fields.message, object: { sha: fields.object, type: fields.type } };
    log({ op: 'tag-object', repo, tag: fields.tag });
    return jsonOut({ sha, ...r.tagObjects[sha] }, jq);
  }
  if (method === 'POST' && rest === 'git/refs') {
    needWrite(repo);
    const ref = fields.ref.replace(/^refs\//, '');
    if (r.refs[ref]) die(422, 'Reference already exists');
    r.refs[ref] = { type: r.tagObjects[fields.sha] ? 'tag' : 'commit', sha: fields.sha };
    log({ op: 'ref', repo, ref });
    return jsonOut({ ref: fields.ref, object: r.refs[ref] }, jq);
  }
  t = /^git\/ref\/(.+)$/.exec(rest);
  if (method === 'GET' && t) { const x = r.refs[t[1]]; if (!x) die(404); return jsonOut({ ref: `refs/${t[1]}`, object: x }, jq); }
  t = /^git\/tags\/([0-9a-f]+)$/.exec(rest);
  if (method === 'GET' && t) { const x = r.tagObjects[t[1]]; if (!x) die(404); return jsonOut({ sha: t[1], ...x }, jq); }
  t = /^git\/refs\/(.+)$/.exec(rest);
  if (method === 'DELETE' && t) {
    needWrite(repo);
    if (!r.refs[t[1]]) die(422, 'Reference does not exist');
    delete r.refs[t[1]];
    log({ op: 'delete-ref', repo, ref: t[1] });
    return undefined;
  }
  return die(404);
}

// ---------------------------------------------------------------- gh release
function release(sub, args) {
  const o = { files: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--repo') o.repo = args[++i];
    else if (a === '--target') o.target = args[++i];
    else if (a === '--title') o.title = args[++i];
    else if (a === '--notes-file') o.notes = fs.readFileSync(args[++i], 'utf8');
    else if (a === '--pattern') o.pattern = args[++i];
    else if (a === '--dir') o.dir = args[++i];
    else if (a === '--json') o.json = args[++i];
    else if (a === '--jq') o.jq = args[++i];
    else if (a === '--draft') o.draft = true;
    else if (a === '--draft=false') o.draft = false;
    else if (a === '--prerelease') o.prerelease = true;
    else if (a === '--latest') o.latest = true;
    else if (a === '--latest=false') o.latest = false;
    else if (a === '--clobber') o.clobber = true;
    else if (a.startsWith('-')) die(400, `unknown flag ${a}`);
    else if (!o.tag) o.tag = a;
    else o.files.push(a);
  }
  if (!o.repo) die(400, '--repo が無い');
  if (who.expired) die(401);
  const r = repoOf(o.repo);
  if (sub === 'create') {
    needWrite(o.repo);
    if (r.releases.some((x) => x.tag_name === o.tag)) die(422, 'already_exists');
    const rel = { tag_name: o.tag, draft: o.draft === true, prerelease: o.prerelease === true, name: o.title || o.tag, target_commitish: o.target || 'main', body: o.notes || '', assets: [] };
    r.releases.push(rel);
    log({ op: 'create', repo: o.repo, tag: o.tag, draft: rel.draft, target: rel.target_commitish, title: rel.name, prerelease: rel.prerelease, latest: o.latest });
    for (const f of o.files) addAsset(o.repo, rel, f, false);
    if (!rel.draft) { setTagRef(o.repo, o.tag, rel.target_commitish); if (o.latest !== false && !rel.prerelease) r.latest = o.tag; }
    return;
  }
  const rel = findRel(o.repo, o.tag);
  if (!rel) die(404, 'release not found');
  if (sub === 'edit') {
    needWrite(o.repo);
    if (o.title !== undefined) rel.name = o.title;
    if (o.notes !== undefined) rel.body = o.notes;
    if (o.prerelease) rel.prerelease = true;
    log({ op: 'edit', repo: o.repo, tag: o.tag, draft: o.draft, latest: o.latest, title: o.title });
    if (o.draft === true) { if (r.immutable && !rel.draft) die(422, 'immutable'); rel.draft = true; }
    if (o.draft === false && rel.draft) { rel.draft = false; setTagRef(o.repo, o.tag, rel.target_commitish); if (o.latest !== false && !rel.prerelease) r.latest = o.tag; }
    if (o.latest === true && !rel.draft) r.latest = o.tag;
    return;
  }
  if (sub === 'upload') { needWrite(o.repo); for (const f of o.files) addAsset(o.repo, rel, f, o.clobber); return; }
  if (sub === 'download') {
    const re = new RegExp(`^${(o.pattern || '*').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`);
    const hits = rel.assets.filter((a) => re.test(a.name));
    if (!hits.length) die(404, 'no assets to download');
    fs.mkdirSync(o.dir || '.', { recursive: true });
    for (const a of hits) {
      const to = path.join(o.dir || '.', a.name);
      if (fs.existsSync(to) && !o.clobber) die(1, `${to} already exists`);
      fs.copyFileSync(a.blob, to);
    }
    return;
  }
  if (sub === 'view') {
    const all = { isDraft: rel.draft, isPrerelease: rel.prerelease, name: rel.name, tagName: rel.tag_name, targetCommitish: rel.target_commitish,
      assets: rel.assets.map((a) => ({ name: a.name, size: a.size })) };
    const pick = o.json ? Object.fromEntries(o.json.split(',').map((k) => [k, all[k]])) : all;
    return jsonOut(pick, o.jq);
  }
  return die(400, `unknown release ${sub}`);
}

const [cmd, sub, ...rest] = process.argv.slice(2);
try {
  if (cmd === 'api') api([sub, ...rest]);
  else if (cmd === 'release') release(sub, rest);
  else die(400, `unknown command ${cmd}`);
  save();
} catch (e) {
  process.stderr.write(`fake-gh: ${e && e.stack}\n`);
  save();
  process.exit(2);
}

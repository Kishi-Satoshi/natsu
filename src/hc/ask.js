/*
 * ask.js — ハラスメントチェックの判定を、利用者の Claude Code に頼む（計画 docs/plans/2026-12-22-harassment-check-plan.md のタスク 3）
 *
 * 要約（main.js の summarizeWithClaude）と同じ順で「探す → ログインを確かめる → 頼む」を1つに包む。
 * 確かめを飛ばすと、API キーの従量課金で動く PC でも頼んでしまう。頼み方を替える時は、このファイルだけを替える
 * （計画「答え待ちの切り替え口」）。返事の文と文字起こしは記録に書かない。投げずに符号で返す。
 */
'use strict';

const yes = () => true;

function makeAsk({ findClaude, claudeAuthStatus, claudeSummarize, spawn, cwd, configured = () => '', online = yes }) {
  return async function ask({ system, ask: request, input }) {
    try {
      if (!(await online())) return { ok: false, code: 'offline' };
      const found = findClaude({ configured: configured() });
      if (!found.ok) return found;
      const run = { cmd: found.cmd, spawn, cwd: cwd() };
      const auth = await claudeAuthStatus(run);
      if (!auth.ok) return auth;
      return await claudeSummarize({ ...run, input, systemPrompt: system, ask: request });
    } catch (_) {
      return { ok: false, code: 'failed' };
    }
  };
}

module.exports = { makeAsk };

/**
 * Adds the worktree rules to the system prompt for sessions started inside
 * `.worktrees/<task>` by `wt`. Nothing is added unless WT_TASK is set and the
 * cwd is inside that task's worktree.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function worktree(pi: ExtensionAPI) {
  pi.on("before_agent_start", (event, ctx) => {
    const task = process.env.WT_TASK;
    if (!task) return;

    // cwd must be the worktree root or below it, and must not merely share a
    // prefix with another task's directory (task1 vs task10).
    const marker = `/.worktrees/${task}`;
    const at = ctx.cwd.indexOf(marker);
    if (at < 0) return;
    const rest = ctx.cwd.slice(at + marker.length);
    if (rest !== "" && !rest.startsWith("/")) return;

    event.systemPromptOptions.sections["worktree"] =
      `You are in the task worktree for "${task}" (branch agent/${task}), a scratch checkout.\n` +
      `\n` +
      `- Work only inside it. Never modify, commit to, or run git commands against the main checkout or\n` +
      `  paths outside this directory; if a task needs that, stop and say so.\n` +
      `- Commit with a plain \`git commit -m\`. Signing is disabled here; the human reviews, signs and\n` +
      `  lands this branch.\n` +
      `- Do not rebase, merge, or push.\n` +
      `- When done, report the branch name and a one-line summary.`;
  });
}

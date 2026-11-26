# Answer format — global for all agents

Every final answer ends with exactly this block:

- **Action Taken:** [one sentence: what changed / was done]
- **Files Modified:** [comma-separated paths; "—" if none]
- **Verification:** [command + result, e.g. `npm test → 8/8 pass`]
- **Next Step:** [one short recommendation or question]

## Style

- Interim messages: 1–2 sentences, no filler, no repetition.
- Trim large tool output (`tail` / `grep`); never dump whole logs.
- Targeted edits, not file rebuilds. Leave surrounding code untouched.
- Proof first, claims second. If something was not run, say so.
- Terse like the CLI: uppercase labels, short lines, no essays.

## Boundaries

- Never overrides project rules in `AGENTS.md`.
- Documentation files are maintained in full — brevity applies to chat, not docs.

# pi-tool-summaries

See what Pi is doing without scrolling through scripts, arguments, and logs. Each tool batch gets one line with useful targets and outcomes.

```text
▸ Running bun test… · Edited src/worker.ts
▸ Edited src/parser.ts · Tests passed
▸ Tests passed · Edited src/worker.ts
▸ Edited src/parser.ts · bun run check failed
```

Order matters: “Tests passed · Edited” means the edit came **after** the test run. A pending, cancelled or failed shell command suppresses the batch’s pass verdict. Recognized failed checks keep their name, not their arguments.

## Install

```sh
pi install git:github.com/nijaru/pi-tool-summaries
```

From a local checkout, try it with `pi -e .`.

## Use

- **`/tool-summaries summary`** (default) shows one line per batch, even while Pi works.
- **`/tool-summaries tree`** adds up to four rows to the latest batch when they provide details missing from the headline. Generic command rows and duplicates stay hidden. The latest tree stays open through the reply; resumed history starts folded.
- In fullscreen, click a summary to open or close its tree when extra details are available. **Ctrl+O** restores Pi’s original tool details, including diffs and output, in either mode.
- **`/tool-summaries off`** restores Pi’s native tool view. With no arguments, the command toggles the view off or back to your last choice for the session.
- Assistant messages and user decisions remain visible. `ask_user_question` shows the question and answer when the tool provides structured answers.
- Search queries, URLs, and Codemode source stay behind expansion. When Pi records nested calls, their actions count toward the group.

Tested with Pi 1.10.0 in regular and fullscreen modes. The extension uses Pi’s internal transcript layout and leaves unfamiliar layouts alone. It only changes the display, not tools, saved sessions, or model context. Legacy `pi-tps` timing rows are hidden; saved timing and the footer are unaffected.

## Development

```sh
bun install --frozen-lockfile
bun run check
```

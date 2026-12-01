# pi-tool-summaries

See what Pi is doing without scrolling through scripts, arguments, and logs. The current tool batch shows a small tree; older batches fold into one line.

```text
▾ Working… · Edited src/worker.ts
  ├ Read src/worker.ts
  ├ Edited src/worker.ts
  └ Running bun test…

▸ Edited src/parser.ts · Tests passed
```

## Install

```sh
pi install git:github.com/nijaru/pi-tool-summaries
```

From a local checkout, try it with `pi -e .`.

## Use

- **`/tool-summaries tree`** (default) shows up to four child rows for the current batch in both regular and fullscreen mode. It folds when a new message follows or the run ends.
- **`/tool-summaries summary`** shows one line per batch, even while Pi works. Use **`/tool-summaries off`** for Pi’s native view. With no arguments the command toggles the view off or back to your last choice for the session.
- In fullscreen, click a summary to open or close that batch’s tree. **Ctrl+O** restores Pi’s original tool details, including diffs and output, in either mode.
- Assistant messages and user decisions remain visible. `ask_user_question` shows the question and answer when the tool provides structured answers.
- Search queries, URLs, and Codemode source stay behind expansion. When Pi records nested calls, their actions count toward the group.

Tested with Pi 1.7.0 in regular and fullscreen modes. The extension uses Pi’s internal transcript layout and leaves unfamiliar layouts alone. It only changes the display, not tools, saved sessions, or model context. Legacy `pi-tps` timing rows are hidden; saved timing and the footer are unaffected.

## Development

```sh
bun install --frozen-lockfile
bun run check
```

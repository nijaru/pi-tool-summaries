# pi-tool-summaries

Group consecutive tool calls into one line in Pi’s transcript. See what changed and what failed without scrolling through scripts, arguments, and logs.

```text
▸ Edited src/worker.ts · Tests passed · 1 failed call
```

## Install

```sh
pi install git:github.com/nijaru/pi-tool-summaries
```

From a local checkout, try it with `pi -e .`.

## Use

- **Ctrl+O** restores Pi’s original tool details, including diffs and output. In fullscreen, click a summary to open just that group.
- **`/tool-summaries`** toggles the summary view for the current session.
- Assistant messages and user decisions remain visible. `ask_user_question` shows the question and answer when the tool provides structured answers.
- Search queries, URLs, and Codemode source stay behind expansion. When Pi records nested calls, their actions count toward the group.

Tested with Pi 1.7.0 in regular and fullscreen modes. The extension uses Pi’s internal transcript layout and leaves unfamiliar layouts alone. It only changes the display, not tools, saved sessions, or model context. Legacy `pi-tps` timing rows are hidden; saved timing and the footer are unaffected.

## Development

```sh
bun install --frozen-lockfile
bun run check
```

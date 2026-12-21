# pi-tool-summaries

See what Pi is doing without scrolling through scripts, arguments, and logs. Each batch gets a one-line summary. The latest batch can also show up to four rows of detail.

```text
▸ Running bun test… · Edited src/worker.ts
▸ Edited src/parser.ts · Tests passed
▸ Tests passed · Edited src/worker.ts
▸ Edited src/parser.ts · bun run check failed
```

Order matters: “Tests passed · Edited” means the edit came **after** the test run. A pending, cancelled or failed shell command suppresses the batch’s pass verdict. Recognized failed checks keep their name, not their arguments.

## Install

```sh
pi install npm:@nijaru/pi-tool-summaries
```

From a local checkout, try it with `pi -e .`.

## Use

Use Pi’s built-in **Ctrl+O** toggle. Collapsed, Pi shows summaries and a live tree for the latest batch. Expanded, Pi shows its original tool calls, diffs, and output. Press **Ctrl+O** again to return to summaries.

- Assistant messages and user decisions remain visible. `ask_user_question` shows the question and answer when the tool provides structured answers.
- Search queries, URLs, and Codemode source stay behind expansion. When Pi records nested calls, their actions count toward the group.

Tested with Pi 1.10.0 in regular and fullscreen modes. The extension uses Pi’s internal transcript layout and leaves unfamiliar layouts alone. It only changes the display, not tools, saved sessions, or model context. Legacy `pi-tps` timing rows are hidden; saved timing and the footer are unaffected.

### Live tree (default)

```text
▾ Edited src/parser.ts · Tests passed
 ├ Read src/parser.ts
 └ Ran bun test · passed
```

The tree adds up to four rows for details missing from the headline. It stays open through the reply and folds on the next batch, question, or user message. Restored history and terminals narrower than 32 columns use one-line summaries. **Ctrl+O** works the same in both modes.

### Summaries only

For one line per batch even while tools run, add this to `~/.pi/agent/settings.json` or the project's `.pi/settings.json` and restart Pi:

```json
{
  "toolSummaries": { "mode": "summary" }
}
```

Set `mode` to `"tree"` or remove the setting to restore the live tree.

## Development

```sh
bun install --frozen-lockfile
bun run check
```

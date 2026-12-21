# pi-tool-summaries

Collapse consecutive Pi tool calls into one line per batch. The latest batch shows up to four extra rows when there’s more to see.

```text
▸ 3 reads
▾ Edited src/parser.ts · Tests passed
 ├ Read src/parser.ts
 └ Ran bun test · passed
```

```sh
pi install npm:@nijaru/pi-tool-summaries
```

Press **Ctrl+O** to see Pi’s original tool calls, diffs, and output. Press it again to return to summaries. Only the display changes, not saved sessions or model context.

The tree stays open through Pi’s reply and folds on the next batch, question, or user message. Restored history and terminals narrower than 32 columns use one line per batch.

## Summaries only

Add this to `~/.pi/agent/settings.json` or `.pi/settings.json` and restart Pi:

```json
{
  "toolSummaries": { "mode": "summary" }
}
```

Set `mode` to `"tree"` or remove the setting to restore the default.

## Development

Tested with Pi 1.10.0 in regular and fullscreen modes. The extension relies on Pi’s internal transcript layout and skips layouts it doesn’t recognize.

```sh
bun install --frozen-lockfile
bun run check
pi -e .
```

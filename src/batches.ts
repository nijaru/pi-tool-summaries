import type { Component } from "@earendil-works/pi-tui";
import { toolActions, type Action } from "./actions.ts";
import { assistantIsQuiet, isQuestionTool, toolRow, type ToolRow } from "./rows.ts";

export type Batch = { kind: "batch"; key: Component; pad: number; latest: boolean; actions: Action[] };
type Item = Batch | { kind: "native"; child: Component } | { kind: "question"; child: Component; row: ToolRow };

// A quiet assistant row belongs to Pi unless another tool follows it. Only
// swallow the rows between calls, never trailing prose or a user decision.
export function* batches(children: readonly Component[], latestCallId?: string): Generator<Item> {
	let batch: Batch | undefined;
	let trailing: Component[] = [];
	for (const child of children) {
		const row = toolRow(child);
		if (row && !isQuestionTool(row.toolName)) {
			batch ??= { kind: "batch", key: child, pad: row.outputPad === 0 ? 0 : 1, latest: false, actions: [] };
			batch.latest ||= latestCallId !== undefined && row.toolCallId === latestCallId;
			for (const action of toolActions(row)) batch.actions.push(action);
			trailing.length = 0;
		} else if (assistantIsQuiet(child)) {
			trailing.push(child);
		} else {
			if (batch) yield batch;
			for (const quiet of trailing) yield { kind: "native", child: quiet };
			batch = undefined;
			trailing.length = 0;
			yield row ? { kind: "question", child, row } : { kind: "native", child };
		}
	}
	if (batch) yield batch;
	for (const quiet of trailing) yield { kind: "native", child: quiet };
}

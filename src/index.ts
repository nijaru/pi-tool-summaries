import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isQuestionTool, record } from "./rows.ts";
import { attachToolSummaries } from "./transcript.ts";

const WIDGET = "tool-summaries";

export default function (pi: ExtensionAPI): void {
	let reveal: ((id?: string) => void) | undefined;

	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		const mode = record(record(pi.getSettings?.())?.toolSummaries)?.mode;
		const tree = mode === undefined || mode === "tree";
		// Below the editor: an empty widget here adds no padding to the dock.
		ctx.ui.setWidget(WIDGET, (tui, theme) => {
			let latestCallId: string | undefined;
			const dispose = attachToolSummaries(tui, theme, () => ctx.ui.getToolsExpanded(), () => latestCallId);
			const select = (id?: string) => {
				if (latestCallId === id) return;
				latestCallId = id;
				tui.requestRender();
			};
			if (tree && dispose) reveal = select;
			return {
				render: () => [],
				invalidate() {},
				dispose() {
					if (reveal === select) reveal = undefined;
					dispose?.();
				},
			};
		}, { placement: "belowEditor" });
	});
	pi.on("session_shutdown", (_event, ctx) => {
		if (ctx.mode === "tui") ctx.ui.setWidget(WIDGET, undefined);
	});
	// Only live top-level calls can open a batch. Keep it through the reply.
	pi.on("tool_execution_start", event => {
		if (!event.parentToolCallId) reveal?.(isQuestionTool(event.toolName) ? undefined : event.toolCallId);
	});
	pi.on("message_start", event => {
		if (event.message.role === "user") reveal?.();
	});
	pi.on("session_tree", () => reveal?.());
}

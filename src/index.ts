import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { isQuestionTool } from "./rows.ts";
import { attachToolSummaries, type SummaryView } from "./transcript.ts";

const WIDGET = "tool-summaries";

export default function (pi: ExtensionAPI): void {
	let view: SummaryView = "summary";
	let lastEnabled: Exclude<SummaryView, "off"> = "summary";
	let latestCallId: string | undefined;
	let redraw: (() => void) | undefined;
	const setLatestCall = (id: string | undefined) => {
		if (latestCallId === id) return;
		latestCallId = id;
		redraw?.();
	};

	pi.registerCommand("tool-summaries", {
		description: "Change tool activity view: tree, summary, or off (Ctrl+O shows details)",
		handler: async (args, ctx) => {
			const mode = args.trim();
			if (mode === "tree" || mode === "summary") view = lastEnabled = mode;
			else if (mode === "off") view = "off";
			else if (!mode) view = view === "off" ? lastEnabled : "off";
			else {
				ctx.ui.notify("Usage: /tool-summaries [tree|summary|off]", "warning");
				return;
			}
			ctx.ui.notify(`Tool summaries: ${view}`);
			redraw?.();
		},
	});
	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		// Below the editor: an empty widget here adds no padding to the dock.
		ctx.ui.setWidget(WIDGET, (tui, theme) => {
			const dispose = attachToolSummaries(tui, theme, () => ({ view, expanded: ctx.ui.getToolsExpanded(), latestCallId }));
			if (!dispose) return { render: () => [], invalidate() {} };
			redraw = () => tui.requestRender();
			return {
				render: () => [],
				invalidate() {},
				dispose() {
					redraw = undefined;
					latestCallId = undefined;
					dispose();
				},
			};
		}, { placement: "belowEditor" });
	});
	pi.on("session_shutdown", (_event, ctx) => {
		if (ctx.mode === "tui") ctx.ui.setWidget(WIDGET, undefined);
	});
	pi.on("tool_execution_start", (event) => {
		if (!redraw || event.parentToolCallId) return;
		setLatestCall(isQuestionTool(event.toolName) ? undefined : event.toolCallId);
	});
	// Leave the last batch readable through the reply and idle time. A new
	// user message, question, or branch is a fresh conversation boundary.
	pi.on("message_start", (event) => {
		if (event.message.role === "user") setLatestCall(undefined);
	});
	pi.on("session_tree", () => setLatestCall(undefined));
}

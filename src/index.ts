import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { attachToolSummaries, type SummaryView } from "./transcript.ts";

const WIDGET = "tool-summaries";

export default function (pi: ExtensionAPI): void {
	let view: SummaryView = "tree";
	let lastEnabled: Exclude<SummaryView, "off"> = "tree";
	const liveCalls = new Set<string>();
	let redraw: (() => void) | undefined;
	const clearLiveCalls = () => {
		if (liveCalls.size === 0) return;
		liveCalls.clear();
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
		if (!ctx.hasUI) return;
		// Below the editor: an empty widget here adds no padding to the dock.
		ctx.ui.setWidget(WIDGET, (tui, theme) => {
			const dispose = attachToolSummaries(tui, theme, () => ({ view, expanded: ctx.ui.getToolsExpanded(), liveCalls }));
			if (!dispose) return { render: () => [], invalidate() {} };
			redraw = () => tui.requestRender();
			return {
				render: () => [],
				invalidate() {},
				dispose() {
					redraw = undefined;
					liveCalls.clear();
					dispose();
				},
			};
		}, { placement: "belowEditor" });
	});
	pi.on("tool_execution_start", (event) => {
		if (!redraw || event.parentToolCallId) return;
		liveCalls.add(event.toolCallId);
		redraw();
	});
	// Pi can retry or continue after agent_end; only agent_settled means idle.
	pi.on("agent_settled", clearLiveCalls);
	pi.on("session_tree", clearLiveCalls);
}

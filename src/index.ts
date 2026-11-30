import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { attachToolSummaries } from "./transcript.ts";

const WIDGET = "tool-summaries";

export default function (pi: ExtensionAPI): void {
	let enabled = true;
	pi.registerCommand("tool-summaries", {
		description: "Toggle one-line tool activity groups (Ctrl+O shows details)",
		handler: async (_args, ctx) => {
			enabled = !enabled;
			ctx.ui.notify(`Tool summaries ${enabled ? "on" : "off"}`);
		},
	});
	pi.on("session_start", (_event, ctx) => {
		if (!ctx.hasUI) return;
		// Below the editor: an empty widget here adds no padding to the dock.
		ctx.ui.setWidget(WIDGET, (tui, theme) => {
			const dispose = attachToolSummaries(tui, theme, () => !enabled || ctx.ui.getToolsExpanded());
			return { render: () => [], invalidate() {}, dispose };
		}, { placement: "belowEditor" });
	});
}

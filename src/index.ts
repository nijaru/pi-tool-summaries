import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { attachToolSummaries } from "./transcript.ts";

const WIDGET = "tool-summaries";

export default function (pi: ExtensionAPI): void {
	pi.on("session_start", (_event, ctx) => {
		if (ctx.mode !== "tui") return;
		// Below the editor: an empty widget here adds no padding to the dock.
		ctx.ui.setWidget(WIDGET, (tui, theme) => {
			const dispose = attachToolSummaries(tui, theme, () => ctx.ui.getToolsExpanded());
			return { render: () => [], invalidate() {}, dispose };
		}, { placement: "belowEditor" });
	});
	pi.on("session_shutdown", (_event, ctx) => {
		if (ctx.mode === "tui") ctx.ui.setWidget(WIDGET, undefined);
	});
}

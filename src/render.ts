import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { Batch } from "./batches.ts";
import { summarize, type Summary } from "./summary.ts";

function renderSummary(summary: Summary, prefix: string, width: number, theme: Theme): string {
	const { text, color, note, noteColor } = summary;
	const room = width - visibleWidth(prefix);
	if (color === "error" && visibleWidth(text) > room) {
		return truncateToWidth(prefix + theme.fg("error", "failed"), width);
	}
	if (!note || !text) return truncateToWidth(prefix + (text ? theme.fg(color, text) : theme.fg(noteColor, note)), width);
	const bodyRoom = room - visibleWidth(` · ${note}`);
	// Reserve room for status; on very narrow terminals prefer it to the body.
	if (bodyRoom < Math.min(8, visibleWidth(text))) {
		const status = color === "error" ? text : note;
		const brief = noteColor === "error" && visibleWidth(status) > room ? "failed" : status;
		return truncateToWidth(prefix + theme.fg(color === "error" ? color : noteColor, brief), width);
	}
	return prefix + theme.fg(color, truncateToWidth(text, bodyRoom)) + theme.fg(noteColor, ` · ${note}`);
}

export function batchSummary(batch: Batch, theme: Theme): Component {
	const summary = summarize(batch.actions);
	return {
		render(width) {
			if (width <= 0) return [];
			const prefix = width > 1 && batch.pad ? " ▸ " : "▸ ";
			return [renderSummary(summary, prefix, width, theme)];
		},
		invalidate() {},
	};
}

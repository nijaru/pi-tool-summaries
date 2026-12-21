import type { Theme } from "@earendil-works/pi-coding-agent";
import { truncateToWidth, visibleWidth, type Component } from "@earendil-works/pi-tui";
import type { Batch } from "./batches.ts";
import { summarize, usefulBranches, type Summary } from "./summary.ts";

const MAX_ROWS = 4;
const MIN_TREE_WIDTH = 32;
type Branches = ReturnType<typeof usefulBranches>;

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

function branchLines(children: Branches, width: number, pad: number, theme: Theme): string[] {
	const hidden = children.length > MAX_ROWS ? children.length - (MAX_ROWS - 1) : 0;
	const shown = children.slice(hidden);
	const lines: string[] = [];
	const indent = " ".repeat(pad + 1);
	if (hidden > 0) lines.push(truncateToWidth(`${indent}├ ${theme.fg("muted", `${hidden} earlier ${hidden === 1 ? "action" : "actions"}`)}`, width));
	for (const [i, { text, tone, note }] of shown.entries()) {
		const prefix = `${indent}${i === shown.length - 1 ? "└" : "├"} `;
		lines.push(renderSummary({ text, color: tone === "error" && note ? "muted" : tone, note: note ?? "", noteColor: tone }, prefix, width, theme));
	}
	return lines;
}

export function batchSummary(batch: Batch, theme: Theme): Component {
	const summary = summarize(batch.actions);
	const branches = batch.latest ? usefulBranches(batch.actions, summary) : [];
	const { pad } = batch;
	return {
		render(width) {
			if (width <= 0) return [];
			const open = width >= MIN_TREE_WIDTH && branches.length > 0;
			const prefix = `${width > 1 && pad ? " " : ""}${open ? "▾" : "▸"} `;
			const header = renderSummary(summary, prefix, width, theme);
			return open ? [header, ...branchLines(branches, width, pad, theme)] : [header];
		},
		invalidate() {},
	};
}

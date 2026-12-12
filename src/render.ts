import type { Theme } from "@earendil-works/pi-coding-agent";
import { MouseRegion, truncateToWidth, visibleWidth, type TUI } from "@earendil-works/pi-tui";
import type { Batch } from "./batches.ts";
import { summarize, usefulBranches, type Summary } from "./summary.ts";

const AUTO_ROWS = 4;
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

function branchLines(children: Branches, width: number, pad: number, theme: Theme, limit?: number): string[] {
	if (width <= 0) return [];
	const hidden = limit !== undefined && children.length > limit ? children.length - (limit - 1) : 0;
	const shown = children.slice(hidden);
	const lines: string[] = [];
	const indent = width > 5 ? " ".repeat(pad + 1) : "";
	if (hidden > 0) lines.push(truncateToWidth(`${indent}├ ${theme.fg("muted", `${hidden} earlier ${hidden === 1 ? "action" : "actions"}`)}`, width));
	for (const [i, { text, tone, note }] of shown.entries()) {
		const prefix = `${indent}${i === shown.length - 1 ? "└" : "├"} `;
		lines.push(renderSummary({ text, color: tone === "error" && note ? "muted" : tone, note: note ?? "", noteColor: tone }, prefix, width, theme));
	}
	return lines;
}

// One button per leading Pi component. Manual disclosure survives redraws,
// while auto-expansion follows the latest live batch only.
export class BatchView {
	private override?: boolean;
	private state: ReturnType<BatchView["layout"]>;
	readonly button: MouseRegion;

	constructor(private tui: TUI, private theme: Theme, batch: Batch, tree: boolean) {
		this.state = this.layout(batch, tree);
		this.button = new MouseRegion({
			render: width => this.render(width),
			invalidate() {},
		}, event => {
			if (!this.state.branches.length || tui.mode !== "fullscreen" || event.y !== 0 || event.type !== "click" || event.button !== "left") return;
			this.override = !this.state.open;
			tui.requestRender();
			return { handled: true };
		});
	}

	update(batch: Batch, tree: boolean): void {
		this.state = this.layout(batch, tree);
	}

	private layout(batch: Batch, tree: boolean) {
		const summary = summarize(batch.actions);
		const fullscreen = this.tui.mode === "fullscreen";
		const automatic = tree && batch.latest && (!fullscreen || this.override === undefined);
		const branches = automatic || fullscreen ? usefulBranches(batch.actions, summary) : [];
		const open = branches.length > 0 && (automatic || fullscreen && this.override === true);
		return { summary, pad: batch.pad, automatic, branches, open };
	}

	private render(width: number): string[] {
		if (width <= 0) return [];
		const { summary, pad, automatic, branches, open } = this.state;
		const prefix = `${width > 1 && pad ? " " : ""}${open ? "▾" : "▸"} `;
		const header = renderSummary(summary, prefix, width, this.theme);
		return open ? [header, ...branchLines(branches, width, pad, this.theme, automatic ? AUTO_ROWS : undefined)] : [header];
	}
}

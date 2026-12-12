import type { Theme } from "@earendil-works/pi-coding-agent";
import { Container, Spacer, stripTerminalSequences, type Component, type TUI } from "@earendil-works/pi-tui";
import { batches } from "./batches.ts";
import { questionCard } from "./question.ts";
import { BatchView } from "./render.ts";
import { findTranscript, isLegacyTimingRow, isPromptCard, type ToolRow } from "./rows.ts";

function needsActivityGap(projected: Component[], width: number): boolean {
	for (let i = projected.length - 1; i >= 0; i--) {
		const child = projected[i]!;
		const lastLine = child.render(width).at(-1);
		if (lastLine === undefined) continue;
		// Painted card padding isn't a transcript gap.
		return isPromptCard(child) || stripTerminalSequences(lastLine).trim().length > 0;
	}
	return false;
}

export type SummaryView = "summary" | "tree" | "off";
export interface TranscriptView {
	view: SummaryView;
	expanded: boolean;
	/** Latest top-level activity since the last user message, not restored history. */
	latestCallId?: string;
}

function createProjection(tui: TUI, theme: Theme) {
	const groups = new WeakMap<Component, BatchView>();
	const questions = new WeakMap<Component, { result: ToolRow["result"]; partial: boolean; card?: Component }>();
	const gap = new Spacer(1);

	function question(child: Component, row: ToolRow) {
		let cached = questions.get(child);
		if (!cached || cached.result !== row.result || cached.partial !== row.isPartial) {
			cached = { result: row.result, partial: row.isPartial, card: questionCard(row, theme) };
			questions.set(child, cached);
		}
		return cached.card;
	}

	return (children: Component[], width: number, { view, latestCallId }: TranscriptView) => {
		const projected: Component[] = [];
		for (const item of batches(children, latestCallId)) {
			if (item.kind === "native") {
				projected.push(item.child);
			} else if (item.kind === "question") {
				const card = question(item.child, item.row);
				if (card && needsActivityGap(projected, width)) projected.push(gap);
				projected.push(card ?? item.child);
			} else {
				let group = groups.get(item.key);
				if (group) group.update(item, view === "tree");
				else {
					group = new BatchView(tui, theme, item, view === "tree");
					groups.set(item.key, group);
				}
				if (needsActivityGap(projected, width)) projected.push(gap);
				projected.push(group.button);
			}
		}
		return projected;
	};
}

export function attachToolSummaries(tui: TUI, theme: Theme, getView: () => TranscriptView): (() => void) | undefined {
	const chat = findTranscript(tui);
	if (!chat) return;
	const nativeRender = chat.render;
	const nativeMouse = chat.handleMouse;
	const projection = new Container();
	const project = createProjection(tui, theme);
	let useProjection = false;

	const render: Container["render"] = width => {
		const children = chat.children.filter(child => !isLegacyTimingRow(child));
		const view = getView();
		const showDetails = view.expanded || view.view === "off";
		useProjection = !showDetails || children.length !== chat.children.length;
		if (!useProjection) return nativeRender.call(chat, width);
		projection.children = showDetails ? children : project(children, width, view);
		return projection.render(width);
	};
	const mouse: Container["handleMouse"] = (event) => useProjection
		? projection.handleMouse(event)
		: nativeMouse.call(chat, event);
	chat.render = render;
	chat.handleMouse = mouse;
	return () => {
		if (chat.render === render) Reflect.deleteProperty(chat, "render");
		if (chat.handleMouse === mouse) Reflect.deleteProperty(chat, "handleMouse");
	};
}

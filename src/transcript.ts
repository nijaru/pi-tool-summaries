import { AssistantMessageComponent, type Theme } from "@earendil-works/pi-coding-agent";
import { Container, MouseRegion, Spacer, stripTerminalSequences, truncateToWidth, type Component, type TUI } from "@earendil-works/pi-tui";
import { describeAction, renderSummary, summarize, toolActions, type Action, type Summary } from "./activity.ts";
import { questionCard } from "./question.ts";
import { assistantIsQuiet, findTranscript, isLegacyTimingRow, isPromptCard, isQuestionTool, toolRow, type ToolRow } from "./rows.ts";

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

const AUTO_ROWS = 4;

function usefulBranches(actions: Action[], summary: Summary): ReturnType<typeof describeAction>[] {
	const seen = new Set<string>();
	const headline = ` · ${summary.text} · `;
	const visible = actions.filter((action) => !action.groupOnly);
	return visible.flatMap((action) => {
		if (!action.target && action.results === undefined) return [];
		if (visible.length === 1 && action.status === "error") return [];
		const detail = describeAction(action);
		const line = detail.note ? `${detail.text} · ${detail.note}` : detail.text;
		if (seen.has(line) || headline.includes(` · ${line} · `)) return [];
		seen.add(line);
		return [detail];
	});
}

function branchLines(children: ReturnType<typeof describeAction>[], width: number, pad: number, theme: Theme, limit?: number): string[] {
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

export function attachToolSummaries(tui: TUI, theme: Theme, getView: () => TranscriptView): (() => void) | undefined {
	const chat = findTranscript(tui);
	if (!chat) return;

	const nativeRender = chat.render;
	const nativeMouse = chat.handleMouse;
	const projection = new Container();
	const activityGap = new Spacer(1);
	let useProjection = false;
	type Group = { override?: boolean; open: boolean; automatic: boolean; pad: number; branches: ReturnType<typeof describeAction>[]; summary: Summary; button: MouseRegion };
	const groups = new WeakMap<Component, Group>();
	const questions = new WeakMap<Component, { result: ToolRow["result"]; partial: boolean; card: Component | undefined }>();
	const render: Container["render"] = (width) => {
		const children = chat.children.filter((child) => !isLegacyTimingRow(child));
		const { view, expanded, latestCallId } = getView();
		const showDetails = expanded || view === "off";
		useProjection = !showDetails || children.length !== chat.children.length;
		if (!useProjection) return nativeRender.call(chat, width);
		if (showDetails) {
			projection.children = children;
			return projection.render(width);
		}
		const projected: Component[] = [];
		let trailing: Component[] = [];
		let first: { child: Component; pad: number } | undefined;
		let actions: Action[] = [];
		let latest = false;
		const flush = () => {
			if (first) {
				let group = groups.get(first.child);
				const summary = summarize(actions);
				if (!group) {
					const state: Group = {
						open: false,
						automatic: false,
						pad: first.pad,
						branches: [],
						summary,
						button: new MouseRegion({
							render: (w) => {
								if (w <= 0) return [];
								const prefix = `${w > 1 && state.pad ? " " : ""}${state.open ? "▾" : "▸"} `;
								const header = renderSummary(state.summary, prefix, w, theme);
								return state.open ? [header, ...branchLines(state.branches, w, state.pad, theme, state.automatic ? AUTO_ROWS : undefined)] : [header];
							},
							invalidate() {},
						}, (event) => {
							if (!state.branches.length || tui.mode !== "fullscreen" || event.y !== 0 || event.type !== "click" || event.button !== "left") return;
							state.override = !state.open;
							tui.requestRender();
							return { handled: true };
						}),
					};
					groups.set(first.child, group = state);
				}
				group.automatic = latest && view === "tree" && (tui.mode !== "fullscreen" || group.override === undefined);
				group.branches = group.automatic || tui.mode === "fullscreen" ? usefulBranches(actions, summary) : [];
				group.open = group.branches.length > 0 && (group.automatic || tui.mode === "fullscreen" && group.override === true);
				group.pad = first.pad;
				group.summary = summary;
				if (needsActivityGap(projected, width)) projected.push(activityGap);
				projected.push(group.button);
			}
			for (const child of trailing) projected.push(child);
			trailing = [];
			first = undefined;
			actions = [];
			latest = false;
		};
		for (const child of children) {
			const row = toolRow(child);
			if (row && isQuestionTool(row.toolName)) {
				// A user decision separates groups but keeps the original row for Ctrl+O.
				flush();
				let question = questions.get(child);
				if (!question || question.result !== row.result || question.partial !== row.isPartial) {
					question = { result: row.result, partial: row.isPartial, card: questionCard(row, theme) };
					questions.set(child, question);
				}
				if (question.card && needsActivityGap(projected, width)) projected.push(activityGap);
				projected.push(question.card ?? child);
			} else if (row) {
				first ??= { child, pad: row.outputPad === 0 ? 0 : 1 };
				trailing = [];
				latest ||= latestCallId !== undefined && row.toolCallId === latestCallId;
				for (const action of toolActions(row)) actions.push(action);
			} else if (child instanceof AssistantMessageComponent && assistantIsQuiet(child)) {
				trailing.push(child);
			} else {
				flush();
				projected.push(child);
			}
		}
		flush();
		projection.children = projected;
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

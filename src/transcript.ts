import { AssistantMessageComponent, type Theme } from "@earendil-works/pi-coding-agent";
import { Container, MouseRegion, Spacer, stripTerminalSequences, type Component, type TUI } from "@earendil-works/pi-tui";
import { renderSummary, summarize, toolActions, type Action, type Summary } from "./activity.ts";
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

export function attachToolSummaries(tui: TUI, theme: Theme, expanded: () => boolean): (() => void) | undefined {
	const chat = findTranscript(tui);
	if (!chat) return;

	const nativeRender = chat.render;
	const nativeMouse = chat.handleMouse;
	const projection = new Container();
	const activityGap = new Spacer(1);
	let useProjection = false;
	type Group = { open: boolean; pad: number; summary: Summary; button: MouseRegion };
	const groups = new WeakMap<Component, Group>();
	const questions = new WeakMap<Component, { result: ToolRow["result"]; partial: boolean; card: Component | undefined }>();
	const render: Container["render"] = (width) => {
		const children = chat.children.filter((child) => !isLegacyTimingRow(child));
		const showDetails = expanded();
		useProjection = !showDetails || children.length !== chat.children.length;
		if (!useProjection) return nativeRender.call(chat, width);
		if (showDetails) {
			projection.children = children;
			return projection.render(width);
		}
		const projected: Component[] = [];
		let members: Component[] = [];
		let trailing: Component[] = [];
		let first: { child: Component; pad: number } | undefined;
		let actions: Action[] = [];
		const flush = () => {
			if (first) {
				let group = groups.get(first.child);
				const summary = summarize(actions);
				if (!group) {
					const state: Group = {
						open: false,
						pad: first.pad,
						summary,
						button: new MouseRegion({
							render: (w) => {
								if (w <= 0) return [];
								const marker = state.open && tui.mode === "fullscreen" ? "▾" : "▸";
								const prefix = `${w > 1 && state.pad ? " " : ""}${marker} `;
								return [renderSummary(state.summary, prefix, w, theme)];
							},
							invalidate() {},
						}, (event) => {
							if (tui.mode !== "fullscreen" || event.type !== "click" || event.button !== "left") return;
							state.open = !state.open;
							tui.requestRender();
							return { handled: true };
						}),
					};
					groups.set(first.child, group = state);
				}
				group.pad = first.pad;
				group.summary = summary;
				if (needsActivityGap(projected, width)) projected.push(activityGap);
				projected.push(group.button);
				if (group.open && tui.mode === "fullscreen") for (const member of members) projected.push(member);
			}
			for (const child of trailing) projected.push(child);
			members = [];
			trailing = [];
			first = undefined;
			actions = [];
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
				members.push(...trailing, child);
				trailing = [];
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

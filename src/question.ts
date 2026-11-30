import type { Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, truncateToWidth, wrapTextWithAnsi, type Component } from "@earendil-works/pi-tui";
import { record, type ToolRow } from "./rows.ts";

type QuestionLine = { label: string; tone: "muted" | "accent" | "warning" | "error"; text?: string };

function questionText(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const clipped = value.length > 500;
	const text = stripTerminalSequences(value.slice(0, 500))
		.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, " ").replace(/\s+/gu, " ").trim();
	return text ? text + (clipped ? "…" : "") : undefined;
}

function questionLines(row: ToolRow): QuestionLine[] | undefined {
	if (row.isPartial) return [{ label: "Waiting for your answer…", tone: "warning" }];
	const details = record(row.result?.details);
	if (row.result?.isError || typeof details?.error === "string") {
		return [{ label: "Couldn’t ask question", tone: "error" }];
	}
	// Declined dialogs can carry draft answers. Don't present them as submitted.
	if (details?.cancelled === true) return [{ label: "Question declined", tone: "muted" }];
	if (!Array.isArray(details?.answers) || details.answers.length > 4) return undefined;
	const lines: QuestionLine[] = [];
	for (const value of details.answers) {
		const answer = record(value);
		const question = questionText(answer?.question);
		if (!answer || !question) return undefined;
		const multi = answer.kind === "multi" || answer.answer === null && Array.isArray(answer.selected);
		if (!multi && answer.answer !== null && typeof answer.answer !== "string") return undefined;
		let response: string | undefined;
		if (multi && Array.isArray(answer.selected)) {
			const labels = answer.selected.slice(0, 12).map(questionText).filter(Boolean);
			if (labels.length) response = questionText(labels.join(", ") + (answer.selected.length > 12 ? ", …" : ""));
		} else if (!multi) {
			response = questionText(answer.answer);
		}
		lines.push({ label: "Q:", tone: "muted", text: question }, { label: "You:", tone: "accent", text: response ?? "(no input)" });
		const note = questionText(answer.notes);
		if (note) lines.push({ label: "Note:", tone: "accent", text: note });
	}
	const note = questionText(details.globalNote);
	if (note) lines.push({ label: "Note:", tone: "accent", text: note });
	return lines.length > 0 ? lines : undefined;
}

export function questionCard(row: ToolRow, theme: Theme): Component | undefined {
	const lines = questionLines(row);
	if (!lines) return undefined;
	return {
		render(width) {
			if (width <= 0) return [];
			const pad = width > 1 && row.outputPad !== 0 ? " " : "";
			const room = width - pad.length;
			return lines.flatMap(({ label, tone, text }) => {
				const message = theme.fg(tone, label) + (text ? ` ${theme.fg("text", text)}` : "");
				const wrapped = wrapTextWithAnsi(message, room);
				const preview = wrapped.slice(0, 3);
				if (wrapped.length > 3) preview[2] = truncateToWidth(preview[2]!, room - 1, "") + "…";
				return preview.map((line) => pad + truncateToWidth(line, room));
			});
		},
		invalidate() {},
	};
}

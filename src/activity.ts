import type { Theme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { homedir, tmpdir } from "node:os";
import { record, type ToolRow } from "./rows.ts";

const HOME_PREFIX = `${homedir()}/`;
const TEMP_PREFIX = `${tmpdir()}/`;
const CATEGORIES = {
	read: ["Read", "read"],
	edit: ["Edited", "edit"],
	write: ["Wrote", "write"],
	command: ["Ran a command", "command"],
	find: ["Searched files", "file search"],
	list: ["Listed files", "directory listing"],
	search: ["Searched web", "web search"],
	fetch: ["Fetched a page", "page fetch"],
	research: ["Researched on the web", "web research task"],
	subagent: ["Used a subagent", "subagent call"],
	other: ["Ran a tool", "other tool"],
} as const;
type Kind = keyof typeof CATEGORIES;
type Status = "running" | "ok" | "error" | "cancelled";
export type Action = { kind: Kind; status: Status; target?: string; results?: number; warnings?: number; test?: boolean; groupOnly?: boolean };
type Tone = "error" | "warning" | "muted";
export type Summary = { text: string; color: Tone; note: string; noteColor: Tone };

const ORDER: Kind[] = ["edit", "write", "read", "find", "list", "search", "research", "fetch", "subagent", "command", "other"];
const ROUTINE = new Set<Kind>(["read", "find", "list", "command", "other"]);

const KINDS = new Map<string, Kind>([
	["read", "read"], ["edit", "edit"], ["write", "write"], ["bash", "command"],
	["find", "find"], ["grep", "find"], ["fffind", "find"], ["ffgrep", "find"], ["ls", "list"],
	["web_search", "search"], ["web_fetch", "fetch"], ["web_research", "research"], ["subagent", "subagent"],
]);

function usesPath(kind: Kind): boolean {
	return kind === "read" || kind === "edit" || kind === "write";
}

function targetFor(kind: Kind, status: Status, args: unknown, cwd?: string): string | undefined {
	if (kind === "command" && status === "error") {
		const command = record(args)?.command;
		// Recognize common checks without echoing arguments or shell scripts.
		return typeof command === "string"
			? /^\s*((?:npm|pnpm|bun|cargo|go|uv) (?:test|check)|pytest|git diff --check)(?=\s|$)/.exec(command)?.[1]
			: undefined;
	}
	if (!usesPath(kind)) return undefined;
	const path = record(args)?.path;
	if (typeof path !== "string" || !path) return undefined;
	const relative = cwd && path.startsWith(`${cwd}/`) ? path.slice(cwd.length + 1)
		: path.startsWith(TEMP_PREFIX) ? `…/${path.split("/").at(-1)}`
		: path.startsWith(HOME_PREFIX) ? `~/${path.slice(HOME_PREFIX.length)}` : path;
	const clean = stripTerminalSequences(relative.slice(0, 600))
		.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, " ").trim();
	if (!clean) return undefined;
	const label = visibleWidth(clean) > 60 && clean.includes("/") ? `…/${clean.split("/").at(-1)}` : clean;
	return truncateToWidth(label, 60);
}

function simpleAction(kind: Kind, status: Status, args: unknown, cwd?: string): Action {
	const command = kind === "command" ? record(args)?.command : undefined;
	// A compound command or a truncated preview cannot establish a check outcome.
	const simple = typeof command === "string" ? command.trim() : "";
	const test = /^(?:(?:bun|npm|pnpm|cargo) test|go test \.\/\.\.\.|(?:uv run )?pytest)$/.test(simple);
	const safeCommand = test || /^(?:git (?:status(?: --short)?|diff --check)|(?:bun|cargo) check|bun run check)$/.test(simple);
	return { kind, status, target: safeCommand ? simple : targetFor(kind, status, args, cwd), test };
}

function nestedArgs(preview: unknown): unknown {
	if (typeof preview !== "string") return undefined;
	try {
		return JSON.parse(preview);
	} catch {
		// Pi caps these previews. Recover only a complete top-level path, never
		// a partial filename or a path-looking string inside the edit payload.
		const string = '"(?:[^"\\\\]|\\\\.)*"';
		const scalar = `(?:${string}|-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?|true|false|null)`;
		const path = new RegExp(`^\\s*\\{(?:\\s*${string}\\s*:\\s*${scalar}\\s*,)*?\\s*"path"\\s*:\\s*(${string})\\s*(?=[,}]|\\.\\.\\.$)`, "s").exec(preview)?.[1];
		if (!path) return undefined;
		try { return { path: JSON.parse(path) }; } catch { return undefined; }
	}
}

export function toolActions(row: ToolRow): Action[] {
	const { toolName, args, result, cwd } = row;
	const status: Status = row.isPartial ? "running" : result?.isError ? "error" : "ok";
	const details = record(result?.details);
	if (toolName !== "codemode") {
		const kind = KINDS.get(toolName) ?? "other";
		if (kind === "search" || kind === "research" || kind === "fetch") {
			// pi-search can report partial or failed research in a structured result.
			const outcome = status === "ok" && kind === "research" && details?.stopReason === "provider-error" ? "error" : status;
			const results = Array.isArray(details?.results) ? details.results.length : undefined;
			const warnings = Array.isArray(details?.warnings) ? details.warnings.length : undefined;
			return [{ kind, status: outcome, results, warnings }];
		}
		return [simpleAction(kind, status, args, cwd)];
	}
	const calls = details?.calls;
	const nested: Action[] = [];
	if (Array.isArray(calls)) for (const entry of calls) {
		const call = record(entry);
		if (!call || typeof call.name !== "string") continue;
		const kind = KINDS.get(call.name) ?? "other";
		const callStatus = call.status;
		if (callStatus !== "running" && callStatus !== "ok" && callStatus !== "error" && callStatus !== "cancelled") continue;
		const args = usesPath(kind) || kind === "command" ? nestedArgs(call.args) : undefined;
		nested.push(simpleAction(kind, callStatus, args, cwd));
	}
	// A wrapper error can be a failed child bubbling out. Don't count the same failure twice.
	if (nested.length === 0 || status === "error" && !nested.some((action) => action.status === "error")) {
		nested.push({ kind: "other", status });
	} else if (status === "running" && !nested.some((action) => action.status === "running")) {
		// Keep the header live between nested calls, without a fictitious child row.
		nested.push({ kind: "other", status, groupOnly: true });
	}
	return nested;
}

function countLabel(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? "" : noun.endsWith("search") ? "es" : "s"}`;
}

const RUNNING: Record<Kind, string> = {
	read: "Reading", edit: "Editing", write: "Writing", command: "Running a command", find: "Searching files",
	list: "Listing files", search: "Searching web", fetch: "Fetching a page", research: "Researching on the web",
	subagent: "Waiting for a subagent", other: "Running a tool",
};

export function describeAction(action: Action): { text: string; tone: Tone; note?: string } {
	const { kind, status, target, results, test } = action;
	const [verb, noun] = CATEGORIES[kind];
	if (status === "error" || status === "cancelled") {
		return {
			text: (target && kind === "command" ? target : `${noun.charAt(0).toUpperCase()}${noun.slice(1)}${target ? ` ${target}` : ""}`),
			tone: status === "error" ? "error" : "muted",
			note: status === "error" ? "failed" : "cancelled",
		};
	}
	const running = status === "running";
	const label = target && kind === "command" ? (running ? "Running" : "Ran") : running ? RUNNING[kind] : kind === "read" && !target ? "Read a file" : verb;
	return {
		text: `${label}${target ? ` ${target}` : ""}${running ? "…" : ""}`,
		tone: running ? "warning" : "muted",
		note: !running && test ? "passed" : !running && results !== undefined ? countLabel(results, "result") : undefined,
	};
}

export function summarize(actions: Action[]): Summary {
	const failed = actions.filter((action) => action.status === "error");
	const running = actions.some((action) => action.status === "running");
	const cancelled = actions.filter((action) => action.status === "cancelled").length;
	const warnings = actions.reduce((total, action) => total + (action.warnings ?? 0), 0);
	const tests = actions.filter((action) => action.test);
	const passedTests = tests.length > 0 && tests.every((action) => action.status === "ok");
	const failedTests = failed.filter((action) => action.test).length;
	const completed = new Map<Kind, { first: Action; count: number }>();
	for (const action of actions) if (action.status === "ok" && !(action.test && passedTests)) {
		const bucket = completed.get(action.kind);
		if (bucket) bucket.count++;
		else completed.set(action.kind, { first: action, count: 1 });
	}
	const changes = completed.has("edit") || completed.has("write");
	const parts: string[] = [];
	for (const kind of ORDER) {
		if (kind === "read" && passedTests) parts.push("Tests passed");
		if (changes && ROUTINE.has(kind)) continue;
		const bucket = completed.get(kind);
		if (!bucket) continue;
		const [, noun] = CATEGORIES[kind];
		const { count, first } = bucket;
		const { target } = first;
		if (count === 1) {
			// Only the group-wide verdict can say tests passed.
			const { text, note } = describeAction(first.test ? { ...first, test: false } : first);
			parts.push(note ? `${text} · ${note}` : text);
		} else if (kind === "fetch") {
			parts.push(`${countLabel(count, "page")} fetched`);
		} else {
			// Keep an orientation point for batches that changed more than one file.
			parts.push(`${countLabel(count, noun)}${(kind === "edit" || kind === "write") && target ? ` · ${target}` : ""}`);
		}
	}

	const notes: string[] = [];
	const leadFailure = parts.length === 0 ? failed[0] : undefined;
	if (leadFailure) {
		const label = leadFailure.kind === "other" ? "Tool" : CATEGORIES[leadFailure.kind][1];
		parts.push(`${label.charAt(0).toUpperCase()}${label.slice(1)} failed${leadFailure.target ? `: ${leadFailure.target}` : ""}`);
		if (failed.length > 1) notes.push(countLabel(failed.length - 1, "other failure"));
	} else if (failed.length > 0) {
		if (failedTests === failed.length) notes.push(failedTests === 1 ? "test failed" : countLabel(failedTests, "failed test run"));
		else notes.push(countLabel(failed.length, "failed call"));
	}
	if (cancelled) notes.push(`${cancelled} cancelled`);
	if (warnings) notes.push(countLabel(warnings, "warning"));
	if (running) {
		const pending = actions.find((action) => action.status === "running" && action.target);
		const progress = pending ? describeAction(pending).text : "Working…";
		if (leadFailure) parts.push(progress);
		else parts.unshift(progress);
	}
	return {
		text: parts.slice(0, 3).join(" · "),
		color: leadFailure ? "error" : running ? "warning" : "muted",
		note: notes.join(" · "),
		noteColor: failed.length > 0 ? "error" : warnings > 0 ? "warning" : "muted",
	};
}

export function renderSummary(summary: Summary, prefix: string, width: number, theme: Theme): string {
	const { text, color, note, noteColor } = summary;
	const room = width - visibleWidth(prefix);
	if (!note || !text) return truncateToWidth(prefix + (text ? theme.fg(color, text) : theme.fg(noteColor, note)), width);
	const bodyRoom = room - visibleWidth(` · ${note}`);
	// Reserve room for status; on very narrow terminals prefer it to the body.
	if (bodyRoom < Math.min(8, visibleWidth(text))) {
		return truncateToWidth(prefix + (color === "error" ? theme.fg(color, text) : theme.fg(noteColor, note)), width);
	}
	return prefix + theme.fg(color, truncateToWidth(text, bodyRoom)) + theme.fg(noteColor, ` · ${note}`);
}

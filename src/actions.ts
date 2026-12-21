import { stripTerminalSequences, truncateToWidth, visibleWidth } from "@earendil-works/pi-tui";
import { homedir, tmpdir } from "node:os";
import { record, type ToolRow } from "./rows.ts";

const HOME_PREFIX = `${homedir()}/`;
const TEMP_PREFIX = `${tmpdir()}/`;

export type Kind = "read" | "edit" | "write" | "command" | "find" | "list" | "search" | "fetch" | "research" | "subagent" | "other";
type Status = "running" | "ok" | "error" | "cancelled";
export type Action = { kind: Kind; status: Status; target?: string; results?: number; warnings?: number; test?: boolean; groupOnly?: boolean };

const KINDS = new Map<string, Kind>([
	["read", "read"], ["edit", "edit"], ["write", "write"], ["bash", "command"],
	["find", "find"], ["grep", "find"], ["fffind", "find"], ["ffgrep", "find"], ["ls", "list"],
	["web_search", "search"], ["web_fetch", "fetch"], ["web_research", "research"], ["subagent", "subagent"],
]);

function usesPath(kind: Kind): boolean {
	return kind === "read" || kind === "edit" || kind === "write";
}

function pathTarget(args: unknown, cwd?: string): string | undefined {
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

// Print only a recognized command, never its arguments. Restrict the tail to
// simple words: a failed pipeline or script does not tell us which step failed.
const CHECK = /^((?:bun|npm|pnpm) (?:run )?(?:test|check)|cargo (?:test|check)|go test|(?:uv run )?pytest|git diff --check)(?:[ \t]+[\w./:@%+=,-]+)*$/;
const SUITE = /^(?:(?:bun|npm|pnpm) (?:run )?test|cargo test|go test \.\/\.\.\.|(?:uv run )?pytest)$/;

function simpleAction(kind: Kind, status: Status, args: unknown, cwd?: string): Action {
	if (usesPath(kind)) return { kind, status, target: pathTarget(args, cwd) };
	if (kind !== "command") return { kind, status };
	const command = record(args)?.command;
	const text = typeof command === "string" ? command.trim() : "";
	const test = SUITE.test(text);
	const check = CHECK.exec(text)?.[1];
	const target = test || check === text || /^git status(?: --short)?$/.test(text) ? text
		: status === "error" || status === "running" ? check : undefined;
	return { kind, status, target, test };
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

import type { Action, Kind } from "./actions.ts";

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
} as const satisfies Record<Kind, readonly [string, string]>;
type Tone = "error" | "warning" | "muted";
export type Summary = { text: string; color: Tone; note: string; noteColor: Tone };

const ORDER: Kind[] = ["read", "find", "list", "search", "research", "fetch", "subagent", "command", "other"];
const ROUTINE = new Set<Kind>(["read", "find", "list", "command", "other"]);

function countLabel(count: number, noun: string): string {
	return `${count} ${noun}${count === 1 ? "" : noun.endsWith("search") ? "es" : "s"}`;
}

const RUNNING: Record<Kind, string> = {
	read: "Reading", edit: "Editing", write: "Writing", command: "Running a command", find: "Searching files",
	list: "Listing files", search: "Searching web", fetch: "Fetching a page", research: "Researching on the web",
	subagent: "Waiting for a subagent", other: "Running a tool",
};

function progressLabel({ kind, target }: Action): string {
	return `${kind === "command" ? "Running" : RUNNING[kind]} ${target}…`;
}

type Bucket = { first: Action; count: number; last: number };

function completedLabel({ first, count }: Bucket): string {
	const { kind, target, results } = first;
	if (count === 1) {
		const verb = kind === "command" && target ? "Ran" : kind === "read" && !target ? "Read a file" : CATEGORIES[kind][0];
		const text = target ? `${verb} ${target}` : verb;
		return results === undefined ? text : `${text} · ${countLabel(results, "result")}`;
	}
	if (kind === "fetch") return `${countLabel(count, "page")} fetched`;
	const label = countLabel(count, CATEGORIES[kind][1]);
	return (kind === "edit" || kind === "write") && target ? `${label} · ${target}` : label;
}

function completedParts(actions: Action[]): string[] {
	// A failed, pending or cancelled command may be a targeted rerun whose
	// arguments we cannot safely interpret. Never combine it with a green verdict.
	const passed = actions.some(a => a.test) && actions.every(a => a.kind !== "command" || a.status === "ok");
	const completed = new Map<Kind, Bucket>();
	let lastTest = -1;
	for (const [index, action] of actions.entries()) {
		if (action.status !== "ok") continue;
		if (action.test && passed) {
			lastTest = index;
			continue;
		}
		const bucket = completed.get(action.kind);
		if (bucket) {
			bucket.count++;
			bucket.last = index;
		} else completed.set(action.kind, { first: action, count: 1, last: index });
	}

	// Edits and verification lead the headline in transcript order. Group each
	// kind at its last occurrence so an older test never verifies a later change.
	const changes = [completed.get("edit"), completed.get("write")].filter((b): b is Bucket => !!b);
	const timeline = changes.map(b => ({ index: b.last, text: completedLabel(b) }));
	if (lastTest >= 0) timeline.push({ index: lastTest, text: "Tests passed" });
	const parts = timeline.sort((a, b) => a.index - b.index).map(item => item.text);
	for (const kind of ORDER) {
		if (changes.length && ROUTINE.has(kind)) continue;
		const bucket = completed.get(kind);
		if (bucket) parts.push(completedLabel(bucket));
	}
	return parts;
}

export function summarize(actions: Action[]): Summary {
	const parts = completedParts(actions);
	const failed = actions.filter(a => a.status === "error");
	const running = actions.filter(a => a.status === "running");
	const cancelled = actions.filter(a => a.status === "cancelled").length;
	const warnings = actions.reduce((total, a) => total + (a.warnings ?? 0), 0);
	const notes: string[] = [];
	const check = failed.find(a => a.kind === "command" && a.target);
	const lead = parts.length ? undefined : check ?? failed[0];
	if (lead) {
		const label = lead.kind === "other" ? "Tool" : CATEGORIES[lead.kind][1];
		parts.push(`${label.charAt(0).toUpperCase()}${label.slice(1)} failed${lead.target ? `: ${lead.target}` : ""}`);
	} else if (check) notes.push(`${check.target} failed`);
	const remaining = failed.length - (lead || check ? 1 : 0);
	if (remaining) notes.push(countLabel(remaining, lead || check ? "other failure" : "failed call"));
	if (cancelled) notes.push(`${cancelled} cancelled`);
	if (warnings) notes.push(countLabel(warnings, "warning"));
	if (running.length) {
		const pending = running.find(a => a.target);
		const progress = pending ? progressLabel(pending) : "Working…";
		if (lead) parts.push(progress);
		else parts.unshift(progress);
	}
	return {
		text: parts.slice(0, 3).join(" · "),
		color: lead ? "error" : running.length ? "warning" : "muted",
		note: notes.join(" · "),
		noteColor: failed.length ? "error" : warnings ? "warning" : "muted",
	};
}

import { AssistantMessageComponent, SkillInvocationMessageComponent, ToolExecutionComponent, UserMessageComponent } from "@earendil-works/pi-coding-agent";
import { Container, type Component, type TUI } from "@earendil-works/pi-tui";

// Pi display fields, not the model-visible transcript. Keep private-field access here.
export interface ToolRow {
	toolName: string;
	toolCallId?: string;
	args: unknown;
	cwd?: string;
	outputPad?: number;
	isPartial: boolean;
	result?: { isError?: boolean; details?: unknown };
}
interface AssistantRow {
	lastMessage?: { content: unknown[]; stopReason?: string };
	hideThinkingBlock?: boolean;
	thinkingVisibilityOverrides?: Map<number, boolean>;
}

export function record(value: unknown): Record<string, unknown> | undefined {
	return value !== null && typeof value === "object" ? value as Record<string, unknown> : undefined;
}

export function assistantIsQuiet(child: Component): boolean {
	if (!(child instanceof AssistantMessageComponent)) return false;
	const { lastMessage, hideThinkingBlock, thinkingVisibilityOverrides } = child as unknown as AssistantRow;
	if (!lastMessage || !Array.isArray(lastMessage.content)) return false;
	if (["aborted", "error", "length"].includes(lastMessage.stopReason ?? "")) return false;
	const hidden = hideThinkingBlock === true && thinkingVisibilityOverrides instanceof Map &&
		![...thinkingVisibilityOverrides.values()].includes(false);
	return lastMessage.content.every((block) => {
		const item = record(block);
		return item?.type === "toolCall" || item?.type === "thinking" && hidden ||
			item?.type === "text" && typeof item.text === "string" && !item.text.trim();
	});
}

export function toolRow(child: Component): ToolRow | undefined {
	if (!(child instanceof ToolExecutionComponent)) return undefined;
	const row = child as unknown as ToolRow;
	if (typeof row.toolName !== "string" || typeof row.isPartial !== "boolean") return undefined;
	return row;
}

export function isQuestionTool(toolName: string): boolean {
	return /^ask_?(?:user_?)?questions?$/i.test(toolName);
}

export function isLegacyTimingRow(child: Component): boolean {
	// pi-tps 0.0.8 registers a renderer for saved metrics. Skip only this
	// display row (and its padding), even in expanded mode, until it is upgraded.
	if (!(child instanceof Container) || child.constructor.name !== "CustomEntryComponent") return false;
	const entry = record((child as unknown as { entry?: unknown }).entry);
	return entry?.type === "custom" && entry.customType === "tps-metric";
}

export function isPromptCard(child: Component): boolean {
	if (child instanceof UserMessageComponent || child instanceof SkillInvocationMessageComponent) return true;
	const row = toolRow(child);
	return row !== undefined && isQuestionTool(row.toolName);
}

export function findTranscript(tui: TUI): Container | undefined {
	// InteractiveMode mounts [document, pending, status, widgets, editor, widgets, footer]
	// in both modes. Its document is [header, resources, chat]. Fail open on layout changes.
	const document = tui.children?.[0];
	if (!(document instanceof Container) || document.constructor !== Container || document.children.length !== 3) return;
	const [header, resources, chat] = document.children;
	if (![header, resources, chat].every((child) => child instanceof Container && child.constructor === Container) ||
		!(chat instanceof Container) || Object.hasOwn(chat, "render") || Object.hasOwn(chat, "handleMouse")) return;
	return chat;
}

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "bun:test";
import { AgentSessionRuntime, createAgentSessionFromServices, createAgentSessionServices, InteractiveMode, SessionManager, SettingsManager, ToolExecutionComponent } from "@earendil-works/pi-coding-agent";
import { Text, stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import extension from "../src/index.ts";

// Exercise Pi's actual document layout, widget lifecycle and restored tool rows.
// Only the terminal device is synthetic; no interactive input or provider calls.
for (const preference of [undefined, "summary", "tree"]) for (const tuiMode of ["regular", "fullscreen"]) test(`Pi ${tuiMode} (${preference ?? "default"}) folds history and follows live activity and Ctrl+O`, async () => {
	const dir = await mkdtemp(join(tmpdir(), "pi-tool-summaries-"));
	const previous = { PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR, PI_OFFLINE: process.env.PI_OFFLINE };
	process.env.PI_CODING_AGENT_DIR = dir;
	process.env.PI_OFFLINE = "1";
	let runtime, mode;
	try {
		const tree = preference !== "summary";
		const settingsManager = SettingsManager.inMemory({ toolSummaries: preference && { mode: preference }, quietStartup: true, radiusIntroShown: true });
		const services = await createAgentSessionServices({
			cwd: dir, agentDir: dir, settingsManager,
			resourceLoaderOptions: {
				extensionFactories: [extension], noExtensions: true, noSkills: true,
				noPromptTemplates: true, noThemes: true, noContextFiles: true,
			},
		});
		const sessionManager = SessionManager.inMemory(dir);
		const timestamp = Date.now();
		sessionManager.appendMessage({ role: "assistant", provider: "fixture", api: "openai-responses", model: "fixture", timestamp,
			usage: { input: 1, output: 1, totalTokens: 2, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
			content: [{ type: "toolCall", id: "read-1", name: "read", arguments: { path: "example.ts" } }], stopReason: "toolUse" });
		sessionManager.appendMessage({ role: "toolResult", toolCallId: "read-1", toolName: "read", timestamp,
			content: [{ type: "text", text: "original tool output" }], isError: false });
		sessionManager.appendMessage({ role: "user", content: "Check the edit", timestamp });
		sessionManager.appendMessage({ role: "assistant", provider: "fixture", api: "openai-responses", model: "fixture", timestamp,
			usage: { input: 1, output: 1, totalTokens: 2, cacheRead: 0, cacheWrite: 0, cost: { total: 0 } },
			content: [{ type: "toolCall", id: "code-1", name: "codemode", arguments: { code: "private_script()" } }], stopReason: "toolUse" });
		sessionManager.appendMessage({ role: "toolResult", toolCallId: "code-1", toolName: "codemode", timestamp,
			content: [{ type: "text", text: "original script output" }], isError: false, details: { calls: [
				{ name: "read", status: "ok", args: '{"path":"dependency.ts"}' },
				{ name: "bash", status: "ok", args: '{"command":"bun test"}' },
				{ name: "edit", status: "ok", args: '{"path":"example.ts"}' },
				{ name: "bash", status: "error", args: '{"command":"bun test private.test.ts"}' },
			] } });
		const { session } = await createAgentSessionFromServices({ services, sessionManager });
		runtime = new AgentSessionRuntime(session, services, () => { throw new Error("Unexpected session replacement"); });
		const terminal = {
			columns: 100, rows: 30, kittyProtocolActive: false,
			start() {}, stop() {}, write() {}, moveBy() {}, hideCursor() {}, showCursor() {}, clearLine() {},
			clearFromCursor() {}, clearScreen() {}, setTitle() {}, setProgress() {}, setProgramStatus() {},
		};
		mode = new InteractiveMode(runtime, { tuiMode, terminal });
		await mode.init();
		const transcript = () => stripTerminalSequences(mode.chatContainer.render(100).join("\n"));
		assert.match(transcript(), /▸ Read example.ts/);
		assert.match(transcript(), /▸ Edited example.ts · bun test failed/);
		assert.doesNotMatch(transcript(), /original tool output|private|Tests passed|original script output/);
		assert.doesNotMatch(transcript(), /dependency.ts/);
		// Replay a live event against a known row to exercise Pi's real tool IDs.
		const start = { type: "tool_execution_start", toolCallId: "code-1", toolName: "codemode", args: {} };
		await session.extensionRunner.emit(start);
		assert.equal(transcript().includes("Read dependency.ts"), tree);
		await session.extensionRunner.emit({ ...start, parentToolCallId: "code-1", toolCallId: "inner" });
		assert.equal(transcript().includes("Read dependency.ts"), tree);
		mode.setToolsExpanded(true);
		assert.match(transcript(), /original tool output/);
		assert.match(transcript(), /original script output/);
		mode.setToolsExpanded(false);
		assert.equal(transcript().includes("Read dependency.ts"), tree);
		await session.extensionRunner.emit({ type: "message_start", message: { role: "user", content: "Next", timestamp } });
		assert.doesNotMatch(transcript(), /dependency.ts/);
		assert.match(transcript(), /▸ Read example.ts/);
		if (!preference) await exerciseLiveTree(mode, terminal, session, dir, tuiMode);
		await runtime.dispose();
		runtime = undefined;
		assert.equal(Object.hasOwn(mode.chatContainer, "render"), false);
	} finally {
		mode?.stop();
		await runtime?.dispose();
		for (const [key, value] of Object.entries(previous)) {
			if (value === undefined) delete process.env[key];
			else process.env[key] = value;
		}
		await rm(dir, { recursive: true, force: true });
	}
});

async function exerciseLiveTree(mode, terminal, session, dir, tuiMode) {
	const chat = mode.chatContainer;
	const ui = mode.renderer;
	for (let i = 0; i < 150; i++) {
		chat.addChild(new Text(`History ${i}`, 0, 0));
		const read = new ToolExecutionComponent("read", `read-old-${i}`, { path: `old-${i}.ts` }, {}, undefined, ui, dir);
		read.updateResult({ content: [] });
		chat.addChild(read);
	}
	chat.addChild(new Text("Live batch", 0, 0));
	const live = new ToolExecutionComponent("codemode", "stream", {}, {}, undefined, ui, dir);
	chat.addChild(live);
	await session.extensionRunner.emit({ type: "tool_execution_start", toolCallId: "stream", toolName: "codemode", args: {} });
	const screen = () => stripTerminalSequences(ui.getScreenLines().join("\n"));
	for (const [i, width] of [100, 100, 100, 32, 31, 80, 100].entries()) {
		terminal.columns = width;
		const calls = Array.from({ length: i + 2 }, (_, j) => ({
			name: "read", status: "ok", args: JSON.stringify({ path: `live-測試-${j}.ts` }),
		}));
		live.updateResult({ content: [], details: { calls } }, true);
		ui.renderNow();
		const lines = chat.render(width);
		assert.ok(lines.every(line => visibleWidth(line) <= width));
		assert.equal(lines.filter(line => line.includes("▾")).length, width >= 32 ? 1 : 0);
		if (tuiMode === "fullscreen") {
			if (i === 0) {
				ui.scrollToTop();
				ui.renderNow();
			}
			if (i < 3) {
				assert.match(screen(), /Read example.ts/);
				assert.doesNotMatch(screen(), /live-測試/);
			}
			if (i === 2) {
				ui.scrollToBottom();
				ui.renderNow();
			}
			if (i >= 2) assert.equal(screen().includes(`live-測試-${i + 1}.ts`), width >= 32);
		}
	}
}

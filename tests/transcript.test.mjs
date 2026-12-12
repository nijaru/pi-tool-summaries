import assert from "node:assert/strict";
import { test } from "bun:test";
import { AssistantMessageComponent, initTheme, ToolExecutionComponent, UserMessageComponent } from "@earendil-works/pi-coding-agent";
import { Container, Spacer, Text, stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import extension from "../src/index.ts";
import { attachToolSummaries } from "../src/transcript.ts";

initTheme("dark");
const theme = { fg: (_color, text) => text };
const plain = (lines) => lines.map((line) => stripTerminalSequences(line).trimEnd());
const resultText = (text) => [{ type: "text", text }];

function fixture(mode = "regular", view = "summary") {
	const document = new Container();
	const chat = new Container();
	for (const child of [new Container(), new Container(), chat]) document.addChild(child);
	let expanded = false;
	let redraws = 0;
	const tui = { mode, children: [document], requestRender() { redraws++; } };
	let latestCallId;
	const cleanup = attachToolSummaries(tui, theme, () => ({ view, expanded, latestCallId }));
	assert.ok(cleanup);
	return {
		chat, tui, cleanup,
		latest(id) { latestCallId = id; },
		tool(name, args, details, error = false, outputPad = 0, id = name) {
			const component = new ToolExecutionComponent(name, id, args, { showImages: false, outputPad }, undefined, tui, "/project");
			chat.addChild(component);
			if (details !== "running") {
				component.updateResult({ details, isError: error, content: resultText("Native preview") });
			}
			return component;
		},
		expand(value) { expanded = value; },
		redraws: () => redraws,
	};
}

function assistant(content, hide = true, stopReason = "toolUse") {
	return new AssistantMessageComponent({ content, stopReason, errorMessage: "Request failed" }, hide);
}

test("folds nested and sibling executions into one physical line without leaking inputs or outputs", () => {
	const { chat, tool, expand, cleanup } = fixture();
	chat.addChild(assistant([{ type: "thinking", thinking: "hidden thought" }, { type: "toolCall" }]));
	const code = tool("codemode", { code: "script_secret()" }, { calls: [
		{ name: "read", args: '{"path":"/project/README.md"}', status: "ok" },
		{ name: "edit", args: '{"path":"/project/src/測試.ts","oldText":"large paylo...', status: "ok" },
		{ name: "web_search", args: '{"query":"private query"}', status: "ok" },
	] });
	chat.addChild(assistant([{ type: "toolCall" }]));
	tool("web_fetch", { url: "https://secret.example" });
	assert.deepEqual(plain(chat.render(120)), ["▸ Edited src/測試.ts · Searched web · Fetched a page"]);
	assert.equal(chat.render(20).length, 1);
	assert.ok(visibleWidth(chat.render(20)[0]) <= 20);
	expand(true);
	code.setExpanded(true);
	assert.match(plain(chat.render(120)).join("\n"), /Native preview/);
	assert.doesNotMatch(plain(chat.render(120)).join("\n"), /▸ Edited/);
	cleanup();
	assert.equal(Object.hasOwn(chat, "render"), false);
	assert.equal(Object.hasOwn(chat, "handleMouse"), false);
});

test("keeps prose, visible thinking, other components, and request errors as boundaries", () => {
	const { chat, tool } = fixture();
	tool("read", { path: "one" });
	chat.addChild(assistant([{ type: "text", text: "Assistant prose" }]));
	tool("edit", { path: "two" });
	chat.addChild(assistant([{ type: "thinking", thinking: "Visible thought" }], false));
	tool("write", { path: "three" });
	tool("ask_user_question", { question: "Choose A or B" });
	chat.addChild(new Text("Custom notice", 0, 0));
	chat.addChild(assistant([], true, "error"));
	const lines = plain(chat.render(120));
	assert.deepEqual(lines.filter((line) => line.startsWith("▸")), ["▸ Read one", "▸ Edited two", "▸ Wrote three"]);
	for (const text of ["Assistant prose", "Visible thought", "Choose A or B", "Custom notice", "Request failed"]) {
		assert.ok(lines.some((line) => line.includes(text)), text);
	}
});

test("live activity stays one row; nested failure stays visible and is counted once", () => {
	const { chat, tool } = fixture();
	const code = tool("codemode", { code: "not shown" }, "running");
	assert.deepEqual(plain(chat.render(100)), ["▸ Working…"]);
	const calls = [
		{ name: "bash", args: '{"command":"bun test private-file"}', status: "error" },
		{ name: "edit", args: '{"path":"struck.ts"}', status: "cancelled" },
	];
	code.updateResult({ details: { calls }, content: resultText("raw failure") }, true);
	assert.deepEqual(plain(chat.render(100)), ["▸ Command failed: bun test · Working… · 1 cancelled"]);
	code.updateResult({ details: { calls }, isError: true, content: resultText("raw failure") });
	assert.deepEqual(plain(chat.render(100)), ["▸ Command failed: bun test · 1 cancelled"]);
});

test("owned web tools show result counts and structured failures without query or URL text", () => {
	const { chat, tool } = fixture();
	tool("web_search", { query: "private query" }, { results: [{ url: "https://secret.example" }] });
	assert.deepEqual(plain(chat.render(120)), ["▸ Searched web · 1 result"]);
	tool("web_research", { question: "private question" }, { stopReason: "provider-error", warnings: [{ message: "private detail" }] });
	assert.deepEqual(plain(chat.render(120)), ["▸ Searched web · 1 result · 1 failed call · 1 warning"]);
});

test("leads with changes and verified tests, without making recovered calls the headline", () => {
	const { chat, tool } = fixture();
	tool("read", { path: "notes.txt" });
	tool("bash", { command: "git status" });
	tool("edit", { path: "src/feature.ts" }, undefined, true);
	tool("edit", { path: "src/feature.ts" });
	tool("codemode", { code: "not shown" }, { calls: [
		{ name: "bash", args: '{"command":"bun test"}', status: "ok" },
		{ name: "web_search", args: '{"query":"private query"}', status: "ok" },
	] });
	assert.deepEqual(plain(chat.render(120)), ["▸ Edited src/feature.ts · Tests passed · Searched web · 1 failed call"]);
	const narrow = plain(chat.render(30));
	assert.equal(narrow.length, 1);
	assert.match(narrow[0], /1 failed call$/);
	assert.ok(visibleWidth(narrow[0]) <= 30);
});

test("does not infer test success from shell compounds or mixed test results", () => {
	const { chat, tool } = fixture();
	tool("bash", { command: "bun test || true" });
	assert.deepEqual(plain(chat.render(120)), ["▸ Ran a command"]);
	tool("bash", { command: "bun test" });
	tool("bash", { command: "npm test" }, undefined, true);
	assert.deepEqual(plain(chat.render(120)), ["▸ 2 commands · npm test failed"]);
});

test("a test verdict does not move past later changes, even inside Codemode", () => {
	const { chat, tool } = fixture();
	tool("bash", { command: "bun test" });
	tool("edit", { path: "app.ts" });
	assert.deepEqual(plain(chat.render(100)), ["▸ Tests passed · Edited app.ts"]);
	tool("codemode", {}, { calls: [
		{ name: "bash", status: "ok", args: '{"command":"npm test"}' },
		{ name: "write", status: "ok", args: '{"path":"app.test.ts"}' },
	] });
	assert.deepEqual(plain(chat.render(100)), ["▸ Edited app.ts · Tests passed · Wrote app.test.ts"]);
	tool("bash", { command: "bun test" });
	assert.deepEqual(plain(chat.render(100)), ["▸ Edited app.ts · Wrote app.test.ts · Tests passed"]);
});

test("a targeted rerun supersedes the green headline and keeps its arguments private", () => {
	const { chat, tool } = fixture();
	tool("edit", { path: "app.ts" });
	tool("bash", { command: "bun test" });
	const rerun = tool("bash", { command: "bun test private.test.ts" }, "running");
	assert.doesNotMatch(plain(chat.render(100))[0], /passed|private/);
	rerun.updateResult({ isError: true, content: resultText("private output") });
	assert.deepEqual(plain(chat.render(100)), ["▸ Edited app.ts · bun test failed"]);
	assert.match(plain(chat.render(14))[0], /failed/);
});

test("nested checks keep safe failure labels and count other failures", () => {
	const { chat, tool } = fixture();
	tool("codemode", {}, { calls: [
		{ name: "edit", status: "ok", args: '{"path":"app.ts"}' },
		{ name: "bash", status: "error", args: '{"command":"bun run check --private"}' },
		{ name: "bash", status: "error", args: '{"command":"private command"}' },
	] }, true);
	assert.deepEqual(plain(chat.render(100)), ["▸ Edited app.ts · bun run check failed · 1 other failure"]);
});

test("do not blame a named check for failure of a shell compound", () => {
	const { chat, tool } = fixture();
	tool("bash", { command: "bun test && private-command" }, undefined, true);
	assert.deepEqual(plain(chat.render(80)), ["▸ Command failed"]);
});

test("adds one gap after prose, reuses existing padding, and aligns with the message inset", () => {
	const { chat, tool } = fixture();
	chat.addChild(new Text("Prose", 1, 0));
	tool("read", { path: "one" }, undefined, false, 1);
	tool("read", { path: "two" }, undefined, false, 1);
	chat.addChild(new Text("Notice", 1, 1));
	tool("write", { path: `/${"long/".repeat(20)}script.py` }, undefined, false, 1);
	assert.deepEqual(plain(chat.render(120)), [" Prose", "", " ▸ 2 reads", "", " Notice", "", " ▸ Wrote …/script.py"]);
});

test("prompt-card padding does not replace the unpainted activity gap", () => {
	for (const existingGap of [false, true]) {
		const { chat, tool } = fixture();
		const prompt = new UserMessageComponent("Please check this.");
		chat.addChild(prompt);
		if (existingGap) chat.addChild(new Spacer(1));
		tool("read", { path: "one" }, "running", false, 1);
		const lines = chat.render(80);
		const promptLines = prompt.render(80);
		assert.deepEqual(lines.slice(0, promptLines.length), promptLines);
		assert.deepEqual(lines.slice(promptLines.length), ["", " ▸ Reading one…"]);
	}
});

test("asked questions retain the user's answer without the tool envelope and keep their own gap", () => {
	const { chat, tool, expand } = fixture();
	tool("read", { path: "before.txt" });
	const question = tool("ask_user_question", { questions: [{ question: "How should we proceed?" }] }, "running", false, 1);
	assert.deepEqual(plain(chat.render(100)), ["▸ Read before.txt", "", " Waiting for your answer…"]);
	question.updateResult({
		content: resultText("User has answered your questions. You can now continue."),
		details: { cancelled: false, answers: [{ question: "How should we proceed?", kind: "custom", answer: "Keep it \u001b[31mcompact\u001b[0m." }] },
	});
	tool("web_fetch", { url: "https://example.test/1" });
	tool("web_fetch", { url: "https://example.test/2" });
	assert.deepEqual(plain(chat.render(100)), ["▸ Read before.txt", "", " Q: How should we proceed?", " You: Keep it compact.", "", "▸ 2 pages fetched"]);
	expand(true);
	question.setExpanded(true);
	const native = plain(chat.render(100)).join("\n");
	assert.match(native, /User has answered your questions/);
	assert.doesNotMatch(native, /▸ 2 pages fetched/);
});

test("question summaries preserve multi-select and notes, and never report declined drafts as final", () => {
	const { chat, tool } = fixture();
	const reply = {
		question: "Which files should we update?", kind: "multi", answer: null,
		selected: ["設定.ts", "README.md"], notes: "Only those two.", preview: "Irrelevant option preview",
	};
	tool("ask_user_question", {}, { cancelled: false, answers: [reply], globalNote: "Do not release." });
	assert.deepEqual(plain(chat.render(120)), ["Q: Which files should we update?", "You: 設定.ts, README.md", "Note: Only those two.", "Note: Do not release."]);
	assert.ok(chat.render(10).every((line) => visibleWidth(line) <= 10));
	tool("ask_user_question", {}, { cancelled: true, answers: [reply] });
	assert.deepEqual(plain(chat.render(120)).slice(-2), ["", "Question declined"]);
});

test("an unrecognized question result keeps its native card but does not borrow its painted padding", () => {
	const { chat, tool } = fixture();
	const question = tool("ask_user_question", { question: "Preserve me?" });
	const native = question.render(80);
	tool("read", { path: "after.txt" });
	assert.deepEqual(chat.render(80), [...native, "", "▸ Read after.txt"]);
});

test("legacy TPS cards neither interrupt activity nor reappear on expansion", () => {
	const { chat, tool, expand } = fixture();
	class CustomEntryComponent extends Container {
		entry = { type: "custom", customType: "tps-metric" };
		render() { return ["", "legacy timing row", ""]; }
	}
	tool("read", { path: "one" });
	chat.addChild(new CustomEntryComponent());
	tool("read", { path: "two" });
	assert.deepEqual(plain(chat.render(120)), ["▸ 2 reads"]);
	expand(true);
	const native = plain(chat.render(120)).join("\n");
	assert.match(native, /Native preview/);
	assert.doesNotMatch(native, /legacy timing row/);
});

test("a fullscreen click opens only its own group and can close it again", () => {
	const { chat, tool, redraws } = fixture("fullscreen");
	tool("read", { path: "first" });
	tool("read", { path: "also-first" });
	chat.addChild(new Text("Boundary", 0, 0));
	tool("read", { path: "second" });
	const clickFirst = () => chat.handleMouse({ type: "click", button: "left", x: 0, y: 0, screenX: 0, screenY: 0, width: 80, height: chat.render(80).length });
	assert.ok(clickFirst()?.handled);
	const lines = plain(chat.render(80));
	assert.equal(lines[0], "▾ 2 reads");
	assert.equal(lines.at(-1), "▸ Read second");
	assert.deepEqual(lines.slice(1, 3), [" ├ Read first", " └ Read also-first"]);
	assert.ok(!lines.some((line) => line.includes("Native preview")));
	const clickChild = chat.handleMouse({ type: "click", button: "left", x: 2, y: 1, screenX: 2, screenY: 1, width: 80, height: lines.length });
	assert.ok(!clickChild?.handled);
	assert.ok(clickFirst()?.handled);
	assert.deepEqual(plain(chat.render(80)), ["▸ 2 reads", "Boundary", "", "▸ Read second"]);
	assert.equal(redraws(), 2);
});

test("regular mode keeps the latest batch open through notices and prose, then moves to the next batch", () => {
	const { chat, tool, latest } = fixture("regular", "tree");
	tool("read", { path: "history.ts" }, undefined, false, 0, "history");
	chat.addChild(new UserMessageComponent("Run a check."));
	const code = tool("codemode", { code: "script_secret()" }, "running", false, 0, "current");
	latest("current");
	code.updateResult({ content: resultText("raw output"), details: { calls: [
		{ name: "read", status: "ok", args: '{"path":"/project/src/worker.ts"}' },
		{ name: "edit", status: "ok", args: '{"path":"src/worker.ts","oldText":"payload"}' },
		{ name: "bash", status: "running", args: '{"command":"bun test"}' },
	] } }, true);
	assert.deepEqual(plain(chat.render(120)).slice(-2), ["▾ Running bun test… · Edited src/worker.ts", " └ Read src/worker.ts"]);
	assert.equal(plain(chat.render(120))[0], "▸ Read history.ts");
	code.updateResult({ content: resultText("raw output"), details: { calls: [
		{ name: "edit", status: "ok", args: '{"path":"src/worker.ts"}' },
		{ name: "bash", status: "ok", args: '{"command":"bun test"}' },
	] } });
	assert.deepEqual(plain(chat.render(120)).slice(-2), ["▾ Edited src/worker.ts · Tests passed", " └ Ran bun test · passed"]);
	chat.addChild(new Text("Provider notice", 0, 0));
	chat.addChild(assistant([{ type: "text", text: "All done." }], true, "stop"));
	assert.ok(plain(chat.render(120)).includes(" └ Ran bun test · passed"));
	tool("read", { path: "next.ts" }, "running", false, 0, "next");
	latest("next");
	const lines = plain(chat.render(120));
	assert.ok(lines.includes("▸ Edited src/worker.ts · Tests passed"));
	assert.equal(lines.at(-1), "▸ Reading next.ts…");
});

test("a single read recovers a complete path from bounded args without inventing a filename", () => {
	const { chat, tool, latest } = fixture("regular", "tree");
	const code = tool("codemode", { code: "secret" }, { calls: [
		{ name: "read", status: "ok", args: '{"offset":20,"path":"src/actual.ts"...' },
	] });
	latest("codemode");
	assert.deepEqual(plain(chat.render(80)), ["▸ Read src/actual.ts"]);
	for (const args of ['{"path":"/truncated/fi...', '{"content":"\\"path\\":\\"bogus.ts\\"...', '{"other":{"path":"nested.ts"},...']) {
		code.updateResult({ content: resultText("raw"), details: { calls: [{ name: "read", status: "ok", args }] } });
		assert.deepEqual(plain(chat.render(80)), ["▸ Read a file"]);
	}
});

test("separator text in a filename cannot hide a different tree action", () => {
	const { chat, tool, latest } = fixture("regular", "tree");
	tool("read", { path: "config.ts" });
	tool("edit", { path: "folder · Read config.ts · notes.md" });
	latest("edit");
	assert.deepEqual(plain(chat.render(100)), [
		"▾ Edited folder · Read config.ts · notes.md",
		" └ Read config.ts",
	]);
});

test("a batch of generic commands never opens a tree", () => {
	const { chat, tool, latest } = fixture("regular", "tree");
	tool("bash", { command: "printf 'one'" }, undefined, false, 0, "a");
	tool("bash", { command: "printf 'two'" }, undefined, false, 0, "b");
	latest("b");
	assert.deepEqual(plain(chat.render(80)), ["▸ 2 commands"]);
});

test("a small live tree uses four rows at most and never exposes commands or URLs", () => {
	const { chat, tool, latest } = fixture("regular", "tree");
	const calls = [
		...Array.from({ length: 5 }, (_, i) => ({ name: "read", status: "ok", args: JSON.stringify({ path: `file-${i}.ts` }) })),
		{ name: "web_search", status: "ok", args: '{"query":"secret query"}' },
		{ name: "web_fetch", status: "ok", args: '{"url":"https://example.test/secret"}' },
		{ name: "bash", status: "ok", args: '{"command":"shell_secret()"}' },
		{ name: "bash", status: "error", args: '{"command":"bun test private-file"}' },
	];
	tool("codemode", { code: "script_secret()" }, { calls });
	latest("codemode");
	assert.deepEqual(plain(chat.render(120)).slice(1), [" ├ 3 earlier actions", " ├ Read file-3.ts", " ├ Read file-4.ts", " └ bun test · failed"]);
	for (const width of [1, 8, 14, 30]) {
		const lines = chat.render(width);
		assert.equal(lines.length, 5);
		assert.ok(lines.every((line) => visibleWidth(line) <= width));
	}
	assert.match(plain(chat.render(14)).at(-1), /failed/);
	latest(undefined);
	assert.equal(chat.render(80).length, 1);
});

test("summary is default, and opt-in tree adds only useful details", async () => {
	const chat = new Container();
	const document = new Container();
	for (const child of [new Container(), new Container(), chat]) document.addChild(child);
	const tui = { mode: "regular", children: [document], requestRender() {} };
	const hooks = {};
	let command, widget;
	const notices = [];
	const ctx = { mode: "tui", hasUI: true, ui: {
		setWidget(_name, factory) {
			widget?.dispose?.();
			widget = factory?.(tui, theme);
		},
		getToolsExpanded() { return false; },
		notify(message) { notices.push(message); },
	} };
	extension({ registerCommand(_name, registration) { command = registration.handler; }, on(name, handler) { hooks[name] = handler; } });
	await hooks.session_start({}, ctx);
	chat.addChild(new ToolExecutionComponent("read", "root", { path: "current.ts" }, { outputPad: 0 }, undefined, tui, "/project"));
	await hooks.tool_execution_start({ toolCallId: "root", toolName: "read", parentToolCallId: "codemode" }, ctx);
	assert.deepEqual(plain(chat.render(80)), ["▸ Reading current.ts…"]);
	await hooks.tool_execution_start({ toolCallId: "root", toolName: "read" }, ctx);
	const second = new ToolExecutionComponent("read", "second", { path: "other.ts" }, { outputPad: 0 }, undefined, tui, "/project");
	second.updateResult({ content: resultText("Native preview") });
	chat.addChild(second);
	assert.deepEqual(plain(chat.render(80)), ["▸ Reading current.ts… · Read other.ts"]);
	const third = new ToolExecutionComponent("read", "third", { path: "third.ts" }, { outputPad: 0 }, undefined, tui, "/project");
	third.updateResult({ content: resultText("Native preview") });
	chat.addChild(third);
	assert.deepEqual(plain(chat.render(80)), ["▸ Reading current.ts… · 2 reads"]);
	await command("tree", ctx);
	assert.deepEqual(plain(chat.render(80)), ["▾ Reading current.ts… · 2 reads", " ├ Read other.ts", " └ Read third.ts"]);
	await command("", ctx);
	assert.doesNotMatch(plain(chat.render(80)).join("\n"), /▾/);
	await command("", ctx);
	assert.deepEqual(notices, ["Tool summaries: tree", "Tool summaries: off", "Tool summaries: tree"]);
	assert.equal(chat.render(80).length, 3);
	await hooks.message_start({ message: { role: "assistant" } }, ctx);
	assert.equal(chat.render(80).length, 3);
	await hooks.message_start({ message: { role: "user" } }, ctx);
	assert.deepEqual(plain(chat.render(80)), ["▸ Reading current.ts… · 2 reads"]);
	await hooks.session_shutdown({}, ctx);
	assert.equal(widget, undefined);
	assert.equal(Object.hasOwn(chat, "render"), false);
});

test("narrow headlines keep failures visible with or without a completed action", () => {
	const { chat, tool } = fixture();
	tool("bash", { command: "git diff --check" }, undefined, true);
	assert.match(plain(chat.render(12))[0], /failed/);
	tool("edit", { path: "app.ts" });
	assert.deepEqual(plain(chat.render(100)), ["▸ Edited app.ts · git diff --check failed"]);
	for (let width = 1; width < 80; width++) {
		const [line] = chat.render(width);
		assert.ok(visibleWidth(line) <= width);
		if (width >= 8) assert.match(plain([line])[0], /failed/);
	}
});

test("a new native renderer installed during the session survives disposal", () => {
	const { chat, cleanup } = fixture();
	const replacement = chat.render = () => ["New renderer"];
	cleanup();
	assert.equal(chat.render, replacement);
	assert.equal(Object.hasOwn(chat, "handleMouse"), false);
});

test("leaves an already customized transcript alone", () => {
	const chat = new Container();
	const document = new Container();
	for (const child of [new Container(), new Container(), chat]) document.addChild(child);
	const render = chat.render = () => ["original"];
	const mouse = chat.handleMouse = () => ({ handled: true });
	const dispose = attachToolSummaries({ children: [document] }, theme, () => ({ view: "summary", expanded: false }));
	assert.equal(dispose, undefined);
	assert.equal(chat.render, render);
	assert.equal(chat.handleMouse, mouse);
});

test("fails open on an unfamiliar layout and only attaches from the UI hook", async () => {
	assert.equal(attachToolSummaries({ children: [new Text("unrelated", 0, 0)] }, theme, () => ({ view: "tree", expanded: false })), undefined);
	const hooks = {};
	extension({ registerCommand() {}, on(event, handler) { hooks[event] = handler; } });
	let installed = false;
	const ui = { setWidget(_key, setup, options) { installed = true; assert.equal(options.placement, "belowEditor"); assert.equal(typeof setup, "function"); } };
	await hooks.session_start({}, { mode: "print", hasUI: false, ui });
	await hooks.session_start({}, { mode: "rpc", hasUI: true, ui });
	assert.ok(!installed);
	await hooks.session_start({}, { mode: "tui", hasUI: true, ui });
	assert.ok(installed);
});

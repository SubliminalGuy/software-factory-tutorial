// @vitest-environment happy-dom

import { LinkExtension } from "@marky/editor";
import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { act, type ReactNode } from "react";
// @ts-expect-error This package does not ship @types/react-dom; the test only
// needs createRoot's render/unmount surface.
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LinkPopover } from "./LinkPopover";
import { SmartLinkExtension } from "./SmartLinkExtension";

type Root = {
	render(children: ReactNode): void;
	unmount(): void;
};

const editors: Editor[] = [];
const roots: Root[] = [];

(
	globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
	act(() => {
		for (const root of roots) root.unmount();
	});
	roots.length = 0;
	for (const editor of editors) editor.destroy();
	editors.length = 0;
	document.body.replaceChildren();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

const AUTOFILLED_URL = "https://example.com";

describe("LinkPopover clipboard autofill", () => {
	it("selects the autofilled URL so a following paste replaces it", async () => {
		const { editor } = setup();
		stubClipboardReadText(AUTOFILLED_URL);

		act(() => {
			editor.commands.toggleLinkAtSelection();
		});
		await act(async () => {});

		const input = actionsInput();
		expect(input.value).toBe(AUTOFILLED_URL);
		// The regression: the autofill collapsed the selection the popover made
		// on open, so the caret sat at the end and paste appended a second copy.
		expect(input.selectionStart).toBe(0);
		expect(input.selectionEnd).toBe(AUTOFILLED_URL.length);
		expect(markHrefForText(editor, "hello")).toBe(AUTOFILLED_URL);

		await act(async () => {
			pasteText(input, "https://other.example");
		});
		expect(input.value).toBe("https://other.example");
		expect(markHrefForText(editor, "hello")).toBe("https://other.example");
	});
});

function setup() {
	const editor = new Editor({
		element: document.createElement("div"),
		extensions: [
			StarterKit.configure({ link: false }),
			LinkExtension,
			SmartLinkExtension,
		],
		content: "hello world",
	});
	editors.push(editor);

	const viewport = document.createElement("div");
	viewport.append(editor.view.dom);
	document.body.append(viewport);

	const container = document.createElement("div");
	viewport.append(container);
	const root = createRoot(container);
	roots.push(root);
	act(() => {
		root.render(
			<LinkPopover
				editor={editor}
				containerRef={{ current: container }}
				viewportRef={{ current: viewport }}
				wikiTargets={[]}
				onOpenExternalLink={vi.fn()}
				onOpenWikiLink={vi.fn()}
			/>,
		);
	});

	// Select "hello" (positions 1–6) like a user selecting text before Cmd+K.
	act(() => {
		editor.view.dispatch(
			editor.state.tr.setSelection(
				TextSelection.create(editor.state.doc, 1, 6),
			),
		);
	});

	return { editor, viewport };
}

function stubClipboardReadText(text: string) {
	Object.defineProperty(navigator, "clipboard", {
		configurable: true,
		value: { readText: vi.fn(async () => text) },
	});
}

function actionsInput(): HTMLInputElement {
	const input = document.querySelector<HTMLInputElement>(
		'input[placeholder="⌫ to remove link"]',
	);
	expect(input).toBeInstanceOf(HTMLInputElement);
	if (!input) throw new Error("actions-mode URL input not rendered");
	return input;
}

function pasteText(input: HTMLInputElement, text: string) {
	const dataTransfer = new DataTransfer();
	dataTransfer.setData("text/plain", text);
	const canceled = !input.dispatchEvent(
		new ClipboardEvent("paste", {
			clipboardData: dataTransfer,
			bubbles: true,
			cancelable: true,
		}),
	);
	if (canceled) return;
	// The environment performed no default paste action; reproduce the browser
	// semantics for a paste over the input's current selection, then let React
	// observe the change the same way it would natively.
	const selectionStart = input.selectionStart ?? input.value.length;
	const selectionEnd = input.selectionEnd ?? input.value.length;
	const nextValue =
		input.value.slice(0, selectionStart) +
		text +
		input.value.slice(selectionEnd);
	const setter = Object.getOwnPropertyDescriptor(
		HTMLInputElement.prototype,
		"value",
	)?.set;
	setter?.call(input, nextValue);
	input.dispatchEvent(new Event("input", { bubbles: true }));
}

function markHrefForText(editor: Editor, text: string): string | null {
	let href: string | null = null;
	editor.state.doc.descendants((node) => {
		if (!node.isText || node.text !== text) return true;
		const linkMark = node.marks.find((mark) => mark.type.name === "link");
		if (!linkMark) return false;
		href = (linkMark.attrs as { href: unknown }).href as string;
		return false;
	});
	return href;
}

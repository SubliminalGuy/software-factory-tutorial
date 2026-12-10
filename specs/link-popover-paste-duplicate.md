# Fix link popover paste duplicating the autofilled URL

## Summary

When a URL is on the clipboard, Cmd+K on selected text autofills the link
popover's URL input from the clipboard. Pasting (Cmd+V) afterwards appends a
second copy (`https://example.comhttps://example.com`) instead of replacing the
autofilled URL. The autofill resolves after the popover's focus+select of the
input, and the state update that writes the URL into the controlled input
collapses the input's selection — so paste has nothing to replace and inserts
at the caret. This spec fixes the popover so the autofilled URL is fully
selected after the autofill lands, making paste replace it natively.

Issue: https://github.com/SubliminalGuy/software-factory-tutorial/issues/9

## Behavior

1. Cmd+K on selected text with a valid clipboard URL opens the popover in
   actions mode with the URL autofilled (existing behavior, unchanged).
2. After the autofill lands, the URL input's entire value is selected
   (`selectionStart === 0`, `selectionEnd === value.length`).
3. Pasting while that selection is intact replaces the whole input value with
   the pasted text; the document link mark ends up with a single URL.
4. If the user edits the value or moves the caret after the autofill, paste
   behaves natively (insert at caret / replace a manual selection).
5. If focus has left the input by the time the autofill resolves, the value and
   link mark still update, but focus is not stolen and no re-select happens.
6. Clipboard content that fails `canAutofillLinkFromClipboard` triggers no
   autofill and no selection change (existing guard, unchanged).

## Technical design

- File: `packages/ui/src/editor/LinkPopover.tsx` only.
- In the `FOCUS_LINK_POPOVER_EVENT` handler's clipboard `.then()` (lines
  942–952): after `setHrefValue(href)`, set a pending-ref flag (e.g.
  `autofillSelectPendingRef`).
- New `useLayoutEffect` (or an extension of the mode-change effect at lines
  995–1003) watching `hrefValue`: when the flag is set, clear it and, if the
  mode is `actions` and `inputRef.current` is the active element, call
  `inputRef.current?.select()`. Running after React commits the value keeps the
  selection intact.
- No changes to `SmartLinkExtension.ts`, `updateLinkMark`,
  `handleExistingLinkInput`, or the creating-mode input.
- Test: happy-dom integration test alongside the existing component tests
  (harness per `SelectionFormattingToolbar.test.tsx` / `ReviewCommentPopover.test.tsx`):
  real tiptap editor with the Link extension, select text, run
  `toggleLinkAtSelection`, stub `navigator.clipboard.readText`, then assert the
  input is fully selected after the autofill and that a synthesized paste
  yields a single URL in both the input and the document's link mark.

## Decisions

- **Restore full selection after autofill, not a paste-event handler.**
  Options: (a) re-select the input content once the autofill's state update
  lands; (b) add an `onPaste` handler that replaces the whole value when the
  input is untouched since autofill; (c) both. Winner: (a). The popover already
  establishes "select all on open" as its UX (the mode-change effect at lines
  995–1003); the bug is that the autofill's async state update silently undoes
  it. Restoring the selection keeps native paste — keyboard and context-menu —
  doing the replace, with no new paste-handling code or "untouched since
  autofill" state to maintain. (b) duplicates native selection behavior and
  only covers the paste event; (c) would be redundant.

## Assumptions

- Paste only replaces the whole value while the input is untouched since the
  autofill (i.e. the selection the fix restores is still intact). Once the user
  edits the value or moves the caret, standard caret-insert semantics apply.
  The issue's expected behavior covers the untouched case; no answer was given
  for the edited case.
- The creating-mode (`[[`) popover is unaffected and stays as-is; it has no
  clipboard autofill.

## Out of scope

- Changing which clipboard values qualify for autofill
  (`canAutofillLinkFromClipboard`).
- The preview popover, wiki-link behavior, and clipboard-permission error
  handling.
- The link-creation (`[[`) flow and its input.

## Validation

- New integration test (red on revert: with the bug, the selection assertion
  fails because the caret sits at the end of the autofilled URL).
- `pnpm check` and `pnpm check:react-compiler` (repo rule after React changes);
  `pnpm build:desktop`.
- Manual: copy a URL, select text, Cmd+K, Cmd+V → the input and the document
  link show the URL once. Captured as a screenshot in the PR (ui-verification
  skill).

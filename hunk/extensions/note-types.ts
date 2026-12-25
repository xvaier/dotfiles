import { type KeyEvent, SyntaxStyle, TextareaRenderable } from "@opentui/core";
import type { HunkExtensionAPI } from "hunkdiff/extension";

// Tab and shift+tab switch the type of the note being written, shown as "[ISSUE] " in
// front of its text. Hunk has no note types and no API for its comment box, so this changes
// the text box that Hunk shares with extensions, and the type is part of the saved text.
const types = [
  { name: "ISSUE", color: "#f38ba8" },
  { name: "SUGGESTION", color: "#89b4fa" },
  { name: "QUESTION", color: "#f9e2af" },
  { name: "NIT", color: "#fab387" },
];

// Hunk's feedback form uses the same kind of text box
const isNote = (box: TextareaRenderable) => box.placeholder === "Write a note…";

const styles = SyntaxStyle.create();
const styleIds = types.map(({ name, color }) => styles.registerStyle(name, { fg: color, bold: true }));

const prefix = (type: number) => (type < 0 ? "" : `[${types[type]!.name}] `);
const typeOf = (text: string) => types.findIndex((_, type) => text.startsWith(prefix(type)));

function paint(box: TextareaRenderable) {
  const type = typeOf(box.plainText);
  box.syntaxStyle = styles;
  box.clearAllHighlights();
  if (type >= 0) {
    box.addHighlightByCharRange({ start: 0, end: prefix(type).length - 1, styleId: styleIds[type]! });
  }
}

function switchType(box: TextareaRenderable, by: number) {
  const text = box.plainText;
  const current = typeOf(text);
  // No type is one of the choices, so there is one more than there are types
  const next = ((current + 1 + by + types.length + 1) % (types.length + 1)) - 1;
  const cursor = box.cursorOffset - prefix(current).length;
  box.replaceText(prefix(next) + text.slice(prefix(current).length));
  box.cursorOffset = Math.max(0, cursor) + prefix(next).length;
}

export default function (hunk: HunkExtensionAPI) {
  const { focus, handleKeyPress } = TextareaRenderable.prototype;

  TextareaRenderable.prototype.handleKeyPress = function (key: KeyEvent) {
    if (!isNote(this)) return handleKeyPress.call(this, key);
    const tab = key.name === "tab" && !key.ctrl && !key.meta;
    if (tab) switchType(this, key.shift ? -1 : 1);
    const handled = tab || handleKeyPress.call(this, key);
    paint(this);
    return handled;
  };

  // An existing note opens with its type already in the text
  TextareaRenderable.prototype.focus = function () {
    focus.call(this);
    if (isNote(this)) paint(this);
  };

  hunk.on("shutdown", () => {
    Object.assign(TextareaRenderable.prototype, { focus, handleKeyPress });
  });
}

import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { matchesKey, truncateToWidth, visibleWidth, wrapTextWithAnsi } from "@earendil-works/pi-tui";

type Decision = {
  title: string;
  confirm: string;
  cancel?: string;
  warning: string;
  summary: string[];
  facts?: [string, string][];
  sections?: { label: string; lines: string[] }[];
};

// Show control characters literally, particularly in shell commands and filenames.
const safe = (text: string) => text.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
  c => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

export async function decision(ctx: ExtensionContext, spec: Decision, signal?: AbortSignal) {
  if (signal?.aborted) return false;
  if (ctx.mode !== "tui") {
    const sections = [{ label: "Summary", lines: spec.summary }, ...(spec.sections ?? [])];
    const facts = spec.facts?.map(([label, value]) => `${label}: ${value}`) ?? [];
    const message = [spec.warning, ...facts, ...sections.flatMap(s => [s.label, ...s.lines])].join("\n");
    return !!(await ctx.ui.confirm(spec.title, message, { signal })) && !signal?.aborted;
  }

  return await choose(ctx, spec, [spec.cancel ?? "Cancel", spec.confirm], signal) === spec.confirm;
}

export async function choose(ctx: ExtensionContext, spec: Omit<Decision, "confirm" | "cancel">, actions: string[], signal?: AbortSignal) {
  const sections = [{ label: "Summary", lines: spec.summary }, ...(spec.sections ?? [])];
  const result = await ctx.ui.custom<string | undefined>((tui, theme, keys, done) => {
    let selected = 0, tab = 0, offset = 0, limit = 0;
    const abort = () => done(undefined);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    return {
      invalidate() {},
      dispose() { signal?.removeEventListener("abort", abort); },
      handleInput(data) {
        if (keys.matches(data, "tui.select.cancel")) return done(undefined);
        if (keys.matches(data, "tui.select.confirm")) return done(actions[selected]);
        if (matchesKey(data, "left")) selected = Math.max(0, selected - 1);
        else if (matchesKey(data, "right")) selected = Math.min(actions.length - 1, selected + 1);
        else if (keys.matches(data, "tui.select.up")) offset = Math.max(0, offset - 1);
        else if (keys.matches(data, "tui.select.down")) offset = Math.min(limit, offset + 1);
        else if (sections.length > 1 && (keys.matches(data, "tui.input.tab") || matchesKey(data, "shift+tab"))) {
          tab = (tab + (matchesKey(data, "shift+tab") ? -1 : 1) + sections.length) % sections.length;
          offset = 0;
          selected = 0;
        } else return;
        tui.requestRender();
      },
      render(width) {
        const w = Math.max(1, width);
        const wrap = (line: string) => wrapTextWithAnsi(line, w);
        const border = (n: number) => theme.fg("border", "─".repeat(Math.max(0, n)));
        const title = `${border(2)} ${theme.fg("accent", theme.bold(spec.title))} `;
        const header = [title + border(w - visibleWidth(title))];
        if (sections.length > 1) {
          const tabs = sections.map((s, i) => i === tab ? theme.fg("accent", `[${s.label}]`) : theme.fg("muted", s.label));
          header.push(...wrap(tabs.join("   ")));
        }
        const warning = wrap(theme.fg("warning", `! ${safe(spec.warning)}`));
        const action = (label: string, active: boolean) => active
          ? theme.bg("selectedBg", theme.fg("accent", theme.bold(`[ ${label} ]`))) : theme.fg("muted", `  ${label}  `);
        const buttons = wrap(actions.map((label, i) => action(label, i === selected)).join("  "));
        const body = sections[tab].lines.flatMap(line => wrap(safe(line)));
        if (tab === 0 && spec.facts) {
          const labelWidth = Math.max(...spec.facts.map(([label]) => visibleWidth(label))) + 2;
          for (const [label, value] of spec.facts) {
            const prefix = theme.fg("muted", label.padEnd(labelWidth));
            body.push(...wrap(prefix + safe(value)));
          }
        }
        const available = Math.max(1, tui.terminal.rows - 9 - header.length - warning.length - buttons.length);
        const height = Math.min(tab ? 12 : 6, available);
        limit = Math.max(0, body.length - height);
        offset = Math.min(offset, limit);
        const scroll = limit ? `↑↓ ${offset + 1}–${Math.min(offset + height, body.length)}/${body.length}   ` : "";
        const hint = `${scroll}${sections.length > 1 ? "Tab details   " : ""}←→ choose   Enter select   Esc cancel`;
        const footer = theme.fg("dim", w >= visibleWidth(hint) ? hint : `${scroll}${sections.length > 1 ? "Tab   " : ""}←→  ↵  Esc`);
        return [...header, ...body.slice(offset, offset + height), "", ...warning, "", ...buttons, footer]
          .map(line => truncateToWidth(line, width));
      },
    };
  }, { blocked: { kind: "permission", message: spec.title } });
  return signal?.aborted ? undefined : result;
}

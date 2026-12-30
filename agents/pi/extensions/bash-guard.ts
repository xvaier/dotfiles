import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { decision } from "./ui/decision.ts";

const dangerousBash = [
  /\brm\s+(-[A-Za-z]*r[A-Za-z]*f?|-[A-Za-z]*f[A-Za-z]*r|--recursive)\b/,
  /\bsudo\b/,
  /\bchmod\b\s+(?:\S+\s+)*777\b/,
  /\bchown\b\s+-R\b/,
  /\bdd\b.*\bof=\/dev\//,
  /\bmkfs(?:\.\w+)?\b/,
];

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "bash") return undefined;

    const command = typeof event.input.command === "string" ? event.input.command : "";
    if (!dangerousBash.some((pattern) => pattern.test(command))) return undefined;

    if (!ctx.hasUI) {
      return { block: true, reason: "Potentially destructive bash command blocked without an interactive UI." };
    }

    const allowed = await decision(ctx, {
      title: "Shell permission", summary: command.split("\n"), warning: "This command may cause irreversible changes.",
      confirm: "Allow once", cancel: "Deny",
    }, ctx.signal);
    if (!allowed) return { block: true, reason: "Blocked by user." };

    return undefined;
  });
}

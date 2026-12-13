import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

export default function diagramExtension(pi: ExtensionAPI) {
  pi.registerCommand("diagram", {
    description: "Diagram this codebase or a module with Excalidraw",
    async handler(args, ctx) {
      const prompt = [
        `Create a diagram of: ${args.trim() || "this codebase's architecture"}.`,
        "Inspect the relevant source first. Show real modules and relationships; do not invent dependencies.",
        "Use create_diagram with a concise Mermaid flowchart (or sequence/class diagram if more suitable).",
        "Read the generated PNG to check readability, and revise if needed. Report the draft paths.",
        "Leave all drafts in tmp. Only move the chosen draft when I explicitly request it and choose a destination; never overwrite existing files.",
      ].join("\n");
      pi.sendUserMessage(prompt, ctx.isIdle() ? undefined : { deliverAs: "followUp" });
    },
  });

  pi.registerTool({
    name: "create_diagram",
    label: "Create diagram",
    description:
      "Convert Mermaid into an editable Excalidraw scene and PNG using the local excalidraw CLI (no account needed). " +
      "Each call creates a new private temporary directory containing diagram.mmd, diagram.excalidraw and diagram.png. " +
      "Requires excalidraw on PATH and an installed browser. Failed drafts and CLI logs stay in tmp for diagnosis; error previews are limited to 4000 characters.",
    promptSnippet: "Create codebase or module diagrams as temporary Excalidraw drafts",
    promptGuidelines: [
      "Before using create_diagram, inspect the code and base relationships on source evidence, not guesses.",
      "After create_diagram, read the PNG to check readability. Revisions should use create_diagram again to preserve earlier drafts.",
      "Keep create_diagram drafts in tmp until the user approves a final version and chooses a destination. Use existing file tools to move the chosen draft without overwriting anything.",
    ],
    parameters: Type.Object({
      mermaid: Type.String({ minLength: 1, description: "Raw Mermaid source, without Markdown fences" }),
    }),
    async execute(_id, { mermaid }, signal) {
      signal?.throwIfAborted();
      if (!mermaid.trim()) throw new Error("Mermaid source must not be empty.");

      const directory = await mkdtemp(join(tmpdir(), "pi-diagram-"));
      const source = join(directory, "diagram.mmd");
      const scene = join(directory, "diagram.excalidraw");
      const preview = join(directory, "diagram.png");
      await writeFile(source, mermaid, { mode: 0o600 });

      async function run(stage: string, args: string[], output: string) {
        signal?.throwIfAborted();
        const result = await pi.exec("excalidraw", args, {
          signal,
          cwd: directory,
          timeout: 60_000,
          maxBuffer: 64 * 1024,
        });
        const log = join(directory, `${stage}.log`);
        await writeFile(log, result.stdout + "\n" + result.stderr, { mode: 0o600 });
        signal?.throwIfAborted();
        if (result.code !== 0 || result.killed || result.truncated) {
          throw new Error(`Excalidraw ${stage} failed. Log: ${log}\n${(result.stderr || result.stdout).slice(-4000)}`);
        }
        const file = await stat(output);
        if (!file.isFile() || file.size === 0) {
          throw new Error(`Excalidraw ${stage} produced no usable file: ${output}`);
        }
      }

      try {
        await run("mermaid", ["mermaid", source, "--out", scene], scene);
        await run("render", ["render", scene, "--out", preview], preview);
      } catch (error) {
        throw new Error(`Draft retained at ${directory}. Ensure excalidraw and a supported browser are installed.\n${error instanceof Error ? error.message : String(error)}`);
      }

      return {
        content: [{ type: "text", text: `Draft created in ${directory}\nMermaid: ${source}\nEditable scene: ${scene}\nPNG preview: ${preview}\nRead the PNG to review it. Leave the draft here until the user chooses a final destination.` }],
        details: { directory, source, scene, preview },
      };
    },
  });
}

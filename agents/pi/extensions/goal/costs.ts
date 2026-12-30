import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { ledger, read, save, type Attempt } from "./project.ts";

export type ProjectCost = { pm: number; workers: number; partial: boolean };
export const dollars = (amount: number) => `$${amount.toFixed(2)}`;

export function trackCosts(ctx: ExtensionContext, existingRuns: boolean) {
  let stored = read(ctx.cwd, ledger);
  const data: { entries: Record<string, number>; partial: boolean } = stored === undefined
    ? { entries: {}, partial: existingRuns } : JSON.parse(stored);
  if (!data.entries || typeof data.entries !== "object" || Array.isArray(data.entries)
    || Object.values(data.entries).some(n => !Number.isFinite(n) || n < 0)) throw Error("Invalid Implan cost ledger");
  let leaf: string | null | undefined;
  let pm = Object.values(data.entries).reduce((sum, n) => sum + n, 0);

  return (runs: Attempt[]): ProjectCost => {
    const id = ctx.sessionManager.getLeafId();
    if (leaf !== id) {
      let active = false;
      let changed = stored === undefined;
      for (const entry of ctx.sessionManager.getEntries()) {
        if (entry.type === "custom" && entry.customType === "implan-mode") active = entry.data === true;
        if (!active) continue;
        const usage = entry.type === "message" && (entry.message.role === "assistant" || entry.message.role === "toolResult")
          ? entry.message.usage : entry.type === "usage" || entry.type === "compaction" || entry.type === "branch_summary" ? entry.usage : undefined;
        if (!usage) continue;
        // A resumed or forked session can contain the same billed entry again.
        const key = `${entry.timestamp}:${entry.id}`;
        if (key in data.entries) continue;
        const cost = usage.cost.total;
        if (!Number.isFinite(cost) || cost < 0) { data.partial = true; changed = true; continue; }
        data.entries[key] = cost;
        pm += cost;
        changed = true;
      }
      if (changed) {
        const next = JSON.stringify(data);
        save(ctx.cwd, ledger, next, stored);
        stored = next;
      }
      leaf = id;
    }
    let workers = 0, partial = data.partial;
    for (const a of runs) {
      if (a.cost !== undefined && Number.isFinite(a.cost)) workers += a.cost;
      else if (a.pid) partial = true;
      if (a.partialCost || a.result === "running") partial = true;
    }
    return { pm, workers, partial };
  };
}

"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Square } from "lucide-react";
import * as React from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/overlays";
import { isRunActive, keys, useCancelRun, useRun } from "@/lib/api/hooks";
import type { Run } from "@/lib/api/types";
import { titleCase } from "@/lib/utils";

/** Poll a run until it finishes, then call onDone/onFail/onCancel once (onCancel defaults to onFail). */
export function useRunWatcher(runId: number | null, { onDone, onFail, onCancel, invalidate = [] }: {
  onDone?: (run: Run) => void; onFail?: (run: Run) => void; onCancel?: (run: Run) => void;
  invalidate?: readonly (readonly unknown[])[];
} = {}) {
  const qc = useQueryClient();
  const { data: run } = useRun(runId);
  const handled = React.useRef<number | null>(null);
  React.useEffect(() => {
    if (!run || handled.current === run.id || isRunActive(run)) return;
    handled.current = run.id;
    invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k }));
    qc.invalidateQueries({ queryKey: keys.activeRuns });
    qc.invalidateQueries({ queryKey: keys.stats });
    if (run.status === "succeeded") onDone?.(run);
    else if (run.status === "cancelled") {
      toast.info(`${titleCase(run.kind)} stopped`);
      (onCancel ?? onFail)?.(run);
    } else {
      toast.error(`${run.kind} failed`, { description: run.error ?? undefined });
      onFail?.(run);
    }
  }, [run, onDone, onFail, onCancel, invalidate, qc]);
  return run;
}

function useElapsed(since: string | undefined, active: boolean) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return since ? Math.max(0, Math.round((now - new Date(since).getTime()) / 1000)) : 0;
}

/** Stop button for a queued/running run; shows "Stopping…" until the run reaches its next checkpoint. */
export function StopRunButton({ run, className }: { run: Run; className?: string }) {
  const cancel = useCancelRun();
  if (!isRunActive(run)) return null;
  const stopping = !!run.cancel_requested || cancel.isPending;
  return (
    <Button size="sm" variant="ghost" className={className} disabled={stopping}
      onClick={() => cancel.mutate(run.id)} aria-label={`Stop ${run.kind}`}>
      <Square className="fill-current" /> {stopping ? "Stopping…" : "Stop"}
    </Button>
  );
}

export function RunProgress({ run, slowHint = "LLM calls can take a minute or two.", stoppable = true }: {
  run?: Run; slowHint?: string; stoppable?: boolean;
}) {
  const active = isRunActive(run);
  const elapsed = useElapsed(run?.started_at, active);
  if (!run) return null;
  const { done, total, label } = run.progress || { done: 0, total: 0 };
  // Single-step runs (e.g. one LLM call) have no meaningful fraction: show an indeterminate bar.
  const indeterminate = active && total <= 1;
  const pct = total ? (100 * done) / total : run.status === "succeeded" ? 100 : 0;
  const time = elapsed >= 60 ? `${Math.floor(elapsed / 60)}m ${elapsed % 60}s` : `${elapsed}s`;
  const text = run.status === "failed" ? run.error
    : run.status === "cancelled" ? "Stopped"
    : run.cancel_requested ? "Stopping after the current step…"
    : label || (run.status === "succeeded" ? "Done" : "Working…");
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {indeterminate ? (
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Working">
              <div className="absolute inset-y-0 w-1/3 animate-[indeterminate_1.4s_ease-in-out_infinite] rounded-full bg-primary" />
            </div>
          ) : (
            <Progress value={pct} indicatorClassName={run.status === "failed" ? "bg-destructive"
              : run.status === "cancelled" ? "bg-muted-foreground/40" : undefined} />
          )}
        </div>
        {stoppable && <StopRunButton run={run} className="h-6 shrink-0 px-2 text-[11px] text-muted-foreground hover:text-foreground [&_svg]:size-2.5" />}
      </div>
      <p className="truncate text-xs text-muted-foreground">
        {text}
        {total > 1 ? ` · ${done}/${total}` : ""}
        {active && ` · ${time}`}
      </p>
      {active && !run.cancel_requested && elapsed > 20 && <p className="text-[11px] text-muted-foreground/80">Still working. {slowHint}</p>}
    </div>
  );
}

import type { ShutdownPlan } from "./core";

type ShutdownDeps = {
  readonly stopTimers: () => Promise<void>;
  readonly closeServer: () => Promise<void>;
  readonly reportFailure: (error: unknown) => void;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const shutDown = async (plan: ShutdownPlan, { stopTimers, closeServer, reportFailure }: ShutdownDeps): Promise<void> => {
  let timersStopped = Promise.resolve();
  for (const step of plan) {
    switch (step.kind) {
      case "stop-timers":
        timersStopped = (async () => stopTimers())().catch(reportFailure);
        break;
      case "keep-serving":
        await wait(step.forMs);
        break;
      case "close":
        await Promise.race([Promise.all([timersStopped, closeServer()]), wait(step.withinMs)]);
        break;
    }
  }
};

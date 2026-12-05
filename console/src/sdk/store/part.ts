/**
 * SDK part "store": the message store and the job queues behind the bus.
 *
 * Without this part the bus delivers live only. With it, every `stored` event gets a place in an
 * ordered log, so a durable subscriber that was off replays what it missed (EIP: Message Store,
 * Durable Subscriber). The job queues (EIP: Point-to-Point Channel) are always there; this part
 * lists them. In agentflow the daemon owns the same store per repository.
 */
import { definePart, MessageStore, type Job, type PartContext } from '../core';

export interface QueueView {
  name: string;
  jobs: Job[];
  waiting: number;
  dead: number;
  worker: boolean;
}

function setup(ctx: PartContext) {
  const bus = ctx.sdk.bus;
  const log = new MessageStore(600);
  bus.store = log;
  ctx.onStop(() => { if (bus.store === log) bus.store = null; });
  return {
    log,
    /** Every queue with its jobs, for the Queues panel. */
    queues(): QueueView[] {
      return bus.queueNames().map((name) => {
        const q = bus.queue(name), jobs = [...q.jobs()];
        return { name, jobs, waiting: jobs.filter((j) => j.state === 'waiting').length, dead: jobs.filter((j) => j.state === 'dead').length, worker: q.hasWorker() };
      });
    },
    retry(queue: string, job: string): void { bus.queue(queue).retry(job); },
  };
}

export type StoreApi = ReturnType<typeof setup>;

export const storePart = definePart<StoreApi>({
  id: 'store',
  title: 'Message store',
  version: '0.1.0',
  desc: 'Keeps stored events in order so a subscriber that was off can replay them, and lists the job queues.',
  setup,
});

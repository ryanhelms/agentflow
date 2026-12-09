/**
 * AG-UI and CopilotKit validate with zod 4, which probes for `new Function` once, while their
 * modules load. The daemon's policy has no 'unsafe-eval', so the probe fails (zod then works
 * without it) but the browser still reports a script-src violation. jitless skips the probe.
 *
 * zod keeps its settings on this global, whichever copy of it loads, so no import of zod is
 * needed. This module must run before any module that imports zod: it is the first import of
 * the assistant part.
 */
const shared = globalThis as typeof globalThis & { __zod_globalConfig?: { jitless?: boolean } };
(shared.__zod_globalConfig ??= {}).jitless = true;

export {};

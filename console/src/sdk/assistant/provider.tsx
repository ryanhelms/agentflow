/**
 * The one place the console touches CopilotKit. Everything else in the assistant works on the
 * AG-UI agent (`@ag-ui/client`) and the two hooks exported here.
 *
 * Why a hand-built provider: CopilotKit's own `CopilotKitProvider` lives in the package's main
 * entry, which also brings the chat components, their style sheet, the web inspector and the
 * runtime client. The console needs none of them, and the daemon's Content-Security-Policy
 * (`connect-src 'self'`, no inline style) would refuse some of them. The headless entry has the
 * hooks; the context entry has the core and the React context. This file builds the core the
 * way the provider would, with no runtime URL (so nothing is fetched from CopilotKit's servers or
 * any other host), no license key, no inspector, no WebMCP and no learning capture, and hands
 * it to the context directly.
 *
 * `CopilotKitContext`'s value and the core's options are internal shapes that change between
 * releases, so an upgrade of `@copilotkit/react-core` is a fix to this file only. It was built
 * against 1.91.0.
 */
import './jitless';
import type { ReactNode } from 'react';
import type { AbstractAgent } from '@ag-ui/client';
import { useAgent } from '@copilotkit/react-core/v2/headless';
import { CopilotKitContext, CopilotKitCoreReact, EMPTY_SET } from '@copilotkit/react-core/v2/context';

/** The id the assistant's agent is registered under. */
export const AGENT_ID = 'assistant';

/** The CopilotKit core for one agent, local only: no runtime URL, no tools, no WebMCP. */
export function createAssistantCore(agent: AbstractAgent): CopilotKitCoreReact {
  // The core's config type is wider than this; these are the options the provider would pass.
  const config = {
    agents__unsafe_dev_only: { [AGENT_ID]: agent },
    defaultWebMCPTools: false,
    deferWebMCP: true,
  };
  return new CopilotKitCoreReact(config as unknown as ConstructorParameters<typeof CopilotKitCoreReact>[0]);
}

/** What `CopilotKitProvider` would put in the context, without its inspector and license checks. */
export function AssistantProvider({ core, children }: { core: CopilotKitCoreReact; children: ReactNode }) {
  const value = { copilotkit: core, executingToolCallIds: EMPTY_SET, showIntelligenceIndicator: false };
  return <CopilotKitContext.Provider value={value as unknown as Parameters<typeof CopilotKitContext.Provider>[0]['value']}>{children}</CopilotKitContext.Provider>;
}

/** The assistant's agent, redrawn on every message, state and run change. */
export function useAssistantAgent(): AbstractAgent {
  return useAgent({ agentId: AGENT_ID }).agent;
}

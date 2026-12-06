# Assistant

A chat in the console's side panel. You ask, a Claude Agent session answers and may use
the repository's tools. It replaces the scripted assistant (removed in #330).

## Decisions

- **Backend:** the daemon hosts one ACP session (harness `claude-acp`) per chat, in
  process, and translates its updates to AG-UI events. No stored API key, no CopilotKit
  runtime or cloud. The model is whatever the harness uses; agentflow does not choose it.
- **Frontend:** CopilotKit's headless hooks (`@copilotkit/react-core/v2/headless`) and
  `@ag-ui/client` `HttpAgent` drive the chat. The view is our own components in the
  console design system (no `CopilotChat`, no `styles.css`). The hand-built provider lives
  in one file (`console/src/sdk/assistant/provider.ts`) so an upgrade is a one-file fix.
  Inspector off, no key props, telemetry never reached (CSP `connect-src 'self'`).
- **Start is the person's decision.** `ai.run` always asks. The first run of a chat
  answers with a `CUSTOM` event `agentflow.confirm` carrying the summary; the console
  shows it as a card; Approve posts to `/api/assistant/confirm`; Decline ends the chat.
  The session runs in a task worktree, never the primary checkout.
- **Session limits are agentflow's:** the existing limits, idle timeout and ask timeout.

## Wire contract

`POST /api/assistant/run`  (same-origin, `X-Agentflow-Request` header, console session)
- Body: AG-UI `RunAgentInput`. `threadId` is the chat; the last `user` message is the
  prompt. `forwardedProps` is ignored.
- Response: `text/event-stream`, frames `data: {json}\n\n`, AG-UI event types:
  `RUN_STARTED`, `TEXT_MESSAGE_START/CONTENT/END`, `REASONING_MESSAGE_START/CONTENT/END`
  (ACP thoughts), `TOOL_CALL_START/ARGS/END/RESULT` (ACP tool calls and updates),
  `STATE_SNAPSHOT` (`{plan: [{content, status}]}`), `CUSTOM`, `RUN_FINISHED`, `RUN_ERROR`.
- `CUSTOM` names:
  - `agentflow.confirm` `{token, summary: {harness, worktree, branch, prompt}}`
  - `agentflow.ask` `{askId, title, options: [{id, label, kind}]}` (a permission request
    from the agent; answered by `/api/assistant/answer`)
  - `agentflow.session` `{id, state}`
- The run ends with `RUN_FINISHED` when the turn ends; the session stays for follow-up
  turns on the same `threadId` until it is idle, ended or cancelled.

`POST /api/assistant/confirm`  `{threadId, token, approve: bool}` -> 202.
`POST /api/assistant/answer`   `{threadId, askId, option}` -> 202.
`POST /api/assistant/cancel`   `{threadId}` -> 202.

Errors are `RUN_ERROR {message, code, metadata?: {fix}}`: `not_ready` (harness missing,
with the fix in `metadata.fix`), `declined`, `limit`, `cancelled`, `refused` (policy). The
fix goes in `metadata` because `@ag-ui/client` drops top-level fields that AG-UI does not
define.

## Rules

- Every UI update arrives over the AG-UI stream; the panel keeps no state of its own
  beyond what the hooks hold.
- Text from the agent is rendered as text (no HTML, no script). Links are plain text.
- Tool call content and permission titles are shown as data; options come from the agent
  but only the listed ids are accepted back.
- Tests use the fake ACP agent (`internal/acp/acptest`), never a real harness.

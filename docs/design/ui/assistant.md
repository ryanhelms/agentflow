# Assistant

A chat in the console's side panel. You ask, a Claude Agent session answers and may use
the repository's tools. It replaces the scripted assistant (removed in #330).

## Decisions

- **Backend:** the daemon hosts one ACP session (harness `claude-acp`) per message, in
  process, and translates its updates to AG-UI events. No stored API key, no CopilotKit
  runtime or cloud. The model is whatever the harness uses; agentflow does not choose it.
- **Frontend:** CopilotKit's headless hooks (`@copilotkit/react-core/v2/headless`) and
  `@ag-ui/client` `HttpAgent` drive the chat. The view is our own components in the
  console design system (no `CopilotChat`, no `styles.css`). The hand-built provider lives
  in one file (`console/src/sdk/assistant/provider.ts`) so an upgrade is a one-file fix.
  Inspector off, no key props, telemetry never reached (CSP `connect-src 'self'`).
- **Start is the person's decision.** `ai.run` always asks. Every run answers with a
  `CUSTOM` event `agentflow.confirm` carrying the summary; the console shows it as a
  card; Approve posts to `/api/assistant/confirm`; Decline ends the run.
  The session runs in the checkout the console serves, on any branch: a task worktree, or
  the primary checkout (on `develop` or `main` too). In the primary checkout the card says
  "your main checkout" and names the branch (or "detached HEAD"), the session has the
  confirm ceiling (every write and command asks, no "allow always") and no agentflow tools.
  Only the console's Assistant may run there; `ai run` and every other start is still
  refused `primary_checkout` (ADR "Assistant in the primary checkout").
- **Session limits are agentflow's:** the existing limits, idle timeout and ask timeout.
- **A console-only surface.** There is no MCP tool and no CLI command for the chat, like
  `ai.harnesses.fix`: a chat is a person typing in the console, and an agent must not
  hold it. It runs `ai.run`, `ai.respond` and `ai.cancel`, which have both.

## Wire contract

`POST /api/assistant/run`  (same-origin, `X-Agentflow-Request` header, console session)
- Body: AG-UI `RunAgentInput`, at most 256 KiB. `threadId` is the chat (8 to 64 letters,
  digits, `-` or `_`); the last `user` message is the prompt (a string, or text parts).
  `forwardedProps` and everything else is ignored. An invalid `threadId`, no prompt or a
  body that is not JSON, or a prompt over 4 KiB, answers `400`; a body over the limit `413`; a chat that already
  has a run in progress `409`.
- Response: `text/event-stream`, frames `data: {json}\n\n`, AG-UI event types:
  `RUN_STARTED`, `TEXT_MESSAGE_START/CONTENT/END`, `REASONING_MESSAGE_START/CONTENT/END`
  (ACP thoughts), `TOOL_CALL_START/ARGS/END/RESULT` (ACP tool calls and updates),
  `STATE_SNAPSHOT` (`{plan: [{content, status}]}`), `CUSTOM`, `RUN_FINISHED`, `RUN_ERROR`.
  A `: ping` comment line arrives every 15 s.
- `TOOL_CALL_START` names the tool by its ACP kind (`read`, `edit`, `execute`, ...).
  `TOOL_CALL_ARGS` is one JSON delta `{title, locations}`. `TOOL_CALL_RESULT` follows when
  the call completes or fails, with `content` JSON `{status, title, diffs?, terminal?}`.
- `CUSTOM` names:
  - `agentflow.confirm` `{confirmId, summary: {harness, worktree, branch, prompt}}`. The
    confirm token never leaves the daemon; `confirmId` is `cf_` and 32 hex, valid for
    5 minutes and used once.
  - `agentflow.ask` `{askId, title, options: [{id, label, kind}]}` (a permission request
    from the agent; answered by `/api/assistant/answer`). Only options that allow once or
    reject are listed. A request with no options of its own (a write, a command) gets
    `allow` and `reject`.
  - `agentflow.session` `{id, state}`: `running` when the session has started, `ended`
    after its last event.
  - `agentflow.info` `{kind: "limit", text}`: the session hit one of its limits.
- **One stream per message.** The stream of a run stays open while the confirm card waits
  for the person: it carries `RUN_STARTED`, then `agentflow.confirm`, then nothing until
  `/api/assistant/confirm` answers, then the session's events, then `RUN_FINISHED` when the
  turn ends. The panel keeps the one `HttpAgent` run open across Approve.
- **Each message starts a session.** The console has no free prompts after the start
  (`ai.send` refuses it), so a second message on the same `threadId` starts a new session
  and asks again with a new `agentflow.confirm`. The earlier session has ended. The chat
  does not remember what an earlier session said unless the page sends it in the prompt.

`POST /api/assistant/confirm`  `{threadId, confirmId, approve: bool}` -> 202; `409` when
the confirmation is used, expired or unknown.
`POST /api/assistant/answer`   `{threadId, askId, option}` -> 202; `400` when `option` is
not one the ask listed; `409` when the ask no longer waits.
`POST /api/assistant/cancel`   `{threadId}` -> 202; `409` when nothing runs. A cancel while
the confirm card waits declines it.

Errors are `RUN_ERROR {message, code, metadata?: {fix}}`. `code` is agentflow's own refusal code,
`message` and `metadata.fix` are its words (the fix goes in `metadata` because `@ag-ui/client`
drops top-level fields that AG-UI does not define): `not_ready`
(harness missing), `limit_worktree`, `limit_running`, `limit_rate`,
`agent_start_off`, `feature_off_account` and the others `ai.run` refuses with. Besides
those: `declined` (the person declined, or the confirmation expired), `cancelled`,
`refused` (the autonomy settings do not let the console start it, or what it would start
changed since the summary), `limit_duration`, `limit_idle`, `limit_output` (the session
reached that limit) and `error`. Treat `code` as a string for the page to branch on only
for `declined` and `cancelled`; show `message` otherwise.

## Rules

- Every UI update arrives over the AG-UI stream; the panel keeps no state of its own
  beyond what the hooks hold.
- Text from the agent is rendered as text (no HTML, no script). Links are plain text.
- Tool call content and permission titles are shown as data; options come from the agent
  but only the listed ids are accepted back.
- Closing the stream does not cancel the session: the person cancels. The daemon stops
  writing to a closed stream and the session runs to its end or limit.
- Tests use the fake ACP agent (`internal/acp/acptest`), never a real harness.

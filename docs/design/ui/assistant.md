# Assistant

A chat in the console's side panel. You ask, a Claude Agent session answers and may use
the repository's tools. It replaces the scripted assistant (removed in #330).

## Decisions

- **Backend:** the daemon hosts one long-lived ACP session (harness `claude-acp`) per chat,
  in process, and translates its transcript to AG-UI events. No stored API key, no
  CopilotKit runtime or cloud. The model is whatever the harness uses; agentflow does not
  choose it.
- **Frontend:** CopilotKit's headless hooks (`@copilotkit/react-core/v2/headless`) and
  `@ag-ui/client` `HttpAgent` drive the chat. The view is our own components in the
  console design system (no `CopilotChat`, no `styles.css`). The hand-built provider lives
  in one file (`console/src/sdk/assistant/provider.ts`) so an upgrade is a one-file fix.
  Inspector off, no key props, telemetry never reached (CSP `connect-src 'self'`).
- **Sending the message is the confirmation.** There is no card to approve and no
  confirm round trip. The console applies the confirmation `ai.run` and `ai.send` ask for
  as the person who sent the message, and nothing else changes: every write and every
  command inside the session still asks the person (a permission card), whatever their
  autonomy settings say. Agents, the CLI, MCP, `ai.delegate` and routed work ask exactly as
  before (ADR "The console assistant no longer asks before it starts").
- **Where it runs.** In the checkout the console serves, on any branch: a task worktree, or
  the primary checkout (on `develop` or `main` too). It has the confirm ceiling (no "allow
  always") and no agentflow tools in the primary checkout. The working directory is never a
  path from the page. A quiet line under the panel's title says where it runs and updates
  when the branch changes: "Claude Agent in your main checkout, branch develop. It asks
  before changing files or running commands."
- **One chat per checkout, with memory.** The chat belongs to the checkout, not the branch:
  it survives a branch switch and a reload. Messages after the first are turns of the same
  session (`ai.send`, for the Assistant's own session only), so the agent remembers. When
  the checkout moved to another branch (or HEAD moved) between messages, the next turn
  carries "Note: the checkout is now on branch X (was Y)." If the session ended (30 minutes of
  idle, a restart, a limit), the next message starts a new session in the same checkout and
  continues the chat: with `session/load` when the harness advertises it, otherwise with a
  bounded summary of the earlier messages (12 KiB; tool output is not replayed). **New chat**
  ends the session and forgets it.
- **Session limits are agentflow's:** the existing limits and ask timeout. The Assistant's
  idle stay is 30 minutes whatever `ai.sessions.stay` is; follow-up turns do not count
  toward the starts an hour; the turn limit still applies and ends the session, and the next
  message continues in a new one.
- **A console-only surface.** There is no MCP tool and no CLI command for the chat, like
  `ai.harnesses.fix`: a chat is a person typing in the console, and an agent must not
  hold it. It runs `ai.run`, `ai.resume`, `ai.send`, `ai.respond` and `ai.cancel`.

## Wire contract

Every `POST` is same-origin with the `X-Agentflow-Request` header and a console session.

`POST /api/assistant/run`
- Body: AG-UI `RunAgentInput`, at most 256 KiB. `threadId` is the chat (8 to 64 letters,
  digits, `-` or `_`; the daemon answers for its own `chat_` id of the checkout); the last
  `user` message is the prompt (a string, or text parts). Everything else is ignored. An
  invalid `threadId`, no prompt, a body that is not JSON or a prompt over 4 KiB answers
  `400`; a body over the limit `413`; a chat whose turn is running `409`; more than 4 open
  streams on the chat `429`.
- Response: `text/event-stream`, frames `id: <seq>` and `data: {json}`. A `: ping` comment
  arrives every 15 s. Events are described below.

`POST /api/assistant/attach`  `{threadId, since, session}` (and a `Last-Event-ID` header
for `since`). A page that has nothing sends `since: 0` and gets the recent history of the
chat (at most the last 1500 transcript items or 2 MiB, starting at a message of the
person), then follows the turn that runs, and ends with its `RUN_FINISHED`; with nothing
running it ends at once. A page that lost its stream sends the `since` of its last
`agentflow.cursor` event and the `session` of its last `agentflow.session` event, and gets
exactly the items after it, then the live rest. A `since` from another session is
answered with `MESSAGES_SNAPSHOT` with no messages and the history. Any number of tabs may
attach (up to 4 streams); they are viewers: only one turn runs, and a second message while
it runs is `409`.

`GET /api/assistant/chat` -> `{threadId, branch, detached, head, primary, harness, session,
running, continues}`: where the chat runs now (the panel's context line), the live session
if any, and whether the chat has an earlier session to continue. No path is sent.

`POST /api/assistant/answer`  `{threadId, askId, option}` -> 202; `400` when `option` is
not one the ask listed; `409` when the ask no longer waits.
`POST /api/assistant/cancel`  `{threadId}` -> 202; `409` when nothing runs. It ends the
session; the next message continues the chat in a new one.
`POST /api/assistant/reset`   `{threadId}` -> 202. A new chat: the session ends and the
chat forgets it.

There is no `/api/assistant/confirm`.

### Events

AG-UI types: `RUN_STARTED`, `TEXT_MESSAGE_START/CONTENT/END`,
`REASONING_MESSAGE_START/CONTENT/END` (ACP thoughts), `TOOL_CALL_START/ARGS/END/RESULT`,
`STATE_SNAPSHOT` (`{plan: [{content, status}]}`), `MESSAGES_SNAPSHOT`, `CUSTOM`,
`RUN_FINISHED`, `RUN_ERROR`. Text arrives chunk by chunk as the harness sends it, so the
panel streams at token granularity.

- **Message ids** are stable: `<session>-m<seq>` for the agent's messages, `u<seq>` for the
  person's and `r<seq>` for a tool result, where `seq` is the transcript item. The same
  item has the same id on every stream, so a message a stream re-opens after a drop keeps
  its id and the text is appended, not repeated.
- `TOOL_CALL_START` names the tool by its ACP kind (`read`, `edit`, `execute`, ...).
  `TOOL_CALL_ARGS` is one JSON delta `{title, locations}`. `TOOL_CALL_RESULT` follows when
  the call completes or fails, with `content` JSON `{status, title, diffs?, terminal?}`.
- `RUN_FINISHED` ends every turn, reliably, and carries `result`
  `{turn, stopReason, usage?: {used, size, costAmount?, costCurrency?}}`. `stopReason` is the
  harness's (`end_turn`, `max_tokens`, `max_turn_requests`, `refusal`). A turn that is
  cancelled, ends at a limit or loses its session ends with `RUN_ERROR` instead.
- `CUSTOM` names:
  - `agentflow.context` `{branch, detached, head, primary, harness, note?}`: where the
    chat runs. First event of every stream, and again at each checkout note.
  - `agentflow.cursor` `{seq}`: follows the frames of one transcript item (also the SSE
    `id`). The page keeps the messages as of the last cursor; after a lost stream it goes
    back to that checkpoint and attaches with `since: seq`.
  - `agentflow.turn` `{turn, state, by}` at a turn's start; `agentflow.tool`
    `{toolCallId, status, title}` for the progress of a tool call that goes on.
  - `agentflow.ask` `{askId, title, options: [{id, label, kind}]}` (a permission request;
    answered by `/api/assistant/answer`). Only options that allow once or reject are listed.
    A request with no options of its own gets `allow` and `reject`. A stream that attaches
    while an ask waits gets it again.
  - `agentflow.session` `{id, state}`: `running`, or `ended`.
  - `agentflow.info` `{kind: "limit", text}`: the session hit one of its limits.

Errors are `RUN_ERROR {message, code, metadata?: {fix}}`. `code` is agentflow's own refusal
code, `message` and `metadata.fix` its words (the fix goes in `metadata` because
`@ag-ui/client` drops top-level fields that AG-UI does not define): `not_ready` (harness
missing), `limit_worktree`, `limit_running`, `limit_rate`, `agent_start_off`,
`feature_off_account` and the others `ai.run` refuses with. Besides those: `cancelled`,
`refused` (the autonomy settings do not let the console start it), `limit_duration`,
`limit_idle`, `limit_output`, `limit_turns` and `error`.

## Streams are read from the transcript

The transcript is the source of truth. Each stream reads items from it when the session
wakes it, so a client that reads slowly costs only its own connection: the host never
waits for a stream, memory is one batch (200 items) per stream, and a write that does not
finish in 20 s drops that stream (the page attaches again with its cursor). The daemon
stopping ends a live session cleanly, and its streams end with `RUN_ERROR`.

## Rules

- Every UI update arrives over the AG-UI stream; the panel keeps no state of its own
  beyond what the hooks hold and the cursor.
- Text from the agent is rendered as text (no HTML, no script). Links are plain text.
- Tool call content and permission titles are shown as data; options come from the agent
  but only the listed ids are accepted back.
- Closing the stream does not cancel the session: the person cancels. The daemon stops
  writing to a closed stream and the session runs to its end or limit.
- Tests use the fake ACP agent (`internal/acp/acptest`), never a real harness.

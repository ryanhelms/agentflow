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
- Text from the agent is never HTML. The panel parses a markdown subset to a tree and builds
  React elements from it (see "The chat view"); raw HTML in a message is shown as the
  characters the agent wrote. A link is a link only for `http`, `https` and `mailto`.
- Tool call content and permission titles are shown as data; options come from the agent
  but only the listed ids are accepted back.
- Closing the stream does not cancel the session: the person cancels. The daemon stops
  writing to a closed stream and the session runs to its end or limit.
- Tests use the fake ACP agent (`internal/acp/acptest`), never a real harness.

## The chat view

How the panel shows a turn: the pace of the text, how it is drawn and how the person follows
it. It reads like the chats people know (ChatGPT, claude.ai), in the console's own design
system. Nothing here changes the wire contract.

### Pace

The stream delivers text in bursts. The panel does not draw a burst at once: each agent
message has a pacing buffer (`console/src/console/text/pacer.ts`, the hook `usePaced`).

- The buffer holds the received text and a count of the characters shown. On every
  animation frame it shows more, at a rate of `backlog / 0.35 s`, never below 40 characters
  a second. A small backlog is revealed at a steady pace, a large one faster, so the shown
  text is never more than about a third of a second behind what arrived.
- When the message ends (its `TEXT_MESSAGE_END`, or the end of the run) the rest is shown
  within 150 ms. A turn that is stopped or fails shows what arrived at once. `RUN_FINISHED`
  is never delayed: the field, Stop and the status line follow the run, not the buffer.
- A cut never splits a character (a surrogate pair). A message that had ended when it first
  appeared (history after a reload) is shown whole, with no animation.
- `prefers-reduced-motion: reduce` turns the buffer off: text is shown as it arrives, and
  the caret and the waiting dots do not blink.
- While the turn runs and no text is arriving (before the first token, between a tool call
  and the next words) three quiet dots hold the place of the next row. While text arrives,
  a caret follows the last character, until the last one is shown. Both are `aria-hidden`.
- Text only grows at the end, in place, so nothing above it moves.

### Markdown

The agent's text is markdown. `console/src/console/text/markdown.ts` is a small parser
written for the console (no dependency): text in, a tree of plain objects out. The component
`Markdown` turns that tree into React elements. There is no `dangerouslySetInnerHTML` and no
HTML parser anywhere on the path, so markup in a message has nothing to be interpreted by.

| Supported | Notes |
| --- | --- |
| Headings `#` to `######` | Drawn as `h4` to `h6`: the panel's own headings stay above them. |
| Paragraphs | A single line break is kept (agents write for terminals). |
| `**strong**`, `*em*`, `_em_`, `~~strike~~`, `` `code` `` | |
| Lists | Bullets, numbers (the start number is kept), nesting, task items `[ ]` `[x]` (drawn, not clickable). |
| Links `[text](url)` and bare `https://` addresses | Only `http:`, `https:` and `mailto:`. They open in a new tab with `rel="noopener noreferrer"`. Any other scheme (`javascript:`, `data:`, `file:`, a relative address) is shown as the text the agent wrote, not a link. |
| Fenced code ``` and `~~~` | A header with the language (letters, digits, `+ - # .`, at most 20) and a Copy button. Not highlighted. Long lines scroll inside the block. |
| Block quotes `>` | May hold any block. |
| Tables | GitHub pipe tables with alignment. A wide table scrolls inside its own box. |
| Rules `---` | |

Not supported, shown as text: raw HTML, images (the address is shown as a link when it is
allowed), footnotes, reference links, setext headings, indented code.

Every text leaf goes through `Untrusted`, so a character that hides or reorders text is
drawn as a mark, as everywhere in the console. While a message streams, an emphasis or code
span that is not closed yet is drawn as if it were closed, and a link whose address is still
arriving shows its text, so markers do not flash. A fence that is not closed is a code block.

The person's own messages, tool input and output, permission titles and errors stay plain
text.

### Layout

- The person's messages: compact blocks on the right, at most 85 % of the width.
- The agent's messages: full width, no box, 1.6 line height, at most 72 characters a line.
  No name line: the side tells who speaks (a screen reader hears "You:" and "Assistant:").
- Under a finished agent message, a Copy button (the message's markdown source). It shows on
  hover and on keyboard focus, and always for the last message.
- Thinking is one quiet folded line ("Thinking…" while it arrives, then "Thought").
- A tool call is one quiet row: a status icon, the tool, a one-line summary (the title, path
  or command of its input) and its state. It opens to the input and the result.
- Permission cards, the plan and the error note keep their look.

### Following the stream

- The log follows new text only while the person is at its end (within 24 px). Scrolling up
  stops it, and a **Jump to latest** pill appears over the log's lower edge; the pill,
  scrolling back to the end, or sending a message follows again.
- Only a scroll the person makes (wheel, keys, touch, a held pointer) stops the following. A
  scroll event can arrive after more text did, so the distance from the end alone does not
  say the person left it.
- The log is moved in the same draw as the text that grew, so no frame shows the text
  below the edge.
- A message the person sends always scrolls to the end.
- **Stop** takes the place of Send while a turn runs and calls `api/assistant/cancel`. It
  has Send's height, so the field does not move. If the stream does not end within 1.5 s the
  page stops reading that turn, and only that turn: a message sent in the meantime runs on.
- Enter sends, Shift+Enter starts a new line; the field grows to six lines, then scrolls.
  The panel never takes focus when it mounts on its own.
- The empty chat names what the assistant is and offers three prompts. Choosing one fills
  the field; the person sends it.

### Accessibility

- The log is `role="log"` (polite). The person's messages, tool rows and cards are announced
  as they are added.
- An agent message is `aria-live="off"`: a screen reader is not fed every token. When a turn
  the person sent ends, the page announces the answer once through the page's announcer
  (`console/src/console/live/announce.ts`): the text of the answer, or its first 500
  characters and "Read the rest in the conversation." for a long one. History that an attach
  restores is not announced.
- The status line (`role="status"`) says Working, Waiting for your answer, Stopping, Ready.
- The caret, the dots and the pill's arrow are decoration (`aria-hidden`). Every control is a
  button with a name, reachable by Tab, with the console's focus ring. The log itself takes
  focus (`tabindex="0"`) so the keyboard can scroll it.
- Colours are design tokens that already meet the contrast rule in both themes.

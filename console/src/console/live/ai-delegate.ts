// @ts-nocheck
// Port of the classic AI delegate controller.
import { scope } from "./ai-scope";

// The delegated-session view on the AI sessions page
// (docs/design/ui/ai-delegate.md). It shows one part of the repository's
// "ai" state from the event stream: AIState.Delegations in
// internal/webui/projection_ai_state.go, the sessions this repository
// delegated to another one. Every value arrives over the stream. The view
// sends one request, POST api/ai/cancel, and it answers with no data.
//
// The view starts nothing and answers nothing. A delegated session's
// requests are answered only in the other repository, so the view shows each
// one with the terminal command that answers it there.
//
// Everything a delegation shows is untrusted: the target's name, the paths,
// the harness's name, and all a session says. It is always set as text,
// never as markup and never as rendered Markdown, and no address in it is a
// link. A command the view offers to copy holds only words of Agentflow's
// own and IDs of a fixed form, except the line that goes to the worktree,
// where the path is quoted for bash, zsh and fish (cdLine).
//
// The helpers that clean text and read a session come from the AI sessions
// page (options.kit), so the views treat hidden characters the same way.
// tools() is shared with the compare view (ai-compare.js).

  const delegationForm = /^aid_[0-9a-f]{16}$/;
  const cancelForm = /^(?:ais_[0-9a-f]{32}|aic_[0-9a-f]{16})$/;
  const sessionStates = ["starting", "initializing", "creating", "running", "waiting", "cancelling", "ended"];
  const delegationStates = ["creating", "failed", "started", "discarded", ...sessionStates];
  const cancellableStates = ["starting", "initializing", "creating", "running", "waiting"];
  // Bounds on what the page draws; the projection has its own.
  const maxDelegations = 20, maxPath = 1024;

  // One word of a command line for bash, zsh and fish, always quoted: text
  // in single quotes, where all three shells read every character as itself,
  // and each run of single quotes and backslashes in double quotes, with the
  // backslash doubled. A quote or a backslash is never left inside single
  // quotes: fish reads \' and \\ there as escapes. It is the quoting of the
  // draft view (shellWord in ai-draft.js) without its unquoted form.
  function quoteWord(word) {
    if (word === "") return "''";
    return word.split(/([\\']+)/).filter(Boolean).map(piece => /^[\\']/.test(piece) ? '"' + piece.replaceAll("\\", "\\\\") + '"' : "'" + piece + "'").join("");
  }
  // Characters no shell reads as anything but themselves, anywhere in a word.
  const bareWord = /^[A-Za-z0-9_.\/-]+$/;
  // The line that goes to a folder, or "" when no line is sure to go there
  // and nowhere else. The path is one the projection shortened to "~/..."
  // or an absolute one. sound says whether the page can show the path as it
  // is: no hidden character, and none Agentflow wrote out as <U+XXXX>, which
  // would not be the folder's real name. On Windows no line is offered:
  // PowerShell and cmd read quotes in other ways.
  function cdLine(path, sound, windows) {
    if (windows || !sound || typeof path !== "string" || path.length > maxPath) return "";
    const home = path.startsWith("~/");
    const rest = home ? path.slice(2) : path;
    if (!rest || (!home && !path.startsWith("/"))) return "";
    // "~/" stays outside the quotes, so the shell puts the home folder there.
    return "cd " + (home ? "~/" : "") + (bareWord.test(rest) ? rest : quoteWord(rest));
  }
  // A name on one line without an emoji, so no name can pass for a mark of
  // the console beside a state (as the agent's words on a request card).
  const named = (k, value, max) => k.shown(k.shown(value, max).replace(/\p{Extended_Pictographic}/gu, " "), max);
  // What agentflow ai discard does, for both views. what: "" or " in each worktree".
  const discardEffect = what => "It lists what would be lost" + what + " (changed and untracked files, and commits on no other branch), then asks y/N. When it cannot read a worktree safely, it removes nothing and says what to do by hand. Only you can run it. This page removes nothing.";
  const onWindows = nav => /win/i.test(nav?.userAgentData?.platform || nav?.platform || "") || /Windows/.test(nav?.userAgent || "");

  // Why Agentflow ran no git command in a repository, or created nothing
  // (gitx.Code*). where names the repository in the sentence.
  function gitFailure(code, where) {
    switch (code) {
    case "git_include": return "The git configuration of " + where + " includes another file. Agentflow cannot see what that file adds, so it runs no git command there.";
    case "git_config_name": return "The git configuration of " + where + " has a filter or a hook with a name Agentflow cannot switch off, so it runs no git command there.";
    case "git_config_unsafe": return "The git configuration of " + where + " changes which working tree git acts on, so Agentflow runs no git command there.";
    case "git_partial_clone": return "A partial clone would fetch missing files over the network, so Agentflow runs no git command in " + where + ".";
    case "git_config": return "Agentflow could not read the git configuration of " + where + ".";
    case "branch_exists": return "The branch Agentflow would create already exists.";
    case "worktree_exists": return "The folder Agentflow would create the worktree in already exists.";
    case "path_in_repository": return "The folder for the new worktree is inside a git working tree.";
    case "changed": return "The repository changed after the start was confirmed, so Agentflow created nothing more.";
    default: return "";
    }
  }
  // A failure in words: git's, else the session's own ending (stateView of
  // ai-panel.js), else the code.
  function failureText(k, code, where) {
    const git = gitFailure(code, where);
    if (git) return git;
    const ending = code ? k.stateView({state: "ended", code}) : null;
    if (ending && ending.label !== "Ended") return ending.detail;
    return code ? "Reason code " + code + "." : "Agentflow did not say why.";
  }

  // One tag per delegation. The label carries the meaning; the tone and the
  // mark's shape repeat it. live says whether it can still change.
  function stateView(item, k) {
    const code = item.code ? " Reason code " + item.code + "." : "";
    if (item.state === "discarded") return {label: "Discarded", tone: "neutral", live: false, detail: "The worktree and its branch were removed with agentflow ai discard."};
    if (item.state === "failed") return {label: "Failed", tone: "bad", live: false, detail: "Agentflow could not create the worktree or start the session. " + failureText(k, item.code, "the other repository") + " Nothing is undone: what was created is kept."};
    if (item.state === "unknown") return {label: "Unknown state", tone: "neutral", live: false, detail: "This console does not know this delegation state. Update Agentflow." + code};
    const session = item.session;
    if (!session && item.state === "creating") return {label: "Creating", tone: "info", live: true, detail: "Agentflow is creating the worktree in the other repository."};
    if (!session && item.state === "started") return {label: "Starting", tone: "info", live: true, detail: "The worktree exists and the session is starting."};
    const state = session ? session.state : item.state;
    if (state === "waiting") return {label: "Waiting for an answer", tone: "warn", live: true, detail: "The agent asked for permission and waits. Only an answer given in the other repository counts: this page shows the request and cannot answer it."};
    const view = k.stateView({state, code: session ? session.code : item.code});
    return {label: view.label, tone: view.tone, live: view.live, detail: view.detail};
  }

  // The reader. It is defensive: unknown fields are ignored and missing ones
  // read as empty, so the shape can grow. k is the kit of ai-panel.js.
  function reader(k) {
    const {text, list, record, count, time, pick, shown, whole, parts, plainCode} = k;

    function delegation(raw) {
      raw = record(raw);
      const id = text(raw?.id);
      if (!raw || !delegationForm.test(id)) return null;
      const harness = named(k, raw.harness, 64);
      const path = text(raw.worktree);
      const session = record(raw.session) ? k.sessionState(raw.session) : null;
      const item = {
        id, target: named(k, raw.target, 128), worktree: shown(path, maxPath), branch: shown(raw.branch, 256), start: shown(raw.start, 64),
        // The worktree as it is, for the line that goes there; "" when the page cannot show it as it is.
        path: whole(path, maxPath) && !parts(path).some(part => part.code !== undefined) ? path : "",
        harness, name: named(k, raw.harness_name, 64) || harness || "Harness",
        state: pick(raw.state, delegationStates, "unknown"), code: plainCode.test(text(raw.code)) ? raw.code : "",
        startedBy: pick(raw.started_by, ["person", "agent"]), created: time(raw.created_at), session
      };
      item.view = stateView(item, k);
      // Requests that wait: the projection's count, and never fewer than the page shows.
      item.waiting = item.view.live ? Math.max(count(raw.asks), session ? session.asks.length : 0) : 0;
      item.cancel = item.view.live && session && cancellableStates.includes(session.state) ? session.id : "";
      return item;
    }

    // The part of AIState this view shows. offers says whether the daemon
    // sends delegations at all: an older one does not.
    function state(raw) {
      raw = record(raw);
      if (!raw) return null;
      const items = [], seen = new Set();
      for (const entry of list(raw.delegations)) {
        const next = delegation(entry);
        if (next && !seen.has(next.id) && items.length < maxDelegations) { seen.add(next.id); items.push(next); }
      }
      return {items, offers: Array.isArray(raw.delegations), full: list(raw.delegations).length >= maxDelegations};
    }
    return {state, delegation};
  }

  // What both phase 9 views draw with. options are those of
  // AgentflowAI.createAI, with kit.
  function tools(options) {
    const k = options.kit;
    const {element, put, shown, parts, codeName, markName, block} = k;
    // How long "Cancel sent" stands before the page offers to send it again.
    const retryAfter = Number.isFinite(options.retry) ? options.retry : 10000;
    const signatures = new WeakMap();

    // Replace a part only when what it shows changed, so focus, scrolling
    // and open details in a part that did not change survive an update. It
    // says whether focus was inside, so the caller can put it somewhere
    // that still exists.
    function refill(target, signature, build) {
      if (signatures.get(target) === signature) return false;
      signatures.set(target, signature);
      const held = target.contains(document.activeElement);
      target.replaceChildren(...build());
      return held;
    }
    // Untrusted text, as text. Each "<U+XXXX>" Agentflow wrote for a hidden
    // character is drawn as a mark; its text stays, so a copy keeps it.
    function marked(node, value) {
      for (const part of parts(value)) {
        if (part.code === undefined) { node.append(part.text); continue; }
        const mark = element("span", part.text, "ai-mark");
        mark.title = "Hidden character " + codeName(part.code) + ": " + markName(part.code);
        node.append(mark);
      }
      return node;
    }
    // Text of several lines in a box that scrolls. It takes focus so the
    // keyboard can scroll it.
    function textBox(value, what, klass = "", max = 70000) {
      const pre = marked(element("pre", "", ("ai-text " + klass).trim()), block(value, max));
      pre.tabIndex = 0;
      pre.setAttribute("role", "group");
      pre.setAttribute("aria-label", what);
      return pre;
    }
    // A command to copy with what running it does. The words under it are
    // Agentflow's, and say only what the command itself does.
    function offer(lead, line, what, effect) {
      const out = [];
      if (lead) out.push(element("p", lead, "ai-delegate-step"));
      out.push(k.command(line, what));
      if (effect) out.push(element("p", effect, "muted ai-hint"));
      return out;
    }
    function button(name, klass) {
      const node = element("button", name, klass);
      node.type = "button";
      return node;
    }

    // Cancel asks once more, and focus lands on the choice that changes
    // nothing. names: {id, open, question, keep, yes, sending, sent, focus()}.
    // show({id, can}) says what Cancel would stop now; id is the session or
    // the compare the request names.
    function canceller(names) {
      let target = {id: "", can: false}, mine = {id: "", step: "", message: ""};
      const box = element("div", "", "ai-cancel");
      const openButton = button(names.open, "button secondary small");
      const confirm = element("div", "", "ai-cancel-confirm");
      const question = element("p", names.question);
      question.id = names.id + "-question";
      confirm.setAttribute("role", "group");
      confirm.setAttribute("aria-labelledby", question.id);
      const no = button(names.keep, "button secondary small"), yes = button(names.yes, "button secondary small ai-danger");
      const actions = element("div", "", "ai-cancel-actions");
      actions.append(no, yes);
      confirm.append(question, actions);
      const status = element("p", "", "ai-cancel-status");
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      box.append(openButton, confirm, status);

      function render() {
        const own = mine.id === target.id ? mine : {step: "", message: ""};
        const held = confirm.contains(document.activeElement) || document.activeElement === openButton;
        box.hidden = !target.can && own.step !== "failed";
        openButton.hidden = !target.can || ["confirm", "sending", "sent"].includes(own.step);
        // A cancel that was sent and stopped nothing can be sent again (phase 11 P9.4).
        put(openButton, own.step === "late" ? "Send the cancel again" : names.open);
        confirm.hidden = !target.can || own.step !== "confirm";
        put(status, target.can || own.step === "failed" ? own.message : "");
        status.hidden = !status.textContent;
        status.dataset.state = own.step === "failed" ? "bad" : "";
        // A control that goes away must not take keyboard focus with it.
        if (held && (!box.contains(document.activeElement) || document.activeElement.closest("[hidden]"))) names.focus();
      }
      function show(next) {
        target = next;
        if (mine.id !== target.id && mine.step !== "sending") mine = {id: "", step: "", message: ""};
        render();
      }
      openButton.addEventListener("click", () => {
        if (!target.can) return;
        // again: a first cancel was sent and stopped nothing.
        const again = mine.id === target.id && (mine.step === "late" || mine.again);
        put(question, (again ? "The first cancel has not stopped it. " : "") + names.question);
        mine = {id: target.id, step: "confirm", message: "", again};
        render();
        no.focus({preventScroll: true});
      });
      no.addEventListener("click", () => {
        mine = mine.again ? {id: mine.id, step: "late", message: "Nothing has stopped yet. You can send the cancel again."} : {id: "", step: "", message: ""};
        render();
        openButton.focus({preventScroll: true});
      });
      yes.addEventListener("click", async () => {
        const id = target.id;
        // Only an ID of a known form is sent.
        if (!options.request || !target.can || !cancelForm.test(id)) return;
        mine = {id, step: "sending", message: names.sending};
        render();
        names.focus();
        try {
          await options.request("api/ai/cancel", {session: id});
          mine = {id, step: "sent", message: names.sent};
          options.announce("Cancel sent.");
          const sent = mine;
          setTimeout(() => {
            // show() forgets a sent cancel when the reader opens another item; Cancel is then offered afresh there.
            if (mine !== sent) return;
            mine = {id, step: "late", message: "Nothing has stopped yet. You can send the cancel again."};
            if (target.id !== id || !target.can) return;
            // The status line is a live region: it says this once. The announcer would say it again.
            render();
          }, retryAfter);
        } catch (error) {
          mine = {id, step: "failed", message: "The cancel was not sent. " + (shown(error?.message, 200) || "The console did not say why.")};
          options.announce(mine.message);
        }
        render();
      });
      return {box, show};
    }
    return {refill, marked, textBox, offer, button, canceller};
  }

  const toolNames = {read: "Read", edit: "Edit", delete: "Delete", move: "Move", search: "Search", execute: "Run", think: "Think", fetch: "Fetch", switch_mode: "Switch mode", other: "Tool"};
  const toolStatus = {pending: ["Waiting", "neutral"], in_progress: ["Running", "info"], completed: ["Done", "ok"], failed: ["Failed", "bad"]};
  const itemLabels = {mode: "Mode", ask: "Asked", answer: "Answered", terminal: "Command", file: "File", unasked: "Ran without asking", limit: "Limit", info: "Note", plan: "Plan", unknown: "Update"};

  // options: those of AgentflowAI.createAI ({root, announce, request, copy})
  // and kit, the helpers of ai-panel.js. root holds the markup of index.html.
  function createDelegate(options) {
    const k = options.kit;
    const {plural, shown, block, clock, element, stateTag, setTag, put, term, now, open} = k;
    const draw = tools(options);
    const read = reader(k);
    const find = id => options.root.querySelector("#" + id);
    const blocks = new Map(); // stream block key -> its node
    const cards = new Map();  // request key -> its card, in the order the requests arrived
    const told = new Map();   // delegation ID -> the waiting requests already announced
    // How long a card's Copy buttons wait after the card moved (armAfter in ai-panel.js).
    const armFor = Number.isFinite(options.arm) ? options.arm : 1200;
    let watching = 0;
    let current = null, live = {state: "connecting"}, selected = "", shownItem = "";
    let follow = true, unread = 0, windows = onWindows(globalThis.navigator);

    const item = () => current?.items.find(entry => entry.id === selected) || null;
    const offline = () => live.state === "offline";
    const where = entry => entry.target || "another repository";

    // ---- The parts of the selected delegation, built once ----

    const part = (title, id) => {
      const section = element("section", "", "ai-part");
      const heading = element("h4", title);
      heading.id = id;
      section.setAttribute("aria-labelledby", id);
      section.append(heading);
      return section;
    };
    const lost = element("p", "Live updates are offline, so this delegation may have moved on.", "ai-ask-offline");
    const cancel = draw.canceller({
      id: "ai-delegate-cancel", open: "Cancel session", keep: "Keep it running", yes: "Cancel the session",
      question: "Cancel this delegated session? The agent stops, and requests that wait are rejected. Files it already changed stay as they are, and so do the worktree and its branch.",
      sending: "Asking the session to stop…", sent: "Cancel sent. The session stops within a few seconds.",
      focus: () => find("ai-delegate-item-title").focus({preventScroll: true})
    });
    const early = element("p", "Cancel appears here once the session has started.", "muted ai-hint");
    const asks = element("section", "", "ai-asks ai-delegate-asks");
    asks.setAttribute("aria-labelledby", "ai-delegate-asks-title");
    const asksTitle = element("h4", "");
    asksTitle.id = "ai-delegate-asks-title";
    const asksWay = element("div"), asksStep = element("p", "2. Answer there, with the command under each request.", "ai-delegate-step");
    const askList = element("ul", "", "ai-ask-list"), asksRest = element("div");
    asks.append(asksTitle, element("p", "This page cannot answer. An answer counts only when it is given in the other repository, and only you can allow a request. Use a terminal:", "ai-asks-lead"), asksWay, asksStep, askList, asksRest);
    const facts = element("dl", "", "ai-facts");
    const more = element("details", "", "ai-more ai-session-more");
    const details = element("dl", "", "ai-facts");
    more.append(element("summary", "Delegation details"), details);
    const task = part("Task", "ai-delegate-task-title");
    const taskBody = element("div");
    task.append(element("p", "The task as Agentflow sent it to the harness.", "muted ai-hint"), taskBody);
    const did = part("What the agent did", "ai-delegate-stream-title");
    const cut = element("div", "", "ai-truncated");
    const stream = element("div", "", "ai-stream");
    stream.tabIndex = 0;
    stream.setAttribute("role", "region");
    stream.setAttribute("aria-labelledby", "ai-delegate-stream-title");
    const none = element("p", "", "muted");
    const entries = element("ol", "", "ai-items");
    entries.setAttribute("aria-labelledby", "ai-delegate-stream-title");
    stream.append(none, entries);
    const latest = draw.button("", "button secondary small ai-latest");
    did.append(element("p", "Text beside a dashed line is the agent's own: its messages, thoughts and descriptions, shown as plain text. Agentflow did not check it, and no address in it is a link. Every other line is Agentflow's note.", "muted ai-hint"), cut, stream, latest);
    const changed = part("Changed files", "ai-delegate-changed-title");
    const changedBody = element("div");
    changed.append(changedBody);
    const keep = part("The worktree is kept", "ai-delegate-keep-title");
    const keepTitle = keep.firstChild;
    const keepBody = element("div");
    keep.append(keepBody);
    find("ai-delegate-item-body").append(lost, cancel.box, early, asks, facts, more, task, did, changed, keep);

    // ---- The list ----

    function startedText(entry) {
      const who = entry.startedBy === "agent" ? "Started by an agent" : entry.startedBy === "person" ? "Started by you" : "Started";
      return who + (entry.created ? " at " + clock(entry.created, now()) : "");
    }
    function buildRow(entry) {
      const row = element("li");
      const button = draw.button("", "ai-row");
      button.dataset.delegation = entry.id;
      const head = element("span", "", "ai-row-head");
      head.append(Object.assign(element("strong", where(entry), "ai-row-name"), {dir: "auto"}), stateTag(entry.view.label, entry.view.tone));
      button.append(head);
      if (entry.waiting) button.append(element("span", plural(entry.waiting, "request waits", "requests wait") + " for an answer", "ai-row-asks"));
      button.append(element("span", startedText(entry), "ai-row-start"), element("span", entry.name, "ai-row-path"));
      if (entry.branch) button.append(element("code", entry.branch, "ai-row-branch"));
      if (entry.id === selected) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => select(entry.id, true));
      row.append(button);
      return row;
    }
    function renderList() {
      const target = find("ai-delegate-list");
      const focused = target.contains(document.activeElement) ? document.activeElement.dataset?.delegation : "";
      const signature = JSON.stringify(current.items.map(entry => [entry.id, entry.target, entry.view.label, entry.waiting, entry.startedBy, entry.created, entry.name, entry.branch, entry.id === selected]));
      if (draw.refill(target, signature, () => current.items.map(buildRow))) {
        (target.querySelector('.ai-row[data-delegation="' + focused + '"]') || find("ai-delegate-title")).focus({preventScroll: true});
      }
    }
    function select(id, byReader) {
      if (!current?.items.some(entry => entry.id === id)) return;
      selected = id;
      render();
      if (byReader) {
        find("ai-delegate-item-title").focus({preventScroll: true});
        find("ai-delegate-item").scrollIntoView({block: "nearest"});
      }
    }

    // ---- Requests that wait ----

    // The line that goes to the delegation's worktree, or the path as text
    // when no line is sure to go there.
    function goThere(entry, lead) {
      const line = cdLine(entry.path, Boolean(entry.path), windows);
      if (line) return draw.offer(lead, line, "Command that goes to the worktree", "");
      const why = windows ? "This browser runs on Windows, where a pasted path could be read as something else, so Agentflow offers no command to go there."
        : "This page cannot show the path as a command that is sure to go there, so it offers none.";
      const path = element("p", "", "ai-delegate-step");
      path.append(lead + " ", draw.marked(element("code", "", "ai-exact"), entry.worktree || "not reported"));
      return [path, element("p", why, "muted ai-hint")];
    }
    function buildAsk(session, ask) {
      const card = element("li", "", "ai-ask ai-delegate-ask");
      const heading = element("h5", k.askHeading(ask), "ai-ask-title");
      card.append(heading);
      if (ask.title) {
        const said = element("div", "", "ai-said");
        said.append(element("p", "Written by the agent. Agentflow did not check this text.", "ai-said-label"), element("blockquote", ask.title, "ai-quote"));
        card.append(said);
      }
      const checked = element("dl", "", "ai-ask-facts");
      if (ask.line) checked.append(term("Command", k.exactly(ask.line)));
      if (ask.program) checked.append(term("Program it starts", k.exactly(ask.program)));
      if (ask.paths.length) {
        const paths = element("ul", "", "ai-paths");
        ask.paths.forEach((path, n) => {
          const row = paths.appendChild(element("li"));
          row.append(k.exactly(path));
          if (ask.resolved[n] && ask.resolved[n] !== path) {
            const leads = element("div", "", "ai-ask-leads");
            leads.append(element("p", "This path is a link. It leads to another place:", "ai-ask-leads-label"), k.exactly(ask.resolved[n]));
            row.append(leads);
          }
        });
        checked.append(term(ask.paths.length === 1 ? "File" : "Files", paths));
      }
      if (ask.kind === "terminal" || ask.cwd) checked.append(term("Runs in", ask.cwd ? k.exactly(ask.cwd) : "the worktree's top folder"));
      checked.append(term("Why it asks", k.reasonText(ask.reason)));
      if (ask.expires) checked.append(term("If nobody answers", "Agentflow rejects it at " + clock(ask.expires, now()) + "."));
      const resolved = element("div", "", "ai-ask-resolved");
      resolved.append(element("p", ask.kind === "permission" ? "What Agentflow knows. The agent named the tool and the files; Agentflow cannot check them." : "What Agentflow checked", "ai-ask-label"), checked);
      card.append(resolved);
      // What this page leaves out of the request.
      const left = [];
      if (ask.kind === "fs_write") left.push("the change the write would make");
      if (ask.envNames.length || ask.env.length) left.push("the variables the command sets and their values");
      if (ask.options.length) left.push("the agent's names for its choices");
      card.append(element("p", (left.length ? "Not shown here: " + left.join(", ") + ". " : "") + "The allow command prints the whole request in the terminal before it asks you.", "ai-ask-fixed"));
      card.append(...draw.offer("To allow it once:", "agentflow ai respond " + session.id + " " + ask.id + " --allow", "Command that allows this request",
        "It prints the request and asks y/N before it allows it. It works only in your own terminal, and it says so when the request cannot be allowed."));
      card.append(...draw.offer("To reject it:", "agentflow ai respond " + session.id + " " + ask.id + " --reject", "Command that rejects this request", ""));
      return card;
    }
    // A card stays the same node while its request waits, and a new one goes
    // below the others: an update takes no focus from a card, and a card
    // moves only when one above it went away. A Copy button copies only
    // when its card has stood still for a moment, as the answer buttons of
    // the sessions page do: a card that moved up could put the allow
    // command of another request under a click.
    const frame = callback => (options.view || window).requestAnimationFrame(callback);
    function place(card) {
      const rect = card.node.getBoundingClientRect();
      const view = options.view || window;
      // React scrolls the page in its own container rather than the window.
      return Math.round(rect.left + view.scrollX + (options.root.scrollLeft || 0)) + ":" + Math.round(rect.top + view.scrollY + (options.root.scrollTop || 0)) + ":" + Math.round(rect.width);
    }
    function settle() {
      const at = now();
      for (const card of cards.values()) {
        const where = place(card);
        // A card's first place arms nothing: nothing was there before it.
        if (card.place !== undefined && card.place !== where) card.armed = at + armFor;
        card.place = where;
        const off = at < card.armed;
        if (off === card.off) continue;
        card.off = off;
        for (const copy of card.node.querySelectorAll(".ai-command button")) {
          // A button that waits stays in the tab order; pressing it says why.
          if (off) copy.setAttribute("aria-disabled", "true");
          else copy.removeAttribute("aria-disabled");
        }
      }
    }
    // Look once a frame while the cards are on screen, and not otherwise.
    const onScreen = () => cards.size > 0 && open() && !asks.hidden && !find("ai-delegate-item").hidden;
    function watch() {
      watching = 0;
      if (!onScreen()) return;
      settle();
      watching = frame(watch);
    }
    asks.addEventListener("click", event => {
      const copy = event.target.closest?.(".ai-command button");
      const card = copy && [...cards.values()].find(entry => entry.node.contains(copy));
      if (!card) return;
      settle();
      if (!card.off) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      options.announce("The requests moved, so nothing was copied. Check the command, then press Copy again.");
    }, true);
    function renderAsks(entry, fresh) {
      const session = entry.session;
      const shownAsks = entry.view.live && session ? session.asks : [];
      asks.hidden = !entry.waiting;
      if (fresh) { cards.clear(); askList.replaceChildren(); }
      put(asksTitle, entry.waiting ? plural(entry.waiting, "request waits", "requests wait") + " for an answer" : "");
      let held = draw.refill(asksWay, JSON.stringify([entry.id, Boolean(entry.waiting), entry.path, entry.worktree, windows]), () => entry.waiting ? goThere(entry, "1. Go to the delegation's worktree:") : []);
      const wanted = new Map(entry.waiting ? shownAsks.map(ask => [session.id + "/" + ask.id + "/" + ask.fingerprint, ask]) : []);
      for (const [key, card] of cards) {
        if (wanted.has(key)) continue;
        // A card that goes away must not take keyboard focus with it.
        held = held || card.node.contains(document.activeElement);
        card.node.remove();
        cards.delete(key);
      }
      for (const [key, ask] of wanted) {
        if (cards.has(key)) continue;
        const card = {node: buildAsk(session, ask), place: undefined, armed: 0, off: false};
        cards.set(key, card);
        askList.append(card.node);
      }
      asksStep.hidden = askList.hidden = !cards.size;
      const hidden = entry.waiting - cards.size;
      held = draw.refill(asksRest, JSON.stringify([entry.id, hidden > 0 ? hidden : 0, cards.size > 0]), () => hidden > 0
        ? draw.offer((cards.size ? "This page cannot show " + plural(hidden, "more request") + ". " : "2. This page cannot show " + (hidden === 1 ? "the request" : "the requests") + ". ") + "In the worktree, this lists every waiting request with the commands that answer it:",
          "agentflow ai status", "Command that lists the waiting requests", "")
        : []) || held;
      // The cards that moved wait again before they copy.
      if (onScreen()) { settle(); if (!watching) watching = frame(watch); }
      return held;
    }

    // ---- The stream of items, as on the sessions page ----

    function streamBlocks(session) {
      const calls = new Map(session.tools.map(call => [call.id, call]));
      const terminals = new Map(session.terminals.map(terminal => [terminal.id, terminal]));
      const out = [], drawn = new Set();
      for (const entry of session.items) {
        // The prompt has its own place; usage is not shown.
        if (entry.kind === "usage" || entry.kind === "prompt") continue;
        const last = out[out.length - 1];
        if (entry.kind === "message" || entry.kind === "thought") {
          // The agent sends text in pieces; pieces in a row are one text.
          if (last && last.kind === entry.kind) { last.text += entry.text; last.sign = entry.kind + entry.seq + ":" + last.text.length; continue; }
          out.push({key: entry.kind[0] + entry.seq, kind: entry.kind, text: entry.text, sign: entry.kind + entry.seq + ":" + entry.text.length});
          continue;
        }
        if (entry.kind === "tool" && entry.toolCall) {
          if (drawn.has(entry.toolCall)) continue;
          drawn.add(entry.toolCall);
          const call = calls.get(entry.toolCall) || null;
          const terminal = call?.terminal ? terminals.get(call.terminal) || null : null;
          const sign = call ? JSON.stringify([call.status, call.kind, call.title, call.locations, call.diffs.map(diff => [diff.path, diff.before.length, diff.after.length, diff.cut]), call.asked, call.unasked,
            terminal ? [terminal.line, terminal.output.length, terminal.exit, terminal.signal] : null]) : "gone:" + entry.text;
          out.push({key: "t" + entry.toolCall, kind: "tool", call, terminal, text: entry.text, sign});
          continue;
        }
        if (entry.kind === "plan" && last?.kind === "plan") { last.sign = "plan" + entry.seq; continue; }
        out.push({key: "i" + entry.seq, kind: entry.kind, text: entry.text, sign: entry.kind + entry.seq + ":" + entry.text});
      }
      return out;
    }
    function diffBody(diff) {
      const pre = k.scroller("", "Changes to " + diff.path, "ai-diff");
      for (const row of k.lineDiff(block(diff.before, 70000), block(diff.after, 70000))) {
        const line = element("span", "", "ai-diff-row");
        line.dataset.op = row.op === "+" ? "add" : row.op === "-" ? "remove" : row.op === "…" ? "skip" : "same";
        line.append(element("span", row.op === " " ? " " : row.op, "ai-diff-op"), element("span", row.text === "" ? " " : row.text));
        pre.append(line);
      }
      const out = [pre];
      if (diff.cut) out.push(element("p", "This change is longer than Agentflow keeps. The rest is not shown.", "muted"));
      return out;
    }
    function fillBlock(node, entry) {
      // Keep what the reader opened across an update of this block.
      const opened = new Set([...node.querySelectorAll("details[open]")].map(open_ => open_.dataset.key));
      const held = node.contains(document.activeElement) ? document.activeElement.closest("details")?.dataset.key : undefined;
      const out = [];
      node.dataset.kind = entry.kind;
      delete node.dataset.tone;
      if (entry.kind === "message") {
        out.push(k.agentData("div", "The agent wrote", element("p", block(entry.text, 300000), "ai-message")));
      } else if (entry.kind === "thought") {
        const thought = element("details", "", "ai-more");
        thought.dataset.key = "thought";
        thought.append(element("summary", "Thought"), k.agentData("div", "The agent's thought", element("p", block(entry.text, 300000), "ai-message ai-thought")));
        out.push(thought);
      } else if (entry.kind === "tool" && entry.call) {
        const call = entry.call;
        const [label, tone] = toolStatus[call.status];
        node.dataset.tone = call.unasked ? "warn" : tone;
        const head = element("div", "", "ai-tool-head");
        head.append(element("span", toolNames[call.kind], "ai-kind"), stateTag(label, tone));
        if (call.unasked) head.append(stateTag("Ran without asking", "warn", "ai-unasked"));
        else if (call.asked) head.append(element("span", "Asked first", "tag"));
        out.push(head);
        if (call.title) {
          // As on the sessions page: the agent's own line, with an emoji written out.
          const title = k.agentData("p", "The agent's description:", k.quoted(call.title, 300));
          title.classList.add("ai-agent-line");
          out.push(title);
        }
        if (call.unasked) out.push(element("p", "The harness did this with its own tools, and Agentflow's checks would not have allowed it without asking. Agentflow could not stop it. Review the changes in the worktree.", "ai-warn"));
        if (call.locations.length) {
          const places = element("ul", "", "ai-paths");
          for (const path of call.locations) places.appendChild(element("li")).append(element("code", path));
          out.push(places);
        }
        if (entry.terminal) {
          const terminal = entry.terminal;
          const result = terminal.signal ? "Stopped by signal " + terminal.signal : terminal.exit === null ? "Still running" : terminal.exit === 0 ? "Exit code 0" : "Failed with exit code " + terminal.exit;
          const line = element("p", "", "ai-term-line");
          line.append(k.exactly(terminal.line), " ", element("span", result + (terminal.cwd ? " · in " + terminal.cwd : ""), "muted"));
          out.push(line);
          if (terminal.output) out.push(k.lazy("output", "Output", () => [k.scroller(block(terminal.output, 70000), "Output of " + shown(terminal.line, 120), "ai-output")]));
        }
        call.diffs.forEach((diff, index) => out.push(k.lazy("diff" + index, "Changes to " + (diff.path || "a file"), () => diffBody(diff))));
      } else {
        const tone = entry.kind === "unasked" ? "warn" : entry.kind === "limit" ? "bad" : "";
        if (tone) node.dataset.tone = tone;
        const line = element("p", "", "ai-event");
        const label = entry.kind === "tool" ? "Tool call" : itemLabels[entry.kind] || itemLabels.unknown;
        // A mode's name, a tool call whose details are gone and an update of an unknown kind carry the agent's words.
        const agents = ["mode", "tool", "unknown"].includes(entry.kind) && entry.text;
        line.append(element("span", label, "ai-kind"), " ", agents ? k.agentData("span", "", k.quoted(entry.text, 1000)) : entry.text || (entry.kind === "plan" ? "The plan changed." : entry.kind === "tool" ? "Its details are no longer kept." : ""));
        out.push(line);
      }
      node.replaceChildren(...out);
      for (const kept of node.querySelectorAll("details")) {
        if (opened.has(kept.dataset.key)) { kept.fillNow?.(); kept.open = true; }
        if (held !== undefined && kept.dataset.key === held) kept.querySelector("summary").focus({preventScroll: true});
      }
    }
    const atEnd = box => box.scrollHeight - box.scrollTop - box.clientHeight < 24;
    const toEnd = box => { box.scrollTop = box.scrollHeight; };
    function renderStream(entry, fresh) {
      const session = entry.session;
      did.hidden = !session;
      if (!session) { blocks.clear(); entries.replaceChildren(); return; }
      // The stream follows the newest output while the reader is at its
      // end. A reader who scrolled up is left there and offered the latest.
      if (fresh) { blocks.clear(); entries.replaceChildren(); follow = true; unread = 0; }
      else if (stream.clientHeight) follow = atEnd(stream);
      const next = streamBlocks(session);
      const kept = new Set(next.map(block_ => block_.key));
      for (const [key, node] of blocks) {
        if (kept.has(key)) continue;
        if (node.contains(document.activeElement)) stream.focus({preventScroll: true});
        node.remove();
        blocks.delete(key);
      }
      let before = null, added = 0;
      for (const block_ of next) {
        let node = blocks.get(block_.key);
        if (!node) { node = element("li", "", "ai-item"); blocks.set(block_.key, node); added++; }
        if (node.dataset.sign !== block_.sign) { node.dataset.sign = block_.sign; fillBlock(node, block_); }
        const place = before ? before.nextSibling : entries.firstChild;
        if (node !== place) entries.insertBefore(node, place);
        before = node;
      }
      none.hidden = next.length > 0;
      put(none, entry.view.live ? "Nothing from the agent yet." : "This session has no output to show.");
      cut.hidden = !session.truncated;
      if (session.truncated) draw.refill(cut, session.id, () => draw.offer("Older output is not shown here. In a terminal in this repository, this prints the whole session:", "agentflow ai status " + session.id + " --follow", "Command that prints the session", ""));
      if (follow) { toEnd(stream); unread = 0; }
      else if (!fresh) unread += added;
      latest.hidden = follow || !unread;
      put(latest, "Show the latest (" + plural(unread, "new update") + ")");
    }

    // ---- The selected delegation ----

    function renderItem() {
      const entry = item(), panel = find("ai-delegate-item");
      panel.hidden = !entry;
      if (!entry) { shownItem = ""; return; }
      const fresh = shownItem !== entry.id;
      shownItem = entry.id;
      const view = entry.view, session = entry.session;
      put(find("ai-delegate-item-name"), "Delegation to " + where(entry));
      setTag(find("ai-delegate-item-state"), view.label, view.tone);
      put(find("ai-delegate-item-detail"), view.detail);
      lost.hidden = !(view.live && offline());
      cancel.show({id: entry.cancel || entry.id, can: Boolean(entry.cancel)});
      early.hidden = !view.live || Boolean(entry.cancel) || Boolean(session && session.state === "cancelling");
      let held = renderAsks(entry, fresh);

      const who = entry.startedBy === "agent" ? "An agent" + (session?.client ? " (" + session.client + ")" : "") : entry.startedBy === "person" ? "You" : "Not reported";
      held = draw.refill(facts, JSON.stringify([entry.id, entry.target, entry.worktree, entry.branch, entry.start, who]), () => {
        const out = [term("Repository", element("code", where(entry))), term("Started by", who),
          term("Limits", "Agentflow asks before anything a delegated session does through it, except reading inside its worktree, whoever started it. Only you can allow, in the other repository. A harness can also act with its own tools, which Agentflow cannot stop.")];
        out.push(term("Worktree", draw.marked(element("code"), entry.worktree || "not reported")));
        if (entry.branch) out.push(term("Branch", element("code", entry.branch)));
        if (entry.start) out.push(term("Starts from", element("code", entry.start), " in the other repository. Agentflow fetched nothing, so the commit can be old."));
        return out;
      }) || held;
      held = draw.refill(details, JSON.stringify([entry.id, entry.name, entry.harness, entry.created, session?.id, session?.home, session?.ended]), () => {
        const out = [term("Delegation", element("code", entry.id)), term("Harness", entry.name + (entry.harness && entry.harness !== entry.name ? " (" + entry.harness + ")" : ""))];
        if (session) out.push(term("Session", element("code", session.id)));
        if (session?.home) out.push(term("Home folder", session.home === "real" ? "Your own home folder, so the harness uses your sign-in." : "A separate, empty home folder."));
        if (entry.created) out.push(term("Started", clock(entry.created, now())));
        if (session?.ended) out.push(term("Ended", clock(session.ended, now())));
        return out;
      }) || held;
      if (fresh) more.open = false;

      task.hidden = !session?.prompt;
      // The task is the words of whoever delegated it, marked as the sessions page marks the same prompt: an
      // agent's has the dashed line of the agent's text.
      const author = entry.startedBy === "person" ? "task" : k.promptAuthor(entry.startedBy, false, false);
      held = draw.refill(taskBody, entry.id + ":" + (session?.prompt.length || 0) + ":" + author, () => session?.prompt ? [k.promptBox(session.prompt, "Task", author)] : []) || held;

      renderStream(entry, fresh);

      const ended = Boolean(session) && session.state === "ended";
      changed.hidden = !ended;
      held = draw.refill(changedBody, JSON.stringify([entry.id, ended, session?.changed]), () => {
        if (!ended) return [];
        if (!session.changed.length) return [element("p", "No file in the worktree differed from its last commit when the session ended.", "muted")];
        const files = element("ul", "", "ai-paths ai-changed-list");
        files.setAttribute("aria-labelledby", "ai-delegate-changed-title");
        for (const path of session.changed) files.appendChild(element("li")).append(element("code", path));
        return [element("p", plural(session.changed.length, "file") + " in the worktree differed from the last commit when the session ended. A harness can change files without telling Agentflow, so review them before you use them." + (session.changed.length >= 200 ? " The list stops at 200 files." : ""), "muted ai-hint"), files];
      }) || held;

      const over = !view.live && entry.state !== "discarded";
      // A failed delegation may have created nothing: the page does not say that a worktree exists.
      const part_ = entry.state === "failed";
      keep.hidden = !over;
      put(keepTitle, part_ ? "What was created is kept" : "The worktree is kept");
      held = draw.refill(keepBody, JSON.stringify([entry.id, over, part_, entry.path, entry.worktree, windows]), () => over ? [
        element("p", part_ ? "Agentflow removes nothing by itself. A worktree and a branch that were created before the failure stay in the other repository until you discard them. The failure may have come before either was created."
          : "Agentflow removes nothing by itself. The worktree and its branch stay in the other repository until you discard them.", "ai-delegate-step"),
        ...goThere(entry, part_ ? "To look at the files, if the folder was created:" : "To look at the files:"),
        ...draw.offer(part_ ? "To remove what was created and this record, in a terminal in this repository:" : "To remove the worktree, its branch and this record, in a terminal in this repository:", "agentflow ai discard " + entry.id, "Command that discards the delegation", discardEffect(""))
      ] : []) || held;
      if (held) find("ai-delegate-item-title").focus({preventScroll: true});
    }

    // ---- The view ----

    function render() {
      if (!current) return;
      find("ai-delegate").hidden = false;
      if (!current.items.some(entry => entry.id === selected)) {
        if (selected && find("ai-delegate-item").contains(document.activeElement)) find("ai-delegate-title").focus({preventScroll: true});
        selected = (current.items.find(entry => entry.waiting) || current.items.find(entry => entry.view.live) || current.items[0] || {id: ""}).id;
      }
      const any = current.items.length > 0;
      const waiting = current.items.reduce((sum, entry) => sum + entry.waiting, 0), running = current.items.filter(entry => entry.view.live).length;
      const none_ = find("ai-delegate-none");
      put(none_, current.offers ? "" : "This console's daemon does not show delegated sessions. Update Agentflow, then stop the console and open it again with agentflow ui.");
      none_.hidden = current.offers;
      const summary = [plural(current.items.length, "delegation")];
      if (running) summary.push(running + " running");
      if (waiting) summary.push(plural(waiting, "request waits", "requests wait") + " for an answer in another repository");
      put(find("ai-delegate-summary"), any ? summary.join(" · ") + "." + (current.full ? " Only the 20 newest are shown." : "") : "");
      find("ai-delegate-summary").hidden = !any;
      find("ai-delegate-results").hidden = !any;
      find("ai-delegate-empty").hidden = any || !current.offers;
      const jump = find("ai-delegate-jump");
      put(jump, "Delegated sessions" + (any ? " (" + current.items.length + (waiting ? ", " + plural(waiting, "request waits", "requests wait") : "") + ")" : ""));
      jump.hidden = false;
      renderList();
      renderItem();
    }

    // Show the ai state. With flash, changes are announced. null keeps the
    // last values.
    function show(raw, flash = false) {
      const next = read.state(raw);
      if (!next) return current;
      const before = flash ? current : null;
      const old = new Map((before?.items || []).map(entry => [entry.id, entry]));
      const said = [];
      for (const entry of next.items) {
        const was = old.get(entry.id), heard = told.get(entry.id) || 0;
        told.set(entry.id, entry.waiting);
        if (!before) continue;
        // A request that waits is said on every page: nobody else answers it.
        if (entry.waiting > heard) said.push({text: "The session delegated to " + where(entry) + " waits for an answer. It can be answered only in that repository" + (open() ? "" : ". The AI sessions page shows the command"), always: true});
        if (!was) said.push({text: "Delegation to " + where(entry) + " started"});
        else if (was.view.label !== entry.view.label && entry.view.label !== "Waiting for an answer") said.push({text: "Delegation to " + where(entry) + ": " + entry.view.label.toLowerCase()});
      }
      for (const id of [...told.keys()]) if (!next.items.some(entry => entry.id === id)) told.delete(id);
      current = next;
      render();
      const audible = said.filter(entry => entry.always || open()).map(entry => entry.text);
      if (audible.length) {
        const first = audible.slice(0, 3);
        if (audible.length > first.length) first.push("and " + plural(audible.length - first.length, "more change"));
        options.announce(first.join(". ") + ".");
      }
      return current;
    }
    // The stream's state: {state, offline, ready, present}.
    function status(next) {
      live = next;
      if (current) renderItem();
    }
    // The page opened: output that arrived while it was closed shows its end.
    function tick() {
      if (current && follow && open()) toEnd(stream);
      if (onScreen() && !watching) watching = frame(watch);
    }

    stream.addEventListener("scroll", () => {
      follow = atEnd(stream);
      if (follow) { unread = 0; latest.hidden = true; }
    }, {passive: true});
    latest.addEventListener("click", () => {
      toEnd(stream);
      follow = true;
      unread = 0;
      latest.hidden = true;
      stream.focus({preventScroll: true});
    });
    find("ai-delegate-jump").addEventListener("click", () => {
      find("ai-delegate-title").focus({preventScroll: true});
      find("ai-delegate").scrollIntoView({block: "start"});
    });

    return {
      show, status, tick, select, read,
      stop() { if (watching) cancelAnimationFrame(watching); },
      get state() { return current; },
      get selected() { return selected; },
      // For the browser test and the fixture: the platform.
      get windows() { return windows; },
      set windows(value) { windows = value === true; if (current) renderItem(); }
    };
  }

  scope.AgentflowAIDelegate = {createDelegate, reader, tools, stateView, failureText, gitFailure, quoteWord, cdLine, onWindows, named, discardEffect};


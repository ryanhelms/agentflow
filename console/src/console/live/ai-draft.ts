// @ts-nocheck
// Port of the classic AI draft controller.
import { scope } from "./ai-scope";
import { featureIDs, featureNames, featureWhat, draftStates, partNames, sourceNames, exclusions, targetNames, operations, confirmForm, hashForm, threadForm, plainWord, maxText, maxHint, maxSent, maxDrafts, maxParts, maxExcluded, maxTargets, maxCandidates, maxFields, maxIssues, maxWords, maxCommand, maxValue, maxPlanWord, maxPlanWords, confirmFor, armAfter, startWithin, forgetAfter, forgetTurnAfter, shellWord, commandLine, onWindows, prepares, usage, postsNotes, effect, size, inSentence, duration, failures, worked, stateView, cancellable, routeTargets, routeNames, read as draftReaders } from "../screens/ai/draft-model";

// The draft view on the AI sessions page (docs/design/ui/ai-draft.md). It
// shows two parts of the repository's "ai" state from the event stream:
// AIState.Features and AIState.Drafts in
// internal/webui/projection_ai_state.go. Every value arrives over the
// stream. The page sends three requests: POST api/ai/draft asks Agentflow
// what a draft would send, POST api/ai/draft/confirm sends it, and POST
// api/ai/cancel stops a draft. Only the first answers with data: the
// manifest, which lists what would be sent and never holds the data.
//
// The page applies nothing. A finished draft shows each candidate's command
// to copy into a terminal, where the command's own checks run.
//
// Everything in a draft is untrusted: the model's text, and the paths, task
// titles and review text a manifest or a target names. It is always set as
// text, never as markup and never as rendered Markdown; no address in it is
// a link; and it sits in a box of its own, so it cannot pass for a heading,
// a button or a note of the page.
//
// The helpers that clean text come from the AI sessions page (options.kit),
// so both views treat hidden characters the same way.

  // The readers and the words are typed in screens/ai/draft-model.ts.
  const reader = () => draftReaders;

  // options: those of AgentflowAI.createAI ({root, announce, request,
  // settingsRoute, copy, arm}) and kit, the helpers of ai-panel.js. root
  // holds the markup of index.html.
  function createDraft(options) {
    const k = options.kit;
    const {text, list, record, plural, number, shown, block, wholeBlock, bytes, parts, markName, codeName, clock, remaining, element, stateTag, setTag, put, term, plainCode, now, open} = k;
    const read = reader(k);
    const find = id => options.root.querySelector("#" + id);
    const armFor = Number.isFinite(options.arm) ? options.arm : armAfter;
    const timers = new WeakMap(), signatures = new WeakMap();
    const mine = new Set(); // drafts this page sent
    let current = null, live = {state: "connecting"}, ticker = 0, armTimer = 0, sequence = 0;
    // step: "" (nothing open), compose, preparing, confirm, sending.
    let step = "", feature = "", note = {text: "", bad: false};
    let confirm = null; // {id, manifest, until, armedAt, place, said}
    let pending = null; // a draft this page sent that the stream has not shown: {feature, at, known}
    let lastRaw = null; // the ai state last shown, for the dropped turns of a session
    const unasked = new Set(); // drafts this page started without a question (autonomy "auto")
    // A list of files left out scrolls at 38 rem and wider. Only then is it a stop for the Tab key.
    const narrow = matchMedia("(max-width: 38rem)");
    function focusable(paths) {
      if (paths.dataset.long === "true" && !narrow.matches) { paths.tabIndex = 0; paths.setAttribute("aria-label", paths.dataset.label); }
      else { paths.removeAttribute("tabindex"); paths.removeAttribute("aria-label"); }
    }
    const onNarrow = () => { for (const paths of options.root.querySelectorAll(".ai-draft-excluded")) focusable(paths); };
    narrow.addEventListener("change", onNarrow);
    const autoNote = "The draft started without a question, because your autonomy settings allow that. What it sent is listed on the draft.";
    // After Send the list goes away and the page gets shorter. The line that says what happened stays in view,
    // so the reader is not left at an arbitrary place (phase 11 P8.5).
    const keepInView = () => find("ai-draft-status").scrollIntoView({block: "nearest"});
    // The newest record of a dropped queued turn in a session's stream; 0 when it has none.
    const droppedIn = (raw, id) => {
      const host = id && list(record(raw)?.sessions).map(record).find(item => item && item.id === id);
      return Math.max(0, ...list(host?.items).map(record).filter(entry => entry && record(entry.dropped) && Number.isSafeInteger(entry.seq)).map(entry => entry.seq));
    };
    let selected = "", cancel = {session: "", state: "", message: ""};
    let windows = onWindows(globalThis.navigator);

    // Replace a part only when what it shows changed. It says whether focus
    // was inside, so the caller can put it somewhere that still exists.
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
    const exactly = value => marked(element("code", "", "ai-exact"), value);
    // Text of several lines in a box that scrolls. It takes focus so the
    // keyboard can scroll it.
    function textBox(value, what, klass = "", max = maxValue) {
      const pre = marked(element("pre", "", ("ai-text " + klass).trim()), block(value, max));
      pre.tabIndex = 0;
      pre.setAttribute("role", "group");
      pre.setAttribute("aria-label", what);
      return pre;
    }
    const label = value => element("p", value, "ai-ask-label");
    function copyButton(name, value, what) {
      const button = element("button", "", "button secondary small ai-draft-copy");
      button.type = "button";
      const shownName = element("span", name);
      button.append(shownName);
      button.setAttribute("aria-label", name + ": " + what);
      button.addEventListener("click", async () => {
        try {
          await (options.copy ? options.copy(value) : navigator.clipboard.writeText(value));
          options.announce(what + " copied.");
          clearTimeout(timers.get(button));
          shownName.textContent = "Copied";
          timers.set(button, setTimeout(() => { shownName.textContent = name; }, 2000));
        } catch {
          options.announce("The browser did not allow copying. Select the text to copy it.");
        }
      });
      return button;
    }
    const draft = () => current?.drafts.find(item => item.key === selected) || null;
    const offered = id => current?.features.find(item => item.id === id && item.available) || null;
    const settings = () => options.settingsRoute ? options.settingsRoute("ai") : "#settings?group=ai";
    const offline = () => live.state === "offline";

    // ---- What a draft sends ----

    // The manifest, in Agentflow's words. asking is true before the reader
    // decides, false for a draft that was sent.
    function manifestView(m, asking) {
      if (!m) return [element("p", asking ? "Agentflow did not say what this draft would send." : "Agentflow did not keep the list of what this draft sent.", "ai-ask-fixed")];
      const out = [];
      const facts = element("dl", "", "ai-ask-facts");
      facts.append(term("Harness", m.name + (m.harness && m.harness !== m.name ? " (" + m.harness + ")" : "") + (m.version ? ", version " + m.version : "")));
      if (m.path) facts.append(term("Program", exactly(m.path)));
      facts.append(term("After that", "The harness passes it to its model provider. The provider and the harness may keep it, under their own terms."));
      if (m.worktree) facts.append(term("Worktree", exactly(m.worktree)));
      if (m.branch) facts.append(term("Branch", exactly(m.branch)));
      if (m.limit) facts.append(term("Time limit", "Agentflow stops the draft after " + duration(m.limit) + "."));
      if (asking) facts.append(term("If it changes", "If any part changes before you choose Send, Agentflow sends nothing and you request the draft again."));
      out.push(label(asking ? "Where it goes" : "Where it went"), facts);

      // What was held back comes before the list, so it is read first.
      const excluded = m.parts.reduce((sum, part) => sum + part.excluded.length + part.more, 0);
      const redacted = m.parts.reduce((sum, part) => sum + part.redacted, 0);
      const cut = m.parts.filter(part => part.cut).length;
      const held = [];
      if (excluded) held.push(plural(excluded, "file is", "files are") + " left out: the path is sent, the content is not.");
      if (redacted) held.push(plural(redacted, "value that looks like a token is", "values that look like tokens are") + " replaced with [redacted].");
      if (cut) held.push(plural(cut, "part is", "parts are") + " cut to fit.");
      out.push(held.length ? element("p", held.join(" "), "ai-ask-warn ai-draft-held") : element("p", "Nothing is left out, cut or replaced.", "muted ai-draft-held"));

      const table = element("table", "", "ai-draft-parts");
      table.append(element("caption", (asking ? "What would be sent: " : "What was sent: ") + plural(m.parts.length, "part") + ", " + size(m.bytes) + " with Agentflow's instructions"));
      const head = table.createTHead().insertRow();
      for (const name of ["Part", "From", "Size"]) {
        const cell = element("th", name);
        cell.scope = "col";
        head.append(cell);
      }
      const body = table.createTBody();
      for (const part of m.parts) {
        const row = body.insertRow();
        const what = element("th", "", "ai-draft-part");
        what.scope = "row";
        what.append(element("span", part.label, "ai-draft-part-name"));
        if (part.cut) what.append(element("p", "Cut to fit: " + size(part.bytes) + " of " + size(part.original) + " is sent.", "ai-draft-part-note"));
        if (part.redacted) what.append(element("p", plural(part.redacted, "value") + " that " + (part.redacted === 1 ? "looks" : "look") + " like a token " + (part.redacted === 1 ? "is" : "are") + " replaced with [redacted].", "ai-draft-part-note"));
        row.append(what, element("td", part.source), element("td", size(part.bytes), "ai-draft-size"));
        if (part.excluded.length) {
          // The files left out get a row of their own, as wide as the table: in the first column a long path
          // had a third of a narrow screen and a scroll box inside it (phase 11 P8.5).
          const count = part.excluded.length + part.more;
          const wide = body.insertRow().insertCell();
          wide.colSpan = 3;
          wide.className = "ai-draft-part-left";
          const what = wide;
          what.append(element("p", "Left out of " + part.label + ", content not sent (" + plural(count, "file") + "):", "ai-draft-part-note"));
          const paths = element("ul", "", "ai-draft-excluded");
          // The list takes focus where it scrolls, so the keyboard can scroll it: with more than five files, and
          // not below 38 rem, where it is as long as its content.
          paths.dataset.label = "Files left out of " + part.label;
          paths.dataset.long = String(part.excluded.length > 5);
          focusable(paths);
          for (const entry of part.excluded) {
            const item = element("li");
            item.append(exactly(entry.path), element("span", entry.reason, "ai-draft-reason"));
            paths.append(item);
          }
          if (part.more) paths.append(element("li", "and " + plural(part.more, "more file"), "muted"));
          what.append(paths);
        }
      }
      out.push(table);
      // The list names the parts; it does not show their text. Before Send the page says where to read it (phase 11 P8.5).
      if (asking) out.push(element("p", "This list shows each part, where it is from and its size, not its text. To read a part's text before you send, read it at its source: your own git diff, git log and files for a part from git, the pull request or its checks for a part from GitHub. A part from you is what you typed above.", "muted ai-hint ai-draft-read"));

      if (m.targets.length) {
        const box = element("div", "", "ai-said ai-draft-targets");
        box.append(element("p", (asking ? "The model is asked about " : "The model was asked about ") + plural(m.targets.length, "item") + ". Their names are text from the task, the template or reviewers; Agentflow did not check it.", "ai-said-label"));
        const items = element("ol", "", "ai-draft-target-list");
        for (const item of m.targets) {
          const row = element("li");
          row.value = item.index || 1;
          row.append(element("span", (targetNames[item.kind] || "item") + (item.done ? ", already ticked" : ""), "ai-draft-reason"), exactly(item.label));
          items.append(row);
        }
        box.append(items);
        out.push(box);
      }
      if (m.hint) out.push(label("Your hint, as it is sent"), textBox(m.hint, "Your hint", "ai-draft-own", maxSent));
      if (m.text) out.push(label("Your description, as it is sent"), textBox(m.text, "Your description", "ai-draft-own ai-draft-own-long", maxSent));
      if (m.never.length) {
        const never = element("details", "", "ai-more ai-draft-never");
        never.append(element("summary", "Never sent, by any draft"));
        const items = element("ul", "", "ai-draft-never-list");
        for (const item of m.never) items.append(element("li", item));
        never.append(items);
        out.push(never);
      }
      if (m.hash) {
        const print = element("details", "", "ai-more");
        print.append(element("summary", "Prompt fingerprint"), element("p", "SHA-256 of the prompt, " + number(m.bytes) + " bytes. Agentflow sends only the prompt with this fingerprint.", "muted ai-hint"), exactly(m.hash));
        out.push(print);
      }
      return out;
    }

    // ---- The features ----

    function reason(item) {
      if (item.code === "feature_off") return "Off. No harness is chosen for this feature, so nothing can be sent for it.";
      if (item.code === "feature_off_account") return "Off. The account this console runs as names another harness for this feature.";
      if (item.code === "not_ready") return (item.name ? "The harness " + item.name : "Its harness") + " is not ready.";
      if (item.code === "repo_disabled") return "This repository turned AI sessions off.";
      return "Not available." + (item.code ? " Reason code " + item.code + "." : "");
    }
    function buildFeature(item) {
      const row = element("li", "", "ai-draft-feature");
      row.dataset.feature = item.id;
      const head = element("div", "", "ai-draft-feature-head");
      head.append(element("h3", item.label, "ai-draft-feature-name"), stateTag(item.available ? "Ready" : item.code === "feature_off" ? "Off" : "Not ready", item.available ? "ok" : item.code === "feature_off" ? "neutral" : "warn"));
      row.append(head, element("p", featureWhat[item.id], "ai-draft-feature-what"));
      if (item.available) {
        row.append(element("p", "Its harness is " + item.name + ".", "muted ai-draft-feature-why"));
        const button = element("button", "Draft", "button secondary small ai-draft-open");
        button.type = "button";
        button.dataset.feature = item.id;
        button.setAttribute("aria-label", "Draft: " + item.label);
        button.setAttribute("aria-controls", "ai-draft-compose");
        button.addEventListener("click", () => openCompose(item.id));
        row.append(button);
      } else {
        row.append(element("p", reason(item), "ai-draft-feature-why"));
        if (item.fix) row.append(element("p", item.fix, "muted ai-draft-feature-why"));
        const link = element("a", "Open the AI settings", "ai-draft-settings");
        link.setAttribute("href", settings());
        link.setAttribute("aria-label", "Open the AI settings for " + item.label);
        row.append(link);
      }
      return row;
    }
    function renderFeatures() {
      const none = find("ai-draft-none");
      put(none, current.features.length ? "" : current.offers ? "This build of Agentflow has no draft feature yet." : "This console's daemon does not offer drafts. Update Agentflow, then stop the console and open it again with agentflow ui.");
      none.hidden = current.features.length > 0;
      const target = find("ai-draft-features");
      const focused = target.contains(document.activeElement) ? document.activeElement.dataset?.feature : "";
      if (refill(target, JSON.stringify(current.features), () => current.features.map(buildFeature))) {
        (target.querySelector('.ai-draft-open[data-feature="' + focused + '"]') || find("ai-draft-title")).focus({preventScroll: true});
      }
      const busy = step !== "";
      for (const button of target.querySelectorAll(".ai-draft-open")) button.setAttribute("aria-expanded", String(busy && button.dataset.feature === feature));
    }

    // ---- Asking for a draft ----

    function counter(input, max, what) {
      const line = element("p", "", "ai-draft-count");
      line.id = input.id + "-count";
      input.setAttribute("aria-describedby", line.id);
      const update = () => {
        const used = bytes(input.value.trim());
        put(line, used > max ? what + " is " + number(used - max) + " bytes too long. The limit is " + number(max) + " bytes." : number(used) + " of " + number(max) + " bytes");
        line.dataset.state = used > max ? "bad" : "";
      };
      input.addEventListener("input", update);
      update();
      return line;
    }
    function field(name, id, tag, rows) {
      const wrap = element("label", name);
      const input = element(tag);
      input.id = id;
      if (rows) input.rows = rows;
      input.autocomplete = "off";
      input.spellcheck = tag === "textarea";
      wrap.append(input);
      return [wrap, input];
    }
    function buildInputs() {
      const out = [];
      if (feature === "ticket") {
        const [wrap, input] = field("Description, in your own words (required)", "ai-draft-text", "textarea", 6);
        out.push(wrap, counter(input, maxText, "The description"), element("p", "Agentflow uses your default task template, when your task provider has one.", "muted ai-hint"));
      }
      if (feature === "reply") {
        const [wrap, input] = field("One review thread only (optional)", "ai-draft-thread", "input");
        input.type = "text";
        out.push(wrap, element("p", "Paste a thread ID from agentflow review. Leave it empty to draft replies to every open thread, at most 10.", "muted ai-hint"));
      }
      const [wrap, input] = field("Hint for the model (optional)", "ai-draft-hint", "textarea", 2);
      out.push(wrap, counter(input, maxHint, "The hint"));
      find("ai-draft-inputs").replaceChildren(...out);
    }
    function openCompose(id) {
      if (step === "sending" || !offered(id)) return;
      sequence++;
      feature = id;
      step = "compose";
      confirm = null;
      note = {text: "", bad: false};
      buildInputs();
      render();
      find("ai-draft-compose-title").focus();
    }
    function closeCompose() {
      sequence++;
      const was = feature;
      step = "";
      confirm = null;
      note = {text: "", bad: false};
      render();
      (find("ai-draft-features").querySelector('.ai-draft-open[data-feature="' + was + '"]') || find("ai-draft-title")).focus({preventScroll: true});
    }
    // What the console said about a request it refused: its own code,
    // message and fix (aiDraftRefusal), or the error's text.
    function refusal(error) {
      const body = record(error?.body);
      const message = shown(body?.message, 400) || shown(error?.message, 300) || "The console did not say why.";
      const fix = shown(body?.fix, 400);
      return {text: "Nothing was sent. " + message + (fix ? " " + fix : ""), bad: true, code: plainCode.test(text(body?.code)) ? body.code : ""};
    }
    const value = id => (find(id)?.value || "").trim();
    async function prepare() {
      if (step !== "compose" || !options.request) return;
      const fail = (message, id) => {
        note = {text: message, bad: true};
        render();
        find(id)?.focus();
      };
      const input = {};
      if (feature === "ticket") {
        input.text = value("ai-draft-text");
        if (!input.text) return fail("Write a description first.", "ai-draft-text");
        if (bytes(input.text) > maxText) return fail("The description is too long.", "ai-draft-text");
      }
      if (feature === "reply" && value("ai-draft-thread")) {
        input.thread = value("ai-draft-thread");
        if (!threadForm.test(input.thread)) return fail("This does not look like a thread ID.", "ai-draft-thread");
      }
      if (value("ai-draft-hint")) {
        input.hint = value("ai-draft-hint");
        if (bytes(input.hint) > maxHint) return fail("The hint is too long.", "ai-draft-hint");
      }
      const turn = ++sequence, asked = feature;
      const known = new Set((current?.drafts || []).map(item => item.key));
      step = "preparing";
      note = {text: "Agentflow is gathering what this draft would send. Nothing is sent yet.", bad: false};
      render();
      let answer = null, failed = null;
      try { answer = await options.request("api/ai/draft", {feature: asked, input}); }
      catch (error) { failed = refusal(error); }
      if (turn !== sequence) return; // the reader closed the request or began another
      if (failed) {
        step = "compose";
        note = failed;
        render();
        return;
      }
      const id = text(record(answer)?.confirm);
      if (!id) {
        // 202: the reader's autonomy settings start drafts without a question.
        pending = {feature: asked, at: now(), known, auto: true};
        step = "";
        note = {text: autoNote, bad: false};
        render();
        find("ai-draft-title").focus({preventScroll: true});
        keepInView();
        return;
      }
      // Phase 10A: where the draft would run, and for a session a person
      // started the allow-rules warning, both Agentflow's words. An older
      // console sends neither: the draft then runs in a fresh draft session.
      const going = record(answer.route) ? read.route(answer.route, "") : null;
      const warning = shown(answer.warning, 600);
      // Phase 10B: a New route starts a session, and "start" is that session's plan.
      const start = read.plan(answer.start);
      confirm = {id: confirmForm.test(id) ? id : "", manifest: read.manifest(answer.manifest), route: going, warning, start, until: now() + confirmFor, armedAt: now() + armFor, place: "", said: ""};
      step = "confirm";
      note = {text: "", bad: false};
      render();
      find("ai-draft-confirm-title").focus();
      options.announce("Nothing has been sent yet. Read what this draft would send, then choose Send or Discard." + (going ? " " + goingSentence(going, start) : "") + (warning ? " " + warning : "")
        + (start?.files.length ? " Warning: " + plural(start.files.length, "control file") + " changed. The harness loads " + (start.files.length === 1 ? "it" : "them") + " when it starts." : "")
        + (startBlocked(going, start) ? " " + startBlocked(going, start) : ""));
    }

    // ---- The reader's decision ----

    // Where a button is on the page. Send answers only where it has stood still.
    function where(button) {
      const box = button.getBoundingClientRect();
      return [Math.round(box.top + scrollY), Math.round(box.left + scrollX), Math.round(box.width)].join(":");
    }
    // Where the draft would run, said once in the announcement and shown
    // next to Send.
    function goingSentence(r, start) {
      if (r.target === "session") return "It would run as a turn of the agentflow session in this worktree.";
      if (r.target === "new") return start ? "Send starts a new session in this worktree, not only a draft. Read what that session may use." : "It would run in a new session in this worktree, which asks before every write and command.";
      if (r.target === "draft") return "It would run in a fresh draft session that cannot change files.";
      return "It would run in a place this console does not know.";
    }
    const confirmRouteNames = {draft: "A fresh draft session", session: "A turn of this worktree's session", new: "A new session in this worktree", unknown: "A place this console does not know"};
    // Why Send is not offered for a route that starts a session: the page must show all that the session may use.
    function startBlocked(r, start) {
      if (!start && r?.target !== "new") return "";
      if (!start) return "The console did not say what the new session may use, so this page cannot start it. Run agentflow ai draft " + feature + " in a terminal instead: it shows the session before it asks you.";
      // A plan without a route has no place on the page, so it is not shown: the same answer.
      if (!start.complete || !r) return "This page cannot show all of what the new session may use as it is (marked \ufffd), so it cannot start it. Run agentflow ai draft " + feature + " in a terminal instead.";
      return "";
    }
    const homes = {real: "Your own home folder, so the harness uses your sign-in.", isolated: "A separate, empty home folder."};
    const codes = (values, name) => {
      const items = element("ul", "", "ai-paths ai-draft-start-list");
      items.setAttribute("aria-label", name);
      // A long list scrolls, so it takes focus: the keyboard can reach every entry before Send.
      items.tabIndex = 0;
      for (const value of values) items.appendChild(element("li")).append(exactly(value));
      return items;
    };
    // The session that Send starts, with the facts "agentflow ai draft" prints in a terminal before it asks (printStart in
    // internal/command/ops/ai_draft.go), and every other field of the plan. All of it is text; a hidden character shows as a mark.
    function startView(start) {
      const out = [element("h4", "The session that Send starts", "ai-draft-start-title")];
      // The warning comes first: these files can tell the harness what to do before it asks anything.
      if (start.files.length) {
        const warn = element("div", "", "ai-warn ai-draft-start-files");
        warn.append(element("p", "Warning: " + (start.files.length === 1 ? "this control file" : "these control files") + " changed. The harness loads " + (start.files.length === 1 ? "it" : "them") + " when it starts, before it asks you anything. Read " + (start.files.length === 1 ? "it" : "them") + " first."), codes(start.files, "Changed control files"));
        out.push(warn);
      }
      const facts = element("dl", "", "ai-facts ai-draft-start");
      const sure = start.ceiling === "confirm";
      facts.append(term("Session", sure ? "A new session in this worktree. Every write and command asks you." : "A new session in this worktree. The plan does not say that every write and command asks you."),
        term("Ceiling", start.ceiling ? exactly(start.ceiling) : "Not reported"),
        term("Program", start.path ? exactly(start.path) : "Not reported"),
        term("Arguments", start.args.length ? codes(start.args, "Arguments") : "None"),
        term("Home", homes[start.home] || (start.home ? exactly(start.home) : "Not reported")),
        term("Variables", start.env.length ? codes(start.env, "Variables the harness gets, by name") : "None"));
      if (start.credentials.length) facts.append(term("Sign-in variables passed to the harness", codes(start.credentials, "Sign-in variables passed to the harness")));
      facts.append(term("MCP", start.mcp ? "Agentflow's read-only tools." : start.mcpSkipped ? element("span", "None (", "ai-draft-start-mcp") : "None."));
      if (!start.mcp && start.mcpSkipped) facts.lastElementChild.querySelector(".ai-draft-start-mcp").append(exactly(start.mcpSkipped), ")");
      facts.append(term("Harness", (start.name || start.harness || "Not reported") + (start.harness && start.harness !== start.name ? " (" + start.harness + ")" : "") + (start.version ? ", version " + start.version : "")));
      if (start.command) facts.append(term("Configured command", exactly(start.command)));
      if (start.identity) facts.append(term("Identity", exactly(start.identity)));
      if (start.worktree) facts.append(term("Worktree", exactly(start.worktree)));
      if (start.branch) facts.append(term("Branch", exactly(start.branch)));
      facts.append(term("Started by", (start.startedBy === "person" ? "You" : start.startedBy === "agent" ? "An agent" : start.startedBy || "Not reported") + (start.surface ? ", from the " + start.surface : "") + (start.client ? " (" + start.client + ")" : "")));
      const limits = [start.maxDuration ? "ends after " + duration(start.maxDuration) : "", start.idle ? "ends after " + duration(start.idle) + " without activity" : "", start.ask ? "a question waits " + duration(start.ask) + " for your answer" : "",
        start.maxRunning ? "at most " + plural(start.maxRunning, "session") + " at a time" : ""].filter(Boolean);
      if (limits.length) facts.append(term("Limits", limits.join("; ") + "."));
      facts.append(term("Runs", start.detached ? "In the background, after this page closes too." : "In the foreground."));
      if (start.resumes) facts.append(term("Continues", exactly(start.resumes)));
      for (const entry of start.other) facts.append(term("Also in the plan: " + entry.name, exactly(entry.value)));
      out.push(facts);
      if (start.prompt) out.push(label("Start of the prompt (text from the request and the data it names)"), textBox(start.prompt, "Start of the session's prompt", "ai-draft-start-prompt", 8192));
      if (start.other.length) out.push(element("p", "This console does not know the fields marked \"Also in the plan\". Update Agentflow to read them in words.", "ai-ask-fixed"));
      return out;
    }
    function confirmRouteView(r, warning, m, start) {
      const out = [];
      const facts = element("dl", "", "ai-facts");
      facts.append(term("Where it will run", confirmRouteNames[r.target]));
      facts.append(term("Data goes to", m?.name || r.harness || "Not reported"));
      // A new session's ceiling is the plan's: the page does not promise more than the plan says.
      const asks = r.target === "new" && start && start.ceiling !== "confirm" ? "The plan does not say. Its ceiling is listed below."
        : r.target === "draft" ? "Nothing to ask: a draft session gets no files, commands or tools." : r.ceiling === "confirm" || r.target === "new" ? "Every write and command." : "Anything your allow rules do not allow.";
      facts.append(term("Asks you first", asks));
      if (r.reason) facts.append(term("Why there", r.reason));
      out.push(facts);
      if (r.target === "session") out.push(element("p", "It waits for the session's current turn, so the draft can take as long as that turn. Cancel draft cannot stop it: only Cancel session on that session does.", "ai-ask-fixed"));
      if (warning) out.push(element("p", warning, "ai-warn"));
      if (start) out.push(...startView(start));
      return out;
    }
    function routeBox() {
      let box = find("ai-draft-confirm-route");
      if (!box) {
        box = element("div", "", "ai-draft-route ai-draft-confirm-route");
        box.id = "ai-draft-confirm-route";
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", "Where this draft would run");
        find("ai-draft-confirm-time").before(box);
      }
      return box;
    }
    function renderConfirm() {
      const box = find("ai-draft-confirm");
      const shownNow = (step === "confirm" || step === "sending") && Boolean(confirm);
      box.hidden = !shownNow;
      if (!shownNow) return;
      const m = confirm.manifest, t = now();
      const name = featureNames[feature] || "Draft";
      // A route that starts a session says so first: Send does more than start a draft.
      const starts = confirm.route?.target === "new" || Boolean(confirm.start), noStart = startBlocked(confirm.route, confirm.start);
      put(find("ai-draft-confirm-lead"), starts
        ? "Nothing has been sent yet. Send starts a new session in this worktree, not only a draft: that session can change files and run commands. Below is everything a " + inSentence(name) + " draft would send from this computer, and what the session may use. Discard sends nothing and starts nothing."
        : "Nothing has been sent yet. This is everything a " + inSentence(name) + " draft would send from this computer. Send starts the draft. Discard sends nothing.");
      refill(find("ai-draft-confirm-body"), confirm.id + ":" + (m?.hash || ""), () => manifestView(m, true));
      const going = routeBox();
      going.hidden = !confirm.route;
      if (confirm.route) {
        going.dataset.target = confirm.route.target;
        refill(going, confirm.id + ":" + JSON.stringify([confirm.route, confirm.warning, confirm.start, feature]), () => confirmRouteView(confirm.route, confirm.warning, m, confirm.start));
      }
      const left = confirm.until - t, over = left <= 0;
      const listed = Boolean(confirm.id && m && m.complete), whole = listed && !noStart;
      const blocked = find("ai-draft-confirm-blocked");
      put(blocked, whole ? "" : listed ? noStart : "This console cannot show the whole list of what would be sent, so it cannot send this draft. Run agentflow ai draft " + feature + " in a terminal instead.");
      blocked.hidden = whole;
      const away = find("ai-draft-confirm-offline");
      away.hidden = !offline();
      const clock_ = find("ai-draft-confirm-time");
      put(clock_, over ? "The time to send ran out. Nothing was sent. Request the draft again." : whole ? "Send within " + remaining(left) + ". After that, nothing is sent." : "");
      clock_.dataset.state = over ? "over" : left <= 60000 ? "soon" : "";
      const send = find("ai-draft-send"), discard = find("ai-draft-discard");
      // Send is described by where it runs and the warning, not only by the title.
      send.setAttribute("aria-describedby", "ai-draft-confirm-title" + (confirm.route ? " ai-draft-confirm-route" : "") + " ai-draft-confirm-status");
      put(send.querySelector(".ai-draft-send-label"), (starts ? "Start a session and send to " : "Send to ") + (m?.name || "the harness"));
      if (over && !confirm.over) {
        // Said once; focus stays on a control that is still there.
        confirm.over = true;
        options.announce("The time to send ran out. Nothing was sent.");
        if (document.activeElement === send) discard.focus({preventScroll: true});
      }
      put(discard, over ? "Back to the request" : "Discard");
      send.hidden = !whole || over;
      const busy = step === "sending";
      send.disabled = busy;
      discard.disabled = busy;
      if (!send.hidden) {
        // A button that moved waits again from now, so only a recent move refuses a click.
        const place = where(send);
        if (place !== confirm.place) {
          if (confirm.place) confirm.armedAt = Math.max(confirm.armedAt, t + armFor);
          confirm.place = place;
        }
      }
      const waits = !busy && t < confirm.armedAt;
      if (waits) send.setAttribute("aria-disabled", "true");
      else send.removeAttribute("aria-disabled");
      clearTimeout(armTimer);
      if (waits) armTimer = setTimeout(renderConfirm, confirm.armedAt - t + 20);
      const line = find("ai-draft-confirm-status");
      put(line, confirm.said);
    }
    function discard() {
      if (step !== "confirm") return;
      sequence++;
      const late = Boolean(confirm?.over);
      confirm = null;
      step = "compose";
      note = {text: late ? "The time to send ran out. Nothing was sent." : "Discarded. Nothing was sent.", bad: false};
      render();
      find("ai-draft-compose-title").focus();
    }
    async function send() {
      if (step !== "confirm" || !confirm || !confirm.id || !confirm.manifest?.complete || startBlocked(confirm.route, confirm.start) || !options.request) return;
      const button = find("ai-draft-send"), t = now();
      if (confirm.until - t <= 0) return renderConfirm();
      const place = where(button);
      if (place !== confirm.place || t < confirm.armedAt) {
        // The button appeared or moved a moment ago: this click may not be meant for it.
        const moved = place !== confirm.place;
        confirm.place = place;
        if (moved) confirm.armedAt = t + armFor;
        confirm.said = "The button just " + (moved ? "moved" : "appeared") + ". Read the list, then choose again.";
        return renderConfirm();
      }
      const turn = ++sequence, asked = feature, name = confirm.manifest.name, route = confirm.route, toSession = route?.target === "session";
      const known = new Set((current?.drafts || []).map(item => item.key));
      step = "sending";
      confirm.said = "Sending…";
      renderConfirm();
      let failed = null;
      try { await options.request("api/ai/draft/confirm", {confirm: confirm.id}); }
      catch (error) { failed = refusal(error); }
      if (turn !== sequence) return;
      confirm = null;
      if (failed) {
        // The form is still filled in, so the reader can ask for the list again.
        step = "compose";
        note = failed;
        render();
        find("ai-draft-compose-title").focus();
        return;
      }
      // host and gone: the session the turn is queued on, and the newest record of a dropped turn it had then.
      const host = toSession ? text(route?.session) : "";
      pending = {feature: asked, at: now(), known, session: toSession, host, gone: droppedIn(lastRaw, host)};
      step = "";
      // A turn's draft is listed only when the turn ends (the console's
      // answer to a queued turn is 202 with nothing in it).
      note = {text: toSession
        ? "Sent to " + name + " as a queued turn of the session in this worktree. Its draft appears under Drafts when that turn ends, which can take as long as the session's current turn. Cancel draft cannot stop it: only Cancel session on that session does."
        : "Sent to " + name + ". The draft appears under Drafts when it starts.", bad: false};
      render();
      find("ai-draft-title").focus({preventScroll: true});
      keepInView();
    }

    // ---- The drafts ----

    function startedText(item) {
      // A turn's draft carries its session's starter and start time, not
      // the draft's own, so the row names the turn instead.
      if (item.turn) return "Written by turn " + item.turn + " of a session";
      const who = item.startedBy === "agent" ? "Requested by an agent" : item.startedBy === "person" ? "Requested by you" : "Requested";
      return who + (item.created ? " at " + clock(item.created, now()) : "");
    }
    function buildRow(item) {
      const row = element("li");
      const button = element("button", "", "ai-row");
      button.type = "button";
      button.dataset.draft = item.key;
      const view = stateView(item);
      const head = element("span", "", "ai-row-head");
      head.append(element("strong", item.label, "ai-row-name"), stateTag(view.label, view.tone));
      button.append(head, element("span", startedText(item), "ai-row-start"));
      if (item.branch) button.append(element("code", item.branch, "ai-row-branch"));
      if (item.worktree) button.append(element("span", item.worktree, "ai-row-path"));
      if (item.key === selected) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => select(item.key, true));
      row.append(button);
      return row;
    }
    function renderList() {
      const target = find("ai-draft-list");
      const focused = target.contains(document.activeElement) ? document.activeElement.dataset?.draft : "";
      const signature = JSON.stringify(current.drafts.map(item => [item.key, item.state, item.code, item.startedBy, item.created, item.branch, item.worktree, item.route.target, item.key === selected]));
      if (refill(target, signature, () => current.drafts.map(buildRow))) {
        (target.querySelector('.ai-row[data-draft="' + focused + '"]') || find("ai-draft-title")).focus({preventScroll: true});
      }
    }
    function select(id, byReader) {
      if (!current?.drafts.some(item => item.key === id)) return;
      selected = id;
      render();
      if (byReader) find("ai-draft-item-title").focus({preventScroll: true});
    }

    async function sendCancel(item) {
      if (!options.request || !cancellable(item)) return;
      cancel = {session: item.id, state: "sending", message: "Asking the draft to stop…"};
      renderItem();
      try {
        await options.request("api/ai/cancel", {session: item.id});
        cancel = {session: item.id, state: "sent", message: "Cancel sent. The draft stops within a few seconds."};
      } catch (error) {
        cancel = {session: item.id, state: "failed", message: "The cancel was not sent. " + (shown(error?.message, 200) || "The console did not say why.")};
      }
      renderItem();
    }

    function notes(items, klass) {
      const box = element("ul", "", "ai-draft-notes " + klass);
      for (const item of items) box.append(element("li", item.message));
      return box;
    }
    // One candidate: the model's words in their own box, then Agentflow's
    // findings and the command, next to each other and last.
    function buildCandidate(item, n, of, session) {
      const card = element("li", "", "ai-draft-candidate");
      const name = operations[item.operation] || "Candidate";
      const what = of > 1 ? "candidate " + n : "the candidate";
      card.append(element("h5", of > 1 ? n + ". " + name : name, "ai-draft-candidate-title"));
      if (item.target) {
        const about = element("p", "", "ai-draft-about");
        about.append(element("span", "For this " + (targetNames[item.target.kind] || "item") + " (text from the task, the template or a reviewer):", "ai-draft-about-label"), exactly(item.target.label));
        card.append(about);
      }
      const box = element("div", "", "ai-said ai-draft-said");
      box.append(element("p", "Written by the model. Agentflow checked its form, not whether it is right or true.", "ai-said-label"));
      for (const entry of item.fields) {
        const head = element("div", "", "ai-draft-field-head");
        head.append(element("span", entry.label, "ai-draft-field-name"));
        if (!entry.value) {
          box.append(head, element("p", "Agentflow took this text out.", "muted ai-draft-field-gone"));
          continue;
        }
        const whole = wholeBlock(entry.value, maxValue);
        head.append(element("span", size(bytes(entry.value)), "ai-count"));
        if (whole) head.append(copyButton("Copy text", entry.value.replace(/\r\n?/g, "\n"), entry.label + " of " + what));
        box.append(head, textBox(entry.value, entry.label + " of " + what + ", written by the model", "ai-draft-value"));
        if (!whole) box.append(element("p", "This text is too long, or has characters this page cannot show as they are (marked �), so it is not offered to copy.", "ai-said-note"));
      }
      if (!item.fields.length) box.append(element("p", "The model wrote no text for this candidate.", "muted ai-draft-field-gone"));
      card.append(box);
      if (item.warnings.length) card.append(label("Look at this before you use it"), notes(item.warnings, "ai-draft-warnings"));
      if (item.issues.length) {
        card.append(label("Agentflow does not offer this candidate"), notes(item.issues, "ai-draft-issues"));
      } else if (item.command && windows) {
        // No line is safe to paste into PowerShell or cmd, so none is offered.
        const why = element("p", "This browser runs on Windows, where a pasted command could run drafted text, so Agentflow offers none to copy. To use the draft, copy each text above and pass it to the command yourself" + (usage[item.operation] ? ": " : ". To read the draft in a terminal: "), "ai-ask-fixed ai-draft-windows");
        why.append(element("code", usage[item.operation] || "agentflow ai status " + session));
        card.append(why, element("p", effect(item.operation), "muted ai-hint"));
      } else if (item.command) {
        const head = element("div", "", "ai-draft-field-head ai-draft-use");
        head.append(label("To use it, copy this command and run it in bash, zsh or fish"), copyButton("Copy command", item.command, "Command for " + what));
        const line = element("div", "", "ai-command ai-draft-command");
        const pre = element("pre");
        pre.tabIndex = 0;
        pre.setAttribute("role", "group");
        pre.setAttribute("aria-label", "Command for " + what);
        // The command carries the model's words (the message, a note). Each such word is marked, so the box
        // does not show them as if Agentflow had written them (phase 11 P8.5).
        const code = element("code");
        const texts = item.fields.map(entry => entry.value.replace(/\r\n?/g, "\n")).filter(Boolean);
        // A word is marked when it is one of the texts above, whole, or KEY=TEXT with such a text (a note for a
        // task). The console is not told which words the model wrote, so nothing is guessed from a part of a
        // word, and the sentence under the box does not claim that every word of the model is marked.
        const models = (word, index) => index > 0 && texts.some(value => word === value || (word.includes("=") && word.slice(word.indexOf("=") + 1) === value));
        let any = false;
        item.words.forEach((word, index) => {
          if (index) code.append(" ");
          if (models(word, index)) { any = true; code.append(marked(element("span", "", "ai-draft-model"), shellWord(word))); }
          else marked(code, shellWord(word));
        });
        // A candidate read without its words keeps the plain line.
        if (code.textContent !== item.command) { any = false; code.replaceChildren(); marked(code, item.command); }
        pre.append(code);
        line.append(pre);
        card.append(head, line);
        card.append(element("p", any ? "A dashed underline marks a word that is one of the model's texts above. Other words can carry the model's text too: read the whole command before you run it."
          : "This command can carry the model's text. Read the whole command before you run it.", "muted ai-hint ai-draft-model-note"));
        card.append(element("p", effect(item.operation), "muted ai-hint"));
      } else {
        const why = element("p", (item.odd ? "The command Agentflow sent for this candidate is not agentflow eod post with only KEY=NOTE words, so this console does not offer it." : "This console cannot show the whole command as it is, so it does not offer it.") + " Read the draft in a terminal: ", "ai-ask-fixed");
        why.append(element("code", "agentflow ai status " + session));
        card.append(why);
      }
      return card;
    }
    function buildItem(item, view) {
      const out = [];
      if (unasked.has(item.key)) out.push(element("p", autoNote, "ai-ask-fixed ai-draft-auto"));
      if (view.live) {
        if (offline()) out.push(element("p", "Live updates are offline, so this draft may have moved on.", "ai-ask-offline"));
        const box = element("div", "", "ai-cancel ai-draft-cancel");
        const mine_ = cancel.session === item.id ? cancel : {state: "", message: ""};
        if (cancellable(item) && mine_.state !== "sending" && mine_.state !== "sent") {
          const button = element("button", "Cancel draft", "button secondary small ai-danger");
          button.type = "button";
          button.dataset.action = "cancel";
          button.addEventListener("click", () => sendCancel(item));
          box.append(button);
        }
        const line = element("p", mine_.message, "ai-cancel-status");
        line.setAttribute("role", "status");
        line.setAttribute("aria-live", "polite");
        line.dataset.state = mine_.state === "failed" ? "bad" : "";
        box.append(line);
        out.push(box);
      }
      if (item.warnings.length) out.push(notes(item.warnings, "ai-draft-warnings"));
      if (item.denied) out.push(element("p", "The harness asked " + plural(item.denied, "time") + " for a file, a command or a tool. A draft gets none, so Agentflow refused.", "ai-warn ai-draft-denied"));
      // Where it ran comes before what it wrote, so the reader knows whose words these are first.
      out.push(...routeView(item));
      const result = item.result;
      const written = scope.AgentflowAIReport ? scope.AgentflowAIReport.parts(result?.written, {k, textBox, copyButton}, item.label) : [];
      out.push(...written);
      if (result?.candidates.length) {
        out.push(element("h4", plural(result.candidates.length, "candidate"), "ai-draft-part-title"));
        const cards = element("ol", "", "ai-draft-candidates");
        result.candidates.forEach((entry, n) => cards.append(buildCandidate(entry, n + 1, result.candidates.length, item.id)));
        out.push(cards);
      } else if (!written.length && (item.state === "ready" || item.state === "invalid")) {
        out.push(element("p", "The draft has no candidate.", "muted"));
      }
      if (result?.issues.length) out.push(element("h4", "What Agentflow did not make a candidate of", "ai-draft-part-title"), notes(result.issues, "ai-draft-issues"));
      if (result?.answer) {
        const whole = wholeBlock(result.answer, maxValue);
        const head = element("div", "", "ai-draft-field-head");
        head.append(element("span", "The model's answer, as text", "ai-draft-field-name"));
        if (whole) head.append(copyButton("Copy text", result.answer.replace(/\r\n?/g, "\n"), "The model's answer"));
        const box = element("div", "", "ai-said ai-draft-said");
        box.append(element("p", "Written by the model. Agentflow could not use it.", "ai-said-label"), head, textBox(result.answer, "The model's answer", "ai-draft-value"));
        out.push(box);
      }
      if (!view.live && item.state !== "ready" && offered(item.feature)) {
        const again = element("button", "Request a new draft", "button secondary small ai-draft-again");
        again.type = "button";
        again.addEventListener("click", () => openCompose(item.feature));
        out.push(again);
      }
      const facts = element("dl", "", "ai-facts");
      const who = item.startedBy === "agent" ? "An agent" : item.startedBy === "person" ? "You" : "Not reported";
      // A turn's draft is read from its session: who started that session, not who asked for the draft.
      facts.append(term(item.turn ? "Session started by" : "Requested by", who), term("Harness", item.name + (item.harness && item.harness !== item.name ? " (" + item.harness + ")" : "")));
      if (item.worktree) facts.append(term("Worktree", element("code", item.worktree)));
      if (item.branch) facts.append(term("Branch", element("code", item.branch)));
      if (item.created && !item.turn) facts.append(term("Started", clock(item.created, now())));
      if (item.ended && !item.turn) facts.append(term("Ended", clock(item.ended, now())));
      facts.append(term(item.turn ? "Session" : "Draft", element("code", item.id)));
      out.push(facts);
      const sent = element("details", "", "ai-more ai-draft-sent");
      sent.append(element("summary", "What this draft sent"), ...(item.turn
        ? [element("p", "Turn " + item.turn + " of the session wrote this draft. What the turn was asked is in that session's stream, under Turn " + item.turn + ".", "ai-ask-fixed")]
        : manifestView(item.manifest, false)));
      out.push(sent);
      return out;
    }

    // Where the draft ran, from its route (phase 10A): the target in
    // Agentflow's words, the session and the harness that got the data,
    // and what the session may do without asking.
    function routeView(item) {
      const r = item.route, out = [];
      const box = element("section", "", "ai-draft-route");
      box.dataset.target = r.target;
      box.setAttribute("aria-label", "Where this draft ran");
      const facts = element("dl", "", "ai-facts");
      // For a turn, the page's own words: the route's reason says "running", which stops being true when the session ends.
      facts.append(term("Where it ran", routeNames[r.target][0]), term("What that means", (r.target !== "session" && r.reason) || routeNames[r.target][1]));
      if (item.turn) facts.append(term("Turn", "Turn " + item.turn + " of the session"));
      if (r.target === "session" || r.target === "new") {
        const harness = r.harness && r.harness !== item.harness ? r.harness : item.name + (item.harness && item.harness !== item.name ? " (" + item.harness + ")" : "");
        facts.append(term("Data went to", harness || "Not reported"));
        // A new session always asks first. A session's ceiling is the one it has now, not the one the turn ran under.
        facts.append(term("Asks you first now", r.ceiling === "confirm" || r.target === "new" ? "Every write and command." : item.startedBy === "person" ? "Anything your allow rules do not allow." : "Not reported."));
      }
      box.append(facts);
      // A session a person started keeps their allow rules for routed work (owner answer 10).
      if (r.target === "session" && item.startedBy === "person") {
        // Compare the turn with the one that raised the ceiling, when the session's note is still kept.
        const raised = r.ceiling === "confirm" ? k.raisedAt?.(item.id) || 0 : 0;
        if (r.ceiling !== "confirm") box.append(element("p", "This session uses your allow rules. The data in this request was written by others and can make it write without asking.", "ai-warn"));
        else if (raised && item.turn < raised) box.append(element("p", "This turn ran under your allow rules, before the session began to ask first. Its data was written by others and could make it write without asking.", "ai-warn"));
        else if (!raised) box.append(element("p", "This turn may have run under your allow rules. Its data was written by others and could make it write without asking.", "ai-warn"));
      }
      if (r.session && k.hasSession?.(r.session)) {
        const button = element("button", "Show the session", "button secondary small ai-draft-route-open");
        button.type = "button";
        button.addEventListener("click", () => k.showSession(r.session));
        box.append(button);
      }
      out.push(box);
      return out;
    }
    function renderItem() {
      const item = draft(), panel = find("ai-draft-item");
      panel.hidden = !item;
      if (!item) return;
      const view = stateView(item);
      put(find("ai-draft-item-name"), item.label);
      setTag(find("ai-draft-item-state"), view.label, view.tone);
      put(find("ai-draft-item-detail"), view.detail);
      const signature = JSON.stringify([item, unasked.has(item.key), Boolean(k.hasSession?.(item.route.session)), k.raisedAt?.(item.id) || 0, cancel.session === item.id ? cancel : null, view.live && offline(), Boolean(offered(item.feature)), windows]);
      if (refill(find("ai-draft-item-body"), signature, () => buildItem(item, view))) find("ai-draft-item-title").focus({preventScroll: true});
    }

    // ---- The view ----

    function renderNote() {
      const line = find("ai-draft-status");
      let said = note.text;
      if (pending && !pending.session && !note.bad && now() - pending.at > startWithin) said = "The draft has not shown up yet. The console accepted it, so it may still start.";
      put(line, said);
      line.dataset.state = note.bad ? "bad" : "";
    }
    function render() {
      if (!current) return;
      for (const paths of options.root.querySelectorAll(".ai-draft-excluded")) focusable(paths);
      find("ai-draft").hidden = false;
      if ((step === "compose" || step === "preparing") && !offered(feature)) {
        step = "";
        note = {text: "This feature is no longer available, so the request was closed.", bad: true};
      }
      if (!current.drafts.some(item => item.key === selected)) {
        if (selected && find("ai-draft-item").contains(document.activeElement)) find("ai-draft-title").focus({preventScroll: true});
        selected = (current.drafts.find(item => stateView(item).live) || current.drafts[0] || {key: ""}).key;
      }
      renderFeatures();
      const composing = step === "compose" || step === "preparing";
      find("ai-draft-compose").hidden = !composing;
      if (composing) {
        put(find("ai-draft-compose-name"), featureNames[feature] || "Draft");
        find("ai-draft-prepare").disabled = step === "preparing";
      }
      renderConfirm();
      renderNote();
      const any = current.drafts.length > 0;
      find("ai-draft-results").hidden = !any;
      find("ai-draft-empty").hidden = any;
      renderList();
      renderItem();
      tick();
    }

    // One timer runs once a second while the reader decides or the page
    // waits for a draft it sent, and the page is open. It stops otherwise.
    const counting = () => open() && Boolean((step === "confirm" && confirm) || pending);
    function tick() {
      if (pending && now() - pending.at > (pending.session ? forgetTurnAfter : forgetAfter)) {
        pending = null;
        if (!note.bad) note = {text: "", bad: false};
        if (current) renderNote();
      }
      if (counting()) {
        if (!ticker) ticker = setInterval(() => {
          if (step === "confirm") renderConfirm();
          renderNote();
          if (!counting()) tick();
        }, 1000);
      } else if (ticker) {
        clearInterval(ticker);
        ticker = 0;
      }
    }

    // Show the ai state. With flash, changes are announced. null keeps the
    // last values.
    function show(raw, flash = false) {
      const next = read.state(raw);
      if (!next) return current;
      lastRaw = raw;
      const before = flash ? current : null;
      // The session dropped its queue after this page queued a turn on it (phase 11 A.2): the turn never runs,
      // so the page stops waiting for its draft and says so. Every queued turn is dropped together.
      if (pending?.host && droppedIn(raw, pending.host) > pending.gone) {
        pending = null;
        // The status line is a live region: it says this once. The announcer would say it again.
        note = {text: "The queued turn never ran: the session ended or dropped its queue first. No draft was written. The session's stream says why.", bad: true};
      }
      // A draft this page sent arrives as one the page has not seen, for the feature it asked.
      const born = pending && next.drafts.find(item => !pending.known.has(item.key) && item.feature === pending.feature);
      if (born) {
        mine.add(born.key);
        // The note that it started without a question moves to the draft, where it stays (phase 11 P8.5).
        if (pending.auto) unasked.add(born.key);
        selected = born.key;
        pending = null;
        if (!note.bad) note = {text: "", bad: false};
      }
      const old = new Map((before?.drafts || []).map(item => [item.key, item]));
      const said = [];
      if (before) {
        for (const item of next.drafts) {
          const was = old.get(item.key), view = stateView(item);
          // A report feature's result is said as what it is, not as "0 candidates".
          const ending = item.state === "ready" && item.result ? ", " + ((scope.AgentflowAIReport && scope.AgentflowAIReport.said(item.result.written)) || plural(item.result.candidates.length, "candidate")) : "";
          // A turn's draft is listed once it is written, so it never "starts" here.
          if (!was && item.turn) said.push({text: item.label + " draft from turn " + item.turn + ": " + view.label.toLowerCase() + ending, always: false});
          else if (!was) said.push({text: item.label + " draft started", always: false});
          else if (was.state !== item.state) said.push({text: item.label + " draft: " + view.label.toLowerCase() + ending, always: mine.has(item.key) && !view.live});
        }
      }
      current = next;
      render();
      if (born && (document.activeElement === find("ai-draft-title") || document.activeElement === document.body)) find("ai-draft-item-title").focus({preventScroll: true});
      const audible = said.filter(item => item.always || open());
      if (audible.length) {
        const first = audible.slice(0, 3).map(item => item.text);
        if (audible.length > first.length) first.push("and " + plural(audible.length - first.length, "more change"));
        options.announce(first.join(". ") + "." + (open() ? "" : " Read it on the AI sessions page."));
      }
      return current;
    }
    // The stream's state: {state, offline, ready, present}.
    function status(next) {
      live = next;
      if (!current) return;
      renderConfirm();
      renderItem();
    }

    find("ai-draft-prepare").addEventListener("click", prepare);
    find("ai-draft-close").addEventListener("click", closeCompose);
    find("ai-draft-discard").addEventListener("click", discard);
    find("ai-draft-send").addEventListener("click", send);

    return {
      show, status, tick, select, read,
      stop() { clearInterval(ticker); clearTimeout(armTimer); narrow.removeEventListener("change", onNarrow); },
      get state() { return current; },
      get selected() { return selected; },
      get step() { return step; },
      // For the browser test and the fixture: the list the reader decides on, and the platform.
      get asking() { return confirm; },
      get windows() { return windows; },
      set windows(value) { windows = value === true; if (current) renderItem(); }
    };
  }

  scope.AgentflowAIDraft = {createDraft, reader, stateView, commandLine, shellWord, onWindows};


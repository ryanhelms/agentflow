// @ts-nocheck
// Port of the classic AI history controller.
import { scope } from "./ai-scope";

// The History and Usage views on the AI sessions page
// (docs/design/ui/ai-history.md). They show two parts of the repository's
// "ai" state from the event stream: AIState.History and AIState.Usage in
// internal/webui/projection_ai_state.go. Every value arrives over the
// stream, and the views send no request.
//
// History lists the ended sessions and drafts Agentflow still keeps. It
// resumes nothing and deletes nothing: it shows the terminal commands that
// read or continue a session, to copy. Each of those holds only words of
// Agentflow's own and an ID of a fixed form, so nothing in it needs
// quoting. What the reader types into Find stays on the page: it filters
// the list and is never put into a command.
//
// Usage is a table per feature and harness. Cost is the harness's own
// figure, shown per currency and never added across currencies.
//
// A harness's name, a branch and the start of a prompt are untrusted. They
// are always set as text, never as markup, and no address in them is a link.
//
// The helpers that clean text come from the AI sessions page (options.kit),
// and the shared parts from the delegated-session view (ai-delegate.js).

  const kinds = ["", "draft", "delegate", "compare"];
  const kindNames = {"": "Session", draft: "Draft", delegate: "Delegated session", compare: "Compare run", unknown: "Session of an unknown kind"};
  const kindFilters = [["", "All kinds"], ["run", "Sessions"], ["draft", "Drafts"], ["delegate", "Delegated sessions"], ["compare", "Compare runs"]];
  const draftNames = {commit: "Commit message", pr: "PR title and body", ticket: "Ticket", ac: "Acceptance-criteria check", reply: "Review replies", standup: "Standup summary", eod: "End-of-day notes", ci: "CI triage", review: "Second opinion"};
  const usageNames = {run: "Session", resume: "Resumed session", review: "Second opinion", delegate: "Delegated session", compare: "Compare run"};
  const currencyForm = /^[A-Z]{3}$/;
  // Bounds on what the page draws. Retention keeps 50 ended sessions and 20 drafts by default.
  const maxEntries = 500, pageSize = 12, maxRows = 200, maxCosts = 8, maxFind = 256;

  // "2 h 05 min", "3 min 12 s", "45 s": how long something ran.
  function span(ms) {
    if (!(ms > 0)) return "0 s";
    const total = Math.round(ms / 1000);
    if (total < 1) return "under 1 s";
    const hours = Math.floor(total / 3600), minutes = Math.floor(total % 3600 / 60), seconds = total % 60;
    if (hours) return hours + " h " + String(minutes).padStart(2, "0") + " min";
    return minutes ? minutes + " min " + String(seconds).padStart(2, "0") + " s" : seconds + " s";
  }
  // A reported cost, as "1.24 USD". A small one keeps four places.
  function money(amount, currency) {
    const places = amount > 0 && amount < 0.01 ? 4 : 2;
    return amount.toLocaleString("en-US", {minimumFractionDigits: places, maximumFractionDigits: places}) + " " + currency;
  }
  // A cost or a time beyond these is not a figure the page can show in a line: the cost reads as none, the time stops at the cap.
  const maxAmount = 1e9, maxDuration = 100000 * 3600000;
  const amountOf = value => typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= maxAmount ? value : -1;

  // The readers. They are defensive: unknown fields are ignored and missing
  // ones read as empty, so the shapes can grow. k is the kit of ai-panel.js.
  function reader(k, shared) {
    const {text, list, record, count, time, pick, shown, plainCode, sessionForm} = k;
    const session = value => sessionForm.test(text(value)) ? value : "";

    function entry(raw) {
      raw = record(raw);
      const id = session(raw?.session);
      if (!raw || !id) return null;
      const kind = raw.kind === undefined ? "" : pick(raw.kind, kinds, "unknown");
      const feature = plainCode.test(text(raw.feature)) ? raw.feature : "";
      const harness = shared.named(k, raw.harness, 64), code = plainCode.test(text(raw.code)) ? raw.code : "";
      const created = time(raw.created_at), ended = time(raw.ended_at);
      const item = {
        id, kind, feature, harness, name: shared.named(k, raw.harness_name, 64) || harness || "Harness", branch: shown(raw.branch, 256), code,
        startedBy: pick(raw.started_by, ["person", "agent"]), created, ended, ran: created && ended > created ? ended - created : 0,
        // The projection sends the first 200 bytes; the page bounds it again.
        prompt: text(raw.prompt).slice(0, 800), changed: count(raw.changed_files),
        resumes: session(raw.resumes), resumedBy: session(raw.resumed_by), transcript: raw.transcript === true,
        // Only an ai run session can be resumed, whatever the record says.
        resumable: raw.resumable === true && kind === ""
      };
      item.title = kind === "draft" ? (draftNames[feature] ? draftNames[feature] + " draft" : "Draft") : kindNames[kind];
      item.view = k.stateView({state: "ended", code});
      item.line = shown(item.prompt, 140);
      // What Find looks at, in lower case.
      item.words = [id, item.title, harness, item.name, item.branch, shown(item.prompt, 800), code].join("\n").toLowerCase();
      return item;
    }

    // The part of AIState the History view shows. offers says whether the
    // daemon sends a history at all: an older one does not.
    function state(raw) {
      raw = record(raw);
      if (!raw) return null;
      const items = [], seen = new Set();
      for (const each of list(raw.history)) {
        const next = entry(each);
        if (next && !seen.has(next.id) && items.length < maxEntries) { seen.add(next.id); items.push(next); }
      }
      return {items, offers: Array.isArray(raw.history), left: Math.max(0, list(raw.history).length - maxEntries)};
    }

    function cost(raw) {
      raw = record(raw);
      const amount = amountOf(raw?.amount);
      if (!raw || amount < 0 || !currencyForm.test(text(raw.currency))) return null;
      return {currency: raw.currency, amount, sessions: count(raw.sessions)};
    }
    function row(raw) {
      raw = record(raw);
      const feature = plainCode.test(text(raw?.feature)) ? raw.feature : "", harness = shared.named(k, raw?.harness, 64);
      if (!raw || !feature || !harness) return null;
      const costs = [], seen = new Set();
      for (const each of list(raw.cost)) {
        const next = cost(each);
        if (next && !seen.has(next.currency) && costs.length < maxCosts) { seen.add(next.currency); costs.push(next); }
      }
      return {
        feature, label: usageNames[feature] || (draftNames[feature] ? draftNames[feature] + " draft" : ""), harness, name: shared.named(k, raw.harness_name, 64) || harness,
        sessions: count(raw.sessions), failed: count(raw.failed), duration: Math.min(count(raw.duration_ms), maxDuration), costs
      };
    }
    // AIState.Usage. offers says whether the daemon sends it at all.
    function usage(raw) {
      raw = record(raw);
      if (!raw) return null;
      const from = record(raw.usage), rows = [], seen = new Set();
      for (const each of list(from?.rows)) {
        const next = row(each);
        if (next && !seen.has(next.feature + "\n" + next.harness) && rows.length < maxRows) { seen.add(next.feature + "\n" + next.harness); rows.push(next); }
      }
      return {offers: Boolean(from), since: time(from?.since), sessions: count(from?.sessions), rows, left: Math.max(0, list(from?.rows).length - rows.length)};
    }
    return {state, entry, usage, row};
  }

  // Why a kept session cannot be continued, from its record alone.
  function unresumable(item) {
    if (item.kind === "draft") return "A draft cannot be resumed. Request a new draft instead.";
    if (item.kind === "delegate") return "A delegated session cannot be resumed.";
    if (item.kind === "compare") return "A compare run cannot be resumed.";
    if (item.kind === "unknown") return "This console does not know this kind of session, so it offers no command for it. Update Agentflow.";
    return "Agentflow kept no harness session ID for this session, so the harness cannot reload its conversation.";
  }

  // options: those of AgentflowAI.createAI ({root, announce, settingsRoute,
  // copy}), kit (the helpers of ai-panel.js) and drafts (the draft view, to
  // open a kept draft in). root holds the markup of index.html.
  function createHistory(options) {
    const k = options.kit;
    const {plural, number, clock, element, stateTag, setTag, put, term, now} = k;
    const shared = scope.AgentflowAIDelegate;
    const draw = shared.tools(options);
    const read = reader(k, shared);
    const find = id => options.root.querySelector("#" + id);
    const filter = {kind: "", harness: "", code: "", text: ""};
    let current = null, selected = "", limit = pageSize;
    const body = find("ai-history-item-body");
    const parts = {};
    for (const name of ["open", "resume", "prompt", "facts"]) body.append(parts[name] = element(name === "facts" ? "dl" : "section", "", name === "facts" ? "ai-facts ai-history-facts" : "ai-part ai-history-" + name));

    const item = () => current?.items.find(each => each.id === selected) || null;
    const filtering = () => Boolean(filter.kind || filter.harness || filter.code || filter.text);
    const matches = () => current.items.filter(each => (!filter.kind || (filter.kind === "run" ? each.kind === "" : each.kind === filter.kind))
      && (!filter.harness || each.harness === filter.harness) && (!filter.code || (each.code || "-") === filter.code) && (!filter.text || each.words.includes(filter.text)));
    const draftShown = id => Boolean(options.drafts?.state?.drafts.some(each => each.key === id));

    // ---- The filters ----

    // A select keeps its options while they stay the same, so an open list and the keyboard's place survive an update.
    // A value the reader chose stays an option while it is chosen, even when no kept entry has it any more: the
    // filter then matches nothing and says so, and is never dropped behind the reader's back.
    const chosen = new Map(); // select -> the name of its chosen option
    function fill(node, entries, value) {
      if (value && !entries.some(([id]) => id === value)) entries = [...entries, [value, chosen.get(node) || value]];
      chosen.set(node, (entries.find(([id]) => id === value) || ["", ""])[1]);
      const signature = JSON.stringify(entries);
      if (node.dataset.options !== signature) {
        node.dataset.options = signature;
        node.replaceChildren(...entries.map(([id, name]) => { const option = element("option", name); option.value = id; return option; }));
      }
      node.value = entries.some(([id]) => id === value) ? value : "";
      return node.value;
    }
    function renderFilters() {
      const harnesses = new Map(), codes = new Map(), names = new Map();
      for (const each of current.items) {
        // One harness ID with two names is one option, under the ID.
        if (each.harness) names.set(each.harness, (names.get(each.harness) || new Set()).add(each.name));
        codes.set(each.code || "-", each.view.label + (each.code ? " (" + each.code + ")" : ""));
      }
      for (const [id, seen] of names) harnesses.set(id, seen.size === 1 ? [...seen][0] : id);
      const byName = (a, b) => a[1].localeCompare(b[1], "en");
      filter.kind = fill(find("ai-history-kind"), kindFilters, filter.kind);
      filter.harness = fill(find("ai-history-harness"), [["", "All harnesses"], ...[...harnesses].sort(byName)], filter.harness);
      filter.code = fill(find("ai-history-code"), [["", "Any ending"], ...[...codes].sort(byName)], filter.code);
      const reset = find("ai-history-reset");
      // A control that goes away must not take keyboard focus with it.
      if (!filtering() && document.activeElement === reset) find("ai-history-kind").focus({preventScroll: true});
      reset.hidden = !filtering();
    }

    // ---- The list ----

    function buildRow(each) {
      const row = element("li");
      const button = draw.button("", "ai-row");
      button.dataset.session = each.id;
      const head = element("span", "", "ai-row-head");
      head.append(Object.assign(element("strong", each.title, "ai-row-name"), {dir: "auto"}), stateTag(each.view.label, each.view.tone));
      button.append(head, element("span", (each.ended ? "Ended " + clock(each.ended, now()) : "End not reported") + " · " + each.name, "ai-row-start"));
      if (each.line) button.append(element("span", each.line, "ai-row-path ai-history-row-prompt"));
      if (each.branch) button.append(element("code", each.branch, "ai-row-branch"));
      if (each.id === selected) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => select(each.id, true));
      row.append(button);
      return row;
    }
    function renderList(found) {
      const target = find("ai-history-list");
      // The selected entry is always on the page shown.
      limit = Math.max(limit, found.findIndex(each => each.id === selected) + 1);
      const page = found.slice(0, limit);
      const focused = target.contains(document.activeElement) ? document.activeElement.dataset?.session : "";
      const signature = JSON.stringify(page.map(each => [each.id, each.title, each.view.label, each.view.tone, each.ended, each.name, each.line, each.branch, each.id === selected]));
      if (draw.refill(target, signature, () => page.map(buildRow))) {
        (target.querySelector('.ai-row[data-session="' + focused + '"]') || find("ai-history-title")).focus({preventScroll: true});
      }
      const more = find("ai-history-more"), left = found.length - page.length;
      // A control that goes away must not take keyboard focus with it.
      if (!left && document.activeElement === more) find("ai-history-title").focus({preventScroll: true});
      more.hidden = !left;
      put(more, "Show " + Math.min(left, pageSize) + " more");
    }
    function select(id, byReader) {
      if (!current?.items.some(each => each.id === id)) return;
      // A session the filters hide is shown by clearing them: the reader asked for it.
      if (!matches().some(each => each.id === id)) clear();
      selected = id;
      render();
      if (byReader) {
        find("ai-history-item-title").focus({preventScroll: true});
        find("ai-history-item").scrollIntoView({block: "nearest"});
      }
    }
    function clear() {
      Object.assign(filter, {kind: "", harness: "", code: "", text: ""});
      find("ai-history-text").value = "";
      limit = pageSize;
    }

    // ---- The selected entry ----

    const heading = (name, id) => { const node = element("h4", name); node.id = id; return node; };
    function other(lead, id) {
      const line = element("p", "", "ai-delegate-step");
      line.append(lead + " ", element("code", id), ". ");
      if (current.items.some(each => each.id === id)) {
        const jump = draw.button("Show it in this list", "ai-delegate-jump-link ai-history-other");
        jump.addEventListener("click", () => select(id, true));
        line.append(jump);
      } else line.append("It is no longer kept.");
      return line;
    }
    function buildOpen(each, listed, drafted) {
      const out = [heading("Read it", "ai-history-open-title")];
      const gone = "Its transcript is not kept: retention removed it, or ai.sessions.keep_transcripts is off.";
      if (listed || drafted) {
        const open = draw.button(drafted ? "Show the draft" : "Show the session", "button secondary small ai-history-show");
        open.addEventListener("click", () => {
          if (!drafted) return k.showSession(each.id);
          options.drafts.select(each.id, true);
          options.root.querySelector("#ai-draft-item")?.scrollIntoView({block: "nearest"});
        });
        out.push(element("p", drafted ? "Its result is on this page, under Draft with AI." : "Its stream is on this page, under Sessions.", "ai-delegate-step"), open);
        // What the page still lists opens there, with or without a transcript.
        if (!each.transcript) out.push(element("p", gone + (drafted ? " The draft's result is kept apart from it." : " The stream there may be empty."), "ai-ask-fixed"));
      } else if (!each.transcript) {
        out.push(element("p", gone + " What is listed here is all that remains.", "ai-ask-fixed"));
      } else {
        out.push(...draw.offer((each.kind === "draft" ? "This page shows only the newest drafts." : "This page shows the stream of the newest sessions only.") + " To read this one, in a terminal in this repository:",
          "agentflow ai status " + each.id, "Command that shows the session", ""));
      }
      return out;
    }
    function buildResume(each) {
      const out = [heading("Continue it", "ai-history-resume-title")];
      if (each.resumable) {
        out.push(...draw.offer("To continue this session with a new prompt, in a terminal in the session's worktree, on its branch:", "agentflow ai resume " + each.id + ' "PROMPT"', "Command that resumes the session",
          "Put your prompt in place of PROMPT. The command starts a new session that asks the harness to reload this conversation, and it asks you to confirm first. Agentflow checks the worktree, the branch and the harness then: this page read only the record. This page resumes nothing."));
      } else out.push(element("p", "This page offers no command to continue it. " + unresumable(each), "ai-ask-fixed ai-history-why"));
      if (each.resumedBy) out.push(other(each.resumable ? "A newer session already continues it:" : "A newer session continues it:", each.resumedBy));
      if (each.resumes) out.push(other("It continues an earlier session:", each.resumes));
      return out;
    }
    function buildPrompt(each) {
      return [heading("Start of the prompt", "ai-history-prompt-title"),
        element("p", "The start of the prompt, as plain text. " + (each.startedBy === "agent" ? "An agent wrote it." : "It is what the session was asked.") + " Nothing in it is a link.", "muted ai-hint"),
        draw.textBox(each.prompt, "Start of the prompt", "ai-history-prompt-text", 800)];
    }
    function buildFacts(each) {
      const out = [term("Session", element("code", each.id)), term("Kind", kindNames[each.kind] + (each.kind === "draft" && each.feature ? ": " + (draftNames[each.feature] || each.feature) : "")),
        term("Harness", each.name + (each.harness && each.harness !== each.name ? " (" + each.harness + ")" : "")),
        term("Started by", each.startedBy === "agent" ? "An agent" : each.startedBy === "person" ? "You" : "Not reported")];
      if (each.branch) out.push(term("Branch", element("code", each.branch)));
      if (each.created) out.push(term("Started", clock(each.created, now())));
      if (each.ended) out.push(term("Ended", clock(each.ended, now())));
      if (each.ran) out.push(term("Ran for", span(each.ran)));
      out.push(term("End code", each.code ? element("code", each.code) : "None recorded"),
        term("Changed files", each.changed ? plural(each.changed, "file") + " in its worktree when it ended" : "None recorded"),
        term("Transcript", each.transcript ? "Kept" : "Not kept"));
      return out;
    }
    function renderItem(found) {
      const each = found.some(entry => entry.id === selected) ? item() : null, panel = find("ai-history-item");
      panel.hidden = !each;
      if (!each) return;
      put(find("ai-history-item-name"), each.title);
      setTag(find("ai-history-item-state"), each.view.label, each.view.tone);
      put(find("ai-history-item-detail"), each.view.detail);
      const listed = each.kind !== "draft" && Boolean(k.hasSession?.(each.id)), drafted = each.kind === "draft" && draftShown(each.id);
      let held = draw.refill(parts.open, JSON.stringify([each.id, each.kind, each.transcript, listed, drafted]), () => buildOpen(each, listed, drafted));
      const known = id => Boolean(id) && current.items.some(entry => entry.id === id);
      held = draw.refill(parts.resume, JSON.stringify([each.id, each.kind, each.resumable, each.resumes, each.resumedBy, known(each.resumes), known(each.resumedBy)]), () => buildResume(each)) || held;
      parts.prompt.hidden = !each.prompt;
      held = draw.refill(parts.prompt, JSON.stringify([each.id, each.prompt, each.startedBy]), () => each.prompt ? buildPrompt(each) : []) || held;
      held = draw.refill(parts.facts, JSON.stringify([each.id, each.kind, each.feature, each.name, each.harness, each.startedBy, each.branch, each.created, each.ended, each.code, each.changed, each.transcript]), () => buildFacts(each)) || held;
      if (held) find("ai-history-item-title").focus({preventScroll: true});
    }

    // ---- The view ----

    function summary(found) {
      const all = current.items.length;
      if (current.left) return (filtering() ? "The filters show " + found.length + " of the " + all + " newest." : "The " + all + " newest ended sessions and drafts are listed.") + " " + number(current.left) + " older ones are kept and not listed here.";
      return filtering() ? "The filters show " + found.length + " of " + all + " kept." : plural(all, "ended session or draft", "ended sessions and drafts") + " kept.";
    }
    function render() {
      if (!current) return;
      find("ai-history").hidden = false;
      const any = current.items.length > 0;
      const none = find("ai-history-none");
      put(none, current.offers ? "" : "This console's daemon does not show the history. Update Agentflow, then stop the console and open it again with agentflow ui.");
      none.hidden = current.offers;
      find("ai-history-empty").hidden = any || !current.offers;
      // A part that goes away must not take keyboard focus with it.
      if (!any && find("ai-history-body").contains(document.activeElement)) find("ai-history-title").focus({preventScroll: true});
      find("ai-history-body").hidden = !any;
      const jump = find("ai-history-jump");
      put(jump, "History" + (any ? " (" + current.items.length + ")" : ""));
      jump.hidden = false;
      if (!any) { selected = ""; return; }
      renderFilters();
      const found = matches();
      if (!found.some(each => each.id === selected)) {
        if (selected && find("ai-history-item").contains(document.activeElement)) find("ai-history-title").focus({preventScroll: true});
        selected = found[0]?.id || "";
      }
      put(find("ai-history-summary"), summary(found));
      find("ai-history-results").hidden = !found.length;
      find("ai-history-nomatch").hidden = found.length > 0;
      renderList(found);
      renderItem(found);
    }

    // Show the ai state. null keeps the last values. History is never
    // announced: nothing in it waits for the reader.
    function show(raw) {
      const next = read.state(raw);
      if (!next) return current;
      current = next;
      render();
      return current;
    }
    // The reader changed a filter: the list starts again at its first page, and the count is said.
    // It is said once the reader pauses, not for every letter typed into Find.
    let saying = 0;
    function refilter() {
      limit = pageSize;
      render();
      clearTimeout(saying);
      saying = setTimeout(() => { if (current) options.announce(summary(matches())); }, 400);
    }

    // The form filters what is listed and submits nothing.
    find("ai-history-filters").addEventListener("submit", event => event.preventDefault());
    for (const [id, key] of [["ai-history-kind", "kind"], ["ai-history-harness", "harness"], ["ai-history-code", "code"]]) {
      find(id).addEventListener("change", event => { filter[key] = event.target.value; refilter(); });
    }
    find("ai-history-text").addEventListener("input", event => { filter.text = event.target.value.slice(0, maxFind).trim().toLowerCase(); refilter(); });
    find("ai-history-reset").addEventListener("click", () => {
      clear();
      refilter();
      find("ai-history-kind").focus({preventScroll: true});
    });
    find("ai-history-more").addEventListener("click", () => {
      const from = limit;
      limit += pageSize;
      render();
      find("ai-history-list").querySelectorAll(".ai-row")[from]?.focus({preventScroll: true});
    });
    find("ai-history-jump").addEventListener("click", () => {
      find("ai-history-title").focus({preventScroll: true});
      find("ai-history").scrollIntoView({block: "start"});
    });

    return {
      show, select, read,
      get state() { return current; },
      get selected() { return selected; },
      get filter() { return {...filter}; }
    };
  }

  // The Usage view. options: {root, kit}.
  function createUsage(options) {
    const k = options.kit;
    const {plural, number, element, put} = k;
    const shared = scope.AgentflowAIDelegate;
    const draw = shared.tools(options);
    const read = reader(k, shared);
    const find = id => options.root.querySelector("#" + id);
    let current = null;

    // One cell of reported cost: a line per currency, never a sum across currencies.
    function costCell(costs, sessions) {
      const cell = element("td", "", "ai-history-usage-cost");
      if (!costs.length) { cell.append(element("span", "None reported", "muted")); return cell; }
      for (const each of costs) {
        const line = element("span", "", "ai-history-usage-amount");
        line.append(element("strong", money(each.amount, each.currency)), " ", element("span", "from " + number(each.sessions) + " of " + plural(sessions, "session"), "ai-count"));
        cell.append(line);
      }
      return cell;
    }
    const figure = value => element("td", number(value), "ai-history-usage-figure");
    function buildTable(rows) {
      const table = element("table", "", "ai-compare-table ai-history-usage-table");
      table.append(element("caption", "Usage for each feature and harness"));
      const head = table.createTHead().insertRow();
      for (const [name, klass] of [["Feature", ""], ["Harness", ""], ["Sessions", "ai-history-usage-figure"], ["Did not end well", "ai-history-usage-figure"], ["Time", "ai-history-usage-figure"], ["Cost, as reported", ""]]) {
        const cell = element("th", name, klass);
        cell.scope = "col";
        head.append(cell);
      }
      const tbody = table.createTBody();
      const total = {sessions: 0, failed: 0, duration: 0, costs: new Map()};
      for (const each of rows) {
        const line = tbody.insertRow();
        const name = element("th", each.label || "");
        name.scope = "row";
        // A feature this console does not know keeps its ID, as code.
        if (!each.label) name.append(element("code", each.feature));
        const harness = element("td", each.name);
        if (each.harness !== each.name) harness.append(" ", element("span", each.harness, "ai-count"));
        line.append(name, harness, figure(each.sessions), figure(each.failed), element("td", span(each.duration), "ai-history-usage-figure"), costCell(each.costs, each.sessions));
        total.sessions += each.sessions; total.failed += each.failed; total.duration += each.duration;
        for (const cost of each.costs) {
          const sum = total.costs.get(cost.currency) || {currency: cost.currency, amount: 0, sessions: 0};
          sum.amount += cost.amount; sum.sessions += cost.sessions;
          total.costs.set(cost.currency, sum);
        }
      }
      if (rows.length > 1) {
        const line = table.createTFoot().insertRow();
        const name = element("th", "All rows");
        name.scope = "row";
        name.colSpan = 2;
        line.append(name, figure(total.sessions), figure(total.failed), element("td", span(total.duration), "ai-history-usage-figure"), costCell([...total.costs.values()], total.sessions));
      }
      return table;
    }

    function render() {
      if (!current) return;
      find("ai-history-usage").hidden = false;
      const none = find("ai-history-usage-none"), any = current.rows.length > 0;
      put(none, current.offers ? "" : "This console's daemon does not show usage. Update Agentflow, then stop the console and open it again with agentflow ui.");
      none.hidden = current.offers;
      const since = current.since ? " since " + new Date(current.since).toLocaleDateString([], {month: "short", day: "numeric"}) : "";
      const line = find("ai-history-usage-summary");
      put(line, !current.offers ? "" : any ? plural(current.sessions || current.rows.reduce((sum, each) => sum + each.sessions, 0), "session") + " ended" + since + "." + (current.left ? " " + plural(current.left, "more row") + " are not shown." : "")
        : current.since ? "No session of this repository has ended" + since + "." : "No usage is recorded for this repository yet.");
      line.hidden = !current.offers;
      const box = find("ai-history-usage-body");
      box.hidden = !any;
      find("ai-history-usage-notes").hidden = !any;
      draw.refill(box, JSON.stringify(current.rows), () => any ? [buildTable(current.rows)] : []);
      find("ai-history-usage-jump").hidden = false;
    }
    // Show the ai state. null keeps the last values. Usage is never announced.
    function show(raw) {
      const next = read.usage(raw);
      if (!next) return current;
      current = next;
      render();
      return current;
    }
    find("ai-history-usage-jump").addEventListener("click", () => {
      find("ai-history-usage-title").focus({preventScroll: true});
      find("ai-history-usage").scrollIntoView({block: "start"});
    });
    return {show, read, get state() { return current; }};
  }

  scope.AgentflowAIHistory = {createHistory, createUsage, reader, span, money, unresumable};


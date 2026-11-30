"use strict";

// The Reports view on the AI sessions page (docs/design/ui/ai-report.md).
// It shows the drafts of the three report features in the repository's
// "ai" state: AIState.Drafts of standup, eod and ci in
// internal/webui/projection_ai_state.go. A standup's result is one text
// (ai.Draft.Report), end-of-day notes are one candidate, and a CI triage is
// a summary with findings and, when a session received the work, that
// session's changed files. Every value arrives over the stream, and the
// view sends no request: a report is requested and cancelled in the draft
// view (ai-draft.js).
//
// read() and parts() are also what the draft view draws a report with, so
// a report reads the same in both places.
//
// A report, a finding and a note are the model's words, which anything the
// model read can steer. They are always set as text, never as markup, in a
// box that names the model, and no address in them is a link.
(function (scope) {
  const reportFeatures = ["standup", "eod", "ci"];
  const titles = {standup: "Standup summary", eod: "End-of-day notes", ci: "CI failure triage"};
  const severities = {high: ["High", "bad"], medium: ["Medium", "warn"], low: ["Low", "info"], note: ["Note", "neutral"], unknown: ["Unknown severity", "neutral"]};
  const written = "Written by the model. Agentflow checked its form, not whether it is right or true.";
  // ai.MaxReport and ai.MaxSummary are 4 KiB, a finding's detail 4 KiB and its title 200 bytes; the page bounds each again.
  const maxText = 16384, maxFindings = 50, maxFiles = 200;
  const size = n => n < 1024 ? n + (n === 1 ? " byte" : " bytes") : (n / 1024).toFixed(1) + " KiB";

  // What a report feature wrote, from ai.Draft: the report, the summary and
  // the findings. k is the kit of ai-panel.js.
  function read(k, raw) {
    raw = k.record(raw);
    if (!raw) return null;
    const findings = [];
    for (const each of k.list(raw.findings).map(k.record)) {
      const title = k.shown(each?.title, 300);
      if (!each || !title || findings.length >= maxFindings) continue;
      const target = k.record(each.target);
      findings.push({
        severity: k.pick(each.severity, Object.keys(severities), "unknown"), title, detail: k.text(each.detail).slice(0, maxText),
        // A finding without a file is about the change as a whole.
        file: target ? k.exact(k.text(target.label) || k.text(target.id), 1024) : "", line: k.count(each.line)
      });
    }
    return {report: k.text(raw.report).slice(0, maxText), summary: k.text(raw.summary).slice(0, maxText), findings, more: Math.max(0, k.list(raw.findings).length - findings.length)};
  }

  // The nodes that show it. draw: {k, textBox, copyButton}, the parts of the
  // view that asks; what names the report in the labels a screen reader
  // hears. Nothing is returned when the model wrote none of the three.
  function parts(result, draw, what) {
    if (!result || !(result.report || result.summary || result.findings.length)) return [];
    const {k, textBox, copyButton} = draw;
    const {element, plural, stateTag, wholeBlock, bytes} = k;
    const box = element("div", "", "ai-said ai-report-said");
    box.append(element("p", written, "ai-said-label"));
    const text = (name, value) => {
      const head = element("div", "", "ai-report-head");
      head.append(element("span", name, "ai-report-name"), element("span", size(bytes(value)), "ai-count"));
      const whole = wholeBlock(value, maxText);
      if (whole) head.append(copyButton("Copy text", value.replace(/\r\n?/g, "\n"), name + " of the " + what.toLowerCase()));
      box.append(head, textBox(value, name + " of the " + what.toLowerCase() + ", written by the model", "ai-report-text", maxText));
      if (!whole) box.append(element("p", "This text is too long, or has characters this page cannot show as they are (marked �), so it is not offered to copy.", "ai-said-note"));
    };
    if (result.report) text("Report", result.report);
    if (result.summary) text("Summary", result.summary);
    if (result.findings.length) {
      box.append(element("p", plural(result.findings.length, "finding"), "ai-report-name ai-report-count"));
      const items = element("ol", "", "ai-report-findings");
      items.setAttribute("aria-label", "Findings of the " + what.toLowerCase());
      for (const each of result.findings) {
        const item = element("li", "", "ai-report-finding");
        item.dataset.severity = each.severity;
        const head = element("div", "", "ai-report-finding-head");
        head.append(stateTag(severities[each.severity][0], severities[each.severity][1], "ai-report-severity"), element("strong", each.title, "ai-report-finding-title"));
        const place = element("p", "", "ai-report-place");
        if (each.file) place.append("In ", element("code", each.file), each.line ? ", line " + each.line : "");
        else place.append("About the change as a whole");
        item.append(head, place);
        if (each.detail) item.append(textBox(each.detail, "Detail of the finding: " + each.title, "ai-report-detail", maxText));
        items.append(item);
      }
      box.append(items);
      if (result.more) box.append(element("p", "and " + plural(result.more, "more finding") + " that this page does not show.", "ai-said-note"));
    }
    return [box];
  }

  // What a ready draft wrote, for an announcement: "a report", "3 findings", or "" when it wrote neither.
  const said = result => !result ? "" : result.findings.length ? result.findings.length + (result.findings.length === 1 ? " finding" : " findings") : result.report || result.summary ? "a report" : "";

  // Where the work went (aiwork.Route), in Agentflow's words.
  const routes = {
    draft: ["A fresh draft session", "It ran in an empty folder with no tools, so it could not change files."],
    session: ["A turn of this worktree's session", "The session already running in this worktree received it as its next turn. That session has the worktree's files and terminals."],
    new: ["A new session in this worktree", "Agentflow started a session for it. That session asks you before every write and command."],
    unknown: ["A place this console does not know", "Update Agentflow to see what it means."]
  };

  // options: those of AgentflowAI.createAI ({root, announce, copy}), kit
  // (the helpers of ai-panel.js) and drafts (the draft view: its reader and
  // the place a report is requested, cancelled and shown in full).
  function createReport(options) {
    const k = options.kit;
    const {text, list, record, count, exact, plural, clock, element, stateTag, setTag, put, term, now, sessionForm} = k;
    const shared = scope.AgentflowAIDelegate, drafts = options.drafts;
    const draw = shared.tools(options);
    const find = id => options.root.querySelector("#" + id);
    const stateView = scope.AgentflowAIDraft.stateView;
    let current = null, selected = "";
    const body = find("ai-report-item-body");

    function copyButton(name, value, what) {
      const button = draw.button("", "button secondary small ai-draft-copy");
      const label = element("span", name);
      button.append(label);
      button.setAttribute("aria-label", name + ": " + what);
      let timer = 0;
      button.addEventListener("click", async () => {
        try {
          await (options.copy ? options.copy(value) : navigator.clipboard.writeText(value));
          options.announce(what + " copied.");
          clearTimeout(timer);
          label.textContent = "Copied";
          timer = setTimeout(() => { label.textContent = name; }, 2000);
        } catch {
          options.announce("The browser did not allow copying. Select the text to copy it.");
        }
      });
      return button;
    }
    const tools = {k, textBox: draw.textBox, copyButton};

    // The part of AIState this view shows: the report drafts as the draft
    // view reads them, and the changed files of the sessions the page knows.
    function state(raw) {
      raw = record(raw);
      if (!raw) return null;
      const items = [], seen = new Set(), files = new Map(), counts = new Map();
      for (const each of list(raw.drafts)) {
        const next = drafts.read.draft(each);
        if (!next || !reportFeatures.includes(next.feature) || seen.has(next.key)) continue;
        seen.add(next.key);
        next.view = stateView(next);
        // The draft view's sentence says that nothing has been applied. That holds for the report's text, but a session
        // that received the work has the worktree's files, so a report it wrote does not say it.
        if (next.state === "ready" && next.route.target !== "draft") next.view = {...next.view, detail: "The report is ready. Read it before you rely on it. This page applied nothing, but the session that received the work may have changed files: see where the work went, below."};
        next.title = titles[next.feature];
        items.push(next);
      }
      for (const each of list(raw.sessions).map(record)) {
        if (!each || !sessionForm.test(text(each.id))) continue;
        const paths = list(each.changed_files).filter(path => typeof path === "string" && path !== "");
        files.set(each.id, {paths: paths.slice(0, maxFiles).map(path => exact(path, 1024)), more: Math.max(0, paths.length - maxFiles), ended: each.state === "ended"});
      }
      for (const each of list(raw.history).map(record)) if (each && sessionForm.test(text(each.session))) counts.set(each.session, count(each.changed_files));
      return {items, files, counts, offers: Array.isArray(raw.drafts)};
    }
    const item = () => current?.items.find(each => each.key === selected) || null;
    const startedText = each => (each.startedBy === "agent" ? "Requested by an agent" : each.startedBy === "person" ? "Requested by you" : "Requested") + (each.created ? " at " + clock(each.created, now()) : "");
    // The session that could change files for this report: the one a routed draft ran in.
    const worker = each => each.route.target === "session" || each.route.target === "new" ? each.route.session || each.id : "";

    // ---- The list ----

    function buildRow(each) {
      const row = element("li");
      const button = draw.button("", "ai-row");
      button.dataset.report = each.key;
      const head = element("span", "", "ai-row-head");
      head.append(element("strong", each.title, "ai-row-name"), stateTag(each.view.label, each.view.tone));
      button.append(head, element("span", startedText(each), "ai-row-start"), element("span", each.name + (each.turn ? " · turn " + each.turn : ""), "ai-row-path"));
      if (each.branch) button.append(element("code", each.branch, "ai-row-branch"));
      if (each.key === selected) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => select(each.key, true));
      row.append(button);
      return row;
    }
    function renderList() {
      const target = find("ai-report-list");
      const focused = target.contains(document.activeElement) ? document.activeElement.dataset?.report : "";
      const signature = JSON.stringify(current.items.map(each => [each.key, each.title, each.view.label, each.view.tone, each.startedBy, each.created, each.name, each.turn, each.branch, each.key === selected]));
      if (draw.refill(target, signature, () => current.items.map(buildRow))) {
        (target.querySelector('.ai-row[data-report="' + focused + '"]') || find("ai-report-title")).focus({preventScroll: true});
      }
    }
    function select(key, byReader) {
      if (!current?.items.some(each => each.key === key)) return;
      selected = key;
      render();
      if (byReader) {
        find("ai-report-item-title").focus({preventScroll: true});
        find("ai-report-item").scrollIntoView({block: "nearest"});
      }
    }

    // ---- The selected report ----

    const heading = name => element("h4", name, "ai-report-part-title");
    // End-of-day notes are one candidate: the notes, then the command that posts them (phase 8).
    function buildNotes(each) {
      const out = [];
      for (const candidate of each.result?.candidates || []) {
        const box = element("div", "", "ai-said ai-report-said");
        box.append(element("p", written, "ai-said-label"));
        for (const field of candidate.fields) {
          const head = element("div", "", "ai-report-head");
          head.append(element("span", field.label, "ai-report-name"));
          if (!field.value) { box.append(head, element("p", "Agentflow took this text out.", "muted")); continue; }
          if (k.wholeBlock(field.value, maxText)) head.append(copyButton("Copy text", field.value.replace(/\r\n?/g, "\n"), field.label));
          box.append(head, draw.textBox(field.value, field.label + ", written by the model", "ai-report-text ai-report-note", maxText));
        }
        if (!candidate.fields.length) box.append(element("p", "The model wrote no note.", "muted"));
        out.push(box);
        if (candidate.issues.length) {
          const notes = element("ul", "", "ai-draft-notes ai-draft-issues");
          for (const issue of candidate.issues) notes.append(element("li", issue.message));
          out.push(element("p", "Agentflow does not offer these notes", "ai-ask-label"), notes);
        } else if (candidate.command && !drafts.windows) {
          out.push(element("p", "To post the notes, copy this command and run it in bash, zsh or fish", "ai-ask-label"));
          const line = element("div", "", "ai-command ai-draft-command ai-report-command");
          const pre = element("pre");
          pre.tabIndex = 0;
          pre.setAttribute("role", "group");
          pre.setAttribute("aria-label", "Command that posts the notes");
          pre.append(draw.marked(element("code"), candidate.command));
          line.append(pre, copyButton("Copy command", candidate.command, "Command that posts the notes"));
          out.push(line, element("p", "This command posts each note to its task. It runs under your autonomy settings, and may act without asking you first. Nothing is posted until you run it. This page runs nothing.", "muted ai-hint"));
        } else {
          out.push(element("p", "This page offers no command for these notes here. The draft under Draft with AI says why, and what to do instead.", "ai-ask-fixed"));
        }
      }
      return out;
    }
    // Where the work went, and for a session that received it, what it changed.
    function buildRoute(each, files, kept) {
      const r = each.route, id = worker(each);
      const box = element("section", "", "ai-part ai-report-route");
      box.append(heading("Where the work went"));
      const facts = element("dl", "", "ai-facts");
      facts.append(term("It ran as", (routes[r.target] || routes.unknown)[0]), term("What that means", (routes[r.target] || routes.unknown)[1]));
      if (each.turn) facts.append(term("Turn", "Turn " + each.turn + " of the session"));
      if (id) facts.append(term("Session", element("code", id)));
      box.append(facts);
      // A session a person started keeps their allow rules for routed work (owner answer 10), as the draft view says.
      if (r.target === "session" && each.startedBy === "person") {
        const raised = r.ceiling === "confirm" ? k.raisedAt?.(each.id) || 0 : 0;
        if (r.ceiling !== "confirm") box.append(element("p", "This session uses your allow rules. The data in this request was written by others and can make it write without asking.", "ai-warn"));
        else if (raised && each.turn < raised) box.append(element("p", "This turn ran under your allow rules, before the session began to ask first. Its data was written by others and could make it write without asking.", "ai-warn"));
        else if (!raised) box.append(element("p", "This turn may have run under your allow rules. Its data was written by others and could make it write without asking.", "ai-warn"));
      }
      if (id && k.hasSession?.(id)) {
        const open = draw.button("Show the session", "button secondary small ai-report-open");
        open.addEventListener("click", () => k.showSession(id));
        box.append(open);
      }
      if (each.feature !== "ci") return [box];
      box.append(element("h5", "Files the session changed", "ai-report-files-title"));
      if (!id) box.append(element("p", "None: a draft session cannot change files.", "muted"));
      else if (files) {
        const total = files.paths.length + files.more;
        box.append(element("p", total ? plural(total, "file") + (files.ended ? " changed in the worktree when the session ended." : " changed in the worktree so far.") + " The list is the whole session's, not only this turn's. Agentflow did not check the changes." : files.ended ? "The session changed no file in its worktree." : "The session has changed no file in its worktree so far.", "ai-delegate-step"));
        if (total) {
          const paths = element("ul", "", "ai-paths ai-compare-files ai-report-files");
          paths.tabIndex = 0;
          paths.setAttribute("aria-label", "Files the session changed");
          for (const path of files.paths) paths.appendChild(element("li")).append(draw.marked(element("code"), path));
          box.append(paths);
          if (files.more) box.append(element("p", "and " + plural(files.more, "more file") + " that this page does not list.", "muted"));
        }
      } else {
        box.append(...draw.offer((kept === undefined ? "This page does not list that session." : kept ? plural(kept, "file") + " changed in the worktree when the session ended." : "The session ended without a changed file on record.") + " To see what it did, in a terminal in this repository:",
          "agentflow ai status " + id, "Command that shows the session", ""));
      }
      return [box];
    }
    function buildItem(each, files, kept) {
      const out = [], result = each.result, wrote = parts(result?.written, tools, each.title);
      if (each.view.live) out.push(element("p", "The report shows here when the harness has written it. To cancel it, use the draft under Draft with AI.", "ai-delegate-step"));
      if (each.warnings.length) {
        const notes = element("ul", "", "ai-draft-notes ai-draft-warnings");
        for (const issue of each.warnings) notes.append(element("li", issue.message));
        out.push(notes);
      }
      out.push(...wrote);
      const notes = each.feature === "eod" ? buildNotes(each) : [];
      out.push(...notes);
      if (!wrote.length && !notes.length && (each.state === "ready" || each.state === "invalid")) out.push(element("p", each.feature === "eod" ? "The draft has no notes." : "The draft has no report.", "muted"));
      if (result?.issues.length) {
        const list_ = element("ul", "", "ai-draft-notes ai-draft-issues");
        for (const issue of result.issues) list_.append(element("li", issue.message));
        out.push(heading("What Agentflow did not use"), list_);
      }
      out.push(...buildRoute(each, files, kept));
      const facts = element("dl", "", "ai-facts ai-report-facts");
      facts.append(term(each.turn ? "Session started by" : "Requested by", each.startedBy === "agent" ? "An agent" : each.startedBy === "person" ? "You" : "Not reported"),
        term("Harness", each.name + (each.harness && each.harness !== each.name ? " (" + each.harness + ")" : "")));
      if (each.branch) facts.append(term("Branch", element("code", each.branch)));
      if (each.created && !each.turn) facts.append(term("Started", clock(each.created, now())));
      if (each.ended && !each.turn) facts.append(term("Ended", clock(each.ended, now())));
      out.push(facts);
      const more = element("p", "What this draft sent, its warnings and, when the answer was not usable, the model's answer are under Draft with AI. ", "ai-delegate-step ai-report-more");
      const jump = draw.button("Show the draft", "ai-delegate-jump-link ai-report-draft");
      jump.addEventListener("click", () => {
        drafts.select(each.key, true);
        find("ai-draft-item")?.scrollIntoView({block: "nearest"});
      });
      more.append(jump);
      out.push(more);
      return out;
    }
    function renderItem() {
      const each = item(), panel = find("ai-report-item");
      panel.hidden = !each;
      if (!each) return;
      put(find("ai-report-item-name"), each.title);
      setTag(find("ai-report-item-state"), each.view.label, each.view.tone);
      put(find("ai-report-item-detail"), each.view.detail);
      const id = worker(each), files = current.files.get(id), kept = current.counts.get(id);
      const signature = JSON.stringify([each, files, kept, Boolean(id && k.hasSession?.(id)), k.raisedAt?.(each.id) || 0, drafts.windows]);
      if (draw.refill(body, signature, () => buildItem(each, files, kept))) find("ai-report-item-title").focus({preventScroll: true});
    }

    // ---- The view ----

    function render() {
      if (!current) return;
      find("ai-report").hidden = false;
      if (!current.items.some(each => each.key === selected)) {
        if (selected && find("ai-report-item").contains(document.activeElement)) find("ai-report-title").focus({preventScroll: true});
        selected = (current.items.find(each => each.view.live) || current.items[0] || {key: ""}).key;
      }
      const any = current.items.length > 0, running = current.items.filter(each => each.view.live).length;
      put(find("ai-report-summary"), any ? plural(current.items.length, "report") + (running ? " · " + running + " being written" : "") + "." : "");
      find("ai-report-summary").hidden = !any;
      find("ai-report-results").hidden = !any;
      find("ai-report-empty").hidden = any;
      const jump = find("ai-report-jump");
      put(jump, "Reports" + (any ? " (" + current.items.length + ")" : ""));
      jump.hidden = false;
      renderList();
      renderItem();
    }
    // Show the ai state. null keeps the last values. The draft view
    // announces a draft that starts or changes state, so this view announces
    // nothing.
    function show(raw) {
      const next = state(raw);
      if (!next) return current;
      current = next;
      render();
      return current;
    }

    find("ai-report-jump").addEventListener("click", () => {
      find("ai-report-title").focus({preventScroll: true});
      find("ai-report").scrollIntoView({block: "start"});
    });
    find("ai-report-request").addEventListener("click", () => {
      find("ai-draft-title").focus({preventScroll: true});
      find("ai-draft").scrollIntoView({block: "start"});
    });

    return {
      show, select,
      get state() { return current; },
      get selected() { return selected; }
    };
  }

  scope.AgentflowAIReport = {read, parts, said, createReport, severities};
})(globalThis);

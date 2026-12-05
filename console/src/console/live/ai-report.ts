// @ts-nocheck
// Port of the classic AI report controller.
import { scope } from "./ai-scope";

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

  const reportFeatures = ["standup", "eod", "ci"];
  const titles = {standup: "Standup summary", eod: "End-of-day notes", ci: "CI failure triage"};
  const severities = {high: ["High", "bad"], medium: ["Medium", "warn"], low: ["Low", "info"], note: ["Note", "neutral"], unknown: ["Unknown severity", "neutral"]};
  const written = "Written by the model. Agentflow checked its form, not whether it is right or true.";
  // ai.MaxReport and ai.MaxSummary are 4 KiB, a finding's detail 4 KiB and its title 200 bytes; the page bounds each again.
  const maxText = 16384, maxFindings = 50, maxFiles = 200;
  const size = n => n < 1024 ? n + (n === 1 ? " byte" : " bytes") : (n / 1024).toFixed(1) + " KiB";

  // A report feature's name inside a sentence: "the standup summary", "the CI failure triage".
  const inSentence = name => name.replace(/^[A-Z](?=[a-z])/, first => first.toLowerCase());
  // The start of a text that is longer than the page shows, never ending in half a character.
  const bounded = value => value.length <= maxText ? value : value.slice(0, /[\ud800-\udbff]/.test(value[maxText - 1]) ? maxText - 1 : maxText);

  // What a report feature wrote, from ai.Draft: the report, the summary and
  // the findings. k is the kit of ai-panel.js. cut names each text the page
  // shows only the start of; more counts the findings it leaves out, and an
  // entry that is no finding counts as none.
  function read(k, raw) {
    raw = k.record(raw);
    if (!raw) return null;
    const findings = [];
    let valid = 0;
    for (const each of k.list(raw.findings).map(k.record)) {
      const title = k.shown(each?.title, 300);
      if (!each || !title) continue;
      valid++;
      if (findings.length >= maxFindings) continue;
      const target = k.record(each.target), detail = k.text(each.detail);
      findings.push({
        severity: k.pick(each.severity, Object.keys(severities), "unknown"), title, detail: bounded(detail), cut: detail.length > maxText,
        // A finding without a file is about the change as a whole.
        file: target ? k.exact(k.text(target.label) || k.text(target.id), 1024) : "", line: k.count(each.line)
      });
    }
    const report = k.text(raw.report), summary = k.text(raw.summary);
    return {report: bounded(report), summary: bounded(summary), cut: {report: report.length > maxText, summary: summary.length > maxText}, findings, more: valid - findings.length};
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
    const of = " of the " + inSentence(what);
    const text = (name, value, cut) => {
      const head = element("div", "", "ai-report-head");
      head.append(element("span", name, "ai-report-name"), element("span", size(bytes(value)) + (cut ? " shown" : ""), "ai-count"));
      const whole = wholeBlock(value, maxText);
      // A copy of a text the page cut says so: in the button, in what is announced and in the line under the text.
      if (whole) head.append(copyButton(cut ? "Copy the part shown" : "Copy text", value.replace(/\r\n?/g, "\n"), (cut ? "The part shown of the " + name.toLowerCase() : name) + of));
      box.append(head, textBox(value, name + of + ", written by the model", "ai-report-text", maxText));
      if (cut) box.append(element("p", "This page shows the first " + size(maxText) + " of this text and cut the rest." + (whole ? " A copy holds only the part shown." : ""), "ai-said-note ai-report-cut"));
      if (!whole) box.append(element("p", "This text is too long, or has characters this page cannot show as they are (marked �), so it is not offered to copy.", "ai-said-note"));
    };
    if (result.report) text("Report", result.report, result.cut?.report);
    if (result.summary) text("Summary", result.summary, result.cut?.summary);
    if (result.findings.length) {
      box.append(element("p", plural(result.findings.length, "finding"), "ai-report-name ai-report-count"));
      const items = element("ol", "", "ai-report-findings");
      items.setAttribute("aria-label", "Findings" + of);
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
        if (each.cut) item.append(element("p", "This page shows the first " + size(maxText) + " of this detail and cut the rest.", "ai-said-note ai-report-cut"));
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
    // The parts of the selected report. Each is refilled only when what it
    // shows changed, so an update to the session's files leaves the model's
    // text, its focus and its scrolling alone, and the other way round.
    const body = find("ai-report-item-body"), part = {};
    for (const [name, tag, klass] of [["notice", "div", "ai-report-notice"], ["wrote", "div", "ai-report-wrote"], ["route", "section", "ai-part ai-report-route"], ["facts", "dl", "ai-facts ai-report-facts"]]) body.append(part[name] = element(tag, "", klass));
    part.route.append(element("h4", "Where the work went", "ai-report-part-title"), part.where = element("div", "", "ai-report-where"), part.files = element("div", "", "ai-report-files-part"));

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
        // A session that received the work has the worktree's files, so in no state does a report it wrote, or is
        // writing, say that nothing is applied: the draft view's words for routed work, and where to look.
        const routed = next.route.target !== "draft";
        next.view = stateView(next, routed);
        if (routed) next.view = {...next.view, detail: next.view.detail + " See where the work went, below."};
        next.title = titles[next.feature];
        items.push(next);
      }
      for (const each of list(raw.sessions).map(record)) {
        if (!each || !sessionForm.test(text(each.id))) continue;
        const paths = list(each.changed_files).filter(path => typeof path === "string" && path !== "");
        files.set(each.id, {paths: paths.slice(0, maxFiles).map(path => exact(path, 1024)), more: Math.max(0, paths.length - maxFiles), ended: each.state === "ended"});
      }
      for (const each of list(raw.history).map(record)) if (each && sessionForm.test(text(each.session))) counts.set(each.session, count(each.changed_files));
      // offers says whether the daemon sends drafts at all: an older one does not.
      return {items, files, counts, offers: Array.isArray(raw.drafts)};
    }
    const item = () => current?.items.find(each => each.key === selected) || null;
    // A turn's draft carries its session's starter and start time, and the stream does not say who asked for the
    // turn. So the row names the turn, as the draft view's does, and no requester.
    const startedText = each => each.turn ? "Written by turn " + each.turn + " of a session"
      : (each.startedBy === "agent" ? "Requested by an agent" : each.startedBy === "person" ? "Requested by you" : "Requested") + (each.created ? " at " + clock(each.created, now()) : "");
    // The session that could change files for this report: the one a routed draft ran in.
    const worker = each => each.route.target === "session" || each.route.target === "new" ? each.route.session || each.id : "";

    // ---- The list ----

    function buildRow(each) {
      const row = element("li");
      const button = draw.button("", "ai-row");
      button.dataset.report = each.key;
      const head = element("span", "", "ai-row-head");
      head.append(Object.assign(element("strong", each.title, "ai-row-name"), {dir: "auto"}), stateTag(each.view.label, each.view.tone));
      button.append(head, element("span", startedText(each), "ai-row-start"), element("span", each.name, "ai-row-path"));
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
        } else if (candidate.command && candidate.operation === "eod.post" && !drafts.windows) {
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
    // Where the work went: the route, the session and what it may do without asking.
    function buildWhere(each, listed, raisedAt) {
      const r = each.route, id = worker(each), out = [];
      const facts = element("dl", "", "ai-facts");
      facts.append(term("It ran as", (routes[r.target] || routes.unknown)[0]), term("What that means", (routes[r.target] || routes.unknown)[1]));
      if (each.turn) facts.append(term("Turn", "Turn " + each.turn + " of the session"));
      if (id) facts.append(term("Session", element("code", id)));
      out.push(facts);
      // A session a person started keeps their allow rules for routed work (owner answer 10), as the draft view says.
      if (r.target === "session" && each.startedBy === "person") {
        const raised = r.ceiling === "confirm" ? raisedAt : 0;
        if (r.ceiling !== "confirm") out.push(element("p", "This session uses your allow rules. The data in this request was written by others and can make it write without asking.", "ai-warn"));
        else if (raised && each.turn < raised) out.push(element("p", "This turn ran under your allow rules, before the session began to ask first. Its data was written by others and could make it write without asking.", "ai-warn"));
        else if (!raised) out.push(element("p", "This turn may have run under your allow rules. Its data was written by others and could make it write without asking.", "ai-warn"));
      }
      if (listed) {
        const open = draw.button("Show the session", "button secondary small ai-report-open");
        open.addEventListener("click", () => k.showSession(id));
        out.push(open);
      }
      return out;
    }
    // For a CI triage: what the session that received the work changed.
    function buildFiles(each, files, kept) {
      if (each.feature !== "ci") return [];
      const id = worker(each), out = [element("h5", "Files the session changed", "ai-report-files-title")];
      if (!id) out.push(element("p", "None: a draft session cannot change files.", "muted"));
      else if (files) {
        const total = files.paths.length + files.more;
        out.push(element("p", total ? plural(total, "file") + (files.ended ? " changed in the worktree when the session ended." : " changed in the worktree so far.") + " The list is the whole session's, not only this turn's. Agentflow did not check the changes." : files.ended ? "The session changed no file in its worktree." : "The session has changed no file in its worktree so far.", "ai-delegate-step"));
        if (total) {
          const paths = element("ul", "", "ai-paths ai-compare-files ai-report-files");
          paths.tabIndex = 0;
          paths.setAttribute("aria-label", "Files the session changed");
          for (const path of files.paths) paths.appendChild(element("li")).append(draw.marked(element("code"), path));
          out.push(paths);
          if (files.more) out.push(element("p", "and " + plural(files.more, "more file") + " that this page does not list.", "muted"));
        }
      } else {
        out.push(...draw.offer((kept === undefined ? "This page does not list that session." : kept ? plural(kept, "file") + " changed in the worktree when the session ended." : "The session ended without a changed file on record.") + " To see what it did, in a terminal in this repository:",
          "agentflow ai status " + id, "Command that shows the session", ""));
      }
      return out;
    }
    // What is said before the model's words: that the report is being written, and the draft's warnings.
    function buildNotice(each) {
      const out = [];
      if (each.view.live) out.push(element("p", "The report shows here when the harness has written it. To cancel it, use the draft under Draft with AI.", "ai-delegate-step"));
      if (each.warnings.length) {
        const notes = element("ul", "", "ai-draft-notes ai-draft-warnings");
        for (const issue of each.warnings) notes.append(element("li", issue.message));
        out.push(notes);
      }
      return out;
    }
    // What the model wrote, and what Agentflow did not use of it.
    function buildWrote(each) {
      const out = [], result = each.result, wrote = parts(result?.written, tools, each.title);
      out.push(...wrote);
      const notes = each.feature === "eod" ? buildNotes(each) : [];
      out.push(...notes);
      if (!wrote.length && !notes.length && (each.state === "ready" || each.state === "invalid")) out.push(element("p", each.feature === "eod" ? "The draft has no notes." : "The draft has no report.", "muted"));
      if (result?.issues.length) {
        const list_ = element("ul", "", "ai-draft-notes ai-draft-issues");
        for (const issue of result.issues) list_.append(element("li", issue.message));
        out.push(heading("What Agentflow did not use"), list_);
      }
      return out;
    }
    function buildFacts(each) {
      const out = [term(each.turn ? "Session started by" : "Requested by", each.startedBy === "agent" ? "An agent" : each.startedBy === "person" ? "You" : "Not reported"),
        term("Harness", each.name + (each.harness && each.harness !== each.name ? " (" + each.harness + ")" : ""))];
      if (each.branch) out.push(term("Branch", element("code", each.branch)));
      if (each.created && !each.turn) out.push(term("Started", clock(each.created, now())));
      if (each.ended && !each.turn) out.push(term("Ended", clock(each.ended, now())));
      return out;
    }
    // The last line is the same for every report: it opens the selected one in the draft view.
    const more = element("p", "What this draft sent, its warnings and, when the answer was not usable, the model's answer are under Draft with AI. ", "ai-delegate-step ai-report-more");
    const jump = draw.button("Show the draft", "ai-delegate-jump-link ai-report-draft");
    jump.addEventListener("click", () => {
      drafts.select(selected, true);
      find("ai-draft-item")?.scrollIntoView({block: "nearest"});
    });
    more.append(jump);
    body.append(more);

    function renderItem() {
      const each = item(), panel = find("ai-report-item");
      panel.hidden = !each;
      if (!each) return;
      put(find("ai-report-item-name"), each.title);
      setTag(find("ai-report-item-state"), each.view.label, each.view.tone);
      put(find("ai-report-item-detail"), each.view.detail);
      const id = worker(each), files = current.files.get(id), kept = current.counts.get(id), listed = Boolean(id && k.hasSession?.(id)), raisedAt = k.raisedAt?.(each.id) || 0;
      // Every signature holds only what its part shows, and the report's key, so each part is the selected report's.
      let held = draw.refill(part.notice, JSON.stringify([each.key, each.view.live, each.warnings]), () => buildNotice(each));
      held = draw.refill(part.wrote, JSON.stringify([each.key, each.title, each.feature, each.state, each.result, drafts.windows]), () => buildWrote(each)) || held;
      held = draw.refill(part.where, JSON.stringify([each.key, each.route, each.turn, each.startedBy, listed, raisedAt]), () => buildWhere(each, listed, raisedAt)) || held;
      // The list of files is the one part a running session keeps changing. When the reader is in it, they stay in it.
      const paths = part.files.querySelector(".ai-report-files"), inFiles = Boolean(paths) && document.activeElement === paths, at = paths ? paths.scrollTop : 0;
      if (draw.refill(part.files, JSON.stringify([each.key, each.feature, id, files, kept]), () => buildFiles(each, files, kept))) {
        const next = inFiles ? part.files.querySelector(".ai-report-files") : null;
        if (next) {
          next.focus({preventScroll: true});
          next.scrollTop = at;
        } else held = true;
      }
      held = draw.refill(part.facts, JSON.stringify([each.key, each.turn, each.startedBy, each.name, each.harness, each.branch, each.created, each.ended]), () => buildFacts(each)) || held;
      if (held) find("ai-report-item-title").focus({preventScroll: true});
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
      // A daemon that sends no drafts cannot say that nothing was drafted: the view says what to do, as History and Usage do.
      const none = find("ai-report-none");
      put(none, current.offers ? "" : "This console's daemon does not show reports. Update Agentflow, then stop the console and open it again with agentflow ui.");
      none.hidden = current.offers;
      find("ai-report-empty").hidden = any || !current.offers;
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


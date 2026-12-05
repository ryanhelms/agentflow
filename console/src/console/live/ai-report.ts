// @ts-nocheck
// Port of the classic AI report controller.
import { scope } from "./ai-scope";
import { reportFeatures, titles, severities, written, maxText, maxFindings, maxFiles, size, inSentence, readWritten, said } from "../screens/ai/written";

// What is left of the classic report controller: the reader and the nodes the
// draft port draws a report with. The Reports view itself is a React view
// (organisms/ai/ReportView.tsx). This file goes when the draft view is converted.
//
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

  // The reader and the words are typed in screens/ai/written.ts. The first argument is kept for the callers that pass their kit.
  const read = (_kit, raw) => readWritten(raw);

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

  scope.AgentflowAIReport = {read, parts, said, severities};


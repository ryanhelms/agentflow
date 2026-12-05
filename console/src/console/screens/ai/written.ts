// What a report feature wrote (ai.Draft: the report, the summary and the
// findings), read defensively. A report, a finding and a note are the model's
// words: always text, never markup. Pure logic without DOM
// (docs/design/ui/ai-report.md).
import { count, exact, list, pick, record, shown, text } from "../../text/untrusted";
import type { Tone } from "./model";

const severityNames = ["high", "medium", "low", "note"] as const;
export type Severity = typeof severityNames[number] | "unknown";
export interface Finding { severity: Severity; title: string; detail: string; cut: boolean; file: string; line: number }
/** cut names each text the page shows only the start of; more counts the findings it leaves out. */
export interface Written { report: string; summary: string; cut: { report: boolean; summary: boolean }; findings: Finding[]; more: number }

export const reportFeatures: readonly string[] = ["standup", "eod", "ci"];
export const titles: Record<string, string> = {standup: "Standup summary", eod: "End-of-day notes", ci: "CI failure triage"};
export const severities: Record<Severity, readonly [string, Tone]> = {high: ["High", "bad"], medium: ["Medium", "warn"], low: ["Low", "info"], note: ["Note", "neutral"], unknown: ["Unknown severity", "neutral"]};
export const written = "Written by the model. Agentflow checked its form, not whether it is right or true.";
// ai.MaxReport and ai.MaxSummary are 4 KiB, a finding's detail 4 KiB and its title 200 bytes; the page bounds each again.
export const maxText = 16384, maxFindings = 50, maxFiles = 200;
export const size = (n: number): string => n < 1024 ? n + (n === 1 ? " byte" : " bytes") : (n / 1024).toFixed(1) + " KiB";

// A report feature's name inside a sentence: "the standup summary", "the CI failure triage".
export const inSentence = (name: string): string => name.replace(/^[A-Z](?=[a-z])/, first => first.toLowerCase());
// The start of a text that is longer than the page shows, never ending in half a character.
const bounded = (value: string): string => value.length <= maxText ? value : value.slice(0, /[\ud800-\udbff]/.test(value[maxText - 1] ?? "") ? maxText - 1 : maxText);

// What a report feature wrote, from ai.Draft: the report, the summary and
// the findings. k is the kit of ai-panel.js. cut names each text the page
// shows only the start of; more counts the findings it leaves out, and an
// entry that is no finding counts as none.
export function readWritten(value: unknown): Written | null {
  const raw = record(value);
  if (!raw) return null;
  const findings: Finding[] = [];
  let valid = 0;
  for (const each of list(raw.findings).map(record)) {
    const title = shown(each?.title, 300);
    if (!each || !title) continue;
    valid++;
    if (findings.length >= maxFindings) continue;
    const target = record(each.target), detail = text(each.detail);
    findings.push({
      severity: pick(each.severity, severityNames, "unknown"), title, detail: bounded(detail), cut: detail.length > maxText,
      // A finding without a file is about the change as a whole.
      file: target ? exact(text(target.label) || text(target.id), 1024) : "", line: count(each.line)
    });
  }
  const report = text(raw.report), summary = text(raw.summary);
  return {report: bounded(report), summary: bounded(summary), cut: {report: report.length > maxText, summary: summary.length > maxText}, findings, more: valid - findings.length};
}

/** What a ready draft wrote, for an announcement: "a report", "3 findings", or "" when it wrote neither. */
export const said = (result: Written | null | undefined): string => !result ? "" : result.findings.length ? result.findings.length + (result.findings.length === 1 ? " finding" : " findings") : result.report || result.summary ? "a report" : "";

import * as vscode from "vscode";
import { CronAnalysis } from "./cron";

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, "\\|");
}

export function buildHoverMarkdown(analysis: CronAnalysis): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = false;

  const fieldOrder = analysis.fields.map((f) => f.name).join(" ");
  md.appendMarkdown(`**$(clock) NCRONTAB expression** \`${analysis.expression}\`\n\n`);
  md.appendMarkdown(`### ${analysis.description}\n\n`);
  md.appendMarkdown(`${analysis.fieldCount} fields: \`${fieldOrder}\`\n\n`);

  md.appendMarkdown(`| ${analysis.fields.map((f) => f.name).join(" | ")} |\n`);
  md.appendMarkdown(`| ${analysis.fields.map(() => ":---:").join(" | ")} |\n`);
  md.appendMarkdown(`| ${analysis.fields.map((f) => `\`${escapeTableCell(f.value)}\``).join(" | ")} |\n\n`);

  md.appendMarkdown(`---\n\n`);
  md.appendMarkdown(`**Next ${analysis.occurrences.length} occurrences** — ${analysis.timeZone}\n\n`);
  if (analysis.occurrences.length === 0) {
    md.appendMarkdown(`_No upcoming occurrences._\n`);
  } else {
    md.appendMarkdown(`| When | Offset | |\n| :--- | :--- | ---: |\n`);
    for (const occ of analysis.occurrences) {
      md.appendMarkdown(`| \`${occ.formatted}\` | ${occ.offset} | _${occ.relative}_ |\n`);
    }
  }
  return md;
}

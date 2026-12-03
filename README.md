# Selected Crontab Helper

Select a crontab / [NCRONTAB](https://github.com/atifaziz/NCrontab) expression in any file and hover over it to see:

- a plain-English description of the schedule
- the field breakdown (`second minute hour day month weekday`)
- the next N upcoming occurrences with their relative time

Supports both six-field (seconds first, as used by Azure Functions timer triggers) and classic five-field expressions.

## Usage

**Hover** — works in two ways:

1. Select any text that is a cron expression (e.g. `0 0 0 * * *`, quotes are fine) and hover over the selection.
2. Without selecting: hover a quoted expression such as `"0 */5 * * * *"`, or a line that contains only an expression.

**Crontab Expressions view** — a panel in the Explorer sidebar lists the expressions found in the
visible part of your open editors (quoted strings and expression-only lines). Hover an item for the same
details popover; click it (or navigate with the arrow keys) to scroll to the line and briefly highlight it.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `selectedCrontabHelper.occurrences` | `5` | Number of upcoming occurrences to list. |
| `selectedCrontabHelper.timeZone` | `""` (local) | IANA time zone used for occurrences, e.g. `UTC` or `Europe/Stockholm`. |
| `selectedCrontabHelper.maxLength` | `100` | Selections longer than this are ignored. |
| `selectedCrontabHelper.scanScope` | `viewport` | `viewport` scans only visible lines; `file` scans whole visible documents (max 5000 lines). |
| `selectedCrontabHelper.highlightDurationMs` | `1500` | How long the line stays highlighted after picking it in the view. |

## Development

```sh
npm install
npm run compile   # type-check + bundle to dist/
npm test          # unit tests for the cron analysis
```

Press **F5** in VS Code to launch an Extension Development Host with the extension loaded
(the `watch` task rebuilds on save; reload the dev host window with `Ctrl+R` to pick up changes).
If the watch-based launch misbehaves, use the "Run Extension (build once, no watch)" configuration instead.
`test.txt` contains a few sample expressions to try.

Built with [cron-parser](https://github.com/harrisiirak/cron-parser) and [cronstrue](https://github.com/bradymholt/cRonstrue).

# Chronie

Understand, find, insert and edit crontab / [NCRONTAB](https://github.com/atifaziz/NCrontab) expressions in VS Code.
Hover an expression (selected, quoted, or alone on its line) to see:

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

**Insert Crontab Expression…** — run it from the Command Palette or the editor context menu. A short
wizard asks for the format (NCRONTAB 6-field or crontab 5-field; your last choice is remembered), then the
kind of schedule:

- *At a regular interval* — every N seconds/minutes/hours, optionally only between certain hours and on certain days
- *At a specific time of day* — one or more times (sharing the same minute), every day / weekdays / weekends / chosen days
- *Monthly* — chosen days of the month, optionally only in certain months
- *Yearly / specific months*
- *Custom* — type it yourself with live validation and description

A preview of the expression and its meaning is shown in the title as you go, and the final step lists the next
occurrences before you insert (quotes are added automatically unless the cursor is already inside a string),
or copy the expression.

**Edit Crontab Expression at Cursor (Chronie)** — with the cursor on (or a selection over) an expression, run the
command, use the right-click menu, or the lightbulb (`Ctrl+.`). You get a single input box pre-filled with the
expression; as you type it validates and shows the meaning and the next two run times. Enter replaces the
expression in place (surrounding quotes are left untouched).

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `chronie.occurrences` | `5` | Number of upcoming occurrences to list. |
| `chronie.timeZone` | `""` (local) | IANA time zone used for occurrences, e.g. `UTC` or `Europe/Stockholm`. |
| `chronie.maxLength` | `100` | Selections longer than this are ignored. |
| `chronie.scanScope` | `viewport` | `viewport` scans only visible lines; `file` scans whole visible documents (max 5000 lines). |
| `chronie.highlightDurationMs` | `1500` | How long the line stays highlighted after picking it in the view. |
| `chronie.defaultFormat` | `ncrontab` | Format pre-selected by the insert wizard the first time (`ncrontab` or `crontab`). |
| `chronie.insertQuotes` | `auto` | `auto` adds quotes unless the cursor is inside a string; `never` inserts the bare expression. |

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

# Selected Crontab Helper

Select a crontab / [NCRONTAB](https://github.com/atifaziz/NCrontab) expression in any file and hover over it to see:

- a plain-English description of the schedule
- the field breakdown (`second minute hour day month weekday`)
- the next N upcoming occurrences with their relative time

Supports both six-field (seconds first, as used by Azure Functions timer triggers) and classic five-field expressions.

## Usage

1. Select an expression such as `0 0 0 * * *` or `*/5 * * * *` (surrounding quotes are fine).
2. Hover over the selection.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `selectedCrontabHelper.occurrences` | `5` | Number of upcoming occurrences to list. |
| `selectedCrontabHelper.timeZone` | `""` (local) | IANA time zone used for occurrences, e.g. `UTC` or `Europe/Stockholm`. |
| `selectedCrontabHelper.maxLength` | `100` | Selections longer than this are ignored. |

## Development

```sh
npm install
npm run compile   # type-check + bundle to dist/
npm test          # unit tests for the cron analysis
```

Press **F5** in VS Code to launch an Extension Development Host with the extension loaded
(the `watch` task rebuilds on save; reload the dev host window with `Ctrl+R` to pick up changes).
`test.txt` contains a few sample expressions to try.

Built with [cron-parser](https://github.com/harrisiirak/cron-parser) and [cronstrue](https://github.com/bradymholt/cRonstrue).

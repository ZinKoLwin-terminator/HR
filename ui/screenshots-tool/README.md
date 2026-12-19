# Web UI screenshots

`capture.spec.ts` opens every page of the web app and saves one PNG per page into
`../screenshots/<feature>/<nnn>-<page>.png`, one folder per module (`01-auth`, `02-dashboard`,
`03-organization` … `16-help`).

```bash
cd ui
npx playwright test -c playwright.screenshots.config.ts            # all pages (~10 min)
SHOTS=dashboard,employees-list npx playwright test -c playwright.screenshots.config.ts  # only these
FROM=82 npx playwright test -c playwright.screenshots.config.ts     # resume an interrupted run
```

- Runs the `e2e` configuration: sample mock data, signed in as the HR administrator.
- 1440 px wide; each image is as tall as the page content (max 8000 px).
- Detail pages show the first sample record (`id 1`, or the first link in the list).
- Pages that landed somewhere unexpected are listed in `screenshots/_misses.txt`.
- Needs internet access for the Material Symbols icon font.

# wcag-lens

An [MCP](https://modelcontextprotocol.io) server that checks web projects for accessibility against the WCAG version and level you choose. Connect it to an AI client (Claude, VS Code Copilot, Cursor and others) and ask it to scan a page, a file, a folder or a whole codebase, explain what fails, and apply small fixes after you approve them.

- **Any WCAG version and level:** 2.0, 2.1 or 2.2, at A, AA or AAA. The default is 2.2 AA.
- **Running pages:** scans a URL in a real Chromium browser with [axe-core](https://github.com/dequelabs/axe-core), including pages behind sign-in and single-page app routes.
- **Source files:** scans HTML, JSX and TSX, and reports each problem with its file, line and column.
- **Contrast:** measures two colours, or real text on a page, against AA or AAA.
- **Approve-then-apply fixes:** shows a numbered list of fixes with a diff for each one, and changes only the files you approve.

> Automated checks cover only part of WCAG, and much less of AAA than of A and AA. A clean scan does not mean the project conforms: manual and screen reader testing are still needed. The `audit` prompt always ends with the list of criteria to check by hand.

## Requirements

- Node.js 20 or later
- Chromium for Playwright (installed in the next step)

## Install

```bash
git clone <this repo> wcag-lens && cd wcag-lens
npm install
npx playwright install chromium
npm run build
```

## Connect it to a client

The server runs locally over stdio.

| Client             | Where                        | Entry                                                                          |
| ------------------ | ---------------------------- | ------------------------------------------------------------------------------ |
| Claude Code        | command line                 | `claude mcp add wcag-lens -- node /path/to/wcag-lens/dist/server.js`             |
| Claude desktop app | `claude_desktop_config.json` | `"wcag-lens": { "command": "node", "args": ["/path/to/wcag-lens/dist/server.js"] }` |
| VS Code (Copilot)  | `.vscode/mcp.json`           | Same command and args                                                          |
| Cursor             | `.cursor/mcp.json`           | Same command and args                                                          |

Start the client from your project's folder, or set `WCAG_LENS_CONFIG` to the path of your project's `wcag-lens.config.json` (see [Configuration](#configuration)).

To try the tools by hand in the browser first:

```bash
npm run inspect
```

## What you can ask

- "Scan http://localhost:3000 for WCAG 2.1 AA."
- "Check `src/components` against WCAG 2.2 AAA."
- "Does #767676 on white pass AA contrast?"
- "Explain the `color-contrast` rule."
- "Fix the accessibility problems in `public/index.html`." The client shows the numbered fixes and waits for your approval.

## Tools

Every scanning tool takes an optional `standard`, for example `{ "version": "2.1", "level": "AA" }`. Without it, the tool uses the project's config, then WCAG 2.2 AA.

| Tool             | What it does                                                                                       | Main inputs                                         |
| ---------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| `list_standards` | Lists the supported versions and levels, and the criteria each one adds                            | none                                                |
| `scan_page`      | Scans one URL in Chromium                                                                          | `url`, `waitFor`, `scope` (CSS selector), `standard` |
| `scan_files`     | Scans HTML, JSX and TSX files, with line and column for each problem                               | `paths` (files, folders or globs), `exclude`, `standard` |
| `check_contrast` | Measures contrast: AA needs 4.5:1 (3:1 for large text), AAA needs 7:1 (4.5:1 for large text)       | `fg` + `bg`, or `url` + `selector`; `large`, `level` |
| `explain_rule`   | Explains a rule in plain words, with its WCAG criterion and common fixes                           | `ruleId`, `version`                                 |
| `open_session`   | Opens a visible browser so you can sign in by hand; later scans reuse the sign-in                  | `profile`, `url`, `headed`                          |
| `suggest_fix`    | Proposes the smallest fix for each violation of a saved scan, and says whether it changes the look | `scanId`, `number`                                  |
| `review_fixes`   | Turns a scan into a numbered list of fixes, each with a diff                                       | `scanId`, `texts`                                   |
| `apply_fixes`    | Applies only the fixes you approved, then rescans the changed files                                | `planId`, `approve` (numbers or `all`), `overrides` |

**Prompts**

- `audit`: scans files, a folder, the codebase or a URL, suggests fixes, and ends with the manual checks for the chosen level.
- `fix`: scans source files, shows the numbered fixes, waits for your approval, then applies only those fixes.

**Resources:** `wcag://{version}/{level}`, for example `wcag://2.1/AAA`, lists the criteria for that combination and which of them are tested automatically.

## Configuration

All settings are optional. The server looks for `wcag-lens.config.json` in the current folder and the folders above it, or uses the file that `WCAG_LENS_CONFIG` points to.

```json
{
  "root": ".",
  "standard": { "version": "2.2", "level": "AA" },
  "scope": {
    "include": ["src/**/*.{html,jsx,tsx}"],
    "exclude": ["**/*.spec.*", "**/node_modules/**"]
  },
  "site": {
    "allowedHosts": ["localhost", "dev.example.com"],
    "waitFor": "main"
  },
  "auth": { "profile": "my-app", "loginUrl": "/login" },
  "ignore": [{ "rule": "region", "reason": "Third-party widget, ticket filed" }]
}
```

| Setting             | Meaning                                                                                       | Default                     |
| ------------------- | --------------------------------------------------------------------------------------------- | --------------------------- |
| `root`              | Project folder, relative to the config file. File scans and fixes stay inside it              | The config file's folder    |
| `standard`          | WCAG version and level to use when a tool call does not give one                              | 2.2 AA                      |
| `scope.include`     | Files that `scan_files` checks when it is given no paths                                      | HTML, JSX and TSX under root |
| `scope.exclude`     | Files to leave out                                                                            | `node_modules`, `dist`      |
| `site.allowedHosts` | Hosts that `scan_page` and `check_contrast` may open. `127.0.0.1` is always allowed           | `localhost`                 |
| `site.waitFor`      | CSS selector to wait for before scanning, for apps that render late                           | none                        |
| `auth.profile`      | Name of the saved sign-in profile used for page scans                                         | none                        |
| `auth.loginUrl`     | If a scan lands on a URL containing this, it reports `signedOut` instead of scanning          | none                        |
| `ignore`            | Rules to leave out of results, each with a reason                                             | none                        |

A setting given on a tool call wins over the config file, and the config file wins over the defaults.

## Pages behind sign-in

1. Set `auth.profile` (and `auth.loginUrl`) in the config.
2. Ask the client to open a session. `open_session` opens a visible browser at your sign-in page.
3. Sign in by hand. The sign-in is saved in `~/.wcag-lens/profiles/<profile>`, outside your repo.
4. Scan as usual. When the sign-in expires, scans report `signedOut` and you sign in again.

Your password never passes through the AI client or the server.

## How fixes are applied

1. `scan_files` saves a scan and returns a `scanId`.
2. `review_fixes` lists numbered fixes. Each one shows its criterion, file, line and diff. Proposed text, such as alt text, is part of the diff, so approving a fix approves its text. You can change the text with `overrides`.
3. `apply_fixes` writes only the numbers you approve. It refuses, writing nothing, if a file changed since the review, lies outside the project, or has uncommitted git changes, so every fix can be undone with git.

Fixes that only add an attribute (such as `alt`, `aria-label`, `lang` or `title`) are applied. Fixes that change how the page looks, such as colours or spacing, are listed for review and not applied. Results from page scans have no source location, so they stay suggestions.

## Security

- Only `localhost` and `127.0.0.1` can be scanned unless the config allows more hosts. Redirects to other hosts are refused.
- File scans and fixes never read or write outside the project folder, including through symlinks.
- Saved scans keep selectors and HTML snippets only; form values are removed. Scans and fix plans are stored in `.wcag-lens/` in your project, which is git-ignored.
- No file is changed without your explicit approval.

## Limits

- Static file scans support HTML, JSX and TSX for now.
- Chromium does not keep session-only cookies after the server stops, so some sign-ins need to be repeated.
- Saved scans and fix plans in `.wcag-lens/` are not cleaned up automatically.

## Development

```bash
npm run build    # compile to dist/
npm run dev      # compile on every change
npm test         # Vitest: unit tests, a 3 × 3 version and level matrix, and checks against axe-core
npm run inspect  # MCP Inspector in the browser
```

```text
src/
├── server.ts          # registers tools, prompts and resources
├── prompts.ts         # audit and fix prompts
├── config/            # wcag-lens.config.json loading; scope.ts keeps paths inside the root
├── standards/         # versions, levels, axe tags; criteria.json lists every criterion
├── analyzers/         # rendered (axe), contrast, static/ (html, jsx)
├── browser/           # browser and sign-in profiles; visit.ts opens a page ready to scan
├── scans/store.ts     # saved scans and fix plans
├── fixes/             # rules.json, suggestions, fix plans and apply
└── tools/             # one file per tool
fixtures/              # pages and components with known failures
tests/
```

### Planned

- Vue, Angular and Svelte; applying visible CSS fixes; crawling a list of routes
- Colour suggestions, keyboard walk-through and scan comparison
- Reports (CSV, JSON, Markdown, SARIF) and a command-line mode for CI

## License

[MIT](LICENSE)

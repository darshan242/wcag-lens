# WCAG Accessibility MCP Server — Build Plan

Dec 8, 2026 · @Darshan Mardane

## Status

_Updated Dec 17, 2026._ **Phase 1 is built**: all nine Phase 1 tools, both prompts and the `wcag://` resources work, with 61 passing tests. The one Phase 1 gate item left is a real project reaching 0 automated violations, which happens on the first project branch.

| Tool / feature                        | Status | Notes                                                                                     |
| ------------------------------------- | ------ | ----------------------------------------------------------------------------------------- |
| Standards engine (`tagsFor` etc.)     | ✅     | Version and level to axe tags; AAA rules switched on; 87 criteria with titles and links   |
| Config (`a11y.config.json`)           | ✅     | Validated with zod; `A11Y_MCP_CONFIG` can point at a project's config                     |
| `list_standards`                      | ✅     |                                                                                           |
| `scan_page`                           | ✅     | Reports `signedOut` when redirected to `auth.loginUrl`                                    |
| `scan_files`                          | ✅     | HTML (in Chromium, with line and column), JSX and TSX (ESLint + jsx-a11y)                 |
| `check_contrast`                      | ✅     | Two colours, or real elements on a page                                                   |
| `explain_rule` + `wcag://{v}/{level}` | ✅     | "Common fixes" come from `suggest_fix` for now                                            |
| `open_session`                        | ✅     | Profiles in `~/.a11y-mcp/profiles/`                                                       |
| `suggest_fix`                         | ✅     | Code-only and visible CSS rules in `src/fixes/rules.json`                                 |
| `review_fixes` + `apply_fixes`        | ✅     | Adds one attribute per fix (alt, aria-label, title, lang, tabindex); other fixes are listed, not applied |
| `audit` and `fix` prompts             | ✅     |                                                                                           |
| 3 × 3 matrix + parity with axe-core   | ✅     | `tests/matrix.test.ts`                                                                    |
| Vue, Angular, Svelte; visible CSS fixes; `crawl_site` | Phase 2 |                                                                          |
| `suggest_color`, `keyboard_walk`, `compare_scans`     | Phase 3 |                                                                          |
| `export_report`, CLI for CI, first project branch     | Phase 4 |                                                                          |

**Try it**

```bash
npm install && npx playwright install chromium
npm run build && npm test
npm run inspect                      # MCP Inspector in the browser
claude mcp add a11y-mcp -- node "$PWD/dist/server.js"
```

**Where the build differs from this plan**

- Criteria live in one file, `src/standards/criteria.json`. Each criterion records the version that added it (and `removedIn` for 4.1.1), instead of three per-version files.
- `suggest_fix` takes `scanId` and an optional `number` instead of `violationId`. `review_fixes` uses the same numbers, and also takes `texts` so proposed wording appears in the diffs.
- `apply_fixes` also refuses projects that are not in git, and never writes the `TODO: describe` placeholder.
- TSX is parsed with `@babel/parser` wrapped as an ESLint parser, so no TypeScript ESLint parser is needed. jsx-a11y rules are mapped to WCAG criteria in `src/analyzers/static/jsx.ts`.
- New config setting `auth.loginUrl` makes a scan that lands on the sign-in page report `signedOut`.
- The `scan_page` sample below had a bug: `AxeBuilder.options()` replaces the tag filter that `withTags()` sets, so AAA scans ignored the version. The sample is corrected; the matrix test guards against it.
- Known limits: Chromium does not keep session cookies after the server stops, so single-sign-on logins may need signing in again. Scan and plan files in `.a11y-mcp/` are never cleaned up.

## Goal and scope

Build a general-purpose MCP server, **a11y-mcp**, that checks any web project against the WCAG version and conformance level the user picks, at the scope they pick: one file, a folder, a whole codebase or a running site. The `main` branch stays project-neutral; each project's settings live in its own branch derived from `main` (see Branching and project setup).

**What users choose on every scan**

| Option            | Values                                                                          | Default        |
| ----------------- | ------------------------------------------------------------------------------- | -------------- |
| WCAG version      | 2.0, 2.1, 2.2                                                                   | 2.2            |
| Conformance level | A, AA, AAA (each includes the levels below it)                                  | AA             |
| Scope             | One file, a folder, the whole codebase, one URL, or a list of routes            | Whole codebase |
| Rules             | All rules for the version and level, or a named subset (for example forms only) | All            |

**In scope**

- Static checks of source files: HTML, JSX/TSX, Vue, Angular templates, Svelte
- Rendered checks of running pages, including pages behind sign-in and single-page app routes
- Results mapped to the WCAG success criteria of the selected version and level
- Fix suggestions that separate code-only fixes from visible CSS changes
- Approve-then-apply fixes: found violations are shown to the user as a numbered list with a diff per item; the server applies only the items the user approves, then rescans
- Contrast and target-size checks at the selected level's thresholds
- Keyboard walk, manual-check list, scan comparison and reports (CSV, JSON, Markdown, SARIF)

**Out of scope for version 1**

- Unapproved code edits: the server never writes a file without an explicit approval
- Auto-applying fixes found only by rendered scans (no source location); those stay suggestions
- PDFs, Office documents and native mobile apps
- A formal VPAT/ACR; the report feeds one but does not replace it
- WCAG 3.0, still a draft; versions are a config list, so it can be added later

**Done when** results match axe-core run directly for all 9 version and level combinations on a test fixture, a file, a folder and a whole repo can each be scanned, an approved fix list is applied and the rescan shows those violations fixed, and the first project branch reaches 0 automated violations.

## Architecture

A local Node server sits between the AI client and two analyzers: a static analyzer that reads source files, and a Playwright browser that scans running pages, including ones behind sign-in.

&#91;embedded content: a11y-mcp architecture · static and rendered scans, any WCAG version and level\]

Every call passes through the standards engine, which turns the chosen version and level into the rule set; the project config supplies defaults. The scope decides the path: files go to the static analyzer, URLs to the browser. Results pass through the fix engine and are saved locally, and CI reuses the same core through a command-line wrapper.

## Tool design

Every scanning tool takes the same `standard` setting (version and level) and a scope; when a call leaves them out, the server uses the project's `a11y.config.json`, then its own default of WCAG 2.2 AA.

```ts
standard: { version: "2.0" | "2.1" | "2.2", level: "A" | "AA" | "AAA" }
```

| Tool             | What it does                                                                                                  | Key inputs                                             | Returns                                                                   | Phase |
| ---------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------- | ----- |
| `list_standards` | Lists supported versions and levels and the criteria each adds                                                | none                                                   | Versions, levels, criteria per combination                                | 1     |
| `scan_page`      | Rendered scan of one URL or app route                                                                         | `url`, `waitFor`, `scope` (selector), `standard`       | Violations, manual checks, passes, each with criterion, selector and HTML | 1     |
| `open_session`   | Opens a browser with a saved sign-in profile                                                                  | `profile`, `headed`                                    | `sessionId`                                                               | 1     |
| `explain_rule`   | Explains a rule in plain words for the chosen version                                                         | `ruleId`, `version`                                    | Summary, criterion, link, common fixes                                    | 1     |
| `check_contrast` | Measures contrast against the chosen level: AA needs 4.5:1 (3:1 large text), AAA needs 7:1 (4.5:1 large text) | `selector` or `fg` + `bg`, `level`                     | Ratio, pass or fail, required ratio                                       | 1     |
| `scan_files`     | Static scan of one file, a folder or the whole repo                                                           | `paths` (file, folder or globs), `exclude`, `standard` | Violations per file with line, column and criterion                       | 1     |
| `crawl_site`     | Rendered scan of a route list or sitemap                                                                      | `urls` or `sitemap`, `maxPages`, `standard`            | Results per page and a site summary                                       | 2     |
| `suggest_color`  | Finds the nearest same-hue colour that meets the chosen level                                                 | `fg`, `bg`, `level`                                    | Hex, new ratio, visual difference score                                   | 3     |
| `suggest_fix`    | Classifies a violation and proposes the smallest fix                                                          | `scanId`, `number` (optional)                          | Fix type, patch snippet, design impact note                               | 1     |
| `review_fixes`   | Lists a scan's violations as numbered fixes with a diff preview, for the user to approve                     | `scanId`, `texts`                                      | Numbered fix list, diffs, `planId`                                        | 1     |
| `apply_fixes`    | Applies only the approved fixes from a plan, then rescans the touched files                                   | `planId`, `approve` (numbers or `all`), `overrides`    | Applied diff, fixed and still-failing lists                               | 1     |
| `keyboard_walk`  | Tabs through a page and records focus order, visibility and traps                                             | `url`, `maxSteps`                                      | Focus list, screenshots, trap warnings                                    | 3     |
| `compare_scans`  | Shows fixed, new and remaining issues; warns when the two scans used different standards                      | `scanIdA`, `scanIdB`                                   | Fixed, new and unchanged lists                                            | 3     |
| `export_report`  | Writes a report for the team, CI or an ACR draft                                                              | `scanId`, `format` (csv, json, md, sarif)              | File path                                                                 | 4     |

One MCP **prompt**, `audit`, picks `scan_files` or `scan_page` from the scope, then runs `suggest_fix` and lists the manual checks for the chosen level. **Resources** at `wcag://{version}/{level}` (for example `wcag://2.1/AAA`) hold the criteria text for each combination.

A second prompt, `fix`, scans the scope, calls `review_fixes`, shows the list, waits for the user's approval and only then calls `apply_fixes`.

**How version and level select rules.** The standards engine turns the selection into axe-core tags: every version up to the one chosen, times every level up to the one chosen. AAA also switches on the AAA rules that axe-core ships turned off, such as enhanced contrast. For 2.2 the engine drops rules that test only 4.1.1 Parsing, which WCAG 2.2 removed.

```ts
const VERSIONS = ["2.0", "2.1", "2.2"];
const LEVELS = ["A", "AA", "AAA"];
const TAG_PREFIX = { "2.0": "wcag2", "2.1": "wcag21", "2.2": "wcag22" };

export function tagsFor(version: string, level: string): string[] {
  const vs = VERSIONS.slice(0, VERSIONS.indexOf(version) + 1);
  const ls = LEVELS.slice(0, LEVELS.indexOf(level) + 1);
  return vs.flatMap((v) => ls.map((l) => TAG_PREFIX[v] + l.toLowerCase()));
}
// tagsFor("2.1", "AA") -> wcag2a, wcag2aa, wcag21a, wcag21aa
```

## Design-safe fix engine

`suggest_fix` tags every violation as **code-only** or **visible CSS** and sizes each fix to the chosen level, so teams ship code-only fixes at once and send only visible changes for design sign-off. Default rules live in `fixes/rules.json` on `main`; a project can override them in its own config.

| Fix type                        | Typical rules                                                           | Default suggestion                                                                              | Level-dependent thresholds                                | Design impact       |
| ------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------- |
| Code-only                       | labels, button and link names, ARIA, alt text, landmarks, heading order | Add a label, `aria-label`, role or landmark; `.sr-only` text where no visible label is designed | None                                                      | None                |
| Visible CSS: contrast           | text contrast, non-text contrast                                        | Nearest same-hue colour that passes (`suggest_color`)                                           | AA 4.5:1 (large 3:1); AAA 7:1 (large 4.5:1); UI parts 3:1 | Small shade change  |
| Visible CSS: focus              | focus visible, focus not obscured, focus appearance                     | `:focus-visible` outline; mouse users see no change                                             | 2.2 AAA adds a minimum focus-indicator size and contrast  | Keyboard users only |
| Visible CSS: target size        | target size                                                             | Invisible `::after` hit area or extra spacing                                                   | 2.2 AA 24×24 px; AAA 44×44 px                             | Usually none        |
| Visible CSS: reflow and spacing | reflow at 320 px, text spacing                                          | Changes inside a `max-width` media query                                                        | Same at AA and AAA                                        | Narrow screens only |

**Approve-then-apply.** Fixes are never written silently. `review_fixes` turns a scan into a numbered list, each item with its criterion, file and line, fix type and exact diff; proposed text such as alt text or labels is shown in the diff so approving the item approves the text, and `overrides` lets the user change it. `apply_fixes` applies only the approved numbers and refuses, writing nothing, when a target file changed since the review, lies outside the scan scope, or has uncommitted git changes, so every applied fix can be reverted with git. Code-only fixes can be applied from Phase 1, visible CSS fixes from Phase 2. Fixes need a source location: static scans give one (HTML via source-offset markers, JSX via ESLint locations); findings from rendered scans of a running app stay suggestions.

`export_report` adds a **design change list**: element, current value, proposed value, the measure before and after, and a side-by-side screenshot, ready for the approver.

## Phased build plan

Page scans, HTML and JSX file scans and approve-then-apply code-only fixes work after Phase 1 (week 5); visible CSS fixes, other frameworks and site crawls after Phase 2 (week 7); and version 1.0 ships on `main` in week 10; the 10-week total is an estimate for one developer.

&#91;embedded content: build roadmap · 5 phases, 10 weeks, one gate each\]

Each phase starts only when the previous gate passes. All phases happen on `main` or `feature/` branches; the first project branch (`project/uiuc-pricing`) is created in Phase 4 to prove the release on a real app, and can start earlier for testing once Phase 1 passes.

## Tech stack and project structure

TypeScript on Node 20+, because axe-core, Playwright and the official MCP SDK are all native to it.

| Layer            | Choice                                                                                                                                 | Why                                                                                |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| MCP framework    | `@modelcontextprotocol/sdk`                                                                                                            | Official SDK; stdio and HTTP transports                                            |
| Rendered scans   | Playwright (Chromium) + `@axe-core/playwright`                                                                                         | Real styles and scripts; sign-in reuse; app routes; axe tags per version and level |
| Static scans     | `eslint-plugin-jsx-a11y`, `eslint-plugin-vuejs-accessibility`, `@angular-eslint/eslint-plugin-template`, Svelte compiler a11y warnings | Line-level findings in source, each mapped to a WCAG criterion                     |
| Plain HTML files | Loaded into headless Chromium from disk, then scanned with axe                                                                         | Same engine as rendered scans, no server needed                                    |
| Scope            | `fast-glob`                                                                                                                            | One file, a folder or the whole repo, with include and exclude patterns            |
| Config           | `cosmiconfig` + `zod`                                                                                                                  | Finds `a11y.config.json`; validates it; typed tool inputs                          |
| Colour maths     | `culori`                                                                                                                               | Contrast ratio and same-hue colour search                                          |
| Storage          | Local JSON files in `.a11y-mcp/scans/`                                                                                                 | Enables `compare_scans` without a database                                         |
| Tests            | Vitest + fixtures with known failures at A, AA and AAA                                                                                 | Repeatable checks for every version and level                                      |

```text
a11y-mcp/
├── src/
│   ├── server.ts              # registers tools, prompts, resources
│   ├── prompts.ts             # audit and fix prompts
│   ├── config/                # loads a11y.config.json; scope.ts resolves files inside the root
│   ├── standards/             # versions, levels, tagsFor()
│   │   └── criteria.json      # every criterion with level, version added and link
│   ├── analyzers/
│   │   ├── rendered.ts        # Playwright + axe-core
│   │   ├── contrast.ts        # check_contrast
│   │   └── static/            # html, jsx (vue, angular, svelte in Phase 2)
│   ├── browser/session.ts     # persistent profiles, sign-in reuse
│   ├── scans/store.ts         # saved scans and fix plans in .a11y-mcp/
│   ├── tools/                 # one file per tool
│   ├── fixes/                 # rules.json (rule -> fix type, pattern), suggest, plan + apply
│   ├── adapters/              # optional report mappings (AInspector, ACR)
│   └── report/                # csv, json, md, sarif writers
├── fixtures/                  # pages with known failures per level
├── projects/                  # empty on main; filled on project branches
├── tests/
└── package.json
```

A minimal `scan_page` that honours the chosen version and level:

```ts
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import AxeBuilder from "@axe-core/playwright";
import { getPage } from "./browser/session.js";
import { loadConfig } from "./config/index.js";
import { tagsFor, aaaRules } from "./standards/index.js";

const Standard = z.object({
  version: z.enum(["2.0", "2.1", "2.2"]),
  level: z.enum(["A", "AA", "AAA"]),
});

const server = new McpServer({ name: "a11y-mcp", version: "0.1.0" });

server.registerTool(
  "scan_page",
  {
    description: "Scan a page against the chosen WCAG version and level",
    inputSchema: {
      url: z.string().url(),
      waitFor: z.string().optional(),
      scope: z.string().optional(),
      standard: Standard.optional(),
    },
  },
  async ({ url, waitFor, scope, standard }) => {
    const config = await loadConfig(); // project a11y.config.json
    const std = standard ?? config.standard ?? { version: "2.2", level: "AA" };
    config.assertAllowedHost(url);

    const page = await getPage(config.auth?.profile);
    await page.goto(url, { waitUntil: "networkidle" });
    if (waitFor) await page.waitForSelector(waitFor);

    // options() replaces all options, so it must come before withTags()
    let axe = new AxeBuilder({ page });
    if (std.level === "AAA") axe = axe.options({ rules: aaaRules() }); // switch on AAA rules
    axe = axe.withTags(tagsFor(std.version, std.level));
    if (scope) axe = axe.include(scope);

    const r = await axe.analyze();
    const result = {
      url,
      standard: std,
      violations: r.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        wcag: v.tags.filter((t) => t.startsWith("wcag")),
        help: v.help,
        nodes: v.nodes.map((n) => ({ target: n.target, html: n.html })),
      })),
      manualChecks: r.incomplete.length,
      passes: r.passes.length,
    };
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  },
);

await server.connect(new StdioServerTransport());
```

## Testing, security and deployment

The server runs **locally over stdio** by default, so it can read local source code and reach dev sites behind sign-in or a private network; a shared HTTP mode can come later.

**Testing**

- Fixtures with known failures tagged by level: some fail only at A, some only at AA, some only at AAA, plus 2.1-only and 2.2-only criteria
- A test matrix of 3 versions × 3 levels: each combination must report exactly the failures it should, and none from higher levels or later versions
- The same fixtures as source files and as rendered pages, so static and rendered results can be compared
- Parity tests: results match axe-core run directly with the same tags
- Manual testing with MCP Inspector (`npx @modelcontextprotocol/inspector`) before connecting any client

**Security**

- Allowed hosts come from each project's config; with none set, only `localhost` can be scanned
- `scan_files` reads only inside the folders the user passes or the config lists; it never follows paths outside the repo
- Browser profiles holding sign-ins stay in the user's home folder, never in the repo, and are listed in `.gitignore`
- Scans store selectors and HTML snippets only; form values are stripped before saving
- No credentials pass through tool inputs or outputs; sign-in happens once, by the user, in a visible browser window

**Client setup**

| Client             | Where to register            | Entry                                                                          |
| ------------------ | ---------------------------- | ------------------------------------------------------------------------------ |
| Claude desktop app | `claude_desktop_config.json` | `"a11y-mcp": { "command": "node", "args": ["/path/a11y-mcp/dist/server.js"] }` |
| Claude Code        | CLI                          | `claude mcp add a11y-mcp -- node /path/a11y-mcp/dist/server.js`                |
| VS Code (Copilot)  | `.vscode/mcp.json`           | Same command and args                                                          |
| Cursor             | `.cursor/mcp.json`           | Same command and args                                                          |

**CI**: the same core ships as a CLI, for example `a11y-mcp scan src/ --version 2.1 --level AA --fail-on violations --format sarif`, so pull requests fail on new violations and GitHub can show them inline. CI uses the shared core, not the MCP layer.

## Branching and project setup

`main` holds only the general-purpose server; every project gets its own branch from `main` that adds configuration, never generic code. Keeping project changes inside `projects/<name>/` means merging `main` into a project branch never conflicts.

| Branch            | Contains                                                                                                   | Rule                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `main`            | Server, tools, standards engine, default fix rules, fixtures, docs                                         | No project names, hosts or settings                                                          |
| `project/<name>`  | `projects/<name>/a11y.config.json`, saved route lists, project fixtures, rule overrides, optional adapters | Branch from `main`; only touch `projects/<name>/`                                            |
| `feature/<topic>` | Generic improvements found while working on a project                                                      | Branch from `main`, merge to `main` by pull request, then merge `main` into project branches |

Example project branch for the UIUC pricing page:

```bash
git checkout main && git pull
git checkout -b project/uiuc-pricing
mkdir -p projects/uiuc-pricing
# add projects/uiuc-pricing/a11y.config.json, then:
git add projects/uiuc-pricing && git commit -m "Add UIUC pricing project config"
# later, to pick up new server features:
git merge main
```

```json
{
  "root": ".",
  "standard": { "version": "2.2", "level": "AA" },
  "scope": {
    "include": ["src/**/*.{html,tsx,vue}"],
    "exclude": ["**/*.spec.*", "**/node_modules/**"]
  },
  "site": {
    "allowedHosts": ["mydev12.fs.illinois.edu"],
    "waitFor": "main"
  },
  "auth": { "profile": "uiuc-dev", "loginUrl": "/login" },
  "ignore": [
    { "rule": "region", "reason": "Known third-party widget, ticket filed" }
  ]
}
```

`root` is the project folder, relative to the config file (default: the config's own folder). Rules listed in `ignore` are left out of scan results.

Settings apply in this order, the first one set wins:

1. Inputs on the tool call (for example `standard` on one `scan_page`)
2. The project config on the current branch
3. Server defaults on `main`: WCAG 2.2, level AA, whole repo, `localhost` only

## Risks, limitations and open decisions

The biggest limitation is that automated rules cover only part of WCAG, and far less of AAA than of A and AA; the server shortens an audit but never replaces manual and screen reader testing.

| Risk                                           | Effect                          | Mitigation                                                                                                                        |
| ---------------------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Automated coverage is partial, smallest at AAA | A clean scan is not conformance | Every report states the version, level and share of criteria tested automatically; `audit` always ends with the manual-check list |
| Static and rendered scans disagree             | Confusing counts                | Results labelled "static" or "rendered"; static scans skip contrast, which needs computed styles                                  |
| Scans run at different standards               | Misleading comparisons          | `compare_scans` warns or refuses when version or level differ                                                                     |
| Project branches drift from `main`             | Old bugs, painful merges        | Project changes only in `projects/<name>/`; merge `main` in weekly; generic fixes go through `feature/` branches                  |
| Sign-in expires or needs multi-factor          | Rendered scans fail             | Visible re-login prompt; scans report "signed out" instead of scanning the login page                                             |
| App routes load late                           | Missed or false results         | `waitFor` selector per route in the project config                                                                                |
| Sensitive data in reports                      | Data leaks                      | Form values stripped; reports stay local                                                                                          |
| A fix is applied without real review           | Wrong labels or broken markup   | Two-step review then apply; file hash and clean-git checks; rescan after apply; the client must pause for the user between steps |

**Open decisions**

- [ ] Keep project configs in this repo's branches, or let each app's own repo hold its `a11y.config.json`, which would need no branches here?
- [ ] Local stdio only, or also a shared HTTP server for teams later?
- [x] Which frameworks the static analyzer supports first: HTML and JSX in Phase 1, Vue, Angular and Svelte in Phase 2
- [x] Call axe-core directly (needed for the approve-then-apply fix flow)

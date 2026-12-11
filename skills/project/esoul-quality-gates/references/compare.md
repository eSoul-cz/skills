# Compare two versions

`scripts/compare-builds.mjs` puts two builds (or two URLs) side by side and reports every metric as
A, B, the absolute delta and the percentage: A is the *before*, B the *after*. Use it when a
frontend changes underneath a site and the change has to be argued with numbers: the move from
Tailwind and shadcn-vue to the `design-system` addon, a dependency upgrade, a bundler change. It
is generic and reads only what the two builds deliver.

It runs on the machine, never in CI, and needs no deployment: a **directory** is served by the
script's own static server on `127.0.0.1`, a **URL** (for an application that needs a server, for
example `php artisan serve --host=127.0.0.1 --port=8101`) is used as it answers. Lighthouse and Chrome come
from `~/.cache/esoul-uat`; `compare-builds.mjs --check` prints what is missing, and `--runs 0` skips
Lighthouse so the static analysis needs only Node. The CSS complexity metrics parse the stylesheets with
`postcss`, `postcss-selector-parser` and `@csstools/selector-specificity` from the same cache
(`npm install --prefix ~/.cache/esoul-uat postcss@8 postcss-selector-parser@7 @csstools/selector-specificity@6`);
without them that part is left out with a note, the rest is unchanged.

## Run

```bash
CB=skills/project/esoul-quality-gates/scripts/compare-builds.mjs

# two build directories, every page of both, five Lighthouse runs per page and form factor
node "$CB" --a ../before/dist --b ../after/dist --label-a "Tailwind" --label-b "Design system" \
  --out assets/compare/2026-12-11

# only the pages of a list (paths are read against each side's own base), with the build time recorded
node "$CB" --a ../before/dist --b ../after/dist --urls pages.txt \
  --build-cmd-a 'pnpm build' --build-cwd-a ../before --build-cmd-b 'pnpm build' --build-cwd-b ../after

# two servers
node "$CB" --a http://127.0.0.1:8101 --b http://127.0.0.1:8102 --urls pages.txt
```

`--build-cmd-a` and `--build-cmd-b` run the project's own build, which can rewrite its `dist` outside `--out`; `--trace` interacts with the pages in Chrome. Everything else writes only the report folder.

| Option | Meaning |
|---|---|
| `--a`, `--b` | A build directory, a URL, or a saved `report.json` (below). Two build directories must be two directories: the same one, or one inside the other, is refused (a build of B would overwrite what A is measured from). |
| `--label-a`, `--label-b` | Names in the report (default: the directory name or the host). |
| `--urls file` | One URL or path per line, as in the case-study `urls.txt`; one file lists the pages of both sides, and an entry names a page by its path and query read against each side's own base (the origin of an absolute URL is replaced by the side's own, so both sides never measure the same server). In a build directory `/docs` and `/docs/` are one page, measured once; for a URL side the server may answer them differently, so both are measured under their exact paths. Without it a directory contributes every `.html` and `.htm` file except 404 pages, a URL its own page. |
| `--runs N` | Lighthouse runs per page and form factor (default 5; the median is reported with the range of the runs). `0` skips Lighthouse. |
| `--form mobile,desktop` | Form factors (default both). Mobile is Lighthouse's default emulation with simulated Slow 4G and 4x CPU; desktop is its desktop preset. |
| `--serve-encoding br\|gzip\|identity` | How the built-in server answers Lighthouse (default `br`, as production serves). The static sizes do not depend on it. |
| `--build-cmd-a`, `--build-cwd-a`, `--build-cmd-b`, `--build-cwd-b` | Run a build first and record its wall time. Start from a clean state for a fair number (`rm -rf dist .astro node_modules/.vite && pnpm build`). |
| `--out dir`, `--json` | Report folder (default `./compare-builds-report`); `--json` prints `report.json` instead of the summary. |
| `--trace` | Record a Chrome trace of every page (below): style and layout work, selector statistics, CSS coverage. Needs Playwright and Chrome. When A and B have pages in common the trace runs for the paired pages only, as Lighthouse does; a page present on one side is measured statically but not traced. |
| `--trace-runs N` | Trace runs per page (default `--runs`, or 5 with `--runs 0`); medians with the range of the runs. |
| `--interact script.mjs` | Replace the built-in interactions by a script whose default export is `async ({ page, url }) => {}`; implies `--trace`. `--no-interact` skips the interactions. |
| `--no-resize`, `--cpu-slowdown N` | Leave the resize out of the trace; throttle the CPU N times (default 1: the real CPU, no throttling). |

The folder gets `report.md` (a summary of the biggest deltas, the setup, one table per category,
one table per page) and `report.json` (everything, including the per-file sizes of each page).
Pages of A and B are paired by path; the means are over the paired pages, and a page present on
one side only is listed at the end. If no path matches and each side has one page, those two are
paired.

## What it measures

| Category | Metrics |
|---|---|
| HTML, CSS, JavaScript | raw, gzip (level 9) and brotli (quality 11) bytes of the files the page loads; file counts; inline `<style>` and `<script>` blocks and bytes |
| Fonts and images | file counts and bytes as stored |
| Page transfer | requests and bytes of the HTML plus every same-origin file it references: stylesheets with `@import`, fonts and images from CSS, scripts, module preloads and static imports, astro islands |
| Markup | DOM elements, depth, `class` attributes, their characters, unique class names, `style=` attributes of the delivered HTML |
| Site-wide | unique CSS and JS files over all pages, unique class names |
| Lighthouse (per form factor) | performance, accessibility, best practices and SEO scores; FCP, LCP, TBT, CLS, Speed Index, TTI; total byte weight; requests; rendered DOM elements and depth; unused CSS and JS (what Lighthouse lists: it reports only files above its own threshold, so 0 means none of them, not none unused) |
| Build directory | files and sizes by type (html, css, js, fonts, images, other); for a Vite build (`manifest.json`) every entry's own and static-import CSS and JS, and what only dynamic imports reach |
| Build time | with `--build-cmd-*` |
| CSS complexity (static, every run) | style rules, selectors, declarations, specificity (highest, mean ids/classes/types, distribution), selector shapes (lone class, compound, attribute, id, descendant/child/sibling combinators, `:is`/`:where`/`:has`/`:not`, pseudo-classes and -elements, universal, nesting, depth), custom properties defined and `var()` uses, `@layer`, `@media`, `@container`, `@supports`, `@keyframes`; per page (the files and `<style>` blocks it loads), per build (unique sheets over all pages) and for a build directory (every `.css` file) |
| Style work (`--trace`) | Recalculate Style and Layout time (self time) and counts, split into load, interactions and resize; Chrome's selector statistics (match attempts, fast rejects, matches, matching time, the ten slowest selectors); CSS coverage (characters parsed and used, rules parsed and used, characters per used rule) |
| Lighthouse main thread (per form factor) | *Style & Layout* and total main-thread work from `mainthread-work-breakdown` |

Static sizes are measured explicitly: the script fetches every file without content negotiation
and compresses text files itself, so a server's compression setting never changes them; images and
fonts count as stored. A page's static JS counts what it loads (a module a page never imports is
in the directory totals only). Fonts and images are the files the HTML and CSS reference, lazy images
included; Lighthouse's byte weight says what the load fetched. Lighthouse runs against a local
server without network latency, with Lighthouse's own simulated throttling: read the values as
relative, A against B, not as field data.

## Read it

- A mark in the last column: ✓ B is better, ✗ B is worse, = no change (the change is under 1 % **or** under the
  smallest meaningful step of the unit: either is enough, so 100 000 B to 100 500 B is `=` although it is more than 1 B),
  ≈ a change inside the range of the runs (noise; set for the runtime rows). Lower is better except scores.
- Compare like with like. The sample pages of two templates differ by what the templates ship;
  say so beside the numbers. Within one site the pages are the same content in both builds.
- A Lighthouse value inside the range of the runs is noise. Take more runs before arguing it.
- A page that failed to load is listed under "Pages only in A / B" at the end of the report with its error and is left out of
  every mean. A file a page references that is missing (HTTP 404) is named in the notes above the tables; the page still
  counts, and only that file is left out of its sums.
- When the measurement conditions of A and B differ (the machine, Chrome, the throttling, the server encoding, the trace's CPU slowdown,
  interactions or resize; each side keeps them, a saved side from its run), a note names them and the Lighthouse or trace rows
  that depend on them show the values without a mark. When a stylesheet did not parse completely, the CSS complexity rows show no mark either:
  a rule that is missing would read as an improvement.

## Read the CSS and style numbers

**Static CSS.** The parser reads the CSS a page really loads (linked files, `@import`, `<style>`).
A style rule is a qualified rule with a selector (keyframe steps are not); a selector is one item of
a comma list. A nested rule counts as `:is(parent) child`; `:where()` is 0; `:is`, `:not` and `:has`
take their strongest argument, as the cascade does. "Highest specificity" is the triple `ids,classes,types`
(it has no delta; read the mark). The shape rows count selectors that *contain* the feature, so they overlap.
The numbers describe what the browser has to hold, not what is slow: a build with more rules is
not slower unless the style work below says so.

**Style work.** The trace is of the page's load, up to four dialog or menu interactions (every visible
`[aria-haspopup]`, `[commandfor]`, `button[aria-expanded]` or `<summary>` is opened and closed again) and a
resize to 390 px and back. Recalculate Style is Chrome's `UpdateLayoutTree` event and Layout its `Layout`
event on the renderer main thread; the times are self times, so a layout that runs inside a style recalculation
(container queries) is counted once. The detection of the interaction triggers forces one layout in the load phase.
A page without such controls, like a login form, shows 0 interactions and a resize only.
Style and layout stay a few milliseconds on a small page and tens of milliseconds on a page with a
thousand elements.

**Selector statistics.** Chrome counts, for each selector, `match_attempts` (the element was tested), `fast_reject_count`
(rejected by the ancestor bloom filter before the full match), `match_count` and the elapsed time. Read them as:
*attempts* is the work asked of the style engine (every element is tried against every selector that its rightmost
compound could match), *fast rejects* is the share the filter spared (it applies to selectors with ancestors, such as
`.a .b` or `.a > .b`; a lone class or type selector has no ancestor to filter on), *matches* is what the selector styled.
Attempts and matches are properties of the CSS and the DOM: on a static page they repeat within 1 % between runs, where scripts, animation or scroll handlers run (the eSoul website) they move by up to 20 %; the elapsed time moves more.
The statistics are recorded in a separate pass because collecting them slows the style engine: the *matching time*
and the "slowest selectors" lists rank selectors against each other, they are not milliseconds of the page.
User-agent selectors are left out. The lists show the median of the runs for each selector, summed over the pages.

**Noise.** Chrome's time rows are the median of `--trace-runs` runs and show the range; on a small page the 5 runs of one build span 10 % to 50 % of
their own time (5.9 to 9.0 ms of Style + Layout for the same page), on the website about 10 %, so a difference inside the range is marked ≈ and a
smaller one than a millisecond is not a finding. The traces run on the real CPU: Lighthouse's mobile numbers are *simulated* four
times slower from a trace of a fast run, so its Style & Layout is a model of the same work, not a measurement of a slow
device; ask `--cpu-slowdown 4` for a real throttled run. Never compare a trace made while another test suite or build ran.
Coverage counts characters, not bytes, of the style sheets Playwright captures: a `<style>` that a script inserts without a `sourceURL` is not captured, so a drop of the metric in B is no proof that the browser processed less CSS if B moved styles into such tags. Rules a page does not exercise (hover, dialogs not opened, other viewports) count as unused.

## Before and after a migration

Measure the *before* first and keep it. A run with only `--a` is a snapshot (no deltas); its
`report.json` stands in for a side later, so the old build need not exist any more:

```bash
CB=skills/project/esoul-quality-gates/scripts/compare-builds.mjs
node "$CB" --a ../site/dist --label-a "Before: Tailwind" --out assets/compare/before
# ... migrate ...
node "$CB" --a assets/compare/before/report.json --b ../site/dist --label-b "After: design system" \
  --out assets/compare/after
```

`report.json#b` takes side B of a comparison report instead of A. A comparison of two saved reports measures nothing, so it needs
neither Chrome nor Lighthouse. The migration's pull request carries `report.md` of the comparison (`esoul-design-system`:
`references/review-handover.md`). Commit the reports to the project's `assets/compare/<YYYY-MM-DD>/` as the other gates do.

With `--trace` in the first run, the snapshot keeps the trace metrics and the slowest selectors, so the later comparison
reads them back like the static ones.

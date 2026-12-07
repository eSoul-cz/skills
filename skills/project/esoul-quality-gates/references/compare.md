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
Lighthouse so the static analysis needs only Node.

## Run

```bash
# two build directories, every page of both, five Lighthouse runs per page and form factor
node skills/project/esoul-quality-gates/scripts/compare-builds.mjs \
  --a ../before/dist --b ../after/dist --label-a "Tailwind" --label-b "Design system" \
  --out assets/compare/<YYYY-MM-DD>

# only the pages of a list (paths are read against each side's own base), with the build time recorded
node .../compare-builds.mjs --a ../before/dist --b ../after/dist --urls pages.txt \
  --build-cmd-a 'pnpm build' --build-cwd-a ../before --build-cmd-b 'pnpm build' --build-cwd-b ../after

# two servers
node .../compare-builds.mjs --a http://127.0.0.1:8101 --b http://127.0.0.1:8102 --urls pages.txt
```

| Option | Meaning |
|---|---|
| `--a`, `--b` | A build directory, a URL, or a saved `report.json` (below). |
| `--label-a`, `--label-b` | Names in the report (default: the directory name or the host). |
| `--urls file` | One URL or path per line, as in the case-study `urls.txt`; one file lists the pages of both sides. Without it a directory contributes every `.html` file except 404 pages, a URL its own page. |
| `--runs N` | Lighthouse runs per page and form factor (default 5; the median is reported with the range of the runs). `0` skips Lighthouse. |
| `--form mobile,desktop` | Form factors (default both). Mobile is Lighthouse's default emulation with simulated Slow 4G and 4x CPU; desktop is its desktop preset. |
| `--serve-encoding br\|gzip\|identity` | How the built-in server answers Lighthouse (default `br`, as production serves). The static sizes do not depend on it. |
| `--build-cmd-a`, `--build-cwd-a`, `--build-cmd-b`, `--build-cwd-b` | Run a build first and record its wall time. Start from a clean state for a fair number (`rm -rf dist .astro node_modules/.vite && pnpm build`). |
| `--out dir`, `--json` | Report folder (default `./compare-builds-report`); `--json` prints `report.json` instead of the summary. |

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

Static sizes are measured explicitly: the script fetches every file without content negotiation
and compresses text files itself, so a server's compression setting never changes them; images and
fonts count as stored. A page's static JS counts what it loads (a module a page never imports is
in the directory totals only). Fonts and images are the files the HTML and CSS reference, lazy images
included; Lighthouse's byte weight says what the load fetched. Lighthouse runs against a local
server without network latency, with Lighthouse's own simulated throttling: read the values as
relative, A against B, not as field data.

## Read it

- A mark in the last column: ✓ B is better, ✗ B is worse, = no change (under 1 % and under the
  smallest meaningful step of the unit). Lower is better except scores.
- Compare like with like. The sample pages of two templates differ by what the templates ship;
  say so beside the numbers. Within one site the pages are the same content in both builds.
- A Lighthouse value inside the range of the runs is noise. Take more runs before arguing it.
- A page that failed to load, or a file a page references that is missing, is listed under the
  tables and is not counted.

## Before and after a migration

Measure the *before* first and keep it. A run with only `--a` is a snapshot (no deltas); its
`report.json` stands in for a side later, so the old build need not exist any more:

```bash
node .../compare-builds.mjs --a ../site/dist --label-a "Before: Tailwind" --out assets/compare/before
# ... migrate ...
node .../compare-builds.mjs --a assets/compare/before/report.json --b ../site/dist --label-b "After: design system" \
  --out assets/compare/after
```

`report.json#b` takes side B of a comparison report instead of A. The migration's pull request
carries `report.md` of the comparison (`esoul-design-system`: `references/review-handover.md`).
Commit the reports to the project's `assets/compare/<YYYY-MM-DD>/` as the other gates do.

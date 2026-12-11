# Review hand-over

Put the work in front of a person with evidence. The person reviews the inventory, the component
map, the screenshots and the deviations; the agent merges nothing.

## 1. Screenshots

For every component variant (its story; an own component without stories: the page that renders it) and every frame, at 390 and 1440 px:

1. Capture the story or page with Playwright, a local step, never in CI (a built or running Storybook:
   `iframe.html?id=<story-id>&viewMode=story`; the pages through the dev server) and the Pencil
   frame or component with `execute`, as in [read-the-design.md](read-the-design.md) §2.
2. Join each pair into one side-by-side image, the Pencil image on the left, under
   `assets/design-review/<YYYY-MM-DD>/`; name the file `<frame-or-component>-<variant>-<width>.png`.
3. Look at every image and give the pair a verdict: `match`, `fixed` (a difference you removed),
   or `deviation` (a difference that stays, with its reason). Fix what is fixable before the
   hand-over.

When the harness offers helpers, hand the capture to one (the story list, the widths and the
folder; it returns the files and any capture failure) and do the looking yourself.

Done when every component variant and every frame has an image at both widths and a verdict.

## 2. The checklist

Fill the pull request (`esoul-workflow` and the repository's template own its form) with this
block, each line carrying counts, names and paths, never "done":

```markdown
## Design-system review

- [ ] Token inventory (`docs/design-system/tokens.md`): <N> tokens; names say the role; sections
      <n> primitives, <n> semantic, <n> component; merged duplicates: <list of sources → token>;
      changed values: <token: from → to, reason>; derived (type scale, shadows, focus ring): <list>;
      candidates for the template's `tokens.css`: <list or none>
- [ ] Component map (`docs/design-system/components.md`): <n> `template`, <n> `edited`, <n> `own`;
      the `edited` rows with their deviation rows: <list or none>; improvements offered back to app-templates: <links or none>
- [ ] Pages (`build.md` §2): layout written with the layout classes and utilities, no `App` layout component; scoped `<style>` blocks outside the design system: <list with the reason, or none>; utilities added: <list or none>; structures made components because pages reuse them: <list or none>
- [ ] Components (`build.md` §3): each own or edited component is one folder `ui/<Name>/` with its `<Name>.css` (rooted at `.app-<name>`, in `@layer components`), its stories (own components: only when the line under the map in `components.md` says `Stories for own components: yes`, which is quoted here) and no `<style>` block (`design-system/no-style-block`, `design-system/component-scope`: <pass or the findings>): <list of folders or none>
- [ ] Screenshots: `assets/design-review/<date>/`, <n> pairs, verdicts: <n> match, <n> fixed,
      <n> deviation
- [ ] Deviations needing client approval (the `## Deviations` tables of `tokens.md` and
      `components.md`): <frame, what differs, why> or none; the approval, once given, goes into
      the Client approval column
- [ ] Interactive tests, run locally with `test:a11y` (never in CI): <component: keyboard pattern,
      keyboard test pass/fail, axe violations> or none (no interactive component)
- [ ] A migration's before/after comparison (`esoul-quality-gates`: `references/compare.md`): `assets/compare/<date>/report.md`, <CSS, JS and HTML bytes, Lighthouse medians: before → after> or none (not a migration)
- [ ] Checks: `stylelint`, `eslint`, `tsc`/`astro check`, `storybook:build`, tests: <results>
```

Done when the pull request carries the block with every line filled and the screenshot folder is
committed. The person ticks the lines; unticked lines return to the branch that owns them (tokens
and map: [read-the-design.md](read-the-design.md), pages and stories: [build.md](build.md)).

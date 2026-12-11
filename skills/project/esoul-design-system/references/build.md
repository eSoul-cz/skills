# Build

Pages, components, own components and, when the project wants them, stories from the component map. A page writes its own HTML and
layout from the layout classes, the utilities and the components; components read tokens; the template
components and the project's own components are all project code.

## 1. Take the slice

1. Name the frames to build (screen codes from the issue or plan) and read the guideline sections
   that `SKILL.md` lists for this branch.
2. Open each frame's rows in `docs/design-system/components.md` and the frame's notes
   ("Poznámka — …"). A frame whose component elements lack rows (layout and one-page structures need none)
   goes back to [read-the-design.md](read-the-design.md) §5 first.

Without a Pencil design (a migration of a project that has none, `set-up.md` B4) the slice has no frames: name the pages to migrate instead and read each one's current markup in place of a frame, and the done condition below is about that page: every element traces to a row of `docs/design-system/components.md` (template rows included), to the layout classes or utilities, or to a structure used by that page only.

Done when every element of every frame in the slice traces to a map row with a status, to the layout classes or utilities (stacks, rows, grids, centred columns, sidebar splits, general styling of one element), or to a structure used by that one page only, as [read-the-design.md](read-the-design.md) §5 leaves them out of the map.

## 2. Write the page

A page (and an application component) is not bound to the component model: it is its own HTML, laid
out with the classes of the foundation CSS, and it uses components where the design shows one.

1. Import components from the design-system entry: `@/design-system` in Vue (Laravel and LSR), and
   `src/components/ui/index.ts` in Astro (`src/components/ui/vue.ts` for a Vue island). It re-exports each
   component from its folder and the project's own components, so a page never imports a component file or `reka-ui` directly.
2. Take native elements first: ask `modern-web-guidance` when it is available (user level), otherwise the MDN
   baseline status of the feature, before wrapping behaviour in script. A newer feature it suggests
   is taken only when `frontend.md` › Browser support allows it.
3. Write the page's structure as semantic HTML and lay it out with the **layout primitives**, which
   are classes of `layout.css`, used directly in the markup: `app-stack`, `app-cluster`, `app-grid`,
   `app-center`, `app-sidebar`, with `data-gap`, `data-align`, `data-columns` and the other `data-*`
   variants they offer (`<ul class="app-grid" data-columns="2 4">`: 2 columns, 4 from the large
   breakpoint; without `data-columns` the grid fills by minimum width). There are no `AppStack`,
   `AppCluster`, `AppGrid`, `AppCenter` or `AppSidebar` components. General styling that applies to
   any element (visually hidden, no wrap, balanced text, alignment) is a **utility class** from
   `utilities.css`; a missing one is added there (tokens only, small, single-purpose, named for what it
   does), never one utility per spacing or colour value.
4. A component's look is set with its variants (`data-variant`, `data-size`: `data-*` attributes style
   the variants and states of the thing they sit on); styles live in each component's own `<Name>.css`
   and in the foundation CSS. A scoped `<style>` block in a page or an application component is
   discouraged and the lint reports it as a warning (inside the design system it is an error): ask whether the rule belongs in a component, a
   layout primitive or a utility (§3). Inside the design system a `style` attribute may set custom
   properties only (per-instance values, such as `style="--columns: 3"`); everywhere else there is no
   `style` attribute.
5. For how the CSS reaches the page (split per component by the bundler, the one global entry, an
   optional entry for a section with its own page shell), read `frontend.md` › CSS architecture;
   the code you write is the page's markup, the component and its styles, and the bundler does the rest.

Done when each frame renders from the page's own markup, the layout classes, the utilities and the
entry's components, with the design's notes applied, and no page carries an `App` layout component, a
`style` attribute or a `<style>` block that a component, primitive or utility should own.

### When a structure becomes a component

A component exists when it has behaviour, CSS of its own, or when pages reuse the same structure for
different content: then it is a light reusable component, even without styles or behaviour of its own
(it composes classes and other components). A structure used once stays in the page's HTML. Before you
extract, count the pages that use it: the second use with different content is the signal, one page is not.

## 3. Decide where a need lives

For a map row whose status says the copied component needs a change, or a need a page cannot meet with
what the entry offers:

| The need | Goes to |
|---|---|
| A variant, slot or fix that a template component lacks, or the design's own version of a kit component | the project's copy: edit the kit component to the design |
| A structure that pages reuse with different content, or that has behaviour or CSS of its own | an own component (light, when it only composes classes and components) |
| A widget the components do not offer (carousel, mega menu, cookie banner) | an own component of the design system that composes other components, built on `reka-ui` where needed |
| Arrangement or spacing of one page | the layout classes in that page's markup |
| A general single-purpose style that any element may need | a utility class in `utilities.css` |
| A one-off rule on a page | neither a `<style>` block nor a `style` attribute: ask which of the rows above the need belongs to |

The rule and its limits are `frontend.md` › Design system.

- **Reshape the kit**: the kit is the baseline the project edits to its design. Where the design
  has its own version of a kit component, edit the kit component to the design (status `edited`,
  reason in `## Deviations`), move every usage of the project's duplicate onto it and delete the
  duplicate. An own component is only for what the kit lacks.
- **Edit a copy**: the components are the project's code, so change the files of the component's
  folder `ui/<Name>/`: the `.vue` or `.astro` file, `<Name>.css` and the stories, reading tokens only. Keep the change small and inside
  that folder. Record every deliberate deviation from the template's version in
  `docs/design-system/components.md` (set the row's status to `edited` and add a row to the `## Deviations` table) with the reason, so that the next `esoul-project-update` merge of that component is understood
  and a person can tell a deliberate edit from drift.
- **Offer it back**: when the edit would help every project (a variant more than one design needs, a
  fix, a missing a11y behaviour), offer it to `eSoul-cz/app-templates` as a pull request of the change in the addon's files (an issue when the person prefers: `esoul-task-create`), with the design source and the story that shows it; the person decides whether and when. The project does not wait for the answer. The change reaches other projects as a
  template changelog entry; this project takes it through `esoul-project-update`, which merges it
  against the local edit, or the project declines it with a reason.
- **Own component**: a folder `ui/<Name>/` in the project's design-system folder (`src/components/ui/<Name>/` in the Astro stacks),
  built from layout classes and the components, once it meets the threshold above. The folder holds
  everything of the component: `<Name>.astro` and/or `<Name>.vue` (a component with both forms has both
  files in the one folder and both import the one `<Name>.css`), `<Name>.css`, the stories when the
  project has opted in (§4) and, for a widget, `<Name>.a11y.spec.ts`. No `<style>` block in it, Astro or Vue: the component
  imports its CSS (`import './<Name>.css';` in the Astro frontmatter or the Vue `<script setup>`), and the lint
  `design-system/no-style-block` is an error inside the design system. The CSS file is global CSS
  scoped by name, as in the kit's `AppButton.css`: the layer order statement, then everything inside
  `@layer components`, and every selector rooted at the component class `.app-<kebab-name>` (BEM-style
  `__part` for parts, state and variants through `data-*` or ARIA attributes), so nothing leaks and
  there is no `:global()`. The stylelint rule `design-system/component-scope` checks it (`@keyframes`,
  `@font-face` and `@property` excepted; prefix keyframe names with the component name). Tokens only,
  rem only; the layer is the one `frontend.md` › CSS architecture names. Export it from the entry
  (`ui/index.ts`; a Vue island of an Astro stack also from `ui/vue.ts`), then set its map row to `own`.
  A component that restyles the class of a nested component writes its selector one class stronger than
  that component's own rule (`.app-card .app-button` over `.app-button`): scoped attributes no longer add
  weight and the order of the production CSS is not stable, so the layer and the extra class decide, never
  `!important` or a longer chain (`frontend.md` › CSS architecture, the bullet on selectors).
- **Interactive component**: a component with behaviour of its own (keyboard control, focus
  management, ARIA) that no widget of the design system or native element provides. `frontend.md` ›
  Project interactive components gives the order of choice (native element, then `reka-ui`, then
  hand-written) and the APG pattern to follow; name the pattern in the map row's notes. It needs the
  keyboard test of its pattern and an axe scan (`testing.md` › Design-system tests), the
  `*.a11y.spec.ts` beside the component, run locally with `test:a11y`, never in CI; an own component that
  only composes classes, components or native elements needs neither.

Done when every row that needs a change is made in the project's copy and recorded, every general improvement is offered to the person as a pull request or issue for app-templates, and every own component is exported from the entry and
listed in the map.

## 4. Stories

The template components keep their stories, and a component edited in step 3 gets its story updated in
the same commit. The stories of the project's **own** components are opt-in. They give the Storybook
catalogue of every variant and state and the axe scan of `stories.a11y.spec.ts` over every story; they
cost a stories file per component to write and keep true, and a longer `storybook:build` and scan.

1. Read the line under the component map in `docs/design-system/components.md`:
   `Stories for own components: yes (<date>)` or `no (<date>)`. A line that exists is followed without
   asking again, in this run and the later ones.
2. Without the line, ask the person once for the project (the `ask` form: one decision, what the stories
   give and what they cost as above, a recommendation preselected: `yes` when the design review
   compares components by story screenshots or the project has own interactive widgets, `no`
   otherwise). Write the answer as that line under the map, in the commit that adds the first own
   component.
3. On `yes`: a story beside each own component for every variant and state, in the component's folder,
   named after the component file so that the two forms do not collide: `<Name>.astro.stories.ts`
   (Astro) and `<Name>.vue.stories.ts` (Vue); a component with both forms has both files, with
   distinguishable Storybook titles. Card-like stories lay their instances out with `inColumns()` from
   `ui/storyLayouts.ts`. A component that needs a list or `dl` wrapper, or icon components, to be shown
   gets a story-only `<Name>Example.astro` in its folder, used by the story and never exported from the
   entry. On `no`: write no stories file for an own component, except the stories that an own interactive
   widget's `<Name>.a11y.spec.ts` loads (step 4).
4. An own interactive widget keeps its `<Name>.a11y.spec.ts` (keyboard test and axe scan, `testing.md` ›
   Design-system tests; run with `test:a11y` locally, never in CI) whatever the answer: it is a test, not
   a story. The spec drives the built Storybook, so under `no` the widget keeps a stories file with just
   the states its spec loads (closed, open, disabled, invalid, …), and the hand-over names them.

Done when the answer is recorded under the map, `storybook:build` succeeds, every edited template
component variant has its story, every own component variant has a story when the answer is `yes`, no
own stories file exists when it is `no` except the states an own interactive widget's spec loads, and
every interactive component has its keyboard and axe tests.

## 5. Check

Run `stylelint`, `eslint`, `tsc` (`astro check` in Astro), `storybook:build` and the project's
tests; the commands are in `docs/design-system/README.md`. The Playwright keyboard and axe tests
(`test:a11y`, against the built Storybook) of an interactive component run on your machine, never in CI (`testing.md` › Design-system
tests); their result goes into the pull request's checklist block
([review-handover.md](review-handover.md) §2).

A lint error is a signal about the design system, so read it that way: an unknown custom property
is a missing inventory row ([read-the-design.md](read-the-design.md) §3), a banned value is a
missing token or variant (add it in the copy, §3), a banned import is a page that skipped the entry. A disable carries a
description and follows `frontend.md` › Design-system exceptions. A visual deviation from the
design goes into the `## Deviations` table of `tokens.md` (a token) or `components.md` (a
component; a deviation from the template's version of a component is recorded there too, §3) with the reason and `pending` in the Client approval column; the two screenshots
accompany it in the hand-over.

Done when the commands pass with no disable lacking a description, and every deviation is
recorded.

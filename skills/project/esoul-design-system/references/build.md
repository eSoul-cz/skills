# Build

Pages, components, own components and stories from the component map. Pages compose components, and
components read tokens; the template components and the project's own components are all project code.

## 1. Take the slice

1. Name the frames to build (screen codes from the issue or plan) and read the guideline sections
   that `SKILL.md` lists for this branch.
2. Open each frame's rows in `docs/design-system/components.md` and the frame's notes
   ("Poznámka — …"). A frame whose elements lack rows goes back to
   [read-the-design.md](read-the-design.md) §5 first.

Done when every element of every frame in the slice traces to a map row with a status.

## 2. Compose

1. Import components from the design-system entry: `@/design-system` in Vue (Laravel and LSR), and
   `src/components/ui/index.ts` in Astro. It re-exports each component from its own file and the project's
   own components, so a page never imports a component file or `reka-ui` directly.
2. Take native elements first: ask `modern-web-guidance` when installed, otherwise the MDN
   baseline status of the feature, before wrapping behaviour in script. A newer feature it suggests
   is taken only when `frontend.md` › Browser support allows it.
3. Lay a page out with the layout primitives of the foundation CSS and set a component's look with its
   variants (`data-*` attributes); styles live in the components and in own components. Inside the
   design system a `style` attribute may set custom properties only (per-instance values, such as
   `style="--columns: 3"`); everywhere else there is no `style` attribute.
4. For how the CSS reaches the page (split per component by the bundler, the one global entry, an
   optional entry for a section with its own page shell), read `frontend.md` › CSS architecture;
   the code you write is the component and its styles, and the bundler does the rest.

Done when each frame renders from the entry's components alone, with the design's notes applied.

## 3. Decide where a need lives

For a map row whose status says the copied component needs a change, or a need a page cannot meet with
what the entry offers:

| The need | Goes to |
|---|---|
| A variant, slot or fix that a template component lacks, or the design's own version of a kit component | the project's copy: edit the kit component to the design |
| Something specific to this project, composed of the components | an own component |
| A widget the components do not offer (carousel, mega menu, cookie banner) | an own component of the design system that composes other components, built on `reka-ui` where needed |
| A one-off rule on a page | neither: ask which of the first three rows the need belongs to |

The rule and its limits are `frontend.md` › Design system.

- **Reshape the kit**: the kit is the baseline the project edits to its design. Where the design
  has its own version of a kit component, edit the kit component to the design (status `edited`,
  reason in `## Deviations`), move every usage of the project's duplicate onto it and delete the
  duplicate. An own component is only for what the kit lacks.
- **Edit a copy**: the components are the project's code, so change the component's `.vue` or `.astro`
  file, its CSS and its story directly, reading tokens only. Keep the change small and inside the
  component's own files. Record every deliberate deviation from the template's version in
  `docs/design-system/components.md` (set the row's status to `edited` and add a row to the `## Deviations` table) with the reason, so that the next `esoul-project-update` merge of that component is understood
  and a person can tell a deliberate edit from drift.
- **Offer it back**: when the edit would help every project (a variant more than one design needs, a
  fix, a missing a11y behaviour), offer it to `eSoul-cz/app-templates` as a pull request of the change in the addon's files (an issue when the person prefers: `esoul-task-create`), with the design source and the story that shows it; the person decides whether and when. The project does not wait for the answer. The change reaches other projects as a
  template changelog entry; this project takes it through `esoul-project-update`, which merges it
  against the local edit, or the project declines it with a reason.
- **Own component**: a Vue component or Astro component in the project's design-system folder, built
  from the components; its styles live in a `<style>` block there, read tokens only, and sit in
  the layer `frontend.md` › CSS architecture names. Export it from the entry, then set its map row
  to `own`.
- **Interactive component**: a component with behaviour of its own (keyboard control, focus
  management, ARIA) that no widget of the design system or native element provides. `frontend.md` ›
  Project interactive components gives the order of choice (native element, then `reka-ui`, then
  hand-written) and the APG pattern to follow; name the pattern in the map row's notes. It needs the
  keyboard test of its pattern and an axe scan (`testing.md` › Design-system tests), the
  `*.a11y.spec.ts` beside the component, run locally with `test:a11y`, never in CI; an own component that
  only composes components or native elements needs neither.

Done when every row that needs a change is made in the project's copy and recorded, every general improvement is offered to the person as a pull request or issue for app-templates, and every own component is exported from the entry and
listed in the map.

## 4. Stories

A story beside each own component for every variant and state (`*.stories.ts`); the template components
come with their own stories, and a component edited in step 3 gets its story updated in the same
commit. An interactive component also gets the keyboard and axe tests of `testing.md` ›
Design-system tests (`*.a11y.spec.ts`, run with `test:a11y` locally, never in CI).

Done when `storybook:build` succeeds, every own component variant and every edited component variant has a story, and every
interactive component has its keyboard and axe tests.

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

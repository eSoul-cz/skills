# Build

Pages, composites and stories from the component map. Pages compose components, and components
read tokens; the kit supplies the components, the project supplies composites.

## 1. Take the slice

1. Name the frames to build (screen codes from the issue or plan) and read the guideline sections
   that `SKILL.md` lists for this branch.
2. Open each frame's rows in `docs/design-system/components.md` and the frame's notes
   ("Poznámka — …"). A frame whose elements lack rows goes back to
   [read-the-design.md](read-the-design.md) §5 first.

Done when every element of every frame in the slice traces to a map row with a status.

## 2. Compose

1. Import components from the design-system entry: `@/design-system` in Vue (Laravel and LSR), and
   `src/components/ui/index.ts` in Astro. It re-exports the kit's components and the project's
   composites, so a page never imports the kit or `reka-ui` directly.
2. Take native elements first: ask `modern-web-guidance` when installed, otherwise the MDN
   baseline status of the feature, before wrapping behaviour in script.
3. Lay a page out with the kit's layout primitives and set its look with their variants
   (`data-*` attributes); styles live in the kit and in composites.

Done when each frame renders from the entry's components alone, with the design's notes applied.

## 3. Decide where a need lives

For a `kit variant needed` row, or a need a page cannot meet with what the entry offers:

| The need | Goes to |
|---|---|
| A variant or slot that more than one project would use, or that the kit's component clearly lacks | the kit: a change in `eSoul-cz/ui` |
| Something specific to this project, composed of kit components | a project composite |
| A one-off rule on a page | neither: ask which of the first two rows the need belongs to |

The rule and its limits are `frontend.md` › Design system.

- **Kit change**: write the request (component, the variant or slot, the design source, the story
  that shows it) and give it to the person. The change is made in `eSoul-cz/ui` on its own branch
  and pull request, released, and taken by the project through its version. Until then the map row
  stays `kit variant needed` and no CSS stands in for it.
- **Composite**: a Vue component or Astro component in the project's design-system folder, built
  from kit components; its styles live in a `<style>` block there, read tokens only, and sit in
  the layer `frontend.md` › CSS architecture names. Export it from the entry, then set its map row
  to `composite` and name it in the Project composite column.

Done when every `kit variant needed` row has a request handed over and every composite is exported from
the entry and listed in the map.

## 4. Stories

A story beside each composite for every variant and state (`*.stories.ts`); kit components render
through the kit's stories, loaded by the project's Storybook. An interactive composite also gets
the keyboard and axe tests of `testing.md` › Design-system tests.

Done when `storybook:build` succeeds and every composite variant in the map has a story.

## 5. Check

Run `stylelint`, `eslint`, `tsc` (`astro check` in Astro), `storybook:build` and the project's
tests; the commands are in `docs/design-system/README.md`.

A lint error is a signal about the design system, so read it that way: an unknown custom property
is a missing inventory row ([read-the-design.md](read-the-design.md) §3), a banned value is a
missing token or variant, a banned import is a page that skipped the entry. A disable carries a
description and follows `frontend.md` › Design-system exceptions. A visual deviation from the
design goes into the `## Deviations` table of `tokens.md` (a token) or `components.md` (a
component) with the reason and `pending` in the Client approval column; the two screenshots
accompany it in the hand-over.

Done when the commands pass with no disable lacking a description, and every deviation is
recorded.

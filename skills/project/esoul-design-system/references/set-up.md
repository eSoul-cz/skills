# Set up a project

A project has exactly one frontend styling addon: `design-system` (the foundation and the components,
copied into the project: the default of the published templates) or `tailwind-shadcn` (Tailwind 4 and shadcn-vue, the opt-in for projects
that need it). The two conflict. Set-up has two entries; pick one by the record.

## 1. Pick the entry

Read `.esoul/template.json` (`addons`) and `esoul-guidelines.json` (`layers`):

| State | Entry |
|---|---|
| `addons` lists `design-system`, layer `package/design-system` | **A. New project**: the addon's files are already in; check them, then go on to the design |
| `addons` lists `tailwind-shadcn` (layer `package/tailwind-shadcn`) and the person wants the design-system addon | **B. Migration** |
| `addons` lists neither, the project has `commit` (a base built with `--no-default-addons`, or an adopted project) | take `design-system` through `esoul-project-update`, its `references/addon.md` (it copies the addon's files into the project); nothing to migrate unless the project carries Tailwind (then record `tailwind-shadcn` first, `references/addon.md` › Record an addon the project already has) |
| `addons` lists both | stop: the addons conflict, so the record is wrong; tell the person which of the two the code follows |
| no `.esoul/template.json`, or no `commit` | `esoul-project-update` adopts the project first (`references/adopt.md`) |

A Filament panel and Lunar's admin panel keep their own UI and stay out of both entries.

Done when the entry is chosen and named to the person with the state that led to it.

## A. New project

1. The record lists `design-system`; `esoul-guidelines.json` lists `package/design-system` (guidelines 0.10.0 or later) and
   `docs/project_guidelines/` is rendered from it (`esoul-guidelines check` exits 0); `docs/design-system/`
   holds `README.md`, `tokens.md` and `components.md`.
2. The addon's files are in the project: the foundation CSS (`<css-root>/design-system/`: `layers.css`, `reset.css`, `base.css`, `layout.css`, `utilities.css`) and the token file `tokens.css`; the components, one folder per component (`<js-root>/design-system/ui/<Name>/` with `<Name>.vue` and/or `<Name>.astro`, `<Name>.css`, `<Name>.vue.stories.ts` and/or `<Name>.astro.stories.ts` and, for widgets, `<Name>.a11y.spec.ts`; in the Astro stacks the same folders in `src/components/ui/<Name>/`, the Vue components among them, with `src/components/ui/vue.ts` as the entry of the Vue islands); the design-system entry (`index.ts`); `polyfills.ts`; the local lint modules (`design-system/lint/`: ESLint plugin and config, stylelint preset with the rule `design-system/component-scope`), `stylelint.config.mjs` and `playwright.a11y.config.ts` (paths also in `tools.md` › Design system and `docs/design-system/README.md`). Check that no component of `ui/` carries a `<style>` block and that `package.json` has `reka-ui`, `@floating-ui/dom`, the polyfill packages, `stylelint-declaration-strict-value`, `@playwright/test`, `@axe-core/playwright` and the scripts `storybook`, `storybook:build`, `stylelint` and `test:a11y`. The components are project code,
   so nothing beyond the project's own dependencies is installed for them.
3. The checks pass on the scaffold: `pnpm install`, `pnpm run storybook:build`, `stylelint`, `eslint`,
   the type check and the project's tests. `test:a11y` is a local step, so it is not part of this check
   and no Jenkinsfile runs it.
4. Read the addon's steps in the bootstrap PR or in `docs/design-system/README.md` and note what the
   scaffold still owes: `tokens.css` holds a neutral value for every token the components read until the design is read.

Done when every item holds, or the missing one is named to the person and the work stops there (a layer
or template release that is not available is not worked around). The next branch is
[read-the-design.md](read-the-design.md).

## B. Migration from `tailwind-shadcn`

An addon only adds, so removing the Tailwind addon is the migration, done here. The rules for what the
old frontend is are in `package/tailwind-shadcn`, for what the new one is in `package/design-system`
(`frontend.md`, `tools.md`); read the sections of the branch table in `SKILL.md`, restate nothing.

### B1. Preconditions

1. The record holds a `commit` and lists `tailwind-shadcn`. A project born before the split lists no
   addon yet: record it first (`esoul-project-update`, `references/addon.md` › Record an addon the
   project already has), then continue.
2. The variant declares `design-system` (`addons/design-system.json` of `eSoul-cz/app-templates`; parts
   `core` and `vue` for the Inertia/Vue Laravel variants and LSR, `astro` for the Astro variants), the layer `package/design-system` is released.
3. The worktree is clean on an up-to-date default branch, on the branch `esoul-project-update`'s
   addon flow names. Commits follow `esoul-workflow`, one per step.

Done when the variant, the recorded commit, and the released layer are known, or the
missing item is named to the person and the work stops there.

### B2. Remove the Tailwind addon

`addon:apply design-system` refuses a project whose record lists the conflicting `tailwind-shadcn`, so the
removal comes first. Work from an app-templates checkout `$AT` (`gh repo clone eSoul-cz/app-templates`,
`composer install`):

1. Show what the addon contributes to the variant: build the variant twice into scratch directories,
   `bin/templates build <variant> <dir> --no-default-addons` and the same with `--addon=tailwind-shadcn`,
   and compare them. The difference is the addon's files, merged JSON keys (packages, scripts) and
   inserted blocks.
2. In the project, remove exactly that: its files (the ones the project left unchanged; one the project
   edited goes to the person with the diff), its dependencies and scripts, `components.json`, the `cn()`
   helper, the Prettier and Vite Tailwind plugins, and every block between
   `@esoul-addon tailwind-shadcn` and `@esoul-addon-end tailwind-shadcn` with its two marker lines. A line
   that sits in the project's file outside the slot position (an import above the other imports) goes
   with its marker block. The `@esoul-slot` lines stay: the new addon inserts into the same slots.
3. The pages, layouts, components and the CSS entry the project wrote on Tailwind (they appear as
   `kept (differs)` in the addon report, and the `@theme` block with the `@utility` and `@apply` rules
   is the project's own token and style source) stay for B4: the person decides, and the design is the
   input. Only the directives that need the Tailwind package go from the entry (`@import 'tailwindcss'`,
   `@source`, `@custom-variant`, `@plugin`), so that the project still builds; unknown at-rules such as
   `@theme` pass through unprocessed. Name each kept file to the person with the reason.
4. Remove `tailwind-shadcn` from `addons` of `.esoul/template.json` and the layer `package/tailwind-shadcn`
   from `esoul-guidelines.json`, then run `esoul-guidelines sync`. Remove the vendored `shadcn-vue` skill
   (`npx skills remove shadcn-vue -y`, pinned in `skills-lock.json`) when the project has it; an Astro
   project usually does not.

Done when `grep -rn "@esoul-addon tailwind-shadcn"` finds nothing and the record and the guideline
layers no longer name the Tailwind addon. The project builds without Tailwind and its Tailwind classes
style nothing; the files kept in step 3 are what B4 rewrites.

### B3. Apply the design-system addon

Follow `esoul-project-update`, its take-an-addon flow (`references/addon.md`), with the addon name
`design-system`; it owns the 3-way merge, the report groups and the commit shape. The record then holds
`{"name": "design-system"}` in place of `{"name": "tailwind-shadcn"}`, `esoul-guidelines.json` lists
`package/design-system`, and `esoul-guidelines sync` has rendered it into `docs/project_guidelines/`.

Done when `.esoul/template.json` lists `design-system` and not `tailwind-shadcn`, `esoul-guidelines check`
exits 0, and `docs/design-system/` holds `README.md`, `tokens.md` and `components.md`. What the person
should expect until B4 rewrites the CSS entry: Storybook and `pnpm run test:a11y` load the project's old
entry, so the stories are unstyled and the keyboard and axe specs fail; the pages keep their Tailwind
classes unstyled; `eslint` and `stylelint` report the unmigrated files. None of that is a defect of the
addon. After the apply: an Astro project runs `pnpm update astro` when it is older than 7.4.9 (the
addon's steps say so), formats the copied files with its own Prettier configuration in one commit
(they are project code like any other file: no ignore entry, no override), and adds `src/components/ui/**/*.test.ts`
to the `include` of its Vitest configuration when that lists only its own folders.

### B4. Carry out the page migration

1. Read the migration section of `docs/design-system/README.md`: the ordered steps that rewrite the CSS entry onto `./design-system/layers.css`, then `./tokens.css`. A step that removes what B2
   already removed is done.
2. Run the steps in the order given, one commit per step. A step the project cannot take yet goes to the
   person with its reason, and the README records it as deferred.
3. For every page or component that used shadcn-vue or Tailwind classes, list the existing component in
   `docs/design-system/components.md` with the design-system component or own component that replaces it. Where the project has its own component beside a kit component that the design shows as one (a pair such as its own card and the kit's card), list each pair, edit the kit component to the design ([build.md](build.md) §3), move the project's usages onto it and remove the duplicate. Then rebuild
   each page through [build.md](build.md). A single-use layout wrapper (a component that only arranges
   its children for one page, or Tailwind flex, grid and spacing classes) becomes markup with the layout
   classes (`app-stack`, `app-cluster`, `app-grid`, `app-center`, `app-sidebar`) and utilities in the
   page, and gets no component or map row; a structure repeated on several pages with different content
   becomes a light component ([build.md](build.md) §2, When a structure becomes a component). A component that the rebuild keeps or adds is one folder `ui/<Name>/` with its CSS in `<Name>.css` and no `<style>` block ([build.md](build.md) §3, Own component); its stories follow the project's recorded answer under the component map, asked once ([build.md](build.md) §4). A project without a Pencil design takes the neutral token values of the addon and still builds through that reference.
4. Run `stylelint`, `eslint`, `tsc` (`astro check` in Astro) and `storybook:build`, and the project's own
   tests.

Done when every migration step is applied or recorded as deferred with the person's agreement, no
Tailwind or shadcn-vue import remains in a migrated file (search for both), the commands of step 4 pass,
and the pull request lists applied and deferred steps for the person's review.

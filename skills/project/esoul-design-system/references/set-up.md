# Set up a project

Take the addon `design-system` into a project, then carry out the migration its docs describe. An
addon only adds, so the removal of Tailwind and shadcn-vue is the migration, done here.

## 1. Preconditions

1. `.esoul/template.json` holds the variant and a `commit`; otherwise `esoul-project-update`
   adopts the project first (its `references/adopt.md`) and the template update runs before an
   addon.
2. The addon exists for the variant (`addons/design-system` of `eSoul-cz/app-templates`, parts
   `core`, `vue` for the Inertia/Vue Laravel variants and LSR, `astro` for the Astro variants).
   Filament panels keep Tailwind and stay out of the migration.
3. The guideline layer `package/design-system` is released, the kit is published, and the registry
   token works for `pnpm install` (`tools.md` › Design system names the registry, the token and
   CI). Check with the project's package manager (`pnpm view @esoul-cz/ui version`).

Done when the variant, the recorded commit, the released layer and the kit version are known, or
the missing item is named to the person and the work stops there.

## 2. Apply the addon

Follow `esoul-project-update`, its take-an-addon flow (`references/addon.md`), with the addon name
`design-system`. The flow owns the branch, the 3-way merge, the record in `.esoul/template.json`
and the commit shape.

Done when `.esoul/template.json` lists the addon, `esoul-guidelines.json` lists the layer
`package/design-system`, `esoul-guidelines sync` has rendered it into `docs/project_guidelines/`,
and `docs/design-system/` holds `README.md`, `tokens.md` and `components.md`.

## 3. Carry out the migration

1. Read the migration section of `docs/design-system/README.md`: the ordered steps that remove
   Tailwind, shadcn-vue, `components.json`, the `cn()` helper and the `@theme` block, and rewrite
   the CSS entry onto `@esoul-cz/ui/css/layers.css`, `contract.css` and `tokens.css`.
2. Run the steps in the order given, one commit per step. A step the project cannot take yet goes
   to the person with its reason, and the README records it as deferred.
3. For every page or component that used shadcn-vue or Tailwind classes, list the existing
   component in `docs/design-system/components.md` with the kit component or composite that
   replaces it; then rebuild each through [build.md](build.md). A project without a Pencil design
   takes the kit's neutral token values from the addon and still builds through that reference.
4. Run `stylelint`, `eslint`, `tsc` (`astro check` in Astro) and `storybook:build`, and the
   project's own tests.

Done when every migration step is applied or recorded as deferred with the person's agreement,
no Tailwind or shadcn-vue import remains in a migrated file (search for both), the commands of step
4 pass, and the pull request lists applied and deferred steps for the person's review.

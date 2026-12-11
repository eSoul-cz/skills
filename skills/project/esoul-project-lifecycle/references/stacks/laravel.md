# Stack profile: Laravel

Laravel application with a CQRS core. The rules live in the guideline layer `framework/laravel`
(`architecture.md`, `cqrs.md`, `requests-and-validation.md`, `frontend.md`, `tools.md`,
`testing.md`, `deployment.md`) plus the package layers the project selects (`package/laravel-inertia`,
`package/inertia-vue` or, in an existing React project, `package/laravel-inertia-react`, `package/filament`,
`package/mutation-testing`, `package/test-evidence`, the styling layer `package/design-system` (the default `design-system` addon) or `package/tailwind-shadcn` (the opt-in `tailwind-shadcn` addon; one styling layer only, and `package/laravel-inertia-react` is its own styling system that takes neither), and the engine layer `package/mariadb` or `package/postgres`),
rendered into the project's `docs/project_guidelines/`. This profile holds only what bootstrap,
handover and the pitfalls add. Shops built on Lunar use [lunar.md](lunar.md).

## When this profile applies

- `composer.json` requires `laravel/framework`; usually also `esoul-cz/laravel-cqrs` and
  `inertiajs/inertia-laravel`.
- `artisan`, `phpstan.neon`, `pint.json` at the root; `resources/js` with the project's Inertia
  frontend: Vue; React only in a project that already uses it.
- Admin either custom Inertia screens or Filament.
- Process tier is almost always `full`. A Laravel/Filament backend that only feeds a static site
  (headless CMS for Astro `C-headless`) may run `light` if it has no domain logic beyond content.

## Bootstrap specifics

On top of the root files and the docs tree ([bootstrap.md](../bootstrap.md)):

1. Start from the published template variant closest to the project (`laravel-inertia`,
   `laravel-inertia-filament`, `laravel-filament`, `laravel-cms`) with `composer create-project
   esoul-cz/template-<variant>:dev-main <dir>` ([bootstrap.md](../bootstrap.md) step 2 and the
   adoption checklist; [root-files.md](../root-files.md) for reading a `template-<variant>`
   repository). It carries
   the skeleton, the composer and pnpm scripts, Docker, the `Jenkinsfile` on the shared libraries
   and the schema identifier test; do not rebuild them by hand. Versions are the `Versions` table
   of `tools.md`, the one place to change them.
2. `esoul-guidelines init` detects `laravel/framework` and the packages above, and the engine layer
   from `DB_CONNECTION` in `.env.example` (every Laravel variant ships `package/mariadb`); confirm the layers
   and add `package/mutation-testing` or `package/test-evidence` when the project uses them
   (skill `esoul-guidelines`). The `post-update-cmd` entry runs `esoul-guidelines sync`
   after `boost:update`.
3. Agent context:
   - **Laravel Boost** (`laravel/boost`): `php artisan boost:install`; the generated
     `<laravel-boost-guidelines>` block in `AGENTS.md` stays untouched (`tools.md › Laravel Boost`).
   - Vendored skills in `.agents/skills/` with `.claude/skills/<name>` committed symlinks, pinned
     in `skills-lock.json`, added only with
     `npx skills add <owner/repo> --skill <name> --agent claude-code codex --yes` (the pinned form is in the README).
     Typical set: the Boost-managed `laravel-best-practices`, `wayfinder-development`,
     `inertia-vue-development` (`inertia-react-development` in an existing React project), `tailwindcss-development` (only with `tailwind-shadcn`),
     `testing-best-practices`. The eSoul skills come from `npx @esoul-cz/skills project init`
     (layers `core`, `dev`, `upstream-core`, including `esoul-docs`); add `gitmoji-commit` with
     `npx @esoul-cz/skills install helpers`.
   - MCP: Laravel Boost, Pencil (`.pen` design only through MCP), `codegraph` when the repository
     is indexed.
4. The `Jenkinsfile` is already one call of `laravelPipeline` (skill `esoul-jenkins-libraries`):
   set `image` ([bootstrap.md](../bootstrap.md#adopt-the-template)) and add `stack: '<komodo
   stack>'` only once the manifest exists; without `stack` nothing is deployed, and the pipeline
   sets the LFS checkout variable itself. PHPStan on an empty `app/` is in `tools.md` › Known
   pitfalls.
5. Lock files: the template ships none. Run `composer install` and `pnpm install` once and
   commit `composer.lock` and `pnpm-lock.yaml` before the first Docker build, which fails without
   them (the same step as in [lsr.md](lsr.md)).

## Addons

Optional template capabilities, taken with `addon:apply` ([bootstrap.md](../bootstrap.md) step 2; later: `esoul-project-update` › `references/addon.md`). The source of truth is `addons/` of app-templates (README › Addons).

| Addon | Variants | Adds |
|---|---|---|
| `pulse` | `laravel-inertia`, `laravel-filament`, `laravel-inertia-filament`, `laravel-cms` | Laravel Pulse: dashboard, `pulse:check` worker, `viewPulse` gate (a Filament page in the Filament variants) |
| `i18n` | `laravel-inertia`, `laravel-inertia-filament`, `laravel-lunar` | Internationalisation on the LSR text catalog (`lang/locales.json`, gettext domains `laravel` and `catalog`), designed in ADR-0007 of esoul-infrastructure; arrives with app-templates |
| `design-system` | `laravel-inertia`, `laravel-inertia-filament`, `laravel-lunar` | **Default**: the foundation CSS and the components, copied into the project; a new project has them already (token inventory, component map and stories by `esoul-design-system`). Conflicts with `tailwind-shadcn`; Filament panels keep Tailwind |
| `tailwind-shadcn` | `laravel-inertia`, `laravel-inertia-filament`, `laravel-lunar` | Opt-in: Tailwind 4 and shadcn-vue (`components.json`, `cn()`, `@theme`), the frontend of projects born before the addon and of new ones that still want it. Conflicts with `design-system`; a project moves to `design-system` by the migration of `esoul-design-system` › `references/set-up.md` |

`laravel-lunar` takes `i18n` and one styling addon (below) but not Pulse. The published template has `design-system` applied; `bin/templates build <variant> --addon=tailwind-shadcn` replaces it for a new project that wants Tailwind (`--no-default-addons` builds the neutral base). A CMS site takes Pulse's backend part here and its nginx part in the `astro-cms` root repository ([astro.md](astro.md)).

## Development handover checklist

Gate B4 is green only when all of these hold on `main`:

- [ ] Jenkins green on the empty scaffold, required check `Jenkins` in the ruleset; the checks
      are those of `tools.md` plus `esoul-guidelines check`.
- [ ] Architecture tests guard layer direction from the first commit
      (`tests/Unit/Architecture/LayerDependencyTest.php`), plus a detection test proving each
      rule fires; both are the named exceptions `testing.md` lists.
- [ ] The schema identifier test (`tests/Feature/Architecture/DatabaseIdentifierLengthTest.php`)
      is present with its detection test; it checks the limit of the engine layer (64 on MariaDB/MySQL,
      63 on PostgreSQL). New projects have it from the template; for an existing
      project copy it from `template-laravel-inertia` during a retrofit or audit.
- [ ] Frontend structure checks (`frontend:structure`, `frontend:inertia-page-paths`) with tests,
      where the project has an Inertia frontend.
- [ ] One reference module implemented end to end (command, query, handler, request, page, tests)
      that agents copy.
- [ ] Where the client calculates in workbooks: JSON fixtures in `tests/Fixtures/Workbooks/` and
      parity tests per calculation that `markTestIncomplete` with the slice and issue until the
      implementing agent fills them in (a `*ParityTest.php` per calculation with a shared assertion trait).
- [ ] Anonymized database dump or seeders available; agents never get a real dump by default.
- [ ] Project-specific guideline files written, the Boost block regenerated, `skills-lock.json`
      current.

## Typical ADR topics

- Application architecture, layers and CQRS (`esoul-cz/laravel-cqrs`); where state machines live.
- Database engine and decimal precision; the project's tier-1 flows list (`testing.md`).
- Money representation, currencies, VAT, rounding; exchange rates.
- Admin approach (Filament vs custom Inertia). The frontend framework is not a question: a new
  project uses Vue, as every template variant does; React stays only in a project that already
  uses it, so that eSoul projects keep one frontend stack.
- System of record and integration transport (ERP, idempotence, outbox), queue broker and
  process topology (queue workers, scheduler). Each external integration sits behind a port with
  two adapters, the real driver and a fake driver for tests (`esoul-workflow` ›
  references/design-principles.md).
- Authentication, roles and authorization; legal entity or tenant scope.
- Search, URLs and redirects, SEO head and SSR, page cache. A public part follows the guideline
  `public-website.md` and the AI-readiness slices (skill `esoul-quality-gates`).
- Imports and legacy migration (one-off vs repeatable), exports and file formats.
- Calculation parity with source workbooks; audit trail and change history.
- Deployment and runtime (Docker targets, Komodo stack, storage buckets).

## Pitfalls

The stack pitfalls are guideline rules: `docs/project_guidelines/tools.md` › Known pitfalls
(strict-mode migrations, PHPStan on an empty `app/`, Boost block), `architecture.md` › Migrations,
`deployment.md` (LFS and the Docker build context) and the Inertia `tools.md` (Wayfinder in CI).
Two are about project preparation and stay here:

- Project-local tasking skills drifting from `CONTEXT.md`: replace them with
  `## Tasking convention` in `CONTEXT.md`.
- A project that grew 40+ ADRs without an index table or `Implementation status`: retrofit adds
  both without renaming existing files.

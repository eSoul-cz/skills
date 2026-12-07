# Stack profile: Astro

Websites and small sites with a client admin. The rules live in the guideline layer
`framework/astro` (`architecture.md`, `content.md`, `frontend.md`, `seo.md`, `tools.md`,
`deployment.md`, `testing.md`), rendered into the project's `docs/project_guidelines/`; this
profile holds only what bootstrap, handover and the pitfalls add. Read the rendered guidelines of
the project, not a copy here.

## When this profile applies

`astro.config.*` and `astro` in `package.json`. Pick the archetype first (the table is in
`architecture.md › Archetypes`) and record it in `CONTEXT.md › ## Project profile`
(`Archetype:`) and in `docs/rozhodnuti.md` (or an ADR):

| Archetype | Template variant | Usual tier |
|---|---|---|
| `C-headless` (default) | `astro-cms-frontend` + `laravel-cms`, tied by the root template `astro-cms` | `light` for the site, the backend by its own profile |
| `A-static` | `astro-static` | `light` |
| `B-admin` (exception, ADR) | `astro-ssr` | `light`, escalate when the admin gains domain logic |

Forms always post to a backend (the CMS backend, a shared form service, or Astro Actions in
`B-admin`); a PHP micro-API next to the site is not a pattern.

## Bootstrap specifics

On top of the root files and the light-tier docs ([bootstrap.md](../bootstrap.md)):

1. Start from the published template variant of the archetype ([root-files.md](../root-files.md)
   explains how to read a `template-<variant>` repository). It carries the skeleton, the
   `Jenkinsfile` with the `Checks` stage and the `Guidelines` check, the Dockerfile and the
   Playwright setup; do not rebuild them by hand.
2. Layers: `general` and `framework/astro` (add `package/*` layers by hand if the site needs
   them; the styling layer comes with the addon: `package/design-system` with the default `design-system`, `package/tailwind-shadcn` with the opt-in `tailwind-shadcn`); light projects use the same layers as full ones.
3. Design pipeline: the Pencil `.pen` and client files in LFS; mockup bundle in
   `docs/design_pencil/mockup/` outside LFS, published through `esoul-mockup-authoring`. Tokens
   mirror the Pencil `DS – Foundations` variables (`frontend.md › Design tokens`).
4. Pre-launch protection and the launch switch follow `deployment.md › Preview protection`
   (basic auth from a manifest secret, `PUBLIC_NOINDEX`); the skill `esoul-website-launch`
   checks the switch.
5. Agent context: vendored skills in `.agents/skills/` pinned in `skills-lock.json`; the eSoul skills come from `npx @esoul-cz/skills project init`, third-party ones are added with
   `npx skills add <owner/repo> --skill <name> --agent claude-code codex --yes` (the pinned
   form is in the README of `eSoul-cz/skills`; seen: `astro` from `astrolicious/agent-skills`,
   `effect-ts` from `Effect-TS/skills`, `playwright-best-practices`); project-adapted copies are
   not in the lock and say so in `AGENTS.md`. MCP: `astro-docs`
   (`https://mcp.docs.astro.build/mcp`), Pencil for `.pen` (never read the file directly),
   `codegraph` when indexed.
6. Site-specific gates on top of the `Checks` stage (Lighthouse budgets, axe, link prefetch, the
   AI-readiness gate): skill `esoul-quality-gates`, all required before launch.

Mutation testing does not apply. For `B-admin`, server code (Effect services, Actions) gets unit
tests in the same `Checks` stage.

## Addons

Optional template capabilities, taken with `addon:apply` ([bootstrap.md](../bootstrap.md) step 2; later: `esoul-project-update` › `references/addon.md`). The source of truth is `addons/` of app-templates (README › Addons).

| Addon | Variants | Adds |
|---|---|---|
| `pulse` | `astro-cms` (root repository) | the `/pulse` nginx location for the CMS backend's Pulse; the backend takes the addon itself ([laravel.md](laravel.md)) |
| `design-system` | `astro-static`, `astro-cms-frontend` | **Default**: the foundation CSS and the components, copied into the project; a new site has them already (token inventory from the Pencil variables, component map and stories by `esoul-design-system`). Conflicts with `tailwind-shadcn` |
| `tailwind-shadcn` | `astro-static`, `astro-cms-frontend` | Opt-in: Tailwind 4 and the `@theme` tokens, for sites born before the addon and new ones that still want it. Conflicts with `design-system`; the migration to `design-system` is `esoul-design-system` › `references/set-up.md` |

The `astro-cms` root repository has no styling addon. `astro-ssr` is not in the table above: read its `defaultAddons` in `variants/astro-ssr.json` of app-templates.

## Development handover checklist

- [ ] Archetype, render mode, content-editing model and form handling recorded in
      `docs/rozhodnuti.md` (or ADRs when `full`).
- [ ] Jenkins `Checks` stage green on the scaffold (one route) including `esoul-guidelines check`,
      ruleset requires `Jenkins`.
- [ ] Tokens generated from Pencil; a lint or review rule bans arbitrary values (the local stylelint config; arbitrary Tailwind values with `tailwind-shadcn`).
- [ ] Playwright fixtures (console errors, viewports, hydration helper) and the SEO spec exist.
- [ ] `docs/plan.md` page/section table filled; `docs/sitemap-a-meta.md` has every route with
      title, description and 301s from the old site.
- [ ] Preview environment with noindex and basic auth; `docs/nasazeni.md` launch checklist started.
- [ ] `B-admin`: migrations, seeds and the editable-section registry in place with one section
      done end to end, the media library (tab `Média` and the picker) with one image field using
      it, and the tab `Dokumentace` rendering `docs/admin/*.md` with both guides started.
      `C-headless`: the Zod export contract and a fixture export committed.

## Typical ADR topics

- Archetype and render mode / adapter (static, SSR Node).
- Content-editing model: git-edited data, admin with SQLite, headless CMS export.
- Contact form and anti-spam handling (honeypot, rate limit, reCAPTCHA, SMTP fallback), personal
  data retention; which backend receives the forms.
- Motion stack (Motion only, no `framer-motion`, reduced motion), fonts and licences, images.
- Hosting, preview and launch switch; i18n; redesign branch strategy.
- `C-headless`: export contract and publish flow; ownership of system ADRs in the umbrella repo.

## Pitfalls

The stack pitfalls are guideline rules: `docs/project_guidelines/tools.md` (the `Checks` stage,
Playwright, versions), `frontend.md` (no arbitrary values), `deployment.md` (Docker build,
reverse proxy headers) and `public-website.md` (launch). Two are about project preparation and
stay here:

- `docs/` git-ignored as "local only": client content, design and decisions must be tracked
  (assets in LFS).
- A mockup bundle containing LFS pointers, or `.pen` exports read as files instead of through
  the Pencil MCP.

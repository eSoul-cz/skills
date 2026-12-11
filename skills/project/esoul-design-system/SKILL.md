---
name: esoul-design-system
description: "Use to build or change an eSoul frontend from a Pencil design on the project's own copy of the `design-system` addon: set up a project (a new one, or the migration from `tailwind-shadcn`), read the design into the token inventory, `tokens.css` and component map, build pages, edit components, add own components and stories, hand over for review, run the drift check; kit fixes come through `esoul-project-update`. Needs the guideline layer `package/design-system` and the Pencil MCP. Not for static review bundles (esoul-mockup-authoring) or for designing in Pencil."
compatibility: The Pencil MCP server with the desktop app open on the project's `.pen` file for reading the design; Node.js and the project's package manager for the checks; Playwright with a browser for the screenshots and for `test:a11y`, both local (the one esoul-uat and esoul-quality-gates install in ~/.cache/esoul-uat serves).
---

# eSoul design system

The route from a Pencil design to code on the components of the `design-system` addon, which the
project **owns**: the foundation and every component are copied into it (by the template build or
`addon:apply design-system`) and edited there freely, as with shadcn. The agent **reads** the design
through the Pencil MCP, **writes** the tokens, edits the components, adds own components by
hand (and their stories when the project opts in), and a person **reviews**. Nothing is exported or synced; the design and the code meet only through the token
inventory and the component map in `docs/design-system/`.

The rules live in the guideline layer `package/design-system` (`esoul-cz/guidelines` 0.10.0 or later;
ADR-0009, accepted 2026-12-11, decides it), rendered into the project's
`docs/project_guidelines/`. This skill holds the order of work and what counts as done, and points
to the rule: read the section a branch names before you start it.

| Branch | Read first (`docs/project_guidelines/`) |
|---|---|
| set-up | `tools.md` › Design system (migration: also the layer `package/tailwind-shadcn`) |
| read the design | `frontend.md` › Design tokens, › CSS architecture, › Design to component map |
| build | `frontend.md` › Design system (› Project interactive components), › CSS architecture, › Pages and components, › Browser support, › Design-system exceptions; `testing.md` › Design-system tests |
| review hand-over | `testing.md` › Design-system tests; `frontend.md` › Design-system exceptions |
| drift check | `frontend.md` › Design tokens, › Design to component map |

## Always

- Read the `.pen` through the Pencil MCP only, and leave the design unchanged: designing is the
  design step of `esoul-project-lifecycle`.
- Import components only from the project's design-system entry (`tools.md` › Design system names
  it); the components are project code, so a page still imports from the entry and never from a
  component file. `reka-ui` is an ordinary dependency: a project widget of its own may build on it
  (`frontend.md` › Project interactive components).
- The kit is the baseline the project reshapes: where the design has its own version of a kit
  component, edit the kit component to the design and remove the project's duplicate; own components
  only for what the kit lacks ([references/build.md](references/build.md) §3). A page writes its own HTML
  with the layout classes (`app-stack`, `app-cluster`, `app-grid`, `app-center`, `app-sidebar`), the
  utilities and the components; a structure becomes a component only at the threshold of
  [references/build.md](references/build.md) §2. Inside the design system a `style` attribute
  may set custom properties only; elsewhere there is no `style` attribute. Where the code and
  the design differ, the design wins ([references/drift-check.md](references/drift-check.md)).
- A design-system component is one folder `ui/<Name>/` (in Astro stacks `src/components/ui/<Name>/`):
  `<Name>.astro` and/or `<Name>.vue`, `<Name>.css`, and the stories `<Name>.astro.stories.ts` and/or
  `<Name>.vue.stories.ts` (the template's components have them; an own component only when the
  project opted in, [references/build.md](references/build.md) §4). Its CSS is the file `<Name>.css`, modelled on the kit's `AppButton.css`
  (everything in `@layer components`, every selector rooted at `.app-<name>`), imported by the component;
  it has no `<style>` block and no `:global()` ([references/build.md](references/build.md) §3).
- Keep the three documents of `docs/design-system/` true: `README.md` (how-to, from the addon),
  `tokens.md` (token inventory), `components.md` (component map). A later branch compares against
  them, so a change of tokens or components lands in them in the same commit.
- Consult `modern-web-guidance` when it is available (a third-party skill installed at user level, not
  per project: `esoul-skills install upstream-picks:frontend`), for native elements and CSS features,
  before writing markup or CSS that a native element or a modern CSS feature could carry. Its advice
  yields to `frontend.md` › Browser support: the Baseline Widely rule wins over a newer feature it
  suggests that the project's polyfill loader does not cover.
- A project has one styling addon: `design-system` (layer `package/design-system`, the default of the
  templates) or `tailwind-shadcn` (layer `package/tailwind-shadcn`, opt-in). This skill serves the copied components; a
  project on `tailwind-shadcn` follows its own layer and the third-party `shadcn-vue` skill, which is
  installed only for such projects, and meets this skill only for the migration (set-up).
- Branch, checks, commits and the pull request follow `esoul-workflow`; the person approves and
  merges.

## Pick the branch

Read the state first: `.esoul/template.json` and `esoul-guidelines.json` for the addon and its layer
(`design-system` or `tailwind-shadcn`), the addon's files (`<js-root>/design-system/`, or `src/components/ui/` in Astro), `docs/design-system/`, and whether
the Pencil MCP connects (`get_app_state`).

| Situation | Branch | Reference |
|---|---|---|
| The layer, the addon's files or `docs/design-system/` is missing, or the project is on `tailwind-shadcn` and moves to the design-system addon | set-up | [references/set-up.md](references/set-up.md) |
| No token inventory or component map yet, or a new design to take in | read the design | [references/read-the-design.md](references/read-the-design.md) |
| Inventory and map exist; screens or components to implement | build | [references/build.md](references/build.md) |
| Built work waits for a person | review hand-over | [references/review-handover.md](references/review-handover.md) |
| The design changed after the inventory was written | drift check | [references/drift-check.md](references/drift-check.md) |
| A fix or a new component of the addon reached the template | kit updates | not a branch of this skill: `esoul-project-update` applies the template's changelog entries (3-way merge against the commit in `.esoul/template.json`); a project may decline an entry with a reason |

A new project runs them in this order: set-up, read the design, build, review hand-over. A design
change runs the drift check, then read the design and build for what the person ticked, then the
hand-over again.

Done when the branch is chosen and named to the user with the state that led to it. A guideline
layer or template release that is not yet available stops the work: report which one.

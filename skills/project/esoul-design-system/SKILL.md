---
name: esoul-design-system
description: "Use to build or change an eSoul frontend from a Pencil design on the `@esoul-cz/ui` kit: set up a project (a new project that has the kit, or the migration from the `tailwind-shadcn` addon), read the design into the token inventory, `tokens.css` and component map, build pages, composites and stories, hand over for review, run the drift check after a design change. Needs the guideline layer `package/design-system` and the Pencil MCP. Not for static review bundles (esoul-mockup-authoring) or for designing in Pencil."
compatibility: The Pencil MCP server with the desktop app open on the project's `.pen` file for reading the design; Node.js and the project's package manager for the checks; Playwright with a browser for the screenshots (the one esoul-uat and esoul-quality-gates install in ~/.cache/esoul-uat serves).
---

# eSoul design system

The route from a Pencil design to code on the kit `@esoul-cz/ui`: the agent **reads** the design
through the Pencil MCP, **writes** the tokens, composites and stories by hand, and a person
**reviews**. Nothing is exported or synced; the design and the code meet only through the token
inventory and the component map in `docs/design-system/`.

The rules live in the guideline layer `package/design-system`, rendered into the project's
`docs/project_guidelines/`. This skill holds the order of work and what counts as done, and points
to the rule: read the section a branch names before you start it.

| Branch | Read first (`docs/project_guidelines/`) |
|---|---|
| set-up | `tools.md` › Design system (migration: also the layer `package/tailwind-shadcn`) |
| read the design | `frontend.md` › Design tokens, › CSS architecture, › Design to component map |
| build | `frontend.md` › Design system (› Project interactive components), › CSS architecture, › Pages from components, › Browser support, › Design-system exceptions; `testing.md` › Design-system tests |
| review hand-over | `testing.md` › Design-system tests; `frontend.md` › Design-system exceptions |
| drift check | `frontend.md` › Design tokens, › Design to component map |

## Always

- Read the `.pen` through the Pencil MCP only, and leave the design unchanged: designing is the
  design step of `esoul-project-lifecycle`.
- Name only the kit's public entry points (`tools.md` › Design system lists them); `reka-ui` and the
  kit's internals stay private to the kit.
- Keep the three documents of `docs/design-system/` true: `README.md` (how-to, from the addon),
  `tokens.md` (token inventory), `components.md` (component map). A later branch compares against
  them, so a change of tokens or components lands in them in the same commit.
- Consult `modern-web-guidance` when it is installed (an opt-in third-party skill, offered by
  `esoul-skills project init` to projects on this layer), for native elements and CSS features,
  before writing markup or CSS that a native element or a modern CSS feature could carry. Its advice
  yields to `frontend.md` › Browser support: the Baseline Widely rule wins over a newer feature it
  suggests that the kit has no polyfill for.
- A project has one styling addon: `design-system` (layer `package/design-system`, the default of the
  templates) or `tailwind-shadcn` (layer `package/tailwind-shadcn`, opt-in). This skill serves the kit; a
  project on `tailwind-shadcn` follows its own layer and the third-party `shadcn-vue` skill, which is
  installed only for such projects, and meets this skill only for the migration (set-up).
- Branch, checks, commits and the pull request follow `esoul-workflow`; the person approves and
  merges.

## Pick the branch

Read the state first: `.esoul/template.json` and `esoul-guidelines.json` for the addon and its layer
(`design-system` or `tailwind-shadcn`), the kit in `package.json`, `docs/design-system/`, and whether
the Pencil MCP connects (`get_app_state`).

| Situation | Branch | Reference |
|---|---|---|
| The layer, the kit or `docs/design-system/` is missing, or the project is on `tailwind-shadcn` and moves to the kit | set-up | [references/set-up.md](references/set-up.md) |
| No token inventory or component map yet, or a new design to take in | read the design | [references/read-the-design.md](references/read-the-design.md) |
| Inventory and map exist; screens or components to implement | build | [references/build.md](references/build.md) |
| Built work waits for a person | review hand-over | [references/review-handover.md](references/review-handover.md) |
| The design changed after the inventory was written | drift check | [references/drift-check.md](references/drift-check.md) |

A new project runs them in this order: set-up, read the design, build, review hand-over. A design
change runs the drift check, then read the design and build for what the person ticked, then the
hand-over again.

Done when the branch is chosen and named to the user with the state that led to it. A guideline
layer, kit release or registry token that is not yet available stops the work: report which one.

# Read the design

From the Pencil design to the token inventory, `tokens.css` and the component map. The code is
written from what is read here; the `.pen` stays unchanged.

## 1. Connect

1. Call `get_app_state`: the open document, the selection and the documentation of `execute`. The
   open document is the project's `.pen` (`docs/design_pencil/<project>.pen`); open it in the app
   when another file is shown. `execute` reads the document active in the Pencil app whatever its
   `filePath` says, so confirm with `get_app_state` that the active editor is the project's `.pen`
   before reading. Call `read_skill` when Pencil's own design reference is needed.
   `get_style` and `browser` serve designing and page capture, and this branch uses neither.
2. When the MCP does not connect, say so and stop. Exported images under `docs/design_pencil/`
   compare but do not replace the read.

Done when the document is the project's `.pen` and the read operations of `execute` are known from
its documentation.

## 2. Read

Use the read operations that `get_app_state` documents. Take, with node names and IDs:

1. **Variables**: name, type, the value per theme axis (`mode`, `spacing`, others) and each alias.
2. **Components**: every reusable component with its variants and states. A design whose repeated
   elements are named frames rather than reusable components (`Pill …`, `Card N`) is mapped by
   name family: one family is one entry, with one example node ID.
3. **Frames**: every screen frame at 390 and 1440 px (screen codes such as `B1`), and the states
   the design shows as separate frames.
4. **Raw values**: every colour, space, radius, type and shadow value a frame uses without a
   variable.
5. **Notes**: canvas notes named "Poznámka — …" are binding specification; collect them for the
   build.
6. **Screenshots**: one per component and variant, and one per frame at each width, saved under
   `docs/design_pencil/exports/` (the design step's folder for exported images).

Done when every variable, component with its variants, and frame at both widths is in the working
notes with its node ID, each screenshot file exists, and the raw values are counted per property
(colour, space, radius, type, shadow).

## 3. Write the token inventory

`docs/design-system/tokens.md`, in the sections of the addon's skeleton. The first line is
`Design read: <date>, <what>` (the frames, components and variables read in this run; update it
every time the design is read). The sections:

- `## Primitives`, `## Semantic tokens` and `## Component tokens`: the tier is the section. Each has
  the table `| Token | Value (light / dark) | Design source | Change and reason |`.
- `## Deviations`: the table `| Deviation | Reason | Client approval |`.

A row says:

- **Token**: the role (`--surface-raised`), never the look (`--gray-50`); a primitive carries a
  scale name.
- **Value (light / dark)**: as it goes into `tokens.css`; a value on another theme axis (`spacing`,
  others) names the axis in the cell.
- **Design source**: the variable, or the frame, node and raw value.
- **Change and reason**: what was merged or adjusted, and why; empty only when the value is taken
  as designed.

How to fill it:

1. Name each token as the project's `tokens.css` names it, and give every token of that file a row. Read the file in the project's CSS root: it holds a neutral value for every token the components read.
2. Merge near-duplicates: values that no one tells apart in the design (`#1a1a1a` and `#1b1b1b`,
   15 px and 16 px spacing) become one token; record every source and the chosen value.
3. Sort what remains into the sections. A role the design needs and `tokens.css` lacks gets a
   project token and an entry in the hand-over as a candidate for the template's `tokens.css` (offered back to `eSoul-cz/app-templates`, [build.md](build.md) §3). A component token appears only where the design makes one component differ, and only for a token a component defines.
   A token the design does not set keeps its neutral value, and its row says "neutral, not in the design".
4. Derive what Pencil cannot hold (type scale `--step--1` … `--step-5`, shadows, the focus ring, z
   layers) from the frames; their design source reads `derived` with the reasoning.
5. Map theme axes: colour mode becomes `light-dark()` in the value, other axes become `[data-theme]`
   and `[data-density]` blocks.
6. A design that has no spacing scale: keep the kit's `--space-*` and record the in-between values
   as literals of the components that use them (in the `## Deviations` table, with the component);
   the person decides otherwise.

Done when every variable and every distinct raw value of the frames is a row, listed as merged
into one, or (a value between the steps of a design without a spacing scale, step 6) a literal recorded in
the `## Deviations` table; every token of `tokens.css` has a row, every change carries a reason, and the
`Design read:` line names this run.

## 4. Write `tokens.css`

The project's token file (`docs/design-system/README.md` names its path for the stack) is the one
token file: there is no separate kit file and no override file. Write the design's values into it
in place, in the order it already has (primitives, then semantic values that reference them, then
component tokens). Add the project's own tokens; remove no token that a component still reads.
`frontend.md` › CSS architecture decides the layer and the order.

Done when each inventory row has its declaration or declarations (one per theme axis: a token with a base
value and another in `[data-density]` or `[data-theme]` has two, and each value matches the row's
column for that axis) and each declaration belongs to one row (compare the two lists by token name), every
token the components read is still declared, and `stylelint` passes with `no-unknown-custom-properties`.

## 5. Write the component map

`docs/design-system/components.md`, in the sections of the addon's skeleton: `## Component map` with
the table `| Pencil component › variant | Component | Props / variant | Status |`, and `## Deviations` (the table `| Component | What differs from the template | Reason | Client approval |`). One row per Pencil
component and variant:

- **Pencil component › variant**: name with the variant or state, and the node ID; for a name family (§2), the family and one example node ID.
- **Component** and **Props / variant**: the `App*` export and the prop or `data-*` variant that carries it, read from the design-system entry and from the components' stories where they have them (`<Name>.vue.stories.ts` or `<Name>.astro.stories.ts` in the component's folder `ui/<Name>/`; an own component has stories only when the project opted in, [build.md](build.md) §4; Astro: the `.astro` file). A native element
  that the foundation's base layer styles is named as that element.
- **Status**: `template` (the copy as the addon shipped it), `edited` (the copy changed; the reason in the Deviations table; [build.md](build.md) §3 decides where a change goes) or `own` (a project's component that is not from the template). Where the design has its own version of a kit component, the row names that kit component with status `edited`, never a second component beside it; `own` is for what the kit lacks.

The "Poznámka — …" notes that apply go into the row's variant cell.

A frame's **layout** is not a component. The stacks, rows, grids, centred columns and sidebar splits
of a Pencil frame (auto-layout direction, gap, alignment, wrapping, column counts) map to the layout
classes `app-stack`, `app-cluster`, `app-grid`, `app-center` and `app-sidebar` with their `data-*`
variants (the gap is the nearest `data-gap` step, a column count is `data-columns`), and general styling
of one element to a utility class. They get no row in the map; the build writes them in the page's
markup. A frame element gets a row only when it is a component of the design (§2) or a structure that
several frames reuse with different content ([build.md](build.md) §2, When a structure becomes a
component). A structure of one frame only stays in that page's HTML.

Done when every component and variant has one row with a status, every frame's elements trace to
rows or to layout classes, and each row that needs a change names the variant or slot and its design source.

Commit the inventory, `tokens.css` and the component map as commits of their own, so the person
can review names and tiers before components follow.

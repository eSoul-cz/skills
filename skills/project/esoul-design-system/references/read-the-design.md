# Read the design

From the Pencil design to the token inventory, `tokens.css` and the component map. The code is
written from what is read here; the `.pen` stays unchanged.

## 1. Connect

1. Call `get_app_state`: the open document, the selection and the documentation of `execute`. The
   open document is the project's `.pen` (`docs/design_pencil/<project>.pen`); open it in the app
   when another file is shown. Call `read_skill` when Pencil's own design reference is needed.
   `get_style` and `browser` serve designing and page capture, and this branch uses neither.
2. When the MCP does not connect, say so and stop. Exported images under `docs/design_pencil/`
   compare but do not replace the read.

Done when the document is the project's `.pen` and the read operations of `execute` are known from
its documentation.

## 2. Read

Use the read operations that `get_app_state` documents. Take, with node names and IDs:

1. **Variables**: name, type, the value per theme axis (`mode`, `spacing`, others) and each alias.
2. **Components**: every reusable component with its variants and states.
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

`docs/design-system/tokens.md`, one row per token, in the tables of the addon's skeleton, each row
with:

- **Name**: the role (`--surface-raised`), never the look (`--gray-50`); a primitive carries a
  scale name.
- **Tier**: primitive (palette, scales), semantic, or component.
- **Value**: per theme axis, as it goes into `tokens.css`.
- **Design source**: the variable, or the frame, node and raw value.
- **Change**: what was merged or adjusted, and the reason.

How to fill it:

1. Name each semantic token as `@esoul-cz/ui/css/contract.css` names it, and give every token of
   that file a value. Read the file from the installed package.
2. Merge near-duplicates: values that no one tells apart in the design (`#1a1a1a` and `#1b1b1b`,
   15 px and 16 px spacing) become one token; record every source and the chosen value.
3. Sort what remains into tiers. A role the design needs and `contract.css` lacks gets a project
   semantic name and an entry in the hand-over as a candidate for the kit's contract. A component
   token appears only where the design makes one component differ, and only for a token the kit
   defines.
4. Derive what Pencil cannot hold (type scale `--step--1` … `--step-5`, shadows, the focus ring, z
   layers) from the frames; their design source reads `derived` with the reasoning.
5. Map theme axes: colour mode becomes `light-dark()` in the value, other axes become `[data-theme]`
   and `[data-density]` blocks.

Done when every variable and every distinct raw value of the frames is a row or listed as merged
into one, every token of `contract.css` has a value, and every change carries a reason.

## 4. Write `tokens.css`

The project's token file (`docs/design-system/README.md` names its path for the stack), written
from the inventory in tier order: primitives, then semantic values that reference them, then
component tokens. `frontend.md` › CSS architecture decides the layer and the order.

Done when each inventory row has one declaration and each declaration one row (compare the two
lists), and `stylelint` passes with `no-unknown-custom-properties`.

## 5. Write the component map

`docs/design-system/components.md`: one row per Pencil component and variant:

- **Pencil**: component, variant or state, node ID.
- **Kit**: the `App*` export and the prop or `data-*` variant that carries it, read from the
  exports of `@esoul-cz/ui/vue` (or `@esoul-cz/ui/astro/<Name>.astro`) and from the kit stories
  the project's Storybook loads (`@esoul-cz/ui/stories/*`).
- **Status**: `kit` (exists), `kit-extend` (the kit needs a variant or slot; [build.md](build.md)
  decides), `composite` (a project composite of kit components), `native` (a native element
  styled through the kit's layers).
- **Notes**: the "Poznámka — …" text that applies.

Done when every component and variant has one row with a status, every frame's elements trace to
rows, and each `kit-extend` row names the variant or slot and its design source.

Commit the inventory, `tokens.css` and the component map as commits of their own, so the person
can review names and tiers before components follow.

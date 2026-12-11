# Drift check

The design changed after the inventory and the map were written, or the code no longer shows the
design. Compare the design with them by meaning, and give the person a checklist. The check edits no
token, component or story: the person decides, and the ticked items become a run of
[read-the-design.md](read-the-design.md) and [build.md](build.md).

## 1. Scope

1. Read the `Design read: <date>, <what>` line at the top of `docs/design-system/tokens.md`: it
   says what the inventory last read, and the reread starts there. Ask the person which frames,
   components or variables changed since; without an answer and without that line, the scope is
   the whole design.
2. Connect as [read-the-design.md](read-the-design.md) §1 describes.

Done when the scope is a list of frames, components and variables.

## 2. Reread

Read the scoped parts through the MCP as [read-the-design.md](read-the-design.md) §2 lists
(variables per theme axis, components and variants, frames at 390 and 1440 px, raw values, notes),
and take fresh screenshots of them. Read also what is new: a variable, component or frame the
inventory and the map do not list. For the page comparison of §3 read the frame of every built page at
390 and 1440 px as well (the layout only: auto-layout direction, gap, wrapping, column counts), also
where the frame is outside the scope.

Done when every scoped part is read again, every new part is listed and the layout of the frame of every built page is read.

## 3. Compare by meaning

Set what the design says now against `docs/design-system/tokens.md` and the component map of
`components.md`, row by row; the files and the screenshots are not the comparison:

- **Token rows**: the design source now against the recorded value. A recorded merge or change
  stands when its reason still holds; a changed source that dissolves the reason is a finding.
  Count a changed value that lands near an existing token as a merge candidate.
- **Map rows**: the variants and states of each component now against the row; a component's new
  variant is a finding; so is one that vanished.
- **Frames**: the elements of each changed frame against the map; an element without a row is a
  finding, unless it is layout (stacks, rows, grids: layout classes, [read-the-design.md](read-the-design.md) §5)
  or a structure of that one page.
- **Pages against their frames**: every built page, whether or not its frame changed, its layout against the
  frame it was built from: the layout classes and `data-*` it uses (`data-columns`, `data-gap`,
  `app-sidebar`, …) against the frame's auto-layout direction, gap, wrapping and column counts at 390 and
  1440 px. A page whose layout differs from the frame is drift even when the frame and the map did not
  change (a column count edited in the code); it is fixed towards the design in the page's markup.
- **Code against the design**: the token values and the look of the components against what the
  Pencil read shows now. A difference is drift, and it is fixed towards the design, not by changing
  the design to the code; the person confirms each fix in the review, and the inventory records it
  (the row's `Change and reason`, or a `## Deviations` row). A fix to a component's look goes into the `<Name>.css` of its folder `ui/<Name>/`, never into a `<style>` block.

Done when every row whose source was in scope is classified as `unchanged in meaning` or a finding.

## 4. Output the checklist

The checklist goes to the person in the conversation, and into the issue when the person asks
(`esoul-task-create`):

```markdown
## Drift check <date>

- [ ] Tokens to add: <name, value, design source>
- [ ] Tokens to change: <name: from → to, design source, effect on merged duplicates>
- [ ] Tokens to remove: <name, why no component reads it any more>
- [ ] Component variants or slots to add in the project's copy: <component, variant, design source>
- [ ] Own components to adjust: <component, what>
- [ ] Code drift to fix towards the design: <token or component, code now → design, design source>
- [ ] Deviations to approve: <frame, what differs, why>; each becomes a row of the `## Deviations`
      table
- [ ] Stories to re-screenshot: <story, width>
- Unchanged in meaning: <n> token rows, <n> map rows
```

Done when each finding is on one line of the checklist with its design source, and the counts of
rows read and rows unchanged add up to the rows in scope.

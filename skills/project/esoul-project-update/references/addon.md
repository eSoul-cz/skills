# Take an addon

For "add Pulse to the project", "take the `<name>` addon": add an optional capability of the template (ADR-0005, builder README › "Addons") to a project that already has `.esoul/template.json`. The command is `bin/templates addon:apply` of an app-templates checkout; this flow wraps it so the project is caught up first, the result is reviewed and one PR carries everything. A new project already carries the `defaultAddons` of its variant (`variants/<variant>.json`; the published templates are built with them, and `.esoul/template.json` lists them in `addons`), and takes the others right after `composer create-project` (`esoul-project-lifecycle` › `references/bootstrap.md`), not through this flow. The agent never merges.

`$AT` is an app-templates clone (`gh repo clone eSoul-cz/app-templates "$AT"`, then `composer install` in it), `$PROJECT` the project worktree, `$TMP` a temporary directory outside the project.

## 1. Preconditions

1. The worktree is clean and on an up-to-date default branch; an issue or task exists, or the small-administrative-work allowance of `SKILL.md` §1 step 2 applies. Branch by the branch rule of `docs/project_guidelines/workflow.md`: `feature/<issue-number>-add-<addon>-addon`.
2. Read `.esoul/template.json`:
   - missing or without `commit`: adopt it ([adopt.md](adopt.md)), then run the template update (`SKILL.md`) first; an adopted project takes addons only after its first template update;
   - `commit: null`: the same, the template update comes first;
   - `addons` already lists the addon: it is taken; the template update keeps it current (`SKILL.md`), there is nothing to take;
   - `addons` lists an addon that **conflicts** with the one asked for (`"conflicts": ["<other>"]` in `addons/<name>.json` of `$AT`; today `design-system` and `tailwind-shadcn`, a project has exactly one of them): `addon:apply` refuses it. Taking the other one means removing the recorded addon first; an addon only adds, so that is a migration, not a flag. For `tailwind-shadcn` to `design-system` it is the `esoul-design-system` skill, its set-up migration. Stop and tell the user.
3. Name the addon: an addon of app-templates is the name of `addons/<name>.json` in `$AT` (read its `description`, the declared `variants` and `steps`); a private or third-party one is the path or git URL the user gives. The project's variant must be among the declared ones; otherwise stop and tell the user which variants the addon declares. A site of several repositories (`astro-cms`) takes the addon in each repository whose variant the addon declares, one PR each.

Done when the addon, the variant it supports for this project and the branch are known.

## 2. Caught up?

`addon:apply` prints its "behind" warning and then applies anyway, so check the same condition first, with the recorded `commit`:

```bash
git -C "$AT" cat-file -e "<commit>^{commit}" && git -C "$AT" log --oneline "<commit>..HEAD" -- CHANGELOG.md
```

- **Commit unknown to `$AT`, or changelog commits listed:** offer the template update first and run it (`SKILL.md`, one commit per entry on this branch). When the user declines, go on and say so in the PR.
- **Nothing listed:** continue.

A missing slot is not checked here. The command refuses it before writing anything (step 3).

Done when the project is caught up, or the user chose to go on without the update.

## 3. Apply

Say which commands the command will run (builder README, "Applying": `composer update <added packages> -W`, `pnpm install`, `esoul-guidelines sync --no-interaction`), then run it in the project; `--no-install` (and running the printed commands later, or listing them as steps) when the user prefers it or the tool is missing:

```bash
(cd "$AT" && bin/templates addon:apply <addon> "$PROJECT")    # a project without vendor/bin/esoul-guidelines adds --guidelines-bin=<path>
```

- **Refused, naming a missing slot** (and the changelog entry that adds it): the project is unchanged and lacks that template change. Offer the template update, run it, and apply again. A slot still missing after the update was removed or moved by the project: tell the user. Adding the slot line back is a project customisation they decide, and the addon is not taken without it.
- **Refused for the variant or a missing `.esoul/template.json`:** stop (step 1).

Otherwise read its report, grouped as created, merged, appended, inserted, kept (differs) and skipped. Applying again changes nothing, so a failure halfway is repeated after fixing its cause.

1. **Kept (differs)**: each file or JSON path (`require.laravel/pulse`) where the project differs from what the addon wants stays as the project has it. Show the user each one with the project's value and the addon's, and ask whether the project keeps it or takes the addon's; change nothing without the answer. All of them go into the PR.
2. **Skipped, block exists**: the project already has the addon's block in that file; list them in the PR without action.
3. **A guideline source** the addon merged into `esoul-guidelines.json` (an external addon that is also a source): name it in the PR. A third-party source needs an ADR that names it (`esoul-project-lifecycle` audit reports it otherwise), and a rule it replaces is named in the PR (`esoul-guidelines` › Project exceptions).
4. **Steps**: follow each printed manual step that belongs in the repository (keys in `.env.example`, deployment documentation, the project's own config); migrations, secrets and deploy actions are not run: list them under Deploy notes with the person who owes them (`apply.md` › Migration notes).

5. **Declined groups**: when `.esoul/template.json` has a `declined` item with `files` (a group of an adoption, [adopt.md](adopt.md)) that lists a folder the addon writes into (`src/` for `design-system`), narrow it to the project's own subfolders and tell the user which group changed.

Done when every group of the report is accounted for and every step is done or listed.

## 4. Verify and open the PR

1. `git diff .esoul/template.json` shows the new `addons` item (`{name}` for an addon of app-templates, `{name, source, commit}` for an external one); `esoul-guidelines check` exits 0; the project's checks pass as `esoul-workflow` and `testing.md` define them.
2. Commits: the template update's commits (when step 2 ran them), then one commit `:sparkles: [addon] Add the <name> addon` (recommended format, the developer's standard applies) with the addon's files and the record; the regenerated `AGENTS.md`, `esoul-guidelines.lock` and `docs/project_guidelines/` from `sync` and the Composer and pnpm locks as their own mechanical commit.
3. One PR (repository template). It lists: the template update result when it ran (the lists of `SKILL.md` §6); the addon and what it adds (created, merged, appended, inserted files in one line each group); the **kept (differs)** files with the user's decision; the **manual steps** as a checklist; Deploy notes from the steps, or `none`; the issue link. Finish it with `esoul-review` (Path B). The human owner merges.

Done when the PR carries the report groups, the kept (differs) files with decisions, the manual steps and the issue link, and the record names the addon.

## Record an addon the project already has

For the template-update entry that moves code the project already has into an addon: before the split, every Tailwind and shadcn-vue project carried that frontend as plain template files, and the entry that creates the `tailwind-shadcn` addon asks it to "record the addon `tailwind-shadcn`". The project's code does not change; only the slot lines, the markers and the record do. The command is the same `addon:apply`, but it must find everything in place, so it adds nothing twice. `SKILL.md` step 4 sends the entry here; `$AT`, `$PROJECT` and `$TMP` are as above, and the commit is the entry's commit (`:arrow_up: [template] <entry title>`).

1. **Does the entry apply?** The project follows the addon's frontend: `components.json`, `tailwindcss` in `package.json` and the layer `package/tailwind-shadcn` in `esoul-guidelines.json` (or the Tailwind and shadcn-vue sections of the older `package/inertia-vue`, `framework/lsr` or `framework/astro` layers it renders). `addons` already listing the addon: nothing to do. `addons` listing the conflicting addon, or a project on the kit: `skipped` with that reason, and offer the title for `declined`.
2. **Slot lines.** Add each `@esoul-slot <name>` line the entry's delta adds ([apply.md](apply.md): the delta of the entry, from the two `template-<variant>` states) to the project's file, at the place the template puts it (builder README › Slots and markers: the file, the position and the comment syntax of each slot). A file the project made its own gets the line by hand; no other line of the file changes.
3. **Markers.** For each `insert/<slot>/<path>` block the addon would write, the project already holds those lines. Wrap them immediately before the slot line in `@esoul-addon tailwind-shadcn` and `@esoul-addon-end tailwind-shadcn` marker lines, with the slot line's indentation and comment opener (the same shape as a block the command writes). Lines the project edited stay inside the markers as the project has them; the apply finds the markers and inserts nothing. A block must end at the slot line, so a line the project keeps elsewhere moves to the slot (an `import` above the other imports goes below the last one; imports have no order) and a list on one line (`plugins: [tailwindcss()]`) becomes a list with one entry per line; nothing else of the file changes. Where a block's lines are scattered or removed, leave that slot without markers and tell the user: the apply would insert the template's block there, and the user decides to keep it or to take the project's lines out first.
4. **Apply.** `(cd "$AT" && bin/templates addon:apply tailwind-shadcn "$PROJECT" --no-install)`; `--no-install` because the packages are already there. Expected report: `created` and `inserted` empty; `kept (differs)` lists the project's versions of files and JSON paths (kept as they are, listed in the PR); `skipped, block exists` lists the wrapped blocks. A file under `created` or an insert means the project lacks that part of the addon: show each to the user and keep it only when they want it, otherwise delete it again and say in the PR that the project differs from the addon there. The command writes the addon into `addons` of `.esoul/template.json` and the layer into `esoul-guidelines.json`; `esoul-guidelines sync` regenerates `docs/project_guidelines/` (its own mechanical commit).
5. **Verify.** The record gains only the addon item and the guideline layer is the only other changed setting; `git diff -U0 --color-moved` on the project's code shows added slot and marker lines and no removed ones, except the lines moved to their slot and a list that became one entry per line (any other removed line is a change of the project's frontend: revert it); a second `addon:apply tailwind-shadcn` leaves the tree byte-identical; `esoul-guidelines check` exits 0; the project's checks pass. The PR says the entry changed no behaviour.

Done when the record lists the addon, the markers wrap every block the addon inserts, the diff of the project's code is slot and marker lines plus the lines moved to their slot, and every `kept (differs)` file is in the PR.

---
name: esoul-project-update
description: "Use to update an existing eSoul project: its eSoul setup (guidelines version and sources, `skills-lock.json`, retired skill names; references/setup.md), or a template-born project to the latest app-templates (applies the changelog entries since the commit in `.esoul/template.json`, also of its external addons, one commit each, in one PR; skips declined entries; adopts a project without the record), or to take a template addon, or record `tailwind-shadcn` for a Tailwind project (\"add Pulse to the project\"; references/addon.md). Not for new projects or retrofits (esoul-project-lifecycle)."
---

# eSoul project update

Three procedures, one skill. **Setup update:** the project's guidelines version, its guideline sources, `skills-lock.json` and the retired skill names in its files ([references/setup.md](references/setup.md)). **Template update:** the steps below. **Take an addon:** add a template addon to the project ([references/addon.md](references/addon.md)). A project that lags both updates takes the setup update first.

A project built from `eSoul-cz/app-templates` records `{variant, commit, declined}` in `.esoul/template.json`: the variant it follows, the last app-templates commit it has caught up with, and the changelog entries (or, after an adoption, groups of files: [references/adopt.md](references/adopt.md)) it deliberately never takes. The template has no versions or tags: the entries of `CHANGELOG.md` in `eSoul-cz/app-templates` (newest first, each with `Affects:` and `Migration:`) are the update interface, and `main` of `eSoul-cz/template-<variant>` is the latest template. This skill carries the project from the recorded commit to `main` in one reviewable PR and never overwrites what the project made its own. Template facts: the builder's README, "Publishing flow" and "Updating existing projects".

`.esoul/template.json` also lists the template addons the project took (`addons`: `{name}`, or `{name, source, commit}` for an external addon, ADR-0005 in `eSoul-cz/esoul-infrastructure`). An addon of app-templates is covered by `commit`; an external addon has its own `CHANGELOG.md` and its own recorded `commit`, which the template update moves too. An entry that names an addon applies only to a project that lists it. Addons can conflict (`"conflicts"` in the addon's manifest): a project has exactly one frontend styling addon, `design-system` or `tailwind-shadcn`, and `addon:apply` refuses the second ([references/addon.md](references/addon.md) step 1). The `defaultAddons` of a variant (`variants/<variant>.json`) are applied when the template is built, so a project born from a published template lists them in `addons` from the start; a project born before the split lists no addon for its Tailwind frontend until the entry that records `tailwind-shadcn` is applied.

Requires `esoul-workflow` (branch, checks, PR), `esoul-review` (finish the PR), authenticated `gh`, `git`, Node 22 for the helper. Commits follow the developer's own commit standard; the recommended Gitmoji format (used in the examples below) is written by `gitmoji-commit` when installed, otherwise by hand. `$SKILL_DIR` is this skill's directory. The agent never merges.

## 1. Preconditions

1. The worktree is clean and on an up-to-date default branch; the project has `AGENTS.md` and `docs/project_guidelines/`.
2. An issue or task for the update exists, or it is small administrative work without one: `CONTEXT.md › ## Tasking convention` records that allowance, or the user has said so in this conversation (otherwise ask; never assume). Name the branch by the branch rule of `docs/project_guidelines/workflow.md`: `chore/<issue-number>-update-template-<variant>`, and without an issue `chore/update-template-<variant>`.
3. Read `.esoul/template.json`:
   - missing, or present without `commit` (an old record with a `version` key): adopt it first ([references/adopt.md](references/adopt.md), a retrofit action of `esoul-project-lifecycle` done here only for the update), then continue with the commit it recorded;
   - `commit: null`: [references/adopt.md](references/adopt.md), "commit: null" replaces steps 3 to 5 with a per-file comparison;
   - `{variant, commit}`: continue; `declined` is optional and read in step 3.
   - `addons` is read in step 3 and step 4 (external addons); `changelog.mjs` stops with the reason on a malformed list: ask the user, and never edit the list to get past it.
4. The variant exists as `variants/<variant>.json` in app-templates `main`; otherwise stop and ask the user (renamed or split variant, as `astro-laravel-cms` was).

Done when the variant, the recorded commit and the branch name are known.

## 2. Fetch both states

Work in a temporary directory outside the project; nothing is vendored or cached, every run reads current state:

```bash
TMP=$(mktemp -d); PROJECT=$PWD; VARIANT=<variant>; COMMIT=<commit from .esoul/template.json>
AT=$TMP/app-templates; TV=$TMP/template-$VARIANT
gh repo clone eSoul-cz/app-templates "$AT" -- --filter=blob:none
gh repo clone eSoul-cz/template-$VARIANT "$TV" -- --filter=blob:none
git -C "$AT" cat-file -e "$COMMIT^{commit}"   # fails: the commit is mistyped or its history was rewritten; stop and ask the user
```

Done when both clones exist and `$COMMIT` resolves in `$AT`.

## 3. Select the entries

```bash
if git -C "$AT" cat-file -e "$COMMIT:CHANGELOG.md" 2>/dev/null; then git -C "$AT" show "$COMMIT:CHANGELOG.md" > "$TMP/base.md"; else : > "$TMP/base.md"; fi   # no changelog at that commit yet: every entry is new
node "$SKILL_DIR/scripts/changelog.mjs" select --head "$AT/CHANGELOG.md" --base "$TMP/base.md" \
  --variant "$VARIANT" --variant-file "$AT/variants/$VARIANT.json" --template "$PROJECT/.esoul/template.json" > "$TMP/selection.json"
```

The output lists `selected` entries oldest first, the `declined` ones with the project's reason, the `notApplicable` ones with their reason, and `order`: every added entry with its kind. Find each entry's commit with `git -C "$AT" log --reverse --format=%H -S"### <date>: <title>" -- CHANGELOG.md | head -1` (the heading line with its date: a bare `-S"<title>"` can match a later commit that only mentions the title), for every entry in `order` (the deltas need all of them). Selection is a superset: read each selected entry's `Affects:` and move the ones that do not touch this project to the not-applicable list, saying why.

Show the user the selected, declined and not-applicable titles with their reasons before the first commit. For a selected entry the project will never take, offer to add it to `declined` with a one-sentence reason (title without the date); it leaves the selection and goes into `declined` of the plan in step 5.

Then offer the trailing difference as one more entry, "unlisted changes" ([references/apply.md](references/apply.md), "Unlisted changes"): variant changes committed after the newest changelog entry. The user may take it like any entry or skip it; declining it is not recorded in `declined` (its title changes with every head).

The plan written in step 5 (`plan.json`) lists the entries to apply (selected and unlisted), oldest first; declined and not-applicable entries are not part of it.

An entry with ``Affects: addon `pulse` / …`` is selected only when `addons` lists that addon and is `notApplicable` with that reason otherwise; the layers it names never select it on their own.

Done when every changelog entry added after the recorded commit is in exactly one of `selected`, `declined` or `notApplicable`, and the trailing difference is empty or offered.

## 4. Apply, entry by entry

Follow [references/apply.md](references/apply.md): per entry, the template delta of that entry, a 3-way merge into the project, the entry's `Migration:` notes, one commit `:arrow_up: [template] <entry title>` (recommended format). Project customisations win every conflict, and each one is reported. An entry that raises the guidelines version runs `composer update esoul-cz/guidelines` and `esoul-guidelines sync` (ask before installing a tool; the installer's README names the routes).

An entry whose `Migration:` says to record an addon the project already has (the move of Tailwind and shadcn-vue into `tailwind-shadcn`) is not merged: it adds slot lines, wraps the project's own lines in the addon's markers and runs `addon:apply`, as [references/addon.md](references/addon.md) › Record an addon the project already has describes. Its diff is markers and the record only, and it comes before any later entry that names the addon. Step 3 judged the later entries with `Affects: addon …` before the record listed the addon, so they came out `notApplicable`: once the record commit is made, run the selection of step 3 again against the updated `.esoul/template.json`, and take the entries that are now selected (the ones after the record entry) in this run, in order. `record` (step 5) moves `commit` only after them, never past an addon entry that was not re-judged.

Every entry ends as `applied`, `skipped` (with the reason) or `conflict` (with the files). A `skipped` entry the project will never take is offered for `declined`. Nothing is dropped without a status.

External addons: for each `addons` item with a `source`, apply the entries of that repository's `CHANGELOG.md` since its recorded `commit` ([references/apply.md](references/apply.md), "External addons"). When `esoul-guidelines.json` has a `sources` item with the same `url`, run `esoul-guidelines update <source>` for it too, keep its output for the PR and reconcile as [references/setup.md](references/setup.md) §3 describes.

## 5. Record

Write the plan (`{base, head, entries:[{title, commit, status}], declined:[{title, reason, source?}], addons:[{name, base, head, entries}]}`; `entries` oldest first and without the entries declined in this run, `declined` only the titles declined in this run (`source` only on an external addon's entry, [apply.md](references/apply.md) › External addons), `head` = `git -C "$AT" rev-parse origin/HEAD`; `addons` one item per external addon with the same `base`, `head` and `entries` of its own changelog, omitted without one) and run:

```bash
node "$SKILL_DIR/scripts/changelog.mjs" record "$TMP/plan.json" --template "$PROJECT/.esoul/template.json"
```

It prints the `commit` and rewrites `.esoul/template.json` with it, the extended `declined` list and the new `commit` of each external addon (a four-space JSON file with a trailing newline). Commit the file as `:arrow_up: [template] Record app-templates <short sha>`. The record advances over the leading run of applied entries, for the template and for each addon alike, so a skipped or conflicting entry is offered again by the next run, together with everything after it; declined entries never hold it back.

Done when `.esoul/template.json` holds the printed `commit` (and the printed `commit` of each external addon), every declined title is in its `declined` list, and the commit list matches the `applied` statuses.

## 6. Verify and open the PR

Run the project's checks as `esoul-workflow` and the project's `testing.md` define them. Fill the repository's PR template (the checks, `No test:` and Deploy notes lines are its fields, `docs/project_guidelines/workflow.md` › Pull requests) and add:

- the applied entries (title and what changed in this project), the skipped ones with the reason, the conflicting ones with the files and the side kept (project), the declined ones (new ones marked) with their reason, the not-applicable ones as one line;
- per external addon, the same lists for its entries, and the guideline source updates with the changelog lines `esoul-guidelines update` printed;
- under Deploy notes, the notes assembled from the entries' `Migration:` lines (new variables, secrets, a migration that needs a backup), or `none`;
- the next step when entries remain: "the next run re-offers the listed entries".

Title: an English commit-style title of the result (guidelines `workflow.md`, Tasking), for example `:arrow_up: [template] Update to app-templates <short sha>` in the recommended format; link the issue. Then finish the PR with `esoul-review` (Path B). The human owner merges.

Done when the PR carries the applied, skipped, conflicting, declined and not-applicable lists and the issue link.

## Rules

- Template-owned generated files (`docs/project_guidelines/`, the `AGENTS.md` guidelines block, `esoul-guidelines.lock`, lock files) are regenerated by their tool, never merged by hand.
- Ask before running anything that installs software, deploys, or touches a remote other than the PR and the issue.
- Keep one intention per commit; an entry that finds the project already up to date makes no commit and counts as `applied`.

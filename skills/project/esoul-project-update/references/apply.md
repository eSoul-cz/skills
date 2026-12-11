# Apply one changelog entry

Setup, from `SKILL.md` step 2: `$AT` is the app-templates clone, `$TV` the `template-<variant>` clone, `$PROJECT` the project worktree, `$COMMIT` the commit recorded in `.esoul/template.json`. The entries are the `order` of the selection (oldest first; selected, declined and not-applicable entries alike), each with its commit `c_i`; `c_0` is `$COMMIT`.

## The delta of an entry

`template-<variant>` holds one commit per app-templates commit that changed the variant, its tree being the exact build and its body `Built from app-templates commit <sha>.` The state at a source commit is therefore the publish commit of the nearest source commit at or before it (a source commit that changed nothing in the variant has no publish commit):

```bash
state() { # <source sha> -> publish commit in $TV; empty when no earlier publish exists
  git -C "$AT" rev-list "$1" | while read -r s; do
    p=$(git -C "$TV" log main -1 --format=%H --fixed-strings --grep="Built from app-templates commit $s")
    [ -n "$p" ] && { echo "$p"; break; }
  done
}
```

The delta of entry `i` is `git -C "$TV" diff "$(state c_{i-1})" "$(state c_i)"`: the deltas of all entries, plus the unlisted changes below, add up to `base..main`, so no change reaches the project without an entry that names it. `state c_0` is the base tree. Both states equal: the entry changes no files (documentation or builder entry); only its `Migration:` applies. No publish commit at or before `c_0`: the project predates the published variant; use [adopt.md](adopt.md), "commit: null".

A `notApplicable` entry with a non-empty delta is shown to the user and treated as applicable; its `Affects:` was incomplete.

## Unlisted changes

The changelog promises an entry for every change, so the last entry's state normally equals the head. The check proves it: `$NEWEST` is the commit of the last entry in `order` (`$COMMIT` when no entry was added), `$HEAD` is `git -C "$AT" rev-parse origin/HEAD`.

```bash
git -C "$TV" diff --name-status -M "$(state "$NEWEST")" "$(state "$HEAD")" > "$TMP/delta.txt"
node "$SKILL_DIR/scripts/changelog.mjs" unlisted --commit "$HEAD" --delta "$TMP/delta.txt"
```

`{"entry": null}`: nothing is unlisted. Otherwise the entry (title `Unlisted changes up to <short sha>`, with the files it touches) is offered to the user and, when taken, applied like any entry with the delta `state NEWEST` to `state HEAD`; its commit in the plan is `$HEAD`. It has no `Migration:`: judge what the files need, and say in the PR that the template changed without a changelog entry so the app-templates maintainers can add one.

## Merge into the project

For every file in the delta (`git -C "$TV" diff --name-status -M <from> <to>`), `<from>` is the base side, `<to>` the template side, the project file is "ours":

| Delta | Action |
| --- | --- |
| Modified | `git show <from>:<path> > base`, `git show <to>:<path> > theirs`, then `git merge-file -p "$PROJECT/<path>" base theirs > merged`; write `merged` back. Exit status 0 clean, above 0 is the number of conflicts |
| Added | Absent in the project: copy it, unless it belongs to a component the project deleted (below). Present and identical: nothing. Present and different: a conflict (the project made its own) |
| Deleted | Project file equals the base: delete it. It differs: a conflict, keep it |
| Renamed | The old project file is "ours", the old template file the base, the new template file "theirs". The old project file equals the base: write the new template file to the new path and remove the old path. It differs from the base: not a conflict, a 3-way merge as for Modified (`git merge-file -p <old project file> base theirs`), the result written to the new path and the old path removed; only overlapping hunks conflict. The project lacks the old file (it deleted it, with its component): skip the new file as below. The new path already exists in the project: as Added. A rename that git reports as a delete and an add (too little in common) is judged as those two, so check the added file against the deleted one by name first |

**"Equals the base" is judged after formatting.** Where the project formats its files with its own Prettier configuration (below), the project file and the base are both formatted with it, on copies, before they are compared, for Deleted, Renamed and the identical case of Added alike: a file the project only reformatted is unchanged. The project file itself stays as it is until it is merged or replaced.

**An Added file of a component the project deleted is skipped.** A component is the files of one folder or of one basename (`ui/AppCard/AppCard.vue`, `AppCard.css`, `AppCard.vue.stories.ts`). When an Added file's siblings exist in the base state (at the same or at the old path of a rename) and are all absent in the project, the project deleted the component: do not copy the file, and name it in the commit body (`<path>: skipped, the project deleted <Name>`). A file whose siblings are Added by the same entry (a new component) is copied.

**The project's Prettier.** When the project formats its files with its own Prettier configuration that differs from the template's, or an entry says the copied files follow the project's Prettier, every hunk the project reformatted conflicts against an unformatted base. Before `git merge-file`, format the base and the template side with the project's configuration, through stdin with the project file's own path, so that Prettier picks the parser and the `overrides` patterns (`src/**/*.ts`) exactly as it does for the project file (`--config` alone does not carry the path, and a copy under `$TMP` matches no override):

```bash
mkdir -p "$TMP/fmt"
show() { # <side> <path>: the file at a template commit; an addon side is a state directory (External addons, step 2), read as it is
  if [ -d "$1" ]; then cat "$1/$2"; else git -C "$TV" show "$1:$2"; fi
}
fmt() ( # <side> <path>: that side formatted by the project's Prettier; fails when the read or Prettier fails
  set -o pipefail
  show "$1" "$2" | (cd "$PROJECT" && pnpm exec prettier --config <project config> --stdin-filepath "$PROJECT/$2")
)
if fmt "<from>" "<path>" > "$TMP/fmt/base" && fmt "<to>" "<path>" > "$TMP/fmt/theirs"; then
  git merge-file -p "$PROJECT/<path>" "$TMP/fmt/base" "$TMP/fmt/theirs" > merged
fi
```

When either side fails to format (a syntax error in the project's configuration, a file Prettier cannot parse), the redirect has left an empty or partial file: do not run `git merge-file` on it, which would hand back the project file as a clean result and drop the template's change. Treat the file as a conflict (the project side kept, the Prettier error named in the commit body). The project file is expected to be formatted already (that is what "the project formats its files with its own Prettier" means), so it is not formatted here: a project file that `prettier --check` would change is merged as it is, and a conflict on its unformatted lines is a real one for the person. Only the two sides are formatted; the project file stays as it is, and a file that Prettier does not format is merged as it is. Use the project's package manager for `prettier` when it is not `pnpm`. The same formatting, on copies, serves every comparison of "equals the base" above.

**Check the merged file against the template side, not only the exit status.** An exit 0 only says that no hunk overlapped. A change the project already applied by hand in another place (an import, a plugin entry, a config key) merges clean and lands twice. Diff the merged file with `theirs` (`git diff --no-index theirs merged`) and look at what the entry's delta added: a duplicate line (the same import or entry twice), or a second copy of the entry's change beside the project's own. Resolve such a hunk by keeping one copy, the project's, and say it in the commit body (`<path>: kept the project's existing <import|entry>, dropped the duplicate`).

**Declined `files` groups apply to deltas too.** A file of the delta that lies under a `files` path of a declined group ([adopt.md](adopt.md), step 4: a template sample such as `src/pages/index.astro` under a declined `src/`) is not merged, and a conflict on it does not make the entry a `conflict`. The files of a template addon the project took are merged although a group lists them.

**Sample data the project replaces is skipped.** A file the template ships as sample or example data for the project to replace (the font list `src/config/fonts.mjs`, sample pages, a placeholder image) is not merged when the project has its own version, even when no `files` group is declined: the project's content is the point of the file, and a merge only mixes the template's sample into it. The template carries no marker for such a file (the layer and addon manifests have none, and the files carry no comment), so recognise one the way a person does: the template's README, the layer or addon description, the entry's `Affects:` or `Migration:`, or the file itself calls it sample, example or placeholder data. When unsure, treat the file as code and merge it. Name each skipped file in the commit body as `<path>: skipped, the project's own data`; it does not make the entry a `conflict`. A project that still has the template's sample unchanged gets the new sample like any Modified file.

The variant root is the project root; a project that moved the file reports a conflict for it. Binary files and `.esoul/template.json` are not merged (`.esoul/template.json` is written in the record step). Skip generated files: `docs/project_guidelines/`, the guidelines block of `AGENTS.md`, `esoul-guidelines.lock` and lock files come from `esoul-guidelines sync` and the package manager after the manifest change.

**Moved or renamed files: the project's own imports.** An entry that moves or renames files (Renamed, or a delete and add of the same name in another folder) leaves the project's own code importing the old paths. For a move that was carried out (a conflict on the new path, with the old file kept, leaves the imports as they are until the person resolves it), in the same commit, `grep -rn` the project for each old path (the import specifier, with and without the extension, and the relative forms) in every file of the project, the files the merge touched included (a merge keeps a project import of the old path beside a template change elsewhere in the file), and rewrite an import only after resolving its specifier against the importing file (`./utils` in `src/b/` is not `src/a/utils.ts`), each to the new path; the template's own files already carry the new ones. The moved file's own relative imports are checked too: a project import added to it points at the old folder's neighbours, so after the move resolve each against the new path and rewrite its specifier to keep pointing at the same module (`./local` in `src/a/foo.ts` becomes `../a/local` in `src/b/foo.ts`). Name the rewritten files in the commit body. A reference you cannot rewrite with certainty (built from a variable, in a string) goes under the commit body as unfinished.

**Dependencies are added with the package manager.** A package the delta adds to `package.json` (or raises: a new range), whichever section it sits in, is not merged into `package.json` and the lock by hand. First compare the project with the base: a package the base lacks (a new dependency) is added when the project does not have it either (when the project already has it, compare its range with the template's: the same range stays, a different one, say `^7.0.0` against the template's `^6.0.0`, stays the project's and is recorded as a conflict like the changed range below, never installed as a downgrade; the same range in another section is a conflict too, the package stays where the project has it and the difference is named for the person, since a runtime package in `devDependencies` is missing from a production install); a package the base has and the project still has at the base's range is raised, in the section the project has it in (when the template raised it in another section, that is a conflict as above, and the option below follows the project's section, never the template's); take the template's package and range and run the project's package manager: `pnpm add -D <pkg>@<range>` (the option follows the section the package sits in: none for `dependencies`, `-D` for `devDependencies`, `-O` for `optionalDependencies`, `--save-peer` for `peerDependencies`; `npm install` (`--save-dev`, `--save-optional`, `--save-peer`) and `yarn add` (`-D`, `-O`, `-P`) likewise, so a package never moves to another section; `composer require [--dev] <pkg>:<constraint>` for `composer.json`). Where the project changed the range itself (base `^6.0.0`, project `^7.0.0`, template `^6.1.0`), or the base has the package and the project removed it, the project's choice stands: keep its range (or the absence), record it as a conflict (`<path>: <pkg> kept at the project's <range>, the template moved <base> to <range>`, or `<pkg> stays removed`) and name it for the person to decide; the package manager runs only for a change that is taken. Merge the rest of `package.json` (scripts, other keys) as any file; the lock file is the package manager's output, never merged.

Conflicts: keep the project side (`git merge-file --ours`) and write the project side clean, without markers, then check that every `@esoul-slot` line of the template file is still in it: a conflict that keeps the project side drops them, and a line that is gone makes `addon:apply` refuse; put it back as [adopt.md](adopt.md) step 3 of "`commit: null`" describes. Record each as `<path>: <what the template changed, what the project kept>`; the entry's status is then `conflict` (except as the next sentence says), its commit is still made, and a later run offers the entry again, merging cleanly whatever already landed. A conflict where the project keeps its side only for a comment or for formatting, while the entry's change (code, imports, values) is fully applied, does not make the entry a `conflict`: it is `applied`, and the commit body names the kept hunk (`<path>: kept the project's <comment|formatting> at <place>`). `conflict` stays for kept code; otherwise the record never advances past such an entry. When keeping the project side would break the entry's intent (the migration note needs the template's version), stop that entry, tell the user, and set `skipped` with the reason.

## Migration notes

Read the entry's `Migration:` before the commit and do each action that belongs in the repository: files to copy or edit by hand, commands (`php artisan migrate` is a deploy action: list it in the Deploy notes, do not run it), configuration keys to add to `.env.example` and the deployment documentation. An action that needs a decision of the owner, a secret, a remote system or an installed tool is not done: the entry is `skipped` with that reason, or `applied` with the action under Deploy notes when the repository part is complete.

A step that asks the person for a decision (`ask, record yes/no`) is not a reason to skip the entry. With the person present, ask with the `ask` form (one decision, what each answer gives and costs, a recommendation preselected), do the step as the answer says and record the answer where the step names (a line in a docs file, a config key). Without the person (an unattended run), the entry is `applied` when its files are complete, and the open question goes into the pull request's Deploy notes or hand-over with the default the step names; the step is done by a later run or by the person. Only a decision that the files themselves depend on makes the entry `skipped`.

Guidelines versions: an entry that renders a newer `esoul-cz/guidelines` (its title says "Render guidelines x.y.z") has the migration: raise the Composer constraint when the new version is another minor (on 0.x `^0.3` never reaches 0.4: `composer require --dev esoul-cz/guidelines:^<minor>`), else `composer update esoul-cz/guidelines`; then `esoul-guidelines sync`, then committing the changed `AGENTS.md`, `esoul-guidelines.lock` and `docs/project_guidelines/`. A project already on that version (the setup update of [setup.md](setup.md) ran first) needs nothing. Projects without Composer (the Astro variants) run the installer by one of the routes in the guidelines' `README.md`; ask before installing it.

## Commit

One commit per entry in the developer's commit standard (the recommended Gitmoji format when the developer has none; `gitmoji-commit` writes it when installed): subject `:arrow_up: [template] <entry title>`, body one line per conflict or unfinished migration action. The developer's subject length rule wins: when the subject is too long, shorten the title in the subject and put the full title as the first body line. Example, for the entry titled `Design system: one folder per component, its CSS in a file of its own, stories named after the component file` (over 72 characters): subject `:arrow_up: [template] Design system: one folder per component`, body starting with `Design system: one folder per component, its CSS in a file of its own, stories named after the component file`, then one line per conflict, skipped file, rewritten import or unfinished action. Stage only files this entry touched. An entry with nothing to change makes no commit. The regenerated guidelines and lock output of a "Render guidelines" entry is a second, mechanical commit of its own (`:arrow_up: [guidelines] Render guidelines <x.y.z>`), so the entry's commit stays reviewable and the PR stays within the size rule of `workflow.md` › Pull requests, which excludes mechanical commits.

## External addons

An `addons` item with a `source` is an external addon: a repository with `addon.json`, `layers/` and a `CHANGELOG.md` in the format of app-templates. It is carried after the template entries, so it meets the current variant. Repeat the steps below for each one; `$AT` needs `composer install` once.

```bash
AD=$TMP/addon-<name>; ACOMMIT=<commit of the addons item>
git clone <source> "$AD"                                  # runs with the developer's own git credentials
git -C "$AD" cat-file -e "$ACOMMIT^{commit}"              # fails: mistyped or rewritten history; stop and ask the user
```

An item without `commit` (a source that was not a git checkout), or a source that cannot be cloned, is not guessed: ask the user and leave the item as it is.

1. **Select** as `SKILL.md` step 3, with `git -C "$AD" show "$ACOMMIT:CHANGELOG.md"` as the base, `$AD/CHANGELOG.md` as the head, the same variant and `--template`, and `--source "<source>"` (the addon's `source` as recorded). A `declined` item is matched by source and title: with `--source` only the items carrying that `source` apply, without it only the items with none (the template's, so records from before addons stay valid). An addon entry titled like a declined template entry is therefore still offered; an entry the user declines here goes into the plan's `declined` with `"source": "<source>"`. The commit `a_i` of each entry comes from `git -C "$AD" log --reverse --format=%H -S"### <date>: <title>" -- CHANGELOG.md | head -1`; `a_0` is `$ACOMMIT`. Show the lists to the user as for the template.
2. **Delta.** The addon has no published build, so the delta of an entry is the difference the addon makes to the plain variant between two of its commits. Build each state on a copy of `$TV` (the variant at `main`, with its `.esoul/template.json`):

   ```bash
   astate() { # <addon commit> -> prints the directory: the variant with the addon at that commit applied
     git -C "$AD" checkout -q "$1"
     rm -rf "$TMP/state-$1"; cp -R "$TV" "$TMP/state-$1"; rm -rf "$TMP/state-$1/.git"
     (cd "$AT" && bin/templates addon:apply "$AD" "$TMP/state-$1" --no-install) >&2 && echo "$TMP/state-$1"
   }
   ```

   The delta of entry `i` is `diff -ruN "$(astate a_{i-1})" "$(astate a_i)"`, ignoring `.esoul/template.json`; keeping the same `$AD` path makes the `@addon` value equal in both states. `addon:apply` refusing a state (the addon does not declare the variant, a slot is missing) stops that addon: report the message and leave the item as it is.
3. **Merge, migration, commit** as for a template entry (the two state directories play the part of `<from>` and `<to>`), commit subject `:arrow_up: [addon <name>] <entry title>`. The addon's `steps` that the new entry changes go under Deploy notes.
4. **Unlisted changes** of the addon (its head after its newest entry) are offered the same way: the delta is `astate a_newest` to `astate` of `git -C "$AD" rev-parse origin/HEAD`.
5. **Record**: one item of the plan's `addons` per addon, `{name, base: $ACOMMIT, head, entries}` with the statuses of this addon's entries; `record` moves only the `commit` of that item.

When `esoul-guidelines.json` has a `sources` item whose `url` equals the addon's `source`, the addon is also a guideline source (ADR-0006): run `esoul-guidelines update <source>` after its entries and keep the printed changelog lines for the PR. The two pins stay independent.

## Statuses for `record`

| Status | When |
| --- | --- |
| `applied` | delta merged without keeping the project side (a kept comment or formatting hunk, named in the commit body, does not count; neither does a component file skipped because the project deleted the component), migration actions done or listed under Deploy notes, including a decision the person was not present to give; also when everything was already present |
| `conflict` | at least one file kept project code (anything beyond a comment or formatting); a file skipped as the project's own sample data, or under a declined `files` group, is skipped and not kept, so it does not count |
| `skipped` | the entry was not applied (a decision the files depend on, secret, tool, remote action, breaking project customisation); reason recorded |
| `not-applicable` | the entry does not touch the project (from the `notApplicable` list, empty delta) |

`plan.json` carries the entries to apply (selected and unlisted). Entries that do not concern the project and entries the project declined are left out of it; an entry declined in this run goes into the plan's `declined` list instead.

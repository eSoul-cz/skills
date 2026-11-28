# Take an addon

For "add Pulse to the project", "take the `<name>` addon": add an optional capability of the template (ADR-0005, builder README › "Addons") to a project that already has `.esoul/template.json`. The command is `bin/templates addon:apply` of an app-templates checkout; this flow wraps it so the project is caught up first, the result is reviewed and one PR carries everything. A new project takes addons right after `composer create-project` (`esoul-project-lifecycle` › `references/bootstrap.md`), not through this flow. The agent never merges.

`$AT` is an app-templates clone (`gh repo clone eSoul-cz/app-templates "$AT"`, then `composer install` in it), `$PROJECT` the project worktree, `$TMP` a temporary directory outside the project.

## 1. Preconditions

1. The worktree is clean and on an up-to-date default branch; an issue or task exists, or the small-administrative-work allowance of `SKILL.md` §1 step 2 applies. Branch by the branch rule of `docs/project_guidelines/workflow.md`: `feature/<issue-number>-add-<addon>-addon`.
2. Read `.esoul/template.json`:
   - missing or without `commit`: adopt it ([adopt.md](adopt.md)), then run the template update (`SKILL.md`) first; an adopted project takes addons only after its first template update;
   - `commit: null`: the same, the template update comes first;
   - `addons` already lists the addon: it is taken; the template update keeps it current (`SKILL.md`), there is nothing to take.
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

Done when every group of the report is accounted for and every step is done or listed.

## 4. Verify and open the PR

1. `git diff .esoul/template.json` shows the new `addons` item (`{name}` for an addon of app-templates, `{name, source, commit}` for an external one); `esoul-guidelines check` exits 0; the project's checks pass as `esoul-workflow` and `testing.md` define them.
2. Commits: the template update's commits (when step 2 ran them), then one commit `:sparkles: [addon] Add the <name> addon` (recommended format, the developer's standard applies) with the addon's files and the record; the regenerated `AGENTS.md`, `esoul-guidelines.lock` and `docs/project_guidelines/` from `sync` and the Composer and pnpm locks as their own mechanical commit.
3. One PR (repository template). It lists: the template update result when it ran (the lists of `SKILL.md` §6); the addon and what it adds (created, merged, appended, inserted files in one line each group); the **kept (differs)** files with the user's decision; the **manual steps** as a checklist; Deploy notes from the steps, or `none`; the issue link. Finish it with `esoul-review` (Path B). The human owner merges.

Done when the PR carries the report groups, the kept (differs) files with decisions, the manual steps and the issue link, and the record names the addon.

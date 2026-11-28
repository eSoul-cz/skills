// Self-test of conformance.mjs: node --test scripts/conformance.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { addonRecordProblems, fencedLines, makeGh, parseGitUrl, REQUIRED_FILES, runConformance, sections } from './conformance.mjs';

const SCRIPT = fileURLToPath(new URL('./conformance.mjs', import.meta.url));
const temp = mkdtempSync(path.join(tmpdir(), 'esoul-conformance-'));
after(() => rmSync(temp, { recursive: true, force: true }));

let counter = 0;

function project(files, { git = true, untracked = {} } = {}) {
    counter += 1;
    const root = path.join(temp, `p${counter}`);
    for (const [rel, content] of Object.entries(files)) {
        mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        writeFileSync(path.join(root, rel), content);
    }
    if (git) {
        spawnSync('git', ['init', '-q', root]);
        spawnSync('git', ['-C', root, 'add', '-A']);
    }
    for (const [rel, content] of Object.entries(untracked)) {
        mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
        writeFileSync(path.join(root, rel), content);
    }
    return root;
}

const context = (tier, stack = 'laravel', mode = 'github-freelo', bypassLine = '') => `# Demo — project context

## Project profile

- Stack: \`${stack}\`
- Archetype: \`—\`
- Original site: \`—\`
- Process tier: \`${tier}\`
- Stack profile: \`esoul-project-lifecycle/references/stacks/${stack}.md\`
- Environments: staging https://staging.example.test, production https://example.test
- UAT dimensions: Role, Předpoklad
${bypassLine}
## Tracker

Work is tracked as GitHub issues, paired with Freelo tasks (see \`## Freelo\`).

## Freelo

- Projekt: Demo
- Project ID: 1

## Tasking convention

Use the \`esoul-task-create\` skill for task authoring.

- Mode: \`${mode}\`

## Commit convention

\`\`\`text
:emoji: [optional-context] imperative message
\`\`\`
`;

const adr = (status, implementation = true) => `---
status: ${status}
date: 2026-10-21
deciders: eSoul
---

# Something is decided

## Context
${implementation ? '\n## Implementation status as of 2026-10-21\n\nNo issue.\n' : ''}`;

const adrIndex = (rows) => `# Architecture Decision Records

| ADR | Title | Status |
|---|---|---|
${rows.map(([file, status]) => `| [${file.slice(0, 4)}](${file}) | Title | \`${status}\` |`).join('\n')}
`;

const slices = `# Seznam slices

| ID | Titulek | Kat. | Závislosti | Rozsah | Obrazovky | Issue | Akceptace |
|---|---|---|---|---|---|---|---|
| F1-01 | Katalog: Zobrazit produkty | fe | — | S | B1 | [#1](https://github.com/o/r/issues/1) | Viz PR #99 |
| F1-02 | Košík: Přidat produkt | be | F1-01 | S | — | #7 | — |
| F1-03 | Účty: Přihlásit zákazníka | be | — | S | — | — | — |
`;

function fullFiles(overrides = {}) {
    return {
        'AGENTS.md': '# Agents\n',
        'CLAUDE.md': '@AGENTS.md\n',
        'CONTEXT.md': context('full'),
        'GLOSSARY.md': '# Glossary\n\n**Order (`Objednávka`)**: a placed cart.\n_Avoid_: purchase\n',
        '.coderabbit.yaml': 'language: cs-CZ\n',
        '.github/ISSUE_TEMPLATE/task.yml': 'name: Task\n',
        '.github/ISSUE_TEMPLATE/bug.yml': 'name: Bug\n',
        '.github/PULL_REQUEST_TEMPLATE.md': '## Ověření\n',
        Jenkinsfile: 'pipeline {}\n',
        'docs/podklady/README.md': '# Podklady\n',
        'esoul-guidelines.json': '{"layers":["general","framework/laravel"]}\n',
        'esoul-guidelines.lock': '{"schema_version":1}\n',
        'docs/adr/index.md': adrIndex([['0001-use-laravel.md', 'accepted']]),
        'docs/adr/0000-template.md': '---\nstatus: proposed\ndate: YYYY-MM-DD\n---\n# Decision statement\n',
        'docs/adr/0001-use-laravel.md': adr('accepted'),
        'docs/plan/README.md': '# Plán\n',
        'docs/plan/seznam-slices.md': slices,
        'docs/project_guidelines/index.md': '# Guidelines\n',
        ...overrides,
    };
}

function lightFiles(overrides = {}) {
    return {
        'CLAUDE.md': '# Site\n',
        'CONTEXT.md': context('light', 'astro', 'freelo-only').replace('`—`', '`A-static`'),
        '.coderabbit.yaml': 'language: cs-CZ\n',
        Jenkinsfile: 'pipeline {}\n',
        'esoul-guidelines.json': '{"layers":["general","framework/astro"]}\n',
        'esoul-guidelines.lock': '{"schema_version":1}\n',
        'docs/project_guidelines/index.md': '# Guidelines\n',
        'docs/sitemap-a-meta.md': '# Sitemap\n',
        'docs/rozhodnuti.md': '# Rozhodnutí\n',
        'docs/plan.md': '# Plán\n',
        'docs/nasazeni.md': '# Nasazení\n',
        'docs/obsah-novy-web.md': '# Obsah\n',
        'docs/design-log.md': '# Design\n',
        '.github/PULL_REQUEST_TEMPLATE.md': '## Ověření\n',
        ...overrides,
    };
}

const codes = (result, severity) => result.findings.filter((f) => f.severity === severity).map((f) => f.code);
const find = (result, code) => result.findings.filter((f) => f.code === code);

test('a conforming full-tier project has no errors or warnings', () => {
    const result = runConformance(project(fullFiles()));
    assert.equal(result.profile.tier, 'full');
    assert.equal(result.profile.tierSource, 'CONTEXT.md');
    assert.deepEqual(codes(result, 'error'), []);
    assert.deepEqual(codes(result, 'warning'), []);
    const summary = find(result, 'slice-summary')[0].message;
    assert.match(summary, /3 slice row\(s\), 2 linked to an issue, 1 without/);
});

test('full tier reports missing files, placeholders, ADR and slice defects', () => {
    const files = fullFiles({
        'AGENTS.md': '# {{PROJECT_NAME}}\n\nRun `{{ price }}` in Vue.\n',
        '.agents/skills/demo/SKILL.md': '# {{IGNORED_IN_VENDORED_SKILL}}\n',
        'vendor/pkg/README.md': '{{IGNORED_IN_VENDOR}}\n',
        'docs/adr/index.md': adrIndex([
            ['0001-use-laravel.md', 'accepted'],
            ['0002-money.md', 'accepted'],
            ['0009-gone.md', 'proposed'],
        ]),
        'docs/adr/0002-money.md': adr('proposed'),
        'docs/adr/0002-duplicate.md': adr('accepted'),
        'docs/adr/0003-unlisted.md': adr('accepted', false),
        'docs/adr/0004-no-status.md': '# No frontmatter\n',
        'docs/adr/0000-template.md': '---\nstatus: proposed\n---\n# {{DECISION}}\n',
        'docs/plan/seznam-slices.md': `${slices}| F1-01 | Duplicate | be | — | S | — | — | — |

| ID | Změna | Důvod |
|---|---|---|
| F1-02 | Zrušeno | Change logs may repeat IDs |
`,
    });
    delete files['esoul-guidelines.lock'];
    delete files['GLOSSARY.md'];
    const root = project(files, { untracked: { 'notes.md': '{{UNTRACKED_IS_IGNORED}}\n' } });
    const result = runConformance(root);

    const missing = find(result, 'missing-file').map((f) => f.file);
    assert.deepEqual(missing, ['GLOSSARY.md', 'esoul-guidelines.lock']);

    const placeholders = find(result, 'placeholder');
    assert.deepEqual(placeholders.map((f) => f.file).sort(), ['AGENTS.md', 'docs/adr/0000-template.md']);
    assert.match(placeholders.find((f) => f.file === 'AGENTS.md').message, /\{\{PROJECT_NAME\}\} \(line 1\)/);
    assert.equal(find(result, 'mustache').length, 1);

    assert.match(find(result, 'adr-duplicate')[0].message, /0002/);
    assert.equal(find(result, 'adr-status').length, 1);
    assert.equal(find(result, 'adr-status')[0].file, 'docs/adr/0004-no-status.md');
    assert.match(find(result, 'adr-index-mismatch')[0].message, /0002-money\.md: frontmatter says `proposed`, index says `accepted`/);
    assert.match(find(result, 'adr-index-missing')[0].message, /0002, 0003/);
    assert.match(find(result, 'adr-index-dangling')[0].message, /0009-gone\.md/);
    assert.match(find(result, 'adr-implementation')[0].message, /0003/);

    const duplicates = find(result, 'slice-duplicate');
    assert.equal(duplicates.length, 1);
    assert.match(duplicates[0].message, /^1 duplicate slice ID\(s\): F1-01/);
    assert.ok(result.counts.error > 0);
});

test('a project without a profile is checked as full with a warning, and --tier overrides it', () => {
    const files = lightFiles({ 'CONTEXT.md': '# Site context\n\n## Commit convention\n' });
    const root = project(files);

    const defaulted = runConformance(root);
    assert.equal(defaulted.profile.tier, 'full');
    assert.equal(defaulted.profile.tierSource, 'default');
    assert.ok(codes(defaulted, 'warning').includes('profile-missing'));
    assert.ok(codes(defaulted, 'warning').includes('tier-default'));
    assert.ok(find(defaulted, 'missing-file').some((f) => f.file === 'GLOSSARY.md'));

    const light = runConformance(root, { tier: 'light' });
    assert.equal(light.profile.tierSource, '--tier');
    assert.deepEqual(find(light, 'missing-file'), []);
    assert.ok(!codes(light, 'warning').includes('tier-default'));
});

test('a conforming light-tier project needs neither GLOSSARY nor ADRs nor slices', () => {
    const result = runConformance(project(lightFiles()));
    assert.equal(result.profile.tier, 'light');
    assert.equal(result.profile.archetype, 'A-static');
    assert.deepEqual(codes(result, 'error'), []);
    assert.deepEqual(codes(result, 'warning'), []);
});

test('light tier reports its own missing files and accepts AGENTS.md instead of CLAUDE.md', () => {
    const files = lightFiles({ 'AGENTS.md': '# Agents\n' });
    delete files['CLAUDE.md'];
    delete files['docs/nasazeni.md'];
    const result = runConformance(project(files));
    assert.deepEqual(find(result, 'missing-file').map((f) => f.file), ['docs/nasazeni.md']);
});

test('without git, files on disk are scanned and reported as info', () => {
    const result = runConformance(project(fullFiles({ 'AGENTS.md': '{{CLIENT_NAME}}\n' }), { git: false }));
    assert.ok(codes(result, 'info').includes('not-git'));
    assert.ok(find(result, 'placeholder').some((f) => f.file === 'AGENTS.md'));
});

// --- GitHub checks with a fake gh --------------------------------------------------------------

function fakeGh(responses) {
    const calls = [];
    const gh = (args) => {
        calls.push(args.join(' '));
        const key = Object.keys(responses).find((prefix) => args.join(' ').startsWith(prefix));
        if (!key) return { ok: false, error: 'HTTP 404: Not Found' };
        return { ok: true, data: responses[key] };
    };
    gh.calls = calls;
    return gh;
}

const issueBody = (extra = '') => `**Slice:** F1-01 · **Fáze:** F1\n\n## UAT\n\n1. [ ] a → b\n\nFreelo: https://app.freelo.io/task/123\n${extra}`;

test('--github reports title, label, UAT, Freelo, slice and ruleset findings', () => {
    const root = project(fullFiles());
    const gh = fakeGh({
        'api repos/o/r/rulesets/7': {
            bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }],
            current_user_can_bypass: 'never',
        },
        'api repos/o/r/rulesets': [{ id: 7, name: 'Main', enforcement: 'active' }],
        'api repos/o/r/rules/branches/main': [
            { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'Build' }] } },
            { type: 'pull_request', parameters: { required_approving_review_count: 0, allowed_merge_methods: ['merge'] } },
        ],
        'api repos/o/r': { default_branch: 'main', allow_squash_merge: false, allow_merge_commit: true },
        'api user': { login: 'someone' },
        'issue list -R o/r --state open': [
            { number: 1, title: '[FE] Katalog: Zobrazit produkty', labels: [{ name: 'frontend' }], body: issueBody() },
            { number: 2, title: 'F1-02 Košík: Přidat produkt', labels: [{ name: 'backend' }], body: issueBody() },
            { number: 3, title: 'Účty: Přihlásit', labels: [{ name: 'enhancement' }], body: '### UAT\n\n1. [ ] x → y\n' },
            { number: 4, title: 'Sklad: Odepsat zásobu', labels: [{ name: 'Backend' }], body: 'No sections. https://app.freelo.io/task/9' },
        ],
        'issue list -R o/r --state all': [{ number: 1 }, { number: 2 }, { number: 3 }, { number: 4 }],
    });

    const result = runConformance(root, { github: 'o/r', gh });

    assert.match(find(result, 'issue-title-prefix')[0].message, /^1 open issue.*#1\.$/);
    assert.match(find(result, 'issue-title-slice')[0].message, /#2\.$/);
    assert.match(find(result, 'issue-category-label')[0].message, /#3\.$/);
    assert.match(find(result, 'issue-uat')[0].message, /^1 open issue.*#4\.$/, '### UAT from the issue form counts');
    assert.match(find(result, 'issue-freelo-link')[0].message, /#3\.$/);
    assert.match(find(result, 'slice-issue-missing')[0].message, /F1-02 → #7/);
    assert.ok(!find(result, 'slice-issue-missing')[0].message.includes('#99'), 'PR references are not issues');
    assert.equal(find(result, 'merge-squash').length, 2);
    assert.equal(find(result, 'merge-methods').length, 1);
    assert.match(find(result, 'ruleset-jenkins')[0].message, /required: Build/);
    assert.match(find(result, 'ruleset-approvals')[0].message, /requires 0 approving/);
    assert.equal(find(result, 'ruleset-bypass')[0].severity, 'warning');
    assert.ok(gh.calls.every((call) => !/\b(edit|create|close|delete|merge|-X|--method)\b/.test(call)), 'only read commands');
});

test('--github treats `question` issues as register entries: no category, UAT or Freelo expectation, but the form sections', () => {
    const root = project(fullFiles());
    const questionBody = (sections) => sections.map((name) => `### ${name}\n\ntext\n`).join('\n');
    const all = ['Otázka', 'Proč na tom záleží', 'Možnosti', 'Doporučení', 'Blokuje', 'Co platí do odpovědi'];
    const repository = {
        'api repos/o/r/rulesets': [],
        'api repos/o/r/rules/branches/main': [],
        'api repos/o/r': { default_branch: 'main', allow_squash_merge: true },
        'api user': { login: 'someone' },
    };
    const gh = fakeGh({
        ...repository,
        'issue list -R o/r --state open': [
            { number: 1, title: 'Doprava: Vybrat dopravce', labels: [{ name: 'question' }], body: questionBody(all) },
            { number: 2, title: 'Platby: Zvolit bránu', labels: [{ name: 'Question' }], body: all.map((name) => `**${name}**\ntext`).join('\n') },
            { number: 3, title: 'Sklad: Povolit zápornou zásobu', labels: [{ name: 'question' }], body: questionBody(all.slice(0, 4)) },
            { number: 4, title: 'Košík: Přidat produkt', labels: [{ name: 'frontend' }], body: issueBody() },
        ],
        'issue list -R o/r --state all': [{ number: 1 }, { number: 2 }, { number: 3 }, { number: 4 }],
    });
    const result = runConformance(root, { github: 'o/r', gh });
    assert.deepEqual(find(result, 'issue-category-label'), []);
    assert.deepEqual(find(result, 'issue-uat'), []);
    assert.deepEqual(find(result, 'issue-freelo-link'), []);
    assert.match(find(result, 'question-sections')[0].message, /^1 open `question` issue\(s\).*#3\.$/);
    assert.match(find(result, 'issue-summary')[0].message, /3 of them `question`/);

    // A work item is still checked, and a question issue is still subject to the title rules.
    const noisy = fakeGh({
        ...repository,
        'issue list -R o/r --state open': [
            { number: 5, title: '[FE] Doprava: Vybrat dopravce', labels: [{ name: 'question' }], body: questionBody(all) },
            { number: 6, title: 'Doprava: Vybrat dopravce', labels: [], body: 'No sections.' },
        ],
        'issue list -R o/r --state all': [{ number: 5 }, { number: 6 }],
    });
    const checked = runConformance(root, { github: 'o/r', gh: noisy });
    assert.match(find(checked, 'issue-title-prefix')[0].message, /#5\.$/);
    assert.match(find(checked, 'issue-category-label')[0].message, /^1 open issue.*#6\.$/);
});

test('--github flags the shared account bypass and skips Freelo checks in freelo-only mode', () => {
    const root = project(fullFiles({ 'CONTEXT.md': context('full', 'laravel', 'freelo-only') }));
    const gh = fakeGh({
        'api repos/o/r/rulesets/1': { bypass_actors: [], current_user_can_bypass: 'always' },
        'api repos/o/r/rulesets': [{ id: 1, name: 'Jenkins must pass', enforcement: 'active' }],
        'api repos/o/r/rules/branches/main': [
            { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'Jenkins' }] } },
            { type: 'pull_request', parameters: { required_approving_review_count: 1, allowed_merge_methods: ['squash'] } },
        ],
        'api repos/o/r': { default_branch: 'main', allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false },
        'api user': { login: 'esoul-cz-user' },
        'issue list -R o/r --state open': [{ number: 1, title: 'Katalog: Zobrazit', labels: [{ name: 'frontend' }], body: '## UAT\n' }],
        'issue list -R o/r --state all': [{ number: 1 }, { number: 7 }],
    });
    const result = runConformance(root, { github: 'o/r', gh });
    assert.deepEqual(codes(result, 'error'), ['ruleset-bypass']);
    assert.deepEqual(find(result, 'issue-freelo-link'), []);
});

test('--github reports a recorded owner bypass of the shared account as info, not error', () => {
    const root = project(fullFiles({ 'CONTEXT.md': context('full', 'laravel', 'freelo-only', '- Ruleset bypass: `owner`\n') }));
    const gh = fakeGh({
        'api repos/o/r/rulesets/1': { bypass_actors: [], current_user_can_bypass: 'always' },
        'api repos/o/r/rulesets': [{ id: 1, name: 'Jenkins must pass', enforcement: 'active' }],
        'api repos/o/r/rules/branches/main': [
            { type: 'required_status_checks', parameters: { required_status_checks: [{ context: 'Jenkins' }] } },
            { type: 'pull_request', parameters: { required_approving_review_count: 1, allowed_merge_methods: ['squash'] } },
        ],
        'api repos/o/r': { default_branch: 'main', allow_squash_merge: true, allow_merge_commit: false, allow_rebase_merge: false },
        'api user': { login: 'esoul-cz-user' },
        'issue list -R o/r --state open': [{ number: 1, title: 'Katalog: Zobrazit', labels: [{ name: 'frontend' }], body: '## UAT\n' }],
        'issue list -R o/r --state all': [{ number: 1 }, { number: 7 }],
    });
    const result = runConformance(root, { github: 'o/r', gh });
    assert.deepEqual(codes(result, 'error'), []);
    assert.equal(find(result, 'ruleset-bypass-recorded')[0].severity, 'info');
    assert.deepEqual(find(result, 'ruleset-bypass'), []);
});

test('--github names an organization ruleset in the bypass error and warns about an unknown profile value', () => {
    const root = project(fullFiles({ 'CONTEXT.md': context('full', 'laravel', 'freelo-only', '- Ruleset bypass: `maybe`\n') }));
    const gh = fakeGh({
        'api repos/o/r/rulesets/1': { bypass_actors: [], current_user_can_bypass: 'always' },
        'api repos/o/r/rulesets': [{ id: 1, name: 'Jenkins must pass', enforcement: 'active', source_type: 'Organization' }],
        'api repos/o/r/rules/branches/main': [],
        'api repos/o/r': { default_branch: 'main' },
        'api user': { login: 'esoul-cz-user' },
        'issue list -R o/r --state open': [],
        'issue list -R o/r --state all': [],
    });
    const result = runConformance(root, { github: 'o/r', gh });
    assert.match(find(result, 'ruleset-bypass')[0].message, /organization ruleset/);
    assert.equal(find(result, 'profile-ruleset-bypass')[0].severity, 'warning');
});

test('a failing gh records a skipped finding instead of crashing', () => {
    const root = project(fullFiles());
    const result = runConformance(root, { github: 'o/r', gh: makeGh(path.join(temp, 'no-such-gh')) });
    const skipped = find(result, 'github-skipped');
    assert.equal(skipped.length, 1);
    assert.equal(skipped[0].severity, 'warning');
    assert.match(skipped[0].message, /not found/);
});

// --- CLI ----------------------------------------------------------------------------------------

test('CLI exits 1 on errors, 0 when clean, 2 on bad usage, and prints JSON with --json', () => {
    const clean = project(fullFiles());
    const broken = project(fullFiles({ 'AGENTS.md': '{{PROJECT_NAME}}\n' }));
    const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

    const ok = run(clean);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Errors \(0\)/);

    const bad = run(broken, '--json');
    assert.equal(bad.status, 1);
    const json = JSON.parse(bad.stdout);
    assert.equal(json.counts.error, 1);
    assert.equal(json.findings.find((f) => f.severity === 'error').code, 'placeholder');

    assert.equal(run(clean, '--tier', 'medium').status, 2);
    assert.equal(run(path.join(temp, 'missing')).status, 2);
});

test('fake gh binary works through makeGh', () => {
    const bin = path.join(temp, 'gh-fake.mjs');
    writeFileSync(bin, `#!/usr/bin/env node\nprocess.stdout.write(JSON.stringify({ args: process.argv.slice(2) }));\n`);
    chmodSync(bin, 0o755);
    const result = makeGh(bin)(['api', 'repos/o/r']);
    assert.deepEqual(result, { ok: true, data: { args: ['api', 'repos/o/r'] } });
});

test('broken relative links are warnings; per-item templates, URLs and placeholders are ignored', () => {
    const root = project(lightFiles({
        'AGENTS.md': '[ok](docs/plan.md) [gone](docs/adr/index.md) [web](https://esoul.cz) [anchor](#x)\n',
        'docs/podklady/_poznamka.md': '[example](../adr/NNNN-english-slug.md)\n',
        'docs/rozhodnuti.md': '# Rozhodnutí\n\n```md\n[in code](missing.md)\n```\n',
    }));
    const warnings = find(runConformance(root), 'broken-link');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0].message, /^1 relative link/);
    assert.match(warnings[0].message, /AGENTS\.md → docs\/adr\/index\.md/);
});

test('Jenkinsfile placeholders are errors and HTML comments are not link-checked', () => {
    const root = project(fullFiles({
        Jenkinsfile: 'pipeline { agent "{{AGENT_LABEL}}" }\n',
        'docs/data-model.md': '# Data model\n<!-- e.g. [ADR](adr/NNNN-x.md) -->\n',
    }));
    const result = runConformance(root);
    assert.ok(find(result, 'placeholder').some((f) => f.file === 'Jenkinsfile'));
    assert.equal(find(result, 'broken-link').length, 0);
});

test('`replace-with-` values of an unadopted template are errors; vendored files and other files are skipped', () => {
    const root = project(fullFiles({
        Jenkinsfile: "laravelPipeline(\n    image: 'replace-with-app-name',\n    stack: 'replace-with-komodo-stack',\n)\n",
        '.env.example': 'APP_NAME=Demo\nOTEL_SERVICE_NAME=replace-with-app-name\n',
        'vendor/pkg/composer.json': '{"name": "replace-with-vendor"}\n',
        'docs/plan/README.md': '# Plán\n\nThe template ships `replace-with-app-name`; this text may name it.\n',
    }));
    const found = find(runConformance(root), 'template-leftover');
    assert.deepEqual(found.map((f) => f.file).sort(), ['.env.example', 'Jenkinsfile']);
    assert.equal(found.every((f) => f.severity === 'error'), true);
    assert.match(found.find((f) => f.file === 'Jenkinsfile').message, /replace-with-app-name \(line 2\), replace-with-komodo-stack \(line 3\)/);
    assert.match(found.find((f) => f.file === '.env.example').message, /replace-with-app-name \(line 2\)/);

    const adopted = project(fullFiles({ Jenkinsfile: "laravelPipeline(\n    image: 'demo-app',\n)\n" }));
    assert.equal(find(runConformance(adopted), 'template-leftover').length, 0);
});

test('code fences follow CommonMark: same character, at least the opener length, nothing after', () => {
    const doc = ['## A', '````md', '```bash', '## Not a section', '```', '````', '## B', '~~~', '[x](gone.md)', '~~~', 'end'];
    assert.deepEqual([...sections(doc.join('\n')).keys()], ['A', 'B']);
    assert.deepEqual(fencedLines(doc), [false, true, true, true, true, true, false, true, true, true, false]);
});

test('a malformed percent escape in a link does not abort the run', () => {
    const root = project(lightFiles({ 'AGENTS.md': '[sale](sleva-50%.md) [tilde]\n\n~~~\n[x](gone.md)\n~~~\n' }));
    const warnings = find(runConformance(root), 'broken-link');
    assert.equal(warnings.length, 1);
    assert.match(warnings[0].message, /^1 relative link.*sleva-50%\.md/);
});

test('the CLI runs when invoked through a symlinked skill directory', () => {
    const linkDir = path.join(temp, 'linked-skill');
    symlinkSync(path.dirname(SCRIPT), linkDir);
    const root = project(lightFiles());
    const run = spawnSync(process.execPath, [path.join(linkDir, 'conformance.mjs'), root, '--json'], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(JSON.parse(run.stdout).profile.tier, 'light');
});

test('Original site: missing field warns, a dash or placeholder is skipped, a URL needs a snapshot', () => {
    const withSite = (value) => lightFiles({ 'CONTEXT.md': lightFiles()['CONTEXT.md'].replace('- Original site: `—`\n', value === null ? '' : `- Original site: ${value}   # URL or —\n`) });
    const codesOf = (files, extra) => codes(runConformance(project(files, extra)), 'warning');

    assert.ok(codesOf(withSite(null)).includes('profile-original-site'));
    for (const value of ['—', '`-`', '`none`', '{{ORIGINAL_SITE}}']) {
        const found = codesOf(withSite(value));
        assert.ok(!found.includes('profile-original-site') && !found.includes('case-study-missing'), value);
    }
    assert.ok(codesOf(withSite('https://stary.example.cz')).includes('case-study-missing'));
    const manifest = { 'assets/case-study/pred/2026-11-12/manifest.json': '{}\n' };
    assert.ok(!codesOf({ ...withSite('https://stary.example.cz'), ...manifest }).includes('case-study-missing'));
    assert.ok(codesOf({ ...withSite('https://stary.example.cz'), 'assets/case-study/po/2026-11-12/manifest.json': '{}\n' }).includes('case-study-missing'));
});

test('AI readiness: website types need docs/ai-readiness.md and the AI slices, application is exempt', () => {
    const withType = (files, type) => ({ ...files, 'CONTEXT.md': files['CONTEXT.md'].replace('- Stack:', `- Product type: \`${type}\`\n- Stack:`) });
    const warned = (files, type) => codes(runConformance(project(withType(files, type))), 'warning').filter((code) => code.startsWith('ai-readiness'));
    const aiRows = (ids) => ids.map((id) => `| ${id} | Titulek | fe | — | S | — | — | — |`).join('\n');
    const fullSlices = (ids) => `${slices}${aiRows(ids)}\n`;
    const five = ['AI-01', 'AI-02', 'AI-03', 'AI-04', 'AI-05'];

    assert.deepEqual(warned(fullFiles(), 'application'), []);
    assert.deepEqual(warned(fullFiles(), 'website'), ['ai-readiness-doc', 'ai-readiness-slices']);
    assert.deepEqual(warned(fullFiles({ 'docs/ai-readiness.md': '# AI\n', 'docs/plan/seznam-slices.md': fullSlices(five) }), 'website-admin'), []);
    // e-shop also needs AI-06
    const eshop = fullFiles({ 'docs/ai-readiness.md': '# AI\n', 'docs/plan/seznam-slices.md': fullSlices(five) });
    assert.deepEqual(warned(eshop, 'eshop'), ['ai-readiness-slices']);
    assert.match(find(runConformance(project(withType(eshop, 'eshop'))), 'ai-readiness-slices')[0].message, /AI-06/);
    assert.deepEqual(warned({ ...eshop, 'docs/plan/seznam-slices.md': fullSlices([...five, 'AI-06']) }, 'eshop'), []);

    // light tier reads docs/plan.md; AI-nn IDs are ordinary slice IDs
    const lightPlan = `# Plán\n\n| ID | Stránka / sekce | Co | Velikost | Úkol | Stav |\n|---|---|---|---|---|---|\n${five.map((id) => `| ${id} | — | Co | M | — | čeká |`).join('\n')}\n`;
    assert.deepEqual(warned(lightFiles(), 'website'), ['ai-readiness-doc', 'ai-readiness-slices']);
    assert.deepEqual(warned(lightFiles({ 'docs/ai-readiness.md': '# AI\n', 'docs/plan.md': lightPlan }), 'website'), []);
    const full = runConformance(project(fullFiles({ 'docs/plan/seznam-slices.md': fullSlices(five) })));
    assert.equal(find(full, 'slice-other-ids').length, 0);
    assert.match(find(full, 'slice-summary')[0].message, /8 slice row\(s\)/);
});

test('the guideline files are required in both tiers', () => {
    for (const [tier, files] of [['full', fullFiles()], ['light', lightFiles()]]) {
        const stripped = { ...files };
        delete stripped['esoul-guidelines.json'];
        delete stripped['esoul-guidelines.lock'];
        delete stripped['docs/project_guidelines/index.md'];
        const missing = find(runConformance(project(stripped)), 'missing-file').map((f) => f.file);
        assert.deepEqual(
            missing.filter((file) => file.includes('guidelines')).sort(),
            ['docs/project_guidelines/index.md', 'esoul-guidelines.json', 'esoul-guidelines.lock'],
            tier,
        );
    }
});

test('the required files are exactly the lifecycle files, the template root files and the guideline files', () => {
    assert.deepEqual(REQUIRED_FILES.full, [
        'AGENTS.md', 'CLAUDE.md', 'CONTEXT.md', 'GLOSSARY.md', '.coderabbit.yaml',
        '.github/ISSUE_TEMPLATE/task.yml', '.github/ISSUE_TEMPLATE/bug.yml', '.github/PULL_REQUEST_TEMPLATE.md',
        'Jenkinsfile', 'esoul-guidelines.json', 'esoul-guidelines.lock', 'docs/project_guidelines/index.md',
        'docs/podklady/README.md', 'docs/adr/index.md', 'docs/adr/0000-template.md', 'docs/plan/README.md',
        'docs/plan/seznam-slices.md',
    ]);
    assert.deepEqual(find(runConformance(project(fullFiles())), 'missing-file'), []);
});

test('CONTEXT.md needs the guideline headings; ## Freelo is recommended, not required', () => {
    const without = (heading) => context('full').replace(new RegExp(`## ${heading}\\n[\\s\\S]*?(?=\\n## |$)`), '');

    const noTracker = runConformance(project(fullFiles({ 'CONTEXT.md': without('Tracker') })));
    assert.deepEqual(find(noTracker, 'context-section').map((f) => f.message), ['CONTEXT.md has no `## Tracker` section.']);
    assert.equal(find(noTracker, 'context-section')[0].severity, 'error');

    const noFreelo = runConformance(project(fullFiles({ 'CONTEXT.md': without('Freelo') })));
    assert.deepEqual(find(noFreelo, 'context-section'), []);
    assert.deepEqual(codes(noFreelo, 'error'), []);
    assert.deepEqual(codes(noFreelo, 'warning'), []);
    assert.match(find(noFreelo, 'context-section-recommended')[0].message, /## Freelo/);

    const noCommit = runConformance(project(fullFiles({ 'CONTEXT.md': without('Commit convention') })));
    assert.match(find(noCommit, 'context-section')[0].message, /## Commit convention/);

    const lightNoTracker = runConformance(project(lightFiles({ 'CONTEXT.md': lightFiles()['CONTEXT.md'].replace(/## Tracker\n[\s\S]*?(?=\n## )/, '') })));
    assert.equal(find(lightNoTracker, 'context-section')[0].severity, 'warning');
});

test('the light tier requires the Commit convention section too', () => {
    const withoutCommit = lightFiles()['CONTEXT.md'].replace(/## Commit convention\n[\s\S]*$/, '');
    const result = runConformance(project(lightFiles({ 'CONTEXT.md': withoutCommit })));
    assert.deepEqual(find(result, 'context-section').map((f) => [f.severity, f.message]), [['warning', 'CONTEXT.md has no `## Commit convention` section.']]);
});

test('stacks: laravel, astro, lsr, lunar and other:<name> are known; any other name is not', () => {
    const stackWarning = (stack) => find(runConformance(project(fullFiles({ 'CONTEXT.md': context('full', stack) }))), 'profile-stack');
    for (const stack of ['laravel', 'astro', 'lsr', 'lunar', 'other:wordpress']) assert.deepEqual(stackWarning(stack), [], stack);
    assert.equal(stackWarning('django').length, 1);
    assert.match(stackWarning('django')[0].message, /laravel, astro, lsr, lunar or other:<name>/);
});

test('profile and tasking convention kept only in GLOSSARY.md are read, with a warning to move them', () => {
    const ctx = context('light', 'astro', 'freelo-only').replace('`—`', '`A-static`');
    const section = (heading) => ctx.match(new RegExp(`## ${heading}\\n[\\s\\S]*?(?=\\n## |$)`))[0];
    const moved = `${section('Project profile')}\n${section('Tasking convention')}`;
    const stripped = ctx.replace(section('Project profile'), '').replace(section('Tasking convention'), '');
    const result = runConformance(project(lightFiles({ 'CONTEXT.md': stripped, 'GLOSSARY.md': `# Glossary\n\n${moved}\n` })));
    assert.equal(result.profile.tier, 'light');
    assert.equal(result.profile.stack, 'astro');
    assert.ok(!codes(result, 'warning').includes('profile-missing'));
    assert.deepEqual(find(result, 'convention-in-glossary').map((f) => f.file), ['GLOSSARY.md', 'GLOSSARY.md']);
    assert.ok(find(result, 'context-section').some((f) => /Tasking convention/.test(f.message)), 'CONTEXT.md still lacks the section');
});

const record = (extra = {}) => `${JSON.stringify({ variant: 'laravel-inertia', commit: 'abc123', declined: [], ...extra }, null, 4)}\n`;
const marker = (name, end = false) => `    // @esoul-addon${end ? '-end' : ''} ${name}\n`;

test('a well-formed `addons` record and markers of recorded addons are clean; no record means nothing to check', () => {
    const files = fullFiles({
        '.esoul/template.json': record({ addons: [{ name: 'pulse' }, { name: 'acme-sso', source: 'git@github.com:acme/sso.git', commit: 'def456' }, { name: 'local', source: '../local' }] }),
        'bootstrap/providers.php': `<?php\n${marker('pulse')}    Pulse::class,\n${marker('pulse', true)}    // @esoul-slot providers\n`,
        'docs/pulse.md': '# Pulse\n\nThe block is delimited by `@esoul-addon pulse` and `@esoul-addon-end pulse`.\n',
        'docs/blob.bin': 'x\0@esoul-addon ghost\n',
    });
    const result = runConformance(project(files));
    for (const code of ['addons-record', 'addon-marker']) assert.equal(find(result, code).length, 0, code);
    assert.deepEqual(codes(result, 'error'), []);

    const noRecord = runConformance(project(fullFiles({ 'bootstrap/providers.php': marker('pulse') })));
    assert.match(find(noRecord, 'addon-marker')[0].message, /does not exist/);
    assert.equal(find(runConformance(project(fullFiles())), 'addon-marker').length, 0);
    assert.equal(find(runConformance(project(fullFiles({ '.esoul/template.json': record() }))), 'addons-record').length, 0);
});

test('a malformed `addons` record is an error, one finding per problem', () => {
    const run = (addons) => find(runConformance(project(fullFiles({ '.esoul/template.json': record({ addons }) }))), 'addons-record');
    assert.match(run('pulse')[0].message, /must be a list/);
    assert.match(run(['pulse'])[0].message, /must be an object/);
    assert.match(run([{ name: 'Pulse' }])[0].message, /lowercase letters/);
    assert.match(run([{ name: 'pulse' }, { name: 'pulse' }])[0].message, /listed twice/);
    assert.match(run([{ name: 'pulse', commit: 'abc' }])[0].message, /`commit` without `source`/);
    assert.match(run([{ name: 'pulse', source: 'x', version: 1 }])[0].message, /unknown key\(s\) version/);
    assert.match(run([{ name: 'pulse', source: '' }])[0].message, /`source` must be a non-empty string/);
    assert.equal(run([{ name: 'a', commit: 1 }, { name: 'b', version: 2 }]).length, 3);
    assert.equal(run([{ name: 'pulse' }])[0], undefined);
    assert.equal(run(['pulse']).every((item) => item.severity === 'error' && item.file === '.esoul/template.json'), true);
    assert.deepEqual(addonRecordProblems([{ name: 'pulse' }]), []);

    const invalid = find(runConformance(project(fullFiles({ '.esoul/template.json': '{"variant":' }))), 'addons-record');
    assert.match(invalid[0].message, /Not valid JSON/);
});

test('a record holding JSON `null` is an error, a missing record is not', () => {
    const nullRecord = find(runConformance(project(fullFiles({ '.esoul/template.json': 'null\n' }))), 'addons-record');
    assert.equal(nullRecord.length, 1);
    assert.equal(nullRecord[0].severity, 'error');
    assert.match(nullRecord[0].message, /must be a JSON object/);

    assert.equal(find(runConformance(project(fullFiles())), 'addons-record').length, 0);
});

test('an `@esoul-addon` marker of an addon missing from the record is an error naming its files', () => {
    const root = project(fullFiles({
        '.esoul/template.json': record({ addons: [{ name: 'pulse' }] }),
        'bootstrap/providers.php': `<?php\n${marker('pulse')}    Pulse::class,\n${marker('pulse', true)}${marker('acme-sso')}    Sso::class,\n${marker('acme-sso', true)}`,
        'docker/supervisor.conf': '# @esoul-addon acme-sso\n[program:sso]\n# @esoul-addon-end acme-sso\n',
        'vendor/pkg/file.php': marker('ghost'),
    }));
    const found = find(runConformance(root), 'addon-marker');
    assert.equal(found.length, 1);
    assert.equal(found[0].severity, 'error');
    assert.match(found[0].message, /`@esoul-addon acme-sso` marker in bootstrap\/providers\.php, docker\/supervisor\.conf/);
    assert.match(found[0].message, /does not list it/);
});

test('git URLs: host and owner are read from https, ssh and scp forms; a local path has none', () => {
    assert.deepEqual(parseGitUrl('https://github.com/eSoul-cz/skills.git'), { host: 'github.com', owner: 'eSoul-cz' });
    assert.deepEqual(parseGitUrl('git@github.com:acme/guidelines.git'), { host: 'github.com', owner: 'acme' });
    assert.deepEqual(parseGitUrl('ssh://git@gitlab.example.test:2222/acme/g.git'), { host: 'gitlab.example.test', owner: 'acme' });
    assert.equal(parseGitUrl('../guidelines'), null);
});

const sourcesFiles = (sources, extra = {}) => fullFiles({
    'esoul-guidelines.json': `${JSON.stringify({ sources, layers: ['general', 'acme:package/sso'] })}\n`,
    ...extra,
});

test('a configured guideline source needs its committed copy with source.json', () => {
    const sources = { acme: { url: 'git@github.com:eSoul-cz/acme-guidelines.git', ref: 'main' } };
    const missing = find(runConformance(project(sourcesFiles(sources))), 'guideline-source-copy');
    assert.equal(missing.length, 1);
    assert.equal(missing[0].severity, 'error');
    assert.match(missing[0].message, /`acme`.*`\.esoul\/guidelines\/acme\/` is missing/);

    const incomplete = find(runConformance(project(sourcesFiles(sources, { '.esoul/guidelines/acme/package/sso/auth.md': '# Auth\n' }))), 'guideline-source-copy');
    assert.match(incomplete[0].message, /no `source\.json`/);

    const complete = runConformance(project(sourcesFiles(sources, { '.esoul/guidelines/acme/source.json': '{"name": "acme"}\n' })));
    assert.equal(find(complete, 'guideline-source-copy').length, 0);
    assert.deepEqual(codes(complete, 'error'), []);
    assert.deepEqual(codes(complete, 'warning'), []);

    assert.equal(find(runConformance(project(fullFiles())), 'guideline-source-copy').length, 0);
});

test('a guideline source copy that Git does not track counts as missing', () => {
    const sources = { acme: { url: 'git@github.com:eSoul-cz/acme-guidelines.git', ref: 'main' } };
    const copy = { '.esoul/guidelines/acme/source.json': '{"name": "acme"}\n' };

    const untracked = find(runConformance(project(sourcesFiles(sources), { untracked: copy })), 'guideline-source-copy');
    assert.equal(untracked.length, 1);
    assert.match(untracked[0].message, /`\.esoul\/guidelines\/acme\/` exists but Git tracks nothing in it/);

    const ignored = find(runConformance(project(sourcesFiles(sources, { '.gitignore': '.esoul/guidelines/\n' }), { untracked: copy })), 'guideline-source-copy');
    assert.match(ignored[0].message, /Git tracks nothing/);

    const noSourceJson = find(runConformance(project(sourcesFiles(sources, { '.esoul/guidelines/acme/package/sso/auth.md': '# Auth\n' }), { untracked: copy })), 'guideline-source-copy');
    assert.match(noSourceJson[0].message, /`source\.json` that Git does not track/);
});

test('a tracked guideline source copy deleted from disk counts as missing', () => {
    const sources = { acme: { url: 'git@github.com:eSoul-cz/acme-guidelines.git', ref: 'main' } };
    const copy = { '.esoul/guidelines/acme/source.json': '{"name": "acme"}\n', '.esoul/guidelines/acme/package/sso/auth.md': '# Auth\n' };

    const withoutDir = project(sourcesFiles(sources, copy));
    rmSync(path.join(withoutDir, '.esoul/guidelines/acme'), { recursive: true });
    assert.match(find(runConformance(withoutDir), 'guideline-source-copy')[0].message, /`\.esoul\/guidelines\/acme\/` is missing/);

    const withoutManifest = project(sourcesFiles(sources, copy));
    rmSync(path.join(withoutManifest, '.esoul/guidelines/acme/source.json'));
    assert.match(find(runConformance(withoutManifest), 'guideline-source-copy')[0].message, /has no `source\.json`/);
});

test('a source outside eSoul-cz without an ADR that names it is a warning; an ADR clears it', () => {
    const copy = { '.esoul/guidelines/acme/source.json': '{"name": "acme"}\n' };
    const thirdParty = { acme: { url: 'git@github.com:acme/guidelines.git', ref: 'main' } };

    const warned = find(runConformance(project(sourcesFiles(thirdParty, copy))), 'guideline-source-adr');
    assert.equal(warned.length, 1);
    assert.equal(warned[0].severity, 'warning');
    assert.match(warned[0].message, /`acme` \(git@github\.com:acme\/guidelines\.git\)/);

    const adrFiles = (text) => ({
        ...copy,
        'docs/adr/0002-acme-rules.md': `${adr('accepted')}\n${text}\n`,
        'docs/adr/index.md': adrIndex([['0001-use-laravel.md', 'accepted'], ['0002-acme-rules.md', 'accepted']]),
    });
    const named = runConformance(project(sourcesFiles(thirdParty, adrFiles('The project takes the guideline source `acme` for its house rules.'))));
    assert.equal(find(named, 'guideline-source-adr').length, 0);

    const other = runConformance(project(sourcesFiles(thirdParty, adrFiles('The acmecorp rules and acme-sso are unrelated.'))));
    assert.equal(find(other, 'guideline-source-adr').length, 1);

    for (const url of ['https://github.com/eSoul-cz/acme-guidelines', 'git@github.com:esoul-cz/acme-guidelines.git']) {
        const own = runConformance(project(sourcesFiles({ acme: { url, ref: 'main' } }, copy)));
        assert.equal(find(own, 'guideline-source-adr').length, 0, url);
    }
    for (const url of ['https://gitlab.com/eSoul-cz/acme-guidelines.git', '../acme-guidelines']) {
        const foreign = runConformance(project(sourcesFiles({ acme: { url, ref: 'main' } }, copy)));
        assert.equal(find(foreign, 'guideline-source-adr').length, 1, url);
    }
});

test('a source without a url and an invalid sources value are errors', () => {
    const noUrl = runConformance(project(sourcesFiles({ acme: { ref: 'main' } }, { '.esoul/guidelines/acme/source.json': '{}\n' })));
    assert.match(find(noUrl, 'guidelines-config')[0].message, /has no `url`/);
    const bad = runConformance(project(fullFiles({ 'esoul-guidelines.json': '{"sources": ["acme"]}\n' })));
    assert.match(find(bad, 'guidelines-config')[0].message, /`sources` must be an object/);
});

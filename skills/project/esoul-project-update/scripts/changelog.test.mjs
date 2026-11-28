import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
    affectsProject,
    applyOrder,
    entriesAddedAfter,
    parseAddons,
    parseChangelog,
    parseDeclined,
    recordedCommit,
    selectEntries,
    unlistedChanges,
    updatedRecord,
    variantLayers,
} from './changelog.mjs';

// Shapes copied from eSoul-cz/app-templates CHANGELOG.md (texts shortened).
const CHANGELOG = `# Changelog

Entry format:

\`\`\`markdown
### YYYY-MM-DD: short title

Affects: <variants> / <layers>
\`\`\`

## Unreleased

### 2026-11-23: Astro projects run \`esoul-guidelines\` without PHP

Affects: \`astro-static\`, \`astro-ssr\` / layers \`astro/static\`, \`astro/ssr\` (\`README.md\`, \`Jenkinsfile\`); \`astro-cms\` / layer \`astro-cms/root\` (\`README.md\`).

The Astro layers have no Composer dependency.

Migration: add the \`Guidelines\` item to \`extraChecks\`.
Run \`check\` once first.

### 2026-11-23: Render guidelines 0.3.2

Affects: every variant / every layer that renders the guidelines; the builder.

The builder renders with \`esoul-cz/guidelines\` v0.3.2.

Migration: run \`esoul-guidelines sync\` once (after \`composer update esoul-cz/guidelines\`).

### 2026-11-23: LSR runs PHPStan at level 10

Affects: \`lsr-inertia\` / layer \`lsr/base\` (\`phpstan.neon\`, \`include/constants.php\`).

Level 10.

Migration: none.

### 2026-11-23: \`Money::proportion()\`

Affects: \`laravel-inertia\`, \`laravel-filament\` (and the backend of \`laravel-cms\`) / layer \`laravel/base\` (\`app/Domain/ValueObjects/Money.php\`).

Migration: none.

### 2026-11-23: The Laravel skeleton is re-synced

Affects: layer \`laravel/skeleton\` (no variant output changes).

Migration: none.

### 2026-11-23: The builder repository adopts the guidelines

Affects: the builder only (\`esoul-guidelines.json\`, \`composer.json\`).

Migration: none.

### 2026-11-23: Split of the CMS variants

Affects: variants \`laravel-cms\` (new), \`astro-static\` (new); variant \`astro-laravel-cms\` is removed /
layers \`astro/static\`, \`laravel/cms\`, \`variants/*.json\`.
Migration: copy the new files.

## 2026-11-18: Node 26 and the latest pnpm everywhere

Affects: all variants with a Node toolchain (\`laravel-inertia\`, \`astro-static\`).

- A bullet.

Migration: bump Node.
`;

const OLD = `# Changelog

## Unreleased

### 2026-11-23: LSR runs PHPStan at level 10

Affects: \`lsr-inertia\` / layer \`lsr/base\`.

Migration: none.

## 2026-11-18: Node 26 and the latest pnpm everywhere

Affects: all variants.

Migration: bump Node.
`;

const byTitle = (entries, part) => entries.find((entry) => entry.title.includes(part));

test('parses entries newest first, in both heading levels, skipping the format example', () => {
    const entries = parseChangelog(CHANGELOG);
    assert.equal(entries.length, 8);
    assert.equal(entries[0].date, '2026-11-23');
    assert.equal(entries[0].title, 'Astro projects run `esoul-guidelines` without PHP');
    assert.equal(entries[7].heading, '## 2026-11-18: Node 26 and the latest pnpm everywhere');
    assert.ok(entries.every((entry) => !entry.title.includes('short title')));
});

test('reads the Affects line, also when it wraps onto the Migration line', () => {
    const entries = parseChangelog(CHANGELOG);

    assert.deepEqual(byTitle(entries, 'Astro projects').affects.variants, ['astro-static', 'astro-ssr', 'astro-cms']);
    assert.deepEqual(byTitle(entries, 'Astro projects').affects.layers, ['astro/static', 'astro/ssr', 'astro-cms/root']);

    const split = byTitle(entries, 'Split of the CMS').affects;
    assert.deepEqual(split.variants, ['laravel-cms', 'astro-static', 'astro-laravel-cms']);
    assert.deepEqual(split.layers, ['astro/static', 'laravel/cms', 'variants/*.json']);
    assert.equal(byTitle(entries, 'Split of the CMS').migration, 'copy the new files.');

    const everything = byTitle(entries, 'Render guidelines').affects;
    assert.equal(everything.all, true);
    assert.deepEqual(everything.variants, []);

    // Parenthetical names (files, "and the backend of ...") are not variants.
    assert.deepEqual(byTitle(entries, 'Money').affects.variants, ['laravel-inertia', 'laravel-filament']);
    assert.deepEqual(byTitle(entries, 'skeleton').affects.layers, ['laravel/skeleton']);
    assert.deepEqual(byTitle(entries, 'skeleton').affects.variants, []);
});

test('keeps a multi-line Migration and the full body', () => {
    const entry = byTitle(parseChangelog(CHANGELOG), 'Astro projects');
    assert.equal(entry.migration, 'add the `Guidelines` item to `extraChecks`.\nRun `check` once first.');
    assert.match(entry.body, /^Affects:/);
    assert.match(entry.body, /Migration:/);
    assert.equal(byTitle(parseChangelog(CHANGELOG), 'Node 26').migration, 'bump Node.');
});

test('selects by variant or layer, and explains every entry that is not selected', () => {
    const entries = parseChangelog(CHANGELOG);

    const laravel = selectEntries(entries, { variant: 'laravel-filament', layers: ['common', 'laravel/skeleton', 'laravel/base', 'laravel/filament'] });
    assert.deepEqual(
        laravel.selected.map((entry) => entry.title),
        [
            'Render guidelines 0.3.2',
            '`Money::proportion()`',
            'The Laravel skeleton is re-synced',
            'Node 26 and the latest pnpm everywhere',
        ],
    );
    assert.equal(laravel.selected.length + laravel.notApplicable.length, entries.length);
    const builder = laravel.notApplicable.find((item) => item.title.includes('builder repository'));
    assert.match(builder.reason, /laravel-filament/);
    assert.match(builder.reason, /the builder only/);

    // A layer match without a variant match: laravel-cms builds laravel/base.
    const cms = selectEntries(entries, { variant: 'laravel-cms', layers: ['common', 'laravel/base', 'laravel/cms'] });
    assert.ok(cms.selected.some((entry) => entry.title === '`Money::proportion()`'));
    assert.ok(cms.selected.some((entry) => entry.title.startsWith('Split of the CMS')));
    assert.ok(!cms.selected.some((entry) => entry.title.includes('LSR')));

    const astro = entries.filter((entry) => affectsProject(entry, { variant: 'astro-ssr', layers: ['common', 'astro/ssr'] }));
    assert.ok(astro.some((entry) => entry.title.startsWith('Astro projects')));
});

test('entries added after a base are found by title, whatever their date', () => {
    const added = entriesAddedAfter(OLD, CHANGELOG);
    assert.equal(added.length, 6);
    assert.ok(!added.some((entry) => entry.title.includes('PHPStan')));
    assert.ok(!added.some((entry) => entry.title.includes('Node 26')));

    const redated = OLD.replace('### 2026-11-23: LSR runs', '### 2026-11-22: LSR runs');
    assert.equal(entriesAddedAfter(redated, CHANGELOG).length, 6);
    assert.equal(entriesAddedAfter('', CHANGELOG).length, 8);
});

test('applyOrder puts the oldest entry first without mutating the input', () => {
    const entries = parseChangelog(CHANGELOG);
    const ordered = applyOrder(entries);
    assert.equal(ordered[0].title, 'Node 26 and the latest pnpm everywhere');
    assert.equal(entries[0].title.startsWith('Astro projects'), true);
});

test('variantLayers reads the layer names of a variant file', () => {
    const json = '{"name": "laravel-filament", "layers": [{"layer": "common"}, {"layer": "laravel/base"}, {"layer": "laravel/cms", "into": "backend"}]}';
    assert.deepEqual(variantLayers(json), ['common', 'laravel/base', 'laravel/cms']);
});

const plan = (statuses) =>
    statuses.map((status, index) => ({ title: `entry ${index + 1}`, commit: `c${index + 1}`, status }));

test('records HEAD when every entry is applied or not applicable', () => {
    const result = recordedCommit({ base: 'b0', head: 'h9', entries: plan(['applied', 'not-applicable', 'applied']) });
    assert.equal(result.commit, 'h9');
    assert.deepEqual(result.reoffered, []);
    assert.equal(recordedCommit({ base: 'b0', head: 'h9', entries: [] }).commit, 'h9');
});

test('records the last fully applied entry before the first skipped or conflicting one', () => {
    const skipped = recordedCommit({ base: 'b0', head: 'h9', entries: plan(['applied', 'applied', 'skipped', 'applied']) });
    assert.equal(skipped.commit, 'c2');
    assert.deepEqual(skipped.reoffered, ['entry 3', 'entry 4']);

    // Never a later entry, even when it was applied.
    const conflict = recordedCommit({ base: 'b0', head: 'h9', entries: plan(['applied', 'conflict', 'applied', 'applied']) });
    assert.equal(conflict.commit, 'c1');
    assert.match(conflict.reason, /entry 2/);

    // Entries that do not concern the project before the stop count as passed.
    const passed = recordedCommit({ base: 'b0', head: 'h9', entries: plan(['not-applicable', 'applied', 'skipped']) });
    assert.equal(passed.commit, 'c2');
});

test('keeps the recorded commit when the first entry is not applied', () => {
    assert.equal(recordedCommit({ base: 'b0', head: 'h9', entries: plan(['conflict', 'applied']) }).commit, 'b0');
    assert.equal(recordedCommit({ base: null, head: 'h9', entries: plan(['skipped']) }).commit, null);
});

test('rejects unknown statuses and a missing commit', () => {
    assert.throws(() => recordedCommit({ head: 'h', entries: plan(['done']) }), /status "done"/);
    assert.throws(() => recordedCommit({ head: 'h', entries: [{ title: 'x', status: 'applied' }, { title: 'y', commit: 'c', status: 'skipped' }] }), /no commit/);
    assert.throws(() => recordedCommit({ head: '', entries: plan(['applied']) }), /head commit/);
});

test('the CLI selects and records', () => {
    const script = fileURLToPath(new URL('./changelog.mjs', import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), 'changelog-'));
    writeFileSync(join(dir, 'head.md'), CHANGELOG);
    writeFileSync(join(dir, 'base.md'), OLD);
    writeFileSync(join(dir, 'variant.json'), '{"name": "lsr-inertia", "layers": [{"layer": "common"}, {"layer": "lsr/base"}]}');

    const selected = spawnSync(
        process.execPath,
        [script, 'select', '--head', join(dir, 'head.md'), '--base', join(dir, 'base.md'), '--variant', 'lsr-inertia', '--variant-file', join(dir, 'variant.json')],
        { encoding: 'utf8' },
    );
    assert.equal(selected.status, 0, selected.stderr);
    const output = JSON.parse(selected.stdout);
    assert.deepEqual(output.selected.map((entry) => entry.title), ['Render guidelines 0.3.2']);
    assert.equal(output.notApplicable.length, 5);

    writeFileSync(join(dir, 'plan.json'), JSON.stringify({ base: 'b0', head: 'h9', entries: plan(['applied', 'skipped']) }));
    const recorded = spawnSync(process.execPath, [script, 'record', join(dir, 'plan.json')], { encoding: 'utf8' });
    assert.equal(recorded.status, 0, recorded.stderr);
    assert.equal(JSON.parse(recorded.stdout).commit, 'c1');

    const bad = spawnSync(process.execPath, [script, 'select'], { encoding: 'utf8' });
    assert.equal(bad.status, 2);
    assert.match(bad.stderr, /Usage/);
});

const lsr = { variant: 'lsr-inertia', layers: ['common', 'lsr/base'] };

test('declined entries are neither selected nor offered again, and the order lists every entry', () => {
    const entries = applyOrder(entriesAddedAfter(OLD, CHANGELOG));
    const declined = [{ title: 'Render guidelines 0.3.2', reason: 'The project stays on its own rendering.' }];

    const result = selectEntries(entries, lsr, declined);

    assert.deepEqual(result.selected, []);
    assert.deepEqual(result.declined, declined);
    assert.equal(result.notApplicable.length, 5);
    assert.equal(result.order.length, 6);
    assert.deepEqual(result.order.find((item) => item.title === 'Render guidelines 0.3.2'), { title: 'Render guidelines 0.3.2', kind: 'declined' });
    assert.equal(result.order.filter((item) => item.kind === 'not-applicable').length, 5);

    // A declined title that no longer exists in the changelog is harmless.
    assert.equal(selectEntries(entries, lsr, [{ title: 'Gone', reason: 'x' }]).selected.length, 1);
});

test('a declined entry does not hold back the recorded commit', () => {
    // entry 1 applied, entry 2 declined (omitted from the plan), entry 3 applied: all done, so HEAD.
    const entries = [{ title: 'entry 1', commit: 'c1', status: 'applied' }, { title: 'entry 3', commit: 'c3', status: 'applied' }];
    assert.equal(recordedCommit({ base: 'b0', head: 'h9', entries }).commit, 'h9');

    // Declined between an applied and a skipped entry: the record stops at the last applied one before the skipped entry.
    const stopped = [{ title: 'entry 1', commit: 'c1', status: 'applied' }, { title: 'entry 4', commit: 'c4', status: 'skipped' }];
    assert.equal(recordedCommit({ base: 'b0', head: 'h9', entries: stopped }).commit, 'c1');
});

test('parseDeclined accepts a missing key and rejects a malformed list', () => {
    assert.deepEqual(parseDeclined({ variant: 'v', commit: 'c' }), []);
    assert.deepEqual(parseDeclined({ declined: [{ title: 'A', reason: 'B', extra: 1 }] }), [{ title: 'A', reason: 'B' }]);
    assert.throws(() => parseDeclined({ declined: 'A' }), /list/);
    assert.throws(() => parseDeclined({ declined: [{ title: 'A' }] }), /"reason"/);
    assert.throws(() => parseDeclined({ declined: [{ title: ' ', reason: 'B' }] }), /"title"/);
    assert.throws(() => parseDeclined({ declined: ['A'] }), /"title"/);
});

test('a declined group of files keeps its files through a rewrite and matches no changelog entry', () => {
    const group = { title: 'Renovate configuration', reason: 'The project keeps its own Renovate setup (ADR 0004).', files: ['renovate.json5', '.github/'] };
    assert.deepEqual(parseDeclined({ declined: [group] }), [group]);
    assert.throws(() => parseDeclined({ declined: [{ ...group, files: [] }] }), /"files"/);
    assert.throws(() => parseDeclined({ declined: [{ ...group, files: ['ok', ' '] }] }), /"files"/);
    const updated = updatedRecord({ variant: 'v', commit: null, declined: [group] }, { commit: null, declined: [{ title: 'B', reason: 'b' }] });
    assert.deepEqual(updated.declined, [group, { title: 'B', reason: 'b' }]);
    assert.deepEqual(selectEntries([], { variant: 'lsr-inertia', layers: [] }, [group]).declined, []);
});

test('updatedRecord moves the commit, adds new declines once and keeps the other keys', () => {
    const record = { variant: 'lsr-inertia', commit: 'c0', declined: [{ title: 'A', reason: 'a' }] };
    const updated = updatedRecord(record, { commit: 'c5', declined: [{ title: 'A', reason: 'again' }, { title: 'B', reason: 'b' }] });
    assert.deepEqual(updated, { variant: 'lsr-inertia', commit: 'c5', declined: [{ title: 'A', reason: 'a' }, { title: 'B', reason: 'b' }] });

    // No commit recorded by the run: the old one stays; a record without the key gets one.
    assert.deepEqual(updatedRecord({ variant: 'v', commit: 'c0' }, { commit: null }), { variant: 'v', commit: 'c0', declined: [] });
    assert.throws(() => updatedRecord(record, { commit: 'c', declined: [{ title: 'C' }] }), /"reason"/);
});

test('the trailing difference after the newest entry becomes an "unlisted changes" entry', () => {
    assert.equal(unlistedChanges({ head: 'abcdef0123456789', delta: '' }), null);
    assert.equal(unlistedChanges({ head: 'abcdef0123456789', delta: '\n' }), null);

    const entry = unlistedChanges({ head: 'abcdef0123456789', delta: 'M\tapp/Money.php\nA\tdocs/new.md\nR087\told/path.php\tnew/path.php\n' });
    assert.equal(entry.title, 'Unlisted changes up to abcdef0');
    assert.equal(entry.commit, 'abcdef0123456789');
    assert.deepEqual(entry.files, [
        { status: 'M', path: 'app/Money.php' },
        { status: 'A', path: 'docs/new.md' },
        { status: 'R087', from: 'old/path.php', path: 'new/path.php' },
    ]);

    // Applied, the entry's commit is the head; skipped, the record stays at the last applied entry.
    const applied = [{ title: 'entry 1', commit: 'c1', status: 'applied' }, { title: entry.title, commit: entry.commit, status: 'applied' }];
    assert.equal(recordedCommit({ base: 'b0', head: entry.commit, entries: applied }).commit, entry.commit);
    const skipped = [{ title: 'entry 1', commit: 'c1', status: 'applied' }, { title: entry.title, commit: entry.commit, status: 'skipped' }];
    assert.equal(recordedCommit({ base: 'b0', head: entry.commit, entries: skipped }).commit, 'c1');
});

test('the CLI honours the declined list, reports unlisted changes and rewrites the record', () => {
    const script = fileURLToPath(new URL('./changelog.mjs', import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), 'changelog-'));
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    writeFileSync(join(dir, 'head.md'), CHANGELOG);
    writeFileSync(join(dir, 'base.md'), OLD);
    writeFileSync(join(dir, 'variant.json'), '{"name": "lsr-inertia", "layers": [{"layer": "common"}, {"layer": "lsr/base"}]}');
    const template = join(dir, 'template.json');
    writeFileSync(template, `${JSON.stringify({ variant: 'lsr-inertia', commit: 'c0', declined: [{ title: 'Render guidelines 0.3.2', reason: 'own rendering' }] }, null, 4)}\n`);

    const selected = run('select', '--head', join(dir, 'head.md'), '--base', join(dir, 'base.md'), '--variant', 'lsr-inertia', '--variant-file', join(dir, 'variant.json'), '--template', template);
    assert.equal(selected.status, 0, selected.stderr);
    const output = JSON.parse(selected.stdout);
    assert.deepEqual(output.selected, []);
    assert.deepEqual(output.declined, [{ title: 'Render guidelines 0.3.2', reason: 'own rendering' }]);

    writeFileSync(join(dir, 'delta.txt'), 'M\tapp/Money.php\n');
    const unlisted = run('unlisted', '--commit', 'abcdef0123456789', '--delta', join(dir, 'delta.txt'));
    assert.equal(unlisted.status, 0, unlisted.stderr);
    assert.equal(JSON.parse(unlisted.stdout).entry.title, 'Unlisted changes up to abcdef0');
    writeFileSync(join(dir, 'delta.txt'), '');
    assert.equal(JSON.parse(run('unlisted', '--commit', 'abcdef0123456789', '--delta', join(dir, 'delta.txt')).stdout).entry, null);

    writeFileSync(join(dir, 'plan.json'), JSON.stringify({ base: 'c0', head: 'h9', entries: plan(['applied']), declined: [{ title: 'Split of the CMS variants', reason: 'own layout' }] }));
    const recorded = run('record', join(dir, 'plan.json'), '--template', template);
    assert.equal(recorded.status, 0, recorded.stderr);
    assert.equal(JSON.parse(recorded.stdout).commit, 'h9');
    assert.equal(readFileSync(template, 'utf8'), `${JSON.stringify({
        variant: 'lsr-inertia',
        commit: 'h9',
        declined: [{ title: 'Render guidelines 0.3.2', reason: 'own rendering' }, { title: 'Split of the CMS variants', reason: 'own layout' }],
    }, null, 4)}\n`);

    writeFileSync(template, '{"variant": "lsr-inertia", "commit": "c0", "declined": [{"title": "A"}]}');
    assert.equal(run('select', '--head', join(dir, 'head.md'), '--variant', 'lsr-inertia', '--layers', 'common', '--template', template).status, 2);
});

// Addon entries (ADR-0005): the form of the changelog of app-templates for an addon, and of an external addon repository.
const ADDON_CHANGELOG = `# Changelog

## Unreleased

### 2026-11-28: Pulse samples every minute

Affects: addon \`pulse\` / layers \`addons/pulse/core\`, \`addons/pulse/filament\` (\`config/pulse.php\`).

The sample interval is 60 seconds.

Migration: none.

### 2026-11-28: The Laravel base adds a \`providers\` slot

Affects: \`laravel-inertia\`, \`laravel-filament\` / layer \`laravel/base\` (\`bootstrap/providers.php\`); addon \`pulse\` / layers \`addons/pulse/core\`.

Migration: none.

### 2026-11-28: Pulse nginx location

Affects: addon \`pulse\` / layers \`addons/pulse/core\`; \`astro-cms\` / layer \`astro-cms/root\`.

Migration: none.

### 2026-11-28: Render guidelines 0.7.0

Affects: every variant / every layer that renders the guidelines.

Migration: run \`esoul-guidelines sync\`.
`;

test('parses ``addon `x` `` groups into affects.addons and keeps their layers out of affects.layers', () => {
    const entries = parseChangelog(ADDON_CHANGELOG);
    const pulse = byTitle(entries, 'samples every minute').affects;
    assert.deepEqual(pulse.addons, ['pulse']);
    assert.deepEqual(pulse.layers, []);
    assert.deepEqual(pulse.variants, []);
    assert.equal(pulse.all, false);

    const mixed = byTitle(entries, 'providers').affects;
    assert.deepEqual(mixed.variants, ['laravel-inertia', 'laravel-filament']);
    assert.deepEqual(mixed.layers, ['laravel/base']);
    assert.deepEqual(mixed.addons, ['pulse']);

    assert.deepEqual(byTitle(parseChangelog(CHANGELOG), 'Money').affects.addons, []);
});

test('an addon entry is selected only for a project whose record lists the addon', () => {
    const entries = parseChangelog(ADDON_CHANGELOG);
    // The layers of the entry are layers of the project too: they still must not select it.
    const withPulseLayers = { variant: 'laravel-inertia', layers: ['common', 'laravel/base', 'addons/pulse/core'] };

    const plain = selectEntries(applyOrder(entries), withPulseLayers);
    assert.deepEqual(plain.selected.map((entry) => entry.title), ['Render guidelines 0.7.0', 'The Laravel base adds a `providers` slot']);
    const skipped = plain.notApplicable.map((item) => item.title).sort();
    assert.deepEqual(skipped, ['Pulse nginx location', 'Pulse samples every minute']);
    assert.match(plain.notApplicable.find((item) => item.title.includes('samples')).reason, /addon pulse, which the project does not list/);

    const taken = selectEntries(applyOrder(entries), { ...withPulseLayers, addons: ['pulse'] });
    assert.deepEqual(
        taken.selected.map((entry) => entry.title),
        ['Render guidelines 0.7.0', 'Pulse nginx location', 'The Laravel base adds a `providers` slot', 'Pulse samples every minute'],
    );
    assert.equal(taken.notApplicable.length, 0);

    // Another addon of the project does not select it either, and an `astro-cms` project is selected by its variant alone.
    assert.ok(!affectsProject(entries[0], { variant: 'laravel-inertia', layers: [], addons: ['acme-sso'] }));
    assert.ok(affectsProject(entries[2], { variant: 'astro-cms', layers: [] }));
});

test('parseAddons accepts a missing key, in-repository and external entries and rejects the malformed ones', () => {
    assert.deepEqual(parseAddons({}), []);
    const record = { addons: [{ name: 'pulse' }, { name: 'acme-sso', source: 'git@github.com:acme/sso.git', commit: 'abc123' }, { name: 'local', source: '/tmp/local' }] };
    assert.deepEqual(parseAddons(record), record.addons);

    for (const addons of [
        'pulse',
        ['pulse'],
        [{}],
        [{ name: 'Pulse' }],
        [{ name: 'pulse' }, { name: 'pulse' }],
        [{ name: 'pulse', commit: 'abc123' }],
        [{ name: 'pulse', source: '' }],
        [{ name: 'pulse', source: 'x', commit: 7 }],
        [{ name: 'pulse', version: '1' }],
    ]) {
        assert.throws(() => parseAddons({ addons }), /template\.json/, JSON.stringify(addons));
    }
});

test('updatedRecord moves the commit of an external addon only and keeps the order of the keys', () => {
    const record = { variant: 'laravel-cms', commit: 'c0', declined: [], addons: [{ name: 'pulse' }, { name: 'acme-sso', source: 'git@github.com:acme/sso.git', commit: 'a0' }] };
    const updated = updatedRecord(record, { commit: 'h9', addons: { 'acme-sso': 'a9' } });
    assert.deepEqual(updated.addons, [{ name: 'pulse' }, { name: 'acme-sso', source: 'git@github.com:acme/sso.git', commit: 'a9' }]);
    assert.equal(updated.commit, 'h9');
    assert.deepEqual(Object.keys(updated), ['variant', 'commit', 'declined', 'addons']);

    assert.throws(() => updatedRecord(record, { addons: { pulse: 'x' } }), /not an external addon/);
    assert.throws(() => updatedRecord(record, { addons: { missing: 'x' } }), /not an external addon/);
    assert.deepEqual(updatedRecord(record, { commit: 'h9', addons: { 'acme-sso': null } }).addons, record.addons);
    assert.equal('addons' in updatedRecord({ variant: 'v', commit: 'c', declined: [] }, { commit: 'h' }), false);
    assert.throws(() => updatedRecord({ variant: 'v', commit: 'c', declined: [], addons: 'pulse' }, { commit: 'h' }), /template\.json/);
});

test('the CLI selects addon entries by the record and records the commit of an external addon', () => {
    const script = fileURLToPath(new URL('./changelog.mjs', import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), 'changelog-'));
    const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
    writeFileSync(join(dir, 'head.md'), ADDON_CHANGELOG);
    const template = join(dir, 'template.json');
    const write = (record) => writeFileSync(template, `${JSON.stringify(record, null, 4)}\n`);
    const select = () => JSON.parse(run('select', '--head', join(dir, 'head.md'), '--variant', 'laravel-inertia', '--layers', 'common,laravel/base', '--template', template).stdout);

    write({ variant: 'laravel-inertia', commit: 'c0', declined: [] });
    assert.deepEqual(select().selected.map((entry) => entry.title), ['Render guidelines 0.7.0', 'The Laravel base adds a `providers` slot']);

    const external = { name: 'acme-sso', source: 'git@github.com:acme/sso.git', commit: 'a0' };
    write({ variant: 'laravel-inertia', commit: 'c0', declined: [], addons: [{ name: 'pulse' }, external] });
    assert.equal(select().selected.length, 4);

    writeFileSync(join(dir, 'plan.json'), JSON.stringify({
        base: 'c0',
        head: 'h9',
        entries: plan(['applied']),
        addons: [{ name: 'acme-sso', base: 'a0', head: 'a9', entries: [{ title: 'Token lifetime', commit: 'a5', status: 'applied' }, { title: 'New guard', commit: 'a7', status: 'skipped' }] }],
    }));
    const recorded = run('record', join(dir, 'plan.json'), '--template', template);
    assert.equal(recorded.status, 0, recorded.stderr);
    assert.equal(JSON.parse(recorded.stdout).addons['acme-sso'].commit, 'a5');
    assert.deepEqual(JSON.parse(readFileSync(template, 'utf8')).addons, [{ name: 'pulse' }, { ...external, commit: 'a5' }]);

    write({ variant: 'laravel-inertia', commit: 'c0', declined: [], addons: [{ name: 'pulse' }, { name: 'pulse' }] });
    assert.equal(run('select', '--head', join(dir, 'head.md'), '--variant', 'laravel-inertia', '--layers', 'common', '--template', template).status, 2);
});

test('an explicit `addons: null` is rejected, not read as an empty list', () => {
    assert.throws(() => parseAddons({ addons: null }), /"addons" must be a list/);
    assert.throws(() => updatedRecord({ variant: 'v', commit: 'c', addons: null }, { commit: 'h', addons: { x: 'a' } }), /"addons" must be a list/);

    const script = fileURLToPath(new URL('./changelog.mjs', import.meta.url));
    const dir = mkdtempSync(join(tmpdir(), 'changelog-'));
    writeFileSync(join(dir, 'head.md'), ADDON_CHANGELOG);
    writeFileSync(join(dir, 'template.json'), JSON.stringify({ variant: 'laravel-inertia', commit: 'c0', declined: [], addons: null }));
    const result = spawnSync(process.execPath, [script, 'select', '--head', join(dir, 'head.md'), '--variant', 'laravel-inertia', '--layers', 'common', '--template', join(dir, 'template.json')], { encoding: 'utf8' });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /"addons" must be a list/);
});

test('a record rewrite moves only the addons of the plan, never an inherited property like `constructor`', () => {
    const source = 'git@github.com:acme/constructor.git';
    const record = { variant: 'v', commit: 'c0', declined: [], addons: [{ name: 'constructor', source, commit: 'k0' }, { name: 'acme-sso', source: 'git@github.com:acme/sso.git', commit: 'a0' }] };

    const other = updatedRecord(record, { commit: 'h', addons: { 'acme-sso': 'a9' } });
    assert.deepEqual(other.addons[0], { name: 'constructor', source, commit: 'k0' });
    assert.equal(other.addons[1].commit, 'a9');

    const explicit = updatedRecord(record, { commit: 'h', addons: { constructor: 'k9' } });
    assert.deepEqual(explicit.addons[0], { name: 'constructor', source, commit: 'k9' });
    assert.equal(explicit.addons[1].commit, 'a0');
});

test('a declined item with a source belongs to that addon alone; one without belongs to the template', () => {
    const source = 'git@github.com:acme/sso.git';
    const entries = applyOrder(parseChangelog(ADDON_CHANGELOG));
    const project = { variant: 'laravel-inertia', layers: ['common', 'laravel/base'] };
    const title = 'Render guidelines 0.7.0';

    // The template's own decline hides it from the template and not from an addon changelog.
    assert.deepEqual(selectEntries(entries, project, [{ title, reason: 'own' }]).declined, [{ title, reason: 'own' }]);
    assert.equal(selectEntries(entries, { ...project, source }, [{ title, reason: 'own' }]).declined.length, 0);

    // An addon's decline does not hide the template's entry of the same title.
    const addonDecline = [{ title, reason: 'addon', source }];
    assert.equal(selectEntries(entries, project, addonDecline).declined.length, 0);
    assert.deepEqual(selectEntries(entries, { ...project, source }, addonDecline).declined, [{ title, reason: 'addon' }]);

    // The source survives a rewrite, and the same title under another source is a new decline.
    assert.deepEqual(parseDeclined({ declined: addonDecline }), addonDecline);
    assert.throws(() => parseDeclined({ declined: [{ title, reason: 'x', source: ' ' }] }), /"source"/);
    const updated = updatedRecord({ variant: 'v', commit: 'c', declined: [{ title, reason: 'own' }] }, { commit: null, declined: [...addonDecline, { title, reason: 'again' }] });
    assert.deepEqual(updated.declined, [{ title, reason: 'own' }, { title, reason: 'addon', source }]);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { analyzePage, buildReport, compareCategories, meanMetrics, meanSpreads, renderMarkdown, renderSelectorTable } from './compare-builds.mjs';
import {
    RUNTIME_CATEGORY,
    aggregateTrace,
    analyzeStylesheet,
    cssMetrics,
    formatSpecificity,
    loadCssParser,
    mergeStats,
    poolSelectors,
    specScalar,
    summarizeCoverage,
    summarizeSelectorStats,
    summarizeTrace,
    topSelectors,
} from './css-metrics.mjs';

// The static tests need the CSS parser packages (`INSTALL_CSS_PARSER`); the trace and report tests are pure.
const parser = await loadCssParser();
const needsParser = { skip: parser ? false : 'postcss, postcss-selector-parser and @csstools/selector-specificity are not installed in ~/.cache/esoul-uat' };

const specOf = (selector) => analyzeStylesheet(`${selector} { color: red }`, parser).specMax;

const FIXTURE = `
@layer reset, base;
@layer base {
  :root { --a: 1; --b: var(--a); }
  a { color: var(--b); }
}
.btn { color: red; background: blue; }
.btn:hover, .card > .title { color: green }
#main .x[data-y] { margin: 0 }
:where(.p .q) { padding: 0 }
.parent { color: red; &:hover { color: blue } .child { color: green } }
@media (min-width: 40em) { .btn { padding: 1px } }
@container (min-width: 10px) { .card { gap: 1px } }
@keyframes spin { from { opacity: 0 } to { opacity: 1 } }
@font-face { font-family: X; src: url(x.woff2) }
@property --z { syntax: '*'; inherits: false }
`;

// ---- static analysis --------------------------------------------------------------------------

test('specificity follows the CSS rules: :is and :not take the strongest argument, :where counts 0, pseudo-elements count as types', needsParser, () => {
    assert.deepEqual(specOf('.a'), [0, 1, 0]);
    assert.deepEqual(specOf('#a .b:not(.c, #d) > p::before'), [2, 1, 2]);
    assert.deepEqual(specOf(':is(.a, #b) p'), [1, 0, 1]);
    assert.deepEqual(specOf(':where(.a .b) p'), [0, 0, 1]);
    assert.deepEqual(specOf('a[href]:hover'), [0, 2, 1]);
    assert.equal(formatSpecificity(specScalar([1, 2, 3])), '1,2,3');
    assert.ok(specScalar([0, 99, 99]) < specScalar([1, 0, 0]), 'an id outweighs any number of classes');
});

test('a nested rule has the specificity of :is(parent) child, a keyframe step is no rule', needsParser, () => {
    const css = '.parent { color: red; &:hover { color: blue } .child { color: green } } @keyframes k { from { opacity: 0 } to { opacity: 1 } }';
    const s = analyzeStylesheet(css, parser);
    assert.equal(s.rules, 3);
    assert.equal(s.selectors, 3);
    assert.deepEqual(s.specMax, [0, 2, 0]);
    assert.equal(s.declarations, 3, 'the keyframe declarations are not counted');
    assert.equal(s.keyframes, 1);
});

test('a nested rule adds the parent once per nesting selector, not for an ampersand inside an attribute value, and deep nesting stays cheap', needsParser, () => {
    assert.deepEqual(analyzeStylesheet('.parent { [data-label="A&B"] { color: red } }', parser).specMax, [0, 2, 0]);
    assert.deepEqual(analyzeStylesheet('.parent { & & { color: red } }', parser).specMax, [0, 2, 0]);
    // The parent counts where the nesting selector stands: :where(&) is 0, :not(&) takes the parent's specificity.
    // specMax would be decided by the parent, so the sum is read: parent + the nested selector's own specificity.
    // #parent [1,0,0] + :where(&).child [0,1,0]
    assert.deepEqual(analyzeStylesheet('#parent { :where(&).child { color: red } }', parser).specSum, [1, 1, 0]);
    // .parent [0,1,0] + :not(&) [0,1,0]
    assert.deepEqual(analyzeStylesheet('.parent { :not(&) { color: red } }', parser).specSum, [0, 2, 0]);
    // Twenty levels of two selectors each: a parent's text copied into its children would double twenty times.
    let open = '';
    let close = '';
    for (let i = 0; i < 20; i++) {
        open += `.a${i}, .b${i} { `;
        close += ' }';
    }
    const s = analyzeStylesheet(`${open}color: red;${close}`, parser);
    assert.equal(s.rules, 20);
    assert.deepEqual(s.specMax, [0, 20, 0]);
});

test('stylesheet statistics: rules, selectors, declarations, buckets, shapes, custom properties, layers and at-rules', needsParser, () => {
    const s = analyzeStylesheet(FIXTURE, parser);
    assert.deepEqual([s.rules, s.selectors, s.declarations], [11, 12, 13]);
    assert.deepEqual(s.specMax, [1, 2, 0], '#main .x[data-y]');
    assert.equal(s.buckets.where, 1, ':where(...) only');
    assert.equal(s.buckets.id, 1);
    assert.equal(s.buckets.type, 1, '`a`');
    assert.equal(Object.values(s.buckets).reduce((x, y) => x + y, 0), s.selectors, 'every selector is in exactly one bucket');
    assert.deepEqual([s.shapes.child, s.shapes.descendant, s.shapes.where, s.shapes.nesting, s.shapes.attribute, s.shapes.id], [1, 2, 1, 1, 1, 1]);
    assert.equal(s.shapes.single, 5, '.btn, .btn in @media, .card, .parent, .child');
    assert.equal(s.shapes.keyOther, 3, ':root, &:hover and :where(...) have no class, id or type to key on');
    assert.deepEqual([s.propsDefined, s.varUses, s.varNames.size], [2, 2, 2], '@property is not a definition');
    assert.deepEqual([s.layerStatements, s.layerBlocks, s.layerNames.size], [1, 1, 2]);
    assert.deepEqual([s.media, s.container, s.keyframes, s.fontFace, s.property], [1, 1, 1, 1, 1]);
});

test('cssMetrics gives flat ids with means over the selectors; an unparsable sheet only counts an error', needsParser, () => {
    const m = cssMetrics(analyzeStylesheet('.a { color: red } .a .b { color: blue }', parser));
    assert.equal(m['cssx.rules'], 2);
    assert.equal(m['cssx.spec.max'], specScalar([0, 2, 0]));
    assert.equal(m['cssx.spec.mean.b'], 1.5);
    assert.equal(m['cssx.shape.depthMean'], 1.5);
    assert.equal(m['cssx.shape.depthMax'], 2);
    const broken = analyzeStylesheet('.a { color: red', parser);
    assert.equal(broken.errors, 1);
    assert.equal(broken.rules, 0);
});

test('mergeStats adds counts, keeps the highest specificity and unites the name sets', needsParser, () => {
    const merged = mergeStats([analyzeStylesheet('.a { --x: 1 }', parser), analyzeStylesheet('#b .c { --x: 2; --y: 3 }', parser)]);
    assert.deepEqual([merged.rules, merged.selectors, merged.propsDefined, merged.propNames.size], [2, 2, 3, 2]);
    assert.deepEqual(merged.specMax, [1, 1, 0]);
});

test('analyzePage measures the CSS a page loads: linked files, @import and inline <style>, each stylesheet once', needsParser, async () => {
    const files = {
        'http://x.test/': '<html><head><link rel="stylesheet" href="/a.css"><style>.i { color: red }</style></head><body><p class="a">x</p></body></html>',
        'http://x.test/a.css': '@import "/b.css"; .a { color: red } .a .b { color: blue }',
        'http://x.test/b.css': '#c { margin: 0 }',
    };
    const fetcher = async (url) => (files[url] ? { status: 200, body: Buffer.from(files[url]), finalUrl: url } : { status: 404, body: Buffer.alloc(0) });
    const page = await analyzePage('http://x.test/', { fetcher, css: parser });
    assert.equal(page.metrics['cssx.rules'], 4);
    assert.equal(page.metrics['cssx.selectors'], 4);
    assert.equal(page.metrics['cssx.spec.max'], specScalar([1, 0, 0]));
    assert.deepEqual(page.files.filter((f) => f.type === 'css').map((f) => f.rules).sort(), [1, 2]);
    assert.equal(page.cssSheets.length, 3);
    const without = await analyzePage('http://x.test/', { fetcher });
    assert.equal(without.metrics['cssx.rules'], undefined, 'without the parser the sizes are still measured and the CSS metrics are left out');
});

// ---- trace analysis -----------------------------------------------------------------------------

const thread = (pid, tid, name) => ({ ph: 'M', name: 'thread_name', pid, tid, args: { name } });
const work = (name, ts, dur, tid = 10, args = {}) => ({ ph: 'X', name, pid: 1, tid, ts, dur, args });
const mark = (phase, ts) => ({ ph: 'R', name: `ds:${phase}-end`, pid: 1, tid: 10, ts });

test('summarizeTrace counts self time (a Layout nested in a style recalculation once), splits the phases at the marks and ignores other threads', () => {
    const events = [
        thread(1, 10, 'CrRendererMain'),
        thread(1, 11, 'Compositor'),
        work('UpdateLayoutTree', 1000, 500, 10, { elementCount: 10 }),
        work('Layout', 1100, 200), // nested: its 200 us are layout, not style
        work('Layout', 2000, 1000),
        work('UpdateLayoutTree', 3000, 100, 10, { elementCount: 5 }),
        work('Layout', 3000, 9999, 11), // not the renderer main thread
        mark('load', 1500),
        mark('interact', 2500),
        mark('resize', 5000),
    ];
    const t = summarizeTrace(events);
    assert.deepEqual(t.style, { ms: 0.4, count: 2, elements: 15 });
    assert.deepEqual([t.layout.ms, t.layout.count], [1.2, 2]);
    assert.deepEqual(t.phases, { load: 0.5, interact: 1, resize: 0.1 });
});

test('summarizeTrace without marks puts everything in the load phase', () => {
    const t = summarizeTrace([thread(1, 10, 'CrRendererMain'), work('Layout', 10, 2000)]);
    assert.deepEqual(t.phases, { load: 2 });
});

const stat = (selector, sheet, elapsed, attempts, fast, matches) => ({ selector, style_sheet_id: sheet, 'elapsed (us)': elapsed, match_attempts: attempts, fast_reject_count: fast, match_count: matches });
const statsEvent = (...timings) => ({ name: 'SelectorStats', ph: 'X', args: { selector_stats: { selector_timings: timings } } });

test('summarizeSelectorStats adds a selector over the events, leaves the user-agent sheet out and totals the rest', () => {
    const s = summarizeSelectorStats([
        statsEvent(stat('.a', 'style-sheet-1-1', 10, 100, 20, 5), stat('button:active', 'ua-style-sheet', 99, 999, 0, 0)),
        statsEvent(stat('.a', 'style-sheet-1-1', 5, 50, 10, 2), stat('.b', 'style-sheet-1-1', 1, 10, 0, 10)),
        { name: 'SelectorStats', ph: 'X', args: {} },
    ]);
    assert.deepEqual(s.selectors.get('.a'), { attempts: 150, fastReject: 30, matches: 7, elapsedUs: 15 });
    assert.equal(s.selectors.has('button:active'), false);
    assert.deepEqual(s.totals, { attempts: 160, fastReject: 30, matches: 17, elapsedUs: 16, selectors: 2 });
});

test('a run without SelectorStats records has no selector metrics; a record with no author selector is a real zero', () => {
    const missing = summarizeSelectorStats([{ name: 'SelectorStats', ph: 'X', args: {} }]);
    assert.equal(missing.recorded, false);
    assert.equal(Object.keys(aggregateTrace({ stats: [missing] }).metrics).some((id) => id.startsWith('rt.sel.')), false);
    const empty = summarizeSelectorStats([{ name: 'SelectorStats', ph: 'X', args: { selector_stats: { selector_timings: [] } } }]);
    assert.equal(aggregateTrace({ stats: [empty] }).metrics['rt.sel.attempts'], 0);
});

test('aggregateTrace takes the median of the runs, keeps their range and ranks the slowest selectors by their median time', () => {
    const run = (style, layout) => ({ style: { ms: style, count: 3, elements: 30 }, layout: { ms: layout, count: 2 }, phases: { load: style + layout } });
    const stats = (aUs, bUs) => summarizeSelectorStats([statsEvent(stat('.a', 's-1', aUs, 10, 5, 1), stat('.b', 's-1', bUs, 20, 0, 4))]);
    const r = aggregateTrace({ timing: [run(1, 1), run(3, 1), run(2, 1)], stats: [stats(5, 50), stats(7, 10), stats(6, 30)], interactions: 2 });
    assert.equal(r.metrics['rt.style.ms'], 2);
    assert.equal(r.metrics['rt.styleLayout.ms'], 3);
    assert.deepEqual([r.spread['rt.style.ms'].min, r.spread['rt.style.ms'].max], [1, 3]);
    assert.equal(r.metrics['rt.interactions'], 2);
    assert.equal(r.metrics['rt.sel.attempts'], 30);
    assert.equal(r.metrics['rt.sel.fastRejectRatio'], 5 / 30);
    assert.deepEqual(r.selectorTop.map((s) => [s.selector, s.elapsedUs]), [['.b', 30], ['.a', 6]]);
});

test('topSelectors and poolSelectors sort by time and add the pages of a side', () => {
    const page1 = new Map([['.a', { attempts: 1, fastReject: 0, matches: 1, elapsedUs: 5 }]]);
    const page2 = new Map([['.a', { attempts: 2, fastReject: 1, matches: 0, elapsedUs: 4 }], ['.b', { attempts: 1, fastReject: 0, matches: 0, elapsedUs: 7 }]]);
    const top = topSelectors(poolSelectors([page1, page2]), 1);
    assert.deepEqual(top, [{ selector: '.a', elapsedUs: 9, attempts: 3, fastReject: 1, matches: 1 }]);
});

test('summarizeCoverage totals the used characters and, with the parser, the used rules', needsParser, () => {
    const text = '.a { color: red } .b { color: blue } .c { color: green }';
    const second = text.indexOf('.b');
    const ranges = [{ start: 0, end: 17 }, { start: text.indexOf('.c'), end: text.length }];
    const c = summarizeCoverage([{ text, ranges }], parser);
    assert.deepEqual([c.total, c.used, c.rules, c.usedRules], [text.length, 17 + text.length - text.indexOf('.c'), 3, 2]);
    assert.ok(second > 0);
    assert.deepEqual(summarizeCoverage([{ text, ranges }]), { total: text.length, used: c.used, rules: null, usedRules: null });
});

test('the highest specificity of several pages is the highest of them, not their mean', () => {
    const m = meanMetrics([{ 'cssx.spec.max': specScalar([0, 2, 0]), 'cssx.rules': 10 }, { 'cssx.spec.max': specScalar([0, 5, 1]), 'cssx.rules': 20 }]);
    assert.equal(formatSpecificity(m['cssx.spec.max']), '0,5,1');
    assert.equal(m['cssx.rules'], 15);
});

test('meanSpreads gives the mean over the pages of each page\'s lowest and highest run', () => {
    const s = (...values) => ({ median: values[1], min: Math.min(...values), max: Math.max(...values), values });
    const m = meanSpreads([{ spread: { x: s(1, 2, 3) } }, { spread: { x: s(3, 4, 7) } }, { spread: {} }]);
    assert.deepEqual([m.x.min, m.x.max, m.x.median], [2, 5, 3]);
});

// ---- report ------------------------------------------------------------------------------------

test('a runtime difference inside the range of the runs is marked as noise, one outside it as a change; the specificity row has no delta', () => {
    const spread = (...values) => ({ median: values[1], min: Math.min(...values), max: Math.max(...values), values });
    const tables = compareCategories(
        [RUNTIME_CATEGORY, { id: 'x', title: 'x', metrics: [{ id: 'cssx.spec.max', label: 'max', unit: 'spec', better: 'lower' }] }],
        { 'rt.style.ms': 2, 'rt.layout.ms': 2, 'cssx.spec.max': specScalar([0, 2, 0]) },
        { 'rt.style.ms': 2.4, 'rt.layout.ms': 5, 'cssx.spec.max': specScalar([0, 3, 0]) },
        { 'rt.style.ms': spread(1.5, 2, 2.5), 'rt.layout.ms': spread(1.8, 2, 2.2) },
        { 'rt.style.ms': spread(2, 2.4, 2.8), 'rt.layout.ms': spread(4.5, 5, 5.5) },
    );
    const row = (id) => tables.flatMap((t) => t.rows).find((r) => r.id === id);
    assert.equal(row('rt.style.ms').verdict, 'noise');
    assert.equal(row('rt.layout.ms').verdict, 'worse');
    assert.deepEqual([row('cssx.spec.max').abs, row('cssx.spec.max').pct, row('cssx.spec.max').verdict], [null, null, 'worse']);
});

const side = (label, rules, attempts) => ({
    label,
    source: label,
    kind: 'dir',
    build: null,
    warnings: [],
    metrics: { 'site.pages': 1, 'site.cssRules': rules },
    measured: null,
    selectorTop: [{ selector: '.a:hover', elapsedUs: 12.4, attempts, fastReject: 0, matches: 3 }],
    pages: [{ key: '/', url: 'http://x/', metrics: { 'cssx.rules': rules, 'cssx.spec.max': specScalar([0, 2, 0]), 'rt.styleLayout.ms': 4, 'rt.sel.attempts': attempts }, spread: {} }],
});

test('buildReport carries the CSS and style-work tables, the slowest selectors and the page rows', () => {
    const settings = { runs: 0, forms: [], serveEncoding: null, trace: { runs: 3 } };
    const report = buildReport({ a: side('Before', 100, 1000), b: side('After', 60, 400), settings, environment: { machine: 'm', node: 'v22', trace: { description: 'Chrome' } } });
    const rules = report.tables.find((t) => t.id === 'cssx').rows.find((r) => r.id === 'cssx.rules');
    assert.deepEqual([rules.a, rules.b, rules.pct, rules.verdict], [100, 60, -40, 'better']);
    assert.equal(report.tables.find((t) => t.id === 'rt').rows.find((r) => r.id === 'rt.sel.attempts').verdict, 'better');
    assert.ok(report.biggest.better.some((r) => r.id === 'cssx.rules'));
    const md = renderMarkdown(report);
    assert.match(md, /## Slowest selectors A/);
    assert.match(md, /`\.a:hover` \| 12 µs/);
    assert.match(md, /Style trace: 3 run\(s\)/);
    assert.match(md, /\| Highest specificity .* \| 0,2,0 \| 0,2,0 \| – \| – \| = \|/);
    assert.match(renderSelectorTable(report.selectors.a), /\| Selector \| Match time/);
});

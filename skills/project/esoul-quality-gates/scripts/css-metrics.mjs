/**
 * CSS complexity and style work of a page, for `compare-builds.mjs`. Node >= 22.
 *
 * Static: a real CSS parser (postcss, postcss-selector-parser, @csstools/selector-specificity; loaded at runtime from
 * ~/.cache/esoul-uat, `INSTALL_CSS_PARSER`) walks the stylesheets and `<style>` blocks of a page: rules, selectors,
 * declarations, specificity (max, mean, distribution), selector shapes, custom properties, `@layer`, `@media`, `@container`.
 *
 * Runtime: a local Chrome driven by Playwright loads the page and records a trace (Recalculate Style = `UpdateLayoutTree`,
 * `Layout`, and with the `disabled-by-default-blink.debug` category Chrome's own selector statistics) over the load, a scripted
 * interaction (dialogs and menus, or a script) and a viewport resize; a separate pass records the CSS coverage.
 * The trace summaries are pure functions of the trace events, so they are tested without a browser.
 */
import { importPackage, loadPlaywright, cacheRoot } from './web.mjs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export const INSTALL_CSS_PARSER = `npm install --prefix ${cacheRoot} postcss@8 postcss-selector-parser@7 @csstools/selector-specificity@6`;

// ---------------------------------------------------------------------------------------------
// Metric catalogue

const def = (id, label, unit, better = 'lower', extra = {}) => ({ id, label, unit, better, ...extra });
/** Counts that describe the stylesheet but are not a verdict in themselves: left out of the summary of the biggest deltas. */
const info = (id, label, unit = 'count', better = 'none') => def(id, label, unit, better, { summary: false });

export const CSS_CATEGORIES = [
    {
        id: 'cssx',
        title: 'CSS complexity (static: the stylesheets and `<style>` blocks a page loads)',
        metrics: [
            def('cssx.rules', 'Style rules', 'count'),
            def('cssx.selectors', 'Selectors (complex selectors, one per comma-separated item)', 'count'),
            def('cssx.declarations', 'Declarations (in style rules)', 'count'),
            def('cssx.declPerRule', 'Declarations per rule', 'mean', 'none', { summary: false }),
        ],
    },
    {
        id: 'cssx.spec',
        title: 'CSS specificity (a nested rule counts as `:is(parent) child`; `:where()` counts as 0)',
        metrics: [
            def('cssx.spec.max', 'Highest specificity (ids, classes, types)', 'spec'),
            def('cssx.spec.mean.a', 'Mean ids per selector', 'mean'),
            def('cssx.spec.mean.b', 'Mean classes, attributes, pseudo-classes per selector', 'mean'),
            def('cssx.spec.mean.c', 'Mean types, pseudo-elements per selector', 'mean'),
            info('cssx.spec.where', 'Selectors with specificity 0,0,0 (`:where()` only)'),
            info('cssx.spec.type', 'Selectors of types only (0,0,c)'),
            info('cssx.spec.one', 'Selectors with one class level (0,1,c)'),
            info('cssx.spec.two', 'Selectors with two class levels (0,2,c)'),
            info('cssx.spec.three', 'Selectors with three or more class levels (0,3+,c)'),
            def('cssx.spec.id', 'Selectors with an id (1+,b,c)', 'count', 'lower', { summary: false }),
        ],
    },
    {
        id: 'cssx.shape',
        title: 'CSS selector shapes (selectors that contain the feature, `:is()` and friends searched inside)',
        metrics: [
            info('cssx.shape.single', 'A lone class (`.a`)'),
            info('cssx.shape.type', 'A lone type (`a`)'),
            info('cssx.shape.compound', 'One compound of several simple selectors (`a.b:c`)'),
            info('cssx.shape.descendant', 'Descendant combinator (`a b`)'),
            info('cssx.shape.child', 'Child combinator (`a > b`)'),
            info('cssx.shape.sibling', 'Sibling combinator (`a + b`, `a ~ b`)'),
            info('cssx.shape.attribute', 'Attribute (`[a=b]`)'),
            info('cssx.shape.id', 'Id (`#a`)'),
            info('cssx.shape.universal', 'Universal (`*`)'),
            info('cssx.shape.pseudoClass', 'Other pseudo-class (`:hover`, `:focus-visible`, `:nth-child()`)'),
            info('cssx.shape.pseudoElement', 'Pseudo-element (`::before`)'),
            info('cssx.shape.is', '`:is()`'),
            info('cssx.shape.where', '`:where()`'),
            info('cssx.shape.has', '`:has()`'),
            info('cssx.shape.not', '`:not()`'),
            info('cssx.shape.nesting', 'Nesting (`&`)'),
            info('cssx.shape.keyOther', 'Rightmost compound without class, id or type (universal, attribute or pseudo-class only)'),
            def('cssx.shape.depthMean', 'Compound selectors per selector, mean', 'mean', 'none', { summary: false }),
            def('cssx.shape.depthMax', 'Compound selectors per selector, longest', 'count', 'none', { summary: false }),
        ],
    },
    {
        id: 'cssx.custom',
        title: 'Custom properties and at-rules (static)',
        metrics: [
            info('cssx.props.defined', 'Custom properties defined (declarations of `--x`)'),
            info('cssx.props.definedUnique', 'Custom property names defined'),
            info('cssx.var.uses', '`var()` uses'),
            info('cssx.var.unique', 'Custom property names used in `var()`'),
            info('cssx.layer.statements', '`@layer` statements (`@layer a, b;`)'),
            info('cssx.layer.blocks', '`@layer` blocks'),
            info('cssx.layer.names', 'Distinct layer names'),
            info('cssx.media', '`@media` rules'),
            info('cssx.container', '`@container` rules'),
            info('cssx.supports', '`@supports` rules'),
            info('cssx.keyframes', '`@keyframes` rules'),
            info('cssx.fontFace', '`@font-face` rules'),
            info('cssx.property', '`@property` rules'),
        ],
    },
];

/** Whole-build CSS complexity of a directory (every .css file, also those no page loads). */
export const DIR_CSS_METRICS = [def('dir.css.rules', 'CSS style rules', 'count'), def('dir.css.selectors', 'CSS selectors', 'count'), def('dir.css.declarations', 'CSS declarations', 'count'), def('dir.css.specMax', 'CSS highest specificity', 'spec')];

/** Site level: the unique stylesheets of all pages of a build. */
export const SITE_CSS_METRICS = [def('site.cssRules', 'Unique CSS style rules', 'count'), def('site.cssSelectors', 'Unique CSS selectors', 'count'), def('site.cssDeclarations', 'Unique CSS declarations', 'count'), def('site.cssSpecMax', 'Unique CSS highest specificity', 'spec')];

const rt = (id, label, unit = 'ms1', better = 'lower', extra = {}) => def(`rt.${id}`, label, unit, better, { noisy: true, ...extra });

export const RUNTIME_CATEGORY = {
    id: 'rt',
    title: 'Style work in Chrome (trace of load, interactions and a resize; real CPU unless slowed; median of the runs, range in parentheses)',
    metrics: [
        rt('style.ms', 'Recalculate Style (UpdateLayoutTree), self time'),
        rt('style.count', 'Recalculate Style events', 'count'),
        rt('style.elements', 'Elements styled (sum of the events)', 'count'),
        rt('layout.ms', 'Layout, self time'),
        rt('layout.count', 'Layout events', 'count'),
        rt('styleLayout.ms', 'Recalculate Style + Layout'),
        rt('phase.load.ms', 'Style + Layout during load'),
        rt('phase.interact.ms', 'Style + Layout during the interactions'),
        rt('phase.resize.ms', 'Style + Layout during the resize'),
        rt('interactions', 'Interactions performed (dialog, menu, script)', 'count', 'none', { summary: false }),
        rt('sel.attempts', 'Selector match attempts (author CSS)', 'count', 'lower', { noisy: false }),
        rt('sel.fastReject', 'Fast rejects (bloom filter, before matching)', 'count', 'none', { noisy: false, summary: false }),
        rt('sel.fastRejectRatio', 'Fast reject share of the attempts', 'ratio', 'none', { noisy: false, summary: false }),
        rt('sel.matches', 'Selector matches', 'count', 'none', { noisy: false, summary: false }),
        rt('sel.unique', 'Selectors tried at least once', 'count', 'none', { noisy: false, summary: false }),
        rt('sel.elapsed', 'Selector matching time (stats pass; inflated by the statistics themselves)', 'ms1'),
        rt('cov.totalBytes', 'CSS in the style sheets Playwright captured (characters; <style> inserted by script without a sourceURL is not captured)', 'count', 'lower', { noisy: false }),
        rt('cov.usedBytes', 'CSS used by this load (characters)', 'count', 'none', { noisy: false, summary: false }),
        rt('cov.usedRatio', 'Used share of the CSS', 'ratio', 'higher', { noisy: false }),
        rt('cov.rules', 'Style rules in the captured style sheets', 'count', 'lower', { noisy: false }),
        rt('cov.usedRules', 'Style rules used', 'count', 'none', { noisy: false, summary: false }),
        rt('cov.charsPerUsedRule', 'CSS characters shipped per used rule', 'mean', 'lower', { noisy: false }),
    ],
};

export const CSS_PAGE_METRICS = ['cssx.rules', 'cssx.selectors', 'cssx.spec.max'];
export const RUNTIME_PAGE_METRICS = ['rt.styleLayout.ms', 'rt.sel.attempts'];

// ---------------------------------------------------------------------------------------------
// Specificity numbers

/** One number out of (a, b, c) that orders like the triple: a * 1e6 + b * 1e3 + c. */
export const specScalar = ([a, b, c]) => a * 1e6 + b * 1e3 + c;

/** `a,b,c` of a scalar made by specScalar. */
export function formatSpecificity(value) {
    if (!Number.isFinite(value)) return '–';
    const a = Math.floor(value / 1e6);
    const b = Math.floor((value % 1e6) / 1e3);
    return `${a},${b},${value % 1e3}`;
}

// ---------------------------------------------------------------------------------------------
// Static analysis

let parserPromise = null;

/** { postcss, selectorParser, selectorSpecificity } from the cache, null when a package is missing (`INSTALL_CSS_PARSER`). */
export function loadCssParser() {
    parserPromise ??= (async () => {
        const [postcss, selectorParser, specificity] = await Promise.all([importPackage('postcss'), importPackage('postcss-selector-parser'), importPackage('@csstools/selector-specificity')]);
        if (!postcss?.default?.parse || typeof selectorParser?.default !== 'function' || typeof specificity?.selectorSpecificity !== 'function') return null;
        return { postcss: postcss.default, selectorParser: selectorParser.default, selectorSpecificity: specificity.selectorSpecificity };
    })();
    return parserPromise;
}

const SHAPES = ['single', 'type', 'compound', 'descendant', 'child', 'sibling', 'attribute', 'id', 'universal', 'pseudoClass', 'pseudoElement', 'is', 'where', 'has', 'not', 'nesting', 'keyOther'];
const BUCKETS = ['where', 'type', 'one', 'two', 'three', 'id'];
const LEGACY_PSEUDO_ELEMENTS = new Set([':before', ':after', ':first-line', ':first-letter']);
const IS_LIKE = new Set(['is', 'matches', '-webkit-any', '-moz-any']);

export function emptyStats() {
    return {
        rules: 0,
        selectors: 0,
        declarations: 0,
        specSum: [0, 0, 0],
        specMax: [0, 0, 0],
        buckets: Object.fromEntries(BUCKETS.map((b) => [b, 0])),
        shapes: Object.fromEntries(SHAPES.map((s) => [s, 0])),
        depthSum: 0,
        depthMax: 0,
        propsDefined: 0,
        propNames: new Set(),
        varUses: 0,
        varNames: new Set(),
        layerStatements: 0,
        layerBlocks: 0,
        layerNames: new Set(),
        media: 0,
        container: 0,
        supports: 0,
        keyframes: 0,
        fontFace: 0,
        property: 0,
        errors: 0,
    };
}

const compareSpec = (x, y) => specScalar(x) - specScalar(y);

/** Shape of one parsed complex selector: { shapes: Set, compounds }. */
function inspectSelector(selector) {
    const found = new Set();
    selector.walk((node) => {
        switch (node.type) {
            case 'id':
                found.add('id');
                break;
            case 'attribute':
                found.add('attribute');
                break;
            case 'universal':
                found.add('universal');
                break;
            case 'nesting':
                found.add('nesting');
                break;
            case 'combinator': {
                const v = node.value.trim();
                found.add(v === '' ? 'descendant' : v === '>' ? 'child' : v === '+' || v === '~' ? 'sibling' : 'descendant');
                break;
            }
            case 'pseudo': {
                const v = node.value.toLowerCase();
                if (v.startsWith('::') || LEGACY_PSEUDO_ELEMENTS.has(v)) found.add('pseudoElement');
                else if (IS_LIKE.has(v.slice(1))) found.add('is');
                else if (v === ':where') found.add('where');
                else if (v === ':has') found.add('has');
                else if (v === ':not') found.add('not');
                else found.add('pseudoClass');
                break;
            }
            default:
        }
    });
    // top-level compounds (a leading combinator of a nested selector opens no compound)
    const compounds = [];
    let current = [];
    for (const node of selector.nodes) {
        if (node.type === 'comment') continue;
        if (node.type === 'combinator') {
            if (current.length) compounds.push(current);
            current = [];
        } else current.push(node);
    }
    if (current.length) compounds.push(current);
    const only = compounds.length === 1 ? compounds[0] : null;
    if (only?.length === 1 && only[0].type === 'class') found.add('single');
    else if (only?.length === 1 && only[0].type === 'tag') found.add('type');
    else if (only && only.length > 1) found.add('compound');
    const key = compounds.at(-1) ?? [];
    if (!key.some((n) => n.type === 'class' || n.type === 'id' || n.type === 'tag')) found.add('keyOther');
    return { shapes: found, compounds: compounds.length };
}

const nearestRule = (node) => {
    for (let p = node.parent; p; p = p.parent) if (p.type === 'rule') return p;
    return null;
};

/** A selector, written as `:is(...)`, whose specificity is `triple` (ids, classes, types): what a nesting selector counts as. */
const specificityStandIn = (triple) => (triple[0] + triple[1] + triple[2] === 0 ? ':where(p)' : `:is(${[...Array(triple[0]).fill('#p'), ...Array(triple[1]).fill('.p'), ...Array(triple[2]).fill('p')].join(' ')})`);

/**
 * Statistics of one stylesheet: counts (rules, selectors, declarations), specificity (sums for the mean, maximum,
 * distribution), selector shapes, custom properties, at-rules. `parser` is `loadCssParser()`. A stylesheet that does not
 * parse counts `errors` and nothing else. The result is additive: see `mergeStats`.
 */
export function analyzeStylesheet(css, parser) {
    const { postcss, selectorParser, selectorSpecificity } = parser;
    const stats = emptyStats();
    let root;
    try {
        root = postcss.parse(css);
    } catch {
        stats.errors++;
        return stats;
    }
    const strongest = new WeakMap(); // rule -> the specificity triple of its strongest selector, the parent written in
    const steps = new WeakSet(); // keyframe steps: not style rules
    const parse = (text) => selectorParser().astSync(text);

    root.walk((node) => {
        if (node.type === 'atrule') {
            const name = node.name.toLowerCase().replace(/^-\w+-(?=keyframes)/, '');
            if (name === 'layer') {
                const names = node.params.split(',').map((n) => n.trim()).filter(Boolean);
                if (node.nodes) stats.layerBlocks++;
                else stats.layerStatements++;
                for (const n of names) stats.layerNames.add(n);
            } else if (name === 'media') stats.media++;
            else if (name === 'container') stats.container++;
            else if (name === 'supports') stats.supports++;
            else if (name === 'keyframes') stats.keyframes++;
            else if (name === 'font-face') stats.fontFace++;
            else if (name === 'property') stats.property++;
            return;
        }
        if (node.type === 'decl') {
            for (const m of node.value.matchAll(/var\(\s*(--[^\s,)]+)/g)) {
                stats.varUses++;
                stats.varNames.add(m[1]);
            }
            const inProperty = node.parent?.type === 'atrule' && node.parent.name.toLowerCase() === 'property';
            if (node.prop.startsWith('--') && !inProperty) {
                stats.propsDefined++;
                stats.propNames.add(node.prop);
            }
            const rule = nearestRule(node);
            if (rule && !steps.has(rule)) stats.declarations++;
            return;
        }
        if (node.type !== 'rule') return;
        if (node.parent?.type === 'atrule' && /keyframes$/i.test(node.parent.name)) {
            steps.add(node);
            return;
        }
        stats.rules++;
        const parentRule = nearestRule(node);
        // What `&` stands for is :is(parent), whose specificity is that of the parent's strongest selector: carry that triple down, not the parent's selector text (which would double with every level).
        const parentSpec = parentRule ? strongest.get(parentRule) ?? null : null;
        let ast;
        try {
            ast = parse(node.selector);
        } catch {
            stats.errors++;
            strongest.set(node, parentSpec ?? [0, 0, 0]);
            return;
        }
        let ruleMax = [0, 0, 0];
        for (const selector of ast.nodes) {
            stats.selectors++;
            const { shapes, compounds } = inspectSelector(selector);
            for (const s of shapes) stats.shapes[s]++;
            stats.depthSum += compounds;
            stats.depthMax = Math.max(stats.depthMax, compounds);
            let spec;
            if (parentSpec) {
                // Each nesting selector (an AST node, never a character inside an attribute value) is replaced, in its place, by :is() of a selector that has the parent's specificity, so :where(&) stays 0 and :not(&) takes the parent's; with none, the parent is the implicit ancestor.
                const copy = selector.clone();
                const nests = [];
                copy.walkNesting((n) => {
                    nests.push(n);
                });
                for (const n of nests) n.replaceWith(parse(specificityStandIn(parentSpec)).nodes[0].nodes[0]);
                spec = selectorSpecificity(copy);
                if (nests.length === 0) spec = { a: spec.a + parentSpec[0], b: spec.b + parentSpec[1], c: spec.c + parentSpec[2] };
            } else {
                spec = selectorSpecificity(selector); // a nesting selector (&) adds nothing itself
            }
            const triple = [spec.a, spec.b, spec.c];
            for (let i = 0; i < 3; i++) stats.specSum[i] += triple[i];
            if (compareSpec(triple, stats.specMax) > 0) stats.specMax = triple;
            if (compareSpec(triple, ruleMax) > 0) ruleMax = triple;
            const bucket = spec.a > 0 ? 'id' : spec.b === 0 && spec.c === 0 ? 'where' : spec.b === 0 ? 'type' : spec.b === 1 ? 'one' : spec.b === 2 ? 'two' : 'three';
            stats.buckets[bucket]++;
        }
        strongest.set(node, ruleMax);
    });
    return stats;
}

/** One stats object over several stylesheets: sums add, the maximum is the largest, name sets are united. */
export function mergeStats(list) {
    const out = emptyStats();
    for (const s of list) {
        for (const k of ['rules', 'selectors', 'declarations', 'depthSum', 'propsDefined', 'varUses', 'layerStatements', 'layerBlocks', 'media', 'container', 'supports', 'keyframes', 'fontFace', 'property', 'errors']) out[k] += s[k];
        for (let i = 0; i < 3; i++) out.specSum[i] += s.specSum[i];
        if (compareSpec(s.specMax, out.specMax) > 0) out.specMax = s.specMax;
        out.depthMax = Math.max(out.depthMax, s.depthMax);
        for (const k of BUCKETS) out.buckets[k] += s.buckets[k];
        for (const k of SHAPES) out.shapes[k] += s.shapes[k];
        for (const k of ['propNames', 'varNames', 'layerNames']) for (const n of s[k]) out[k].add(n);
    }
    return out;
}

/** Flat metric bag (`cssx.*`) of a stats object. */
export function cssMetrics(stats) {
    const per = (sum, n) => (n ? sum / n : 0);
    const m = {
        'cssx.rules': stats.rules,
        'cssx.selectors': stats.selectors,
        'cssx.declarations': stats.declarations,
        'cssx.declPerRule': per(stats.declarations, stats.rules),
        'cssx.spec.max': specScalar(stats.specMax),
        'cssx.spec.mean.a': per(stats.specSum[0], stats.selectors),
        'cssx.spec.mean.b': per(stats.specSum[1], stats.selectors),
        'cssx.spec.mean.c': per(stats.specSum[2], stats.selectors),
        'cssx.spec.id': stats.buckets.id,
        'cssx.shape.depthMean': per(stats.depthSum, stats.selectors),
        'cssx.shape.depthMax': stats.depthMax,
        'cssx.props.defined': stats.propsDefined,
        'cssx.props.definedUnique': stats.propNames.size,
        'cssx.var.uses': stats.varUses,
        'cssx.var.unique': stats.varNames.size,
        'cssx.layer.statements': stats.layerStatements,
        'cssx.layer.blocks': stats.layerBlocks,
        'cssx.layer.names': stats.layerNames.size,
        'cssx.media': stats.media,
        'cssx.container': stats.container,
        'cssx.supports': stats.supports,
        'cssx.keyframes': stats.keyframes,
        'cssx.fontFace': stats.fontFace,
        'cssx.property': stats.property,
    };
    for (const b of BUCKETS.filter((x) => x !== 'id')) m[`cssx.spec.${b}`] = stats.buckets[b];
    for (const s of SHAPES) m[`cssx.shape.${s}`] = stats.shapes[s];
    return m;
}

/** Site-level bag of the unique stylesheets of a build (`site.css*`). */
export const siteCssMetrics = (stats) => ({ 'site.cssRules': stats.rules, 'site.cssSelectors': stats.selectors, 'site.cssDeclarations': stats.declarations, 'site.cssSpecMax': specScalar(stats.specMax) });

/** `dir.css.*` of every stylesheet of a build directory: `read(path) -> string`. `dir.css.parseErrors` counts what did not parse (no row of its own: the report warns). */
export function directoryCssMetrics(paths, read, parser) {
    const stats = mergeStats(paths.map((p) => analyzeStylesheet(read(p), parser)));
    return { 'dir.css.rules': stats.rules, 'dir.css.selectors': stats.selectors, 'dir.css.declarations': stats.declarations, 'dir.css.specMax': specScalar(stats.specMax), 'dir.css.parseErrors': stats.errors };
}

// ---------------------------------------------------------------------------------------------
// Trace analysis (pure)

export const PHASES = ['load', 'interact', 'resize'];
const WORK = new Set(['UpdateLayoutTree', 'Layout']);

/**
 * Style and layout work out of Chrome trace events: self time (nested Layout inside a style recalculation, as container queries
 * cause, is counted once) and counts of `UpdateLayoutTree` (Recalculate Style) and `Layout` on the renderer main threads, and
 * the time per phase: the events before the mark `ds:load-end` are load, up to `ds:interact-end` the interactions, up to
 * `ds:resize-end` the resize. Returns { style: { ms, count, elements }, layout: { ms, count }, phases: { load, interact?, resize? } (ms) }.
 */
export function summarizeTrace(events) {
    const mainThreads = new Set();
    for (const e of events) if (e.ph === 'M' && e.name === 'thread_name' && e.args?.name === 'CrRendererMain') mainThreads.add(`${e.pid}:${e.tid}`);
    const marks = {};
    for (const e of events) {
        const m = /^ds:(load|interact|resize)-end$/.exec(e.name ?? '');
        if (m && !(m[1] in marks)) marks[m[1]] = e.ts;
    }
    const bounds = PHASES.filter((p) => p in marks).map((p) => [p, marks[p]]);
    const phaseOf = (ts) => bounds.find(([, end]) => ts < end)?.[0] ?? bounds.at(-1)?.[0] ?? 'load';

    const byThread = new Map();
    for (const e of events) {
        if (e.ph !== 'X' || !WORK.has(e.name) || !Number.isFinite(e.dur) || !mainThreads.has(`${e.pid}:${e.tid}`)) continue;
        const key = `${e.pid}:${e.tid}`;
        if (!byThread.has(key)) byThread.set(key, []);
        byThread.get(key).push(e);
    }
    const out = { style: { ms: 0, count: 0, elements: 0 }, layout: { ms: 0, count: 0 }, phases: Object.fromEntries(bounds.map(([p]) => [p, 0])) };
    if (!('load' in out.phases)) out.phases.load = 0;
    const settle = (frame) => {
        const self = (frame.e.dur - frame.children) / 1000;
        const bucket = frame.e.name === 'Layout' ? out.layout : out.style;
        bucket.ms += self;
        bucket.count++;
        if (frame.e.name === 'UpdateLayoutTree') bucket.elements += frame.e.args?.elementCount ?? 0;
        out.phases[phaseOf(frame.e.ts)] += self;
    };
    for (const list of byThread.values()) {
        list.sort((x, y) => x.ts - y.ts || y.dur - x.dur);
        const stack = [];
        for (const e of list) {
            while (stack.length && stack.at(-1).end <= e.ts) settle(stack.pop());
            if (stack.length) stack.at(-1).children += e.dur;
            stack.push({ e, end: e.ts + e.dur, children: 0 });
        }
        while (stack.length) settle(stack.pop());
    }
    return out;
}

/** Selector statistics of Chrome (`SelectorStats` events, category disabled-by-default-blink.debug): author stylesheets only, per selector text. `recorded` is false when no event carried the statistics. */
export function summarizeSelectorStats(events) {
    const selectors = new Map();
    const totals = { attempts: 0, fastReject: 0, matches: 0, elapsedUs: 0 };
    let recorded = false;
    for (const e of events) {
        if (e.name !== 'SelectorStats') continue;
        const timings = e.args?.selector_stats?.selector_timings;
        if (!Array.isArray(timings)) continue;
        recorded = true;
        for (const s of timings) {
            if (String(s.style_sheet_id).startsWith('ua-')) continue;
            const row = selectors.get(s.selector) ?? { attempts: 0, fastReject: 0, matches: 0, elapsedUs: 0 };
            row.attempts += s.match_attempts ?? 0;
            row.fastReject += s.fast_reject_count ?? 0;
            row.matches += s.match_count ?? 0;
            row.elapsedUs += s['elapsed (us)'] ?? 0;
            selectors.set(s.selector, row);
        }
    }
    for (const row of selectors.values()) for (const k of Object.keys(totals)) totals[k] += row[k];
    return { totals: { ...totals, selectors: selectors.size }, selectors, recorded };
}

const medianOf = (values) => {
    const v = values.filter(Number.isFinite).sort((a, b) => a - b);
    if (!v.length) return null;
    const mid = v.length >> 1;
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
};

const spreadOf = (values) => {
    const v = values.filter(Number.isFinite);
    return v.length ? { median: medianOf(v), min: Math.min(...v), max: Math.max(...v), values: v } : null;
};

/** Coverage summary of Playwright's CSS coverage entries `[{ url, text, ranges: [{ start, end }] }]`; rules are counted when the parser is given. */
export function summarizeCoverage(entries, parser = null) {
    let total = 0;
    let used = 0;
    let rules = 0;
    let usedRules = 0;
    for (const entry of entries) {
        const text = entry.text ?? '';
        total += text.length;
        const ranges = entry.ranges ?? [];
        for (const r of ranges) used += r.end - r.start;
        if (!parser) continue;
        let root;
        try {
            root = parser.postcss.parse(text);
        } catch {
            continue;
        }
        root.walk((node) => {
            if (node.type !== 'rule' || (node.parent?.type === 'atrule' && /keyframes$/i.test(node.parent.name))) return;
            rules++;
            const at = node.source?.start?.offset;
            if (at !== undefined && ranges.some((r) => r.start <= at && at < r.end)) usedRules++;
        });
    }
    return { total, used, rules: parser ? rules : null, usedRules: parser ? usedRules : null };
}

/**
 * Metrics, spreads and the slowest selectors out of the passes of one page. `timing` and `stats` are lists of the
 * `summarizeTrace` and `summarizeSelectorStats` results (one per run), `coverage` a `summarizeCoverage` result or null.
 * Returns { metrics, spread, selectorTop: [{ selector, elapsedUs, attempts, fastReject, matches }] (top `limit` by elapsed time,
 * each field the median of the runs), selectorAll: Map for pooling over pages }.
 */
export function aggregateTrace({ timing = [], stats = [], coverage = null, interactions = null }, limit = 10) {
    const metrics = {};
    const spread = {};
    const put = (id, values) => {
        const s = spreadOf(values);
        if (s) {
            metrics[id] = s.median;
            spread[id] = s;
        }
    };
    if (timing.length) {
        put('rt.style.ms', timing.map((t) => t.style.ms));
        put('rt.style.count', timing.map((t) => t.style.count));
        put('rt.style.elements', timing.map((t) => t.style.elements));
        put('rt.layout.ms', timing.map((t) => t.layout.ms));
        put('rt.layout.count', timing.map((t) => t.layout.count));
        put('rt.styleLayout.ms', timing.map((t) => t.style.ms + t.layout.ms));
        for (const p of PHASES) if (timing.some((t) => p in t.phases)) put(`rt.phase.${p}.ms`, timing.map((t) => t.phases[p] ?? 0));
    }
    if (interactions !== null) metrics['rt.interactions'] = interactions;
    const selectorAll = new Map();
    // A run without any SelectorStats record (the event is missing or has another shape) says nothing about selector work: no value, not a zero.
    const recorded = stats.filter((s) => s.recorded !== false);
    if (recorded.length) {
        put('rt.sel.attempts', recorded.map((s) => s.totals.attempts));
        put('rt.sel.fastReject', recorded.map((s) => s.totals.fastReject));
        put('rt.sel.fastRejectRatio', recorded.map((s) => (s.totals.attempts ? s.totals.fastReject / s.totals.attempts : null)));
        put('rt.sel.matches', recorded.map((s) => s.totals.matches));
        put('rt.sel.unique', recorded.map((s) => s.totals.selectors));
        put('rt.sel.elapsed', recorded.map((s) => s.totals.elapsedUs / 1000));
        const keys = new Set(recorded.flatMap((s) => [...s.selectors.keys()]));
        for (const key of keys) {
            const field = (f) => medianOf(recorded.map((s) => s.selectors.get(key)?.[f] ?? 0));
            selectorAll.set(key, { attempts: field('attempts'), fastReject: field('fastReject'), matches: field('matches'), elapsedUs: field('elapsedUs') });
        }
    }
    if (coverage) {
        metrics['rt.cov.totalBytes'] = coverage.total;
        metrics['rt.cov.usedBytes'] = coverage.used;
        if (coverage.total) metrics['rt.cov.usedRatio'] = coverage.used / coverage.total;
        if (coverage.rules !== null) {
            metrics['rt.cov.rules'] = coverage.rules;
            metrics['rt.cov.usedRules'] = coverage.usedRules;
            if (coverage.usedRules) metrics['rt.cov.charsPerUsedRule'] = coverage.total / coverage.usedRules;
        }
    }
    return { metrics, spread, selectorTop: topSelectors(selectorAll, limit), selectorAll };
}

/** The `limit` slowest selectors of a Map selector -> { attempts, fastReject, matches, elapsedUs }. */
export function topSelectors(map, limit = 10) {
    return [...map]
        .map(([selector, v]) => ({ selector, elapsedUs: v.elapsedUs, attempts: v.attempts, fastReject: v.fastReject, matches: v.matches }))
        .sort((x, y) => y.elapsedUs - x.elapsedUs || y.attempts - x.attempts || x.selector.localeCompare(y.selector))
        .slice(0, limit);
}

/** Sum of several selector maps (the pages of a side). */
export function poolSelectors(maps) {
    const out = new Map();
    for (const map of maps) {
        for (const [selector, v] of map) {
            const row = out.get(selector) ?? { attempts: 0, fastReject: 0, matches: 0, elapsedUs: 0 };
            for (const k of Object.keys(row)) row[k] += v[k];
            out.set(selector, row);
        }
    }
    return out;
}

// ---------------------------------------------------------------------------------------------
// Browser passes

export const VIEWPORT = { width: 1350, height: 940 };
export const SMALL_VIEWPORT = { width: 390, height: 844 };
export const TRACE_CATEGORIES = ['-*', 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing'];
export const STATS_CATEGORY = 'disabled-by-default-blink.debug';
/** What the built-in interactions open: dialogs, menus, disclosure buttons and `<summary>`. */
export const TRIGGERS = ['[aria-haspopup="dialog"]', '[command="show-modal"]', '[commandfor]', '[aria-haspopup="menu"]', '[aria-haspopup="true"]', 'button[aria-expanded]', '[aria-controls][aria-expanded]', 'summary'].join(',');
const PAUSE = { open: 250, close: 150, resize: 300 };

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Playwright plus a local Chrome, or null when either is missing. */
export async function launchChrome() {
    const playwright = await loadPlaywright();
    if (!playwright?.chromium) return null;
    return playwright.chromium.launch({ channel: 'chrome', headless: true });
}

/** Clicks up to `max` visible triggers open and closed again (Escape, else a second click). Returns the number that opened. */
export async function builtinInteractions(page, indexes) {
    let done = 0;
    for (const index of indexes) {
        const trigger = page.locator(TRIGGERS).nth(index);
        try {
            await trigger.click({ timeout: 2000 });
        } catch {
            continue;
        }
        done++;
        await sleep(PAUSE.open);
        await page.keyboard.press('Escape');
        await sleep(PAUSE.close);
        const stillOpen = await trigger.evaluate((el) => el.getAttribute('aria-expanded') === 'true' || el.closest('details')?.open === true).catch(() => false);
        if (stillOpen) {
            await trigger.click({ timeout: 2000 }).catch(() => {});
            await sleep(PAUSE.close);
        }
    }
    return done;
}

const mark = (page, name) => page.evaluate((n) => performance.mark(n), name);

/** Indexes (into `TRIGGERS`) of the first `max` visible, enabled triggers of the page. */
export const findTriggers = (page, max = 4) =>
    page.evaluate(
        ({ selector, limit }) => {
            const found = [];
            document.querySelectorAll(selector).forEach((el, i) => {
                if (found.length >= limit) return;
                const box = el.getBoundingClientRect();
                if (box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden' && !el.disabled && el.getAttribute('aria-disabled') !== 'true') found.push(i);
            });
            return found;
        },
        { selector: TRIGGERS, limit: max },
    );

/** Loads a script given with `--interact`: its default export `async ({ page, url }) => void`. */
export async function loadInteractScript(file) {
    const module = await import(pathToFileURL(resolve(file)).href);
    if (typeof module.default !== 'function') throw new Error(`${file}: the default export must be an async function ({ page, url }) => {}.`);
    return module.default;
}

/**
 * One pass over a page in a fresh browser context: load, interactions, resize, with the marks `ds:<phase>-end` in the
 * trace. `mode`: 'timing' (trace of the style and layout work), 'stats' (trace with Chrome's selector statistics, which slow the
 * style engine: read its counts, not its times) or 'coverage' (CSS coverage). `interact`: a function of `loadInteractScript`, or
 * null for the built-in dialog and menu interactions, or false for none. Returns { events | coverage, interactions }.
 */
export async function tracePass(browser, url, { mode, interact = null, resize = true, cpu = 1 }) {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    try {
        const page = await context.newPage();
        if (cpu > 1) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: cpu });
        await page.goto('about:blank');
        if (mode === 'coverage') await page.coverage.startCSSCoverage({ resetOnNavigation: false });
        else await browser.startTracing(page, { categories: mode === 'stats' ? [...TRACE_CATEGORIES, STATS_CATEGORY] : TRACE_CATEGORIES, screenshots: false });
        let interactions = 0;
        try {
            await page.goto(url, { waitUntil: 'load' });
            await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
            await sleep(300);
            const triggers = interact === null ? await findTriggers(page) : [];
            await mark(page, 'ds:load-end');
            if (interact === null) interactions = await builtinInteractions(page, triggers);
            else if (interact) {
                await interact({ page, url });
                interactions = 1;
            }
            if (interact !== false) await mark(page, 'ds:interact-end');
            if (resize) {
                await page.setViewportSize(SMALL_VIEWPORT);
                await sleep(PAUSE.resize);
                await page.setViewportSize(VIEWPORT);
                await sleep(PAUSE.resize);
                await mark(page, 'ds:resize-end');
            }
        } catch (error) {
            if (mode === 'coverage') await page.coverage.stopCSSCoverage().catch(() => {});
            else await browser.stopTracing().catch(() => {});
            throw error;
        }
        if (mode === 'coverage') return { coverage: await page.coverage.stopCSSCoverage(), interactions };
        const trace = JSON.parse((await browser.stopTracing()).toString('utf8'));
        return { events: Array.isArray(trace) ? trace : trace.traceEvents ?? [], interactions };
    } finally {
        await context.close();
    }
}

// Self-test of compare-builds.mjs (no browser, loopback server only): node --test scripts/compare-builds.test.mjs
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';

import {
    aggregateRuns,
    analyzeCss,
    analyzeHtml,
    analyzePage,
    analyzeViteManifest,
    biggestDeltas,
    buildReport,
    classifyPath,
    compareCategories,
    delta,
    differingConditions,
    directoryMetrics,
    discoverPages,
    formatDelta,
    formatPct,
    formatValue,
    httpFetcher,
    median,
    meanMetrics,
    muteRuntimeRows,
    pageKey,
    pairedMeans,
    pairPages,
    parseJsImports,
    renderMarkdown,
    sizesOf,
    startStaticServer,
    summarizeLhr,
    verdict,
    viteCategory,
} from './compare-builds.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'compare-builds-'));

function writeTree(root, files) {
    for (const [path, content] of Object.entries(files)) {
        mkdirSync(join(root, path, '..'), { recursive: true });
        writeFileSync(join(root, path), content);
    }
}

// ---- delta math ----------------------------------------------------------------------------------

test('median and aggregateRuns keep the median and the spread of the runs', () => {
    assert.equal(median([3, 1, 2]), 2);
    assert.equal(median([4, 1, 3, 2]), 2.5);
    assert.equal(median([null, 5]), 5);
    assert.equal(median([]), null);
    const agg = aggregateRuns([{ lcp: 1000, cls: 0 }, { lcp: 3000, cls: 0 }, { lcp: 2000, cls: 0.1 }]);
    assert.deepEqual([agg.lcp.median, agg.lcp.min, agg.lcp.max], [2000, 1000, 3000]);
    assert.equal(agg.fcp, undefined);
});

test('delta is B against A and has no percentage for a zero base', () => {
    assert.deepEqual(delta(200, 150), { abs: -50, pct: -25 });
    assert.deepEqual(delta(0, 10), { abs: 10, pct: null });
    assert.deepEqual(delta(null, 10), { abs: null, pct: null });
});

test('verdict follows the direction of the metric and ignores noise', () => {
    const lower = { better: 'lower', unit: 'bytes' };
    const higher = { better: 'higher', unit: 'score' };
    assert.equal(verdict(lower, 1000, 800), 'better');
    assert.equal(verdict(lower, 1000, 1200), 'worse');
    assert.equal(verdict(lower, 100000, 100500), 'same'); // 0.5 %
    assert.equal(verdict(higher, 80, 95), 'better');
    assert.equal(verdict(higher, 95, 80), 'worse');
    assert.equal(verdict({ better: 'lower', unit: 'cls' }, 0.001, 0.003), 'same');
    assert.equal(verdict({ better: 'none', unit: 'count' }, 1, 9), 'n/a');
    assert.equal(verdict(lower, 0, 5), 'worse'); // zero base: sign decides
    assert.equal(verdict(lower, null, 5), 'n/a');
});

test('formatters keep units readable and never print a signed zero', () => {
    assert.equal(formatValue('bytes', 1536), '1.5 KiB');
    assert.equal(formatValue('bytes', 12), '12 B');
    assert.equal(formatValue('ms', 1234), '1.23 s');
    assert.equal(formatValue('ms', 750.4), '750 ms');
    assert.equal(formatValue('cls', 0.0123), '0.012');
    assert.equal(formatValue('count', 12345), '12,345');
    assert.equal(formatValue('count', 8.333), '8.3');
    assert.equal(formatValue('bytes', null), '–');
    assert.equal(formatDelta('bytes', -2048), '-2.0 KiB');
    assert.equal(formatDelta('bytes', 2048), '+2.0 KiB');
    assert.equal(formatDelta('ms', -0.2), '0 ms');
    assert.equal(formatPct(-12.345), '-12.3 %');
    assert.equal(formatPct(null), '–');
});

// ---- static analysis -----------------------------------------------------------------------------

const PAGE = `<!doctype html><html lang="cs"><head>
<meta charset="utf-8"><title>Test <b> page</title>
<link rel="stylesheet" href="/a.css"><link rel="modulepreload" href="/m.js"><link rel="icon" href="/f.svg">
<link rel="preload" as="font" href="/font.woff2" crossorigin>
<style>.x{color:red}</style><script>var a=1;</script><script type="application/ld+json">{"a":1}</script>
<script type="module" src="/main.js"></script>
</head><body class="home dark">
<!-- <div class="ignored"> -->
<ul><li class="item">one<li class="item">two</ul>
<p>a<p>b <img src="/i.png" alt="" class="item"><br>
<svg><path d="M0 0"/></svg>
<astro-island component-url="/island.js" renderer-url="/render.js" style="display:none"><div style="x:y">in</div></astro-island>
<a href="/x" class='link  big'>x</a><img src="data:image/png;base64,AAAA">
</body></html>`;

test('analyzeHtml counts elements, depth, classes and style attributes', () => {
    const a = analyzeHtml(PAGE);
    assert.equal(a.classAttrs, 5);
    assert.equal(a.classChars, 'home dark'.length + 4 + 4 + 4 + 'link  big'.length);
    assert.deepEqual([...a.classNames].sort(), ['big', 'dark', 'home', 'item', 'link']);
    assert.equal(a.styleAttrs, 2);
    assert.equal(a.inlineStyles.length, 1);
    assert.equal(a.inlineScripts.length, 1); // json-ld is data, not script
    assert.ok(a.elements > 20 && !a.classNames.has('ignored'));
    // html > body > p > svg > path = 5; the optional end tags of li and p must not nest the siblings (else the depth grows)
    assert.equal(a.maxDepth, 5);
});

test('analyzeHtml finds the files a page loads and skips data URIs', () => {
    const refs = analyzeHtml(PAGE).refs.map((r) => `${r.type}:${r.url}`).sort();
    assert.deepEqual(refs, ['css:/a.css', 'fonts:/font.woff2', 'images:/f.svg', 'images:/i.png', 'js:/island.js', 'js:/m.js', 'js:/main.js', 'js:/render.js']);
});

test('analyzeCss picks one font per @font-face and separates images', () => {
    const css = `@import "./b.css";@font-face{font-family:a;src:url(/f.woff) format("woff"),url("/f.woff2") format("woff2")}
        .a{background:url(/bg.png)}.b{background:url(data:image/png;base64,AA)}.c{mask:url(#m)}@font-face{src:url(/g.ttf)}`;
    assert.deepEqual(analyzeCss(css), { imports: ['./b.css'], fonts: ['/f.woff2', '/g.ttf'], images: ['/bg.png'] });
});

test('parseJsImports follows static imports and re-exports only, never text inside strings, comments, templates or regular expressions', () => {
    const code = `import{a as b}from"./c.js";import "./side.js";export*from"./d.js";import x from '../up.js';import("./lazy.js");import y from"pkg";const s="import z from './str.js'";`;
    assert.deepEqual(parseJsImports(code).sort(), ['../up.js', './c.js', './d.js', './side.js']);
    const tricky = [
        '// import a from "./line.js"',
        '/* import b from "./block.js"; */',
        'const t = `import c from "./tpl.js" ${`nested ${"import d from \'./deep.js\'"}`}`;',
        'const r = /import e from "\\/rx.js"/.test(s) / 2;',
        'import f, { g as h } from "./named.js";',
        'export { i } from "./reexport.js";',
        'export * as j from "./ns.js";',
        'export const k = 1; export default function () {}',
        'const m = import.meta.url; await import("./dyn.js");',
        'import "./ch\\u0075nk.js";',
        'if (ready) /import g from "\\/ifrx.js"/.test(s);',
    ].join('\n');
    assert.deepEqual(parseJsImports(tricky).sort(), ['./chunk.js', './named.js', './ns.js', './reexport.js']);
});

test('analyzeHtml reads the first <base href>, which relative references resolve against', () => {
    const doc = analyzeHtml('<head><base target="_blank"><base href="/release/"><base href="/other/"><link rel="stylesheet" href="app.css"></head>');
    assert.equal(doc.base, '/release/');
    assert.equal(analyzeHtml('<link rel="stylesheet" href="app.css">').base, null);
});

test('classifyPath maps extensions to the build-directory types', () => {
    assert.deepEqual(['a/b.HTML', 'x.mjs', 'f.woff2', 'p.svg', 'a.js.map', 'robots.txt'].map(classifyPath), ['html', 'js', 'fonts', 'images', 'maps', 'other']);
});

test('sizesOf counts text compressed and binaries as stored', () => {
    const text = Buffer.from('a'.repeat(5000));
    const s = sizesOf(text);
    assert.equal(s.raw, 5000);
    assert.ok(s.gzip < 100 && s.brotli < s.gzip);
    assert.deepEqual(sizesOf(text, false), { raw: 5000, gzip: 5000, brotli: 5000 });
});

function fakeSite(files) {
    return async (url) => {
        const file = files[new URL(url).pathname];
        return file === undefined ? { status: 404, body: Buffer.alloc(0) } : { status: 200, body: Buffer.from(file), finalUrl: url };
    };
}

test('analyzePage follows CSS imports, fonts, scripts and their static imports once, and reports what is missing or external', async () => {
    const files = {
        '/': `<html><head><link rel="stylesheet" href="/a.css"><link rel="stylesheet" href="https://cdn.example.com/x.css"><link rel="stylesheet" href="/gone.css"><script type="module" src="/main.js"></script></head><body class="p"><img src="/i.png"></body></html>`,
        '/a.css': '@import "./b.css";@font-face{src:url(/f.woff2)}',
        '/b.css': 'body{color:red}',
        '/f.woff2': 'F'.repeat(300),
        '/main.js': 'import"./chunk.js";import{x}from"./util.js";',
        '/chunk.js': 'import"./util.js";console.log(1)',
        '/util.js': 'export const x=1',
        '/i.png': 'P'.repeat(100),
    };
    let fetches = 0;
    const base = fakeSite(files);
    const fetcher = async (u) => (fetches++, base(u));
    const cache = new Map();
    const page = await analyzePage('https://site.test/', { fetcher, cache });
    const m = page.metrics;
    assert.equal(m['css.files'], 2);
    assert.equal(m['js.files'], 3);
    assert.equal(m['fonts.files'], 1);
    assert.equal(m['fonts.bytes'], 300);
    assert.equal(m['images.bytes'], 100);
    assert.equal(m['transfer.requests'], 1 + 2 + 3 + 1 + 1);
    assert.equal(m['class.attrs'], 1);
    assert.equal(m['js.raw'], files['/main.js'].length + files['/chunk.js'].length + files['/util.js'].length);
    assert.equal(m['transfer.raw'], page.html.raw + m['css.raw'] + m['js.raw'] + 300 + 100);
    assert.deepEqual(page.missing, ['https://site.test/gone.css']);
    assert.deepEqual(page.external, ['https://cdn.example.com/x.css']);
    const before = fetches;
    await analyzePage('https://site.test/', { fetcher, cache });
    assert.equal(fetches - before, 1, 'files already measured are not fetched again');
});

test('analyzePage resolves references against <base href>, follows a redirect to the target for the files it imports, and counts a redirect to another origin as external', async () => {
    const files = {
        '/docs/page': '<html><head><base href="/release/"><link rel="stylesheet" href="app.css"><link rel="stylesheet" href="/go-cdn.css"><style>@import "inline.css";</style></head></html>',
        '/dist/app.css': '@import "./theme.css";',
        '/release/inline.css': 'i{}',
        '/dist/theme.css': 'a{}',
        '/docs/app.css': 'WRONG',
    };
    // /release/app.css redirects to /dist/app.css, so its import of ./theme.css is /dist/theme.css, not /release/theme.css.
    const redirects = { '/release/app.css': 'https://site.test/dist/app.css', '/go-cdn.css': 'https://cdn.example.com/x.css' };
    const plain = fakeSite(files);
    const fetcher = async (url) => {
        const to = redirects[new URL(url).pathname];
        if (!to) return plain(url);
        const target = to.startsWith('https://site.test') ? await plain(to) : { status: 200, body: Buffer.from('x') };
        return { ...target, finalUrl: to };
    };
    const page = await analyzePage('https://site.test/docs/page', { fetcher });
    assert.deepEqual(page.files.map((f) => f.url).sort(), ['/dist/theme.css', '/release/app.css', '/release/inline.css']);
    assert.deepEqual(page.external, ['https://cdn.example.com/x.css']);
    assert.deepEqual(page.missing, []);
});

test('analyzePage falls back to the document URL for a <base href> that is no URL', async () => {
    const files = { '/p': '<html><head><base href="https://["><link rel="stylesheet" href="a.css"></head></html>', '/a.css': 'a{}' };
    const page = await analyzePage('https://site.test/p', { fetcher: fakeSite(files) });
    assert.deepEqual(page.files.map((f) => f.url), ['/a.css']);
});

test('analyzePage reports an HTTP error instead of a page', async () => {
    const page = await analyzePage('https://site.test/missing', { fetcher: fakeSite({}) });
    assert.equal(page.error, 'HTTP 404');
});

// ---- build directories and the server --------------------------------------------------------------

test('discoverPages lists html files as URL paths and leaves 404 pages out', () => {
    const root = tmp();
    try {
        writeTree(root, { 'index.html': '', 'about/index.html': '', 'faq.html': '', '404.html': '', 'en/404/index.html': '', 'x.css': '' });
        assert.deepEqual(discoverPages(root), ['/', '/about/', '/faq']);
    } finally {
        rmSync(root, { recursive: true });
    }
});

test('directoryMetrics sums by type, leaves sourcemaps out and counts binaries as stored', () => {
    const root = tmp();
    try {
        writeTree(root, { 'a.html': 'x'.repeat(1000), 'b.css': 'y'.repeat(2000), 'c.js': 'z', 'c.js.map': 'm'.repeat(9999), 'f.woff2': 'F'.repeat(500), 'i.png': 'P'.repeat(700), 'robots.txt': 'r' });
        const m = directoryMetrics(root);
        assert.equal(m['dir.html.raw'], 1000);
        assert.ok(m['dir.html.brotli'] < 100);
        assert.equal(m['dir.fonts.brotli'], 500);
        assert.equal(m['dir.images.raw'], 700);
        assert.equal(m['dir.js.files'], 1);
        assert.equal(m['dir.total.files'], 6);
        assert.equal(m['dir.total.raw'], 1000 + 2000 + 1 + 500 + 700 + 1);
    } finally {
        rmSync(root, { recursive: true });
    }
});

test('analyzeViteManifest sums an entry with its static imports and their CSS, and keeps the dynamic ones apart as lazy', () => {
    const manifest = {
        'app.ts': { file: 'assets/app.js', isEntry: true, imports: ['_vendor.js'], dynamicImports: ['lazy.ts'], css: ['assets/app.css'] },
        '_vendor.js': { file: 'assets/vendor.js', css: ['assets/vendor.css'] },
        'lazy.ts': { file: 'assets/lazy.js', isEntry: false },
        'style.css': { file: 'assets/style.css', isEntry: true },
    };
    const size = (f) => ({ raw: f.length, gzip: 1, brotli: 1 });
    const result = analyzeViteManifest(manifest, size);
    assert.deepEqual(Object.keys(result).sort(), ['app.ts', 'style.css']);
    assert.equal(result['app.ts'].js.files, 2);
    assert.equal(result['app.ts'].css.files, 2);
    assert.equal(result['app.ts'].js.raw, 'assets/app.js'.length + 'assets/vendor.js'.length);
    assert.equal(result['style.css'].css.files, 1);
    assert.equal(result['style.css'].js.files, 0);
    assert.equal(result['app.ts'].lazyJs.files, 1);
    assert.equal(result['app.ts'].lazyJs.raw, 'assets/lazy.js'.length);
    assert.equal(result['app.ts'].lazyCss.files, 0);
});

test('the static server resolves pages, redirects directories and answers identity or br as asked', async () => {
    const root = tmp();
    const body = 'hello '.repeat(500);
    const outside = join(root, '..', `${basename(root)}-secret`);
    writeFileSync(outside, 'TOP SECRET');
    writeTree(root, { 'index.html': body, 'about/index.html': 'about', 'x.html': 'x', 'a.css': 'b{}', 'img.png': 'PNG', 'guide.htm': 'guide', 'docs/index.htm': 'docs', 'api.html': 'api page', 'api/app.css': 'c{}' });
    symlinkSync(outside, join(root, 'leak.txt'));
    symlinkSync(join(root, 'x.html'), join(root, 'alias.html'));
    const plain = await startStaticServer(root);
    const br = await startStaticServer(root, { encoding: 'br' });
    try {
        const hit = async (origin, path, headers = {}) => fetch(origin + path, { headers, redirect: 'manual' });
        assert.equal(await (await hit(plain.origin, '/')).text(), body);
        assert.equal(await (await hit(plain.origin, '/about/')).text(), 'about');
        assert.equal((await hit(plain.origin, '/about')).status, 301);
        assert.equal(await (await hit(plain.origin, '/x')).text(), 'x');
        assert.equal((await hit(plain.origin, '/nope')).status, 404);
        // A traversal the URL parser would normalise away is still sent encoded (%2f): the file beside the root has to stay unserved.
        const escaped = await hit(plain.origin, `/..%2f${basename(outside)}`);
        assert.equal(escaped.status, 404);
        assert.doesNotMatch(await escaped.text(), /TOP SECRET/);
        // A link inside the build to a file outside it is not served; a link to a file inside is.
        assert.equal((await hit(plain.origin, '/leak.txt')).status, 404);
        assert.equal(await (await hit(plain.origin, '/alias.html')).text(), 'x');
        // .htm pages answer at the path discoverPages lists for them.
        assert.equal(await (await hit(plain.origin, '/guide')).text(), 'guide');
        assert.equal(await (await hit(plain.origin, '/docs/')).text(), 'docs');
        // A directory with only assets in it does not hide the page of the same name; with an index it still redirects.
        assert.equal(await (await hit(plain.origin, '/api')).text(), 'api page');
        assert.equal((await hit(plain.origin, '/api/')).status, 404);
        assert.match((await hit(plain.origin, '/a.css')).headers.get('content-type'), /^text\/css/);
        const raw = await httpFetcher(`${plain.origin}/`);
        assert.equal(raw.body.length, body.length);
        // The static analysis asks for identity even from a server that would compress.
        assert.equal((await httpFetcher(`${br.origin}/`)).body.toString(), body);
        const compressed = await hit(br.origin, '/', { 'accept-encoding': 'br' });
        assert.equal(compressed.headers.get('content-encoding'), 'br');
        assert.equal((await hit(br.origin, '/img.png', { 'accept-encoding': 'br' })).headers.get('content-encoding'), null);
        assert.equal(await (await hit(br.origin, '/', { 'accept-encoding': 'identity' })).text(), body);
    } finally {
        await plain.close();
        await br.close();
        rmSync(root, { recursive: true });
        rmSync(outside, { force: true });
    }
});

// ---- Lighthouse summary -----------------------------------------------------------------------------

test('summarizeLhr reads scores, timings, weight, requests, DOM size and unused bytes', () => {
    const lhr = {
        categories: { performance: { score: 0.926 }, accessibility: { score: 1 }, 'best-practices': { score: 0.96 }, seo: { score: null } },
        audits: {
            'first-contentful-paint': { numericValue: 800 },
            'largest-contentful-paint': { numericValue: 1500 },
            'total-blocking-time': { numericValue: 20 },
            'cumulative-layout-shift': { numericValue: 0.01 },
            'speed-index': { numericValue: 900 },
            interactive: { numericValue: 1600 },
            'total-byte-weight': { numericValue: 123456 },
            'network-requests': { details: { items: [{}, {}, {}] } },
            'dom-size': { details: { items: [{ statistic: 'Total DOM Elements', value: { type: 'numeric', value: 321 } }, { statistic: 'Maximum DOM Depth', value: 14 }] } },
            'unused-css-rules': { details: { items: [{ wastedBytes: 1000 }, { wastedBytes: 500 }] } },
        },
    };
    const s = summarizeLhr(lhr);
    assert.deepEqual([s.performance, s.accessibility, s.bestPractices, s.seo], [93, 100, 96, null]);
    assert.deepEqual([s.fcp, s.lcp, s.tbt, s.cls, s.speedIndex, s.tti], [800, 1500, 20, 0.01, 900, 1600]);
    assert.deepEqual([s.byteWeight, s.requests, s.domElements, s.domDepth, s.unusedCss, s.unusedJs], [123456, 3, 321, 14, 1500, null]);
});

// ---- comparison and report ----------------------------------------------------------------------------

test('pageKey ignores the origin and a trailing slash', () => {
    assert.equal(pageKey('http://127.0.0.1:5000/about/'), '/about');
    assert.equal(pageKey('http://x.test/'), '/');
    assert.equal(pageKey('http://x.test/a?p=1'), '/a?p=1');
});

test('pairPages pairs by path, and pairs two lone pages with different paths', () => {
    const p = (key) => ({ key });
    const paired = pairPages([p('/'), p('/a'), p('/only-a')], [p('/'), p('/a'), p('/only-b')]);
    assert.deepEqual(paired.matched.map((m) => m.key), ['/', '/a']);
    assert.deepEqual([paired.onlyA.map((x) => x.key), paired.onlyB.map((x) => x.key)], [['/only-a'], ['/only-b']]);
    const lone = pairPages([p('/en')], [p('/')]);
    assert.equal(lone.matched.length, 1);
    assert.equal(lone.matched[0].key, '/en ↔ /');
    assert.deepEqual(pairPages([p('/a'), p('/b')], [p('/c'), p('/d')]).matched, []);
});

test('meanMetrics skips missing values per metric', () => {
    assert.deepEqual(meanMetrics([{ a: 2, b: 10 }, { a: 4 }]), { a: 3, b: 10 });
});

test('pairPages pairs a page of B once', () => {
    const p = (key) => ({ key });
    const paired = pairPages([p('/docs'), p('/docs')], [p('/docs')]);
    assert.equal(paired.matched.length, 1);
    assert.equal(paired.onlyA.length, 1);
});

test('pairedMeans sets a page only against the same page, and a range only over the pages of the mean', () => {
    const run = (min, max) => ({ median: (min + max) / 2, min, max, values: [min, max] });
    // A measured the LCP of / only, B of /detail only: both measured it, on no common page, so neither side has a mean.
    const a = [
        { metrics: { lcp: 100, fcp: 10 }, spread: { lcp: run(90, 110), fcp: run(8, 12) } },
        { metrics: { fcp: 30 }, spread: {} },
    ];
    const b = [
        { metrics: { fcp: 20 }, spread: { fcp: run(18, 22) } },
        { metrics: { lcp: 300, fcp: 40 }, spread: { lcp: run(280, 320), fcp: run(38, 42) } },
    ];
    const means = pairedMeans(a.map((page, i) => ({ a: page, b: b[i] })));
    assert.equal('lcp' in means.a.metrics || 'lcp' in means.b.metrics, false);
    assert.deepEqual([means.a.metrics.fcp, means.b.metrics.fcp], [20, 30]);
    // The second page of A has no runs to range over, so the mean of fcp has no range on that side.
    assert.equal(means.a.spread.fcp, undefined);
    assert.deepEqual(means.b.spread.fcp.values, [28, 32]);
    // A metric only B measured keeps B's own mean.
    const oneSided = pairedMeans([{ a: { metrics: {} }, b: { metrics: { tbt: 5 } } }]);
    assert.deepEqual([oneSided.a.metrics.tbt, oneSided.b.metrics.tbt], [undefined, 5]);
});

test('differing measurement conditions take the verdict from the runtime rows and leave the values', () => {
    const side = (cpu) => ({ measured: { settings: { serveEncoding: 'br', trace: { runs: 3, cpuSlowdown: cpu, interactions: 'built-in', resize: true } }, environment: { chrome: 'Chrome 1', machine: 'M' } } });
    assert.deepEqual(differingConditions(side(1), side(1)), []);
    const differing = differingConditions(side(4), side(1));
    assert.deepEqual(differing.map((d) => [d.name, d.a, d.b]), [['trace CPU slowdown', '4', '1']]);
    assert.deepEqual(differingConditions(side(4), { measured: { settings: { serveEncoding: 'br' } } }), []);
    const tables = [{ rows: [{ id: 'rt.styleLayout.ms', verdict: 'worse' }, { id: 'lh.mobile.performance', verdict: 'better' }, { id: 'html.raw', verdict: 'better' }] }];
    muteRuntimeRows(tables, differing);
    assert.deepEqual(tables[0].rows.map((r) => r.verdict), ['n/a', 'better', 'better']);
    // A difference in the desktop throttling alone leaves the mobile verdicts.
    const throttled = (text) => ({ measured: { environment: { throttling: { mobile: 'simulate, 4x', desktop: text } } } });
    const desktopOnly = differingConditions(throttled('x'), throttled('y'));
    assert.deepEqual(desktopOnly.map((d) => d.scopes), [['lh.desktop']]);
    const lhTables = [{ rows: [{ id: 'lh.mobile.performance', verdict: 'better' }, { id: 'lh.desktop.performance', verdict: 'better' }] }];
    muteRuntimeRows(lhTables, desktopOnly);
    assert.deepEqual(lhTables[0].rows.map((r) => r.verdict), ['better', 'n/a']);
});

test('compareCategories computes the deltas, drops empty rows and biggestDeltas ranks by relative change', () => {
    const cats = [{ id: 'c', title: 'C', metrics: [{ id: 'css', label: 'CSS', unit: 'bytes', better: 'lower' }, { id: 'js', label: 'JS', unit: 'bytes', better: 'lower' }, { id: 'perf', label: 'Perf', unit: 'score', better: 'higher' }, { id: 'none', label: 'N', unit: 'count', better: 'lower' }] }];
    const [table] = compareCategories(cats, { css: 1000, js: 1000, perf: 80 }, { css: 500, js: 1100, perf: 90 });
    assert.deepEqual(table.rows.map((r) => [r.id, r.abs, r.pct, r.verdict]), [['css', -500, -50, 'better'], ['js', 100, 10, 'worse'], ['perf', 10, 12.5, 'better']]);
    const { better, worse } = biggestDeltas([table]);
    assert.deepEqual(better.map((r) => r.id), ['css', 'perf']);
    assert.deepEqual(worse.map((r) => r.id), ['js']);
});

test('viteCategory builds the rows from the entries both sides hold', () => {
    const cat = viteCategory({ 'vite.resources/js/app.ts.css.files': 1, 'vite.resources/js/app.ts.js.files': 2 }, { 'vite.resources/css/app.css.css.files': 1 });
    assert.deepEqual([...new Set(cat.metrics.map((m) => m.id.split('.').slice(0, -2).join('.')))], ['vite.resources/css/app.css', 'vite.resources/js/app.ts']);
    assert.ok(cat.metrics.some((m) => m.id === 'vite.resources/js/app.ts.lazyJs.brotli'));
    assert.equal(viteCategory({}, undefined), null);
});

const side = (label, scale, pages, extra = {}) => ({
    label,
    source: `/builds/${label}`,
    kind: 'dir',
    build: null,
    warnings: [],
    metrics: { 'site.pages': pages.length, 'site.cssBrotli': 1000 * scale },
    pages: pages.map((key) => ({ key, url: `http://x${key}`, metrics: { 'html.brotli': 100 * scale, 'css.brotli': 1000 * scale, 'lh.mobile.performance': 90, 'lh.mobile.lcp': 1000 * scale }, spread: { 'lh.mobile.lcp': { median: 1000 * scale, min: 900 * scale, max: 1100 * scale, values: [900 * scale, 1000 * scale, 1100 * scale] } } })),
    measured: { generatedAt: '2026-01-02T00:00:00Z', environment: { node: 'v22' }, settings: { runs: 3 } },
    ...extra,
});

test('buildReport compares paired pages and renders every table, the summary and the per-page rows', () => {
    const settings = { runs: 3, forms: ['mobile'], serveEncoding: 'br' };
    const environment = { machine: 'test machine', node: 'v22', throttling: { mobile: 'simulate, RTT 150 ms' } };
    const report = buildReport({ a: side('Before', 2, ['/', '/a', '/gone']), b: side('After', 1, ['/', '/a', '/new']), settings, environment, generatedAt: '2026-01-02T00:00:00Z' });
    assert.equal(report.mode, 'comparison');
    const css = report.tables.find((t) => t.id === 'css').rows.find((r) => r.id === 'css.brotli');
    assert.deepEqual([css.a, css.b, css.abs, css.pct, css.verdict], [2000, 1000, -1000, -50, 'better']);
    assert.deepEqual(report.pages.matched.map((p) => p.key), ['/', '/a']);
    assert.deepEqual(report.pages.onlyA.map((p) => p.key), ['/gone']);
    assert.deepEqual(report.pages.onlyB.map((p) => p.key), ['/new']);
    assert.ok(report.biggest.better.some((r) => r.id === 'css.brotli'));
    const md = renderMarkdown(report);
    assert.match(md, /# Before vs After/);
    assert.match(md, /\| CSS brotli \| 2\.0 KiB \| 1000 B \| -1000 B \| -50\.0 % \| ✓ \|/);
    assert.match(md, /## Lighthouse mobile/);
    assert.match(md, /### \/a/);
    assert.match(md, /Pages only in A/);
    assert.match(md, /Lighthouse mobile throttling: simulate, RTT 150 ms/);
    assert.match(md, /1\.80 s–2\.20 s/, 'the range of the runs is shown on page rows');
});

test('buildReport of one side is a snapshot a later run can take as its A', () => {
    const settings = { runs: 3, forms: ['mobile'], serveEncoding: 'br' };
    const snapshot = buildReport({ a: side('Baseline', 1, ['/', '/a']), settings, environment: { machine: 'm', node: 'v22' }, generatedAt: '2026-01-02T00:00:00Z' });
    assert.equal(snapshot.mode, 'snapshot');
    assert.match(renderMarkdown(snapshot), /# Baseline \(snapshot\)/);
    assert.equal(snapshot.highlights.find((h) => h.id === 'html.brotli').value, 100);
    // The saved report is read back as side data and compared like a live side.
    const loaded = { ...snapshot.data.a, loadedFrom: 'report.json' };
    const next = buildReport({ a: loaded, b: side('Next', 0.5, ['/', '/a']), settings, environment: { machine: 'm', node: 'v22' } });
    const html = next.tables.find((t) => t.id === 'html').rows.find((r) => r.id === 'html.brotli');
    assert.deepEqual([html.a, html.b, html.pct], [100, 50, -50]);
    assert.match(renderMarkdown(next), /measured 2026-01-02/);
});

// The CLI against loopback servers only: --runs 0 needs neither Chrome nor Lighthouse.
const CLI = join(import.meta.dirname, 'compare-builds.mjs');
const runCli = (args) => new Promise((resolveRun) => {
    execFile(process.execPath, [CLI, ...args], { encoding: 'utf8' }, (error, stdout, stderr) => resolveRun({ code: error ? error.code : 0, stdout, stderr }));
});

test('--urls entries that differ only by origin are one page on a URL side', async () => {
    const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>x</title><p>x</p>'));
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const dir = mkdtempSync(join(tmpdir(), 'cb-urls-'));
    try {
        const origin = `http://127.0.0.1:${server.address().port}`;
        writeFileSync(join(dir, 'urls.txt'), 'http://a.test/x\nhttp://b.test/x\nhttp://a.test/y\n');
        const result = await runCli(['--a', origin, '--urls', join(dir, 'urls.txt'), '--runs', '0', '--out', join(dir, 'out')]);
        assert.equal(result.code, 0, result.stderr);
        const report = JSON.parse(readFileSync(join(dir, 'out', 'report.json'), 'utf8'));
        assert.deepEqual(report.data.a.pages.map((p) => p.key), ['/x', '/y']);
    } finally {
        server.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('--urls keeps an entry whose path starts with // on the origin of the side', async () => {
    const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>x</title><p>x</p>'));
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const dir = mkdtempSync(join(tmpdir(), 'cb-slashes-'));
    try {
        const origin = `http://127.0.0.1:${server.address().port}`;
        writeFileSync(join(dir, 'urls.txt'), `${origin}//other.test/x?y=1\n`);
        const result = await runCli(['--a', origin, '--urls', join(dir, 'urls.txt'), '--runs', '0', '--out', join(dir, 'out')]);
        assert.equal(result.code, 0, result.stderr);
        const report = JSON.parse(readFileSync(join(dir, 'out', 'report.json'), 'utf8'));
        assert.deepEqual(report.data.a.pages.map((p) => p.url), [`${origin}//other.test/x?y=1`]);
    } finally {
        server.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the same build directory, or one inside the other, is refused with exit code 2', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cb-dirs-'));
    try {
        mkdirSync(join(dir, 'dist', 'sub'), { recursive: true });
        writeFileSync(join(dir, 'dist', 'index.html'), '<!doctype html><title>x</title>');
        for (const [a, b] of [['dist', 'dist'], ['dist', 'dist/sub']]) {
            const result = await runCli(['--a', join(dir, a), '--b', join(dir, b), '--runs', '0', '--out', join(dir, 'out')]);
            assert.equal(result.code, 2, `${a} against ${b}`);
            assert.match(result.stderr, /the same directory, or one inside the other/);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('--interact is not loaded when two saved reports are compared', async () => {
    const server = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>x</title><p>x</p>'));
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const dir = mkdtempSync(join(tmpdir(), 'cb-saved-'));
    try {
        const origin = `http://127.0.0.1:${server.address().port}`;
        for (const name of ['one', 'two']) {
            const snapshot = await runCli(['--a', origin, '--runs', '0', '--out', join(dir, name)]);
            assert.equal(snapshot.code, 0, snapshot.stderr);
        }
        const result = await runCli(['--a', join(dir, 'one', 'report.json'), '--b', join(dir, 'two', 'report.json'), '--interact', join(dir, 'missing.mjs'), '--out', join(dir, 'out')]);
        assert.equal(result.code, 0, result.stderr);
        assert.doesNotMatch(result.stderr, /missing\.mjs/);
    } finally {
        server.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

#!/usr/bin/env node
/**
 * eSoul build comparison: two builds (or two URLs) side by side, A (before) against B (after), with the
 * absolute and relative delta of every metric. Node >= 22; Lighthouse and Chrome are resolved at runtime
 * from ~/.cache/esoul-uat. Fully local: a directory is a static build served by a built-in localhost server,
 * a URL (for an app that needs a server, e.g. `php artisan serve`) is used as is. Never part of CI.
 *
 *   compare-builds.mjs --check
 *   compare-builds.mjs --a <dir|url|report.json> [--b <dir|url|report.json>] [--label-a text] [--label-b text] [--urls file]
 *       [--runs 5] [--form mobile,desktop] [--out dir] [--json] [--serve-encoding br|gzip|identity]
 *       [--build-cmd-a cmd] [--build-cwd-a dir] [--build-cmd-b cmd] [--build-cwd-b dir]
 *       [--trace [--trace-runs N] [--interact script.mjs | --no-interact] [--no-resize] [--cpu-slowdown N]]
 *
 * Without --b the run is a snapshot of A (no deltas). A saved report stands in for a side: `--a report.json` takes the
 * side A of that report (`report.json#b` its side B), so the "after" can be compared with a "before" measured earlier.
 * --urls has the format of assets/case-study/urls.txt (one URL or path per line, `| slug`, `#` comments); paths
 * are resolved against each side's own base, so one file lists the pages of both builds. Without it a directory
 * contributes every .html file (404 pages left out) and a URL its own page. Pages of A and B are paired by path.
 * --runs 0 skips Lighthouse (static analysis only). --build-cmd-* runs a build command first (cwd --build-cwd-*,
 * default the current directory) and records its wall time.
 * Static sizes are measured explicitly (identity fetch, gzip level 9, brotli quality 11): text assets are counted
 * compressed, binaries (images, fonts) as stored. For Lighthouse the built-in server answers in --serve-encoding
 * (default br, like production); a URL is measured as its server answers.
 * --trace adds the CSS complexity of the stylesheets' browser side: a Chrome trace of the load, of dialog/menu interactions (or the
 * default export of --interact script.mjs, `async ({ page, url }) => {}`; --no-interact skips them) and of a viewport resize, per page
 * --trace-runs times (default --runs, 5 with --runs 0): Recalculate Style and Layout time and counts, Chrome's selector statistics, CSS
 * coverage. --cpu-slowdown N throttles the CPU N times (default 1: the real CPU). The static CSS metrics (parsed rules, specificity) need no flag.
 * Writes report.json and report.md to --out (default ./compare-builds-report). Exit code: 0 = done, 2 = usage/tool error.
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { basename, extname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, constants as zc, gzipSync } from 'node:zlib';
import { INSTALL_LIGHTHOUSE, INSTALL_PLAYWRIGHT, decodeXml, hasChrome, hasLighthouse, loadPlaywright, parseUrlsFile, runLighthouse } from './web.mjs';
import { CSS_CATEGORIES, CSS_PAGE_METRICS, DIR_CSS_METRICS, INSTALL_CSS_PARSER, RUNTIME_CATEGORY, RUNTIME_PAGE_METRICS, SITE_CSS_METRICS, SMALL_VIEWPORT, VIEWPORT, aggregateTrace, analyzeStylesheet, cssMetrics, directoryCssMetrics, formatSpecificity, launchChrome, loadCssParser, loadInteractScript, mergeStats, poolSelectors, siteCssMetrics, summarizeCoverage, summarizeSelectorStats, summarizeTrace, topSelectors, tracePass } from './css-metrics.mjs';

const VIEWPORT_TEXT = `${VIEWPORT.width}x${VIEWPORT.height}`;
const SMALL_VIEWPORT_TEXT = `${SMALL_VIEWPORT.width}x${SMALL_VIEWPORT.height}`;

// ---------------------------------------------------------------------------------------------
// Metric catalogue

/** Smallest absolute difference that counts as a change, per unit. */
const MIN_ABS = { bytes: 1, ms: 1, ms1: 0.05, seconds: 0.05, cls: 0.005, score: 1, count: 1, chars: 1, ratio: 0.01, spec: 1, mean: 0.01 };

const def = (id, label, unit, better = 'lower') => ({ id, label, unit, better });

const sizeSet = (prefix, label) => [def(`${prefix}.raw`, `${label} raw`, 'bytes'), def(`${prefix}.gzip`, `${label} gzip`, 'bytes'), def(`${prefix}.brotli`, `${label} brotli`, 'bytes')];

/** Static metrics of one page (and, as a mean per page, of a whole build). */
export const STATIC_CATEGORIES = [
    { id: 'html', title: 'HTML', metrics: sizeSet('html', 'HTML') },
    {
        id: 'css',
        title: 'CSS',
        metrics: [def('css.files', 'CSS files (linked)', 'count'), ...sizeSet('css', 'CSS'), def('css.inlineCount', 'Inline `<style>` blocks', 'count'), def('css.inlineBytes', 'Inline `<style>` bytes', 'bytes')],
    },
    {
        id: 'js',
        title: 'JavaScript',
        metrics: [def('js.files', 'JS files (scripts, module preloads, imports)', 'count'), ...sizeSet('js', 'JS'), def('js.inlineCount', 'Inline `<script>` blocks', 'count'), def('js.inlineBytes', 'Inline `<script>` bytes', 'bytes')],
    },
    {
        id: 'media',
        title: 'Fonts and images',
        metrics: [def('fonts.files', 'Font files', 'count'), def('fonts.bytes', 'Font bytes', 'bytes'), def('images.files', 'Image files (img, preload, icons, CSS url())', 'count'), def('images.bytes', 'Image bytes', 'bytes')],
    },
    {
        id: 'transfer',
        title: 'Page transfer (HTML + everything it references)',
        metrics: [def('transfer.requests', 'Requests', 'count'), def('transfer.raw', 'Transfer raw', 'bytes'), def('transfer.gzip', 'Transfer gzip', 'bytes'), def('transfer.brotli', 'Transfer brotli', 'bytes')],
    },
    {
        id: 'markup',
        title: 'Markup (delivered HTML)',
        metrics: [
            def('dom.elements', 'DOM elements', 'count'),
            def('dom.maxDepth', 'Max DOM depth', 'count'),
            def('class.attrs', 'class attributes', 'count'),
            def('class.chars', 'class attribute characters', 'chars'),
            def('class.unique', 'Unique class names (page)', 'count'),
            def('style.attrs', 'style= attributes', 'count'),
        ],
    },
    ...CSS_CATEGORIES,
];

export const SITE_CATEGORY = {
    id: 'site',
    title: 'Site-wide (unique files over all pages of each build)',
    metrics: [
        def('site.pages', 'Pages analysed', 'count', 'none'),
        def('site.cssFiles', 'Unique CSS files', 'count'),
        def('site.cssBrotli', 'Unique CSS brotli', 'bytes'),
        def('site.jsFiles', 'Unique JS files', 'count'),
        def('site.jsBrotli', 'Unique JS brotli', 'bytes'),
        def('site.uniqueClasses', 'Unique class names (all pages)', 'count'),
        ...SITE_CSS_METRICS,
    ],
};

const LH_SCORES = [
    ['performance', 'Performance score', 'score', 'higher'],
    ['accessibility', 'Accessibility score', 'score', 'higher'],
    ['bestPractices', 'Best practices score', 'score', 'higher'],
    ['seo', 'SEO score', 'score', 'higher'],
];
const LH_METRICS = [
    ['fcp', 'First Contentful Paint', 'ms'],
    ['lcp', 'Largest Contentful Paint', 'ms'],
    ['tbt', 'Total Blocking Time', 'ms'],
    ['cls', 'Cumulative Layout Shift', 'cls'],
    ['speedIndex', 'Speed Index', 'ms'],
    ['tti', 'Time to Interactive', 'ms'],
    ['byteWeight', 'Total byte weight', 'bytes'],
    ['requests', 'Requests', 'count'],
    ['domElements', 'DOM elements (rendered)', 'count'],
    ['domDepth', 'Max DOM depth (rendered)', 'count'],
    ['unusedCss', 'Unused CSS (Lighthouse; only stylesheets over its threshold)', 'bytes'],
    ['unusedJs', 'Unused JS (Lighthouse; only scripts over its threshold)', 'bytes'],
    ['mainThread', 'Main-thread work (Lighthouse mainthread-work-breakdown)', 'ms'],
    ['styleLayout', 'Style & Layout (Lighthouse mainthread-work-breakdown)', 'ms1'],
];
export const LH_IDS = [...LH_SCORES.map((m) => m[0]), ...LH_METRICS.map((m) => m[0])];

export const lighthouseCategory = (form) => ({
    id: `lh.${form}`,
    title: `Lighthouse ${form} (median of the runs)`,
    metrics: [...LH_SCORES.map(([id, label, unit, better]) => def(`lh.${form}.${id}`, label, unit, better)), ...LH_METRICS.map(([id, label, unit]) => ({ ...def(`lh.${form}.${id}`, label, unit), ...(id === 'styleLayout' || id === 'mainThread' ? { noisy: true } : {}) }))],
});

export const FILE_TYPES = ['html', 'css', 'js', 'fonts', 'images', 'other'];
export const BUILD_CATEGORY = {
    id: 'build',
    title: 'Build',
    metrics: [def('build.seconds', 'Build wall time', 'seconds')],
};
const DIR_LABELS = { html: 'HTML', css: 'CSS', js: 'JS', fonts: 'Fonts', images: 'Images', other: 'Other', total: 'Total' };
export const DIR_CATEGORY = {
    id: 'dir',
    title: 'Whole build directory by type (sourcemaps left out; text compressed, binaries as stored)',
    metrics: [...[...FILE_TYPES, 'total'].flatMap((t) => [def(`dir.${t}.files`, `${DIR_LABELS[t]} files`, 'count'), ...sizeSet(`dir.${t}`, DIR_LABELS[t])]), ...DIR_CSS_METRICS],
};

/** Metrics of the one-page-per-row tables. */
export const PAGE_KEY_METRICS = ['html.brotli', 'css.files', 'css.brotli', 'js.files', 'js.brotli', 'transfer.requests', 'transfer.brotli', 'dom.elements', 'class.attrs', 'class.unique'];
const PAGE_LH_METRICS = ['performance', 'fcp', 'lcp', 'tbt', 'cls'];

// ---------------------------------------------------------------------------------------------
// Numbers

export function median(values) {
    const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
    if (v.length === 0) return null;
    const mid = v.length >> 1;
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export function mean(values) {
    const v = values.filter((x) => Number.isFinite(x));
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

/** { median, min, max, values } of the finite numbers, null when there is none. */
export function spreadOf(values) {
    const v = values.filter((x) => Number.isFinite(x));
    if (v.length === 0) return null;
    return { median: median(v), min: Math.min(...v), max: Math.max(...v), values: v };
}

/** B against A: { abs, pct } (pct null when A is 0 or a value is missing). */
export function delta(a, b) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { abs: null, pct: null };
    return { abs: b - a, pct: a === 0 ? null : ((b - a) / Math.abs(a)) * 100 };
}

/** 'better' | 'worse' | 'same' | 'n/a' of B against A for a metric definition; 'n/a' when direction is neutral or a value is missing. */
export function verdict(definition, a, b) {
    if (definition.better === 'none') return 'n/a';
    const { abs, pct } = delta(a, b);
    if (abs === null) return 'n/a';
    if (Math.abs(abs) < (MIN_ABS[definition.unit] ?? 1) || (pct !== null && Math.abs(pct) < 1)) return 'same';
    return (abs < 0) === (definition.better === 'lower') ? 'better' : 'worse';
}

export function formatValue(unit, value) {
    if (value === null || value === undefined || !Number.isFinite(value)) return '–';
    const sign = value < 0 ? '-' : '';
    const v = Math.abs(value);
    switch (unit) {
        case 'bytes':
            return v >= 1024 ? `${sign}${(v / 1024).toFixed(1)} KiB` : `${sign}${Number.isInteger(v) ? v : v.toFixed(1)} B`;
        case 'ms':
            return v >= 1000 ? `${sign}${(v / 1000).toFixed(2)} s` : `${sign}${Math.round(v)} ms`;
        case 'seconds':
            return `${sign}${v.toFixed(1)} s`;
        case 'cls':
            return `${sign}${v.toFixed(3)}`;
        case 'ratio':
            return `${sign}${(v * 100).toFixed(1)} %`;
        case 'ms1':
            return v >= 1000 ? `${sign}${(v / 1000).toFixed(2)} s` : `${sign}${v.toFixed(1)} ms`;
        case 'mean':
            return `${sign}${v.toFixed(2)}`;
        case 'spec':
            return formatSpecificity(value);
        default:
            return `${sign}${Number.isInteger(v) ? v.toLocaleString('en') : v.toFixed(1)}`;
    }
}

export function formatDelta(unit, abs) {
    if (abs === null) return '–';
    const text = formatValue(unit, abs);
    if (/^-?0(\.0+)?( |$)/.test(text)) return text.replace(/^-/, ''); // rounds to zero: no sign
    return `${abs > 0 ? '+' : ''}${text}`;
}

export function formatPct(pct) {
    if (pct === null) return '–';
    return `${pct > 0 ? '+' : ''}${pct.toFixed(1)} %`;
}

const VERDICT_MARK = { better: '✓', worse: '✗', same: '=', noise: '≈', 'n/a': '' };

// ---------------------------------------------------------------------------------------------
// Sizes and file types

const TEXT_EXTENSIONS = new Set(['.html', '.htm', '.css', '.js', '.mjs', '.cjs', '.json', '.svg', '.xml', '.txt', '.webmanifest', '.map']);
const TYPE_BY_EXTENSION = {
    '.html': 'html',
    '.htm': 'html',
    '.css': 'css',
    '.js': 'js',
    '.mjs': 'js',
    '.cjs': 'js',
    '.woff2': 'fonts',
    '.woff': 'fonts',
    '.ttf': 'fonts',
    '.otf': 'fonts',
    '.eot': 'fonts',
    '.png': 'images',
    '.jpg': 'images',
    '.jpeg': 'images',
    '.gif': 'images',
    '.webp': 'images',
    '.avif': 'images',
    '.svg': 'images',
    '.ico': 'images',
    '.bmp': 'images',
    '.map': 'maps',
};
const extensionOf = (path) => extname(path.split(/[?#]/)[0]).toLowerCase();

/** html | css | js | fonts | images | maps | other, by file extension. */
export const classifyPath = (path) => TYPE_BY_EXTENSION[extensionOf(path)] ?? 'other';
export const isTextPath = (path) => TEXT_EXTENSIONS.has(extensionOf(path));

export const gzipBytes = (buffer) => gzipSync(buffer, { level: 9 });
export const brotliBytes = (buffer) => brotliCompressSync(buffer, { params: { [zc.BROTLI_PARAM_QUALITY]: 11, [zc.BROTLI_PARAM_SIZE_HINT]: buffer.length } });

/** { raw, gzip, brotli } bytes; a non-compressible file (image, font) counts as stored in all three. */
export function sizesOf(buffer, compressible = true) {
    const raw = buffer.length;
    if (!compressible || raw === 0) return { raw, gzip: raw, brotli: raw };
    return { raw, gzip: gzipBytes(buffer).length, brotli: brotliBytes(buffer).length };
}

const addSizes = (list) => list.reduce((s, f) => ({ raw: s.raw + f.raw, gzip: s.gzip + f.gzip, brotli: s.brotli + f.brotli }), { raw: 0, gzip: 0, brotli: 0 });

// ---------------------------------------------------------------------------------------------
// HTML, CSS and JS analysis

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const AUTO_CLOSE = { li: ['li'], dt: ['dt', 'dd'], dd: ['dt', 'dd'], option: ['option'], tr: ['tr', 'td', 'th'], td: ['td', 'th'], th: ['td', 'th'], p: ['p'] };
const TAG = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<\/([a-zA-Z][^\s>/]*)\s*>|<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const ATTRIBUTE = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const JS_TYPES = new Set(['', 'module', 'text/javascript', 'application/javascript']);

function attributesOf(text) {
    const attrs = {};
    for (const m of text.matchAll(ATTRIBUTE)) {
        const name = m[1].toLowerCase();
        if (!(name in attrs)) attrs[name] = decodeXml(m[2] ?? m[3] ?? m[4] ?? '');
    }
    return attrs;
}

function firstSrcset(value) {
    return (value ?? '').split(',')[0]?.trim().split(/\s+/)[0] || null;
}

/**
 * Static analysis of one HTML document: element count and depth (approximate: optional end tags are
 * handled for li, p, option, table cells and definition lists), class and style attribute statistics, the
 * inline <style> and <script> blocks and the references to files the page loads.
 * Returns { elements, maxDepth, classAttrs, classChars, classNames (Set), styleAttrs, inlineStyles: [text],
 * inlineScripts: [text], refs: [{ type: css | js | fonts | images, url }] }.
 */
export function analyzeHtml(html) {
    const out = { elements: 0, maxDepth: 0, classAttrs: 0, classChars: 0, classNames: new Set(), styleAttrs: 0, inlineStyles: [], inlineScripts: [], refs: [], base: null };
    const stack = [];
    const ref = (type, url) => {
        if (url && !/^(data|javascript|mailto|tel|blob|about):/i.test(url.trim()) && !url.trim().startsWith('#')) out.refs.push({ type, url: url.trim() });
    };
    TAG.lastIndex = 0;
    let m;
    while ((m = TAG.exec(html))) {
        if (m[1]) {
            const name = m[1].toLowerCase();
            const at = stack.lastIndexOf(name);
            if (at >= 0) stack.length = at;
            continue;
        }
        if (!m[2]) continue;
        const name = m[2].toLowerCase();
        const raw = m[3] ?? '';
        const attrs = attributesOf(raw);
        const closes = AUTO_CLOSE[name];
        while (closes && closes.includes(stack.at(-1))) stack.pop();
        out.elements++;
        out.maxDepth = Math.max(out.maxDepth, stack.length + 1);
        if ('class' in attrs) {
            out.classAttrs++;
            out.classChars += attrs.class.length;
            for (const c of attrs.class.split(/\s+/)) if (c) out.classNames.add(c);
        }
        if ('style' in attrs) out.styleAttrs++;

        if (name === 'link') {
            const rels = (attrs.rel ?? '').toLowerCase().split(/\s+/);
            const as = (attrs.as ?? '').toLowerCase();
            if (rels.includes('stylesheet')) ref('css', attrs.href);
            else if (rels.includes('modulepreload')) ref('js', attrs.href);
            else if (rels.includes('preload') || rels.includes('prefetch')) ref(as === 'script' ? 'js' : as === 'style' ? 'css' : as === 'font' ? 'fonts' : as === 'image' ? 'images' : null, attrs.href);
            else if (rels.some((r) => r === 'icon' || r === 'apple-touch-icon' || r === 'shortcut')) ref('images', attrs.href);
        } else if (name === 'img') {
            ref('images', attrs.src || firstSrcset(attrs.srcset));
        } else if (name === 'script' && attrs.src) {
            ref('js', attrs.src);
        } else if (name === 'astro-island') {
            ref('js', attrs['component-url']);
            ref('js', attrs['renderer-url']);
        } else if (name === 'base' && out.base === null && 'href' in attrs) {
            out.base = attrs.href; // the first <base> with an href decides, a value that is no URL included
        }

        const selfClosed = raw.trimEnd().endsWith('/');
        if (RAW_TEXT.has(name) && !selfClosed) {
            const rest = html.slice(TAG.lastIndex);
            const close = rest.search(new RegExp(`</${name}[\\s>]`, 'i'));
            const text = close < 0 ? rest : rest.slice(0, close);
            if (name === 'style' && text.trim()) out.inlineStyles.push(text);
            if (name === 'script' && !attrs.src && text.trim() && JS_TYPES.has((attrs.type ?? '').toLowerCase())) out.inlineScripts.push(text);
            TAG.lastIndex += close < 0 ? rest.length : close;
            continue;
        }
        if (!VOID.has(name) && !selfClosed) stack.push(name);
    }
    return out;
}

/** References of a stylesheet: { imports, fonts, images } (relative URLs as written; data: URIs left out). */
export function analyzeCss(css) {
    const imports = [...css.matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi)].map((m) => m[1]);
    const urls = (text) => [...text.matchAll(/url\(\s*(["']?)([^)"']*)\1\s*\)/gi)].map((m) => m[2].trim()).filter((u) => u && !/^(data:|#)/i.test(u));
    const fonts = [];
    const withoutFaces = css.replace(/@font-face\s*\{([^}]*)\}/gi, (_, body) => {
        const list = urls(body);
        const pick = list.find((u) => extensionOf(u) === '.woff2') ?? list[0];
        if (pick) fonts.push(pick);
        return '';
    });
    const images = [];
    for (const u of urls(withoutFaces)) (classifyPath(u) === 'fonts' ? fonts : images).push(u);
    return { imports, fonts, images };
}

/** Relative static imports of an ES module (import/export ... from "./x.js"); dynamic import() is lazy and left out. */
export function parseJsImports(code) {
    const t = jsTokens(code);
    const punct = (k, value) => t[k]?.type === 'punct' && t[k].value === value;
    const out = [];
    for (let k = 0; k < t.length; k++) {
        const word = t[k];
        if (word.type !== 'word' || (word.value !== 'import' && word.value !== 'export') || punct(k - 1, '.')) continue;
        let j = k + 1;
        if (word.value === 'import') {
            if (punct(j, '(') || punct(j, '.')) continue; // import() is lazy, import.meta is no import
            if (t[j]?.type === 'str') {
                out.push(t[j].value); // import "./side-effect.js"
                continue;
            }
        } else if (!punct(j, '{') && !punct(j, '*')) continue; // export const ..., export default ...
        // <bindings> from "<specifier>": the bindings hold no string, so read up to `from` outside the braces
        for (let depth = 0; j < t.length; j++) {
            if (punct(j, '{')) depth++;
            else if (punct(j, '}')) depth--;
            else if (depth === 0 && t[j].type === 'word' && t[j].value === 'from') {
                if (t[j + 1]?.type === 'str') out.push(t[j + 1].value);
                break;
            } else if (punct(j, ';') || t[j].type === 'str' || (depth === 0 && t[j].type === 'word' && /^(?:const|let|var|function|class|import|export)$/.test(t[j].value))) break;
        }
    }
    return out.filter((u) => /^[./]/.test(u));
}

const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof']);
const HEADER_WORDS = new Set(['if', 'while', 'for', 'with']);
const JS_ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };

/** Tokens of JavaScript source for the import scan: words, string literals (value without quotes) and punctuation; comments, template literals and regular expression literals are skipped, so text inside them is never read as code. */
function jsTokens(code) {
    const tokens = [];
    const n = code.length;
    let i = 0;
    const parens = [];
    // The character(s) an escape stands for, as ECMAScript reads it: \n, \xHH, \uHHHH, \u{H...}, a line continuation, any other \c as c.
    const readEscape = () => {
        const c = code[i + 1];
        if (c === 'u') {
            const braced = /^\{([0-9a-fA-F]+)\}/.exec(code.slice(i + 2, i + 12));
            if (braced && parseInt(braced[1], 16) <= 0x10ffff) {
                i += 2 + braced[0].length;
                return String.fromCodePoint(parseInt(braced[1], 16));
            }
            const hex = code.slice(i + 2, i + 6);
            if (/^[0-9a-fA-F]{4}$/.test(hex)) {
                i += 6;
                return String.fromCharCode(parseInt(hex, 16));
            }
        } else if (c === 'x') {
            const hex = code.slice(i + 2, i + 4);
            if (/^[0-9a-fA-F]{2}$/.test(hex)) {
                i += 4;
                return String.fromCharCode(parseInt(hex, 16));
            }
        } else if (c === '\r' || c === '\n') {
            i += c === '\r' && code[i + 2] === '\n' ? 3 : 2;
            return '';
        }
        i += 2;
        return JS_ESCAPES[c] ?? c ?? '';
    };
    const readString = (quote) => {
        let value = '';
        i++;
        while (i < n && code[i] !== quote && code[i] !== '\n') {
            if (code[i] === '\\') value += readEscape();
            else value += code[i++];
        }
        i++;
        return value;
    };
    const skipTemplate = () => {
        i++;
        while (i < n && code[i] !== '`') {
            if (code[i] === '\\') i += 2;
            else if (code[i] === '$' && code[i + 1] === '{') {
                i += 2;
                for (let depth = 1; i < n && depth > 0; ) {
                    const c = code[i];
                    if (c === '`') skipTemplate();
                    else if (c === '"' || c === "'") readString(c);
                    else {
                        if (c === '{') depth++;
                        else if (c === '}') depth--;
                        i++;
                    }
                }
            } else i++;
        }
        i++;
    };
    while (i < n) {
        const c = code[i];
        if (/\s/.test(c)) {
            i++;
        } else if (c === '/' && code[i + 1] === '/') {
            while (i < n && code[i] !== '\n') i++;
        } else if (c === '/' && code[i + 1] === '*') {
            const end = code.indexOf('*/', i + 2);
            i = end < 0 ? n : end + 2;
        } else if (c === '"' || c === "'") {
            tokens.push({ type: 'str', value: readString(c) });
        } else if (c === '`') {
            skipTemplate();
            tokens.push({ type: 'other' });
        } else if (/[\w$]/.test(c)) {
            let j = i;
            while (j < n && /[\w$]/.test(code[j])) j++;
            tokens.push({ type: 'word', value: code.slice(i, j) });
            i = j;
        } else {
            const prev = tokens.at(-1);
            const regexStart = c === '/' && (!prev || (prev.type === 'punct' && (prev.header || ![')', ']', '}'].includes(prev.value))) || (prev.type === 'word' && REGEX_AFTER_WORD.has(prev.value)));
            if (regexStart) {
                i++;
                for (let inClass = false; i < n && code[i] !== '\n' && (inClass || code[i] !== '/'); i++) {
                    if (code[i] === '\\') i++;
                    else if (code[i] === '[') inClass = true;
                    else if (code[i] === ']') inClass = false;
                }
                i++;
                while (i < n && /[a-z]/i.test(code[i])) i++;
                tokens.push({ type: 'other' });
            } else {
                if (c === '(') parens.push(prev?.type === 'word' && HEADER_WORDS.has(prev.value));
                // a `)` that closes the head of if, while, for or with ends a statement head: a `/` after it starts a regular expression
                tokens.push({ type: 'punct', value: c, ...(c === ')' ? { header: parens.pop() === true } : {}) });
                i++;
            }
        }
    }
    return tokens;
}

const utf8Length = (list) => list.reduce((s, t) => s + Buffer.byteLength(t), 0);

/**
 * Static analysis of one page through `fetcher(url) -> { status, body: Buffer, finalUrl? }`. `cache` (a Map) holds the
 * files already measured, so a build is read once. Same-origin files are followed: stylesheets (@import, fonts,
 * images), scripts and module preloads (static imports), astro islands. Returns
 * { url, status, html: sizes, files: [{ url, type, raw, gzip, brotli }], missing, external, metrics, classNames }.
 */
export async function analyzePage(pageUrl, { fetcher, cache = new Map(), css: parser = null }) {
    const response = await fetcher(pageUrl);
    if (response.status >= 400) return { url: pageUrl, status: response.status, error: `HTTP ${response.status}` };
    const finalUrl = response.finalUrl ?? pageUrl;
    const origin = new URL(finalUrl).origin;
    const html = response.body.toString('utf8');
    const doc = analyzeHtml(html);
    const htmlSizes = sizesOf(response.body);

    const files = new Map();
    const missing = [];
    const sheetStats = new Map();
    const external = new Set();
    // Relative references resolve against the document's first <base href>, which also governs the links of inline CSS; a base that is no URL falls back to the document URL, as a browser does.
    const documentBase = (() => {
        try {
            return doc.base === null ? finalUrl : new URL(doc.base, finalUrl).href;
        } catch {
            return finalUrl;
        }
    })();
    const queue = doc.refs.map((r) => ({ ...r, base: documentBase }));
    for (const style of doc.inlineStyles) for (const [type, key] of [['css', 'imports'], ['fonts', 'fonts'], ['images', 'images']]) for (const u of analyzeCss(style)[key]) queue.push({ type, url: u, base: documentBase });

    const load = (url, type) => {
        if (!cache.has(url)) {
            cache.set(
                url,
                (async () => {
                    const res = await fetcher(url);
                    if (res.status >= 400) return { status: res.status };
                    const finalUrl = res.finalUrl ?? url;
                    if (new URL(finalUrl).origin !== new URL(url).origin) return { status: res.status, redirectedTo: finalUrl };
                    const compressible = isTextPath(url) || type === 'css' || type === 'js';
                    const asset = { status: res.status, finalUrl, sizes: sizesOf(res.body, compressible), children: [] };
                    if (type === 'css') {
                        const text = res.body.toString('utf8');
                        const refs = analyzeCss(text);
                        if (parser) asset.stats = analyzeStylesheet(text, parser);
                        asset.children = [...refs.imports.map((u) => ({ type: 'css', url: u })), ...refs.fonts.map((u) => ({ type: 'fonts', url: u })), ...refs.images.map((u) => ({ type: 'images', url: u }))];
                    } else if (type === 'js') {
                        asset.children = parseJsImports(res.body.toString('utf8')).map((u) => ({ type: 'js', url: u }));
                    }
                    return asset;
                })(),
            );
        }
        return cache.get(url);
    };

    while (queue.length) {
        const item = queue.shift();
        let url;
        try {
            url = new URL(item.url, item.base);
        } catch {
            continue;
        }
        if (!/^https?:$/.test(url.protocol)) continue;
        url.hash = '';
        if (url.origin !== origin) {
            external.add(url.href);
            continue;
        }
        if (files.has(url.href) || !item.type) continue;
        const asset = await load(url.href, item.type);
        if (asset.status >= 400) {
            missing.push(url.href);
            files.set(url.href, null);
            continue;
        }
        if (asset.redirectedTo) {
            // A same-origin link that redirects to another origin is an external reference, as a direct link to it is.
            external.add(asset.redirectedTo);
            files.set(url.href, null);
            continue;
        }
        files.set(url.href, { url: url.pathname + url.search, type: item.type, ...asset.sizes, ...(asset.stats ? { rules: asset.stats.rules } : {}) });
        if (asset.stats) sheetStats.set(url.href, asset.stats);
        for (const child of asset.children) queue.push({ ...child, base: asset.finalUrl ?? url.href });
    }

    const list = [...files.values()].filter(Boolean);
    const of = (type) => list.filter((f) => f.type === type);
    const css = of('css');
    const js = of('js');
    const cssSizes = addSizes(css);
    const jsSizes = addSizes(js);
    const rest = addSizes(list.filter((f) => f.type !== 'css' && f.type !== 'js'));
    const total = addSizes([htmlSizes, cssSizes, jsSizes, rest]);
    const metrics = {
        'html.raw': htmlSizes.raw,
        'html.gzip': htmlSizes.gzip,
        'html.brotli': htmlSizes.brotli,
        'css.files': css.length,
        'css.raw': cssSizes.raw,
        'css.gzip': cssSizes.gzip,
        'css.brotli': cssSizes.brotli,
        'css.inlineCount': doc.inlineStyles.length,
        'css.inlineBytes': utf8Length(doc.inlineStyles),
        'js.files': js.length,
        'js.raw': jsSizes.raw,
        'js.gzip': jsSizes.gzip,
        'js.brotli': jsSizes.brotli,
        'js.inlineCount': doc.inlineScripts.length,
        'js.inlineBytes': utf8Length(doc.inlineScripts),
        'fonts.files': of('fonts').length,
        'fonts.bytes': addSizes(of('fonts')).raw,
        'images.files': of('images').length,
        'images.bytes': addSizes(of('images')).raw,
        'transfer.requests': 1 + list.length,
        'transfer.raw': total.raw,
        'transfer.gzip': total.gzip,
        'transfer.brotli': total.brotli,
        'dom.elements': doc.elements,
        'dom.maxDepth': doc.maxDepth,
        'class.attrs': doc.classAttrs,
        'class.chars': doc.classChars,
        'class.unique': doc.classNames.size,
        'style.attrs': doc.styleAttrs,
    };
    const inlineStats = parser ? doc.inlineStyles.map((text) => analyzeStylesheet(text, parser)) : [];
    if (parser) Object.assign(metrics, cssMetrics(mergeStats([...sheetStats.values(), ...inlineStats])));
    const cssErrors = [...sheetStats].filter(([, s]) => s.errors > 0).map(([u]) => new URL(u).pathname).concat(inlineStats.filter((s) => s.errors > 0).map(() => '<style>'));
    const page = { url: pageUrl, status: response.status, html: htmlSizes, files: list, missing, external: [...external], metrics, ...(cssErrors.length ? { cssErrors } : {}) };
    Object.defineProperty(page, 'classNames', { value: doc.classNames, enumerable: false });
    Object.defineProperty(page, 'cssSheets', { value: [...sheetStats, ...inlineStats.map((s, i) => [`inline:${createHash('sha1').update(doc.inlineStyles[i]).digest('hex')}`, s])], enumerable: false });
    return page;
}

// ---------------------------------------------------------------------------------------------
// Build directories

export function walkFiles(root) {
    const out = [];
    const visit = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const path = join(dir, entry.name);
            if (entry.isDirectory()) visit(path);
            else if (entry.isFile()) out.push(path);
        }
    };
    visit(root);
    return out.sort();
}

/** Metrics `dir.<type>.files|raw|gzip|brotli` of a build directory (sourcemaps left out of the total). */
export function directoryMetrics(root, files = walkFiles(root)) {
    const groups = Object.fromEntries([...FILE_TYPES, 'total'].map((t) => [t, []]));
    for (const path of files) {
        const type = classifyPath(path);
        if (type === 'maps') continue;
        const sizes = sizesOf(readFileSync(path), isTextPath(path));
        groups[type].push(sizes);
        groups.total.push(sizes);
    }
    const metrics = {};
    for (const [type, list] of Object.entries(groups)) {
        const s = addSizes(list);
        metrics[`dir.${type}.files`] = list.length;
        metrics[`dir.${type}.raw`] = s.raw;
        metrics[`dir.${type}.gzip`] = s.gzip;
        metrics[`dir.${type}.brotli`] = s.brotli;
    }
    return metrics;
}

const VITE_KINDS = [['css', 'CSS'], ['js', 'JS'], ['lazyCss', 'lazy CSS (dynamic imports)'], ['lazyJs', 'lazy JS (dynamic imports)']];

/**
 * Vite manifest: per entry the CSS and JS it loads (own file, static imports, their CSS) and, as lazy, what only its
 * dynamic imports reach (page chunks), raw/gzip/brotli. `sizeOf(file) -> { raw, gzip, brotli } | null` reads a built
 * file. Returns { [entry]: { css, js, lazyCss, lazyJs: { files, raw, gzip, brotli } } }.
 */
export function analyzeViteManifest(manifest, sizeOf) {
    const collect = (name, dynamic) => {
        const seen = new Set();
        const css = new Set();
        const js = new Set();
        const walk = (key) => {
            const c = manifest[key];
            if (!c || seen.has(key)) return;
            seen.add(key);
            if (c.file) (extensionOf(c.file) === '.css' ? css : js).add(c.file);
            for (const f of c.css ?? []) css.add(f);
            for (const k of c.imports ?? []) walk(k);
            if (dynamic) for (const k of c.dynamicImports ?? []) walk(k);
        };
        walk(name);
        return { css, js };
    };
    const measure = (set) => ({ files: set.size, ...addSizes([...set].map((f) => sizeOf(f) ?? { raw: 0, gzip: 0, brotli: 0 })) });
    const result = {};
    for (const [name, chunk] of Object.entries(manifest)) {
        if (!chunk.isEntry) continue;
        const eager = collect(name, false);
        const all = collect(name, true);
        const lazy = (kind) => new Set([...all[kind]].filter((f) => !eager[kind].has(f)));
        result[name] = { css: measure(eager.css), js: measure(eager.js), lazyCss: measure(lazy('css')), lazyJs: measure(lazy('js')) };
    }
    return result;
}

export function viteMetrics(entries) {
    const metrics = {};
    for (const [name, e] of Object.entries(entries)) {
        for (const [kind] of VITE_KINDS) {
            metrics[`vite.${name}.${kind}.files`] = e[kind].files;
            for (const enc of ['raw', 'gzip', 'brotli']) metrics[`vite.${name}.${kind}.${enc}`] = e[kind][enc];
        }
    }
    return metrics;
}

const VITE_MANIFESTS = ['.vite/manifest.json', 'manifest.json'];

function viteOf(root) {
    const file = VITE_MANIFESTS.map((f) => join(root, f)).find(existsSync);
    if (!file) return null;
    const manifest = JSON.parse(readFileSync(file, 'utf8'));
    const entries = analyzeViteManifest(manifest, (f) => {
        const path = join(root, f);
        return existsSync(path) ? sizesOf(readFileSync(path), isTextPath(path)) : null;
    });
    return Object.keys(entries).length ? entries : null;
}

/** Pages of a build directory: every .html file as its URL path; 404 pages left out. */
export function discoverPages(root) {
    const paths = [];
    for (const file of walkFiles(root)) {
        if (!/\.html?$/i.test(file)) continue;
        const rel = relative(root, file).split(sep).join('/');
        if (/(^|\/)404(\/index)?\.html?$/i.test(rel)) continue;
        paths.push(`/${rel.replace(/(^|\/)index\.html?$/i, '$1')}`.replace(/\.html?$/i, ''));
    }
    return paths.sort();
}

// ---------------------------------------------------------------------------------------------
// Static server

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.xml': 'application/xml; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.webmanifest': 'application/manifest+json',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
    '.otf': 'font/otf',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.avif': 'image/avif',
    '.ico': 'image/x-icon',
    '.pdf': 'application/pdf',
};

/**
 * Serves a build directory on 127.0.0.1 (random port): `/x` finds `x`, `x.html` or `x/index.html` (a directory without
 * the trailing slash is redirected to it). Answers in `encoding` ('identity' | 'gzip' | 'br') when the client accepts it
 * and the file is text, else as stored. Returns { origin, close, warm } (`warm` compresses every text file ahead).
 */
export async function startStaticServer(root, { encoding = 'identity' } = {}) {
    const base = resolve(root);
    const realBase = realpathSync(base);
    const compressed = new Map();
    const encode = (path, buffer) => {
        if (!compressed.has(path)) compressed.set(path, encoding === 'br' ? brotliBytes(buffer) : gzipBytes(buffer));
        return compressed.get(path);
    };
    // A path counts only when its real target (symlinks followed) lies inside the build directory, direct files and fallbacks alike.
    const inside = (p) => {
        try {
            const real = realpathSync(p);
            return real === realBase || real.startsWith(realBase + sep);
        } catch {
            return false;
        }
    };
    const isFile = (p) => existsSync(p) && inside(p) && statSync(p).isFile();
    const isDirectory = (p) => existsSync(p) && inside(p) && statSync(p).isDirectory();
    const indexOf = (dir) => ['index.html', 'index.htm'].map((name) => join(dir, name)).find(isFile);
    const locate = (pathname) => {
        const target = resolve(base, `.${decodeURIComponent(pathname)}`);
        if (target !== base && !target.startsWith(base + sep)) return null;
        if (isFile(target)) return { path: target };
        if (isDirectory(target)) {
            const index = indexOf(target);
            if (index) return pathname.endsWith('/') ? { path: index } : { redirect: `${pathname}/` };
            if (pathname.endsWith('/')) return null;
            // a directory without an index (only assets in it) does not hide a page of the same name: docs.html beside docs/app.css
        }
        const page = [`${target}.html`, `${target}.htm`].find(isFile);
        return page ? { path: page } : null;
    };
    const server = createServer((req, res) => {
        try {
            const url = new URL(req.url ?? '/', 'http://localhost');
            const found = locate(url.pathname);
            if (!found) {
                res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
                return;
            }
            if (found.redirect) {
                res.writeHead(301, { location: found.redirect + url.search }).end();
                return;
            }
            let body = readFileSync(found.path);
            const headers = { 'content-type': MIME[extensionOf(found.path)] ?? 'application/octet-stream', 'cache-control': 'no-cache' };
            const accepts = String(req.headers['accept-encoding'] ?? '');
            const want = encoding === 'br' ? 'br' : encoding === 'gzip' ? 'gzip' : null;
            if (want && isTextPath(found.path) && new RegExp(`\\b${want}\\b`).test(accepts)) {
                body = encode(found.path, body);
                headers['content-encoding'] = want;
                headers.vary = 'Accept-Encoding';
            }
            headers['content-length'] = body.length;
            res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : body);
        } catch (error) {
            res.writeHead(500, { 'content-type': 'text/plain' }).end(String(error.message ?? error));
        }
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const { port } = server.address();
    return {
        origin: `http://127.0.0.1:${port}`,
        warm: () => {
            if (encoding === 'identity') return;
            for (const file of walkFiles(base)) if (isTextPath(file)) encode(file, readFileSync(file));
        },
        close: () => new Promise((ok) => {
            server.closeAllConnections?.();
            server.close(ok);
        }),
    };
}

/** Fetcher of the static analysis: explicit identity encoding, redirects followed. */
export async function httpFetcher(url) {
    const res = await fetch(url, { headers: { 'accept-encoding': 'identity' }, redirect: 'follow' });
    return { status: res.status, body: Buffer.from(await res.arrayBuffer()), finalUrl: res.url || url };
}

// ---------------------------------------------------------------------------------------------
// Lighthouse

/** Metrics of one Lighthouse result (`lhr`): scores 0-100, times in ms, bytes, counts; null where the audit is missing. */
export function summarizeLhr(lhr) {
    const audit = (id) => lhr.audits?.[id];
    const numeric = (id) => audit(id)?.numericValue ?? null;
    const score = (id) => (lhr.categories?.[id]?.score == null ? null : Math.round(lhr.categories[id].score * 100));
    const dom = (name) => {
        const item = (audit('dom-size')?.details?.items ?? []).find((i) => i.statistic === name);
        const value = item?.value;
        return (typeof value === 'object' ? value?.value : value) ?? null;
    };
    const wasted = (id) => {
        const items = audit(id)?.details?.items;
        return Array.isArray(items) ? items.reduce((s, i) => s + (i.wastedBytes ?? 0), 0) : audit(id) ? 0 : null;
    };
    const group = (name) => audit('mainthread-work-breakdown')?.details?.items?.find((i) => i.group === name)?.duration ?? null;
    const requests = audit('network-requests')?.details?.items;
    return {
        performance: score('performance'),
        accessibility: score('accessibility'),
        bestPractices: score('best-practices'),
        seo: score('seo'),
        fcp: numeric('first-contentful-paint'),
        lcp: numeric('largest-contentful-paint'),
        tbt: numeric('total-blocking-time'),
        cls: numeric('cumulative-layout-shift'),
        speedIndex: numeric('speed-index'),
        tti: numeric('interactive'),
        byteWeight: numeric('total-byte-weight'),
        requests: Array.isArray(requests) ? requests.length : null,
        domElements: dom('Total DOM Elements'),
        domDepth: dom('Maximum DOM Depth'),
        unusedCss: wasted('unused-css-rules'),
        unusedJs: wasted('unused-javascript'),
        mainThread: numeric('mainthread-work-breakdown'),
        styleLayout: group('styleLayout'),
    };
}

/** Per metric { median, min, max, values } over the runs ([summarizeLhr result]); metrics without a value are left out. */
export function aggregateRuns(runs) {
    const out = {};
    for (const id of LH_IDS) {
        const s = spreadOf(runs.map((r) => r[id]));
        if (s) out[id] = s;
    }
    return out;
}

// ---------------------------------------------------------------------------------------------
// Comparison

/** Path key that pairs a page of A with its page in B: pathname + search, no trailing slash. */
export function pageKey(url) {
    const u = new URL(url);
    const path = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : u.pathname;
    return path + u.search;
}

/** Pairs the pages of two sides by path; two single pages with different paths are paired as they are. Returns { matched: [{ key, a, b }], onlyA, onlyB }. */
export function pairPages(pagesA, pagesB) {
    const byKeyB = new Map(pagesB.map((p) => [p.key, p]));
    const matched = [];
    const usedB = new Set();
    for (const a of pagesA) {
        const b = byKeyB.get(a.key);
        if (b && !usedB.has(b.key)) {
            matched.push({ key: a.key, a, b });
            usedB.add(b.key);
        }
    }
    if (matched.length === 0 && pagesA.length === 1 && pagesB.length === 1) {
        const [a] = pagesA;
        const [b] = pagesB;
        return { matched: [{ key: a.key === b.key ? a.key : `${a.key} ↔ ${b.key}`, a, b }], onlyA: [], onlyB: [] };
    }
    return { matched, onlyA: pagesA.filter((a) => !matched.some((m) => m.a === a)), onlyB: pagesB.filter((b) => !usedB.has(b.key)) };
}

/** Mean of every metric id over flat metric bags (missing values skipped); the highest specificity is the highest of the pages, not a mean. */
export function meanMetrics(bags) {
    const ids = new Set(bags.flatMap((b) => Object.keys(b)));
    const out = {};
    for (const id of ids) {
        const values = bags.map((b) => b[id]).filter((x) => Number.isFinite(x));
        const m = id === 'cssx.spec.max' ? (values.length ? Math.max(...values) : null) : mean(values);
        if (m !== null) out[id] = m;
    }
    return out;
}

/**
 * The range of a mean per page over runs: per metric id, the mean over the pages of the lowest and the highest run of each page
 * ({ median, min, max, values: [min, max] }); metrics a page measured in one run only have none.
 */
function meanSpread(pages, id) {
    // The same pages as the mean row: every page the mean covers has to have runs to range over, else there is no honest range.
    const sampled = pages.filter((p) => (p.metrics ? Number.isFinite(p.metrics[id]) : Boolean(p.spread?.[id])));
    const list = sampled.map((p) => p.spread?.[id]);
    if (list.length === 0 || list.some((s) => !s || s.values.length < 2)) return null;
    const min = mean(list.map((s) => s.min));
    const max = mean(list.map((s) => s.max));
    return { median: mean(list.map((s) => s.median)), min, max, values: [min, max] };
}

export function meanSpreads(pages) {
    const out = {};
    for (const id of new Set(pages.flatMap((p) => Object.keys(p.spread ?? {})))) {
        const spread = meanSpread(pages, id);
        if (spread) out[id] = spread;
    }
    return out;
}

/**
 * Means of the two sides over paired pages ([{ a, b }]), metric by metric over the pairs that have the metric on both sides, so a
 * value of one page is never set against another page's. A metric only one side measured at all keeps that side's own mean; one
 * both measured, but on no common pair, has none on either. Returns { a: { metrics, spread }, b: { metrics, spread } }.
 */
export function pairedMeans(pairs) {
    const ids = new Set(pairs.flatMap((p) => [...Object.keys(p.a.metrics ?? {}), ...Object.keys(p.b.metrics ?? {})]));
    const out = { a: { metrics: {}, spread: {} }, b: { metrics: {}, spread: {} } };
    const finite = (page, id) => Number.isFinite(page.metrics?.[id]);
    for (const id of ids) {
        const hasA = pairs.some((p) => finite(p.a, id));
        const hasB = pairs.some((p) => finite(p.b, id));
        const sample = hasA && hasB ? pairs.filter((p) => finite(p.a, id) && finite(p.b, id)) : pairs;
        if (sample.length === 0) continue;
        for (const side of ['a', 'b']) {
            const pages = sample.map((p) => p[side]);
            const value = meanMetrics(pages.map((p) => ({ [id]: p.metrics?.[id] })))[id];
            if (value !== undefined) out[side].metrics[id] = value;
            const spread = meanSpread(pages, id);
            if (spread) out[side].spread[id] = spread;
        }
    }
    return out;
}

/** One comparison table per category: [{ id, title, rows: [{ id, label, unit, better, a, b, abs, pct, verdict }] }]; categories without a value on either side are dropped. */
export function compareCategories(categories, metricsA, metricsB, spreadA = {}, spreadB = {}) {
    const out = [];
    for (const category of categories) {
        const rows = [];
        for (const d of category.metrics) {
            const a = metricsA[d.id] ?? null;
            const b = metricsB[d.id] ?? null;
            if (a === null && b === null) continue;
            const sa = spreadA[d.id] ?? null;
            const sb = spreadB[d.id] ?? null;
            let mark = verdict(d, a, b);
            if (d.noisy && (mark === 'better' || mark === 'worse') && sa?.values.length > 1 && sb?.values.length > 1 && sa.min <= sb.max && sb.min <= sa.max) mark = 'noise';
            rows.push({ ...d, a, b, ...(d.unit === 'spec' ? { abs: null, pct: null } : delta(a, b)), verdict: mark, spreadA: sa, spreadB: sb });
        }
        if (rows.length) out.push({ id: category.id, title: category.title, rows });
    }
    return out;
}

/** The biggest changes by relative delta: { better: [rows], worse: [rows] }; neutral, unchanged and zero-based metrics left out. */
export function biggestDeltas(tables, limit = 6) {
    const seen = new Set();
    const rows = tables
        .flatMap((t) => t.rows)
        .filter((r) => r.pct !== null && r.summary !== false && (r.verdict === 'better' || r.verdict === 'worse') && (!r.id.startsWith('dir.') || r.id.startsWith('dir.total.')))
        .filter((r) => !seen.has(`${r.label}|${r.a}|${r.b}`) && seen.add(`${r.label}|${r.a}|${r.b}`));
    const top = (v) => rows.filter((r) => r.verdict === v).sort((x, y) => Math.abs(y.pct) - Math.abs(x.pct)).slice(0, limit);
    return { better: top('better'), worse: top('worse') };
}

// ---------------------------------------------------------------------------------------------
// Markdown

const cell = (value) => String(value).replace(/\|/g, '\\|');

function spreadText(row, side) {
    const s = side === 'a' ? row.spreadA : side === 'b' ? row.spreadB : row.spread;
    return s && s.values.length > 1 ? ` (${formatValue(row.unit, s.min)}–${formatValue(row.unit, s.max)})` : '';
}

export function renderTable(rows, { spread = false } = {}) {
    const lines = ['| Metric | A | B | Δ | Δ % | |', '|---|--:|--:|--:|--:|:-:|'];
    for (const r of rows) {
        lines.push(`| ${cell(r.label)} | ${formatValue(r.unit, r.a)}${spread ? spreadText(r, 'a') : ''} | ${formatValue(r.unit, r.b)}${spread ? spreadText(r, 'b') : ''} | ${formatDelta(r.unit, r.abs)} | ${formatPct(r.pct)} | ${VERDICT_MARK[r.verdict]} |`);
    }
    return lines.join('\n');
}

export function renderSnapshotTable(rows) {
    return ['| Metric | Value |', '|---|--:|', ...rows.map((r) => `| ${cell(r.label)} | ${formatValue(r.unit, r.value)}${spreadText(r, 'value')} |`)].join('\n');
}

/** The slowest selectors of Chrome's selector statistics: [{ selector, elapsedUs, attempts, fastReject, matches }]. */
export function renderSelectorTable(list) {
    const shorten = (s) => (s.length > 90 ? `${s.slice(0, 87)}...` : s);
    const rows = list.map((r) => `| \`${cell(shorten(r.selector)).replace(/`/g, "'")}\` | ${Math.round(r.elapsedUs)} µs | ${formatValue('count', Math.round(r.attempts))} | ${formatValue('count', Math.round(r.fastReject))} | ${formatValue('count', Math.round(r.matches))} |`);
    return ['| Selector | Match time | Attempts | Fast rejects | Matches |', '|---|--:|--:|--:|--:|', ...rows].join('\n');
}

/** A table of all pages of a snapshot: one row per page, the page metrics as columns. */
export function renderPageGrid(pages, definitions) {
    const lines = [`| Page | ${definitions.map((d) => cell(d.label)).join(' | ')} |`, `|---|${definitions.map(() => '--:').join('|')}|`];
    for (const p of pages) lines.push(`| ${cell(p.key)} | ${definitions.map((d) => formatValue(d.unit, p.metrics[d.id] ?? null)).join(' | ')} |`);
    return lines.join('\n');
}

function summaryLines({ better, worse }, labelA, labelB) {
    const line = (r) => `- ${r.label}: ${formatValue(r.unit, r.a)} → ${formatValue(r.unit, r.b)} (${formatPct(r.pct)})`;
    const out = [`Deltas are ${labelB} (B) against ${labelA} (A); ✓ = B better, ✗ = B worse, = = no change, ≈ = a change inside the run-to-run range of the runs (noise).`, ''];
    out.push('**Biggest improvements in B**', '', ...(better.length ? better.map(line) : ['- none']), '', '**Biggest regressions in B**', '', ...(worse.length ? worse.map(line) : ['- none']));
    return out;
}

/** What a side's runtime numbers were measured with, as a phrase ('' when it has none): runs, form factors, trace slowdown, server encoding. */
export function describeMeasuredWith(measured) {
    const s = measured?.settings;
    if (!s) return '';
    const parts = [];
    if (s.runs > 0) parts.push(`Lighthouse ${s.runs} run(s) (${(s.forms ?? []).join(', ')})`);
    if (s.trace) parts.push(`Chrome trace ${s.trace.runs} run(s), ${s.trace.cpuSlowdown > 1 ? `CPU slowed x${s.trace.cpuSlowdown}` : 'real CPU'}, interactions ${s.trace.interactions}${s.trace.resize ? '' : ', no resize'}`);
    if (s.serveEncoding) parts.push(`served as ${s.serveEncoding}`);
    return parts.join('; ');
}

/** The conditions that change a side's Lighthouse (`lh`) and Chrome trace (`rt`) numbers: [{ name, value, scopes }] of what the side recorded. */
export function conditionsOf(side) {
    const m = side?.measured;
    if (!m) return [];
    const list = [
        ['server encoding', m.settings?.serveEncoding, ['lh', 'rt']],
        ['trace CPU slowdown', m.settings?.trace?.cpuSlowdown, ['rt']],
        ['trace interactions', m.settings?.trace?.interactions, ['rt']],
        ['trace resize', m.settings?.trace?.resize, ['rt']],
        ['Chrome', m.environment?.chrome, ['lh', 'rt']],
        ['machine', m.environment?.machine, ['lh', 'rt']],
        ...Object.entries(m.environment?.throttling ?? {}).map(([form, text]) => [`Lighthouse ${form} throttling`, text, [`lh.${form}`]]),
    ];
    return list.filter(([, value]) => value !== undefined && value !== null).map(([name, value, scopes]) => ({ name, value: String(value), scopes }));
}

/** The conditions both sides recorded and that differ: [{ name, a, b, scopes }]. A condition only one side recorded is not compared. */
export function differingConditions(a, b) {
    const other = new Map(conditionsOf(b).map((c) => [c.name, c]));
    return conditionsOf(a).filter((c) => other.has(c.name) && other.get(c.name).value !== c.value).map((c) => ({ name: c.name, a: c.value, b: other.get(c.name).value, scopes: c.scopes }));
}

/** Takes the verdict from the Lighthouse and trace rows whose measurement conditions differ between the sides: the values stay. */
export function muteRuntimeRows(tables, differing) {
    muteRows(tables, [...new Set(differing.flatMap((d) => d.scopes))].map((scope) => `${scope}.`));
}

/** Takes the verdict from the rows whose id starts with one of `prefixes`; the values stay. */
export function muteRows(tables, prefixes) {
    for (const table of tables) for (const row of table.rows) if (prefixes.some((prefix) => row.id.startsWith(prefix))) row.verdict = 'n/a';
}

const describeSide = (name, s) => {
    const parts = [`${s.source} (${s.kind}), ${s.pages} page(s)`];
    if (s.buildCommand) parts.push(`built with \`${s.buildCommand}\``);
    if (s.measured) parts.push(`measured ${s.measured.generatedAt.slice(0, 10)}${s.measured.environment?.node ? ` on Node ${s.measured.environment.node}` : ''}`);
    if (s.conditions) parts.push(`runtime numbers: ${s.conditions}`);
    return `- ${name}: ${parts.join(', ')}`;
};

/** Ids of the CSS complexity rows: page, site and directory level. */
const CSS_ROW_PREFIXES = ['cssx.', 'site.cssRules', 'site.cssSelectors', 'site.cssDeclarations', 'site.cssSpecMax', 'dir.css.rules', 'dir.css.selectors', 'dir.css.declarations', 'dir.css.specMax'];

/** The whole report.md from the report object built by `buildReport`. */
export function renderMarkdown(report) {
    const { labels, settings, environment, tables, pages, sides, notes } = report;
    const snapshot = report.mode === 'snapshot';
    const L = [`# ${snapshot ? `${labels.a} (snapshot)` : `${labels.a} vs ${labels.b}`}`, ''];
    L.push(snapshot ? `Generated ${report.generatedAt} by compare-builds.mjs. Values are means per page over all pages; Lighthouse values are medians of the runs, the range in parentheses.` : `Generated ${report.generatedAt} by compare-builds.mjs. A = **${labels.a}** (before), B = **${labels.b}** (after).`, '');
    L.push('## Summary', '');
    if (snapshot) L.push(...report.highlights.map((r) => `- ${r.label}: ${formatValue(r.unit, r.value)}`), '');
    else L.push(...summaryLines(report.biggest, labels.a, labels.b), '');
    L.push('## Setup', '', describeSide('A', sides.a));
    if (sides.b) L.push(describeSide('B', sides.b));
    L.push(`- Basis of the means: ${report.basis}`);
    L.push(`- Lighthouse: ${settings.runs > 0 ? `${settings.runs} run(s) per page and form factor (${settings.forms.join(', ')}), median; range of the runs in parentheses` : 'not run'}${settings.serveEncoding ? `; built-in server answers in ${settings.serveEncoding}` : ''}`);
    L.push(`- Environment: ${environment.machine}; Node ${environment.node}${environment.chrome ? `; ${environment.chrome}` : ''}${environment.lighthouse ? `; Lighthouse ${environment.lighthouse}` : ''}`);
    for (const [form, text] of Object.entries(environment.throttling ?? {})) L.push(`- Lighthouse ${form} throttling: ${text}`);
    L.push('- Static sizes: text assets gzip (level 9) and brotli (quality 11) of each file; images and fonts as stored; page transfer = HTML + every same-origin file it references (stylesheets with @import, fonts and images, scripts with static imports, module preloads, astro islands).', '');
    if (settings.trace) L.push(`- Style trace: ${settings.trace.runs} run(s) per page and pass; ${environment.trace?.description ?? ''}`);
    for (const n of notes) L.push(`> ${n}`, '');
    for (const t of tables) L.push(`## ${t.title}`, '', snapshot ? renderSnapshotTable(t.rows) : renderTable(t.rows, { spread: t.id.startsWith('lh.') || t.id === 'rt' }), '');
    for (const [name, list] of [['A', report.selectors?.a ?? []], ['B', report.selectors?.b ?? []]]) {
        if (list.length) L.push(`## Slowest selectors ${name} (Chrome selector stats of the author CSS; sum over the pages of the median of the runs)`, '', renderSelectorTable(list), '');
    }
    if (snapshot && pages.list.length) {
        L.push('## Pages', '', renderPageGrid(pages.list, report.pageDefinitions), '');
    } else if (pages.matched?.length) {
        L.push('## Pages', '');
        for (const p of pages.matched) L.push(`### ${p.key}`, '', renderTable(p.rows, { spread: true }), '');
    }
    for (const [name, list] of [['A', pages.onlyA ?? []], ['B', pages.onlyB ?? []]]) {
        if (list.length) L.push(`## Pages only in ${name}`, '', ...list.map((p) => `- ${p.key}${p.error ? ` (${p.error})` : ''}`), '');
    }
    return `${L.join('\n').trimEnd()}\n`;
}

// ---------------------------------------------------------------------------------------------
// Report

/** Metric ids of the form factors a side has Lighthouse values for. */
export const formsOf = (...sides) => ['mobile', 'desktop'].filter((f) => sides.some((s) => s && (Object.keys(s.metrics ?? {}).some((k) => k.startsWith(`lh.${f}.`)) || s.pages.some((p) => Object.keys(p.metrics ?? {}).some((k) => k.startsWith(`lh.${f}.`))))));

/** Dynamic category of the Vite entries found in the site-level metrics of both sides (`vite.<entry>.<css|js>.<files|raw|gzip|brotli>`). */
export function viteCategory(...bags) {
    const names = new Set();
    for (const bag of bags) for (const id of Object.keys(bag ?? {})) if (id.startsWith('vite.') && /\.(css|js|lazyCss|lazyJs)\.files$/.test(id)) names.add(id.slice(5, id.lastIndexOf('.', id.lastIndexOf('.') - 1)));
    if (names.size === 0) return null;
    return {
        id: 'vite',
        title: 'Vite manifest entries (own file, static imports and their CSS; lazy = reached only by dynamic imports)',
        metrics: [...names].sort().flatMap((n) => VITE_KINDS.flatMap(([k, label]) => [def(`vite.${n}.${k}.files`, `${n} ${label} files`, 'count'), ...['raw', 'gzip', 'brotli'].map((e) => def(`vite.${n}.${k}.${e}`, `${n} ${label} ${e}`, 'bytes'))])),
    };
}

const HIGHLIGHTS = ['html.brotli', 'css.brotli', 'js.brotli', 'transfer.brotli', 'transfer.requests', 'dom.elements', 'class.attrs', 'class.unique', 'cssx.rules', 'cssx.selectors', 'rt.styleLayout.ms'];

/**
 * Report of one side (`b` null: a snapshot) or two. `a` and `b` are side data: { label, source, kind, build, warnings,
 * metrics (site level), pages: [{ key, url, error?, metrics, spread }] } as `sideData` builds them (and report.json keeps them).
 */
export function buildReport({ a, b = null, settings, environment, generatedAt = new Date().toISOString() }) {
    const forms = formsOf(a, b);
    const categories = [...STATIC_CATEGORIES, SITE_CATEGORY, ...forms.map(lighthouseCategory), RUNTIME_CATEGORY, BUILD_CATEGORY, DIR_CATEGORY];
    const vite = viteCategory(a.metrics, b?.metrics);
    if (vite) categories.push(vite);
    const ok = (side) => side.pages.filter((p) => !p.error);
    const failed = (side) => side.pages.filter((p) => p.error);
    const pairing = b ? pairPages(ok(a), ok(b)) : null;
    const paired = Boolean(pairing?.matched.length);
    const sideMetrics = (side, means) => ({ ...means, ...side.metrics, ...(side.build ? { 'build.seconds': side.build.seconds } : {}) });
    const base = {
        tool: 'compare-builds.mjs',
        generatedAt,
        mode: b ? 'comparison' : 'snapshot',
        labels: { a: a.label, b: b?.label ?? null },
        settings,
        environment,
        sides: { a: describeData(a), b: b ? describeData(b) : null },
        data: { a, b },
        selectors: { a: a.selectorTop ?? [], b: b?.selectorTop ?? [] },
    };
    const notes = [...a.warnings.map((w) => `A: ${w}`), ...(b?.warnings ?? []).map((w) => `B: ${w}`)];

    if (!b) {
        const metrics = sideMetrics(a, meanMetrics(ok(a).map((p) => p.metrics)));
        const spreads = meanSpreads(ok(a));
        const tables = categories.map((c) => ({ id: c.id, title: c.title, rows: c.metrics.filter((d) => metrics[d.id] !== undefined).map((d) => ({ ...d, value: metrics[d.id], spread: spreads[d.id] ?? null })) })).filter((t) => t.rows.length);
        const defs = [...STATIC_CATEGORIES.flatMap((c) => c.metrics), ...forms.flatMap((f) => lighthouseCategory(f).metrics), ...RUNTIME_CATEGORY.metrics];
        const present = (id) => ok(a).some((p) => p.metrics[id] !== undefined);
        const pageDefinitions = [...PAGE_KEY_METRICS, ...CSS_PAGE_METRICS.filter(present), ...forms.flatMap((f) => PAGE_LH_METRICS.map((m) => `lh.${f}.${m}`)), ...RUNTIME_PAGE_METRICS.filter(present)].map((id) => defs.find((d) => d.id === id));
        return {
            ...base,
            basis: `mean per page over ${ok(a).length} page(s)`,
            notes,
            highlights: HIGHLIGHTS.map((id) => defs.find((d) => d.id === id)).filter((d) => metrics[d.id] !== undefined).map((d) => ({ ...d, value: metrics[d.id] })),
            tables,
            pageDefinitions,
            pages: { list: ok(a).map((p) => ({ key: p.key, metrics: p.metrics })), onlyA: failed(a).map((p) => ({ key: p.key, error: p.error })) },
        };
    }

    const common = paired ? pairedMeans(pairing.matched) : null;
    const basisA = paired ? pairing.matched.map((m) => m.a) : ok(a);
    const basisB = paired ? pairing.matched.map((m) => m.b) : ok(b);
    const meansA = common?.a ?? { metrics: meanMetrics(basisA.map((p) => p.metrics)), spread: meanSpreads(basisA) };
    const meansB = common?.b ?? { metrics: meanMetrics(basisB.map((p) => p.metrics)), spread: meanSpreads(basisB) };
    const tables = compareCategories(categories, sideMetrics(a, meansA.metrics), sideMetrics(b, meansB.metrics), meansA.spread, meansB.spread);
    const differing = differingConditions(a, b);
    muteRuntimeRows(tables, differing);
    const cssIncomplete = Boolean(a.cssIncomplete || b.cssIncomplete);
    if (cssIncomplete) muteRows(tables, CSS_ROW_PREFIXES);
    const pageDefs = [...STATIC_CATEGORIES.flatMap((c) => c.metrics), ...forms.flatMap((f) => lighthouseCategory(f).metrics), ...RUNTIME_CATEGORY.metrics];
    const pageIds = [...PAGE_KEY_METRICS, ...CSS_PAGE_METRICS, ...forms.flatMap((f) => PAGE_LH_METRICS.map((m) => `lh.${f}.${m}`)), ...RUNTIME_PAGE_METRICS];
    const matched = (pairing.matched ?? []).map((p) => {
        const [table] = compareCategories([{ id: 'page', title: p.key, metrics: pageIds.map((id) => pageDefs.find((d) => d.id === id)) }], p.a.metrics, p.b.metrics, p.a.spread, p.b.spread);
        muteRuntimeRows(table ? [table] : [], differing);
        if (cssIncomplete && table) muteRows([table], CSS_ROW_PREFIXES);
        return { key: p.key, urlA: p.a.url, urlB: p.b.url, rows: table?.rows ?? [] };
    });
    if (!paired && ok(a).length && ok(b).length) notes.unshift('No page of A has the path of a page in B: the means are over all pages of each build, so the page sets (and their content) differ.');
    else if (pairing.onlyA.length || pairing.onlyB.length) notes.unshift(`Means are over the ${pairing.matched.length} paired page(s); ${pairing.onlyA.length} page(s) only in A and ${pairing.onlyB.length} only in B are listed at the end.`);
    const unequalPaths = pairing.matched.filter((m) => m.key.includes(' ↔ '));
    if (unequalPaths.length) notes.unshift(`The two single pages have different paths (${unequalPaths[0].key}): the deltas compare different pages, which may be intended.`);
    if (differing.length) notes.unshift(`Measurement conditions differ between A and B (${differing.map((d) => d.name).join('; ')}): the Lighthouse and Chrome trace rows that depend on them show the values without a verdict (✓ ✗ ≈).`);
    if (cssIncomplete) notes.unshift('A stylesheet did not parse completely (see the warnings): the CSS complexity rows show the values without a verdict, since missing rules would read as an improvement.');
    return {
        ...base,
        basis: paired ? `mean per page over ${pairing.matched.length} paired page(s)` : ok(a).length && ok(b).length ? 'mean per page over all pages of each build (no page paths in common)' : 'no pages (build directory totals only)',
        notes,
        biggest: biggestDeltas(tables),
        tables,
        pages: {
            matched,
            onlyA: [...pairing.onlyA, ...failed(a)].map((p) => ({ key: p.key, error: p.error })),
            onlyB: [...pairing.onlyB, ...failed(b)].map((p) => ({ key: p.key, error: p.error })),
        },
    };
}

function describeData(d) {
    return { source: d.source, kind: d.kind, pages: d.pages.length, buildCommand: d.build?.command ?? null, measured: d.loadedFrom ? d.measured : null, conditions: describeMeasuredWith(d.measured) };
}

// ---------------------------------------------------------------------------------------------
// Orchestration

const log = (message) => console.error(message);

const die = (message, code = 2) => {
    console.error(`✗ ${message}`);
    process.exit(code);
};

function parseArgs(argv) {
    const o = {};
    for (let i = 0; i < argv.length; i++) {
        if (!argv[i].startsWith('--')) continue;
        const key = argv[i].slice(2);
        o[key] = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    }
    return o;
}

const isUrl = (target) => /^https?:\/\//i.test(target);
const REPORT_REF = /^(.*\.json)(?:#([ab]))?$/i;

function timedBuild(command, cwd) {
    const started = process.hrtime.bigint();
    const result = spawnSync(command, { shell: true, cwd: resolve(cwd ?? '.'), stdio: ['ignore', 'ignore', 'inherit'] });
    const seconds = Number(process.hrtime.bigint() - started) / 1e9;
    if (result.status !== 0) throw new Error(`Build command failed (exit ${result.status}): ${command}`);
    return { command, seconds };
}

const localPageExists = (dir, pathname) => {
    const target = resolve(dir, `.${decodeURIComponent(pathname)}`);
    return [target, `${target}.html`, `${target}.htm`, join(target, 'index.html'), join(target, 'index.htm')].some((p) => existsSync(p) && statSync(p).isFile());
};

/** A side of the comparison: a saved report (`report.json[#a|#b]`), a build directory or a URL. */
async function prepareSide(name, target, o) {
    const ref = target.match(REPORT_REF);
    if (ref && !isUrl(target)) {
        if (!existsSync(ref[1])) throw new Error(`--${name} ${ref[1]} does not exist.`);
        const saved = JSON.parse(readFileSync(ref[1], 'utf8'));
        const data = saved.data?.[ref[2] ?? 'a'];
        if (!data) throw new Error(`--${name} ${target}: the report holds no side "${ref[2] ?? 'a'}".`);
        if (o[`build-cmd-${name}`]) throw new Error(`--build-cmd-${name} cannot be used with a saved report.`);
        return { name, loaded: { ...data, label: typeof o[`label-${name}`] === 'string' ? o[`label-${name}`] : data.label, loadedFrom: ref[1], measured: data.measured ?? { generatedAt: saved.generatedAt, environment: saved.environment, settings: saved.settings } } };
    }
    const label = typeof o[`label-${name}`] === 'string' ? o[`label-${name}`] : isUrl(target) ? new URL(target).host : basename(resolve(target));
    const side = { name, label, source: target, kind: isUrl(target) ? 'url' : 'dir', pages: [], metrics: {}, warnings: [] };
    if (typeof o[`build-cmd-${name}`] === 'string') {
        log(`Building ${name.toUpperCase()}: ${o[`build-cmd-${name}`]}`);
        side.build = timedBuild(o[`build-cmd-${name}`], o[`build-cwd-${name}`]);
    }
    if (side.kind === 'dir') {
        const dir = resolve(target);
        if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`--${name} ${target} is not a directory, a URL or a saved report.`);
        side.dir = dir;
        side.server = await startStaticServer(dir, { encoding: o['serve-encoding'] ?? 'br' });
        side.origin = side.server.origin;
    } else {
        side.origin = new URL(target).origin;
    }
    const urlsFile = typeof o.urls === 'string' ? readFileSync(o.urls, 'utf8') : null;
    // The list is shared by both sides, so an entry names a page by its path and query, read against each side's own base (an absolute URL included).
    const onSide = (url) => {
        // Only the path and query of an entry count; the origin is this side's own (a path that starts with `//` stays a path).
        const entry = new URL(url);
        const page = new URL(side.origin);
        page.pathname = entry.pathname;
        page.search = entry.search;
        return page.href;
    };
    if (urlsFile) side.pages = parseUrlsFile(urlsFile, side.origin).map((e) => ({ url: onSide(e.url) }));
    else if (side.kind === 'dir') side.pages = discoverPages(side.dir).map((p) => ({ url: new URL(p, side.origin).href }));
    else side.pages = [{ url: new URL(target).href }];
    // Entries of a shared list that differ only by origin are one page once read against this side's origin.
    const seenUrls = new Set();
    side.pages = side.pages.filter((p) => !seenUrls.has(p.url) && seenUrls.add(p.url)).map((p) => ({ ...p, key: pageKey(p.url) }));
    const exact = (p) => new URL(p.url).pathname + new URL(p.url).search;
    const counts = new Map();
    for (const p of side.pages) counts.set(p.key, (counts.get(p.key) ?? 0) + 1);
    if (side.kind === 'dir') {
        // In a build directory `/docs` and `/docs/` are one page (the server redirects one to the other): it is measured once, so two pages of A never pair with the same page of B.
        const seenKeys = new Set();
        side.pages = side.pages.filter((p) => {
            if (!seenKeys.has(p.key)) return seenKeys.add(p.key);
            side.warnings.push(`${exact(p)} is the same page as ${p.key} (trailing slash): measured once.`);
            return false;
        });
    } else {
        // A server may answer `/docs` and `/docs/` differently: both are measured, each under its exact path.
        side.pages = side.pages.map((p) => (counts.get(p.key) > 1 ? { ...p, key: exact(p) } : p));
    }
    // The URL file is shared by both sides: a path the directory does not hold is not a page of this build.
    if (side.kind === 'dir' && urlsFile) side.pages = side.pages.filter((p) => localPageExists(side.dir, new URL(p.url).pathname));
    return { name, live: side };
}

async function analyzeSide(side) {
    const parser = await loadCssParser();
    if (!parser) side.warnings.push(`CSS complexity not measured: the CSS parser packages are missing (${INSTALL_CSS_PARSER}).`);
    const cache = new Map();
    const analyzed = [];
    for (const page of side.pages) {
        log(`  static ${side.name.toUpperCase()} ${page.key}`);
        const result = await analyzePage(page.url, { fetcher: httpFetcher, cache, css: parser });
        analyzed.push(Object.assign(page, result.error ? { error: result.error } : { static: result }));
        if (result.error) side.warnings.push(`${page.key} not measured: ${result.error}`);
        if (result.missing?.length) side.warnings.push(`${page.key}: ${result.missing.length} referenced file(s) not found (${result.missing.slice(0, 3).join(', ')})`);
        if (result.external?.length) side.warnings.push(`${page.key}: ${result.external.length} external file(s) not counted (${result.external.slice(0, 3).join(', ')})`);
        if (result.cssErrors?.length) {
            side.cssIncomplete = true;
            side.warnings.push(`${page.key}: ${result.cssErrors.length} stylesheet(s) did not parse completely (${result.cssErrors.slice(0, 3).join(', ')}): their rules are missing from the CSS complexity numbers, which are no measure of the change.`);
        }
    }
    side.pages = analyzed;
    const ok = analyzed.filter((p) => p.static);
    const uniqueFiles = (type) => new Map(ok.flatMap((p) => p.static.files.filter((f) => f.type === type).map((f) => [f.url, f])));
    const css = uniqueFiles('css');
    const js = uniqueFiles('js');
    side.metrics = {
        'site.pages': ok.length,
        'site.cssFiles': css.size,
        'site.cssBrotli': addSizes([...css.values()]).brotli,
        'site.jsFiles': js.size,
        'site.jsBrotli': addSizes([...js.values()]).brotli,
        'site.uniqueClasses': new Set(ok.flatMap((p) => [...p.static.classNames])).size,
    };
    if (parser) side.metrics = { ...side.metrics, ...siteCssMetrics(mergeStats([...new Map(ok.flatMap((p) => p.static.cssSheets ?? [])).values()])) };
    if (side.dir) {
        side.metrics = { ...side.metrics, ...directoryMetrics(side.dir) };
        if (parser) {
            const sheets = walkFiles(side.dir).filter((f) => classifyPath(f) === 'css');
            side.metrics = { ...side.metrics, ...directoryCssMetrics(sheets, (f) => readFileSync(f, 'utf8'), parser) };
            if (side.metrics['dir.css.parseErrors']) {
                side.cssIncomplete = true;
                side.warnings.push(`${side.metrics['dir.css.parseErrors']} rule(s) or stylesheet(s) of the build directory did not parse: they are missing from the CSS complexity numbers, which are no measure of the change.`);
            }
        }
        const vite = viteOf(side.dir);
        if (vite) side.metrics = { ...side.metrics, ...viteMetrics(vite) };
    }
}

/**
 * Chrome passes of the live sides (`selection` as for Lighthouse), interleaved page by page and run by run, A then B: per page one
 * coverage pass, then per run a timing trace and a selector-stats trace. Returns { results: Map `${side}|${key}` -> aggregateTrace,
 * selectorTop: { a, b } (the slowest selectors of a side, pooled over its pages), environment }.
 */
async function measureTrace(selection, { runs, interact, resize, cpu, parser }) {
    const browser = await launchChrome();
    if (!browser) throw new Error(`Playwright or Chrome is missing: ${INSTALL_PLAYWRIGHT}`);
    const raw = new Map();
    const pass = async (side, page, options, use) => {
        try {
            use(await tracePass(browser, page.url, { interact, resize, cpu, ...options }));
        } catch (error) {
            side.warnings.push(`Trace ${options.mode} ${page.key}: ${String(error.message ?? error).split('\n')[0]}`);
        }
    };
    let chrome = null;
    try {
        chrome = `Google Chrome ${browser.version()}`;
        const rounds = Math.max(...selection.map((s) => s.pages.length));
        for (let i = 0; i < rounds; i++) {
            for (const { side, pages } of selection) if (pages[i]) raw.set(`${side.name}|${pages[i].key}`, { side: side.name, timing: [], stats: [], coverage: null, interactions: null });
            for (const { side, pages } of selection) {
                const page = pages[i];
                if (!page) continue;
                log(`  trace coverage ${side.name.toUpperCase()} ${page.key}`);
                await pass(side, page, { mode: 'coverage' }, (r) => (raw.get(`${side.name}|${page.key}`).coverage = summarizeCoverage(r.coverage, parser)));
            }
            for (let r = 1; r <= runs; r++) {
                for (const { side, pages } of selection) {
                    const page = pages[i];
                    if (!page) continue;
                    const entry = raw.get(`${side.name}|${page.key}`);
                    log(`  trace ${side.name.toUpperCase()} ${page.key} run ${r}/${runs}`);
                    await pass(side, page, { mode: 'timing' }, (x) => {
                        entry.timing.push(summarizeTrace(x.events));
                        entry.interactions = x.interactions;
                    });
                    await pass(side, page, { mode: 'stats' }, (x) => entry.stats.push(summarizeSelectorStats(x.events)));
                }
            }
        }
    } finally {
        await browser.close();
    }
    const results = new Map();
    const pools = { a: [], b: [] };
    for (const [id, entry] of raw) {
        const aggregate = aggregateTrace(entry);
        results.set(id, aggregate);
        pools[entry.side].push(aggregate.selectorAll);
    }
    const description = `${chrome}, headless, viewport ${VIEWPORT_TEXT}, ${cpu > 1 ? `CPU slowed x${cpu}` : 'real CPU (no throttling)'}, a fresh context per pass, no network throttling`;
    return { results, selectorTop: { a: topSelectors(poolSelectors(pools.a)), b: topSelectors(poolSelectors(pools.b)) }, environment: { chrome, description } };
}

/** Lighthouse runs of the live sides, interleaved (page by page, form factor by form factor, run by run, A then B) so drift hits both alike. */
async function measureLighthouse(selection, { runs, forms }) {
    const results = new Map(); // `${side}|${key}|${form}` -> [summary]
    let environment = null;
    const rounds = Math.max(...selection.map((s) => s.pages.length));
    for (let i = 0; i < rounds; i++) {
        for (const form of forms) {
            for (let r = 1; r <= runs; r++) {
                for (const { side, pages } of selection) {
                    const page = pages[i];
                    if (!page) continue;
                    log(`  lighthouse ${form} ${side.name.toUpperCase()} ${page.key} run ${r}/${runs}`);
                    const [run] = (await runLighthouse([{ url: page.url, file: 'x.json' }], null, { formFactor: form, keepLhr: true })) ?? [];
                    const id = `${side.name}|${page.key}|${form}`;
                    if (!results.has(id)) results.set(id, []);
                    if (!run || run.error) {
                        side.warnings.push(`Lighthouse ${form} ${page.key} run ${r}: ${run?.error ?? 'no result'}`);
                        continue;
                    }
                    results.get(id).push(summarizeLhr(run.lhr));
                    environment ??= { lighthouse: run.lighthouseVersion, chrome: chromeVersion(), throttling: {} };
                    environment.throttling[form] ??= describeThrottling(run.lhr.configSettings);
                }
            }
        }
    }
    return { results, environment };
}

function chromeVersion() {
    for (const bin of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'google-chrome', 'google-chrome-stable']) {
        const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
        if (r.status === 0) return r.stdout.trim();
    }
    return null;
}

/** One line on the throttling of a Lighthouse run, from its configSettings. */
export function describeThrottling(settings = {}) {
    const t = settings.throttling ?? {};
    const parts = [`${settings.throttlingMethod ?? 'simulate'}`, `RTT ${t.rttMs ?? '?'} ms`, `${t.throughputKbps ? (t.throughputKbps / 1000).toFixed(1) : '?'} Mbps`, `CPU x${t.cpuSlowdownMultiplier ?? '?'}`];
    return parts.join(', ');
}

function describeEnvironment(extra) {
    const cpu = cpus()[0]?.model ?? 'unknown CPU';
    return { machine: `${cpu}, ${Math.round(totalmem() / 2 ** 30)} GiB RAM, ${platform()} ${release()} ${arch()}`, node: process.version, ...extra };
}

/** Serialisable data of a live side: its pages with flat metrics (static values and Lighthouse medians) and spreads. */
export function sideData(side, lhResults, forms, measured, trace = null) {
    const pages = side.pages.map((page) => {
        const metrics = { ...(page.static?.metrics ?? {}) };
        const spread = {};
        for (const form of forms) {
            for (const [id, s] of Object.entries(aggregateRuns(lhResults.get(`${side.name}|${page.key}|${form}`) ?? []))) {
                metrics[`lh.${form}.${id}`] = s.median;
                spread[`lh.${form}.${id}`] = s;
            }
        }
        const traced = trace?.results.get(`${side.name}|${page.key}`);
        if (traced) {
            Object.assign(metrics, traced.metrics);
            Object.assign(spread, traced.spread);
        }
        return { key: page.key, url: page.url, ...(page.error ? { error: page.error } : { files: page.static.files, missing: page.static.missing, external: page.static.external }), metrics, spread, ...(traced ? { selectorTop: traced.selectorTop } : {}) };
    });
    return { label: side.label, source: side.source, kind: side.kind, build: side.build ?? null, warnings: side.warnings, cssIncomplete: Boolean(side.cssIncomplete), metrics: side.metrics, pages, measured, ...(trace ? { selectorTop: trace.selectorTop[side.name] ?? [] } : {}) };
}

async function check() {
    const lh = await hasLighthouse();
    console.log(`✓ node ${process.version}${Number(process.versions.node.split('.')[0]) >= 22 ? '' : ' (22 or newer needed)'}`);
    console.log(lh ? '✓ lighthouse available' : `✗ lighthouse missing (needed for --runs > 0): ${INSTALL_LIGHTHOUSE}`);
    console.log((await loadCssParser()) ? '✓ CSS parser packages available (postcss, postcss-selector-parser, @csstools/selector-specificity)' : `✗ CSS parser packages missing (static CSS complexity): ${INSTALL_CSS_PARSER}`);
    console.log((await loadPlaywright()) ? '✓ playwright available (--trace)' : `✗ playwright missing (needed for --trace): ${INSTALL_PLAYWRIGHT}`);
    console.log(hasChrome() ? '✓ Google Chrome installed' : '✗ Google Chrome not found (needed for --runs > 0)');
    console.log('The static analysis (sizes, markup) needs neither; run with --runs 0 to skip Lighthouse.');
    process.exit(lh && hasChrome() ? 0 : 2);
}

async function run(o) {
    if (typeof o.a !== 'string') die('Missing --a (a build directory, a URL or a saved report.json); --b is optional: without it the run is a snapshot of A.');
    if (o.b === true) die('--b needs a build directory, a URL or a saved report.json.');
    const requestedRuns = o.runs === undefined ? 5 : Number(o.runs);
    if (!Number.isInteger(requestedRuns) || requestedRuns < 0) die('--runs must be a whole number (0 skips Lighthouse).');
    // Chrome, Lighthouse and Playwright are needed for a side that is measured live only: two saved reports are compared as they are.
    const measuresLive = ['a', 'b'].some((name) => typeof o[name] === 'string' && (isUrl(o[name]) || !REPORT_REF.test(o[name])));
    const runs = measuresLive ? requestedRuns : 0;
    const forms = String(o.form ?? 'mobile,desktop').split(',').map((s) => s.trim()).filter(Boolean);
    if (forms.length === 0 || forms.some((f) => f !== 'mobile' && f !== 'desktop')) die('--form is a list of mobile and desktop.');
    if (o['serve-encoding'] !== undefined && !['br', 'gzip', 'identity'].includes(o['serve-encoding'])) die('--serve-encoding is br, gzip or identity.');
    if (runs > 0 && !((await hasLighthouse()) && hasChrome())) die(`Lighthouse or Chrome is missing: run with --check, or use --runs 0. ${INSTALL_LIGHTHOUSE}`);
    const trace = measuresLive && Boolean(o.trace || o.interact);
    const traceRuns = o['trace-runs'] === undefined ? (requestedRuns > 0 ? requestedRuns : 5) : Number(o['trace-runs']);
    if (!Number.isInteger(traceRuns) || traceRuns < 1) die('--trace-runs must be a whole number of at least 1.');
    const cpu = o['cpu-slowdown'] === undefined ? 1 : Number(o['cpu-slowdown']);
    if (!(cpu >= 1)) die('--cpu-slowdown is a number, 1 or more.');
    if (o.interact === true) die('--interact needs a script file (default export: async ({ page, url }) => {}).');
    if (o.interact && o['no-interact']) die('--interact and --no-interact exclude each other.');
    if (trace && !(hasChrome() && (await loadPlaywright()))) die(`Playwright or Chrome is missing: run with --check. ${INSTALL_PLAYWRIGHT}`);
    // The script is loaded only when a live side is traced: comparing two saved reports does not need a script that may be gone.
    const interact = !trace || o['no-interact'] ? false : typeof o.interact === 'string' ? await loadInteractScript(o.interact) : null;
    // Two build directories that are one, or nest, are not two builds: a build of B would overwrite what A is measured from.
    const dirs = ['a', 'b'].filter((name) => typeof o[name] === 'string' && !isUrl(o[name]) && !REPORT_REF.test(o[name])).map((name) => resolve(o[name]));
    if (dirs.length === 2 && (dirs[0] === dirs[1] || dirs[0].startsWith(dirs[1] + sep) || dirs[1].startsWith(dirs[0] + sep))) die(`--a and --b name the same directory, or one inside the other (${dirs[0]}, ${dirs[1]}): build each side into a directory of its own.`);
    const out = resolve(typeof o.out === 'string' ? o.out : 'compare-builds-report');

    const sides = [];
    try {
        for (const name of ['a', 'b']) if (typeof o[name] === 'string') sides.push(await prepareSide(name, o[name], o));
        const live = sides.map((s) => s.live).filter(Boolean);
        for (const side of live) {
            if (side.pages.length === 0 && !side.dir) throw new Error(`Side ${side.name.toUpperCase()} has no page.`);
            log(`Static analysis of ${side.name.toUpperCase()}`);
            await analyzeSide(side);
        }
        const pagesOf = (s) => (s.loaded ?? s.live).pages.filter((p) => !p.error);
        const [sa, sb] = sides;
        const pairing = sb ? pairPages(pagesOf(sa), pagesOf(sb)) : null;

        let lhResults = new Map();
        let lhEnvironment = null;
        const selection = live.map((side) => ({ side, pages: pairing?.matched.length ? pairing.matched.map((m) => m[side.name]) : side.pages.filter((p) => p.static) }));
        if (runs > 0) {
            for (const side of live) side.server?.warm();
            log(`Lighthouse: ${forms.length} form factor(s) x ${runs} run(s), ${selection.map((s) => `${s.side.name.toUpperCase()} ${s.pages.length} page(s)`).join(', ')}`);
            ({ results: lhResults, environment: lhEnvironment } = await measureLighthouse(selection, { runs, forms }));
        }
        let traceData = null;
        let traceSettings = null;
        if (trace) {
            for (const side of live) side.server?.warm();
            log(`Chrome trace: ${traceRuns} run(s), ${selection.map((s) => `${s.side.name.toUpperCase()} ${s.pages.length} page(s)`).join(', ')}`);
            traceData = await measureTrace(selection, { runs: traceRuns, interact, resize: !o['no-resize'], cpu, parser: await loadCssParser() });
            traceSettings = { runs: traceRuns, interactions: interact === false ? 'none' : interact ? `script ${o.interact}` : 'built-in (dialog, menu, disclosure)', resize: !o['no-resize'], cpuSlowdown: cpu };
        }
        const environment = describeEnvironment({ ...(lhEnvironment ?? {}), ...(traceData ? { chrome: lhEnvironment?.chrome ?? traceData.environment.chrome, trace: { ...traceData.environment, description: `${traceData.environment.description}; interactions: ${traceSettings.interactions}; resize ${VIEWPORT_TEXT} to ${SMALL_VIEWPORT_TEXT} and back${traceSettings.resize ? '' : ' (off)'}` } } : {}) });
        const settings = { runs, forms: runs > 0 ? forms : [], serveEncoding: (runs > 0 || trace) && live.some((s) => s.kind === 'dir') ? (o['serve-encoding'] ?? 'br') : null, trace: traceSettings };
        const measured = { generatedAt: new Date().toISOString(), environment, settings };
        const dataOf = (s) => s.loaded ?? sideData(s.live, lhResults, runs > 0 ? forms : [], measured, traceData);
        const report = buildReport({ a: dataOf(sa), b: sb ? dataOf(sb) : null, settings, environment, generatedAt: measured.generatedAt });
        mkdirSync(out, { recursive: true });
        writeFileSync(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
        writeFileSync(join(out, 'report.md'), renderMarkdown(report));
        log(`Report: ${join(out, 'report.md')}`);
        console.log(o.json ? JSON.stringify(report, null, 2) : `${renderMarkdown(report).split('\n## Setup')[0].trimEnd()}\n`);
    } finally {
        for (const s of sides) await s.live?.server?.close();
    }
}

async function main(argv) {
    const o = parseArgs(argv);
    if (o.check) return check();
    if (o.a !== undefined || o.b !== undefined) return run(o);
    const source = readFileSync(new URL(import.meta.url), 'utf8').split('\n');
    console.log(source.slice(1, source.indexOf(' */')).join('\n'));
    process.exitCode = argv.length ? 2 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    main(process.argv.slice(2)).catch((error) => die(error.stack ?? String(error)));
}

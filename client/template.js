// SPDX-License-Identifier: MIT

// A tracker's own templates: how its state reads in the prompt (format.text) and how it looks under a reply
// (format.look), each written the way a preset already writes its tracker, with the values put in.
//
//   {key} {a.b}            a value of the state; a list reads as "a, b", a yes/no as yes or no
//   {#each key}...{/each}  once per character (or row, or list item): inside, {@name} is the character's
//                          name, {.} the item itself, and {key} reads the entry first, then outward;
//                          {@index} counts from 1, and {#if @first} / {#if @last} mark the ends
//   {#if key}...{else}...{/if}   only when the value is set
//   {user} {char}          the persona's and the character's names, unless a field has that key
//
// Anything else in braces stays as written, so CSS ({ color: red }) and {{macros}} pass through untouched.

// a {{macro}} is the app's, never a template's: a brace doubled on either side is left alone
const TOKEN = /(?<!\{)\{(#each [A-Za-z_][\w.]*|#if !?[A-Za-z_@][\w.]*|\/each|\/if|else|@(?:name|index|first|last)|\.|[A-Za-z_][\w.]*)\}(?!\})/g;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** A template as a tree; an unclosed block runs to the end. */
export function parseTemplate(text) {
    const root = { body: [] };
    const stack = [root];
    let at = 0;
    const src = String(text ?? '');
    const here = () => {
        const top = stack.at(-1);
        return top.inElse ? top.alt : top.body;
    };
    for (const m of src.matchAll(TOKEN)) {
        if (m.index > at) here().push({ t: 'text', v: src.slice(at, m.index) });
        at = m.index + m[0].length;
        const tok = m[1];
        if (tok.startsWith('#each ')) {
            const node = { t: 'each', name: tok.slice(6), body: [] };
            here().push(node);
            stack.push(node);
        } else if (tok.startsWith('#if ')) {
            const raw = tok.slice(4);
            const node = { t: 'if', name: raw.replace(/^!/, ''), not: raw.startsWith('!'), body: [], alt: [] };
            here().push(node);
            stack.push(node);
        } else if (tok === 'else') {
            const top = stack.at(-1);
            if (top.t === 'if' && !top.inElse) top.inElse = true;
            else here().push({ t: 'text', v: m[0] });
        } else if (tok === '/each' || tok === '/if') {
            const want = tok.slice(1);
            if (stack.length > 1 && stack.at(-1).t === want) stack.pop();
            else here().push({ t: 'text', v: m[0] });
        } else {
            here().push({ t: 'var', name: tok });
        }
    }
    if (at < src.length) here().push({ t: 'text', v: src.slice(at) });
    return root.body;
}

/** The names a template reads at its top level, each/if included: what a definition is checked against. */
export function templateNames(text) {
    const out = new Set();
    const walk = (nodes, depth) => {
        for (const n of nodes) {
            if (n.t === 'text') continue;
            if (depth === 0 && n.name && !n.name.startsWith('@') && n.name !== '.') out.add(n.name.split('.')[0]);
            if (n.body) walk(n.body, n.t === 'each' ? depth + 1 : depth);
            if (n.alt) walk(n.alt, depth);
        }
    };
    walk(parseTemplate(text), 0);
    return [...out];
}

function present(v) {
    if (v == null) return false;
    if (typeof v === 'string') return v.trim() !== '';
    if (Array.isArray(v)) return v.length > 0;
    if (isObj(v)) return Object.keys(v).some(k => k !== '_unlisted');
    return true;
}

function asText(v) {
    if (v == null) return '';
    if (typeof v === 'boolean') return v ? 'yes' : 'no';
    if (Array.isArray(v)) return v.filter(x => !isObj(x) && x != null && x !== '').join(', ');
    if (isObj(v)) return '';
    return String(v);
}

/**
 * A template filled from a state.
 * @param {string} text the template
 * @param {object} state the tracker's state
 * @param {{ escape?: (s: string) => string, vars?: Record<string, string> }} [opts] escape: for HTML, every value goes through it
 */
export function fillTemplate(text, state, { escape = (s) => s, vars = {} } = {}) {
    const lookup = (name, scopes) => {
        if (name === '.') return scopes[0].item;
        if (name === '@name') return scopes[0].name;
        if (name === '@index') return scopes[0].index;
        if (name === '@first') return scopes[0].index === 1;
        if (name === '@last') return scopes[0].index === scopes[0].count;
        const [head, ...rest] = name.split('.');
        for (const s of scopes) {
            if (isObj(s.item) && Object.prototype.hasOwnProperty.call(s.item, head)) {
                return rest.reduce((v, k) => (isObj(v) ? v[k] : undefined), s.item[head]);
            }
        }
        return rest.length ? undefined : vars[head];
    };
    const run = (nodes, scopes) => {
        let out = '';
        for (const n of nodes) {
            if (n.t === 'text') out += n.v;
            else if (n.t === 'var') out += escape(asText(lookup(n.name, scopes)));
            else if (n.t === 'if') {
                const got = lookup(n.name, scopes);
                const yes = (n.name.startsWith('@') ? !!got : present(got)) !== n.not;
                out += run(yes ? n.body : n.alt, scopes);
            } else if (n.t === 'each') {
                const v = lookup(n.name, scopes);
                const entries = Array.isArray(v) ? v.map((item, i) => [String(i + 1), item])
                    : isObj(v) ? Object.entries(v).filter(([k]) => k !== '_unlisted') : [];
                entries.forEach(([name, item], i) => { out += run(n.body, [{ item, name, index: i + 1, count: entries.length }, ...scopes]); });
            }
        }
        return out;
    };
    return run(parseTemplate(text), [{ item: isObj(state) ? state : {}, name: '' }]);
}

// SillyTavern's theme colours, which a preset's cards are written against, as the app's own
export const ST_THEME_ALIASES = [
    '--SmartThemeQuoteColor:var(--accent)',
    '--SmartThemeBodyColor:var(--text-primary)',
    '--SmartThemeEmColor:var(--text-secondary)',
    '--SmartThemeUnderlineColor:var(--accent-secondary, var(--accent))',
    '--SmartThemeBlurTintColor:var(--bg-secondary)',
    '--SmartThemeChatTintColor:var(--bg-primary)',
    '--SmartThemeBorderColor:var(--glass-border)',
    '--SmartThemeShadowColor:rgba(0,0,0,0.35)',
].join(';');

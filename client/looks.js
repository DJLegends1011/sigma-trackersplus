// SPDX-License-Identifier: MIT

// The looks: a tracker with a look template draws its state under each reply it was read against, the way a
// preset's own card does, through the chat's own formatter (its sanitizer, its scoped <style>), never as
// raw HTML of ours. The states come from the server once per chat and again when the chat's trackers move.
// A tracker drawn with the chat's regex reads as its prompt template does, then goes through the chat's own
// display scripts, the way the app draws a reply: a preset's cards draw it as they would its narrator's tracker.
import { fillTemplate, ST_THEME_ALIASES } from './template.js';
import { renderForPrompt } from './model.js';

export function mountLooks(ctx) {
    const { CoreAPI } = ctx;
    const esc = (s) => CoreAPI.escapeHtml(String(s ?? ''));
    let chatId = null;
    // seq -> [{ defId, digest, state }], the trackers in the chat's order, the names for {user} and {char}
    let bySeq = new Map();
    let trackers = [];
    let names = { user: '', char: '' };
    let reading = 0;
    let soon = null;
    // the chat a read is for, so a row drawn while it is on the way never asks again
    let pendingFor = null;
    // the chat's display scripts and the app's regex engine, read only when a tracker is drawn with them
    let screen = null;
    let engine = null;

    async function readRegex(id) {
        try {
            const resp = await CoreAPI.apiRequest(`/regex/chat/${encodeURIComponent(id)}`, 'GET');
            const bundle = resp.ok ? await resp.json() : null;
            const active = bundle?.active || [];
            if (!active.length) return null;
            if (!engine) engine = await import(CoreAPI.serverUrl('/regex/engine.js'));
            const scripts = active.filter(s => !s.stopped && engine.takesPass(s, 'screen'));
            return scripts.length ? { scripts, macros: engine.namesMacros(bundle.names) } : null;
        } catch { return null; }
    }

    async function load(id) {
        const mine = ++reading;
        pendingFor = id;
        if (!id) { chatId = null; bySeq = new Map(); trackers = []; return; }
        let data;
        try { data = await ctx.server.call(`/chats/${encodeURIComponent(id)}/looks`); } catch { return; }
        if (mine !== reading) return;
        const regexFor = (data.trackers || []).some(t => t.lookRegex) ? await readRegex(id) : null;
        if (mine !== reading) return;
        screen = regexFor;
        const had = chatId === id ? new Set(bySeq.keys()) : new Set();
        chatId = id;
        trackers = (data.trackers || []).slice().sort((a, b) => a.position - b.position);
        names = data.names || names;
        bySeq = new Map();
        for (const s of data.states || []) {
            if (!bySeq.has(s.seq)) bySeq.set(s.seq, []);
            bySeq.get(s.seq).push(s);
        }
        // only the rows whose cards came, went or changed are drawn again; a first read draws every row
        if (!had.size) { if (bySeq.size) ctx.messages.repaint(); return; }
        for (const seq of new Set([...had, ...bySeq.keys()])) ctx.messages.repaint(seq);
    }
    const reloadSoon = () => {
        clearTimeout(soon);
        soon = setTimeout(() => { void load(chatId); }, 250);
    };

    // a reply's cards: each tracker with a state stored at this message, read against the text it shows now
    function cardsFor(seq, message, format) {
        const here = bySeq.get(seq);
        if (!here || !trackers.length) return '';
        const digest = ctx.messages.digest(ctx.messages.shown(message));
        const out = [];
        for (const t of trackers) {
            const s = here.find(x => x.defId === t.defId && x.digest === digest);
            if (!s) continue;
            if (t.lookRegex) {
                const text = renderForPrompt(t.def, s.state, names);
                if (!text) continue;
                let shown = text;
                if (screen) {
                    try {
                        shown = engine.applyPass(text, screen.scripts, { pass: 'screen', where: engine.PLACE.aiOutput, macros: screen.macros, charName: names.char });
                    } catch { shown = text; }
                }
                out.push(`<div class="tkr-look tkr-look-regex" data-tkr-look="${esc(t.defId)}">${format(shown)}</div>`);
                continue;
            }
            const filled = fillTemplate(t.look, s.state, { escape: esc, vars: { user: esc(names.user), char: esc(names.char) } })
                // an indented line would read as a code block to the chat's markdown
                .replace(/\n[ \t]+/g, '\n').trim();
            if (!filled) continue;
            out.push(`<div class="tkr-look" data-tkr-look="${esc(t.defId)}" style="${ST_THEME_ALIASES}">${format(filled)}</div>`);
        }
        return out.join('');
    }

    ctx.hooks.add('message.render', (html, { chatId: id, seq, message, format }) => {
        // a chat open before this loaded, or one the conversation switched to unannounced: read, then repainted
        if (id && id !== chatId) { if (pendingFor !== id) void load(id); return html; }
        if (message?.is_user) return html;
        const cards = cardsFor(seq, message, format);
        return cards ? `${html}${cards}` : html;
    });

    ctx.events.on('conversation.changed', ({ chatId: id }) => { if (id !== chatId) void load(id); });
    ctx.events.on('chat.updated', ({ ids, fields }) => {
        if (chatId && ids.includes(chatId) && fields.some(f => f.startsWith('trackersplus.'))) reloadSoon();
    });
    ctx.events.on('library.changed', () => { if (chatId) reloadSoon(); });

    return { load, chatId: () => chatId };
}

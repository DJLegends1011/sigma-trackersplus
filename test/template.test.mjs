// The tracker's own format: its prompt template and its look, filled from a state, checked and kept.
//     node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fillTemplate, parseTemplate, templateNames } from '../client/template.js';
import { renderForPrompt, validateDefinition, normalizeDefinition, reconcile, blankState } from '../client/model.js';

const BOND = {
    name: 'Bond',
    fields: [{
        key: 'bonds', label: 'Bond', kind: 'per-character', fields: [
            { key: 'stage', label: 'Stage', kind: 'text' },
            { key: 'trust', label: 'Trust', kind: 'number', min: 0, max: 100 },
            { key: 'extra', label: 'Extra', kind: 'rows', fields: [{ key: 'label', label: 'Label', kind: 'text' }, { key: 'value', label: 'Value', kind: 'number' }] },
            { key: 'shift', label: 'Shift', kind: 'text' },
        ],
    }],
    format: { text: '{#each bonds}[Bond: {user} ↔ {@name} | Stage: {stage} | Trust: {trust}%{#each extra} | {label}: {value}%{/each} · Shift: {shift}]\n{/each}' },
};
const STATE = {
    bonds: {
        Mira: { stage: 'Wary Allies', trust: 40, extra: [], shift: '+2 kept her secret' },
        Oren: { stage: 'Rivals', trust: 10, extra: [{ label: 'Heat', value: 55 }], shift: '-1 the bet' },
    },
};

test('a prompt template reads as the preset wrote it, every character and row filled in', () => {
    const out = renderForPrompt(BOND, STATE, { user: 'Demetri' });
    assert.equal(out, [
        '[Bond: Demetri ↔ Mira | Stage: Wary Allies | Trust: 40% · Shift: +2 kept her secret]',
        '[Bond: Demetri ↔ Oren | Stage: Rivals | Trust: 10% | Heat: 55% · Shift: -1 the bet]',
    ].join('\n'));
});

test('a state with nothing in it reads as nothing, template or not', () => {
    assert.equal(renderForPrompt(BOND, { bonds: {} }), '');
    assert.equal(renderForPrompt({ ...BOND, format: undefined }, { bonds: {} }), '');
});

test('without a template it still reads as labelled lines', () => {
    const out = renderForPrompt({ ...BOND, format: undefined, heading: 'Bonds:' }, STATE);
    assert.match(out, /^Bonds:\nBond:\n {2}Mira: Stage: Wary Allies; Trust: 40/);
});

test('if, else and negation; a missing value is empty, never "undefined"', () => {
    const t = '{#if place}At {place}{else}Nowhere{/if}|{#if !mood}calm{/if}|{nothing}';
    assert.equal(fillTemplate(t, { place: 'the docks' }), 'At the docks|calm|');
    assert.equal(fillTemplate(t, { place: '', mood: 'tense' }), 'Nowhere||');
});

test('CSS braces and {{macros}} pass through as written', () => {
    const t = '<style>.a{color:red} .b { margin: 0 }</style>{{user}} {x}';
    assert.equal(fillTemplate(t, { x: 1 }), '<style>.a{color:red} .b { margin: 0 }</style>{{user}} 1');
});

test('a look escapes every value it puts in, never the template', () => {
    const out = fillTemplate('<b>{name}</b>', { name: '<img src=x onerror=alert(1)>' }, { escape: (s) => s.replace(/</g, '&lt;') });
    assert.equal(out, '<b>&lt;img src=x onerror=alert(1)></b>');
});

test('a field named user wins over the persona name; outside it, {user} is the name', () => {
    assert.equal(fillTemplate('{user}', { user: 'field' }, { vars: { user: 'Demetri' } }), 'field');
    assert.equal(fillTemplate('{user}', {}, { vars: { user: 'Demetri' } }), 'Demetri');
});

test('lists read joined; an unclosed block runs to the end; a stray close stays text', () => {
    assert.equal(fillTemplate('{tags}', { tags: ['a', 'b'] }), 'a, b');
    assert.equal(fillTemplate('{#each xs}<{.}>', { xs: ['a', 'b'] }), '<a><b>');
    assert.equal(fillTemplate('a{/if}b', {}), 'a{/if}b');
    assert.equal(parseTemplate('{#if a}x').length, 1);
});

test('the names a template reads, for checking it against the fields', () => {
    assert.deepEqual(templateNames(BOND.format.text).sort(), ['bonds']);
});

test('a definition keeps its format through normalizing; a wrong one is refused in words', () => {
    assert.deepEqual(validateDefinition(BOND), []);
    assert.deepEqual(normalizeDefinition(BOND).format, BOND.format);
    assert.equal(normalizeDefinition({ ...BOND, format: { text: '  ' } }).format, undefined);
    assert.ok(validateDefinition({ ...BOND, format: 'x' }).some(p => /format/.test(p)));
    assert.ok(validateDefinition({ ...BOND, format: { look: 'x'.repeat(40001) } }).some(p => /look template/.test(p)));
});

test('a number a model wrote as "25%" or "~40" is kept, not dropped', () => {
    const def = normalizeDefinition(BOND);
    const got = reconcile(def, { bonds: { Mira: { stage: 'x', trust: '25%' }, Oren: { stage: 'y', trust: '~40' }, Ash: { stage: 'z', trust: 'high' } } }, blankState(def));
    assert.equal(got.bonds.Mira.trust, 25);
    assert.equal(got.bonds.Oren.trust, 40);
    assert.equal(got.bonds.Ash.trust, null, 'no number in it: nothing to keep');
});

test('a template\'s heading wraps it: a lone tag is closed, other text stands above; bare leaves it off', () => {
    const one = { bonds: { Mira: STATE.bonds.Mira } };
    const line = '[Bond: Demetri ↔ Mira | Stage: Wary Allies | Trust: 40% · Shift: +2 kept her secret]';
    assert.equal(renderForPrompt({ ...BOND, heading: '<log>' }, one, { user: 'Demetri' }), `<log>\n${line}\n</log>`);
    assert.equal(renderForPrompt({ ...BOND, heading: 'Bonds now:' }, one, { user: 'Demetri' }), `Bonds now:\n${line}`);
    assert.equal(renderForPrompt({ ...BOND, heading: '<log>' }, one, { user: 'Demetri' }, { bare: true }), line);
});

test('the Fennec example skips a meter it has no number for, and shows a 0', () => {
    const fennec = JSON.parse(fs.readFileSync(new URL('../examples/fennec-r3-log.json', import.meta.url), 'utf8'));
    const out = renderForPrompt(fennec, { bonds: { Juri: { stage: 'Teasing', tenderness: null, fear: 0, trust: 20, pull: null, extra: [], shift: '+1' } } }, { user: 'M' }, { bare: true });
    assert.equal(out, '[Bond: M ↔ Juri | Stage: Teasing | Fear: 0% | Trust: 20% · Shift: +1]');
    assert.doesNotMatch(out, /: %/);
});

test('{@index}, {#if @first} and {#if @last} mark the ends of a list', () => {
    const t = '{#each xs}{#if !@first}, {/if}{@index}:{.}{#if @last}.{/if}{/each}';
    assert.equal(fillTemplate(t, { xs: ['a', 'b', 'c'] }), '1:a, 2:b, 3:c.');
    assert.equal(fillTemplate(t, { xs: ['a'] }), '1:a.');
    assert.equal(fillTemplate('{#each p}{#if @first}{#if @last}one{else}first{/if}{/if}{/each}', { p: { A: {} } }), 'one');
});

test('drawing with the chat\'s regex is kept only beside a prompt template, and must be on or off', () => {
    assert.equal(normalizeDefinition({ ...BOND, format: { text: 'x', lookRegex: true } }).format.lookRegex, true);
    assert.equal(normalizeDefinition({ ...BOND, format: { look: '<b>x</b>', lookRegex: true } }).format.lookRegex, undefined);
    assert.ok(validateDefinition({ ...BOND, format: { text: 'x', lookRegex: 'yes' } }).some(p => /regex/.test(p)));
});

test('the Sola example reads in Sola\'s own shape, digest included', () => {
    const sola = normalizeDefinition(JSON.parse(fs.readFileSync(new URL('../examples/sola-v5.1-flame-hud.json', import.meta.url), 'utf8')));
    assert.deepEqual(validateDefinition(sola), []);
    const state = reconcile(sola, {
        day: 42, time: 'Dusk', movement: 'DEVELOP',
        feelings: { Charles: { iw: 1, t: 1, f: 2, d: 3, y: 2 }, Jessica: { iw: 2, t: 0, f: 2, d: 1, y: 1, y_move: '↑' } },
    }, blankState(sola));
    const out = renderForPrompt(sola, state, { user: 'M' });
    assert.ok(out.startsWith('<sola_hud digest="Day 42 · Dusk · DEVELOP · Charles: T1 F2 D3 Y2 · Jessica: T0 F2 D1 Y1">\n<sola_board>\n</sola_board>\n<fengine>\nCharles:\nIW=1 | T=1 | F=2 | D=3 | Y=2\n\nJessica:\nIW=2 | T=0 | F=2 | D=1 | Y=1↑\n</fengine>'), out);
    assert.ok(out.endsWith('</sola_hud>'));
});

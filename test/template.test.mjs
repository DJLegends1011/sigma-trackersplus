// The tracker's own format: its prompt template and its look, filled from a state, checked and kept.
//     node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillTemplate, parseTemplate, templateNames } from '../client/template.js';
import { renderForPrompt, validateDefinition, normalizeDefinition } from '../client/model.js';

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

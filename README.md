# Trackers Plus

Project Σ's bundled **Trackers**, with two additions: **the Chat Assistant can read them** (ask it about a tracker, check a progress bar, or have it write a lorebook entry from what a tracker holds), and **a tracker can keep a preset's own format and look**, so a preset's `<log>` or HUD can move to Trackers Plus without the story drifting.

Everything else works as Trackers does: your own model updates each tracker after every reply, and the chat's prompt carries them as of the message it's answering. Requires Project Σ with extension API 2.7.

> Made by a community member, not the Σ team.

## Use it

1. Settings > Extensions: switch **Trackers Plus** on.
2. In a chat, open the **Trackers Plus** window, and add a tracker from the examples or your own.
3. Ask the Chat Assistant about it. It reads the same tracker text as the story's model, as of the chat's newest message.

## A preset's own tracker, 1:1

Many presets have the story's model write a tracker at the end of every reply (a `<log>`, a `<sola_hud>`), then dress it with regex. That costs the model tokens and attention every turn. Trackers Plus can keep the same tracker with your tracker model instead, in the preset's own shape:

- **How it reads in the prompt** (`format.text`): the preset's own line format with the values put in, so the story model sees exactly what the preset was written around.
- **How it looks under a reply** (`format.look`): the preset's own card HTML/CSS, drawn under each reply the state was read against, through the chat's own sanitizer like any regex card. SillyTavern's theme colours (`--SmartThemeQuoteColor` and the rest) map to the app's own.

Both are templates: `{key}` puts a field in, `{#each people}…{/each}` repeats per character (`{@name}` is the name), `{#if key}…{else}…{/if}` shows only when set, and `{user}` / `{char}` are the names. Other braces (CSS, `{{macros}}`) stay as written. Edit them under **Its own format** in the editor.

In the preset, replace the block that told the model to write the tracker with the macro, inside the preset's own wrap:

```
<log>
{{trackers_plus::Fennec Log}}
</log>
```

`{{trackers_plus::Name}}` is one tracker by name; `{{trackers_plus}}` is all of the chat's. When the chat's preset writes the macro, Trackers Plus notices and leaves its own block out of that prompt, so the trackers are sent once, where the preset put them. Switch off the preset's regex that drew the old tracker.

**Or let the preset's own regex draw it.** Tick *Draw it with the chat's regex scripts* (`format.lookRegex`) and the card under a reply is the prompt template's text run through the chat's display regex, the same scripts and engine the app uses on a reply. When the template writes exactly what the preset's narrator would, the preset's cards draw it exactly as they would have, with no look template to write. That's how the Sola example looks like Sola.

Templates also have `{@index}`, `{#if @first}` and `{#if @last}` inside an `{#each}`, for separators between entries.

`examples/sola-v5.1-flame-hud.json` is Sola V5.1 Flame's `<sola_hud>` with Board, Bond, Feeling Engine, Thought Engine, Heart Engine and Character Matrix, Sola's directives verbatim (Riot Sola's voice for the Sola: asides). Switch those blocks and Master HUD off in the preset; the Easel stays with the narrator. `examples/sola-kindling-v3.1-fengine.json` is Kindling's Feeling Engine the same way.

`examples/fennec-r3-log.json` is Fennec-R3's `<log>` (Time, Place, Bond with its bond bars, Wear, Gear, Cast), field instructions copied from the preset. Import it from the editor's **From a file**.

**Preset authors:** ship your tracker as a `tracker-<name>.json` beside the preset, and the macro in the preset where the tracker goes.

## Coming from the bundled Trackers

Trackers Plus keeps its own data, because an extension can't read another's. To bring a definition across, export it in Trackers' editor and import it in this one. The states already recorded in old chats don't move; a tracker starts fresh in Trackers Plus.

Both can be on and nothing breaks, but if a chat keeps a tracker in each, the model reads both and your model updates both.

In a preset, the macro here is `{{trackers_plus}}`.

## What it reads, writes and sends

The same as the bundled Trackers, in its own tables:

- **Sends:** tracker updates go to your own AI connection (the one the chat uses), after each reply, the way Trackers does it. The Assistant addition only adds the tracker text to a request the Assistant was already making, in a chat with a tracker that holds something. Nothing goes anywhere else.
- **Writes:** its own tables (`x_trackersplus_defs`, `x_trackersplus_chats`, `x_trackersplus_states`) and settings. Your chats and cards are not changed.
- **Reads:** the chat's messages, to update the trackers. A look template's HTML is the tracker's own, drawn through the chat's sanitizer.

## Credit

A fork of the Trackers extension bundled with Project Σ, copyright (c) 2026 Sillyanonymous, under the MIT license in `LICENSE`. The changes here are the Assistant hook, a tracker's own format and look (`client/template.js`, `client/looks.js`), the macro's tracker argument, the names of the tables, macro and window, and the tests.

## Develop

```
node --test test/*.test.mjs    # SIGMA_DIR=<Project Σ checkout> when it is not ../../../../ProjectSigma-main
```

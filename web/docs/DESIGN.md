# DocChat design plan: "Marked-up page"

## Direction

DocChat is a reading desk, not a chatbot. The reader's job is to get an answer and then check its source quickly. Every answer shows its evidence the way a page shows a highlighter mark. The yellow highlight means evidence and nothing else: the selected snippet, the reading animation and the line in the brand mark. Everything else stays quiet: one typeface, ink on paper, hairlines instead of boxes, and pine for anything you can act on. Colour jobs never overlap: pine means you can act, yellow means this is the evidence, and red means something went wrong.

## Tokens

Components use only the semantic names in `src/styles/theme.css`. The `--palette-*` primitives live in `src/styles/themes/<name>.css`, and `<html data-theme>` picks the palette.

### Primitives

| Palette          | paper   | sheet   | ink     | ink-muted | rule    | action  | action-wash | highlight | danger  | white   |
| ---------------- | ------- | ------- | ------- | --------- | ------- | ------- | ----------- | --------- | ------- | ------- |
| `pine` (default) | #F3F5F2 | #FFFFFF | #16212B | #55616B   | #D3D9D5 | #1E5A4B | #E3EEE9     | #F2D95C   | #B42318 | #FFFFFF |
| `navy-saffron`   | #F5F6F8 | #FFFFFF | #121A2B | #535C6E   | #D5D9E0 | #1D3557 | #E4E9F2     | #F5B942   | #B42318 | #FFFFFF |
| `slate-lime`     | #F2F4F5 | #FFFFFF | #1A2228 | #54616A   | #D2D8DB | #2B6777 | #E1EDF0     | #CFE68A   | #B42318 | #FFFFFF |

### Semantic colours

| Token                    | Pine    | Job                                                           |
| ------------------------ | ------- | ------------------------------------------------------------- |
| `--color-surface`        | #F3F5F2 | App background.                                               |
| `--color-surface-raised` | #FFFFFF | Pages, source cards, the composer, notices, popovers.         |
| `--color-text`           | #16212B | Body text, the question rule, warnings.                       |
| `--color-text-muted`     | #55616B | Meta text, "Searched for", status lines.                      |
| `--color-border`         | #D3D9D5 | Hairlines between areas. Never the only outline of a control. |
| `--color-border-control` | #55616B | Outlines of inputs, the composer and the drop target (3:1).   |
| `--color-action`         | #1E5A4B | Primary buttons, links, citation numerals, the selected rule. |
| `--color-action-text`    | #FFFFFF | Text on an action fill.                                       |
| `--color-selected`       | #E3EEE9 | Selected source card, citation boxes, text selection.         |
| `--color-highlight`      | #F2D95C | Evidence only.                                                |
| `--color-focus`          | #16212B | Focus outline.                                                |
| `--color-danger`         | #B42318 | Error text and the error rule.                                |

### Contrast (WCAG 2, computed from the theme files, rounded down)

| Pair                                         | Needs | Pine  | Navy and saffron | Slate and lime |
| -------------------------------------------- | ----- | ----- | ---------------- | -------------- |
| text on surface                              | 4.5   | 14.88 | 16.07            | 14.60          |
| text-muted on surface                        | 4.5   | 5.78  | 6.21             | 5.77           |
| text-muted on surface-raised                 | 4.5   | 6.34  | 6.72             | 6.37           |
| action-text on action                        | 4.5   | 8.01  | 12.35            | 6.34           |
| text on highlight                            | 4.5   | 11.54 | 9.84             | 11.76          |
| danger on surface                            | 4.5   | 5.99  | 6.07             | 5.95           |
| action on surface (links)                    | 4.5   | 7.31  | 11.42            | 5.75           |
| action on selected (citation numerals)       | 4.5   | 6.74  | 10.14            | 5.31           |
| border-control on surface                    | 3     | 5.78  | 6.21             | 5.77           |
| border-control on surface-raised             | 3     | 6.34  | 6.72             | 6.37           |
| text-muted on selected (page label on card)  | 4.5   | 5.34  | 5.51             | 5.33           |
| danger on surface-raised (error in a notice) | 4.5   | 6.57  | 6.57             | 6.57           |
| action on surface-raised (selected rule)     | 3     | 8.01  | 12.35            | 6.34           |

Every pair passes in every palette; no palette value changed. Pairs that are too faint to carry meaning alone, and the rules they force:

| Pair               | Pine | Navy | Slate | Rule                                                 |
| ------------------ | ---- | ---- | ----- | ---------------------------------------------------- |
| border on surface  | 1.30 | 1.30 | 1.30  | Controls are outlined with `--color-border-control`. |
| selected on sheet  | 1.18 | 1.21 | 1.19  | The selected card also gets a 2px action rule.       |
| highlight on sheet | 1.41 | 1.76 | 1.36  | The highlight never marks a state on its own.        |
| action on text     | 2.03 | 1.40 | 2.53  | Links are always underlined.                         |

### Type: one family, Atkinson Hyperlegible Next (variable), fallback system-ui

| Role       | Size / weight / line height | Token                               |
| ---------- | --------------------------- | ----------------------------------- |
| Wordmark   | 22 / 700 / 1.2              | `--type-wordmark`                   |
| Page title | 28 / 700 / 1.25             | `--type-title`                      |
| Question   | 18 / 650 / 1.4              | `--type-question`                   |
| Answer     | 17 / 400 / 1.6, max 66ch    | `--type-answer`, `--measure-answer` |
| UI         | 14 / 600 / 1.4              | `--type-ui`                         |
| Meta       | 13 / 400 / 1.45             | `--type-meta`                       |

Use as `font: var(--type-question)`. Sentence case everywhere. No all caps, no letter-spacing, no italic or coloured accent words in headings. Page numbers and timings use `.tabular` (tabular numerals), not a mono face.

### Space, shape, lines, shadow, layers

- Space: `--space-1` to `--space-7` = 4, 8, 12, 16, 24, 32, 48 px. Nothing off the scale.
- Radii: `--radius-none` (pages, source cards), `--radius-control` 2px (buttons, inputs, citation boxes), `--radius-popover` 4px (mode menu). No pills, no circles.
- Lines: `--line-hairline` 1px (separators, outlines), `--line-strong` 2px (question rule, selected rule, focus, error rule).
- Shadow: `--shadow-popover` only, on the mode menu, the drawer and the sheet. Nothing else floats.
- Sizes: `--control-height` 40px, `--touch-target` 44px under `(pointer: coarse)`, `--rail-width` 240px, `--sources-width` 340px, `--citation-size` 24px.
- Layers: `--z-sticky` 10 (rail, panel, composer), `--z-overlay` 30 (drawer, sheet), `--z-popover` 40 (mode menu, skip link).

### Motion: exactly three, all off under `prefers-reduced-motion`

| Motion             | Token                         | What moves                                                                                |
| ------------------ | ----------------------------- | ----------------------------------------------------------------------------------------- |
| Source-card pulse  | `--duration-pulse` 200ms      | On activation the card's snippet highlight fades in from transparent. Replays every time. |
| Disclosure         | `--duration-disclosure` 150ms | The marker turns and the body opens. Instant where the browser cannot animate height.     |
| Processing reading | `--duration-reading` 1600ms   | The highlight steps down the page's lines. Static on one line under reduced motion.       |

Nothing moves on page load, on hover or while streaming. Easing: `--ease-standard`. The tokens drop to 0ms and base.css stops every animation under reduced motion.

### Breakpoints (literal in media queries)

Desktop `(min-width: 1100px)`, tablet `(min-width: 700px) and (max-width: 1099.98px)`, mobile `(max-width: 699.98px)`.

## Wireframes

Chat, desktop (1100px and up). The window scrolls; rail and panel are sticky, 100dvh.

```
+--------------+------------------------------------+----------------------+
| [#] DocChat  | | What was revenue in 2023?        | Sources              |
|              | Searched for: revenue 2023         | +------------------+ |
| report.pdf   |                                    | || Page 4          | |
| 12 pages     | Revenue rose to 4.2 million [1],   | || [snippet, mark] | |
| Ready        | driven by exports [2].             | +------------------+ |
|              | Sources [1] [2]                    | | Page 9           | |
| [New chat]   | > How this was answered            | | snippet text     | |
| [Change doc] | ---------------------------------- | +------------------+ |
| Mode: Quick  | | Next question ...                |                      |
|              | ---------------------------------- |                      |
|              | [ Ask about this document    Ask ] |                      |
+--------------+------------------------------------+----------------------+
  240px          1fr, text max 66ch                   340px
```

Chat, tablet (700 to 1099px): the rail becomes a top bar that scrolls away; sources open in a non-modal right drawer.

```
+-------------------------------------------------------------+
| [#] DocChat  report.pdf  12 pages  Ready   New chat  Change |
+-------------------------------------------------------------+
| | Question                              +------------------+
| Answer text [1] [2]                     | Sources    Close |
| Sources [1] [2]   [Sources (2)]         | || Page 4        |
| > How this was answered                 | || snippet       |
|                                         | | Page 9         |
| [ Ask about this document         Ask ] +------------------+
+-------------------------------------------------------------+
```

Chat, mobile (under 700px): one column, composer fixed at the bottom, sources in a bottom sheet.

```
+------------------------------+      +------------------------------+
| [#] DocChat                  |      | | Question                   |
| report.pdf  12 pages  Ready  |      | Answer text [1]              |
| New chat  Change document    |      +------------------------------+
| Mode: Quick                  |      | Sources               Close  |
+------------------------------+      | || Page 4                    |
| | Question                   |      | || snippet                   |
| Answer text [1] [2]          |      | | Page 9                     |
| [Sources (2)]                |      | | snippet                    |
| > How this was answered      |      +------------------------------+
+------------------------------+
| [ Ask about this doc   Ask ] |
+------------------------------+
```

Upload, desktop and mobile: one left-aligned column; a short drop box with the button and its hint centred, and the demo note beside it on desktop and under it on mobile.

```
Desktop                                       Mobile
+--------------+---------------------------+  +----------------------+
| [#] DocChat  | Add a document            |  | [#] DocChat          |
|              | PDF or text file, up to   |  | Add a document       |
|              | 10 MB.                    |  | PDF or text file ... |
|              | +---------------+  Demo   |  | +------------------+ |
|              | | [Choose file] |  note:  |  | | [Choose a file]  | |
|              | | or drop here  |  no     |  | | or drop it here  | |
|              | +---------------+  private|  | +------------------+ |
|              |                    files  |  | Public demo note     |
+--------------+---------------------------+  +----------------------+
```

Processing, desktop and mobile: the same page, grey lines, the highlight stepping down; status beside it (desktop) or under it (mobile).

```
Desktop                                       Mobile
+--------------+---------------------------+  +----------------------+
| [#] DocChat  | Reading your document     |  | [#] DocChat          |
| report.pdf   | +-----------+             |  | report.pdf  Reading  |
| Reading      | | ========  |  Reading    |  | +------------------+ |
|              | | ######    |  your doc.  |  | | ========         | |
|              | | ========  |  This takes |  | | ######           | |
|              | +-----------+  a few s.   |  | +------------------+ |
+--------------+---------------------------+  | Reading your doc ... |
                                              +----------------------+
```

## Component rules

- **Thread.** No bubbles, avatars or tails. The question is an h2 in `--type-question` with a 2px `--color-text` rule at left. "Searched for: ..." sits under it in muted meta. The answer has no container and is set in `--type-answer` at 66ch. Turns are separated by a hairline and `--space-6`. Streaming has no caret and no dots; the tool events are status text in an aria-live region ("Searching the document", "Reading page 7").
- **Citations.** An inline `<button aria-label="Source n, page p">` with a boxed numeral: action on selected, `--radius-control`, a 24px hit area. Focus previews the source (the panel selects and highlights, focus stays). Click or Enter activates it (the panel focuses the card and pulses). The active numeral inverts to action fill with action-text. Never guess which sentence supports a claim: highlight the whole snippet of the selected source only.
- **Sources panel, drawer and sheet.** One SourcesPanel: sticky column on desktop, right drawer on tablet, bottom sheet (max 80dvh) on mobile. Drawer and sheet are non-modal: no scrim, Esc and Close shut them, and focus returns to the opener. Cards are sheets with radius 0 and a hairline; "Page n" in tabular meta. The selected card gets `--color-selected`, a 2px action rule at left, `aria-current` and its snippet in `<mark>`. Cards have no hover state. The card list scrolls inside the panel.
- **How this was answered.** A native `<details>`, closed by default, on its own line under the source numerals. Inside: the steps in order on a hairline vertical rule, each with its duration in tabular numerals, then latency and tokens as labelled pairs.
- **Composer.** A sheet with a 1px `--color-border-control` outline and 2px radius, pinned under a hairline on a solid `--color-surface` band. Textarea plus "Ask" (primary). While streaming, "Stop" (secondary). The counter appears after 800 characters. The whole box shows the focus outline.
- **Buttons.** Primary: action fill, action-text. Secondary: sheet with a 1px ink border. Tertiary: text only. 40px high, 44px on coarse pointers, `--type-ui`. Hover underlines the label; nothing changes colour or lifts. Text labels only; icons only for close and copy.
- **Notices and errors.** A sheet with a 2px rule at left: danger for errors, ink for warnings. The text says what happened and what to do.
- **Focus.** One global style: 2px solid `--color-focus`, 2px offset. Never removed from a control.
- **Copy.** Every string lives in `src/copy.ts`. Sentence case, one word per action ("Ask", "Stop", "New chat", "Change document"). Errors come from `errorText()`. No arrows or emoji in labels.
- **Accessibility.** Everything works by keyboard in reading order. The layout holds at 320px and at 200% zoom with no horizontal scroll. Reduced motion stops all three motions.

## Implementation map

- `DeskLayout`: banner `header` (rail), `main#main`, optional aside; a 240 / 1fr / 340 grid on desktop, a top bar below 1100px.
- `Brand`: inline SVG page outline in `currentColor`, one line in `--color-highlight`, plain wordmark. `RailDocument`: name, pages, status. `DocumentRail`: Brand, RailDocument, New chat, Change document and ModeMenu.
- `App`: upload and processing inside `DeskLayout`; keeps the skip link, OfflineBanner and focus after navigation.
- `ChatScreen`: owns selection `{ turnId, chunkId }` and `focusRequest`. `TurnView`: citations call `onCite(turnId, chunkId, activate)`. `SourcesPanel`: the stable DOM contract in C3.
- Wave 1: structure, upload and design-system agents. Wave 2: shell styling, thread, sources and QA prep.

## Review against AVOID

| AVOID                                | How the plan avoids it                                                          |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| Purple, indigo, blue-violet          | Green, navy and teal actions only; navy #1D3557 sits at a blue hue, not violet. |
| Gradients, gradient text, glass      | None; old gradient tokens alias to `none`; no backdrop-filter.                  |
| Inter, Roboto, Poppins               | One family: Atkinson Hyperlegible Next.                                         |
| Cream near #F4F1EA                   | Paper is a cool grey-green #F3F5F2.                                             |
| Terracotta near #D97757              | No warm accent; danger red is for errors only.                                  |
| Near-black with one neon accent      | Light theme only, no dark mode.                                                 |
| Sparkle, wand, robot icons           | Icons only for close and copy.                                                  |
| Emoji in the UI                      | None; check-design fails on them.                                               |
| Identical rounded cards, same shadow | Cards are square sheets with hairlines; one shadow, popovers only.              |
| One radius on everything             | Three radii by job: 0, 2px, 4px.                                                |
| Chat bubbles                         | Question with a rule, answer with no container.                                 |
| Pill-shaped glowing composer         | 2px radius, hairline outline, no glow.                                          |
| Tracked all-caps eyebrow labels      | Sentence case; letter-spacing aliases to `normal`.                              |
| "→" on buttons                       | Text labels only.                                                               |
| "WORD — fragment" labels             | Plain sentences and "Label: value" pairs.                                       |
| Meta joined by middle dots           | Separate lines or spaced labelled pairs.                                        |
| Fade-and-slide-up entrances          | The page-load reveal is removed; nothing moves on load.                         |
| Hover lift on cards                  | Cards have no hover state; buttons only underline.                              |
| Filler copy                          | All copy in `src/copy.ts`, plain words.                                         |

## Changed after review

- **Control outlines use `--color-border-control`.** The brief's "hairline border" for the drop target and composer in rule grey is 1.30:1, below the 3:1 a control outline needs. Rule grey is kept for separators only.
- **Text selection uses `--color-selected`.** The old theme selected text in yellow; a selection would then look like evidence.
- **The selected source card gets a 2px action rule.** The wash (1.18:1) and the highlight (1.41:1) are both too faint to show the state alone; the rule is 8:1.
- **The active citation numeral inverts.** After activation focus moves to the card, so the thread needs its own mark of which numeral drives the panel.
- **The disclosure sits on its own line.** On one row with the numerals its body would indent under the summary and wrap unpredictably at 320px.
- **The tablet and mobile top bar is not sticky.** At 200% zoom a 1440 x 900 window becomes a 720 x 450 tablet layout, where a sticky bar plus the composer would leave under half the height for reading.
- **No scrim behind the drawer and sheet.** A scrim is the default, but it dims the answer the reader is checking, so the panel is non-modal and citations stay clickable.
- **Page numbers use tabular numerals, not a mono face, and meta is separated by spacing and labels, not middle dots.** One family stays one family.
- **Links are always underlined.** Link colour against body text is 1.40:1 in Navy and 2.03:1 in Pine, so colour alone cannot mark a link.
- **The drop target is a short box, not a portrait page (after launch).** The empty 1 : 1.414 page read as a blank document and left the button stranded at its edge; a 13rem box with the button and hint centred keeps the target large for dragging without the empty space. While a file is dragged over the window it takes the selection wash as well as the action border.

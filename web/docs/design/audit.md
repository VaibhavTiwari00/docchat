# Token audit (Step 0)

This audit covers `web/src` as it was before the restyle (commit `e785479`, the "Marginalia" theme).

The old theme already defined almost every value as a CSS variable. Most rows below are declarations that already went through a token. Only seven values were written in place: five gradients, one radius and one inline style. The routing commit moved the gradients and the radius into `src/styles/theme.css`, and no screen changed.

| Kind              | Written in place                                                                                        | Already a token                                                                                 | What happened                                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Hard-coded colors | 0                                                                                                       | All of them                                                                                     | Nothing to route.                                                                                                                   |
| font-family       | 0                                                                                                       | 34 declarations in 13 files use `var(--font-display)`, `var(--font-body)` or `var(--font-mono)` | The restyle replaces the three families with `--font-ui`.                                                                           |
| Radii             | 1: `border-radius: 50%` in `features/chat/Activity.module.css:53`                                       | 12 use `var(--radius-sm)`                                                                       | Routed as `--radius-round`. The restyle drops round shapes.                                                                         |
| Shadows           | 0                                                                                                       | 4 use `var(--shadow-raised)`                                                                    | The restyle keeps one shadow token, for popovers only.                                                                              |
| Gradients         | 5 (see the list below)                                                                                  | None                                                                                            | Routed as `--texture-ruled`, `--fade-to-paper`, `--highlight-fill` and `--highlight-underline`. The restyle removes every gradient. |
| Inline styles     | 1: `features/upload/ProcessingScreen.tsx:87` sets `--w` and `--i` on each line of the reading animation | None                                                                                            | This passes data, not a style value. It goes when Step 3 rebuilds the processing screen.                                            |

The five gradients:

- `styles/base.css:26`: ruled writing-paper lines.
- `features/chat/ChatScreen.module.css:131`: fade behind the composer dock.
- `features/chat/SourcesList.module.css:38`: highlight fill on the open chip.
- `features/upload/Dropzone.module.css:19`: highlight fill while a file is dragged over.
- `features/upload/UploadScreen.module.css:36`: highlighter stroke under the title's key word.

## Declarations per file

| File                                        | font-family | border-radius | box-shadow |
| ------------------------------------------- | ----------- | ------------- | ---------- |
| components/AppHeader/AppHeader.module.css   | 3           | 1             | 0          |
| components/Button/Button.module.css         | 0           | 1             | 0          |
| components/Markdown/Markdown.module.css     | 1           | 1             | 0          |
| features/chat/Activity.module.css           | 4           | 1 (the 50%)   | 0          |
| features/chat/ChatScreen.module.css         | 2           | 2             | 1          |
| features/chat/Composer.module.css           | 2           | 1             | 1          |
| features/chat/DocumentBar.module.css        | 2           | 0             | 0          |
| features/chat/ModeMenu.module.css           | 2           | 3             | 1          |
| features/chat/SourcesList.module.css        | 4           | 1             | 0          |
| features/chat/Turn.module.css               | 3           | 1             | 0          |
| features/upload/Dropzone.module.css         | 2           | 0             | 0          |
| features/upload/ProcessingScreen.module.css | 2           | 0             | 1          |
| features/upload/UploadScreen.module.css     | 4           | 1             | 0          |
| styles/base.css                             | 3           | 0             | 0          |

## Found for later steps

These are not token bypasses, but the brief's AVOID list rules them out. Step 3 removes them.

- **All-caps labels:** `text-transform: uppercase` appears 14 times in 10 files, all of them tracked-out eyebrow labels.
- **Middle dots:** meta strings are joined with a middle dot 10 times in 6 source files (Activity, Composer, Dropzone, ProcessingScreen, SourcesList, UploadScreen).
- **Arrow glyphs in the UI:** "↳ Searched for" in `Turn.tsx` and "↓ Latest" in `ChatScreen.tsx`.
- **Old type and colors:**
  - The headings use a serif display face (Newsreader).
  - The cream paper `#f6f1e7` sits close to the AVOID cream `#F4F1EA`.
  - The clay accent `#b5361b` sits close to the AVOID terracotta.
- **Old screens:**
  - "Q" and "A" margin marks frame the thread like a chat.
  - The upload screen opens with a large centred headline.
  - Labels are numbered ("02 · Indexing").
- **Dark mode:** the brief says "No dark mode for now".

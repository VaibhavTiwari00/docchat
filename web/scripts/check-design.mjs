/**
 * Design guardrails (restyle brief, Step 4). Walks web/src and fails when a stylesheet or a
 * component bypasses the tokens or brings back a look the brief rules out.
 *
 *   npm run check:design
 *
 * Prints `file:line  rule  excerpt` for every problem, then a count per rule, and exits with
 * 1; prints "check:design passed" and exits with 0 when there is none. The theme files
 * (src/styles/theme.css and src/styles/themes/*.css) may hold literal colors and font stacks:
 * that is where tokens get their values. public/ is not checked (the favicon needs colors).
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The rules: what fails each one, and why. */
const RULES = {
  'color-literal': {
    failsOn: 'a hex color, rgb()/hsl()/oklch()/color() and the like, or a named color',
    why: 'Colors come only from tokens, so one theme file can repaint the app.',
  },
  gradient: { failsOn: 'gradient( anywhere', why: 'Flat paper and ink: no gradients.' },
  'backdrop-filter': { failsOn: 'backdrop-filter', why: 'No blur or glass effects.' },
  uppercase: {
    failsOn: 'text-transform: uppercase',
    why: 'Sentence case everywhere: no all-caps eyebrow labels.',
  },
  'font-family': {
    failsOn: 'font-family or font other than inherit or a defined var(--font-*) token',
    why: 'One family, set once in the theme as --font-ui.',
  },
  radius: {
    failsOn: 'border-radius above 4px, any percentage, or a variable that resolves above 4px',
    why: 'Nothing rounder than 4px: square pages and cards, 2px controls, 4px popovers.',
  },
  'box-shadow': {
    failsOn: 'box-shadow other than none or var(--shadow-popover); a second shadow token',
    why: 'Hairlines instead of shadows; one shadow token, for popovers only.',
  },
  'emoji-arrow': {
    failsOn: 'an emoji or "→" in .ts/.tsx (tests excluded)',
    why: 'No emoji in the UI, and no arrows appended to buttons.',
  },
  'filler-copy': {
    failsOn: '"ask me anything", "supercharge", "unlock" or "magic" in .ts/.tsx (not api/tests)',
    why: 'Plain words, not marketing filler.',
  },
};

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const THEME_FILE = /^src\/styles\/(?:theme\.css|themes\/[^/]+\.css)$/;
const TEST_FILE = /\.test\.tsx?$|^src\/test\//;
const API_FILE = /^src\/api\//;

const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi;
const COLOR_FUNCTION = /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi;
const NAMED_COLORS = new Set(
  `aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue
  blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk
  crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki
  darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
  darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue
  dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite
  gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki
  lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
  lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen
  lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen
  magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen
  mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream
  mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
  palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum
  powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown
  seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen
  steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow
  yellowgreen`.split(/\s+/),
);
/** CSS properties whose words are names (animations, grid areas, fonts), never colors. */
const NAME_PROPS =
  /^(?:animation(?:-name)?|transition(?:-property)?|will-change|font(?:-family)?|grid-area|grid-template-areas|grid-(?:row|column)(?:-start|-end)?|counter-(?:reset|increment|set)|list-style(?:-type)?|content|quotes|container(?:-name)?|view-transition-name|anchor-name|position-anchor)$/;
/** Style properties that take a color: in .ts/.tsx only these are searched for color names. */
const COLOR_PROPS =
  /^(?:color|background(?:-color)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-(?:start|end))?)?(?:-color)?|outline(?:-color)?|fill|stroke|(?:box|text)-shadow|caret-color|accent-color|text-decoration(?:-color)?|column-rule(?:-color)?|stop-color|flood-color|lighting-color|scrollbar-color)$/;
const RADIUS_PROP = /^border(?:-[a-z]+)*-radius$/;
const SHADOW_OK = /^(?:none|var\(\s*--shadow-popover\s*\))$/i;
const GRADIENT = /gradient\(/gi;
const EMOJI_OR_ARROW = /\p{Extended_Pictographic}|→/gu;
const FILLER = /\b(?:ask me anything|supercharge[ds]?|unlock(?:s|ed|ing)?|magic(?:al|ally)?)\b/gi;
const STRING = /(['"`])((?:\\.|(?!\1)[^\\])*)\1/g;
const STYLE_PROP =
  /\b([A-Za-z][A-Za-z0-9]*)\s*:\s*(?:(['"`])((?:\\.|(?!\2)[^\\])*)\2|(\d+(?:\.\d+)?)\b)/g;
const SVG_COLOR_ATTR =
  /\b(?:fill|stroke|color|stopColor|floodColor|lightingColor)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{\s*(['"`])((?:\\.|(?!\3)[^\\])*)\3\s*\})/g;

/** Replaces each match with spaces of the same length, so offsets and lines stay put. */
const blank = (text, pattern) => text.replace(pattern, (match) => match.replace(/[^\n]/g, ' '));

/** Positions in a CSS value of hex colors, color functions and (optionally) color names. */
function colorsIn(value, { hexAndFunctions = true } = {}) {
  const text = blank(blank(value, /url\([^)]*\)|"[^"]*"|'[^']*'/g), /--[\w-]+/g);
  const found = [];
  if (hexAndFunctions) {
    for (const m of text.matchAll(HEX)) found.push(m.index);
    for (const m of text.matchAll(COLOR_FUNCTION)) found.push(m.index);
  }
  for (const m of text.matchAll(/[a-z][\w-]*(\()?/gi)) {
    if (!m[1] && NAMED_COLORS.has(m[0].toLowerCase())) found.push(m.index);
  }
  return found;
}

/** Removes var(...) calls, fallbacks included. */
function withoutVars(value) {
  let out = '';
  for (let i = 0; i < value.length; i++) {
    if (!value.startsWith('var(', i)) {
      out += value[i];
      continue;
    }
    for (let depth = 0; i < value.length; i++) {
      if (value[i] === '(') depth++;
      else if (value[i] === ')' && --depth === 0) break;
    }
    out += ' ';
  }
  return out;
}

const PX_PER_UNIT = { px: 1, rem: 16, em: 16 };

/** The largest radius a value can give, in px: Infinity for a percentage or an unknown token. */
function radiusPx(value, vars, seen = []) {
  let max = 0;
  for (const [, name] of value.matchAll(/var\(\s*(--[\w-]+)/g)) {
    const definitions = vars.get(name);
    if (!definitions || seen.includes(name)) return Infinity;
    for (const definition of definitions) {
      max = Math.max(max, radiusPx(definition, vars, [...seen, name]));
    }
  }
  for (const [, number, unit] of withoutVars(value).matchAll(/(\d*\.?\d+)([a-z%]*)/gi)) {
    // A bare number is a calc() factor; a non-zero radius always has a unit.
    if (Number(number) === 0 || unit === '') continue;
    const px = PX_PER_UNIT[unit.toLowerCase()];
    max = Math.max(max, px ? Number(number) * px : Infinity);
  }
  return max;
}

const definedFont = (name, vars) => Boolean(name) && vars.has(name);

function familyOk(value, vars) {
  if (/^inherit$/i.test(value)) return true;
  return definedFont(/^var\(\s*(--font-[\w-]+)\s*\)$/.exec(value)?.[1], vars);
}

/** The font shorthand passes as a keyword, a whole token, or a value ending in var(--font-*). */
function fontShorthandOk(value, vars) {
  if (/^(?:inherit|initial|unset|revert|revert-layer)$/i.test(value)) return true;
  const whole = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value);
  if (whole) return vars.has(whole[1]);
  return definedFont(/var\(\s*(--font-[\w-]+)\s*\)$/.exec(value)?.[1], vars);
}

/**
 * Checks one declaration (CSS, or a style property in .ts/.tsx). Returns [rule, index] pairs;
 * index is a position in `value`, or -1 for the declaration as a whole.
 */
function checkDeclaration(prop, value, { theme, vars, inScript }) {
  const p = prop.toLowerCase();
  const v = value.replace(/!\s*important\s*$/i, '').trim();
  const found = [];
  if (!theme) {
    // In scripts, hex colors and color functions are found in every string instead.
    if (inScript ? COLOR_PROPS.test(p) : !NAME_PROPS.test(p)) {
      for (const i of colorsIn(value, { hexAndFunctions: !inScript }))
        found.push(['color-literal', i]);
    }
    if (p === 'font-family' && !familyOk(v, vars)) found.push(['font-family', -1]);
    if (p === 'font' && !fontShorthandOk(v, vars)) found.push(['font-family', -1]);
  }
  if (p === 'backdrop-filter' || p === '-webkit-backdrop-filter') {
    found.push(['backdrop-filter', -1]);
  }
  if (p === 'text-transform' && /\buppercase\b/i.test(v)) found.push(['uppercase', -1]);
  if (RADIUS_PROP.test(p) && radiusPx(v, vars) > 4) found.push(['radius', -1]);
  if ((p === 'box-shadow' || p === '-webkit-box-shadow') && !SHADOW_OK.test(v)) {
    found.push(['box-shadow', -1]);
  }
  return found;
}

/** The declarations of a stylesheet whose comments are blanked, with their offsets. */
function* declarations(css) {
  let start = 0;
  let depth = 0;
  let quote = '';
  for (let i = 0; i <= css.length; i++) {
    const ch = css[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (i === css.length || (depth === 0 && (ch === '{' || ch === '}' || ch === ';'))) {
      const chunk = css.slice(start, i);
      const colon = chunk.indexOf(':');
      const prop = chunk.slice(0, Math.max(colon, 0)).trim();
      if (ch !== '{' && colon > 0 && /^-?-?[a-z][\w-]*$/i.test(prop)) {
        const value = chunk.slice(colon + 1);
        yield { prop, propAt: start + chunk.indexOf(prop), value, valueAt: start + colon + 1 };
      }
      start = i + 1;
    }
  }
}

const toKebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function lineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  return (offset) => {
    let line = 0;
    while (line + 1 < starts.length && starts[line + 1] <= offset) line++;
    return line + 1;
  };
}

function main() {
  const files = readdirSync(path.join(WEB, 'src'), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.(?:css|tsx?)$/.test(entry.name))
    .map((entry) => {
      const absolute = path.join(entry.parentPath, entry.name);
      const rel = path.relative(WEB, absolute).split(path.sep).join('/');
      return { rel, text: readFileSync(absolute, 'utf8') };
    })
    .sort((a, b) => a.rel.localeCompare(b.rel));

  // Every custom property the theme files define; a token may differ per palette.
  const themeVars = new Map();
  const shadowTokens = [];
  for (const file of files.filter(({ rel }) => THEME_FILE.test(rel))) {
    const css = blank(file.text, /\/\*[\s\S]*?\*\//g);
    const lineAt = lineIndex(css);
    for (const { prop, propAt, value } of declarations(css)) {
      if (!prop.startsWith('--')) continue;
      themeVars.set(prop, [...(themeVars.get(prop) ?? []), value.trim()]);
      if (/shadow/i.test(prop)) shadowTokens.push({ rel: file.rel, line: lineAt(propAt), prop });
    }
  }

  const problems = [];
  const report = (file, line, rule, note = '') => {
    const excerpt = file.text.split('\n')[line - 1].trim();
    const short = excerpt.length > 90 ? `${excerpt.slice(0, 89)}…` : excerpt;
    problems.push({ rel: file.rel, line, rule, excerpt: note ? `${short}  [${note}]` : short });
  };

  for (const file of files) {
    const theme = THEME_FILE.test(file.rel);
    if (file.rel.endsWith('.css')) {
      const css = blank(file.text, /\/\*[\s\S]*?\*\//g);
      const lineAt = lineIndex(css);
      const vars = new Map(themeVars);
      const found = [...declarations(css)];
      for (const { prop, value } of found) {
        if (prop.startsWith('--')) vars.set(prop, [...(vars.get(prop) ?? []), value.trim()]);
      }
      for (const { prop, propAt, value, valueAt } of found) {
        for (const [rule, i] of checkDeclaration(prop, value, { theme, vars, inScript: false })) {
          report(file, lineAt(i < 0 ? propAt : valueAt + i), rule);
        }
      }
      for (const m of css.matchAll(GRADIENT)) report(file, lineAt(m.index), 'gradient');
      continue;
    }

    const test = TEST_FILE.test(file.rel);
    file.text.split('\n').forEach((line, n) => {
      const at = n + 1;
      /** Reports `rule` once per match of `pattern` in `text`. */
      const each = (text, pattern, rule) => {
        for (let k = [...text.matchAll(pattern)].length; k > 0; k--) report(file, at, rule);
      };
      each(line, GRADIENT, 'gradient');
      // Copy rules skip comments: some sit in files the restyle may not edit (chatReducer).
      const code = /^\s*(?:\/\/|\/\*|\*)/.test(line) ? '' : line.replace(/\s\/\/.*$/, '');
      if (!test) each(code, EMOJI_OR_ARROW, 'emoji-arrow');
      if (!test && !API_FILE.test(file.rel)) each(code, FILLER, 'filler-copy');
      for (const [, , content] of line.matchAll(STRING)) {
        each(content, HEX, 'color-literal');
        each(content, COLOR_FUNCTION, 'color-literal');
      }
      for (const [, name, , text, number] of line.matchAll(STYLE_PROP)) {
        const value = number === undefined ? text : `${number}px`;
        const options = { theme: false, vars: themeVars, inScript: true };
        for (const [rule] of checkDeclaration(toKebab(name), value, options)) {
          report(file, at, rule);
        }
      }
      for (const m of line.matchAll(SVG_COLOR_ATTR)) {
        const value = m[1] ?? m[2] ?? m[4] ?? '';
        colorsIn(value, { hexAndFunctions: false }).forEach(() =>
          report(file, at, 'color-literal'),
        );
      }
    });
  }

  // The theme files may define one shadow token; a palette may give it its own value.
  const names = [...new Set(shadowTokens.map(({ prop }) => prop))];
  if (names.length > 1) {
    const keep = names.includes('--shadow-popover') ? '--shadow-popover' : names[0];
    for (const token of shadowTokens.filter(({ prop }) => prop !== keep)) {
      const file = files.find(({ rel }) => rel === token.rel);
      report(file, token.line, 'box-shadow', `${names.length} shadow tokens; keep only ${keep}`);
    }
  }

  if (problems.length === 0) {
    console.log('check:design passed');
    return 0;
  }
  problems.sort((a, b) => a.rel.localeCompare(b.rel) || a.line - b.line);
  for (const { rel, line, rule, excerpt } of problems) {
    console.log(`${rel}:${line}  ${rule.padEnd(15)}  ${excerpt}`);
  }
  console.log(`\ncheck:design failed: ${problems.length} problems`);
  for (const [rule, { why }] of Object.entries(RULES)) {
    const count = problems.filter((problem) => problem.rule === rule).length;
    console.log(`  ${rule.padEnd(15)} ${String(count).padStart(4)}  ${count ? why : ''}`.trimEnd());
  }
  return 1;
}

process.exitCode = main();

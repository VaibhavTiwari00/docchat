/**
 * WCAG 2.x contrast of every palette (restyle brief, Step 4; contract C2).
 *
 *   npm run check:contrast                      checks src/styles
 *   npm run check:contrast -- --styles <dir>    checks another folder with theme.css and themes/
 *
 * theme.css holds the semantic --color-* tokens; each themes/*.css holds one palette of
 * --palette-* primitives. For each palette the tokens are resolved as the browser would for
 * <html data-theme="<palette>">: rules for :root (or html) and that data-theme apply, the more
 * specific and then the later declaration wins, and @media blocks are skipped (no dark mode).
 * Exits with 1 when a pair is below its minimum or a token does not resolve to a hex color.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** [foreground, background, minimum ratio, where the pair appears]; names are --color-*. */
const PAIRS = [
  ['text', 'surface', 4.5, 'body text'],
  ['text-muted', 'surface', 4.5, 'secondary text'],
  ['text-muted', 'surface-raised', 4.5, 'secondary text on pages'],
  ['action-text', 'action', 4.5, 'primary button label'],
  ['text', 'highlight', 4.5, 'selected snippet'],
  ['danger', 'surface', 4.5, 'errors'],
  ['action', 'surface', 4.5, 'links'],
  ['action', 'selected', 4.5, 'citation numerals'],
  ['border-control', 'surface', 3, 'control outlines (WCAG 1.4.11)'],
  ['border-control', 'surface-raised', 3, 'control outlines on pages'],
];

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function stylesDir() {
  const args = process.argv.slice(2);
  const i = args.findIndex((arg) => arg === '--styles' || arg.startsWith('--styles='));
  if (i === -1) return path.join(WEB, 'src', 'styles');
  const value = args[i].includes('=') ? args[i].slice('--styles='.length) : args[i + 1];
  if (!value) throw new Error('--styles needs a folder');
  return path.resolve(process.cwd(), value);
}

/** Custom property declarations in order, each with the block preludes around it. */
function customProperties(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const found = [];
  const blocks = [];
  let start = 0;
  let depth = 0;
  let quote = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0 && ch === '{') {
      blocks.push(text.slice(start, i).trim());
      start = i + 1;
    } else if (depth === 0 && (ch === ';' || ch === '}')) {
      const m = /^\s*(--[\w-]+)\s*:([\s\S]*)$/.exec(text.slice(start, i));
      if (m && blocks.length > 0)
        found.push({ name: m[1], value: m[2].trim(), blocks: [...blocks] });
      if (ch === '}') blocks.pop();
      start = i + 1;
    }
  }
  return found;
}

/** Specificity of a selector matching <html data-theme=palette>, or -1 when it does not. */
function rootSpecificity(selector, palette) {
  let rest = selector.trim();
  let specificity;
  if (rest.startsWith(':root')) [specificity, rest] = [10, rest.slice(5)];
  else if (/^html\b/i.test(rest)) [specificity, rest] = [1, rest.slice(4)];
  else return -1;
  while (rest) {
    const is = /^\[data-theme\s*=\s*(['"]?)([\w-]+)\1\s*\]/.exec(rest);
    const not = /^:not\(\s*\[data-theme\s*=\s*(['"]?)([\w-]+)\1\s*\]\s*\)/.exec(rest);
    const m = is ?? not;
    // Anything else (a class, a descendant, another pseudo-class) is not the root element.
    if (!m || (is ? m[2] !== palette : m[2] === palette)) return -1;
    specificity += 10;
    rest = rest.slice(m[0].length);
  }
  return specificity;
}

/** The custom properties in effect for one palette: the cascade, without @media blocks. */
function environment(declarations, palette) {
  const winners = new Map();
  declarations.forEach((declaration, order) => {
    const outer = declaration.blocks.slice(0, -1);
    if (!outer.every((prelude) => /^@layer\b/i.test(prelude))) return;
    const selectors = declaration.blocks.at(-1).split(',');
    const specificity = Math.max(...selectors.map((s) => rootSpecificity(s, palette)));
    if (specificity < 0) return;
    const current = winners.get(declaration.name);
    if (!current || specificity >= current.specificity) {
      winners.set(declaration.name, { value: declaration.value, specificity, order });
    }
  });
  return new Map([...winners].map(([name, { value }]) => [name, value]));
}

function resolve(name, env, seen = []) {
  if (seen.includes(name)) throw new Error(`${[...seen, name].join(' -> ')} is circular`);
  const value = env.get(name);
  if (value === undefined) throw new Error(`${name} is not defined`);
  return value.replace(/var\(\s*(--[\w-]+)\s*(?:,([^()]*))?\)/g, (_, ref, fallback) =>
    env.has(ref) || fallback === undefined ? resolve(ref, env, [...seen, name]) : fallback.trim(),
  );
}

/** [r, g, b] from an opaque hex color, or null. */
function hexToRgb(value) {
  let hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(value.trim())?.[1];
  if (!hex) return null;
  if (hex.length <= 4) hex = [...hex].map((c) => c + c).join('');
  if (hex.length === 8 && hex.slice(6).toLowerCase() !== 'ff') return null;
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

function luminance([r, g, b]) {
  const [R, G, B] = [r, g, b].map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

function contrast(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

function main() {
  const dir = stylesDir();
  const themeFile = path.join(dir, 'theme.css');
  const themesDir = path.join(dir, 'themes');
  const themeFiles = existsSync(themesDir)
    ? readdirSync(themesDir).filter((name) => name.endsWith('.css'))
    : [];
  if (!existsSync(themeFile) || themeFiles.length === 0) {
    console.error(`check:contrast needs ${themeFile} and at least one ${themesDir}/*.css`);
    return 1;
  }

  // theme.css @imports the palettes, so their rules come first, in import order.
  const themeCss = readFileSync(themeFile, 'utf8');
  const imported = [...themeCss.matchAll(/@import\s+(?:url\()?\s*['"]([^'"]+)['"]/g)].map((m) =>
    path.basename(m[1]),
  );
  const rank = (name) => (imported.includes(name) ? imported.indexOf(name) : imported.length);
  themeFiles.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const sheets = themeFiles.map((name) => readFileSync(path.join(themesDir, name), 'utf8'));
  const declarations = [...sheets, themeCss].flatMap(customProperties);

  let failures = 0;
  let checked = 0;
  themeFiles.forEach((name, i) => {
    const named = [...sheets[i].matchAll(/data-theme\s*=\s*['"]?([\w-]+)/g)].map((m) => m[1]);
    for (const palette of new Set(named.length > 0 ? named : [path.basename(name, '.css')])) {
      const env = environment(declarations, palette);
      console.log(`\n${palette}  (themes/${name})`);
      console.log(`  ${'pair'.padEnd(34)}${'fg'.padEnd(9)}${'bg'.padEnd(9)}ratio  min  result`);
      for (const [fg, bg, min, use] of PAIRS) {
        const label = `${fg} on ${bg}`.padEnd(34);
        checked += 1;
        try {
          const colors = [fg, bg].map((token) => {
            const value = resolve(`--color-${token}`, env);
            const rgb = hexToRgb(value);
            if (!rgb) throw new Error(`--color-${token} resolves to "${value}", not an opaque hex`);
            return { value: value.trim().toLowerCase(), rgb };
          });
          const ratio = contrast(colors[0].rgb, colors[1].rgb);
          const pass = ratio >= min;
          if (!pass) failures += 1;
          const row = `${colors[0].value.padEnd(9)}${colors[1].value.padEnd(9)}${ratio.toFixed(2).padStart(5)}`;
          console.log(
            `  ${label}${row}  ${String(min).padEnd(3)}  ${pass ? 'PASS' : 'FAIL'}  ${use}`,
          );
        } catch (error) {
          failures += 1;
          console.log(`  ${label}UNRESOLVED  ${error.message}`);
        }
      }
    }
  });

  console.log(
    failures === 0
      ? `\ncheck:contrast passed: ${checked} pairs`
      : `\ncheck:contrast failed: ${failures} of ${checked} pairs`,
  );
  return failures === 0 ? 0 : 1;
}

process.exitCode = main();

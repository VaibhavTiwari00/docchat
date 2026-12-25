import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['dist', 'coverage']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: { globals: globals.browser },
    rules: {
      // Safari before 16.4 cannot parse regex lookbehind, (?<=…) or (?<!…): one such literal
      // makes the whole bundle fail to load there, and the build still targets Safari 16.0.
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[regex.pattern=/\\(\\?<[=!]/]',
          message: 'Regex lookbehind breaks Safari before 16.4; rewrite without (?<= or (?<!.',
        },
      ],
    },
  },
  {
    // Node scripts (npm run shots, qa, check:design, check:contrast). The Playwright ones pass
    // callbacks to page.evaluate, which run in the browser, so both sets of globals apply.
    files: ['scripts/**/*.mjs'],
    extends: [js.configs.recommended],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  prettier,
);

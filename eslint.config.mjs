// Flat ESLint config for the whole monorepo (TypeScript + React). Run: npm run lint
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/playwright-report/**', '**/test-results/**', 'docs/**', 'apps/web/public/**', 'uploads/**', 'scripts/**/*.mjs'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      '@typescript-eslint/no-explicit-any': 'off', // existing code uses `any` for loosely-typed API payloads on the client; tracked in KNOWN_LIMITATIONS
      '@typescript-eslint/no-unused-expressions': ['error', { allowShortCircuit: true, allowTernary: true }],
      'no-empty': ['error', { allowEmptyCatch: true }],
      'prefer-const': 'error', eqeqeq: ['error', 'always', { null: 'ignore' }], 'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
  },
  { files: ['apps/api/**/*.ts', 'packages/**/*.ts', 'scripts/**/*.ts'], languageOptions: { globals: globals.node } },
  { files: ['apps/web/**/*.{ts,tsx}'], languageOptions: { globals: globals.browser }, plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' } },
  { files: ['**/*.config.{js,ts}', 'apps/web/e2e/**'], languageOptions: { globals: { ...globals.node } } },
);

// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', 'node_modules/*'],
  },
  {
    rules: {
      // React Native text is not HTML, so apostrophes and quotes in strings are fine.
      'react/no-unescaped-entities': 'off',
      // React Compiler advisories. The app doesn't use the compiler, and the patterns they flag
      // (animation refs in SwipeDeck, resetting state when an id changes) are deliberate. Keep them visible.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
  {
    // Jest mocks need require() after jest.mock().
    files: ['__tests__/**'],
    rules: { '@typescript-eslint/no-require-imports': 'off', 'import/first': 'off', 'react-hooks/globals': 'off' },
  },
]);

import nextVitals from 'eslint-config-next/core-web-vitals';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import tsPlugin from '@typescript-eslint/eslint-plugin';

const config = [
  // The same folders `next lint` covered: app, components and lib.
  { ignores: ['**/*', '!app/**', '!components/**', '!lib/**'] },
  ...nextVitals,
  // eslint-config-next already registers the jsx-a11y plugin, so only its rules are added here.
  { files: ['**/*.{js,jsx,ts,tsx}'], rules: jsxA11y.flatConfigs.recommended.rules },
  {
    files: ['**/*.{js,jsx,ts,tsx}'],
    plugins: { '@typescript-eslint': tsPlugin },
    rules: {
      'react/no-unescaped-entities': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { args: 'after-used', argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      // New in eslint-plugin-react-hooks 7. Existing components break them, so they warn until those are reworked.
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/static-components': 'warn',
    },
  },
];

export default config;

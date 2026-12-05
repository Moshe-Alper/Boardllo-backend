import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['public', 'logs', 'node_modules'] },
  js.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: globals.node,
    },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      // Allow `const { field, ...rest } = obj` to omit a field
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
    },
  },
]

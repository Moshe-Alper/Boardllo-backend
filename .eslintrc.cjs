module.exports = {
  root: true,
  env: { node: true, es2022: true },
  extends: ['eslint:recommended'],
  ignorePatterns: ['public', 'logs', 'node_modules'],
  parserOptions: { ecmaVersion: 'latest', sourceType: 'module' },
  rules: {
    // Allow `const { field, ...rest } = obj` to omit a field
    'no-unused-vars': ['error', { ignoreRestSiblings: true }],
  },
}

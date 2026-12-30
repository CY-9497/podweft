import tseslint from 'typescript-eslint'

export default [
  {
    files: ['worker.ts', 'library.ts', '{src,host,engine,scheduler,tests}/**/*.ts'],
    languageOptions: { parser: tseslint.parser },
    plugins: { '@typescript-eslint': tseslint.plugin },
    rules: {
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-fallthrough': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
      'no-async-promise-executor': 'error',
      'no-promise-executor-return': ['error', { allowVoid: true }],
      'no-unsafe-optional-chaining': 'error',
      'no-constant-binary-expression': 'error',
      'no-self-assign': 'error',
      'no-unexpected-multiline': 'error',
      '@typescript-eslint/no-non-null-asserted-optional-chain': 'error',
      '@typescript-eslint/no-duplicate-enum-values': 'error',
      '@typescript-eslint/no-misused-new': 'error',
    },
  },
  {
    files: [
      'worker.ts',
      'src/**/*.ts',
      'scheduler/**/*.ts',
      'host/panel-input.ts',
      'host/contract-snapshot.ts',
    ],
    rules: { '@typescript-eslint/no-explicit-any': 'error' },
  },
]

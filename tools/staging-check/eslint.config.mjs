import { komtruEslint } from '@komtru/config/eslint';

export default [
  ...komtruEslint({ tsconfigRootDir: import.meta.dirname }),
  {
    // The provisioner is an operator script that runs over ssh on the staging host, with no logger
    // and no terminal of its own. Its console lines ARE its output.
    files: ['scripts/*.mjs'],
    rules: { 'no-console': 'off' },
  },
];

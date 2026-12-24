import { builtinModules } from 'node:module';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

const nodeBuiltins = builtinModules.filter((name) => !name.startsWith('_'));

export default defineConfig(
  globalIgnores(['**/dist/', 'backend/src/generated/', '.spannercg/', '.worktrees/']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
  },
  {
    files: ['backend/**/*.ts', 'frontend/src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../*'],
              message:
                'Use an alias instead, such as #common/ in backend or @entities/ in frontend.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['shared/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: nodeBuiltins.map((name) => ({
            name,
            message: 'shared must not use Node APIs.',
          })),
          patterns: [
            { group: ['node:*'], message: 'shared must not use Node APIs.' },
            {
              group: ['react', 'react/*', 'react-dom', 'react-dom/*'],
              message: 'shared must not depend on React.',
            },
            { group: ['@nestjs/*'], message: 'shared must not depend on NestJS.' },
            {
              group: ['prisma', 'prisma/*', '@prisma/*', '**/generated/**'],
              message: 'shared must not depend on Prisma.',
            },
          ],
        },
      ],
      'no-restricted-globals': ['error', 'process', 'Buffer', 'global', 'window', 'document'],
    },
  },
);

// The push service's tests run with the app's Vitest (a root devDependency): `npm run test:server` from the repo root.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.js'],
  },
});

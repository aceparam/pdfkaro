// Unit tests that render an Astro component with Astro's container API (hold-phase-2-tools, design decision 7): Astro's
// own Vite settings, so a .astro file can be imported. A project of vitest.config.ts; `npm test` runs it with the rest.
// astro.config.mjs is not loaded (`configFile: false`): the components rendered here are plain server-rendered Astro
// with no island, and the build's settings (its flags, base, origin and plugins) belong to the build, not these tests.
import { getViteConfig } from 'astro/config';

export default getViteConfig(
  {
    test: {
      name: 'astro',
      environment: 'node',
      include: ['tests/unit/privacy-page.test.ts'],
    },
    // The build flags as the unit project sets them (vitest.config.ts): nothing rendered here reads them today, but a
    // component that did would see the published build's tools, never an undefined name.
    define: { __PDFKARO_HARNESS__: 'true', __PDFKARO_ALL_TOOLS__: 'false', __PDFKARO_HOST__: '"github"' },
  } as Parameters<typeof getViteConfig>[0],
  { configFile: false, logLevel: 'warn' },
);

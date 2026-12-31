// public/favicon.ico is drawn from the header's logo by hand (green-look, design decision 4). This holds the shapes and
// the green the committed file was drawn from, so a change to either asks for a new run of the script.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url));

describe('the browser tab icon', () => {
  it('is the one drawn from the header logo as it is now', () => {
    const shapes = [...read('src/components/SiteHeader/SiteHeader.tsx').toString().matchAll(/ d="([^"]+)"/g)].map((match) => match[1]);
    const green = /--link: (#[0-9a-f]{6});/.exec(read('src/styles/site.css').toString())?.[1];
    const icon = createHash('sha256').update(read('public/favicon.ico')).digest('hex');
    expect({ shapes, green, icon }, 'run: node scripts/site-icon.mjs, look at the icon, then update this test').toEqual({
      shapes: ['M6 2h14l7 7v21H6z', 'M20 2l7 7h-7z', 'M11 17l4 4 7-8'],
      green: '#0b6b50',
      icon: '6cc2b70ad218832c5ecedf3ed7100c3598191acf56b1b0dbdc51b32243d92a95',
    });
  });
});

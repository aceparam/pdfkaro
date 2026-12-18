// bound-qpdf-packing, Build decision 9: Flatten PDF's and Fill a form's first writes charge the field text qpdf writes, as
// qpdf writes it. A value of `(` and `)` is written escaped, two bytes a character, and twice in the first write: as the
// field's /V and in the drawn text of its new appearance. Its grant must cover at least that, 4 bytes a character.

import { describe, expect, it } from 'vitest';
import { fill, firstObject, formPdf, textField, textLook } from './fill-helpers';
import { flatten, form, textWidget } from './flatten-helpers';
import { withGrants } from './packing-helpers';

const length = 1000;
const parens = Array.from({ length }, (_, at) => (at % 3 === 0 ? ')' : '(')).join('');
const escaped = parens.replace(/[()]/g, (mark) => `\\${mark}`);

describe("the first write's charge counts field text as qpdf escapes it", () => {
  it('Fill a form: a 1,000-character answer of ( and ) is charged at least its escaped bytes twice', async () => {
    const first = firstObject(1);
    const bytes = formPdf([textField('a', `/V (Old) /AP << /N ${first + 1} 0 R >>`), textLook()], { annots: [`${first} 0 R`], fields: `${first} 0 R` });
    const { granted } = await withGrants(() => fill(bytes, [[0, parens]]));
    // The first write's grant is asked first; the final write's comes after it.
    expect(granted.length).toBe(2);
    expect(granted[0]).toBeGreaterThanOrEqual(4 * length);
  });

  it('Flatten PDF: a 1,000-character value of ( and ) is charged at least its escaped bytes twice', async () => {
    const bytes = form([textWidget(`/V (${escaped})`)], { annots: '6 0 R', fields: '6 0 R' });
    const { granted } = await withGrants(() => flatten(bytes));
    expect(granted.length).toBeGreaterThanOrEqual(1);
    expect(granted[0]).toBeGreaterThanOrEqual(4 * length);
  });
});

// The result's next steps (add-next-steps, design decision 3): which of a page's steps a file of each kind can go to.

import { describe, expect, it } from 'vitest';
import { nextStepItems, type NextStepItem } from '../../src/tools/queries';
import { tools } from '../../src/tools/registry';
import { outputExtensions } from '../../src/widget/format';
import { maxNextSteps, nextStepsFor, nextStepsHeading, nextStepsSentence } from '../../src/widget/next-steps';

const step = (name: string, accepts: string[]): NextStepItem => ({ name, href: `/${name.toLowerCase().replaceAll(' ', '-')}`, accepts });
const pdfTool = step('Compress PDF', ['application/pdf']);
const pictureTool = step('Image to PDF', ['image/jpeg', 'image/png']);
const jpgTool = step('JPG only', ['image/jpeg']);
const mixed = [jpgTool, pdfTool, pictureTool];

describe('nextStepsFor', () => {
  it('gives, for each kind a job can name, only the steps that take it, in order, with name and address only', () => {
    const expected: Record<(typeof outputExtensions)[number], string[]> = {
      pdf: ['Compress PDF'],
      jpg: ['JPG only', 'Image to PDF'],
      png: ['Image to PDF'],
      txt: [],
      md: [],
      docx: [],
      xlsx: [],
      pptx: [],
    };
    for (const extension of outputExtensions) {
      const links = nextStepsFor(mixed, extension);
      expect(links.map((link) => link.name), extension).toEqual(expected[extension]);
      for (const link of links) expect(Object.keys(link).sort()).toEqual(['href', 'name']);
    }
  });

  it('gives none for a zip, whatever the steps take', () => {
    expect(nextStepsFor(mixed, 'zip')).toEqual([]);
    expect(nextStepsFor([step('Zip tool', ['application/zip'])], 'zip')).toEqual([]);
  });

  it('gives none for text, as no step takes it', () => {
    expect(nextStepsFor([pdfTool, pictureTool], 'txt')).toEqual([]);
  });

  it('gives at most three, keeping the first three in order', () => {
    const many = ['A', 'B', 'C', 'D', 'E'].map((name) => step(name, ['application/pdf']));
    expect(maxNextSteps).toBe(3);
    expect(nextStepsFor(many, 'pdf').map((link) => link.name)).toEqual(['A', 'B', 'C']);
  });

  it('gives none from an empty list', () => {
    expect(nextStepsFor([], 'pdf')).toEqual([]);
  });

  it('gives Image to PDF for a single picture from PDF to JPG and PNG or Extract images, and Merge PDF\'s three for its PDF', () => {
    const real = (id: string) => nextStepItems(tools, tools.find((each) => each.id === id)!, '/');
    for (const id of ['pdf-to-images', 'extract-images']) {
      for (const extension of ['jpg', 'png'] as const) expect(nextStepsFor(real(id), extension)).toEqual([{ name: 'Image to PDF', href: '/image-to-pdf' }]);
      expect(nextStepsFor(real(id), 'zip')).toEqual([]);
    }
    expect(nextStepsFor(real('merge-pdf'), 'pdf').map((link) => link.href)).toEqual(['/compress-pdf', '/add-page-numbers-to-pdf', '/protect-pdf']);
    expect(nextStepsFor(real('pdf-to-text'), 'txt')).toEqual([]);
  });

  it('has the draft words', () => {
    expect(nextStepsHeading).toBe('Do something else with this file');
    expect(nextStepsSentence).toBe('Download the file first. Then open one of these tools and choose the file there.');
  });
});

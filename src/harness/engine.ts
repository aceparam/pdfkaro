// The harness tools' test engine (add-page-placement, design decision 9). Only the harness build holds it: the tool
// worker reaches it through a dynamic import under the build flag, which the published build folds away. It draws
// nothing: it checks the placement it was sent as every placement engine must, before it reads the file
// (`acceptedPlacements`), then fits each item to its page as shown (`fitPlace`, after `readPages`) and gives back a
// text file listing each item in the layer's points from the bottom-left (`placeToLayer`), so the browser tests can
// check the engine received exactly what was placed. For a placement with kinds (add-placement-contents) it checks the
// contents sent beside the places (`acceptedContents`, under the key `items`) and adds each item's kind and the length
// of its words, never the words themselves. Test words only. Under the engine lint rules: no page, no network.

import { readPages } from '../engines/pages';
import { acceptedContents, acceptedPlacements, fitPlace, PlacementRefused, placeToLayer } from '../engines/places';
import { placementRule } from '../widget/option-values';
import { inspectPdf } from '../engines/inspect';
import { passwordFrom, plainCopy } from '../engines/plain';
import type { Engine, EngineModule } from '../engines/types';

/** This module's sentinel: scripts/check-harness.mjs fails if it is ever found under dist/. */
export const harnessSentinel = 'pdfkaro-harness-sentinel-engine';

/** What this test engine's reading and job load: qpdf only, as every page tool's reading does. */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf'] };

type Options = { passwords?: unknown; places?: unknown; items?: unknown };

/** A number in the report: at most two decimals, no negative zero. */
const shown = (value: number) => {
  const text = (Math.round(value * 100) / 100).toFixed(2);
  return text === '-0.00' ? '0.00' : text;
};

/** The engine for one harness tool: its id names its line in optionPlacements. */
function engineFor(toolId: string): Engine<Options> {
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('The test engine takes one file.');
    // Checked before the file is read: a crafted list is refused without touching the file.
    const places = acceptedPlacements(toolId, 'places', options.places);
    if (!places) throw new PlacementRefused();
    // With kinds, the contents too, before the file is read; with none, whatever is sent beside the places is ignored.
    const withKinds = placementRule(toolId, 'places')?.kinds !== undefined;
    const contents = withKinds ? acceptedContents(toolId, 'places', options.items, places.length) : undefined;
    if (withKinds && !contents) throw new PlacementRefused();
    onProgress({ stage: 'reading', unit: 'page', done: 0, total: places.length });
    const { plain } = await plainCopy(tools, file, passwordFrom(options));
    const { pages } = await readPages(tools, plain);
    const lines = places.map((place, index) => {
      const read = pages[place.page - 1];
      if (!read) throw new PlacementRefused();
      const fitted = fitPlace(place, read.place);
      const box = placeToLayer(fitted, read.place);
      const content = contents?.[index];
      // The length of an item's words in characters (code points), never the words.
      const kind = content === undefined ? '' : ` kind ${content.kind}${content.text === undefined ? '' : ` characters ${[...content.text].length}`}`;
      return `${index + 1} page ${fitted.page} layer ${shown(read.place.width)} ${shown(read.place.height)} turn ${read.place.turn} box ${shown(box.x)} ${shown(box.y)} ${shown(box.width)} ${shown(box.height)} hundredths ${fitted.left} ${fitted.top} ${fitted.width} ${fitted.height}${kind}`;
    });
    onProgress({ stage: 'writing', percent: 100 });
    return [new TextEncoder().encode(`${lines.join('\n')}\n`)];
  };
}

/** Each harness tool's engine module, by id. */
export const harnessEngines: Readonly<Record<string, EngineModule>> = {
  'harness-placement': { loads, run: engineFor('harness-placement') as Engine<Record<string, unknown>>, inspect: inspectPdf },
  'harness-placement-shape': { loads, run: engineFor('harness-placement-shape') as Engine<Record<string, unknown>>, inspect: inspectPdf },
  'harness-placement-kinds': { loads, run: engineFor('harness-placement-kinds') as Engine<Record<string, unknown>>, inspect: inspectPdf },
};

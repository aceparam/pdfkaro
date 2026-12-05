// Placements on the page as shown (add-page-placement, design decision 2): the engine-only steps, for an engine that
// draws placed items. A file of its own, not pages.ts: the page tools that read pages (Crop PDF, Grayscale PDF, the
// drawing step) must not fetch option-values-*.js through pages-*.js for steps they never use; and not option-values.ts,
// which every tool page fetches after a pick. Only engines with a placement import it.

import { layerHundredths, PlacementRefused, type Place } from '../widget/option-values';

/**
 * Once the engine has a page's layer size (`PagePlace.width`, `height`): the place held inside the page as shown. One
 * hundredth over an edge is taken and held inside (PDF.js and qpdf can reach the same side by different steps); more
 * is refused (PlacementRefused), as is a box larger than the page.
 */
export function fitPlace(place: Place, layer: { width: number; height: number }): Place {
  const W = layerHundredths(layer.width);
  const H = layerHundredths(layer.height);
  if (place.width > W || place.height > H) throw new PlacementRefused();
  if (place.left + place.width > W + 1 || place.top + place.height > H + 1) throw new PlacementRefused();
  return { page: place.page, left: Math.min(place.left, W - place.width), top: Math.min(place.top, H - place.height), width: place.width, height: place.height };
}

/** The box in pdf-lib's layer units: points from the bottom-left, as `stampPages`' `draw` receives its page. The one place y is flipped. */
export function placeToLayer(place: Place, layer: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  return { x: place.left / 100, y: layer.height - (place.top + place.height) / 100, width: place.width / 100, height: place.height / 100 };
}

// An item's box taking its picture's shape (add-placement-pictures, design decision 5; owner, 6 Dec 2026, "Take picture's
// shape"), as one plain function the reducer calls when a picture is read. No imports, so it adds nothing but itself to
// the workspace's chunk.

/** A place's box, in whole hundredths of a point on the page as shown. */
type Box = { left: number; top: number; width: number; height: number };

/**
 * The largest box of the picture's proportions (`shown`, its size after its camera turn) inside `place`, about the same
 * centre, in whole hundredths; or null when a side would fall below `minSide` points, and the place is left as it was.
 * Inside the drawn box means inside the page, so no page size is needed.
 */
export function pictureBox<T extends Box>(place: T, shown: { width: number; height: number }, minSide: number): T | null {
  if (!(shown.width > 0 && shown.height > 0 && place.width > 0 && place.height > 0)) return null;
  const ratio = shown.width / shown.height;
  const wide = place.width / place.height > ratio;
  const width = wide ? Math.min(place.width, Math.round(place.height * ratio)) : place.width;
  const height = wide ? place.height : Math.min(place.height, Math.round(place.width / ratio));
  const least = Math.ceil(minSide * 100);
  if (width < least || height < least) return null;
  return { ...place, left: place.left + Math.floor((place.width - width) / 2), top: place.top + Math.floor((place.height - height) / 2), width, height };
}

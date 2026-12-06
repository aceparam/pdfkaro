// What the page holds for one placed item (add-placement-pictures, design decision 1): the engine's `PlacedContent`, and,
// for an item whose kind holds a picture, the page-local token that names its picture's slot in useToolRun. The token
// moves with its item when another is removed, and is never sent: `optionsToSend` builds each item's `PlacedContent`
// afresh. Types only.

import type { PlacedContent } from './option-values';

/** One item's content as the page holds it: `picture` is the page's token for its picture (`item-<n>`), never sent. */
export type HeldContent = Omit<PlacedContent, 'picture'> & { picture?: string };

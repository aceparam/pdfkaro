// The rules behind the home page filter box. Plain functions, so they are
// tested in Node without rendering anything.

export type Filterable = {
  name: string;
  summary: string;
};

/** True when something to look for has been typed. */
export function isSearching(phrase: string): boolean {
  return normalise(phrase) !== '';
}

function normalise(text: string): string {
  return text.trim().toLowerCase();
}

/** The text with every space taken out, so "200kb" and "200 KB" compare the same. */
const spaceless = (text: string) => text.replace(/\s+/g, '');

/**
 * True when the phrase is found in the item's name or summary, as typed or
 * with spaces taken out of both, so "200kb" finds "Compress PDF to 200 KB".
 * The phrase is compared as plain text: no pattern is built from it.
 * An empty phrase matches everything.
 */
export function matchesPhrase(item: Filterable, phrase: string): boolean {
  const wanted = normalise(phrase);
  if (wanted === '') return true;
  const name = normalise(item.name);
  const summary = normalise(item.summary);
  if (name.includes(wanted) || summary.includes(wanted)) return true;
  const squeezed = spaceless(wanted);
  return spaceless(name).includes(squeezed) || spaceless(summary).includes(squeezed);
}

/** The words in a text: runs of letters, marks and digits, in small letters. */
const wordsOf = (text: string) => normalise(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

/**
 * True when every word of the phrase begins a word of the item's name or
 * summary, in any order, so "remove password" finds "Remove a password".
 * A phrase with no letter or digit matches nothing.
 */
export function matchesWords(item: Filterable, phrase: string): boolean {
  const wanted = wordsOf(phrase);
  const found = wordsOf(`${item.name} ${item.summary}`);
  return wanted.length > 0 && wanted.every((word) => found.some((other) => other.startsWith(word)));
}

export type FilteredGroup<Group extends { items: Filterable[] }> = Omit<Group, 'items'> & {
  /** Every item, each marked hidden when it does not match. */
  items: (Group['items'][number] & { hidden: boolean })[];
  /** How many items in the group match. A group with none is hidden with its heading. */
  shown: number;
};

/**
 * Marks which items match the phrase, group by group, and counts the matches.
 * The phrase is looked for as typed first. Only when no item in any group holds
 * it are its words looked for one by one, so a phrase that finds something as
 * typed finds that and nothing more.
 * Nothing is removed: an item that does not match is marked hidden, so the
 * list keeps its shape and the page can hide it.
 */
export function filterGroups<Group extends { items: Filterable[] }>(
  groups: Group[],
  phrase: string,
): { groups: FilteredGroup<Group>[]; count: number } {
  const asTyped = groups.some((group) => group.items.some((item) => matchesPhrase(item, phrase)));
  const matches = asTyped ? matchesPhrase : matchesWords;
  let count = 0;
  const filtered = groups.map((group) => {
    const items = group.items.map((item: Group['items'][number]) => ({
      ...item,
      hidden: !matches(item, phrase),
    }));
    const shown = items.filter((item) => !item.hidden).length;
    count += shown;
    return { ...group, items, shown };
  });
  return { groups: filtered, count };
}

/**
 * The words that say how many tools match. Empty when nothing has been typed.
 * When nothing matches, the words also say what to try.
 */
export function matchStatus(phrase: string, count: number): string {
  if (!isSearching(phrase)) return '';
  if (count === 0) return 'No tools match. Try a shorter word.';
  if (count === 1) return '1 tool matches.';
  return `${count} tools match.`;
}

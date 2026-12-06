import { useEffect, useRef, type ComponentType } from 'react';
import type { PlacementKind } from '../../tools/registry';
import type { FilePicker } from '../FilePicker/FilePicker';
import type { PictureMime, PictureRule } from '../../widget/option-values';
import type { ItemPictureEntry } from '../../widget/state';
import stylesheet from './ItemPictureSlot.css?url';

// A placed item's picture (add-placement-pictures, design decision 4): the picture field's markup, the words for an item
// picture (its line, its problems, its notices and the status sentence), all in this lazy chunk, which only a tool whose
// placement has a kind that holds a picture fetches. It imports nothing at run time but React and its stylesheet's
// address: the workspace hands it the file picker, and the few shared rules it needs are its own copies below
// (tests/unit/components.test.tsx checks them against their originals), so it takes nothing from the workspace's chunk.
// The words are drafts for the owner's text review.

/**
 * The slot's stylesheet, as its own file, linked by the workspace when the slot's code arrives, as the placer's is: a CSS
 * Module from a lazy chunk would be linked before a pick on every page. Its class names carry an `ips-` prefix.
 */
export const slotStylesheet = stylesheet;

/** The slot's class names, written out, in ItemPictureSlot.css. */
const styles = { picture: 'ips-picture', label: 'ips-label', chosen: 'ips-chosen', error: 'ips-error', note: 'ips-note', notice: 'ips-notice', heading: 'ips-heading' } as const;

/** What the slot reads of an item picture's entry: never its bytes. */
export type SlotEntry = Pick<ItemPictureEntry, 'name' | 'size' | 'status' | 'pixels' | 'work' | 'shaped'>;

/** Bytes in the site's size words: format.ts's `formatSize`, its own copy. */
export function sizeWords(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/** A whole number with a comma between thousands: format.ts's `number` for whole numbers, its own copy. */
function grouped(value: number): string {
  const digits = String(Math.abs(Math.trunc(value)));
  let text = digits.slice(0, ((digits.length - 1) % 3) + 1);
  for (let at = text.length; at < digits.length; at += 3) text += `,${digits.slice(at, at + 3)}`;
  return text;
}

/** Pixels in words: "24 million", "16.5 million", or the count under a million, as options.ts says them. */
export function pixelsWords(pixels: number): string {
  if (pixels < 1_000_000) return grouped(pixels);
  const tenths = Math.floor(pixels / 100_000);
  return `${grouped(Math.floor(tenths / 10))}${tenths % 10 === 0 ? '' : `.${tenths % 10}`} million`;
}

/**
 * The one sentence for an item picture's problem, naming the file, or null with none: a wrong type, damaged, saved in a
 * way the tool cannot read, past the per-picture work budget, or past the job's (design decision 3).
 */
export function itemPictureSentence(acceptsName: string, entry: Pick<SlotEntry, 'name' | 'status' | 'work'>): string | null {
  switch (entry.status) {
    case 'refused':
      return `${entry.name} is not ${acceptsName}, so it was not used. No picture is chosen.`;
    case 'damaged':
      return `${entry.name} is damaged and cannot be read. Choose another picture.`;
    case 'unsupported':
      return `${entry.name} is saved in a way this tool cannot read. Open it in a photo app, save a copy, and choose the copy.`;
    case 'over-budget':
      return `${entry.name} would take too much work to unpack (${sizeWords(entry.work ?? 0)}, more than this tool's 512 MB for one picture). Save a smaller copy and choose it.`;
    case 'over-job-budget':
      return `${entry.name} cannot be used with the other pictures. Together they would take more than this tool's 2 GB to unpack. Choose a smaller picture, or remove another picture.`;
    default:
      return null;
  }
}

/** The line naming an item's picture: "wide.jpg, 50 KB." when ready, "wide.jpg, Getting ready." while read; none otherwise. */
export function itemPictureLine(entry: SlotEntry | undefined): string | null {
  if (entry?.status === 'ready') return `${entry.name}, ${sizeWords(entry.size)}.`;
  if (entry?.status === 'reading') return `${entry.name}, Getting ready.`;
  return null;
}

/** The notice for one very large picture, for a kind with no words of its own. */
export const itemPictureAdvice = 'A picture this large makes the new file larger, and a phone may run out of memory. Save a smaller copy. You can still go ahead.';
/** The same for several pictures, or pictures that add up. */
export const itemPicturesAdvice = 'Pictures this large make the new file larger, and a phone may run out of memory. Save smaller copies. You can still go ahead.';
/** Said once after a read that gave the box its picture's shape. */
export const shapedSentence = " Its box now has the picture's shape. Width and height keep the picture's shape.";

/** Whether a ready picture passes its kind's notice sizes. */
const over = (entry: SlotEntry | undefined, rule: Pick<PictureRule, 'noticeBytes' | 'noticePixels'> | undefined): entry is SlotEntry =>
  entry?.status === 'ready' && rule !== undefined && (entry.size > rule.noticeBytes || (entry.pixels ?? 0) > rule.noticePixels);

/** One item, as the notices read it: its picture's entry, its name in a sentence ("photo 3 on page 2"), its kind's rule and advice. */
export type NoticeItem = { entry: SlotEntry | undefined; name: string; rule: Pick<PictureRule, 'noticeBytes' | 'noticePixels'> | undefined; largeAdvice?: string };

/** The notice in an item's group for its very large picture, or null. */
export function itemNotice(item: NoticeItem): { heading: string; advice: string } | null {
  if (!over(item.entry, item.rule)) return null;
  return { heading: `${item.entry.name} is ${sizeWords(item.entry.size)}, with ${pixelsWords(item.entry.pixels ?? 0)} pixels.`, advice: item.largeAdvice ?? itemPictureAdvice };
}

/**
 * The one notice above the main button for placed items' pictures (design decision 9), or null: while any ready item
 * picture passes its kind's notice sizes, or the ready item pictures together pass 100 MB. It holds nothing back.
 */
export function itemPicturesNotice(items: readonly NoticeItem[]): { heading: string; advice: string } | null {
  let total = 0;
  const large: NoticeItem[] = [];
  for (const item of items) {
    if (item.entry?.status !== 'ready') continue;
    total += item.entry.size;
    if (over(item.entry, item.rule)) large.push(item);
  }
  const sum = total > 100 * 1024 * 1024 ? `The pictures add up to ${sizeWords(total)}.` : '';
  if (large.length === 0) return sum ? { heading: sum, advice: itemPicturesAdvice } : null;
  const largest = large.reduce((most, each) => ((each.entry?.size ?? 0) > (most.entry?.size ?? 0) ? each : most));
  const entry = largest.entry!;
  const size = `${sizeWords(entry.size)}, with ${pixelsWords(entry.pixels ?? 0)} pixels.`;
  if (large.length === 1 && !sum) return { heading: `${entry.name} is ${size}`, advice: largest.largeAdvice ?? itemPictureAdvice };
  const heading = large.length === 1 ? `${entry.name} for ${largest.name} is ${size}` : `${grouped(large.length)} pictures are very large. The largest, ${entry.name} for ${largest.name}, is ${size}`;
  return { heading: sum ? `${heading} ${sum}` : heading, advice: itemPicturesAdvice };
}

type Props = {
  /** The item's kind's picture words, from the registry. */
  words: NonNullable<PlacementKind['picture']>;
  /** The field's id, unique on the page. The label, the line, the sentence and the hint take ids built from it. */
  id: string;
  /** The kind's types, offered in the system's chooser. */
  types: readonly PictureMime[];
  /** The item: its picture's entry, its name in a sentence and its kind's notice sizes. */
  item: NoticeItem;
  /** The item's name leading a sentence: "Photo 1 on page 1". */
  title: string;
  /** The item's picture's token, which keys its status sentence so each pick's answer is said once; none before a pick. */
  token?: string;
  /** The workspace's file picker, handed in, so this chunk imports nothing of the workspace's. */
  Picker: ComponentType<Parameters<typeof FilePicker>[0]>;
  /** True once, after an item of this kind is added: the button takes focus, also when this code arrives late. */
  focus: boolean;
  /** One picture was chosen in the system's chooser. */
  onPick(file: File): void;
  /** Says a sentence in the status region, by a key the workspace says each once by. */
  onAnnounce(key: string, text: string): void;
};

/**
 * One placed item's picture: a visible label, the sentence about what is wrong, the line naming the picture, a secondary
 * button that opens the system's chooser, and the hint, with PictureField's markup (its own copy; the test checks the two
 * agree), then a notice for a very large picture. The picture itself is never shown, decoded or given an address: it is
 * named by its file name and size. Focus never moves when a read ends.
 */
export function ItemPictureSlot({ words, id, types, item, title, token, Picker, focus, onPick, onAnnounce }: Props) {
  const labelId = `${id}-label`;
  const chosenId = `${id}-chosen`;
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const entry = item.entry;
  const chosen = itemPictureLine(entry);
  const error = entry ? itemPictureSentence(words.acceptsName, entry) : null;
  const notice = itemNotice({ ...item, largeAdvice: words.largeAdvice });
  const inputRef = useRef<HTMLInputElement | null>(null);
  // The add's focus request, carried out once, when the button is first drawn: so a photo added while this code was
  // still loading still moves focus to its button.
  const focused = useRef(false);
  useEffect(() => {
    if (!focus || focused.current) return;
    focused.current = true;
    inputRef.current?.focus();
  }, [focus]);
  // Each answer said once, with the item's name: its line, or its problem; with the shape words when it shaped the box.
  const said = entry && token && entry.status !== 'reading' ? `${title}: ${error ?? chosen}${entry.shaped ? shapedSentence : ''}` : null;
  const saidKey = `${token}:${entry?.status}`;
  useEffect(() => {
    if (said !== null) onAnnounce(saidKey, said);
  }, [said, saidKey, onAnnounce]);
  return (
    <div className={styles.picture}>
      <p id={labelId} className={styles.label}>
        {words.label}
      </p>
      {error ? (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      ) : null}
      {chosen ? (
        <p id={chosenId} className={styles.chosen}>
          {chosen}
        </p>
      ) : null}
      <Picker
        id={id}
        label={entry !== undefined && entry.status !== 'refused' ? words.againLabel : words.pickLabel}
        accepts={[...types]}
        multiple={false}
        look="secondary"
        onFiles={(files) => {
          const first = files[0];
          if (first !== undefined) onPick(first);
        }}
        describedBy={[labelId, chosen ? chosenId : null, error ? errorId : null, hintId]}
        inputRef={inputRef}
      />
      <p id={hintId} className={styles.note}>
        {words.hint}
      </p>
      {notice ? (
        <div className={styles.notice}>
          <p className={styles.heading}>{notice.heading}</p>
          <p>{notice.advice}</p>
        </div>
      ) : null}
    </div>
  );
}

export default ItemPictureSlot;

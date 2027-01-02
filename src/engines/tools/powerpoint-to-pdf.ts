// PowerPoint to PDF (/powerpoint-to-pdf): one .pptx in, one PDF out, a page for each shown slide on the slides' own size
// (add-office-to-pdf, design decision 8). A slide's look comes from four fixed places, the slide, its layout, its
// master and the theme, each read once. Hidden slides and objects, speaker notes, comments, animations and the layout's
// prompts ("Click to add title") are left out; charts, SmartArt and films are left out and named on the page.

import type { DeclaredOutcome, Engine, EngineModule, Inspector } from '../types';
import { cropOf, drawingColour, emu, familyOf, inspectOffice, listNumber, openOffice, paler, plainSigns, reading, signOf, themeOf, isSignFont, type OfficeFile, type Theme } from '../ooxml';
import { PdfWriter, safeLink, type TextStyle } from '../pdf-draw';
import { fillOf, lineOf, outline, paint, wordsBox, type Box, type Fill, type Line } from '../slide-shapes';
import { maxColumns, stack, type Block, type Cell, type Edges, type Inline, type Paragraph, type Row, type Table } from '../text-flow';
import { child, childAt, childrenOf, contentOf, numberOf, sizeOf, under, XmlTooLarge, type XmlNode } from '../xml';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['fflate'], job: ['fflate', 'pdflib'] };
export const outcomes: readonly DeclaredOutcome[] = ['office'];
/** A presentation has no pages to draw before the job. */
export const thumbnails = 'none';

/** The most shapes drawn in one presentation: a layout's are drawn again on each slide that uses it. */
const maxShapes = 1_000_000;

type Turn = (box: Box) => Box;
type Look = Partial<{ bold: boolean; italic: boolean; underline: boolean; strike: boolean; colour: string; size: number; font: string; marked: string; raise: number; capitals: boolean }>;
type ParagraphLook = Partial<{ left: number; first: number; align: string; rtl: boolean; spacing: { percent?: number; points?: number }; before: { percent?: number; points?: number }; after: { percent?: number; points?: number }; bullet: { text?: string; number?: string; start?: number } | 'none'; bulletFont: string; bulletColour: string; bulletSize: number; run: Look }>;

const marked = (value: string | undefined) => value === '1' || value === 'true';
const clean = <T extends object>(look: T): T => Object.fromEntries(Object.entries(look).filter(([, value]) => value !== undefined)) as T;

/** One of the three places a slide's look comes from, its parts found once. */
/** What going through an element of a layout or master again counts for, in letters. */
const readCost = 2;

class Sheet {
  readonly root: XmlNode | undefined;
  readonly tree: XmlNode | undefined;
  private readonly byIndex = new Map<string, XmlNode>();
  private readonly byKind = new Map<string, XmlNode>();
  private whole: number | undefined;
  constructor(
    readonly part: string,
    root: XmlNode | undefined,
  ) {
    this.root = root;
    this.tree = childAt(root, 'cSld', 'spTree');
    for (const node of this.tree?.children ?? []) {
      const place = placeholder(node);
      if (!place) continue;
      if (place.index !== undefined && !this.byIndex.has(place.index)) this.byIndex.set(place.index, node);
      if (!this.byKind.has(place.kind)) this.byKind.set(place.kind, node);
    }
  }
  /** How much there is to read in it, for each slide that uses it. */
  get size(): number {
    return (this.whole ??= sizeOf(this.root));
  }
  /** The placeholder a slide's one takes its look from: by its number on a layout, by its kind on a master. */
  like(place: { kind: string; index?: string | undefined } | undefined): XmlNode | undefined {
    if (!place) return undefined;
    return (place.index !== undefined ? this.byIndex.get(place.index) : undefined) ?? this.byKind.get(place.kind) ?? (place.kind === 'body' || place.kind === 'title' ? undefined : this.byKind.get('body'));
  }
}

const settings = (node: XmlNode) => node.children.find((each) => /^nv\w+Pr$/.test(each.name));
function placeholder(node: XmlNode): { kind: string; index: string | undefined } | undefined {
  const own = childAt(settings(node), 'nvPr', 'ph')?.attributes;
  if (!own) return undefined;
  const kind = own.type ?? 'body';
  return { kind: kind === 'ctrTitle' ? 'title' : kind === 'subTitle' || kind === 'obj' || kind === 'half' ? 'body' : kind, index: own.idx };
}
const isHidden = (node: XmlNode) => marked(child(settings(node), 'cNvPr')?.attributes.hidden);

type Scene = { office: OfficeFile; writer: PdfWriter; theme: Theme; map: ReadonlyMap<string, string>; layout: Sheet; master: Sheet; defaults: XmlNode | undefined; tables: ReadonlyMap<string, XmlNode>; number: number; spend(): void };

function runLook(node: XmlNode | undefined, scene: Scene): Look {
  if (!node) return {};
  const own = node.attributes;
  const fill = fillOf(node, scene);
  const size = numberOf(own.sz);
  const flag = (value: string | undefined) => (value === undefined ? undefined : marked(value));
  const font = child(node, 'latin')?.attributes.typeface ?? child(node, 'sym')?.attributes.typeface;
  const highlight = drawingColour(child(node, 'highlight'), scene.theme, scene.map)?.colour;
  return clean({
    bold: flag(own.b),
    italic: flag(own.i),
    underline: own.u === undefined ? undefined : own.u !== 'none',
    strike: own.strike === undefined ? undefined : own.strike !== 'noStrike',
    colour: fill && fill !== 'none' ? fill.colour : undefined,
    size: size === undefined ? undefined : Math.max(1, Math.min(4000, size / 100)),
    font: font === '+mj-lt' ? scene.theme.major : font === '+mn-lt' ? scene.theme.minor : font,
    marked: highlight,
    raise: own.baseline === undefined ? undefined : (numberOf(own.baseline) ?? 0) / 100_000,
    capitals: own.cap === undefined ? undefined : own.cap === 'all',
  }) as Look;
}

function paragraphLook(node: XmlNode | undefined, scene: Scene): ParagraphLook {
  if (!node) return {};
  const own = node.attributes;
  const space = (name: string) => {
    const each = child(node, name);
    const points = numberOf(child(each, 'spcPts')?.attributes.val);
    const share = child(each, 'spcPct')?.attributes.val;
    const percent = share?.endsWith('%') ? numberOf(share.slice(0, -1)) : numberOf(share) === undefined ? undefined : numberOf(share)! / 1000;
    return points !== undefined ? { points: Math.max(0, Math.min(1584, points / 100)) } : percent !== undefined ? { percent: Math.max(0, Math.min(1320, percent)) } : undefined;
  };
  const sign = child(node, 'buChar')?.attributes.char;
  const counted = child(node, 'buAutoNum')?.attributes;
  return clean({
    left: own.marL === undefined ? undefined : emu(own.marL),
    first: own.indent === undefined ? undefined : emu(own.indent),
    align: own.algn,
    rtl: own.rtl === undefined ? undefined : marked(own.rtl),
    spacing: space('lnSpc'),
    before: space('spcBef'),
    after: space('spcAft'),
    bullet: child(node, 'buNone') ? 'none' : sign !== undefined ? { text: sign.slice(0, 8) } : counted ? { number: counted.type ?? 'arabicPeriod', start: Math.trunc(numberOf(counted.startAt) ?? 1) } : undefined,
    bulletFont: child(node, 'buFont')?.attributes.typeface,
    bulletColour: drawingColour(child(node, 'buClr'), scene.theme, scene.map)?.colour,
    bulletSize: numberOf(child(node, 'buSzPct')?.attributes.val?.replace('%', '')) === undefined ? undefined : numberOf(child(node, 'buSzPct')!.attributes.val!.replace('%', ''))! / (child(node, 'buSzPct')!.attributes.val!.endsWith('%') ? 100 : 100_000),
    run: child(node, 'defRPr') ? runLook(child(node, 'defRPr'), scene) : undefined,
  }) as ParagraphLook;
}

/** Later looks win, and their words' looks are joined, not replaced. */
function joined(looks: readonly ParagraphLook[]): ParagraphLook {
  const out: ParagraphLook = {};
  for (const look of looks) Object.assign(out, look, { run: { ...out.run, ...look.run } });
  return out;
}

const counted = (type: string, value: number): string => {
  const style = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)/.exec(type)?.[1];
  const text = listNumber(value, style === 'alphaLc' ? 'lowerLetter' : style === 'alphaUc' ? 'upperLetter' : style === 'romanLc' ? 'lowerRoman' : style === 'romanUc' ? 'upperRoman' : 'decimal');
  return type.endsWith('ParenBoth') ? `(${text})` : type.endsWith('ParenR') ? `${text})` : type.endsWith('Plain') ? text : `${text}.`;
};

/** A text body's paragraphs as blocks. `lists` are the places its look comes from, the nearest last. */
function blocksOf(body: XmlNode, lists: readonly (XmlNode | undefined)[], scene: Scene, part: string, base: Look, scale = 1, tighter = 0): Paragraph[] {
  const { office, theme } = scene;
  const levels = new Map<number, ParagraphLook>();
  const levelLook = (depth: number) => {
    let look = levels.get(depth);
    if (!look) levels.set(depth, (look = joined([{ run: base }, ...lists.map((list) => paragraphLook(child(list, `lvl${depth + 1}pPr`), scene))])));
    return look;
  };
  const numbers = new Map<number, { type: string; value: number }>();
  const all = childrenOf(body, 'p');
  return all.map((node, index): Paragraph => {
    const own = child(node, 'pPr');
    const level = Math.max(0, Math.min(8, Math.trunc(numberOf(own?.attributes.lvl) ?? 0)));
    const look = joined([levelLook(level), paragraphLook(own, scene)]);
    const style = (run: Look, link?: string): TextStyle => {
      const size = (run.size ?? 18) * scale;
      return { family: familyOf(run.font ?? theme.minor) ?? 'sans', size: run.raise ? size * 0.66 : size, bold: run.bold ?? false, italic: run.italic ?? false, colour: run.colour ?? '000000', ...(run.underline || link ? { underline: true } : {}), ...(run.strike ? { strike: true } : {}), ...(run.marked ? { marked: run.marked } : {}), ...(run.raise ? { rise: size * run.raise } : {}), ...(link ? { link } : {}) };
    };
    const inlines: Inline[] = [];
    let first: TextStyle | undefined;
    for (const each of contentOf(node)) {
      if (each.name === 'br') {
        inlines.push({ kind: 'break' });
        continue;
      }
      if (each.name !== 'r' && each.name !== 'fld') {
        if (each.name === 'm' || each.name === 'oMath') {
          const text = [...under(each)].filter((inner) => inner.name === 't').map((inner) => inner.text).join('');
          if (text) inlines.push({ kind: 'text', text, style: style({ ...look.run, italic: true }) });
        }
        continue;
      }
      const props = child(each, 'rPr');
      const run: Look = { ...look.run, ...runLook(props, scene) };
      const target = office.links(part).get(child(props, 'hlinkClick')?.attributes['r:id'] ?? '');
      const link = target?.external ? safeLink(target.target) : undefined;
      if (link && !fillOf(props, scene)) run.colour = theme.colours.get('hlink') ?? run.colour ?? '0563C1';
      const made = style(run, link);
      first ??= made;
      const text = each.name === 'fld' && each.attributes.type === 'slidenum' ? String(scene.number) : plainSigns(child(each, 't')?.text ?? '', run.font);
      // A line break inside words is a soft return.
      for (const [at, piece] of (run.capitals ? text.toUpperCase() : text).split(/[\v\n]/).entries()) {
        if (at > 0) inlines.push({ kind: 'break' });
        for (const [tab, words] of piece.split('\t').entries()) {
          if (tab > 0) inlines.push({ kind: 'tab', style: made });
          if (words !== '') inlines.push({ kind: 'text', text: words, style: made });
        }
      }
    }
    const shown = inlines.some((inline) => inline.kind === 'text' && inline.text.trim() !== '');
    const end = style({ ...look.run, ...runLook(child(node, 'endParaRPr'), scene) });
    if (inlines.length === 0) inlines.push({ kind: 'text', text: '', style: end });
    const size = (first ?? end).size;
    const room = (space: ParagraphLook['before']) => (!space ? 0 : space.points !== undefined ? space.points * scale : (size * 1.2 * space.percent!) / 100);
    const rtl = look.rtl ?? false;
    const align = { l: 'left', r: 'right', ctr: 'centre', just: 'justify', dist: 'justify' }[look.align ?? ''] ?? (rtl ? 'right' : 'left');
    const [left, hang] = [Math.max(0, look.left ?? 0), look.first ?? 0];
    const spacing = look.spacing;
    const block: Paragraph = {
      kind: 'paragraph',
      inlines,
      left: rtl ? 0 : left,
      right: rtl ? left : 0,
      first: Math.max(-left, hang),
      before: index === 0 ? 0 : room(look.before),
      after: index === all.length - 1 ? 0 : room(look.after),
      align: align as NonNullable<Paragraph['align']>,
      rtl,
      spacing: spacing?.points !== undefined ? { rule: 'exact', value: spacing.points * scale } : { rule: 'times', value: Math.max(0.1, ((spacing?.percent ?? 100) - tighter) / 100) },
      ...(hang < 0 ? { tabs: [{ at: 0, kind: 'left' as const }] } : {}),
    };
    for (const deeper of [...numbers.keys()]) if (deeper > level) numbers.delete(deeper);
    const { bullet } = look;
    if (bullet && bullet !== 'none' && shown) {
      let text = bullet.text ?? '';
      if (bullet.number) {
        const before = numbers.get(level);
        const value = before?.type === bullet.number ? before.value + 1 : (bullet.start ?? 1);
        numbers.set(level, { type: bullet.number, value });
        text = counted(bullet.number, value);
      } else {
        numbers.delete(level);
        if (isSignFont(look.bulletFont)) text = signOf(text);
      }
      const from = first ?? end;
      block.mark = { text, at: Math.max(0, left + Math.min(0, hang)), style: { family: from.family, size: Math.max(1, from.size * Math.max(0.25, Math.min(4, look.bulletSize ?? 1))), bold: bullet.number ? from.bold : false, italic: false, colour: look.bulletColour ?? from.colour } };
      if (hang < 0) block.first = 0;
    } else if (!shown) numbers.delete(level);
    return block;
  });
}

/** Draws a text body in a box, its top, middle or bottom where the nearest setting says. */
function drawText(body: XmlNode, bodies: readonly (XmlNode | undefined)[], lists: readonly (XmlNode | undefined)[], scene: Scene, part: string, base: Look, box: Box): void {
  if (!childrenOf(body, 'p').some((node) => node.children.some((each) => each.name === 'r' || each.name === 'fld' || each.name === 'm'))) return;
  const { writer } = scene;
  const own = [child(body, 'bodyPr'), ...bodies.map((each) => child(each, 'bodyPr'))];
  const said = (name: string) => own.find((each) => each?.attributes[name] !== undefined)?.attributes[name];
  const inset = (name: string, other: number) => (said(name) === undefined ? other : Math.max(0, emu(said(name))));
  const turn = said('vert');
  const [left, top, right, bottom] = [inset('lIns', 7.2), inset('tIns', 3.6), inset('rIns', 7.2), inset('bIns', 3.6)];
  let inner = { x: box.x + left, y: box.y + top, width: box.width - left - right, height: box.height - top - bottom };
  const sideways = turn === 'vert' || turn === 'vert270' || turn === 'eaVert';
  const [cx, cy] = [inner.x + inner.width / 2, inner.y + inner.height / 2];
  if (sideways) inner = { x: cx - inner.height / 2, y: cy - inner.width / 2, width: inner.height, height: inner.width };
  const unwrapped = said('wrap') === 'none';
  const fit = own.map((each) => child(each, 'normAutofit')).find(Boolean);
  const share = (value: string | undefined, other: number) => (value === undefined ? other : (numberOf(value.replace('%', '')) ?? 0) / (value.endsWith('%') ? 1 : 1000));
  let scale = Math.max(0.1, Math.min(1, share(fit?.attributes.fontScale, 100) / 100));
  const tighter = Math.max(0, Math.min(90, share(fit?.attributes.lnSpcReduction, 0)));
  const columns = Math.max(1, Math.min(16, Math.trunc(numberOf(said('numCol')) ?? 1)));
  const width = Math.max(1, unwrapped ? 20_000 : inner.width / columns);
  let made = stack(writer, blocksOf(body, lists, scene, part, base, scale, tighter), width);
  // Our letters can be a little wider than the slide's own font: words set to fit their box are made to fit it, once.
  if (fit && made.height > inner.height * 1.02 && inner.height > 4) {
    scale *= Math.max(0.5, Math.sqrt(inner.height / made.height));
    made = stack(writer, blocksOf(body, lists, scene, part, base, scale, tighter), width);
  }
  const anchor = said('anchor');
  const spare = inner.height - made.height;
  const y = inner.y + (anchor === 'ctr' ? spare / 2 : anchor === 'b' ? spare : 0);
  let x = inner.x;
  if (unwrapped) {
    // One long line about the box's middle or from its edge, as its alignment says.
    const align = blocksOf(body, lists, scene, part, base, scale)[0]?.align;
    x = align === 'centre' ? inner.x + inner.width / 2 - width / 2 : align === 'right' ? inner.x + inner.width - width : inner.x;
  }
  const draw = () => made.draw(x, y);
  if (sideways) writer.turned(cx, cy, turn === 'vert270' ? -90 : 90, false, false, draw);
  else draw();
}

const placed = (node: XmlNode | undefined): { box: Box; degrees: number; flipX: boolean; flipY: boolean } | undefined => {
  const [off, ext] = [child(node, 'off')?.attributes, child(node, 'ext')?.attributes];
  if (!off || !ext) return undefined;
  return { box: { x: emu(off.x), y: emu(off.y), width: Math.max(0, emu(ext.cx)), height: Math.max(0, emu(ext.cy)) }, degrees: ((numberOf(node!.attributes.rot) ?? 0) / 60_000) % 360, flipX: marked(node!.attributes.flipH), flipY: marked(node!.attributes.flipV) };
};

/** Draws a list of shapes. A layout's and master's own placeholders only give others their look. */
async function drawAll(nodes: readonly XmlNode[], sheet: { part: string; slide: boolean }, scene: Scene, turn: Turn, group: Fill | undefined): Promise<void> {
  const { writer, office, theme, map } = scene;
  for (const node of nodes) {
    if (node.name === 'AlternateContent') {
      await drawAll(contentOf({ name: '', attributes: {}, text: '', children: [node] }), sheet, scene, turn, group);
      continue;
    }
    if (!/^(?:sp|pic|cxnSp|grpSp|graphicFrame|contentPart)$/.test(node.name) || isHidden(node)) continue;
    scene.spend();
    const place = placeholder(node);
    if (place && !sheet.slide) continue;
    const like = [scene.layout.like(place), scene.master.like(place)];
    if (node.name === 'grpSp') {
      const own = child(node, 'grpSpPr');
      const form = child(own, 'xfrm');
      const at = placed(form);
      const [from, size] = [child(form, 'chOff')?.attributes, child(form, 'chExt')?.attributes];
      const [wide, tall] = [emu(size?.cx), emu(size?.cy)];
      // A group with no size of its own has nothing to fit to: its shapes keep theirs.
      const inside: Turn = !at ? turn : (box) => {
        const [sx, sy] = [wide > 0 ? at.box.width / wide : 1, tall > 0 ? at.box.height / tall : 1];
        return turn({ x: at.box.x + (box.x - emu(from?.x)) * sx, y: at.box.y + (box.y - emu(from?.y)) * sy, width: box.width * sx, height: box.height * sy });
      };
      const fill = fillOf(own, scene, undefined, group);
      const whole = at && turn(at.box);
      const draw = () => drawAll(node.children, sheet, scene, inside, fill === 'none' ? undefined : (fill ?? group));
      if (whole && (at.degrees || at.flipX || at.flipY)) await writer.turnedLater(whole.x + whole.width / 2, whole.y + whole.height / 2, at.degrees, at.flipX, at.flipY, draw);
      else await draw();
      continue;
    }
    const own = child(node, 'spPr');
    const at = placed(node.name === 'graphicFrame' ? child(node, 'xfrm') : child(own, 'xfrm')) ?? like.map((each) => placed(child(child(each, 'spPr'), 'xfrm'))).find(Boolean);
    if (!at) continue;
    const box = turn(at.box);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    if (node.name === 'graphicFrame') {
      const table = childAt(node, 'graphic', 'graphicData', 'tbl');
      if (table) drawTable(table, scene, sheet.part, box);
      else writer.leftOut += 1;
      continue;
    }
    if (node.name === 'contentPart') {
      writer.leftOut += 1;
      continue;
    }
    const look = child(node, 'style');
    const named = (name: string) => {
      const each = child(look, name);
      const index = numberOf(each?.attributes.idx) ?? 0;
      return each && index > 0 ? drawingColour(each, theme, map) : undefined;
    };
    const line: Line | undefined = lineOf(child(own, 'ln') ?? like.map((each) => child(child(each, 'spPr'), 'ln')).find(Boolean), scene, named('lnRef'));
    if (node.name === 'pic') {
      const fill = child(node, 'blipFill');
      const blip = child(fill, 'blip');
      const picture = await office.picture(writer, sheet.part, blip?.attributes['r:embed']);
      const clear = 1 - (numberOf(child(blip, 'alphaModFix')?.attributes.amt) ?? 100_000) / 100_000;
      const crop = cropOf(fill);
      writer.turned(cx, cy, at.degrees, at.flipX, at.flipY, () => {
        if (picture) writer.seeThrough(clear, () => writer.image(crop ? { ...picture, crop } : picture, box.x, box.y, box.width, box.height));
        if (line) paint(writer, outline(writer, own, box), box, undefined, line);
      });
      continue;
    }
    const fill = fillOf(own, scene, undefined, group) ?? like.map((each) => fillOf(child(each, 'spPr'), scene)).find(Boolean) ?? named('fillRef');
    const inFill = child(own, 'blipFill');
    const picture = inFill ? await office.picture(writer, sheet.part, child(inFill, 'blip')?.attributes['r:embed']) : undefined;
    const geometry = child(own, 'prstGeom') || child(own, 'custGeom') ? own : like.map((each) => child(each, 'spPr')).find((each) => child(each, 'prstGeom') || child(each, 'custGeom'));
    if (node.name === 'cxnSp' || fill || line || picture) {
      writer.turned(cx, cy, at.degrees, at.flipX, at.flipY, () => {
        if (picture) writer.image(picture, box.x, box.y, box.width, box.height);
        paint(writer, outline(writer, geometry, box), box, node.name === 'cxnSp' ? undefined : fill, line);
      });
    }
    const body = child(node, 'txBody');
    if (!body) continue;
    const styles = child(scene.master.root, 'txStyles');
    const style = child(styles, place?.kind === 'title' ? 'titleStyle' : place?.kind === 'body' ? 'bodyStyle' : 'otherStyle');
    const bodies = like.map((each) => child(each, 'txBody'));
    const lists = [...(place ? [] : [scene.defaults]), style, child(bodies[1], 'lstStyle'), child(bodies[0], 'lstStyle'), child(body, 'lstStyle')];
    const reference = child(look, 'fontRef');
    const base: Look = { colour: drawingColour(reference, theme, map)?.colour ?? theme.colours.get(map.get('tx1') ?? 'dk1') ?? '000000' };
    writer.turned(cx, cy, at.degrees, false, false, () => drawText(body, bodies, reference && drawingColour(reference, theme, map) ? withoutColour(lists) : lists, scene, sheet.part, base, wordsBox(child(geometry, 'prstGeom')?.attributes.prst, box)));
  }
}

/** The same lists with no colour of their own in the first two places, which a shape's own style stands above. */
function withoutColour(lists: readonly (XmlNode | undefined)[]): (XmlNode | undefined)[] {
  return lists.map((list, index) => {
    if (!list || index >= 2) return list;
    let plain = colourless.get(list);
    if (!plain) colourless.set(list, (plain = { ...list, children: list.children.filter((step) => /^lvl\d+pPr$/.test(step.name)).map((step) => ({ ...step, children: step.children.map((each) => (each.name === 'defRPr' ? { ...each, children: each.children.filter((inner) => inner.name !== 'solidFill') } : each)) })) }));
    return plain;
  });
}
/** Each list without its colours, made once: every cell of a table asks for the master's. */
const colourless = new WeakMap<XmlNode, XmlNode>();

/** The look Office gives a table with no style of its own in the file: a strong head, and stripes, in one accent. */
const plainTables: Readonly<Record<string, string>> = { '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}': 'accent1', '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}': 'accent2', '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}': 'accent3', '{00A15C55-8517-42AA-B614-E9B94910E393}': 'accent4', '{7DF18680-E054-41AD-8BC1-D1AEF772440D}': 'accent5', '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}': 'accent6' };

function drawTable(table: XmlNode, scene: Scene, part: string, box: Box): void {
  const { theme, map, writer } = scene;
  const own = child(table, 'tblPr');
  const id = child(own, 'tableStyleId')?.text.trim() ?? '';
  const style = scene.tables.get(id);
  const accent = style ? undefined : theme.colours.get(plainTables[id] ?? '');
  const on = (name: string) => marked(own?.attributes[name]);
  const columns = childrenOf(child(table, 'tblGrid'), 'gridCol').slice(0, maxColumns).map((each) => Math.max(0, emu(each.attributes.w)));
  const total = columns.reduce((sum, each) => sum + each, 0);
  if (!(total > 0)) return;
  const wide = columns.map((each) => (each * box.width) / total);
  const rows = childrenOf(table, 'tr');
  const light = (share: number) => (accent ? paler(accent, share) : undefined);
  const made = rows.map((row, index): Row => {
    const head = on('firstRow') && index === 0;
    const last = on('lastRow') && index === rows.length - 1;
    const band = on('bandRow') && !head && !last ? ((index - (on('firstRow') ? 1 : 0)) % 2 === 0 ? 'band1H' : 'band2H') : undefined;
    const cells: Cell[] = [];
    for (const [column, cell] of childrenOf(row, 'tc').slice(0, columns.length).entries()) {
      if (marked(cell.attributes.hMerge) || marked(cell.attributes.vMerge)) continue;
      const settings = child(cell, 'tcPr');
      const span = Math.max(1, Math.min(columns.length - column, Math.trunc(numberOf(cell.attributes.gridSpan) ?? 1)));
      const down = Math.max(1, Math.min(rows.length - index, Math.trunc(numberOf(cell.attributes.rowSpan) ?? 1)));
      const names = ['wholeTbl', ...(band ? [band] : []), ...(on('firstCol') && column === 0 ? ['firstCol'] : []), ...(on('lastCol') && column + span >= columns.length ? ['lastCol'] : []), ...(last ? ['lastRow'] : []), ...(head ? ['firstRow'] : [])];
      const parts = names.map((name) => child(style, name)).filter((each): each is XmlNode => each !== undefined);
      const ownFill = fillOf(settings, scene);
      const styled = parts.map((each) => childAt(each, 'tcStyle', 'fill')).map((each) => fillOf(each, scene)).findLast(Boolean);
      const builtIn = accent ? (head || last || (on('firstCol') && column === 0) ? accent : band === 'band1H' ? light(0.4) : light(0.2)) : undefined;
      const fill = ownFill ?? styled ?? (builtIn ? { colour: builtIn, clear: 0 } : undefined);
      const edges: Edges = {};
      for (const [side, name, inside, outer] of [['left', 'lnL', 'insideV', column === 0], ['right', 'lnR', 'insideV', column + span >= columns.length], ['top', 'lnT', 'insideH', index === 0], ['bottom', 'lnB', 'insideH', index + down >= rows.length]] as const) {
        const given = child(settings, name);
        const found = given ?? parts.map((each) => childAt(each, 'tcStyle', 'tcBdr', outer ? side : inside, 'ln')).findLast(Boolean);
        const line = lineOf(found, scene);
        if (line) edges[side] = { width: line.width, colour: line.colour, ...(line.dashed ? { dashed: true } : {}) };
        else if (!found && accent) edges[side] = { width: 1, colour: 'FFFFFF' };
      }
      const words = parts.map((each) => child(each, 'tcTxStyle')).filter((each): each is XmlNode => each !== undefined);
      const colour = words.map((each) => drawingColour(each, theme, map)?.colour).findLast(Boolean);
      const strong = head || last || (on('firstCol') && column === 0);
      const base: Look = { colour: colour ?? (accent && strong ? 'FFFFFF' : (theme.colours.get(map.get('tx1') ?? 'dk1') ?? '000000')), bold: words.findLast((each) => each.attributes.b)?.attributes.b === 'on' || (accent !== undefined && strong) };
      const body = child(cell, 'txBody');
      const styles = withoutColour([scene.defaults, child(child(scene.master.root, 'txStyles'), 'otherStyle')]);
      const blocks: Block[] = body ? blocksOf(body, [...styles, child(body, 'lstStyle')], scene, part, base) : [];
      const pad = (name: string, other: number) => (settings?.attributes[name] === undefined ? other : Math.max(0, emu(settings.attributes[name])));
      const anchor = settings?.attributes.anchor;
      cells.push({ column, span, rows: down, blocks, edges, pad: { left: pad('marL', 7.2), right: pad('marR', 7.2), top: pad('marT', 3.6), bottom: pad('marB', 3.6) }, across: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top', ...(fill && fill !== 'none' ? { shade: fill.colour } : {}) });
    }
    return { cells, least: Math.max(0, Math.min(5000, emu(row.attributes.h))) };
  });
  const set: Table = { kind: 'table', columns: wide, rows: made };
  stack(writer, [set], box.width).draw(box.x, box.y);
}

async function drawBack(sheets: readonly Sheet[], scene: Scene, width: number, height: number): Promise<void> {
  const { writer, office, theme, map } = scene;
  const box = { x: 0, y: 0, width, height };
  for (const sheet of sheets) {
    const back = childAt(sheet.root, 'cSld', 'bg');
    if (!back) continue;
    const own = child(back, 'bgPr');
    const named = child(back, 'bgRef');
    const fill = own ? fillOf(own, scene) : drawingColour(named, theme, map);
    const picture = child(own, 'blipFill');
    if (picture) {
      const made = await office.picture(writer, sheet.part, child(picture, 'blip')?.attributes['r:embed']);
      const crop = cropOf(picture);
      if (made) writer.image(crop ? { ...made, crop } : made, 0, 0, width, height);
    } else if (fill && fill !== 'none') paint(writer, [{ steps: [[0, 0], [width, 0], [width, height], [0, height]], closed: true }], box, fill, undefined);
    return;
  }
}

export function makeRun(most?: number): Engine<Record<string, unknown>> {
  return (files, _options, onProgress, tools) =>
    reading(async () => {
      const file = files[0];
      if (!file || files.length !== 1) throw new Error('This tool takes one file.');
      onProgress({ stage: 'reading', unit: 'file', done: 0, total: 1 });
      const office = await openOffice(file, tools);
      if (office?.kind !== 'powerpoint') throw new Error('The file is not a presentation.');
      const { main } = office;
      const show = office.tree(main);
      const size = child(show, 'sldSz')?.attributes;
      const side = (value: string | undefined, other: number) => Math.max(72, Math.min(14_400, value === undefined ? other : emu(value)));
      const [width, height] = [side(size?.cx, 720), side(size?.cy, 540)];
      const tablesPart = office.linked(main, 'tableStyles');
      const tables = new Map(childrenOf(tablesPart ? office.tree(tablesPart) : undefined, 'tblStyle').map((each) => [each.attributes.styleId ?? '', each]));
      const writer = await PdfWriter.open(tools, file.length, most);
      const sheets = new Map<string, Sheet>();
      const sheetAt = (part: string | undefined) => {
        const key = part ?? '';
        let sheet = sheets.get(key);
        if (!sheet) sheets.set(key, (sheet = new Sheet(key, part === undefined ? undefined : office.tree(part))));
        return sheet;
      };
      const themes = new Map<string, Theme>();
      let shapes = 0;
      const slides = childrenOf(child(show, 'sldIdLst'), 'sldId');
      const first = Math.trunc(numberOf(show?.attributes.firstSlideNum) ?? 1);
      for (const [index, entry] of slides.entries()) {
        onProgress({ stage: 'writing', percent: Math.min(95, Math.round((index / slides.length) * 95)) });
        const link = office.links(main).get(entry.attributes['r:id'] ?? '');
        if (!link || link.external || link.kind !== 'slide') continue;
        const slide = new Sheet(link.target, office.tree(link.target));
        if (!slide.root || slide.root.attributes.show === '0' || slide.root.attributes.show === 'false') continue;
        const layout = sheetAt(office.linked(link.target, 'slideLayout'));
        const master = sheetAt(layout.part ? office.linked(layout.part, 'slideMaster') : undefined);
        const themePart = master.part ? office.linked(master.part, 'theme') : undefined;
        let theme = themes.get(themePart ?? '');
        if (!theme) themes.set(themePart ?? '', (theme = themeOf(themePart ? office.tree(themePart) : undefined)));
        const over = childAt(slide.root, 'clrMapOvr', 'overrideClrMapping') ?? childAt(layout.root, 'clrMapOvr', 'overrideClrMapping') ?? child(master.root, 'clrMap');
        const scene: Scene = {
          office,
          writer,
          theme,
          map: new Map(Object.entries(over?.attributes ?? {})),
          layout,
          master,
          defaults: child(show, 'defaultTextStyle'),
          tables,
          number: first + index,
          spend: () => {
            if (++shapes > maxShapes) throw new XmlTooLarge();
          },
        };
        // Both are gone through again for every slide, shown or not.
        writer.charge((layout.size + master.size) * readCost);
        writer.page(width, height);
        await drawBack([slide, layout, master], scene, width, height);
        const same: Turn = (box) => box;
        const shows = (sheet: Sheet) => sheet.root?.attributes.showMasterSp !== '0' && sheet.root?.attributes.showMasterSp !== 'false';
        if (shows(slide)) {
          if (shows(layout)) await drawAll(master.tree?.children ?? [], { part: master.part, slide: false }, scene, same, undefined);
          await drawAll(layout.tree?.children ?? [], { part: layout.part, slide: false }, scene, same, undefined);
        }
        await drawAll(slide.tree?.children ?? [], { part: slide.part, slide: true }, scene, same, undefined);
      }
      if (writer.pages === 0) return [];
      const bytes = await writer.save();
      onProgress({ stage: 'writing', percent: 100 });
      return [bytes];
    });
}

export const run: Engine<Record<string, unknown>> = makeRun();
export const inspect: Inspector = (file, _password, tools) => inspectOffice(file, 'powerpoint', tools);

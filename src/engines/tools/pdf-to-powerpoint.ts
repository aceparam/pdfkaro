// PDF to PowerPoint: one PDF in, one .pptx out, a slide a page (add-pdf-to-office, design decision 7). A page's drawings
// and pictures are one picture behind the slide, drawn without the page's words; the words stand on it in text boxes
// where they were, so they can be edited. A page whose letters PDF.js cannot read, or whose letters cut out a picture,
// keeps its words in the picture. Invisible words under a scan are left out: the picture shows them already.

import { inspectPdf } from '../inspect';
import { OfficeFile, relations, safe, whole } from '../office-write';
import { bullet, layoutOf, textOf, type Line, type Paragraph, type Run } from '../page-layout';
import { eachPage, pageStep, passwordAt } from '../page-text';
import { PartsBudget, readParts, withoutWords } from '../page-parts';
import { inkPixels, maxImagePixels, type JpegCanvasMaker } from '../thumbnail';
import type { Engine, EngineModule, Inspector } from '../types';
import type { Fflate } from '../zlib';
import { OutputTooLarge } from '../../widget/zip-limits';

/** What this tool's reading and its job load, before any file is read: chosen by tool, never by a file (types.ts). */
export const loads: EngineModule['loads'] = { read: ['qpdf'], job: ['qpdf', 'fflate', 'pdfjs'] };

type Options = { passwords?: unknown };

/** The most slides one file is given, and the most pixels all its pictures are drawn at. */
export const limits = { slides: 1_000, pixels: 2_000_000_000 };
/** Pictures are drawn at 150 pixels to the inch. */
const pictureScale = 150 / 72;

const emu = (points: number, least = 0) => whole(points * 12_700, least, 51_206_400);
const spaces = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
const kind = (name: string) => `application/vnd.openxmlformats-officedocument.presentationml.${name}+xml`;
const group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';

/** How a page sits on a slide: every slide is the first page's size, and a page of another is fitted in its middle. */
type Fit = { scale: number; x: number; y: number };
type Place = { x: number; y: number; width: number; height: number; turn?: number };

/** One slide's shapes. */
class Slide {
  private readonly shapes: string[] = [];
  constructor(private readonly fit: Fit) {}
  private at({ x, y, width, height, turn }: Place): string {
    const { scale } = this.fit;
    return `<a:xfrm${turn ? ` rot="${whole(turn * 60_000)}"` : ''}><a:off x="${emu(this.fit.x + x * scale, -51_206_400)}" y="${emu(this.fit.y + y * scale, -51_206_400)}"/><a:ext cx="${emu(Math.max(1, width * scale))}" cy="${emu(Math.max(1, height * scale))}"/></a:xfrm>`;
  }
  picture(width: number, height: number): void {
    const id = this.shapes.length + 2;
    this.shapes.push(`<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Page picture" descr=""/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${this.at({ x: 0, y: 0, width, height })}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`);
  }
  private run(run: Run): string {
    const size = whole(run.size * this.fit.scale * 100, 100, 400_000);
    const tag = `<a:rPr lang="en-US" sz="${size}"${run.bold ? ' b="1"' : ''}${run.italic ? ' i="1"' : ''}${run.underline ? ' u="sng"' : ''}${run.strike ? ' strike="sngStrike"' : ''}${run.up ? ` baseline="${run.up === 'up' ? 30_000 : -25_000}"` : ''} dirty="0"><a:solidFill><a:srgbClr val="${run.colour}"/></a:solidFill>${['latin', 'ea', 'cs'].map((each) => `<a:${each} typeface="${safe(run.font)}"/>`).join('')}</a:rPr>`;
    // DrawingML keeps a tab as the character itself.
    return `<a:r>${tag}<a:t>${run.text.split('\t').map(safe).join('\t')}</a:t></a:r>`;
  }
  /** A text box: `pitch` is the distance between its lines when it has several. */
  words(runs: readonly Run[], place: Place, { align = 'l', pitch, hang, rtl }: { align?: 'l' | 'r' | 'ctr' | 'just'; pitch?: number; hang?: number; rtl?: boolean } = {}): void {
    if (!runs.some((run) => /\S/.test(run.text))) return;
    const id = this.shapes.length + 2;
    const line = pitch ? `<a:lnSpc><a:spcPts val="${whole(pitch * this.fit.scale * 100, 0, 158_400)}"/></a:lnSpc>` : '';
    const indent = hang ? ` marL="${emu(hang * this.fit.scale)}" indent="${-emu(hang * this.fit.scale)}"` : '';
    this.shapes.push(
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Text ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${this.at(place)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="${pitch ? 'square' : 'none'}" lIns="0" tIns="0" rIns="0" bIns="0" rtlCol="0"><a:noAutofit/></a:bodyPr><a:lstStyle/><a:p><a:pPr${indent} algn="${align}"${rtl ? ' rtl="1"' : ''}>${line}<a:spcBef><a:spcPts val="0"/></a:spcBef><a:buNone/></a:pPr>${runs.map((run) => this.run(run)).join('')}</a:p></p:txBody></p:sp>`,
    );
  }
  paragraph(item: Paragraph): void {
    const text = textOf(item);
    const listed = item.tabs.length === 1 && bullet.test(text.replace('\t', ' '));
    if (item.lines === 1 && item.tabs.length > 0 && !listed) {
      this.line(item.own[0]!);
      return;
    }
    if (item.lines === 1 && !listed) {
      this.single(item.runs, item.x + item.first, item.right, item.own[0]!.y, item.size, item.align === 'centre' ? 'ctr' : item.align === 'right' || item.rtl ? 'r' : 'l', item.rtl);
      return;
    }
    const x = Math.min(item.x, item.x + item.first);
    // A little more room than the words took, as another font's letters can be wider.
    const room = (item.right - x) * 0.03 + 2;
    const pitch = item.lines > 1 ? item.pitch : item.size * 1.2;
    const hang = listed ? item.tabs[0]!.at - x : item.first < -1 ? -item.first : 0;
    this.words(item.runs, { x: item.align === 'centre' ? x - room / 2 : x, y: item.own[0]!.y - pitch * 0.8, width: item.right - x + room, height: pitch * item.lines }, { align: item.align === 'centre' ? 'ctr' : item.align === 'justify' ? 'just' : item.align === 'right' || item.rtl ? 'r' : 'l', pitch, hang, rtl: item.rtl });
  }
  private single(runs: readonly Run[], x: number, right: number, y: number, size: number, align: 'l' | 'r' | 'ctr', rtl = false): void {
    this.words(runs, { x, y: y - size * 0.93, width: right - x, height: size * 1.2 }, { align, rtl });
  }
  /** A line on its own, each piece after a tab in a box of its own. */
  line(line: Line): void {
    const parts: Run[][] = [[]];
    for (const run of line.runs) for (const [place, text] of run.text.split('\t').entries()) {
      if (place > 0) parts.push([]);
      if (text !== '') parts.at(-1)!.push({ ...run, text });
    }
    for (const [index, runs] of parts.entries()) {
      const tab = index === 0 ? { at: line.x, kind: 'left' as const } : (line.tabs[index - 1] ?? { at: line.x, kind: 'left' as const });
      const wide = runs.reduce((sum, run) => sum + run.text.length * run.size * 0.5, 0);
      const x = tab.kind === 'left' ? tab.at : tab.kind === 'right' ? tab.at - wide : tab.at - wide / 2;
      this.single(runs, x, x + wide, line.y, line.size, tab.kind === 'left' ? 'l' : tab.kind === 'right' ? 'r' : 'ctr', line.rtl);
    }
  }
  /** Words that do not run straight across: the box is turned about its middle. */
  turned(line: Line, turn: number): void {
    const [width, height] = [Math.max(line.right - line.x, 1), line.size * 1.2];
    const angle = (turn * Math.PI) / 180;
    const [along, across] = [line.x + width / 2, line.y - line.size * 0.93 + height / 2];
    const [x, y] = [along * Math.cos(angle) - across * Math.sin(angle), along * Math.sin(angle) + across * Math.cos(angle)];
    this.words(line.runs, { x: x - width / 2, y: y - height / 2, width, height, turn });
  }
  xml(): string {
    return `<p:sld ${spaces}><p:cSld><p:spTree>${group}${this.shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
  }
}

/** The parts every presentation must have: a theme, one master and one empty layout. */
function frame(file: OfficeFile): void {
  const colours = { dk1: '000000', lt1: 'FFFFFF', dk2: '1F2933', lt2: 'F4F5F7', accent1: '1A7F5A', accent2: '2F6FB0', accent3: 'B0562F', accent4: '7A5AA8', accent5: '8A7A1F', accent6: '5B6170', hlink: '0B4FA8', folHlink: '6B3FA0' };
  const fill = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const line = `<a:ln w="9525">${fill}</a:ln>`;
  const effect = '<a:effectStyle><a:effectLst/></a:effectStyle>';
  const font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
  file.put(
    'ppt/theme/theme1.xml',
    `<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Plain"><a:themeElements><a:clrScheme name="Plain">${Object.entries(colours).map(([name, value]) => `<a:${name}><a:srgbClr val="${value}"/></a:${name}>`).join('')}</a:clrScheme><a:fontScheme name="Plain"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Plain"><a:fillStyleLst>${fill.repeat(3)}</a:fillStyleLst><a:lnStyleLst>${line.repeat(3)}</a:lnStyleLst><a:effectStyleLst>${effect.repeat(3)}</a:effectStyleLst><a:bgFillStyleLst>${fill.repeat(3)}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`,
    'application/vnd.openxmlformats-officedocument.theme+xml',
  );
  const map = '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>';
  const styles = ['titleStyle', 'bodyStyle', 'otherStyle'].map((name) => `<p:${name}><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:${name}>`).join('');
  file.put(
    'ppt/slideMasters/slideMaster1.xml',
    `<p:sldMaster ${spaces}><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree>${group}</p:spTree></p:cSld>${map}<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles>${styles}</p:txStyles></p:sldMaster>`,
    kind('slideMaster'),
  );
  file.put('ppt/slideMasters/_rels/slideMaster1.xml.rels', relations([{ id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }, { id: 'rId2', type: 'theme', target: '../theme/theme1.xml' }]));
  file.put('ppt/slideLayouts/slideLayout1.xml', `<p:sldLayout ${spaces} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>${group}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`, kind('slideLayout'));
  file.put('ppt/slideLayouts/_rels/slideLayout1.xml.rels', relations([{ id: 'rId1', type: 'slideMaster', target: '../slideMasters/slideMaster1.xml' }]));
}

/** The engine, with the limits given; tests pass small ones. */
export function makeRun(most: Partial<typeof limits> = {}): Engine<Options> {
  const held = { ...limits, ...most };
  return async (files, options, onProgress, tools) => {
    const file = files[0];
    if (!file || files.length !== 1) throw new Error('This tool takes one file.');
    const budget = new PartsBudget();
    const show = new OfficeFile((await tools.fflate!()) as Fflate);
    const canvases = (await tools.canvas!()) as JpegCanvasMaker;
    let pixels = 0;
    let slides = 0;
    let size: { width: number; height: number } | undefined;
    await eachPage(
      file,
      passwordAt(options),
      tools,
      async (doc, page, pages) => {
        if (pages > held.slides) throw new OutputTooLarge();
        onProgress(pageStep(page, pages));
        const parts = await readParts(doc, page, budget);
        // PowerPoint's slides are from 1 to 56 inches a side.
        const within = (points: number) => Math.min(56 * 72, Math.max(72, points));
        size ??= { width: within(parts.width), height: within(parts.height) };
        const scale = Math.min(size.width / parts.width, size.height / parts.height);
        const slide = new Slide({ scale, x: (size.width - parts.width * scale) / 2, y: (size.height - parts.height * scale) / 2 });
        const seen = parts.words.filter((word) => !word.unseen && !word.note);
        const layout = layoutOf({ ...parts, words: seen }, true);
        const inPicture = layout.unreadable || parts.cuts;
        pixels += Math.min(maxImagePixels, parts.width * parts.height * pictureScale ** 2);
        if (pixels > held.pixels) throw new OutputTooLarge();
        const picture = await doc.paint(page, { scale: pictureScale, maxPixels: maxImagePixels, ...(inPicture ? {} : { keep: withoutWords() }) }, async (drawn, { width, height }) => {
          // A page with nothing but words needs no picture behind it.
          if (!inkPixels(width, height, (x, y, w, h) => canvases.pixels!(drawn.canvas, x, y, w, h))) return undefined;
          return canvases.jpeg(drawn.canvas, 0.88);
        });
        slides++;
        const links = [{ id: 'rId1', type: 'slideLayout', target: '../slideLayouts/slideLayout1.xml' }];
        if (picture) {
          show.picture(`ppt/media/image${slides}.jpg`, picture);
          links.push({ id: 'rId2', type: 'image', target: `../media/image${slides}.jpg` });
          slide.picture(parts.width, parts.height);
        }
        if (!inPicture) {
          for (const item of layout.items) {
            if (item.kind === 'paragraph') slide.paragraph(item);
            else if (item.kind === 'table') for (const cell of item.cells) for (const line of cell.lines) slide.line(line);
          }
          for (const { line, turn } of layout.turned) slide.turned(line, turn);
        }
        show.put(`ppt/slides/slide${slides}.xml`, slide.xml(), kind('slide'));
        show.put(`ppt/slides/_rels/slide${slides}.xml.rels`, relations(links));
      },
      { fonts: { fontExtraProperties: true } },
    );
    frame(show);
    const list = Array.from({ length: slides }, (_, index) => index + 1);
    show.put(
      'ppt/presentation.xml',
      `<p:presentation ${spaces}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${list.map((each) => `<p:sldId id="${255 + each}" r:id="rId${each + 2}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${emu(size!.width)}" cy="${emu(size!.height)}"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>`,
    );
    show.put(
      'ppt/_rels/presentation.xml.rels',
      relations([{ id: 'rId1', type: 'slideMaster', target: 'slideMasters/slideMaster1.xml' }, { id: 'rId2', type: 'theme', target: 'theme/theme1.xml' }, ...list.map((each) => ({ id: `rId${each + 2}`, type: 'slide', target: `slides/slide${each}.xml` }))]),
    );
    return [show.finish('ppt/presentation.xml', kind('presentation.main'))];
  };
}

export const run: Engine<Options> = makeRun();
export const inspect: Inspector = inspectPdf;

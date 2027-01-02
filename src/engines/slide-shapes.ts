// The outlines and fills of a presentation's shapes (add-office-to-pdf, design decision 8): the common preset shapes,
// shapes drawn point by point, plain and graded fills, and lines. A shape of a kind not listed here is drawn as its box.

import { drawingColour, emu, type Theme } from './ooxml';
import type { PdfWriter } from './pdf-draw';
import { child, childrenOf, few, numberOf, XmlTooLarge, type XmlNode } from './xml';

export type Box = { x: number; y: number; width: number; height: number };
export type Path = { steps: number[][]; closed: boolean };
/** Most points in one drawn shape. */
const maxPoints = 50_000;
/** What a step of an outline counts for, in letters. */
const stepCost = 4;

const round = 0.5523;
function ellipse({ x, y, width, height }: Box): number[][] {
  const [rx, ry, cx, cy] = [width / 2, height / 2, x + width / 2, y + height / 2];
  const [kx, ky] = [rx * round, ry * round];
  return [[cx - rx, cy], [cx - rx, cy - ky, cx - kx, cy - ry, cx, cy - ry], [cx + kx, cy - ry, cx + rx, cy - ky, cx + rx, cy], [cx + rx, cy + ky, cx + kx, cy + ry, cx, cy + ry], [cx - kx, cy + ry, cx - rx, cy + ky, cx - rx, cy]];
}
function rounded({ x, y, width, height }: Box, r: number, corners = [true, true, true, true]): number[][] {
  const k = r * (1 - round);
  const [a, b, c, d] = corners.map((each) => (each ? r : 0)) as [number, number, number, number];
  const at = (each: number) => (each ? k : 0);
  return [
    [x + a, y], [x + width - b, y], [x + width - at(b), y, x + width, y + at(b), x + width, y + b],
    [x + width, y + height - c], [x + width, y + height - at(c), x + width - at(c), y + height, x + width - c, y + height],
    [x + d, y + height], [x + at(d), y + height, x, y + height - at(d), x, y + height - d],
    [x, y + a], [x, y + at(a), x + at(a), y, x + a, y],
  ];
}

/** Corners as shares of the box. */
const corners: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  triangle: [[0.5, 0], [1, 1], [0, 1]],
  rtTriangle: [[0, 0], [1, 1], [0, 1]],
  diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  flowChartDecision: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]],
  pentagon: [[0.5, 0], [1, 0.38], [0.81, 1], [0.19, 1], [0, 0.38]],
  flowChartInputOutput: [[0.2, 0], [1, 0], [0.8, 1], [0, 1]],
  star5: [[0.5, 0], [0.62, 0.38], [1, 0.38], [0.69, 0.62], [0.81, 1], [0.5, 0.76], [0.19, 1], [0.31, 0.62], [0, 0.38], [0.38, 0.38]],
  star4: [[0.5, 0], [0.63, 0.37], [1, 0.5], [0.63, 0.63], [0.5, 1], [0.37, 0.63], [0, 0.5], [0.37, 0.37]],
};

/** The outline of a shape in its box, from its `prstGeom` or `custGeom`. */
export function outline(writer: PdfWriter, properties: XmlNode | undefined, box: Box): Path[] {
  const { x, y, width, height } = box;
  const own = child(properties, 'custGeom');
  if (own) return drawn(writer, own, box);
  const preset = child(properties, 'prstGeom');
  const name = preset?.attributes.prst ?? 'rect';
  const guides = few(child(preset, 'avLst')).filter((each) => each.name === 'gd');
  const guide = (names: string[], other: number) => {
    const found = guides.find((each) => names.includes(each.attributes.name ?? ''))?.attributes.fmla;
    return Math.max(0, Math.min(1, (numberOf(found?.replace(/^val /, '')) ?? other) / 100_000));
  };
  const short = Math.min(width, height);
  const closed = (steps: number[][]): Path[] => [{ steps, closed: true }];
  const points = (list: readonly (readonly [number, number])[]) => closed(list.map(([px, py]) => [x + px * width, y + py * height]));
  switch (name) {
    case 'line':
    case 'straightConnector1':
      return [{ steps: [[x, y], [x + width, y + height]], closed: false }];
    case 'bentConnector2':
      return [{ steps: [[x, y], [x + width, y], [x + width, y + height]], closed: false }];
    case 'bentConnector3':
    case 'curvedConnector3': {
      const middle = x + width * guide(['adj1'], 50_000);
      return [{ steps: name === 'bentConnector3' ? [[x, y], [middle, y], [middle, y + height], [x + width, y + height]] : [[x, y], [middle, y, middle, y + height, x + width, y + height]], closed: false }];
    }
    case 'ellipse':
    case 'flowChartConnector':
      return closed(ellipse(box));
    case 'donut': {
      const ring = short * Math.min(0.5, guide(['adj'], 25_000));
      // The hole is walked the other way, so it stays open.
      const inner = ellipse({ x: x + ring, y: y + ring, width: width - 2 * ring, height: height - 2 * ring });
      return [...closed(ellipse(box)), { steps: back(inner), closed: true }];
    }
    case 'roundRect':
    case 'flowChartAlternateProcess':
      return closed(rounded(box, short * Math.min(0.5, guide(['adj'], 16_667))));
    case 'flowChartTerminator':
      return closed(rounded(box, short / 2));
    case 'round1Rect':
      return closed(rounded(box, short * Math.min(0.5, guide(['adj'], 16_667)), [false, true, false, false]));
    case 'round2SameRect':
      return closed(rounded(box, short * Math.min(0.5, guide(['adj1'], 16_667)), [true, true, false, false]));
    case 'parallelogram': {
      const slant = short * guide(['adj'], 25_000);
      return closed([[x + slant, y], [x + width, y], [x + width - slant, y + height], [x, y + height]]);
    }
    case 'trapezoid': {
      const slant = Math.min(width / 2, short * guide(['adj'], 25_000));
      return closed([[x + slant, y], [x + width - slant, y], [x + width, y + height], [x, y + height]]);
    }
    case 'hexagon': {
      const slant = Math.min(width / 2, short * guide(['adj'], 25_000));
      return closed([[x + slant, y], [x + width - slant, y], [x + width, y + height / 2], [x + width - slant, y + height], [x + slant, y + height], [x, y + height / 2]]);
    }
    case 'octagon': {
      const cut = short * Math.min(0.5, guide(['adj'], 29_289));
      return closed([[x + cut, y], [x + width - cut, y], [x + width, y + cut], [x + width, y + height - cut], [x + width - cut, y + height], [x + cut, y + height], [x, y + height - cut], [x, y + cut]]);
    }
    case 'homePlate': {
      const tip = Math.min(width, short * guide(['adj'], 50_000));
      return closed([[x, y], [x + width - tip, y], [x + width, y + height / 2], [x + width - tip, y + height], [x, y + height]]);
    }
    case 'chevron': {
      const tip = Math.min(width, short * guide(['adj'], 50_000));
      return closed([[x, y], [x + width - tip, y], [x + width, y + height / 2], [x + width - tip, y + height], [x, y + height], [x + tip, y + height / 2]]);
    }
    case 'rightArrow':
    case 'leftArrow':
    case 'leftRightArrow': {
      const tip = Math.min(name === 'leftRightArrow' ? width / 2 : width, short * guide(['adj2'], 50_000));
      const shaft = (height * (1 - guide(['adj1'], 50_000))) / 2;
      const right = [[x + width - tip, y + shaft], [x + width - tip, y], [x + width, y + height / 2], [x + width - tip, y + height], [x + width - tip, y + height - shaft]];
      const left = [[x + tip, y + height - shaft], [x + tip, y + height], [x, y + height / 2], [x + tip, y], [x + tip, y + shaft]];
      return closed([...(name === 'leftArrow' ? [[x + width, y + shaft], [x + width, y + height - shaft]] : right), ...(name === 'rightArrow' ? [[x, y + height - shaft], [x, y + shaft]] : left)]);
    }
    case 'downArrow':
    case 'upArrow': {
      const tip = Math.min(height, short * guide(['adj2'], 50_000));
      const shaft = (width * (1 - guide(['adj1'], 50_000))) / 2;
      return closed(name === 'downArrow'
        ? [[x + shaft, y], [x + width - shaft, y], [x + width - shaft, y + height - tip], [x + width, y + height - tip], [x + width / 2, y + height], [x, y + height - tip], [x + shaft, y + height - tip]]
        : [[x + shaft, y + height], [x + width - shaft, y + height], [x + width - shaft, y + tip], [x + width, y + tip], [x + width / 2, y], [x, y + tip], [x + shaft, y + tip]]);
    }
    case 'plus':
    case 'mathPlus': {
      const arm = short * Math.min(0.5, guide(['adj'], 25_000));
      return closed([[x + arm, y], [x + width - arm, y], [x + width - arm, y + arm], [x + width, y + arm], [x + width, y + height - arm], [x + width - arm, y + height - arm], [x + width - arm, y + height], [x + arm, y + height], [x + arm, y + height - arm], [x, y + height - arm], [x, y + arm], [x + arm, y + arm]]);
    }
    case 'wedgeRectCallout':
    case 'wedgeRoundRectCallout':
      return closed(name === 'wedgeRectCallout' ? [[x, y], [x + width, y], [x + width, y + height], [x, y + height]] : rounded(box, short / 6));
    case 'leftBracket':
    case 'rightBracket':
    case 'leftBrace':
    case 'rightBrace': {
      const [edge, side] = name.startsWith('left') ? [x + width, x] : [x, x + width];
      return [{ steps: [[edge, y], [side, y], [side, y + height], [edge, y + height]], closed: false }];
    }
    default:
      return Object.hasOwn(corners, name) ? points(corners[name]!) : points([[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
}

/** How much of each side of a shape its words keep clear of: left, top, right, bottom, as shares. */
const clear: Readonly<Record<string, readonly [number, number, number, number]>> = {
  ellipse: [0.146, 0.146, 0.146, 0.146], flowChartConnector: [0.146, 0.146, 0.146, 0.146], donut: [0.146, 0.146, 0.146, 0.146],
  triangle: [0.25, 0.5, 0.25, 0], rtTriangle: [0.08, 0.58, 0.42, 0.08], diamond: [0.25, 0.25, 0.25, 0.25], flowChartDecision: [0.25, 0.25, 0.25, 0.25],
  pentagon: [0.19, 0.19, 0.19, 0], star5: [0.31, 0.38, 0.31, 0.24], star4: [0.37, 0.37, 0.37, 0.37], hexagon: [0.12, 0.12, 0.12, 0.12], octagon: [0.1, 0.1, 0.1, 0.1],
  rightArrow: [0, 0.25, 0.15, 0.25], leftArrow: [0.15, 0.25, 0, 0.25], leftRightArrow: [0.15, 0.25, 0.15, 0.25], upArrow: [0.25, 0.15, 0.25, 0], downArrow: [0.25, 0, 0.25, 0.15],
  parallelogram: [0.13, 0.05, 0.13, 0.05], trapezoid: [0.15, 0.2, 0.15, 0], plus: [0, 0.25, 0, 0.25],
};
export function wordsBox(name: string | undefined, box: Box): Box {
  if (name === 'chevron' || name === 'homePlate') {
    const tip = Math.min(box.width, box.height) / 2;
    const left = name === 'chevron' ? Math.min(box.width / 3, tip) : 0;
    return { ...box, x: box.x + left, width: Math.max(1, box.width - left - Math.min(box.width / 3, name === 'chevron' ? tip : tip / 2)) };
  }
  if (!name || !Object.hasOwn(clear, name)) return box;
  const [left, top, right, bottom] = clear[name]!;
  return { x: box.x + left * box.width, y: box.y + top * box.height, width: box.width * (1 - left - right), height: box.height * (1 - top - bottom) };
}

/** A path walked backwards. */
function back(steps: number[][]): number[][] {
  const out: number[][] = [steps.at(-1)!.slice(-2)];
  for (let at = steps.length - 1; at > 0; at--) {
    const step = steps[at]!;
    const to = steps[at - 1]!.slice(-2);
    out.push(step.length === 6 ? [step[2]!, step[3]!, step[0]!, step[1]!, ...to] : to);
  }
  return out;
}

function drawn(writer: PdfWriter, own: XmlNode, { x, y, width, height }: Box): Path[] {
  const paths: Path[] = [];
  let points = 0;
  const list = child(own, 'pathLst');
  // Every shape that takes this outline from its layout draws it again.
  writer.charge(list?.children.length ?? 0);
  for (const path of childrenOf(list, 'path')) {
    writer.charge(path.children.length * stepCost);
    const [wide, tall] = [numberOf(path.attributes.w) || 0, numberOf(path.attributes.h) || 0];
    const [sx, sy] = [wide > 0 ? width / wide : 1 / 12_700, tall > 0 ? height / tall : 1 / 12_700];
    let now: Path | undefined;
    for (const step of path.children) {
      if (++points > maxPoints) throw new XmlTooLarge();
      // Places written as formulas are not worked out: the shape keeps the points it gives as numbers.
      const places = few(step).filter((each) => each.name === 'pt').map((each) => [x + (numberOf(each.attributes.x) ?? 0) * sx, y + (numberOf(each.attributes.y) ?? 0) * sy] as const);
      const last = now?.steps.at(-1)?.slice(-2) as [number, number] | undefined;
      if (step.name === 'moveTo' && places[0]) paths.push((now = { steps: [[...places[0]]], closed: false }));
      else if (!now || !last) continue;
      else if (step.name === 'lnTo' && places[0]) now.steps.push([...places[0]]);
      else if (step.name === 'cubicBezTo' && places.length >= 3) now.steps.push([...places[0]!, ...places[1]!, ...places[2]!]);
      else if (step.name === 'quadBezTo' && places.length >= 2) {
        const [middle, end] = places as [readonly [number, number], readonly [number, number]];
        now.steps.push([last[0] + ((middle[0] - last[0]) * 2) / 3, last[1] + ((middle[1] - last[1]) * 2) / 3, end[0] + ((middle[0] - end[0]) * 2) / 3, end[1] + ((middle[1] - end[1]) * 2) / 3, ...end]);
      } else if (step.name === 'arcTo') {
        const at = (name: string) => numberOf(step.attributes[name]) ?? 0;
        const [rx, ry] = [at('wR') * sx, at('hR') * sy];
        const start = (at('stAng') / 60_000) * (Math.PI / 180);
        const sweep = Math.max(-2 * Math.PI, Math.min(2 * Math.PI, (at('swAng') / 60_000) * (Math.PI / 180)));
        const [cx, cy] = [last[0] - rx * Math.cos(start), last[1] - ry * Math.sin(start)];
        const turns = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2)));
        const part = sweep / turns;
        const k = (4 / 3) * Math.tan(part / 4);
        for (let turn = 0; turn < turns; turn++) {
          const [a, b] = [start + turn * part, start + (turn + 1) * part];
          now.steps.push([cx + rx * (Math.cos(a) - k * Math.sin(a)), cy + ry * (Math.sin(a) + k * Math.cos(a)), cx + rx * (Math.cos(b) + k * Math.sin(b)), cy + ry * (Math.sin(b) - k * Math.cos(b)), cx + rx * Math.cos(b), cy + ry * Math.sin(b)]);
        }
      } else if (step.name === 'close') now.closed = true;
    }
  }
  return paths;
}

export type Fill = { colour: string; clear: number; to?: string; down?: boolean };
type Colours = { theme: Theme; map: ReadonlyMap<string, string> };

/** What a shape or page is filled with: nothing for no fill or a picture, which its own code draws. */
export function fillOf(holder: XmlNode | undefined, colours: Colours, own?: string, group?: Fill): Fill | 'none' | undefined {
  for (const each of few(holder)) {
    if (each.name === 'noFill') return 'none';
    if (each.name === 'grpFill') return group ?? 'none';
    if (each.name === 'solidFill') return drawingColour(each, colours.theme, colours.map, own) ?? 'none';
    if (each.name === 'pattFill') return drawingColour(child(each, 'bgClr'), colours.theme, colours.map, own) ?? 'none';
    if (each.name === 'gradFill') {
      const stops = few(child(each, 'gsLst')).filter((stop) => stop.name === 'gs').map((stop) => ({ at: numberOf(stop.attributes.pos) ?? 0, stop })).sort((a, b) => a.at - b.at);
      // Only the two ends are drawn, so only their colours are worked out.
      const [first, last] = [stops[0], stops.at(-1)].map((each) => drawingColour(each?.stop, colours.theme, colours.map, own));
      if (!first || !last) return 'none';
      const angle = (((numberOf(child(each, 'lin')?.attributes.ang) ?? 5_400_000) / 60_000) % 360 + 360) % 360;
      const down = (angle > 45 && angle < 135) || (angle > 225 && angle < 315);
      const turned = angle >= 135 && angle < 315;
      return { colour: turned ? last.colour : first.colour, to: turned ? first.colour : last.colour, clear: (first.clear + last.clear) / 2, down };
    }
  }
  return undefined;
}

const mixed = (from: string, to: string, share: number) => [0, 2, 4].map((at) => Math.round(parseInt(from.slice(at, at + 2), 16) * (1 - share) + parseInt(to.slice(at, at + 2), 16) * share).toString(16).padStart(2, '0')).join('');
const bands = 48;

/** Fills paths, a graded fill in bands where the path is its box and in its middle colour elsewhere. */
export function paint(writer: PdfWriter, paths: readonly Path[], box: Box, fill: Fill | 'none' | undefined, line: Line | undefined): void {
  const shown = fill && fill !== 'none' ? fill : undefined;
  const plain = paths.length === 1 && paths[0]!.steps.length === 4 && paths[0]!.steps.every((step) => step.length === 2 && (near(step[0]!, box.x) || near(step[0]!, box.x + box.width)) && (near(step[1]!, box.y) || near(step[1]!, box.y + box.height)));
  if (shown) {
    writer.seeThrough(shown.clear, () => {
      if (shown.to && shown.to !== shown.colour && plain) {
        for (let band = 0; band < bands; band++) {
          const at = band / bands;
          const colour = mixed(shown.colour, shown.to, (band + 0.5) / bands);
          // Each band runs on to the end, so no line shows between two.
          if (shown.down) writer.fill(box.x, box.y + box.height * at, box.width, box.height * (1 - at), colour);
          else writer.fill(box.x + box.width * at, box.y, box.width * (1 - at), box.height, colour);
        }
      } else writer.shapes(paths.filter((path) => path.closed || path.steps.length > 2), shown.to ? mixed(shown.colour, shown.to, 0.5) : shown.colour);
    });
  }
  if (line) writer.seeThrough(line.clear, () => {
    for (const path of paths) writer.shape(path.steps, path.closed, undefined, line);
    const open = paths.find((path) => !path.closed);
    if (open && (line.head || line.tail)) {
      const ends = [[line.head, open.steps[0]!, open.steps[1]], [line.tail, open.steps.at(-1)!.slice(-2), open.steps.at(-1)!.length === 6 ? open.steps.at(-1)!.slice(2, 4) : open.steps.at(-2)?.slice(-2)]] as const;
      for (const [on, tip, from] of ends) if (on && from) arrow(writer, tip as number[], from as number[], line);
    }
  });
}
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

function arrow(writer: PdfWriter, tip: number[], from: number[], line: Line): void {
  const length = Math.hypot(tip[0]! - from[0]!, tip[1]! - from[1]!);
  if (!(length > 0)) return;
  const size = Math.max(4, line.width * 3);
  const [dx, dy] = [((from[0]! - tip[0]!) / length) * size, ((from[1]! - tip[1]!) / length) * size];
  writer.shape([[tip[0]!, tip[1]!], [tip[0]! + dx - dy / 2, tip[1]! + dy + dx / 2], [tip[0]! + dx + dy / 2, tip[1]! + dy - dx / 2]], true, line.colour);
}

export type Line = { colour: string; width: number; clear: number; dashed?: boolean; head?: boolean; tail?: boolean };

/** A shape's line from its `ln`, or from the theme's look it names. */
export function lineOf(node: XmlNode | undefined, colours: Colours, styled?: { colour: string; clear: number } | undefined): Line | undefined {
  const fill = fillOf(node, colours);
  if (fill === 'none') return undefined;
  const colour = fill ?? styled;
  if (!colour) return undefined;
  const width = Math.max(0.25, Math.min(1584, node?.attributes.w === undefined ? 0.75 : emu(node.attributes.w)));
  const dash = child(node, 'prstDash')?.attributes.val;
  const end = (name: string) => (child(node, name)?.attributes.type ?? 'none') !== 'none';
  return { colour: colour.colour, clear: colour.clear, width, ...(dash && dash !== 'solid' ? { dashed: true } : {}), ...(end('headEnd') ? { head: true } : {}), ...(end('tailEnd') ? { tail: true } : {}) };
}

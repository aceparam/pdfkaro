// Writing a cell's number as its Excel number format shows it (add-office-to-pdf, design decision 8): digits, grouping,
// percentages, currencies, powers of ten, fractions, dates, times and lengths of time, with up to four sections and
// conditions. A format is read once, letter by letter, into steps; no pattern from a file ever becomes a regular
// expression. Month and day names are English, whatever the format's language.

export type Shown = { text: string; colour?: string };

/** The longest format read; Excel's own limit. */
const maxFormat = 255;
const maxDecimals = 30;
/** The most letters a cell holds, and so the most a format writes for one. */
const maxShown = 32_767;
/** The last day Excel has: 31 December 9999. */
const lastDay = 2_958_465;

const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const colours: Readonly<Record<string, string>> = { black: '000000', blue: '0000FF', cyan: '00FFFF', green: '00FF00', magenta: 'FF00FF', red: 'FF0000', white: 'FFFFFF', yellow: 'FFFF00' };

/**
 * The formats Excel knows by number. Its short dates (14 and 22) follow each computer's own settings, which a file does
 * not say, so they are written with the month's name, which reads the same everywhere.
 */
const known: Readonly<Record<number, string>> = {
  0: 'General', 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 5: '$#,##0_);($#,##0)', 6: '$#,##0_);[Red]($#,##0)', 7: '$#,##0.00_);($#,##0.00)', 8: '$#,##0.00_);[Red]($#,##0.00)',
  9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 14: 'dd-mmm-yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'dd-mmm-yyyy h:mm',
  37: '#,##0_);(#,##0)', 38: '#,##0_);[Red](#,##0)', 39: '#,##0.00_);(#,##0.00)', 40: '#,##0.00_);[Red](#,##0.00)',
  41: '_(* #,##0_);_(* (#,##0);_(* "-"_);_(@_)', 42: '_($* #,##0_);_($* (#,##0);_($* "-"_);_(@_)', 43: '_(* #,##0.00_);_(* (#,##0.00);_(* "-"??_);_(@_)', 44: '_($* #,##0.00_);_($* (#,##0.00);_($* "-"??_);_(@_)',
  45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
};
export const knownFormat = (id: number): string => (Object.hasOwn(known, id) ? known[id]! : 'General');

type Step = { kind: 'text'; text: string } | { kind: 'digit'; mark: '0' | '#' | '?' } | { kind: 'point' } | { kind: 'comma' } | { kind: 'percent' } | { kind: 'power'; plus: boolean } | { kind: 'slash' } | { kind: 'value' } | { kind: 'general' } | { kind: 'date'; code: string } | { kind: 'length'; code: string } | { kind: 'half' };
type Section = { steps: Step[]; plan?: Plan; test?: { sign: string; value: number }; colour?: string; date: boolean };

function read(format: string): Section[] {
  const sections: Section[] = [{ steps: [], date: false }];
  const text = format.slice(0, maxFormat);
  let at = 0;
  const now = () => sections.at(-1)!;
  const say = (words: string) => {
    const last = now().steps.at(-1);
    if (last?.kind === 'text') last.text += words;
    else now().steps.push({ kind: 'text', text: words });
  };
  while (at < text.length) {
    const mark = text[at]!;
    const low = mark.toLowerCase();
    if (mark === ';') {
      if (sections.length === 4) break;
      sections.push({ steps: [], date: false });
      at++;
    } else if (mark === '"') {
      const end = text.indexOf('"', at + 1);
      say(text.slice(at + 1, end < 0 ? text.length : end));
      at = end < 0 ? text.length : end + 1;
    } else if (mark === '\\') {
      say(text[at + 1] ?? '');
      at += 2;
    } else if (mark === '_') {
      say(' ');
      at += 2;
    } else if (mark === '*') at += 2;
    else if (mark === '[') {
      const end = text.indexOf(']', at);
      if (end < 0) {
        say(mark);
        at++;
        continue;
      }
      const inside = text.slice(at + 1, end);
      const name = inside.toLowerCase();
      if (inside[0] === '$') say(inside.slice(1, inside.includes('-') ? inside.indexOf('-', 1) : undefined));
      else if (Object.hasOwn(colours, name)) now().colour = colours[name]!;
      else if (name === 'h' || name === 'hh' || name === 'm' || name === 'mm' || name === 's' || name === 'ss') {
        now().steps.push({ kind: 'length', code: name });
        now().date = true;
      } else {
        const sign = ['<=', '>=', '<>', '<', '>', '='].find((each) => inside.startsWith(each));
        const value = sign ? Number(inside.slice(sign.length)) : NaN;
        if (sign && Number.isFinite(value)) now().test = { sign, value };
      }
      at = end + 1;
    } else if (mark === '0' || mark === '#' || mark === '?') {
      now().steps.push({ kind: 'digit', mark });
      at++;
    } else if (mark === '.') {
      now().steps.push({ kind: 'point' });
      at++;
    } else if (mark === ',') {
      now().steps.push({ kind: 'comma' });
      at++;
    } else if (mark === '%') {
      now().steps.push({ kind: 'percent' });
      at++;
    } else if (mark === '@') {
      now().steps.push({ kind: 'value' });
      at++;
    } else if (mark === '/') {
      now().steps.push({ kind: 'slash' });
      at++;
    } else if (low === 'e' && (text[at + 1] === '+' || text[at + 1] === '-')) {
      now().steps.push({ kind: 'power', plus: text[at + 1] === '+' });
      at += 2;
    } else if (text.slice(at, at + 7).toLowerCase() === 'general') {
      now().steps.push({ kind: 'general' });
      at += 7;
    } else if (/^(?:am\/pm|a\/p)/i.test(text.slice(at, at + 5))) {
      now().steps.push({ kind: 'half' });
      now().date = true;
      at += low === 'a' && text[at + 1] === '/' ? 3 : 5;
    } else if ('ymdhs'.includes(low)) {
      let end = at;
      while (end < text.length && text[end]!.toLowerCase() === low) end++;
      now().steps.push({ kind: 'date', code: text.slice(at, end).toLowerCase() });
      now().date = true;
      at = end;
    } else {
      say(mark);
      at++;
    }
  }
  for (const section of sections) {
    if (!section.date) continue;
    // An m beside hours or seconds is minutes.
    const codes = section.steps.filter((step): step is Extract<Step, { kind: 'date' | 'length' }> => step.kind === 'date' || step.kind === 'length');
    for (const [index, step] of codes.entries()) {
      if (step.kind === 'date' && step.code[0] === 'm' && step.code.length <= 2 && (codes[index - 1]?.code[0] === 'h' || codes[index + 1]?.code[0] === 's')) step.code = step.code.replace(/m/g, 'n');
    }
  }
  return sections;
}

/** A number as a cell with no format shows it: at most eleven digits, a power of ten for very large and small ones. */
export function general(value: number): string {
  if (!Number.isFinite(value)) return '';
  const size = Math.abs(value);
  if (size !== 0 && (size >= 1e11 || size < 1e-9)) {
    const [digits, power] = value.toExponential(5).split('e') as [string, string];
    const number = Number(power);
    return `${digits.replace(/\.?0+$/, '')}E${number < 0 ? '-' : '+'}${String(Math.abs(number)).padStart(2, '0')}`;
  }
  const whole = Math.trunc(size).toString().length;
  const text = value.toFixed(Math.max(0, Math.min(10, 10 - whole)));
  return text.includes('.') ? text.replace(/\.?0+$/, '').replace(/^-0$/, '0') : text;
}

const grouped = (digits: string) => {
  let out = '';
  for (let at = digits.length; at > 0; at -= 3) out = digits.slice(Math.max(0, at - 3), at) + (out === '' ? '' : ',') + out;
  return out;
};

/** What a format says of how its numbers are written, worked out once for every number it writes. */
type Plan = { points: number; slash: number; power: number; hundreds: number; thousands: number; end: number; wholeEnd: number; groups: boolean; decimals: number; ahead: number; least: number; powerPlaces: number; keepsPoint: boolean };

function planOf(steps: readonly Step[]): Plan {
  const points = steps.findIndex((step) => step.kind === 'point');
  const power = steps.findIndex((step) => step.kind === 'power');
  const isDigit = (step: Step | undefined) => step?.kind === 'digit';
  const lastDigit = steps.findLastIndex((step, index) => step.kind === 'digit' && (power < 0 || index < power));
  // Commas after the last digit each divide by a thousand; one between digits groups them.
  let commas = 0;
  for (let at = lastDigit + 1; steps[at]?.kind === 'comma'; at++) commas++;
  const end = power >= 0 ? power : steps.length;
  const wholeEnd = points >= 0 && points < end ? points : end;
  const whole = steps.slice(0, wholeEnd);
  const [firstWhole, lastWhole] = [whole.findIndex(isDigit), whole.findLastIndex(isDigit)];
  const places = whole.filter((step) => step.kind === 'digit');
  const zero = places.findIndex((step) => step.mark === '0');
  return {
    points,
    power,
    slash: steps.findIndex((step) => step.kind === 'slash'),
    hundreds: 100 ** Math.min(4, steps.filter((step) => step.kind === 'percent').length),
    thousands: 1000 ** Math.min(8, commas),
    end,
    wholeEnd,
    groups: whole.some((step, index) => step.kind === 'comma' && index > firstWhole && firstWhole >= 0 && index < lastWhole),
    decimals: points < 0 ? 0 : Math.min(maxDecimals, steps.slice(points, end).filter(isDigit).length),
    ahead: places.length,
    least: zero < 0 ? 0 : places.length - zero,
    powerPlaces: power < 0 ? 0 : steps.slice(power).filter(isDigit).length,
    keepsPoint: points < 0 || steps.slice(points + 1, end).some((step) => step.kind === 'digit' && step.mark === '0'),
  };
}

function numberText(steps: readonly Step[], plan: Plan, value: number): string {
  const { power, slash, end, wholeEnd, groups, decimals } = plan;
  let size = Math.abs(value);
  size *= plan.hundreds;
  size /= plan.thousands;
  // Past what is written in plain digits: as a cell with no format.
  if (!(size < 1e21) && !(power >= 0 && Number.isFinite(size))) return general(Math.abs(value));
  if (slash > 0 && steps[slash - 1]!.kind === 'digit') return fraction(steps, size, slash);
  let exponent = 0;
  if (power >= 0 && size > 0) {
    const ahead = Math.max(1, plan.ahead);
    exponent = Math.floor(Math.log10(size) / ahead) * ahead;
    if (ahead === 1) exponent = Math.floor(Math.log10(size));
    size /= 10 ** exponent;
    if (Number(size.toFixed(decimals)) >= 10 ** ahead) {
      exponent += ahead;
      size /= 10 ** ahead;
    }
  }
  // A cell holds fifteen digits, so a half is rounded as it reads: 1.005 is 1.01, though it is stored a little lower.
  const fixed = (size * (1 + 1e-15)).toFixed(decimals);
  const [wholePart, part = ''] = fixed.split('.') as [string, string?];
  const whole = wholePart === '0' ? '' : wholePart;
  const places = plan.ahead;
  let out = '';
  let seen = 0;
  let decimal = 0;
  const digits = whole.padStart(plan.least, '0');
  for (const [index, step] of steps.entries()) {
    if (step.kind === 'text') out += step.text;
    else if (step.kind === 'percent') out += '%';
    else if (step.kind === 'value' || step.kind === 'general') out += general(value);
    else if (step.kind === 'slash') out += '/';
    else if (step.kind === 'point') out += index < end && (decimals > 0 || part !== '') ? '.' : index < end ? '.' : '';
    else if (step.kind === 'power') {
      out += `E${exponent < 0 ? '-' : step.plus ? '+' : ''}${String(Math.abs(exponent)).padStart(plan.powerPlaces, '0')}`;
    } else if (step.kind === 'digit' && index < wholeEnd) {
      // The first place takes every digit there is no place for.
      if (groups) {
        if (seen === 0) out += grouped(digits);
      } else {
        const from = digits.length - places + seen;
        const taken = seen === 0 ? digits.slice(0, Math.max(0, from + 1)) : from >= 0 ? digits[from]! : '';
        out += taken === '' && step.mark === '?' ? ' ' : taken;
      }
      seen++;
    } else if (step.kind === 'digit' && index < end) {
      const digit = part[decimal] ?? '';
      const rest = part.slice(decimal);
      out += step.mark === '0' || /[1-9]/.test(rest) ? digit : step.mark === '?' ? ' ' : '';
      decimal++;
    }
  }
  // Places that are all empty leave a literal comma of a grouping written by hand at the front.
  const first = out.search(/\d/);
  let commas = first;
  while (commas > 0 && out[commas - 1] === ',') commas--;
  if (first > 0) out = out.slice(0, commas) + out.slice(first);
  if (plan.keepsPoint) return out;
  // The point before places left empty.
  let last = out.length - 1;
  while (last >= 0 && !isDigitUnit(out.charCodeAt(last))) last--;
  const point = out.indexOf('.', last + 1);
  return point < 0 ? out : out.slice(0, point) + out.slice(point + 1);
}
const isDigitUnit = (unit: number) => unit >= 48 && unit <= 57;

/** The nearest fraction whose lower part has as many digits as the format gives it, found by continued fractions. */
function fraction(steps: readonly Step[], size: number, slash: number): string {
  let lowPlaces = 0;
  while (steps[slash + 1 + lowPlaces]?.kind === 'digit') lowPlaces++;
  // A lower part written out, as in `# ??/16`, is used as it is, and the upper one rounded to it.
  let written = '';
  for (let at = slash + 1; at < steps.length; at++) {
    const step = steps[at]!;
    if (step.kind === 'text' && /^\d+$/.test(step.text)) written += step.text;
    else if (step.kind === 'digit' && step.mark === '0') written += '0';
    else break;
  }
  const fixed = /^[1-9]\d{0,4}$/.test(written) ? Number(written) : undefined;
  const most = 10 ** Math.max(1, Math.min(4, lowPlaces)) - 1;
  const hasWhole = steps.slice(0, slash).some((step, index) => step.kind === 'text' && steps.slice(0, index).some((each) => each.kind === 'digit'));
  const whole = hasWhole ? Math.floor(size) : 0;
  const rest = size - whole;
  let [lastTop, lastLow, top, low] = [0, 1, 1, 0];
  if (fixed !== undefined) [top, low] = [Math.round(rest * fixed), fixed];
  for (let left = rest, turn = 0; fixed === undefined && turn < 32; turn++) {
    const part = Math.floor(left);
    const [nextTop, nextLow] = [part * top + lastTop, part * low + lastLow];
    if (nextLow > most) break;
    [lastTop, lastLow, top, low] = [top, low, nextTop, nextLow];
    if (left - part < 1e-9) break;
    left = 1 / (left - part);
  }
  if (low === 0) [top, low] = [Math.round(rest), 1];
  const over = hasWhole && top >= low ? 1 : 0;
  if (over) top -= low;
  const parts = [hasWhole && (whole + over > 0 || top === 0) ? String(whole + over) : '', top === 0 && hasWhole ? '' : `${top}/${low}`];
  return parts.filter((each) => each !== '').join(' ');
}

const pad = (value: number, length: number) => String(value).padStart(length, '0');

function dateText(steps: readonly Step[], value: number, from1904: boolean): string | undefined {
  const day0 = from1904 ? value + 1462 : value;
  if (!(day0 >= 0 && day0 < lastDay + 1)) return undefined;
  const fine = steps.some((step, index) => step.kind === 'point' && steps[index + 1]?.kind === 'digit');
  // Rounded to the second, or the thousandth where the format shows parts of one.
  const unit = fine ? 86_400_000 : 86_400;
  const all = Math.round(day0 * unit);
  const serial = Math.floor(all / unit);
  const inDay = (all % unit) / (unit / 86_400);
  // Excel counts a 29 February 1900 that never was.
  const date = new Date(Date.UTC(1899, 11, 30) + (serial < 60 ? serial + 1 : serial) * 86_400_000);
  const [year, month, day, week] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), (serial + 6) % 7];
  const seconds = Math.floor(inDay);
  const [hour, minute, second] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const half = steps.some((step) => step.kind === 'half');
  let out = '';
  for (let at = 0; at < steps.length; at++) {
    const step = steps[at]!;
    if (step.kind === 'text') out += step.text;
    else if (step.kind === 'half') out += hour < 12 ? 'AM' : 'PM';
    else if (step.kind === 'slash') out += '/';
    else if (step.kind === 'comma') out += ',';
    else if (step.kind === 'percent') out += '%';
    else if (step.kind === 'point') {
      let places = 0;
      while (steps[at + 1]?.kind === 'digit') {
        places++;
        at++;
      }
      out += places > 0 ? (inDay - seconds).toFixed(Math.min(3, places)).slice(1) : '.';
    } else if (step.kind === 'length') {
      const whole = step.code[0] === 'h' ? value * 24 : step.code[0] === 'm' ? value * 1440 : value * 86_400;
      out += pad(Math.floor(whole + 1e-6), step.code.length);
    } else if (step.kind === 'date') {
      const { code } = step;
      const long = code.length;
      if (code[0] === 'y') out += long <= 2 ? pad(year % 100, 2) : String(year);
      else if (code[0] === 'm') out += long === 1 ? String(month + 1) : long === 2 ? pad(month + 1, 2) : long === 3 ? months[month]!.slice(0, 3) : long === 5 ? months[month]![0]! : months[month]!;
      else if (code[0] === 'd') out += long === 1 ? String(day) : long === 2 ? pad(day, 2) : long === 3 ? days[week]!.slice(0, 3) : days[week]!;
      else if (code[0] === 'h') out += pad(half ? hour % 12 || 12 : hour, Math.min(2, long));
      else if (code[0] === 'n') out += pad(minute, Math.min(2, long));
      else out += pad(second, Math.min(2, long));
    }
  }
  return out;
}

const passes = (test: { sign: string; value: number }, value: number) =>
  test.sign === '<' ? value < test.value : test.sign === '>' ? value > test.value : test.sign === '<=' ? value <= test.value : test.sign === '>=' ? value >= test.value : test.sign === '=' ? value === test.value : value !== test.value;

/** A format read once, ready to write any number of values. */
export function numberFormat(format: string, from1904 = false): (value: number | string) => Shown {
  const sections = read(format);
  const shown = (section: Section, text: string): Shown => ({ text, ...(section.colour ? { colour: section.colour } : {}) });
  return (value) => {
    if (typeof value === 'string') {
      const section = sections.length === 4 ? sections[3]! : sections.find((each) => each.steps.some((step) => step.kind === 'value'));
      if (!section) return { text: value };
      let text = '';
      for (const step of section.steps) {
        // A format may ask for the cell's words many times: no more is written than a cell holds.
        if (text.length >= maxShown) break;
        if (step.kind === 'text') text += step.text;
        else if (step.kind === 'value') text += value;
      }
      return shown(section, text.slice(0, maxShown));
    }
    if (!Number.isFinite(value)) return { text: '' };
    const numbers = sections.slice(0, 3);
    let section: Section;
    let minus = value < 0;
    if (numbers.some((each) => each.test)) {
      const found = numbers.find((each) => each.test && passes(each.test, value)) ?? numbers.find((each) => !each.test) ?? numbers.at(-1)!;
      section = found;
    } else if (value < 0 && numbers.length > 1) {
      section = numbers[1]!;
      minus = false;
    } else section = value === 0 && numbers.length > 2 ? numbers[2]! : numbers[0]!;
    const { steps } = section;
    if (steps.length === 0) return shown(section, sections.length === 1 ? general(value) : '');
    if (section.date) return shown(section, dateText(steps, value, from1904) ?? general(value));
    if (!steps.some((step) => step.kind === 'digit')) {
      const size = minus ? value : Math.abs(value);
      return shown(section, steps.map((step) => (step.kind === 'text' ? step.text : step.kind === 'general' || step.kind === 'value' ? general(size) : step.kind === 'percent' ? '%' : step.kind === 'slash' ? '/' : step.kind === 'comma' ? ',' : step.kind === 'point' ? '.' : '')).join(''));
    }
    const text = numberText(steps, (section.plan ??= planOf(steps)), value);
    return shown(section, minus && /[1-9]/.test(text) ? `-${text}` : text);
  };
}

// The named entities of HTML 4, all of them: any can be in a text somebody typed (`&sup2;`, `&gamma;` and `&radic;`
// were in biographies on 2026-12-29). Each run is consecutive characters from a code on. A name outside it is left
// alone rather than guessed at.
const NAMED_RUNS: [from: number, names: string][] = [
  [161, 'iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute'],
  [181, 'micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest'],
  [192, 'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml'],
  [208, 'ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig'],
  [224, 'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml'],
  [240, 'eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'],
  [913, 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho'],
  [931, 'Sigma Tau Upsilon Phi Chi Psi Omega'],
  [945, 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf'],
  [963, 'sigma tau upsilon phi chi psi omega'],
  [8592, 'larr uarr rarr darr harr'],
  [8656, 'lArr uArr rArr dArr hArr'],
];

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  // A plain space: the texts are trimmed and their spaces collapsed.
  nbsp: ' ',
  lt: '<',
  gt: '>',
  ...Object.fromEntries(
    NAMED_RUNS.flatMap(([from, names]) => names.split(' ').map((name, i) => [name, String.fromCodePoint(from + i)])),
  ),
  ...{ OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', fnof: 'ƒ', circ: 'ˆ', tilde: '˜' },
  ...{ ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„' },
  ...{ dagger: '†', Dagger: '‡', bull: '•', hellip: '…', permil: '‰', prime: '′', Prime: '″' },
  ...{ lsaquo: '‹', rsaquo: '›', oline: '‾', frasl: '⁄', euro: '€', trade: '™', minus: '−' },
  ...{ forall: '∀', part: '∂', exist: '∃', empty: '∅', nabla: '∇', isin: '∈', notin: '∉', ni: '∋' },
  ...{ prod: '∏', sum: '∑', lowast: '∗', radic: '√', prop: '∝', infin: '∞', ang: '∠', and: '∧', or: '∨' },
  ...{ cap: '∩', cup: '∪', int: '∫', there4: '∴', sim: '∼', cong: '≅', asymp: '≈', ne: '≠', equiv: '≡' },
  ...{ le: '≤', ge: '≥', sub: '⊂', sup: '⊃', nsub: '⊄', sube: '⊆', supe: '⊇', oplus: '⊕', otimes: '⊗' },
  ...{ perp: '⊥', sdot: '⋅', loz: '◊', spades: '♠', clubs: '♣', hearts: '♥', diams: '♦' },
};

// A number past the last character of Unicode is left as it was written: `fromCodePoint` throws on it.
const character = (whole: string, code: number): string => (code <= 0x10ffff ? String.fromCodePoint(code) : whole);

export function decodeEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (whole, hex: string) => character(whole, Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (whole, dec: string) => character(whole, Number.parseInt(dec, 10)))
    .replace(/&([a-z][a-z0-9]*);/gi, (whole, name: string) =>
      Object.hasOwn(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : whole,
    );
}

// `&amp;quot;`, `&amp;amp;quot;`: an entity whose own `&` was escaped, any number of times.
const ESCAPED_AGAIN = /&(?:(?:amp|#0*38|#x0*26);)+/gi;
// One round is enough for every text seen, and two for the odd ones. The rest is somebody trying to keep us busy.
const MAX_ROUNDS = 10;

/**
 * Without the `<div` of the next section at the end. It is always on a line of its own, so a text about HTML may end
 * in `<div`. A loop and not a pattern: anybody writes these texts, and `\n\s*<div$` took 10 s on 60,000 empty lines.
 */
function withoutNextSection(text: string): string {
  let kept = text;
  while (kept.endsWith('<div')) {
    const before = kept.slice(0, -'<div'.length);
    const trimmed = before.trimEnd();
    if (!before.slice(trimmed.length).includes('\n')) break;
    kept = trimmed;
  }
  return kept;
}

/**
 * A long text with nothing of the page's HTML left in it. MyAnimeList escapes some texts twice, reviews above
 * all, so one decoding leaves `&quot;` behind; and until 2026-12-24 a biography was stored with the start of the
 * next section, `<div`.
 *
 * The parsers and the reading of a stored row both use it, and cleaning a clean text changes nothing: it repeats
 * until there is nothing to decode. A `<` or a `&` that is part of the text stays.
 */
export function cleanText(text: string): string {
  let clean = text;
  for (let round = 0; round < MAX_ROUNDS && clean.includes('&'); round += 1) {
    const decoded = decodeEntities(clean.replace(ESCAPED_AGAIN, '&'));
    if (decoded === clean) break;
    clean = decoded;
  }
  return withoutNextSection(clean);
}

/**
 * Cleans one text of a stored row as the answer is made. A row is only rewritten when somebody opens that entry,
 * and the lists of `/v4`, `/v1/random/*` and the blocked user pages answer it as it is.
 */
export const withCleanText =
  <Field extends string>(field: Field) =>
  <T extends { [Key in Field]: string | null }>(stored: T): T => {
    const text = stored[field];
    return typeof text === 'string' ? { ...stored, [field]: cleanText(text) } : stored;
  };

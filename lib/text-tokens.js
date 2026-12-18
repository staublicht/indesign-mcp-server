// Tokens in text content that become InDesign special characters or text variables.
//
//   <?page_number?>     current page number          (SpecialCharacters.AUTO_PAGE_NUMBER)
//   <?next_page?>       next page number             (SpecialCharacters.NEXT_PAGE_NUMBER)
//   <?previous_page?>   previous page number         (SpecialCharacters.PREVIOUS_PAGE_NUMBER)
//   <?section_marker?>  section marker               (SpecialCharacters.SECTION_MARKER)
//   <?last_page?>       total number of pages        (a "last page number" text variable, document scope)
//   <?var:Name?>        any text variable by name
//   <??                 a literal "<?"
//
// Any other "<?" is an error, so a typo never ends up as literal text in a layout.

export const SPECIAL_TOKENS = {
  page_number: 'AUTO_PAGE_NUMBER',
  next_page: 'NEXT_PAGE_NUMBER',
  previous_page: 'PREVIOUS_PAGE_NUMBER',
  section_marker: 'SECTION_MARKER',
};

export const TOKEN_HELP = 'Tokens: <?page_number?>, <?next_page?>, <?previous_page?>, <?section_marker?>, <?last_page?> (total pages), <?var:Name?> (text variable); write <?? for a literal "<?".';

export function hasTokens(content) {
  return String(content).includes('<?');
}

// Split content into segments: ['t', text] | ['s', SpecialCharactersName] | ['l', ''] | ['v', variableName]
export function parseTokens(content) {
  const src = String(content);
  const segs = [];
  let text = '';
  let i = 0;
  const flush = () => { if (text) { segs.push(['t', text]); text = ''; } };
  while (i < src.length) {
    const at = src.indexOf('<?', i);
    if (at === -1) { text += src.slice(i); break; }
    text += src.slice(i, at);
    if (src[at + 2] === '?') { text += '<?'; i = at + 3; continue; }   // <?? -> literal <?
    const end = src.indexOf('?>', at + 2);
    const inner = end === -1 ? null : src.slice(at + 2, end);
    if (inner === null || /[\r\n]/.test(inner)) {
      throw new Error(`Unclosed token at "${src.slice(at, at + 20)}". ${TOKEN_HELP}`);
    }
    const name = inner.trim();
    flush();
    if (SPECIAL_TOKENS[name]) segs.push(['s', SPECIAL_TOKENS[name]]);
    else if (name === 'last_page') segs.push(['l', '']);
    else if (/^var:/.test(name) && name.slice(4).trim()) segs.push(['v', name.slice(4).trim()]);
    else throw new Error(`Unknown token <?${inner}?>. ${TOKEN_HELP}`);
    i = end + 2;
  }
  flush();
  return segs;
}

// Map each text segment through fn (e.g. line-break conversion); token segments stay as they are
export function mapTextSegments(segs, fn) {
  return segs.map(([kind, value]) => (kind === 't' ? ['t', fn(value)] : [kind, value]));
}

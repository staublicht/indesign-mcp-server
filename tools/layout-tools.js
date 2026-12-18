// Master spreads, sections and page numbering, text variables, language, text threading and
// whole-story setting.
//
// Items on masters are created with the existing create tools and their `master` parameter
// (see lib/targets.js). Page numbers and text variables go into text with tokens such as
// <?page_number?> (see lib/text-tokens.js).

import { jsStr, jsJson, jsNum } from '../lib/script-runtime.js';
import { parseTokens, mapTextSegments, TOKEN_HELP } from '../lib/text-tokens.js';

const has = (v) => v !== undefined && v !== null;

const FRAME_PROPS = {
  frameId: { type: 'number', description: 'Stable id of the text frame (from create_text_frame / list_text_frames). Preferred over frameIndex.' },
  frameIndex: { type: 'number', description: 'Index in page.textFrames (0 = frontmost)' },
  pageIndex: { type: 'number', description: 'Page index (0-based), used with frameIndex', default: 0 },
};

const NUMBER_STYLES = {
  arabic: 'ARABIC',
  upper_roman: 'UPPER_ROMAN',
  lower_roman: 'LOWER_ROMAN',
  upper_letters: 'UPPER_LETTERS',
  lower_letters: 'LOWER_LETTERS',
};

const VARIABLE_TYPES = {
  custom_text: 'CUSTOM_TEXT_TYPE',
  last_page_number: 'LAST_PAGE_NUMBER_TYPE',
  file_name: 'FILE_NAME_TYPE',
  creation_date: 'CREATION_DATE_TYPE',
  modification_date: 'MODIFICATION_DATE_TYPE',
  output_date: 'OUTPUT_DATE_TYPE',
  running_header_paragraph: 'MATCH_PARAGRAPH_STYLE_TYPE',
  running_header_character: 'MATCH_CHARACTER_STYLE_TYPE',
};

// ExtendScript: compact list of page positions, e.g. "1-3, 5"
const RANGES_JS = `
  function __ranges(list) {
    if (!list.length) return "none";
    var parts = [], start = list[0], prev = list[0];
    for (var i = 1; i <= list.length; i++) {
      var n = i < list.length ? list[i] : null;
      if (n !== null && n === prev + 1) { prev = n; continue; }
      if (start === prev) { parts.push(String(start)); } else { parts.push(start + "-" + prev); }
      start = n; prev = n;
    }
    return parts.join(", ");
  }
  function __masterName(page) {
    var am = page.appliedMaster;
    try { if (am && am.isValid) return am.name; } catch (e) {}
    return "[None]";
  }
`;

export function createLayoutTools(server) {
  const fmt = (result, operation) => server.formatResponse(result, operation);
  const run = (script) => server.executeInDesignScript(script);
  const text = (content, lineBreak = 'paragraph') => mapTextSegments(parseTokens(content), (t) => server.toInDesignText(t, lineBreak));

  const definitions = [
    // ---------------------------------------------------------------- masters
    {
      name: 'list_master_spreads',
      description: 'List the master spreads: name, prefix, number of pages, the master it is based on, which document pages use it (positions, 1 = first page) and the items on it with their ids. To put items on a master use create_text_frame, create_rectangle, create_ellipse, create_line or place_image with the master parameter.',
      inputSchema: {
        type: 'object',
        properties: {
          includeItems: { type: 'boolean', description: 'List the items on each master', default: true },
        },
      },
    },
    {
      name: 'create_master_spread',
      description: 'Create a master spread. Its name is prefix + "-" + name (e.g. "B-Article"). Optionally based on another master (inherits its items) and with its own margins/columns (set_master_margins_columns). Returns the master name and its page ids.',
      inputSchema: {
        type: 'object',
        properties: {
          prefix: { type: 'string', description: 'Prefix (1-4 characters), e.g. "B"; must not be in use' },
          name: { type: 'string', description: 'Base name, e.g. "Article"', default: 'Master' },
          pages: { type: 'number', description: 'Pages in the spread (1-10). Default: 2 for facing-page documents, else 1' },
          basedOn: { type: 'string', description: 'Parent master (name or prefix) whose items this one shows' },
        },
        required: ['prefix'],
      },
    },
    {
      name: 'rename_master_spread',
      description: 'Change the prefix and/or base name of a master spread. Pages keep using it.',
      inputSchema: {
        type: 'object',
        properties: {
          master: { type: 'string', description: 'Master to rename (name such as "A-Master", or its prefix)' },
          newPrefix: { type: 'string', description: 'New prefix (1-4 characters)' },
          newName: { type: 'string', description: 'New base name' },
        },
        required: ['master'],
      },
    },
    {
      name: 'delete_master_spread',
      description: 'Delete a master spread with its items. Pages that used it get no master ([None]); masters based on it lose their parent. Requires confirmDestructive; the result lists the affected pages.',
      inputSchema: {
        type: 'object',
        properties: {
          master: { type: 'string', description: 'Master to delete (name or prefix)' },
          confirmDestructive: { type: 'boolean', description: 'REQUIRED: confirm deleting the master and its items', default: false },
        },
        required: ['master'],
      },
    },
    {
      name: 'apply_master_to_pages',
      description: 'Apply a master to pages. pageRange uses positions (1 = first page): "all", "3", "2-4" or "1,3-5". master "none" removes the master from the pages.',
      inputSchema: {
        type: 'object',
        properties: {
          master: { type: 'string', description: 'Master name ("A-Master"), its prefix ("A"), or "none"' },
          pageRange: { type: 'string', description: 'Pages by position: "all", "3", "2-4", "1,3-5"', default: 'all' },
        },
        required: ['master'],
      },
    },
    {
      name: 'set_master_margins_columns',
      description: 'Set margins (mm), column count and gutter (mm) of a master\'s pages. Document pages that use the master follow unless their own margins were changed. In facing-page documents left = inside and right = outside.',
      inputSchema: {
        type: 'object',
        properties: {
          master: { type: 'string', description: 'Master name or prefix' },
          masterSide: { type: 'string', enum: ['both', 'left', 'right'], description: 'Which page of a two-page master', default: 'both' },
          top: { type: 'number', description: 'Top margin in mm' },
          bottom: { type: 'number', description: 'Bottom margin in mm' },
          left: { type: 'number', description: 'Left (inside) margin in mm' },
          right: { type: 'number', description: 'Right (outside) margin in mm' },
          columns: { type: 'number', description: 'Number of columns (1-40)' },
          columnGutter: { type: 'number', description: 'Column gutter in mm' },
        },
        required: ['master'],
      },
    },
    {
      name: 'override_master_item',
      description: 'Detach master items onto a document page so they can be edited there (InDesign "Override"). Give itemId (an item on the master, see list_master_spreads) or all=true for every master item on that page. Returns the ids of the new page items.',
      inputSchema: {
        type: 'object',
        properties: {
          pageIndex: { type: 'number', description: 'Document page (0-based)' },
          itemId: { type: 'number', description: 'Id of the item on the master' },
          all: { type: 'boolean', description: 'Override every master item shown on the page', default: false },
        },
        required: ['pageIndex'],
      },
    },

    // ---------------------------------------------------------------- sections and page numbers
    {
      name: 'set_page_numbering',
      description: 'Start a numbering section at a page (or change the section that starts there): start number, style, prefix and section marker (the text of <?section_marker?>). Without startNumber, numbering continues from the previous section. Page positions in other tools (pageIndex, pageRange) do not change.',
      inputSchema: {
        type: 'object',
        properties: {
          pageIndex: { type: 'number', description: 'First page of the section (0-based)', default: 0 },
          startNumber: { type: 'number', description: 'Number of that page (omit to continue the previous section)' },
          style: { type: 'string', enum: Object.keys(NUMBER_STYLES), description: 'Numbering style', default: 'arabic' },
          prefix: { type: 'string', description: 'Section prefix (e.g. "A-")' },
          includePrefix: { type: 'boolean', description: 'Show the prefix in page numbers', default: false },
          marker: { type: 'string', description: 'Section marker text' },
        },
      },
    },
    {
      name: 'list_sections',
      description: 'List the numbering sections: first page (position), number of pages, start number, style, prefix and marker.',
      inputSchema: { type: 'object', properties: {} },
    },

    // ---------------------------------------------------------------- text variables
    {
      name: 'list_text_variables',
      description: 'List the text variables of the document with type, settings and how often each is used. Insert one with the token <?var:Name?> in create_text_frame/edit_text_frame/set_story, or with insert_text_variable.',
      inputSchema: { type: 'object', properties: {} },
    },
    {
      name: 'create_text_variable',
      description: `Create a text variable. Types: ${Object.keys(VARIABLE_TYPES).join(', ')}. custom_text uses text; last_page_number counts the whole document (scope document) or the section; dates use format (InDesign date format such as "dd.MM.yyyy"); running headers use style (a paragraph or character style name). For "page X of Y" use the token <?last_page?>, which needs no variable of your own.`,
      inputSchema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Variable name (must not exist yet)' },
          type: { type: 'string', enum: Object.keys(VARIABLE_TYPES), description: 'Variable type' },
          text: { type: 'string', description: 'custom_text: the text' },
          scope: { type: 'string', enum: ['document', 'section'], description: 'last_page_number: count the document or the section', default: 'document' },
          format: { type: 'string', description: 'Date types: date format, e.g. "dd.MM.yyyy"' },
          style: { type: 'string', description: 'Running headers: paragraph or character style to pick the text from' },
          textBefore: { type: 'string', description: 'Text shown before the value' },
          textAfter: { type: 'string', description: 'Text shown after the value' },
        },
        required: ['name', 'type'],
      },
    },
    {
      name: 'insert_text_variable',
      description: 'Insert a text variable into a text frame\'s story at the start, the end, or a character position.',
      inputSchema: {
        type: 'object',
        properties: {
          variable: { type: 'string', description: 'Variable name (see list_text_variables)' },
          ...FRAME_PROPS,
          position: { type: 'string', enum: ['end', 'start'], description: 'Where to insert (ignored when offset is given)', default: 'end' },
          offset: { type: 'number', description: 'Character position in the story (0 = before the first character)' },
        },
        required: ['variable'],
      },
    },

    // ---------------------------------------------------------------- language
    {
      name: 'list_languages',
      description: 'List the languages InDesign offers for hyphenation and spelling, with their locale codes. Names depend on the InDesign UI language; the codes do not.',
      inputSchema: {
        type: 'object',
        properties: {
          search: { type: 'string', description: 'Only languages whose name or code contains this text' },
        },
      },
    },
    {
      name: 'set_document_language',
      description: 'Set the language (hyphenation and spelling) for the document: the text defaults for new text, [Basic Paragraph] and every paragraph style, and optionally all existing text. Give the name or the locale code from list_languages, e.g. "German: 2006 Reform" / "Deutsch: Rechtschreibreform 2006" (de_DE_2006), "English: USA" (en_US), "English: UK" (en_GB), "French" (fr_FR), "Italian" (it_IT), "Spanish" (es_ES).',
      inputSchema: {
        type: 'object',
        properties: {
          language: { type: 'string', description: 'Language name or locale code (list_languages)' },
          paragraphStyles: { type: 'boolean', description: 'Also set it in every paragraph style', default: true },
          existingText: { type: 'boolean', description: 'Also set it on all text already in the document', default: true },
        },
        required: ['language'],
      },
    },
    {
      name: 'set_style_language',
      description: 'Set the language of named paragraph and/or character styles (e.g. an English quote style in a German document). Every name is checked first; nothing changes if one is missing.',
      inputSchema: {
        type: 'object',
        properties: {
          language: { type: 'string', description: 'Language name or locale code (list_languages)' },
          paragraphStyles: { type: 'array', items: { type: 'string' }, description: 'Paragraph style names' },
          characterStyles: { type: 'array', items: { type: 'string' }, description: 'Character style names' },
        },
        required: ['language'],
      },
    },

    // ---------------------------------------------------------------- threads and stories
    {
      name: 'thread_text_frames',
      description: 'Thread (link) text frames in the given order so the text of the first flows on through the others: frameIds [a, b, c] links a->b->c. Every frame after the first must be empty and not yet threaded. Reports the frames of the story and whether text still overflows.',
      inputSchema: {
        type: 'object',
        properties: {
          frameIds: { type: 'array', items: { type: 'number' }, description: 'Text frame ids in reading order (at least 2)' },
        },
        required: ['frameIds'],
      },
    },
    {
      name: 'list_text_threads',
      description: 'List the stories that run through more than one text frame: frames in order with their pages, characters, and whether the story overflows. includeSingle lists one-frame stories too.',
      inputSchema: {
        type: 'object',
        properties: {
          includeSingle: { type: 'boolean', description: 'Also list stories in a single frame', default: false },
        },
      },
    },
    {
      name: 'set_story',
      description: `Replace the whole story of a text frame with paragraphs, each with its own paragraph style (and optional character style), e.g. [{ "style": "Heading 3", "text": "Title" }, { "style": "Body", "text": "..." }]. Every style is checked first; nothing changes if one is missing (the error lists the styles). Local formatting is cleared so the styles show. A "\\n" inside a paragraph's text is a forced line break. ${TOKEN_HELP} Reports paragraphs, frames and overflow.`,
      inputSchema: {
        type: 'object',
        properties: {
          ...FRAME_PROPS,
          paragraphs: {
            type: 'array',
            description: 'Paragraphs in order: { style, text, characterStyle? }',
            items: {
              type: 'object',
              properties: {
                style: { type: 'string', description: 'Paragraph style name' },
                text: { type: 'string', description: 'Paragraph text (tokens allowed)' },
                characterStyle: { type: 'string', description: 'Character style for the whole paragraph' },
              },
              required: ['style', 'text'],
            },
          },
        },
        required: ['paragraphs'],
      },
    },
  ];

  const handlers = {};

  // ---------------------------------------------------------------- masters
  handlers.list_master_spreads = async (args) => {
    const items = args.includeItems !== false;
    const script = `
      ${RANGES_JS}
      var doc = __requireDoc();
      var ms = doc.masterSpreads, out = ["=== MASTER SPREADS (" + ms.length + ") ==="];
      for (var i = 0; i < ms.length; i++) {
        var m = ms[i], used = [];
        for (var p = 0; p < doc.pages.length; p++) { if (__masterName(doc.pages[p]) === m.name) used.push(p + 1); }
        var parent = "none";
        try { if (m.appliedMaster && m.appliedMaster.isValid) parent = m.appliedMaster.name; } catch (e) {}
        out.push("\\u2022 " + m.name + " (prefix " + m.namePrefix + ", name " + m.baseName + ", " + m.pages.length + " page(s), based on " + parent + ") used by pages: " + __ranges(used));
        ${items ? `
          for (var q = 0; q < m.pages.length; q++) {
            var mp = m.pages[q];
            var mg = mp.marginPreferences;
            out.push("    " + __where(mp) + " id=" + mp.id + ": margins t/b/l/r " + __r(mg.top) + "/" + __r(mg.bottom) + "/" + __r(mg.left) + "/" + __r(mg.right) + " mm, columns " + mg.columnCount + " gutter " + __r(mg.columnGutter) + " mm");
            for (var k = 0; k < mp.pageItems.length; k++) out.push("      " + __describe(mp.pageItems[k].getElements()[0]));
          }` : ''}
      }
      var none = [];
      for (var n = 0; n < doc.pages.length; n++) { if (__masterName(doc.pages[n]) === "[None]") none.push(n + 1); }
      if (none.length) out.push("Pages without a master: " + __ranges(none));
      out.join("\\n");
    `;
    return fmt(await run(script), 'List Master Spreads');
  };

  handlers.create_master_spread = async (args) => {
    const prefix = String(args.prefix);
    if (!/^.{1,4}$/.test(prefix) || /[\r\n]/.test(prefix)) throw new Error('prefix must be 1-4 characters');
    const pages = has(args.pages) ? jsNum(args.pages, 'pages') : null;
    if (pages !== null && !(Number.isInteger(pages) && pages >= 1 && pages <= 10)) throw new Error('pages must be a whole number from 1 to 10');
    const script = `
      var doc = __requireDoc();
      var prefix = ${jsStr(prefix)}, base = ${jsStr(has(args.name) ? args.name : 'Master')};
      for (var i = 0; i < doc.masterSpreads.length; i++) {
        if (doc.masterSpreads[i].namePrefix === prefix) throw new Error("Prefix " + prefix + " is already used by " + doc.masterSpreads[i].name + ". Masters: " + __names(doc.masterSpreads));
      }
      var parent = ${has(args.basedOn) ? `__master(doc, ${jsStr(args.basedOn)})` : 'null'};
      var count = ${pages !== null ? pages : '(doc.documentPreferences.facingPages ? 2 : 1)'};
      var m = doc.masterSpreads.add(count, { namePrefix: prefix, baseName: base });
      try {
        if (parent) m.appliedMaster = parent;
      } catch (e) { m.remove(); throw e; }
      var ids = [];
      for (var p = 0; p < m.pages.length; p++) ids.push(m.pages[p].id);
      "Master created: " + m.name + " (" + m.pages.length + " page(s), page ids " + ids.join(",") + (parent ? ", based on " + parent.name : "") + ")";
    `;
    return fmt(await run(script), 'Create Master Spread');
  };

  handlers.rename_master_spread = async (args) => {
    if (!has(args.newPrefix) && !has(args.newName)) throw new Error('Give newPrefix and/or newName');
    if (has(args.newPrefix) && !/^.{1,4}$/.test(String(args.newPrefix))) throw new Error('newPrefix must be 1-4 characters');
    const script = `
      var doc = __requireDoc();
      var m = __master(doc, ${jsStr(args.master)});
      var old = m.name;
      ${has(args.newPrefix) ? `
        var np = ${jsStr(args.newPrefix)};
        for (var i = 0; i < doc.masterSpreads.length; i++) {
          if (doc.masterSpreads[i].id !== m.id && doc.masterSpreads[i].namePrefix === np) throw new Error("Prefix " + np + " is already used by " + doc.masterSpreads[i].name);
        }
        m.namePrefix = np;` : ''}
      ${has(args.newName) ? `m.baseName = ${jsStr(args.newName)};` : ''}
      "Master renamed: " + old + " -> " + m.name + " (id=" + m.id + ")";
    `;
    return fmt(await run(script), 'Rename Master Spread');
  };

  handlers.delete_master_spread = async (args) => {
    server.validateDestructiveOperation(args, 'DELETE MASTER SPREAD', `master ${args.master} and its items`);
    const script = `
      ${RANGES_JS}
      var doc = __requireDoc();
      var m = __master(doc, ${jsStr(args.master)});
      var name = m.name, used = [], children = [];
      for (var p = 0; p < doc.pages.length; p++) { if (__masterName(doc.pages[p]) === name) used.push(p + 1); }
      for (var i = 0; i < doc.masterSpreads.length; i++) {
        var c = doc.masterSpreads[i];
        try { if (c.id !== m.id && c.appliedMaster && c.appliedMaster.isValid && c.appliedMaster.name === name) children.push(c.name); } catch (e) {}
      }
      var itemCount = m.pageItems.length;
      m.remove();
      "Master deleted: " + name + " (" + itemCount + " item(s)). Pages now without a master: " + __ranges(used) + (children.length ? ". Masters that lost their parent: " + children.join(", ") : "");
    `;
    return fmt(await run(script), 'Delete Master Spread');
  };

  handlers.apply_master_to_pages = async (args) => {
    const positions = server.parsePageRange(has(args.pageRange) ? args.pageRange : 'all');
    const script = `
      ${RANGES_JS}
      var doc = __requireDoc();
      var none = __isNoneMaster(${jsStr(args.master)});
      var m = none ? NothingEnum.NOTHING : __master(doc, ${jsStr(args.master)});
      var positions = ${positions ? jsJson(positions) : 'null'};
      if (positions === null) { positions = []; for (var a = 1; a <= doc.pages.length; a++) positions.push(a); }
      for (var c = 0; c < positions.length; c++) {
        if (positions[c] > doc.pages.length) throw new Error("Page " + positions[c] + " does not exist (document has " + doc.pages.length + " pages)");
      }
      var ids = [];
      for (var i = 0; i < positions.length; i++) {
        var pg = doc.pages[positions[i] - 1];
        pg.appliedMaster = m;
        ids.push(pg.id);
      }
      (none ? "Master removed from" : "Master " + m.name + " applied to") + " pages " + __ranges(positions) + " (page ids " + ids.join(",") + ")";
    `;
    return fmt(await run(script), 'Apply Master');
  };

  handlers.set_master_margins_columns = async (args) => {
    const side = has(args.masterSide) ? args.masterSide : 'both';
    const sets = [];
    for (const k of ['top', 'bottom', 'left', 'right']) {
      if (has(args[k])) {
        const v = jsNum(args[k], k);
        if (v < 0) throw new Error(`${k} must not be negative`);
        sets.push(`mg.${k} = ${v};`);
      }
    }
    if (has(args.columns)) {
      const c = jsNum(args.columns, 'columns');
      if (!(Number.isInteger(c) && c >= 1 && c <= 40)) throw new Error('columns must be a whole number from 1 to 40');
      sets.push(`mg.columnCount = ${c};`);
    }
    if (has(args.columnGutter)) {
      const g = jsNum(args.columnGutter, 'columnGutter');
      if (g < 0) throw new Error('columnGutter must not be negative');
      sets.push(`mg.columnGutter = ${g};`);
    }
    if (!sets.length) throw new Error('Give at least one of top, bottom, left, right, columns, columnGutter');
    const script = `
      var doc = __requireDoc();
      var pages = __masterPages(__master(doc, ${jsStr(args.master)}), ${jsStr(side)});
      var out = [];
      for (var i = 0; i < pages.length; i++) {
        var mg = pages[i].marginPreferences;
        ${sets.join('\n        ')}
        out.push(__where(pages[i]) + " id=" + pages[i].id + ": margins t/b/l/r " + __r(mg.top) + "/" + __r(mg.bottom) + "/" + __r(mg.left) + "/" + __r(mg.right) + " mm, columns " + mg.columnCount + " gutter " + __r(mg.columnGutter) + " mm");
      }
      out.join("\\n");
    `;
    return fmt(await run(script), 'Set Master Margins');
  };

  handlers.override_master_item = async (args) => {
    if (!has(args.itemId) && !args.all) throw new Error('Give itemId, or all: true');
    const script = `
      var doc = __requireDoc();
      var page = __page(doc, ${jsNum(args.pageIndex, 'pageIndex')});
      var shown = page.masterPageItems, out = [], ids = [];
      ${has(args.itemId) && !args.all ? `
        var wanted = ${jsNum(args.itemId, 'itemId')}, item = null;
        for (var i = 0; i < shown.length; i++) { if (shown[i].id === wanted) item = shown[i]; }
        if (!item) {
          for (var j = 0; j < shown.length; j++) ids.push(shown[j].id);
          throw new Error("Item " + wanted + " is not a master item shown on page " + (page.documentOffset + 1) + " (master " + (page.appliedMaster && page.appliedMaster.isValid ? page.appliedMaster.name : "[None]") + "). Master items there: " + (ids.length ? ids.join(", ") : "none"));
        }
        var copy = item.override(page);
        out.push("Overridden: master item " + wanted + " -> " + __describe(copy));
      ` : `
        if (!shown.length) throw new Error("Page " + (page.documentOffset + 1) + " shows no master items");
        var list = [];
        for (var k = 0; k < shown.length; k++) list.push(shown[k]);
        for (var n = 0; n < list.length; n++) {
          try { var c = list[n].override(page); out.push("master item " + list[n].id + " -> " + __describe(c)); }
          catch (e) { out.push("master item " + list[n].id + " not overridden: " + e.message); }
        }
      `}
      out.join("\\n");
    `;
    return fmt(await run(script), 'Override Master Item');
  };

  // ---------------------------------------------------------------- sections and page numbers
  handlers.set_page_numbering = async (args) => {
    const style = has(args.style) ? args.style : 'arabic';
    if (!NUMBER_STYLES[style]) throw new Error(`Invalid style: ${style} (use ${Object.keys(NUMBER_STYLES).join(', ')})`);
    let start = null;
    if (has(args.startNumber)) {
      start = jsNum(args.startNumber, 'startNumber');
      if (!(Number.isInteger(start) && start >= 1)) throw new Error('startNumber must be a whole number from 1');
    }
    const script = `
      var doc = __requireDoc();
      var page = __page(doc, ${jsNum(has(args.pageIndex) ? args.pageIndex : 0, 'pageIndex')});
      var sec = page.appliedSection, created = false;
      if (sec.pageStart.id !== page.id) { sec = doc.sections.add(page); created = true; }
      ${start !== null ? `sec.continueNumbering = false; sec.pageNumberStart = ${start};` : 'sec.continueNumbering = true;'}
      sec.pageNumberStyle = PageNumberStyle.${NUMBER_STYLES[style]};
      ${has(args.prefix) ? `sec.sectionPrefix = ${jsStr(args.prefix)};` : ''}
      ${has(args.includePrefix) ? `sec.includeSectionPrefix = ${args.includePrefix ? 'true' : 'false'};` : ''}
      ${has(args.marker) ? `sec.marker = ${jsStr(args.marker)};` : ''}
      (created ? "Section created" : "Section updated") + " at page " + (page.documentOffset + 1) + " (section id=" + sec.id + "): page names now " + page.name + " to " + doc.pages[doc.pages.length - 1].name + " for the last page";
    `;
    return fmt(await run(script), 'Set Page Numbering');
  };

  handlers.list_sections = async () => {
    const script = `
      var doc = __requireDoc();
      var out = ["=== SECTIONS (" + doc.sections.length + ") ==="];
      for (var i = 0; i < doc.sections.length; i++) {
        var s = doc.sections[i];
        var first = s.pageStart.documentOffset + 1;
        out.push("\\u2022 id=" + s.id + " pages " + first + "-" + (first + s.length - 1) + " (" + s.length + ")" +
          ", numbering " + (s.continueNumbering ? "continued" : "starts at " + s.pageNumberStart) +
          ", style " + String(s.pageNumberStyle).toLowerCase() +
          (s.sectionPrefix ? ", prefix " + JSON_STR(s.sectionPrefix) + (s.includeSectionPrefix ? " (shown)" : " (not shown)") : "") +
          (s.marker ? ", marker " + JSON_STR(s.marker) : "") +
          ", page names " + s.pageStart.name + "...");
      }
      out.join("\\n");
    `;
    return fmt(await run(script), 'List Sections');
  };

  // ---------------------------------------------------------------- text variables
  handlers.list_text_variables = async () => {
    const script = `
      var doc = __requireDoc();
      var out = ["=== TEXT VARIABLES (" + doc.textVariables.length + ") ==="];
      for (var i = 0; i < doc.textVariables.length; i++) {
        var v = doc.textVariables[i], d = "";
        try {
          var o = v.variableOptions;
          if (v.variableType === VariableTypes.CUSTOM_TEXT_TYPE) d = "text " + JSON_STR(o.contents);
          else if (v.variableType === VariableTypes.LAST_PAGE_NUMBER_TYPE) d = "scope " + (o.scope === VariableScopes.DOCUMENT_SCOPE ? "document" : "section");
          else if (o.format !== undefined) d = "format " + JSON_STR(o.format);
          if (o.textBefore) d += " before " + JSON_STR(o.textBefore);
          if (o.textAfter) d += " after " + JSON_STR(o.textAfter);
        } catch (e) {}
        var n = 0;
        try { n = v.associatedInstances.length; } catch (e) {}
        out.push("\\u2022 " + v.name + " (" + String(v.variableType).toLowerCase() + (d ? ", " + d : "") + ") used " + n + "x" +
          (__isTotalPagesVar(v) ? "  [used for <?last_page?>]" : ""));
      }
      out.join("\\n");
    `;
    return fmt(await run(script), 'List Text Variables');
  };

  handlers.create_text_variable = async (args) => {
    const type = VARIABLE_TYPES[args.type];
    if (!type) throw new Error(`Invalid type: ${args.type} (use ${Object.keys(VARIABLE_TYPES).join(', ')})`);
    const opts = [];
    if (args.type === 'custom_text') {
      if (!has(args.text)) throw new Error('custom_text needs text');
      opts.push(`o.contents = ${jsStr(args.text)};`);
    }
    if (args.type === 'last_page_number') {
      opts.push(`o.scope = VariableScopes.${(args.scope || 'document') === 'section' ? 'SECTION_SCOPE' : 'DOCUMENT_SCOPE'};`);
    }
    if (/_date$/.test(args.type) && has(args.format)) opts.push(`o.format = ${jsStr(args.format)};`);
    if (/^running_header/.test(args.type)) {
      if (!has(args.style)) throw new Error(`${args.type} needs style`);
      opts.push(args.type === 'running_header_paragraph'
        ? `o.appliedParagraphStyle = __pstyle(doc, ${jsStr(args.style)});`
        : `o.appliedCharacterStyle = __cstyle(doc, ${jsStr(args.style)});`);
    }
    if (has(args.textBefore)) opts.push(`o.textBefore = ${jsStr(args.textBefore)};`);
    if (has(args.textAfter)) opts.push(`o.textAfter = ${jsStr(args.textAfter)};`);
    const script = `
      var doc = __requireDoc();
      var name = ${jsStr(args.name)};
      if (doc.textVariables.itemByName(name).isValid) throw new Error("A text variable named " + name + " already exists. Variables: " + __names(doc.textVariables));
      var v = doc.textVariables.add({ name: name, variableType: VariableTypes.${type} });
      try {
        var o = v.variableOptions;
        ${opts.join('\n        ')}
      } catch (e) { v.remove(); throw e; }
      "Text variable created: " + v.name + ". Insert it with <?var:" + v.name + "?> or insert_text_variable.";
    `;
    return fmt(await run(script), 'Create Text Variable');
  };

  handlers.insert_text_variable = async (args) => {
    const offset = has(args.offset) ? jsNum(args.offset, 'offset') : null;
    if (offset !== null && !(Number.isInteger(offset) && offset >= 0)) throw new Error('offset must be a whole number from 0');
    const position = has(args.position) ? args.position : 'end';
    if (!['end', 'start'].includes(position)) throw new Error(`Invalid position: ${position}`);
    const script = `
      var doc = __requireDoc();
      var v = __textVar(doc, ${jsStr(args.variable)});
      var frame = ${server.frameExpr(args)};
      var story = frame.parentStory;
      var ip;
      ${offset !== null ? `
        if (${offset} > story.characters.length) throw new Error("offset ${offset} is beyond the end of the story (" + story.characters.length + " characters)");
        ip = story.insertionPoints[${offset}];` : position === 'start' ? 'ip = story.insertionPoints[0];' : 'ip = story.insertionPoints.item(-1);'}
      var inst = ip.textVariableInstances.add({ associatedTextVariable: v });
      "Text variable " + v.name + " inserted in frame id=" + frame.id + " (instance id=" + inst.id + ", shows " + JSON_STR(inst.resultText) + ") " + __overflowNote(frame);
    `;
    return fmt(await run(script), 'Insert Text Variable');
  };

  // ---------------------------------------------------------------- language
  const LANG_JS = `
    function __language(spec) {
      var all = app.languagesWithVendors, s = String(spec).toLowerCase(), i;
      for (i = 0; i < all.length; i++) { if (String(all[i].name).toLowerCase() === s) return all[i]; }
      for (i = 0; i < all.length; i++) { try { if (String(all[i].icuLocaleName).toLowerCase() === s) return all[i]; } catch (e) {} }
      var hits = [];
      for (i = 0; i < all.length; i++) {
        var code = "";
        try { code = String(all[i].icuLocaleName); } catch (e) {}
        if (String(all[i].name).toLowerCase().indexOf(s) !== -1 || code.toLowerCase().indexOf(s) !== -1) hits.push(all[i].name + " (" + code + ")");
      }
      throw new Error("Language not found: " + spec + (hits.length ? ". Did you mean: " + hits.slice(0, 12).join("; ") : ". Use list_languages to see the names and codes"));
    }
  `;

  handlers.list_languages = async (args) => {
    const script = `
      var all = app.languagesWithVendors, q = ${has(args.search) ? jsStr(String(args.search).toLowerCase()) : 'null'}, out = [];
      for (var i = 0; i < all.length; i++) {
        var code = "";
        try { code = String(all[i].icuLocaleName); } catch (e) {}
        var line = all[i].name + (code ? " (" + code + ")" : "");
        if (q === null || line.toLowerCase().indexOf(q) !== -1) out.push(line);
      }
      "=== LANGUAGES (" + out.length + " of " + all.length + ") ===\\n" + out.join("\\n");
    `;
    return fmt(await run(script), 'List Languages');
  };

  handlers.set_document_language = async (args) => {
    const script = `
      ${LANG_JS}
      var doc = __requireDoc();
      var lang = __language(${jsStr(args.language)});
      var done = [];
      doc.textDefaults.appliedLanguage = lang;
      done.push("text defaults");
      var basic = doc.paragraphStyles[0];
      try { basic.appliedLanguage = lang; done.push(basic.name); } catch (e) {}
      ${args.paragraphStyles !== false ? `
        var n = 0;
        var styles = doc.allParagraphStyles;
        for (var i = 0; i < styles.length; i++) { try { styles[i].appliedLanguage = lang; n++; } catch (e) {} }
        done.push(n + " paragraph style(s)");` : ''}
      ${args.existingText !== false ? `
        var st = 0;
        for (var j = 0; j < doc.stories.length; j++) { try { doc.stories[j].texts[0].appliedLanguage = lang; st++; } catch (e) {} }
        done.push("text of " + st + " stor(y/ies)");` : ''}
      "Language set to " + lang.name + ": " + done.join(", ");
    `;
    return fmt(await run(script), 'Set Document Language');
  };

  handlers.set_style_language = async (args) => {
    const ps = args.paragraphStyles || [];
    const cs = args.characterStyles || [];
    if (!ps.length && !cs.length) throw new Error('Give paragraphStyles and/or characterStyles');
    const script = `
      ${LANG_JS}
      var doc = __requireDoc();
      var lang = __language(${jsStr(args.language)});
      var pNames = ${jsJson(ps)}, cNames = ${jsJson(cs)}, targets = [], missing = [], i;
      for (i = 0; i < pNames.length; i++) { var p = doc.paragraphStyles.itemByName(pNames[i]); if (p.isValid) targets.push(p); else missing.push("paragraph style " + pNames[i]); }
      for (i = 0; i < cNames.length; i++) { var c = doc.characterStyles.itemByName(cNames[i]); if (c.isValid) targets.push(c); else missing.push("character style " + cNames[i]); }
      if (missing.length) throw new Error("Not found: " + missing.join(", ") + ". Paragraph styles: " + __names(doc.paragraphStyles) + ". Character styles: " + __names(doc.characterStyles));
      var names = [];
      for (i = 0; i < targets.length; i++) { targets[i].appliedLanguage = lang; names.push(targets[i].name); }
      "Language " + lang.name + " set on: " + names.join(", ");
    `;
    return fmt(await run(script), 'Set Style Language');
  };

  // ---------------------------------------------------------------- threads and stories
  const STORY_JS = `
    function __storyFrames(story) {
      var tc = story.textContainers, a = [];
      for (var i = 0; i < tc.length; i++) {
        var f = tc[i];
        var w = "";
        try { w = __where(f.parentPage); } catch (e) { w = "page=pasteboard"; }
        a.push(f.id + " (" + w + ")");
      }
      return a;
    }
  `;

  handlers.thread_text_frames = async (args) => {
    const ids = args.frameIds.map((v, i) => jsNum(v, `frameIds[${i}]`));
    if (ids.length < 2) throw new Error('frameIds needs at least 2 frames');
    if (new Set(ids).size !== ids.length) throw new Error('frameIds contains the same frame twice');
    const script = `
      ${STORY_JS}
      var doc = __requireDoc();
      var ids = ${jsJson(ids)}, frames = [], i;
      for (i = 0; i < ids.length; i++) frames.push(__textFrame(doc, ids[i], null, null));
      // check everything before linking anything
      for (i = 0; i < frames.length - 1; i++) {
        var a = frames[i], b = frames[i + 1];
        if (a.nextTextFrame && a.nextTextFrame.isValid && a.nextTextFrame.id !== b.id) throw new Error("Frame " + a.id + " already continues in frame " + a.nextTextFrame.id);
        if (b.previousTextFrame && b.previousTextFrame.isValid && b.previousTextFrame.id !== a.id) throw new Error("Frame " + b.id + " is already threaded from frame " + b.previousTextFrame.id);
        if (!(b.previousTextFrame && b.previousTextFrame.isValid) && b.parentStory.contents.length > 0) throw new Error("Frame " + b.id + " already has text; only empty frames can be threaded after another frame");
        if (b.parentStory.id === a.parentStory.id && !(a.nextTextFrame && a.nextTextFrame.isValid && a.nextTextFrame.id === b.id)) throw new Error("Frames " + a.id + " and " + b.id + " are already in the same story");
      }
      for (i = 0; i < frames.length - 1; i++) {
        if (!(frames[i].nextTextFrame && frames[i].nextTextFrame.isValid && frames[i].nextTextFrame.id === frames[i + 1].id)) frames[i].nextTextFrame = frames[i + 1];
      }
      var story = frames[0].parentStory;
      var last = story.textContainers[story.textContainers.length - 1];
      "Threaded: story id=" + story.id + " frames " + __storyFrames(story).join(" -> ") + ", " + story.characters.length + " characters, overflows=" + last.overflows;
    `;
    return fmt(await run(script), 'Thread Text Frames');
  };

  handlers.list_text_threads = async (args) => {
    const script = `
      ${STORY_JS}
      var doc = __requireDoc();
      var out = [], n = 0;
      for (var i = 0; i < doc.stories.length; i++) {
        var s = doc.stories[i], tc = s.textContainers;
        if (!tc.length) continue;
        if (tc.length < 2 && !${args.includeSingle ? 'true' : 'false'}) continue;
        n++;
        var last = tc[tc.length - 1], ov = false;
        try { ov = last.overflows; } catch (e) {}
        out.push("\\u2022 story id=" + s.id + ": " + __storyFrames(s).join(" -> ") + ", " + s.characters.length + " characters, overflows=" + ov);
      }
      "=== TEXT THREADS (" + n + ") ===" + (out.length ? "\\n" + out.join("\\n") : "\\nNo story runs through more than one frame.");
    `;
    return fmt(await run(script), 'List Text Threads');
  };

  handlers.set_story = async (args) => {
    const paras = args.paragraphs;
    if (!paras.length) throw new Error('paragraphs is empty');
    const prepared = paras.map((p, i) => {
      if (!p || typeof p !== 'object') throw new Error(`paragraphs[${i}] must be an object { style, text }`);
      if (typeof p.style !== 'string' || !p.style) throw new Error(`paragraphs[${i}].style must be a paragraph style name`);
      if (typeof p.text !== 'string') throw new Error(`paragraphs[${i}].text must be a string`);
      if (has(p.characterStyle) && typeof p.characterStyle !== 'string') throw new Error(`paragraphs[${i}].characterStyle must be a string`);
      // inside one paragraph every line break is a forced line break
      return { style: p.style, cstyle: p.characterStyle || null, segs: text(p.text, 'forced') };
    });
    // One segment list for the whole story, paragraphs separated by returns
    const all = [];
    prepared.forEach((p, i) => { if (i > 0) all.push(['t', '\r']); all.push(...p.segs); });
    const script = `
      ${STORY_JS}
      var doc = __requireDoc();
      var frame = ${server.frameExpr(args)};
      var story = frame.parentStory;
      var spec = ${jsJson(prepared.map((p) => [p.style, p.cstyle]))};
      var pst = [], cst = [], missing = [], i;
      for (i = 0; i < spec.length; i++) {
        var ps = doc.paragraphStyles.itemByName(spec[i][0]);
        if (!ps.isValid) missing.push("paragraph style " + spec[i][0]);
        pst.push(ps);
        var cs = null;
        if (spec[i][1] !== null) { cs = doc.characterStyles.itemByName(spec[i][1]); if (!cs.isValid) missing.push("character style " + spec[i][1]); }
        cst.push(cs);
      }
      if (missing.length) throw new Error("Not found: " + missing.join(", ") + ". Paragraph styles: " + __names(doc.paragraphStyles) + ". Character styles: " + __names(doc.characterStyles));
      __setStorySegments(doc, story, ${jsJson(all)});
      if (story.paragraphs.length < spec.length) throw new Error("Expected " + spec.length + " paragraphs but the story has " + story.paragraphs.length);
      for (i = 0; i < spec.length; i++) {
        var para = story.paragraphs[i];
        para.applyParagraphStyle(pst[i], true);
        if (cst[i]) para.applyCharacterStyle(cst[i]);
      }
      var tc = story.textContainers, last = tc[tc.length - 1];
      "Story set in frame id=" + frame.id + ": " + spec.length + " paragraphs, story id=" + story.id + ", frames " + __storyFrames(story).join(" -> ") + ", overflows=" + last.overflows +
        (last.overflows ? " (text does not fit - enlarge or thread the frames)" : "");
    `;
    return fmt(await run(script), 'Set Story');
  };

  return { definitions, handlers };
}

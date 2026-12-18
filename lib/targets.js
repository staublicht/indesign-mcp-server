// Creating items on master pages and/or a given layer.
//
// create_text_frame, create_rectangle, create_ellipse, create_line and place_image take
// optional `master`, `masterSide` and `layer`. Their scripts look up the target page with
// exactly one `__page(doc, ...)` call; targetScript() swaps that lookup for each master page
// and runs the script once per page. Without master/layer the script is returned unchanged.

import { jsStr } from './script-runtime.js';

export const TARGET_PROPS = {
  master: { type: 'string', description: 'Create on this master instead of a document page ("A-Master", or its prefix "A"); pageIndex is then ignored. Master items appear on every page that uses the master.' },
  masterSide: { type: 'string', enum: ['both', 'left', 'right'], description: 'For a two-page master: which master page gets the item (both = one item per page, same position on each).', default: 'both' },
  layer: { type: 'string', description: 'Layer to create the item on (default: the active layer)' },
};

const PAGE_LOOKUP = /__page\(doc, [^)]*\)/g;

export function targetScript(args, script) {
  const has = (v) => v !== undefined && v !== null && v !== '';
  if (!has(args.master) && !has(args.layer)) return script;
  const side = has(args.masterSide) ? args.masterSide : 'both';
  if (!['both', 'left', 'right'].includes(side)) throw new Error(`Invalid masterSide: ${side} (use both, left or right)`);

  let body = script;
  if (has(args.master)) {
    const found = script.match(PAGE_LOOKUP) || [];
    if (found.length !== 1) throw new Error(`internal: expected one page lookup in the script, found ${found.length}`);
    body = script.replace(PAGE_LOOKUP, '__tpage');
  }
  const runBody = has(args.master)
    ? `var __tps = __masterPages(__master(doc, ${jsStr(args.master)}), ${jsStr(side)});
        for (var __k = 0; __k < __tps.length; __k++) {
          var __tpage = __tps[__k];
          __out.push(String(eval(${jsStr(body)})));
        }`
    : `__out.push(String(eval(${jsStr(body)})));`;

  // New page items go to the document's active layer: switch it for the call and restore it after
  return `
      var doc = __requireDoc();
      var __out = [], __prevLayer = null;
      ${has(args.layer) ? `
        var __lay = __layer(doc, ${jsStr(args.layer)});
        if (__lay.locked) throw new Error("Layer " + __lay.name + " is locked");
        __prevLayer = doc.activeLayer;
      ` : ''}
      try {
        ${has(args.layer) ? 'doc.activeLayer = __lay;' : ''}
        ${runBody}
      } finally {
        if (__prevLayer) { try { doc.activeLayer = __prevLayer; } catch (e) {} }
      }
      __out.join("\\n");
    `;
}

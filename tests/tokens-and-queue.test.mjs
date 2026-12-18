#!/usr/bin/env node
// Offline tests (no InDesign needed): text tokens, master/layer targeting, argument validation
// of the layout tools, and the script queue (parallel calls, cancellation, timeouts).
//   node tests/tokens-and-queue.test.mjs

import { parseTokens, hasTokens } from '../lib/text-tokens.js';
import { targetScript } from '../lib/targets.js';
import { pickAppName, DEFAULT_APP_NAME } from '../lib/app-name.js';

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ok    ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e.message}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };
const same = (a, b, m) => assert(JSON.stringify(a) === JSON.stringify(b), `${m}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const throws = (fn, re, m) => {
  try { fn(); } catch (e) { assert(re.test(e.message), `${m}: ${e.message}`); return; }
  throw new Error(`${m}: did not throw`);
};

console.log('\nText tokens');
await test('plain text is one segment and has no tokens', () => {
  assert(!hasTokens('Seite 1 von 8'), 'no tokens');
  same(parseTokens('Seite 1 von 8'), [['t', 'Seite 1 von 8']], 'segments');
});
await test('page numbers, markers, total pages and variables', () => {
  same(parseTokens('Seite <?page_number?> von <?last_page?>'), [['t', 'Seite '], ['s', 'AUTO_PAGE_NUMBER'], ['t', ' von '], ['l', '']], 'page x of y');
  same(parseTokens('<?next_page?><?previous_page?><?section_marker?>'), [['s', 'NEXT_PAGE_NUMBER'], ['s', 'PREVIOUS_PAGE_NUMBER'], ['s', 'SECTION_MARKER']], 'specials');
  same(parseTokens('<?var:Chapter Title?>!'), [['v', 'Chapter Title'], ['t', '!']], 'variable');
  same(parseTokens('< ?page_number? >'), [['t', '< ?page_number? >']], 'not a token');
});
await test('<?? is a literal <?', () => {
  same(parseTokens('a <??xml?> b'), [['t', 'a <?xml?> b']], 'escaped');
  same(parseTokens('<??<?page_number?>'), [['t', '<?'], ['s', 'AUTO_PAGE_NUMBER']], 'escape then token');
});
await test('unknown and unclosed tokens are errors that list the tokens', () => {
  throws(() => parseTokens('<?page?>'), /Unknown token <\?page\?>.*page_number/, 'unknown');
  throws(() => parseTokens('a <?page_number'), /Unclosed token/, 'unclosed');
  throws(() => parseTokens('<?var:?>'), /Unknown token/, 'empty variable');
  throws(() => parseTokens('<?page\n_number?>'), /Unclosed token/, 'newline inside');
});

console.log('\nMaster and layer targeting');
const SCRIPT = 'var doc = __requireDoc();\nvar page = __page(doc, 2);\nvar f = page.textFrames.add();\n"ok";';
await test('without master or layer the script is unchanged', () => {
  assert(targetScript({ pageIndex: 2 }, SCRIPT) === SCRIPT, 'unchanged');
});
await test('master replaces the page lookup and loops over the master pages', () => {
  const out = targetScript({ master: 'A-Master', masterSide: 'left' }, SCRIPT);
  assert(/__masterPages\(__master\(doc, "A-Master"\), "left"\)/.test(out), out);
  assert(!/__page\(doc, 2\)/.test(out.replace(/eval\(".*"\)/s, '')), 'outer script has no page lookup');
  assert(/__tpage/.test(out), 'uses the master page');
});
await test('layer switches and restores the active layer', () => {
  const out = targetScript({ layer: 'Back"ground' }, SCRIPT);
  assert(/__layer\(doc, "Back\\"ground"\)/.test(out) && /doc\.activeLayer = __prevLayer/.test(out), out);
});
await test('a bad masterSide or a script without exactly one page lookup is refused', () => {
  throws(() => targetScript({ master: 'A', masterSide: 'top' }, SCRIPT), /masterSide/, 'side');
  throws(() => targetScript({ master: 'A' }, 'var x = 1;'), /one page lookup/, 'no lookup');
});

console.log('\nInDesign version');
await test('INDESIGN_APP_NAME wins, then the newest running, then the newest installed', () => {
  const both = ['Adobe InDesign 2026', 'Adobe InDesign 2027'];
  same(pickAppName({ env: 'Adobe InDesign 2025', running: both, installed: both }), 'Adobe InDesign 2025', 'env');
  same(pickAppName({ running: ['Adobe InDesign 2026'], installed: both }), 'Adobe InDesign 2026', 'running beats installed');
  same(pickAppName({ running: both, installed: both }), 'Adobe InDesign 2027', 'newest running');
  same(pickAppName({ running: [], installed: ['Adobe InDesign 2026', 'Adobe InDesign 2027', 'Adobe InDesign 2027 Prerelease'] }), 'Adobe InDesign 2027', 'newest installed');
  same(pickAppName({ running: [], installed: [] }), DEFAULT_APP_NAME, 'fallback');
});

// ---------------------------------------------------------------- server-level tests
const { InDesignMCPServer } = await import('../index.js');
const server = new InDesignMCPServer();
const callHandler = server.server._requestHandlers.get('tools/call');
const call = (name, args, extra = {}) => callHandler({ method: 'tools/call', params: { name, arguments: args } }, extra);
const errorOf = async (p) => { try { await p; } catch (e) { return e.message; } return null; };

console.log('\nLayout tool validation (nothing reaches InDesign)');
{
  let ran = 0;
  const realExec = server.executeInDesignScript;
  server.executeInDesignScript = async () => { ran++; return 'ok'; };
  await test('delete_master_spread needs confirmDestructive', async () => {
    assert(/confirm/i.test(await errorOf(call('delete_master_spread', { master: 'A-Master' }))), 'refused');
  });
  await test('bad values are refused before any script runs', async () => {
    const cases = [
      ['create_master_spread', { prefix: 'TOOLONG' }, /prefix/],
      ['create_master_spread', { prefix: 'B', pages: 0 }, /pages/],
      ['apply_master_to_pages', { master: 'A', pageRange: '3-1' }, /pageRange/],
      ['set_master_margins_columns', { master: 'A' }, /at least one/],
      ['set_master_margins_columns', { master: 'A', columns: 2.5 }, /columns/],
      ['set_page_numbering', { startNumber: 0 }, /startNumber/],
      ['set_page_numbering', { style: 'klingon' }, /style/],
      ['create_text_variable', { name: 'X', type: 'custom_text' }, /needs text/],
      ['thread_text_frames', { frameIds: [1] }, /at least 2/],
      ['thread_text_frames', { frameIds: [1, 1] }, /twice/],
      ['set_story', { frameId: 1, paragraphs: [] }, /empty/],
      ['set_story', { frameId: 1, paragraphs: [{ text: 'x' }] }, /style/],
      ['set_story', { frameId: 1, paragraphs: [{ style: 'Body', text: '<?pagenumber?>' }] }, /Unknown token/],
      ['create_text_frame', { content: '<?oops?>' }, /Unknown token/],
      ['create_text_frame', { content: 'x', columns: 0 }, /columns/],
      ['create_text_frame', { content: 'x', master: 'A', masterSide: 'middle' }, /masterSide/],
      ['override_master_item', { pageIndex: 0 }, /itemId/],
      ['set_style_language', { language: 'de_DE_2006' }, /paragraphStyles/],
    ];
    ran = 0;
    for (const [tool, args, re] of cases) {
      const msg = await errorOf(call(tool, args));
      assert(msg && re.test(msg), `${tool} ${JSON.stringify(args)}: ${msg}`);
    }
    assert(ran === 0, `no script ran (ran ${ran})`);
  });
  server.executeInDesignScript = realExec;
}

console.log('\nScript queue');
{
  const log = [];
  let active = 0;
  server.executeAppleScript = async (src) => {
    active++;
    assert(active === 1, 'two scripts ran at the same time');
    log.push('start');
    await new Promise((r) => setTimeout(r, 60));
    log.push('end');
    active--;
    return '';
  };
  await test('two calls started at the same time both return, one after the other', async () => {
    log.length = 0;
    const [a, b] = await Promise.all([call('list_layers', {}), call('list_sections', {})]);
    assert(a.content && b.content, 'both returned a result');
    same(log, ['start', 'end', 'start', 'end'], 'serialised');
  });
  await test('a call cancelled while it waits never starts and says so', async () => {
    log.length = 0;
    const ac = new AbortController();
    const first = call('list_layers', {});
    const second = errorOf(call('list_sections', {}, { signal: ac.signal }));
    ac.abort();
    await first;
    const msg = await second;
    assert(/Cancelled by the client before it started; nothing was changed/.test(msg || ''), msg);
    same(log, ['start', 'end'], 'only the first ran');
  });
  await test('a failing call does not stop the next one', async () => {
    let n = 0;
    server.executeAppleScript = async () => { n++; if (n === 1) throw new Error('boom'); return ''; };
    const [x, y] = await Promise.all([errorOf(call('list_layers', {})), call('list_sections', {})]);
    assert(/boom/.test(x || ''), `first failed: ${x}`);
    const kept = (x || '').match(/\[debug script: ([^\]]+)\]/)?.[1];
    if (kept) (await import('fs')).default.rmSync(kept, { force: true });
    assert(y.content, 'second returned');
  });
}

console.log(`\n${passed} passed${failed ? `, ${failed} failed` : ''}`);
process.exit(failed ? 1 : 0);

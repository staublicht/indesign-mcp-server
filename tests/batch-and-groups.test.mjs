#!/usr/bin/env node
// Offline tests (no InDesign needed) for the batch tool and the INDESIGN_TOOLS filter.
//   node tests/batch-and-groups.test.mjs

import { toolFilter, TOOL_GROUPS } from '../lib/tool-groups.js';

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ok    ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e.message}`); }
}
const assert = (c, m) => { if (!c) throw new Error(m); };

const { InDesignMCPServer } = await import('../index.js');
const makeServer = (tools) => {
  const saved = process.env.INDESIGN_TOOLS;
  if (tools === undefined) delete process.env.INDESIGN_TOOLS; else process.env.INDESIGN_TOOLS = tools;
  const s = new InDesignMCPServer();
  if (saved === undefined) delete process.env.INDESIGN_TOOLS; else process.env.INDESIGN_TOOLS = saved;
  s.ran = [];
  s.executeInDesignScript = async (script) => { s.ran.push(script); return 'ok'; };
  s.executeAppleScript = async () => 'ok';
  const call = (name, args) => s.server._requestHandlers.get('tools/call')({ method: 'tools/call', params: { name, arguments: args } }, {});
  const list = async () => (await s.server._requestHandlers.get('tools/list')({ method: 'tools/list', params: {} }, {})).tools.map((t) => t.name);
  return { s, call, list };
};

console.log('\nBatch');
await test('runs every step in order and returns one result per step', async () => {
  const { s, call } = makeServer();
  const r = await call('batch', { steps: [{ tool: 'get_document_info' }, { tool: 'add_page', arguments: { position: 'end' } }, { tool: 'list_layers' }] });
  assert(!r.isError, 'no error');
  assert(s.ran.length === 3, `three scripts ran, got ${s.ran.length}`);
  const text = r.content.map((c) => c.text).join('\n');
  assert(/\[1\/3\] get_document_info/.test(text) && /\[3\/3\] list_layers/.test(text), text);
});
await test('a bad step is rejected before anything runs', async () => {
  const { s, call } = makeServer();
  let msg = '';
  try { await call('batch', { steps: [{ tool: 'get_document_info' }, { tool: 'add_page', arguments: { pageIndex: 'many' } }] }); } catch (e) { msg = e.message; }
  assert(/Step 2 \(add_page\).*pageIndex/.test(msg), `validation error names the step: ${msg}`);
  assert(s.ran.length === 0, 'nothing ran');
});
await test('batch and execute_indesign_code cannot be steps; unknown tools are refused', async () => {
  const { call } = makeServer();
  for (const tool of ['batch', 'execute_indesign_code', 'no_such_tool']) {
    let msg = '';
    try { await call('batch', { steps: [{ tool }] }); } catch (e) { msg = e.message; }
    assert(/Step 1/.test(msg), `${tool} refused: ${msg}`);
  }
});
await test('stops at the first failure, or continues with continueOnError', async () => {
  const { s, call } = makeServer();
  let n = 0;
  s.executeInDesignScript = async () => { n++; if (n === 2) throw new Error('boom'); return 'ok'; };
  let r = await call('batch', { steps: [{ tool: 'list_layers' }, { tool: 'list_layers' }, { tool: 'list_layers' }] });
  assert(r.isError && n === 2, `stopped after step 2 (ran ${n})`);
  assert(r.content.some((c) => /FAILED: boom/.test(c.text)) && r.content.some((c) => /steps 3-3 were not run/.test(c.text)), 'failure and skipped steps reported');
  n = 0;
  r = await call('batch', { steps: [{ tool: 'list_layers' }, { tool: 'list_layers' }, { tool: 'list_layers' }], continueOnError: true });
  assert(r.isError && n === 3, `all three ran (ran ${n})`);
});
await test('confirmDestructive is still required inside a batch', async () => {
  const { s, call } = makeServer();
  const r = await call('batch', { steps: [{ tool: 'delete_page', arguments: { pageIndex: 0 } }] });
  assert(r.isError && /confirm/i.test(r.content[0].text), r.content[0].text);
  assert(s.ran.length === 0, 'nothing ran');
});

console.log('\nTool groups (INDESIGN_TOOLS)');
await test('unset lists every tool', async () => {
  const { list } = makeServer(undefined);
  assert((await list()).length > 90, 'all tools');
});
await test('groups and single tool names limit the list; batch is always there', async () => {
  const { list, call } = makeServer('pages, render_preview');
  const names = await list();
  assert(names.includes('add_page') && names.includes('render_preview') && names.includes('batch'), names.join(','));
  assert(!names.includes('create_text_frame'), 'text tools hidden');
  let msg = '';
  try { await call('create_text_frame', { content: 'x' }); } catch (e) { msg = e.message; }
  assert(/not enabled/.test(msg), msg);
  msg = '';
  try { await call('batch', { steps: [{ tool: 'create_text_frame', arguments: { content: 'x' } }] }); } catch (e) { msg = e.message; }
  assert(/not enabled/.test(msg), `hidden tools are refused inside batch too: ${msg}`);
});
await test('unknown entries produce a warning', async () => {
  const f = toolFilter('pages,nonsense', ['add_page']);
  assert(f.warnings.length === 1 && /nonsense/.test(f.warnings[0]), f.warnings.join());
});
await test('every listed tool belongs to exactly one group', async () => {
  const { list } = makeServer(undefined);
  const grouped = TOOL_GROUPS.flatMap(([, , n]) => n);
  const names = await list();
  const missing = names.filter((n) => !grouped.includes(n));
  const dup = grouped.filter((n, i) => grouped.indexOf(n) !== i);
  assert(!missing.length, `not in a group: ${missing.join(', ')}`);
  assert(!dup.length, `in two groups: ${dup.join(', ')}`);
});

console.log(`\n${passed} passed${failed ? `, ${failed} failed` : ''}`);
process.exit(failed ? 1 : 0);

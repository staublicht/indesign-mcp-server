#!/usr/bin/env node
// Regenerates the tool reference in README.md from the server's own tool schemas.
//   npm run docs
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { TOOL_GROUPS } from '../lib/tool-groups.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATEGORIES = TOOL_GROUPS.map(([, title, names]) => [title, names]);

const client = new Client({ name: 'docs', version: '1' }, { capabilities: {} });
await client.connect(new StdioClientTransport({ command: 'node', args: [path.join(root, 'index.js')], env: { ...process.env, INDESIGN_TOOLS: '' } }));
const { tools } = await client.listTools();
await client.close();

const byName = new Map(tools.map((t) => [t.name, t]));
const listed = new Set(CATEGORIES.flatMap(([, names]) => names));
const other = tools.map((t) => t.name).filter((n) => !listed.has(n));
if (other.length) CATEGORIES.push(['Other', other]);

const esc = (s = '') => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
let md = `_${tools.length} tools. Generated from the server's tool schemas by \`npm run docs\`._\n`;
for (const [title, names] of CATEGORIES) {
  const present = names.filter((n) => byName.has(n));
  if (!present.length) continue;
  md += `\n### ${title}\n`;
  for (const name of present) {
    const t = byName.get(name);
    const props = t.inputSchema?.properties || {};
    const required = new Set(t.inputSchema?.required || []);
    md += `\n#### \`${name}\`\n\n${esc(t.description)}\n`;
    const keys = Object.keys(props);
    if (!keys.length) { md += '\n_No parameters._\n'; continue; }
    md += '\n| Parameter | Type | Description |\n|---|---|---|\n';
    for (const k of keys) {
      const p = props[k];
      let type = p.type === 'array' ? `${p.items?.type || 'any'}[]` : p.type || 'any';
      if (p.enum) type = p.enum.map((v) => `\`${v}\``).join(' \\| ');
      const def = p.default !== undefined ? ` Default: \`${JSON.stringify(p.default)}\`.` : '';
      md += `| \`${k}\`${required.has(k) ? ' *(required)*' : ''} | ${type} | ${esc(p.description)}${def} |\n`;
    }
  }
}

const readmePath = path.join(root, 'README.md');
let readme = fs.readFileSync(readmePath, 'utf8');
// keep the tool count in the README intro in sync
readme = readme.replace(/with \*\*\d+ tools\*\*/, `with **${tools.length} tools**`);
const start = '<!-- TOOLS:START -->';
const end = '<!-- TOOLS:END -->';
if (!readme.includes(start) || !readme.includes(end)) throw new Error('README.md is missing the TOOLS markers');
fs.writeFileSync(readmePath, readme.slice(0, readme.indexOf(start) + start.length) + '\n' + md + '\n' + readme.slice(readme.indexOf(end)));
console.log(`README.md updated with ${tools.length} tools`);

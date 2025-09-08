#!/usr/bin/env node
// Lightweight validator to ensure mcp.json matches runtime tools in src/index.ts

import { readFile } from 'fs/promises';
import path from 'path';
import url from 'url';

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));

async function main() {
  const repoRoot = path.resolve(__dirname, '..');
  const mcpPath = path.join(repoRoot, 'mcp.json');
  const serverPath = path.join(repoRoot, 'src', 'index.ts');

  const [mcpRaw, serverRaw] = await Promise.all([
    readFile(mcpPath, 'utf-8'),
    readFile(serverPath, 'utf-8'),
  ]);

  // Parse mcp.json
  let mcp;
  try { mcp = JSON.parse(mcpRaw); } catch (e) { throw new Error('Invalid mcp.json'); }
  const manifestTools = (mcp.tools || []).map(t => ({
    name: t.name,
    properties: Object.keys((t.parameters || {}).properties || {}),
    required: (t.parameters || {}).required || [],
  }));

  // Extract tool names from server by regex (filter mongodb-*)
  const nameRegex = /name:\s*'([^']+)'/g;
  const serverNames = [];
  let m;
  while ((m = nameRegex.exec(serverRaw)) !== null) {
    const n = m[1];
    if (n.startsWith('mongodb-')) serverNames.push(n);
  }
  // Unique set
  const runtimeTools = Array.from(new Set(serverNames));

  const manifestNames = manifestTools.map(t => t.name).filter(Boolean);

  // Compare sets
  const missingInManifest = runtimeTools.filter(n => !manifestNames.includes(n));
  const extraInManifest = manifestNames.filter(n => !runtimeTools.includes(n));

  // Expected schema keys (derived from src/index.ts as of v1.4.1)
  const expected = {
    'mongodb-search': { props: ['query', 'limit'], required: ['query'] },
    'mongodb-mmr-search': { props: ['query', 'limit', 'fetchK', 'lambdaMult'], required: ['query'] },
    'mongodb-fetch-full-context': { props: ['filename', 'product', 'removeOverlap'], required: ['filename', 'product'] },
    'mongodb-status': { props: [], required: [] },
  };

  const schemaIssues = [];
  for (const t of manifestTools) {
    if (!t?.name || !expected[t.name]) continue;
    const exp = expected[t.name];
    const hasAllProps = exp.props.every(p => t.properties.includes(p));
    const noUnexpected = t.properties.every(p => exp.props.includes(p));
    const requiredOk = Array.isArray(t.required) && exp.required.every(r => t.required.includes(r));
    if (!hasAllProps || !noUnexpected || !requiredOk) {
      schemaIssues.push({ name: t.name, manifest: t, expected: exp });
    }
  }

  const ok = missingInManifest.length === 0 && extraInManifest.length === 0 && schemaIssues.length === 0;

  if (ok) {
    console.log('✅ mcp.json matches runtime tool list and schemas.');
    console.log('Tools:', runtimeTools.join(', '));
    process.exit(0);
  }

  console.error('❌ MCP manifest validation failed');
  if (missingInManifest.length) console.error('Missing in manifest:', missingInManifest.join(', '));
  if (extraInManifest.length) console.error('Extra in manifest:', extraInManifest.join(', '));
  if (schemaIssues.length) {
    console.error('Schema issues:');
    for (const s of schemaIssues) {
      console.error(` - ${s.name}: expected props=${JSON.stringify(s.expected.props)}, required=${JSON.stringify(s.expected.required)}; got props=${JSON.stringify(s.manifest.properties)}, required=${JSON.stringify(s.manifest.required)}`);
    }
  }
  process.exit(1);
}

main().catch(err => {
  console.error('Validation error:', err?.message || err);
  process.exit(2);
});


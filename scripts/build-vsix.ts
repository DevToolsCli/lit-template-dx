#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const rootDir = path.resolve(import.meta.dir, '..');
const distDir = path.join(rootDir, 'dist');

interface ZipEntry {
  name: string;
  data: Buffer;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries: ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name.replace(/\\/g, '/'), 'utf8');
    const uncompressed = entry.data;
    const compressed = zlib.deflateRawSync(uncompressed, { level: 9 });
    const checksum = crc32(uncompressed);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x5921, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5921, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function collectDirectoryEntries(dirPath: string, zipPrefix: string, out: ZipEntry[]): void {
  if (!fs.existsSync(dirPath)) return;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const abs = path.join(dirPath, entry.name);
    const rel = `${zipPrefix}/${entry.name}`;
    if (entry.isDirectory()) {
      collectDirectoryEntries(abs, rel, out);
    } else if (entry.isFile()) {
      out.push({ name: rel, data: fs.readFileSync(abs) });
    }
  }
}

console.log('Typechecking lit-template-dx...');
const tscRes = spawnSync(
  path.join(rootDir, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc'),
  ['--noEmit'],
  { cwd: rootDir, encoding: 'utf8', shell: process.platform === 'win32' }
);
if (tscRes.status !== 0) {
  console.error(tscRes.stdout || tscRes.stderr);
  process.exit(1);
}

fs.mkdirSync(distDir, { recursive: true });
console.log('Bundling src/extension.ts -> dist/extension.js...');
const esmEntryOverrides: Record<string, string> = {
  'vscode-html-languageservice': path.join(
    rootDir,
    'node_modules',
    'vscode-html-languageservice',
    'lib',
    'esm',
    'htmlLanguageService.js'
  ),
  'vscode-languageserver-textdocument': path.join(
    rootDir,
    'node_modules',
    'vscode-languageserver-textdocument',
    'lib',
    'esm',
    'main.js'
  ),
  'vscode-languageserver-types': path.join(
    rootDir,
    'node_modules',
    'vscode-languageserver-types',
    'lib',
    'esm',
    'main.js'
  ),
  'vscode-uri': path.join(
    rootDir,
    'node_modules',
    'vscode-uri',
    'lib',
    'esm',
    'index.mjs'
  ),
};

const bundleRes = await Bun.build({
  entrypoints: [path.join(rootDir, 'src', 'extension.ts')],
  outdir: distDir,
  naming: 'extension.js',
  target: 'node',
  format: 'cjs',
  external: ['vscode'],
  minify: true,
  plugins: [
    {
      name: 'prefer-esm-for-vscode-ls',
      setup(build) {
        build.onResolve(
          { filter: /^(?:vscode-html-languageservice|vscode-languageserver-textdocument|vscode-languageserver-types|vscode-uri)$/ },
          (args) => {
            const target = esmEntryOverrides[args.path];
            return target && fs.existsSync(target) ? { path: target } : undefined;
          }
        );
      },
    },
  ],
});

if (!bundleRes.success) {
  for (const log of bundleRes.logs) console.error(log);
  process.exit(1);
}

// Runtime smoke test: verify dist/extension.js loads cleanly in Node (no broken UMD relative requires)
console.log('Verifying bundled dist/extension.js in Node...');
const smokeScript = `
const Module = require('module');
const orig = Module._load;
Module._load = function(req, parent, isMain) {
  if (req === 'vscode') {
    return {
      languages: {
        registerCompletionItemProvider: () => ({ dispose() {} }),
        registerHoverProvider: () => ({ dispose() {} }),
        registerLinkedEditingRangeProvider: () => ({ dispose() {} }),
        registerDocumentHighlightProvider: () => ({ dispose() {} }),
        registerFoldingRangeProvider: () => ({ dispose() {} }),
        registerDocumentRangeFormattingEditProvider: () => ({ dispose() {} }),
        registerColorProvider: () => ({ dispose() {} }),
        registerDefinitionProvider: () => ({ dispose() {} }),
        registerCodeActionsProvider: () => ({ dispose() {} }),
        createDiagnosticCollection: () => ({ set() {}, delete() {}, dispose() {} }),
      },
      commands: { registerCommand: () => ({ dispose() {} }) },
      window: {
        visibleTextEditors: [],
        createTextEditorDecorationType: () => ({ dispose() {} }),
        onDidChangeActiveTextEditor: () => ({ dispose() {} }),
        registerFileDecorationProvider: () => ({ dispose() {} }),
        registerTreeDataProvider: () => ({ dispose() {} }),
      },
      workspace: {
        textDocuments: [],
        onDidOpenTextDocument: () => ({ dispose() {} }),
        onDidChangeTextDocument: () => ({ dispose() {} }),
        onDidSaveTextDocument: () => ({ dispose() {} }),
        onDidCloseTextDocument: () => ({ dispose() {} }),
        onDidChangeConfiguration: () => ({ dispose() {} }),
        createFileSystemWatcher: () => ({
          onDidCreate: () => ({ dispose() {} }),
          onDidChange: () => ({ dispose() {} }),
          onDidDelete: () => ({ dispose() {} }),
          dispose() {},
        }),
        getConfiguration: () => ({ get: (_k, d) => d }),
      },
      EventEmitter: class {
        event = () => ({ dispose() {} });
        fire() {}
        dispose() {}
      },
      TreeItem: class {},
      TreeItemCollapsibleState: { None: 0 },
      ThemeColor: class {},
      extensions: { getExtension: () => undefined },
      CodeActionKind: { QuickFix: 'quickfix' },
      OverviewRulerLane: { Right: 4 },
    };
  }
  return orig.apply(this, arguments);
};
const ext = require(${JSON.stringify(path.join(distDir, 'extension.js'))});
if (typeof ext.activate !== 'function') throw new Error('Missing activate() export');
const ctx = {
  subscriptions: [],
  extensionPath: ${JSON.stringify(rootDir)},
  extension: { packageJSON: { version: '0.2.1' } },
  workspaceState: { get: (_k, d) => d, update: () => Promise.resolve() },
  globalState: { get: (_k, d) => d, update: () => Promise.resolve() },
};
ext.activate(ctx);
console.log('  OK: Node runtime smoke test passed (' + ctx.subscriptions.length + ' disposables registered)');
`;
const smokeRes = spawnSync('node', ['-e', smokeScript], { encoding: 'utf8' });
if (smokeRes.status !== 0) {
  console.error('Runtime smoke test FAILED for dist/extension.js:');
  console.error(smokeRes.stderr || smokeRes.stdout);
  process.exit(1);
}
process.stdout.write(smokeRes.stdout);

const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as {
  name: string;
  displayName: string;
  description: string;
  version: string;
  publisher: string;
  keywords?: string[];
  categories?: string[];
  repository?: { url?: string };
};

const contentTypesXml = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension=".json" ContentType="application/json"/>
  <Default Extension=".js" ContentType="application/javascript"/>
  <Default Extension=".mjs" ContentType="application/javascript"/>
  <Default Extension=".html" ContentType="text/html"/>
  <Default Extension=".md" ContentType="text/markdown"/>
  <Default Extension=".vsixmanifest" ContentType="text/xml"/>
  <Default Extension=".txt" ContentType="text/plain"/>
  <Default Extension=".svg" ContentType="image/svg+xml"/>
  <Default Extension=".png" ContentType="image/png"/>
</Types>
`;

const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${escapeXml(pkg.name)}" Version="${escapeXml(pkg.version)}" Publisher="${escapeXml(pkg.publisher)}"/>
    <DisplayName>${escapeXml(pkg.displayName)}</DisplayName>
    <Description xml:space="preserve">${escapeXml(pkg.description)}</Description>
    <Tags>${escapeXml((pkg.keywords ?? []).join(','))}</Tags>
    <Categories>${escapeXml((pkg.categories ?? ['Other']).join(','))}</Categories>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.85.0"/>
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="${escapeXml(pkg.repository?.url ?? '')}"/>
    </Properties>
    ${fs.existsSync(path.join(rootDir, 'media', 'icon.png')) ? '<Icon>extension/media/icon.png</Icon>' : ''}
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code"/>
  </Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true"/>
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true"/>
    ${fs.existsSync(path.join(rootDir, 'media', 'icon.png')) ? '<Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/media/icon.png" Addressable="true"/>' : ''}
  </Assets>
</PackageManifest>
`;

const entries: ZipEntry[] = [
  { name: '[Content_Types].xml', data: Buffer.from(contentTypesXml, 'utf8') },
  { name: 'extension.vsixmanifest', data: Buffer.from(manifestXml, 'utf8') },
  { name: 'extension/package.json', data: fs.readFileSync(path.join(rootDir, 'package.json')) },
  { name: 'extension/README.md', data: fs.readFileSync(path.join(rootDir, 'README.md')) },
  { name: 'extension/LICENSE', data: fs.readFileSync(path.join(rootDir, 'LICENSE')) },
  { name: 'extension/dist/extension.js', data: fs.readFileSync(path.join(distDir, 'extension.js')) },
];

collectDirectoryEntries(path.join(rootDir, 'syntaxes'), 'extension/syntaxes', entries);
collectDirectoryEntries(path.join(rootDir, 'snippets'), 'extension/snippets', entries);
collectDirectoryEntries(path.join(rootDir, 'media'), 'extension/media', entries);
collectDirectoryEntries(path.join(rootDir, 'templates'), 'extension/templates', entries);

const vsixBuffer = createZipBuffer(entries);
const vsixOut = path.join(distDir, 'lit-template-dx.vsix');
fs.writeFileSync(vsixOut, vsixBuffer);

// Copy VSIX into docs/ so GitHub Pages serves it directly for 1-click download
const docsDir = path.join(rootDir, 'docs');
fs.mkdirSync(docsDir, { recursive: true });
const docsVsixOut = path.join(docsDir, 'lit-template-dx.vsix');
fs.writeFileSync(docsVsixOut, vsixBuffer);

console.log(`  OK: dist/lit-template-dx.vsix (${(vsixBuffer.length / 1024).toFixed(1)} KB)`);
console.log(`  OK: docs/lit-template-dx.vsix (${(vsixBuffer.length / 1024).toFixed(1)} KB)`);

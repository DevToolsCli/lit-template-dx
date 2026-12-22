import { afterEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  compareSemver,
  isValidVsixBuffer,
  parseLatestReleasePayload,
  shouldRunBackgroundUpdateCheck,
} from '../src/core/autoUpdaterCore.ts';
import { computeAutoRenameTagEdit } from '../src/core/autoRenameTag.ts';
import {
  collectDocumentCssSymbols,
  collectLinkedComponentSelectors,
  parseCssSymbols,
} from '../src/core/cssSibling.ts';
import { expandEmmetLite } from '../src/core/emmetLite.ts';
import { formatInlineHtmlTemplate } from '../src/core/htmlFormatter.ts';
import {
  LIT_DECORATORS,
  LIT_DIRECTIVES,
  LIT_LIFECYCLE_METHODS,
  computeNamedImportEdit,
  isCursorInLitClassBody,
} from '../src/core/litCatalog.ts';
import {
  analyzeTemplateTags,
  findNearestUnclosedTagBefore,
  findTemplateAtOffset,
  scanInlineTemplates,
} from '../src/core/templateScanner.ts';
import {
  COMMON_DOM_EVENT_NAMES,
  HTML5_TAGS,
  damerauLevenshtein,
  findTypoSuggestions,
} from '../src/core/typoEngine.ts';
import { analyzeDocumentDiagnostics } from '../src/core/diagnosticsCore.ts';
import {
  PreviewTempWorkspace,
  analyzeComponentForPreview,
  detectLitComponentFile,
  discoverPreviewStyleLayers,
  extractHostAttributePresets,
  resolvePreviewMountTarget,
} from '../src/core/previewCore.ts';
import { findTodoAnnotations } from '../src/core/todoCore.ts';

const tmpDirs: string[] = [];
function makeTmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-template-dx-test-'));
  tmpDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpDirs.length > 0) {
    const dir = tmpDirs.pop();
    if (dir && fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('Block A/B — Template scanner (lit.html, html, unsafeHTML, svg, css)', () => {
  it('scans lit.html, unsafeHTML, lit.svg, and css templates accurately including nested expressions', () => {
    const src = `
import * as lit from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";

const styles = lit.css\`:host { color: #2563eb; }\`;
const view = lit.html\`
  <section class="card">
    <h1>\${title}</h1>
    \${unsafeHTML(\`<p>Raw</p>\`)}
    <input type="text">
  </section>
\`;
`;
    const regions = scanInlineTemplates(src);
    expect(regions.map((r) => `${r.kind}:${r.tagLabel}`)).toEqual([
      'css:lit.css',
      'html:lit.html',
      'html:unsafeHTML',
    ]);

    const mainHtml = regions[1];
    const analysis = analyzeTemplateTags(mainHtml);
    expect(analysis.pairs.map((p) => p.open.name)).toEqual(['h1', 'section']);
    expect(analysis.unclosed).toHaveLength(0);
    expect(analysis.mismatched).toHaveLength(0);

    // Cursor inside `<h1>` is inside mainHtml, cursor inside `${title}` is excluded
    const h1Pos = src.indexOf('<h1>') + 2;
    expect(findTemplateAtOffset(regions, h1Pos, ['html'])?.tagLabel).toBe('lit.html');
    const exprPos = src.indexOf('title') + 2;
    expect(findTemplateAtOffset(regions, exprPos, ['html'])).toBeNull();
  });

  it('finds nearest unclosed tag before `</` for Auto Close Tag', () => {
    const src = 'const r = lit.html`<section><div class="a"><p>Hi</p></`;';
    const regions = scanInlineTemplates(src);
    const closeSlashPos = src.indexOf('</`');
    const nearest = findNearestUnclosedTagBefore(regions[0], closeSlashPos);
    expect(nearest?.name).toBe('div');
  });
});

describe('Block B/C — Emmet Lite & Biome-friendly HTML formatter', () => {
  it('expands Emmet abbreviations with classes, children, siblings, attributes, and multiplication', () => {
    const res1 = expandEmmetLite('div.card>h2.title{Hola}+p', '\t');
    expect(res1?.preview).toBe(
      '<div class="card">\n\t<h2 class="title">Hola</h2>\n\t<p></p>\n</div>'
    );

    const res2 = expandEmmetLite('ul>li.item-$*2', '  ');
    expect(res2?.preview).toBe(
      '<ul>\n  <li class="item-1"></li>\n  <li class="item-2"></li>\n</ul>'
    );

    // Plain word without Emmet operators should return null
    expect(expandEmmetLite('button')).toBeNull();
  });

  it('formats inline lit.html preserving ${...} expressions and Biome tab indentation', () => {
    const src = `
\toverride render() {
\t\treturn lit.html\`<section class="wrap"><div><h1>\${this.title}</h1><button @click=\${this.save}>OK</button></div></section>\`;
\t}
`;
    const regions = scanInlineTemplates(src);
    const formatted = formatInlineHtmlTemplate(regions[0], '\t\t', '\t');
    expect(formatted).toBe(
      '\n\t\t\t<section class="wrap">\n\t\t\t\t<div>\n\t\t\t\t\t<h1>${this.title}</h1>\n\t\t\t\t\t<button @click=${this.save}>OK</button>\n\t\t\t\t</div>\n\t\t\t</section>\n\t\t'
    );
  });
});

describe('Block D — Sibling .css?inline class & variable extraction', () => {
  it('extracts classes and CSS custom properties from imported .css?inline files', () => {
    const dir = makeTmpDir();
    const cssPath = path.join(dir, 'page-test.css');
    const tsPath = path.join(dir, 'page-test.ts');

    fs.writeFileSync(
      cssPath,
      `
:host {
  --brand-primary: #2563eb;
  display: block;
}
/* .ignored-in-comment */
.host-container {
  padding: 1rem;
}
.card-header > .badge-pill:hover {
  color: var(--brand-primary);
}
`
    );
    const tsContent = `import style from "./page-test.css?inline";\n`;
    fs.writeFileSync(tsPath, tsContent);

    const symbols = collectDocumentCssSymbols(tsContent, tsPath);
    expect(symbols.classes.map((c) => c.name)).toEqual([
      'host-container',
      'card-header',
      'badge-pill',
    ]);
    expect(symbols.variables).toEqual([
      { name: '--brand-primary', value: '#2563eb', filePath: cssPath, line: 2 },
    ]);

    const direct = parseCssSymbols('.foo { color: red; }', cssPath);
    expect(direct.classes[0].name).toBe('foo');
  });

  it('reverse-discovers classes, classMap keys, IDs, and parts from Lit component linked to .css?inline', () => {
    const dir = makeTmpDir();
    const cssPath = path.join(dir, 'page-test.css');
    const tsPath = path.join(dir, 'page-test.ts');

    fs.writeFileSync(cssPath, ':host { display: block; }\n');
    fs.writeFileSync(
      tsPath,
      `import * as lit from "lit";
import { classMap } from "lit/directives/class-map.js";
import style from "./page-test.css?inline";

export class PageTest extends lit.LitElement {
  override render() {
    return lit.html\`
      <section id="main-shell" class="hero-card \${this.extra}">
        <button id="save-btn" class=\${classMap({ active: true, "is-busy": false })} part="action-btn">OK</button>
      </section>
    \`;
  }
  static override styles = lit.unsafeCSS(style);
}
`
    );

    const linked = collectLinkedComponentSelectors(cssPath);
    expect(linked.files).toEqual([tsPath]);
    expect(linked.classes.map((c) => c.name)).toEqual(['hero-card', 'active', 'is-busy']);
    expect(linked.ids.map((i) => i.name)).toEqual(['main-shell', 'save-btn']);
    expect(linked.parts.map((p) => p.name)).toEqual(['action-btn']);
    expect(linked.ids[0].tagName).toBe('section');
  });
});

describe('Block E — Lit decorators, lifecycle methods, and unsafe* directives', () => {
  it('includes all Lit decorators, lifecycle methods, and unsafe* directives with clean import merging', () => {
    expect(LIT_DECORATORS.map((d) => d.name)).toEqual(
      expect.arrayContaining([
        'customElement',
        'property',
        'state',
        'query',
        'queryAll',
        'queryAsync',
        'queryAssignedElements',
        'queryAssignedNodes',
        'eventOptions',
      ])
    );
    expect(LIT_LIFECYCLE_METHODS.map((m) => m.name)).toEqual(
      expect.arrayContaining([
        'connectedCallback',
        'shouldUpdate',
        'willUpdate',
        'render',
        'firstUpdated',
        'updated',
        'disconnectedCallback',
      ])
    );
    expect(LIT_DIRECTIVES.map((d) => d.name)).toEqual(
      expect.arrayContaining([
        'unsafeHTML',
        'unsafeSVG',
        'unsafeMathML',
        'unsafeStatic',
        'staticHtml',
        'unsafeCSS',
      ])
    );

    const doc = `import * as lit from "lit";
import { customElement } from "lit/decorators.js";

@customElement("demo-card")
export class DemoCard extends lit.LitElement {
  
}
`;
    const mergeEdit = computeNamedImportEdit(doc, 'lit/decorators.js', 'query');
    expect(mergeEdit?.replaceLine).toBe(1);
    expect(mergeEdit?.text).toBe('import { customElement, query } from "lit/decorators.js";');

    const unsafeEdit = computeNamedImportEdit(doc, 'lit/directives/unsafe-html.js', 'unsafeHTML');
    expect(unsafeEdit?.insertLine).toBe(2);
    expect(unsafeEdit?.text).toBe('import { unsafeHTML } from "lit/directives/unsafe-html.js";\n');

    const classBodyOffset = doc.indexOf('  \n}') + 2;
    expect(isCursorInLitClassBody(doc, classBodyOffset)).toEqual({
      inLitClass: true,
      inMethodBody: false,
      isLitFile: true,
    });
  });
});

describe('Block F — Dyslexia-friendly typo assist & TODO highlighter', () => {
  it('matches transposed letters cleanly with Damerau-Levenshtein distance', () => {
    expect(damerauLevenshtein('dvi', 'div')).toBe(1);
    expect(damerauLevenshtein('btuton', 'button')).toBe(1);
    expect(damerauLevenshtein('clikc', 'click')).toBe(1);

    expect(findTypoSuggestions('btuton', HTML5_TAGS)[0]?.candidate).toBe('button');
    expect(findTypoSuggestions('dvi', HTML5_TAGS)[0]?.candidate).toBe('div');
    expect(findTypoSuggestions('clikc', COMMON_DOM_EVENT_NAMES)[0]?.candidate).toBe('click');
    // Exact valid tag returns empty (not a typo)
    expect(findTypoSuggestions('button', HTML5_TAGS)).toEqual([]);
  });

  it('produces soft typo diagnostics for tags (paired), attrs, @events, decorators, and lifecycle without false positives on custom elements', () => {
    const doc = `
import * as lit from "lit";

export class MyEl extends lit.LitElement {
  @proeprty({ type: String })
  label = "";

  @qeury(".btn")
  btn!: HTMLButtonElement;

  override firtsUpdated() {}

  override render() {
    return lit.html\`
      <dvi calss="box">
        <test-component-g1></test-component-g1>
        <btuton @clikc=\${this.onClick}>Ok</btuton>
      </dvi>
    \`;
  }
}
`;
    const diags = analyzeDocumentDiagnostics(doc, { enableTypoAssist: true });
    const byCode = (code: string) => diags.filter((d) => d.code === code);

    // Paired `<dvi>...</dvi>` -> `<div>...</div>` AND `<btuton>...</btuton>` -> `<button>...</button>`
    const tagTypos = byCode('lit-typo-tag');
    expect(tagTypos.map((t) => t.suggestion)).toEqual(['div', 'button']);
    expect(tagTypos[0].pairedStart).toBeDefined();
    expect(tagTypos[1].pairedStart).toBeDefined();

    // Custom element `<test-component-g1>` must NEVER be flagged as a typo
    expect(diags.some((d) => d.message.includes('test-component-g1'))).toBe(false);

    expect(byCode('lit-typo-attr')[0]?.suggestion).toBe('class');
    expect(byCode('lit-typo-event')[0]?.suggestion).toBe('@click');
    expect(byCode('lit-typo-decorator').map((d) => d.suggestion)).toEqual(['property', 'query']);
    expect(byCode('lit-typo-lifecycle')[0]?.suggestion).toBe('firstUpdated');
  });

  it('detects TODO/FIXME/BUG/NOTE/HACK/PERF strictly inside comments (TS & HTML)', () => {
    const doc = `
// TODO: refactor this method
const str = "TODO: should not match inside string";
/* FIXME(ui): fix alignment */
const tpl = lit.html\`
  <!-- NOTE: keep slot fallback -->
  <!-- BUG: check focus trap -->
  <p>TODO plain text should not match</p>
\`;
`;
    const todos = findTodoAnnotations(doc);
    expect(todos.map((t) => t.keyword)).toEqual(['TODO', 'FIXME', 'NOTE', 'BUG']);
  });
});

describe('Active Auto Rename Tag (works even with editor.linkedEditing = false)', () => {
  function applyRenameStep(
    before: string,
    rangeOffset: number,
    rangeLength: number,
    text: string
  ): string {
    const afterUser = before.slice(0, rangeOffset) + text + before.slice(rangeOffset + rangeLength);
    const edit = computeAutoRenameTagEdit(before, afterUser, { rangeOffset, rangeLength, text });
    if (!edit) return afterUser;
    return afterUser.slice(0, edit.targetStart) + edit.newName + afterUser.slice(edit.targetEnd);
  }

  it('syncs opening -> closing tag in one shot and char-by-char including empty transient state', () => {
    const base = 'const x = lit.html`<div><span>Hi</span></div>`;';
    const spanIdx = base.indexOf('span');
    // Select `span` and type `h1`
    expect(applyRenameStep(base, spanIdx, 4, 'h1')).toBe(
      'const x = lit.html`<div><h1>Hi</h1></div>`;'
    );

    // Delete `span` completely (`<>Hi</>`) then type `h`, then `1`
    let cur = applyRenameStep(base, spanIdx, 4, '');
    expect(cur).toBe('const x = lit.html`<div><>Hi</></div>`;');
    cur = applyRenameStep(cur, spanIdx, 0, 'h');
    expect(cur).toBe('const x = lit.html`<div><h>Hi</h></div>`;');
    cur = applyRenameStep(cur, spanIdx + 1, 0, '1');
    expect(cur).toBe('const x = lit.html`<div><h1>Hi</h1></div>`;');
  });

  it('syncs closing -> opening tag, nested same-name tags, and ignores attributes', () => {
    const nested = 'const x = lit.html`<div><div class="a">hi</div></div>`;';
    const innerDivIdx = nested.indexOf('<div class="a">') + 1;
    expect(applyRenameStep(nested, innerDivIdx, 3, 'section')).toBe(
      'const x = lit.html`<div><section class="a">hi</section></div>`;'
    );

    // Renaming closing tag syncs opening tag
    const closingDivIdx = nested.indexOf('</div></div>') + 2;
    expect(applyRenameStep(nested, closingDivIdx, 3, 'p')).toBe(
      'const x = lit.html`<div><p class="a">hi</p></div>`;'
    );

    // Editing attribute value does NOT trigger rename
    const attrIdx = nested.indexOf('class="a"') + 7;
    expect(
      computeAutoRenameTagEdit(
        nested,
        nested.slice(0, attrIdx) + 'b' + nested.slice(attrIdx + 1),
        { rangeOffset: attrIdx, rangeLength: 1, text: 'b' }
      )
    ).toBeNull();
  });
});

describe('Isolated Lit Component Preview (analysis, smart src symlink, reusable base temp workspace)', () => {
  it('auto-detects tag, plain text vs rich JSON params, multiline defaults, slot, and CustomEvents', () => {
    const src = `
import { LitElement, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';

@customElement('user-card')
export class UserCard extends LitElement {
  @property({ type: String }) title = 'Hola Lit';
  @property({ type: Number }) count = 42;
  @property({ type: Boolean }) disabled = true;
  @property({ type: Array }) items: string[] = ['uno', 'dos'];
  @property({ type: Object }) config: { theme: string; retries: number } = {
    theme: 'dark',
    retries: 3,
  };

  private notify() {
    this.dispatchEvent(new CustomEvent('card-select', { detail: { ok: true } }));
  }

  override render() {
    return html\`<div><h1>\${this.title}</h1><slot></slot></div>\`;
  }
}
`;
    const analysis = analyzeComponentForPreview(src, '/proj/src/components/user-card.ts');
    expect(analysis.tagName).toBe('user-card');
    expect(analysis.hasCustomElementRegistration).toBe(true);
    expect(analysis.isLitComponent).toBe(true);
    expect(analysis.hasSlot).toBe(true);
    expect(analysis.events).toEqual(['card-select']);

    const byName = Object.fromEntries(analysis.params.map((p) => [p.name, p]));
    expect(byName.title.inputKind).toBe('text');
    expect(byName.title.initialValue).toBe('Hola Lit');
    expect(byName.count.inputKind).toBe('number');
    expect(byName.count.initialValue).toBe('42');
    expect(byName.disabled.inputKind).toBe('boolean');
    expect(byName.disabled.initialValue).toBe(true);
    expect(byName.items.inputKind).toBe('json');
    expect(JSON.parse(String(byName.items.initialValue))).toEqual(['uno', 'dos']);
    expect(byName.config.inputKind).toBe('json');
    expect(JSON.parse(String(byName.config.initialValue))).toEqual({ theme: 'dark', retries: 3 });
    expect(byName.__slot__.source).toBe('slot');
  });

  it('resolves smart src symlink target: uses ancestor src/ if present, or smart root folder otherwise', () => {
    const root = makeTmpDir();

    // Case A: project with src/
    const projA = path.join(root, 'proj-a');
    const compA = path.join(projA, 'src', 'ui', 'my-btn.ts');
    fs.mkdirSync(path.dirname(compA), { recursive: true });
    fs.writeFileSync(path.join(projA, 'package.json'), '{"name":"proj-a"}');
    fs.writeFileSync(compA, '@customElement("my-btn") export class MyBtn extends LitElement {}');

    const mountA = resolvePreviewMountTarget(compA, fs.readFileSync(compA, 'utf8'));
    expect(mountA.mode).toBe('src-dir');
    expect(mountA.targetDir).toBe(path.join(projA, 'src'));
    expect(mountA.relativeImport).toBe('/src/ui/my-btn.ts');

    // Case B: standalone folder without src/
    const looseDir = path.join(root, 'loose-widget');
    const compB = path.join(looseDir, 'my-chip.ts');
    fs.mkdirSync(looseDir, { recursive: true });
    fs.writeFileSync(compB, '@customElement("my-chip") export class MyChip extends LitElement {}');

    const mountB = resolvePreviewMountTarget(compB, fs.readFileSync(compB, 'utf8'));
    expect(mountB.mode).toBe('smart-root');
    expect(mountB.targetDir).toBe(looseDir);
    expect(mountB.relativeImport).toBe('/src/my-chip.ts');

    // Case C: folder without src/ that imports ../shared/format inside a package
    const projC = path.join(root, 'proj-c');
    const compC = path.join(projC, 'components', 'my-table.ts');
    const sharedC = path.join(projC, 'shared', 'format.ts');
    fs.mkdirSync(path.dirname(compC), { recursive: true });
    fs.mkdirSync(path.dirname(sharedC), { recursive: true });
    fs.writeFileSync(path.join(projC, 'package.json'), '{"name":"proj-c"}');
    fs.writeFileSync(sharedC, 'export const fmt = (v: string) => v;');
    const srcC = 'import { fmt } from "../shared/format";\n@customElement("my-table") export class MyTable {}';
    fs.writeFileSync(compC, srcC);

    const mountC = resolvePreviewMountTarget(compC, srcC);
    expect(mountC.mode).toBe('smart-root');
    expect(mountC.targetDir).toBe(projC);
    expect(mountC.relativeImport).toBe('/src/components/my-table.ts');
  });

  it('reuses temp workspace via base copy, swaps src symlink safely, edits index.html, and preserves node_modules', () => {
    const root = makeTmpDir();
    const tempPreviewRoot = path.join(root, 'temp-vite-lit');
    const templatesDir = path.resolve(import.meta.dir, '..', 'templates', 'vite-lit');

    // Component 1 inside src/
    const proj1 = path.join(root, 'app-one');
    const comp1 = path.join(proj1, 'src', 'cards', 'card-one.ts');
    fs.mkdirSync(path.dirname(comp1), { recursive: true });
    fs.writeFileSync(
      comp1,
      `@customElement('card-one')\nexport class CardOne extends LitElement { @property() label = 'A'; }`
    );

    // Component 2 outside any src/
    const folder2 = path.join(root, 'standalone-two');
    const comp2 = path.join(folder2, 'badge-two.ts');
    fs.mkdirSync(folder2, { recursive: true });
    fs.writeFileSync(
      comp2,
      `import { LitElement } from 'lit';\nexport class BadgeTwo extends LitElement {}`
    );

    const ws = new PreviewTempWorkspace(tempPreviewRoot);
    const session1 = ws.prepareForComponent(templatesDir, comp1);
    expect(fs.existsSync(path.join(tempPreviewRoot, '.base-template', 'index.html'))).toBe(true);
    expect(fs.lstatSync(session1.srcSymlinkPath).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(session1.srcSymlinkPath)).toBe(fs.realpathSync(path.join(proj1, 'src')));

    const html1 = fs.readFileSync(session1.indexHtmlPath, 'utf8');
    expect(html1).toContain('<card-one id="lit-preview-target"></card-one>');
    expect(html1).toContain('import "/src/cards/card-one.ts";');

    // Simulate installed node_modules (vite + lit) to confirm reuse across component switches
    fs.mkdirSync(path.join(tempPreviewRoot, 'node_modules', 'vite'), { recursive: true });
    fs.mkdirSync(path.join(tempPreviewRoot, 'node_modules', 'lit'), { recursive: true });
    fs.writeFileSync(path.join(tempPreviewRoot, 'node_modules', 'vite', 'package.json'), '{}');
    fs.writeFileSync(path.join(tempPreviewRoot, 'node_modules', 'lit', 'package.json'), '{}');

    // Switch to Component 2 (singleton reuse + reset from base copy)
    const session2 = ws.prepareForComponent(templatesDir, comp2);
    expect(session2.needsNpmInstall).toBe(false);
    expect(fs.lstatSync(session2.srcSymlinkPath).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(session2.srcSymlinkPath)).toBe(fs.realpathSync(folder2));

    const html2 = fs.readFileSync(session2.indexHtmlPath, 'utf8');
    expect(html2).not.toContain('card-one');
    expect(html2).toContain('<badge-two id="lit-preview-target"></badge-two>');
    expect(html2).toContain('customElements.define("badge-two"');

    // Crucial safety check: Component 1's real files were NEVER touched when removing the symlink
    expect(fs.existsSync(comp1)).toBe(true);

    // Clean reset removes symlink and restores base index.html without touching node_modules
    ws.resetToBaseCopy();
    expect(fs.existsSync(session2.srcSymlinkPath)).toBe(false);
    expect(fs.existsSync(path.join(tempPreviewRoot, 'node_modules', 'vite', 'package.json'))).toBe(true);
    expect(fs.readFileSync(session2.indexHtmlPath, 'utf8')).toContain('<!-- LIT_PREVIEW_TAG -->');
  });

  it('detects Lit component files accurately and ignores plain non-component TS modules', () => {
    expect(
      detectLitComponentFile(
        `import { customElement } from 'lit/decorators.js';\n@customElement('nav-bar')\nexport class NavBar extends LitElement {}`,
        '/app/src/nav-bar.ts'
      )?.tagName
    ).toBe('nav-bar');

    expect(
      detectLitComponentFile(
        `export class HeroCard extends LitElement { render() { return html\`<div></div>\`; } }\ncustomElements.define('hero-card', HeroCard);`,
        '/app/src/hero-card.ts'
      )?.tagName
    ).toBe('hero-card');

    expect(
      detectLitComponentFile(
        `import { LitElement } from 'lit';\nexport class UnregisteredPanel extends LitElement {}`,
        '/app/src/panel.ts'
      )?.tagName
    ).toBe('unregistered-panel');

    // Plain utility module must NOT be flagged as a Lit component
    expect(
      detectLitComponentFile(
        `export function formatCurrency(n: number) { return '$' + n.toFixed(2); }`,
        '/app/src/utils/format.ts'
      )
    ).toBeNull();
  });

  it('mounts converted component bundle roots, follows component-entry re-exports, and auto-discovers token CSS layers', () => {
    const root = makeTmpDir();
    const bundle = path.join(root, 'layout-operaciones');
    const mainDir = path.join(bundle, 'main-component');
    const childDir = path.join(bundle, 'components', 'operaciones-header');
    fs.mkdirSync(mainDir, { recursive: true });
    fs.mkdirSync(childDir, { recursive: true });

    const tokensPath = path.join(bundle, 'mockup-tokens.css');
    fs.writeFileSync(
      tokensPath,
      `:host { --canvas: #090d16; --ink: #e8f0fc; }\n:host([data-theme="day"]) { --canvas: #edf3fa; }`
    );
    const entryPath = path.join(bundle, 'component-entry.ts');
    fs.writeFileSync(entryPath, `export * from "./main-component/layout-operaciones";\n`);

    const mainCss = path.join(mainDir, 'layout-operaciones.css');
    fs.writeFileSync(mainCss, `.shell { display: flex; }`);
    const mainTs = path.join(mainDir, 'layout-operaciones.ts');
    fs.writeFileSync(
      mainTs,
      `import * as lit from "lit";\nimport { customElement } from "lit/decorators.js";\nimport tokens from "../mockup-tokens.css?inline";\nimport style from "./layout-operaciones.css?inline";\n@customElement("layout-operaciones")\nexport class LayoutOperaciones extends lit.LitElement { static styles = [lit.unsafeCSS(tokens), lit.unsafeCSS(style)]; }`
    );

    const childCss = path.join(childDir, 'operaciones-header.css');
    fs.writeFileSync(childCss, `.topbar { color: var(--ink); }`);
    const childTs = path.join(childDir, 'operaciones-header.ts');
    fs.writeFileSync(
      childTs,
      `import * as lit from "lit";\nimport { customElement, property } from "lit/decorators.js";\nimport style from "./operaciones-header.css?inline";\n@customElement("operaciones-header")\nexport class OperacionesHeader extends lit.LitElement { @property() breadcrumb = "Resumen"; static styles = lit.unsafeCSS(style); }`
    );

    // 1. Previewing individual child component mounts whole bundle root & auto-enables mockup-tokens.css
    const childMount = resolvePreviewMountTarget(childTs, fs.readFileSync(childTs, 'utf8'));
    expect(childMount.mode).toBe('bundle-root');
    expect(childMount.targetDir).toBe(bundle);
    expect(childMount.relativeImport).toBe('/src/components/operaciones-header/operaciones-header.ts');

    const childLayers = discoverPreviewStyleLayers(bundle, childTs, fs.readFileSync(childTs, 'utf8'));
    const tokenLayer = childLayers.find((l) => l.label === 'mockup-tokens.css');
    expect(tokenLayer?.kind).toBe('tokens');
    expect(tokenLayer?.enabled).toBe(true);
    expect(tokenLayer?.hostAttrs).toEqual([{ attr: 'data-theme', value: 'day' }]);
    // Child's own imported CSS is NOT duplicated as an external layer
    expect(childLayers.some((l) => l.label === 'operaciones-header.css')).toBe(false);

    // 2. Main component already imports mockup-tokens.css directly -> NOT duplicated in layers
    const mainLayers = discoverPreviewStyleLayers(bundle, mainTs, fs.readFileSync(mainTs, 'utf8'));
    expect(mainLayers.some((l) => l.label === 'mockup-tokens.css')).toBe(false);

    // 3. Previewing component-entry.ts follows re-export to <layout-operaciones>
    const tempPreviewRoot = path.join(root, 'temp-vite-lit');
    const templatesDir = path.resolve(import.meta.dir, '..', 'templates', 'vite-lit');
    const ws = new PreviewTempWorkspace(tempPreviewRoot);
    const entrySession = ws.prepareForComponent(templatesDir, entryPath);
    expect(entrySession.analysis.tagName).toBe('layout-operaciones');
    expect(entrySession.mountTarget.mode).toBe('bundle-root');
    expect(entrySession.mountTarget.relativeImport).toBe('/src/main-component/layout-operaciones.ts');

    expect(extractHostAttributePresets(':host([data-theme="day"]) {} :host([size="lg"]) {}')).toEqual([
      { attr: 'data-theme', value: 'day' },
      { attr: 'size', value: 'lg' },
    ]);
  });
});

describe('Auto-updater core & latest-release installer checks', () => {
  it('compares semver versions accurately including v-prefix and pre-releases', () => {
    expect(compareSemver('0.2.1', '0.2.0')).toBe(1);
    expect(compareSemver('v0.2.0', '0.2.0')).toBe(0);
    expect(compareSemver('0.1.9', '0.2.0')).toBe(-1);
    expect(compareSemver('1.0.0', '1.0.0-beta.1')).toBe(1);
  });

  it('parses GitHub /releases/latest JSON, validates VSIX PK magic header, and throttles checks', () => {
    const parsed = parseLatestReleasePayload({
      tag_name: 'v0.3.0',
      html_url: 'https://github.com/DevToolsCli/lit-template-dx/releases/tag/v0.3.0',
      body: 'Release notes',
      assets: [
        {
          name: 'lit-template-dx.vsix',
          browser_download_url:
            'https://github.com/DevToolsCli/lit-template-dx/releases/download/v0.3.0/lit-template-dx.vsix',
        },
      ],
    });
    expect(parsed?.version).toBe('0.3.0');
    expect(parsed?.vsixUrl).toContain('/releases/download/v0.3.0/lit-template-dx.vsix');

    const goodBuf = Buffer.alloc(2048);
    goodBuf[0] = 0x50;
    goodBuf[1] = 0x4b;
    expect(isValidVsixBuffer(goodBuf)).toBe(true);
    expect(isValidVsixBuffer(Buffer.from('<html>404</html>'))).toBe(false);

    const now = Date.now();
    expect(shouldRunBackgroundUpdateCheck(undefined, now, 12)).toBe(true);
    expect(shouldRunBackgroundUpdateCheck(now - 2 * 60 * 60 * 1000, now, 12)).toBe(false);
    expect(shouldRunBackgroundUpdateCheck(now - 13 * 60 * 60 * 1000, now, 12)).toBe(true);
  });

  it('validates VSIX packaging, PNG icon, Pages-first scripts, UTF-8 BOM, and offline bash profile selection', () => {
    const repoRoot = path.resolve(import.meta.dir, '..');
    const distVsix = path.join(repoRoot, 'dist', 'lit-template-dx.vsix');
    const docsVsix = path.join(repoRoot, 'docs', 'lit-template-dx.vsix');
    const iconPath = path.join(repoRoot, 'media', 'icon.png');
    const shPath = path.join(repoRoot, 'docs', 'install.sh');
    const ps1Path = path.join(repoRoot, 'docs', 'install.ps1');

    // 1. VSIX in dist/ and docs/ + PNG icon header + packaged icon entry
    expect(fs.existsSync(distVsix)).toBe(true);
    expect(fs.existsSync(docsVsix)).toBe(true);
    const vsixBuf = fs.readFileSync(distVsix);
    expect(vsixBuf.readUInt32LE(0)).toBe(0x04034b50);
    expect(vsixBuf.length).toBeGreaterThan(2000);
    expect(vsixBuf.includes(Buffer.from('extension/media/icon.png', 'utf8'))).toBe(true);

    expect(fs.existsSync(iconPath)).toBe(true);
    const iconBuf = fs.readFileSync(iconPath);
    expect(Array.from(iconBuf.subarray(0, 8))).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

    // 2. Pages-first with cache-busting + GitHub Releases fallback
    const sh = fs.readFileSync(shPath, 'utf8');
    const ps1Buf = fs.readFileSync(ps1Path);
    const ps1 = ps1Buf.toString('utf8');
    const pagesUrl = 'https://devtoolscli.github.io/lit-template-dx/lit-template-dx.vsix';
    const latestUrl = 'https://github.com/DevToolsCli/lit-template-dx/releases/latest/download/lit-template-dx.vsix';
    expect(sh).toContain(pagesUrl);
    expect(sh).toContain(latestUrl);
    expect(ps1).toContain(pagesUrl);
    expect(ps1).toContain(latestUrl);
    expect(sh.indexOf('PAGES_VSIX_URL}?t=')).toBeLessThan(sh.indexOf('"$RELEASE_VSIX_URL"'));
    expect(ps1.indexOf('$PagesVsixUrl?t=')).toBeLessThan(ps1.indexOf('-Uri $ReleaseVsixUrl'));

    // 3. UTF-8 BOM (EF BB BF) in install.ps1 and no irm | iex invocation
    expect(Array.from(ps1Buf.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(ps1).not.toMatch(/irm\s+.*\|\s*iex/i);

    // 4. Static bash syntax check + offline E2E profile selection on Unix
    if (process.platform !== 'win32') {
      const syntax = Bun.spawnSync(['bash', '-n', shPath]);
      expect(syntax.exitCode).toBe(0);

      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lit-template-dx-sh-'));
      try {
        const binDir = path.join(dir, 'bin');
        fs.mkdirSync(binDir, { recursive: true });
        const logFile = path.join(dir, 'editor-calls.log');
        const fakeCode = path.join(binDir, 'code');
        fs.writeFileSync(fakeCode, `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${logFile}"\nexit 0\n`, 'utf8');
        fs.chmodSync(fakeCode, 0o755);

        const storagePath = path.join(dir, 'storage.json');
        fs.writeFileSync(
          storagePath,
          JSON.stringify({
            userDataProfiles: [
              { location: 'aaa', name: 'navi-flotip' },
              { location: 'bbb', name: 'DevToolsCli' },
              { location: 'dup', name: 'NAVI-FLOTIP' },
            ],
          }),
          'utf8',
        );

        const baseEnv: Record<string, string> = {
          ...(process.env as Record<string, string>),
          PATH: `${binDir}:${process.env.PATH ?? ''}`,
          LIT_TEMPLATE_DX_EDITOR: 'code',
          LIT_TEMPLATE_DX_STORAGE_PATH: storagePath,
          LIT_TEMPLATE_DX_VSIX_PATH: docsVsix,
          LIT_TEMPLATE_DX_PROMPT_STDIN: '1',
          CI: '',
        };

        // Pick profile 2 -> navi-flotip
        const pickOne = Bun.spawnSync(['bash', shPath], {
          stdin: Buffer.from('2\n'),
          env: baseEnv,
        });
        expect(pickOne.exitCode).toBe(0);
        expect(pickOne.stdout.toString()).toContain('2. navi-flotip');
        const calls1 = fs.readFileSync(logFile, 'utf8').trim().split('\n');
        expect(calls1.length).toBe(1);
        expect(calls1[0]).toMatch(/^--profile navi-flotip --install-extension .+ --force$/);

        // Pick option 4 -> All profiles (Default + 2 custom)
        fs.writeFileSync(logFile, '', 'utf8');
        const pickAll = Bun.spawnSync(['bash', shPath], {
          stdin: Buffer.from('4\n'),
          env: baseEnv,
        });
        expect(pickAll.exitCode).toBe(0);
        const calls2 = fs.readFileSync(logFile, 'utf8').trim().split('\n');
        expect(calls2.length).toBe(3);
        expect(calls2[0]).toMatch(/^--install-extension .+ --force$/);
        expect(calls2[1]).toMatch(/^--profile navi-flotip --install-extension .+ --force$/);
        expect(calls2[2]).toMatch(/^--profile DevToolsCli --install-extension .+ --force$/);

        // Pick option 5 -> manual profile entry
        fs.writeFileSync(logFile, '', 'utf8');
        const pickManual = Bun.spawnSync(['bash', shPath], {
          stdin: Buffer.from('5\nperfil-manual\n'),
          env: baseEnv,
        });
        expect(pickManual.exitCode).toBe(0);
        const calls3 = fs.readFileSync(logFile, 'utf8').trim().split('\n');
        expect(calls3.length).toBe(1);
        expect(calls3[0]).toMatch(/^--profile perfil-manual --install-extension .+ --force$/);

        // Cancel with q
        fs.writeFileSync(logFile, '', 'utf8');
        const cancelled = Bun.spawnSync(['bash', shPath], {
          stdin: Buffer.from('q\n'),
          env: baseEnv,
        });
        expect(cancelled.exitCode).toBe(0);
        expect(fs.readFileSync(logFile, 'utf8').trim()).toBe('');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
});

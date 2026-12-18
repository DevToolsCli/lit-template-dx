import { afterEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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

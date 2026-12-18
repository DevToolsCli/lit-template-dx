import {
  analyzeTemplateTags,
  findTemplateAtOffset,
  scanInlineTemplates,
  type ParsedHtmlTag,
} from './templateScanner.ts';

export interface AutoRenameChange {
  /** Absolute offset in the BEFORE document where the edit started */
  rangeOffset: number;
  /** Length of the replaced text in the BEFORE document */
  rangeLength: number;
  /** Inserted text */
  text: string;
}

export interface AutoRenameEditResult {
  /** Absolute start offset in the AFTER document of the paired tag name to replace */
  targetStart: number;
  /** Absolute end offset in the AFTER document of the paired tag name to replace */
  targetEnd: number;
  /** New tag name to write into the paired tag */
  newName: string;
}

interface EmptyTagPair {
  openNameOffset: number;
  closeNameOffset: number;
}

/**
 * Fallback matcher for transient empty tags while the user deletes a tag name completely
 * (e.g. `<span></span>` -> `<>...</>` -> `<h></h>` -> `<h1></h1>`).
 */
function findEmptyTagPairAtOffset(
  beforeText: string,
  editOffset: number
): EmptyTagPair | null {
  // Opening empty tag `<>` (or `< class="...">`) right at editOffset (`<|>` or `<| `)
  if (editOffset > 0 && beforeText[editOffset - 1] === '<' && (beforeText[editOffset] === '>' || /\s/.test(beforeText[editOffset] ?? ''))) {
    // Find the nearest matching empty closing tag `</>` after this `<`
    const closeIdx = beforeText.indexOf('</>', editOffset);
    if (closeIdx >= 0) {
      return { openNameOffset: editOffset, closeNameOffset: closeIdx + 2 };
    }
  }
  // Closing empty tag `</>` right at editOffset (`</|>`)
  if (
    editOffset >= 2 &&
    beforeText.slice(editOffset - 2, editOffset) === '</' &&
    beforeText[editOffset] === '>'
  ) {
    // Find nearest preceding empty open tag `<>` or `< `
    const openIdx = beforeText.lastIndexOf('<>', editOffset - 2);
    if (openIdx >= 0) {
      return { openNameOffset: openIdx + 1, closeNameOffset: editOffset };
    }
  }
  return null;
}

/**
 * Computes the paired-tag rename edit given the document text BEFORE an edit,
 * the document text AFTER the edit, and the single edit change descriptor.
 *
 * Returns `null` if the edit was not inside a paired tag's name or no rename is needed.
 */
export function computeAutoRenameTagEdit(
  beforeText: string,
  afterText: string,
  change: AutoRenameChange
): AutoRenameEditResult | null {
  // Ignore multi-line edits or edits containing `<`, `>`, whitespace, or quotes
  if (/[\s<>="'`\\/]/.test(change.text)) return null;

  const beforeRegions = scanInlineTemplates(beforeText);
  const beforeRegion = findTemplateAtOffset(beforeRegions, change.rangeOffset, ['html', 'svg']);
  if (!beforeRegion) return null;

  const delta = change.text.length - change.rangeLength;
  const editStart = change.rangeOffset;
  const editEnd = change.rangeOffset + change.rangeLength;

  // 1. Check standard paired tags in the BEFORE document
  const analysis = analyzeTemplateTags(beforeRegion);
  for (const pair of analysis.pairs) {
    let editedTag: ParsedHtmlTag | null = null;
    let pairedTag: ParsedHtmlTag | null = null;

    if (editStart >= pair.open.nameStart && editEnd <= pair.open.nameEnd) {
      editedTag = pair.open;
      pairedTag = pair.close;
    } else if (editStart >= pair.close.nameStart && editEnd <= pair.close.nameEnd) {
      editedTag = pair.close;
      pairedTag = pair.open;
    }

    if (!editedTag || !pairedTag) continue;

    // Extract the updated tag name from afterText
    const newNameStart = editedTag.nameStart;
    const newNameEnd = editedTag.nameEnd + delta;
    if (newNameEnd < newNameStart || newNameEnd > afterText.length) return null;

    const newName = afterText.slice(newNameStart, newNameEnd);
    // Allow empty string (transient state while backspacing to retype) or valid tag chars
    if (newName.length > 0 && !/^[a-zA-Z][a-zA-Z0-9_:-]*$/.test(newName)) {
      return null;
    }
    if (newName === pairedTag.name) return null;

    // Shift paired tag coordinates if it appears AFTER the edit in the document
    const shift = pairedTag.nameStart > editStart ? delta : 0;
    const targetStart = pairedTag.nameStart + shift;
    const targetEnd = pairedTag.nameEnd + shift;
    if (targetStart < 0 || targetEnd > afterText.length) return null;

    return { targetStart, targetEnd, newName };
  }

  // 2. Check transient empty tag pair (`<>...</>`) when user starts typing a brand-new name
  if (change.rangeLength === 0 && change.text.length > 0 && /^[a-zA-Z][a-zA-Z0-9_:-]*$/.test(change.text)) {
    const emptyPair = findEmptyTagPairAtOffset(beforeText, editStart);
    if (emptyPair) {
      if (editStart === emptyPair.openNameOffset) {
        const targetPos = emptyPair.closeNameOffset + delta;
        return { targetStart: targetPos, targetEnd: targetPos, newName: change.text };
      }
      if (editStart === emptyPair.closeNameOffset) {
        const targetPos = emptyPair.openNameOffset;
        return { targetStart: targetPos, targetEnd: targetPos, newName: change.text };
      }
    }
  }

  return null;
}

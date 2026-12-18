export type TodoKeyword = 'TODO' | 'FIXME' | 'BUG' | 'NOTE' | 'HACK' | 'PERF';

export interface TodoAnnotationMatch {
  keyword: TodoKeyword;
  start: number;
  end: number;
}

const TODO_REGEX = /\b(TODO|FIXME|BUG|NOTE|HACK|PERF)\b(?:\([^)]*\))?:?/g;

/**
 * Finds all TODO/FIXME/BUG/NOTE/HACK/PERF keywords strictly inside `//`, `/* ... *\/`,
 * or HTML `<!-- ... -->` comments (including comments inside `lit.html\`...\``).
 */
export function findTodoAnnotations(source: string): TodoAnnotationMatch[] {
  const matches: TodoAnnotationMatch[] = [];
  const commentRegex = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g;

  let cm: RegExpExecArray | null;
  while ((cm = commentRegex.exec(source)) !== null) {
    const commentText = cm[0];
    const baseOffset = cm.index;
    TODO_REGEX.lastIndex = 0;
    let tm: RegExpExecArray | null;
    while ((tm = TODO_REGEX.exec(commentText)) !== null) {
      matches.push({
        keyword: tm[1] as TodoKeyword,
        start: baseOffset + tm.index,
        end: baseOffset + tm.index + tm[0].length,
      });
    }
  }

  return matches;
}

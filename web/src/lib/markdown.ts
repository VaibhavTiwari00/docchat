/**
 * A small markdown parser for answers: paragraphs, headings, lists, code, bold, italics,
 * links and citations like [1]. It returns a tree of plain objects, never HTML, so the
 * renderer can turn it into React elements and React escapes every piece of text. It is
 * forgiving on purpose: during streaming the text is often half-finished ("**bold" without
 * its closing stars), and anything it cannot read simply stays as text.
 */

export type Inline =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: Inline[] }
  | { type: 'em'; children: Inline[] }
  | { type: 'code'; text: string }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'cite'; n: number };

export type Block =
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'heading'; children: Inline[] }
  | { type: 'list'; ordered: boolean; start: number; items: Inline[][] }
  | { type: 'code'; text: string };

// One alternative per inline form: `code`, [text](url), [1] or [1, 2], **bold**, *italic*.
// A url may hold one level of brackets, as in https://en.wikipedia.org/wiki/Mercury_(planet).
// Bold and italic text must start and end with a non-space character. That is written
// without lookbehind, (?<=…), which Safari only understands from version 16.4.
const INLINE =
  /`([^`\n]+)`|\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\](?!\()|\*\*(\S|\S.*?\S)\*\*|\*([^\s*]|[^\s*].*?[^\s*])\*/g;

/** Only web and mail links survive; javascript: and other schemes become plain text. */
const isSafeHref = (href: string) => /^(https?:\/\/|mailto:)/i.test(href);

export function parseInline(text: string, depth = 0): Inline[] {
  const nodes: Inline[] = [];
  const inner = (part: string): Inline[] =>
    depth < 3 ? parseInline(part, depth + 1) : [{ type: 'text', text: part }];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) nodes.push({ type: 'text', text: text.slice(last, match.index) });
    const [whole, code, label, href, cites, strong, em] = match;
    if (code !== undefined) nodes.push({ type: 'code', text: code });
    else if (label !== undefined && href !== undefined) {
      nodes.push(
        isSafeHref(href)
          ? { type: 'link', href, children: inner(label) }
          : { type: 'text', text: label },
      );
    } else if (cites !== undefined) {
      for (const n of cites.split(',')) nodes.push({ type: 'cite', n: Number(n.trim()) });
    } else if (strong !== undefined) nodes.push({ type: 'strong', children: inner(strong) });
    else if (em !== undefined) nodes.push({ type: 'em', children: inner(em) });
    last = match.index + whole.length;
  }
  if (last < text.length) nodes.push({ type: 'text', text: text.slice(last) });
  return nodes;
}

const dropLast = (line: string, marker: string) => {
  const i = line.lastIndexOf(marker);
  return line.slice(0, i) + line.slice(i + marker.length);
};

/**
 * While an answer streams, its last line can stop inside **bold** or `code` whose closing
 * marker has not arrived yet, so the raw "**" would flash on screen until it does. This
 * drops such an unmatched opening marker from the last line. Once the answer is complete
 * the text is rendered as it is, so a real stray marker still shows. Inside an open code
 * fence nothing changes, because there the characters are shown as typed.
 */
export function hideOpenMarkers(text: string): string {
  const fences = text.split('\n').filter((line) => /^\s*```/.test(line)).length;
  if (fences % 2 === 1) return text;
  const start = text.lastIndexOf('\n') + 1;
  let line = text.slice(start);
  if ((line.match(/`/g) ?? []).length % 2 === 1) line = dropLast(line, '`');
  if ((line.match(/\*\*/g) ?? []).length % 2 === 1) line = dropLast(line, '**');
  return text.slice(0, start) + line;
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  // "as" stops TypeScript from concluding the list is always null: endList() below,
  // which it does not follow into, changes it.
  let list = null as { ordered: boolean; start: number; items: string[] } | null;
  let code: string[] | null = null;

  const endParagraph = () => {
    if (paragraph.length > 0)
      blocks.push({ type: 'paragraph', children: parseInline(paragraph.join('\n')) });
    paragraph = [];
  };
  const endList = () => {
    if (list) {
      const items = list.items.map((item) => parseInline(item));
      blocks.push({ type: 'list', ordered: list.ordered, start: list.start, items });
    }
    list = null;
  };

  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    if (code) {
      if (/^\s*```/.test(line)) {
        blocks.push({ type: 'code', text: code.join('\n') });
        code = null;
      } else code.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) {
      endParagraph();
      endList();
      code = [];
      continue;
    }
    if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
      // A horizontal rule (---, * * *) only separates blocks.
      endParagraph();
      endList();
      continue;
    }
    const item = /^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/.exec(line);
    if (item) {
      endParagraph();
      const ordered = item[1] !== undefined;
      if (list?.ordered !== ordered) {
        endList();
        list = { ordered, start: ordered ? Number(item[1]) : 1, items: [] };
      }
      list.items.push(item[2] ?? '');
      continue;
    }
    if (line.trim() === '') {
      // A blank line ends a paragraph but not a list: models often put one between items.
      endParagraph();
      continue;
    }
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);
    if (heading) {
      endParagraph();
      endList();
      blocks.push({ type: 'heading', children: parseInline(heading[1] ?? '') });
      continue;
    }
    if (list && /^\s{2,}\S/.test(line)) {
      // An indented line continues the last list item.
      list.items[list.items.length - 1] += ` ${line.trim()}`;
      continue;
    }
    endList();
    paragraph.push(line);
  }
  // A code fence still open (the answer is mid-stream) shows what it has so far.
  if (code) blocks.push({ type: 'code', text: code.join('\n') });
  endParagraph();
  endList();
  return blocks;
}

/** The text without markup, for screen reader announcements. */
export function toPlainText(blocks: Block[]): string {
  const inline = (nodes: Inline[]): string =>
    nodes
      .map((node) => {
        if (node.type === 'text' || node.type === 'code') return node.text;
        if (node.type === 'cite') return `[${node.n}]`;
        return inline(node.children);
      })
      .join('');
  return blocks
    .map((block) => {
      if (block.type === 'code') return block.text;
      if (block.type === 'list') return block.items.map((item) => inline(item)).join(' ');
      return inline(block.children);
    })
    .join(' ');
}

// Converts the editor's JSON document to Markdown for export. Pure; unit tested.
export interface Node {
  type?: string;
  text?: string;
  content?: Node[];
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
}

const inline = (n: Node): string => {
  if (n.type === 'hardBreak') return '  \n';
  if (n.text === undefined) return (n.content ?? []).map(inline).join('');
  let t = n.text;
  for (const m of n.marks ?? []) {
    if (m.type === 'code') t = `\`${t}\``;
    if (m.type === 'bold') t = `**${t}**`;
    if (m.type === 'italic') t = `*${t}*`;
    if (m.type === 'strike') t = `~~${t}~~`;
    if (m.type === 'link') t = `[${t}](${String(m.attrs?.href ?? '')})`;
  }
  return t;
};

const indent = (text: string, by: string) =>
  text
    .split('\n')
    .map((l) => (l ? by + l : l))
    .join('\n');

function block(n: Node): string {
  const children = n.content ?? [];
  switch (n.type) {
    case 'heading':
      return `${'#'.repeat(Number(n.attrs?.level ?? 1))} ${inline(n)}`;
    case 'paragraph':
      return inline(n);
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return children
        .map((item, i) => {
          const marker = n.type === 'orderedList' ? `${i + 1}. ` : n.type === 'taskList' ? `- [${item.attrs?.checked ? 'x' : ' '}] ` : '- ';
          const [first, ...rest] = (item.content ?? []).map(block);
          return [marker + (first ?? ''), ...rest.map((r) => indent(r, '  '))].join('\n');
        })
        .join('\n');
    case 'blockquote':
      return indent(children.map(block).join('\n\n'), '> ');
    case 'codeBlock':
      return `\`\`\`\n${inline(n)}\n\`\`\``;
    case 'horizontalRule':
      return '---';
    case 'table':
      return children
        .map((row, i) => {
          const cells = (row.content ?? []).map((c) => (c.content ?? []).map(inline).join(' ').replace(/\|/g, '\\|'));
          const line = `| ${cells.join(' | ')} |`;
          return i === 0 ? `${line}\n| ${cells.map(() => '---').join(' | ')} |` : line;
        })
        .join('\n');
    case 'docImage':
    case 'image':
      return `![${String(n.attrs?.alt ?? 'image')}](attachment)`;
    default:
      return children.map(block).join('\n\n');
  }
}

export const toMarkdown = (title: string, doc: Node) => `# ${title}\n\n${(doc.content ?? []).map(block).join('\n\n')}\n`;

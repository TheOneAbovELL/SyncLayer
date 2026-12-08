import { describe, it, expect } from 'vitest';
import { toMarkdown } from './markdown';

describe('markdown export', () => {
  it('converts headings, marks, lists, checklists and tables', () => {
    const p = (text: string, marks?: { type: string; attrs?: Record<string, unknown> }[]) => ({ type: 'paragraph', content: [{ type: 'text', text, marks }] });
    const md = toMarkdown('Plan', {
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Goals' }] },
        p('bold', [{ type: 'bold' }]),
        p('site', [{ type: 'link', attrs: { href: 'https://example.com' } }]),
        {
          type: 'bulletList',
          content: [
            { type: 'listItem', content: [p('one')] },
            { type: 'listItem', content: [p('two')] },
          ],
        },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [p('done')] }] },
        {
          type: 'table',
          content: [
            { type: 'tableRow', content: [{ type: 'tableHeader', content: [p('A')] }] },
            { type: 'tableRow', content: [{ type: 'tableCell', content: [p('1')] }] },
          ],
        },
      ],
    });
    expect(md).toBe('# Plan\n\n## Goals\n\n**bold**\n\n[site](https://example.com)\n\n- one\n- two\n\n- [x] done\n\n| A |\n| --- |\n| 1 |\n');
  });
});

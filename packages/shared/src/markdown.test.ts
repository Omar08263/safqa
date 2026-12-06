import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
// @ts-expect-error Shared's tsconfig omits JSX; Vitest transforms this TSX import.
import { Markdown } from '../../../apps/web/src/components/markdown';
import { parseMarkdown } from './markdown';

describe('parseMarkdown', () => {
  it('turns bold, lists, and fences into blocks', () => {
    const blocks = parseMarkdown(
      '```markdown\n**سعر** 14999\n- نون\n1. جوميا\n```',
    );
    expect(blocks[0]).toEqual({
      type: 'p',
      spans: [{ text: 'سعر', bold: true }, { text: ' 14999' }],
    });
    expect(blocks[1]).toMatchObject({ type: 'li', spans: [{ text: 'نون' }] });
    expect(blocks[2]).toMatchObject({
      type: 'li',
      ordered: true,
      orderedNumber: 1,
    });
  });

  it('preserves ordered-list numbering after introductory prose', () => {
    const blocks = parseMarkdown('intro\n1. item\n2. next');
    expect(blocks.slice(1)).toMatchObject([
      {
        type: 'li',
        ordered: true,
        orderedNumber: 1,
        spans: [{ text: 'item' }],
      },
      {
        type: 'li',
        ordered: true,
        orderedNumber: 2,
        spans: [{ text: 'next' }],
      },
    ]);
  });

  it('renders the first ordered item as 1 after introductory prose', () => {
    const html = renderToStaticMarkup(
      createElement(Markdown, { text: 'intro\n1. item' }),
    );
    expect(html).toContain('1. <span>item</span>');
  });
});

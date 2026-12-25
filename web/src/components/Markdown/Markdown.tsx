import { Fragment, memo, useMemo, type ReactNode } from 'react';
import { hideOpenMarkers, parseMarkdown, type Block, type Inline } from '../../lib/markdown';
import styles from './Markdown.module.css';

type RenderCite = (n: number) => ReactNode;

interface Props {
  text: string;
  /** What to show for a citation such as [1]. */
  renderCite: RenderCite;
  /** Shown at the end of the last block, such as a typing caret. */
  trailing?: ReactNode;
  /** The text is still arriving: hide a bold or code marker that is not closed yet. */
  streaming?: boolean;
}

function renderInline(nodes: Inline[], renderCite: RenderCite): ReactNode[] {
  return nodes.map((node, i) => {
    switch (node.type) {
      case 'text':
        return <Fragment key={i}>{node.text}</Fragment>;
      case 'strong':
        return <strong key={i}>{renderInline(node.children, renderCite)}</strong>;
      case 'em':
        return <em key={i}>{renderInline(node.children, renderCite)}</em>;
      case 'code':
        return <code key={i}>{node.text}</code>;
      case 'link':
        return (
          <a key={i} href={node.href} target="_blank" rel="noopener noreferrer">
            {renderInline(node.children, renderCite)}
          </a>
        );
      case 'cite':
        return <Fragment key={i}>{renderCite(node.n)}</Fragment>;
    }
  });
}

function renderBlock(block: Block, key: number, renderCite: RenderCite, trailing: ReactNode) {
  switch (block.type) {
    case 'paragraph':
      return (
        <p key={key}>
          {renderInline(block.children, renderCite)}
          {trailing}
        </p>
      );
    case 'heading':
      return (
        <p key={key} className={styles.heading}>
          <strong>{renderInline(block.children, renderCite)}</strong>
          {trailing}
        </p>
      );
    case 'list': {
      const List = block.ordered ? 'ol' : 'ul';
      return (
        <List key={key} start={block.ordered && block.start !== 1 ? block.start : undefined}>
          {block.items.map((item, i) => (
            <li key={i}>
              {renderInline(item, renderCite)}
              {i === block.items.length - 1 && trailing}
            </li>
          ))}
        </List>
      );
    }
    case 'code':
      return (
        <Fragment key={key}>
          <pre>
            <code>{block.text}</code>
          </pre>
          {trailing}
        </Fragment>
      );
  }
}

/**
 * Renders an answer's markdown as React elements. React escapes all text and nothing is
 * ever inserted as HTML (no dangerouslySetInnerHTML), so markup inside an answer shows as
 * plain text instead of running. memo skips re-rendering when the text has not changed.
 */
export const Markdown = memo(function Markdown({
  text,
  renderCite,
  trailing,
  streaming = false,
}: Props) {
  const blocks = useMemo(
    () => parseMarkdown(streaming ? hideOpenMarkers(text) : text),
    [text, streaming],
  );
  return (
    <div className={styles.markdown}>
      {blocks.map((block, i) =>
        renderBlock(block, i, renderCite, i === blocks.length - 1 ? trailing : null),
      )}
      {blocks.length === 0 && trailing}
    </div>
  );
});

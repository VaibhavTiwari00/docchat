import type { ReactNode } from 'react';
import type { DoneData } from '../../api/types';
import { cx } from '../../lib/cx';
import { answerSteps, formatCount, formatDuration, toolLabel, type Step } from './activityText';
import styles from './Activity.module.css';
import type { ToolActivity, Turn } from './chatReducer';

/** One line of tool work: a mark, what happened, and how long it took or that it failed. */
function StepLine({ step, running = false }: { step: Step; running?: boolean }) {
  const failed = step.ok === false;
  return (
    <li className={cx(styles.step, running && styles.running, failed && styles.failed)}>
      <span className={styles.mark} aria-hidden="true">
        {running ? '' : failed ? '–' : '✓'}
      </span>
      <span className={styles.label}>
        {step.label}
        {failed ? (
          <span className={styles.tag}> failed</span>
        ) : (
          step.ms !== undefined && <span className={styles.time}> {formatDuration(step.ms)}</span>
        )}
      </span>
    </li>
  );
}

/** The agent's tool calls while it works, newest last. */
export function AgentSteps({ tools }: { tools: ToolActivity[] }) {
  return (
    <ol className={cx(styles.steps, styles.live)} aria-label="Agent steps">
      {tools.map((tool, i) => {
        const running = tool.status === 'running';
        const step = { label: toolLabel(tool, !running), ms: tool.ms, ok: tool.ok };
        // The list only grows, so a call keeps its position as its key.
        return <StepLine key={i} step={step} running={running} />;
      })}
    </ol>
  );
}

const formatPassages = (n: number) => `${formatCount(n)} ${n === 1 ? 'passage' : 'passages'}`;

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className={styles.fact}>
      <dt className={styles.term}>{term}</dt>
      <dd className={styles.value}>{children}</dd>
    </div>
  );
}

/**
 * "How I got this": a <details> element, which the browser opens and closes by itself
 * with no script, works with the keyboard, and tells screen readers whether it is
 * expanded. It starts closed, so the answer stays the main thing on the page. Inside are
 * the tool calls (agent mode) or the single search (simple mode), the time and the tokens.
 */
export function AnswerDetails({ turn, done }: { turn: Turn; done: DoneData }) {
  const steps = answerSteps(turn.tools, done);
  const agent = turn.mode === 'agent' || steps.length > 0;
  const passages = turn.sources.length;

  return (
    <details className={styles.details}>
      <summary className={styles.summary}>
        <span className={styles.caret} aria-hidden="true" />
        How I got this
      </summary>
      <div className={styles.body}>
        {agent &&
          (steps.length > 0 ? (
            <ol className={styles.steps}>
              {steps.map((step, i) => (
                <StepLine key={i} step={step} />
              ))}
            </ol>
          ) : (
            <p className={styles.plain}>Answered without using a tool.</p>
          ))}
        <dl className={styles.facts}>
          {agent ? (
            <Fact term="Steps">{formatCount(done.steps ?? steps.length + 1)}</Fact>
          ) : (
            <Fact term="Search">
              One search, {passages === 0 ? 'no passages found' : formatPassages(passages)}
            </Fact>
          )}
          <Fact term="Time">{formatDuration(done.latencyMs)}</Fact>
          <Fact term="Tokens">
            {formatCount(done.usage.inputTokens)} in · {formatCount(done.usage.outputTokens)} out
          </Fact>
        </dl>
      </div>
    </details>
  );
}

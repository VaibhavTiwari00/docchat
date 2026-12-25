import { useId, useState, type ReactNode } from 'react';
import type { DoneData } from '../../api/types';
import { disclosure as copy } from '../../copy';
import { cx } from '../../lib/cx';
import { answerSteps, formatCount, formatDuration, toolLabel, type Step } from './activityText';
import styles from './Activity.module.css';
import type { ToolActivity, Turn } from './chatReducer';

/** One step on the rule: what happened, then how long it took or that it failed. */
function StepLine({ step, running = false }: { step: Step; running?: boolean }) {
  const failed = step.ok === false;
  return (
    <li className={cx(styles.step, running && styles.running, failed && styles.failed)}>
      <span className={styles.label}>{step.label}</span>{' '}
      {failed ? (
        <span className={styles.time}>{copy.failed}</span>
      ) : (
        step.ms !== undefined && <span className={styles.time}>{formatDuration(step.ms)}</span>
      )}
    </li>
  );
}

/** The agent's tool calls while it works, newest last. */
export function AgentSteps({ tools }: { tools: ToolActivity[] }) {
  return (
    <ol className={cx(styles.steps, styles.live)} aria-label={copy.liveSteps}>
      {tools.map((tool, i) => {
        const running = tool.status === 'running';
        const step = { label: toolLabel(tool, !running), ms: tool.ms, ok: tool.ok };
        // The list only grows, so a call keeps its position as its key.
        return <StepLine key={i} step={step} running={running} />;
      })}
    </ol>
  );
}

function Fact({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className={styles.fact}>
      <dt className={styles.term}>{term}</dt>
      <dd className={styles.value}>{children}</dd>
    </div>
  );
}

/**
 * "How this was answered": a button that shows and hides the panel under it. It starts
 * closed, so the answer stays the main thing on the page. Inside are the tool calls (agent
 * mode) or the single search (simple mode) on a thin rule, then the time and the tokens.
 * A closed panel carries the hidden attribute, so screen readers skip it too; the CSS
 * keeps it on screen while it folds away.
 */
export function AnswerDetails({ turn, done }: { turn: Turn; done: DoneData }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const steps = answerSteps(turn.tools, done);
  const agent = turn.mode === 'agent' || steps.length > 0;
  const passages = turn.sources.length;

  let work;
  if (!agent)
    work = <p className={styles.steps}>{copy.oneSearch(formatCount(passages), passages)}</p>;
  else if (steps.length === 0) work = <p className={styles.steps}>{copy.noTool}</p>;
  else {
    work = (
      <ol className={styles.steps}>
        {steps.map((step, i) => (
          <StepLine key={i} step={step} />
        ))}
      </ol>
    );
  }

  return (
    <div className={styles.disclosure}>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((current) => !current)}
      >
        <span className={styles.caret} aria-hidden="true" />
        {copy.summary}
      </button>
      <div id={panelId} className={styles.panel} hidden={!open}>
        <div className={styles.fold}>
          <div className={styles.body}>
            {work}
            <dl className={styles.facts}>
              {agent && (
                <Fact term={copy.steps}>{formatCount(done.steps ?? steps.length + 1)}</Fact>
              )}
              <Fact term={copy.time}>{formatDuration(done.latencyMs)}</Fact>
              <Fact term={copy.tokens}>
                {copy.tokenUsage(
                  formatCount(done.usage.inputTokens),
                  formatCount(done.usage.outputTokens),
                )}
              </Fact>
            </dl>
          </div>
        </div>
      </div>
    </div>
  );
}

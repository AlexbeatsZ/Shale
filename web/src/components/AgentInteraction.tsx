import type { AgentChecklist } from '../../../desktop/src/agentTypes';
import type { Inquiry } from '../lib/agentConversation';
import Icon from './Icon';
import '../styles/agent-interaction.css';

export function AgentPlan({ data }: { data: AgentChecklist }) {
  const done = data.plan.filter(step => step.status === 'completed').length;
  return <details className="agent-plan" open>
    <summary>
      <Icon name="chevron-down" size={16} />
      <span>计划</span>
      <span className="agent-plan-progress">{done} / {data.plan.length}</span>
    </summary>
    <div className="agent-plan-content">
      {data.explanation && <p>{data.explanation}</p>}
      <ol>{data.plan.map(({ step, status }, i) => <li key={i} data-status={status}>
        <span className="agent-step-dot">{status === 'completed' && <Icon name="check" size={12} />}</span>
        <span>{step}</span>
      </li>)}</ol>
    </div>
  </details>;
}

interface Props {
  data: Inquiry;
  answer(token: string, index: number, reply: Inquiry['replies'][number]): void;
  respond(token: string): Promise<void>;
  stop(): void;
}

export function AgentInquiryForm({ data, answer, respond, stop }: Props) {
  const { questions, token, replies, sending, error } = data;
  const count = replies.filter(r => r.option !== undefined || r.text.trim()).length;
  return <form className="agent-inquiry" onSubmit={e => {
    e.preventDefault();
    if (!sending && count === questions.length) void respond(token);
  }}>
    <div className="agent-inquiry-fields">
      {questions.map(({ id, header, question, options }, index) => {
        const reply = replies[index];
        return <fieldset key={id} disabled={sending}>
          <legend>
            {header && <span>{header}</span>}
            {question}
          </legend>
          {options?.map((option, i) => <label key={i}>
            <input type="radio" name={'question-' + index} checked={reply.option === i} value={option.label}
              onChange={() => answer(token, index, { option: i, text: '' })} />
            <span>{option.label}{option.description && <small>{option.description}</small>}</span>
          </label>)}
          <textarea rows={options?.length ? 1 : 2} maxLength={4096} value={reply.text} aria-label={question}
            placeholder={options?.length ? '或输入其他回答' : '输入回答'}
            onChange={e => answer(token, index, { text: e.currentTarget.value })} />
        </fieldset>;
      })}
    </div>
    {error && <div className="agent-banner is-error" role="alert">{error}</div>}
    <div className="agent-inquiry-actions">
      {questions.length > 1 && <span>已答 {count} / {questions.length}</span>}
      <button type="submit" disabled={sending || count !== questions.length}>提交回答</button>
      <button type="button" className="agent-send is-stop" title="停止生成" onClick={stop}><Icon name="stop" size={16} /></button>
    </div>
  </form>;
}

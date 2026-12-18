import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AgentModel } from '../../../desktop/src/agentTypes';
import { modelName, type ModelGroup } from '../lib/agentModels';
import Icon from './Icon';

const levels: Record<string, string> = { '': '默认', none: '关闭', minimal: '最低', low: '低', medium: '中', high: '高', xhigh: '极高', max: '最高' };
const level = (value: string) => levels[value] ?? value;

export default function AgentModelPicker({ groups, account, current, effort, disabled, choose, adjust, verbosity, detail }: {
  groups: ModelGroup[]; account: string; current?: AgentModel; effort: string; disabled: boolean;
  choose(account: string, model: AgentModel): void; adjust(value: string): void; verbosity: string; detail(value: string): void;
}) {
  const [panel, open] = useState<'models' | 'effort'>();
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const steps = ['', ...(current?.efforts.filter(Boolean) ?? [])];
  const label = current ? modelName(current) : '选择模型';
  useLayoutEffect(() => {
    if (!panel || disabled) { open(undefined); return; }
    const box = pop.current!, anchor = button.current!;
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      box.style.left = Math.max(8, Math.min(innerWidth - box.offsetWidth - 8, rect.left + rect.width / 2 - box.offsetWidth / 2)) + 'px';
      box.style.bottom = innerHeight - rect.top + 8 + 'px';
      box.style.maxHeight = Math.max(80, rect.top - 16) + 'px';
    };
    const dismiss = (e: Event) => {
      if (!box.contains(e.target as Node) && !anchor.contains(e.target as Node)) open(undefined);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); open(undefined); anchor.focus(); }
    };
    place();
    box.querySelector<HTMLElement>('input, [aria-checked=true], button:first-child')?.focus({ preventScroll: true });
    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, [panel, disabled]);
  return <>
    <button type="button" ref={button} className="agent-model" aria-label="模型" aria-expanded={!!panel} disabled={disabled}
      onClick={() => open(panel ? undefined : steps.length > 1 || current?.verbosity ? 'effort' : 'models')}>
      <span>{label}</span>{steps.length > 1 && <small>{level(effort)}</small>}<Icon name="chevron-down" size={13} />
    </button>
    {panel && createPortal(<div className="agent-picker" ref={pop} onKeyDown={e => e.stopPropagation()}>
      {panel === 'effort' ? <>
        <div className="agent-level"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M14 2 4 14h7l-1 8 10-12h-7z" /></svg>
          <button className="agent-show-models" type="button" onClick={() => open('models')}>{label}<Icon name="chevron-right" size={14} /></button>
          <button type="button" title="恢复默认" onClick={() => { adjust(''); detail('high'); }}><Icon name="undo" size={14} /></button>
        </div>
        {steps.length > 1 && <Slider name="推理强度" steps={steps} value={effort} format={level} change={adjust} />}
        {current?.verbosity && <Slider name="回答详略" steps={['low', 'medium', 'high']} value={verbosity}
          format={value => value === 'high' ? '详细' : value === 'medium' ? '适中' : '简洁'} change={detail} />}
      </> : groups.map(group => !group.models.length && !group.error ? null :
        <section key={group.account.id} data-service={group.account.id}>
          <strong>{group.account.label}</strong>
          {group.error && <div>{group.error}</div>}
          {group.models.map(m => <button type="button" role="radio" key={m.id} aria-checked={account === group.account.id && current?.id === m.id}
            onClick={() => { choose(group.account.id, m); open(undefined); button.current?.focus(); }}>
            {modelName(m)}{account === group.account.id && current?.id === m.id && <Icon name="check" size={15} />}
          </button>)}
        </section>)}
    </div>, document.body)}
  </>;
}

function Slider({ name, steps, value, format, change }: {
  name: string; steps: string[]; value: string; format(value: string): string; change(value: string): void;
}) {
  const index = Math.max(0, steps.indexOf(value));
  const percent = (i: number) => i / (steps.length - 1) * 100 + '%';
  return <label className="agent-range">
    <span>{name}<strong>{format(value)}</strong></span>
    <span className="agent-slider">
      <span style={{ width: percent(index) }} />
      {steps.map((step, i) => <i key={step} style={{ left: percent(i) }} />)}
      <input type="range" min={0} max={steps.length - 1} value={index} aria-label={name} aria-valuetext={format(value)}
        onChange={e => change(steps[e.target.valueAsNumber])} />
    </span>
  </label>;
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { AgentModel } from '../../../desktop/src/agentTypes';
import { modelName, type ModelGroup } from '../lib/agentModels';
import Icon from './Icon';
import '../styles/agent-model-picker.css';

const levels: Record<string, string> = {
  '': '默认',
  none: '关闭',
  minimal: '最低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
};
const level = (value: string) => levels[value] ?? value;
const verbosityLabel = (value: string) => value === 'high' ? '详细' : value === 'medium' ? '适中' : '简洁';

export default function AgentModelPicker({
  groups,
  account,
  current,
  effort,
  disabled,
  choose,
  adjust,
  verbosity,
  detail,
}: {
  groups: ModelGroup[];
  account: string;
  current?: AgentModel;
  effort: string;
  disabled: boolean;
  choose(account: string, model: AgentModel): void;
  adjust(value: string): void;
  verbosity: string;
  detail(value: string): void;
}) {
  const [panel, setPanel] = useState<'models' | 'effort'>();
  const [query, setQuery] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const steps = useMemo(() => ['', ...(current?.efforts.filter(Boolean) ?? [])], [current]);
  const hasEffort = steps.length > 1;
  const hasVerbosity = !!current?.verbosity;
  const hasControls = hasEffort || hasVerbosity;
  const label = current ? modelName(current) : '选择模型';
  const currentGroup = useMemo(() => groups.find(g => g.account.id === account), [groups, account]);
  const isDefault = (!hasEffort || effort === '') && (!hasVerbosity || verbosity === 'high');

  const totalModels = useMemo(() => groups.reduce((sum, g) => sum + g.models.length, 0), [groups]);
  const showSearch = totalModels >= 8;

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out: ModelGroup[] = [];
    for (const group of groups) {
      if (!q) {
        if (group.models.length || group.error) out.push(group);
        continue;
      }
      if (group.account.label.toLowerCase().includes(q)) {
        if (group.models.length || group.error) out.push(group);
        continue;
      }
      const models = group.models.filter(m =>
        modelName(m).toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
      );
      if (models.length) out.push({ ...group, models, error: undefined });
    }
    return out;
  }, [groups, query]);

  const open = (next?: 'models' | 'effort') => {
    if (next !== 'models') setQuery('');
    setPanel(next);
  };

  useEffect(() => {
    if (panel === 'effort' && !hasControls) setPanel('models');
  }, [panel, hasControls]);

  useLayoutEffect(() => {
    if (!panel || disabled) {
      setPanel(undefined);
      setQuery('');
      return;
    }
    const box = pop.current;
    const anchor = button.current;
    if (!box || !anchor) return;

    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const pad = 8;
      const width = box.offsetWidth;
      const left = Math.max(pad, Math.min(window.innerWidth - width - pad, rect.right - width));
      const spaceAbove = rect.top - pad * 2;
      const spaceBelow = window.innerHeight - rect.bottom - pad * 2;
      const above = spaceAbove >= 150 || spaceAbove >= spaceBelow;
      const maxH = Math.min(460, Math.max(120, above ? spaceAbove : spaceBelow));
      box.style.left = left + 'px';
      if (above) {
        box.style.top = 'auto';
        box.style.bottom = window.innerHeight - rect.top + 8 + 'px';
        box.style.maxHeight = maxH + 'px';
        box.dataset.side = 'top';
      } else {
        box.style.bottom = 'auto';
        box.style.top = rect.bottom + 8 + 'px';
        box.style.maxHeight = maxH + 'px';
        box.dataset.side = 'bottom';
      }
    };

    const dismiss = (e: Event) => {
      if (!box.contains(e.target as Node) && !anchor.contains(e.target as Node)) open(undefined);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        open(undefined);
        anchor.focus();
      }
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(box);
    observer.observe(anchor);
    if (anchor.parentElement) observer.observe(anchor.parentElement);

    const target = panel === 'models'
      ? box.querySelector<HTMLElement>('input[type=search], [aria-checked=true], section button')
      : box.querySelector<HTMLElement>('input[type=range], .agent-show-models');
    target?.focus({ preventScroll: true });
    if (panel === 'models') {
      box.querySelector<HTMLElement>('[aria-checked=true]')?.scrollIntoView({ block: 'nearest' });
    }

    window.addEventListener('resize', place);
    document.addEventListener('scroll', place, true);
    document.addEventListener('pointerdown', dismiss, true);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', escape, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
      document.removeEventListener('scroll', place, true);
      document.removeEventListener('pointerdown', dismiss, true);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', escape, true);
    };
  }, [panel, disabled]);

  const handleListKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.tagName === 'INPUT') {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        listRef.current?.querySelector<HTMLButtonElement>('.agent-picker-option')?.focus();
      }
      return;
    }
    if (e.key === 'ArrowLeft' && hasControls) {
      e.preventDefault();
      open('effort');
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const options = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('.agent-picker-option') ?? []);
    if (!options.length) return;
    e.preventDefault();
    const idx = options.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'Home' ? 0
      : e.key === 'End' ? options.length - 1
      : e.key === 'ArrowDown' ? (idx + 1 + options.length) % options.length
      : (idx - 1 + options.length) % options.length;
    options[next]?.focus();
  };

  return <>
    <button
      type="button"
      ref={button}
      className="agent-model"
      aria-label="模型"
      aria-expanded={!!panel}
      disabled={disabled}
      onClick={() => open(panel ? undefined : hasControls ? 'effort' : 'models')}
    >
      <span className="agent-model-name">{label}</span>
      {hasEffort && (
        <small className={`agent-model-badge${effort ? ' is-custom' : ''}`}>
          {level(effort)}
        </small>
      )}
      <Icon name="chevron-down" size={14} className="agent-model-chevron" />
    </button>
    {panel && createPortal(
      <div
        className="agent-picker"
        ref={pop}
        data-view={panel}
        onKeyDown={e => e.stopPropagation()}
      >
        {panel === 'effort' ? (
          <div className="agent-picker-panel" key="effort">
            <div className="agent-level">
              <button
                className="agent-show-models"
                type="button"
                onClick={() => open('models')}
              >
                <span className="agent-picker-emblem" aria-hidden="true">
                  <Icon name="sparkles" size={15} />
                </span>
                <span className="agent-picker-current">
                  <span className="agent-picker-current-name">{label}</span>
                  {currentGroup && (
                    <span className="agent-picker-current-sub">{currentGroup.account.label}</span>
                  )}
                </span>
                <Icon name="chevron-right" size={15} className="agent-picker-arrow" />
              </button>
              <button
                type="button"
                className="agent-picker-reset"
                title="恢复默认"
                aria-label="恢复默认"
                disabled={isDefault}
                onClick={() => { adjust(''); detail('high'); }}
              >
                <Icon name="undo" size={15} />
              </button>
            </div>
            <div className="agent-picker-controls">
              {hasEffort && (
                <Slider
                  name="推理强度"
                  steps={steps}
                  value={effort}
                  defaultValue=""
                  format={level}
                  change={adjust}
                />
              )}
              {hasVerbosity && (
                <Slider
                  name="回答详略"
                  steps={['low', 'medium', 'high']}
                  value={verbosity}
                  defaultValue="high"
                  format={verbosityLabel}
                  change={detail}
                />
              )}
            </div>
          </div>
        ) : (
          <div className="agent-picker-panel is-models" key="models" onKeyDown={handleListKeyDown}>
            <div className="agent-picker-header">
              {hasControls && (
                <button
                  type="button"
                  className="agent-picker-back"
                  aria-label="返回参数设置"
                  title="返回"
                  onClick={() => open('effort')}
                >
                  <Icon name="arrow-left" size={15} />
                </button>
              )}
              <span className="agent-picker-title">选择模型</span>
            </div>
            {showSearch && (
              <div className="agent-picker-search">
                <Icon name="search" size={14} />
                <input
                  type="search"
                  placeholder="筛选模型"
                  aria-label="筛选模型"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    className="agent-picker-clear"
                    aria-label="清空筛选"
                    onClick={() => setQuery('')}
                  >
                    <Icon name="x" size={13} />
                  </button>
                )}
              </div>
            )}
            <div className="agent-picker-list" ref={listRef}>
              {filteredGroups.map(group => (
                <section key={group.account.id} data-service={group.account.id}>
                  <strong className="agent-picker-group-label">{group.account.label}</strong>
                  {group.error && (
                    <div className="agent-picker-group-error">
                      <Icon name="triangle-alert" size={13} />
                      <span>{group.error}</span>
                    </div>
                  )}
                  {group.models.map(m => {
                    const selected = account === group.account.id && current?.id === m.id;
                    const tunable = m.efforts.filter(Boolean).length > 0 || !!m.verbosity;
                    return (
                      <button
                        type="button"
                        role="radio"
                        key={m.id}
                        className="agent-picker-option"
                        aria-checked={selected}
                        aria-label={modelName(m)}
                        onClick={() => {
                          choose(group.account.id, m);
                          open(undefined);
                          button.current?.focus();
                        }}
                      >
                        <span className="agent-picker-option-name">{modelName(m)}</span>
                        <span className="agent-picker-option-trail" aria-hidden="true">
                          {tunable && !selected && <Icon name="sliders" size={12} className="agent-picker-option-tune" />}
                          {selected && <Icon name="check" size={15} className="agent-picker-option-check" />}
                        </span>
                      </button>
                    );
                  })}
                </section>
              ))}
              {!filteredGroups.length && (
                <div className="agent-picker-empty">没有匹配的模型</div>
              )}
            </div>
          </div>
        )}
      </div>,
      document.body,
    )}
  </>;
}

function Slider({
  name,
  steps,
  value,
  defaultValue,
  format,
  change,
}: {
  name: string;
  steps: string[];
  value: string;
  defaultValue: string;
  format(value: string): string;
  change(value: string): void;
}) {
  const index = Math.max(0, steps.indexOf(value));
  const max = Math.max(1, steps.length - 1);
  const ratio = index / max;
  const customized = value !== defaultValue;
  const showAllTicks = steps.length <= 6;

  return (
    <div className="agent-range">
      <div className="agent-range-head">
        <span className="agent-range-label">{name}</span>
        <strong className={`agent-range-value${customized ? ' is-custom' : ''}`}>{format(value)}</strong>
      </div>
      <div className="agent-slider" style={{ '--slider-ratio': ratio } as CSSProperties}>
        {index > 0 && <span className="agent-slider-active" aria-hidden="true" />}
        {index < max && <span className="agent-slider-inactive" aria-hidden="true" />}
        {steps.map((step, i) => {
          if (i === index) return null;
          const pos = i === 0 ? '7px'
            : i === max ? 'calc(100% - 7px)'
            : `calc(4px + (100% - 8px) * ${i / max})`;
          return (
            <i
              key={step}
              className={`agent-slider-dot${i < index ? ' is-active' : ''}`}
              style={{ left: pos }}
              aria-hidden="true"
            />
          );
        })}
        <input
          type="range"
          min={0}
          max={max}
          step={1}
          value={index}
          aria-label={name}
          aria-valuetext={format(value)}
          onChange={e => change(steps[e.target.valueAsNumber])}
        />
        <span className="agent-slider-handle" aria-hidden="true" />
      </div>
      <div className="agent-slider-ticks" aria-hidden="true">
        {steps.map((step, i) => {
          if (!showAllTicks && i !== 0 && i !== max && i !== index) return null;
          const edge = i === 0 ? 'is-start' : i === max ? 'is-end' : '';
          const style: CSSProperties | undefined = i === 0 || i === max
            ? undefined
            : { left: `calc(4px + (100% - 8px) * ${i / max})` };
          return (
            <span
              key={step}
              className={`agent-slider-tick ${edge}${i === index ? ' is-current' : ''}`}
              style={style}
              onClick={() => change(step)}
            >
              {format(step)}
            </span>
          );
        })}
      </div>
    </div>
  );
}

import { Children, cloneElement, createContext, isValidElement, useContext, useId, useRef, type ReactElement, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Modal } from '../lib/shale/ui';
import Icon from './Icon';

/** Settings navigation owns the breakpoint; preference rows share it without listeners. */
export const SettingsMobileContext = createContext(false);
const textOf = (node: ReactNode): string => Children.toArray(node).map(child =>
  isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : String(child)).join('');

/** A touch preference opens a single-choice dialog; the original select owns change events. */
function SelectPreference({ field, name, desc, id, fieldId }: {
  field: ReactElement<SelectHTMLAttributes<HTMLSelectElement>>; name: ReactNode; desc?: ReactNode; id: string; fieldId: string;
}) {
  const select = useRef<HTMLSelectElement>(null);
  const collect = (nodes: ReactNode): ReactElement[] => Children.toArray(nodes).flatMap(child =>
    isValidElement<{ children?: ReactNode }>(child) ? child.type === 'option' ? [child] : collect(child.props.children) : []);
  const options = collect(field.props.children);
  const value = String(field.props.value ?? field.props.defaultValue ?? (options[0]?.props as any)?.value ?? '');
  const current = options.find(option => String((option.props as any).value ?? textOf((option.props as any).children)) === value);
  const choose = () => {
    if (!select.current) return;
    const source = select.current;
    const modal = new Modal(undefined).setTitle(textOf(name));
    modal.modalEl.classList.add('preference-choice');
    const choices = document.createElement('div'); choices.className = 'preference-options'; choices.setAttribute('role', 'radiogroup'); choices.setAttribute('aria-label', textOf(name));
    choices.onkeydown = event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const buttons = [...choices.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length;
      event.preventDefault(); buttons[next]?.focus();
    };
    for (const option of Array.from(source.options)) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'preference-option';
      button.textContent = option.label; button.disabled = option.disabled || Boolean(option.closest('optgroup')?.disabled);
      button.setAttribute('role', 'radio'); button.setAttribute('aria-checked', String(option.selected));
      if (option.selected) button.dataset.initialFocus = '';
      button.onclick = () => { source.value = option.value; source.dispatchEvent(new Event('change', { bubbles: true })); modal.close(); };
      choices.append(button);
    }
    const actions = document.createElement('div'); actions.className = 'modal-actions';
    const cancel = document.createElement('button'); cancel.className = 'btn secondary'; cancel.textContent = '取消'; cancel.onclick = () => modal.close();
    actions.append(cancel); modal.contentEl.append(choices, actions); modal.open();
  };
  return <>
    {cloneElement(field, { ref: select, hidden: true, tabIndex: -1, id: `${fieldId}-native`, 'aria-hidden': true } as SelectHTMLAttributes<HTMLSelectElement>)}
    <button type="button" id={fieldId} className="preference-select" disabled={field.props.disabled} onClick={choose}
      aria-labelledby={id} aria-describedby={`${id}-value`} aria-haspopup="dialog">
      <span className="info"><span className="name" id={id}>{name}</span><span className="preference-selected" id={`${id}-value`}>{current ? textOf((current.props as any).children) : value}</span>
        {desc && <span className="desc">{desc}</span>}</span><Icon name="chevron-right" size={20} />
    </button>
  </>;
}

/**
 * Native settings share preference semantics and keep their own persistence/state.
 * `data-setting-name` is the anchor settings search scrolls to (see settingsCatalog.ts).
 * `error` is the row's inline supporting text; the field is marked invalid.
 */
export function SettingRow({ name, desc, children, className = '', error }: {
  name: ReactNode; desc?: ReactNode; children: ReactNode; className?: string; error?: ReactNode;
}) {
  const id = useId(), mobile = useContext(SettingsMobileContext);
  const field = isValidElement<{ id?: string; type?: string }>(children) && typeof children.type === 'string'
    && ['input', 'select', 'textarea'].includes(children.type) ? children : null;
  const fieldId = field ? field.props.id ?? `${id}-control` : undefined;
  const choice = mobile && field?.type === 'select';
  const toggle = field?.type === 'input' && field.props.type === 'checkbox';
  const errorId = error ? `${id}-error` : undefined;
  const invalid = errorId ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
  return <>
    <div className={`setting-row ${choice ? 'is-choice' : toggle ? 'is-toggle' : ''} ${error ? 'has-error' : ''} ${className}`} role="group" aria-labelledby={id} data-setting-name={textOf(name)}>
      {choice ? <SelectPreference field={field as ReactElement<SelectHTMLAttributes<HTMLSelectElement>>} name={name} desc={desc} id={id} fieldId={fieldId!} /> : <>
        <div className="info">{fieldId ? <label className="name" id={id} htmlFor={fieldId}>{name}</label> : <span className="name" id={id}>{name}</span>}{desc && <div className="desc">{desc}</div>}</div>
        <div className="control">{field ? cloneElement(field, { id: fieldId, ...invalid }) : children}</div>
      </>}
    </div>
    {error && <SettingError id={errorId}>{error}</SettingError>}
  </>;
}

/** The one inline error presentation for settings rows and groups. Success stays silent. */
export function SettingError({ children, id }: { children?: ReactNode; id?: string }) {
  return children ? <p className="setting-error" role="alert" id={id}>{children}</p> : null;
}

/** Empty list state inside a settings group. */
export function SettingEmpty({ children }: { children: ReactNode }) {
  return <div className="setting-empty">{children}</div>;
}

export function SettingGroup({ title, desc, children, className = '' }: {
  title?: string; desc?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={`setting-group ${className}`} data-setting-name={title}>
    {title && <h3>{title}</h3>}{desc && <p className="setting-description">{desc}</p>}
    <div className="setting-group-body">{children}</div>
  </section>;
}

/** Shared recovery actions keep invalid/failed drafts explicit and allow normal app exit. */
export function SettingsDraftActions({ saver, onDiscard }: {
  saver: { retryable: boolean; canDiscard: boolean; flush: () => Promise<boolean>; discard: () => boolean };
  onDiscard?: () => void;
}) {
  return saver.retryable || saver.canDiscard ? <div className="setting-actions">
    {saver.retryable && <button type="button" className="btn" onClick={() => { void saver.flush(); }}>重试保存</button>}
    <button type="button" className="btn secondary" disabled={!saver.canDiscard} onClick={() => { if (saver.discard()) onDiscard?.(); }}>放弃未保存的更改</button>
  </div> : null;
}

import { useState, type ReactNode } from 'react';
import { useWriting, updateWriting, refreshWriting, writingCMSettings, writingSettings } from '../lib/writing/config';
import { DEFAULT_SETTINGS, NATIVE_SNIPPETS_DIRECTORY } from '../lib/writing/latex/settings/settings';
import { request } from '../lib/api';
import { useAutosave } from '../lib/settingsAutosave';
import { useStore } from '../lib/store';
import { formatRules, formatterSettings } from '../lib/writing/format';
import { DropdownOption, TextAreaOption } from '../lib/writing/linter/option';
import MathSettings from './MathSettings';
import { SettingError, SettingGroup, SettingRow, SettingsDraftActions } from './SettingRow';
import ConfigurationFile from './ConfigurationFile';
import { formatterHelp } from './formatterHelp';

type Field = `latex/${string}` | `linter/${'lintOnSave' | 'lintOnFileChange'}` | `rule/${string}/${string}`;
type Value = string | number | boolean;
type WritingFields = Record<Field, Value>;

function saveFields(draft: Partial<WritingFields>) {
  const latex: Record<string, Value> = {};
  const linter: Record<string, Value> = {};
  const ruleConfigs: Record<string, Record<string, Value>> = {};
  for (const [field, value] of Object.entries(draft)) {
    if (value === undefined) continue;
    const [section, name, option] = field.split('/');
    if (section === 'rule') (ruleConfigs[name] ??= {})[option] = value;
    else if (section === 'linter') linter[name] = value;
    else latex[name] = value;
  }
  if (typeof latex.snippetsFileLocation === 'string') {
    latex.snippetsFileLocation = latex.snippetsFileLocation.trim() || NATIVE_SNIPPETS_DIRECTORY;
    latex.loadSnippetsFromFile = true;
  }
  if (typeof latex.mathPreviewCursor === 'boolean') latex.mathPreviewCursor = latex.mathPreviewCursor ? '▶' : '';
  return updateWriting({
    ...(Object.keys(latex).length ? { latex } : {}),
    ...(Object.keys(linter).length || Object.keys(ruleConfigs).length ? { linter: { ...linter, ruleConfigs } } : {}),
  }, { reportFailure: false });
}

export default function WritingSettings({ formatting = false }: { formatting?: boolean }) {
  const { settings, error } = useWriting();
  const [actionError, setActionError] = useState('');
  const saver = useAutosave<WritingFields>({
    scope: formatting ? 'formatting' : 'writing',
    validate: (_field, value) => typeof value === 'number' && !Number.isFinite(value) ? '请输入有效数字' : undefined,
    persist: saveFields,
    onDetachedError: message => useStore.getState().notify(`设置${message}`, 0),
  });
  const action = async (run: () => Promise<unknown>, requiresSavedDraft = true) => {
    setActionError('');
    if (!await saver.flush() && requiresSavedDraft) return;
    try { await run(); }
    catch (cause) { setActionError(String(cause)); }
  };
  const raw = { ...DEFAULT_SETTINGS, ...settings.latex };
  const checkbox = (name: string, key: Field, value: boolean, desc?: ReactNode) => (
    <SettingRow name={name} key={key} desc={desc} error={saver.errors[key]}>
      <input type="checkbox" checked={Boolean(saver.draft[key] ?? value)} onChange={event => saver.change(key, event.target.checked)} />
    </SettingRow>
  );
  const fmt = formatterSettings();
  return <div>
    <h2>{formatting ? '文档格式化' : '公式与片段'}</h2>
    <SettingError>{error || actionError}</SettingError>
    <SettingsDraftActions saver={saver} />
    <SettingGroup>
      <ConfigurationFile path=".shale/writing.jsonc" desc={formatting
        ? '自定义正则、忽略路径和高级规则在配置文件中编辑。'
        : '高级公式与片段配置在此文件中编辑。'}>
        <button type="button" title="重新加载配置与规则" onClick={() => void action(() => refreshWriting(true), false)}>重新加载</button>
      </ConfigurationFile>
      {settings.source && !settings.source.exists && <SettingRow name="创建配置文件" desc="将当前写作配置保存到仓库，原应用与插件配置保留。">
        <button type="button" onClick={() => void action(() => updateWriting({ latex: {} }))}>创建配置文件</button>
      </SettingRow>}
    </SettingGroup>
    {formatting ? <>
      <SettingGroup title="保存与格式化">
        {checkbox('手动保存时格式化', 'linter/lintOnSave', fmt.lintOnSave)}
        {checkbox('切换或关闭文档时格式化', 'linter/lintOnFileChange', fmt.lintOnFileChange, '后台自动保存只保存内容。')}
      </SettingGroup>
      {Object.entries({ YAML: '文档属性', Heading: '标题', Footnote: '脚注', Content: '正文', Spacing: '空白与排版', Paste: '粘贴' }).map(([type, title]) => (
        <SettingGroup key={type} title={title}>
          {formatRules.filter(rule => rule.type === type).map(rule => <div className="formatting-rule" key={rule.alias}>
            {checkbox(formatterHelp(rule.getName()).text, `rule/${rule.alias}/enabled`, Boolean(fmt.ruleConfigs[rule.alias]?.enabled), formatterHelp(rule.getDescription()).content)}
            {rule.options.slice(1).filter(option => !option.hidden).map(option => {
              const current = fmt.ruleConfigs[rule.alias]?.[option.configKey] ?? option.defaultValue;
              const field = `rule/${rule.alias}/${option.configKey}` as const;
              const draft = saver.draft[field] ?? current;
              const advanced = typeof current === 'object' || option instanceof TextAreaOption;
              const help = formatterHelp(option.getDescription()).content;
              return <SettingRow key={option.configKey} name={formatterHelp(option.getName()).text} error={saver.errors[field]} desc={advanced
                ? <>{help} 在 writing.jsonc 中配置 linter.ruleConfigs.{rule.alias}.{option.configKey}。</>
                : help}>
                {advanced ? <span className="setting-config-status">配置文件</span>
                  : typeof current === 'boolean' ? <input type="checkbox" checked={Boolean(draft)} onChange={event => saver.change(field, event.target.checked)} />
                  : option instanceof DropdownOption ? <select value={draft} onChange={event => saver.change(field, event.target.value)}>
                    {option.options.map(item => <option key={item.value} value={item.value.replace('enums.', '')}>{item.getDisplayValue()}</option>)}
                  </select>
                  : <input type={typeof current === 'number' ? 'number' : 'text'} value={Number.isNaN(draft) ? '' : draft}
                    onChange={event => saver.change(field, typeof current === 'number' ? event.target.valueAsNumber : event.target.value, true)} />}
              </SettingRow>;
            })}
          </div>)}
        </SettingGroup>
      ))}
    </> : <>
      <MathSettings />
      <SettingGroup title="片段">
        {checkbox('启用片段与占位符', 'latex/snippetsEnabled', raw.snippetsEnabled, `已载入 ${writingCMSettings().snippets.all.length} 条片段。`)}
        <SettingRow name="片段文件／文件夹" desc="留空使用原生片段目录；也可指定其他文件或文件夹。" error={saver.errors['latex/snippetsFileLocation']}>
          <input value={String(saver.draft['latex/snippetsFileLocation'] ?? raw.snippetsFileLocation)}
            onChange={event => saver.change('latex/snippetsFileLocation', event.target.value, true)} />
        </SettingRow>
        {raw.loadSnippetsFromFile && raw.snippetsFileLocation && <ConfigurationFile name="片段源码" path={raw.snippetsFileLocation} />}
        {raw.loadSnippetsFromFile && raw.snippetsFileLocation === NATIVE_SNIPPETS_DIRECTORY && <SettingRow name="空片段文件">
          <button type="button" disabled={!settings.source} onClick={() => void action(async () => {
            const { source, latex: savedLatex } = writingSettings();
            const latex = { ...DEFAULT_SETTINGS, ...savedLatex };
            if (!source || latex.snippetsFileLocation !== NATIVE_SNIPPETS_DIRECTORY || !latex.loadSnippetsFromFile) return;
            await request('/api/writing/snippets', { method: 'POST', body: JSON.stringify({ vault: source.vault }) });
            await refreshWriting(true);
            await window.shaleDesktop?.openVaultPath(NATIVE_SNIPPETS_DIRECTORY + '/snippets.js');
          })}>创建并打开</button>
        </SettingRow>}
        {raw.loadSnippetVariablesFromFile && raw.snippetVariablesFileLocation && <ConfigurationFile name="片段变量" path={raw.snippetVariablesFileLocation} />}
      </SettingGroup>
      <SettingGroup title="公式编辑与预览">
        {checkbox('公式定界括号成对替换', 'latex/pairedMathDelimiters', raw.pairedMathDelimiters, '选中 \\(…\\) 或 \\[…\\] 一侧的括号并替换时，同步切换另一侧。')}
        {checkbox('TeX 下拉补全', 'latex/texCompletionEnabled', raw.texCompletionEnabled, '公式内输入反斜杠补全 TeX 命令。↑↓ 选择，Enter / Tab 确认，Esc 关闭，Ctrl+Space 唤起。')}
        {([
          ['自动分式', 'autofractionEnabled'], ['Tab 跳出', 'taboutEnabled'], ['自动放大括号', 'autoEnlargeBrackets'],
          ['括号着色', 'colorPairedBracketsEnabled'], ['光标括号高亮', 'highlightCursorBracketsEnabled'],
          ['LaTeX 语法高亮', 'syntaxHighlightingEnabled'], ['公式分隔符检查', 'highlightDollarEnabled'],
          ['编辑时公式预览', 'mathPreviewEnabled'], ['预览参数高亮', 'mathPreviewBracketHighlighting'],
          ['实时编辑块公式文档内预览', 'mathPreviewLivePreviewDisplay'], ['Unicode 简化显示', 'concealEnabled'],
        ] as const).map(([label, key]) => checkbox(label, `latex/${key}`, raw[key]))}
        {checkbox('预览中显示光标', 'latex/mathPreviewCursor', Boolean(raw.mathPreviewCursor), '无法可靠定位时显示普通公式。')}
      </SettingGroup>
    </>}
  </div>;
}

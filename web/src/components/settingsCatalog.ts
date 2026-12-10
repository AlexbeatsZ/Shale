/**
 * Settings navigation and the searchable row index.
 *
 * The index is static so search never mounts pages (several fetch data or
 * start side effects when mounted). It cannot silently drift from the pages:
 * settingsCatalog.test.ts reads every page source listed in SECTION_SOURCES and
 * requires each literal SettingRow name to be indexed (or explicitly listed in
 * UNINDEXED_ROWS) and each indexed name to still exist in its page. Rendered
 * rows carry `data-setting-name`, which is how a result scrolls to its row.
 */

export type SettingsSection =
  'search' | 'hotkeys' | 'mcp' | 'automation' | 'writing' | 'formatting' | 'userscripts' | 'menus' | 'tags' | 'vault' | 'sync'
  | 'git' | 'plugins' | 'appearance' | 'interface' | 'editor' | 'about' | 'debug';

export const SECTION_LABELS: Record<SettingsSection, string> = {
  appearance: '外观', interface: '界面', editor: '编辑器', hotkeys: '快捷键',
  vault: '文件与链接', search: '搜索', tags: '标签', writing: '公式与片段', formatting: '文档格式化',
  automation: '用户指令与模板', menus: '右键菜单', userscripts: '内置浏览器脚本', plugins: '第三方插件', mcp: 'MCP',
  sync: '文件同步', git: 'Git 备份与版本', debug: '调试', about: '关于',
};

export const SECTION_SUMMARIES: Record<SettingsSection, string> = {
  appearance: '主题、字体与样式片段', interface: '侧栏与触控板', editor: 'Vim、行号与文档视图', hotkeys: '按键绑定与平台设置',
  vault: '仓库、文件位置与删除方式', search: '拼音、标签与搜索结果', tags: '标签操作与文件夹规则', writing: '数学公式、宏包与输入片段',
  formatting: '保存、粘贴与排版规则', automation: '命令、模板与自动化', menus: '菜单项目与操作顺序', userscripts: '脚本导入、权限与更新',
  plugins: '已安装插件与运行状态', mcp: '连接、工具与内容审阅', sync: '设备连接与文件同步', git: '备份计划与版本历史',
  debug: '运行状态与诊断', about: '版本与项目',
};

export const SECTION_ICONS: Record<SettingsSection, string> = {
  appearance: 'palette', interface: 'layout-dashboard', editor: 'square-pen', hotkeys: 'key', vault: 'folder', search: 'search',
  tags: 'hash', writing: 'brackets', formatting: 'align-left', automation: 'command', menus: 'list', userscripts: 'globe',
  plugins: 'puzzle', mcp: 'cpu', sync: 'refresh-cw', git: 'git-branch', debug: 'code', about: 'info',
};

/** Grouped by task; the first entry is the default page and About stays last. */
export const NAV_GROUPS: readonly { title: string; sections: readonly SettingsSection[] }[] = [
  { title: '常规', sections: ['appearance', 'interface', 'editor', 'hotkeys'] },
  { title: '文件与内容', sections: ['vault', 'search', 'tags', 'writing', 'formatting'] },
  { title: '自动化与扩展', sections: ['automation', 'menus', 'userscripts', 'plugins', 'mcp'] },
  { title: '同步与备份', sections: ['sync', 'git'] },
  { title: '系统', sections: ['debug', 'about'] },
];
/** Plugin-provided tabs form their own group, placed before 系统 so About stays last. */
export const PLUGIN_TABS_GROUP = { title: '插件选项', before: '系统' } as const;
export const DEFAULT_SECTION: SettingsSection = NAV_GROUPS[0].sections[0];

/** Component sources (relative to web/src/components) whose rows belong to each section. */
export const SECTION_SOURCES: Record<SettingsSection, readonly string[]> = {
  appearance: ['Settings.tsx', 'CalloutSettings.tsx'], interface: ['Settings.tsx'], editor: ['Settings.tsx', 'NativeVimSettings.tsx'],
  hotkeys: ['HotkeySettings.tsx'], vault: ['Settings.tsx'], search: ['Settings.tsx'], tags: ['TagSettings.tsx'],
  writing: ['WritingSettings.tsx', 'MathSettings.tsx'], formatting: ['WritingSettings.tsx'], automation: ['AutomationSettings.tsx'],
  menus: ['ConfiguredMenuSettings.tsx'], userscripts: ['UserscriptSettings.tsx'], plugins: ['Settings.tsx'], mcp: ['McpSettings.tsx'],
  sync: ['FileSyncSettings.tsx'], git: ['Settings.tsx'], debug: ['DebugSettings.tsx'], about: ['Settings.tsx'],
};

export interface SettingsIndexEntry {
  section: SettingsSection;
  /** Visible row (or group) name; matched against `data-setting-name`. */
  name: string;
  desc?: string;
  /** Extra search terms that are not shown. */
  keywords?: string;
  /** Other names the same row shows in another state. */
  alt?: readonly string[];
}

const rows = (section: SettingsSection, list: readonly (string | Omit<SettingsIndexEntry, 'section'>)[]): SettingsIndexEntry[] =>
  list.map(item => typeof item === 'string' ? { section, name: item } : { section, ...item });

export const SETTINGS_INDEX: readonly SettingsIndexEntry[] = [
  ...rows('appearance', [
    { name: '基础颜色', desc: '应用界面与文档使用浅色、深色，或跟随系统切换。', keywords: '主题 暗色 夜间 深色模式 浅色模式 系统' },
    { name: '颜色来源', desc: '默认配色、自定义主题色或跟随系统配色，同时生成浅色与深色方案。', keywords: '主题色 动态配色 强调色 壁纸' },
    { name: '自定义主题色', desc: '选择颜色或预设，也可从本地图片提取；只保存颜色值。', keywords: '主题色 取色 图片 预设 从图片取色' },
    { name: '系统配色', desc: '读取系统强调色或动态配色', keywords: '刷新系统配色 壁纸 主题色' },
    { name: '备用主题色', desc: '系统配色不可用时使用。', keywords: '主题色 系统配色' },
    { name: 'Ctrl＋滚轮调整正文字号', desc: '默认关闭。开启后，在 Markdown 编辑和阅读区域按住 Ctrl 滚动鼠标滚轮可调整正文字号。', keywords: '缩放 字体' },
    { name: '正文字号', desc: '编辑和阅读同步生效；不改变界面字号', keywords: '字体 大小' },
    { name: '正文列宽（含左右边距）', desc: '编辑和阅读共用的可读宽度', keywords: '行宽 宽度' },
    { name: '恢复默认正文外观', desc: '正文字号 18 px，正文列宽 700 px。' },
    { name: '类型定义', desc: 'Callout 类型的标签、图标和颜色', keywords: 'callout 标注 提示块' },
    { name: '图片自定义属性', desc: '定义图片“添加属性”菜单中的样式', keywords: 'css embeds' },
    { name: '片段文件夹', desc: 'CSS 样式片段所在的文件夹', keywords: 'css 样式 snippets' },
  ]),
  ...rows('interface', [
    '显示左侧栏', '显示右侧栏',
    { name: '自动定位当前文件', desc: '在文件列表中展开并显示当前笔记。' },
    { name: '打字时忽略触控板点击', desc: '按键后的一段时间内，忽略触控板或鼠标的按下与点击，避免手掌误触移动光标或切走焦点。按住 Shift、Ctrl、Option/Alt 或 ⌘ 的点击，触摸屏、笔、指针移动和滚动不受影响。', keywords: '防误触' },
    { name: '忽略时长（毫秒）', desc: '最后一次按键后开始计时', keywords: '防误触 触控板' },
  ]),
  ...rows('editor', [
    { name: '启用 Vim', desc: '普通模式使用 Vim 命令；i、a、o 等进入插入模式，Esc 返回普通模式。' },
    { name: '浅色主题光标颜色', desc: '块光标和插入光标的颜色', keywords: 'vim' },
    { name: '深色主题光标颜色', desc: '块光标和插入光标的颜色', keywords: 'vim' },
    { name: '自动切换输入法', desc: 'Vim 普通模式切到英文输入法', keywords: 'vim 中文 输入源' },
    { name: '普通模式英文输入源', desc: '自动检测已启用的英文布局，也可指定自定义英文布局。', keywords: 'vim 输入法' },
    { name: '行号', desc: '绝对行号从 1 开始；相对行号以光标所在行为 0，上下显示距离。阅读视图不显示行号。' },
    { name: '默认编辑视图', desc: '新打开文档时使用的模式，可在文档右下角单独切换。', keywords: '实时预览 源码模式 阅读视图' },
    { name: '缩进代码块', desc: '开启时，行首缩进 4 个空格或 1 个 Tab 的段落按代码块显示（CommonMark 默认）。关闭后这类文字按普通段落解析；``` 围栏代码块不受影响。', keywords: 'markdown 语法' },
  ]),
  ...rows('vault', [
    { name: '新建文件的默认位置', desc: '仓库根目录、当前文件夹或指定文件夹', keywords: '新建笔记 位置' },
    { name: '新建文件夹路径', desc: '相对于仓库的路径；也可输入新路径，创建笔记时自动建立目录。' },
    { name: '附件的默认位置', desc: '图片和附件的保存位置', keywords: '图片 粘贴 上传 attachments' },
    { name: '附件文件夹路径', desc: '附件保存到的文件夹', alt: ['附件子文件夹路径'], keywords: '图片 attachments' },
    { name: '仓库路径', desc: '本机存放笔记的文件夹', keywords: 'vault 切换仓库' },
    { name: '删除文件时', desc: '移入回收站可恢复；永久删除会立即移除文件。', keywords: '回收站 trash' },
  ]),
  ...rows('search', [
    { name: '中文拼音搜索', keywords: 'pinyin' }, '文件路径参与搜索', '搜索附件', '显示文件标签', '显示一级标题', '标题层级缩进',
    { name: '模糊音规则', desc: '例如 zh=z, n=l；留空表示不启用模糊音', keywords: '拼音' },
    { name: '历史文件选择键', keywords: '快速切换' },
  ]),
  ...rows('tags', [
    '批量标签操作', '重命名、标签页和拖放',
    { name: '按文件夹自动补标签', desc: '为指定目录配置固定标签', keywords: '文件夹规则' },
    { name: '自动补齐', desc: '新建和保存 Markdown 笔记时补齐固定标签' },
    { name: '移除重复的父标签', desc: '例如保留 _资料/AI，移除 _资料' },
  ]),
  ...rows('writing', [
    { name: '启用片段与占位符', keywords: 'snippets latex' },
    { name: '片段文件／文件夹', desc: '留空使用原生片段目录；也可指定其他文件或文件夹。', keywords: 'snippets' },
    { name: '公式定界括号成对替换', desc: '选中 \\(…\\) 或 \\[…\\] 一侧的括号并替换时，同步切换另一侧。' },
    { name: 'TeX 下拉补全', desc: '公式内输入反斜杠补全 TeX 命令', keywords: 'latex 自动补全' },
    ...['自动分式', 'Tab 跳出', '自动放大括号', '括号着色', '光标括号高亮', 'LaTeX 语法高亮', '公式分隔符检查',
      '编辑时公式预览', '预览参数高亮', '实时编辑块公式文档内预览', 'Unicode 简化显示'].map(name => ({ name, keywords: '公式 latex' })),
    { name: '预览中显示光标', desc: '无法可靠定位时显示普通公式。', keywords: '公式预览' },
    { name: 'MathJax 宏包与自定义命令', desc: '宏包、导言区与自定义命令', keywords: 'mathjax latex 宏包' },
  ]),
  ...rows('formatting', [
    { name: '手动保存时格式化', keywords: 'linter' },
    { name: '切换或关闭文档时格式化', desc: '后台自动保存只保存内容。', keywords: 'linter' },
  ]),
  ...rows('automation', [
    { name: '模板目录', desc: '使用当前仓库的相对路径。', keywords: 'templater 模板' },
    { name: '模板指令', desc: '在配置文件的 templates.bindings 中维护。' },
    { name: '新建文件模板规则', desc: '在配置文件的 templates.folderRules 中维护；使用前请停用原 Templater。' },
    { name: 'JavaScript 指令', desc: '启用或停用用户指令', keywords: '命令 脚本' },
  ]),
  ...rows('menus', [{ name: '重新加载菜单', desc: '包含根文件引用的配置文件。', keywords: '右键 jsonc' }]),
  ...rows('userscripts', [
    { name: '脚本配置与存储', desc: '在外部查看存储', keywords: 'userscript' },
    { name: '.user.js URL', desc: '从网址导入脚本', keywords: '导入 userscript' },
    { name: '从文件导入', desc: '从本地文件导入脚本', keywords: '导入 userscript' },
    { name: '自动更新调度', keywords: 'userscript' },
    { name: '检查间隔', desc: '以小时为单位。', keywords: '更新 userscript' },
    { name: '检查全部更新', desc: '发现新版后自动安装；失败保留旧版，新增权限或匹配范围等待批准。' },
    { name: '刷新脚本菜单', keywords: 'userscript 菜单' },
  ]),
  ...rows('plugins', [{ name: '已安装插件', desc: '启用或停用第三方插件', keywords: 'plugin 插件' }]),
  ...rows('mcp', [{ name: '说明笔记', desc: '通过 MCP 连接的 AI 遵守的固定说明', keywords: 'ai 指令 claude' }]),
  ...rows('sync', [
    '启用文件同步',
    { name: '同步地址', desc: '每行一个，严格按填写顺序尝试' },
    { name: '访问令牌', desc: '随 Vault 保存；请使用私有仓库', keywords: 'token' },
    '检查间隔（秒）', '同步状态',
  ]),
  ...rows('git', [
    '启用 Git',
    { name: '远程 URL', desc: 'https://github.com/owner/repo.git', keywords: 'remote github' },
    '分支',
    { name: '访问令牌 (PAT)', desc: '可留空使用本机 Git 凭据；保持掩码以保留当前值', keywords: 'token' },
    '作者名称', '作者邮箱',
    { name: '自动同步', alt: ['定时备份'], desc: '按间隔定期提交并推送', keywords: 'pull push 备份' },
    { name: '保存时自动提交', desc: '每次编辑约 5 秒后提交 (+push)', keywords: 'commit' },
    '间隔（秒）',
    { name: 'Git LFS 规则', desc: '通过 LFS 跟踪的空格分隔 glob 规则' },
    { name: '同步日志', desc: 'Git 操作的输出', keywords: 'log' },
  ]),
  ...rows('debug', [
    { name: '开启调试记录', desc: '在本地记录输入、选区、公式源码切换和渲染异常。切换页面后保留，重新启动时继续记录。' },
    { name: '包含笔记源码', desc: '在新记录中包含笔记正文和输入文本，用于还原问题；导出文件也会包含这些内容。' },
    { name: '记录当前现场', desc: '出现异常时点击；记录各编辑器的源码、光标、渲染状态及可见元素位置。' },
    { name: '导出调试日志', desc: '导出 JSONL 文件。日志自动轮换，最多占用 32 MiB；未写入的记录会随导出保留。' },
    { name: '清空调试日志', desc: '删除本地已保存的调试记录。' },
  ]),
  ...rows('about', [
    { name: '项目仓库', desc: '个人维护与定制版本', keywords: '版本 github' }, 'GitHub',
    { name: 'Fork 来源', desc: '基于上游开源项目继续开发' },
  ]),
];

/**
 * Literal rows deliberately left out of search: per-item rows repeated for each
 * script, rows that only exist in a transient state, and helper/filter rows.
 */
export const UNINDEXED_ROWS: ReadonlySet<string> = new Set([
  '选择已有文件夹', '搜索片段', '附件子文件夹路径',
  '创建配置', '创建数学配置', '创建菜单配置', '创建配置文件', '空片段文件', '片段源码', '片段变量', '导言区文件', '模板文件夹',
  '当前地址', '上次完成', '保留的冲突文件', '冲突分支',
  '启用脚本', '允许自动更新', '脚本源码', '检查更新', '安装可用更新', '已检查当前源码、匹配范围与权限', '卸载脚本',
]);

export interface SettingsSearchResult { entry: SettingsIndexEntry; score: number }

/**
 * Every whitespace-separated term must match. Names use `matchName` (pinyin and
 * initials); descriptions, keywords and the page name use plain substrings so a
 * long description does not match scattered characters.
 */
export function searchSettings(query: string, entries: readonly SettingsIndexEntry[],
  matchName: (term: string, text: string) => boolean = (term, text) => text.toLowerCase().includes(term.toLowerCase())): SettingsSearchResult[] {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const results: SettingsSearchResult[] = [];
  for (const entry of entries) {
    const names = [entry.name, ...(entry.alt ?? [])];
    const other = `${SECTION_LABELS[entry.section]} ${entry.desc ?? ''} ${entry.keywords ?? ''}`.toLowerCase();
    let score = 0;
    const every = terms.every(term => {
      if (names.some(name => name.toLowerCase().includes(term))) { score += 3; return true; }
      if (names.some(name => matchName(term, name))) { score += 2; return true; }
      if (other.includes(term)) { score += 1; return true; }
      return false;
    });
    if (every) results.push({ entry, score });
  }
  return results.sort((a, b) => b.score - a.score);
}

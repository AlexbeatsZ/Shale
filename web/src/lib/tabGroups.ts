export const TAB_GROUP_COLORS = [
  { id: 'red', label: '红色', color: '#e45b65' },
  { id: 'orange', label: '橙色', color: '#e58b43' },
  { id: 'yellow', label: '黄色', color: '#c9a62f' },
  { id: 'green', label: '绿色', color: '#4fa876' },
  { id: 'blue', label: '蓝色', color: '#548edc' },
  { id: 'purple', label: '紫色', color: '#a078d2' },
  { id: 'pink', label: '粉色', color: '#d778b0' },
] as const;
export type TabGroupColor = typeof TAB_GROUP_COLORS[number]['id'];
type Orders = Partial<Record<TabGroupColor, number>>;
export interface TabGrouping { groups?: Orders; activeGroup?: TabGroupColor }

export function restoreTabGrouping(value: TabGrouping & { groupColor?: string; groupOrder?: number }): TabGrouping {
  // Migrate single-colour workspace records at the persistence boundary.
  const saved = value.groups ?? (value.groupColor ? { [value.groupColor]: value.groupOrder } : {});
  const groups: Orders = {};
  for (const { id } of TAB_GROUP_COLORS) {
    const order = saved[id];
    if (order !== undefined && Number.isSafeInteger(order) && order >= 0) groups[id] = order;
  }
  const activeGroup = value.activeGroup;
  if (activeGroup && Object.hasOwn(groups, activeGroup)) return { groups, activeGroup };
  return Object.keys(groups).length ? { groups } : {};
}

export const tabColors = (tab: TabGrouping) => TAB_GROUP_COLORS.filter(({ id }) => tab.groups?.[id] !== undefined);

export function visibleGroup(tab: TabGrouping) {
  const colors = tabColors(tab);
  return colors.find(color => color.id === tab.activeGroup) ?? colors[0];
}

export function groupMembers<T extends TabGrouping>(tabs: T[], color: TabGroupColor) {
  return tabs.filter(tab => tab.groups?.[color] !== undefined)
    .sort((a, b) => a.groups![color]! - b.groups![color]!);
}

export function nextGroupOrder(tabs: TabGrouping[], color: TabGroupColor) {
  return Math.max(-1, ...tabs.map(tab => tab.groups?.[color] ?? -1)) + 1;
}

/** Selection order is addition order, independently for each colour. */
export function groupTabs<T extends TabGrouping>(tabs: T[], keys: string[], key: (tab: T) => string, color: TabGroupColor, remove = false): T[] {
  const first = nextGroupOrder(tabs, color);
  const additions = new Map(keys.map((id, index) => [id, first + index]));
  return tabs.map(tab => {
    const position = additions.get(key(tab));
    const joined = tab.groups?.[color] !== undefined;
    if (position === undefined || (remove ? !joined : joined)) return tab;
    const groups = { ...tab.groups };
    if (remove) delete groups[color];
    else groups[color] = position;
    const next = { ...tab };
    if (remove && next.activeGroup === color) delete next.activeGroup;
    if (!remove && tab.groups) next.activeGroup = visibleGroup(tab)?.id;
    if (Object.keys(groups).length) next.groups = groups;
    else delete next.groups;
    return next;
  });
}

export function groupNeighbor<T extends TabGrouping>(tabs: T[], current: T | undefined, direction: -1 | 1): T | undefined {
  if (!current) return;
  const color = visibleGroup(current);
  if (!color) return;
  const members = groupMembers(tabs, color.id);
  if (members.length > 1) return members[(members.indexOf(current) + direction + members.length) % members.length];
}

export function groupBorder(tab: TabGrouping) {
  const colors = tabColors(tab);
  if (!colors.length) return {};
  const segments = colors.map(({ color }, i) => `${color} ${i * 100 / colors.length}% ${(i + 1) * 100 / colors.length}%`);
  return { 'data-tab-group': colors.map(c => c.id).join(' '),
    style: { borderLeftColor: colors[0].color, borderImage: colors.length > 1 ? 'linear-gradient(to bottom, ' + segments.join(',') + ') 1' : undefined } };
}

export function groupDescription<T extends TabGrouping>(tabs: T[], tab: T): string {
  return tabColors(tab).map(color => {
    const members = groupMembers(tabs, color.id);
    return `${color.label}分组，第 ${members.indexOf(tab) + 1}/${members.length} 个`;
  }).join(' · ');
}

/** Dragging a dot only renumbers that membership, never the tab strip or other colours. */
export function moveGroupMember<T extends TabGrouping>(tabs: T[], key: (tab: T) => string, color: TabGroupColor, from: string, to: string) {
  const members = groupMembers(tabs, color);
  const start = members.findIndex(tab => key(tab) === from), end = members.findIndex(tab => key(tab) === to);
  if (start < 0 || end < 0 || start === end) return tabs;
  members.splice(end, 0, ...members.splice(start, 1));
  const order = new Map(members.map((tab, index) => [tab, index]));
  return tabs.map(tab => order.has(tab) ? { ...tab, groups: { ...tab.groups, [color]: order.get(tab) } } : tab);
}

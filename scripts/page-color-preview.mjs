import { methods, rgb, oklab, metrics, scheme, pageBase, derive, semanticColors, contrast } from './page-color-model.mjs';
import { bindDarkMedia } from '../web/src/lib/mediaFilter.ts';

const root = document.getElementById('shale-page-colors');
const reference = JSON.parse(document.getElementById('shale-color-baseline').textContent);
const defaults = { mode: 'dark', seed: '#456b55', baseKind: 'original', custom: '#1e1e1e', home: 'theme', semantic: 'fixed', method: 'rgb', view: 'document' };
const state = { ...defaults };
const validHex = x => typeof x === 'string' && /^#[a-f0-9]{6}$/i.test(x);
function restore(value) {
  if (!value || typeof value !== 'object') return;
  for (const key of ['mode', 'baseKind', 'home', 'semantic']) {
    if ([...root.querySelector(`[data-control="${key}"]`).options].some(o => o.value === value[key])) state[key] = value[key];
  }
  for (const key of ['seed', 'custom']) if (validHex(value[key])) state[key] = value[key];
  if (methods.some(([key]) => key === value.method)) state.method = value.method;
  if (['document', 'home'].includes(value.view)) state.view = value.view;
}
restore(window.openai?.widgetState?.modelContent);
const number = (n, digits = 3) => n.toFixed(digits);
const signed = (n, digits = 3) => (n >= 0 ? '+' : '') + number(n, digits);
const label = key => methods.find(([value]) => key === value)[1];
// Analytical drawing, not a UI icon. Same white source image in both panels.
const imageSource = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="340" height="65" viewBox="0 0 340 65"><rect width="340" height="65" fill="white"/><g stroke="black" stroke-width="1.5" fill="none"><path d="M35 35L60 20L85 35L110 20M115 20H165M155 14L165 20L155 26M210 20L235 35L260 20"/><path d="M86 39L110 24"/></g><g font-family="serif" font-size="15"><text x="12" y="40">H₃C</text><text x="111" y="20" fill="#d52b36">O</text><text x="177" y="26">H₃C</text><text x="264" y="24" fill="#2671ca">OH</text><text x="113" y="55" font-size="12">反应物 → 产物</text></g></svg>');
function product(which) {
  return `<section class="product theme-dark" data-product="${which}" aria-label="${which === 'reference' ? '原版内容色' : '实验内容色'}">
    <div class="product-top"><span>Shale</span><small>STEM</small></div>
    <div class="product-tabs"><button class="product-tab cursor-interaction" data-view="home">主页</button><button class="product-tab cursor-interaction" data-view="document">有机反应基础</button></div>
    <article class="product-doc" data-document>
      <h2>有机反应基础</h2><p>反应速率由活化自由能决定。催化剂改变反应路径，降低活化能。</p>
      <div class="sample-callout"><div class="sample-title" data-marker="info">Info 1-1　反应机理</div><p>比较各步能量变化，判断反应的主要控制步骤。</p><div class="image-holder"><img class="sample-image" alt="同一张白底反应示意图在 Callout 背景上的反色效果"></div><div class="sample-code">k = A · exp(−Eₐ / RT)</div></div>
      <div class="sample-callout"><div class="sample-title" data-marker="proof">Proof 1-1　推导</div><p>温度升高时，能够越过势垒的粒子比例增大。</p></div>
      <div class="sample-marker-row"><span data-marker="warning">Warning</span><span data-marker="error">Error</span><span data-marker="example">Example</span></div>
    </article>
    <section class="product-home" data-home hidden><div class="home-actions">
      <button class="home-action"><i data-lucide="square-pen" aria-hidden="true"></i>新建笔记</button><button class="home-action"><i data-lucide="folder-open" aria-hidden="true"></i>打开文件</button><button class="home-action"><i data-lucide="globe" aria-hidden="true"></i>网页浏览器</button><button class="home-action"><i data-lucide="network" aria-hidden="true"></i>关系图谱</button>
      </div><h3>最近打开</h3><div class="recent-row">有机反应基础</div><div class="recent-row">热力学第二定律</div><div class="recent-row">配位化学</div></section>
    <div class="product-foot">已同步　 ·　 326 字</div>
  </section>`;
}
root.querySelector('[data-panes]').innerHTML = product('reference') + product('candidate');
globalThis.lucide?.createIcons({ attrs: { width: 20, height: 20 } });
const products = [...root.querySelectorAll('[data-product]')];
for (const el of products) {
  const img = el.querySelector('.sample-image'); img.src = imageSource;
  bindDarkMedia(el.querySelector('.image-holder'), () => true);
  el.querySelectorAll('[data-view]').forEach(button => button.addEventListener('click', () => { state.view = button.dataset.view; render(); save(); }));
  // These preview actions switch the local content view; they perform no writes.
  el.querySelectorAll('.home-action').forEach(button => button.addEventListener('click', () => { state.view = 'document'; render(); save(); }));
}
function save() {
  window.openai?.setWidgetState?.({ modelContent: { ...state } })?.catch(() => {});
}
function strip(layers) {
  return '<div class="color-strip">' + layers.map(c => `<span style="background:${c};color:${contrast(c, '#000000') > contrast(c, '#ffffff') ? '#000' : '#fff'}">${c}</span>`).join('') + '</div>';
}
function paint(el, values, ref, ui, base, candidate) {
  const colors = candidate ? semanticColors(ref, state.semantic, state.seed, base) : ref.semantic;
  const vars = { page: values.layers[0], callout: values.layers[1], nested: values.layers[2], border: values.border, text: values.text,
    chrome: ui.surfaceContainer, 'ui-border': ui.outlineVariant, 'ui-text': ui.onSurface, 'ui-muted': ui.onSurfaceVariant,
    action: ui.secondaryContainer, 'action-text': ui.onSecondaryContainer, home: state.home === 'theme' ? ui.surface : values.layers[0] };
  for (const [key, value] of Object.entries(vars)) el.style.setProperty('--p-' + key, value);
  el.classList.toggle('theme-dark', state.mode === 'dark'); el.classList.toggle('theme-light', state.mode === 'light');
  for (const node of el.querySelectorAll('[data-marker]')) node.style.setProperty('--p-marker', colors[node.dataset.marker]);
  el.querySelector('[data-document]').hidden = state.view !== 'document';
  el.querySelector('[data-home]').hidden = state.view !== 'home';
  for (const button of el.querySelectorAll('[data-view]')) button.setAttribute('aria-selected', String(button.dataset.view === state.view));
}
function render() {
  const dark = state.mode === 'dark', ref = reference[state.mode], ui = scheme(state.seed, dark);
  const base = pageBase(ref, state.baseKind, state.seed, state.custom);
  const selected = derive(ref, base, state.method, state.seed, dark);
  for (const node of root.querySelectorAll('[data-control]')) node.value = state[node.dataset.control];
  root.querySelector('[data-selected]').textContent = label(state.method);
  paint(products[0], derive(ref, base, 'fixed', state.seed, dark), ref, ui, base, false);
  paint(products[1], selected, ref, ui, base, true);
  const m = metrics(selected.layers[0], selected.layers[1]);
  const differences = selected.layers.slice(1).map((v, i) => metrics(selected.layers[i], v));
  const clipped = selected.adjusted ? ` · ${selected.adjusted} 处色域修正` : '';
  root.querySelector('[data-detail]').textContent = `实验基色 ${base} · 正文对比 ${contrast(selected.layers[0], selected.text).toFixed(2)}∶1${clipped}`;
  root.querySelector('[data-methods]').innerHTML = methods.map(([key, name]) => {
    const values = derive(ref, base, key, state.seed, dark), data = metrics(values.layers[0], values.layers[1]);
    return `<tr><td><button class="btn btn-ghost" data-method="${key}" aria-pressed="${key === state.method}">${name}</button></td><td>${strip(values.layers)}</td><td class="text-end">${signed(data.okVector[0]*100, 2)}</td><td class="text-end">${signed(data.toneDelta, 2)}</td><td class="text-end">${number(data.contrast, 3)}</td></tr>`;
  }).join('');
  root.querySelectorAll('[data-method]').forEach(button => button.addEventListener('click', () => { state.method = button.dataset.method; render(); save(); }));
  root.querySelector('[data-baseline]').innerHTML = [0, 1].map(i => {
    const v = metrics(ref.layers[i], ref.layers[i+1]);
    return `<tr><td>${i === 0 ? '页面 → Callout' : 'Callout → 内嵌'}</td><td>(${v.rgbVector.map(n => signed(n, 0)).join(', ')})</td><td class="text-end">${number(v.rgbDistance, 2)}</td><td class="text-end">${signed(v.yDelta, 5)}</td><td class="text-end">${signed(v.toneDelta, 2)}</td><td class="text-end">${signed(v.okVector[0]*100, 2)}</td></tr>`;
  }).join('');
  // Expose only deterministic, non-secret research values for inspection.
  root.colorExperiment = { state: { ...state }, reference: ref, base, selected, differences,
    firstLayer: m, border: metrics(selected.layers[0], selected.border), oklab: selected.layers.map(oklab), rgb: selected.layers.map(rgb) };
}
for (const control of root.querySelectorAll('[data-control]')) control.addEventListener('input', () => {
  state[control.dataset.control] = control.value;
  if (control.dataset.control === 'custom') state.baseKind = 'custom';
  render(); save();
});
window.addEventListener('openai:set_globals', event => {
  const saved = event.detail?.globals?.widgetState?.modelContent;
  if (saved) { restore(saved); render(); }
});
render();

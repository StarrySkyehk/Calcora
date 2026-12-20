import { Machine } from './js/machine.js';
import { KEYS } from './js/keymap.js';
import { TOK, FRACTION_SEPARATOR } from './js/tokens.js';
import { CONSTANTS } from './js/consts.js';
import { programTokenSource } from './js/program-codec.js';

const MODES = new Set(['COMP', 'CMPLX', 'BASE', 'SD', 'REG']);
const cache = new Map();
const labels = { frac:FRACTION_SEPARATOR, neg:'(-)', sub:'−', sqr:'x²', cube:'x³', recip:'x⁻¹', fact:'x!', nPr:'nPr', nCr:'nCr', EXP:'EXP', dms:'°′″', degU:'ᵈ', pMminus:'M−' };

function editor(mode, base = 10, type = 'Lin') {
  const machine = new Machine();
  machine.base = base;
  machine.stat.type = type;
  machine.setStudioProgram(0, mode, []);
  machine.editProgramSlot(0);
  return machine;
}

// Probe isolated editors, never the user's machine. Keeping this inventory tied
// to native keys/menus prevents new input symbols silently missing the palette.
function nativeKeys(mode) {
  const ids = new Set();
  for (const base of mode === 'BASE' ? [10, 16, 2, 8] : [10]) {
    for (const key of KEYS) for (const prefix of [[], ['SHIFT'], ['ALPHA']]) {
      const machine = editor(mode, base);
      for (const id of [...prefix, key.id]) machine.press(id);
      if (machine.prog?.stage === 'edit') for (const token of machine.prog.tokens) ids.add(token.id);
    }
  }
  if (mode !== 'BASE') for (const key of ['SIN', 'COS', 'TAN']) for (const prefix of [[], ['SHIFT']]) {
    const machine = editor(mode);
    for (const id of [...prefix, 'HYP', key]) machine.press(id);
    for (const token of machine.prog.tokens) ids.add(token.id);
  }
  return ids;
}

function menuTokens(mode, method, type = 'Lin') {
  const machine = editor(mode, 10, type);
  machine[method](0);
  const ids = new Set();
  function visit(menu, depth = 0) {
    if (!menu || depth > 3) return;
    for (const page of menu.pages) for (const item of page.items) {
      const next = editor(mode, 10, type);
      item.run(next);
      for (const token of next.prog?.tokens || []) ids.add(token.id);
      if (next.menu) visit(next.menu, depth + 1);
    }
  }
  visit(machine.menu);
  return [...ids];
}

export function getProgramSymbolGroups(mode,is3650=false) {
  if (!MODES.has(mode)) throw new Error('Unknown Program mode');
  const cacheKey = is3650 ? mode + '-3650' : mode;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const native = nativeKeys(mode), used = new Set(), groups = [];
  function add(key, title, ids, explicit = false) {
    const items = ids.filter(id => !used.has(id) && (explicit || native.has(id))).map(id => {
      used.add(id);
      const spec = TOK[id];
      const constant = spec.sci && CONSTANTS.find(c => c.key === spec.sci);
      const label = labels[id] || spec.s.trim();
      const detail = constant ? `科學常數 ${constant.sym} · ${constant.unit}` :
        spec.v ? `變數 ${spec.v}` : spec.hex ? `十六進制 ${label}` :
        id === 'napier' ? '自然常數 e' : id === 'frac' ? '分數鍵 a b/c' : label;
      return Object.freeze({ id, label, title:detail, insert:programTokenSource(id, mode) });
    });
    if (items.length) groups.push(Object.freeze({ key, title, items:Object.freeze(items) }));
  }
  add('basic','基本按鍵', [...'0123456789', '.', 'EXP', 'add','sub','neg','mul','div','frac','(',')',',','Ans','pi','napier']);
  add('alpha','ALPHA · 變數', [...'ABCDXYM'].map(x => 'var' + x));
  add('functions','函數鍵 · SHIFT 功能', ['sqr','cube','recip','fact','sqrt','cbrt','pow','xroot','log','ln','exp10','expe','sin','cos','tan','asin','acos','atan','Abs','Rnd','Ran','pct','dms','nPr','nCr','Pol','Rec']);
  add('hyperbolic','HYP · 雙曲函數', ['sinh','cosh','tanh','asinh','acosh','atanh']);
  add('complex','CMPLX · 複數', ['imag','angle','arg','Conjg','toRect','toPolar']);
  add('memory','M+ / SHIFT M+ · 記憶指令', ['pMplus','pMminus']);
  add('commands','SHIFT 3 · P-CMD', menuTokens(mode,'openPCmd'), true);
  if (is3650 && mode === 'COMP') add('calculus','數值積分及微分',['integral','derivative'],true);
  if (!is3650) add('constants','SHIFT 7 · 科學常數（40個）', menuTokens(mode,'openConstMenu'), true);
  add('angles','SHIFT Ans · 角度單位', menuTokens(mode,'openDrgMenu'), true);
  const stat = mode === 'SD' || mode === 'REG';
  add('setup','SHIFT MODE · 設定指令', menuTokens(mode,'openSetup'), true);
  add('clear','SHIFT 9 · CLR', [stat ? 'pClrStat' : 'pClrMemory'], true);
  if (stat) {
    add('data','M+ / SHIFT , · 數據與頻數', ['pDT',';'], true);
    add('sum','SHIFT 1 · S-SUM', menuTokens(mode,'openSSum'), true);
    add('variables','SHIFT 2 · S-VAR', menuTokens(mode,'openSVar'), true);
    if (mode === 'REG') add('quad','SHIFT 2 · Quad 二次回歸', menuTokens(mode,'openSVar','Quad'), true);
  }
  if (mode === 'BASE') {
    add('hex','BASE · 十六進制數字', [...'ABCDEF'].map(x => 'hex' + x));
    add('logic','BASE · LOGIC 與進制前綴', menuTokens(mode,'openLogicMenu'), true);
    add('base','BASE · 進制指令', ['pDec','pHex','pBin','pOct'], true);
  }
  add('other','其他按鍵符號', [...native]);
  cache.set(cacheKey, Object.freeze(groups));
  return cache.get(cacheKey);
}

const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderProgramSymbolGroups(groups, query = '') {
  const needle = query.trim().toLocaleLowerCase();
  let total = 0, visible = 0;
  const html = groups.map(group => {
    total += group.items.length;
    const items = group.items.filter(item => `${group.title} ${item.label} ${item.title} ${item.insert}`.toLocaleLowerCase().includes(needle));
    visible += items.length;
    if (!items.length) return '';
    return `<section class="symbol-group"><h4>${escape(group.title)} <small>${items.length}</small></h4><div class="symbol-buttons">${items.map(item => `<button type="button" data-insert-token="${escape(item.id)}" title="${escape(item.title)}" aria-label="插入 ${escape(item.title)}">${item.id === 'frac' ? `<span class="fraction-corner" aria-hidden="true">${escape(item.label)}</span>` : escape(item.label)}</button>`).join('')}</div></section>`;
  }).join('');
  return { html:html || '<p class="symbol-empty">沒有符合的符號。</p>', visible, total };
}

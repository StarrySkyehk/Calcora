import { KEYS, KEY_BY_ID, calculatorShortcut } from './js/keymap.js';
import { LCD, lowerDisplayText } from './js/lcd.js';
import { Machine } from './js/machine.js';
import { parseProgramText, formatProgramText } from './js/program-codec.js';
import { getProgramSymbolGroups } from './program-symbols.js';
import { catalog } from './program-library-catalog.js';

const STORAGE_PROGRAMS = 'calcora-fx50fh2-programs-v1';
const STORAGE_SETUP = 'calcora-fx50fh2-setup-v1';
const STORAGE_PREFS = 'calcora-fx50fh2-prefs-v1';

const I18N = {
  'zh-Hant': {
    vars: '變數',
    prog: '程式',
    varsTitle: '變數與記憶',
    varsNote: '點選任一變數可複製其數值。',
    progMode: '模式',
    studioHint: '捷徑：-> 為 →，=> 為 ⇒，<= 為 ≤，>= 為 ≥，<> 為 ≠，~ 為 ◢，分數鍵使用 ┘。',
    save: '儲存',
    saveAndRun: '儲存並執行',
    clearSlot: '清空',
    symbolPalette: '符號面板（點選插入）',
    builtInLibrary: '內建範例程式',
    injectTo: '載入到',
    backupRestore: '備份與還原（JSON）',
    copyBackup: '複製備份 JSON',
    restoreBackup: '貼上還原',
    settings: '設定',
    language: '語言',
    theme: '外觀主題',
    themeSlate: '經典岩灰',
    themeDark: '深邃石墨',
    themeLight: '簡潔銀白',
    haptics: '震動回饋',
    sound: '按鍵音效',
    contrast: 'LCD 對比度',
    unlimited: '解除 680 B 容量限制',
    unlimitedNote: '僅供本機實驗使用；真機容量仍為 680 B。',
    aboutTitle: '關於與授權',
    aboutText: 'Calcora fx-50FH II 是離線 iOS 科學計算器，核心計算引擎採用 CalcX Public Beta / throwingogo-hub/fx-50fh-ii（MIT License）之開源程式碼，機身介面為本應用獨立繪製。獨立開發之非官方模擬器，未獲任何製造商或考試機構認證；重要結果請以實機核對。',
    saved: '已儲存',
    copied: '已複製',
    restored: '已還原',
    invalidJson: 'JSON 格式無效',
    memoryExceeded: '超過可用容量，請縮短程式或開啟解除限制。',
    arrowHint: '→ 後已啟用 ALPHA，直接按變數鍵即可'
  },
  'zh-Hans': {
    vars: '变量',
    prog: '程序',
    varsTitle: '变量与记忆',
    varsNote: '点击任一变量可复制其数值。',
    progMode: '模式',
    studioHint: '快捷：-> 为 →，=> 为 ⇒，<= 为 ≤，>= 为 ≥，<> 为 ≠，~ 为 ◢，分数键使用 ┘。',
    save: '保存',
    saveAndRun: '保存并运行',
    clearSlot: '清空',
    symbolPalette: '符号面板（点击插入）',
    builtInLibrary: '内置示例程序',
    injectTo: '载入到',
    backupRestore: '备份与还原（JSON）',
    copyBackup: '复制备份 JSON',
    restoreBackup: '粘贴还原',
    settings: '设置',
    language: '语言',
    theme: '外观主题',
    themeSlate: '经典岩灰',
    themeDark: '深邃石墨',
    themeLight: '简洁银白',
    haptics: '震动反馈',
    sound: '按键音效',
    contrast: 'LCD 对比度',
    unlimited: '解除 680 B 容量限制',
    unlimitedNote: '仅供本机实验使用；真机容量仍为 680 B。',
    aboutTitle: '关于与授权',
    aboutText: 'Calcora fx-50FH II 是离线 iOS 科学计算器，核心计算引擎采用 CalcX Public Beta / throwingogo-hub/fx-50fh-ii（MIT License）的开源代码，机身界面为本应用独立绘制。独立开发的非官方模拟器，未获任何制造商或考试机构认证；重要结果请以实机核对。',
    saved: '已保存',
    copied: '已复制',
    restored: '已还原',
    invalidJson: 'JSON 格式无效',
    memoryExceeded: '超过可用容量，请缩短程序或开启解除限制。',
    arrowHint: '→ 后已启用 ALPHA，直接按变量键即可'
  },
  'en': {
    vars: 'Vars',
    prog: 'Prog',
    varsTitle: 'Variables & Memory',
    varsNote: 'Tap any variable to copy its value.',
    progMode: 'Mode',
    studioHint: 'Shortcuts: -> →, => ⇒, <= ≤, >= ≥, <> ≠, ~ ◢, fraction ┘.',
    save: 'Save',
    saveAndRun: 'Save & Run',
    clearSlot: 'Clear',
    symbolPalette: 'Symbol Palette (tap to insert)',
    builtInLibrary: 'Built-in Sample Programs',
    injectTo: 'Load into',
    backupRestore: 'Backup & Restore (JSON)',
    copyBackup: 'Copy Backup JSON',
    restoreBackup: 'Restore JSON',
    settings: 'Settings',
    language: 'Language',
    theme: 'Theme',
    themeSlate: 'Classic Slate',
    themeDark: 'Graphite Dark',
    themeLight: 'Pearl Light',
    haptics: 'Haptic Feedback',
    sound: 'Key Click Sound',
    contrast: 'LCD Contrast',
    unlimited: 'Remove 680 B Limit',
    unlimitedNote: 'Local experimental option; real hardware stays at 680 B.',
    aboutTitle: 'About & License',
    aboutText: 'Calcora fx-50FH II is an offline iOS scientific calculator powered by the open-source MIT-licensed calculation engine from CalcX Public Beta / throwingogo-hub/fx-50fh-ii, with an original custom-rendered interface. Unofficial simulator not endorsed by any manufacturer or exam authority. Verify critical results on a physical calculator.',
    saved: 'Saved',
    copied: 'Copied',
    restored: 'Restored',
    invalidJson: 'Invalid JSON backup',
    memoryExceeded: 'Program memory exceeded.',
    arrowHint: 'ALPHA active after →, tap a variable key'
  }
};

const machine = new Machine('fx-50FH II');
const canvas = document.getElementById('lcd');
const accessibleDisplay = document.getElementById('lcd-accessible');
const lcd = new LCD(canvas);

const prefs = {
  lang: 'zh-Hant',
  theme: 'slate',
  haptics: true,
  sound: false,
  contrast: 8
};

try {
  const savedPrefs = JSON.parse(localStorage.getItem(STORAGE_PREFS) || 'null');
  if (savedPrefs && typeof savedPrefs === 'object') {
    Object.assign(prefs, savedPrefs);
  }
} catch {}

// Restore saved programs & setup
let savedProgramsSig = '';
let savedSetupSig = '';

const programSig = (snap) => JSON.stringify({
  slots: snap.slots,
  unlimited: snap.programCapacityUnlimited === true
});

try {
  const raw = localStorage.getItem(STORAGE_PROGRAMS);
  if (raw) machine.restoreProgramSnapshot(JSON.parse(raw));
} catch {}
savedProgramsSig = programSig(machine.programSnapshot());

try {
  const raw = localStorage.getItem(STORAGE_SETUP);
  if (raw) machine.restoreSetupSnapshot(JSON.parse(raw));
} catch {}
if (Number.isFinite(prefs.contrast)) {
  machine.setup.contrast = prefs.contrast;
}
savedSetupSig = JSON.stringify(machine.setupSnapshot());

function t(key) {
  return (I18N[prefs.lang] || I18N['zh-Hant'])[key] || key;
}

function savePrefs() {
  try { localStorage.setItem(STORAGE_PREFS, JSON.stringify(prefs)); } catch {}
}

function persistPrograms() {
  const snap = machine.programSnapshot();
  const sig = programSig(snap);
  if (sig === savedProgramsSig) return true;
  try {
    localStorage.setItem(STORAGE_PROGRAMS, JSON.stringify(snap));
    savedProgramsSig = sig;
    return true;
  } catch {
    return false;
  }
}

function persistSetup() {
  const sig = JSON.stringify(machine.setupSnapshot());
  if (sig === savedSetupSig) return;
  try {
    localStorage.setItem(STORAGE_SETUP, sig);
    savedSetupSig = sig;
  } catch {}
}

// Toast helper
let toastTimer = 0;
function toast(msg) {
  const el = document.getElementById('status-toast');
  el.textContent = msg;
  clearTimeout(toastTimer);
  if (msg) {
    toastTimer = setTimeout(() => { el.textContent = ''; }, 2400);
  }
}

// Native iOS Haptics bridge (gracefully no-ops in browser)
function triggerHaptic(style = 'light') {
  if (!prefs.haptics) return;
  try {
    window.webkit?.messageHandlers?.haptics?.postMessage(style);
  } catch {}
}

// Optional Web Audio key click
let audioCtx = null;
function playClick() {
  if (!prefs.sound) return;
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return;
  try {
    audioCtx ||= new AudioCtor();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(860, now);
    osc.frequency.exponentialRampToValueAtTime(260, now + 0.022);
    gain.gain.setValueAtTime(0.032, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.025);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.onended = () => { osc.disconnect(); gain.disconnect(); };
    osc.start(now);
    osc.stop(now + 0.028);
  } catch {}
}

// Build hardware keypad from exact fx-50FH II key definitions
const keypad = document.getElementById('keypad');
const buttonMap = new Map();

function buildLegends(key) {
  const wrap = document.createElement('div');
  wrap.className = 'key-legends';
  const add = (cls, text) => {
    if (!text) return;
    const span = document.createElement('span');
    span.className = cls;
    span.textContent = text;
    wrap.append(span);
  };
  add('leg-shift', key.shift);
  add('leg-alpha', key.alpha);
  add('leg-cmplx', key.cmplxDirect || key.cmplx);
  add('leg-base', key.basen || (key.hex && key.alpha !== key.hex ? key.hex : ''));
  add('leg-stat', key.stat || key.statShift);
  return wrap;
}

function keyClass(id) {
  if (id === 'SHIFT') return 'kind-shift';
  if (id === 'ALPHA') return 'kind-alpha';
  if (id === 'MODE' || id === 'ON') return 'kind-round';
  if (id === 'PROG' || id === 'FMLA') return 'kind-prog';
  if (id === 'DEL' || id === 'AC') return 'kind-danger';
  if (id === 'EXE') return 'kind-exe';
  if (/^N[0-9]$/.test(id) || id === 'DOT') return 'kind-num';
  if (['ADD', 'SUB', 'MUL', 'DIV'].includes(id)) return 'kind-op';
  if (id === 'EXP' || id === 'ANS') return 'kind-num key-sm-label';
  return '';
}

function createKeyCell(id, labelOverride) {
  const key = KEY_BY_ID[id];
  const cell = document.createElement('div');
  cell.className = 'key-cell';
  cell.append(buildLegends(key));
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = ('key-btn ' + keyClass(id)).trim();
  btn.dataset.id = id;
  btn.textContent = labelOverride || key.base;
  btn.setAttribute('aria-label', key.base);
  cell.append(btn);
  buttonMap.set(id, btn);
  return cell;
}

function mountKeypad() {
  keypad.innerHTML = '';

  // Top 2-row block with centered REPLAY D-Pad
  const topBlock = document.createElement('div');
  topBlock.className = 'top-block';

  const shiftCell = createKeyCell('SHIFT');
  shiftCell.style.gridColumn = '1'; shiftCell.style.gridRow = '1';
  const alphaCell = createKeyCell('ALPHA');
  alphaCell.style.gridColumn = '2'; alphaCell.style.gridRow = '1';
  const modeCell = createKeyCell('MODE');
  modeCell.style.gridColumn = '4'; modeCell.style.gridRow = '1';
  const onCell = createKeyCell('ON');
  onCell.style.gridColumn = '5'; onCell.style.gridRow = '1';

  const dpadSlot = document.createElement('div');
  dpadSlot.className = 'dpad-slot';
  const cluster = document.createElement('div');
  cluster.className = 'dpad-cluster';
  const center = document.createElement('div');
  center.className = 'dpad-center';
  center.textContent = 'REPLAY';
  cluster.append(center);
  for (const [id, cls, sym] of [
    ['UP', 'dpad-up', '▲'],
    ['LEFT', 'dpad-left', '◀'],
    ['RIGHT', 'dpad-right', '▶'],
    ['DOWN', 'dpad-down', '▼']
  ]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `dpad-btn ${cls}`;
    b.dataset.id = id;
    b.textContent = sym;
    b.setAttribute('aria-label', id);
    cluster.append(b);
    buttonMap.set(id, b);
  }
  dpadSlot.append(cluster);

  const progCell = createKeyCell('PROG');
  progCell.style.gridColumn = '1'; progCell.style.gridRow = '2';
  const fmlaCell = createKeyCell('FMLA');
  fmlaCell.style.gridColumn = '2'; fmlaCell.style.gridRow = '2';
  const recipCell = createKeyCell('RECIP');
  recipCell.style.gridColumn = '4'; recipCell.style.gridRow = '2';
  const cubeCell = createKeyCell('CUBE');
  cubeCell.style.gridColumn = '5'; cubeCell.style.gridRow = '2';

  topBlock.append(shiftCell, alphaCell, dpadSlot, modeCell, onCell, progCell, fmlaCell, recipCell, cubeCell);
  keypad.append(topBlock);

  // 3 six-column scientific function rows
  const fnRows = [
    ['ABC', 'SQRT', 'SQR', 'POW', 'LOG', 'LN'],
    ['NEG', 'DMS', 'HYP', 'SIN', 'COS', 'TAN'],
    ['RCL', 'ENG', 'LPAR', 'RPAR', 'COMMA', 'MPLUS']
  ];
  for (const ids of fnRows) {
    const row = document.createElement('div');
    row.className = 'key-row row-fn';
    for (const id of ids) row.append(createKeyCell(id));
    keypad.append(row);
  }

  // 4 five-column numeric & execution rows
  const numRows = [
    ['N7', 'N8', 'N9', 'DEL', 'AC'],
    ['N4', 'N5', 'N6', 'MUL', 'DIV'],
    ['N1', 'N2', 'N3', 'ADD', 'SUB'],
    ['N0', 'DOT', 'EXP', 'ANS', 'EXE']
  ];
  for (const ids of numRows) {
    const row = document.createElement('div');
    row.className = 'key-row row-num';
    for (const id of ids) {
      const override = id === 'SUB' ? '−' : undefined;
      row.append(createKeyCell(id, override));
    }
    keypad.append(row);
  }
}

mountKeypad();

// Key press handling with zero-delay touch response
let blink = true;
let dirty = true;
let lastBlink = performance.now();
let refreshAt = 0;
let resultFlashUntil = 0;
let lastAnnouncement = '';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function tap(id) {
  const btn = buttonMap.get(id);
  if (btn) {
    btn.classList.add('is-down');
    setTimeout(() => btn.classList.remove('is-down'), 85);
  }
  triggerHaptic(id === 'EXE' || id === 'AC' ? 'medium' : 'light');
  playClick();

  machine.press(id);

  if (machine.prog?.stage === 'edit' && machine.alpha && machine.prog.tokens[machine.prog.cursor - 1]?.id === 'pAsg') {
    toast(t('arrowHint'));
  }

  resultFlashUntil = id === 'EXE' && !reducedMotion.matches &&
    ((machine.screen === 'result' && !machine.result?.clearComplete) ||
      (machine.screen === 'formula' && machine.formula?.stage === 'result') ||
      (machine.screen === 'prog' && machine.prog?.state?.kind === 'output'))
    ? performance.now() + 65 : 0;

  persistPrograms();
  persistSetup();
  blink = true;
  lastBlink = performance.now();
  dirty = true;
}

// Use pointerdown for instant iOS responsiveness without 300ms click lag
keypad.addEventListener('pointerdown', (e) => {
  const btn = e.target.closest('[data-id]');
  if (!btn) return;
  e.preventDefault();
  tap(btn.dataset.id);
});

// Physical keyboard support (iPad Magic Keyboard / Bluetooth keyboard / desktop)
window.addEventListener('keydown', (e) => {
  if (document.querySelector('.sheet-backdrop:not([hidden])')) return;
  if (e.target.closest('input, textarea, select')) return;
  const mapped = calculatorShortcut(e);
  if (mapped === undefined) return;
  e.preventDefault();
  if (mapped.startsWith('@')) {
    if (!machine.alpha) tap('ALPHA');
    tap(mapped.slice(1));
  } else if (mapped.startsWith('!')) {
    if (!machine.shift) tap('SHIFT');
    tap(mapped.slice(1));
  } else {
    tap(mapped);
  }
});

// Handle DPR resize cleanly
window.addEventListener('resize', () => {
  lcd.dpr = Math.min(3, window.devicePixelRatio || 1);
  lcd.resize();
  dirty = true;
});

// Update top pills and armed modifier indicators
function updateChrome(view) {
  const shell = document.getElementById('app-shell');
  const mode = machine.mode || 'COMP';
  shell.className = `app-shell mode-${mode}`;
  document.getElementById('mode-pill').textContent = mode;

  const angleMap = { DEG: 'DEG', RAD: 'RAD', GRA: 'GRA' };
  document.getElementById('chip-angle').textContent = angleMap[machine.setup?.angle] || 'DEG';
  const baseChip = document.getElementById('chip-base');
  if (mode === 'BASE') {
    baseChip.hidden = false;
    baseChip.textContent = { 10: 'DEC', 16: 'HEX', 2: 'BIN', 8: 'OCT' }[machine.base] || 'DEC';
  } else {
    baseChip.hidden = true;
  }

  const memVal = machine.vars?.M;
  const memNonZero = typeof memVal === 'number' ? memVal !== 0 : (memVal?.re || memVal?.im);
  document.getElementById('chip-mem').hidden = !memNonZero;

  const bytes = machine.programBytes();
  const limit = machine.programCapacityUnlimited ? '∞' : `${machine.programMemoryLimit()} B`;
  document.getElementById('chip-bytes').textContent = `${bytes} / ${limit}`;

  buttonMap.get('SHIFT')?.classList.toggle('is-armed', !!machine.shift);
  buttonMap.get('ALPHA')?.classList.toggle('is-armed', !!machine.alpha);
}

function describeView(view) {
  const parts = [];
  const indicators = [...(view.indicators || [])];
  if (indicators.length) parts.push(indicators.join(', '));
  if (view.line1?.trim()) parts.push(view.line1.trim());
  const lower = [view.left, lowerDisplayText(view)].filter(Boolean).join(' ');
  if (lower) parts.push(`${lower}${view.exp ? ` E${view.exp}` : ''}`);
  return parts.join(' | ');
}

function frame(now) {
  if (now - lastBlink > 480) {
    blink = !blink;
    lastBlink = now;
    dirty = true;
  }
  if (refreshAt && Date.now() >= refreshAt) dirty = true;
  if (resultFlashUntil && now >= resultFlashUntil) {
    resultFlashUntil = 0;
    dirty = true;
  }
  if (dirty) {
    persistSetup();
    const view = machine.view();
    refreshAt = view.refreshAt || 0;
    view.blinkOn = blink;
    view.resultFlash = resultFlashUntil > now;
    view.contrast = prefs.contrast;
    lcd.render(view);
    updateChrome(view);
    const ann = describeView(view);
    if (ann !== lastAnnouncement) {
      accessibleDisplay.textContent = ann;
      lastAnnouncement = ann;
    }
    dirty = false;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Sheet helpers
function openSheet(id) {
  triggerHaptic('light');
  document.getElementById(id).hidden = false;
}
function closeSheet(id) {
  document.getElementById(id).hidden = true;
}

for (const backdrop of document.querySelectorAll('.sheet-backdrop')) {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.hidden = true;
  });
}
for (const btn of document.querySelectorAll('.sheet-close')) {
  btn.addEventListener('click', () => closeSheet(btn.dataset.close));
}

// Variables Sheet
function formatVar(v) {
  if (v == null) return '0';
  if (typeof v === 'number') return String(v);
  const re = v.re ?? 0;
  const im = v.im ?? 0;
  if (!im) return String(re);
  return `${re}${im >= 0 ? '+' : ''}${im}i`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('copied'));
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(t('copied'));
  }
}

document.getElementById('btn-vars').addEventListener('click', () => {
  const grid = document.getElementById('vars-grid');
  grid.innerHTML = '';
  const entries = [
    ['A', machine.vars.A],
    ['B', machine.vars.B],
    ['C', machine.vars.C],
    ['D', machine.vars.D],
    ['X', machine.vars.X],
    ['Y', machine.vars.Y],
    ['M', machine.vars.M],
    ['Ans', machine.ans]
  ];
  for (const [name, val] of entries) {
    const str = formatVar(val);
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'var-card';
    card.innerHTML = `<span class="var-name">${name}</span><span class="var-val"></span>`;
    card.querySelector('.var-val').textContent = str;
    card.addEventListener('click', () => {
      triggerHaptic('light');
      copyText(str);
    });
    grid.append(card);
  }
  openSheet('vars-sheet');
});

// Program Studio Sheet
let activeSlot = 0;
const studioMode = document.getElementById('studio-mode');
const studioRegWrap = document.getElementById('studio-reg-wrap');
const studioRegType = document.getElementById('studio-reg-type');
const studioEditor = document.getElementById('studio-editor');
const studioError = document.getElementById('studio-error');
const studioBytes = document.getElementById('studio-bytes');

function refreshStudioBytes() {
  const mode = studioMode.value;
  const parsed = parseProgramText(studioEditor.value, mode);
  const existing = machine.programs[activeSlot]?.tokens;
  const other = machine.programBytes() - (existing ? existing.reduce((s, tok) => s + (tok.b || 1), 0) : 0);
  const total = other + (parsed.tokens?.length || 0);
  const limit = machine.programCapacityUnlimited ? '∞' : `${machine.programMemoryLimit()} B`;
  studioBytes.textContent = `${total} / ${limit}`;
  if (parsed.errors?.length) {
    studioError.hidden = false;
    studioError.textContent = parsed.errors[0].message || String(parsed.errors[0]);
  } else {
    studioError.hidden = true;
    studioError.textContent = '';
  }
  return parsed;
}

function renderSymbolPalette() {
  const wrap = document.getElementById('studio-symbols');
  wrap.innerHTML = '';
  let groups = [];
  try {
    groups = getProgramSymbolGroups(studioMode.value, false);
  } catch {}
  for (const g of groups) {
    const sec = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'symbol-group-title';
    title.textContent = g.title;
    const chips = document.createElement('div');
    chips.className = 'symbol-chips';
    for (const item of g.items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'symbol-chip';
      b.textContent = item.label;
      b.title = item.title;
      b.addEventListener('click', () => {
        const start = studioEditor.selectionStart ?? studioEditor.value.length;
        const end = studioEditor.selectionEnd ?? start;
        const ins = item.insert || item.label;
        studioEditor.value = studioEditor.value.slice(0, start) + ins + studioEditor.value.slice(end);
        studioEditor.focus();
        studioEditor.setSelectionRange(start + ins.length, start + ins.length);
        refreshStudioBytes();
      });
      chips.append(b);
    }
    sec.append(title, chips);
    wrap.append(sec);
  }
}

function loadSlotIntoStudio(slot) {
  activeSlot = slot;
  for (const tab of document.querySelectorAll('.slot-tab')) {
    tab.classList.toggle('active', Number(tab.dataset.slot) === slot);
  }
  const prog = machine.programs[slot];
  studioMode.value = prog?.mode || 'COMP';
  studioRegWrap.hidden = studioMode.value !== 'REG';
  studioRegType.value = prog?.regressionType || 'Lin';
  studioEditor.value = prog?.tokens?.length ? formatProgramText(prog.tokens, prog.mode) : '';
  refreshStudioBytes();
  renderSymbolPalette();
}

function renderCatalog() {
  const list = document.getElementById('studio-catalog');
  list.innerHTML = '';
  for (const entry of catalog) {
    const card = document.createElement('div');
    card.className = 'catalog-card';
    card.innerHTML = `
      <div class="catalog-head">
        <span class="catalog-title"></span>
        <span class="catalog-mode"></span>
      </div>
      <p class="catalog-desc"></p>
      <button type="button" class="btn-secondary catalog-btn"></button>
    `;
    card.querySelector('.catalog-title').textContent = entry.name;
    card.querySelector('.catalog-mode').textContent = entry.mode;
    card.querySelector('.catalog-desc').textContent = entry.description;
    const btn = card.querySelector('.catalog-btn');
    btn.textContent = `${t('injectTo')} P${activeSlot + 1}`;
    btn.addEventListener('click', () => {
      studioMode.value = entry.mode;
      studioRegWrap.hidden = entry.mode !== 'REG';
      const parsed = parseProgramText(entry.source, entry.mode);
      studioEditor.value = formatProgramText(parsed.tokens, entry.mode);
      renderSymbolPalette();
      refreshStudioBytes();
      saveStudioProgram(false);
    });
    list.append(card);
  }
}

function saveStudioProgram(runAfter) {
  const mode = studioMode.value;
  const parsed = refreshStudioBytes();
  if (parsed.errors?.length) return;
  try {
    machine.setStudioProgram(activeSlot, mode, parsed.tokenIds, studioRegType.value);
    persistPrograms();
    dirty = true;
    toast(`${t('saved')} P${activeSlot + 1}`);
    if (runAfter) {
      closeSheet('studio-sheet');
      machine.runProgram(activeSlot);
      dirty = true;
      blink = true;
    }
  } catch (err) {
    studioError.hidden = false;
    studioError.textContent = err.message === 'program memory exceeded' ? t('memoryExceeded') : err.message;
  }
}

document.getElementById('btn-studio').addEventListener('click', () => {
  loadSlotIntoStudio(activeSlot);
  renderCatalog();
  openSheet('studio-sheet');
});

for (const tab of document.querySelectorAll('.slot-tab')) {
  tab.addEventListener('click', () => {
    loadSlotIntoStudio(Number(tab.dataset.slot));
    renderCatalog();
  });
}

studioMode.addEventListener('change', () => {
  studioRegWrap.hidden = studioMode.value !== 'REG';
  renderSymbolPalette();
  refreshStudioBytes();
});
studioEditor.addEventListener('input', refreshStudioBytes);
document.getElementById('studio-save').addEventListener('click', () => saveStudioProgram(false));
document.getElementById('studio-run').addEventListener('click', () => saveStudioProgram(true));
document.getElementById('studio-clear').addEventListener('click', () => {
  studioEditor.value = '';
  saveStudioProgram(false);
});

document.getElementById('studio-copy-backup').addEventListener('click', () => {
  const json = JSON.stringify(machine.programSnapshot(), null, 2);
  document.getElementById('studio-backup-text').value = json;
  copyText(json);
});

document.getElementById('studio-restore-backup').addEventListener('click', () => {
  const raw = document.getElementById('studio-backup-text').value.trim();
  if (!raw) return;
  try {
    const snap = JSON.parse(raw);
    if (!machine.restoreProgramSnapshot(snap)) throw new Error('bad');
    persistPrograms();
    loadSlotIntoStudio(activeSlot);
    dirty = true;
    toast(t('restored'));
  } catch {
    toast(t('invalidJson'));
  }
});

// Settings Sheet
const langSelect = document.getElementById('setting-lang');
const themeSelect = document.getElementById('setting-theme');
const hapticsToggle = document.getElementById('setting-haptics');
const soundToggle = document.getElementById('setting-sound');
const contrastSlider = document.getElementById('setting-contrast');
const unlimitedToggle = document.getElementById('setting-unlimited');

function applyLanguage() {
  document.documentElement.lang = prefs.lang;
  for (const el of document.querySelectorAll('[data-i18n]')) {
    const key = el.dataset.i18n;
    el.textContent = t(key);
  }
  renderCatalog();
}

function applyTheme() {
  document.documentElement.dataset.theme = prefs.theme;
  // Notify iOS status bar style
  try {
    window.webkit?.messageHandlers?.theme?.postMessage(prefs.theme);
  } catch {}
}

langSelect.value = prefs.lang;
themeSelect.value = prefs.theme;
hapticsToggle.checked = prefs.haptics;
soundToggle.checked = prefs.sound;
contrastSlider.value = prefs.contrast;
unlimitedToggle.checked = !!machine.programCapacityUnlimited;

applyLanguage();
applyTheme();

document.getElementById('btn-settings').addEventListener('click', () => {
  unlimitedToggle.checked = !!machine.programCapacityUnlimited;
  openSheet('settings-sheet');
});

langSelect.addEventListener('change', () => {
  prefs.lang = langSelect.value;
  savePrefs();
  applyLanguage();
});

themeSelect.addEventListener('change', () => {
  prefs.theme = themeSelect.value;
  savePrefs();
  applyTheme();
});

hapticsToggle.addEventListener('change', () => {
  prefs.haptics = hapticsToggle.checked;
  savePrefs();
  if (prefs.haptics) triggerHaptic('light');
});

soundToggle.addEventListener('change', () => {
  prefs.sound = soundToggle.checked;
  savePrefs();
  if (prefs.sound) playClick();
});

contrastSlider.addEventListener('input', () => {
  prefs.contrast = Number(contrastSlider.value);
  machine.setup.contrast = prefs.contrast;
  savePrefs();
  persistSetup();
  dirty = true;
});

unlimitedToggle.addEventListener('change', () => {
  if (!machine.setProgramCapacityUnlimited(unlimitedToggle.checked)) {
    unlimitedToggle.checked = true;
    toast(t('memoryExceeded'));
    return;
  }
  persistPrograms();
  dirty = true;
});

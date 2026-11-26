import { sound } from '../../lib/audio';
import { loadPreferences, savePreferences } from '../../lib/storage';
import { Battle, STEP, type Phase } from './engine';
import { LEVELS } from './levels';
import {
  COLS,
  ROWS,
  OPERATORS,
  TOWERS,
  minimumLabel,
  numberParts,
  promotesToElite,
  targetMinimum,
  type Cell,
  type Operator,
} from './rules';
import {
  effectPieces,
  enemyPieces,
  fieldArtwork,
  fieldCursor,
  mapPreview,
  placedPieces,
  towerIcon,
} from './art';

const phases: Record<Phase, string> = {
  build: '部署阶段',
  running: '入侵中',
  paused: '已暂停',
  won: '防守成功',
  lost: '核心失守',
};
const el = <T extends Element = HTMLElement>(id: string) =>
  document.getElementById(id) as unknown as T;
const sameCell = (a?: Cell, b?: Cell) => a?.x === b?.x && a?.y === b?.y;
const address = (cell: Cell) =>
  String.fromCharCode(65 + cell.y) + String(cell.x + 1).padStart(2, '0');
const numberHTML = (n: number) => {
  const [whole, fraction] = numberParts(n);
  return whole + (fraction ? `<span class="fraction">${fraction}</span>` : '');
};
function setText(id: string, value: string | number) {
  const node = el(id),
    text = String(value);
  if (node.textContent !== text) node.textContent = text;
}

export function startDefense() {
  let levelIndex = 0;
  let battle: Battle;
  let op: Operator;
  let selected: Cell | undefined;
  let hover: Cell | undefined;
  let keyboardCell: Cell;
  let speed = 1;
  let changed = false;
  let frame = 0,
    lastFrame = 0,
    accumulator = 0;
  let noticeTimer = 0;
  let targetLevel = 0;
  let resumeAfterDialog = false;
  let lastFunds = -1;
  const reducedMotion =
    loadPreferences().reducedMotion ||
    matchMedia('(prefers-reduced-motion: reduce)').matches;
  const field = el<SVGSVGElement>('field');
  const help = el<HTMLDialogElement>('help');
  const confirm = el<HTMLDialogElement>('change-level');
  const cards = [...document.querySelectorAll<HTMLButtonElement>('[data-op]')];
  const tabs = [
    ...document.querySelectorAll<HTMLButtonElement>('[data-level]'),
  ];

  function notice(message: string) {
    setText('notice', message);
    el('notice').hidden = false;
    clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      el('notice').hidden = true;
    }, 1750);
  }

  function paintCursor() {
    const cell = hover ?? selected;
    const layer = el<SVGGElement>('cursor');
    if (!cell || battle.phase === 'won' || battle.phase === 'lost') {
      layer.replaceChildren();
      return;
    }
    const tower = battle.towerAt(cell);
    layer.innerHTML = fieldCursor(
      cell,
      tower?.op ?? op,
      !tower,
      !tower && !!battle.buildIssue(cell, op),
    );
  }

  function paintUnits() {
    el<SVGGElement>('enemies').innerHTML = enemyPieces(battle.enemies);
    el<SVGGElement>('effects').innerHTML = reducedMotion
      ? ''
      : effectPieces(battle.effects);
  }

  function inspect() {
    const tower = selected && battle.towerAt(selected);
    const kind = tower?.op ?? op,
      def = TOWERS[kind];
    const value = tower?.value ?? def.base;
    const minimum = tower ? tower.targetMinimum : targetMinimum(kind, def.base);
    const shown = numberParts(value).join('');
    const approximate = Number(shown.replace('−', '-')) !== value;
    const promotion = promotesToElite(kind, tower?.operand ?? def.base)
      ? '，普通敌人变为精英'
      : '';
    setText('inspect-cell', tower ? address(tower) : '待部署');
    el('inspect-icon').innerHTML = towerIcon(kind);
    setText('inspect-name', def.name);
    setText(
      'attack-description',
      minimum === null
        ? '攻击值为 0，停火中'
        : `命中时${def.action}${approximate ? '约 ' : ' '}${shown}${promotion}`,
    );
    const threshold =
      minimum && minimum.numerator > 0n
        ? `目标血量绝对值 ≥ ${minimumLabel(minimum)}`
        : '';
    setText('target-threshold', threshold);
    el('target-threshold').hidden = !threshold;
    el('inspect-value').innerHTML = numberHTML(value);
    el('base-value').innerHTML = numberHTML(tower?.base ?? def.base);
    el('side-value').innerHTML = numberHTML(tower?.side ?? def.base);
    el('final-value').innerHTML = numberHTML(value);
    el('sell').hidden =
      !tower || battle.phase === 'lost' || battle.phase === 'won';
    setText('sell-label', '回收 +' + def.cost);
    for (const card of cards)
      card.setAttribute('aria-pressed', String(card.dataset.op === op));
  }

  function stats() {
    setText('stat-lives', battle.lives);
    setText('stat-wave', battle.wave);
    setText('stat-kills', battle.kills);
    if (lastFunds !== battle.funds) {
      setText('stat-funds', battle.funds);
      for (const card of cards)
        card.dataset.poor = String(
          battle.funds < TOWERS[card.dataset.op as Operator].cost,
        );
      lastFunds = battle.funds;
    }
  }

  function phaseUI() {
    const p = battle.phase,
      ended = p === 'won' || p === 'lost';
    el('phase').dataset.phase = p;
    setText('phase-name', phases[p]);
    el('wave-play').hidden = p === 'running';
    el('wave-pause').hidden = p !== 'running';
    const nextWave = Math.min(battle.wave + 1, battle.level.waves.length);
    const action =
      p === 'build'
        ? `开始第 ${nextWave} 波`
        : p === 'running'
          ? '暂停战斗'
          : p === 'paused'
            ? '继续战斗'
            : '重试本关';
    setText('wave-label', action);
    el('wave-action').title = action + '（空格）';
    setText('incoming-label', p === 'build' ? '下波敌人' : '本波敌人');
    const wave =
      battle.level.waves[p === 'build' ? nextWave - 1 : battle.wave - 1]!;
    el('incoming').innerHTML = wave.groups
      .map((g) => {
        const title =
          (g.kind === 'elite' ? '精英' : '普通') +
          '，数值 ' +
          g.hp +
          '，共 ' +
          g.count +
          ' 个';
        return `<span class="enemy-batch" title="${title}" aria-label="${title}"><b class="enemy-token ${g.kind} ${g.hp < 0 ? 'negative' : ''}">${String(g.hp).replace('-', '−')}</b><span class="batch-count">×${g.count}</span></span>`;
      })
      .join('');
    el('end-screen').hidden = !ended;
    if (ended) {
      setText('end-title', phases[p]);
      setText(
        'end-stats',
        `第 ${battle.wave} / ${battle.level.waves.length} 波 · 消灭 ${battle.kills} · 耐久 ${battle.lives}`,
      );
      el('end-next').hidden = p !== 'won' || levelIndex === LEVELS.length - 1;
    }
    inspect();
    paintCursor();
  }

  function stopClock() {
    cancelAnimationFrame(frame);
    frame = 0;
    accumulator = 0;
  }

  function animate(now: number) {
    frame = 0;
    accumulator += Math.min((now - lastFrame) / 1000, 0.16) * speed;
    lastFrame = now;
    let advanced = false;
    while (battle.phase === 'running' && accumulator >= STEP) {
      battle.tick();
      accumulator -= STEP;
      advanced = true;
    }
    if (advanced) {
      stats();
      paintUnits();
    }
    if (battle.phase === 'running') frame = requestAnimationFrame(animate);
    else {
      accumulator = 0;
      phaseUI();
      if (battle.phase === 'build') notice('本波守住了 · 补给 +12');
      sound(battle.phase === 'won' ? 'finish' : 'good');
    }
  }

  function runClock() {
    stopClock();
    lastFrame = performance.now();
    frame = requestAnimationFrame(animate);
  }

  function loadLevel(index: number) {
    stopClock();
    levelIndex = index;
    battle = new Battle(LEVELS[index]!);
    const first = battle.level.towers[0];
    const featured =
      battle.towers.find((t) => t.op === 'add' && t.value < 0) ??
      (first && battle.towerAt(first));
    selected = featured;
    op = featured?.op ?? 'subtract';
    hover = undefined;
    keyboardCell = selected ?? { x: 0, y: 0 };
    changed = false;
    lastFunds = -1;
    clearTimeout(noticeTimer);
    el('notice').hidden = true;
    setText(
      'level-number',
      `${String(index + 1).padStart(2, '0')} / ${String(LEVELS.length).padStart(2, '0')}`,
    );
    setText('level-name', battle.level.name);
    setText(
      'level-focus',
      `${battle.level.focus} · ${battle.level.waves.length} 波`,
    );
    el('mini-map').innerHTML = mapPreview(battle.level);
    setText('level-hint', battle.level.hint);
    for (const tab of tabs)
      tab.setAttribute(
        'aria-pressed',
        String(Number(tab.dataset.level) === index),
      );
    setText('max-wave', battle.level.waves.length);
    setText('max-lives', battle.level.lives);
    el<SVGGElement>('terrain').innerHTML = fieldArtwork(battle.level);
    el<SVGGElement>('turrets').innerHTML = placedPieces(battle.towers);
    paintUnits();
    stats();
    phaseUI();
  }

  function waveAction() {
    if (battle.phase === 'build') {
      battle.startWave();
      changed = true;
      sound('submit');
      runClock();
    } else if (battle.phase === 'running') {
      battle.pause();
      stopClock();
    } else if (battle.phase === 'paused') {
      battle.resume();
      runClock();
    } else {
      loadLevel(levelIndex);
      return;
    }
    el('notice').hidden = true;
    stats();
    phaseUI();
  }

  function chooseTower(kind: Operator) {
    op = kind;
    selected = undefined;
    hover = undefined;
    inspect();
    paintCursor();
    sound('tap');
  }

  function activateCell(cell: Cell) {
    if (battle.phase === 'lost' || battle.phase === 'won') return;
    hover = undefined;
    keyboardCell = cell;
    const tower = battle.towerAt(cell);
    if (tower) op = tower.op;
    else {
      const issue = battle.buildIssue(cell, op);
      if (issue) {
        notice(issue);
        paintCursor();
        return;
      }
      battle.place(cell, op);
      changed = true;
      el<SVGGElement>('turrets').innerHTML = placedPieces(battle.towers);
      stats();
    }
    selected = cell;
    inspect();
    paintCursor();
    sound('tap');
  }

  function pointerCell(event: MouseEvent) {
    const rect = field.getBoundingClientRect();
    return {
      x: Math.max(
        0,
        Math.min(
          COLS - 1,
          Math.floor(((event.clientX - rect.left) * COLS) / rect.width),
        ),
      ),
      y: Math.max(
        0,
        Math.min(
          ROWS - 1,
          Math.floor(((event.clientY - rect.top) * ROWS) / rect.height),
        ),
      ),
    };
  }

  function openDialog(dialog: HTMLDialogElement) {
    resumeAfterDialog = battle.phase === 'running';
    if (resumeAfterDialog) {
      battle.pause();
      stopClock();
      phaseUI();
    }
    dialog.showModal();
  }

  function requestLevel(index: number) {
    if (!changed || battle.phase === 'won' || battle.phase === 'lost') {
      loadLevel(index);
      return;
    }
    targetLevel = index;
    setText(
      'change-text',
      index === levelIndex
        ? '重开会从本关第一波重新布防。'
        : `切换到「${LEVELS[index]!.name}」会结束当前这一局。`,
    );
    openDialog(confirm);
  }

  for (const modal of [help, confirm])
    modal.addEventListener('close', () => {
      if (resumeAfterDialog && battle.phase === 'paused' && !document.hidden) {
        battle.resume();
        runClock();
        phaseUI();
      }
      resumeAfterDialog = false;
    });
  el('help-open').addEventListener('click', () => openDialog(help));
  el('change-cancel').addEventListener('click', () => confirm.close());
  el('change-confirm').addEventListener('click', () => {
    resumeAfterDialog = false;
    confirm.close();
    loadLevel(targetLevel);
  });
  el('restart').addEventListener('click', () => requestLevel(levelIndex));
  el('retry').addEventListener('click', () => loadLevel(levelIndex));
  el('end-next').addEventListener('click', () =>
    loadLevel(Math.min(LEVELS.length - 1, levelIndex + 1)),
  );
  for (const tab of tabs)
    tab.addEventListener('click', () => {
      const i = Number(tab.dataset.level);
      if (i !== levelIndex) requestLevel(i);
    });
  for (const card of cards)
    card.addEventListener('click', () =>
      chooseTower(card.dataset.op as Operator),
    );
  el('sell').addEventListener('click', () => {
    if (!selected || !battle.sell(selected)) return;
    selected = undefined;
    hover = undefined;
    changed = true;
    el<SVGGElement>('turrets').innerHTML = placedPieces(battle.towers);
    inspect();
    paintCursor();
    stats();
    sound('tap');
  });
  el('wave-action').addEventListener('click', waveAction);
  el('speed').addEventListener('click', () => {
    speed = speed === 3 ? 1 : speed + 1;
    setText('speed-value', speed + '×');
    el('speed').setAttribute('aria-label', `战斗速度 ${speed} 倍`);
  });
  function soundUI(enabled: boolean) {
    el('sound-toggle').setAttribute('aria-pressed', String(enabled));
    el('sound-toggle').title = enabled ? '关闭音效' : '开启音效';
    document.querySelector<HTMLElement>('.sound-on')!.hidden = !enabled;
    document.querySelector<HTMLElement>('.sound-off')!.hidden = enabled;
  }
  el('sound-toggle').addEventListener('click', () => {
    const prefs = loadPreferences();
    prefs.sound = !prefs.sound;
    savePreferences(prefs);
    soundUI(prefs.sound);
    if (prefs.sound) sound('tap');
  });
  field.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const cell = pointerCell(e);
    if (!sameCell(hover, cell)) {
      hover = cell;
      paintCursor();
    }
  });
  field.addEventListener('pointerleave', () => {
    hover = undefined;
    paintCursor();
  });
  field.addEventListener('click', (e) => activateCell(pointerCell(e)));
  field.addEventListener('focus', () => {
    hover ??= keyboardCell;
    paintCursor();
  });
  field.addEventListener('blur', () => {
    hover = undefined;
    paintCursor();
  });
  document.addEventListener('keydown', (e) => {
    if (help.open || confirm.open || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) waveAction();
      return;
    }
    if (['1', '2', '3', '4'].includes(e.key)) {
      chooseTower(OPERATORS[Number(e.key) - 1]!);
      return;
    }
    if (document.activeElement !== field) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!e.repeat) activateCell(keyboardCell);
      return;
    }
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const offset = delta[e.key];
    if (!offset) return;
    e.preventDefault();
    keyboardCell = {
      x: Math.max(0, Math.min(COLS - 1, keyboardCell.x + offset[0])),
      y: Math.max(0, Math.min(ROWS - 1, keyboardCell.y + offset[1])),
    };
    hover = keyboardCell;
    paintCursor();
    field.setAttribute(
      'aria-label',
      `${address(hover)}，${battle.towerAt(hover) ? TOWERS[battle.towerAt(hover)!.op].name : battle.buildIssue(hover, op) || '可以建塔'}。回车建造或查看。`,
    );
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && battle.phase === 'running') {
      battle.pause();
      stopClock();
      phaseUI();
    }
  });
  soundUI(loadPreferences().sound);
  loadLevel(0);
}

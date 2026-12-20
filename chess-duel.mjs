const byId = id => document.getElementById(id);
const duel = byId('chess-duel');
const board = byId('chess-board');
const status = byId('chess-status');
const quickButton = byId('chess-quick');
const matchButton = byId('chess-match');
const action = byId('chess-action');
const restart = byId('chess-restart');
const promotion = byId('chess-promotion');
const names = ['Искры', 'Кометы'];
const glyph = { p: '♟', n: '♞', b: '♝', r: '♜', q: '♛', k: '♚' };
const pieceName = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };
const files = 'abcdefgh';
const puzzles = [
  'k7/8/1QK5/8/8/8/8/8 w - - 0 1',
  '7k/8/5KQ1/8/8/8/8/8 w - - 0 1',
  'k7/7R/1K6/8/8/8/8/8 w - - 0 1',
  '7k/R7/6K1/8/8/8/8/8 w - - 0 1',
];
const roundTime = 30000;

let engine;
let mode;
let match;
let quick;
let selected;
let choices = [];
let lastMove;
let pendingPromotion;
let interval;

function newQuick() {
  return { index: 0, points: [0, 0], position: null, remaining: roundTime, deadline: 0, feedback: '' };
}

function activeGame() {
  return mode === 'match' ? match : quick.position;
}

function clearSelection() {
  selected = undefined;
  choices = [];
  pendingPromotion = undefined;
  promotion.hidden = true;
}

const squares = Array.from({ length: 64 }, (_, index) => {
  const row = Math.floor(index / 8);
  const col = index % 8;
  const square = files[col] + (8 - row);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'square' + ((row + col) % 2 ? ' dark' : '');
  button.dataset.square = square;
  button.tabIndex = index === 0 ? 0 : -1;
  if (row === 7) button.dataset.file = files[col];
  if (col === 0) {
    button.dataset.rank = 8 - row;
    const rank = document.createElement('span');
    rank.className = 'chess-rank';
    rank.textContent = 8 - row;
    rank.setAttribute('aria-hidden', 'true');
    button.append(rank);
  }
  const piece = document.createElement('span');
  piece.setAttribute('aria-hidden', 'true');
  button.append(piece);
  button.addEventListener('click', () => {
    makeFocusable(index);
    chooseSquare(square);
  });
  button.addEventListener('keydown', event => {
    const target = { ArrowLeft: col > 0 ? index - 1 : index, ArrowRight: col < 7 ? index + 1 : index,
      ArrowUp: row > 0 ? index - 8 : index, ArrowDown: row < 7 ? index + 8 : index }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    makeFocusable(target);
    squares[target].button.focus();
  });
  return { square, button, piece };
});
board.replaceChildren(...squares.map(({ button }) => button));

function makeFocusable(active) {
  squares.forEach(({ button }, index) => { button.tabIndex = index === active ? 0 : -1; });
}

function renderBoard(game) {
  board.hidden = !game;
  if (!game) return;
  for (const { square, button, piece } of squares) {
    const figure = game.get(square);
    const color = figure?.color === 'w' ? 'белые' : 'чёрные';
    button.setAttribute('aria-label', figure ? square + ', ' + color + ', ' + pieceName[figure.type] : square + ', пусто');
    button.setAttribute('aria-pressed', square === selected);
    button.classList.toggle('last', lastMove?.from === square || lastMove?.to === square);
    button.classList.toggle('target', choices.some(move => move.to === square));
    button.classList.toggle('occupied', Boolean(figure));
    piece.className = figure ? 'chess-piece ' + (figure.color === 'w' ? 'white' : 'black') : '';
    piece.textContent = figure ? glyph[figure.type] : '';
  }
}

function teamOnMove(game) {
  return names[game.turn() === 'w' ? 0 : 1];
}

function render() {
  const isMatch = mode === 'match';
  quickButton.setAttribute('aria-pressed', !isMatch);
  matchButton.setAttribute('aria-pressed', isMatch);
  byId('chess-game').hidden = false;
  byId('chess-guide').textContent = isMatch
    ? '«Искры» играют белыми, «Кометы» — чёрными. Нажмите фигуру, затем клетку. После хода передайте телефон соперникам.'
    : 'По две позиции на команду, по 30 секунд на каждую. Обсудите ход, затем игрок от команды делает одну попытку. За мат — одно очко.';
  restart.hidden = !isMatch;
  restart.textContent = 'Начать партию заново';
  action.hidden = isMatch || Boolean(quick.position);
  byId('chess-clock').textContent = '';
  if (isMatch) {
    byId('chess-score').textContent = '♔ Искры  /  ♚ Кометы';
    if (match.isCheckmate()) {
      status.textContent = 'Мат! Победили «' + names[match.turn() === 'w' ? 1 : 0] + '».';
    } else if (match.isDraw()) {
      status.textContent = match.isStalemate() ? 'Пат. Ничья.' : 'Ничья.';
    } else {
      status.textContent = 'Ход команды «' + teamOnMove(match) + '».' + (match.isCheck() ? ' Шах!' : '');
    }
  } else {
    byId('chess-score').textContent = names[0] + ' ' + quick.points[0] + ' : ' + quick.points[1] + ' ' + names[1];
    if (quick.index === puzzles.length) {
      const winner = quick.points[0] > quick.points[1] ? names[0] : names[1];
      const result = quick.points[0] === quick.points[1] ? 'Ничья в дуэли.' : 'Победили «' + winner + '»!';
      status.textContent = (quick.feedback ? quick.feedback + ' ' : '') + result;
      action.textContent = 'Сыграть ещё раз';
    } else if (quick.position) {
      status.textContent = 'Задача ' + (quick.index + 1) + ' из ' + puzzles.length + ' · «' + names[quick.index % 2] + '». Белые ставят мат.';
      updateClock();
    } else {
      const ready = 'Готовятся «' + names[quick.index % 2] + '».';
      status.textContent = (quick.feedback ? quick.feedback + ' ' : '') + ready;
      action.textContent = 'Показать позицию';
    }
  }
  renderBoard(activeGame());
}

function pauseClock() {
  clearInterval(interval);
  if (!quick?.deadline) return;
  quick.remaining = Math.max(0, quick.deadline - performance.now());
  quick.deadline = 0;
}

function updateClock() {
  const remaining = quick.deadline ? quick.deadline - performance.now() : quick.remaining;
  byId('chess-clock').textContent = Math.ceil(Math.max(0, remaining) / 1000) + ' с';
}

function syncClock() {
  if (mode !== 'quick' || !quick.position || !duel.open || byId('stage-teams').hidden || document.hidden) {
    pauseClock();
    return;
  }
  if (quick.deadline) return;
  quick.deadline = performance.now() + quick.remaining;
  updateClock();
  interval = setInterval(() => {
    if (performance.now() >= quick.deadline) finishPuzzle('Время вышло.');
    else updateClock();
  }, 100);
}

function finishPuzzle(message, scored = false) {
  if (!quick.position) return;
  pauseClock();
  const answer = new engine.Chess(puzzles[quick.index]).moves().find(move => move.endsWith('#'));
  if (scored) quick.points[quick.index % 2] += 1;
  quick.feedback = message + (scored ? '' : ' Решение: ' + answer + '.');
  quick.index += 1;
  quick.position = null;
  clearSelection();
  render();
  action.focus();
}

function playMove(move) {
  const game = activeGame();
  if (mode === 'quick' && quick.deadline && performance.now() >= quick.deadline) {
    finishPuzzle('Время вышло.');
    return;
  }
  lastMove = game.move({ from: move.from, to: move.to, promotion: move.promotion });
  clearSelection();
  if (mode === 'quick') {
    const mate = game.isCheckmate();
    finishPuzzle(mate ? 'Мат! Очко команде.' : 'Этот ход не ставит мат.', mate);
    return;
  }
  render();
}

function chooseSquare(square) {
  const game = activeGame();
  if (!game || game.isGameOver() || pendingPromotion) return;
  const possible = choices.filter(move => move.to === square);
  if (possible.length > 1) {
    pendingPromotion = possible;
    byId('chess-promote-options').replaceChildren(...possible.map(move => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = glyph[move.promotion] + ' ' + pieceName[move.promotion];
      button.addEventListener('click', () => {
        playMove(move);
        squares.find(item => item.square === square).button.focus();
      });
      return button;
    }));
    promotion.hidden = false;
    byId('chess-promote-options').firstElementChild.focus();
    return;
  }
  if (possible.length === 1) {
    playMove(possible[0]);
    return;
  }
  const piece = game.get(square);
  selected = piece?.color === game.turn() && square !== selected ? square : undefined;
  choices = selected ? game.moves({ square: selected, verbose: true }) : [];
  renderBoard(game);
}

async function selectMode(next) {
  quickButton.disabled = true;
  matchButton.disabled = true;
  try {
    byId('chess-load').textContent = engine ? '' : 'Загружаем шахматную доску…';
    engine ??= await import('./vendor/chess-1.4.0.mjs');
    pauseClock();
    mode = next;
    clearSelection();
    lastMove = next === 'match' ? match?.history({ verbose: true }).at(-1) : undefined;
    if (next === 'match') match ??= new engine.Chess();
    else quick ??= newQuick();
    byId('chess-load').textContent = '';
    render();
    syncClock();
  } catch {
    byId('chess-load').textContent = 'Доска не загрузилась. Попробуйте ещё раз.';
  } finally {
    quickButton.disabled = false;
    matchButton.disabled = false;
  }
}

quickButton.addEventListener('click', () => selectMode('quick'));
matchButton.addEventListener('click', () => selectMode('match'));
action.addEventListener('click', () => {
  if (quick.index === puzzles.length) quick = newQuick();
  quick.position = new engine.Chess(puzzles[quick.index]);
  quick.remaining = roundTime;
  lastMove = undefined;
  clearSelection();
  render();
  syncClock();
  squares[0].button.focus();
});
restart.addEventListener('click', () => {
  if (match.history().length && restart.textContent !== 'Подтвердить новую партию') {
    restart.textContent = 'Подтвердить новую партию';
    return;
  }
  match.reset();
  lastMove = undefined;
  clearSelection();
  render();
});
duel.addEventListener('toggle', syncClock);
document.addEventListener('visibilitychange', syncClock);
new MutationObserver(syncClock).observe(byId('stage-teams'), { attributes: true, attributeFilter: ['hidden'] });

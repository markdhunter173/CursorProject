/**
 * Memory Card Matching Game
 * 4x4 or 5x4 grid, flip two cards at a time to find matching pairs.
 * Leaderboard, sounds, difficulty levels.
 */

const ICONS = ['🐶', '🐱', '🐼', '🦊', '🐸', '🐵', '🦁', '🐯', '🐻', '🐰'];

const DIFFICULTIES = {
  easy:   { pairs: 8,  cols: 4, rows: 4, timeSeconds: 180 }, // 4×4, 3:00
  medium: { pairs: 8,  cols: 4, rows: 4, timeSeconds: 120 }, // 4×4, 2:00
  hard:   { pairs: 10, cols: 5, rows: 4, timeSeconds: 90  }  // 5×4, 1:30
};

const LEADERBOARD_KEY = 'memoryGameLeaderboard';
const LEADERBOARD_MAX = 5;

let cards = [];
let flippedCards = [];
let matchedPairs = 0;
let moves = 0;
let timerInterval = null;
let secondsRemaining = 0;
let gameStarted = false;
let flipLock = false;
let currentDifficulty = 'medium';

const board = document.getElementById('game-board');
const timerEl = document.getElementById('timer');
const movesEl = document.getElementById('moves');
const scoreEl = document.getElementById('score');
const newGameBtn = document.getElementById('new-game');
const difficultySelect = document.getElementById('difficulty');
const gameOverEl = document.getElementById('game-over');
const playAgainBtn = document.getElementById('play-again');
const gameOverTitle = document.getElementById('game-over-title');
const gameOverMessage = document.getElementById('game-over-message');
const DIFFICULTY_KEYS = ['easy', 'medium', 'hard'];

// ─── Leaderboard (localStorage) ───────────────────────────────────────────
// Stored as { easy: [], medium: [], hard: [] } — top 5 per difficulty

function getLeaderboard() {
  const empty = { easy: [], medium: [], hard: [] };
  try {
    const raw = localStorage.getItem(LEADERBOARD_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    // Migrate old flat array format to per-difficulty
    if (Array.isArray(parsed)) {
      const byDifficulty = { easy: [], medium: [], hard: [] };
      parsed.forEach((entry) => {
        if (byDifficulty[entry.difficulty]) {
          byDifficulty[entry.difficulty].push(entry);
        }
      });
      DIFFICULTY_KEYS.forEach((key) => {
        byDifficulty[key].sort((a, b) => b.score - a.score);
        byDifficulty[key] = byDifficulty[key].slice(0, LEADERBOARD_MAX);
      });
      return byDifficulty;
    }
    return {
      easy: Array.isArray(parsed.easy) ? parsed.easy.slice(0, LEADERBOARD_MAX) : [],
      medium: Array.isArray(parsed.medium) ? parsed.medium.slice(0, LEADERBOARD_MAX) : [],
      hard: Array.isArray(parsed.hard) ? parsed.hard.slice(0, LEADERBOARD_MAX) : []
    };
  } catch {
    return empty;
  }
}

function saveLeaderboard(leaderboards) {
  try {
    localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(leaderboards));
  } catch (e) {
    console.warn('Could not save leaderboard', e);
  }
}

function addToLeaderboard(entry) {
  const leaderboards = getLeaderboard();
  const list = leaderboards[entry.difficulty] || [];
  list.push(entry);
  list.sort((a, b) => b.score - a.score);
  leaderboards[entry.difficulty] = list.slice(0, LEADERBOARD_MAX);
  saveLeaderboard(leaderboards);
  renderLeaderboard();
}

function renderLeaderboard() {
  const leaderboards = getLeaderboard();
  DIFFICULTY_KEYS.forEach((difficulty) => {
    const list = leaderboards[difficulty] || [];
    const listEl = document.querySelector(`.leaderboard-list[data-difficulty="${difficulty}"]`);
    const emptyEl = document.querySelector(`.leaderboard-empty[data-difficulty="${difficulty}"]`);
    if (!listEl || !emptyEl) return;
    listEl.innerHTML = '';
    emptyEl.classList.toggle('hidden', list.length > 0);
    list.forEach((entry, i) => {
      const li = document.createElement('li');
      li.textContent = `#${i + 1} ${entry.score} — ${formatTime(entry.time)}`;
      listEl.appendChild(li);
    });
  });
}

let leaderboardViewDifficulty = 'medium';

function setLeaderboardView(difficulty) {
  if (!DIFFICULTY_KEYS.includes(difficulty)) return;
  leaderboardViewDifficulty = difficulty;
  document.querySelectorAll('.leaderboard-tab').forEach((tab) => {
    const isActive = tab.dataset.difficulty === difficulty;
    tab.classList.toggle('active', isActive);
    tab.setAttribute('aria-selected', isActive);
  });
  document.querySelectorAll('.leaderboard-pane').forEach((pane) => {
    pane.classList.toggle('active', pane.dataset.difficulty === difficulty);
  });
}

// ─── Sound effects (Web Audio API) ──────────────────────────────────────────

let audioCtx = null;

function getAudioContext() {
  if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  return audioCtx;
}

function playTone(frequency, duration, type = 'sine', volume = 0.15) {
  const ctx = getAudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.frequency.value = frequency;
  osc.type = type;
  gain.gain.setValueAtTime(volume, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
  osc.start(ctx.currentTime);
  osc.stop(ctx.currentTime + duration);
}

function playFlip() {
  playTone(400, 0.06, 'sine', 0.12);
}

function playMatch() {
  playTone(523, 0.1, 'sine', 0.12);
  setTimeout(() => playTone(659, 0.15, 'sine', 0.1), 80);
}

function playComplete() {
  playTone(523, 0.15, 'sine', 0.12);
  setTimeout(() => playTone(659, 0.15, 'sine', 0.1), 120);
  setTimeout(() => playTone(784, 0.2, 'sine', 0.12), 240);
}

function playMismatch() {
  playTone(200, 0.12, 'sawtooth', 0.08);
}

// ─── Card creation & grid (by difficulty) ──────────────────────────────────

function getIconsForPairs(pairCount) {
  return ICONS.slice(0, pairCount);
}

function createCardPairs() {
  const config = DIFFICULTIES[currentDifficulty];
  const icons = getIconsForPairs(config.pairs);
  const values = [...icons, ...icons];
  return values.map((icon, index) => ({
    id: index,
    icon,
    element: null
  }));
}

function shuffle(array) {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function assignCardsToGrid() {
  const config = DIFFICULTIES[currentDifficulty];
  board.innerHTML = '';
  board.style.gridTemplateColumns = `repeat(${config.cols}, var(--card-size))`;
  board.style.gridTemplateRows = `repeat(${config.rows}, var(--card-size))`;
  const shuffled = shuffle(cards);
  shuffled.forEach((card) => {
    const el = renderCard(card);
    card.element = el;
    board.appendChild(el);
  });
}

// ─── Card flip & match ─────────────────────────────────────────────────────

function renderCard(card) {
  const div = document.createElement('div');
  div.className = 'card';
  div.dataset.id = card.id;
  div.innerHTML = `
    <div class="card-inner">
      <div class="card-face card-back"></div>
      <div class="card-face card-front">
        <span class="icon">${card.icon}</span>
      </div>
    </div>
  `;
  div.addEventListener('click', () => handleCardClick(card));
  return div;
}

function flipCard(card) {
  if (flipLock) return false;
  const el = card.element;
  if (!el || el.classList.contains('flipped') || el.classList.contains('matched')) return false;
  if (flippedCards.length >= 2) return false;
  el.classList.add('flipped');
  flippedCards.push(card);
  playFlip();
  return true;
}

function checkAndHandleMatch() {
  if (flippedCards.length !== 2) return;
  flipLock = true;
  const [first, second] = flippedCards;
  if (first.icon === second.icon) {
    first.element.classList.add('matched');
    second.element.classList.add('matched');
    matchedPairs++;
    flippedCards = [];
    flipLock = false;
    playMatch();
    checkWinCondition();
  } else {
    playMismatch();
    board.classList.add('disabled');
    setTimeout(() => {
      first.element.classList.remove('flipped');
      second.element.classList.remove('flipped');
      flippedCards = [];
      board.classList.remove('disabled');
      flipLock = false;
    }, 800);
  }
}

// ─── Win / time-up ────────────────────────────────────────────────────────

function getPairCount() {
  return DIFFICULTIES[currentDifficulty].pairs;
}

function checkWinCondition() {
  if (matchedPairs === getPairCount()) {
    endGame(true);
  }
}

// ─── Timer (countdown by difficulty) ───────────────────────────────────────

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

function updateTimerDisplay() {
  timerEl.textContent = formatTime(secondsRemaining);
  if (secondsRemaining <= 0) {
    stopTimer();
    endGame(false);
    return;
  }
  secondsRemaining--;
}

function startTimer() {
  if (timerInterval) return;
  timerInterval = setInterval(updateTimerDisplay, 1000);
}

function startTimerOnFirstFlip() {
  if (!gameStarted) {
    gameStarted = true;
    startTimer();
  }
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

// ─── Move counter & score ───────────────────────────────────────────────────

function incrementMoveCounter() {
  moves++;
  movesEl.textContent = moves;
  updateScore();
}

function calculateScore() {
  const config = DIFFICULTIES[currentDifficulty];
  const timeUsed = config.timeSeconds - secondsRemaining;
  return Math.max(0, 1000 - moves * 15 - timeUsed * 5);
}

function updateScore() {
  scoreEl.textContent = calculateScore();
}

// ─── Main click handler ────────────────────────────────────────────────────

function handleCardClick(card) {
  if (!flipCard(card)) return;
  startTimerOnFirstFlip();
  if (flippedCards.length === 2) {
    incrementMoveCounter();
    checkAndHandleMatch();
  }
}

// ─── Game end & reset ──────────────────────────────────────────────────────

function endGame(won) {
  stopTimer();
  const score = calculateScore();
  const timeUsed = DIFFICULTIES[currentDifficulty].timeSeconds - secondsRemaining;

  if (won) {
    gameOverTitle.textContent = 'You did it!';
    gameOverMessage.textContent = 'All pairs matched.';
    playComplete();
    addToLeaderboard({
      score,
      time: timeUsed,
      moves,
      difficulty: currentDifficulty
    });
  } else {
    gameOverTitle.textContent = "Time's up!";
    gameOverMessage.textContent = "You didn't find all pairs in time.";
  }

  document.getElementById('final-time').textContent = formatTime(timeUsed);
  document.getElementById('final-moves').textContent = moves;
  document.getElementById('final-score').textContent = score;
  gameOverEl.classList.remove('hidden');
}

function resetGame() {
  stopTimer();
  gameStarted = false;
  flipLock = false;
  flippedCards = [];
  matchedPairs = 0;
  moves = 0;
  currentDifficulty = difficultySelect.value;
  const config = DIFFICULTIES[currentDifficulty];
  secondsRemaining = config.timeSeconds;
  timerEl.textContent = formatTime(secondsRemaining);
  movesEl.textContent = '0';
  scoreEl.textContent = '0';
  gameOverEl.classList.add('hidden');
  document.querySelector('.game-container').setAttribute('data-difficulty', currentDifficulty);
  cards = createCardPairs();
  assignCardsToGrid();
}

// ─── Difficulty change ──────────────────────────────────────────────────────

difficultySelect.addEventListener('change', () => {
  currentDifficulty = difficultySelect.value;
  setLeaderboardView(currentDifficulty);
  resetGame();
});

// ─── Leaderboard tab clicks ──────────────────────────────────────────────────

document.querySelectorAll('.leaderboard-tab').forEach((tab) => {
  tab.addEventListener('click', () => setLeaderboardView(tab.dataset.difficulty));
});

// ─── Init ───────────────────────────────────────────────────────────────────

newGameBtn.addEventListener('click', resetGame);
playAgainBtn.addEventListener('click', resetGame);

renderLeaderboard();
currentDifficulty = difficultySelect.value;
setLeaderboardView(currentDifficulty);
const config = DIFFICULTIES[currentDifficulty];
secondsRemaining = config.timeSeconds;
document.querySelector('.game-container').setAttribute('data-difficulty', currentDifficulty);
cards = createCardPairs();
assignCardsToGrid();
timerEl.textContent = formatTime(secondsRemaining);

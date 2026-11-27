import { loadAvailableChallenges, loadChallengeByDate } from './services/challengeLoader.js';
import { buildBoard } from './core/boardBuilder.js';
import { GameState } from './core/gameState.js';
import { createBoardView } from './ui/boardView.js';
import { createCluesView } from './ui/cluesView.js';
import { ChallengeAudioPlayer } from './services/audioPlayer.js';

const ARGENTINA_TIME_ZONE = 'America/Argentina/Buenos_Aires';
const STORAGE_PREFIX = 'cruza_save_v1_';

const WORD_TYPE_LABELS = {
  song: 'Canción',
  artist: 'Artista',
  band: 'Banda',
  album: 'Álbum',
};

let availableChallenges = [];
let activeTimerInterval = null;
let activeAudioPlayer = null;

/** Devuelve la fecha actual en Argentina en formato estricto YYYY-MM-DD. */
function getTodayInArgentina() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ARGENTINA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const year = parts.find((p) => p.type === 'year').value;
  const month = parts.find((p) => p.type === 'month').value;
  const day = parts.find((p) => p.type === 'day').value;
  return `${year}-${month}-${day}`;
}

function getSavedProgress(date) {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${date}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveProgress(date, gameState, elapsedSeconds) {
  try {
    localStorage.setItem(
      `${STORAGE_PREFIX}${date}`,
      JSON.stringify({
        playerGrid: gameState.playerGrid,
        cellStatusGrid: gameState.cellStatusGrid,
        elapsedSeconds,
        helpsUsed: gameState.helpsUsed,
        isSolved: gameState.isSolved,
        completion: gameState.getCompletionPercentage(),
      }),
    );
  } catch {
    // Ignora errores de cuota en modo incógnito
  }
}

function clearSavedProgress(date) {
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${date}`);
  } catch {
    // Ignora
  }
}

async function startApplication() {
  try {
    const allChallenges = await loadAvailableChallenges();
    const params = new URLSearchParams(window.location.search);
    const isPreviewMode = params.get('preview') === '1';
    const todayAr = getTodayInArgentina();

    // Filtra fechas futuras para que se desbloqueen recién cuando llegue el día
    const released = isPreviewMode
      ? allChallenges
      : allChallenges.filter((c) => c.date <= todayAr);

    availableChallenges = released.length > 0 ? released : allChallenges;
    setupArchiveModal();

    const requestedDate = params.get('fecha');
    const todayChallenge = availableChallenges.find((c) => c.date === todayAr);
    const defaultDate = todayChallenge ? todayChallenge.date : availableChallenges[0].date;

    const initialDate =
      requestedDate && availableChallenges.some((c) => c.date === requestedDate)
        ? requestedDate
        : defaultDate;

    document.getElementById('btn-today').onclick = async () => {
      await loadAndMountChallenge(defaultDate);
    };

    await loadAndMountChallenge(initialDate);
  } catch (error) {
    showFatalError(error);
  }
}

async function loadAndMountChallenge(date) {
  if (activeTimerInterval) {
    clearInterval(activeTimerInterval);
    activeTimerInterval = null;
  }
  if (activeAudioPlayer) {
    activeAudioPlayer.stop();
    activeAudioPlayer = null;
  }

  document.getElementById('error-container').replaceChildren();
  document.getElementById('victory-modal').hidden = true;

  const challenge = await loadChallengeByDate(date);
  const board = buildBoard(challenge.words);
  board.warnings.forEach((w) => console.warn(`[CRUZA] ${w}`));

  const todayAr = getTodayInArgentina();
  const latestAvailableDate = availableChallenges[0]?.date;
  const isCurrentDefault = date === todayAr || date === latestAvailableDate;

  // Solo conserva ?fecha= en la URL cuando se navega a un día pasado
  const url = new URL(window.location.href);
  if (isCurrentDefault) {
    url.searchParams.delete('fecha');
  } else {
    url.searchParams.set('fecha', date);
  }
  window.history.replaceState({}, '', url);

  // Muestra el botón "Hoy" únicamente si estás jugando una fecha anterior
  const btnToday = document.getElementById('btn-today');
  btnToday.hidden = isCurrentDefault;

  showChallengeHeader(challenge);
  startGameScreen(board, challenge);
}

function startGameScreen(board, challenge) {
  const gameState = new GameState(board);
  let elapsedSeconds = 0;
  let victoryShown = false;

  const saved = getSavedProgress(challenge.date);
  if (
    saved &&
    Array.isArray(saved.playerGrid) &&
    saved.playerGrid.length === board.rowCount &&
    saved.playerGrid[0]?.length === board.columnCount
  ) {
    gameState.playerGrid = saved.playerGrid;
    gameState.cellStatusGrid = saved.cellStatusGrid ?? gameState.cellStatusGrid;
    gameState.helpsUsed = saved.helpsUsed ?? 0;
    gameState.isSolved = Boolean(saved.isSolved);
    elapsedSeconds = saved.elapsedSeconds ?? 0;
    victoryShown = gameState.isSolved;
  }

  const timerEl = document.getElementById('game-timer');
  const progressEl = document.getElementById('game-progress');
  const bannerTagEl = document.getElementById('banner-clue-tag');
  const bannerTypeEl = document.getElementById('banner-clue-type');
  const bannerTextEl = document.getElementById('banner-clue-text');
  const bannerPlayBtn = document.getElementById('banner-play-btn');
  const bannerEq = document.getElementById('banner-equalizer');

  function formatTime(secs) {
    const m = String(Math.floor(secs / 60)).padStart(2, '0');
    const s = String(secs % 60).padStart(2, '0');
    return `${m}:${s}`;
  }

  timerEl.textContent = formatTime(elapsedSeconds);

  activeTimerInterval = setInterval(() => {
    if (!gameState.isSolved) {
      elapsedSeconds++;
      timerEl.textContent = formatTime(elapsedSeconds);
      if (elapsedSeconds % 5 === 0) {
        saveProgress(challenge.date, gameState, elapsedSeconds);
      }
    }
  }, 1000);

  const audioPlayer = new ChallengeAudioPlayer({
    challengeWords: challenge.words,
    onStateChange: ({ playingWordId, loadingWordId }) => {
      const selectedWord = gameState.getSelectedWord();
      const bannerPlaying = selectedWord && playingWordId === selectedWord.id;
      const bannerLoading = selectedWord && loadingWordId === selectedWord.id;

      bannerPlayBtn.textContent = bannerLoading ? '•••' : bannerPlaying ? '❚❚' : '▶';
      bannerPlayBtn.classList.toggle('is-playing', Boolean(bannerPlaying));
      bannerPlayBtn.classList.toggle('is-loading', Boolean(bannerLoading));
      bannerEq.classList.toggle('is-active', Boolean(playingWordId));

      cluesView.refresh(gameState, { playingWordId, loadingWordId });
    },
  });
  activeAudioPlayer = audioPlayer;

  function updateBannerAndStats() {
    progressEl.textContent = `${gameState.getCompletionPercentage()}%`;
    const word = gameState.getSelectedWord();
    if (!word) return;

    const dirLabel = word.direction === 'horizontal' ? 'HORIZONTAL' : 'VERTICAL';
    bannerTagEl.textContent = `${word.number} ${dirLabel}`;
    bannerTypeEl.textContent = WORD_TYPE_LABELS[word.type] ?? 'Música';
    bannerTextEl.textContent = word.hint ?? 'Sin descripción';

    const isPlaying = audioPlayer.playingWordId === word.id;
    const isLoading = audioPlayer.loadingWordId === word.id;
    bannerPlayBtn.textContent = isLoading ? '•••' : isPlaying ? '❚❚' : '▶';
    bannerPlayBtn.classList.toggle('is-playing', isPlaying);
    bannerPlayBtn.classList.toggle('is-loading', isLoading);
  }

  function refreshAll() {
    const selectedWord = gameState.getSelectedWord();
    const activeAudioWordId = audioPlayer.playingWordId ?? audioPlayer.loadingWordId;

    if (activeAudioWordId !== null && selectedWord?.id !== activeAudioWordId) {
      audioPlayer.stop();
    }

    boardView.refresh(gameState);
    cluesView.refresh(gameState, {
      playingWordId: audioPlayer.playingWordId,
      loadingWordId: audioPlayer.loadingWordId,
    });
    updateBannerAndStats();
    saveProgress(challenge.date, gameState, elapsedSeconds);

    if (gameState.isSolved && !victoryShown) {
      victoryShown = true;
      clearInterval(activeTimerInterval);
      showVictoryModal(gameState, board, challenge, formatTime(elapsedSeconds), audioPlayer);
    }
  }

  const boardView = createBoardView({
    boardContainer: document.getElementById('board-container'),
    onCellSelected: (r, c) => {
      gameState.selectCell(r, c);
      refreshAll();
    },
    onLetterTyped: (letter) => {
      gameState.enterLetter(letter);
      refreshAll();
    },
    onDeletePressed: () => {
      gameState.deleteLetter();
      refreshAll();
    },
    onArrowPressed: (dr, dc) => {
      gameState.moveCursorByArrow(dr, dc);
      refreshAll();
    },
    onTabPressed: (step) => {
      gameState.selectNextWord(step);
      refreshAll();
    },
    onSpacePressed: () => {
      gameState.toggleDirection();
      refreshAll();
    },
  });

  const cluesView = createCluesView({
    horizontalCluesElement: document.getElementById('horizontal-clues'),
    verticalCluesElement: document.getElementById('vertical-clues'),
    onClueSelected: (wordId) => {
      gameState.selectWord(wordId);
      refreshAll();
      boardView.focusInput();
    },
    onPlayAudio: (word) => {
      audioPlayer.toggle(word);
      boardView.focusInput();
    },
  });

  bannerPlayBtn.onclick = () => {
    const word = gameState.getSelectedWord();
    if (word) audioPlayer.toggle(word);
    boardView.focusInput();
  };

  document.getElementById('btn-check-word').onclick = () => {
    gameState.checkSelectedWord();
    refreshAll();
    boardView.focusInput();
  };

  document.getElementById('btn-check-all').onclick = () => {
    gameState.checkAll();
    refreshAll();
    boardView.focusInput();
  };

  document.getElementById('btn-reveal-letter').onclick = () => {
    gameState.revealSelectedLetter();
    refreshAll();
    boardView.focusInput();
  };

  document.getElementById('btn-reveal-word').onclick = () => {
    gameState.revealSelectedWord();
    refreshAll();
    boardView.focusInput();
  };

  document.getElementById('btn-reset').onclick = () => {
    audioPlayer.stop();
    clearSavedProgress(challenge.date);
    gameState.reset();
    elapsedSeconds = 0;
    victoryShown = false;
    timerEl.textContent = '00:00';
    gameState.selectWord(board.words[0].id);
    refreshAll();
    boardView.focusInput();
  };

  boardView.render(board);
  cluesView.render(board);

  gameState.selectWord(board.words[0].id);
  refreshAll();
  boardView.focusInput();
}

function setupArchiveModal() {
  const modal = document.getElementById('archive-modal');
  const listEl = document.getElementById('archive-list');

  document.getElementById('btn-open-archive').onclick = () => {
    const todayAr = getTodayInArgentina();
    const activeDate =
      new URLSearchParams(window.location.search).get('fecha') ?? availableChallenges[0]?.date;
    listEl.replaceChildren();

    for (const item of availableChallenges) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'archive-item';
      if (item.date === activeDate) {
        btn.classList.add('is-current');
      }

      const saved = getSavedProgress(item.date);
      let statusLabel = 'Sin jugar';
      let statusClass = '';
      if (saved?.isSolved) {
        statusLabel = '✓ Completado';
        statusClass = 'is-done';
      } else if (saved && saved.completion > 0) {
        statusLabel = `${saved.completion}% en curso`;
        statusClass = 'is-progress';
      }

      const formattedDate = new Date(`${item.date}T12:00:00-03:00`).toLocaleDateString('es', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: ARGENTINA_TIME_ZONE,
      });

      const leftDiv = document.createElement('div');
      leftDiv.className = 'archive-item__info';

      const titleRow = document.createElement('div');
      titleRow.className = 'archive-item__title-row';

      const titleSpan = document.createElement('span');
      titleSpan.className = 'archive-item__title';
      titleSpan.textContent = item.title;
      titleRow.append(titleSpan);

      if (item.date === todayAr) {
        const badge = document.createElement('span');
        badge.className = 'clue-badge clue-badge--gold';
        badge.textContent = 'HOY';
        titleRow.append(badge);
      } else if (item.date === availableChallenges[0]?.date) {
        const badge = document.createElement('span');
        badge.className = 'clue-badge';
        badge.textContent = 'ÚLTIMO';
        titleRow.append(badge);
      }

      const dateSpan = document.createElement('span');
      dateSpan.className = 'archive-item__date';
      dateSpan.textContent = formattedDate;

      leftDiv.append(titleRow, dateSpan);

      const statusSpan = document.createElement('span');
      statusSpan.className = `archive-item__status ${statusClass}`;
      statusSpan.textContent = statusLabel;

      btn.append(leftDiv, statusSpan);
      btn.onclick = async () => {
        modal.hidden = true;
        await loadAndMountChallenge(item.date);
      };

      li.append(btn);
      listEl.append(li);
    }

    modal.hidden = false;
  };

  document.getElementById('btn-close-archive').onclick = () => {
    modal.hidden = true;
  };

  modal.onclick = (e) => {
    if (e.target === modal) modal.hidden = true;
  };
}

function showVictoryModal(gameState, board, challenge, formattedTime, audioPlayer) {
  const modal = document.getElementById('victory-modal');
  document.getElementById('victory-time').textContent = formattedTime;
  document.getElementById('victory-helps').textContent = String(gameState.helpsUsed);

  const solutionsList = document.getElementById('victory-solutions');
  solutionsList.replaceChildren();
  for (const word of board.words) {
    const chip = document.createElement('span');
    chip.className = 'solution-chip';
    const track = audioPlayer?.getCachedTrack(word.id);
    const fullWord = audioPlayer?.getChallengeWord(word.id) ?? word;
    const artistTitle = fullWord.solutionLabel ?? fullWord.answer;

    if (track?.artworkUrl) {
      const img = document.createElement('img');
      img.src = track.artworkUrl;
      img.alt = '';
      chip.append(img);
    }

    const label = track ? `${artistTitle} — ${track.trackName}` : `♪ ${artistTitle}`;
    chip.append(document.createTextNode(label));
    solutionsList.append(chip);
  }

  const shareBtn = document.getElementById('btn-share-result');
  shareBtn.textContent = 'Copiar resultado';
  shareBtn.onclick = async () => {
    const text = `🇦🇷 CRUZA ${challenge.title}\n⏱️ Tiempo: ${formattedTime} | 💡 Ayudas: ${gameState.helpsUsed}\n🩵🤍🩵 ¡Completado!`;
    await navigator.clipboard?.writeText(text);
    shareBtn.textContent = '¡Copiado al portapapeles!';
  };

  document.getElementById('btn-close-victory').onclick = () => {
    modal.hidden = true;
  };

  modal.hidden = false;
}

function showChallengeHeader(challenge) {
  document.getElementById('challenge-title').textContent = challenge.title;
  const challengeDate = new Date(`${challenge.date}T12:00:00-03:00`);
  document.getElementById('challenge-date').textContent = challengeDate.toLocaleDateString('es', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: ARGENTINA_TIME_ZONE,
  });
}

function showFatalError(error) {
  console.error('[CRUZA]', error, error.details ?? '');
  const errorContainer = document.getElementById('error-container');
  const alertElement = document.createElement('div');
  alertElement.className = 'alert alert-danger';
  alertElement.setAttribute('role', 'alert');
  alertElement.textContent = `No se pudo iniciar el desafío. ${error.message}`;
  errorContainer.replaceChildren(alertElement);
}

startApplication();
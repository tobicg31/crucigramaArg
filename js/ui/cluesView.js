import { DIRECTION_HORIZONTAL } from '../core/boardBuilder.js';

const WORD_TYPE_LABELS = {
  song: 'Canción',
  artist: 'Artista',
  band: 'Banda',
  album: 'Álbum',
};

const DEFAULT_HINT_TEXT = 'Sin descripción';

export function createCluesView({
  horizontalCluesElement,
  verticalCluesElement,
  onClueSelected,
  onPlayAudio,
}) {
  let clueItemsByWordId = new Map();

  function render(board) {
    horizontalCluesElement.replaceChildren();
    verticalCluesElement.replaceChildren();
    clueItemsByWordId = new Map();

    for (const word of board.words) {
      const listElement =
        word.direction === DIRECTION_HORIZONTAL ? horizontalCluesElement : verticalCluesElement;
      const clueRow = createClueRow(word);

      const listItemElement = document.createElement('li');
      listItemElement.append(clueRow.container);
      listElement.append(listItemElement);
      clueItemsByWordId.set(word.id, clueRow);
    }
  }

  function createClueRow(word) {
    const container = document.createElement('div');
    container.className = 'clue-row';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'audio-btn';
    playBtn.textContent = '▶';
    playBtn.setAttribute('aria-label', `Escuchar pista ${word.number}`);
    playBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClueSelected(word.id);
      onPlayAudio?.(word);
    });

    const buttonElement = document.createElement('button');
    buttonElement.type = 'button';
    buttonElement.className = 'clue-item';

    const numberElement = document.createElement('span');
    numberElement.className = 'clue-item__number';
    numberElement.textContent = String(word.number);

    const bodyElement = document.createElement('span');
    bodyElement.className = 'clue-item__body';

    const hintElement = document.createElement('span');
    hintElement.className = 'clue-item__hint';
    hintElement.textContent = word.hint ?? DEFAULT_HINT_TEXT;
    bodyElement.append(hintElement);

    if (word.type !== null && WORD_TYPE_LABELS[word.type] !== undefined) {
      const typeElement = document.createElement('span');
      typeElement.className = 'clue-item__type';
      typeElement.textContent = WORD_TYPE_LABELS[word.type];
      bodyElement.append(typeElement);
    }

    buttonElement.append(numberElement, bodyElement);
    buttonElement.addEventListener('click', () => onClueSelected(word.id));

    container.append(playBtn, buttonElement);
    return { container, buttonElement, playBtn, word };
  }

  function refresh(gameState, { playingWordId = null, loadingWordId = null } = {}) {
    const selectedWordId = gameState.getSelectedWord()?.id ?? null;

    for (const [wordId, { container, buttonElement, playBtn, word }] of clueItemsByWordId) {
      const isActive = wordId === selectedWordId;
      const isSolved = gameState.isWordCompleted(word);
      const isPlaying = wordId === playingWordId;
      const isLoading = wordId === loadingWordId;

      container.classList.toggle('is-active', isActive);
      container.classList.toggle('is-solved', isSolved);
      playBtn.classList.toggle('is-playing', isPlaying);
      playBtn.classList.toggle('is-loading', isLoading);
      playBtn.textContent = isLoading ? '•••' : isPlaying ? '❚❚' : '▶';

      if (isActive) {
        buttonElement.setAttribute('aria-current', 'true');
        container.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      } else {
        buttonElement.removeAttribute('aria-current');
      }
    }
  }

  return { render, refresh };
}
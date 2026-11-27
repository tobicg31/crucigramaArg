import { normalizeTypedLetter } from '../core/validation.js';

const INPUT_SENTINEL = '\u200B';

export function createBoardView({
  boardContainer,
  onCellSelected,
  onLetterTyped,
  onDeletePressed,
  onArrowPressed,
  onTabPressed,
  onSpacePressed,
}) {
  let boardElement = null;
  let hiddenInputElement = null;
  let cellElementsByPosition = [];
  let isComposingText = false;

  function render(board) {
    boardContainer.replaceChildren();
    cellElementsByPosition = [];

    boardElement = document.createElement('div');
    boardElement.className = 'board';
    boardElement.style.setProperty('--board-columns', String(board.columnCount));

    for (let row = 0; row < board.rowCount; row++) {
      const elementsInRow = [];
      for (let column = 0; column < board.columnCount; column++) {
        const cellInfo = board.cellInfo[row][column];
        const cellElement = createCellElement(cellInfo, row, column);
        boardElement.append(cellElement);
        elementsInRow.push(cellInfo === null ? null : cellElement);
      }
      cellElementsByPosition.push(elementsInRow);
    }

    hiddenInputElement = createHiddenInput();
    boardElement.append(hiddenInputElement);
    boardElement.addEventListener('click', handleBoardClick);
    boardContainer.append(boardElement);
  }

  function createCellElement(cellInfo, row, column) {
    const cellElement = document.createElement('div');
    cellElement.className = 'board-cell';

    if (cellInfo === null) {
      cellElement.classList.add('board-cell--void');
      return cellElement;
    }

    cellElement.dataset.row = String(row);
    cellElement.dataset.column = String(column);

    if (cellInfo.number !== null) {
      const numberElement = document.createElement('span');
      numberElement.className = 'board-cell__number';
      numberElement.textContent = String(cellInfo.number);
      cellElement.append(numberElement);
    }

    const letterElement = document.createElement('span');
    letterElement.className = 'board-cell__letter';
    cellElement.append(letterElement);

    return cellElement;
  }

  function refresh(gameState) {
    cellElementsByPosition.forEach((elementsInRow, row) => {
      elementsInRow.forEach((cellElement, column) => {
        if (cellElement === null) return;

        const playerLetter = gameState.getPlayerLetter(row, column);
        const status = gameState.getCellStatus(row, column);
        const letterElement = cellElement.querySelector('.board-cell__letter');

        if (letterElement.textContent !== playerLetter) {
          letterElement.textContent = playerLetter;
          if (playerLetter !== '') {
            cellElement.classList.remove('pop-in');
            void cellElement.offsetWidth; // reinicia animación
            cellElement.classList.add('pop-in');
          }
        }

        cellElement.classList.toggle('is-filled', playerLetter !== '');
        cellElement.classList.toggle('is-in-active-word', gameState.isCellInSelectedWord(row, column));
        cellElement.classList.toggle('is-selected', gameState.isCellSelected(row, column));
        cellElement.classList.toggle('is-correct', status === 'correct');
        cellElement.classList.toggle('is-incorrect', status === 'incorrect');
        cellElement.classList.toggle('is-revealed', status === 'revealed');
      });
    });

    moveHiddenInputToSelectedCell(gameState);
  }

  function handleBoardClick(event) {
    const cellElement = event.target.closest('.board-cell[data-row]');
    if (cellElement === null) return;
    onCellSelected(Number(cellElement.dataset.row), Number(cellElement.dataset.column));
    focusInput();
  }

  function createHiddenInput() {
    const inputElement = document.createElement('input');
    inputElement.type = 'text';
    inputElement.className = 'board-input';
    inputElement.value = INPUT_SENTINEL;
    inputElement.spellcheck = false;
    inputElement.setAttribute('autocomplete', 'off');
    inputElement.setAttribute('autocorrect', 'off');
    inputElement.setAttribute('autocapitalize', 'characters');
    inputElement.setAttribute('aria-label', 'Escribe una letra en el casillero seleccionado');

    inputElement.addEventListener('keydown', handleKeyDown);
    inputElement.addEventListener('input', handleInputEvent);
    inputElement.addEventListener('compositionstart', () => {
      isComposingText = true;
    });
    inputElement.addEventListener('compositionend', () => {
      isComposingText = false;
      consumeInputValue(false);
    });

    return inputElement;
  }

  function handleKeyDown(event) {
    switch (event.key) {
      case 'ArrowUp':
        event.preventDefault();
        onArrowPressed?.(-1, 0);
        break;
      case 'ArrowDown':
        event.preventDefault();
        onArrowPressed?.(1, 0);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        onArrowPressed?.(0, -1);
        break;
      case 'ArrowRight':
        event.preventDefault();
        onArrowPressed?.(0, 1);
        break;
      case 'Tab':
        event.preventDefault();
        onTabPressed?.(event.shiftKey ? -1 : 1);
        break;
      case 'Enter':
        event.preventDefault();
        onTabPressed?.(1);
        break;
      case ' ':
        event.preventDefault();
        onSpacePressed?.();
        break;
      case 'Backspace':
      case 'Delete':
        event.preventDefault();
        resetHiddenInput();
        onDeletePressed();
        break;
    }
  }

  function handleInputEvent(event) {
    if (isComposingText || event.isComposing) return;
    const isDeletion = typeof event.inputType === 'string' && event.inputType.startsWith('delete');
    consumeInputValue(isDeletion);
  }

  function consumeInputValue(isDeletion) {
    const typedText = hiddenInputElement.value.replaceAll(INPUT_SENTINEL, '');
    resetHiddenInput();

    if (typedText === '') {
      if (isDeletion) onDeletePressed();
      return;
    }

    for (const typedCharacter of Array.from(typedText)) {
      const letter = normalizeTypedLetter(typedCharacter);
      if (letter !== null) {
        onLetterTyped(letter);
      }
    }
  }

  function resetHiddenInput() {
    hiddenInputElement.value = INPUT_SENTINEL;
    hiddenInputElement.setSelectionRange(INPUT_SENTINEL.length, INPUT_SENTINEL.length);
  }

  function moveHiddenInputToSelectedCell(gameState) {
    if (gameState.selectedRow === null || hiddenInputElement === null) return;
    const selectedCellElement = cellElementsByPosition[gameState.selectedRow][gameState.selectedColumn];
    hiddenInputElement.style.top = `${selectedCellElement.offsetTop}px`;
    hiddenInputElement.style.left = `${selectedCellElement.offsetLeft}px`;
  }

  function focusInput() {
    hiddenInputElement?.focus({ preventScroll: true });
  }

  return { render, refresh, focusInput };
}
import { DIRECTION_HORIZONTAL, DIRECTION_VERTICAL } from './boardBuilder.js';

function getOppositeDirection(direction) {
  return direction === DIRECTION_HORIZONTAL ? DIRECTION_VERTICAL : DIRECTION_HORIZONTAL;
}

export class GameState {
  constructor(board) {
    this.board = board;
    this.reset();
  }

  reset() {
    this.playerGrid = this.board.solutionGrid.map((row) =>
      row.map((letter) => (letter === null ? null : '')),
    );
    // Estado por celda: 'neutral' | 'correct' | 'incorrect' | 'revealed'
    this.cellStatusGrid = this.board.solutionGrid.map((row) =>
      row.map((letter) => (letter === null ? null : 'neutral')),
    );

    this.selectedRow = null;
    this.selectedColumn = null;
    this.selectedDirection = DIRECTION_HORIZONTAL;
    this.helpsUsed = 0;
    this.isSolved = false;
  }

  // -------------------------------------------------------------------------
  // Consultas
  // -------------------------------------------------------------------------

  getPlayerLetter(row, column) {
    return this.playerGrid[row]?.[column] ?? null;
  }

  getCellStatus(row, column) {
    return this.cellStatusGrid[row]?.[column] ?? null;
  }

  getWordIdAt(row, column, direction) {
    const cellInfo = this.board.cellInfo[row]?.[column] ?? null;
    if (cellInfo === null) return null;
    return direction === DIRECTION_HORIZONTAL
      ? cellInfo.horizontalWordId
      : cellInfo.verticalWordId;
  }

  getSelectedWord() {
    if (this.selectedRow === null) return null;
    const selectedWordId = this.getWordIdAt(
      this.selectedRow,
      this.selectedColumn,
      this.selectedDirection,
    );
    return this.board.wordsById.get(selectedWordId) ?? null;
  }

  isCellSelected(row, column) {
    return row === this.selectedRow && column === this.selectedColumn;
  }

  isCellInSelectedWord(row, column) {
    const selectedWord = this.getSelectedWord();
    return (
      selectedWord !== null &&
      this.getWordIdAt(row, column, this.selectedDirection) === selectedWord.id
    );
  }

  isWordCompleted(word) {
    return word.cells.every(
      ({ row, column }) =>
        this.playerGrid[row][column] === this.board.solutionGrid[row][column],
    );
  }

  getCompletionPercentage() {
    let total = 0;
    let filled = 0;
    for (let r = 0; r < this.board.rowCount; r++) {
      for (let c = 0; c < this.board.columnCount; c++) {
        if (this.playerGrid[r][c] !== null) {
          total++;
          if (this.playerGrid[r][c] !== '') filled++;
        }
      }
    }
    return total === 0 ? 0 : Math.round((filled / total) * 100);
  }

  // -------------------------------------------------------------------------
  // Selección y navegación
  // -------------------------------------------------------------------------

  selectCell(row, column) {
    const cellInfo = this.board.cellInfo[row]?.[column] ?? null;
    if (cellInfo === null) return false;

    const hasH = cellInfo.horizontalWordId !== null;
    const hasV = cellInfo.verticalWordId !== null;
    let newDirection;

    if (hasH && hasV) {
      newDirection = this.isCellSelected(row, column)
        ? getOppositeDirection(this.selectedDirection)
        : this.selectedDirection;
    } else {
      newDirection = hasH ? DIRECTION_HORIZONTAL : DIRECTION_VERTICAL;
    }

    this.selectedRow = row;
    this.selectedColumn = column;
    this.selectedDirection = newDirection;
    return true;
  }

  toggleDirection() {
    if (this.selectedRow === null) return false;
    const cellInfo = this.board.cellInfo[this.selectedRow]?.[this.selectedColumn];
    if (!cellInfo) return false;

    const opposite = getOppositeDirection(this.selectedDirection);
    const hasOpposite =
      opposite === DIRECTION_HORIZONTAL
        ? cellInfo.horizontalWordId !== null
        : cellInfo.verticalWordId !== null;

    if (hasOpposite) {
      this.selectedDirection = opposite;
      return true;
    }
    return false;
  }

  selectWord(wordId) {
    const word = this.board.wordsById.get(wordId);
    if (word === undefined) return false;

    const targetCell =
      word.cells.find(({ row, column }) => this.playerGrid[row][column] === '') ?? word.cells[0];

    this.selectedRow = targetCell.row;
    this.selectedColumn = targetCell.column;
    this.selectedDirection = word.direction;
    return true;
  }

  selectNextWord(step = 1) {
    const words = this.board.words;
    if (words.length === 0) return false;
    const current = this.getSelectedWord();
    const currentIndex = current ? words.findIndex((w) => w.id === current.id) : -1;
    const nextIndex = (currentIndex + step + words.length) % words.length;
    return this.selectWord(words[nextIndex].id);
  }

  moveCursorByArrow(deltaRow, deltaColumn) {
    if (this.selectedRow === null) return false;

    // Si la flecha apunta perpendicular a la dirección actual, primero rotamos dirección
    const wantsHorizontal = deltaColumn !== 0;
    const targetDir = wantsHorizontal ? DIRECTION_HORIZONTAL : DIRECTION_VERTICAL;
    const cellInfo = this.board.cellInfo[this.selectedRow][this.selectedColumn];

    if (this.selectedDirection !== targetDir) {
      const canUseDir = wantsHorizontal
        ? cellInfo.horizontalWordId !== null
        : cellInfo.verticalWordId !== null;
      if (canUseDir) {
        this.selectedDirection = targetDir;
        return true;
      }
    }

    let nextRow = this.selectedRow + deltaRow;
    let nextCol = this.selectedColumn + deltaColumn;

    while (
      nextRow >= 0 &&
      nextRow < this.board.rowCount &&
      nextCol >= 0 &&
      nextCol < this.board.columnCount
    ) {
      if (this.board.cellInfo[nextRow][nextCol] !== null) {
        this.selectedRow = nextRow;
        this.selectedColumn = nextCol;
        return true;
      }
      nextRow += deltaRow;
      nextCol += deltaColumn;
    }
    return false;
  }

  // -------------------------------------------------------------------------
  // Escritura, comprobación y ayudas
  // -------------------------------------------------------------------------

  enterLetter(letter) {
    const selectedWord = this.getSelectedWord();
    if (selectedWord === null || this.isSolved) return false;

    // Si la celda ya fue revelada, no la pisamos; solo avanzamos
    if (this.cellStatusGrid[this.selectedRow][this.selectedColumn] !== 'revealed') {
      this.playerGrid[this.selectedRow][this.selectedColumn] = letter;
      this.cellStatusGrid[this.selectedRow][this.selectedColumn] = 'neutral';
    }

    this.#advanceToNextEmptyOrStep(selectedWord);
    this.#evaluateVictory();
    return true;
  }

  deleteLetter() {
    const selectedWord = this.getSelectedWord();
    if (selectedWord === null || this.isSolved) return false;

    const currentStatus = this.cellStatusGrid[this.selectedRow][this.selectedColumn];
    if (this.playerGrid[this.selectedRow][this.selectedColumn] === '' || currentStatus === 'revealed') {
      this.#moveSelectionWithinWord(selectedWord, -1);
    }

    if (this.cellStatusGrid[this.selectedRow][this.selectedColumn] !== 'revealed') {
      this.playerGrid[this.selectedRow][this.selectedColumn] = '';
      this.cellStatusGrid[this.selectedRow][this.selectedColumn] = 'neutral';
    }
    return true;
  }

  checkSelectedWord() {
    const word = this.getSelectedWord();
    if (!word) return;
    for (const { row, column } of word.cells) {
      this.#checkCell(row, column);
    }
    this.#evaluateVictory();
  }

  checkAll() {
    for (let r = 0; r < this.board.rowCount; r++) {
      for (let c = 0; c < this.board.columnCount; c++) {
        if (this.playerGrid[r][c] !== null) {
          this.#checkCell(r, c);
        }
      }
    }
    this.#evaluateVictory();
  }

  revealSelectedLetter() {
    if (this.selectedRow === null || this.isSolved) return;
    const r = this.selectedRow;
    const c = this.selectedColumn;
    if (this.playerGrid[r][c] !== this.board.solutionGrid[r][c]) {
      this.helpsUsed++;
    }
    this.playerGrid[r][c] = this.board.solutionGrid[r][c];
    this.cellStatusGrid[r][c] = 'revealed';

    const word = this.getSelectedWord();
    if (word) this.#advanceToNextEmptyOrStep(word);
    this.#evaluateVictory();
  }

  revealSelectedWord() {
    const word = this.getSelectedWord();
    if (!word || this.isSolved) return;
    for (const { row, column } of word.cells) {
      if (this.playerGrid[row][column] !== this.board.solutionGrid[row][column]) {
        this.helpsUsed++;
      }
      this.playerGrid[row][column] = this.board.solutionGrid[row][column];
      this.cellStatusGrid[row][column] = 'revealed';
    }
    this.#evaluateVictory();
  }

  // -------------------------------------------------------------------------
  // Internos
  // -------------------------------------------------------------------------

  #checkCell(row, column) {
    const typed = this.playerGrid[row][column];
    if (!typed || this.cellStatusGrid[row][column] === 'revealed') return;
    const expected = this.board.solutionGrid[row][column];
    this.cellStatusGrid[row][column] = typed === expected ? 'correct' : 'incorrect';
  }

  #evaluateVictory() {
    for (let r = 0; r < this.board.rowCount; r++) {
      for (let c = 0; c < this.board.columnCount; c++) {
        const expected = this.board.solutionGrid[r][c];
        if (expected !== null && this.playerGrid[r][c] !== expected) {
          return false;
        }
      }
    }
    this.isSolved = true;
    // Marca todas las celdas no reveladas como correctas al ganar
    for (let r = 0; r < this.board.rowCount; r++) {
      for (let c = 0; c < this.board.columnCount; c++) {
        if (this.cellStatusGrid[r][c] !== null && this.cellStatusGrid[r][c] !== 'revealed') {
          this.cellStatusGrid[r][c] = 'correct';
        }
      }
    }
    return true;
  }

  #advanceToNextEmptyOrStep(word) {
    const currentIndex = word.cells.findIndex(
      ({ row, column }) => row === this.selectedRow && column === this.selectedColumn,
    );
    // Busca el siguiente casillero vacío hacia adelante dentro de la palabra
    for (let i = currentIndex + 1; i < word.cells.length; i++) {
      const cell = word.cells[i];
      if (this.playerGrid[cell.row][cell.column] === '') {
        this.selectedRow = cell.row;
        this.selectedColumn = cell.column;
        return;
      }
    }
    this.#moveSelectionWithinWord(word, +1);
  }

  #moveSelectionWithinWord(word, offset) {
    const currentIndex = word.cells.findIndex(
      ({ row, column }) => row === this.selectedRow && column === this.selectedColumn,
    );
    const lastIndex = word.cells.length - 1;
    const newIndex = Math.min(lastIndex, Math.max(0, currentIndex + offset));

    this.selectedRow = word.cells[newIndex].row;
    this.selectedColumn = word.cells[newIndex].column;
  }
}
/**
 * boardBuilder.js
 *
 * Construye el modelo del tablero a partir de la lista de palabras de un
 * desafío. Lógica pura: no accede al DOM ni al estado del jugador.
 *
 * Qué hace buildBoard():
 *  1. Calcula las dimensiones y normaliza las coordenadas al origen (0,0).
 *  2. Coloca las letras en una matriz inicializada con null.
 *  3. Detecta conflictos en las intersecciones.
 *  4. Detecta palabras accidentales (secuencias que nadie declaró).
 *  5. Numera las palabras en orden de lectura.
 *  6. Devuelve un modelo inmutable.
 *
 * Importante: los mensajes de error NUNCA incluyen letras de las respuestas
 * (se guardan en `error.details`, solo para la consola del autor).
 */

export const DIRECTION_HORIZONTAL = 'horizontal';
export const DIRECTION_VERTICAL = 'vertical';

export class BoardBuildError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'BoardBuildError';
    this.details = details;
  }
}

/**
 * @param {Array<{id:number, direction:string, row:number, col:number,
 *   answer:string, hint?:string, type?:string, audio?:object}>} challengeWords
 * @returns {object} board
 *   board.rowCount, board.columnCount
 *   board.solutionGrid  matriz de letras o null (inmutable)
 *   board.cellInfo      matriz de null o { horizontalWordId, verticalWordId, number }
 *   board.words         palabras ordenadas por número (sin la respuesta)
 *   board.wordsById     Map id -> palabra
 *   board.warnings      avisos no fatales para el autor del desafío
 */
export function buildBoard(challengeWords) {
  assertWordListIsUsable(challengeWords);

  const wordDrafts = challengeWords.map(createWordDraft);
  const bounds = computeBounds(wordDrafts);
  const normalizedDrafts = wordDrafts.map((draft) => moveDraftToOrigin(draft, bounds));

  const rowCount = bounds.maxRow - bounds.minRow + 1;
  const columnCount = bounds.maxColumn - bounds.minColumn + 1;

  const solutionGrid = placeLettersOnGrid(normalizedDrafts, rowCount, columnCount, bounds);
  verifyNoUnintendedWords(normalizedDrafts, solutionGrid, bounds);

  const numberByStartPosition = computeStartNumbers(normalizedDrafts, rowCount, columnCount);
  const words = createPublicWords(normalizedDrafts, numberByStartPosition);
  const cellInfo = createCellInfo(words, rowCount, columnCount, numberByStartPosition);
  const warnings = detectDisconnectedWords(words, cellInfo);

  deepFreeze(solutionGrid);
  deepFreeze(cellInfo);
  deepFreeze(words);

  return Object.freeze({
    rowCount,
    columnCount,
    solutionGrid,
    cellInfo,
    words,
    wordsById: new Map(words.map((word) => [word.id, word])),
    warnings,
  });
}

// ---------------------------------------------------------------------------
// Borradores de palabras
// ---------------------------------------------------------------------------

function assertWordListIsUsable(challengeWords) {
  if (!Array.isArray(challengeWords) || challengeWords.length === 0) {
    throw new BoardBuildError('El desafío no contiene palabras.');
  }

  const seenIds = new Set();
  for (const word of challengeWords) {
    if (seenIds.has(word.id)) {
      throw new BoardBuildError(`El id de palabra ${word.id} está repetido.`);
    }
    seenIds.add(word.id);
  }
}

function getDirectionStep(direction, wordId) {
  if (direction === DIRECTION_HORIZONTAL) {
    return { rowStep: 0, columnStep: 1 };
  }
  if (direction === DIRECTION_VERTICAL) {
    return { rowStep: 1, columnStep: 0 };
  }
  throw new BoardBuildError(`La palabra ${wordId} tiene una dirección inválida: "${direction}".`);
}

/**
 * Convierte una palabra del desafío en un borrador con la lista de casilleros
 * que ocupa (fila, columna y letra de cada uno).
 */
function createWordDraft(word) {
  const letters = Array.from(String(word.answer ?? ''));

  if (letters.length < 2) {
    throw new BoardBuildError(`La palabra ${word.id} debe tener al menos 2 letras.`);
  }
  if (!Number.isInteger(word.row) || !Number.isInteger(word.col)) {
    throw new BoardBuildError(`La palabra ${word.id} necesita "row" y "col" enteros.`);
  }

  const { rowStep, columnStep } = getDirectionStep(word.direction, word.id);
  const cells = letters.map((letter, index) => ({
    row: word.row + index * rowStep,
    column: word.col + index * columnStep,
    letter,
  }));

  return {
    id: word.id,
    direction: word.direction,
    cells,
    hint: word.hint ?? null,
    type: word.type ?? null,
    audio: word.audio ?? null,
  };
}

// ---------------------------------------------------------------------------
// Dimensiones y coordenadas
// ---------------------------------------------------------------------------

function computeBounds(wordDrafts) {
  const bounds = {
    minRow: Infinity,
    minColumn: Infinity,
    maxRow: -Infinity,
    maxColumn: -Infinity,
  };

  for (const draft of wordDrafts) {
    for (const cell of draft.cells) {
      bounds.minRow = Math.min(bounds.minRow, cell.row);
      bounds.minColumn = Math.min(bounds.minColumn, cell.column);
      bounds.maxRow = Math.max(bounds.maxRow, cell.row);
      bounds.maxColumn = Math.max(bounds.maxColumn, cell.column);
    }
  }
  return bounds;
}

/** Desplaza las coordenadas para que el tablero empiece siempre en (0,0). */
function moveDraftToOrigin(draft, bounds) {
  return {
    ...draft,
    cells: draft.cells.map((cell) => ({
      ...cell,
      row: cell.row - bounds.minRow,
      column: cell.column - bounds.minColumn,
    })),
  };
}

/** Convierte una posición del tablero a las coordenadas escritas en el JSON. */
function toAuthoringPosition(row, column, bounds) {
  return { row: row + bounds.minRow, column: column + bounds.minColumn };
}

function createGrid(rowCount, columnCount, initialValue) {
  return Array.from({ length: rowCount }, () => Array(columnCount).fill(initialValue));
}

// ---------------------------------------------------------------------------
// Colocación de letras e intersecciones
// ---------------------------------------------------------------------------

function placeLettersOnGrid(wordDrafts, rowCount, columnCount, bounds) {
  const solutionGrid = createGrid(rowCount, columnCount, null);
  const firstWordIdByCell = createGrid(rowCount, columnCount, null);

  for (const draft of wordDrafts) {
    for (const cell of draft.cells) {
      const existingLetter = solutionGrid[cell.row][cell.column];

      if (existingLetter === null) {
        solutionGrid[cell.row][cell.column] = cell.letter;
        firstWordIdByCell[cell.row][cell.column] = draft.id;
        continue;
      }

      if (existingLetter !== cell.letter) {
        const position = toAuthoringPosition(cell.row, cell.column, bounds);
        throw new BoardBuildError(
          `Conflicto en row=${position.row}, col=${position.column}: ` +
            `las palabras ${firstWordIdByCell[cell.row][cell.column]} y ${draft.id} colocan letras distintas.`,
          { conflictingLetters: [existingLetter, cell.letter] },
        );
      }
      // Misma letra: es una intersección válida.
    }
  }

  return solutionGrid;
}

// ---------------------------------------------------------------------------
// Palabras accidentales
// ---------------------------------------------------------------------------

/**
 * Recorre una dirección del tablero y devuelve todas las secuencias
 * continuas de 2 o más letras.
 */
function collectRuns(solutionGrid, direction) {
  const isHorizontal = direction === DIRECTION_HORIZONTAL;
  const lineCount = isHorizontal ? solutionGrid.length : solutionGrid[0].length;
  const lineLength = isHorizontal ? solutionGrid[0].length : solutionGrid.length;
  const runs = [];

  for (let lineIndex = 0; lineIndex < lineCount; lineIndex++) {
    let runStart = null;

    // Se recorre una posición de más para cerrar secuencias que llegan al borde.
    for (let position = 0; position <= lineLength; position++) {
      const hasLetter =
        position < lineLength &&
        (isHorizontal ? solutionGrid[lineIndex][position] : solutionGrid[position][lineIndex]) !== null;

      if (hasLetter && runStart === null) {
        runStart = position;
      }

      if (!hasLetter && runStart !== null) {
        const length = position - runStart;
        if (length >= 2) {
          runs.push({
            direction,
            startRow: isHorizontal ? lineIndex : runStart,
            startColumn: isHorizontal ? runStart : lineIndex,
            length,
          });
        }
        runStart = null;
      }
    }
  }
  return runs;
}

function createRunKey({ direction, startRow, startColumn, length }) {
  return `${direction}:${startRow}:${startColumn}:${length}`;
}

/**
 * Comprueba que las secuencias que quedan dibujadas en el tablero coinciden
 * exactamente con las palabras declaradas: ni sobran ni faltan.
 */
function verifyNoUnintendedWords(wordDrafts, solutionGrid, bounds) {
  const declaredRunKeys = new Map(
    wordDrafts.map((draft) => [
      createRunKey({
        direction: draft.direction,
        startRow: draft.cells[0].row,
        startColumn: draft.cells[0].column,
        length: draft.cells.length,
      }),
      draft,
    ]),
  );

  const drawnRuns = [
    ...collectRuns(solutionGrid, DIRECTION_HORIZONTAL),
    ...collectRuns(solutionGrid, DIRECTION_VERTICAL),
  ];
  const drawnRunKeys = new Set(drawnRuns.map(createRunKey));

  for (const run of drawnRuns) {
    if (!declaredRunKeys.has(createRunKey(run))) {
      const position = toAuthoringPosition(run.startRow, run.startColumn, bounds);
      throw new BoardBuildError(
        `Se formó una palabra no declarada (${run.direction}, ${run.length} letras) ` +
          `desde row=${position.row}, col=${position.column}. ` +
          'Revisa que ninguna palabra quede pegada a otra.',
      );
    }
  }

  for (const [runKey, draft] of declaredRunKeys) {
    if (!drawnRunKeys.has(runKey)) {
      throw new BoardBuildError(
        `La palabra ${draft.id} no ocupa una secuencia completa: ` +
          'está pegada o superpuesta a otra palabra.',
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Numeración
// ---------------------------------------------------------------------------

function createPositionKey(row, column) {
  return `${row}:${column}`;
}

/**
 * Recorre el tablero en orden de lectura y numera cada casillero donde
 * empieza al menos una palabra. Si una horizontal y una vertical empiezan en
 * el mismo casillero, comparten número.
 */
function computeStartNumbers(wordDrafts, rowCount, columnCount) {
  const startPositionKeys = new Set(
    wordDrafts.map((draft) => createPositionKey(draft.cells[0].row, draft.cells[0].column)),
  );
  const numberByStartPosition = new Map();
  let nextNumber = 1;

  for (let row = 0; row < rowCount; row++) {
    for (let column = 0; column < columnCount; column++) {
      const positionKey = createPositionKey(row, column);
      if (startPositionKeys.has(positionKey)) {
        numberByStartPosition.set(positionKey, nextNumber);
        nextNumber += 1;
      }
    }
  }
  return numberByStartPosition;
}

// ---------------------------------------------------------------------------
// Modelo público (sin respuestas)
// ---------------------------------------------------------------------------

function createPublicWords(wordDrafts, numberByStartPosition) {
  const words = wordDrafts.map((draft) => {
    const firstCell = draft.cells[0];
    return {
      id: draft.id,
      number: numberByStartPosition.get(createPositionKey(firstCell.row, firstCell.column)),
      direction: draft.direction,
      startRow: firstCell.row,
      startColumn: firstCell.column,
      length: draft.cells.length,
      // Solo coordenadas: las letras viven únicamente en solutionGrid.
      cells: draft.cells.map(({ row, column }) => ({ row, column })),
      hint: draft.hint,
      type: draft.type,
      audio: draft.audio,
    };
  });

  // Por número y, ante un mismo número, primero la horizontal.
  return words.sort((first, second) => {
    if (first.number !== second.number) {
      return first.number - second.number;
    }
    return first.direction === DIRECTION_HORIZONTAL ? -1 : 1;
  });
}

function createCellInfo(words, rowCount, columnCount, numberByStartPosition) {
  const cellInfo = createGrid(rowCount, columnCount, null);

  for (const word of words) {
    for (const { row, column } of word.cells) {
      if (cellInfo[row][column] === null) {
        cellInfo[row][column] = {
          horizontalWordId: null,
          verticalWordId: null,
          number: numberByStartPosition.get(createPositionKey(row, column)) ?? null,
        };
      }

      if (word.direction === DIRECTION_HORIZONTAL) {
        cellInfo[row][column].horizontalWordId = word.id;
      } else {
        cellInfo[row][column].verticalWordId = word.id;
      }
    }
  }
  return cellInfo;
}

// ---------------------------------------------------------------------------
// Conectividad (aviso, no error)
// ---------------------------------------------------------------------------

function detectDisconnectedWords(words, cellInfo) {
  const neighborsByWordId = new Map(words.map((word) => [word.id, new Set()]));

  for (const cellRow of cellInfo) {
    for (const info of cellRow) {
      if (info !== null && info.horizontalWordId !== null && info.verticalWordId !== null) {
        neighborsByWordId.get(info.horizontalWordId).add(info.verticalWordId);
        neighborsByWordId.get(info.verticalWordId).add(info.horizontalWordId);
      }
    }
  }

  const reachableWordIds = new Set([words[0].id]);
  const pendingWordIds = [words[0].id];

  while (pendingWordIds.length > 0) {
    const currentWordId = pendingWordIds.pop();
    for (const neighborId of neighborsByWordId.get(currentWordId)) {
      if (!reachableWordIds.has(neighborId)) {
        reachableWordIds.add(neighborId);
        pendingWordIds.push(neighborId);
      }
    }
  }

  const unreachableWordIds = words
    .filter((word) => !reachableWordIds.has(word.id))
    .map((word) => word.id);

  if (unreachableWordIds.length === 0) {
    return [];
  }
  return [`Las palabras ${unreachableWordIds.join(', ')} no están conectadas con el resto del tablero.`];
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

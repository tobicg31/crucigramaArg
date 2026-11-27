/**
 * Pruebas de la lógica pura de CRUZA (sin navegador).
 * Se ejecutan con:  node --test
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import {
  buildBoard,
  BoardBuildError,
  DIRECTION_HORIZONTAL,
  DIRECTION_VERTICAL,
} from '../js/core/boardBuilder.js';
import { normalizeAnswer, normalizeTypedLetter, isCanonicalAnswer } from '../js/core/validation.js';
import { GameState } from '../js/core/gameState.js';
import { parseChallenge, ChallengeFormatError } from '../js/services/challengeLoader.js';

async function loadSampleChallenge() {
  const rawText = await readFile(
    new URL('../data/challenges/2026-11-24.json', import.meta.url),
    'utf-8',
  );
  return parseChallenge(JSON.parse(rawText));
}

function createWord(id, direction, row, col, answer) {
  return { id, direction, row, col, answer };
}

describe('validation', () => {
  it('ignora mayúsculas, tildes, diéresis y espacios', () => {
    assert.equal(normalizeAnswer('Canción de Álvaro'), 'CANCIONDEALVARO');
    assert.equal(normalizeAnswer('pingüino'), 'PINGUINO');
    assert.equal(normalizeAnswer('  soda   stereo '), 'SODASTEREO');
  });

  it('conserva la Ñ como letra distinta de la N', () => {
    assert.equal(normalizeAnswer('Muñeca'), 'MUÑECA');
    assert.equal(normalizeAnswer('Piñón'), 'PIÑON');
    assert.equal(normalizeAnswer('n\u0303and\u00fa'), 'ÑANDU'); // Ñ escrita con tilde combinante
    assert.notEqual(normalizeAnswer('año'), normalizeAnswer('ano'));
  });

  it('acepta solo un carácter que sea letra al escribir', () => {
    assert.equal(normalizeTypedLetter('a'), 'A');
    assert.equal(normalizeTypedLetter('á'), 'A');
    assert.equal(normalizeTypedLetter('ñ'), 'Ñ');
    assert.equal(normalizeTypedLetter('1'), null);
    assert.equal(normalizeTypedLetter(' '), null);
    assert.equal(normalizeTypedLetter('Enter'), null);
    assert.equal(normalizeTypedLetter('F1'), null);
  });

  it('reconoce respuestas canónicas', () => {
    assert.equal(isCanonicalAnswer('CERATI'), true);
    assert.equal(isCanonicalAnswer('ÑANDU'), true);
    assert.equal(isCanonicalAnswer('Cerati'), false);
    assert.equal(isCanonicalAnswer('SODA STEREO'), false);
    assert.equal(isCanonicalAnswer('A'), false);
  });
});

describe('challengeLoader.parseChallenge', () => {
  it('lee el desafío de prueba', async () => {
    const challenge = await loadSampleChallenge();
    assert.equal(challenge.id, 1);
    assert.equal(challenge.words.length, 5);
  });

  it('decodifica respuestas en Base64 (UTF-8, con Ñ)', () => {
    const challenge = parseChallenge({
      schemaVersion: 1,
      id: 9,
      date: '2026-12-01',
      title: 'Prueba',
      words: [
        {
          id: 1,
          direction: 'horizontal',
          row: 0,
          col: 0,
          answerEncoded: Buffer.from('ÑANDU', 'utf-8').toString('base64'),
        },
      ],
    });
    assert.equal(challenge.words[0].answer, 'ÑANDU');
  });

  it('rechaza respuestas que no están en forma canónica', () => {
    assert.throws(
      () =>
        parseChallenge({
          schemaVersion: 1,
          id: 1,
          date: '2026-11-24',
          title: 'X',
          words: [{ id: 1, direction: 'horizontal', row: 0, col: 0, answer: 'soda stereo' }],
        }),
      ChallengeFormatError,
    );
  });
});

describe('boardBuilder.buildBoard', () => {
  it('calcula dimensiones y letras del desafío de prueba', async () => {
    const challenge = await loadSampleChallenge();
    const board = buildBoard(challenge.words);

    assert.equal(board.rowCount, 6);
    assert.equal(board.columnCount, 8);
    assert.deepEqual(board.solutionGrid[0], ['C', 'E', 'R', 'A', 'T', 'I', null, null]);
    assert.deepEqual(board.solutionGrid[2], ['A', null, null, null, 'N', 'I', 'T', 'O']);
    assert.deepEqual(board.warnings, []);
  });

  it('numera en orden de lectura y comparte número en inicios coincidentes', async () => {
    const challenge = await loadSampleChallenge();
    const board = buildBoard(challenge.words);
    const numberByWordId = Object.fromEntries(board.words.map((word) => [word.id, word.number]));

    assert.deepEqual(numberByWordId, { 1: 1, 2: 1, 3: 2, 4: 3, 5: 4 });
  });

  it('registra las intersecciones en cellInfo', async () => {
    const challenge = await loadSampleChallenge();
    const board = buildBoard(challenge.words);

    assert.deepEqual(board.cellInfo[0][4], { horizontalWordId: 1, verticalWordId: 3, number: 2 });
    assert.deepEqual(board.cellInfo[0][0], { horizontalWordId: 1, verticalWordId: 2, number: 1 });
    assert.equal(board.cellInfo[1][1], null);
  });

  it('no expone las respuestas en las palabras públicas', async () => {
    const challenge = await loadSampleChallenge();
    const board = buildBoard(challenge.words);

    for (const word of board.words) {
      assert.equal('answer' in word, false);
      assert.equal('solutionLabel' in word, false);
    }
  });

  it('normaliza coordenadas para que el tablero empiece en (0,0)', () => {
    const board = buildBoard([
      createWord(1, DIRECTION_HORIZONTAL, 5, 3, 'HOLA'),
      createWord(2, DIRECTION_VERTICAL, 5, 3, 'HIJO'),
    ]);

    assert.equal(board.rowCount, 4);
    assert.equal(board.columnCount, 4);
    assert.equal(board.solutionGrid[0][0], 'H');
  });

  it('detecta conflictos en una intersección sin revelar letras', () => {
    assert.throws(
      () =>
        buildBoard([
          createWord(1, DIRECTION_HORIZONTAL, 0, 0, 'SOL'),
          createWord(2, DIRECTION_VERTICAL, 0, 0, 'LUZ'),
        ]),
      (error) => {
        assert.ok(error instanceof BoardBuildError);
        assert.match(error.message, /Conflicto en row=0, col=0/);
        assert.doesNotMatch(error.message, /[SL]/); // el mensaje no contiene las letras
        return true;
      },
    );
  });

  it('detecta palabras accidentales por casilleros contiguos', () => {
    assert.throws(
      () =>
        buildBoard([
          createWord(1, DIRECTION_HORIZONTAL, 0, 0, 'SOL'),
          createWord(2, DIRECTION_HORIZONTAL, 1, 0, 'LUZ'),
        ]),
      /no declarada/,
    );
  });

  it('detecta dos palabras pegadas en la misma línea', () => {
    assert.throws(
      () =>
        buildBoard([
          createWord(1, DIRECTION_HORIZONTAL, 0, 0, 'SOL'),
          createWord(2, DIRECTION_HORIZONTAL, 0, 3, 'MAR'),
        ]),
      BoardBuildError,
    );
  });

  it('rechaza ids repetidos y direcciones inválidas', () => {
    assert.throws(
      () =>
        buildBoard([
          createWord(1, DIRECTION_HORIZONTAL, 0, 0, 'SOL'),
          createWord(1, DIRECTION_VERTICAL, 5, 5, 'MAR'),
        ]),
      /repetido/,
    );
    assert.throws(() => buildBoard([createWord(1, 'diagonal', 0, 0, 'SOL')]), /dirección inválida/);
  });

  it('avisa cuando hay palabras desconectadas', () => {
    const board = buildBoard([
      createWord(1, DIRECTION_HORIZONTAL, 0, 0, 'SOL'),
      createWord(2, DIRECTION_HORIZONTAL, 4, 0, 'MAR'),
    ]);
    assert.equal(board.warnings.length, 1);
  });

  it('entrega la solución inmutable', async () => {
    const challenge = await loadSampleChallenge();
    const board = buildBoard(challenge.words);

    assert.equal(Object.isFrozen(board.solutionGrid), true);
    assert.equal(Object.isFrozen(board.solutionGrid[0]), true);
  });
});

describe('GameState', () => {
  async function createSampleGameState() {
    const challenge = await loadSampleChallenge();
    return new GameState(buildBoard(challenge.words));
  }

  it('inicia con casilleros vacíos ("") e inexistentes (null)', async () => {
    const gameState = await createSampleGameState();
    assert.equal(gameState.getPlayerLetter(0, 0), '');
    assert.equal(gameState.getPlayerLetter(1, 1), null);
  });

  it('escribe, avanza dentro de la palabra y se queda en el último casillero', async () => {
    const gameState = await createSampleGameState();
    gameState.selectWord(5); // LALI (fila 4, columnas 0-3)

    for (const letter of ['L', 'A', 'L', 'I', 'X']) {
      gameState.enterLetter(letter);
    }
    assert.deepEqual(gameState.playerGrid[4].slice(0, 4), ['L', 'A', 'L', 'X']);
    assert.equal(gameState.selectedColumn, 3);
  });

  it('borra la letra actual o retrocede si el casillero está vacío', async () => {
    const gameState = await createSampleGameState();
    gameState.selectWord(1);
    gameState.enterLetter('C');
    gameState.enterLetter('E'); // cursor en columna 2, vacío

    gameState.deleteLetter();
    assert.equal(gameState.getPlayerLetter(0, 1), '');
    assert.equal(gameState.selectedColumn, 1);
  });

  it('comparte la letra de una intersección entre las dos palabras', async () => {
    const gameState = await createSampleGameState();
    gameState.selectWord(1);
    for (const letter of ['C', 'E', 'R', 'A', 'T']) {
      gameState.enterLetter(letter);
    }

    // El primer casillero de TINI es la T de CERATI: la letra se comparte.
    const firstCellOfTini = gameState.board.wordsById.get(3).cells[0];
    assert.equal(gameState.getPlayerLetter(firstCellOfTini.row, firstCellOfTini.column), 'T');

    // Al seleccionar TINI, el cursor salta la T ya escrita y va al primer casillero vacío.
    gameState.selectWord(3);
    assert.equal(gameState.selectedRow, 1);
    assert.equal(gameState.selectedColumn, 4);
  });

  it('alterna la dirección al tocar de nuevo una intersección', async () => {
    const gameState = await createSampleGameState();
    gameState.selectWord(1);

    gameState.selectCell(0, 0);
    const directionAfterFirstClick = gameState.selectedDirection;
    gameState.selectCell(0, 0);

    assert.notEqual(gameState.selectedDirection, directionAfterFirstClick);
    assert.equal(gameState.getSelectedWord().id, directionAfterFirstClick === 'horizontal' ? 2 : 1);
  });

  it('ignora casilleros inexistentes', async () => {
    const gameState = await createSampleGameState();
    gameState.selectWord(1);
    assert.equal(gameState.selectCell(1, 1), false);
    assert.equal(gameState.selectedRow, 0);
  });

  it('nunca modifica la solución al escribir', async () => {
    const gameState = await createSampleGameState();
    gameState.selectWord(1);
    gameState.enterLetter('Z');

    assert.equal(gameState.board.solutionGrid[0][0], 'C');
    assert.equal(gameState.playerGrid[0][0], 'Z');
  });
});

/**
 * challengeLoader.js
 *
 * Carga desafíos diarios desde JSON, soporta formato simplificado (sin
 * coordenadas manuales ni boilerplate) y gestiona el índice de días pasados.
 */

const CHALLENGE_PREFIXES = ['./data/', './'];

async function fetchFirstAvailable(filenames) {
  for (const filename of filenames) {
    for (const prefix of CHALLENGE_PREFIXES) {
      try {
        const response = await fetch(`${prefix}${filename}`, { cache: 'no-cache' });
        if (response.ok) {
          return await response.json();
        }
      } catch {
        // Sigue probando con la siguiente ruta
      }
    }
  }
  return null;
}

function cleanAnswer(rawAnswer) {
  return String(rawAnswer ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, (diacritic, offset, str) => {
      // Conserva la Ñ pero quita tildes en vocales
      const prevChar = str[offset - 1]?.toUpperCase();
      return prevChar === 'N' && diacritic === '\u0303' ? diacritic : '';
    })
    .normalize('NFC')
    .toUpperCase()
    .replace(/[^A-ZÑ0-9]/g, '');
}

function normalizeDirection(rawDir) {
  const val = String(rawDir ?? '').toLowerCase().trim();
  if (val === 'h' || val === 'horizontal') return 'horizontal';
  if (val === 'v' || val === 'vertical') return 'vertical';
  return null;
}

/**
 * Genera automáticamente row, col y direction buscando intersecciones válidas
 * para los desafíos cargados en formato simplificado.
 */
function autoLayoutWords(words) {
  const sorted = [...words].sort((a, b) => b.answer.length - a.answer.length);
  const grid = new Map(); // "r,c" -> letter
  const placed = [];

  const key = (r, c) => `${r},${c}`;
  const hasCell = (r, c) => grid.has(key(r, c));
  const getCell = (r, c) => grid.get(key(r, c)) ?? null;

  function canPlace(wordStr, startRow, startCol, direction) {
    const dr = direction === 'vertical' ? 1 : 0;
    const dc = direction === 'horizontal' ? 1 : 0;

    // La celda inmediatamente anterior y posterior deben estar libres
    if (hasCell(startRow - dr, startCol - dc)) return -1;
    if (hasCell(startRow + dr * wordStr.length, startCol + dc * wordStr.length)) return -1;

    let intersections = 0;

    for (let i = 0; i < wordStr.length; i++) {
      const r = startRow + dr * i;
      const c = startCol + dc * i;
      const existing = getCell(r, c);

      if (existing !== null) {
        if (existing !== wordStr[i]) return -1;
        // Evita superponer dos palabras en la misma dirección
        const alongPrev = getCell(r - dr, c - dc);
        const alongNext = getCell(r + dr, c + dc);
        if (alongPrev !== null || alongNext !== null) return -1;
        intersections++;
      } else {
        // Los vecinos perpendiculares deben estar vacíos para no pegar palabras paralelas
        const perp1 = getCell(r + dc, c + dr);
        const perp2 = getCell(r - dc, c - dr);
        if (perp1 !== null || perp2 !== null) return -1;
      }
    }

    return intersections;
  }

  function commitWord(wordObj, startRow, startCol, direction) {
    const dr = direction === 'vertical' ? 1 : 0;
    const dc = direction === 'horizontal' ? 1 : 0;

    for (let i = 0; i < wordObj.answer.length; i++) {
      grid.set(key(startRow + dr * i, startCol + dc * i), wordObj.answer[i]);
    }
    placed.push({
      ...wordObj,
      row: startRow,
      col: startCol,
      direction,
    });
  }

  function getBoundsAfter(startRow, startCol, len, direction) {
    let minR = startRow;
    let maxR = startRow + (direction === 'vertical' ? len - 1 : 0);
    let minC = startCol;
    let maxC = startCol + (direction === 'horizontal' ? len - 1 : 0);

    for (const coordKey of grid.keys()) {
      const [r, c] = coordKey.split(',').map(Number);
      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
    return (maxR - minR + 1) * (maxC - minC + 1);
  }

  for (const wordObj of sorted) {
    if (placed.length === 0) {
      commitWord(wordObj, 0, 0, 'horizontal');
      continue;
    }

    let bestCandidate = null;

    for (const existingWord of placed) {
      const targetDir = existingWord.direction === 'horizontal' ? 'vertical' : 'horizontal';
      const eDr = existingWord.direction === 'vertical' ? 1 : 0;
      const eDc = existingWord.direction === 'horizontal' ? 1 : 0;
      const tDr = targetDir === 'vertical' ? 1 : 0;
      const tDc = targetDir === 'horizontal' ? 1 : 0;

      for (let ei = 0; ei < existingWord.answer.length; ei++) {
        const crossChar = existingWord.answer[ei];
        const crossR = existingWord.row + eDr * ei;
        const crossC = existingWord.col + eDc * ei;

        for (let wi = 0; wi < wordObj.answer.length; wi++) {
          if (wordObj.answer[wi] !== crossChar) continue;

          const startRow = crossR - tDr * wi;
          const startCol = crossC - tDc * wi;
          const intersections = canPlace(wordObj.answer, startRow, startCol, targetDir);

          if (intersections > 0) {
            const area = getBoundsAfter(startRow, startCol, wordObj.answer.length, targetDir);
            const score = intersections * 200 - area;
            if (!bestCandidate || score > bestCandidate.score) {
              bestCandidate = { startRow, startCol, targetDir, score };
            }
          }
        }
      }
    }

    if (bestCandidate) {
      commitWord(wordObj, bestCandidate.startRow, bestCandidate.startCol, bestCandidate.targetDir);
    } else {
      // Respaldo si una palabra no comparte ninguna letra con el resto
      let maxRow = 0;
      for (const coordKey of grid.keys()) {
        const r = Number(coordKey.split(',')[0]);
        if (r > maxRow) maxRow = r;
      }
      commitWord(wordObj, maxRow + 2, 0, 'horizontal');
    }
  }

  // Normaliza coordenadas para que la grilla arranque en (0, 0)
  let minRow = Infinity;
  let minCol = Infinity;
  for (const w of placed) {
    if (w.row < minRow) minRow = w.row;
    if (w.col < minCol) minCol = w.col;
  }

  return placed
    .map((w) => ({
      ...w,
      row: w.row - minRow,
      col: w.col - minCol,
    }))
    .sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col))
    .map((w, index) => ({ ...w, id: index + 1 }));
}

function normalizeChallenge(rawData, fallbackDate) {
  if (!rawData || !Array.isArray(rawData.words) || rawData.words.length === 0) {
    throw new Error('El archivo del desafío no contiene palabras válidas.');
  }

  const date = rawData.date ?? fallbackDate;
  const normalizedWords = rawData.words.map((w, index) => {
    const answer = cleanAnswer(w.answer ?? w.respuesta);
    const solutionLabel = w.solutionLabel ?? w.artista ?? w.answer ?? answer;
    const songTitle = w.song ?? w.cancion ?? '';
    const defaultQuery = songTitle ? `${solutionLabel} ${songTitle}` : solutionLabel;

    let audio = { query: defaultQuery };
    if (typeof w.audio === 'string') {
      audio = { query: w.audio };
    } else if (w.audio && typeof w.audio === 'object') {
      audio = {
        ...w.audio,
        query: w.audio.query ?? defaultQuery,
      };
    }

    const posArray = Array.isArray(w.pos) ? w.pos : null;
    const row = w.row ?? posArray?.[0] ?? null;
    const col = w.col ?? posArray?.[1] ?? null;
    const direction = normalizeDirection(w.direction ?? w.dir);

    return {
      id: w.id ?? index + 1,
      direction,
      row,
      col,
      answer,
      type: w.type ?? w.tipo ?? 'artist',
      hint: w.hint ?? w.pista ?? 'Sin descripción',
      solutionLabel,
      audio,
    };
  });

  const needsAutoLayout = normalizedWords.some(
    (w) => w.row === null || w.col === null || w.direction === null,
  );

  const finalWords = needsAutoLayout ? autoLayoutWords(normalizedWords) : normalizedWords;

  return {
    schemaVersion: rawData.schemaVersion ?? 1,
    id: rawData.id ?? date,
    date,
    title: rawData.title ?? `Desafío ${date}`,
    words: finalWords,
  };
}

/**
 * Devuelve la lista de desafíos disponibles ordenada del más reciente al más antiguo.
 */
export async function loadAvailableChallenges() {
  const rawList = await fetchFirstAvailable(['challenges.json', 'index.json']);
  if (!Array.isArray(rawList) || rawList.length === 0) {
    return [{ date: '2026-11-24', title: 'Desafío #001' }];
  }

  return rawList
    .map((entry) =>
      typeof entry === 'string'
        ? { date: entry, title: `Desafío ${entry}` }
        : { date: entry.date, title: entry.title ?? `Desafío ${entry.date}` },
    )
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function loadChallengeByDate(date) {
  const rawData = await fetchFirstAvailable([`${date}.json`]);
  if (!rawData) {
    throw new Error(`No se encontró el archivo para la fecha ${date}.json`);
  }
  return normalizeChallenge(rawData, date);
}
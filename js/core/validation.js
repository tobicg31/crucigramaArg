/**
 * validation.js
 *
 * Normalización de texto del juego. Lógica pura: no accede al DOM.
 *
 * Reglas (especificación, sección 7):
 *  - No distingue mayúsculas de minúsculas.
 *  - Ignora tildes y diéresis (Á -> A, Ü -> U).
 *  - Ignora espacios y cualquier carácter que no sea una letra.
 *  - La Ñ se conserva como una letra distinta de la N.
 *
 * En la Etapa 2 se añadirá aquí la comprobación de palabras completas.
 */

// Carácter del área de uso privado de Unicode. Protege la Ñ mientras se
// eliminan las marcas diacríticas (la tilde de la Ñ es una marca más).
const ENIE_PLACEHOLDER = '\uE000';

const CANONICAL_ANSWER_PATTERN = /^[A-ZÑ0-9]$/;

/**
 * Convierte cualquier texto a su forma canónica: mayúsculas, sin tildes,
 * sin espacios ni signos, conservando la Ñ.
 *
 * Ejemplos:
 *   "Canción de Álvaro" -> "CANCIONDEALVARO"
 *   "Muñeca"            -> "MUÑECA"
 *   "pingüino"          -> "PINGUINO"
 */
export function normalizeAnswer(rawText) {
  // NFC primero: une una "n" + tilde combinante en una Ñ de un solo carácter.
  const upperCaseText = String(rawText).normalize('NFC').toLocaleUpperCase('es');
  const textWithProtectedEnie = upperCaseText.replaceAll('Ñ', ENIE_PLACEHOLDER);
  const textWithoutDiacritics = textWithProtectedEnie
    .normalize('NFD')
    .replace(/\p{M}/gu, '');

  return textWithoutDiacritics
    .replaceAll(ENIE_PLACEHOLDER, 'Ñ')
    .replace(/[^A-ZÑ0-9]/g, '');
}

/**
 * Indica si una respuesta ya está escrita en forma canónica.
 * Los desafíos (JSON) deben guardar sus respuestas de esta manera.
 */
export function isCanonicalAnswer(answer) {
  return typeof answer === 'string' && CANONICAL_ANSWER_PATTERN.test(answer);
}

/**
 * Convierte un carácter escrito por el jugador en una letra válida del
 * tablero, o devuelve null si el carácter no es una letra utilizable.
 *
 * Ejemplos:
 *   "a" -> "A"     "á" -> "A"     "ñ" -> "Ñ"
 *   "1" -> null    " " -> null    "Enter" -> null    "F1" -> null
 */
export function normalizeTypedLetter(typedCharacter) {
  // Se exige exactamente un carácter: evita que nombres de tecla como "F1"
  // o "Enter" se confundan con letras después de normalizar.
  if (Array.from(String(typedCharacter)).length !== 1) {
    return null;
  }

  const normalizedLetter = normalizeAnswer(typedCharacter);
  return normalizedLetter.length === 1 ? normalizedLetter : null;
}

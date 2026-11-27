# CRUZA

Crucigrama musical diario con música argentina. Aplicación web estática: HTML, CSS, Bootstrap y JavaScript puro.

**Estado: Etapa 1** (estructura, tablero dinámico, selección de palabras e ingreso de letras).

## Cómo ejecutarlo

La aplicación usa módulos ES y `fetch`, por lo que **no funciona abriendo `index.html` con doble clic** (`file://`). Hace falta un servidor local, desde la carpeta del proyecto:

```
python -m http.server 8000
```

y abrir <http://localhost:8000>. También sirve la extensión Live Server de VS Code.

## Pruebas del núcleo

Requieren Node 20 o superior. No hay que instalar nada:

```
node --test
```

## Estructura

```
CRUZA/
├── index.html
├── css/        style.css (tema y layout), board.css (tablero)
├── js/
│   ├── main.js              arranque y conexión entre estado y vistas
│   ├── core/                lógica pura, sin DOM
│   │   ├── boardBuilder.js  dimensiones, intersecciones, numeración, validaciones
│   │   ├── validation.js    normalización de texto (Ñ conservada)
│   │   └── gameState.js     estado del jugador, selección, ingreso de letras
│   ├── services/
│   │   └── challengeLoader.js  carga y verificación del JSON
│   └── ui/
│       ├── boardView.js     dibujo del tablero y captura de teclado
│       └── cluesView.js     panel de pistas
├── data/challenges/         un JSON por día: AAAA-MM-DD.json
├── assets/                  img/ y audio/
└── tests/
```

## Cómo crear un desafío

1. Crear `data/challenges/AAAA-MM-DD.json` siguiendo el formato de `2026-11-24.json`.
2. Cada palabra necesita `id` (único), `direction` (`horizontal` o `vertical`), `row`, `col` (0-indexados) y `answer`.
3. `answer` va en mayúsculas, sin espacios, tildes ni signos (la Ñ está permitida). Ejemplo: `SODASTEREO`.
4. Las posiciones las define el autor; el tablero, su tamaño y la numeración se calculan solos.
5. Si dos palabras no coinciden en una intersección, o quedan pegadas formando una palabra no declarada, la página muestra un error indicando las coordenadas (las letras solo aparecen en la consola).

### Respuestas ofuscadas (opcional)

En lugar de `"answer": "CERATI"` se puede usar `"answerEncoded"` con la respuesta en Base64 (UTF-8). Evita ver la respuesta a simple vista en el JSON, pero **no es seguridad real**: cualquiera puede decodificarla. Ejemplo en la consola del navegador:

```js
btoa(String.fromCharCode(...new TextEncoder().encode('CERATI')))
```

## Audio y derechos

Los fragmentos de audio (Etapa 3) deben ser propios o contar con autorización. Cada palabra tiene un campo `audio.credit` para dejar registrada la fuente y la licencia. Los nombres de archivo de audio no deben revelar la respuesta (por ejemplo, `c001-w1.mp3`).

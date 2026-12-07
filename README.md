# Ajedrez · Análisis (PWA offline)

Tablero para jugar con los dos colores. Cada jugada se clasifica al estilo de chess.com (libro, genial, gran jugada, mejor, excelente, buena, imprecisión, error, omisión, error grave) con **Stockfish 18 corriendo en el teléfono**. Funciona sin internet.

**App:** https://lowis7277.github.io/ajedrez/ — se publica desde la rama `gh-pages`, que se copia sola desde `main` en cada push. (en el celu: menú del navegador → "Agregar a pantalla de inicio" / "Instalar app").

## Cómo clasifica
- Analiza cada posición con Stockfish (MultiPV 2). En modo *Automático* (por defecto) la profundidad se ajusta sola a la velocidad del teléfono (entre 10 y 18) para que cada jugada tarde ~1-2 s; en *Ajustes* se puede fijar a mano.
- Convierte la evaluación en probabilidad de ganar: `win% = 50 + 50·(2/(1+e^(−0.00368·cp)) − 1)`.
- La pérdida es `win%(mejor jugada) − win%(jugada hecha)`: ≤2 excelente, ≤5 buena, ≤10 imprecisión, ≤20 error, >20 error grave.
- **Libro:** la posición está en el libro ECO (3.400 líneas, con nombre de la apertura).
- **Genial:** sacrificio de material que es (casi) la mejor jugada y no deja peor.
- **Gran jugada:** la única buena: la segunda mejor jugada pierde ≥10 puntos de win%.
- **Omisión:** el rival acaba de cometer un error y no lo aprovechás.
- **Precisión:** `103.17·e^(−0.0435·pérdida) − 3.17` promediada por jugador.

## Créditos y licencias
- Motor: [Stockfish.js 18](https://github.com/nmrugg/stockfish.js) (GPLv3, ver `engine/LICENSE-stockfish.txt`).
- Reglas: [chess.js](https://github.com/jhlywa/chess.js) (BSD-2, `lib/LICENSE`).
- Piezas: set *cburnett* de Colin M.L. Burnett (CC BY-SA 3.0), vía lichess.
- Aperturas: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).

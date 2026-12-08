# Ajedrez · Análisis (PWA offline)

Tablero para jugar con los dos colores. Cada jugada se clasifica al estilo de chess.com (libro, genial, gran jugada, mejor, excelente, buena, imprecisión, error, omisión, error grave) con **Stockfish 18 corriendo en el teléfono**. Funciona sin internet.

**App:** https://lowis7277.github.io/ajedrez/ — se publica desde la rama `gh-pages`, que se copia sola desde `main` en cada push. (en el celu: menú del navegador → "Agregar a pantalla de inicio" / "Instalar app").

## Qué tiene
- **Revisión de partida**: resumen del entrenador, precisión de cada jugador, nivel estimado, gráfico de evaluación, momentos clave, conteo de jugadas por clasificación y nota por fase (apertura, medio juego, final).
- **Importar de chess.com**: escribí tu usuario (lista tus últimas partidas), pegá el link de una partida o el PGN, o usá "Compartir" desde la app de chess.com (con la app instalada en Android). Solo esto necesita internet.
- **Posición desde una captura**: sacale captura al tablero en chess.com y elegila, pegala (Ctrl+V) o compartila a la app. Reconoce la posición sin internet, te deja corregirla y aprende cómo se ven tus piezas para acertar más la próxima.
- **Qué significa cada cosa**: tocá el símbolo de una jugada para ver qué significa y cuánto bajó tu probabilidad de ganar; también la precisión, el nivel estimado y las fases. La mejor línea del motor explica cada jugada.
- **Versión para PC**: tablero y panel lado a lado, con atajos de teclado (← → Inicio Fin, `f` para girar).
- **Análisis de cada jugada** con explicación en castellano (sin internet): piezas colgadas, mates, ataques dobles, material ganado o perdido, desarrollo, enroque…
- **Reintentar**: después de un error volvés a esa posición y buscás vos la mejor jugada.
- **Ver la línea del motor** paso a paso, con flechas.
- **Jugar contra la compu** en 8 niveles (menú ⋮ → Jugar contra la compu).
- **Variantes**: jugar otra cosa desde una jugada anterior sin perder la partida.
- **Editor de posición** para armar cualquier posición.
- **Partidas guardadas** (historial) y PGN.
- **Entrenador de aperturas**: cada apertura tiene su página con la idea, los planes para cada color, una trampa a evitar y todas las variantes para elegir. Lecciones (te muestra la línea y después la jugás sin ayuda), repetición espaciada, repertorio propio para enfocar el repaso diario y racha de días.
- **Instalable** y 100% offline.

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

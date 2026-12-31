# Análisis de progresiones de referencia

Estas progresiones las eligió Matías de oído. Sirven como referencia para calibrar
`js/harmony.js`: lo que el motor proponga debería poder explicarse con este vocabulario.

---

## Referencia 1 — «Prueba 1» (Do mayor, 96 BPM, 10 compases)

| # | Acorde | Romano | Función |
|---|---|---|---|
| 1 | C | I | tónica |
| 2 | Cmaj7 | Imaj7 | tónica con color |
| 3 | Fmaj7 | IVmaj7 | subdominante |
| 4 | Dm7 | ii7 | subdominante |
| 5 | Fmaj7 | IVmaj7 | subdominante |
| 6 | Em7 | iii7 | tónica suave |
| 7 | C | I | tónica |
| 8 | A♭ | ♭VI | préstamo del modo paralelo |
| 9 | B♭ | ♭VII | préstamo del modo paralelo |
| 10 | Am7 | vi7 | relativa menor |

### Por qué suena así (sensación → causa)

**«Los 4 primeros son amables y relajados.»**
Todo es diatónico y no hay ningún dominante (G7). Sin dominante no hay sensible
(la nota B que empuja a C), así que nada «tira»: la música se mece en la familia
tónica–subdominante. Además la conducción de voces es casi perfecta: Fmaj7 → Dm7
comparte tres notas (F, A, C) y la cuarta baja un semitono (E → D).

**«5 y 6 son más relajadas todavía.»**
IV → iii es un descenso por grados conjuntos (F→E, A→G, C→B). Es el movimiento
más suave que existe: cada voz baja un escalón. No hay salto ni tensión.

**«El 7 vuelve a la raíz para preparar un final optimista.»**
Volver a I después de IV–iii deja la armonía «quieta»: es el punto de partida para
que el final sorprenda. Además 8 y 9 vienen después, así que el I del compás 7
funciona como **preparación**, no como llegada.

**«El final es optimista y entusiasta.»**
A♭ y B♭ son dos acordes **mayores prestados del modo paralelo** (Do menor). Suben
por tonos enteros (A♭ → B♭) y se tocan solo medio compás cada uno: es la cadencia
épica que se escucha en bandas sonoras y en el rock (♭VI–♭VII–I). Los acordes
mayores grandes y ascendentes producen esa sensación de «levantar vuelo».

**«El 10 parece la raíz pero termina hacia arriba.»**
Es **Am7, la relativa menor de Do**. Comparte dos notas con Do mayor (Do y Mi) y
está armada más aguda (La3–Do4–Mi4–Sol4). Por eso suena a «casa», pero con el
color menor y más arriba. Además, después de ♭VII el bajo cae un semitono
(B♭ → A) y las voces descienden: es una **resolución engañosa** que evita cerrar
en la tónica y deja la sensación abierta.

### Detalle llamativo

La progresión **nunca usa el dominante**. Toda la tensión viene del cromatismo
(A♭, B♭) y no de la dominante. Eso explica que el final no sea «concluyente» sino
«esperanzado»: no hay cadencia V–I, hay una cadencia modal seguida de una
resolución engañosa.

### Receta reutilizable

```
I – Imaj7 – IVmaj7 – ii7 – IVmaj7 – iii7 – I – ♭VI – ♭VII – vi7
```

Podría etiquetarse en la app como **«cierre épico con final abierto»**.

---

## Referencia 2 — «Prueba 2» (Si mayor, 120 BPM, 21 compases)

| # | Acorde | Romano | Nota |
|---|---|---|---|
| 1 | Bsus2 | Isus2 | sin tercera: ni mayor ni menor |
| 2 | F♯/A♯ | V/3a inv. | la sensible (La♯) en el bajo |
| 3 | C♯sus4/G♯ | iisus4 | suspendido |
| 4 | G♯7 (sin 5ª) | V7/V | dominante que no resuelve |
| 5–8 | (repetición de 1–4) | | |
| 9 | Emaj7 | IVmaj7 | primer acorde mayor estable |
| 10 | F♯7 | V7 | dominante real |
| 11 | Bmaj7 | Imaj7 | llegada a la tónica |
| 12 | G♯m7 | vi7 | |
| 13 | Emaj7 | IVmaj7 | |
| 14 | F♯7 | V7 | |
| 15 | Em | **iv** | subdominante menor prestada |
| 16 | D♯m7 | iii7 | |
| 17 | F♯7/E | V7/3a inv. | séptima en el bajo |
| 18–19 | Bsus4 (½ + ½) | Isus4 | 1 compás |
| 20–21 | B (½ + ½) | I | resolución por suspensión |

### Sensación → causa

**«Comienza expectante.»**
Los primeros acordes **no tienen tercera**: Bsus2 y los sus4 no son mayores ni menores.
El oído no puede decidir el modo, y esa ambigüedad es la definición de expectativa.
Además hay dos dominantes (F♯/A♯ y G♯7) que **no resuelven**: la progresión empuja y
no llega. El bloque se repite dos veces para instalar esa tensión.

**«El 9 cambia a alegre y optimista.»**
Emaj7 es el **IVmaj7**: el primer acorde claramente mayor y estable de toda la
secuencia. La séptima mayor (Re♯) agrega brillo sin oscurecer. Después de tanta
suspensión, un IV mayor suena a sol.

**«El 11 es delicado, con notas sofisticadas y alegres.»**
Es **Bmaj7**, la tónica, pero con séptima mayor y en registro agudo
(Si3–Re♯4–Fa♯4–La♯4). No es un acorde de cierre «duro»: es la llegada *con color*.
Y llega después de F♯7, así que el oído siente el reposo: IV–V7–Imaj7 es una
cadencia de manual.

**«El 15 da una vuelta inesperada: serio y sofisticado.»**
Es **Em = iv**, el subdominante **menor prestado** (Do menor en una tonalidad mayor).
Es el giro más reconocible de la música tonal: el mismo grado que era mayor pasa a
menor y todo se vuelve serio de golpe. Está en miles de canciones pop y en toda la
música clásica.

**«El 17 prepara un final aplomado.»**
Es **F♯7/E**: el dominante con la **séptima en el bajo** (tercera inversión).
El oído espera la tónica con máxima fuerza, y el bajo Mi → Re♯ funciona como una
**suspensión 4–3**. Suena «aplomado» porque es el gesto cadencial clásico.

**«El 21 recuerda a la música clásica académica.»**
El final es **Bsus4 → B**: el Mi (cuarta) baja a Re♯ (tercera) sobre el mismo bajo.
Es una **resolución por suspensión**, el recurso cadencial más antiguo de la música
occidental, y el que da esa sensación de «final de tratado».

### Detalle llamativo

La secuencia **no declara la tonalidad hasta el compás 9**. Durante 8 compases es
modal y ambigua; recién con IV–V7–Imaj7 dice «esto es Si mayor». Ese contraste es
lo que hace que el compás 9 se sienta como un amanecer.

### Recetas reutilizables

```
Expectativa modal:  Isus2 – V/3a – iisus4 – V7/V  (repetido, sin resolver)
Giro al iv:         IVmaj7 – V7 – Imaj7 – vi7 – IVmaj7 – V7 – iv
Final por suspensión: V7/7ª en bajo – Isus4 – I
```

---

## Referencia 3 — «Prueba 3» (Si mayor, 96 BPM, 26 compases, con secciones)

| Sección | Compases | Progresión | Romano |
|---|---|---|---|
| 1 | 1–4 | C♯m7 – D♯m7 – Emaj7 – D♯7 | ii7 – iii7 – IVmaj7 – V7/vi |
| 2 | 5–8 | Emaj7 – F♯7 – G♯m7 – Bmaj7 | IV – V7 – vi7 – Imaj7 |
| 3 | 9–12 | Emaj7 – F♯7 – G♯m7 – C♯m7 | IV – V7 – vi7 – ii7 |
| 4 | 13–16 | Bmaj7 – B/F♯ – D♯m7(no5) – B/D♯ | I – I/5 – iii – I/3 |
| 5 | 17–20 | (igual a la 4) | |
| 6 | 21–24 | (igual, compases de 2) | |
| — | 25–26 | C♯m7(no5) – B/D♯ | ii7 – I/3 |

### Lo que define esta pieza

**Ninguna cadencia V–I.** El único dominante real (F♯7) resuelve siempre en **vi**
(G♯m7), no en la tónica. Es una **resolución engañosa** sistemática: la música
promete llegar y se desvía. Coherente con las referencias 1 y 2.

**Pedal en Si.** Las secciones 4 y 5 no cambian de centro: I – I/5 – iii – I/3.
El bajo se queda en Si y lo que se mueve son las inversiones. Eso produce la
sensación de «aplomo»: nada se va, todo gira sobre el mismo eje.

**Final en primera inversión (B/D♯).** La pieza termina con la tercera en el bajo,
no con la fundamental. Es un final **abierto**: suena a que podría seguir.

**Acordes sin quinta.** D♯m7(no5) y C♯m7(no5) aparecen como notas sueltas que la
app no nombra. La quinta es prescindible; el color lo dan la tercera y la séptima.

### Perfil de gusto que se repite (3 de 3)

- resoluciones engañosas (V → vi)
- inversiones y pedal en lugar de cadencias
- suspensiones y acordes sin tercera
- giros cromáticos suaves (iv, ♭VI, ♭VII)
- finales abiertos

---

## Referencia 4 — «Prueba 4» (Si mayor, 150 BPM, 19 compases)

| Sección | Progresión | Romano |
|---|---|---|
| 1 y 2 | F♯7/E – D♯m7♭5 – F♯/A♯ – D♯m7♭5 | V7/7ª en bajo – iii m7♭5 – V/3ª – iii m7♭5 |
| 3 y 4 | E – D♯m7 – B – Bsus4 | IV – iii7 – I – Isus4 |
| 5 | E – D♯m7 – B/F♯ | IV – iii7 – I/5 |

### Lo que la define

**Dos bloques opuestos.** El primero es pura tensión sobre el área del dominante
(F♯), con el **bajo cromático** Mi → Re♯ → La♯ → Re♯. El segundo es un descenso
suave IV – iii – I que termina en **sus4 y vuelve a empezar**: la suspensión nunca
resuelve, la frase queda flotando.

**Bajo que nunca se queda quieto.** F♯7/E, F♯/A♯ y el cierre en B/F♯: tres
inversiones distintas. La fundamental casi no aparece en el bajo.

**Final abierto.** Termina en **B/F♯ (I en segunda inversión)**, igual que las
otras tres referencias.

**Acorde de color poco común.** D♯m7♭5 (semidisminuido sobre el tercer grado) es
un recurso de jazz que aporta ambigüedad sin salirse de la tonalidad.

### Confirma el perfil

Cuarta de cuatro: inversiones, pedal, suspensiones, acordes de color y final
abierto. Ninguna cadencia V–I clásica.


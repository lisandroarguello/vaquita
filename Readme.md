# Vaquita

> Hacer una vaquita entre amigos es facil. Cerrarla no.

## Indice

0. [Ficha del proyecto](#0-ficha-del-proyecto)
1. [El problema](#1-el-problema)
2. [Que hace el usuario y que le devuelve el sistema](#2-que-hace-el-usuario-y-que-le-devuelve-el-sistema)
3. [El desafio tecnico interesante](#3-el-desafio-tecnico-interesante)
4. [Funcionalidades del MVP (historias de usuario)](#4-funcionalidades-del-mvp-historias-de-usuario)
5. [Arquitectura](#5-arquitectura)
6. [Modelo de datos](#6-modelo-de-datos)
7. [Especificacion de la API](#7-especificacion-de-la-api)
8. [Decisiones de alcance y riesgo](#8-decisiones-de-alcance-y-riesgo)
9. [Stack tecnico](#9-stack-tecnico)
10. [Tickets de trabajo](#10-tickets-de-trabajo)
11. [Como correr el proyecto](#11-como-correr-el-proyecto)

<details>
<summary>Equivalencia con la plantilla oficial del curso</summary>

Este documento usa una numeracion propia porque el orden sigue el razonamiento
del proyecto. La correspondencia con la plantilla `AI4Devs-finalproject` es:

| Plantilla oficial | Aqui |
|---|---|
| 0. Ficha del proyecto | 0 |
| 1.1 Objetivo | 1 |
| 1.2 Caracteristicas y funcionalidades | 2 y 4 |
| 1.3 Diseño y experiencia de usuario | 2.1 |
| 1.4 Instrucciones de instalacion | 11 |
| 2.1 Diagrama de arquitectura | 5.1 |
| 2.2 Descripcion de componentes | 5.1 y 5.2 |
| 2.3 Estructura de ficheros | 5.4 |
| 2.4 Infraestructura y despliegue | 5.5 |
| 2.5 Seguridad | 5.6 |
| 2.6 Tests | 5.7 |
| 3. Modelo de datos | 6 |
| 4. Especificacion de la API | 7 |
| 5. Historias de usuario | 4 |
| 6. Tickets de trabajo | 10 |
| 7. Pull requests | no aplica — ver nota |

**Sobre la seccion 7 de la plantilla (Pull Requests):** la Leccion 1 del Proyecto
Final, que se declara fuente de verdad de las reglas, dice que la entrega es rama
+ Typeform y que no hay que abrir ningun Pull Request. Por eso este documento no
tiene esa seccion.

</details>

---

## 0. Ficha del proyecto

| | |
|---|---|
| **0.1 Nombre completo del alumno** | Lisandro Arguello |
| **0.2 Nombre del proyecto** | Vaquita |
| **0.3 Descripcion breve** | Gastos compartidos entre grupos chicos. Dado el saldo neto de cada integrante, calcula el conjunto minimo de transferencias que deja a todos en cero. No mueve dinero: emite instrucciones de pago. |
| **0.4 URL del proyecto** | **https://vaquita-production.up.railway.app** — servicio unico en Railway (imagen del `Dockerfile` de la raiz), base en Neon. Credenciales de prueba en la seccion 11. |
| **0.5 URL del repositorio** | https://github.com/lisandroarguello/vaquita — publico |
| **Programa** | LIDR AI4Devs — cohorte 2026/08 |
| **Entrega** | Final |
| **Rama de esta entrega** | `final-project-la` (el formato que pide la Leccion 1). La rama `finalproject-la` tiene exactamente el mismo contenido: es la que quedo conectada a Railway y de la que sale el deploy |
| **Dominio** | Fintech / gastos compartidos |

---

## 1. El problema

Un grupo de seis personas se va cinco dias a la costa. Uno pone el alquiler, otra
la nafta, otro el super del primer dia, alguien mas paga tres cenas con la tarjeta
y despues hay dos transferencias sueltas "a cuenta" que nadie anota.

Al volver, alguien abre una planilla. Esa planilla tiene tres problemas:

1. **Cargar los gastos es tedioso.** Cada gasto es un mensaje de WhatsApp, una foto
   de un ticket o una notificacion del banco. Transcribirlos a mano es el motivo
   real por el que la planilla queda a medias.
2. **Las divisiones no son iguales.** El alquiler se divide entre seis, pero la
   cena del jueves fueron cuatro, y la nafta la pagan solo los que viajaron en auto.
3. **El cierre genera mas transferencias de las necesarias.** Seis personas con
   saldos cruzados producen, hechas una por una, hasta quince transferencias.
   El minimo real casi siempre son tres o cuatro.

El tercer punto es el que hace que la vaquita no se cierre nunca. No es un problema
de contabilidad: es un problema de friccion. Cada transferencia es un alias que
alguien tiene que pedir, copiar y pegar.

### A quien le sirve

Grupos chicos y temporales que comparten gastos sin una relacion contable formal:
viajes, alquileres compartidos, asados recurrentes, regalos grupales. Entre 3 y 15
personas. En Argentina y la region, donde el instrumento de cierre es la
transferencia por alias o CVU, no un pago intragrupal dentro de una app.

### Que NO es

Vaquita **no mueve dinero**. No es un PSP, no tiene cuenta de dinero electronico,
no toma custodia de fondos. Emite instrucciones de pago — "Ana le transfiere
$18.400 a Javier, alias `javier.mp`" — y registra cuando alguien las marca como
hechas. Esa decision es deliberada y esta justificada en la seccion 8.

### Que todavia no hace

Los gastos se pueden cargar **a mano o pegando el mensaje del banco o la foto
del ticket**: la ingesta automatica se construyo entre el 3 y el 9 de diciembre
y esta funcionando en el deploy (HU-3, y el detalle en 10.1). Lo que el modelo
lee es siempre un **borrador que se revisa**, nunca un gasto cargado solo.

Lo que no hay: invitaciones por enlace —a un grupo se suma gente por mail—, ni
pantalla para editar o anular un gasto, aunque las dos cosas existen en la API.

---

## 2. Que hace el usuario y que le devuelve el sistema

**El usuario crea un grupo, suma a los demas por mail y carga los gastos a
mano**: monto, descripcion, quien
pago y como se reparte, en cualquiera de los tres modos —partes iguales, montos
exactos o porcentajes—. El formulario hace la cuenta en vivo: mientras se
escribe, dice cuanto falta o cuanto sobra para que el reparto cierre.

**El sistema le devuelve, en todo momento:**

- El saldo neto de cada integrante: cuanto puso de mas o de menos.
- **El plan de cierre**: la lista minima de transferencias que deja a todos en cero,
  cada una con el alias de destino listo para copiar.
- El historial auditable de cada gasto, con quien lo cargo y como se dividio.
  **Por API** (`GET /groups/{id}/expenses`, anulados incluidos): la pantalla del
  grupo muestra los saldos y los integrantes, no el listado de gastos.

**El momento que define el producto** es la pantalla de cierre: cinco dias de
gastos cruzados se convierten en tres transferencias concretas, con alias y monto,
y el contador que dice cuantas se ahorraron.

---

### 2.1 Diseño y experiencia de usuario

> Plantilla oficial 1.3. Las capturas de abajo **las saca el recorrido completo
> mientras corre** (`e2e/tests/recorrido.spec.ts`): son la aplicacion de verdad
> en el momento en que el test pasa por esa pantalla, no un montaje. El video del
> recorrido sale de la misma corrida y queda como artefacto del CI.

Siete pantallas, y ninguna mas:

1. **Entrar** y **Registro**. Un solo mensaje para "mail que no existe" y
   "contraseña mal": el backend no los distingue a proposito, y la pantalla no
   puede ser mas precisa que el contrato sin filtrar que la cuenta existe.
2. **Tus grupos**, con el saldo de cada uno, y el alta de grupo. Los tres estados
   —carga, vacio y error— son tres mensajes distintos.
3. **El grupo**, con los saldos de cada integrante. El signo va en palabras —"te
   deben", "debes", "estas en cero"— y no solo en el color. Si sos administrador,
   desde aca sumas gente por mail.
4. **Cargar un gasto**, con los tres modos de division y la cuenta en vivo. Si
   el grupo ya tiene historia, ofrece —sin aplicarlo— el reparto que viene
   usando para esa clase de gasto, diciendo en cuantos gastos se basa (ING-5).
5. **Pegar un mensaje o una foto**: el banco, la billetera o el ticket entran
   por ahi, y lo que el modelo leyo se revisa **antes** de volverse un gasto.
   Lo que vino con confianza baja no se puede dar por bueno sin confirmarlo.
6. **El cierre**: el plan minimo de transferencias, cada una con el alias de
   cobro listo para copiar, el contador de las que se ahorran y el boton para
   marcarlas como hechas.

| | |
|---|---|
| ![Tus grupos, vacio](docs/capturas/01-tus-grupos-vacio.png) | ![El grupo con dos integrantes](docs/capturas/02-grupo-con-dos-integrantes.png) |
| **Tus grupos**, recien creada la cuenta. "No tenes grupos" es un mensaje distinto de "no pudimos traerlos". | **El grupo**, despues de sumar a Bruno por mail. El formulario de alta solo lo ve un administrador. |
| ![Un gasto con montos exactos](docs/capturas/03-gasto-con-montos-exactos.png) | ![Los saldos del grupo](docs/capturas/04-saldos-del-grupo.png) |
| **Cargar un gasto** con montos exactos, y la cuenta en vivo diciendo que el reparto cierra. | **Los saldos**: el signo en palabras, y el monto en valor absoluto. |
| ![El plan de cierre](docs/capturas/05-plan-de-cierre.png) | ![El grupo saldado](docs/capturas/06-grupo-saldado.png) |
| **El cierre**: una transferencia donde el plan a mano haria dos, con el alias listo para copiar. | Marcada como hecha, **no queda nada que transferir**. |

La decision de experiencia que ordena el resto: **cargar un gasto tiene que
costar menos que no cargarlo.** Si cargar es friccion, el grupo abandona a los
tres dias y el cierre no tiene datos que cerrar. De ahi que el formulario traiga
los valores por defecto donde cae el caso comun —quien carga es quien pago, la
fecha es hoy, el reparto arranca en partes iguales— y que la cuenta del reparto
se vea mientras se escribe en vez de aparecer recien al enviar.

**Las pantallas ya estan estiladas**, con una hoja propia de CSS plano
(`frontend/src/estilos.css`) y no con Tailwind, que el stack habia elegido: el
motivo esta en la seccion 9 y escrito tambien en la cabecera de ese archivo.

**Lo que no esta, y se nota:** no hay pantalla para editar o anular un gasto, ni
para ver el listado de gastos: las dos cosas existen en la API.

## 3. El desafio tecnico interesante

Este no es un CRUD con un formulario de gastos. Hay dos nucleos no triviales.

### 3.1 Minimizacion de transferencias

Dado el saldo neto de cada integrante, hay que encontrar el conjunto **mas chico**
de transferencias que lleva a todos a cero.

Formalmente es una variante del problema de *cash flow minimization*, y el caso
general es NP-duro (se reduce a particion de conjuntos). Pero el tamaño real del
problema es chico — grupos de hasta 15 personas — asi que la estrategia es:

1. **Exacto para n <= 12**: busqueda de subconjuntos que suman cero, resueltos
   independientemente. Cada grupo de k personas que suma cero se cierra con k-1
   transferencias, y la union de esos grupos es optima.
2. **Greedy para n > 12**: emparejar iterativamente el mayor acreedor con el mayor
   deudor. Garantiza a lo sumo n-1 transferencias — nunca peor que el naive, que
   puede dar hasta n(n-1)/2.

El algoritmo se implementa **puro, sin acceso a base de datos**, recibiendo un
vector de saldos y devolviendo un vector de transferencias. Eso lo hace trivial
de testear y es donde va a concentrarse la bateria de tests unitarios.

**Invariante que se verifica en cada ejecucion**: la suma de los saldos de entrada
es cero (con tolerancia de redondeo), y aplicar las transferencias propuestas deja
todos los saldos en cero. Si no se cumple, el sistema no muestra un plan: muestra
un error. Un plan de cierre equivocado es peor que ningun plan.

### 3.2 Aritmetica de dinero y el centavo que sobra

$100 entre 3 personas no son tres pagos de $33,33. Son $33,34 + $33,33 + $33,33.
Ese centavo tiene que ir a algun lado, y tiene que ir **siempre al mismo lado** o
los saldos no cierran.

Decisiones:

- Todo monto se almacena como **entero en centavos** (`BIGINT`). Nunca punto flotante.
- El reparto de un gasto distribuye el resto de la division entera de forma
  determinista: los primeros `resto` participantes, ordenados por su id, reciben
  un centavo extra.
- **Invariante**: la suma de las partes de un gasto es exactamente igual al monto
  del gasto. Se verifica en el dominio, antes de persistir.

### 3.3 El tercer nucleo: la ingesta

La extraccion de un gasto desde un texto pegado o la foto de un ticket, con un
LLM. **El modulo esta construido, testeado y andando en el deploy; lo que no se
puede verificar de una vez y para siempre es el modelo**, porque lo que acierta
hoy puede fallar manana. La distincion no es un tecnicismo, asi que va completa:

`app/ingesta/` es una tuberia de cinco pasos con el proveedor **inyectado**:

1. **filtrar la entrada** (ING-7) — CBU, CVU, tarjeta (validada por Luhn) y
   alias se enmascaran **antes** de que el texto salga del sistema;
2. **llamar al proveedor** con una espera maxima de 15 s que no depende de que
   el proveedor respete la señal de aborto;
3. **filtrar la salida** — segunda pasada, porque un modelo puede inventar o
   reconstruir un numero que la primera no reconocio;
4. **parsear y validar** con Zod (ING-1) — `safeParse`, nunca una excepcion;
5. **devolver siempre un resultado**: `extraerBorrador` no lanza.

Ante timeout, 429, red caida, JSON invalido, respuesta que no cumple el esquema,
falta de clave de API, o un texto donde **no hay ningun gasto que extraer**, la
respuesta es **200 con `degradado: true` y un motivo**, nunca un 500 (ING-6): un fallo del modelo no es un fallo de la
aplicacion, y la pantalla de carga manual queda utilizable.

A eso se suma un sexto paso que no depende del modelo: **la regla determinista de
ING-4**. Si el monto no aparece textualmente en la entrada, la confianza del
monto baja a `baja` aunque el modelo haya dicho `alta`. Solo baja, nunca sube: el
que leyo el texto completo fue el modelo. Y se compara contra el texto
**filtrado**, el que el modelo vio, no contra el original.

**Lo que esta medido:** 116 tests, con proveedor falso, sobre el filtro (incluidos
los falsos positivos que no se pueden enmascarar), el esquema contra JSON hostil
—markdown alrededor, truncado, monto como texto, monto con decimales, confianza
faltante, fecha que no existe—, los siete motivos de degradacion, la regla de
confianza y los diez mensajes bancarios de ING-2. Y mutantes en cada pieza, todos
acusados —28 sobre la tuberia de texto y el filtro, 6 sobre la regla de
confianza, 12 sobre la de imagen y 14 sobre la sugerencia—,
entre ellos el que mueve el filtro de antes a despues de la llamada —el que
distingue "filtra" de "filtra **antes de que el dato viaje**", que es el ticket
entero— y el que deja la regla de confianza escrita pero sin enchufar.

**Lo que se midio contra el modelo de verdad:** el 3 de diciembre de 2026 se
configuro una clave de API y se corrieron las diez entradas contra
`claude-sonnet-5-5`. **Los diez montos y las diez fechas salieron exactos**, y el
test de contrato (`tests/functional/ingesta_contrato.spec.ts`) paso. Las
respuestas de las fixtures son desde entonces **grabadas, no escritas a mano**:
lo que entra a la tuberia en los tests es lo que contesto la API.

Dos cosas que esa corrida dejo a la vista, y que no estaban previstas:

- En `Pagaste $ 8.750,50 a alias nafta.shell.ruta2`, el filtro de ING-7 reemplaza
  el alias por `[alias]` **antes** de la llamada, y con eso se va la unica pista
  de que lo que se pago fue nafta. El modelo contesto "Pago por transferencia"
  con confianza `baja`, que es la respuesta correcta para lo que vio. Es el precio
  del orden de la tuberia, y se paga a proposito: un alias afuera vale mas que una
  descripcion adentro.
- En la nota a mano "12450 con cincuenta" el modelo dedujo bien 1.245.050 y se
  puso confianza `alta`. La regla de ING-4 la baja a `baja`. Es exactamente para
  lo que existe, y ahora esta visto contra una respuesta real.

**Lo que sigue sin estar medido:** que el modelo acierte manana. Una grabacion es
una foto; el que mide al modelo es el test de contrato, que corre a mano.

**La clave quedo configurada en Railway el 9-dic-2026**, y con eso la ingesta
**volvio a las secciones 2 y 4**: la regla de este Readme es que ahi solo va lo
que se puede demostrar en el deploy. Verificado ese dia contra
`https://vaquita-production.up.railway.app`, con las credenciales que este
Readme publica: el mensaje de COTO devolvio `{"monto_cents":{"valor":1545000,
"confianza":"alta"}}` con la fecha correcta y `degradado: false`, y un archivo
que no es una imagen devolvio el `422` de ING-3 con su mensaje.

**Lo que esa decision cuesta, dicho entero:** las credenciales de demo son
publicas, asi que cualquiera que entre puede gastar del saldo prepago de la
cuenta. No hay tope por usuario. Es una decision de quien paga —para que la
correccion vea funcionar la ingesta— y se revierte sacando la variable, momento
en el que el endpoint vuelve a degradar con `motivo: "sin_proveedor"` y la carga
manual sigue andando igual. El estado ticket por ticket esta en 10.1.

---

## 4. Funcionalidades del MVP (historias de usuario)

**Cinco historias, y son las que estan construidas.** La de la ingesta (HU-3)
estuvo fuera de esta seccion en las entregas anteriores, cuando estaba diseñada
y no implementada: la regla de este Readme es que una historia aca significa que
el recorrido **se puede hacer hoy en el deploy**. Volvio el 9-dic-2026, cuando
la clave quedo configurada en Railway y la extraccion se verifico contra la URL
publicada (la verificacion esta al pie de HU-3).

Donde un criterio se cumple por API pero todavia no tiene pantalla, lo dice.

---

### HU-1 — Crear un grupo y sumar integrantes

> **Como** organizador de un viaje
> **quiero** crear un grupo y sumar a los que van
> **para** tener un lugar unico donde se anotan los gastos.

**Reglas de negocio**

- Un grupo tiene nombre, moneda unica y un creador, que queda como administrador.
- A un grupo se suma gente **por mail**: el administrador agrega a una cuenta que
  ya existe. Las invitaciones por enlace con token son backlog (API-3).
- No se puede eliminar a un integrante que participa de algun gasto. Se lo puede marcar como inactivo.
- El alias de cobro lo carga cada uno: **no** hace falta ser administrador, porque
  es donde a esa persona le entra la plata.

**Criterios de aceptacion**

1. Dado que estoy autenticado, cuando creo un grupo con nombre y moneda, entonces quedo como administrador y veo el grupo vacio.
2. Dado un grupo del que soy administrador, cuando sumo a alguien por su mail, entonces queda como integrante y ve el historial completo. A quien no es administrador no se le ofrece el formulario, porque el backend le contesta `403`.
3. Dado un mail que no tiene cuenta, cuando intento sumarlo, entonces el campo queda marcado con "no hay ninguna cuenta con ese mail" y sigo en la pantalla del grupo — ese `404` no es "el grupo no esta disponible", que es lo que significa en el resto de la aplicacion.
4. Dado un integrante que participa de un gasto, cuando intento sacarlo, entonces el sistema lo rechaza y ofrece marcarlo como inactivo.
5. Dado un integrante inactivo, cuando cargo un gasto nuevo, entonces no aparece entre los posibles participantes, pero sus gastos viejos siguen en el historial.
6. Dado alguien que estaba desactivado, cuando lo sumo de nuevo por su mail, entonces se reactiva con su misma membresia y sus gastos viejos siguen colgados de ella (el backend contesta `200`, no `201`: no se creo nada).

---

### HU-2 — Cargar un gasto a mano con division flexible

> **Como** integrante del grupo
> **quiero** cargar un gasto eligiendo quien lo pago y entre quienes se divide
> **para** que el saldo refleje lo que realmente paso.

**Reglas de negocio**

- Un gasto tiene monto, descripcion, fecha, un pagador y al menos un participante.
- Tres modos de division: **partes iguales**, **montos exactos** y **porcentajes**.
- En montos exactos, la suma debe ser igual al total del gasto. En porcentajes, debe sumar 100%.
- En partes iguales, el resto de la division se asigna de forma determinista por orden de id.
- El pagador no necesariamente participa del gasto (puede pagar algo de lo que no consume).
- Un gasto puede editarse o anularse. **No se borra**: pasa a `voided` y sigue en
  el historial. Queda registrado quien lo cargo; **quien lo edito despues, no**
  —la tabla guarda `created_by` y no un `updated_by`—, asi que la auditoria de la
  edicion es backlog y no una funcion de esta version.

**Criterios de aceptacion**

1. Dado un grupo de 3, cuando cargo $100 en partes iguales, entonces las partes son $33,34 / $33,33 / $33,33 y suman exactamente $100.
2. Dado el modo montos exactos, cuando la suma de las partes no coincide con el total, entonces el sistema rechaza el gasto indicando la diferencia.
3. Dado el modo porcentajes, cuando los porcentajes no suman 100, entonces el sistema lo rechaza indicando el faltante o sobrante.
4. Dado un grupo que ya viene repartiendo la nafta entre dos, cuando cargo otra nafta, entonces la pantalla **ofrece** ese reparto diciendo en cuantos gastos se basa, y no lo aplica sola (ING-5). **Verificado contra el deploy el 9-dic-2026.**
5. Dado un gasto cargado, cuando lo edito, entonces los saldos del grupo se recalculan. **Por API** (`PATCH /expenses/{eid}`): no hay pantalla de edicion.
5. Dado un gasto anulado, cuando consulto los saldos, entonces ese gasto no influye, pero sigue visible en el historial marcado como anulado. **Por API** (`DELETE` pasa a `voided`, no borra).

---

### HU-3 — Cargar un gasto desde un mensaje o la foto de un ticket

> **Como** integrante que acaba de pagar
> **quiero** pegar el mensaje del banco o la foto del ticket
> **para** no tener que tipear el monto, la fecha y el detalle a mano.

**Reglas de negocio**

- Lo que el modelo devuelve **es un borrador, no un gasto**. El gasto lo crea el
  `POST /expenses` de siempre, con sus validaciones y las invariantes de la base.
  Nada de lo que contesta el modelo se persiste sin pasar por ahi.
- Cada campo viene con su **confianza**, y lo que llego en `baja` no se puede dar
  por bueno sin confirmarlo campo por campo. Cuando no hay nada en baja no se
  pide nada: una confirmacion que aparece siempre se tilda sin leer.
- **Los datos sensibles se enmascaran antes de salir**: CBU/CVU, tarjeta
  (validada por Luhn) y alias. A una **foto** no se le puede aplicar ese filtro,
  y eso se avisa **antes** de mandarla, no despues.
- Si el modelo falla, tarda o no esta configurado, la respuesta es **200
  degradada** con un motivo, y el camino manual queda a la vista. Que un tercero
  no conteste no puede dejar a nadie sin poder cargar su gasto.

**Criterios de aceptacion**

1. Dado el mensaje "Compraste en COTO CICSA por $ 15.450,00 el 28/11/2026", cuando lo pego y pido leerlo, entonces obtengo descripcion, monto en centavos (1545000) y fecha, cada uno con su confianza. **Verificado contra el deploy el 9-dic-2026**, no solo en local.
2. Dado un monto que el modelo dedujo y no esta textualmente en el texto, cuando reviso el borrador, entonces el monto figura en confianza `baja` aunque el modelo haya dicho `alta` — la regla es deterministica y no le pregunta al modelo.
3. Dado un texto con un CBU o un alias, cuando lo envio, entonces el dato no sale de la aplicacion y la pantalla avisa **que clase** de dato se saco, nunca el dato.
4. Dado un archivo que no es una imagen que el modelo pueda leer, cuando lo mando, entonces recibo un `422` que dice cual de los cuatro problemas tiene —y el rechazo pasa **antes** de llamar al modelo, asi que no se paga esa llamada. **Verificado contra el deploy el 9-dic-2026.**
5. Dado que la lectura falla o tarda mas de 15 segundos, cuando pido leer, entonces la respuesta sigue siendo 200, dice por que no se pudo, y ofrece cargarlo a mano.
6. Dado un borrador revisado, cuando sigo, entonces llego al formulario de gasto con los valores cargados: esta pantalla **no** crea el gasto, porque el reparto se decide en un solo lugar.

---

### HU-4 — Ver el saldo de cada integrante en tiempo real

> **Como** integrante del grupo
> **quiero** ver cuanto puse de mas o de menos
> **para** saber en que situacion estoy sin tener que hacer cuentas.

**Reglas de negocio**

- El saldo de un integrante es: lo que pago menos lo que le corresponde pagar.
- Positivo significa que le deben; negativo, que debe.
- La suma de todos los saldos de un grupo es siempre exactamente cero.
- Los saldos se calculan a partir de los gastos vigentes y de los pagos ya marcados como hechos.

**Criterios de aceptacion**

1. Dado un grupo con gastos cargados, cuando entro al grupo, entonces veo la lista de integrantes con su saldo y un indicador visual de signo.
2. Dado cualquier estado del grupo, cuando sumo todos los saldos, entonces el resultado es exactamente cero.
3. Dado un grupo sin gastos, cuando lo abro, entonces todos los saldos son cero y cada integrante aparece como "esta en cero" — el cero es su propio caso, y no "no positivo": decirle "debes $0,00" a quien esta saldado lo manda a buscar una deuda que no existe.
4. Dado que otro integrante carga un gasto, cuando recargo la vista, entonces mi saldo refleja el gasto nuevo.

---

### HU-5 — Cerrar la vaquita con el minimo de transferencias

> **Como** organizador
> **quiero** que el sistema me diga exactamente quien le transfiere a quien y cuanto
> **para** cerrar el grupo con la menor cantidad de movimientos posible.

**Reglas de negocio**

- El plan se calcula sobre los saldos vigentes y propone el conjunto minimo de transferencias.
- Cada transferencia muestra origen, destino, monto y el alias de cobro del destinatario.
- El plan es una **propuesta**: Vaquita no ejecuta ni intermedia ningun pago.
- Cada transferencia se marca como hecha manualmente, por el que paga o por el que cobra.
- Al marcar una transferencia, los saldos se actualizan y el plan se recalcula.
- Cerrar y reabrir un grupo es una **accion del administrador** (`PATCH /groups/{id}`), no algo que pase solo al llegar a cero: un grupo en cero puede seguir recibiendo un gasto tardio, y cerrarlo por su cuenta seria decidir por el grupo. Un grupo cerrado no acepta gastos ni pagos, y la pantalla no ofrece cargarlos.
- El plan nunca se muestra si la verificacion de invariantes falla; en ese caso se muestra un error y el detalle.

**Criterios de aceptacion**

1. Dado un grupo con saldos +$100 / -$60 / -$40, cuando pido el plan, entonces obtengo exactamente 2 transferencias.
2. Dado un grupo con saldos +$50 / -$50 / +$30 / -$30, cuando pido el plan, entonces obtengo exactamente 2 transferencias, no 3.
3. Dado un plan calculado, cuando marco una transferencia como hecha, entonces los saldos involucrados se actualizan y el plan se recalcula sin esa transferencia.
4. Dado un grupo con todos los saldos en cero, cuando lo abro, entonces veo el estado "cerrado" y ninguna transferencia pendiente.
5. Dado un plan calculado, cuando se aplican todas sus transferencias, entonces todos los saldos quedan exactamente en cero.
6. Dado un destinatario sin alias cargado, cuando aparece en el plan, entonces la transferencia se muestra igual con un aviso de que falta el alias.

---

## 5. Arquitectura

### 5.1 Vista general

```mermaid
graph TB
    subgraph Cliente["Cliente — construido dentro de la imagen"]
        SPA["SPA React<br/>entrar · grupos · grupo · gasto · cierre"]
    end

    subgraph API["Un solo servicio — Node/AdonisJS"]
        STATIC["Estaticos<br/>sirve la SPA desde public/"]
        AUTH["Auth<br/>sesion y tokens"]
        GRP["Grupos<br/>integrantes · roles · alias"]
        EXP["Gastos<br/>alta · edicion · anulacion · reparto"]
        SET["Cierre<br/>saldos · plan · pagos"]
        DRAFT["Ingesta<br/>borrador desde texto"]
    end

    subgraph Ingesta["app/ingesta/ — proveedor inyectado, no toca la base"]
        FILTRO["Filtro sensible<br/>CBU · tarjeta · alias"]
        ESQUEMA["Esquema Zod<br/>del borrador"]
        PROV["Proveedor LLM<br/>interfaz · 15 s"]
    end

    subgraph Dominio["Dominio — sin framework, sin base"]
        MONEY["Money<br/>centavos enteros"]
        SPLIT["Reparto<br/>centavos deterministas"]
        MIN["Minimizador<br/>exacto y greedy"]
        VER["Verificador<br/>del plan"]
    end

    DB[("PostgreSQL<br/>las invariantes de dinero")]

    SPA --> AUTH
    SPA --> GRP
    SPA --> EXP
    SPA --> SET
    STATIC -.sirve.-> SPA

    EXP --> SPLIT
    SET --> MIN
    SET --> VER
    SPLIT --> MONEY
    MIN --> MONEY

    SPA --> DRAFT
    DRAFT --> FILTRO
    DRAFT --> ESQUEMA
    DRAFT --> PROV
    ESQUEMA --> MONEY
    PROV -.HTTP.-> LLM(("API del modelo<br/>con clave en local"))

    AUTH --> DB
    GRP --> DB
    EXP --> DB
    SET --> DB
```

**Dos cosas del diagrama que son el diseño y no el dibujo.**

**La ingesta no tiene una flecha a la base, y es a proposito.** Devuelve un
borrador y se va; lo que lo convierte en gasto es el `POST /expenses` de siempre,
con sus validaciones y sus invariantes. Asi "lo que el modelo devuelve y no
valida no se persiste" (ING-1) no depende de que alguien se acuerde de no
guardarlo: no hay con que. El modulo no importa ningun repositorio.

**El proveedor es una interfaz y no una clase concreta.** Es lo unico que hace
testeable algo no deterministico: los tests inyectan proveedores que contestan
basura, que tardan para siempre, que devuelven 429 o que ignoran la señal de
aborto. Nada de eso se puede provocar a voluntad contra una API de verdad.

**La imagen de un ticket tampoco toca la base, ni un disco.** Entra por el
cuerpo del pedido, va al modelo y se descarta: no hay object storage y **no hace
falta**, porque nada de lo que ING-3 hace necesita volver a mirar la foto. Es la
misma decision que la de arriba y tiene el mismo efecto: el criterio "borrado al
cerrar el borrador" no depende de que alguien se acuerde de borrar.

### 5.2 Por que asi

**Monolito modular, no microservicios.** El proyecto tiene un solo desarrollador y
tres semanas. Los modulos estan separados por carpeta y por interfaz, no por red.
Si alguna vez hiciera falta extraer la ingesta a su propio servicio — es lo unico
que tiene un perfil de latencia distinto — la frontera ya esta dibujada.

**El dominio no conoce la base de datos.** `Reparto` y `Minimizador` son funciones
puras: entran numeros, salen numeros. Esto no es purismo arquitectonico, es la
decision que hace que la parte riesgosa del sistema sea testeable sin levantar nada.
Es tambien donde va la mayor densidad de tests.

**La frontera de la ingesta se dibujo antes de construirla, y aguanto.** Recibe
texto y devuelve un borrador validado, sin que el resto del sistema sepa que
existe un LLM: el endpoint de gastos no cambio ni una linea cuando la ingesta
entro, y donde no hay clave de API el producto funciona igual —asi vivio el
deploy hasta el 9-dic—. Esa es la prueba de que la frontera estaba bien puesta y
no es una capa de adorno.

**Los saldos se calculan, no se almacenan.** Un saldo materializado es una fuente
de verdad duplicada que se desincroniza. Con grupos de hasta 15 personas y gastos
en el orden de las centenas, calcularlos en cada lectura es barato. Si el perfilado
mostrara que no lo es, se agrega una vista materializada — pero recien despues de
medirlo.

### 5.3 Flujo del caso que define el producto

```mermaid
sequenceDiagram
    participant U as Usuario
    participant API
    participant M as Minimizador
    participant DB as PostgreSQL

    U->>API: GET /groups/{id}/settlement
    API->>DB: gastos vigentes + pagos confirmados
    DB-->>API: filas
    API->>API: calcular saldo neto por integrante
    API->>API: verificar que la suma sea cero
    API->>M: saldos[]
    M-->>API: transferencias[]
    API->>API: verificar que aplicarlas deje todo en cero
    alt invariantes OK
        API-->>U: plan con alias y montos
    else invariante violada
        API-->>U: 500 + detalle, sin plan
    end
```

---

### 5.4 Estructura de ficheros

> Plantilla oficial 2.3. **Esto es el arbol real**, no uno comprometido: lo que
> no existe no esta listado.

```
vaquita/
├─ Dockerfile                 Multi-stage: construye las dos mitades, una imagen
├─ railway.json               Build por Dockerfile; migraciones antes de arrancar
├─ package.json               Solo scripts: build:todo, test:todo, typecheck:todo
├─ backend/                   AdonisJS 6.21
│  ├─ app/
│  │  ├─ controllers/         Orquestan la peticion: reciben, delegan, responden
│  │  ├─ domain/              Money, Reparto, Minimizador, Verificador, Sugerencia. Puro
│  │  ├─ ingesta/             La tuberia del LLM, con el proveedor inyectado
│  │  ├─ repositories/        Acceso a datos con `db.rawQuery`
│  │  ├─ validators/          VineJS. Forma de los datos de entrada
│  │  ├─ middleware/          Sesion y pertenencia al grupo
│  │  ├─ infra/               Como se conecta a la base segun el entorno
│  │  └─ models/              Solo `user.ts`, porque `@adonisjs/auth` lo exige
│  ├─ database/
│  │  ├─ migrations/          Cambios de esquema versionados
│  │  └─ seeders/             Datos de prueba generados, nunca reales
│  ├─ public/                 Donde Vite deja el frontend construido (no versionado)
│  ├─ scripts/correr-suite.sh El veredicto se lee de la salida, no del exit code
│  ├─ start/routes.ts         Que URL responde a que accion
│  └─ tests/                  Japa: unit, database, functional
├─ e2e/                       Playwright: el navegador de verdad
│  ├─ tests/recorrido.spec.ts El recorrido, de registrarse a cerrar la vaquita
│  ├─ tests/responsive.spec.ts y accesibilidad.spec.ts: FE-7 y FE-8, medidos
│  └─ scripts/correr-e2e.sh   Construye, levanta y decide el veredicto
├─ docs/capturas/             Las imagenes de 1.3, sacadas por ese recorrido
└─ frontend/                  React 19 + Vite
   ├─ src/api/                Un modulo por recurso; los nombres crudos del HTTP
   ├─ src/auth/               Token en memoria + localStorage, y el gate de sesion
   ├─ src/paginas/            Las siete pantallas de 2.1
   ├─ src/rutas/              Ruta protegida y cascara con el encabezado
   ├─ scripts/correr-tests.sh El mismo criterio de veredicto que el backend
   └─ tests/                  Vitest + Testing Library sobre jsdom
```

**Lo que no esta:** `app/transformers/` (la forma de la respuesta se arma en el
controlador, que para este tamaño es un archivo menos y no una capa perdida),
y `src/components/ui/` de shadcn, que no se instalo. La ingesta, que en las
entregas anteriores figuraba aca como no construida, es hoy `app/ingesta/`.

La convencion de carpetas es la de AdonisJS, salvo por `app/domain/`, que no es
una capa del framework.

**Sobre la version:** el prework del Modulo 1 menciona AdonisJS 7, pero el
starter kit oficial (`adonisjs/api-starter-kit`, rama `main`) instala
`@adonisjs/core` 6.18, que es lo que corre este proyecto. En npm la version
`latest` ya es 7.6. Se deja en 6.18 a proposito: es la que el starter kit da por
buena, y migrar de major no aporta nada al producto. Queda anotado por si el
material del curso asume APIs de la 7.

El limite que importa es `app/domain/`: no importa nada de `controllers/`, de
`models/` ni del framework. Esa regla es lo que hace que la parte riesgosa del
sistema se pueda testear sin levantar infraestructura, y es la unica que vale la
pena hacer cumplir con un chequeo automatico.

### 5.5 Infraestructura y despliegue

**Un solo servicio.** El `Dockerfile` de la raiz construye el frontend, lo deja
en `backend/public` y el backend lo sirve: una imagen, un proceso, cero CORS en
produccion y nada de una variable con la URL del backend que haya que acertar.
Vive en la raiz y no en `backend/` porque la imagen necesita los dos paquetes, y
un Dockerfile en `backend/` no puede ver `../frontend`.

**Postgres gestionado aparte** (Neon), no en la misma plataforma que el
servicio: la base tiene que seguir viva despues de la entrega, porque la
revision es "en los proximos dias", y el Postgres de prueba de las plataformas
de aplicaciones vence o se apaga con el credito.

**`DATABASE_URL` o las cinco variables sueltas.** `app/infra/conexion_db.ts`
acepta las dos formas —las plataformas solo dan la URL, el contenedor local da
las cinco— y si no hay ninguna **falla diciendo cual falta**, en vez de caer a
`localhost` por omision. Tiene tests unitarios, porque es el pedazo de
configuracion que solo se ejecuta en el entorno publicado.

**Las migraciones corren como paso previo al despliegue**
(`node ace migration:run --force`), no en el arranque: con mas de una instancia,
dos procesos migrarian a la vez. El `--force` es obligatorio porque sin tty la
confirmacion se cancela sola.

**El CI construye la imagen y la arranca** en cada push. El Dockerfile es el
unico archivo que no corre nunca en desarrollo, y un deploy que falla al
construir se descubre siempre en el peor momento. El job verifica tres cosas: que
la imagen se construya, que `GET /api/v1/health` conteste adentro del
contenedor, y que `public/index.html` viaje **dentro** de la imagen.

**Lo que el despliegue real enseno, que no estaba escrito.** Dos cosas, las dos
medidas contra el servicio publicado:

- **El puerto del dominio tiene que coincidir con el que la plataforma inyecta.**
  Railway inyecta `PORT=8080` y el proceso escucha ahi, correctamente; pero el
  dominio se habia creado apuntando a 3333 y todo contestaba **502** con la
  aplicacion sana y el log diciendo `started HTTP server on 0.0.0.0:8080`. No es
  un error de la aplicacion: es el enrutador de la plataforma mandando el
  trafico a un puerto donde no hay nadie.
- **La rama no es la que uno cree.** El repositorio tiene `main` como rama por
  omision y el trabajo vive en `finalproject-la`; el primer build analizo `main`
  —tres archivos, ningun `package.json`— y fallo antes de mirar el `Dockerfile`.
  El mensaje hablaba de lenguajes no soportados, que no tiene nada que ver con
  la causa.

(No hay object storage aunque la ingesta por foto si se construyo: la imagen
**no se guarda en ningun lado**. Viaja al modelo en el cuerpo del pedido y se
descarta. La seccion 10 habia previsto almacenarla; no guardarla resulto ser
mas simple y mas seguro que guardarla y despues acordarse de borrarla.)

### 5.6 Seguridad

> Plantilla oficial 2.5.

Cuatro decisiones, y la primera es la que mas riesgo elimina:

**No hay custodia de fondos.** Vaquita no mueve plata: emite instrucciones de
pago. Esto no es una limitacion pendiente de resolver, es lo que mantiene el
proyecto fuera del perimetro regulatorio de un producto financiero. Esta
argumentado en la seccion 8.

**Los alias de pago son datos sensibles.** Un alias identifica una cuenta real.
Solo es visible para los integrantes del grupo, y solo dentro del plan de cierre
donde hace falta.

**Las imagenes de ticket se borran**: se cumple **por construccion**, que es mas
fuerte que cumplirlo acordandose. La foto no se escribe en disco ni en un bucket;
llega en el cuerpo del pedido, va al modelo y se descarta con la respuesta. No
hay nada que borrar porque no hay nada guardado.

**Ningun secreto en el repositorio.** `.env.example` lista las variables
requeridas, vacias. Los datos de desarrollo son generados.

Lo que **no** esta resuelto: no hay limite de tasa en ningun endpoint, y los
tokens de sesion no expiran solos —se revocan al salir—. Las dos cosas son
pendientes reales de esta version, no decisiones.

Y el limite de tasa dejo de ser teorico el 9-dic, cuando la clave del modelo
entro en el deploy: **los dos endpoints de ingesta cuestan plata por llamada, y
las credenciales de demo de este README son publicas**. No hay tope por usuario
ni por grupo. Es un riesgo aceptado a sabiendas para que la ingesta se pueda
demostrar, acotado por el saldo prepago de la cuenta y reversible sacando la
variable de entorno (10.1). Si esto fuera una aplicacion de verdad, el limite de
tasa seria la primera linea del backlog y no la ultima.

### 5.7 Tests

> Plantilla oficial 2.6. **666 tests** hoy, medidos el 9-dic-2026: 298 unitarios
> (176 de dominio puro, 116 de la ingesta y 6 de conexion), 54 de esquema, 123
> funcionales, 167 del frontend y 24 en navegador (el recorrido completo, los
> siete anchos de FE-7 y las reglas AA de FE-8 sobre siete pantallas, mas el
> borrador con campos dudosos). Corren en CI en cada push.
>
> Y **lo que no corre en CI, informado como salteado y no como verde**: el test
> de contrato contra la API del modelo (`ingesta_contrato.spec.ts`), que necesita
> `LLM_TEST=1` y una clave. En CI no hay clave y no va a haberla; corrio a mano y
> paso el 3 de diciembre de 2026 (ver 10.1).
>
> Dos de los tests de extremo a extremo son el espejo de eso: afirman que **sin**
> clave el endpoint degrada con `motivo: "sin_proveedor"`, asi que se saltean
> cuando hay una configurada en local. Son 668 pasando y 1 salteado en CI, y 666
> pasando y 3 salteados en una maquina con clave. Un test que afirma lo contrario
> de lo que la maquina tiene configurado no puede pasar: lo honesto es saltearlo y
> decir que se salteo.

La densidad de tests no se reparte pareja. Va donde esta el riesgo:

**Unitarios, sobre `app/domain/`.** Es el grueso. Dos propiedades que se
verifican en cada caso generado, no solo en ejemplos elegidos a mano:

- la suma de los saldos despues de aplicar el plan es exactamente cero;
- el plan nunca tiene mas transferencias que `n-1` para `n` integrantes.

Mas los casos borde de centavos de la seccion 3.2: montos que no dividen exacto,
grupos donde el residuo cae siempre en la misma persona, importes negativos.

**Integracion, API + base de datos.** Que el trigger de integridad de reparto
haga lo que dice, y que el calculo de saldos sobre datos reales coincida con el
del dominio puro.

**E2E, un recorrido, y dos veces.** Por API
(`backend/tests/functional/recorrido_completo.spec.ts`) y **por navegador**
(`e2e/tests/recorrido.spec.ts`, Playwright): registrarse, crear el grupo, sumar
a alguien por mail, cargar un gasto con cada modo de division, ver los saldos
sumando cero, pedir el cierre y marcar una transferencia como hecha.

El de navegador corre contra el **servicio unico** —el frontend construido
dentro de `backend/public` y servido por Adonis—, no contra el servidor de
desarrollo de Vite. Es la unica prueba que mira lo que de verdad se despliega:
que el bundle este donde el backend lo busca, que la ruta comodin devuelva
`index.html` y que no haya dos origenes. Un solo caso y largo, porque lo que se
verifica es el recorrido: partirlo en seis obligaria a recrear el grupo en cada
uno y ninguno probaria que el estado se arrastra bien de una pantalla a la
siguiente.

**Del frontend, sobre jsdom.** Lo que se verifica no es que la pantalla se
dibuje, sino lo que no puede pasar: que un plan a medias no se muestre, que un
pago no se registre dos veces, que el error del backend caiga en el campo que
corresponde, y que "vacio" no se confunda con "fallo".

**Y una cosa sobre el veredicto.** Las dos suites corren por un envoltorio
(`scripts/correr-suite.sh` y `scripts/correr-tests.sh`) que lee la salida y
distingue tres resultados: pasa, falla y **no pude mirar**. Esta medido que hace
falta: en Windows `node ace test unit` devuelve 1 con todo en verde, y un
`vitest run` que no encuentra archivos devuelve 0. Un paso de CI que no corre
nada se informaria verde, que es la unica forma de tener una suite que no cubre
nada y parece cubrirlo todo.

---

## 6. Modelo de datos

**Siete tablas de dominio, y una sin usar** —mas `auth_access_tokens`, que la
crea `@adonisjs/auth` y no se dibuja aca porque no es del dominio—.
`INVITATIONS` existe en el esquema desde la
primera migracion y **ningun endpoint la toca**: las invitaciones por token son
backlog (API-3). Se deja la tabla porque quitarla y volver a ponerla es una
migracion de ida y vuelta sin ganancia, pero el lector tiene que saber que ahi
no hay nada guardado.

```mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : "participa en"
    GROUPS ||--o{ MEMBERSHIPS : "tiene"
    GROUPS ||--o{ EXPENSES : "contiene"
    GROUPS ||--o{ INVITATIONS : "emite"
    GROUPS ||--o{ PAYMENTS : "registra"
    MEMBERSHIPS ||--o{ EXPENSES : "paga"
    EXPENSES ||--|{ EXPENSE_SHARES : "se divide en"
    MEMBERSHIPS ||--o{ EXPENSE_SHARES : "debe"
    MEMBERSHIPS ||--o{ PAYMENTS : "participa de"

    USERS {
        uuid id PK
        text email UK
        text password_hash
        text display_name
        timestamptz created_at
    }

    GROUPS {
        uuid id PK
        text name
        text currency
        uuid created_by FK
        text status "open | closed"
        timestamptz created_at
    }

    MEMBERSHIPS {
        uuid id PK
        uuid group_id FK
        uuid user_id FK
        text role "admin | member"
        text payout_alias "nullable"
        boolean active
        timestamptz joined_at
    }

    INVITATIONS {
        uuid id PK
        uuid group_id FK
        text token UK
        timestamptz expires_at
        int max_uses
        int used_count
    }

    EXPENSES {
        uuid id PK
        uuid group_id FK
        uuid paid_by FK
        bigint amount_cents
        text description
        date incurred_on
        text split_mode "equal | exact | percentage"
        text status "active | voided"
        uuid created_by FK
        text source "manual | text | image"
        timestamptz created_at
    }

    EXPENSE_SHARES {
        uuid id PK
        uuid expense_id FK
        uuid membership_id FK
        bigint share_cents
    }

    PAYMENTS {
        uuid id PK
        uuid group_id FK
        uuid from_membership FK
        uuid to_membership FK
        bigint amount_cents
        timestamptz confirmed_at
        uuid confirmed_by FK
    }
```

### Decisiones del modelo

- **`amount_cents` y `share_cents` son `BIGINT`.** Nunca `FLOAT`, nunca `DECIMAL`
  con redondeo implicito. La unidad del sistema es el centavo entero.
- **`EXPENSE_SHARES` existe aunque el modo sea "partes iguales".** Materializar el
  reparto en el momento de la carga hace que un gasto viejo no cambie si despues
  se suma gente al grupo. El reparto es un hecho historico, no un calculo diferido.
- **Las deudas no se modelan.** Son una consecuencia de gastos y pagos, no una
  entidad. Modelarlas obligaria a mantenerlas sincronizadas.
- **`status = voided` en vez de borrar.** Un gasto anulado sigue siendo parte del
  historial del grupo. Borrar filas en un sistema donde la gente discute plata es
  una mala idea.
- **Restricciones en base, no solo en codigo:** `amount_cents > 0`;
  `UNIQUE(group_id, user_id)` en `memberships`; `CHECK (from_membership <> to_membership)`
  en `payments`; y un trigger que verifica que la suma de `expense_shares` de un
  gasto sea igual a su `amount_cents`.
- **Nada cruza de un grupo a otro, y lo sostiene la base.** Una clave foranea
  simple de `expenses.paid_by` a `memberships` no alcanza: una membresia de otro
  grupo tambien es una membresia que existe, y ese gasto moveria el saldo de un
  tercero ajeno. Las referencias a integrantes son **compuestas** `(id,
  group_id)`, lo que obliga a `expense_shares` a llevar su propio `group_id`
  —repetido a proposito, y atado por las dos foraneas a la vez— aunque el
  diagrama de arriba no lo muestre.
- **`UNIQUE(expense_id, membership_id)`.** La misma persona dos veces en el
  reparto de un gasto suma igual, asi que el trigger de integridad no la veria;
  lo que cambia es su saldo, en silencio y al doble.
- **Una parte de reparto puede ser cero pero no negativa.** El cero es
  legitimo: repartir $0.01 entre tres da 1/0/0, y un porcentaje puede ser 0%.
- **El mail se guarda en minuscula y la base lo exige.** Sin eso el `UNIQUE` no
  sirve: la misma persona se registra dos veces con distinta capitalizacion.

---

## 7. Especificacion de la API

REST sobre JSON. Todas las rutas bajo `/api/v1`. Autenticacion por token en
`Authorization: Bearer`. Los montos viajan **siempre en centavos enteros**, con el
sufijo `_cents` en el nombre del campo, para que ningun cliente los interprete como
decimales por accidente.

### Convencion de errores

Una sola forma, en todas las respuestas de error:

```json
{
  "errors": [
    { "field": "amount_cents", "rule": "positive", "message": "El monto debe ser mayor a cero." }
  ]
}
```

`field` ausente significa que el error es del formulario entero, no de un campo.
El cliente usa esa distincion para decidir donde mostrarlo.

### Endpoints

**Los que existen, y nada mas.** Una tabla de API es un contrato: una fila que no
responde es peor que una fila que falta. Las invitaciones por token (API-3)
siguen afuera por eso, en la seccion 10 como backlog. Los dos de borradores
estuvieron afuera por la misma razon hasta que se construyeron, y los tres de
ingesta —`/drafts/text`, `/drafts/image` y la sugerencia de reparto— estan en
la tabla porque responden, hoy, en el deploy.

| Metodo | Ruta | Que hace |
|---|---|---|
| `POST` | `/auth/signup` | Registro. Devuelve usuario y token |
| `POST` | `/auth/login` | Inicio de sesion |
| `POST` | `/auth/logout` | Revoca el token actual |
| `GET` | `/me` | Usuario de la sesion |
| `GET` | `/groups` | Grupos del usuario, con su saldo en cada uno |
| `POST` | `/groups` | Crea un grupo. `{ name, currency }` |
| `GET` | `/groups/{id}` | Detalle: integrantes, estado, totales |
| `PATCH` | `/groups/{id}` | Renombrar o cerrar. Solo administrador |
| `POST` | `/groups/{id}/members` | Suma a alguien por mail. Solo administrador |
| `GET` | `/health` | Estado del servicio. No toca la base |
| `PATCH` | `/groups/{id}/members/{mid}` | Alias de cobro, rol, activo/inactivo |
| `GET` | `/groups/{id}/expenses` | Historial paginado, anulados incluidos |
| `POST` | `/groups/{id}/expenses` | Alta de gasto con su reparto |
| `PATCH` | `/groups/{id}/expenses/{eid}` | Edicion; recalcula el reparto |
| `DELETE` | `/groups/{id}/expenses/{eid}` | Anula (no borra): pasa a `voided` |
| `GET` | `/groups/{id}/expenses/suggestion` | ING-5 — el reparto que el grupo ya usa para esa clase de gasto (`?descripcion=`, opcional). Determinista, sin modelo: contesta igual sin clave de API. `{ "sugerencia": null }` con 200 cuando el grupo todavia no tiene costumbres |
| `GET` | `/groups/{id}/balances` | Saldo neto por integrante |
| `GET` | `/groups/{id}/settlement` | Plan minimo de transferencias |
| `POST` | `/groups/{id}/payments` | Marca una transferencia como hecha |
| `POST` | `/drafts/text` | ING-2 — borrador de gasto desde texto pegado. **Siempre 200**, con `degradado` y `motivo`; no persiste nada |
| `POST` | `/drafts/image` | ING-3 — lo mismo desde una foto (`imagen_base64`). **422** si los bytes no son una imagen de un formato que el modelo lee, **antes** de llamarlo; si lo son, siempre 200. La respuesta trae `entrada_filtrada: false`: a una foto no se le puede aplicar ING-7 |

### Autenticacion (API-1)

Token en `Authorization: Bearer`, con 30 dias de vigencia. Las dos unicas rutas
abiertas de la API son las que crean la sesion.

```
POST /api/v1/auth/signup   { email, password, display_name }   -> 201
POST /api/v1/auth/login    { email, password }                 -> 200
POST /api/v1/auth/logout                                       -> 200  (con token)
GET  /api/v1/me                                                -> 200  (con token)
```

`signup` y `login` devuelven lo mismo:

```json
{
  "user": { "id": "...", "email": "ana@vaquita.example", "display_name": "Ana" },
  "token": { "type": "bearer", "value": "vaq_...", "expires_at": "2026-12-25T18:00:00.000Z" }
}
```

El valor del token se entrega **una sola vez**: la base guarda su hash.

- La contraseña pide 12 caracteres como minimo. Largo le gana a reglas de
  composicion: exigir un simbolo produce `Password1!`, no entropia.
- `logout` revoca **el token con el que se llamo**, no todos los del usuario:
  salir en el telefono no echa a nadie de la computadora.
- Un mail inexistente y una contraseña equivocada devuelven **exactamente** la
  misma respuesta `401`, sin `field`. Cualquier diferencia convierte el login en
  un oraculo de quien tiene cuenta.
- Un mail ya registrado da `409` con `field: "email"`.

### Autorizacion por pertenencia (API-8)

Todo lo que cuelga de `/groups/{id}` exige sesion **y** ser integrante activo del
grupo. El middleware se aplica al **grupo de rutas**, no a cada accion, para que
una ruta nueva quede protegida por construccion.

Un grupo ajeno, un grupo inexistente y un grupo del que te desactivaron devuelven
los tres el mismo `404`, con el mismo cuerpo y los mismos headers. Falta de
**rol** es distinto y ahi `403` es legitimo, porque quien pregunta ya sabe que el
grupo existe y que es integrante.

### Grupos y membresias (API-2)

```
GET   /api/v1/groups                        -> 200  los grupos propios, con el saldo propio
POST  /api/v1/groups                        -> 201  { name, currency? }
GET   /api/v1/groups/{id}                   -> 200  integrantes, estado y totales
PATCH /api/v1/groups/{id}                   -> 200  { name?, status? }      solo administrador
POST  /api/v1/groups/{id}/members           -> 201  { email }               solo administrador
PATCH /api/v1/groups/{id}/members/{mid}     -> 200  { payout_alias?, role?, active? }
```

**Crear un grupo mete adentro a quien lo creo, como administrador, en la misma
transaccion.** No es una comodidad: la membresia es la unidad de autorizacion, y
un grupo sin ella le devuelve 404 a su propio creador (ver API-8), con lo que
queda inalcanzable para siempre.

`GET /groups` trae `my_balance_cents` por grupo, calculado con el mismo
`calcularSaldos` del dominio que usa `/balances`. Una suma en SQL seria una
segunda implementacion de los saldos, y el dia que no coincidan los dos numeros
serian plausibles.

Sobre quien puede que:

- Renombrar, cerrar, agregar integrantes, cambiar roles y desactivar es **solo
  del administrador**, y la negativa es `403` con `rule: "forbidden_role"`.
- **El `payout_alias` propio no**: cada uno carga el suyo sin pedir permiso. Es
  donde le entra la plata, y pedirselo a un administrador termina en un plan de
  cierre con `payout_alias: null`, que no se puede ejecutar.
- **El grupo no puede quedarse sin un administrador activo.** Bajarse de rol o
  desactivarse siendo el ultimo da `409` con `rule: "last_admin"`.
- Un `{mid}` que no es de ese grupo da `404`, no `403`: el `403` confirmaria que
  esa membresia existe en otro lado.
- Volver a agregar a alguien desactivado **lo reactiva** y conserva su
  `membership_id`, que es lo que los gastos ya pagados referencian. Responde
  `200`, no `201`: no se creo nada.
- Agregar exige que la persona ya tenga cuenta; si no, `404` con
  `field: "email"`. Eso revela si un mail esta registrado, a diferencia del
  login, y es deliberado: hace falta sesion **y** ser administrador de un grupo,
  asi que es un administrador consultando de a un mail, no cualquiera
  enumerando. API-3 lo resuelve de verdad, porque con una invitacion por token
  no hace falta saber nada del otro lado.

### Gastos (API-4)

```
GET    /api/v1/groups/{id}/expenses?page=1&per_page=50   -> 200  historial, anulados incluidos
POST   /api/v1/groups/{id}/expenses                      -> 201  alta con su reparto
PATCH  /api/v1/groups/{id}/expenses/{eid}                -> 200  edicion; recalcula el reparto
DELETE /api/v1/groups/{id}/expenses/{eid}                -> 200  **anula**, no borra
```

El cuerpo del alta, con los tres modos de division:

```json
{
  "paid_by": "<membership_id>",
  "amount_cents": 100001,
  "description": "Cabaña, 5 noches",
  "incurred_on": "2026-11-02",
  "split_mode": "equal",
  "shares": [{ "membership_id": "..." }, { "membership_id": "..." }]
}
```

- `equal` — cada parte trae solo `membership_id`. No es "entre todos": es en
  partes iguales **entre estos**, asi que se puede dejar afuera a quien no
  participo.
- `exact` — cada parte trae `amount_cents`. Tienen que sumar el total.
- `percentage` — cada parte trae `percentage` **como texto** (`"33.33"`), con dos
  decimales como maximo. Tienen que sumar 100.

El reparto lo calculan las tres funciones de `backend/app/domain/reparto.ts` y
nadie mas, igual que en la semilla. Por eso la suma de las partes iguala el total
siempre, y el centavo que sobra en una division inexacta va a alguien en vez de
perderse. A quien le toca se rota con el id del gasto: si cayera siempre en el
primero de la lista, esa persona pagaria de mas en todos los gastos del grupo.

**Quien puede que:** cualquier integrante carga un gasto —es una vaquita, el que
pago carga lo que pago—, y editarlo o anularlo puede **quien lo cargo o un
administrador**. Un grupo cerrado no acepta cambios (`409`,
`rule: "group_closed"`), y un gasto anulado no se edita ni se vuelve a anular
(`409`, `rule: "already_voided"`).

**El borde, que es donde esta el valor:**

| | |
|---|---|
| `400` | la **forma** esta mal: `amount_cents` no entero, positivo o mandado como texto; fecha que no es `YYYY-MM-DD` o que no existe en el calendario; modo desconocido |
| `422` | la forma esta bien y **la cuenta no cierra**: los montos exactos no suman el total, los porcentajes no suman 100, un porcentaje con tres decimales, alguien que no es integrante activo, la misma persona dos veces |

El `422` trae el `field` apuntando al renglon que falla cuando se puede saber
cual es —`shares[1].percentage`— y a `shares` cuando el problema es del conjunto.
Eso es lo que permite marcar la fila equivocada en el formulario en vez de un
cartel al pie. Y el mensaje dice **cuanto** falta o sobra: "faltan $120,00" se
arregla solo; "los montos no suman" manda a rehacer la cuenta a mano.

### Las dos respuestas que importan

`GET /groups/{id}/balances`

```json
{
  "currency": "ARS",
  "my_membership_id": "...",
  "balances": [
    { "membership_id": "...", "display_name": "Ana",    "balance_cents":  1840000 },
    { "membership_id": "...", "display_name": "Javier", "balance_cents": -1100000 },
    { "membership_id": "...", "display_name": "Sol",    "balance_cents":  -740000 }
  ],
  "sums_to_zero": true
}
```

`sums_to_zero` no es decorativo: es la invariante, expuesta. Si alguna vez llegara
`false`, el cliente no muestra saldos — muestra un error.

`my_membership_id` dice cual de esos saldos es el de quien pregunta. Sale de la
membresia que el middleware de API-8 ya resolvio, asi que no cuesta una consulta
mas; sin el, el cliente tendria que cruzar `/me` contra la lista de integrantes
para encontrar su propia fila.

`GET /groups/{id}/settlement`

```json
{
  "currency": "ARS",
  "transfers": [
    {
      "from_membership_id": "...", "to_membership_id": "...",
      "from": "Javier", "to": "Ana", "amount_cents": 1100000, "payout_alias": "ana.mp"
    },
    {
      "from_membership_id": "...", "to_membership_id": "...",
      "from": "Sol", "to": "Ana", "amount_cents": 740000, "payout_alias": "ana.mp"
    }
  ],
  "transfer_count": 2,
  "naive_transfer_count": 3,
  "verified": true
}
```

`naive_transfer_count` esta para que se vea el valor del producto: cuantas
transferencias se ahorraron. `verified` es la invariante de la seccion 3.1; si
fuera `false` el endpoint no habria devuelto `200`.

Cada transferencia trae **los ids y los nombres**: el nombre es para mostrar y el
id es para operar. Sin los ids, convertir una transferencia de este plan en un
`POST /payments` obligaria al cliente a cruzar nombres contra la lista de
integrantes, y dos personas del mismo grupo pueden llamarse igual. Lo encontro el
recorrido completo de QA-4, que es para lo que existe.

### Pagos (API-7)

Marcar que una transferencia del plan se hizo. **Vaquita no mueve plata**: esta
fila dice que la plata se movio afuera, y los saldos se recalculan con ese dato.

```
POST /api/v1/groups/{id}/payments   -> 201
{ "from_membership_id": "...", "to_membership_id": "...", "amount_cents": 1100000 }
```

```json
{
  "payment": {
    "id": "...",
    "from_membership_id": "...",
    "to_membership_id": "...",
    "amount_cents": 1100000,
    "confirmed_at": "2026-11-29T18:00:00.000Z",
    "confirmed_by": "..."
  }
}
```

**Quien puede registrarlo:** el pagador, el cobrador o un administrador. Los dos
primeros porque son los unicos que lo vieron; el administrador porque alguien
tiene que poder cerrar el grupo cuando uno de los dos no vuelve a abrir la
aplicacion. Cualquier otro integrante recibe `403` — no `404`, porque ya sabe que
el grupo existe. `confirmed_by` queda guardado: es lo que permite auditar despues
quien dijo que la plata se movio.

**El pago repetido es `409`.** Un doble click sobre "ya transferi" cobraria dos
veces y dejaria a alguien con saldo a favor que nadie le debe. No es un `UNIQUE`
en la base porque dos pagos identicos son legitimos —la misma persona le paga a
la misma otra el mismo monto por dos deudas distintas—; la diferencia no esta en
los datos sino en si quien manda el segundo pedido sabia del primero, y eso solo
se puede preguntar por HTTP. La respuesta trae el pago que ya existe en
`existing_payment`, y quien de verdad quiso repetirlo manda
`"allow_duplicate": true`.

`422` cuando el pago es imposible: contra uno mismo (`same_membership`), o contra
alguien que no es integrante activo de este grupo (`unknown_membership`), con el
`field` apuntando al extremo que falla. Las FK compuestas de DAT-1 ya lo
rechazarian, pero como `500`: la restriccion es la red y esto es la respuesta.

**Pagar mas que la deuda se registra igual**, y da vuelta el saldo. Es una
decision: la fila dice que la plata se movio, y eso es cierto aunque sea de mas.
Rechazarlo obligaria a Vaquita a opinar sobre plata que no vio, y la deuda al
reves es un hecho real que el proximo plan de cierre resuelve solo.

### Codigos de estado

`200` lectura correcta · `201` creacion · `400` validacion fallida (con `errors`)
· `401` sin sesion · `404` no existe **o no sos integrante** (no se filtra la
existencia de grupos ajenos) · `409` conflicto de estado, por ejemplo un mail ya registrado o marcar dos
veces la misma transferencia · `422` la forma es valida y el contenido no cierra (un reparto que no suma) · `500`
invariante violada, con detalle y sin plan.

---

## 8. Decisiones de alcance y riesgo

### Vaquita no mueve dinero

Es la decision mas importante del proyecto y es deliberada.

Mover dinero implica ser agente de pagos: licencia, KYC, prevencion de lavado,
custodia de fondos, conciliacion, contracargos. Nada de eso se construye en tres
semanas, y nada de eso es lo interesante del problema.

El problema interesante es **decidir cuales transferencias hay que hacer**. Eso se
resuelve entero sin tocar un solo peso. La transferencia la hace la persona, desde
su banco, con el alias que Vaquita le pone a un clic de distancia.

Si el producto creciera, el paso siguiente no seria tomar custodia sino integrar un
iniciador de pagos (open banking) que deja la custodia en el banco.

### Privacidad de los datos de ingesta

Un ticket de supermercado y un mensaje del banco son datos sensibles. Lo que se
decidio al diseñarla, y como quedo al construirla:

| Lo decidido | Como quedo |
|---|---|
| Las imagenes viven solo mientras el borrador esta abierto, y se borran al confirmar o descartar | **Mas fuerte**: no se guardan nunca. Viajan al modelo y se descartan con la respuesta, asi que no hay borrado que pueda olvidarse (ING-3) |
| Al proveedor del LLM se le manda el contenido, no la identidad del usuario ni el nombre del grupo | Se cumple: la tuberia recibe texto o bytes, y no tiene acceso a la sesion ni al grupo |
| Nunca se envia un numero de cuenta, CBU o tarjeta al modelo | Se cumple para el texto, con CBU/CVU, tarjeta por Luhn y alias enmascarados **antes** de la llamada (ING-7). **Para una foto no se puede**: no hay forma de tapar un dato en pixeles sin leerlos primero, asi que la respuesta lo declara con `entrada_filtrada: false` y la pantalla lo avisa **antes** de mandar, no despues |
| El `payout_alias` lo carga cada uno y solo lo ven los integrantes de su grupo | Se cumple |

### Lo que queda explicitamente afuera del MVP

Multi-moneda con conversion, gastos recurrentes, notificaciones push, exportacion
contable, grupos de mas de 15 personas, app movil nativa, e integracion bancaria.

---

## 9. Stack tecnico

| Capa | Eleccion | Por que |
|---|---|---|
| Backend | Node 24 + AdonisJS 6.18 (TypeScript) | Baterias incluidas: routing, ORM, validacion y auth ya resueltos. No gasto tiempo del proyecto en cablear infraestructura |
| Acceso a datos | Lucid, **pero no como ORM**: migraciones y `db.rawQuery` | Las migraciones versionadas en codigo valen el paquete entero; los modelos no se usan. Cada repositorio de `app/repositories/` escribe su SQL, porque las consultas que importan —saldos, reparto, historial— son agregaciones que un ORM esconde y despues hay que adivinar. El unico modelo que existe es `app/models/user.ts`, y existe solo porque `@adonisjs/auth` necesita un `BaseModel` del que agarrarse |
| Validacion de entrada | VineJS (el validador de Adonis) | Define la forma de los datos de entrada en la frontera HTTP, donde corresponde |
| Base de datos | PostgreSQL | Restricciones y triggers de verdad; es donde viven las invariantes de dinero |
| Frontend | React 19 + TypeScript + Vite | Arranque instantaneo en desarrollo; el estandar de facto desde que Create React App quedo descontinuado |
| Estilos | CSS plano, un solo archivo (`frontend/src/estilos.css`) | Tailwind y shadcn/ui estaban elegidos y **no se usaron**: el marcado ya es semantico, asi que los selectores de elemento alcanzan sin tocar el JSX ni los tests que buscan por rol. El motivo completo, fechado, mas abajo y en la cabecera del archivo |
| Validacion de la salida del LLM | Zod — **en uso** (`app/ingesta/esquema_borrador.ts`) | VineJS valida la frontera HTTP y lanza, que es lo correcto ahi; esto parsea JSON que escribio un modelo y necesita un `safeParse` inspeccionable para poder degradar en vez de tirar un 500 |
| Tests | Japa (el runner de Adonis) | Integracion y E2E sobre la app. El dominio es codigo puro: no depende del runner |
| LLM | Anthropic `claude-sonnet-5-5` (`app/ingesta/proveedor_anthropic.ts`), **con clave en local y en el deploy desde el 9-dic-2026** | Proveedor inyectado. La extraccion contra el modelo de verdad **esta verificada**: los diez mensajes de ING-2 y el test de contrato corrieron contra la API el 3-dic-2026, y las fixtures son grabadas. Sin `ANTHROPIC_API_KEY` el endpoint degrada con `motivo: "sin_proveedor"` y la carga manual sigue andando; esa era la situacion del deploy hasta el 9-dic y hoy es la red para cuando se saque la variable: ver 10.1 |
| Despliegue | Contenedor + Postgres gestionado (Neon) | Una imagen con el frontend adentro: un solo servicio, cero CORS. El CI la construye y la arranca en cada push |

**Por que este stack y no otro.** Es el mismo que usa FlowSync, el proyecto sobre
el que se trabaja durante todo el master: Node + AdonisJS en el backend, React
19 + Vite + shadcn/ui en el frontend, TypeScript de punta a punta. La eleccion es
deliberada: todo el material, los ejercicios y los prompts del curso estan sobre
este stack, asi que el criterio que fui construyendo se aplica sin traduccion.

Conviene ser preciso sobre que significa eso: **el curso no impone un stack.** La
Leccion 1 del Proyecto Final dice que la tecnologia es libre y que no hay
restriccion. El stack de FlowSync es una eleccion pedagogica — Node baja la
barrera de entrada para una audiencia mixta, y TypeScript de punta a punta porque
los lenguajes tipados le dan mejores guardarraíles a un LLM. Adoptarlo aca es una
decision de conveniencia, no un requisito que haya que cumplir.

### El andamiaje del frontend, y por que es un solo servicio

El frontend vive en `frontend/`: Vite + React 19 + TypeScript, estado del
servidor con **TanStack Query** y rutas con **React Router**.

`frontend/vite.config.ts` tiene una sola linea que decide la forma del
despliegue: `build.outDir: '../backend/public'`. El build no queda en
`frontend/dist` sino en la carpeta que sirve `@adonisjs/static`, asi que en
produccion **hay un solo servicio y un solo origen**: no hay CORS que
configurar y el token no viaja entre dominios. Lo que no existe como archivo
—`/grupos/abc`, que es una ruta del router del navegador— lo atiende una ruta
comodin en `backend/start/routes.ts` devolviendo `index.html`; esa ruta
pregunta explicitamente por el prefijo `/api` para que un endpoint mal escrito
siga contestando el `404` JSON de la API y no una pagina HTML con estado 200.
Por eso el estado del servicio vive en `GET /api/v1/health` y no en `/`, que
ahora es del frontend.

En desarrollo hay dos procesos —Vite en 5173 y Adonis en 3333— y el puente es
`server.proxy`: el navegador ve un solo origen igual que en produccion, y
`fetch('/api/v1/...')` es el mismo codigo de los dos lados. La alternativa, una
variable con la URL del backend, obliga a que el codigo de produccion tenga una
rama que solo se ejercita en desarrollo.

**La sesion, sin parpadeo.** El token se guarda en memoria con copia en
`localStorage`, y al arrancar la aplicacion lo rehidrata preguntando `GET /me`
**detras de un gate de carga**: hasta que esa respuesta llega no se dibuja
ninguna pantalla. Sin el gate, el primer render ocurre con "no se sabe quien
sos", que es indistinguible de "no hay sesion": la ruta protegida redirige al
login y la navegacion se deshace sola cuando `/me` contesta. Eso es el parpadeo
que FE-1 no acepta, y el gate lo resuelve sin trucos.

**El dinero, del lado del cliente.** `src/dinero.ts` solo **muestra**: los
montos llegan en centavos enteros y ahi no hay ninguna funcion que sume.
Dividir por 100 para dibujar un texto es correcto; dividir por 100 para operar
reintroduce el float que todo el dominio evita. El signo del saldo va en
**palabras** —"te deben", "debes", "estas en cero"— y el monto se muestra en
valor absoluto: un menos adelante es un caracter de un pixel que decide si te
deben o debes, y el color no sobrevive a un lector de pantalla. El cero es su
propio caso y no "no positivo", porque decirle "debes $0,00" a quien esta
saldado lo manda a buscar una deuda que no existe.

**Los tres estados del listado** (FE-2) son tres mensajes distintos y no
decoracion: "todavia no cargo" invita a esperar, "no tenes grupos" invita a
crear uno, y "no pudimos traerlos" invita a reintentar. Un listado que mostrara
la lista vacia en los tres casos diria "no tenes grupos" cuando lo que paso es
que se cayo la red, y la persona crearia de nuevo un grupo que ya tiene.

**`sums_to_zero` no es decorativo** (FE-3). `GET /balances` expone la invariante
de DOM-4: la suma de los saldos da cero. Si llegara en `false`, en el grupo
falta o sobra plata, y la pantalla **no muestra ningun saldo** — ni con la
advertencia al lado. Un numero en pantalla se copia a una transferencia de
verdad y el aviso que lo acompaña no viaja con el. La cabecera del grupo se
sigue viendo: lo que esta en duda son los saldos, no donde esta parada la
persona.

**Los dos errores de la vista de grupo no son el mismo.** Un grupo ajeno, uno
inexistente y uno del que te desactivaron devuelven los tres `404`, a proposito,
porque un `403` confirmaria que el grupo existe. Asi que ese caso dice "este
grupo no esta disponible" y **no** ofrece reintentar — reintentar un 404 da 404.
El `500`, en cambio, si es una falla y si deja reintentar, y el boton reintenta
**las dos** consultas de la pantalla.

**La cuenta del reparto se hace en vivo, y en enteros** (FE-4). El modo de
montos exactos dice "faltan $20.000,00" mientras se escribe, y el de porcentajes
"faltan 10,00 puntos": el criterio de hecho del ticket es que el error de suma se
muestre donde esta el problema, y el Readme ya tenia la razon escrita — "faltan
$120,00" se arregla solo, "los montos no suman" manda a rehacer la cuenta a mano.
El aviso **no se apaga** cuando el reparto cierra: cambia de texto, para que la
ausencia de aviso nunca signifique "no se sabe". Los montos se suman en centavos
y los porcentajes en centesimas de punto, nunca en floats, porque un formulario
que avisara "faltan $0,00" cuando falta un centavo seria peor que no avisar.

**El porcentaje tiene su propio parser** (`frontend/src/reparto.ts`), separado
del de montos (`frontend/src/monto.ts`). Es la leccion de DOM-3 del backend: al
reusar el parser de montos se hereda una regla ajena, la ambiguedad de los miles.
En un monto "1.500" puede ser mil quinientos; en un porcentaje no, porque un
porcentaje no llega a mil. Los dos modulos son **reimplementaciones deliberadas**
de las reglas del dominio —el frontend es otro paquete y no importa
`backend/app/domain/`— y los tests fijan las mismas reglas con los mismos casos.

**El `422` del backend se pinta en el renglon que se envio.** El error llega con
`field: "shares[1].percentage"`, y ese indice cuenta sobre **la lista que mando
el formulario**, no sobre los integrantes del grupo: en partes iguales, o cuando
un renglon queda vacio, esa lista tiene menos gente. Aplanarlo a un cartel al pie
obligaria a revisar los cinco renglones para encontrar el que falla.

**La pantalla de cierre muestra el plan entero, o no lo muestra** (FE-6). Es la
pantalla con mas riesgo de la aplicacion, porque lo que dice se copia a una
transferencia de verdad. Nunca se dibuja una transferencia mientras el resto
carga, ni un plan que el backend no pudo verificar: el `500` de invariante se
muestra como aviso y **sin ninguna fila**. Y el numero no va solo: "2
transferencias en vez de 4" es lo que hace visible para que sirvio el dominio.

**Un pago no se registra dos veces.** El boton de "ya transferi" se bloquea
mientras el pedido viaja —esa es la primera red— y el `409` del backend se
muestra con el pago que ya existe y un boton aparte para confirmar que es otro
distinto. Reintentar solo con `allow_duplicate` seria cobrar dos veces en
silencio, que es justo lo que el `409` vino a evitar.

**Una transferencia hacia alguien sin alias se muestra igual.** Ocultarla
esconderia una deuda que existe y el plan dejaria de sumar cero en pantalla; el
alias es una comodidad, no un requisito para transferir. En su lugar aparece que
esa persona todavia no cargo donde cobrar — y si quien cobra sos vos, el campo
para cargarlo ahi mismo, porque el backend no pide ser administrador para el
alias propio justamente para que esto se pueda resolver donde se nota que falta.

**Un `404` no siempre significa lo mismo** (FE-9). En toda la aplicacion, un
`404` quiere decir "este grupo no esta disponible" —un grupo ajeno, uno
inexistente y uno del que te desactivaron contestan los tres lo mismo, a
proposito—. Pero al sumar un integrante por mail, el `404` dice que **ese mail no
tiene cuenta**: se marca en el campo y la persona sigue en la pantalla del grupo.
Tratarlo como el otro sacaria de la pantalla a alguien que solo escribio un mail
mal. Es la unica excepcion, y por eso esta escrita.

**Tests del frontend:** Vitest con Testing Library sobre jsdom. El veredicto lo
decide `frontend/scripts/correr-tests.sh` leyendo la salida, con los tres
resultados del proyecto —pasa, falla y **no pude mirar**—, porque un `vitest
run` que no encuentra archivos que correr tambien puede terminar en 0 y un paso
de CI que no corre nada se informaria verde.

**Los estilos no salieron de donde esta tabla decia.** Hasta el 7 de diciembre
de 2026 las pantallas eran HTML sin estilar, a proposito: primero la estructura y
los estados, verificados por tests, y el estilo encima. Cuando llego el momento
de aplicarlo, Tailwind y shadcn/ui **quedaron afuera** y entro una sola hoja de
CSS plano. El motivo es medible: el marcado ya es semantico —`main`, `header`,
`label`+`input`, `role="alert"`—, asi que casi todo se alcanza con selectores de
elemento **sin tocar el JSX**, y hay 160 tests de frontend y 24 de navegador que
buscan por etiqueta y por rol. Migrar a clases de utilidad dos dias antes de
entregar era la forma mas facil de romper lo unico que estaba verde. Los tokens
de la hoja son los que irian a la config de Tailwind el dia que se quiera.

**Lo que no depende de esta eleccion.** El dominio — reparto en centavos y
minimizacion de transferencias — es codigo puro sin dependencias de framework. Si
el stack cambiara, se porta tal cual. Esa independencia es deliberada y es lo que
permite empezar a escribir la parte riesgosa del sistema antes de tener una sola
ruta HTTP levantada.

---

## 10. Tickets de trabajo

Agrupados por capa. Cada uno es una unidad entregable y verificable, y el ✅
significa **hecho y con tests**, no "casi".

Esta seccion es tambien donde vive lo que no esta terminado, con su diseño
completo: las invitaciones por token (API-3) y las dos pantallas que faltan
—editar o anular un gasto, y el listado del historial—, que existen en la API y
no tienen interfaz. Un backlog con tickets pendientes es el estado normal de un
proyecto; lo que baja puntos es una seccion que describa como funcion algo que no
responde.

La ingesta estuvo aca abajo por esa misma regla, construida y sin poder
demostrarse, hasta el 9-dic-2026: lo que costo sacarla de aca esta en 10.1.

### Dominio (sin dependencias de infraestructura)

| ID | Titulo | Criterio de hecho |
|---|---|---|
| **DOM-1** ✅ | Tipo `Money` en centavos enteros | Operaciones suma/resta/comparacion; prohibido construir desde `float` |
| **DOM-2** ✅ | Reparto en partes iguales con resto determinista | $100 entre 3 da 3334/3333/3333; la suma siempre iguala el total |
| **DOM-3** ✅ | Reparto por montos exactos y por porcentajes | Rechaza sumas que no cierran, indicando la diferencia |
| **DOM-4** ✅ | Calculo de saldos netos desde gastos y pagos | La suma de saldos es exactamente cero, con test de propiedad |
| **DOM-5** ✅ | Minimizador exacto para n <= 12 | Casos conocidos dan el optimo; test de propiedad sobre saldos aleatorios |
| **DOM-6** ✅ | Minimizador greedy para n > 12 | Nunca mas de n-1 transferencias; siempre deja saldos en cero |
| **DOM-7** ✅ | Verificador de invariantes del plan | Aplicar el plan a los saldos da cero; si no, lanza y no devuelve plan |

### Datos

| ID | Titulo | Criterio de hecho |
|---|---|---|
| **DAT-1** ✅ | Esquema inicial y migraciones | Las 7 tablas con sus claves, indices y `CHECK` |
| **DAT-2** ✅ | Trigger de integridad de reparto | Insertar shares que no suman el total es rechazado por la base |
| **DAT-3** ✅ | Semillas de desarrollo | Un grupo de 6 con 5 gastos —los tres modos de division y uno anulado—, ids fijos y repetible. El criterio original decia 20 gastos: eran 20 por decir muchos, y 5 que ejerciten los tres modos prueban mas que 20 iguales |
| **DAT-4** ✅ | Repositorios de grupos, gastos y pagos | `grupo_`, `gasto_` y `pago_repository`, con `trx` opcional y escritura multi-tabla en transaccion, con tests de integracion contra Postgres real. El `invitacion_repository` no esta porque nace con API-3, que es backlog |

### API

| ID | Titulo | Criterio de hecho |
|---|---|---|
| **API-1** ✅ | Registro, login y sesion | Contraseñas con hash; tokens con expiracion |
| **API-2** ✅ | CRUD de grupos y membresias | Solo el administrador agrega o desactiva integrantes |
| **API-3** | Invitaciones por token | Vencimiento y limite de usos verificados |
| **API-4** ✅ | Alta, edicion y anulacion de gastos | Los tres modos de division validados en el borde |
| **API-5** ✅ | `GET /groups/{id}/balances` | Devuelve saldo por integrante; suma cero verificada |
| **API-6** ✅ | `GET /groups/{id}/settlement` | Plan minimo con alias; 500 explicito si falla una invariante |
| **API-7** ✅ | `POST /groups/{id}/payments` | Marcar transferencia como hecha; recalcula saldos; 409 ante el pago repetido, con salida explicita |
| **API-8** ✅ | Autorizacion por pertenencia al grupo | Un no integrante recibe 404, no 403 (no filtra existencia) |

### Ingesta — **construida, y funcionando en el deploy desde el 9-dic-2026**

Era el tercer nucleo del proyecto y fue lo primero que se cayo del alcance; se
construyo despues, entre el 3 y el 9 de diciembre. La historia de usuario vive
ahora en la seccion 4 (HU-3), que es donde van las que se pueden hacer hoy.

Queda aca **la especificacion original**, sin tocar, por dos motivos: muestra
que se diseño antes de construir, y deja ver las dos cosas donde lo construido
**no** coincide con lo especificado, que estan dichas debajo de los criterios.

#### HU-3 (como estaba especificada) — Cargar un gasto desde texto o desde la foto de un ticket

> **Como** integrante que acaba de pagar algo
> **quiero** pegar el mensaje del banco o sacarle una foto al ticket
> **para** no transcribir montos a mano.

**Reglas de negocio**

- La extraccion devuelve un **borrador**, nunca un gasto persistido.
- El borrador trae: monto, moneda, fecha, descripcion y una propuesta de participantes.
- Cada campo lleva un nivel de confianza: `alta`, `media`, `baja`.
- Los campos de confianza `baja` se resaltan en la UI y requieren confirmacion explicita.
- La propuesta de participantes sale del historial: a quienes se les suele dividir ese tipo de gasto en ese grupo.
- Si el modelo no responde, responde fuera del esquema o tarda mas de 15 segundos, el sistema lo informa y ofrece la carga manual con lo que haya podido extraer.
- Las imagenes se guardan solo mientras el borrador esta abierto; al confirmarlo o descartarlo, se eliminan.

**Criterios de aceptacion**

1. Dado el texto "Compraste $45.300,00 en COTO - 12/11", cuando lo pego, entonces el borrador muestra monto $45.300,00, fecha 12/11 y descripcion "COTO".
2. Dada la foto de un ticket legible, cuando la subo, entonces obtengo un borrador con el total y la fecha.
3. Dado un borrador con el monto en confianza `baja`, cuando lo abro, entonces ese campo aparece resaltado y no puedo guardar sin confirmarlo.
4. Dado que el servicio de extraccion no responde, cuando subo un ticket, entonces veo un aviso claro y el formulario manual vacio y utilizable.
5. Dado un borrador, cuando lo descarto, entonces la imagen asociada se elimina y no queda ningun gasto creado.

**Donde lo construido no coincide con esto, y por que:**

- El criterio 3 dice "resaltado". Lo construido **ademas** no deja seguir hasta
  confirmar campo por campo: un resaltado se ignora, y el riesgo de esta
  pantalla no es que el modelo se equivoque —se va a equivocar— sino que nadie
  lo mire. La contracara tambien esta construida: cuando no hay nada en baja no
  se pide nada, porque una confirmacion que aparece siempre se tilda sin leer.
- El criterio 5 habla de borrar la imagen al descartar el borrador. **No hay
  nada que borrar**: la foto no se guarda en ningun lado, viaja al modelo y se
  descarta. El criterio se cumple por construccion, que es mas fuerte que
  cumplirlo acordandose.

---

Y los tickets:

| ID | Titulo | Criterio de hecho |
|---|---|---|
| **ING-1** ✅ | Esquema Zod del borrador y su contrato | `app/ingesta/esquema_borrador.ts`. Lo que no valida no se persiste **por construccion**: el modulo no importa ningun repositorio, no hay con que guardar. 20 tests contra JSON hostil |
| **ING-2** ✅ | Extraccion desde texto pegado | La tuberia, el endpoint `POST /drafts/text` y los 10 mensajes, con **respuestas grabadas del modelo de verdad**: los diez montos y las diez fechas exactos, y el test de contrato pasando contra la API (3-dic-2026) |
| **ING-3** ✅ | Extraccion desde imagen de ticket | `POST /drafts/image`. **El formato lo deciden los bytes y no el cliente**: `app/ingesta/imagen.ts` no recibe el `content-type` ni le cree al prefijo de data-url, y WEBP se verifica tambien en el byte 8 porque WAV y AVI tambien son RIFF. Una imagen invalida es **422 antes de llamar al modelo**, no un 200 degradado: un pdf mandado como foto es un cliente que pidio mal, y rechazarlo antes es lo que evita pagar una llamada. Las dos diferencias con el texto estan declaradas en la respuesta y no sabidas: `entrada_filtrada: false` (ING-7 no se aplica a pixeles) y el monto **siempre** en confianza `baja` (ING-4 no tiene texto contra el que comparar). 13 tests nuevos y 12 mutantes. **El "borrado al cerrar el borrador" del criterio se cumple por construccion: la imagen no se guarda en ningun lado**, viaja al modelo y se descarta |
| **ING-4** ✅ | Niveles de confianza por campo | El esquema **exige** `{valor, confianza}` por campo, el prompt la pide con criterio explicito, y encima va una **regla determinista que no le pregunta al modelo**: si el monto no aparece textualmente en la entrada, la confianza baja a `baja` aunque el modelo diga `alta` (`app/ingesta/confianza.ts`, 15 tests, 6 mutantes). Y la pantalla que las marca es FE-5, que ya esta: un campo en baja no se puede dar por bueno sin confirmarlo |
| **ING-5** ✅ | Sugerencia de participantes por historial | `GET /groups/:id/expenses/suggestion`. **Determinista y sin modelo, a proposito**: una sugerencia de reparto tiene que poder explicarse —"lo repartiste asi en 3 gastos de nafta"— porque del otro lado hay gente dividiendo plata, y ademas asi se demuestra sin clave de API. El esquema no tiene categorias, asi que el "tipo" lo define la descripcion: dos gastos son del mismo tipo si comparten una palabra significativa (cuatro letras, sin vacias, sin numeros). **Lo especifico le gana a lo frecuente**: con gastos parecidos la sugerencia sale de esos aunque sean minoria, y la costumbre del grupo es el ultimo recurso. Sin historial util contesta `null` con 200. En la pantalla se **ofrece, no se aplica**, y dice en cuantos gastos se basa. **34 tests** —16 de dominio, 9 funcionales, 3 de repositorio y 6 de pantalla— y 14 mutantes |
| **ING-6** ✅ | Degradacion ante fallo o timeout | Espera maxima de 15 s por carrera y no por confianza en el proveedor; **siete** motivos distintos, entre ellos `sin_datos` —el modelo leyo el texto y dijo que no hay un gasto—, que es distinto de "contesto algo roto" y se arreglo el 3-dic despues de verlo en vivo; **siempre 200**. `extraerBorrador` no lanza, y hay un test dedicado a esa afirmacion porque el controlador la da por cierta |
| **ING-7** ✅ | Filtro de datos sensibles | CBU/CVU (22 digitos), tarjeta (validada por **Luhn**) y alias detras de su palabra clave. Corre **dos veces, y la primera antes de llamar al modelo**; 15 tests, la mitad de ellos de lo que no se puede enmascarar |

#### 10.1 La ingesta en el deploy: que costo ponerla ahi

La regla de este Readme es que en las secciones 1 a 4 solo va lo que se puede
mostrar funcionando en 30 segundos. Hasta el 9-dic la ingesta no cumplia esa
regla —estaba construida y verificada en local, pero el deploy no tenia la
clave— y por eso vivia aca abajo. Hoy la cumple.

**La extraccion ya no es lo que falta.** El 3 de diciembre de 2026 se configuro
una clave en local, el test de contrato
(`LLM_TEST=1 node ace test functional --files=ingesta_contrato`) paso contra la
API, y los diez mensajes de ING-2 se volvieron a grabar: montos y fechas exactos
en los diez. Eso esta medido y dicho en 3.3.

Faltaban dos cosas, y las dos estan:

1. ~~**La clave como variable de entorno en Railway**~~: **puesta el
   9-dic-2026**. Hasta ese dia el deploy contestaba 200 con
   `motivo: "sin_proveedor"` —el comportamiento correcto de ING-6, y testeado—
   pero no extraia nada. No estaba por una razon que sigue siendo cierta: las
   credenciales de demo de este Readme son publicas, y con la clave puesta
   cualquiera que entre puede gastar del credito de la cuenta. Se subio igual
   para que la correccion vea la ingesta funcionando, con el saldo acotado y
   sabiendo que se revierte sacando la variable.
2. ~~FE-5~~: **hecho el 3-dic, y la mitad de imagen el 7-dic**. La pantalla
   existe, se llega desde el grupo con "Pegar un mensaje o una foto", acepta
   las dos entradas, y un campo dudoso no se puede dar por bueno sin
   confirmarlo. Entrega los valores al formulario de FE-4 en vez de crear el
   gasto: el reparto se decide en un solo lugar.

Asi que ya no falta nada: la ingesta figura en las secciones 2 y 4 como el resto
de lo que se puede demostrar. Si en algun momento se saca la variable, el deploy
vuelve a contestar "La lectura automatica no esta disponible" —que es el
comportamiento correcto y no una falla— y esta seccion vuelve a ser la verdad.

### Frontend

| ID | Titulo | Criterio de hecho |
|---|---|---|
| **FE-1** ✅ | Autenticacion y rutas protegidas | Sin parpadeo al recargar con sesion valida |
| **FE-2** ✅ | Lista de grupos y alta de grupo | Estados de vacio, carga y error cubiertos |
| **FE-3** ✅ | Vista de grupo con saldos | Signo legible sin depender solo del color |
| **FE-4** ✅ | Formulario de gasto con los tres modos | El error de suma se muestra en el campo que corresponde |
| **FE-5** ✅ | Flujo de borrador desde texto o imagen | Los dos caminos, en la misma pantalla (`src/paginas/BorradorDesdeTexto.tsx`). El boton de seguir no se puede apretar hasta confirmar **cada** campo que vino en confianza baja —editarlo tambien cuenta—, y **cuando no hay ninguno no se pide nada**, para que la confirmacion no se vuelva un tramite que se tilda sin leer. Cada motivo de ING-6 dice algo distinto y todos dejan el camino manual a la vista. Desde una foto se agregan las dos consecuencias de que la entrada sea una imagen, dichas donde se puede actuar: **el aviso de que la foto se manda sin filtrar va antes del selector** (despues de mandarla ya no hay decision que tomar) y el monto, por ING-4 sobre una entrada vacia, **siempre llega en baja**, asi que la confirmacion se dispara siempre en ese camino. El `422` de ING-3 se muestra con su mensaje, que dice cual de los cuatro problemas tiene el archivo. 23 tests y 20 mutantes |
| **FE-6** ✅ | Pantalla de cierre | Cada transferencia con alias copiable y accion de marcar como hecha |
| **FE-7** ✅ | Responsive de 320 a 1920 px | Medido, no revisado a ojo: `e2e/tests/responsive.spec.ts` compara `scrollWidth` con `clientWidth` en las 7 pantallas a 7 anchos (320, 360, 390, 768, 1024, 1440, 1920) |
| **FE-9** ✅ | Sumar un integrante desde la pantalla del grupo | Solo para administradores; los cuatro errores del endpoint tratados como cuatro cosas distintas, y el `404` de "ese mail no tiene cuenta" sin confundirlo con el de "este grupo no esta disponible" |
| **FE-8** ✅ | Accesibilidad | Las tres cosas con tres instrumentos distintos en `e2e/tests/accesibilidad.spec.ts`: axe-core con el perfil AA sobre las 7 pantallas a 1280 y a 320 px, el recorrido de Tab tabulando de verdad, y el error de login llegando en un `role="alert"` |

**Lo que FE-7 y FE-8 significan hoy, y lo que no.** Las dos pasaron en la primera
corrida, cuando las pantallas eran HTML semantico sin una sola linea de CSS: sin
anchos fijos nada podia desbordar, y con los colores por omision del navegador el
contraste era negro sobre blanco. Ese verde no era un merito. **El valor de estos
dos specs era ser la red para cuando el estilo entrara, y el estilo entro**: los
colores de `estilos.css` se eligieron contra esta vara y no a ojo, y los dos
archivos siguen en verde con la hoja aplicada —cero violaciones AA en las 7
pantallas a 1280 y a 320 px, y nada de scroll horizontal a 320—. Que la red
funciona esta medido con seis mutantes —un `width: 2000px`, una etiqueta
desapareada, el `role="alert"` sacado, un `tabIndex={-1}`, un gris `#bdbdbd`
sobre blanco y una pantalla que no se dibuja— y los seis se acusan.

Y el limite, que tambien hay que escribirlo: **axe-core encuentra del orden de un
tercio de los problemas reales de accesibilidad**. Un verde en FE-8 dice "ninguna
regla automatizable se rompe", no "accesible". El orden de lectura con un lector
de pantalla real y el sentido de los textos alternativos **no los mide nadie en
este proyecto**.

### Calidad y entrega

| ID | Titulo | Criterio de hecho |
|---|---|---|
| **QA-1** ✅ | Tests de propiedad sobre el minimizador | ~1.400 casos generados por corrida: 400 contra la enumeracion de particiones (el optimo de verdad, no el que sale del mismo algoritmo) y 1.000 contra el verificador de DOM-7. El criterio original decia 10.000: el numero redondo no agregaba casos distintos, y el oraculo importa mas que la cantidad |
| **QA-2** ✅ | CI con lint, tipos y tests | La rama no mergea en rojo — `.github/workflows/ci.yml`, con Postgres 17 de servicio y el veredicto leido de la salida |
| **QA-3** ✅ | `.env.example` y documentacion de arranque | Clonar y levantar en limpio siguiendo solo el README |
| **QA-4** ✅ | Recorrido end-to-end del caso principal | Dos veces: por API (`backend/tests/functional/recorrido_completo.spec.ts`) y **por navegador** contra el servicio unico (`e2e/tests/recorrido.spec.ts`), de registrarse a marcar una transferencia como hecha. De esa corrida salen el video y las capturas de 1.3 |

---

## 11. Como correr el proyecto

### Entrar al sistema desplegado

**https://vaquita-production.up.railway.app**

| Entrar con | Contrasena |
| --- | --- |
| `ana@vaquita.example` | `vaquita-demo-fc7de1` |

Las otras cinco cuentas del grupo de prueba son `javier@`, `sol@`, `tomas@`,
`lucia@` y `nico@vaquita.example`, con la misma contrasena. Ana es la
administradora del grupo **Viaje a Bariloche**, que llega con **cinco gastos
cargados, uno de ellos anulado** —por eso la pantalla cuenta cuatro: el anulado
sigue en el historial y no mueve un centavo— y los saldos sin cerrar.

### El recorrido de cinco minutos

Si hay tiempo para una sola cosa, que sea la 3: es el nucleo del producto.

1. **Entrar** con `ana@vaquita.example`. Cae en **Tus grupos**, con el saldo de
   cada uno.
2. **Abrir "Viaje a Bariloche"**. Arriba, los totales; abajo, el saldo de cada
   integrante con el signo **en palabras** y no solo en color.
3. **"Ver cómo cierra"**. Es el plan minimo de transferencias, y dice cuantas se
   ahorran contra hacerlo de a pares. Cada una trae el alias de cobro listo para
   copiar, y **Tomas no tiene alias a proposito**: la transferencia se muestra
   igual, avisando que falta, en vez de esconder una deuda que existe.
4. **"Cargar un gasto"**. Los tres modos de division —partes iguales, montos
   exactos, porcentajes— con la cuenta en vivo: el boton no deja enviar mientras
   falte o sobre plata, y dice **cuanto**. Si el grupo ya repartio algo parecido,
   arriba del reparto aparece la sugerencia de ING-5 diciendo **en cuantos gastos
   se basa**; se ofrece, no se aplica.
5. **"Pegar un mensaje o una foto"**. Pegar, por ejemplo:
   `Compraste en DON JULIO por $ 128.400,00 el 05/12/2026`. El modelo devuelve
   un **borrador** —descripcion, monto y fecha, cada uno con su confianza— que se
   revisa mas abajo en la misma pantalla antes de volverse un gasto. Un campo que
   vino con confianza baja no se puede dar por bueno sin confirmarlo. "Seguir con
   el gasto" lleva al formulario del punto 4: **esta pantalla no crea el gasto**,
   porque el reparto se decide en un solo lugar.
   Si se pega un CBU o un alias, no sale de la aplicacion: la pantalla avisa que
   clase de dato se saco, nunca el dato (ING-7). Con una **foto** eso no se puede
   hacer, y se avisa **antes** de mandarla.

**Dos cosas que conviene mirar aunque no se note que estan:** el plan de cierre
se recalcula al marcar una transferencia como hecha, y la pantalla del grupo
nunca muestra saldos si no suman cero — en vez de eso avisa que algo esta mal.
Un numero que no cierra es peor que no tener numero.

No es un secreto que se filtra: son seis cuentas con datos generados en una base
descartable, creadas por `database/seeders/grupo_de_prueba_seeder.ts`, y la
contrasena sale de `SEED_PASSWORD` en el panel para que el valor publicado no
quede escrito en el repositorio. Tomas no tiene alias de cobro **a proposito**,
para que se vea que la pantalla de cierre pide el que falta en vez de ocultar la
transferencia.

> Clonar, copiar `.env.example` a `.env` y correr los comandos de abajo alcanza
> para tener el sistema entero andando con datos de prueba: la base, la API y las
> siete pantallas. El recorrido completo —crear el grupo, sumar gente, cargar
> gastos con los tres modos, ver los saldos y cerrar— se puede hacer desde el
> navegador; la semilla, ademas, deja un grupo de seis ya armado.

Hoy, de cero a ver el sistema funcionando:

```bash
cd backend
npm ci
cp .env.example .env
node ace generate:key
docker compose up -d          # Postgres 17 en el puerto 5433
node ace migration:run
node ace db:seed              # un grupo de 6 con gastos, reproducible
node ace serve
```

Y entonces, el camino que define el producto:

```bash
curl http://localhost:3333/api/v1/groups/11111111-1111-4111-8111-111111111111/settlement
```

Y el frontend, en otra terminal:

```bash
cd frontend
npm ci
npm run dev                   # Vite en 5173, con /api proxeado a 3333
```

Para ver el **unico servicio** —que es como se despliega— alcanza con construir
el frontend y abrir el backend solo:

```bash
cd frontend && npm run build  # deja el bundle en backend/public
cd ../backend && node ace serve
# http://localhost:3333 sirve la aplicacion, y /api/v1 la API
```

### Desplegarlo

La imagen construye las dos mitades y queda con un solo proceso:

```bash
docker build -t vaquita .
docker run -p 3333:3333 -e APP_KEY=... -e DATABASE_URL=... vaquita
```

Sobre una plataforma (Neon para la base, Railway para el servicio) el orden es
el que importa:

1. La base en Neon, y su `DATABASE_URL` copiada al panel del servicio.
2. En el servicio: `APP_KEY` generada aparte (`node ace generate:key`, **no** la
   del `.env.example`), `NODE_ENV=production`, `HOST=0.0.0.0`, `TZ=UTC`,
   `LOG_LEVEL=info`, `SEED_PASSWORD` con la contrasena que el README publica, y
   `ANTHROPIC_API_KEY` **si se quiere la ingesta andando**: sin ella el endpoint
   degrada con `motivo: "sin_proveedor"` y el resto del sistema funciona igual
   (lo que eso cuesta esta en 10.1).
   El `PORT` lo inyecta la plataforma: no se fija a mano.
3. El build sale de `railway.json`, que usa el `Dockerfile` de la raiz y corre
   `node ace migration:run --force` **antes** de arrancar, no en el arranque. El
   servicio tiene que apuntar a la rama `finalproject-la`, **no** a la rama por
   omision del repositorio, y el dominio al puerto que la plataforma inyecta.
4. Las credenciales de prueba, una sola vez y a mano:
   `node ace db:seed --files database/seeders/grupo_de_prueba_seeder.js`. No va
   en el arranque automatico: es idempotente, pero borra y recrea el grupo, y un
   reinicio perderia lo que alguien haya cargado probandolo.

Y el recorrido completo por navegador, que construye el frontend, levanta el
servicio unico y lo recorre de punta a punta:

```bash
cd e2e
npm ci
npx playwright install chromium
bash scripts/correr-e2e.sh      # deja el video en resultados/ y las capturas en capturas/
```

Contra un despliegue, sin construir ni levantar nada:

```bash
cd e2e && VAQUITA_URL=https://donde-este bash scripts/correr-e2e.sh --contra-url
```

Los conjuntos de pruebas:

```bash
cd backend
bash scripts/correr-suite.sh unit        # 298, dominio e ingesta, sin base
bash scripts/correr-suite.sh database    # 54, el esquema contra Postgres
bash scripts/correr-suite.sh functional  # 123, de la ruta HTTP a la base y de vuelta
cd ../frontend
bash scripts/correr-tests.sh             # 167, las pantallas sobre jsdom
cd ../e2e
bash scripts/correr-e2e.sh               # 24, el recorrido y las medidas de pantalla
```

Los envoltorios existen porque el veredicto se lee de la salida y no del codigo
de salida, que en Windows devuelve 1 con todo en verde; y terminan en 2 cuando
**no pudieron mirar**, para que un runner que no arranco no se informe como
"todo bien".

Los datos de la semilla son **generados, nunca reales**, y el grupo tiene un id
fijo para que esa URL no cambie.

Credenciales: el repositorio no contiene secretos. `.env.example` lista las
variables requeridas, vacias. Los datos de desarrollo son generados, no reales.

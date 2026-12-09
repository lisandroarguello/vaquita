import { test } from '@japa/runner'
import { palabrasSignificativas, sugerirParticipantes } from '#domain/sugerencia'
import type { RepartoPasado } from '#domain/sugerencia'

/**
 * ING-5 — el reparto que este grupo usa para esta clase de gasto.
 *
 * **Es determinista y no le pregunta a ningun modelo.** No es una limitacion:
 * es lo unico que hace que la sugerencia se pueda demostrar sin clave de API,
 * que se pueda testear sin red, y —lo que mas importa— que se pueda **explicar**
 * a quien la recibe. "Lo repartiste asi en los ultimos 4 gastos de nafta" es
 * una razon; "el modelo cree que" no es nada que alguien pueda discutir cuando
 * esta repartiendo plata entre amigos.
 *
 * El esquema no tiene categorias de gasto, asi que **el "tipo" lo define la
 * descripcion**: dos gastos son del mismo tipo si comparten alguna palabra que
 * signifique algo. Es grueso a proposito. La alternativa —inventar un
 * clasificador— seria inventar tambien sus errores, y un error de clasificacion
 * aca se ve como un reparto que la persona no pidio.
 *
 * Las dos reglas que ordenan todo lo demas:
 *
 * - **Lo especifico le gana a lo frecuente.** Si hay gastos parecidos al que se
 *   esta cargando, la sugerencia sale de **esos**, aunque sean minoria en el
 *   grupo. La costumbre del grupo entero es el ultimo recurso, no el primero.
 * - **Nunca inventa un reparto.** Todo lo que propone salio tal cual de un
 *   gasto que existe. Sin historial no hay sugerencia, y eso es un resultado
 *   —`null`— y no un error: un grupo nuevo no tiene costumbres todavia.
 */

const ANA = 'ana'
const BRUNO = 'bruno'
const CARLA = 'carla'

function gasto(descripcion: string, participantes: string[], fecha = '2026-11-01'): RepartoPasado {
  return { descripcion, participantes, fecha }
}

test.group('ING-5 | cuando no hay de donde sacarla', () => {
  test('un grupo sin gastos no recibe una sugerencia inventada', ({ assert }) => {
    assert.isNull(sugerirParticipantes('Nafta', []))
  })

  test('un historial donde ningun gasto tiene participantes tampoco', ({ assert }) => {
    // Defensivo, pero el caso existe: un gasto anulado puede quedar sin partes.
    assert.isNull(sugerirParticipantes('Nafta', [gasto('Nafta', [])]))
  })
})

test.group('ING-5 | la costumbre del grupo', () => {
  test('propone el conjunto que mas se repite', ({ assert }) => {
    const sugerencia = sugerirParticipantes('Cualquier cosa nueva', [
      gasto('Super', [ANA, BRUNO]),
      gasto('Verduleria', [ANA, BRUNO]),
      gasto('Remis', [ANA, BRUNO, CARLA]),
    ])

    assert.deepEqual(sugerencia?.participantes, [ANA, BRUNO])
    assert.equal(sugerencia?.base, 'grupo')
    // En cuantos gastos se basa, para poder decirselo a la persona. Una
    // sugerencia sin ese numero pide confianza sin dar con que medirla.
    assert.equal(sugerencia?.sobreCuantosGastos, 2)
  })

  test('el orden en que vinieron los participantes no cambia el conjunto', ({ assert }) => {
    const sugerencia = sugerirParticipantes('Nuevo', [
      gasto('Super', [ANA, BRUNO]),
      gasto('Feria', [BRUNO, ANA]),
      gasto('Remis', [CARLA]),
    ])

    // Si el orden contara, estos dos serian dos conjuntos distintos de uno cada
    // uno, y ganaria el de Carla por ser el ultimo. El reparto no es una lista.
    assert.deepEqual(sugerencia?.participantes, [ANA, BRUNO])
    assert.equal(sugerencia?.sobreCuantosGastos, 2)
  })

  test('un participante repetido en un gasto no lo cuenta dos veces', ({ assert }) => {
    const sugerencia = sugerirParticipantes('Nuevo', [gasto('Super', [ANA, ANA, BRUNO])])

    assert.deepEqual(sugerencia?.participantes, [ANA, BRUNO])
  })

  test('empate de frecuencia: gana el del gasto mas reciente', ({ assert }) => {
    const sugerencia = sugerirParticipantes('Nuevo', [
      gasto('Super', [ANA, BRUNO], '2026-11-01'),
      gasto('Remis', [ANA, CARLA], '2026-11-20'),
    ])

    /**
     * Con dos conjuntos usados una vez cada uno, "el mas frecuente" no alcanza
     * para elegir. El desempate es la fecha y no el azar del orden de la
     * consulta: una sugerencia que cambia entre dos llamadas iguales no se
     * puede explicar ni testear.
     */
    assert.deepEqual(sugerencia?.participantes, [ANA, CARLA])
  })
})

test.group('ING-5 | lo especifico le gana a lo frecuente', () => {
  const HISTORIAL = [
    gasto('Super del lunes', [ANA, BRUNO]),
    gasto('Super del jueves', [ANA, BRUNO]),
    gasto('Super del sabado', [ANA, BRUNO]),
    gasto('Nafta de la ida', [ANA, CARLA]),
  ]

  test('con un gasto parecido, la sugerencia sale de ese y no del grupo', ({ assert }) => {
    const sugerencia = sugerirParticipantes('Nafta de la vuelta', HISTORIAL)

    // [ANA, BRUNO] es tres veces mas frecuente, y pierde: para la nafta, este
    // grupo reparte distinto, y eso es exactamente lo que el ticket pide.
    assert.deepEqual(sugerencia?.participantes, [ANA, CARLA])
    assert.equal(sugerencia?.base, 'descripcion')
    assert.equal(sugerencia?.sobreCuantosGastos, 1)
  })

  test('sin ningun parecido cae a la costumbre del grupo', ({ assert }) => {
    const sugerencia = sugerirParticipantes('Entradas del teatro', HISTORIAL)

    assert.deepEqual(sugerencia?.participantes, [ANA, BRUNO])
    assert.equal(sugerencia?.base, 'grupo')
  })

  test('mayusculas y tildes no cambian el parecido', ({ assert }) => {
    const sugerencia = sugerirParticipantes('CAFÉ de la mañana', [
      gasto('Cafe con Bruno', [ANA, BRUNO]),
      gasto('Super', [ANA, CARLA]),
      gasto('Feria', [ANA, CARLA]),
    ])

    assert.equal(sugerencia?.base, 'descripcion')
    assert.deepEqual(sugerencia?.participantes, [ANA, BRUNO])
  })

  test('las palabras vacias no hacen parecido a dos gastos distintos', ({ assert }) => {
    const sugerencia = sugerirParticipantes('Entradas para todos', [
      gasto('Nafta para todos', [ANA, CARLA]),
      gasto('Super', [ANA, BRUNO]),
      gasto('Feria', [ANA, BRUNO]),
    ])

    /**
     * "para" y "todos" aparecen en los dos y no significan nada: si contaran,
     * cualquier par de descripciones en español seria "del mismo tipo" y la
     * regla de lo especifico se dispararia siempre, con el primer gasto que
     * tuviera un "de" en el medio.
     */
    assert.equal(sugerencia?.base, 'grupo')
    assert.deepEqual(sugerencia?.participantes, [ANA, BRUNO])
  })

  test('una palabra de tres letras no alcanza para parecerse', ({ assert }) => {
    const sugerencia = sugerirParticipantes('Pan del domingo', [
      gasto('Pan y queso', [ANA, CARLA]),
      gasto('Super', [ANA, BRUNO]),
      gasto('Feria', [ANA, BRUNO]),
    ])

    assert.equal(sugerencia?.base, 'grupo')
  })
})

test.group('ING-5 | lo que la sugerencia nunca hace', () => {
  test('nunca propone a alguien que no estuvo en ningun gasto', ({ assert }) => {
    const historial = [gasto('Super', [ANA, BRUNO]), gasto('Nafta', [ANA, CARLA])]
    const conocidos = new Set([ANA, BRUNO, CARLA])

    for (const descripcion of ['Super', 'Nafta', 'Entradas', '', '   ']) {
      const sugerencia = sugerirParticipantes(descripcion, historial)
      for (const quien of sugerencia?.participantes ?? []) {
        assert.isTrue(conocidos.has(quien), `${quien} no salio de ningun gasto`)
      }
    }
  })

  test('una descripcion vacia no se parece a nada y cae al grupo', ({ assert }) => {
    const sugerencia = sugerirParticipantes('', [
      gasto('Super', [ANA, BRUNO]),
      gasto('Feria', [ANA, BRUNO]),
      gasto('Nafta', [ANA, CARLA]),
    ])

    // Sin texto no hay tipo de gasto. Lo que no puede pasar es que "sin texto"
    // se parezca a todo y la regla de lo especifico elija el primero que haya.
    assert.equal(sugerencia?.base, 'grupo')
    assert.deepEqual(sugerencia?.participantes, [ANA, BRUNO])
  })
})

test.group('ING-5 | que palabra significa algo', () => {
  test('saca las vacias, las cortas y la puntuacion', ({ assert }) => {
    assert.deepEqual(palabrasSignificativas('Nafta para todos, con el auto de Ana'), [
      'nafta',
      'auto',
    ])
  })

  test('normaliza tildes y mayusculas', ({ assert }) => {
    assert.deepEqual(palabrasSignificativas('CAFÉ y Almuerzo'), ['cafe', 'almuerzo'])
  })

  test('los numeros del texto no son palabras de tipo', ({ assert }) => {
    // "Super 2500" y "Remis 2500" no son el mismo tipo de gasto: el numero es
    // el monto, y dos montos iguales no dicen nada sobre quienes participaron.
    assert.deepEqual(palabrasSignificativas('Super 2500'), ['super'])
  })
})

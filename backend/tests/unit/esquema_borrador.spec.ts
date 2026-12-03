import { test } from '@japa/runner'
import { parsearBorrador } from '#ingesta/esquema_borrador'

/**
 * ING-1 — el esquema del borrador y su contrato.
 *
 * Zod y no VineJS, y el motivo esta en el CLAUDE.md del proyecto: VineJS valida
 * la **frontera HTTP** —datos con forma, y lanza— mientras que esto es parsear
 * **JSON hostil que escribio un modelo**. Lo que se necesita ahi es un
 * `safeParse` inspeccionable: el resultado se mira, se decide y se degrada. Una
 * excepcion en el medio de la tuberia de ingesta terminaria en un 500, que es
 * exactamente lo que ING-6 prohibe.
 *
 * El criterio de hecho del ticket es una sola frase —"salida del LLM que no
 * valida se rechaza sin persistir nada"— y la forma mas fuerte de cumplirla es
 * estructural: **en este modulo no hay un solo import de un repositorio**. No
 * hay nada que persistir aunque uno quisiera.
 *
 * La mitad valiosa de este archivo son las entradas adversariales. Un modelo no
 * devuelve JSON malo de una sola forma: lo envuelve en markdown, lo trunca a la
 * mitad, manda el monto como texto, se olvida un campo, contesta vacio, o
 * contesta una disculpa en prosa.
 */

const COMPLETO = {
  descripcion: { valor: 'Supermercado', confianza: 'alta' },
  monto_cents: { valor: 1_545_000, confianza: 'alta' },
  fecha: { valor: '2026-11-28', confianza: 'media' },
  pagador: { valor: 'Ana', confianza: 'baja' },
}

const json = (objeto: unknown) => JSON.stringify(objeto)

test.group('ING-1 | lo que valida', () => {
  test('un borrador completo pasa y conserva valor y confianza', ({ assert }) => {
    const r = parsearBorrador(json(COMPLETO))
    assert.isTrue(r.ok)
    if (!r.ok) return
    assert.equal(r.borrador.descripcion.valor, 'Supermercado')
    assert.equal(r.borrador.monto_cents.valor, 1_545_000)
    assert.equal(r.borrador.monto_cents.confianza, 'alta')
    assert.equal(r.borrador.pagador?.confianza, 'baja')
  })

  test('la fecha y el pagador pueden venir en null: el modelo no los encontro', ({ assert }) => {
    /**
     * `null` en el campo entero, y no un `valor: null` con confianza. "No lo
     * encontre" no es un valor con poca confianza: es la ausencia del dato, y
     * la pantalla tiene que poder distinguirlo para pedirlo.
     */
    const r = parsearBorrador(json({ ...COMPLETO, fecha: null, pagador: null }))
    assert.isTrue(r.ok)
    if (!r.ok) return
    assert.isNull(r.borrador.fecha)
    assert.isNull(r.borrador.pagador)
  })

  test('los campos que el esquema no conoce se descartan sin fallar', ({ assert }) => {
    /**
     * Un modelo agrega campos: `notas`, `moneda_detectada`, `razonamiento`. Que
     * eso tire el borrador entero seria fragil por nada —el dato que importa
     * esta igual— asi que se descartan. Lo que **no** se tolera es un campo que
     * el esquema conoce con un valor que no cumple: ahi si se rechaza.
     */
    const r = parsearBorrador(json({ ...COMPLETO, notas: 'parece un ticket', razonamiento: 'x' }))
    assert.isTrue(r.ok)
    if (!r.ok) return
    assert.notProperty(r.borrador, 'notas')
  })
})

test.group('ING-1 | el JSON que no es JSON', () => {
  test('envuelto en un bloque de markdown se desenvuelve', ({ assert }) => {
    // Es la respuesta mas comun de todas: el modelo explica y despues cita.
    const crudo = '```json\n' + json(COMPLETO) + '\n```'
    assert.isTrue(parsearBorrador(crudo).ok)
  })

  test('con prosa alrededor tambien', ({ assert }) => {
    const crudo = `Claro, esto es lo que extraje:\n${json(COMPLETO)}\n¿Te sirve asi?`
    assert.isTrue(parsearBorrador(crudo).ok)
  })

  test('truncado a la mitad se rechaza como "no es json"', ({ assert }) => {
    const r = parsearBorrador(json(COMPLETO).slice(0, 40))
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'no_es_json')
  })

  test('una respuesta vacia o en blanco se rechaza', ({ assert }) => {
    for (const crudo of ['', '   ', '\n\n']) {
      const r = parsearBorrador(crudo)
      assert.isFalse(r.ok)
      if (r.ok) continue
      assert.equal(r.motivo, 'no_es_json')
    }
  })

  test('una disculpa en prosa, sin nada de JSON, se rechaza', ({ assert }) => {
    const r = parsearBorrador('Perdon, no puedo ayudarte con eso.')
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'no_es_json')
  })

  test('un JSON que es un arreglo y no un objeto se rechaza por esquema', ({ assert }) => {
    const r = parsearBorrador(json([COMPLETO]))
    assert.isFalse(r.ok)
  })
})

test.group('ING-1 | el dinero, con las reglas del dominio', () => {
  test('un monto con decimales se rechaza', ({ assert }) => {
    /**
     * La regla numero uno del proyecto: el dinero son centavos **enteros**. Un
     * modelo que devuelve 15450.75 "centavos" esta devolviendo pesos y medio
     * centavo, y dejarlo entrar es exactamente el camino por el que un float se
     * cuela al dominio.
     */
    const r = parsearBorrador(
      json({ ...COMPLETO, monto_cents: { valor: 15_450.75, confianza: 'alta' } })
    )
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'no_cumple_el_esquema')
  })

  test('un monto como texto se rechaza, incluso si parece un numero', ({ assert }) => {
    const r = parsearBorrador(
      json({ ...COMPLETO, monto_cents: { valor: '1545000', confianza: 'alta' } })
    )
    assert.isFalse(r.ok)
  })

  test('un monto cero o negativo se rechaza', ({ assert }) => {
    for (const valor of [0, -1, -1_545_000]) {
      assert.isFalse(
        parsearBorrador(json({ ...COMPLETO, monto_cents: { valor, confianza: 'alta' } })).ok
      )
    }
  })

  test('un monto fuera del rango seguro se rechaza por la misma puerta que el dominio', ({
    assert,
  }) => {
    /**
     * El limite no se escribe de nuevo aca: el esquema construye un `Money` y
     * se fija si el dominio lo acepta. Dos limites escritos en dos lados se
     * desincronizan, y el que manda es el del dominio.
     *
     * De paso, este test se escribio primero con `MAX_SAFE_INTEGER` y paso —es
     * decir, fallo como test—: el dominio acepta ese valor, y el que lo rechaza
     * es el siguiente. Queda el valor medido y no el que parecia obvio. Que la
     * ingesta no ponga un tope mas bajo propio es la misma decision de siempre:
     * el unico que decide que es un monto valido es `Money`.
     */
    const r = parsearBorrador(
      json({ ...COMPLETO, monto_cents: { valor: Number.MAX_SAFE_INTEGER + 2, confianza: 'alta' } })
    )
    assert.isFalse(r.ok)
  })
})

test.group('ING-1 | los campos que faltan o vienen mal', () => {
  test('sin descripcion se rechaza', ({ assert }) => {
    const { descripcion, ...sinDescripcion } = COMPLETO
    const r = parsearBorrador(json(sinDescripcion))
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'no_cumple_el_esquema')
    // El detalle nombra el campo: sin eso, depurar una respuesta rara del
    // modelo es leer JSON a ojo.
    assert.match(r.detalle, /descripcion/i)
  })

  test('sin monto se rechaza', ({ assert }) => {
    const sinMonto: Record<string, unknown> = { ...COMPLETO }
    delete sinMonto.monto_cents
    assert.isFalse(parsearBorrador(json(sinMonto)).ok)
  })

  test('un campo sin su confianza se rechaza', ({ assert }) => {
    /**
     * Es el caso que mas importa de este grupo. Si un campo pudiera llegar sin
     * confianza, ING-4 se cae en silencio: la pantalla no tendria con que
     * marcar lo dudoso y mostraria como seguro algo que el modelo adivino.
     */
    const r = parsearBorrador(json({ ...COMPLETO, monto_cents: { valor: 1_545_000 } }))
    assert.isFalse(r.ok)
  })

  test('una confianza que no es de las tres se rechaza', ({ assert }) => {
    const r = parsearBorrador(
      json({ ...COMPLETO, monto_cents: { valor: 1_545_000, confianza: 'bastante' } })
    )
    assert.isFalse(r.ok)
  })

  test('una descripcion vacia o demasiado larga se rechaza', ({ assert }) => {
    for (const valor of ['', '  ', 'x'.repeat(201)]) {
      assert.isFalse(
        parsearBorrador(json({ ...COMPLETO, descripcion: { valor, confianza: 'alta' } })).ok
      )
    }
  })

  test('una fecha con la forma correcta pero que no existe se rechaza', ({ assert }) => {
    /**
     * `2026-02-31` pasa cualquier expresion regular de `AAAA-MM-DD` y no es un
     * dia. Validar solo la forma dejaria entrar una fecha que la base rechaza
     * despues, con un error que no dice nada.
     */
    for (const valor of ['2026-02-31', '2026-13-01', '2026-00-10']) {
      assert.isFalse(parsearBorrador(json({ ...COMPLETO, fecha: { valor, confianza: 'alta' } })).ok)
    }
  })

  test('una fecha en otro formato se rechaza', ({ assert }) => {
    for (const valor of ['28/11/2026', '2026-11-28T00:00:00Z', 'ayer']) {
      assert.isFalse(parsearBorrador(json({ ...COMPLETO, fecha: { valor, confianza: 'alta' } })).ok)
    }
  })
})

/**
 * `sin_datos` — el modelo contesto que no hay nada que extraer.
 *
 * Esto no es una respuesta rota: es la respuesta que el prompt le pide cuando no
 * puede determinar el monto. Hasta el 3 de diciembre caia en `no_es_json`, que
 * es mentira —el modelo no contesto basura, contesto "no se puede"— y es el
 * motivo que FE-5 va a traducir a un mensaje. "No entendi el mensaje" y "fallo
 * el formato de la respuesta" no le piden lo mismo a quien esta mirando.
 *
 * Se encontro levantando la aplicacion y pegando una nota de verdad:
 * "Compramos el asado y la bebida, 23 mil y monedas". El modelo contesto `null`.
 */
test.group('ING-1 | cuando el modelo dice que no hay datos', () => {
  test('un null pelado es sin_datos y no no_es_json', ({ assert }) => {
    const r = parsearBorrador('null')
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'sin_datos')
  })

  test('tambien con espacios y saltos de linea alrededor', ({ assert }) => {
    const r = parsearBorrador('  null\n')
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'sin_datos')
  })

  test('tambien dentro de un bloque de markdown, que es como contesta a veces', ({ assert }) => {
    const r = parsearBorrador('```json\nnull\n```')
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'sin_datos')
  })

  test('y con el bloque de markdown precedido por un salto de linea', ({ assert }) => {
    /**
     * Este caso existe por un mutante: sacar el `trim()` **previo** a las
     * expresiones del markdown sobrevivia, porque el `trim()` final tapaba la
     * diferencia con las entradas que habia. Con un salto de linea adelante, el
     * ancla `^` del bloque ya no engancha y la diferencia se ve. Es la unica
     * entrada de este grupo que distingue los dos recortes.
     */
    const r = parsearBorrador('\n```json\nnull\n```\n')
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'sin_datos')
  })

  test('una frase que contiene la palabra null NO es sin_datos', ({ assert }) => {
    /**
     * El limite del reconocimiento, y va en un test porque es donde este cambio
     * se puede volver peligroso: si "null" se buscara por contenido, cualquier
     * explicacion del modelo que la mencione se informaria como "no hay datos" y
     * un fallo de formato quedaria escondido detras de un mensaje tranquilizador.
     * Un chequeo que muestra "no pude mirar" como "todo bien" es peor que no
     * tenerlo.
     */
    const r = parsearBorrador('No puedo extraer el gasto, devuelvo null')
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'no_es_json')
  })

  test('un objeto con los campos en null sigue siendo no_cumple_el_esquema', ({ assert }) => {
    // Distinto caso: aca el modelo si entrego un objeto, pero sin lo que el
    // borrador necesita. El esquema es el que tiene que rechazarlo, y el motivo
    // tiene que seguir nombrando al esquema.
    const r = parsearBorrador('{"descripcion":null,"monto_cents":null,"fecha":null,"pagador":null}')
    assert.isFalse(r.ok)
    if (r.ok) return
    assert.equal(r.motivo, 'no_cumple_el_esquema')
  })
})

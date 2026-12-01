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

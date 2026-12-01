import { test } from '@japa/runner'
import { extraerBorrador } from '#ingesta/extraer_borrador'
import type { ProveedorDeLlm } from '#ingesta/proveedor'
import { MENSAJES_BANCARIOS } from '../fixtures/ingesta/mensajes_bancarios.js'

/**
 * ING-2 — los diez mensajes bancarios.
 *
 * **Lo que este archivo prueba, dicho sin adornos:** que la tuberia completa
 * aguanta las diez formas en que llega un mensaje real y devuelve el borrador
 * que corresponde, con el dato sensible fuera. **No prueba que el modelo
 * extraiga bien**: las respuestas de las fixtures estan escritas a mano porque
 * todavia no hay clave de API con la que grabar las de verdad.
 *
 * El criterio del ticket dice "10 mensajes bancarios de prueba extraidos
 * correctamente". Con proveedor falso, lo que esta verificado es la mitad de la
 * tuberia que la aplicacion controla. La otra mitad —el modelo— la verifica
 * `ingesta_contrato.spec.ts`, que hoy no corre. Eso esta anotado en el Readme
 * como lo que falta y no como si estuviera hecho.
 */

const proveedorQueContesta = (respuesta: string): ProveedorDeLlm => ({
  nombre: 'fixture',
  async extraer() {
    return respuesta
  },
})

test.group('ING-2 | los diez mensajes', () => {
  for (const caso of MENSAJES_BANCARIOS) {
    test(caso.nombre, async ({ assert }) => {
      const r = await extraerBorrador(caso.entrada, proveedorQueContesta(caso.respuestaDelModelo))

      assert.isFalse(r.degradado, `degrado con motivo ${r.motivo}`)
      assert.isNotNull(r.borrador)
      if (r.borrador === null) return

      assert.equal(r.borrador.descripcion.valor, caso.esperado.descripcion)
      assert.equal(r.borrador.monto_cents.valor, caso.esperado.monto_cents)
      assert.equal(r.borrador.fecha?.valor ?? null, caso.esperado.fecha)
      assert.equal(r.borrador.pagador?.valor ?? null, caso.esperado.pagador)

      // El dato sensible de la entrada no viajo: el filtro lo encontro antes de
      // la llamada. Se verifica caso por caso y no una sola vez, porque es la
      // propiedad que no se puede perder al agregar un mensaje nuevo.
      assert.deepEqual(
        r.hallazgos.map((h) => h.clase),
        caso.enmascarado ?? []
      )
    })
  }

  test('son diez, no nueve', ({ assert }) => {
    // El criterio del ticket dice diez. Si alguien borra una fixture para que
    // pase la suite, esto lo acusa.
    assert.lengthOf(MENSAJES_BANCARIOS, 10)
  })
})

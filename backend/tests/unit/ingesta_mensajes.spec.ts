import { test } from '@japa/runner'
import { extraerBorrador } from '#ingesta/extraer_borrador'
import type { ProveedorDeLlm } from '#ingesta/proveedor'
import { MENSAJES_BANCARIOS } from '../fixtures/ingesta/mensajes_bancarios.js'

/**
 * ING-2 — los diez mensajes bancarios.
 *
 * **Lo que este archivo prueba, dicho sin adornos:** que la tuberia completa
 * aguanta las diez formas en que llega un mensaje real y devuelve el borrador
 * que corresponde, con el dato sensible fuera. Las respuestas de las fixtures
 * son **grabadas del modelo de verdad** (3 de diciembre de 2026), asi que lo
 * que entra a la tuberia aca es lo que contesta la API.
 *
 * **Lo que sigue sin probar:** que el modelo acierte manana. Una grabacion es
 * una foto, y este test corre con proveedor falso a proposito: tiene que fallar
 * cuando se rompe la tuberia, no cuando se cae la red. Al modelo lo mide
 * `tests/functional/ingesta_contrato.spec.ts`, que corre a mano con `LLM_TEST=1`
 * y una clave, y que paso contra la API el dia de la grabacion.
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

      // Donde el caso lo declara, la confianza del monto que sale de la tuberia
      // —la del modelo **despues** de la regla de ING-4— tambien se fija. Es lo
      // que hace que el caso de "12450 con cincuenta" sirva de algo: el modelo
      // dijo "alta" y lo que tiene que llegar a la pantalla es "baja".
      if (caso.confianzaDelMonto !== undefined) {
        assert.equal(r.borrador.monto_cents.confianza, caso.confianzaDelMonto)
      }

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

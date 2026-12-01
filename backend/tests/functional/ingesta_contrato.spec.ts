import { test } from '@japa/runner'
import { extraerBorrador } from '#ingesta/extraer_borrador'
import { proveedorDesdeEnv } from '#ingesta/proveedor_anthropic'
import { MENSAJES_BANCARIOS } from '../fixtures/ingesta/mensajes_bancarios.js'

/**
 * El unico test que le habla al modelo de verdad.
 *
 * **Apagado salvo que se pida explicitamente** (`LLM_TEST=1`), y no por
 * comodidad: un test de red contra un tercero que cobra por llamada no puede
 * estar en el camino de cada push. Seria lento, intermitente —un 429 pintaria
 * roja una rama sana— y una factura por cada rebase.
 *
 * Lo que verifica, que es exactamente lo que los 48 tests con proveedor falso
 * **no pueden** verificar:
 *
 * 1. que las cabeceras, el cuerpo y la version de la API sean los que la API
 *    espera hoy —un contrato con un tercero caduca sin avisar—;
 * 2. que la respuesta real pase el esquema de ING-1, que es la afirmacion de
 *    "el modelo devuelve JSON con la forma que le pedimos" puesta a prueba;
 * 3. y que el monto extraido sea el correcto en un caso donde se sabe cual es.
 *
 * **Como se corre, y cuando hay que correrlo:**
 *
 *     LLM_TEST=1 ANTHROPIC_API_KEY=... node ace test functional --files=ingesta_contrato
 *
 * Una vez antes de entregar, y cada vez que se toque el prompt o el esquema.
 * Mientras no se corra, lo honesto es decir que la extraccion real **no esta
 * verificada**, y asi esta escrito en el Readme.
 */

const PEDIDO = (process.env.LLM_TEST ?? '') !== ''
const HAY_CLAVE = (process.env.ANTHROPIC_API_KEY ?? '').trim() !== ''

test.group('contrato | contra la API de verdad', () => {
  test('el modelo contesta un borrador que cumple el esquema', async ({ assert }) => {
    const proveedor = proveedorDesdeEnv()
    assert.isNotNull(proveedor, 'no hay proveedor: falta ANTHROPIC_API_KEY')

    const caso = MENSAJES_BANCARIOS[0]
    const r = await extraerBorrador(caso.entrada, proveedor)

    // El motivo en el mensaje: si esto falla, lo primero que hay que saber es
    // si fue la red, el limite, el JSON o el esquema.
    assert.isFalse(r.degradado, `degrado con motivo ${r.motivo}`)
    assert.isNotNull(r.borrador)
    if (r.borrador === null) return

    /**
     * El monto se compara exacto y la descripcion no. El monto es el dato que
     * el producto no puede equivocar —es dinero— y esta textualmente en la
     * entrada, asi que exigirlo exacto es justo. La descripcion es una
     * reformulacion: pedir "Supermercado Coto" literal seria un test que falla
     * cuando el modelo escribe "Coto" y acerto igual.
     */
    assert.equal(r.borrador.monto_cents.valor, caso.esperado.monto_cents)
    assert.isNotEmpty(r.borrador.descripcion.valor)
    assert.oneOf(r.borrador.monto_cents.confianza, ['alta', 'media', 'baja'])
  })
    .timeout(30_000)
    .skip(!PEDIDO || !HAY_CLAVE, 'necesita LLM_TEST=1 y ANTHROPIC_API_KEY (se corre a mano)')
})

import { test } from '@japa/runner'
import { extraerBorrador } from '#ingesta/extraer_borrador'
import type { ProveedorDeLlm } from '#ingesta/proveedor'

/**
 * ING-6 y ING-2 — la tuberia de extraccion, con el proveedor inyectado.
 *
 * **La inyeccion del proveedor es lo unico que hace testeable algo no
 * determinista.** Con el proveedor adentro, cada test de esta tuberia seria una
 * llamada por red a un modelo que contesta distinto cada vez: lento, caro y sin
 * forma de provocar un timeout o un 429 a voluntad. Con el proveedor afuera, los
 * ocho caminos de abajo son instantaneos y exactos.
 *
 * Lo que se verifica aca **no es que el modelo extraiga bien** —eso no lo puede
 * probar ningun test con un proveedor falso, y esta dicho en el Readme—: es que
 * la aplicacion se comporte bien ante cada una de las formas en que un modelo
 * puede arruinarle el dia. Que son muchas mas que "funciono / no funciono".
 */

const RESPUESTA_VALIDA = JSON.stringify({
  descripcion: { valor: 'Supermercado', confianza: 'alta' },
  monto_cents: { valor: 1_545_000, confianza: 'alta' },
  fecha: { valor: '2026-11-28', confianza: 'media' },
  pagador: null,
})

/** Un proveedor que contesta lo que se le diga, y anota lo que recibio. */
function proveedorQueContesta(respuesta: string) {
  const recibido: string[] = []
  const proveedor: ProveedorDeLlm = {
    nombre: 'falso',
    async extraer(pedido) {
      recibido.push(pedido.usuario)
      return respuesta
    },
  }
  return { proveedor, recibido }
}

function proveedorQueFalla(error: unknown): ProveedorDeLlm {
  return {
    nombre: 'falso-que-falla',
    async extraer() {
      throw error
    },
  }
}

test.group('ING-2 | el camino que funciona', () => {
  test('una respuesta valida vuelve como borrador, sin degradar', async ({ assert }) => {
    const { proveedor } = proveedorQueContesta(RESPUESTA_VALIDA)
    const r = await extraerBorrador('Compre en el super 15450,00', proveedor)
    assert.isFalse(r.degradado)
    assert.isUndefined(r.motivo)
    assert.equal(r.borrador?.monto_cents.valor, 1_545_000)
  })

  test('el texto del usuario llega al modelo', async ({ assert }) => {
    const { proveedor, recibido } = proveedorQueContesta(RESPUESTA_VALIDA)
    await extraerBorrador('Compre en el super 15450,00', proveedor)
    assert.lengthOf(recibido, 1)
    assert.include(recibido[0], 'Compre en el super')
  })
})

test.group('ING-7 | el filtro corre a los dos lados de la llamada', () => {
  test('el dato sensible NO sale del sistema: se enmascara antes de llamar', async ({ assert }) => {
    /**
     * Este es el test que justifica el ticket entero. Lo que se verifica no es
     * que el resultado final este limpio —eso tambien lo lograria filtrar solo
     * la salida— sino que **lo que recibio el proveedor** ya estaba enmascarado.
     * Si este test se pone en verde filtrando despues de la llamada, el CBU ya
     * viajo a un tercero y el ticket esta incumplido con los tests en verde.
     */
    const { proveedor, recibido } = proveedorQueContesta(RESPUESTA_VALIDA)
    const r = await extraerBorrador('Transferi a 0170099220000067797470 por el super', proveedor)
    assert.notInclude(recibido[0], '0170099220000067797470')
    assert.include(recibido[0], '[cbu]')
    assert.deepInclude(r.hallazgos, { clase: 'cbu', largo: 22 })
  })

  test('y tampoco entra: lo que el modelo devuelva se filtra de vuelta', async ({ assert }) => {
    /**
     * La segunda pasada no es redundante: un modelo puede inventar un numero
     * con forma de CBU, o reconstruirlo de un texto que la primera pasada no
     * reconocio. Sin esta pasada, ese dato queda guardado en el borrador.
     */
    const conCbu = JSON.stringify({
      descripcion: { valor: 'Pago a 0170099220000067797470', confianza: 'alta' },
      monto_cents: { valor: 1_000, confianza: 'alta' },
      fecha: null,
      pagador: null,
    })
    const { proveedor } = proveedorQueContesta(conCbu)
    const r = await extraerBorrador('cualquier cosa', proveedor)
    assert.equal(r.borrador?.descripcion.valor, 'Pago a [cbu]')
  })
})

test.group('ING-4 | la regla determinista corre dentro de la tuberia', () => {
  test('el modelo dice alta, el monto no esta en el texto, vuelve baja', async ({ assert }) => {
    /**
     * La regla esta testeada aparte en `confianza_del_monto.spec.ts`. Lo que se
     * verifica aca es lo otro, que ningun test de esa funcion puede ver: que
     * **este enchufada**. Una regla correcta que nadie llama es el bug que no
     * deja rastro.
     */
    const { proveedor } = proveedorQueContesta(RESPUESTA_VALIDA) // dice 1.545.000 y "alta"
    const r = await extraerBorrador('un gasto del finde, no digo cuanto', proveedor)
    assert.isFalse(r.degradado)
    assert.equal(r.borrador?.monto_cents.confianza, 'baja')
  })

  test('con el monto en el texto, la confianza del modelo se respeta', async ({ assert }) => {
    const { proveedor } = proveedorQueContesta(RESPUESTA_VALIDA)
    const r = await extraerBorrador('Compre en el super $ 15.450,00', proveedor)
    assert.equal(r.borrador?.monto_cents.confianza, 'alta')
  })

  test('se compara contra el texto filtrado y no contra el original', async ({ assert }) => {
    /**
     * El numero esta en la entrada **adentro de lo que el filtro enmascara**:
     * `15450.ana` es un alias y se va como `[alias]`. Entonces el modelo nunca
     * vio ese 15450, y que la confianza quede "alta" por un numero que no
     * estuvo en el pedido seria mentir sobre de donde salio el dato. Comparando
     * contra el texto filtrado, baja.
     *
     * (El primer intento de este test usaba el CBU, suponiendo que el monto
     * podia coincidir con un pedazo de sus 22 digitos. No: el CBU entra como un
     * solo numero de 22 cifras y la regla lo descarta por largo, asi que el test
     * no distinguia nada. Medido antes de cambiar el codigo.)
     */
    const { proveedor } = proveedorQueContesta(RESPUESTA_VALIDA) // 1.545.000, "alta"
    const r = await extraerBorrador('transferi al alias 15450.ana por el asado', proveedor)
    assert.isFalse(r.degradado)
    assert.equal(r.borrador?.monto_cents.confianza, 'baja')
  })

  test('un monto de 13 cifras en la respuesta degrada en vez de colarse', async ({ assert }) => {
    /**
     * Un efecto medido del orden de la tuberia, que conviene tener fijado: la
     * segunda pasada del filtro corre sobre el **texto** de la respuesta, antes
     * de parsearlo. Un monto de 13 a 19 digitos que pase Luhn tiene la forma de
     * una tarjeta, y el filtro lo reemplaza por `[tarjeta]` dejando un JSON que
     * ya no es JSON: la ingesta degrada con `no_es_json`.
     *
     * Se deja asi a proposito. Lo contrario —parsear antes de filtrar, o
     * excluir los numeros que estan en campos numericos— seria mas preciso y
     * abriria el camino a que un numero sensible llegue al borrador. El costo es
     * que un gasto de mas de diez mil millones de pesos no se puede ingerir por
     * texto, y es un costo que no le pasa a nadie.
     */
    const enorme = JSON.stringify({
      descripcion: { valor: 'Transferencia', confianza: 'alta' },
      monto_cents: { valor: 1_700_099_220_000, confianza: 'alta' },
      fecha: null,
      pagador: null,
    })
    const { proveedor } = proveedorQueContesta(enorme)
    const r = await extraerBorrador('un numero enorme', proveedor)
    assert.isTrue(r.degradado)
    assert.equal(r.motivo, 'no_es_json')
  })
})

test.group('ING-6 | ninguna falla del modelo es una falla de la aplicacion', () => {
  test('timeout: no espera para siempre, degrada y dice por que', async ({ assert }) => {
    const nuncaContesta: ProveedorDeLlm = {
      nombre: 'falso-colgado',
      extraer: (_pedido, señal) =>
        new Promise((_, rechazar) => {
          // Un proveedor de verdad corta cuando se le aborta la señal. El falso
          // imita eso, que es justamente el contrato que se esta verificando.
          señal.addEventListener('abort', () => rechazar(señal.reason))
        }),
    }
    const r = await extraerBorrador('texto', nuncaContesta, { msDeEspera: 40 })
    assert.isTrue(r.degradado)
    assert.equal(r.motivo, 'timeout')
    assert.isNull(r.borrador)
  })

  test('un proveedor que ignora la señal tampoco cuelga la respuesta', async ({ assert }) => {
    /**
     * La diferencia con el test de arriba importa: si el `AbortController` fuera
     * lo unico que corta, un proveedor con un bug —o una libreria que no mira la
     * señal— dejaria el pedido HTTP colgado los 15 segundos de todas formas. La
     * espera se resuelve por carrera, no por confianza en el proveedor.
     */
    const sordo: ProveedorDeLlm = {
      nombre: 'falso-sordo',
      extraer: () => new Promise(() => {}),
    }
    const r = await extraerBorrador('texto', sordo, { msDeEspera: 40 })
    assert.isTrue(r.degradado)
    assert.equal(r.motivo, 'timeout')
  })

  test('un 429 se distingue de un problema de red', async ({ assert }) => {
    const limite = Object.assign(new Error('rate limited'), { status: 429 })
    const porLimite = await extraerBorrador('t', proveedorQueFalla(limite))
    assert.equal(porLimite.motivo, 'limite')

    const caida = await extraerBorrador('t', proveedorQueFalla(new Error('ECONNREFUSED')))
    assert.equal(caida.motivo, 'red')
  })

  test('un JSON invalido degrada con el motivo del parseo, no con "red"', async ({ assert }) => {
    const { proveedor } = proveedorQueContesta('Perdon, no puedo ayudarte con eso')
    const r = await extraerBorrador('t', proveedor)
    assert.isTrue(r.degradado)
    assert.equal(r.motivo, 'no_es_json')
  })

  test('"no hay datos" llega a la pantalla como sin_datos, no como JSON roto', async ({
    assert,
  }) => {
    /**
     * El caso salio de levantar la aplicacion y pegar una nota de verdad:
     * "Compramos el asado y la bebida, 23 mil y monedas, lo puso Sol el viernes".
     * El modelo contesto `null`, que es lo que el prompt le pide cuando no puede
     * determinar el monto, y la tuberia lo informaba como `no_es_json`: le echaba
     * la culpa al formato de una respuesta que habia obedecido.
     *
     * El motivo es lo unico que FE-5 tiene para decidir que mensaje mostrar, asi
     * que un motivo que miente es una pantalla que miente.
     */
    const { proveedor } = proveedorQueContesta('null')
    const r = await extraerBorrador('23 mil y monedas', proveedor)
    assert.isTrue(r.degradado)
    assert.equal(r.motivo, 'sin_datos')
    assert.isNull(r.borrador)
  })

  test('una respuesta que no cumple el esquema degrada y no persiste nada', async ({ assert }) => {
    const { proveedor } = proveedorQueContesta(JSON.stringify({ descripcion: 'sin confianza' }))
    const r = await extraerBorrador('t', proveedor)
    assert.equal(r.motivo, 'no_cumple_el_esquema')
    assert.isNull(r.borrador)
  })

  test('sin proveedor configurado degrada y no llama a nadie', async ({ assert }) => {
    /**
     * Es el estado real del proyecto mientras no haya clave de API, y tiene que
     * ser un 200 degradado y no un 500: la pantalla de carga manual sigue
     * siendo usable, que es literalmente el criterio de ING-6.
     */
    const r = await extraerBorrador('t', null)
    assert.isTrue(r.degradado)
    assert.equal(r.motivo, 'sin_proveedor')
    assert.isNull(r.borrador)
  })

  test('un proveedor que tira algo que no es un Error tampoco rompe', async ({ assert }) => {
    // Pasa de verdad: una libreria que rechaza con un string, o con undefined.
    for (const bomba of ['boom', undefined, { raro: true }]) {
      const r = await extraerBorrador('t', proveedorQueFalla(bomba))
      assert.isTrue(r.degradado)
      assert.equal(r.motivo, 'red')
    }
  })

  test('extraerBorrador no lanza nunca: siempre devuelve un resultado', async ({ assert }) => {
    /**
     * La afirmacion central de ING-6, escrita como test aparte porque es la que
     * el controlador da por cierta para no poner un try/catch alrededor. Si
     * algun dia esta funcion lanza, el endpoint contesta 500 y el ticket queda
     * incumplido sin que ningun otro test se entere.
     */
    for (const proveedor of [
      null,
      proveedorQueFalla(new Error('x')),
      proveedorQueContesta('').proveedor,
    ]) {
      const r = await extraerBorrador('t', proveedor, { msDeEspera: 20 })
      assert.isTrue(r.degradado)
    }
  })
})

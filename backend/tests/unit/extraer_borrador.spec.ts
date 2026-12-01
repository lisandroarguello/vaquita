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

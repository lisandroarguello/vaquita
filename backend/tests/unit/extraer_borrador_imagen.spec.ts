import { test } from '@japa/runner'
import { extraerBorradorDeImagen } from '#ingesta/extraer_borrador'
import type { ImagenParaElModelo } from '#ingesta/imagen'
import type { PedidoDeExtraccion, ProveedorDeLlm } from '#ingesta/proveedor'

/**
 * ING-3 — la tuberia de extraccion cuando la entrada es una foto.
 *
 * Comparte con ING-2 todo lo que se puede compartir —la espera maxima, la
 * clasificacion del error, el filtro de la salida, el parseo— y se separa en
 * las dos cosas donde una foto **no** es un texto:
 *
 * 1. **ING-7 no se puede aplicar a la entrada.** Un CBU en una foto son pixeles;
 *    no hay nada que enmascarar antes de mandarla. Eso no se disimula: el
 *    resultado dice `filtradaLaEntrada: false`, para que la pantalla pueda
 *    avisar que lo que se manda sale tal cual. El filtro de la **salida** sigue
 *    corriendo, y es el que agarra el CBU que el modelo transcriba del ticket.
 *
 * 2. **ING-4 no tiene texto contra el que comparar.** La regla del monto busca
 *    el numero en la entrada que vio el modelo; de una imagen no hay entrada de
 *    texto. Saltearla dejaria pasar el "alta" que el modelo se pone solo, que es
 *    exactamente lo que ING-4 existe para no creer. Asi que **el monto leido de
 *    una foto siempre queda en `baja`** y FE-5 obliga a confirmarlo. Es la
 *    consecuencia de aplicar la misma regla, no una regla nueva.
 */

const PNG: ImagenParaElModelo = {
  medio: 'image/png',
  base64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString('base64'),
}

const RESPUESTA_VALIDA = JSON.stringify({
  descripcion: { valor: 'Ferreteria', confianza: 'alta' },
  monto_cents: { valor: 1_545_000, confianza: 'alta' },
  fecha: { valor: '2026-12-01', confianza: 'alta' },
  pagador: null,
})

function proveedorQueContesta(respuesta: string) {
  const recibido: PedidoDeExtraccion[] = []
  const proveedor: ProveedorDeLlm = {
    nombre: 'falso',
    async extraer(pedido) {
      recibido.push(pedido)
      return respuesta
    },
  }
  return { proveedor, recibido }
}

test.group('ING-3 | el camino que funciona', () => {
  test('una respuesta valida vuelve como borrador, sin degradar', async ({ assert }) => {
    const { proveedor } = proveedorQueContesta(RESPUESTA_VALIDA)
    const r = await extraerBorradorDeImagen(PNG, proveedor)
    assert.isFalse(r.degradado)
    assert.isUndefined(r.motivo)
    assert.equal(r.borrador?.monto_cents.valor, 1_545_000)
  })

  test('la imagen llega al proveedor, con su medio', async ({ assert }) => {
    const { proveedor, recibido } = proveedorQueContesta(RESPUESTA_VALIDA)
    await extraerBorradorDeImagen(PNG, proveedor)
    assert.lengthOf(recibido, 1)
    assert.deepEqual(recibido[0].imagen, PNG)
  })

  test('el prompt de imagen no es el de texto: pide leer el ticket', async ({ assert }) => {
    const { proveedor, recibido } = proveedorQueContesta(RESPUESTA_VALIDA)
    await extraerBorradorDeImagen(PNG, proveedor)
    assert.match(recibido[0].sistema, /foto|imagen|ticket|comprobante/i)
  })

  test('el monto de una foto queda en confianza baja aunque el modelo diga alta', async ({
    assert,
  }) => {
    const { proveedor } = proveedorQueContesta(RESPUESTA_VALIDA)
    const r = await extraerBorradorDeImagen(PNG, proveedor)
    assert.equal(r.borrador?.monto_cents.confianza, 'baja')
  })

  test('los otros campos conservan la confianza que informo el modelo', async ({ assert }) => {
    // El contrapeso del test anterior: si se bajara todo, la pantalla pediria
    // confirmar los tres campos siempre y la confirmacion dejaria de distinguir.
    const { proveedor } = proveedorQueContesta(RESPUESTA_VALIDA)
    const r = await extraerBorradorDeImagen(PNG, proveedor)
    assert.equal(r.borrador?.descripcion.confianza, 'alta')
    assert.equal(r.borrador?.fecha?.confianza, 'alta')
  })

  test('avisa que la entrada no se pudo filtrar', async ({ assert }) => {
    const { proveedor } = proveedorQueContesta(RESPUESTA_VALIDA)
    const r = await extraerBorradorDeImagen(PNG, proveedor)
    assert.isFalse(r.filtradaLaEntrada)
  })
})

test.group('ING-3 | el filtro de la salida sigue corriendo', () => {
  test('un CBU que el modelo transcribio del ticket se enmascara y se informa', async ({
    assert,
  }) => {
    const conCbu = JSON.stringify({
      descripcion: { valor: 'Transferencia a 2850590940090418135201', confianza: 'alta' },
      monto_cents: { valor: 1_545_000, confianza: 'alta' },
      fecha: null,
      pagador: null,
    })
    const { proveedor } = proveedorQueContesta(conCbu)
    const r = await extraerBorradorDeImagen(PNG, proveedor)
    assert.notInclude(r.borrador?.descripcion.valor ?? '', '2850590940090418135201')
    assert.deepEqual(
      r.hallazgos.map((h) => h.clase),
      ['cbu']
    )
  })
})

test.group('ING-3 | degrada igual que el texto', () => {
  test('sin proveedor, degrada con sin_proveedor y no lanza', async ({ assert }) => {
    const r = await extraerBorradorDeImagen(PNG, null)
    assert.isTrue(r.degradado)
    assert.equal(r.motivo, 'sin_proveedor')
    assert.isNull(r.borrador)
  })

  test('un 429 del proveedor es limite, no red', async ({ assert }) => {
    const proveedor: ProveedorDeLlm = {
      nombre: 'falso',
      async extraer() {
        throw Object.assign(new Error('429'), { status: 429 })
      },
    }
    const r = await extraerBorradorDeImagen(PNG, proveedor)
    assert.equal(r.motivo, 'limite')
  })

  test('un proveedor que no contesta nunca se corta por la espera maxima', async ({ assert }) => {
    const proveedor: ProveedorDeLlm = {
      nombre: 'falso-colgado',
      async extraer() {
        // Ignora la señal a proposito: es el caso que la carrera cubre y el
        // `AbortController` solo no.
        return new Promise<string>(() => {})
      },
    }
    const r = await extraerBorradorDeImagen(PNG, proveedor, { msDeEspera: 20 })
    assert.equal(r.motivo, 'timeout')
  })

  test('el modelo que contesta null dice sin_datos, no no_es_json', async ({ assert }) => {
    const { proveedor } = proveedorQueContesta('null')
    const r = await extraerBorradorDeImagen(PNG, proveedor)
    assert.equal(r.motivo, 'sin_datos')
  })

  test('una respuesta que no es JSON degrada sin lanzar', async ({ assert }) => {
    const { proveedor } = proveedorQueContesta('no puedo leer esta foto, esta borrosa')
    const r = await extraerBorradorDeImagen(PNG, proveedor)
    assert.equal(r.motivo, 'no_es_json')
  })
})

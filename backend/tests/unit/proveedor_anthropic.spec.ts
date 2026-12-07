import { test } from '@japa/runner'
import { ProveedorAnthropic } from '#ingesta/proveedor_anthropic'

/**
 * ING-3 — el cuerpo que el proveedor de verdad le manda a la API.
 *
 * **Por que existe este archivo y antes no hacia falta.** Mientras el pedido era
 * una cadena, el proveedor no tenia nada que decidir: ponia el texto donde iba.
 * Con una imagen si decide algo —armar bloques de contenido y poner la foto
 * antes de la instruccion—, y eso no lo mira ningun otro test: los de la tuberia
 * inyectan proveedores falsos, justo para no llamar por red.
 *
 * El hueco que esto tapa es el peor de los posibles: un proveedor que **se come
 * la imagen** y manda solo el texto. La API contestaria 200 con un "no veo
 * ninguna imagen", el parseo lo rechazaria y el usuario veria "no pudimos leer
 * la foto" para siempre, con los 290 tests en verde.
 *
 * `fetch` se reemplaza y se restaura. No hay red: lo que se verifica es el
 * cuerpo del pedido, que es lo unico que este archivo decide.
 */

const IMAGEN = { medio: 'image/png' as const, base64: 'QUJD' }

function conFetchFalso(respuesta: unknown = { content: [{ type: 'text', text: 'null' }] }) {
  const pedidos: { url: string; cuerpo: any }[] = []
  const original = globalThis.fetch
  globalThis.fetch = (async (url: any, opciones: any) => {
    pedidos.push({ url: String(url), cuerpo: JSON.parse(opciones.body) })
    return { ok: true, json: async () => respuesta } as any
  }) as any
  /**
   * El restaurador no devuelve nada, y eso no es estilo: Japa toma como funcion
   * de limpieza lo que un hook **devuelve**, asi que un `() => (fetch = original)`
   * le entrega el `fetch` original para que lo llame como limpieza. El sintoma
   * fue "Failed to parse URL from false" en los cinco casos.
   */
  const restaurar = () => {
    globalThis.fetch = original
  }
  return { pedidos, restaurar }
}

test.group('ING-3 | el cuerpo del pedido a la API', (group) => {
  let restaurar = () => {}
  group.each.teardown(() => {
    restaurar()
  })

  test('sin imagen, el contenido sigue siendo la cadena pelada', async ({ assert }) => {
    const falso = conFetchFalso()
    restaurar = falso.restaurar
    const proveedor = new ProveedorAnthropic('clave-falsa', 'modelo-falso')
    await proveedor.extraer({ sistema: 'S', usuario: 'U' }, new AbortController().signal)
    assert.equal(falso.pedidos[0].cuerpo.messages[0].content, 'U')
  })

  test('con imagen, la imagen viaja en un bloque con su medio y sus bytes', async ({ assert }) => {
    const falso = conFetchFalso()
    restaurar = falso.restaurar
    const proveedor = new ProveedorAnthropic('clave-falsa', 'modelo-falso')
    await proveedor.extraer(
      { sistema: 'S', usuario: 'U', imagen: IMAGEN },
      new AbortController().signal
    )
    const contenido = falso.pedidos[0].cuerpo.messages[0].content
    assert.isArray(contenido)
    const bloque = contenido.find((b: any) => b.type === 'image')
    assert.isDefined(bloque, 'el pedido no lleva ningun bloque de imagen')
    assert.equal(bloque.source.type, 'base64')
    assert.equal(bloque.source.media_type, 'image/png')
    assert.equal(bloque.source.data, 'QUJD')
  })

  test('la instruccion tambien viaja, en el mismo turno', async ({ assert }) => {
    const falso = conFetchFalso()
    restaurar = falso.restaurar
    const proveedor = new ProveedorAnthropic('clave-falsa', 'modelo-falso')
    await proveedor.extraer(
      { sistema: 'S', usuario: 'Extrae el gasto', imagen: IMAGEN },
      new AbortController().signal
    )
    const contenido = falso.pedidos[0].cuerpo.messages[0].content
    assert.deepEqual(
      contenido.filter((b: any) => b.type === 'text').map((b: any) => b.text),
      ['Extrae el gasto']
    )
  })

  test('la imagen va antes del texto', async ({ assert }) => {
    // El orden lo recomienda la documentacion de Anthropic: el modelo lee la
    // instruccion sabiendo ya sobre que objeto se le habla.
    const falso = conFetchFalso()
    restaurar = falso.restaurar
    const proveedor = new ProveedorAnthropic('clave-falsa', 'modelo-falso')
    await proveedor.extraer(
      { sistema: 'S', usuario: 'U', imagen: IMAGEN },
      new AbortController().signal
    )
    const tipos = falso.pedidos[0].cuerpo.messages[0].content.map((b: any) => b.type)
    assert.deepEqual(tipos, ['image', 'text'])
  })

  test('el sistema va aparte del turno, no mezclado con el contenido', async ({ assert }) => {
    const falso = conFetchFalso()
    restaurar = falso.restaurar
    const proveedor = new ProveedorAnthropic('clave-falsa', 'modelo-falso')
    await proveedor.extraer(
      { sistema: 'SOY EL SISTEMA', usuario: 'U', imagen: IMAGEN },
      new AbortController().signal
    )
    assert.equal(falso.pedidos[0].cuerpo.system, 'SOY EL SISTEMA')
  })
})

import env from '#start/env'
import type { PedidoDeExtraccion, ProveedorDeLlm } from './proveedor.js'

/**
 * El proveedor de verdad: la API de mensajes de Anthropic, por `fetch`.
 *
 * **Sin el SDK oficial, y es una decision y no un atajo.** Lo que se usa de esa
 * API es un `POST` con tres cabeceras y un JSON de cuatro campos; el SDK agrega
 * una dependencia con su propio arbol, su propio manejo de reintentos y su
 * propia nocion de timeout, que es justo la pieza que esta tuberia controla a
 * proposito (ING-6). Lo que el SDK ahorraria —tipos y reintentos— aca no se
 * quiere: los reintentos los decide `extraer_borrador.ts` y los tipos de la
 * respuesta estan validados por Zod un paso despues.
 *
 * Lo que este archivo **no** hace, y es lo que lo mantiene chico: no arma el
 * prompt (`prompt_borrador.ts`), no filtra (`filtro_sensible.ts`), no parsea
 * (`esquema_borrador.ts`) y no decide la espera. Devuelve el texto crudo del
 * modelo o lanza. Nada mas.
 */

const URL_MENSAJES = 'https://api.anthropic.com/v1/messages'

/**
 * La version de la API va fija en el codigo y no en el entorno: es parte del
 * contrato que este archivo sabe hablar. Una variable de entorno dejaria que un
 * deploy cambie el dialecto sin que nadie toque el parseo de la respuesta.
 */
const VERSION_API = '2023-06-01'

/**
 * Tope de salida. El borrador son cuatro campos: 1024 tokens sobran y ponen un
 * techo al costo de una respuesta que se fue de tema. Un modelo que empiece a
 * escribir un ensayo se corta, el JSON queda truncado y ING-1 lo rechaza con
 * `no_es_json`, que es exactamente lo que corresponde.
 */
const MAXIMO_DE_SALIDA = 1024

/**
 * ING-3 — el turno del usuario, con la foto adentro cuando hay foto.
 *
 * **La imagen va antes del texto**, y no es estetica: la documentacion de
 * Anthropic recomienda ese orden porque el modelo lee la instruccion sabiendo
 * ya sobre que objeto se le habla. Sin imagen se manda la cadena pelada y no un
 * arreglo de un solo bloque: es la misma peticion que antes de ING-3, asi que
 * la extraccion por texto no cambia de forma al agregar la de imagen.
 */
function contenidoDelTurno(pedido: PedidoDeExtraccion) {
  if (pedido.imagen === undefined) return pedido.usuario
  return [
    {
      type: 'image',
      source: {
        type: 'base64',
        media_type: pedido.imagen.medio,
        data: pedido.imagen.base64,
      },
    },
    { type: 'text', text: pedido.usuario },
  ]
}

export class ProveedorAnthropic implements ProveedorDeLlm {
  readonly nombre: string

  readonly #clave: string
  readonly #modelo: string

  constructor(clave: string, modelo: string) {
    this.#clave = clave
    this.#modelo = modelo
    this.nombre = `anthropic:${modelo}`
  }

  async extraer(pedido: PedidoDeExtraccion, señal: AbortSignal): Promise<string> {
    const respuesta = await fetch(URL_MENSAJES, {
      method: 'POST',
      signal: señal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.#clave,
        'anthropic-version': VERSION_API,
      },
      body: JSON.stringify({
        model: this.#modelo,
        max_tokens: MAXIMO_DE_SALIDA,
        system: pedido.sistema,
        messages: [{ role: 'user', content: contenidoDelTurno(pedido) }],
      }),
    })

    if (!respuesta.ok) {
      /**
       * El `status` viaja en el error porque `extraer_borrador.ts` distingue un
       * 429 de una caida de red, y son dos cosas distintas para el usuario: una
       * se arregla esperando un minuto y la otra no.
       *
       * El cuerpo del error **no** se incluye: puede traer de vuelta el texto
       * que se mando, y ese texto termina en un log.
       */
      throw Object.assign(new Error(`el proveedor contesto ${respuesta.status}`), {
        status: respuesta.status,
      })
    }

    const cuerpo = (await respuesta.json()) as { content?: { type?: string; text?: string }[] }
    const texto = (cuerpo.content ?? [])
      .filter((bloque) => bloque.type === 'text' && typeof bloque.text === 'string')
      .map((bloque) => bloque.text)
      .join('')

    /**
     * Devolver cadena vacia en lugar de lanzar: una respuesta sin bloques de
     * texto es una respuesta que no sirve, no un error de transporte. ING-1 la
     * rechaza con `no_es_json` y el usuario ve "no se pudo leer el texto", que
     * es mas cierto que "falla de red".
     */
    return texto
  }
}

/**
 * El proveedor segun el entorno, o **null**.
 *
 * `null` y no una excepcion, y no un proveedor que finge: sin clave de API la
 * ingesta degrada con motivo `sin_proveedor` y la carga manual sigue andando
 * (ING-6). Es el estado real del proyecto mientras no haya clave, y tiene que
 * ser un 200 que avisa, no un 500 ni un boton que miente.
 */
export function proveedorDesdeEnv(): ProveedorDeLlm | null {
  const clave = env.get('ANTHROPIC_API_KEY')
  if (clave === undefined || clave.trim() === '') return null
  return new ProveedorAnthropic(clave, env.get('LLM_MODELO', 'claude-sonnet-5-5'))
}

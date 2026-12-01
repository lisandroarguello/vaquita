import { filtrarSensible } from './filtro_sensible.js'
import { parsearBorrador } from './esquema_borrador.js'
import { armarPedido } from './prompt_borrador.js'
import { bajarConfianzaSiElMontoNoEsta } from './confianza.js'
import type { BorradorDeGasto, MotivoDeRechazo } from './esquema_borrador.js'
import type { Hallazgo } from './filtro_sensible.js'
import type { ProveedorDeLlm } from './proveedor.js'

/**
 * ING-2 y ING-6 — la tuberia de extraccion completa, y la unica que degrada.
 *
 * Cinco pasos, en este orden, y el orden es el ticket:
 *
 *   1. filtrar la entrada      (ING-7, **antes** de que el texto salga)
 *   2. llamar al proveedor     con una espera maxima que no depende de el
 *   3. filtrar la salida       (ING-7, segunda pasada)
 *   4. parsear y validar       (ING-1, `safeParse`, nunca una excepcion)
 *   5. devolver un resultado   siempre; esta funcion **no lanza**
 *
 * **Por que no lanza nunca**: un fallo del modelo no es un fallo de la
 * aplicacion. El endpoint contesta 200 con `degradado: true` y la pantalla de
 * carga manual queda utilizable con lo que haya. Un 500 ahi seria decirle al
 * usuario "se rompio la aplicacion" cuando lo unico que paso es que un tercero
 * tardo. Hay un test dedicado a esa afirmacion, porque el controlador la da por
 * cierta y no pone un try/catch alrededor.
 */

/**
 * 15 segundos. No es un numero elegido por comodidad: es el tope que deja la
 * pantalla usable. Mas que eso y el usuario ya escribio el gasto a mano —que es
 * lo que iba a hacer igual— y encima con la pantalla trabada.
 */
const ESPERA_POR_OMISION_MS = 15_000

export type MotivoDeDegradacion = 'sin_proveedor' | 'timeout' | 'limite' | 'red' | MotivoDeRechazo

export interface Extraccion {
  borrador: BorradorDeGasto | null
  degradado: boolean
  /** Solo cuando `degradado`. Conjunto cerrado: la pantalla lo traduce. */
  motivo?: MotivoDeDegradacion
  /** Que se enmascaro, para poder decirselo al usuario. Nunca el dato en si. */
  hallazgos: Hallazgo[]
}

export interface OpcionesDeExtraccion {
  msDeEspera?: number
}

/** El error de la carrera contra el reloj, para no confundirlo con uno del proveedor. */
class SeAgotoLaEspera extends Error {}

function clasificar(error: unknown): MotivoDeDegradacion {
  if (error instanceof SeAgotoLaEspera) return 'timeout'
  if (typeof error === 'object' && error !== null) {
    const posible = error as { name?: unknown; status?: unknown }
    if (posible.name === 'AbortError' || posible.name === 'TimeoutError') return 'timeout'
    // 429 del proveedor: no es lo mismo que una caida de red y no se arregla
    // reintentando igual, asi que la pantalla merece poder decir otra cosa.
    if (posible.status === 429) return 'limite'
  }
  /**
   * Todo lo demas es 'red', incluido lo que no es un `Error`. Una libreria que
   * rechaza con un string o con `undefined` existe, y clasificarlo como
   * "desconocido" solo agregaria un motivo que la pantalla no sabria mostrar.
   */
  return 'red'
}

export async function extraerBorrador(
  texto: string,
  proveedor: ProveedorDeLlm | null,
  opciones: OpcionesDeExtraccion = {}
): Promise<Extraccion> {
  const { texto: limpio, hallazgos } = filtrarSensible(texto)

  if (proveedor === null) {
    // Es el estado real mientras no haya clave de API configurada. Degradado y
    // 200, no 500: no hay nada roto, hay algo no configurado.
    return { borrador: null, degradado: true, motivo: 'sin_proveedor', hallazgos }
  }

  const reloj = new AbortController()
  const corte = setTimeout(
    () => reloj.abort(new SeAgotoLaEspera('se agoto la espera')),
    opciones.msDeEspera ?? ESPERA_POR_OMISION_MS
  )

  let crudo: string
  try {
    /**
     * `Promise.race` y no solo el `AbortController`: la señal es una peticion al
     * proveedor, y una libreria que no la mire —o un bug— dejaria la respuesta
     * al usuario colgada los 15 segundos completos igual. La carrera es la que
     * garantiza el tope; la señal es la que ademas corta el pedido HTTP para no
     * dejarlo abierto. Las dos cosas, no una.
     */
    crudo = await Promise.race([
      proveedor.extraer(armarPedido(limpio), reloj.signal),
      new Promise<never>((_, rechazar) => {
        reloj.signal.addEventListener('abort', () =>
          rechazar(reloj.signal.reason ?? new SeAgotoLaEspera('se agoto la espera'))
        )
      }),
    ])
  } catch (error) {
    return { borrador: null, degradado: true, motivo: clasificar(error), hallazgos }
  } finally {
    clearTimeout(corte)
  }

  // Segunda pasada del filtro. No es redundante: el modelo puede inventar un
  // numero con forma de CBU, o reconstruir uno que la primera pasada no
  // reconocio. Los hallazgos de las dos se acumulan.
  const salida = filtrarSensible(crudo)
  const todos = [...hallazgos, ...salida.hallazgos]

  const parseado = parsearBorrador(salida.texto)
  if (!parseado.ok) {
    return { borrador: null, degradado: true, motivo: parseado.motivo, hallazgos: todos }
  }

  /**
   * ING-4, el ultimo paso: la regla determinista sobre la confianza del monto.
   *
   * Se compara contra `limpio` —el texto **filtrado**, el que vio el modelo— y
   * no contra el original. Si se comparara contra el original, un monto que el
   * filtro enmascaro podria contar como "textualmente presente" para un modelo
   * que nunca lo vio, y la confianza quedaria alta por un dato que no estuvo en
   * la entrada de la llamada.
   */
  const conConfianzaAjustada = bajarConfianzaSiElMontoNoEsta(parseado.borrador, limpio)

  return { borrador: conConfianzaAjustada, degradado: false, hallazgos: todos }
}

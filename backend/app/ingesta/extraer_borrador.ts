import { filtrarSensible } from './filtro_sensible.js'
import { parsearBorrador } from './esquema_borrador.js'
import { armarPedido, armarPedidoDeImagen } from './prompt_borrador.js'
import { bajarConfianzaSiElMontoNoEsta } from './confianza.js'
import type { BorradorDeGasto, MotivoDeRechazo } from './esquema_borrador.js'
import type { Hallazgo } from './filtro_sensible.js'
import type { ImagenParaElModelo } from './imagen.js'
import type { PedidoDeExtraccion, ProveedorDeLlm } from './proveedor.js'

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
  /**
   * ING-3 y ING-7. `false` cuando la entrada fue una imagen: un CBU en una foto
   * son pixeles y no hay nada que enmascarar antes de mandarla. Va en el
   * resultado en vez de quedar sabido en el codigo porque la pantalla tiene que
   * poder avisar que lo que se manda sale tal cual. Un filtro que no corrio y
   * no se informa se lee como un filtro que corrio y no encontro nada.
   */
  filtradaLaEntrada: boolean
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
  return ejecutar({
    pedido: armarPedido(limpio),
    proveedor,
    opciones,
    hallazgosDeEntrada: hallazgos,
    filtradaLaEntrada: true,
    /**
     * ING-4 compara contra `limpio` —el texto **filtrado**, el que vio el
     * modelo— y no contra el original. Si se comparara contra el original, un
     * monto que el filtro enmascaro podria contar como "textualmente presente"
     * para un modelo que nunca lo vio.
     */
    textoQueVioElModelo: limpio,
  })
}

/**
 * ING-3 — la misma tuberia, con una foto en lugar de un texto.
 *
 * **Las dos diferencias estan en los argumentos y no en el cuerpo**, que es lo
 * que se queria: `filtradaLaEntrada: false` porque ING-7 no se puede aplicar a
 * pixeles, y `textoQueVioElModelo: ''` porque no hubo texto de entrada.
 *
 * Ese segundo argumento tiene una consecuencia buscada y conviene decirla:
 * sobre una cadena vacia, la regla de ING-4 nunca encuentra el monto, asi que
 * **el monto leido de una foto siempre queda en confianza `baja`** y FE-5
 * obliga a confirmarlo. No es una regla nueva: es la misma regla aplicada a una
 * entrada donde no hay nada que verificar. La alternativa —saltear ING-4— seria
 * creerle al modelo el "alta" que se pone solo, justo en el campo que es dinero
 * y en la entrada mas dificil de leer que acepta el sistema.
 */
export async function extraerBorradorDeImagen(
  imagen: ImagenParaElModelo,
  proveedor: ProveedorDeLlm | null,
  opciones: OpcionesDeExtraccion = {}
): Promise<Extraccion> {
  return ejecutar({
    pedido: armarPedidoDeImagen(imagen),
    proveedor,
    opciones,
    hallazgosDeEntrada: [],
    filtradaLaEntrada: false,
    textoQueVioElModelo: '',
  })
}

interface Corrida {
  pedido: PedidoDeExtraccion
  proveedor: ProveedorDeLlm | null
  opciones: OpcionesDeExtraccion
  hallazgosDeEntrada: Hallazgo[]
  filtradaLaEntrada: boolean
  textoQueVioElModelo: string
}

/**
 * El nucleo: llamar con tope de espera, filtrar la salida, parsear y degradar.
 *
 * Esta compartido entre texto e imagen a proposito. Lo que esta funcion decide
 * —cuanto se espera, como se clasifica un error, que se enmascara a la vuelta,
 * que motivo se informa— no depende de si la entrada fue una foto, y tenerlo
 * dos veces seria tener dos versiones de la parte peligrosa, con una sola
 * testeada de verdad.
 */
async function ejecutar(corrida: Corrida): Promise<Extraccion> {
  const { pedido, proveedor, opciones, hallazgosDeEntrada, filtradaLaEntrada } = corrida

  if (proveedor === null) {
    // Es el estado real mientras no haya clave de API configurada. Degradado y
    // 200, no 500: no hay nada roto, hay algo no configurado.
    return {
      borrador: null,
      degradado: true,
      motivo: 'sin_proveedor',
      hallazgos: hallazgosDeEntrada,
      filtradaLaEntrada,
    }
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
      proveedor.extraer(pedido, reloj.signal),
      new Promise<never>((_, rechazar) => {
        reloj.signal.addEventListener('abort', () =>
          rechazar(reloj.signal.reason ?? new SeAgotoLaEspera('se agoto la espera'))
        )
      }),
    ])
  } catch (error) {
    return {
      borrador: null,
      degradado: true,
      motivo: clasificar(error),
      hallazgos: hallazgosDeEntrada,
      filtradaLaEntrada,
    }
  } finally {
    clearTimeout(corte)
  }

  /**
   * El filtro de la salida. No es redundante con el de la entrada: el modelo
   * puede inventar un numero con forma de CBU, o reconstruir uno que la primera
   * pasada no reconocio. Y en el camino de imagen es el **unico** filtro que
   * hay: es el que agarra el CBU que el modelo transcribio del ticket.
   */
  const salida = filtrarSensible(crudo)
  const todos = [...hallazgosDeEntrada, ...salida.hallazgos]

  const parseado = parsearBorrador(salida.texto)
  if (!parseado.ok) {
    return {
      borrador: null,
      degradado: true,
      motivo: parseado.motivo,
      hallazgos: todos,
      filtradaLaEntrada,
    }
  }

  // ING-4, el ultimo paso: la regla determinista sobre la confianza del monto.
  const conConfianzaAjustada = bajarConfianzaSiElMontoNoEsta(
    parseado.borrador,
    corrida.textoQueVioElModelo
  )

  return { borrador: conConfianzaAjustada, degradado: false, hallazgos: todos, filtradaLaEntrada }
}

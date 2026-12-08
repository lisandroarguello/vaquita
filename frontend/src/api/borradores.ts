import { pedir } from './cliente'

/**
 * La lectura de un mensaje pegado (ING-2 por HTTP, FE-5 de este lado).
 *
 * El endpoint **contesta 200 siempre**, incluso cuando el modelo fallo: eso es
 * ING-6 y no un descuido del backend. Por eso aca no hay manejo de error de
 * extraccion: lo que indica que no se pudo es `degradado` con su `motivo`, y la
 * pantalla decide que decir. Un `throw` solo aparece si se cayo la red o la
 * sesion, que son otra cosa.
 */

export type Confianza = 'alta' | 'media' | 'baja'

export interface CampoLeido<T> {
  valor: T
  confianza: Confianza
}

export interface Borrador {
  descripcion: CampoLeido<string>
  monto_cents: CampoLeido<number>
  fecha: CampoLeido<string> | null
  pagador: CampoLeido<string> | null
}

/**
 * El conjunto cerrado de ING-6. Se escribe entero a proposito: el dia que el
 * backend agregue un motivo, el `Record` de mensajes de la pantalla no compila
 * hasta que alguien decida que decirle a la persona. Un `string` suelto dejaria
 * un motivo nuevo cayendo en el mensaje generico sin que nadie se entere.
 */
export type MotivoDeDegradacion =
  | 'sin_proveedor'
  | 'timeout'
  | 'limite'
  | 'red'
  | 'no_es_json'
  | 'no_cumple_el_esquema'
  | 'sin_datos'

export interface RespuestaDeBorrador {
  borrador: Borrador | null
  degradado: boolean
  motivo: MotivoDeDegradacion | null
  /**
   * ING-7 por HTTP: `false` cuando la entrada fue una imagen y no hubo nada
   * que filtrar antes de mandarla. Lo decide el backend y no la pantalla: una
   * pantalla que lo infiriera de que formulario se uso se desincroniza el dia
   * que haya un tercer camino de entrada.
   */
  entrada_filtrada: boolean
  /** Que clases de dato sensible se sacaron antes de enviar. Nunca el dato. */
  enmascarado: ('cbu' | 'tarjeta' | 'alias')[]
}

export function leerBorrador(texto: string): Promise<RespuestaDeBorrador> {
  return pedir('/drafts/text', { metodo: 'POST', cuerpo: { texto } })
}

/**
 * ING-3 por HTTP: el mismo contrato, desde una foto.
 *
 * El endpoint comparte la forma de respuesta con el de texto —una sola forma y
 * no dos que casi coinciden— y se diferencia en dos cosas que la pantalla usa:
 * contesta **422** cuando el archivo no es una imagen que se pueda leer (eso si
 * es un error, y uno que se arregla mandando otra cosa), y trae
 * `entrada_filtrada: false`, porque el filtro de ING-7 corre sobre texto y una
 * foto se manda tal como esta.
 */
export function leerBorradorDeImagen(base64: string): Promise<RespuestaDeBorrador> {
  return pedir('/drafts/image', {
    metodo: 'POST',
    cuerpo: { imagen_base64: base64 },
  })
}

/**
 * El tope de la foto, en bytes del archivo.
 *
 * 3,75 MiB es el mismo numero que el backend: son los 5 MB que la API del
 * modelo admite en base64, que es 4/3 de los bytes reales. Chequearlo aca no
 * es desconfiar del backend —el tope de verdad sigue siendo el suyo, y el 422
 * se muestra igual— es no hacer subir 4 MB para que los rechacen.
 */
export const TOPE_DE_BYTES_DE_FOTO = Math.floor((5 * 1000 * 1000 * 3) / 4)

/**
 * Los bytes de un archivo en base64, **sin** el prefijo `data:...;base64,`.
 *
 * El prefijo se saca y no se manda: declara un tipo que el backend ignora a
 * proposito —lo decide por los bytes, porque el tipo que informa el cliente lo
 * elige el cliente— y solo agranda un cuerpo que ya esta cerca del limite del
 * body parser.
 */
export function base64De(archivo: File): Promise<string> {
  return new Promise((resolver, rechazar) => {
    const lector = new FileReader()
    lector.onerror = () => rechazar(new Error('No se pudo leer el archivo'))
    lector.onload = () => {
      const leido = String(lector.result)
      const coma = leido.indexOf(',')
      resolver(coma === -1 ? leido : leido.slice(coma + 1))
    }
    lector.readAsDataURL(archivo)
  })
}

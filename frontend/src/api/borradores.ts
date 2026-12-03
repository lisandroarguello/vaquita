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
  /** Que clases de dato sensible se sacaron antes de enviar. Nunca el dato. */
  enmascarado: ('cbu' | 'tarjeta' | 'alias')[]
}

export function leerBorrador(texto: string): Promise<RespuestaDeBorrador> {
  return pedir('/drafts/text', { metodo: 'POST', cuerpo: { texto } })
}

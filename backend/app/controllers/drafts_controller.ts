import type { HttpContext } from '@adonisjs/core/http'
import { extraerBorrador, extraerBorradorDeImagen } from '#ingesta/extraer_borrador'
import { leerImagen } from '#ingesta/imagen'
import { proveedorDesdeEnv } from '#ingesta/proveedor_anthropic'
import {
  borradorDesdeImagenValidator,
  borradorDesdeTextoValidator,
} from '#validators/borrador_validator'
import type { Extraccion } from '#ingesta/extraer_borrador'
import type { MotivoDeImagenInvalida } from '#ingesta/imagen'

/**
 * ING-2 — `POST /api/v1/drafts/text`.
 *
 * El controlador es corto a proposito: filtrar, llamar, parsear y degradar es
 * todo de `app/ingesta/`, que se testea sin HTTP y sin red. Aca quedan las dos
 * cosas que son del controlador y de nadie mas: validar la entrada y traducir
 * el resultado a una respuesta.
 *
 * **No persiste nada, y por eso cumple ING-1 por construccion.** El borrador se
 * devuelve y se va; lo que lo convierte en gasto es el `POST /expenses` de
 * siempre, con sus propias validaciones y sus invariantes en la base. Si el
 * borrador se guardara aca, "la salida del LLM que no valida no se persiste"
 * pasaria a depender de acordarse de no guardarla.
 *
 * **Siempre 200**, incluso cuando el modelo falla, no contesta o no esta
 * configurado: eso es ING-6. El cliente mira `degradado` y `motivo`, no el
 * status. Un 500 ahi seria decirle al usuario que se rompio la aplicacion
 * cuando lo unico que paso es que un tercero tardo.
 */
export default class DraftsController {
  async desdeTexto({ request, response }: HttpContext) {
    const { texto } = await request.validateUsing(borradorDesdeTextoValidator)

    const extraccion = await extraerBorrador(texto, proveedorDesdeEnv())

    return response.ok(aRespuesta(extraccion))
  }

  /**
   * ING-3 — `POST /api/v1/drafts/image`.
   *
   * **La imagen invalida es 422 y no un 200 degradado**, y la diferencia no es
   * cosmetica: un pdf mandado como foto es un cliente que pidio mal, igual que
   * un texto vacio, y se arregla mandando otra cosa. Los 200 degradados de
   * ING-6 son para cuando el pedido estaba bien y el **tercero** no pudo. Si
   * los dos casos contestaran lo mismo, la pantalla no podria decirle a la
   * persona cual de las dos cosas hacer.
   *
   * El rechazo pasa **antes** de llamar al modelo: es lo unico que evita pagar
   * una llamada por una imagen que la API del otro lado iba a rechazar igual.
   */
  async desdeImagen({ request, response }: HttpContext) {
    const { imagen_base64: crudo } = await request.validateUsing(borradorDesdeImagenValidator)

    const lectura = leerImagen(crudo)
    if (!lectura.ok) {
      return response.unprocessableEntity({
        errors: [
          {
            rule: 'imagen',
            field: 'imagen_base64',
            message: QUE_TIENE_DE_MALO[lectura.motivo],
          },
        ],
      })
    }

    const extraccion = await extraerBorradorDeImagen(lectura.imagen, proveedorDesdeEnv())

    return response.ok(aRespuesta(extraccion))
  }
}

/**
 * Los mensajes de la imagen rechazada, uno por motivo y distintos entre si.
 *
 * El `Record` sobre el tipo cerrado obliga a decidir el mensaje cuando se
 * agregue un motivo, en vez de dejarlo cayendo en un "no se pudo" generico que
 * nadie se enteraria de que falta. Y cada texto dice **que hacer**: "no sirve"
 * sin una salida deja a la persona apretando el mismo boton.
 */
const QUE_TIENE_DE_MALO: Record<MotivoDeImagenInvalida, string> = {
  vacia: 'No llego ninguna imagen. Elegi la foto y volve a intentar.',
  no_es_base64: 'La imagen llego dañada. Volve a elegir la foto.',
  tipo_no_soportado: 'Ese archivo no es una foto que podamos leer. Mandá un PNG, JPG, WEBP o GIF.',
  demasiado_grande: 'La foto pesa demasiado. Sacá una mas chica o bajale la calidad.',
}

/**
 * La respuesta, compartida por los dos endpoints.
 *
 * Compartida y no escrita dos veces: dos formas que **casi** coinciden son peor
 * que una sola, porque el cliente termina con dos caminos de lectura y uno de
 * los dos se prueba menos. Lo unico que varia entre texto e imagen es el valor
 * de `entrada_filtrada`, y eso ya viene decidido en la extraccion.
 */
function aRespuesta(extraccion: Extraccion) {
  return {
    borrador: extraccion.borrador,
    degradado: extraccion.degradado,
    motivo: extraccion.motivo ?? null,
    /**
     * Las **clases** de lo que se enmascaro, nunca el dato ni su posicion.
     * Alcanza para que la pantalla avise "saque un CBU de lo que mandaste" y
     * no reintroduce el dato sensible en la respuesta, que seria deshacer
     * ING-7 en el ultimo paso.
     */
    enmascarado: [...new Set(extraccion.hallazgos.map((h) => h.clase))],
    /**
     * ING-7 por HTTP: `false` cuando la entrada fue una imagen y no se pudo
     * filtrar antes de mandarla. Va en la respuesta y no sabido en la pantalla
     * porque quien decide si el filtro corrio es el backend, y una pantalla que
     * lo infiera de la url se desincroniza el dia que haya un tercer camino.
     */
    entrada_filtrada: extraccion.filtradaLaEntrada,
  }
}

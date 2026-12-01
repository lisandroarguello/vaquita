import type { HttpContext } from '@adonisjs/core/http'
import { extraerBorrador } from '#ingesta/extraer_borrador'
import { proveedorDesdeEnv } from '#ingesta/proveedor_anthropic'
import { borradorDesdeTextoValidator } from '#validators/borrador_validator'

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

    return response.ok({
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
    })
  }
}

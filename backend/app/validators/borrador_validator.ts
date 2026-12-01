import vine from '@vinejs/vine'

/**
 * ING-2 — la entrada del endpoint de borrador por texto.
 *
 * VineJS aca y Zod adentro de `app/ingesta/`: son dos fronteras distintas y el
 * CLAUDE.md lo fija. Esto es la frontera HTTP —forma de los datos, y lanzar
 * esta bien porque un 422 es la respuesta correcta a un cliente que manda mal—.
 * La salida del modelo es otro problema y se valida con un `safeParse`
 * inspeccionable.
 */

/**
 * El tope de 4.000 caracteres no es decorativo: lo que entra se le manda a un
 * tercero que cobra por token. Sin tope, un pegado de 200 KB es una factura y
 * una espera de medio minuto. Cuatro mil alcanzan para el mensaje bancario mas
 * largo que exista con margen de sobra; lo que no entre ahi no es un gasto, es
 * un resumen entero, y eso es otra funcion.
 */
export const borradorDesdeTextoValidator = vine.compile(
  vine.object({
    texto: vine.string().trim().minLength(1).maxLength(4000),
  })
)

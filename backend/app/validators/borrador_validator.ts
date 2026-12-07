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

/**
 * ING-3 — la entrada del endpoint de borrador por imagen.
 *
 * Aca VineJS hace **solo lo que le corresponde**: que venga una cadena y que no
 * sea absurdamente larga. Que esos bytes sean una imagen de un formato que el
 * modelo lee lo decide `app/ingesta/imagen.ts` mirando la cabecera del archivo,
 * porque eso no es forma de los datos: es contenido, y VineJS no lo puede ver.
 *
 * El tope de 5.400.000 caracteres sale de una cuenta: el limite del tercero son
 * 5 MB de base64 (3,75 MiB de bytes, ver `TOPE_DE_BYTES`), y el margen de arriba
 * es para el prefijo de data-url y los saltos de linea que un cliente puede
 * mandar. Un pedido mas grande que eso se corta **antes** de decodificarlo: no
 * tiene sentido reservar memoria para algo que la API del modelo va a rechazar.
 */
export const borradorDesdeImagenValidator = vine.compile(
  vine.object({
    imagen_base64: vine.string().trim().minLength(1).maxLength(5_400_000),
  })
)

/**
 * ING-3 — que se acepta como imagen, decidido por los bytes.
 *
 * **El tipo declarado por el cliente no entra en esta funcion**, y la firma es
 * la decision: un `content-type` o un prefijo `data:image/png;base64,` los
 * escribe quien manda el pedido, y creerles seria dejar que el cliente decida
 * que sale de esta aplicacion hacia una API que cobra por imagen. Los primeros
 * bytes de un archivo, en cambio, no se pueden mentir sin fabricar una imagen
 * de verdad — y una imagen de verdad es justo lo que se queria recibir.
 *
 * Funcion pura, sin dependencias: se testea sin red, sin base y sin archivos.
 */

export type MedioDeImagen = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'

export interface ImagenParaElModelo {
  medio: MedioDeImagen
  /** Sin el prefijo de data-url: es lo que la API espera. */
  base64: string
}

export type MotivoDeImagenInvalida =
  | 'vacia'
  | 'no_es_base64'
  | 'tipo_no_soportado'
  | 'demasiado_grande'

export type LecturaDeImagen =
  | { ok: true; imagen: ImagenParaElModelo }
  | { ok: false; motivo: MotivoDeImagenInvalida }

/**
 * 3,75 MiB de bytes. El numero sale de una cuenta y no del gusto: la API de
 * Anthropic rechaza una imagen cuyo base64 pase los 5 MB, y un base64 pesa 4/3
 * de los bytes que representa. 5 MB / (4/3) = 3,75 MiB exactos.
 *
 * Esta en el codigo y no en el entorno porque es el limite del tercero, no una
 * politica de este proyecto: un deploy que lo suba no consigue nada mas que un
 * 413 del otro lado, quince segundos despues y con la imagen ya transferida.
 */
export const TOPE_DE_BYTES = Math.floor((5 * 1000 * 1000 * 3) / 4)

/**
 * Las firmas de cada formato. Escritas como bytes y no como texto porque tres
 * de las cuatro no son texto.
 */
const FIRMAS: { medio: MedioDeImagen; prefijo: number[]; en?: { pos: number; bytes: number[] } }[] =
  [
    { medio: 'image/png', prefijo: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
    // Solo los tres primeros: el cuarto byte distingue variantes (JFIF, Exif) y
    // todas son jpeg para lo que importa aca.
    { medio: 'image/jpeg', prefijo: [0xff, 0xd8, 0xff] },
    { medio: 'image/gif', prefijo: [0x47, 0x49, 0x46, 0x38] },
    // WEBP es un contenedor RIFF: la marca del formato va en el byte 8, despues
    // de "RIFF" y del largo. Sin mirar esa segunda parte, cualquier WAV o AVI
    // —que tambien son RIFF— pasaria como imagen.
    {
      medio: 'image/webp',
      prefijo: [0x52, 0x49, 0x46, 0x46],
      en: { pos: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
    },
  ]

function empiezaCon(bytes: Buffer, prefijo: number[], desde = 0): boolean {
  if (bytes.length < desde + prefijo.length) return false
  return prefijo.every((b, i) => bytes[desde + i] === b)
}

/** Lo que dicen los bytes, o null si no son ninguno de los formatos que el modelo lee. */
function medioDeLosBytes(bytes: Buffer): MedioDeImagen | null {
  for (const firma of FIRMAS) {
    if (!empiezaCon(bytes, firma.prefijo)) continue
    if (firma.en !== undefined && !empiezaCon(bytes, firma.en.bytes, firma.en.pos)) continue
    return firma.medio
  }
  return null
}

/**
 * El prefijo de data-url se tolera porque es literalmente lo que devuelve un
 * `FileReader.readAsDataURL()` en el navegador, y hacer que cada cliente lo
 * recorte es pedirle que acierte en algo que aca se resuelve una vez. Lo que
 * dice el prefijo sobre el tipo se descarta: ver la cabecera del archivo.
 */
function sinPrefijoDeDataUrl(crudo: string): string {
  return crudo.replace(/^data:[^;,]*;base64,/i, '')
}

export function leerImagen(crudo: string): LecturaDeImagen {
  const limpio = sinPrefijoDeDataUrl(crudo.trim()).replace(/\s+/g, '')
  if (limpio === '') return { ok: false, motivo: 'vacia' }

  /**
   * `Buffer.from(..., 'base64')` no falla nunca: descarta lo que no reconoce y
   * devuelve lo que pudo. Por eso la validacion es por ida y vuelta —volver a
   * codificar y comparar—, que es lo unico que distingue "base64 valido" de
   * "una cadena cualquiera de la que salieron tres bytes".
   */
  const bytes = Buffer.from(limpio, 'base64')
  if (bytes.length === 0) return { ok: false, motivo: 'no_es_base64' }
  if (bytes.toString('base64').replace(/=+$/, '') !== limpio.replace(/=+$/, '')) {
    return { ok: false, motivo: 'no_es_base64' }
  }

  /**
   * El tamaño se mira **antes** del formato, y el orden importa: una foto de
   * 12 MB bien formada tiene que decir "demasiado grande" y no "tipo no
   * soportado", porque son dos cosas distintas para quien la mando —una se
   * arregla sacando una foto mas chica y la otra no se arregla—.
   */
  if (bytes.length > TOPE_DE_BYTES) return { ok: false, motivo: 'demasiado_grande' }

  const medio = medioDeLosBytes(bytes)
  if (medio === null) return { ok: false, motivo: 'tipo_no_soportado' }

  // Se devuelve el base64 **normalizado**, no el crudo: es lo que viaja a la
  // API, y mandar el prefijo de data-url ahi es un 400 garantizado.
  return { ok: true, imagen: { medio, base64: limpio } }
}

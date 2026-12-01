/**
 * ING-7 — el filtro de datos sensibles.
 *
 * Funcion pura sobre strings. Nada de red, nada de base, nada del framework:
 * esta en `app/ingesta/` y no en `app/domain/` porque no es dinero ni reparto,
 * pero se escribe con la misma regla —entra un string, sale un string— y por
 * eso se puede testear a fondo sin levantar nada.
 *
 * **Corre dos veces, y la primera es antes del LLM.** Filtrar unicamente la
 * salida del modelo seria tarde: el CBU ya habria viajado a un tercero, que es
 * justo lo que hay que evitar. La segunda pasada existe porque un modelo puede
 * repetir en su respuesta algo que invento, o reconstruir un numero a partir de
 * un texto que la primera pasada no reconocio.
 *
 * ## El criterio, y lo que cuesta
 *
 * Se enmascara lo que es **inequivocamente** un dato de cobro:
 *
 * - **CBU / CVU**: 22 digitos exactos. En Argentina no hay otra cosa con 22
 *   digitos seguidos.
 * - **Tarjeta**: 13 a 19 digitos **que pasen Luhn**. Luhn no prueba que la
 *   tarjeta exista, pero descarta casi todos los numeros largos que no son
 *   tarjetas —un numero de pedido, una factura, un codigo de seguimiento— y sin
 *   el, el filtro enmascararia cualquier numero largo.
 * - **Alias bancario**: solo **detras de su palabra clave** (`alias`, `cbu`,
 *   `cvu`). Un alias son palabras separadas por puntos, que es exactamente la
 *   forma de un dominio, de un nombre de archivo y de media descripcion de
 *   gasto. Enmascarar por forma sola convierte "compre en super.chino" en
 *   "compre en [alias]".
 *
 * El costo de esa ultima decision esta elegido a conciencia: **un alias suelto,
 * sin ninguna palabra que lo anuncie, pasa el filtro.** Es un falso negativo
 * conocido. Se prefiere a un filtro que enmascara descripciones legitimas,
 * porque ese se desactiva en una semana y entonces no filtra nada.
 */

/** La clase dice *que* se encontro; el largo, cuanto texto se reemplazo. */
export interface Hallazgo {
  clase: 'cbu' | 'tarjeta' | 'alias'
  largo: number
}

export interface Filtrado {
  texto: string
  hallazgos: Hallazgo[]
}

/**
 * Los patrones, **en este orden**, de lo mas especifico a lo mas general.
 *
 * El orden es contrato y no detalle de implementacion: los 22 digitos de un CBU
 * contienen subcadenas de 16, y alguna pasa Luhn por casualidad. Si la tarjeta
 * se buscara primero, un CBU quedaria partido —seis digitos reales a la vista y
 * una etiqueta que miente sobre lo que habia—. Hay un test que lo fija.
 */
const PATRONES: { clase: Hallazgo['clase']; expresion: RegExp; valido?: (t: string) => boolean }[] =
  [
    {
      clase: 'cbu',
      // 22 digitos, admitiendo espacios o guiones entre grupos. Los bordes
      // impiden morder 22 digitos de adentro de una corrida mas larga.
      expresion: /(?<![\d-])(?:\d[ -]?){21}\d(?![\d-])/g,
      valido: (t) => soloDigitos(t).length === 22,
    },
    {
      clase: 'tarjeta',
      expresion: /(?<![\d-])(?:\d[ -]?){12,18}\d(?![\d-])/g,
      valido: (t) => {
        const d = soloDigitos(t)
        return d.length >= 13 && d.length <= 19 && pasaLuhn(d)
      },
    },
    {
      clase: 'alias',
      /**
       * La palabra clave queda **afuera** de lo que se reemplaza (grupo de
       * captura), para que el texto que ve el modelo siga diciendo "mi alias es
       * [alias]". Perder la palabra tambien perderia el sentido de la frase, y
       * el modelo necesita entender que ahi habia un destino de cobro.
       *
       * El `(?!@)` y el `(?<![\w@.])` son por los mails: `ana.perez@dominio`
       * tiene la forma de un alias y no lo es.
       */
      expresion:
        /\b(alias|cbu|cvu)\b(\s*(?:es|:)?\s*)(?<![\w@.])([a-z0-9]+(?:\.[a-z0-9]+){1,4})(?![\w@.])/gi,
    },
  ]

function soloDigitos(texto: string): string {
  return texto.replace(/\D/g, '')
}

/**
 * Luhn, el digito verificador de las tarjetas: se duplican los digitos en las
 * posiciones impares contando desde la derecha, los resultados de dos cifras se
 * suman entre si (18 → 1+8), y el total tiene que ser multiplo de 10.
 */
function pasaLuhn(digitos: string): boolean {
  let suma = 0
  let duplicar = false
  for (let i = digitos.length - 1; i >= 0; i -= 1) {
    let n = digitos.charCodeAt(i) - 48
    if (duplicar) {
      n *= 2
      if (n > 9) n -= 9
    }
    suma += n
    duplicar = !duplicar
  }
  return suma % 10 === 0
}

export function filtrarSensible(entrada: string): Filtrado {
  const hallazgos: Hallazgo[] = []
  let texto = entrada

  for (const patron of PATRONES) {
    texto = texto.replace(patron.expresion, (coincidencia, ...grupos) => {
      if (patron.clase === 'alias') {
        const [palabra, union, valor] = grupos as string[]
        hallazgos.push({ clase: 'alias', largo: valor.length })
        return `${palabra}${union}[alias]`
      }
      if (patron.valido !== undefined && !patron.valido(coincidencia)) return coincidencia
      hallazgos.push({ clase: patron.clase, largo: coincidencia.length })
      return `[${patron.clase}]`
    })
  }

  return { texto, hallazgos }
}

import { z } from 'zod'
import { Money } from '#domain/money'

/**
 * ING-1 — el esquema del borrador, y la unica puerta por la que entra la salida
 * de un modelo.
 *
 * **Zod aca y VineJS en el controlador.** No es inconsistencia: son dos
 * problemas distintos. VineJS valida la frontera HTTP —datos con forma, y
 * lanzar esta bien, porque un 422 es la respuesta correcta a un cliente que
 * manda mal—. Esto parsea JSON que escribio un modelo, donde hace falta un
 * resultado **inspeccionable**: se mira el motivo, se decide y se degrada
 * (ING-6). Si esto lanzara, la tuberia terminaria en un 500 cada vez que el
 * modelo contesta raro, que es justo lo que ING-6 prohibe.
 *
 * **En este archivo no hay un solo import de un repositorio, y es a proposito.**
 * El criterio de ING-1 es "lo que no valida no se persiste"; la forma mas fuerte
 * de cumplirlo no es acordarse de no guardar, es no tener con que.
 */

const CONFIANZAS = ['alta', 'media', 'baja'] as const
export type Confianza = (typeof CONFIANZAS)[number]

/**
 * Todo campo viaja como `{ valor, confianza }`, incluso los que el modelo casi
 * siempre acierta.
 *
 * Que la confianza sea **obligatoria** es lo que sostiene a ING-4: si pudiera
 * faltar, el campo llegaria a la pantalla sin con que marcarse y se mostraria
 * como seguro algo que el modelo adivino. Un default tampoco sirve —elegir
 * "alta" seria inventar, y "baja" haria confirmar todo—.
 */
const campo = <T extends z.ZodTypeAny>(valor: T) =>
  z.object({ valor, confianza: z.enum(CONFIANZAS) })

/**
 * El monto pasa por `Money`, que es la unica autoridad sobre que es un monto
 * valido en este proyecto (centavos enteros, dentro del rango seguro). Escribir
 * el limite otra vez aca seria tener dos, y el dia que cambie uno el otro
 * miente.
 */
const montoEnCentavos = z.number().refine(
  (n) => {
    try {
      Money.fromCents(n)
      return n >= 1
    } catch {
      return false
    }
  },
  { message: 'el monto tiene que ser centavos enteros, positivo y dentro del rango seguro' }
)

/**
 * La fecha se valida dos veces: la forma con la expresion y la **existencia**
 * reconstruyendola. `2026-02-31` pasa cualquier regex de AAAA-MM-DD y no es un
 * dia; dejarla entrar mueve el error a la base, donde el mensaje ya no dice de
 * donde salio.
 */
const fechaIso = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((texto) => {
    const [a, m, d] = texto.split('-').map(Number)
    const fecha = new Date(Date.UTC(a, m - 1, d))
    return fecha.getUTCFullYear() === a && fecha.getUTCMonth() === m - 1 && fecha.getUTCDate() === d
  }, 'la fecha tiene la forma correcta pero no existe')

/**
 * `.nullable()` sobre el campo entero y no sobre el valor: "no lo encontre" es
 * la ausencia del dato, no un valor con poca confianza, y la pantalla tiene que
 * poder distinguirlos para pedir el que falta.
 */
export const esquemaBorrador = z.object({
  descripcion: campo(z.string().trim().min(1).max(200)),
  monto_cents: campo(montoEnCentavos),
  fecha: campo(fechaIso).nullable(),
  pagador: campo(z.string().trim().min(1).max(80)).nullable(),
})

export type BorradorDeGasto = z.infer<typeof esquemaBorrador>

/**
 * Los motivos son un conjunto cerrado: ING-6 los traduce a lo que ve el usuario.
 *
 * **`sin_datos` no es una respuesta rota**, y por eso es un motivo propio: es la
 * que el prompt le pide al modelo cuando no puede determinar el monto. Hasta el
 * 3 de diciembre caia en `no_es_json`, que decia "el modelo contesto basura"
 * cuando el modelo habia obedecido. La pantalla de FE-5 traduce esto, y "no
 * entendi lo que pegaste" no le pide a la persona lo mismo que "fallo el formato
 * de la respuesta": lo primero se arregla escribiendo mejor el mensaje, lo
 * segundo no se arregla con nada que ella pueda hacer.
 */
export type MotivoDeRechazo = 'no_es_json' | 'no_cumple_el_esquema' | 'sin_datos'

export type ResultadoDeParseo =
  | { ok: true; borrador: BorradorDeGasto }
  | { ok: false; motivo: MotivoDeRechazo; detalle: string }

/**
 * Recorta el primer valor JSON que haya en el texto, sea objeto o arreglo.
 *
 * Hace falta porque la respuesta mas comun de un modelo no es JSON pelado: es
 * JSON dentro de un bloque de markdown, o con una frase amable antes. Se busca
 * desde el primer delimitador hasta el ultimo del mismo tipo en lugar de
 * emparejar: emparejar obliga a entender strings y escapes —`"{"` adentro de una
 * descripcion rompe el conteo ingenuo— y eso ya lo sabe hacer `JSON.parse`. Si
 * lo recortado no es JSON valido, falla ahi y el motivo es el correcto.
 *
 * **Por que tambien se recorta el arreglo**, y no solo el objeto de adentro: un
 * modelo al que se le pide un gasto a veces devuelve una lista de varios. Si el
 * recorte se quedara con el primer objeto, la aplicacion aceptaria el primer
 * gasto y **perderia los otros en silencio**, que es la peor de las tres
 * opciones. Recortando el arreglo entero, el esquema lo rechaza y la ingesta
 * degrada avisando. El dia que ING-2 acepte varios gastos por entrada, esto
 * cambia en un lugar.
 */
function recortarJson(crudo: string): string | null {
  const llave = crudo.indexOf('{')
  const corchete = crudo.indexOf('[')
  const esArreglo = corchete !== -1 && (llave === -1 || corchete < llave)
  const desde = esArreglo ? corchete : llave
  const hasta = crudo.lastIndexOf(esArreglo ? ']' : '}')
  if (desde === -1 || hasta <= desde) return null
  return crudo.slice(desde, hasta + 1)
}

/**
 * El modelo dijo "no hay un gasto aca", que es lo que el prompt le pide cuando
 * no puede determinar el monto.
 *
 * **Se reconoce por igualdad y no por contenido, y esa es la parte importante.**
 * Buscar la palabra adentro del texto haria que cualquier explicacion del modelo
 * que la mencione —"no puedo extraerlo, devuelvo null"— se informe como "no hay
 * datos", y un fallo de formato quedaria escondido detras de un mensaje
 * tranquilizador. Un chequeo que muestra "no pude mirar" como "todo bien" se
 * apaga solo. Hay un test que fija ese limite.
 */
function dijoQueNoHayDatos(crudo: string): boolean {
  const sinMarkdown = crudo
    .trim()
    .replace(/^```[a-z]*\s*/i, '')
    .replace(/```$/, '')
    .trim()
  return sinMarkdown === 'null'
}

export function parsearBorrador(crudo: string): ResultadoDeParseo {
  if (dijoQueNoHayDatos(crudo)) {
    return {
      ok: false,
      motivo: 'sin_datos',
      detalle: 'el modelo contesto que no hay un gasto que extraer',
    }
  }

  const recortado = recortarJson(crudo)
  if (recortado === null) {
    return {
      ok: false,
      motivo: 'no_es_json',
      detalle: 'la respuesta no contiene ningun objeto JSON',
    }
  }

  let plano: unknown
  try {
    plano = JSON.parse(recortado)
  } catch (e) {
    return {
      ok: false,
      motivo: 'no_es_json',
      detalle: e instanceof Error ? e.message : 'JSON invalido',
    }
  }

  const resultado = esquemaBorrador.safeParse(plano)
  if (!resultado.success) {
    // El detalle nombra los campos. Sin eso, depurar una respuesta rara del
    // modelo es leer JSON a ojo contra el esquema.
    const detalle = resultado.error.issues
      .map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`)
      .join('; ')
    return { ok: false, motivo: 'no_cumple_el_esquema', detalle }
  }

  return { ok: true, borrador: resultado.data }
}

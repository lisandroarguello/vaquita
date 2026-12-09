import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import {
  TOPE_DE_BYTES_DE_FOTO,
  base64De,
  leerBorrador,
  leerBorradorDeImagen,
} from '../api/borradores'
import { ErrorApi } from '../api/cliente'
import type { Borrador, MotivoDeDegradacion, RespuestaDeBorrador } from '../api/borradores'
import { centavosATextoDeCampo } from '../dinero'

/**
 * FE-5 — pegar un mensaje, mirar lo que el modelo leyo, y recien ahi cargarlo.
 *
 * **El criterio del ticket decide la forma de esta pantalla:** los campos de
 * confianza baja requieren confirmacion explicita. No alcanza con resaltarlos.
 * El riesgo no es que el modelo se equivoque —se va a equivocar—, es que se
 * equivoque y nadie lo mire; un tilde obligatorio por campo dudoso obliga a
 * posar los ojos ahi una vez, que es todo lo que hace falta.
 *
 * **Y por eso mismo la confirmacion no aparece cuando no hay nada en baja.** Una
 * que aparece siempre se tilda sin leer a la semana, y entonces no protege de
 * nada. Es la misma regla que vale para los chequeos de este proyecto: el que
 * acusa lo que estaba bien se apaga solo.
 *
 * **Esta pantalla no crea el gasto.** Le pasa los valores al formulario de FE-4,
 * que es el unico lugar que sabe repartir. Duplicar el reparto aca seria tener
 * dos caminos para cargar un gasto y uno solo testeado de verdad.
 */

/** Lo que esta pantalla le deja al formulario de FE-4 en el estado de la ruta. */
export interface GastoSugerido {
  descripcion: string
  montoTexto: string
  fecha: string | null
}

/**
 * Que decirle a la persona por cada motivo de ING-6.
 *
 * El `Record` sobre el tipo cerrado no es ceremonia: si el backend agrega un
 * motivo, esto no compila hasta que alguien decida el mensaje. Un `default`
 * generico dejaria el motivo nuevo mostrandose como "hubo un problema" para
 * siempre y sin que nadie se entere.
 *
 * Los textos no son intercambiables. `sin_datos` dice que el modelo leyo bien y
 * no habia un gasto: culpar al sistema ahi es mentir y ademas no dice que hacer.
 * `sin_proveedor` es una funcion apagada, no una falla. Y lo que de verdad
 * fallo, se nombra como falla y se invita a reintentar.
 */
const QUE_PASO: Record<MotivoDeDegradacion, string> = {
  sin_datos: 'No encontramos un gasto en ese mensaje. Fijate que tenga el monto, o cargalo a mano.',
  sin_proveedor: 'La lectura automática no está disponible en este momento.',
  timeout: 'La lectura tardó demasiado. Probá de nuevo o cargalo a mano.',
  limite: 'La lectura está al límite de uso por ahora. Probá en un rato o cargalo a mano.',
  red: 'No pudimos leer el mensaje. Probá de nuevo o cargalo a mano.',
  no_es_json: 'La lectura devolvió algo que no pudimos interpretar. Mejor cargalo a mano.',
  no_cumple_el_esquema: 'La lectura devolvió datos incompletos. Mejor cargalo a mano.',
}

const COMO_SE_LLAMA: Record<'cbu' | 'tarjeta' | 'alias', string> = {
  cbu: 'un CBU',
  tarjeta: 'un número de tarjeta',
  alias: 'un alias',
}

export function BorradorDesdeTexto() {
  const { id = '' } = useParams()
  const navegar = useNavigate()

  const [texto, setTexto] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)

  /** Lo leido, ya editable: el borrador es un punto de partida, no un veredicto. */
  const [descripcion, setDescripcion] = useState('')
  const [montoTexto, setMontoTexto] = useState('')
  const [fecha, setFecha] = useState('')

  const [leido, setLeido] = useState<RespuestaDeBorrador | null>(null)
  /** Los campos dudosos que ya fueron mirados, por tilde o por edicion. */
  const [revisados, setRevisados] = useState<Set<string>>(new Set())

  const lectura = useMutation({
    mutationFn: (entrada: string) => leerBorrador(entrada),
    onSuccess: (respuesta) => recibir(respuesta),
    // El error de red es la unica forma en que este endpoint falla de verdad:
    // todo lo que es "el modelo no pudo" llega como 200 degradado.
    onError: () => setAviso(MENSAJE_GENERICO),
  })

  const [archivo, setArchivo] = useState<File | null>(null)

  /**
   * La lectura de una foto, como mutacion aparte y no como un parametro de la
   * de texto: fallan distinto. La de texto solo puede fallar por red —todo lo
   * demas llega como 200 degradado—, y esta tiene ademas el 422 de ING-3, que
   * es el unico error de este flujo que dice algo accionable.
   */
  const lecturaDeFoto = useMutation({
    mutationFn: async (elegida: File) => leerBorradorDeImagen(await base64De(elegida)),
    onSuccess: (respuesta) => recibir(respuesta),
    onError: (error) => {
      // El 422 nombra cual de los cuatro problemas tiene el archivo, y cada uno
      // se arregla distinto. Aplanarlo al generico tiraria justo lo util: la
      // persona volveria a mandar el mismo pdf.
      const suyo = error instanceof ErrorApi ? error.mensajeDe('imagen_base64') : undefined
      setAviso(suyo ?? MENSAJE_DE_FOTO)
    },
  })

  /** Lo que las dos lecturas hacen igual con una respuesta que llego bien. */
  function recibir(respuesta: RespuestaDeBorrador) {
    setLeido(respuesta)
    setRevisados(new Set())
    if (respuesta.borrador === null) {
      setAviso(respuesta.motivo === null ? MENSAJE_GENERICO : QUE_PASO[respuesta.motivo])
      return
    }
    setAviso(null)
    cargarEnLosCampos(respuesta.borrador)
  }

  function leerLaFoto(evento: React.FormEvent) {
    evento.preventDefault()
    if (archivo === null) return
    if (archivo.size > TOPE_DE_BYTES_DE_FOTO) {
      // Medido aca para no subir megabytes que el backend va a rechazar igual.
      // El texto es el mismo que el suyo: dos redacciones del mismo limite se
      // contradicen el dia que una cambie.
      setAviso('La foto pesa demasiado. Sacá una mas chica o bajale la calidad.')
      setLeido(null)
      return
    }
    setAviso(null)
    lecturaDeFoto.mutate(archivo)
  }

  function cargarEnLosCampos(borrador: Borrador) {
    setDescripcion(borrador.descripcion.valor)
    setMontoTexto(centavosATextoDeCampo(borrador.monto_cents.valor))
    setFecha(borrador.fecha?.valor ?? '')
  }

  const borrador = leido?.borrador ?? null

  /**
   * El borrador se dibuja **debajo** de los dos formularios, asi que en una
   * pantalla normal nace fuera de la vista: sin esto, leer un mensaje se ve como
   * que no paso nada. Lleva el foco en vez de solo hacer scroll, porque es lo
   * unico que tambien sirve a quien navega con teclado o con lector de pantalla.
   *
   * Depende de `leido` y no de los campos: `leido` cambia cuando llega una
   * respuesta, mientras que un efecto atado a lo que se escribe robaria el foco
   * mientras la persona corrige el monto.
   */
  const encabezadoDeLoLeido = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    // La guarda es defensa y no logica: la seccion de abajo solo se dibuja con
    // un borrador, asi que sin el la ref esta vacia y no hay a quien enfocar.
    // Medido con un mutante que la afloja: sobrevive, y sobrevive por eso.
    if (leido?.borrador == null) return
    encabezadoDeLoLeido.current?.focus()
    // En jsdom no existe, y no vale la pena simularlo: lo que se verifica es el
    // foco, que es la parte que tambien es accesible.
    encabezadoDeLoLeido.current?.scrollIntoView?.({ block: 'start' })
  }, [leido])

  const dudosos = borrador === null ? [] : camposEnBaja(borrador)
  const faltaRevisar = dudosos.filter((campo) => !revisados.has(campo))

  function marcarRevisado(campo: string) {
    setRevisados((previo) => new Set(previo).add(campo))
  }

  /** El tilde se puede sacar: una casilla que no se puede destildar miente. */
  function alternarRevisado(campo: string) {
    setRevisados((previo) => {
      const nuevo = new Set(previo)
      if (nuevo.has(campo)) nuevo.delete(campo)
      else nuevo.add(campo)
      return nuevo
    })
  }

  function leer(evento: React.FormEvent) {
    evento.preventDefault()
    if (texto.trim() === '') {
      // No se le pega al endpoint con un campo vacio: seria gastar una llamada
      // al modelo para que conteste lo que ya sabemos.
      setAviso('Pegá el mensaje que querés leer.')
      setLeido(null)
      return
    }
    setAviso(null)
    lectura.mutate(texto)
  }

  function seguir() {
    const sugerido: GastoSugerido = {
      descripcion,
      montoTexto,
      fecha: fecha === '' ? null : fecha,
    }
    navegar(`/grupos/${id}/gastos/nuevo`, { state: { sugerido } })
  }

  return (
    <main>
      <Link to={`/grupos/${id}`}>Volver al grupo</Link>
      <h2>Pegar un mensaje o una foto</h2>

      <form onSubmit={leer} noValidate>
        <label htmlFor="mensaje">Pegá el mensaje del banco o la billetera</label>
        <textarea
          id="mensaje"
          value={texto}
          maxLength={4000}
          rows={5}
          onChange={(e) => setTexto(e.target.value)}
        />
        <button type="submit" disabled={lectura.isPending}>
          {lectura.isPending ? 'Leyendo…' : 'Leer el mensaje'}
        </button>
      </form>

      <form onSubmit={leerLaFoto} noValidate>
        <h3>O una foto del ticket</h3>
        {/* El aviso va **antes** del selector y no plegado: despues de mandar la
            foto ya no hay decision que tomar, y lo que se decide es si mandar
            el comprobante con el CBU a la vista. */}
        <p>
          La foto se manda tal como está: no podemos tapar datos sensibles antes, como sí hacemos
          con el texto que pegás.
        </p>
        <label htmlFor="foto">Foto del ticket</label>
        <input
          id="foto"
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
        />
        {/* Un boton deshabilitado y mudo deja a la persona apretandolo: el
            motivo esta escrito y asociado, no solo en el gris del boton. */}
        {archivo === null && <p id="falta-foto">Elegí una foto para poder leerla.</p>}
        <button
          type="submit"
          disabled={archivo === null || lecturaDeFoto.isPending}
          aria-describedby={archivo === null ? 'falta-foto' : undefined}
        >
          {lecturaDeFoto.isPending ? 'Leyendo la foto…' : 'Leer la foto'}
        </button>
      </form>

      {aviso !== null && (
        <>
          <p role="alert">{aviso}</p>
          {/* El camino manual queda a la vista en cualquier degradacion: si esta
              pantalla fuera un callejon sin salida, el 200 degradado del backend
              no serviria de nada. */}
          <Link to={`/grupos/${id}/gastos/nuevo`}>Cargarlo a mano</Link>
        </>
      )}

      {leido !== null && leido.enmascarado.length > 0 && (
        <p>
          Antes de enviarlo sacamos {leido.enmascarado.map((c) => COMO_SE_LLAMA[c]).join(' y ')} del
          mensaje. Por eso puede que la descripción haya quedado corta.
        </p>
      )}

      {borrador !== null && (
        <section>
          {/* `tabIndex={-1}` para que pueda recibir el foco por codigo sin
              entrar en el orden de tabulacion, que es lo que corresponde a algo
              que no es un control. */}
          <h3 ref={encabezadoDeLoLeido} tabIndex={-1}>
            Lo que leímos
          </h3>

          {/* `entrada_filtrada` del backend, no "me acuerdo de que use la foto":
              quien sabe si el filtro corrio es el backend, y una pantalla que lo
              infiera del formulario miente el dia que haya un tercer camino. */}
          {leido !== null && !leido.entrada_filtrada && (
            <p>La foto se envió sin filtrar. Revisá que no hayas mandado datos de más.</p>
          )}

          <Campo
            id="descripcion"
            etiqueta="Descripción"
            confianza={borrador.descripcion.confianza}
            valor={descripcion}
            revisado={revisados.has('descripcion')}
            alCambiar={(v) => {
              setDescripcion(v)
              marcarRevisado('descripcion')
            }}
            alRevisar={() => alternarRevisado('descripcion')}
          />

          <Campo
            id="monto"
            etiqueta="Monto"
            confianza={borrador.monto_cents.confianza}
            valor={montoTexto}
            revisado={revisados.has('monto')}
            alCambiar={(v) => {
              setMontoTexto(v)
              marcarRevisado('monto')
            }}
            alRevisar={() => alternarRevisado('monto')}
          />

          <Campo
            id="fecha"
            etiqueta="Fecha"
            confianza={borrador.fecha?.confianza ?? 'baja'}
            /* Sin fecha no hay nada dudoso que confirmar: no es un dato que el
               modelo haya adivinado mal, es uno que no estaba. El formulario de
               FE-4 pone la de hoy. */
            exigeConfirmacion={borrador.fecha !== null}
            valor={fecha}
            revisado={revisados.has('fecha')}
            alCambiar={(v) => {
              setFecha(v)
              marcarRevisado('fecha')
            }}
            alRevisar={() => alternarRevisado('fecha')}
          />

          {faltaRevisar.length > 0 && (
            <p aria-live="polite">
              Confirmá {faltaRevisar.length === 1 ? 'el campo' : 'los campos'} que marcamos como
              dudoso{faltaRevisar.length === 1 ? '' : 's'} para seguir.
            </p>
          )}

          <button type="button" onClick={seguir} disabled={faltaRevisar.length > 0}>
            Seguir con el gasto
          </button>
        </section>
      )}
    </main>
  )
}

const MENSAJE_DE_FOTO = 'No pudimos leer la foto. Probá de nuevo o cargalo a mano.'

const MENSAJE_GENERICO = 'No pudimos leer el mensaje. Probá de nuevo o cargalo a mano.'

/** Los campos que el modelo —o la regla de ING-4— marco como dudosos. */
function camposEnBaja(borrador: Borrador): string[] {
  const dudosos: string[] = []
  if (borrador.descripcion.confianza === 'baja') dudosos.push('descripcion')
  if (borrador.monto_cents.confianza === 'baja') dudosos.push('monto')
  if (borrador.fecha !== null && borrador.fecha.confianza === 'baja') dudosos.push('fecha')
  return dudosos
}

function Campo({
  id,
  etiqueta,
  confianza,
  valor,
  revisado,
  exigeConfirmacion = true,
  alCambiar,
  alRevisar,
}: {
  id: string
  etiqueta: string
  confianza: 'alta' | 'media' | 'baja'
  valor: string
  revisado: boolean
  exigeConfirmacion?: boolean
  alCambiar: (valor: string) => void
  alRevisar: () => void
}) {
  const dudoso = confianza === 'baja' && exigeConfirmacion

  return (
    <div>
      <label htmlFor={`campo-${id}`}>{etiqueta}</label>
      <input
        id={`campo-${id}`}
        type={id === 'fecha' ? 'date' : 'text'}
        inputMode={id === 'monto' ? 'decimal' : undefined}
        value={valor}
        /* `aria-invalid` y no solo un color: el criterio de FE-8 es que lo que
           distingue un campo nunca dependa de ver. */
        aria-invalid={dudoso && !revisado}
        aria-describedby={dudoso ? `nota-${id}` : undefined}
        onChange={(e) => alCambiar(e.target.value)}
      />
      {dudoso && (
        <>
          <span id={`nota-${id}`}>Esto no estaba claro en el mensaje.</span>
          <input
            id={`revisado-${id}`}
            type="checkbox"
            checked={revisado}
            onChange={() => alRevisar()}
          />
          <label htmlFor={`revisado-${id}`}>Revisé {etiqueta.toLowerCase()}</label>
        </>
      )}
    </div>
  )
}

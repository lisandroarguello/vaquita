import type { APIRequestContext, Page } from '@playwright/test'

/**
 * El escenario que necesitan FE-7 y FE-8: un grupo con dos integrantes, gastos
 * cargados y saldos distintos de cero, para poder mirar las cuatro pantallas de
 * adentro de la sesion.
 *
 * Se arma **por API y no por navegador**, al contrario del recorrido de QA-4.
 * Es a proposito y no es una inconsistencia: el recorrido existe para probar
 * que las pantallas encadenan bien, asi que ahi el camino largo *es* el objeto
 * de la prueba. Aca el objeto son el ancho y la accesibilidad de cada pantalla,
 * y pasar por los formularios para llegar solo agrega quince segundos y cinco
 * formas nuevas de que el test falle por algo que no esta midiendo.
 *
 * Los datos son generados y de un solo uso: el mail lleva la marca de la
 * corrida, igual que en el recorrido, porque esto escribe en una base de verdad
 * y dos corridas no se pueden pisar.
 */

export interface Escenario {
  token: string
  grupoId: string
  nombreGrupo: string
}

const CLAVE = 'vaquita-de-prueba-2026'

async function registrar(api: APIRequestContext, nombre: string, marca: string) {
  const email = `${nombre.toLowerCase()}.${marca}@vaquita.example`
  const r = await api.post('/api/v1/auth/signup', {
    data: { email, password: CLAVE, display_name: nombre },
  })
  if (!r.ok()) throw new Error(`no se pudo registrar a ${nombre}: ${r.status()} ${await r.text()}`)
  const cuerpo = await r.json()
  return { email, token: cuerpo.token.value as string }
}

/**
 * Las excepciones de aca llevan el texto "no se pudo": cuando el escenario no
 * se puede armar, lo que corresponde es **no pude mirar** y no "falla", porque
 * nadie midio todavia ni un ancho ni un contraste. Los specs lo distinguen por
 * ese texto.
 */
export async function armarEscenario(api: APIRequestContext): Promise<Escenario> {
  const marca = String(Date.now())
  const ana = await registrar(api, 'Ana', marca)
  const bruno = await registrar(api, 'Bruno', marca)
  const autorizada = { Authorization: `Bearer ${ana.token}` }

  const nombreGrupo = `Pantallas ${marca}`
  const creado = await api.post('/api/v1/groups', {
    headers: autorizada,
    data: { name: nombreGrupo },
  })
  if (!creado.ok()) throw new Error(`no se pudo crear el grupo: ${creado.status()}`)
  const grupoId = (await creado.json()).group.id as string

  const sumado = await api.post(`/api/v1/groups/${grupoId}/members`, {
    headers: autorizada,
    data: { email: bruno.email },
  })
  if (!sumado.ok()) throw new Error(`no se pudo sumar a Bruno: ${sumado.status()}`)

  const grupo = await api.get(`/api/v1/groups/${grupoId}`, { headers: autorizada })
  if (!grupo.ok()) throw new Error(`no se pudo leer el grupo: ${grupo.status()}`)
  const integrantes = (await grupo.json()).members as { id: string; display_name: string }[]
  const membresia = (quien: string) => {
    const encontrado = integrantes.find((i) => i.display_name === quien)
    if (encontrado === undefined) throw new Error(`no se pudo ubicar la membresia de ${quien}`)
    return encontrado.id
  }

  /**
   * Dos gastos y no uno: con uno solo, los saldos quedan simetricos y la
   * pantalla de cierre muestra una transferencia obvia. Con estos dos el plan
   * sigue siendo de una transferencia pero los montos son largos —seis digitos
   * con separadores— que es justo lo que puede desbordar a 320 px.
   */
  const gastos = [
    {
      description: 'Cabaña, cinco noches con desayuno incluido',
      amount_cents: 48_000_00,
      split_mode: 'equal' as const,
      paid_by: membresia('Ana'),
      shares: [{ membership_id: membresia('Ana') }, { membership_id: membresia('Bruno') }],
    },
    {
      description: 'Supermercado, nafta y peajes de ida y vuelta',
      amount_cents: 32_000_00,
      split_mode: 'exact' as const,
      paid_by: membresia('Ana'),
      shares: [
        { membership_id: membresia('Ana'), amount_cents: 12_000_00 },
        { membership_id: membresia('Bruno'), amount_cents: 20_000_00 },
      ],
    },
  ]
  for (const gasto of gastos) {
    const r = await api.post(`/api/v1/groups/${grupoId}/expenses`, {
      headers: autorizada,
      data: { ...gasto, incurred_on: new Date().toISOString().slice(0, 10) },
    })
    if (!r.ok()) {
      throw new Error(`no se pudo cargar "${gasto.description}": ${r.status()} ${await r.text()}`)
    }
  }

  return { token: ana.token, grupoId, nombreGrupo }
}

/**
 * Deja la sesion puesta antes de que la aplicacion arranque.
 *
 * `addInitScript` y no un `localStorage.setItem` despues de `goto`: el token se
 * rehidrata **en el arranque** (`rehidratarToken`), asi que escribirlo despues
 * de cargar la pagina llega tarde y la ruta protegida ya rebota al login.
 */
export async function ponerSesion(page: Page, token: string) {
  await page.addInitScript((valor) => {
    window.localStorage.setItem('vaquita.token', valor)
  }, token)
}

/**
 * Las pantallas que FE-7 y FE-8 tienen que cubrir.
 *
 * **Los nombres viven en una sola lista y no en dos.** Antes la de accesibilidad
 * estaba escrita aparte, porque Playwright necesita los nombres de los tests
 * antes de que exista el escenario y la url del grupo recien se sabe despues. El
 * resultado era que una pantalla nueva entraba al chequeo de anchos y **se
 * salteaba el de accesibilidad en silencio**, que es la peor forma de fallar:
 * verde en los dos lados y uno de los dos sin mirar nada. Paso con FE-5.
 *
 * Aca el nombre, la señal y si hace falta sesion son estaticos —alcanzan para
 * nombrar los tests— y la url se resuelve con el escenario ya armado.
 */
export const PANTALLAS = [
  { nombre: 'entrar', sesion: false, señal: /entrar a vaquita|entrar/i },
  { nombre: 'registro', sesion: false, señal: /crear (una )?cuenta|registr/i },
  { nombre: 'grupos', sesion: true, señal: /tus grupos|grupos/i },
  { nombre: 'grupo', sesion: true, señal: null },
  { nombre: 'nuevo-gasto', sesion: true, señal: /cargar un gasto/i },
  { nombre: 'borrador-desde-texto', sesion: true, señal: /pegar un mensaje/i },
  { nombre: 'cierre', sesion: true, señal: /c[oó]mo cierra/i },
] as const

export type NombreDePantalla = (typeof PANTALLAS)[number]['nombre']

/** La url de cada pantalla, que depende del grupo que armo el escenario. */
function urlDe(nombre: NombreDePantalla, escenario: Escenario): string {
  switch (nombre) {
    case 'entrar':
      return '/entrar'
    case 'registro':
      return '/registro'
    case 'grupos':
      return '/'
    case 'grupo':
      return `/grupos/${escenario.grupoId}`
    case 'nuevo-gasto':
      return `/grupos/${escenario.grupoId}/gastos/nuevo`
    case 'borrador-desde-texto':
      return `/grupos/${escenario.grupoId}/gastos/desde-texto`
    case 'cierre':
      return `/grupos/${escenario.grupoId}/cierre`
  }
}

/** La señal del grupo es su nombre, que tampoco se sabe hasta armarlo. */
function señalDe(nombre: NombreDePantalla, escenario: Escenario): RegExp {
  const estatica = PANTALLAS.find((p) => p.nombre === nombre)?.señal
  if (estatica !== null && estatica !== undefined) return estatica
  return new RegExp(escenario.nombreGrupo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
}

export function pantallas(escenario: Escenario) {
  return PANTALLAS.map((p) => ({
    nombre: p.nombre,
    url: urlDe(p.nombre, escenario),
    sesion: p.sesion,
    señal: señalDe(p.nombre, escenario),
  }))
}

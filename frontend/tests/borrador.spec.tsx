import { describe, expect, test } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../src/App'
import { CLAVE } from '../src/auth/token'
import { USUARIO, instalarBackend, montar } from './ayudas'

/**
 * FE-5 — pegar un mensaje y revisar el borrador antes de que se vuelva un gasto.
 *
 * **El criterio del ticket es uno solo y es el que manda sobre la forma de la
 * pantalla:** los campos de confianza baja requieren confirmacion explicita.
 *
 * Por que eso y no "marcarlos en amarillo": el riesgo de esta pantalla no es
 * que el modelo se equivoque —se va a equivocar—, es que se equivoque y la
 * persona no lo mire. Un resaltado se ignora; un boton que no se puede apretar
 * hasta tildar "lo revise" obliga a posar los ojos en el campo exactamente una
 * vez, que es todo lo que se necesita.
 *
 * Y la contracara, que esta igual de testeada: **cuando no hay nada en baja no
 * hay nada que confirmar**. Una confirmacion que aparece siempre se vuelve un
 * tramite que se tilda sin leer, y entonces no protege de nada. Es la misma
 * regla de los chequeos: el que acusa lo que estaba bien se apaga en una semana.
 *
 * Lo que esta pantalla **no** hace: crear el gasto. Entrega los valores al
 * formulario de FE-4, que es el unico lugar donde se decide el reparto. Duplicar
 * eso aca seria tener dos formas de cargar un gasto y una sola testeada.
 */

const ID = '22222222-2222-4222-8222-222222222222'
const ANA = 'aaaa1111-1111-4111-8111-111111111111'
const BRUNO = 'bbbb2222-2222-4222-8222-222222222222'

const DETALLE = {
  group: {
    id: ID,
    name: 'Finde en la costa',
    currency: 'ARS',
    status: 'open',
    my_membership_id: ANA,
    my_role: 'admin',
  },
  members: [
    {
      id: ANA,
      display_name: 'Ana',
      role: 'admin',
      payout_alias: 'ana.mp',
      active: true,
    },
    {
      id: BRUNO,
      display_name: 'Bruno',
      role: 'member',
      payout_alias: null,
      active: true,
    },
  ],
  totals: { expense_count: 0, expense_total_cents: 0, payment_count: 0 },
}

const BALANCES = { currency: 'ARS', balances: [] }

/** Un borrador con todo en alta: el caso donde no hay nada que confirmar. */
const TODO_SEGURO = {
  borrador: {
    descripcion: { valor: 'Compra en COTO CICSA', confianza: 'alta' },
    monto_cents: { valor: 1_545_000, confianza: 'alta' },
    fecha: { valor: '2026-11-28', confianza: 'alta' },
    pagador: null,
  },
  degradado: false,
  motivo: null,
  enmascarado: [],
  entrada_filtrada: true,
}

/** El caso real de ING-4: el modelo dedujo el monto y la regla lo bajo a baja. */
const MONTO_DUDOSO = {
  borrador: {
    descripcion: { valor: 'Nafta de la ida', confianza: 'alta' },
    monto_cents: { valor: 1_245_050, confianza: 'baja' },
    fecha: null,
    pagador: null,
  },
  degradado: false,
  motivo: null,
  enmascarado: [],
  entrada_filtrada: true,
}

const DOS_DUDOSOS = {
  borrador: {
    descripcion: { valor: 'Pago por transferencia', confianza: 'baja' },
    monto_cents: { valor: 875_050, confianza: 'baja' },
    fecha: { valor: '2026-11-30', confianza: 'alta' },
    pagador: null,
  },
  degradado: false,
  motivo: null,
  enmascarado: ['alias'],
  entrada_filtrada: true,
}

function backend(respuestaDelBorrador: unknown, estado = 200) {
  return instalarBackend({
    'GET /api/v1/me': { estado: 200, cuerpo: USUARIO },
    [`GET /api/v1/groups/${ID}`]: { estado: 200, cuerpo: DETALLE },
    [`GET /api/v1/groups/${ID}/balances`]: { estado: 200, cuerpo: BALANCES },
    // El formulario de FE-4, al que se llega desde aca, pide la sugerencia de
    // ING-5 apenas abre. Sin declararla, el pedido explota contra el backend de
    // mentira y el test pasaria igual —la pantalla no muestra sugerencia—, que
    // es la clase de verde que no significa nada.
    [`GET /api/v1/groups/${ID}/expenses/suggestion?descripcion=Compra%20en%20COTO%20CICSA`]: {
      estado: 200,
      cuerpo: { sugerencia: null },
    },
    'POST /api/v1/drafts/text': { estado, cuerpo: respuestaDelBorrador },
  })
}

function conSesion() {
  window.localStorage.setItem(CLAVE, 'vaq_token_de_prueba')
}

async function pegarYLeer(texto: string) {
  const usuario = userEvent.setup()
  await usuario.type(await screen.findByLabelText(/pegá el mensaje/i), texto)
  await usuario.click(screen.getByRole('button', { name: /leer el mensaje/i }))
  return usuario
}

const RUTA = `/grupos/${ID}/gastos/desde-texto`

describe('FE-5 | lo que el modelo leyo, antes de que sea un gasto', () => {
  test('muestra el borrador con el monto en pesos y no en centavos', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    expect(await screen.findByDisplayValue('Compra en COTO CICSA')).toBeInTheDocument()
    // 1545000 centavos son $15.450,00. Si esta pantalla mostrara el numero
    // crudo, la persona confirmaria un monto mil veces mas grande.
    expect(screen.getByDisplayValue('15.450,00')).toBeInTheDocument()
    expect(screen.getByDisplayValue('2026-11-28')).toBeInTheDocument()
  })

  /**
   * El borrador se dibuja debajo de los dos formularios, asi que en una pantalla
   * normal queda fuera de la vista: sin llevar el foco, leer un mensaje se ve
   * como que no paso nada. Y quien navega con lector de pantalla no tiene
   * ninguna pista de que aparecio algo mas abajo.
   */
  test('al leer, el foco salta a lo que se leyo', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    const encabezado = await screen.findByRole('heading', { name: /lo que leímos/i })
    await waitFor(() => expect(encabezado).toHaveFocus())
    // Y esto, que parece de implementacion y no lo es: **jsdom enfoca cualquier
    // elemento**, tenga o no `tabindex`. Medido con un mutante: sacarle el
    // atributo al h3 deja los tests en verde igual, y en un navegador de verdad
    // el foco no se mueve. Sin esta linea, el test afirma menos de lo que
    // parece afirmar.
    expect(encabezado).toHaveAttribute('tabindex', '-1')
  })

  test('manda el texto al endpoint con la sesion puesta', async () => {
    conSesion()
    const pedidos = backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    await waitFor(() => {
      const pedido = pedidos.find((p) => p.ruta.endsWith('/drafts/text'))
      expect(pedido?.cuerpo).toEqual({
        texto: 'Consumo en COTO por 15.450,00',
      })
      expect(pedido?.autorizacion).toBe('Bearer vaq_token_de_prueba')
    })
  })
})

describe('FE-5 | la confirmacion de lo dudoso', () => {
  test('con un campo en baja no se puede seguir sin confirmarlo', async () => {
    conSesion()
    backend(MONTO_DUDOSO)
    montar(<App />, { ruta: RUTA })

    const usuario = await pegarYLeer('puse yo la nafta, 12450 con cincuenta')

    const seguir = await screen.findByRole('button', {
      name: /seguir con el gasto/i,
    })
    expect(seguir).toBeDisabled()

    await usuario.click(screen.getByRole('checkbox', { name: /revis.*monto/i }))
    expect(seguir).toBeEnabled()
  })

  test('confirmar uno de los dos campos dudosos no alcanza', async () => {
    conSesion()
    backend(DOS_DUDOSOS)
    montar(<App />, { ruta: RUTA })

    const usuario = await pegarYLeer('Pagaste 8.750,50 a alias nafta.shell.ruta2')

    const seguir = await screen.findByRole('button', {
      name: /seguir con el gasto/i,
    })
    await usuario.click(screen.getByRole('checkbox', { name: /revis.*monto/i }))
    expect(seguir).toBeDisabled()

    await usuario.click(screen.getByRole('checkbox', { name: /revis.*descripci/i }))
    expect(seguir).toBeEnabled()
  })

  test('sin campos en baja no hay nada que confirmar', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    expect(await screen.findByRole('button', { name: /seguir con el gasto/i })).toBeEnabled()
    // La contracara del criterio, y va en un test porque es lo que evita que la
    // confirmacion se vuelva un tramite: si apareciera siempre, se tilda sin leer.
    expect(screen.queryByRole('checkbox', { name: /revis/i })).not.toBeInTheDocument()
  })

  test('editar un campo dudoso tambien cuenta como revisarlo', async () => {
    conSesion()
    backend(MONTO_DUDOSO)
    montar(<App />, { ruta: RUTA })

    const usuario = await pegarYLeer('puse yo la nafta, 12450 con cincuenta')

    const seguir = await screen.findByRole('button', {
      name: /seguir con el gasto/i,
    })
    expect(seguir).toBeDisabled()

    // Quien corrige el monto lo miro mas que quien tilda una casilla. Pedirle
    // ademas el tilde seria pedirle que confirme lo que acaba de escribir.
    await usuario.clear(screen.getByLabelText(/^monto$/i))
    await usuario.type(screen.getByLabelText(/^monto$/i), '12.450,50')
    expect(seguir).toBeEnabled()
  })
})

describe('FE-5 | cuando no se pudo leer', () => {
  test('"no hay un gasto aca" se dice distinto de "fallo el formato"', async () => {
    conSesion()
    backend({
      borrador: null,
      degradado: true,
      motivo: 'sin_datos',
      enmascarado: [],
    })
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('manana nos juntamos a las 8')

    /**
     * El motivo es lo unico que esta pantalla tiene para elegir que decir, y
     * `sin_datos` significa que el modelo leyo bien y no habia gasto. Decirle
     * "hubo un problema" a quien pego un mensaje que efectivamente no tiene un
     * gasto es culpar al sistema de algo que no paso, y encima no le dice que
     * hacer.
     */
    const aviso = await screen.findByRole('alert')
    expect(aviso).toHaveTextContent(/no encontramos un gasto/i)
    expect(aviso).not.toHaveTextContent(/problema|error/i)
  })

  test('sin clave configurada se dice que la lectura no esta disponible', async () => {
    conSesion()
    backend({
      borrador: null,
      degradado: true,
      motivo: 'sin_proveedor',
      enmascarado: [],
    })
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    expect(await screen.findByRole('alert')).toHaveTextContent(/no est[áa] disponible/i)
  })

  test('cualquier degradacion deja a mano el camino manual', async () => {
    conSesion()
    backend({
      borrador: null,
      degradado: true,
      motivo: 'timeout',
      enmascarado: [],
    })
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    /**
     * ING-6 entero existe para esto: el fallo del modelo no puede dejar a la
     * persona sin poder cargar el gasto. Si esta pantalla fuera un callejon sin
     * salida, la degradacion del backend no serviria de nada.
     */
    await screen.findByRole('alert')
    expect(screen.getByRole('link', { name: /cargarlo a mano/i })).toHaveAttribute(
      'href',
      `/grupos/${ID}/gastos/nuevo`
    )
  })

  test('un 500 no deja la pantalla muda', async () => {
    conSesion()
    backend({ errors: [{ message: 'Se rompio' }] }, 500)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  test('sin texto no se le pega al endpoint', async () => {
    conSesion()
    const pedidos = backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    const usuario = userEvent.setup()
    await screen.findByLabelText(/pegá el mensaje/i)
    await usuario.click(screen.getByRole('button', { name: /leer el mensaje/i }))

    expect(pedidos.some((p) => p.ruta.endsWith('/drafts/text'))).toBe(false)
    expect(await screen.findByRole('alert')).toHaveTextContent(/peg[áa]/i)
  })
})

describe('FE-5 | lo que se saco antes de enviarlo', () => {
  test('avisa que se enmascaro un alias, sin mostrarlo', async () => {
    conSesion()
    backend(DOS_DUDOSOS)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Pagaste 8.750,50 a alias nafta.shell.ruta2')

    // Que se le diga importa: la descripcion quedo pobre **por esto**, y sin el
    // aviso parece que el modelo no entendio.
    const nota = await screen.findByText(/sacamos un alias/i)
    expect(nota).toBeInTheDocument()
    /**
     * El aviso nombra la **clase** de dato, nunca el dato. El alias sigue en el
     * cuadro de texto —lo escribio la persona y es suyo—, asi que la afirmacion
     * se hace sobre el aviso y no sobre la pantalla entera: el primer intento de
     * este test miraba todo el `body` y fallaba por el texto pegado, que es
     * exactamente lo que no habia que mirar.
     */
    expect(nota.textContent).not.toContain('nafta.shell.ruta2')
  })
})

describe('FE-5 | como se llega', () => {
  test('el grupo ofrece pegar un mensaje al lado de cargar a mano', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: `/grupos/${ID}` })

    // Las dos puertas juntas: la automatica no reemplaza a la manual, porque la
    // automatica se puede caer y la manual no.
    expect(await screen.findByRole('link', { name: /pegar un mensaje/i })).toHaveAttribute(
      'href',
      `/grupos/${ID}/gastos/desde-texto`
    )
    expect(screen.getByRole('link', { name: /cargar un gasto/i })).toBeInTheDocument()
  })
})

describe('FE-5 | lo que sigue', () => {
  test('seguir lleva los valores al formulario de gasto', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    const usuario = await pegarYLeer('Consumo en COTO por 15.450,00')
    await usuario.click(await screen.findByRole('button', { name: /seguir con el gasto/i }))

    // El formulario de FE-4, ya con lo que el modelo leyo adentro: esta pantalla
    // no crea el gasto, se lo pasa al unico lugar que sabe repartirlo.
    expect(await screen.findByRole('heading', { name: /cargar un gasto/i })).toBeInTheDocument()
    expect(screen.getByLabelText(/descripción/i)).toHaveValue('Compra en COTO CICSA')
    expect(screen.getByLabelText(/^monto$/i)).toHaveValue('15.450,00')
    expect(screen.getByLabelText(/fecha/i)).toHaveValue('2026-11-28')
  })
})

/**
 * FE-5, la mitad de imagen — ING-3 ya existia del lado del backend y solo se
 * podia usar con curl.
 *
 * Dos consecuencias de que la entrada sea una foto y no un texto, que estan en
 * el contrato del endpoint y por eso se prueban desde aca:
 *
 * - **`entrada_filtrada: false`.** El filtro de datos sensibles de ING-7 corre
 *   sobre texto; una foto se manda tal como esta. Eso no se puede esconder: la
 *   persona tiene que poder decidir no mandar la foto del comprobante con el
 *   CBU a la vista, y para decidirlo necesita saberlo **antes**.
 * - **El monto siempre viene en `baja`.** Es la misma regla de ING-4 corriendo
 *   sobre una entrada vacia: no hay texto donde verificar que el numero estaba
 *   escrito. Asi que la confirmacion explicita se dispara siempre en este
 *   camino, y eso es correcto y no un defecto.
 */

/** Lo que el backend contesta a una foto: monto en baja, entrada sin filtrar. */
const DESDE_FOTO = {
  borrador: {
    descripcion: { valor: 'Supermercado Dia', confianza: 'alta' },
    monto_cents: { valor: 983_000, confianza: 'baja' },
    fecha: { valor: '2026-12-01', confianza: 'media' },
    pagador: null,
  },
  degradado: false,
  motivo: null,
  enmascarado: [],
  entrada_filtrada: false,
}

function backendConFoto(respuesta: unknown, estado = 200) {
  return instalarBackend({
    'GET /api/v1/me': { estado: 200, cuerpo: USUARIO },
    [`GET /api/v1/groups/${ID}`]: { estado: 200, cuerpo: DETALLE },
    [`GET /api/v1/groups/${ID}/balances`]: { estado: 200, cuerpo: BALANCES },
    // El formulario de FE-4, al que se llega desde aca, pide la sugerencia de
    // ING-5 apenas abre. Sin declararla, el pedido explota contra el backend de
    // mentira y el test pasaria igual —la pantalla no muestra sugerencia—, que
    // es la clase de verde que no significa nada.
    [`GET /api/v1/groups/${ID}/expenses/suggestion?descripcion=Compra%20en%20COTO%20CICSA`]: {
      estado: 200,
      cuerpo: { sugerencia: null },
    },
    'POST /api/v1/drafts/image': { estado, cuerpo: respuesta },
  })
}

/** Una foto de mentira: los bytes no importan, el backend es el mock. */
function foto(nombre = 'ticket.png', bytes = 64, tipo = 'image/png') {
  return new File([new Uint8Array(bytes)], nombre, { type: tipo })
}

async function elegirYLeer(archivo: File) {
  const usuario = userEvent.setup()
  await usuario.upload(await screen.findByLabelText(/foto del ticket/i), archivo)
  await usuario.click(screen.getByRole('button', { name: /leer la foto/i }))
  return usuario
}

describe('FE-5 | desde una foto', () => {
  test('manda la foto en base64, sin el prefijo de data-url, con la sesion puesta', async () => {
    conSesion()
    const pedidos = backendConFoto(DESDE_FOTO)
    montar(<App />, { ruta: RUTA })

    await elegirYLeer(foto())

    await waitFor(() => {
      const pedido = pedidos.find((p) => p.ruta.endsWith('/drafts/image'))
      expect(pedido?.autorizacion).toBe('Bearer vaq_token_de_prueba')
      const cuerpo = pedido?.cuerpo as { imagen_base64?: string } | undefined
      /**
       * Sin el `data:image/png;base64,` adelante. El backend tolera el prefijo
       * pero **ignora el tipo que declara** —lo decide por los bytes—, asi que
       * mandarlo solo agranda el cuerpo de un endpoint que ya esta al limite
       * del body parser.
       */
      expect(cuerpo?.imagen_base64).toBeDefined()
      expect(cuerpo?.imagen_base64).not.toMatch(/^data:/)
      expect(cuerpo?.imagen_base64).toMatch(/^[A-Za-z0-9+/=]+$/)
    })
  })

  test('el borrador de la foto se muestra y el monto exige confirmacion', async () => {
    conSesion()
    backendConFoto(DESDE_FOTO)
    montar(<App />, { ruta: RUTA })

    const usuario = await elegirYLeer(foto())

    expect(await screen.findByDisplayValue('Supermercado Dia')).toBeInTheDocument()
    expect(screen.getByDisplayValue('9.830,00')).toBeInTheDocument()
    // `entrada_filtrada: false` del backend, dicho donde se esta revisando: lo
    // que se mando ya salio sin filtrar, y eso cambia que conviene mirar.
    expect(screen.getByText(/se envi[oó] sin filtrar/i)).toBeInTheDocument()

    // Por ING-4 el monto de una foto nunca llega en alta. La pantalla no lo
    // trata distinto por eso: la confirmacion es la misma y se dispara sola.
    const seguir = screen.getByRole('button', { name: /seguir con el gasto/i })
    expect(seguir).toBeDisabled()
    await usuario.click(screen.getByRole('checkbox', { name: /revis.*monto/i }))
    expect(seguir).toBeEnabled()
  })

  test('avisa que la foto se manda sin filtrar, y lo avisa antes de mandarla', async () => {
    conSesion()
    backendConFoto(DESDE_FOTO)
    montar(<App />, { ruta: RUTA })

    /**
     * El aviso tiene que estar **antes** del envio, no despues: despues ya no
     * hay decision que tomar. Por eso se busca con la pantalla recien abierta y
     * sin desplegar nada —un acordeon de "ver detalles" se lo tragaria—.
     */
    expect(await screen.findByText(/no podemos tapar/i)).toBeVisible()
  })

  test('el camino de texto no muestra ese aviso', async () => {
    conSesion()
    backend(TODO_SEGURO)
    montar(<App />, { ruta: RUTA })

    await pegarYLeer('Consumo en COTO por 15.450,00')

    /**
     * Son dos avisos con dos trabajos distintos. El del formulario de foto esta
     * siempre y sirve para decidir **antes** de mandar. Este otro cuelga del
     * borrador y dice de donde salio lo que se esta revisando; el borrador de
     * texto no lo lleva, porque el texto si se filtro antes de salir (ING-7).
     */
    await screen.findByDisplayValue('Compra en COTO CICSA')
    expect(screen.queryByText(/se envi[oó] sin filtrar/i)).not.toBeInTheDocument()
  })

  test('un archivo que no es una foto muestra el motivo del backend, no un generico', async () => {
    conSesion()
    backendConFoto(
      {
        errors: [
          {
            rule: 'imagen',
            field: 'imagen_base64',
            message: 'Ese archivo no es una foto que podamos leer. Mandá un PNG, JPG, WEBP o GIF.',
          },
        ],
      },
      422
    )
    montar(<App />, { ruta: RUTA })

    /**
     * `applyAccept: false` en el setup, a proposito: el `accept` del input
     * filtra el dialogo del sistema, no lo que se puede elegir —en "todos los
     * archivos" el pdf entra igual—. Un test que respetara el accept probaria
     * el dialogo del navegador y dejaria sin probar el unico caso que importa.
     */
    const usuario = userEvent.setup({ applyAccept: false })
    await usuario.upload(
      await screen.findByLabelText(/foto del ticket/i),
      foto('contrato.pdf', 64, 'application/pdf')
    )
    await usuario.click(screen.getByRole('button', { name: /leer la foto/i }))

    /**
     * El 422 de ING-3 dice **cual de los cuatro problemas** tiene el archivo, y
     * cada uno se arregla distinto. Aplanarlo a "no pudimos leer la foto" seria
     * tirar justamente la parte util: la persona volveria a mandar el mismo pdf.
     */
    expect(await screen.findByRole('alert')).toHaveTextContent(/no es una foto que podamos leer/i)
  })

  test('una foto demasiado grande no llega al endpoint', async () => {
    conSesion()
    const pedidos = backendConFoto(DESDE_FOTO)
    montar(<App />, { ruta: RUTA })

    // 4 MB de archivo: pasa el tope de 3,75 MiB que el backend mide en bytes
    // decodificados. Rechazarlo aca no es desconfiar del backend —el tope de
    // verdad sigue siendo el suyo— es no hacer subir 4 MB para nada.
    await elegirYLeer(foto('enorme.png', 4_000_000))

    expect(await screen.findByRole('alert')).toHaveTextContent(/pesa demasiado/i)
    expect(pedidos.some((p) => p.ruta.endsWith('/drafts/image'))).toBe(false)
  })

  test('el boton de leer la foto dice por que no se puede apretar', async () => {
    conSesion()
    backendConFoto(DESDE_FOTO)
    montar(<App />, { ruta: RUTA })

    // Un boton deshabilitado y mudo deja a la persona apretandolo. El motivo
    // esta en el DOM y asociado al boton, no solo en un gris.
    const boton = await screen.findByRole('button', { name: /leer la foto/i })
    expect(boton).toBeDisabled()
    expect(screen.getByText(/eleg[íi] una foto/i)).toBeInTheDocument()
  })

  test('una degradacion desde la foto tambien deja a mano el camino manual', async () => {
    conSesion()
    backendConFoto({
      borrador: null,
      degradado: true,
      motivo: 'timeout',
      enmascarado: [],
      entrada_filtrada: false,
    })
    montar(<App />, { ruta: RUTA })

    await elegirYLeer(foto())

    expect(await screen.findByRole('alert')).toHaveTextContent(/tard[óo] demasiado/i)
    expect(screen.getByRole('link', { name: /cargarlo a mano/i })).toHaveAttribute(
      'href',
      `/grupos/${ID}/gastos/nuevo`
    )
  })
})

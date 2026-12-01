import { describe, expect, test } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App } from '../src/App'
import { CLAVE } from '../src/auth/token'
import { USUARIO, instalarBackend, montar, respuestaDemorada } from './ayudas'
import type { Manejador, Pedido } from './ayudas'

/**
 * FE-9 — sumar un integrante desde la pantalla del grupo.
 *
 * Lo encontro la poda del Readme: el endpoint existia desde API-2 y **no tenia
 * pantalla**, asi que por navegador un grupo nuevo quedaba con un solo
 * integrante. Un grupo de uno no tiene saldos cruzados, y sin saldos cruzados no
 * hay plan de cierre: el recorrido que define el producto no se podia mostrar.
 *
 * Los cuatro errores de este endpoint son cuatro cosas distintas, y ninguno es
 * "algo se rompio":
 *
 * - **403** quien pide no es administrador. Por eso el formulario no se le
 *   ofrece: ofrecerlo seria ofrecer un error.
 * - **404** ese mail no tiene cuenta. **No** es "el grupo no esta disponible",
 *   que es lo que significa un 404 en todas las demas pantallas.
 * - **409** esa persona ya esta en el grupo.
 * - **200 en vez de 201** no es un error: es alguien desactivado que se
 *   reactiva, con su `membership_id` de antes, al que siguen colgados sus gastos.
 */

const ID = '22222222-2222-4222-8222-222222222222'
const ANA = 'aaaa1111-1111-4111-8111-111111111111'
const BRUNO = 'bbbb2222-2222-4222-8222-222222222222'

function detalle(rol: 'admin' | 'member' = 'admin') {
  return {
    group: {
      id: ID,
      name: 'Finde en la costa',
      currency: 'ARS',
      status: 'open',
      my_membership_id: ANA,
      my_role: rol,
    },
    members: [
      { id: ANA, display_name: 'Ana', role: rol, payout_alias: 'ana.mp', active: true },
      { id: BRUNO, display_name: 'Bruno', role: 'member', payout_alias: null, active: true },
    ],
    totals: { expense_count: 0, expense_total_cents: 0, payment_count: 0 },
  }
}

const BALANCES = {
  currency: 'ARS',
  my_membership_id: ANA,
  balances: [
    { membership_id: ANA, display_name: 'Ana', balance_cents: 0 },
    { membership_id: BRUNO, display_name: 'Bruno', balance_cents: 0 },
  ],
  sums_to_zero: true,
}

function conGrupo(
  alta: Manejador = { estado: 201, cuerpo: { member: { id: 'm3', display_name: 'Caro' } } },
  rol: 'admin' | 'member' = 'admin'
) {
  window.localStorage.setItem(CLAVE, 'vaq_token_guardado')
  return instalarBackend({
    'GET /api/v1/me': { estado: 200, cuerpo: { user: USUARIO } },
    [`GET /api/v1/groups/${ID}`]: { estado: 200, cuerpo: detalle(rol) },
    [`GET /api/v1/groups/${ID}/balances`]: { estado: 200, cuerpo: BALANCES },
    [`POST /api/v1/groups/${ID}/members`]: alta,
  })
}

const RUTA = `/grupos/${ID}`
const altas = (pedidos: Pedido[]) =>
  pedidos.filter((p) => p.metodo === 'POST' && p.ruta.endsWith('/members'))

async function sumar(usuario: ReturnType<typeof userEvent.setup>, mail: string) {
  await usuario.type(await screen.findByLabelText(/mail de quien se suma/i), mail)
  await usuario.click(screen.getByRole('button', { name: /sumar al grupo/i }))
}

describe('integrantes | a quien se le ofrece', () => {
  test('un administrador puede sumar gente', async () => {
    conGrupo()

    montar(<App />, { ruta: RUTA })

    expect(await screen.findByLabelText(/mail de quien se suma/i)).toBeInTheDocument()
  })

  test('a un integrante comun no se le ofrece, porque el backend le dice 403', async () => {
    conGrupo(undefined, 'member')

    montar(<App />, { ruta: RUTA })
    await screen.findByRole('heading', { name: 'Finde en la costa' })

    expect(screen.queryByLabelText(/mail de quien se suma/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /sumar al grupo/i })).not.toBeInTheDocument()
  })
})

describe('integrantes | el alta', () => {
  test('manda el mail, y nada mas', async () => {
    const pedidos = conGrupo()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'caro@vaquita.example')

    await waitFor(() => expect(altas(pedidos)).toHaveLength(1))
    expect(altas(pedidos)[0]?.cuerpo).toEqual({ email: 'caro@vaquita.example' })
  })

  test('el mail se manda sin los espacios de alrededor', async () => {
    const pedidos = conGrupo()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    // Un mail copiado de un chat se trae un espacio adelante la mitad de las
    // veces, y el validador del backend lo rechazaria por la forma.
    await sumar(usuario, '  caro@vaquita.example  ')

    await waitFor(() => expect(altas(pedidos)).toHaveLength(1))
    expect(altas(pedidos)[0]?.cuerpo).toEqual({ email: 'caro@vaquita.example' })
  })

  test('sin mail no se manda ningun pedido', async () => {
    const pedidos = conGrupo()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await screen.findByLabelText(/mail de quien se suma/i)
    await usuario.click(screen.getByRole('button', { name: /sumar al grupo/i }))

    expect(altas(pedidos)).toHaveLength(0)
  })

  test('despues de sumar, el grupo se vuelve a pedir y el campo queda limpio', async () => {
    const pedidos = conGrupo()

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'caro@vaquita.example')

    // Sin volver a pedir el grupo, la persona que acabas de sumar no aparece en
    // la lista y parece que no paso nada.
    await waitFor(() =>
      expect(pedidos.filter((p) => p.ruta === `/api/v1/groups/${ID}`).length).toBeGreaterThanOrEqual(
        2
      )
    )
    expect(await screen.findByLabelText(/mail de quien se suma/i)).toHaveValue('')
  })

  test('mientras el pedido viaja, no se puede mandar otra vez', async () => {
    const demorada = respuestaDemorada()
    const pedidos = conGrupo(demorada.manejador)

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'caro@vaquita.example')

    const boton = screen.getByRole('button', { name: /sumar al grupo/i })
    await waitFor(() => expect(boton).toBeDisabled())
    await usuario.click(boton)
    expect(altas(pedidos)).toHaveLength(1)

    demorada.responder({ estado: 201, cuerpo: { member: { id: 'm3' } } })
  })

  test('reactivar a alguien desactivado es un alta exitosa, aunque conteste 200', async () => {
    const pedidos = conGrupo({
      estado: 200,
      cuerpo: { member: { id: BRUNO, display_name: 'Bruno' } },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'bruno@vaquita.example')

    // El 200 en vez de 201 dice que no se creo una membresia nueva: es la de
    // antes, con los gastos de esa persona todavia colgados. Para la pantalla
    // es exito igual, y tratarlo como error diria que no se sumo a nadie.
    await waitFor(() =>
      expect(pedidos.filter((p) => p.ruta === `/api/v1/groups/${ID}`).length).toBeGreaterThanOrEqual(
        2
      )
    )
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('integrantes | los cuatro errores, que no son el mismo', () => {
  test('un mail sin cuenta se marca en el campo, y no dice que el grupo no existe', async () => {
    conGrupo({
      estado: 404,
      cuerpo: {
        errors: [
          { rule: 'not_found', field: 'email', message: 'No hay ninguna cuenta con ese mail' },
        ],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'nadie@vaquita.example')

    // En todas las demas pantallas un 404 significa "este grupo no esta
    // disponible". Aca significa que ese mail no tiene cuenta, y confundirlos
    // sacaria de la pantalla a alguien que solo escribio un mail mal.
    expect(await screen.findByText(/no hay ninguna cuenta con ese mail/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/mail de quien se suma/i)).toHaveAttribute(
      'aria-invalid',
      'true'
    )
    expect(screen.getByRole('heading', { name: 'Finde en la costa' })).toBeInTheDocument()
    expect(screen.queryByText(/no está disponible|no esta disponible/i)).not.toBeInTheDocument()
  })

  test('alguien que ya esta en el grupo se marca en el campo', async () => {
    conGrupo({
      estado: 409,
      cuerpo: {
        errors: [
          { rule: 'already_member', field: 'email', message: 'Esa persona ya esta en el grupo' },
        ],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'bruno@vaquita.example')

    expect(await screen.findByText(/ya esta en el grupo/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/mail de quien se suma/i)).toHaveAttribute(
      'aria-invalid',
      'true'
    )
  })

  test('el mail escrito no se borra cuando el alta falla', async () => {
    conGrupo({
      estado: 409,
      cuerpo: {
        errors: [
          { rule: 'already_member', field: 'email', message: 'Esa persona ya esta en el grupo' },
        ],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'bruno@vaquita.example')

    // Borrarlo obliga a escribirlo de nuevo para corregir una letra.
    expect(await screen.findByText(/ya esta en el grupo/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/mail de quien se suma/i)).toHaveValue('bruno@vaquita.example')
  })

  test('un 403 se dice tal cual, por si el rol cambio en otra pestaña', async () => {
    conGrupo({
      estado: 403,
      cuerpo: {
        errors: [
          {
            rule: 'forbidden_role',
            message: 'Solo un administrador puede agregar integrantes',
          },
        ],
      },
    })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'caro@vaquita.example')

    // El formulario se esconde segun el rol que trajo la consulta, que pudo
    // cambiar desde entonces. Que el mensaje del backend llegue igual es la
    // diferencia entre "no te alcanza el permiso" y un boton que no hace nada.
    expect(await screen.findByRole('alert')).toHaveTextContent(/administrador/i)
  })

  test('una falla de red se dice sin inventar un motivo', async () => {
    conGrupo({ estado: 500 })

    montar(<App />, { ruta: RUTA })
    const usuario = userEvent.setup()
    await sumar(usuario, 'caro@vaquita.example')

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    // Y el grupo sigue en pantalla: lo que fallo es el alta, no la pantalla.
    expect(screen.getByRole('heading', { name: 'Finde en la costa' })).toBeInTheDocument()
  })
})

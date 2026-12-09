import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'

/**
 * ING-5 por HTTP — `GET /groups/:id/expenses/suggestion`.
 *
 * La regla ya esta probada sin base en `tests/unit/sugerencia.spec.ts`. Lo que
 * se mide aca es lo que solo existe cuando hay una base y un grupo de verdad, y
 * que ningun test de dominio puede ver:
 *
 * - que el historial que alimenta la regla sea el **correcto**: gastos activos,
 *   partes mayores a cero, de **este** grupo;
 * - que un integrante dado de baja no sea propuesto para un gasto nuevo;
 * - que un grupo sin gastos conteste `null` con 200 y no un error;
 * - y que la ruta exista como tal y no se la coma un `/expenses/:id`.
 */

const CLAVE = 'una-clave-de-prueba-larga'

async function limpiar() {
  await db.rawQuery(
    `DELETE FROM expenses WHERE group_id IN
       (SELECT id FROM groups WHERE created_by IN
          (SELECT id FROM users WHERE email LIKE '%@prueba.example'))`
  )
  await db.rawQuery(
    `DELETE FROM memberships WHERE group_id IN
       (SELECT id FROM groups WHERE created_by IN
          (SELECT id FROM users WHERE email LIKE '%@prueba.example'))`
  )
  await db.rawQuery(
    `DELETE FROM groups WHERE created_by IN
       (SELECT id FROM users WHERE email LIKE '%@prueba.example')`
  )
  await db.rawQuery(
    `DELETE FROM auth_access_tokens WHERE tokenable_id IN
       (SELECT id FROM users WHERE email LIKE '%@prueba.example')`
  )
  await db.rawQuery(`DELETE FROM users WHERE email LIKE '%@prueba.example'`)
}

async function persona(client: any, nombre: string) {
  const alta = await client.post('/api/v1/auth/signup').json({
    email: `${nombre}@prueba.example`,
    password: CLAVE,
    display_name: nombre,
  })
  alta.assertStatus(201)
  return { token: alta.body().token.value as string, id: alta.body().user.id as string }
}

async function grupoDeTres(client: any) {
  const ana = await persona(client, 'ana')
  await persona(client, 'bruno')
  await persona(client, 'caro')

  const creado = await client
    .post('/api/v1/groups')
    .bearerToken(ana.token)
    .json({ name: 'Viaje', currency: 'ARS' })
  creado.assertStatus(201)
  const grupo = creado.body().group

  for (const quien of ['bruno', 'caro']) {
    const alta = await client
      .post(`/api/v1/groups/${grupo.id}/members`)
      .bearerToken(ana.token)
      .json({ email: `${quien}@prueba.example` })
    alta.assertStatus(201)
  }

  const detalle = await client.get(`/api/v1/groups/${grupo.id}`).bearerToken(ana.token)
  const porNombre = (n: string) =>
    detalle.body().members.find((m: { display_name: string }) => m.display_name === n).id as string

  return {
    ana,
    grupo,
    membresias: { ana: porNombre('ana'), bruno: porNombre('bruno'), caro: porNombre('caro') },
  }
}

async function cargarGasto(
  client: any,
  g: Awaited<ReturnType<typeof grupoDeTres>>,
  descripcion: string,
  participantes: string[],
  fecha = '2026-11-02'
) {
  const respuesta = await client
    .post(`/api/v1/groups/${g.grupo.id}/expenses`)
    .bearerToken(g.ana.token)
    .json({
      paid_by: g.membresias.ana,
      amount_cents: 300000,
      description: descripcion,
      incurred_on: fecha,
      split_mode: 'equal',
      shares: participantes.map((membership_id) => ({ membership_id })),
    })
  respuesta.assertStatus(201)
  return respuesta.body().expense.id as string
}

function pedir(client: any, g: any, descripcion?: string) {
  const ruta = `/api/v1/groups/${g.grupo.id}/expenses/suggestion`
  return client
    .get(
      descripcion === undefined ? ruta : `${ruta}?descripcion=${encodeURIComponent(descripcion)}`
    )
    .bearerToken(g.ana.token)
}

test.group('ING-5 | la sugerencia por HTTP', (group) => {
  group.each.setup(() => limpiar())
  group.each.teardown(() => limpiar())

  test('sin sesion no se contesta', async ({ client }) => {
    const g = await grupoDeTres(client)
    const respuesta = await client.get(`/api/v1/groups/${g.grupo.id}/expenses/suggestion`)
    respuesta.assertStatus(401)
  })

  test('un grupo sin gastos contesta null con 200', async ({ client, assert }) => {
    const g = await grupoDeTres(client)

    const respuesta = await pedir(client, g, 'Nafta')
    respuesta.assertStatus(200)
    // Que un grupo nuevo no tenga costumbres no es un error de nadie, y un 404
    // obligaria a la pantalla a tratar "todavia no se" como una falla.
    assert.isNull(respuesta.body().sugerencia)
  })

  test('propone el reparto mas usado, con los nombres y en cuantos gastos se basa', async ({
    client,
    assert,
  }) => {
    const g = await grupoDeTres(client)
    await cargarGasto(client, g, 'Super del lunes', [g.membresias.ana, g.membresias.bruno])
    await cargarGasto(client, g, 'Super del jueves', [g.membresias.ana, g.membresias.bruno])
    await cargarGasto(client, g, 'Remis', [g.membresias.ana, g.membresias.caro])

    const respuesta = await pedir(client, g, 'Super del sabado')
    respuesta.assertStatus(200)

    const sugerencia = respuesta.body().sugerencia
    assert.deepEqual(
      sugerencia.participantes.map((p: { display_name: string }) => p.display_name).sort(),
      ['ana', 'bruno']
    )
    // El nombre viaja al lado del id para que la pantalla pueda decir "Ana y
    // Bruno" sin volver a cruzar ids contra la lista de integrantes.
    assert.deepEqual(
      sugerencia.participantes.map((p: { membership_id: string }) => p.membership_id).sort(),
      [g.membresias.ana, g.membresias.bruno].sort()
    )
    assert.equal(sugerencia.base, 'descripcion')
    assert.equal(sugerencia.sobre_cuantos_gastos, 2)
  })

  test('sin descripcion contesta la costumbre del grupo', async ({ client, assert }) => {
    const g = await grupoDeTres(client)
    await cargarGasto(client, g, 'Super', [g.membresias.ana, g.membresias.bruno])
    await cargarGasto(client, g, 'Feria', [g.membresias.ana, g.membresias.bruno])

    // La pantalla la pide con el campo todavia vacio: ese es el caso normal, y
    // contestar 400 ahi dejaria la sugerencia inservible justo al abrir.
    const respuesta = await pedir(client, g)
    respuesta.assertStatus(200)
    assert.equal(respuesta.body().sugerencia.base, 'grupo')
    assert.equal(respuesta.body().sugerencia.sobre_cuantos_gastos, 2)
  })

  test('un gasto anulado deja de contar', async ({ client, assert }) => {
    const g = await grupoDeTres(client)
    await cargarGasto(client, g, 'Nafta de ida', [g.membresias.ana, g.membresias.caro])
    const anulable = await cargarGasto(client, g, 'Nafta de vuelta', [
      g.membresias.ana,
      g.membresias.bruno,
      g.membresias.caro,
    ])
    await cargarGasto(client, g, 'Nafta del regreso', [g.membresias.ana, g.membresias.caro])

    const antes = await pedir(client, g, 'Nafta nueva')
    assert.equal(antes.body().sugerencia.sobre_cuantos_gastos, 2)

    const baja = await client
      .delete(`/api/v1/groups/${g.grupo.id}/expenses/${anulable}`)
      .bearerToken(g.ana.token)
    baja.assertStatus(200)

    const despues = await pedir(client, g, 'Nafta nueva')
    /**
     * Un gasto anulado es historial para la auditoria, no una costumbre: se
     * anulo porque no estaba bien. Si siguiera contando, el error que alguien
     * ya corrigio se le volveria a proponer.
     */
    assert.equal(despues.body().sugerencia.sobre_cuantos_gastos, 2)
    // Ordenado al comparar: el conjunto viene ordenado por id de membresia
    // —que es estable, no alfabetico— porque un reparto es un conjunto y el
    // orden no significa nada. Quien lo muestre decide como listarlo.
    assert.deepEqual(
      despues
        .body()
        .sugerencia.participantes.map((p: { display_name: string }) => p.display_name)
        .sort(),
      ['ana', 'caro']
    )
  })

  test('alguien dado de baja no se propone para un gasto nuevo', async ({ client, assert }) => {
    const g = await grupoDeTres(client)
    await cargarGasto(client, g, 'Super', [g.membresias.ana, g.membresias.caro])
    await cargarGasto(client, g, 'Feria', [g.membresias.ana, g.membresias.caro])

    const baja = await client
      .patch(`/api/v1/groups/${g.grupo.id}/members/${g.membresias.caro}`)
      .bearerToken(g.ana.token)
      .json({ active: false })
    baja.assertStatus(200)

    const respuesta = await pedir(client, g, 'Super nuevo')
    respuesta.assertStatus(200)
    /**
     * El historial no se tira: el reparto se **proyecta** sobre los que quedan.
     * Proponer a quien ya no esta en el grupo seria proponer un gasto que el
     * `POST /expenses` va a rechazar, y la persona no tendria como saber por que.
     */
    assert.deepEqual(
      respuesta
        .body()
        .sugerencia.participantes.map((p: { display_name: string }) => p.display_name),
      ['ana']
    )
  })

  test('los gastos de otro grupo no se mezclan', async ({ client, assert }) => {
    const g = await grupoDeTres(client)
    await cargarGasto(client, g, 'Super', [g.membresias.ana, g.membresias.bruno])

    const otro = await client
      .post('/api/v1/groups')
      .bearerToken(g.ana.token)
      .json({ name: 'Otro viaje', currency: 'ARS' })
    otro.assertStatus(201)

    const respuesta = await client
      .get(`/api/v1/groups/${otro.body().group.id}/expenses/suggestion?descripcion=Super`)
      .bearerToken(g.ana.token)
    respuesta.assertStatus(200)
    // El grupo nuevo no tiene gastos propios: si contestara algo, estaria
    // mostrando el reparto de un grupo a gente que puede no ser la misma.
    assert.isNull(respuesta.body().sugerencia)
  })

  test('una descripcion mas larga que la de un gasto es 400', async ({ client }) => {
    const g = await grupoDeTres(client)
    const respuesta = await pedir(client, g, 'x'.repeat(201))
    respuesta.assertStatus(400)
  })

  test('un no integrante recibe 404 y no la sugerencia', async ({ client, assert }) => {
    const g = await grupoDeTres(client)
    await cargarGasto(client, g, 'Super', [g.membresias.ana, g.membresias.bruno])
    const ajena = await persona(client, 'dana')

    const respuesta = await client
      .get(`/api/v1/groups/${g.grupo.id}/expenses/suggestion`)
      .bearerToken(ajena.token)
    // 404 y no 403: un 403 confirmaria que el grupo existe (CLAUDE.md).
    respuesta.assertStatus(404)
    assert.isUndefined(respuesta.body().sugerencia)
  })
})

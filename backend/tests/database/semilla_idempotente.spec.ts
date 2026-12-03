import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import Seeder from '../../database/seeders/grupo_de_prueba_seeder.js'

/**
 * La semilla del grupo de prueba, corrida dos veces.
 *
 * **Por que esto merece un test propio y no es ceremonia:** la regla 2 de la
 * evaluacion pide credenciales de prueba en el README, y esas credenciales son
 * las que crea esta semilla. Si la semilla no se puede volver a correr sobre una
 * base donde alguien ya entro y toco algo, la unica forma de recuperar la demo el
 * dia de la entrega es borrar la base a mano.
 *
 * El caso que este archivo fija salio de que **paso de verdad** el 3 de diciembre
 * en local: la semilla borraba todos los usuarios `@vaquita.example` de un saque,
 * y eso explota contra la FK `groups_created_by_foreign` en cuanto una de esas
 * seis cuentas creo **otro** grupo —exactamente lo que hace un evaluador que
 * entra con `ana@vaquita.example` y prueba el alta de grupo—. El mensaje era un
 * error de clave foranea, que no se parece en nada al problema real.
 */

const GRUPO = '11111111-1111-4111-8111-111111111111'

async function correrSemilla() {
  await new Seeder({} as never).run()
}

async function borrarGrupoDe(nombre: string) {
  const { rows } = await db.rawQuery(`SELECT id FROM groups WHERE name = ?`, [nombre])
  for (const fila of rows) {
    await db.rawQuery(`DELETE FROM memberships WHERE group_id = ?`, [fila.id])
    await db.rawQuery(`DELETE FROM groups WHERE id = ?`, [fila.id])
  }
}

test.group('semilla | se puede volver a correr', (group) => {
  const OTRO = 'Un grupo que creo el evaluador'
  group.each.teardown(() => borrarGrupoDe(OTRO))

  test('dos corridas seguidas dejan el mismo grupo', async ({ assert }) => {
    await correrSemilla()
    await correrSemilla()

    const { rows } = await db.rawQuery(
      `SELECT (SELECT count(*) FROM memberships WHERE group_id = ?) AS integrantes,
              (SELECT count(*) FROM expenses WHERE group_id = ?) AS gastos`,
      [GRUPO, GRUPO]
    )
    // Seis personas y cinco gastos —los tres modos de reparto, mas uno anulado
    // y uno mas—: la semilla no acumula al correrse de nuevo. El cinco se midio
    // contando los que la semilla inserta, no se supuso: el primer intento de
    // este test decia tres y fallo con "expected 5 to equal 3".
    assert.equal(Number(rows[0].integrantes), 6)
    assert.equal(Number(rows[0].gastos), 5)
  })

  test('aunque una cuenta de la semilla haya creado otro grupo', async ({ assert }) => {
    await correrSemilla()

    const { rows: ana } = await db.rawQuery(
      `SELECT id FROM users WHERE email = 'ana@vaquita.example'`
    )
    await db.rawQuery(
      `INSERT INTO groups (name, currency, created_by, status) VALUES (?, 'ARS', ?, 'open')`,
      [OTRO, ana[0].id]
    )

    // Lo que importa: la segunda corrida no revienta.
    await correrSemilla()

    const { rows: quedo } = await db.rawQuery(`SELECT count(*) AS n FROM groups WHERE name = ?`, [
      OTRO,
    ])
    // Y lo que el evaluador cargo sigue ahi: la semilla recrea su grupo, no
    // limpia la base.
    assert.equal(Number(quedo[0].n), 1)
  })
})

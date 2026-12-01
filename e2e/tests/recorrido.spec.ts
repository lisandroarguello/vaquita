import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

/**
 * QA-4 — el recorrido completo, por navegador, contra el servicio unico.
 *
 * Un solo caso y largo, a proposito: lo que se verifica es **el recorrido**, y
 * partirlo en seis casos independientes obligaria a recrear el grupo y los
 * gastos en cada uno, con lo que ninguno probaria lo que importa —que el estado
 * se arrastra bien de una pantalla a la siguiente—.
 *
 * Lo que este test agrega sobre los 450 que ya hay: las suites de abajo prueban
 * el dominio sin base, la API sin navegador y las pantallas sin backend. Nadie
 * prueba las tres cosas juntas contra lo que se despliega. Si el bundle no esta
 * donde el backend lo busca, si la ruta comodin no devuelve `index.html`, si el
 * proxy de desarrollo tapaba un problema de origenes, se ve aca y en ningun
 * otro lado.
 *
 * Los montos estan elegidos para que el plan de cierre sea **una sola
 * transferencia donde el ingenuo haria dos**, que es la afirmacion central del
 * producto:
 *
 *   gasto 1  partes iguales   $30.000 paga Ana    → Ana +15.000  Bruno -15.000
 *   gasto 2  montos exactos   $30.000 paga Ana    → Ana +20.000  Bruno -20.000
 *            (Ana $10.000, Bruno $20.000)
 *   gasto 3  porcentajes      $40.000 paga Bruno  → Ana -10.000  Bruno +10.000
 *            (Ana 25%, Bruno 75%)
 *   ────────────────────────────────────────────────────────────────────────
 *   saldos                                          Ana +25.000  Bruno -25.000
 *   plan                      Bruno le paga a Ana $25.000. Una, no dos.
 */

/** Mails nuevos por corrida: el recorrido escribe en una base de verdad. */
const corrida = Date.now()
const ANA = `ana.${corrida}@vaquita.example`
const BRUNO = `bruno.${corrida}@vaquita.example`
const CLAVE = 'vaquita-de-prueba-2026'
const GRUPO = `Finde en la costa ${corrida}`

/** Las capturas que la seccion 1.3 del Readme necesita, numeradas al guardarse. */
let captura = 0
async function retratar(page: Page, nombre: string) {
  captura += 1
  await page.screenshot({
    path: `capturas/${String(captura).padStart(2, '0')}-${nombre}.png`,
    fullPage: true,
  })
}

async function registrarse(page: Page, email: string, nombre: string) {
  await page.goto('/registro')
  await page.getByLabel(/nombre/i).fill(nombre)
  await page.getByLabel(/mail/i).fill(email)
  await page.getByLabel(/contraseña/i).fill(CLAVE)
  await page.getByRole('button', { name: /crear la cuenta|registrarme|crear cuenta/i }).click()
  // Quedar adentro es parte del contrato de FE-1: el registro deja la sesion
  // puesta, sin pasar por el login.
  await expect(page.getByRole('heading', { name: /tus grupos|grupos/i })).toBeVisible()
}

async function cargarGasto(
  page: Page,
  {
    descripcion,
    monto,
    modo,
    pagador,
    partes,
  }: {
    descripcion: string
    monto: string
    modo: 'iguales' | 'exactos' | 'porcentajes'
    pagador?: string
    partes?: Record<string, string>
  }
) {
  await page.getByRole('link', { name: /cargar un gasto/i }).click()
  await expect(page.getByRole('heading', { name: /cargar un gasto/i })).toBeVisible()

  await page.getByLabel(/descripción/i).fill(descripcion)
  await page.getByLabel(/^monto$/i).fill(monto)
  if (pagador !== undefined) {
    await page.getByLabel(/quién pagó/i).selectOption({ label: pagador })
  }

  if (modo === 'exactos') {
    await page.getByLabel(/montos exactos/i).check()
    for (const [quien, cuanto] of Object.entries(partes ?? {})) {
      await page.getByLabel(new RegExp(`monto de ${quien}`, 'i')).fill(cuanto)
    }
  } else if (modo === 'porcentajes') {
    await page.getByLabel(/porcentajes/i).check()
    for (const [quien, cuanto] of Object.entries(partes ?? {})) {
      await page.getByLabel(new RegExp(`porcentaje de ${quien}`, 'i')).fill(cuanto)
    }
  }

  await page.getByRole('button', { name: /cargar el gasto/i }).click()
  // Volver al grupo es la señal de que el alta salio bien: el formulario navega
  // solo en el exito.
  await expect(page.getByRole('heading', { name: GRUPO })).toBeVisible()
}

test('el recorrido completo: de registrarse a cerrar la vaquita', async ({ page }) => {
  /* 1. Bruno existe antes de que lo sumen: agregar por mail exige cuenta. */
  await registrarse(page, BRUNO, 'Bruno')
  await page.getByRole('button', { name: /cerrar sesión/i }).click()
  await expect(page.getByRole('button', { name: /entrar/i })).toBeVisible()

  /* 2. Ana se registra y crea el grupo. */
  await registrarse(page, ANA, 'Ana')
  await retratar(page, 'tus-grupos-vacio')

  await page.getByLabel(/nombre del grupo/i).fill(GRUPO)
  await page.getByRole('button', { name: /crear el grupo|crear grupo/i }).click()
  await page.getByRole('link', { name: GRUPO }).click()
  await expect(page.getByRole('heading', { name: GRUPO })).toBeVisible()

  /* 3. Ana suma a Bruno. Sin esto el grupo es de uno y no hay nada que cerrar. */
  await page.getByLabel(/mail de quien se suma/i).fill(BRUNO)
  await page.getByRole('button', { name: /sumar al grupo/i }).click()
  await expect(page.getByText(/bruno/i).first()).toBeVisible()
  await retratar(page, 'grupo-con-dos-integrantes')

  /* 4. Un gasto por cada modo de division. */
  await cargarGasto(page, {
    descripcion: 'Cabaña, 5 noches',
    monto: '30000',
    modo: 'iguales',
  })
  await cargarGasto(page, {
    descripcion: 'Supermercado',
    monto: '30000',
    modo: 'exactos',
    partes: { Ana: '10000', Bruno: '20000' },
  })
  await retratar(page, 'gasto-con-montos-exactos')
  await cargarGasto(page, {
    descripcion: 'Nafta ida y vuelta',
    monto: '40000',
    modo: 'porcentajes',
    pagador: 'Bruno',
    partes: { Ana: '25', Bruno: '75' },
  })

  /* 5. Los saldos: los dos numeros, y que la invariante no se rompio. */
  await expect(page.getByText(/3 gastos/i)).toBeVisible()
  const saldoDeAna = page.getByRole('listitem').filter({ hasText: 'Ana' }).first()
  await expect(saldoDeAna).toContainText(/te deben/i)
  await expect(saldoDeAna).toContainText('25.000,00')
  const saldoDeBruno = page.getByRole('listitem').filter({ hasText: 'Bruno' }).first()
  await expect(saldoDeBruno).toContainText(/deb[eé]s|debe/i)
  await expect(saldoDeBruno).toContainText('25.000,00')
  // Si los saldos no sumaran cero, la pantalla no mostraria ninguno y en su
  // lugar habria un aviso: que no este es parte de la verificacion.
  await expect(page.getByRole('alert')).toHaveCount(0)
  await retratar(page, 'saldos-del-grupo')

  /* 6. El cierre: una transferencia donde el plan a mano haria dos. */
  await page.getByRole('link', { name: /ver cómo cierra/i }).click()
  const resumen = page.getByRole('status')
  await expect(resumen).toContainText('1')
  await expect(resumen).toContainText('2')

  const transferencia = page.getByRole('listitem').first()
  await expect(transferencia).toContainText('Bruno')
  await expect(transferencia).toContainText('Ana')
  await expect(transferencia).toContainText('25.000,00')
  await retratar(page, 'plan-de-cierre')

  /* 7. Marcarla como hecha deja el grupo en cero y el plan vacio. */
  await transferencia.getByRole('button', { name: /ya transfer/i }).click()
  await expect(page.getByText(/no hay nada que transferir/i)).toBeVisible()
  await retratar(page, 'grupo-saldado')

  /* 8. Y el saldo, que es el numero que se movio de verdad. */
  await page.getByRole('link', { name: /volver al grupo/i }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Ana' }).first()).toContainText(
    /en cero/i
  )
})

import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { PANTALLAS, armarEscenario, pantallas, ponerSesion } from './escenario'
import type { Escenario } from './escenario'

/**
 * FE-8 — contraste AA, navegable por teclado, estados anunciados.
 *
 * Son tres afirmaciones distintas y se miden con tres instrumentos distintos,
 * porque ninguno de los tres cubre a los otros dos:
 *
 * 1. **El contraste y el resto de lo automatizable: axe-core.** Un calculo de
 *    contraste a mano sobre colores que salen de la cascada es adivinar; axe lo
 *    hace sobre el color que el navegador **pinto**. Se le pide el perfil AA
 *    (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`) y nada mas: las reglas de AAA
 *    o las "best-practice" no son el criterio del ticket, y meterlas haria rojo
 *    por cosas que el ticket no pide — que es como un chequeo se termina
 *    apagando.
 *
 * 2. **El teclado: axe no lo mide.** axe ve el arbol, no el recorrido. Un
 *    formulario puede tener todas las etiquetas en orden y ser inoperable con
 *    Tab. Eso se prueba tabulando de verdad y mirando donde queda el foco.
 *
 * 3. **Los estados anunciados: tampoco.** Que un error de login exista en el
 *    DOM no significa que un lector de pantalla lo diga; lo dice si esta en un
 *    `role="alert"` (o `status`) que aparece *despues* de que el usuario actuo.
 *    Eso se prueba provocando el error.
 *
 * Lo que este archivo **no** prueba, y conviene que quede escrito: axe encuentra
 * del orden de un tercio al 40% de los problemas reales de accesibilidad. Un
 * verde aca significa "ninguna de las reglas automatizables se rompe", no
 * "accesible". Lo que falta —orden de lectura con lector de pantalla real,
 * sentido de los textos alternativos— no esta medido por nadie.
 */

const PERFIL_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']

let escenario: Escenario

test.beforeAll(async ({ request }) => {
  escenario = await armarEscenario(request)
})

/**
 * A 1280 y a 320. El segundo no es redundante: a 320 px el contenido se
 * reacomoda, y las dos reglas que mas aparecen ahi —contraste sobre un fondo
 * que cambio y objetivos de toque superpuestos— no existen a 1280.
 */
for (const ancho of [1280, 320]) {
  // La lista viene de `escenario.ts` y no esta escrita de nuevo aca: una
  // pantalla nueva tiene que entrar a este chequeo sin que nadie se acuerde.
  for (const pantalla of PANTALLAS) {
    test(`FE-8 — ${pantalla.nombre} sin violaciones AA a ${ancho} px`, async ({ page }) => {
      // Las urls con el id del grupo no se pueden escribir arriba: el escenario
      // todavia no existe cuando este archivo se evalua.
      const resuelta = pantallas(escenario).find((p) => p.nombre === pantalla.nombre)
      const destino = resuelta?.url ?? '/'
      const señal = resuelta?.señal ?? /./

      await page.setViewportSize({ width: ancho, height: 1200 })
      if (pantalla.sesion) await ponerSesion(page, escenario.token)
      await page.goto(destino)

      const visible = await page
        .getByText(señal)
        .first()
        .waitFor({ state: 'visible', timeout: 15_000 })
        .then(() => true)
        .catch(() => false)
      expect(
        visible,
        `NO-PUDE-MIRAR: "${pantalla.nombre}" (${destino}) no se dibujo, y axe sobre una pantalla ` +
          `vacia no encuentra nada y sale verde`
      ).toBe(true)

      const resultado = await new AxeBuilder({ page }).withTags(PERFIL_AA).analyze()

      // El detalle completo en el mensaje: una violacion de axe sin el selector
      // del nodo obliga a reproducirla a mano para arreglarla.
      const detalle = resultado.violations
        .map(
          (v) =>
            `[${v.impact}] ${v.id}: ${v.help}\n    ` +
            v.nodes.map((n) => n.target.join(' ')).join('\n    ')
        )
        .join('\n  ')
      expect(resultado.violations, `violaciones AA en "${pantalla.nombre}":\n  ${detalle}`).toEqual(
        []
      )
    })
  }
}

test('FE-8 — se puede entrar sin tocar el mouse', async ({ page }) => {
  await page.goto('/entrar')
  await expect(page.getByLabel(/mail/i)).toBeVisible()

  // Tabular desde el principio del documento y anotar donde cae el foco. Lo que
  // se verifica no es un orden exacto —eso lo rompe cualquier elemento nuevo y
  // no es lo que importa— sino que los tres controles del formulario esten
  // todos alcanzables, y antes del final del documento.
  const alcanzados: string[] = []
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab')
    alcanzados.push(
      await page.evaluate(() => {
        const f = document.activeElement
        if (f === null || f === document.body) return 'ninguno'
        const etiqueta = f.getAttribute('aria-label') ?? (f as HTMLInputElement).labels?.[0]?.textContent
        return `${f.tagName.toLowerCase()}:${(etiqueta ?? f.textContent ?? '').trim().slice(0, 24)}`
      })
    )
  }

  const camino = alcanzados.join(' | ')
  expect(camino, `el campo de mail no recibe el foco con Tab. Camino: ${camino}`).toMatch(/mail/i)
  expect(camino, `el campo de contraseña no recibe el foco con Tab. Camino: ${camino}`).toMatch(
    /contrase/i
  )

  // Y que el formulario se pueda **enviar** desde el teclado, que es la mitad
  // que suele faltar: un boton que solo responde al click deja el recorrido por
  // teclado terminado en la nada.
  await page.getByLabel(/mail/i).focus()
  await page.keyboard.type('ana.que.no.existe@vaquita.example')
  await page.keyboard.press('Tab')
  await page.keyboard.type('una-clave-cualquiera')
  await page.keyboard.press('Enter')

  // El error de credenciales tiene que llegar anunciado: `role="alert"` es lo
  // que hace que un lector de pantalla lo diga sin que el usuario lo busque.
  // Si el mensaje apareciera en un `<p>` comun, quien no ve la pantalla se
  // queda esperando a que pase algo.
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText(/mail|contrase|no coinciden|incorrect/i)
})

test('FE-8 — el borrador con campos dudosos tampoco tiene violaciones AA', async ({ page }) => {
  /**
   * Los otros casos miran la pantalla **vacia**, que es lo que se ve al entrar.
   * Lo que FE-5 agrega de verdad —los campos marcados como dudosos y sus
   * casillas de confirmacion— solo existe despues de leer un mensaje, asi que
   * un chequeo por url no lo toca nunca. Seria verde sin haber mirado la parte
   * que importa.
   *
   * La respuesta del modelo se intercepta en vez de llamarlo: aca se esta
   * midiendo el contraste y los nombres accesibles de **la pantalla**, no la
   * extraccion. Ademas en CI no hay clave, y un test que solo corre en la
   * maquina de uno no chequea nada.
   */
  const escenario = await armarEscenario(page.request)
  await ponerSesion(page, escenario.token)

  await page.route('**/api/v1/drafts/text', (ruta) =>
    ruta.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        borrador: {
          descripcion: { valor: 'Pago por transferencia', confianza: 'baja' },
          monto_cents: { valor: 875050, confianza: 'baja' },
          fecha: { valor: '2026-11-30', confianza: 'alta' },
          pagador: null,
        },
        degradado: false,
        motivo: null,
        enmascarado: ['alias'],
      }),
    })
  )

  await page.goto(`/grupos/${escenario.grupoId}/gastos/desde-texto`)
  await page.getByLabel(/pegá el mensaje/i).fill('Pagaste 8.750,50 a alias de prueba')
  await page.getByRole('button', { name: /leer el mensaje/i }).click()

  // Si el borrador no llego a dibujarse, no hay nada que medir: eso es
  // NO-PUDE-MIRAR y no "pasa".
  const aparecio = await page
    .getByRole('checkbox', { name: /revisé monto/i })
    .waitFor({ state: 'visible', timeout: 15_000 })
    .then(() => true)
    .catch(() => false)
  expect(aparecio, 'NO-PUDE-MIRAR: el borrador no se dibujo, no se midio accesibilidad').toBe(true)

  const resultado = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()

  const detalle = resultado.violations
    .map((v) => `${v.id} (${v.impact}) en ${v.nodes.length} nodo(s): ${v.help}`)
    .join('\n  ')
  expect(resultado.violations, `violaciones AA en el borrador:\n  ${detalle}`).toEqual([])
})

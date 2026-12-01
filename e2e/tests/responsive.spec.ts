import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { armarEscenario, pantallas, ponerSesion } from './escenario'
import type { Escenario } from './escenario'

/**
 * FE-7 — de 320 a 1920 px, sin scroll horizontal en ningun ancho.
 *
 * Por que se mide con el navegador y no leyendo el CSS: el desborde horizontal
 * casi nunca esta escrito en ninguna regla. Lo produce un contenido concreto a
 * un ancho concreto —un monto de seis digitos, un mail largo, una tabla con una
 * columna de mas— y es invisible en el codigo. Un `scrollWidth` a un ancho dado
 * es el unico oraculo que no es el propio layout.
 *
 * **Que cuenta como desborde.** `documentElement.scrollWidth` mayor que
 * `clientWidth`. Se tolera 1 px porque a algunos anchos el redondeo de
 * subpixeles del navegador agrega uno solo y sin eso el test seria un
 * intermitente, que es la clase de test que se termina ignorando.
 *
 * **Y lo que el veredicto no puede confundir**: si la pantalla no llego a
 * dibujarse —la sesion no entro, el grupo no existe, el bundle es viejo—, el
 * ancho de un documento vacio es siempre correcto y el test saldria verde sin
 * haber mirado nada. Por eso cada pantalla se reconoce primero por su propio
 * texto, y si no aparece el mensaje empieza con NO-PUDE-MIRAR.
 */

/**
 * Los siete anchos, y el motivo de cada uno. Los extremos son los del criterio;
 * los del medio no son redondos por gusto:
 *
 * - 320: el piso del criterio (iPhone SE de primera generacion, y el ancho
 *   minimo que la WCAG 1.4.10 exige sin scroll en dos ejes).
 * - 360 y 390: los dos anchos de telefono Android y iPhone mas comunes hoy.
 * - 768: el quiebre clasico de tablet vertical.
 * - 1024: tablet horizontal y notebook chica.
 * - 1440: el escritorio mas comun.
 * - 1920: el techo del criterio.
 */
const ANCHOS = [320, 360, 390, 768, 1024, 1440, 1920]

/**
 * Cuando hay desborde, no alcanza con decir "desborda 40 px": el numero no dice
 * que arreglar. Esto devuelve los elementos que se pasan del ancho del
 * documento, que es lo que convierte el test en un diagnostico.
 */
async function culpables(page: Page) {
  return page.evaluate(() => {
    const limite = document.documentElement.clientWidth
    return Array.from(document.querySelectorAll('*'))
      .map((e) => {
        const caja = e.getBoundingClientRect()
        return { e, derecha: Math.round(caja.right), ancho: Math.round(caja.width) }
      })
      .filter((x) => x.derecha > limite + 1)
      .slice(0, 8)
      .map(
        (x) =>
          `<${x.e.tagName.toLowerCase()}${x.e.id ? '#' + x.e.id : ''}> ` +
          `llega a ${x.derecha}px (ancho ${x.ancho}) — "${(x.e.textContent ?? '').trim().slice(0, 40)}"`
      )
  })
}

let escenario: Escenario

test.beforeAll(async ({ request }) => {
  escenario = await armarEscenario(request)
})

for (const ancho of ANCHOS) {
  // Un caso por ancho y no un bucle adentro de un caso: asi el informe dice
  // "320 px" en el titulo del rojo, sin abrir el log para saber a que ancho se
  // rompio.
  test(`FE-7 — sin scroll horizontal a ${ancho} px`, async ({ page }) => {
    // Alto generoso: el objeto de la medicion es el ancho, y un alto corto
    // mete una barra de scroll vertical que se come 15 px y produce desbordes
    // que no existen a pantalla completa.
    await page.setViewportSize({ width: ancho, height: 1200 })

    for (const pantalla of pantallas(escenario)) {
      if (pantalla.sesion) await ponerSesion(page, escenario.token)
      await page.goto(pantalla.url)

      const visible = await page
        .getByText(pantalla.señal)
        .first()
        .waitFor({ state: 'visible', timeout: 15_000 })
        .then(() => true)
        .catch(() => false)
      expect(
        visible,
        `NO-PUDE-MIRAR: la pantalla "${pantalla.nombre}" (${pantalla.url}) no se dibujo a ${ancho} px, ` +
          `asi que su ancho no prueba nada`
      ).toBe(true)

      const medida = await page.evaluate(() => ({
        documento: document.documentElement.scrollWidth,
        ventana: document.documentElement.clientWidth,
      }))

      expect(
        medida.documento,
        `la pantalla "${pantalla.nombre}" desborda ${medida.documento - medida.ventana} px a ${ancho} px. ` +
          `Elementos que se pasan:\n  ${(await culpables(page)).join('\n  ')}`
      ).toBeLessThanOrEqual(medida.ventana + 1)
    }
  })
}

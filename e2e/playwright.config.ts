import { defineConfig, devices } from '@playwright/test'

/**
 * QA-4 por navegador.
 *
 * Corre contra el **servicio unico**, no contra el servidor de desarrollo de
 * Vite: `baseURL` apunta a Adonis, que sirve la SPA desde `public/` y la API en
 * `/api/v1`. Es a proposito, y es la mitad del valor de este test — es la unica
 * forma de verificar lo que de verdad se despliega: que la ruta comodin del
 * backend devuelva `index.html`, que el build este donde el backend lo busca y
 * que no haya CORS porque no hay dos origenes. Contra Vite, las tres cosas se
 * prueban en una configuracion que no existe en produccion.
 *
 * El reparto con el envoltorio (`scripts/correr-e2e.sh`): el envoltorio
 * **construye** el frontend y decide el veredicto; el servidor lo levanta
 * Playwright con `webServer`. No es indiferente quien hace cada cosa:
 *
 * - El build no puede quedar adentro de `webServer`, porque esconderlo es lo
 *   que termina en un E2E en verde contra un bundle de hace tres dias.
 * - El servidor **si** le toca a Playwright. Levantarlo desde bash costo una
 *   medicion: `node ace serve` arranca un proceso hijo que es el que escucha, y
 *   matar al padre deja el puerto tomado y la tuberia abierta — el script daba
 *   el veredicto correcto y no terminaba nunca. Playwright mata el arbol y
 *   espera el puerto, en Windows y en Linux.
 */
export default defineConfig({
  testDir: './tests',
  // Un solo trabajador: el recorrido crea datos de verdad en la base, y dos
  // copias en paralelo se pisan los grupos y los saldos.
  workers: 1,
  fullyParallel: false,
  // Sin reintentos, ni aca ni en CI. Un E2E que pasa al segundo intento es un
  // E2E que falla: lo que haya que esperar se espera explicitamente.
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'informe' }]],
  outputDir: './resultados',
  use: {
    baseURL: process.env.VAQUITA_URL ?? 'http://localhost:3333',
    /**
     * Video y capturas **siempre**, no solo cuando falla: este recorrido es
     * tambien la evidencia de la entrega (el video de 2-3 minutos y las
     * capturas de la seccion 1.3 del Readme). Grabar solo los fallos deja la
     * entrega sin material justo cuando todo funciona.
     */
    video: { mode: 'on', size: { width: 1280, height: 720 } },
    screenshot: 'on',
    trace: 'retain-on-failure',
    viewport: { width: 1280, height: 720 },
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Buenos_Aires',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  /**
   * El servicio unico. `reuseExistingServer` para no pelear con el `node ace
   * serve` que uno ya tiene abierto en desarrollo; en CI nunca hay ninguno.
   *
   * Se espera a `/api/v1/health`, que no toca la base: es el puerto
   * contestando. Si la base no estuviera, el recorrido falla en la primera
   * pantalla y lo dice, que es mejor que un timeout sin explicacion.
   *
   * Nada de esto corre cuando se apunta a un despliegue (`VAQUITA_URL`): ahi el
   * servidor ya existe y no hay nada que levantar.
   */
  webServer:
    process.env.VAQUITA_URL === undefined
      ? {
          command: 'node ace serve',
          cwd: '../backend',
          url: 'http://localhost:3333/api/v1/health',
          reuseExistingServer: true,
          timeout: 90_000,
          stdout: 'ignore',
          stderr: 'pipe',
        }
      : undefined,
})

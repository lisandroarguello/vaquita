import { describe, expect, test } from 'vitest'
import { montoACentavos } from '../src/monto'

/**
 * El parser de lo que una persona escribe en un campo de monto.
 *
 * Es una **reimplementacion deliberada** de las reglas de
 * `backend/app/domain/money.ts`: el frontend es otro paquete y no puede
 * importar el dominio. Lo que se copia son las reglas, no el codigo, y estos
 * tests fijan los mismos tres casos que el dominio fija, para que las dos
 * mitades no se separen sin que nadie se entere:
 *
 *   1. no redondea cuando sobran decimales,
 *   2. no adivina cuando el texto es ambiguo,
 *   3. nunca hay un float en el camino: los centavos salen de dos enteros.
 */
describe('monto | lo que escribe una persona', () => {
  test('la forma canonica', () => {
    expect(montoACentavos('10')).toEqual({ ok: true, centavos: 1000 })
    expect(montoACentavos('1234.56')).toEqual({ ok: true, centavos: 123456 })
    expect(montoACentavos('0.05')).toEqual({ ok: true, centavos: 5 })
  })

  test('el formato local cuando no deja lugar a duda', () => {
    // La coma decimal fija que los puntos son miles.
    expect(montoACentavos('1.234,56')).toEqual({ ok: true, centavos: 123456 })
    // Y el segundo punto, tambien.
    expect(montoACentavos('1.234.567')).toEqual({ ok: true, centavos: 123456700 })
  })

  test('un decimal solo se completa a dos', () => {
    expect(montoACentavos('10,5')).toEqual({ ok: true, centavos: 1050 })
  })

  /**
   * "1.500" son mil quinientos para quien lo escribe en Argentina y un peso con
   * cincuenta para un parser ingenuo. No hay informacion en el texto para
   * decidir, asi que no se adivina: el mensaje nombra la ambiguedad y propone
   * las dos formas de escribirlo sin ella.
   */
  test('el texto ambiguo no se adivina', () => {
    const r = montoACentavos('1.500')
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.motivo).toMatch(/ambiguo/i)
    expect(r.motivo).toMatch(/1500/)
    expect(r.motivo).toMatch(/1\.500,00/)
  })

  /**
   * El borde de la ambiguedad es **un unico grupo de tres cifras despues de un
   * punto**, no "tiene un punto": `10.555` cae adentro (son diez mil quinientos
   * cincuenta y cinco, o diez con 555 milesimas) y `1.1` no, porque con un solo
   * decimal no hay lectura de miles posible. Son las dos reglas del dominio
   * (`AMBIGUO` y `MONTO_VALIDO`) y aca se espejan tal cual: si el frontend
   * fuera mas estricto, rechazaria montos que el backend acepta.
   */
  test('el borde de la ambiguedad es el mismo que el del dominio', () => {
    expect(montoACentavos('10.555').ok).toBe(false)
    expect(montoACentavos('1.1')).toEqual({ ok: true, centavos: 110 })
    expect(montoACentavos('1.12')).toEqual({ ok: true, centavos: 112 })
  })

  test('mas de dos decimales se rechaza en vez de redondear', () => {
    // Redondear en silencio es exactamente la forma en que se pierde un centavo
    // sin que nadie se entere. Van cuatro decimales y no tres, porque con tres
    // el texto cae antes en la regla de la ambiguedad.
    const r = montoACentavos('10.5555')
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.motivo).toMatch(/dos decimales/i)
  })

  test('lo que no es un monto lo dice', () => {
    for (const basura of ['', '   ', 'abc', '10,5,5', '$10', '1e3', '10,555']) {
      expect(montoACentavos(basura).ok, `"${basura}" deberia ser invalido`).toBe(false)
    }
  })

  test('un monto negativo no es un gasto', () => {
    // No se delega al backend: su `min(1)` lo rechazaria, pero el viaje no
    // agrega nada que no se sepa en el campo.
    expect(montoACentavos('-10').ok).toBe(false)
  })

  /**
   * El centavo exacto importa: `0.07 * 100` da 7.000000000000001 en coma
   * flotante, y un parser que multiplique pierde o gana un centavo segun el
   * numero. Estos son los casos donde eso se ve.
   */
  test('no pasa por un float en ningun momento', () => {
    expect(montoACentavos('0.07')).toEqual({ ok: true, centavos: 7 })
    expect(montoACentavos('8.29')).toEqual({ ok: true, centavos: 829 })
    expect(montoACentavos('1234567.89')).toEqual({ ok: true, centavos: 123456789 })
  })
})

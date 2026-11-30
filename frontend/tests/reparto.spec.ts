import { describe, expect, test } from 'vitest'
import { diferenciaExacta, diferenciaPorcentual, porcentajeACentesimas } from '../src/reparto'

/**
 * La cuenta en vivo del formulario de gasto (FE-4).
 *
 * El plan pide que el modo exacto muestre **en vivo** "faltan $X", y el motivo
 * esta en el Readme: "faltan $120,00" se arregla solo; "los montos no suman"
 * manda a rehacer la cuenta a mano.
 *
 * Todo en **enteros**: los montos en centavos y los porcentajes en centesimas
 * de punto, igual que el dominio. Un formulario que sumara floats para avisar
 * "faltan $0,00" cuando en realidad falta un centavo seria peor que no avisar.
 */
describe('reparto | la diferencia en modo exacto', () => {
  test('dice cuanto falta', () => {
    expect(diferenciaExacta(30000, [10000, 8000])).toEqual({ estado: 'faltan', centavos: 12000 })
  })

  test('dice cuanto sobra', () => {
    expect(diferenciaExacta(30000, [20000, 15000])).toEqual({ estado: 'sobran', centavos: 5000 })
  })

  test('cuando cierra, cierra', () => {
    expect(diferenciaExacta(30000, [10000, 20000])).toEqual({ estado: 'cierra', centavos: 0 })
  })

  test('un campo vacio cuenta como cero y no como invalido', () => {
    // Mientras se escribe, la mitad de los campos estan vacios: el aviso tiene
    // que seguir diciendo cuanto falta en vez de apagarse.
    expect(diferenciaExacta(30000, [10000, null])).toEqual({ estado: 'faltan', centavos: 20000 })
  })

  test('un centavo de diferencia tambien es una diferencia', () => {
    // El caso que un float se come.
    expect(diferenciaExacta(10000, [3333, 3333, 3333])).toEqual({
      estado: 'faltan',
      centavos: 1,
    })
  })
})

describe('reparto | el porcentaje tiene su propio parser', () => {
  /**
   * **No se reusa el parser de montos**, y es una leccion que ya costo caro en
   * el backend (DOM-3): al reusarlo se hereda una regla ajena, la de la
   * ambiguedad de los miles. En un monto, "1.500" podria ser mil quinientos; en
   * un porcentaje **no**, porque un porcentaje no llega a mil y no tiene
   * separador de miles. Ahi el unico problema de "1.500" es que le sobra un
   * decimal, y el mensaje tiene que decir eso.
   */
  test('"1.500" en un porcentaje no es ambiguo: le sobra un decimal', () => {
    const r = porcentajeACentesimas('1.500')
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.motivo).toMatch(/decimal/i)
    expect(r.motivo).not.toMatch(/ambiguo/i)
  })

  test('acepta coma o punto, y hasta dos decimales', () => {
    expect(porcentajeACentesimas('33.33')).toEqual({ ok: true, centesimas: 3333 })
    expect(porcentajeACentesimas('33,33')).toEqual({ ok: true, centesimas: 3333 })
    expect(porcentajeACentesimas('50')).toEqual({ ok: true, centesimas: 5000 })
    expect(porcentajeACentesimas('0,5')).toEqual({ ok: true, centesimas: 50 })
  })

  test('tres decimales se rechazan, igual que en el backend', () => {
    // `50.005` es el caso que el 422 del backend señala en **su** renglon.
    expect(porcentajeACentesimas('50.005').ok).toBe(false)
  })

  test('mas de 100 no es un porcentaje de un reparto', () => {
    expect(porcentajeACentesimas('101').ok).toBe(false)
    expect(porcentajeACentesimas('-5').ok).toBe(false)
  })
})

describe('reparto | la diferencia en modo porcentaje', () => {
  test('dice cuantos puntos faltan', () => {
    expect(diferenciaPorcentual(['50', '40'])).toEqual({ estado: 'faltan', centesimas: 1000 })
  })

  test('los tres tercios que cierran', () => {
    // 33,33 + 33,33 + 33,34 = 100 exacto en centesimas enteras. En float, la
    // misma suma da 99.99999999999999.
    expect(diferenciaPorcentual(['33.33', '33.33', '33.34'])).toEqual({
      estado: 'cierra',
      centesimas: 0,
    })
  })

  test('dice cuantos puntos sobran', () => {
    expect(diferenciaPorcentual(['60', '50'])).toEqual({ estado: 'sobran', centesimas: 1000 })
  })

  /**
   * Un renglon invalido no se puede sumar, y lo que **no** se puede hacer es
   * tratarlo como cero: diria "faltan 50 puntos" cuando el problema es que ese
   * renglon esta mal escrito, y la persona iria a corregir los otros.
   */
  test('un renglon invalido se informa como tal, con su indice', () => {
    expect(diferenciaPorcentual(['50', '50.005'])).toEqual({
      estado: 'invalido',
      indice: 1,
      motivo: expect.stringMatching(/decimal/i),
    })
  })

  test('un renglon vacio todavia no es un error: cuenta como cero', () => {
    expect(diferenciaPorcentual(['50', ''])).toEqual({ estado: 'faltan', centesimas: 5000 })
  })
})

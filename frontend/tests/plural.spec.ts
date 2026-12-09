import { describe, expect, test } from 'vitest'
import { contar } from '../src/plural'

/**
 * Por que esto existe: la pantalla del grupo decia "1 pagos registrados" en el
 * deploy. Es el defecto que mas barato sale arreglar y mas caro sale mostrar,
 * porque aparece en la primera pantalla que alguien mira.
 */
describe('plural | contar', () => {
  test('uno va en singular', () => {
    expect(contar(1, 'gasto', 'gastos')).toBe('1 gasto')
  })

  test('cualquier otro numero va en plural', () => {
    expect(contar(0, 'gasto', 'gastos')).toBe('0 gastos')
    expect(contar(2, 'gasto', 'gastos')).toBe('2 gastos')
    expect(contar(11, 'gasto', 'gastos')).toBe('11 gastos')
  })

  /**
   * El singular es "uno", no "lo que termina en uno": en castellano 21 lleva
   * plural ("21 gastos"), a diferencia del ingles de algunas librerias.
   */
  test('21 no es singular', () => {
    expect(contar(21, 'gasto', 'gastos')).toBe('21 gastos')
  })

  test('el menos uno tambien es singular, y se muestra con su signo', () => {
    expect(contar(-1, 'gasto', 'gastos')).toBe('-1 gasto')
  })
})

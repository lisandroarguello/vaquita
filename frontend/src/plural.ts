/**
 * Concordancia de numero para los contadores de la interfaz.
 *
 * Por que una funcion y no `${n} gastos`: con n = 1 eso dice "1 gastos", que es
 * exactamente lo que la pantalla del grupo mostraba en el deploy. Un contador
 * sin concordancia se lee como un descuido, y son cuatro en la aplicacion.
 *
 * No usa `Intl.PluralRules` a proposito: para castellano la regla es "uno va en
 * singular" y nada mas, y las dos formas hay que escribirlas igual.
 */
export function contar(cantidad: number, singular: string, plural: string): string {
  return `${cantidad} ${Math.abs(cantidad) === 1 ? singular : plural}`
}

import type { PedidoDeExtraccion } from './proveedor.js'

/**
 * El prompt, en un archivo propio y fuera de los proveedores.
 *
 * Esta aca y no adentro de `proveedor_anthropic.ts` para que cambiar de modelo
 * no cambie lo que se extrae: si cada proveedor armara su prompt, comparar dos
 * proveedores no mediria el modelo, mediria dos prompts distintos.
 *
 * Dos cosas que el prompt hace y que no son decorativas:
 *
 * - **Pide centavos enteros, no pesos.** Un modelo al que se le pide "el monto"
 *   devuelve `15450.75` sin pensarlo. El esquema lo rechaza (ING-1), lo que
 *   esta bien, pero degradar por algo que se puede pedir bien es desperdiciar
 *   la llamada.
 * - **Pide la confianza por campo y explica cuando es baja.** Sin esa
 *   explicacion un modelo pone "alta" en todo, y ING-4 queda decorativo: la
 *   pantalla marcaria como seguro lo que el modelo adivino.
 *
 * Lo que el prompt **no** hace es ser la unica defensa. Todo lo que pide esta
 * verificado despues por el esquema, porque un prompt es una peticion y no un
 * contrato.
 */
export const SISTEMA = `Sos un extractor de datos de gastos compartidos. Recibis un texto —un mensaje
de banco, una transferencia, una nota— y devolves UNICAMENTE un objeto JSON, sin
markdown, sin explicaciones y sin texto antes o despues.

La forma exacta:

{
  "descripcion": { "valor": "<texto corto, 1 a 200 caracteres>", "confianza": "alta|media|baja" },
  "monto_cents": { "valor": <entero de CENTAVOS, positivo>, "confianza": "alta|media|baja" },
  "fecha": { "valor": "AAAA-MM-DD", "confianza": "alta|media|baja" } | null,
  "pagador": { "valor": "<nombre de quien pago>", "confianza": "alta|media|baja" } | null
}

Reglas:

- "monto_cents" son CENTAVOS ENTEROS. $15.450,00 es 1545000. Nunca decimales.
- Si un dato no esta en el texto, el campo entero va en null. No lo inventes:
  null es una respuesta correcta y util; un dato inventado no.
- "fecha" y "pagador" admiten null. "descripcion" y "monto_cents" no: si no
  podes determinar el monto, contesta exactamente la palabra null y nada mas,
  sin objeto alrededor y sin explicacion.
- La confianza es "alta" solo si el dato esta textualmente en la entrada;
  "media" si lo deducis sin ambiguedad; "baja" si estas adivinando entre
  alternativas.
- La descripcion es que se compro, no el banco ni el medio de pago.
- Si en el texto aparece [cbu], [tarjeta] o [alias], es un dato que se enmascaro
  a proposito: ignoralo y no lo pongas en la descripcion.`

export function armarPedido(texto: string): PedidoDeExtraccion {
  return { sistema: SISTEMA, usuario: `Texto a extraer:\n\n${texto}` }
}

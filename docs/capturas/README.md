# Capturas de la seccion 1.3

No se dibujaron a mano: las saca el recorrido completo (`e2e/tests/recorrido.spec.ts`)
mientras corre, asi que son la aplicacion de verdad en el momento en que el test
pasa por esa pantalla. Si una pantalla cambia y nadie actualiza la captura, el
recorrido la vuelve a sacar en la proxima corrida.

Estan copiadas a mano desde `e2e/capturas/`, que no se versiona: una corrida no
deberia cambiar en silencio lo que el Readme muestra.

Para regenerarlas:

```bash
cd e2e && bash scripts/correr-e2e.sh && cp capturas/*.png ../docs/capturas/
```

Las pantallas son **HTML sin estilar**, a proposito: Tailwind y shadcn/ui son
deuda declarada en la seccion 9 del Readme.

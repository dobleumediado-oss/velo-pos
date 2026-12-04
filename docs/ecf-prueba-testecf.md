# Prueba manual del e-CF de Desktop en TesteCF

Guía para probar a mano, contra el ambiente de **prueba (TesteCF)** del proveedor, la rama `feat/ecf-desktop-paridad-cloud`. Vuelve a [`CLAUDE.md`](../CLAUDE.md).

> [!WARNING]
> Solo ambiente **Prueba (TesteCF)**. Nunca «Producción». Se prueba con una base de pruebas, nunca con `data/velo.db` ni con la de un cliente.

## Versión automática

Casi todos los casos de las secciones 1 a 5 los ejecuta solo `scripts/e2e-testecf.js`, sobre una base temporal nueva, solo en TesteCF y sin tocar tus datos. Las variables que necesita están en el encabezado del script y se escriben en tu terminal, nunca en el chat.

```bash
npm run e2e:testecf:simulado   # ensayo con un proveedor simulado, sin credenciales
npm run e2e:testecf            # contra TesteCF (con las variables VELO_TESTECF_*)
```

Lo que el script no cubre: ver la impresión 18.2 en papel y los botones de la pantalla. Eso se mira a mano.

## 0. Antes de empezar

1. Arranca la rama con una base de pruebas aparte. `npm run dev` usa la carpeta `data/` del repo donde corre: en la carpeta de esta rama (`velo-pos-ecf`) arranca vacía, que es lo que se quiere. No lo hagas desde la carpeta del proyecto principal, porque usaría `data/velo.db`.
2. Necesitas de MSeller, en ambiente de prueba: correo de la cuenta, contraseña y API Key, y un rango de e-NCF de prueba por cada tipo (E31, E32, E33, E34, E44, E45). **Las credenciales las escribe Wilfer directamente en la pantalla; no se pegan en el chat.**
3. Crea un cliente de prueba con RNC de 9 dígitos (E31), un producto con existencia y un usuario administrador.

## 1. Configuración (Configuración → Facturación Electrónica (e-CF))

| # | Acción | Resultado esperado |
|---|---|---|
| 1.1 | Escribe correo, contraseña y API Key; Ambiente = Prueba (TesteCF); marca «Habilitar cobro con e-CF» y pulsa **Guardar configuración** | Mensaje de guardado |
| 1.2 | **Probar conexión guardada** | «MSeller aceptó la conexión.» |
| 1.3 | Registra un rango por tipo (primer e-NCF, último, vencimiento) con **Registrar rango**, para E31, E32, E33, E34, E44 y E45 | Cada rango aparece en la lista |
| 1.4 | Datos del negocio: Municipio y Provincia llenos | Se imprimen en el e-CF |

## 2. Emisión de facturas

Para cada caso anota: número e-NCF, estado final y si el QR imprime.

| # | Caso | Pasos | Esperado |
|---|---|---|---|
| 2.1 | **E31** crédito fiscal | Cliente con RNC de 9 dígitos, cobra | Estado «Reservado»; al pulsar **Enviar e-CF** pasa a Aceptado |
| 2.2 | **E32** consumo | Cliente sin RNC | Igual que 2.1 |
| 2.3 | **E44** régimen especial | Apaga el ITBIS de la factura (la regla de E44) y cobra | Aceptado, sin ITBIS |
| 2.4 | **E45** gubernamental | Cliente gubernamental, cobra | Aceptado |
| 2.5 | Envío manual | Cobra y **no** pulses Enviar | No sale solo; queda «Reservado» (decisión del dueño) |
| 2.6 | Imprimir | Imprime cada factura aceptada | Representación DGII 18.2: tipo de documento, e-NCF, QR, código de seguridad, fecha de firma, Municipio/Provincia |

## 3. Notas y anulaciones (sobre una factura **aceptada**)

| # | Caso | Pasos | Esperado |
|---|---|---|---|
| 3.1 | Anular | Ventas → factura aceptada → Anular | La venta se anula localmente y aparece una nota E34 «Reservado»; **Enviar nota** la pasa a Aceptado |
| 3.2 | Devolución total | Devuelve todos los artículos | Nota E34 por el total; el inventario vuelve |
| 3.3 | Devolución parcial | Devuelve una parte | Nota E34 por el monto devuelto; el saldo de la factura baja |
| 3.4 | Crédito monetario | Nota de crédito por descuento o ajuste | Nota E34 sin movimiento de inventario |
| 3.5 | Nota de débito | Nota de débito / cargo posterior | Nota E33 con el monto y su ITBIS |
| 3.6 | Factura sin enviar | Anula una factura «Reservado» (nunca enviada) | Se anula **sin** nota |
| 3.7 | Factura rechazada | Si MSeller rechaza una, anúlala | Se anula sin nota |
| 3.8 | Más de 30 días | Si MSeller lo permite, nota E34 sobre factura vieja | Sin reducción de ITBIS (`IndicadorNotaCredito`=1) |
| 3.9 | Una sola nota por origen | Intenta anular o devolver dos veces lo mismo | La segunda no genera una nota duplicada |

## 4. Fallos y recuperación

| # | Caso | Pasos | Esperado |
|---|---|---|---|
| 4.1 | Sin internet al enviar | Desconecta la red y pulsa **Enviar e-CF** / **Enviar nota** | Mensaje claro; el documento sigue «Reservado» o «Por confirmar» y no se pierde |
| 4.2 | Reintento | Reconecta y pulsa de nuevo | Se envía; no se duplica el e-NCF |
| 4.3 | Consultar | En un documento «Por confirmar», **Consultar e-CF** / **Consultar nota** | Estado actualizado |
| 4.4 | MSeller no recibió la nota | Si la consulta devuelve «no encontrado» | La nota vuelve a «Reservado» con aviso y se puede reenviar |
| 4.5 | Anular con envío en curso | Anula una factura «En proceso» | Se bloquea hasta consultar |
| 4.6 | Rango agotado | Registra un rango de 1 número y emite dos | Aviso claro, sin consumir números fuera del rango |

## 5. Lo que ya funcionaba y no debe romperse

- Venta normal sin e-CF (con NCF B01/B02), anulación con NCF y devolución con B04.
- Reporte 607/608: las e-CF no deben aparecer como NCF tradicionales.
- Cierre de caja y cuadre tras anular e-CF.
- Reportes Excel/PDF con la columna Comprobante/NCF.

## 6. Registro de resultados

Copia esta tabla y márcala. **No incluyas nombres, RNC ni montos reales.**

| Caso | OK / Falla | e-NCF de prueba | Observación |
|---|---|---|---|
| 1.2 |  |  |  |
| 2.1 |  |  |  |
| … |  |  |  |

Si algo falla: anota el caso, el mensaje exacto en pantalla y la hora; no sigas con los casos que dependen de él. Después de la prueba, restaura la base de datos y borra la carpeta de pruebas.

# C5 · Dependencias: impacto y decisión pendiente

26 noviembre2026. Auditorías nuevas, sin audit fix ni actualizaciones forzadas. Solo se actualizó Electron y su árbol necesario, por unidades. Zod/updater/builder y las dependencias comerciales permanecen en sus versiones previas.

|Vista de lockfile|Desktop|Cloud, incluidos API/web/bridge|
|---|---|---|
|Completa|13paquetes:7altos,6moderados|25paquetes:2críticos,6altos,17moderados|
|omit=dev|5altos,0críticos|4altos,2moderados,0críticos|

Los conteos son de npm por vista, no CVEs independientes ni incidentes confirmados; no se suman ni restan entre vistas. Un aviso propagado puede figurar en padre/hijo. Electron es runtime distribuido aunque figure como devDependency;43.8.13no figura afectado en esta consulta. Su soporte hasta5enero2027tentativo exige plan de continuidad macOS12.

## Runtime y exposición
|Dependencia/ámbito|Impacto y evidencia|Estado|
|---|---|---|
|Zod3, API|Amplificación reproducida con esquema real:9KB→18,001issues frente a1en4. Ruta autenticada con bodyLimit25MiB; no DoS real ni explotación productiva.|Aplicabilidad concreta, abierto; decisión42y aprobación de migración/mitigación.|
|electron-updater6.8.3 y builder-util-runtime, Desktop/bridge|Aviso de filtración requiere headers sensibles y redirección a otro origen. Feeds actuales públicos, sin esos headers en configuración propia. La función vulnerable existe; no se demostró fuga actual.|Condicional, no descartado. Preparar parche acotado y repetir feed/concurrencia/canales, sin update real.|
|js-yaml4.3.0, Desktop|Updater consume el parser al leer metadata de red; avisos de CPU/merge. Manipulación de esa entrada puede ser relevante. No se ensayó YAML hostil.|Ruta de consumo confirmada, exploit no demostrado. Revisar parche4.3.2compatible como unidad; Cloud ya usa4.3.2.|
|brace-expansion/minimatch, Desktop|Transitiva también en runtime glob/readdir-glob y herramientas. Sin patrón hostil controlado por request identificado en código propio.|No explotación demostrada; estudiar parche dentro de rangos, probar Excel/backups.|
|source-map-js1.2.1, Cloudweb/build|postcss/magicast; no endpoint propio que admita source maps de usuarios encontrado.|Paquete distribuible, no igual a exposición API demostrada. Revisar parche1.2.2ybuild.|
|uuid/exceljs, Cloud, moderados|Condición del aviso uuid usa3/5/6con buffer de salida; sin ese uso controlado por usuario en fuente propia.|No incidente comercial demostrado. Revisar actualización con XLSX.|

No se prometió que las conexiones HTTPS o un límite global de body eliminan todos estos riesgos. Clasificación detallada por paquete/nodo/advisory en dependency-impact.json y rutas npm explain archivadas.

## Herramientas de desarrollo y build
Críticos Cloud: Vitest ytinypool en auditoría completa, ausentes de omit=dev. Los perfiles ejecutan vitest run sin servidor público; no se demostró ruta a la API comercial. Requieren mantenimiento, no se clasifican como ataques confirmados a ventas ni se ignoran por ser dev.

Otros avisos altos/moderados del toolchain incluyen @xmldom, brace/minimatch y utilidades builder/lint según la plataforma. DesktopUndici6.27.0afectado llega desde node-gyp; es distinto del7.30.2embebido en Electron43comprobado y del7.30.2de @electron/get. No atribuir automáticamente el aviso6.xal fetch del runtime. Los límites de cada rango y nodos se conservan en audit-all.json.

No aplicar ciegamente propuestas npm que degradan electron-builder o cambian varias herramientas mayores: no acreditan un runtime seguro. Una unidad futura de herramientas debe conservar los runners y validar build/empaquetado/Windows.

## Recomendación
**No cerrar DEP-01 ni C5 todavía.** Electron Desktop/bridge quedó soportado para el mínimo solicitado y probado localmente; no resuelve Zod3ni todos los avisos runtime. Se requiere decisión sobre42, corrección BigInt y parches runtime independientes. Windows/Actions/hardware/actualización real y la estrategia antes del EOL43también quedan pendientes. Mantener C6/C7 detenidas.

Fuentes de riesgos: [updater/redirecciones](https://github.com/advisories/GHSA-p2f4-r6v6-j797), [JS-YAML](https://github.com/advisories/GHSA-5p4m-2wfm-xmqj), [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), [source-map-js](https://github.com/advisories/GHSA-68fv-2mgg-jv7q). La clasificación de exposición describe observaciones del repositorio; no es una certificación de seguridad.

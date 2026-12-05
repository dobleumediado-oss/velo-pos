# Proceso de Release — Velo POS Desktop

[← Volver a CLAUDE.md](../CLAUDE.md) · Relacionados: [Visión general](overview.md) · [Impresión](printing-module.md)

Empujar un tag git `v*` es un **deploy a producción a negocios cliente reales**, no una corrida pasiva de CI.

## Mecanismo
1. Bump de `version` en `package.json`.
2. `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. `.github/workflows/release.yml` dispara en push de tag `v*`, corre pruebas en
   `windows-latest` y compila las cuatro ediciones.
4. Publica `Velo-POS-Terminal-Setup-X.Y.Z.exe` + `latest.yml`.
5. Publica `Velo-Tech-POS-Setup-X.Y.Z.exe` + `latest-tech.yml`.
6. Publica `Velo-POS-Server-Setup-X.Y.Z.exe` + `server.yml`.
7. Publica `Velo-Tech-POS-Server-Setup-X.Y.Z.exe` + `server-tech.yml`.
8. `electron-updater` selecciona el canal de su edición; TECH y Servidor nunca
   reciben por error el instalador Terminal.
9. WinSW se descarga desde su release oficial durante el build y se valida por SHA-256.
10. El pipeline prepara los archivos en borradores en los dos repositorios y los publica
    después de cargarlos. Solo el workflow del repositorio privado despliega; el tag
    del espejo público no debe iniciar un segundo despliegue.
11. GitHub no ofrece una transacción entre repositorios: si falla la publicación de uno,
    revisar ambos releases y sus archivos antes de reintentar. No borrar ni sobrescribir
    un release o tag existente automáticamente.

## Dónde se publica (desde 1.60.0)
- Los instaladores y los `.yml` se publican en **`dobleumediado-oss/velo-pos-releases`**,
  un repositorio público que solo contiene descargas. `main.js` (`setFeedURL`) y
  `package.json` (`build.publish`) apuntan ahí; `release:check` falla si no coinciden.
- **Transición:** las versiones anteriores a 1.60.0 todavía buscan en `velo-pos`. El
  último paso del workflow copia el mismo release ahí (instaladores primero, `.yml`
  al final). Cuando todos los clientes hayan pasado por 1.60.0 se quita ese paso y
  `velo-pos` puede hacerse privado. Hacerlo privado antes deja sin actualizaciones a
  quien siga en una versión vieja: GitHub no expone los releases de un repo privado.
- El token `GH_TOKEN` del workflow necesita permiso de escritura en ambos repositorios.

## Riesgo
Es difícil de revertir: una vez que un cliente auto-actualiza, hacer rollback significa enviar una *nueva* versión mayor, no borrar la mala — algunos clientes ya la habrán jalado. No hay staging/canary; tag push = release inmediato a producción para todos.

## Qué hacer antes de taggear
Comprobar que el commit a publicar tiene en verde la **Validación Windows** de este repo
y el **Sandbox VELO** de Cloud (ver [Sandbox](sandbox.md)). Sin las dos en verde no se
propone el tag.

Dónde se empuja cada cosa: la rama y la Validación Windows van a `origin` (`velo-pos`); el tag `v*` va al
remoto `privado` (`velo-pos-privado`), el único donde corre `release.yml`. Si Cloud cambió, se despliega primero y
su CI completo (`verify`, no solo el Sandbox) debe estar en verde en el pull request. Tras empujar el tag, comprobar
que la corrida terminó y que `velo-pos-releases` trae los cuatro instaladores y sus cuatro `.yml`.

Confirmar **siempre** explícitamente con el usuario antes de empujar un tag, aun si ya pidieron "commit + tag + release" de corrido — confirmar el número de versión (semver: minor para features nuevos user-facing, patch para solo fixes) y si están OK enviando sin un pase de QA en vivo/manual. Ver [Impresión](printing-module.md) para un ejemplo donde el usuario eligió explícitamente enviar sin pruebas de impresora en vivo.

## Plan de reversa: e-CF paridad con Cloud (rama `feat/ecf-desktop-paridad-cloud`)
Escrito antes de proponer el release. Aplica a Desktop 1.68.x con E44/E45, notas E33/E34 y texto «proveedor».

**Orden de salida:** primero Cloud, después Desktop. Así Desktop nunca encuentra una Cloud más vieja.

**Antes de proponer el tag**
1. Validación Windows (Desktop) y Sandbox VELO (Cloud) en verde para el commit exacto.
2. `npm run e2e:testecf` contra TesteCF con credenciales y rangos de prueba, corrido por el dueño en su terminal.
3. Migración probada sobre copias: una base real sin e-CF y una con rangos e-CF ya configurados.

**Qué cambia en la base del cliente (solo aditivo)**
- `1.68.2-ecf-sequence-types`: recrea `ecf_sequences` ampliando los tipos permitidos, con los mismos `id` y contadores, y verifica claves foráneas antes de confirmar.
- `1.68.3-ecf-notes`: crea la tabla `ecf_notes`. No toca las existentes.
- Desktop hace respaldo automático antes de migrar. Una versión anterior ignora la tabla nueva y funciona con el CHECK ampliado.

**Si algo falla**
- **Cloud:** volver al despliegue anterior desde DigitalOcean. La rama no añade migraciones de Prisma, así que no hay base que deshacer.
- **Desktop:** no se puede borrar una versión que los clientes ya bajaron. La reversa es publicar una versión patch nueva cuyo código sea el de la versión anterior (`git revert` de los commits de la rama, que son una fase cada uno), con aprobación del dueño. Las bases ya migradas siguen funcionando.
- **Un cliente concreto:** restaurar su respaldo automático (`velo_YYYY-MM-DD.db`) solo si el dueño lo autoriza; se pierden las ventas hechas después de ese respaldo.
- **e-CF ya enviados al proveedor:** ninguna reversa de código los retira. Una factura aceptada se corrige con nota E34 (crédito) o E33 (débito), nunca borrándola.

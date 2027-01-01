# NYT

New Year Tracker: seguimiento personal de propósitos diarios.

La app es estática, en español, pensada para iPhone (se puede instalar como PWA) y también funciona en el PC. El día se calcula en **Europe/Madrid**.

El código vive en este repositorio. Los datos viven en el repositorio privado [`jacagi/nyt-data`](https://github.com/jacagi/nyt-data), en un archivo JSON. La página lee y escribe ese archivo con la API de contenidos de GitHub y un token de permisos finos. El token **no** está en el código: se pega en **Ajustes** y se guarda solo en el `localStorage` de ese dispositivo.

## Uso

1. Abre la página.
2. En **Propósitos**, crea la lista (añadir, editar, reordenar, archivar).
3. En **Hoy**, marca lo cumplido. Puedes ir a días anteriores para corregir.
4. En **Año**, la cuadrícula colorea cada día según el porcentaje cumplido. Gris = nada o sin datos. Toca un día para ver el detalle.
5. En **Ajustes**, pega el token y, si hace falta, cambia el repositorio, la rama o la ruta. El valor por defecto es `jacagi/nyt-data`, rama `master`, archivo `nyt.json`.

Un propósito solo cuenta en los días en los que estaba activo: si lo añades más tarde, no baja el porcentaje de los días anteriores; si lo archivas, desaparece de hoy y de los días siguientes, y los días anteriores no cambian.

Sin token o sin red, la app usa la caché local. Al recuperar la conexión sincroniza. Si dos dispositivos marcan cosas distintas, fusiona por día y por propósito usando la hora de cada marca, y reintenta si el SHA del archivo ha cambiado.

## Publicar con GitHub Pages

Este repositorio está pensado para publicarse como `jacagi/mtg`: código público, Pages desde `master`.

1. Haz público `jacagi/nyt` cuando quieras.
2. En **Settings → Pages**, elige **GitHub Actions** como origen. El flujo `.github/workflows/pages.yml` publica al cambiar `master`.
3. La URL quedará en `https://jacagi.github.io/nyt/`.

No hace falta compilar: son HTML, CSS y JS estáticos.

## Repositorio de datos

`jacagi/nyt-data` ya existe y es privado. No hace falta crearlo. Si algún día usas otro:

1. Crea un repositorio **privado**.
2. Añade al menos un commit (por ejemplo un `README.md`) para que exista la rama.
3. En **Ajustes**, pon `owner/nombre`, la rama y la ruta del JSON.

La primera sincronización con permiso de escritura crea `nyt.json` si aún no está.

## Token

1. Abre [crear un token de permisos finos](https://github.com/settings/personal-access-tokens/new).
2. Nombre: por ejemplo `NYT`.
3. **Repository access**: Only select repositories → `jacagi/nyt-data`.
4. **Permissions → Repository permissions → Contents**: Read and write.
5. Genera el token y pégalo en **Ajustes**, una vez en cada dispositivo.

Con Contents en solo lectura la app podría leer, pero no guardar. Quien tenga el token puede cambiar los archivos de `nyt-data`. Si pierdes un dispositivo, borra el token en GitHub y crea otro.

El token no debe subirse a este repositorio ni pegarse en el código.

## Formato de `nyt.json`

```json
{
  "version": 1,
  "updatedAt": "2027-01-01T12:00:00.000Z",
  "purposes": [
    {
      "id": "p_…",
      "title": "Caminar 30 minutos",
      "order": 0,
      "periods": [
        { "from": "2027-01-01", "until": null }
      ],
      "updatedAt": "2027-01-01T12:00:00.000Z"
    }
  ],
  "days": {
    "2027-01-01": {
      "updatedAt": "2027-01-01T21:10:00.000Z",
      "marks": {
        "p_…": { "done": true, "at": "2027-01-01T21:10:00.000Z" }
      }
    }
  }
}
```

- `periods`: tramos en los que el propósito cuenta. `from` es el primer día activo. `until` es el primer día en el que ya no cuenta (`null` si sigue activo). Archivar el 12 de enero pone `until` al 12, así ese día deja de contar y el 11 no cambia.
- `days[].marks`: cada marca guarda si estaba hecho y cuándo se cambió. Al fusionar dos copias gana la marca más reciente de cada propósito y día.
- Las fechas de día son `YYYY-MM-DD` en Europe/Madrid.

## Probar en local

```bash
python3 -m http.server 8080
```

Abre `http://127.0.0.1:8080`. Las comprobaciones sin red:

```bash
node tools/check.mjs
```

## Archivos

| Archivo | Qué es |
| --- | --- |
| `index.html`, `css/`, `js/` | La aplicación. |
| `manifest.webmanifest`, `sw.js`, `icons/` | Instalación como PWA y uso sin red de la interfaz. |
| `.github/workflows/pages.yml` | Publica en Pages cuando `master` cambia. |
| `.github/workflows/check.yml` | Comprueba los pull requests. |

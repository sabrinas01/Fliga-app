# Guía para subir Fliga a Google Play Store (TWA)

Fliga ya está preparada como **PWA completa** (Web App Manifest, Service Worker con soporte offline, íconos PNG 192×192 / 512×512 / maskable, página pública de Política de Privacidad en `/privacidad` y endpoint `/.well-known/assetlinks.json`).

## 1. Publicar Fliga en un dominio HTTPS fijo
- Publicá la app en producción (por ejemplo, Cloud Run o un dominio propio como `https://fliga.app`).
- Verificá que respondan correctamente:
  - `https://TU_DOMINIO/manifest.webmanifest`
  - `https://TU_DOMINIO/privacidad`
  - `https://TU_DOMINIO/.well-known/assetlinks.json`
- Asegurate de agregar `TU_DOMINIO` en **Firebase Console → Authentication → Settings → Authorized domains** para que Google Sign-In funcione en el dominio de producción.

## 2. Generar el paquete Android (`.aab`) con Bubblewrap
En tu computadora (con Node.js instalado):

```bash
npm i -g @bubblewrap/cli
bubblewrap init --manifest=https://TU_DOMINIO/manifest.webmanifest
```

- Cuando te pida **Application ID / package name**, usá `app.fliga.twa` (o el que elijas, y mantenelo igual en `public/.well-known/assetlinks.json`).
- Luego compilá el bundle firmado para Play Store:

```bash
bubblewrap build
```

Esto genera `app-release-bundle.aab` listo para subir a Google Play Console.

## 3. Vincular la firma SHA-256 (para ocultar la barra del navegador)
1. Subí `app-release-bundle.aab` a una prueba interna en **Google Play Console**.
2. En Play Console → **Configuración → Integridad de la app → Firma de apps de Google Play**, copiá la huella digital **SHA-256** del certificado de firma de la app.
3. Reemplazá `REEMPLAZAR_CON_TU_SHA256_DE_PLAY_CONSOLE` en `public/.well-known/assetlinks.json` con esa huella (y actualizá `package_name` si usaste otro) y volvé a desplegar.

## 4. Completar la ficha en Google Play Console
- **Política de privacidad:** `https://TU_DOMINIO/privacidad`
- **Ícono de la app (512×512 PNG):** `public/pwa-512x512.png`
- **Seguridad de los datos (Data safety):** declarás inicio de sesión con Google (nombre, email y foto de perfil) y fotos/PDF de tickets cargados por el usuario para división familiar, sin compartir datos con terceros con fines publicitarios.

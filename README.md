# Huevos Habibí

Sitio web de **Granja Habibi**, productora de huevos frescos en San Ramón, Matagalpa, Nicaragua: una experiencia 3D con pedidos en línea, cuentas de clientes y panel para la granja.

La idea visual es **el huevo a trasluz**: en una granja, los huevos se revisan poniéndoles una luz detrás. Aquí esa luz es el cursor, y cada sección se abre con la forma de un huevo iluminado.

## Abrirlo

Requiere [Node.js](https://nodejs.org) 24 o superior.

```
npm install
npm start
```

Abre http://localhost:5580. En Visual Studio Code basta con **F5**.

| Comando | Qué hace |
|---|---|
| `npm start` | Compila la página y arranca el servidor |
| `npm run dev` | Igual, con recarga al guardar (http://localhost:5173) |
| `npm run admin` | Crea la cuenta que entra al panel |
| `npm run clave` | Crea la clave que cifra los datos de los clientes |
| `npm test` | Pruebas (antes: `npm run build` y `npm run vista`) |
| `npm run tipos` | Revisa los tipos de TypeScript |
| `npm run vista` | Crea `vista/`: la página como archivos sueltos, para Go Live o cPanel |
| `npm run imagenes` | Regenera las fotos WebP desde `fotos-originales/` |
| `npm run pelicula` | Regenera el video de presentación con las fotos (necesita ffmpeg) |
| `npm run dominio -- https://midominio.com.ni` | Cambia el dominio en todos los archivos |

## Primeros pasos de la granja

1. `npm run admin` crea tu cuenta. Luego entra en `/panel.html`.
2. En **Cajillas**, escribe el precio y cuántas puedes entregar por día. Mientras un precio esté vacío, el sitio dice «Precio por WhatsApp».
3. En **Fechas**, crea temporadas (por ejemplo Navidad, +10 %) y cierra los días sin entregas. Los domingos ya están cerrados.
4. En **Fotos y videos**, sube material nuevo a la galería.

**Pagos.** El sitio no pide ni guarda datos de tarjetas. Creas el enlace de cobro en la pasarela de tu banco, lo pegas en el pedido y el cliente ve el botón «Pagar en línea». Cuando el dinero entra, marcas el pedido como pagado.

**Correos.** Para enviar confirmaciones, completa `SMTP_URL` en `.env`. Sin eso, todo sigue por WhatsApp.

## Publicarlo

**Completo, en un servidor (VPS) con Docker:**

```
cp .env.ejemplo .env      # y escribe tu dominio en URL_PUBLICA
openssl rand -base64 32   # copia el resultado en DATOS_CLAVE
docker compose up -d --build
docker compose exec app node servidor/crear-admin.ts
```

Nginx escucha en el puerto 80. El certificado HTTPS lo pone Cloudflare o un proxy delante, que debe enviar `X-Forwarded-Proto`. Con `URL_PUBLICA` en https, la sesión solo viaja cifrada. Los pedidos y las fotos subidas viven en el volumen `datos`: haz copias de seguridad.

**Datos de los clientes.** Los teléfonos, correos y direcciones se guardan cifrados con `DATOS_CLAVE`; quien consiga una copia de la base no puede leerlos. Los pedidos anteriores se cifran solos en el primer arranque. Guarda la clave en tu gestor de contraseñas y **no junto a las copias de seguridad**: si se pierde, esos datos no se recuperan. Los nombres y las notas del pedido no se cifran.

**Solo la página, en un hosting cPanel:** ejecuta `npm run vista` y sube el contenido de `vista/` a `public_html/`. Conserva todo el diseño; los pedidos salen por WhatsApp y no hay cuentas ni panel.

Después de publicar: envía `sitemap.xml` en Google Search Console y crea la ficha de la granja en Google Maps con el mismo teléfono y dirección. Es lo que más ayuda en búsquedas como «huevos en Matagalpa».

## Estructura

```
granja-habibi/
├── web/                      LA PÁGINA
│   ├── index.html            Página principal: secciones y textos
│   ├── cuenta.html           Mi cuenta
│   ├── pedido.html           Seguimiento de un pedido
│   ├── panel.html            Panel de la granja
│   ├── src/
│   │   ├── inicio.ts         Desplazamiento, transiciones y animaciones (GSAP, Lenis)
│   │   ├── escena.ts         Escena 3D: huevo, polvo dorado y visor de fotos (Three.js)
│   │   ├── huevo.ts          La forma de huevo
│   │   ├── pedido.ts         Cajillas, calendario y formulario
│   │   ├── mapa.ts           Mapa
│   │   ├── sonido.ts         Sonido del campo
│   │   ├── cuenta.ts, ver-pedido.ts, panel.ts   Una por cada página
│   │   ├── comun.ts, api.ts  Piezas compartidas y conexión con el servidor
│   │   ├── base.css          Colores, letras y botones
│   │   ├── sitio.css         Estilos de la página principal
│   │   └── gestion.css       Estilos de cuenta, pedido y panel
│   └── public/               Fotos WebP, video, íconos, 404 y archivos para Google
├── servidor/                 EL SERVIDOR
│   ├── index.ts, app.ts      Arranque y rutas
│   ├── negocio.ts            Precios, temporadas, cupos, cupones y pedidos
│   ├── panel.ts              Rutas del panel
│   ├── cuentas.ts            Registro y sesiones
│   ├── cofre.ts              Cifrado de teléfonos, correos y direcciones
│   ├── base.ts, cache.ts     Base de datos SQLite y caché (Redis opcional)
│   ├── correo.ts             Confirmaciones por correo
│   ├── config.ts             Configuración
│   └── crear-admin.ts        Crea la cuenta del panel
├── scripts/                  Optimizar fotos, crear el video, cambiar dominio
├── tests/                    Pruebas
├── fotos-originales/         Fotos sin comprimir
├── nginx/, Dockerfile, compose.yaml   Publicación en un servidor
└── docs/creditos.md          Créditos
```

`dist/` y `vista/` se crean solas al compilar: no se editan.

Créditos de fotos, mapas y tipografías: [docs/creditos.md](docs/creditos.md).

## Licencia

Todos los derechos reservados. El código se publica para verse, no para copiarse: lee [LICENSE](LICENSE). Para reportar un fallo de
seguridad, lee [SECURITY.md](SECURITY.md).

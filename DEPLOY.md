# Despliegue en Render

Instrucciones paso a paso para desplegar el proyecto "menu-rapido" en Render.

1) Subir a GitHub
   - Inicializa repo y sube todo el proyecto *excepto* estos archivos/directorios:
     - .env
     - uploads/
     - data/menu.json
   - Añade un .gitignore (ya existe) que excluya lo anterior.

2) Crear servicio en Render
   - En Render, click en "New" → "Web Service" → conectar el repositorio de GitHub.

3) Ajustes de build y start
   - Build Command: `npm install`
   - Start Command: `node server.js`

4) Variables de entorno (Render Dashboard → Environment)
   - DEEPSEEK_API_KEY = (tu clave DeepSeek)
   - WHATSAPP_NUMBER = 521XXXXXXXXXX  (sin +)
   - ADMIN_PASSWORD = (contraseña del panel)
   - PORT = (Render asigna automáticamente; puedes dejarla vacía o usar la variable que Render proporcione)

5) Nota sobre persistencia
   - `uploads/` y `data/menu.json` no persisten entre deploys en Render (el filesystem es efímero). Para producción necesitas un almacenamiento persistente (por ejemplo, disco persistente de Render o Supabase Storage). Para demos está bien mantenerlos en la app, pero considera usar un storage externo para fotos y el JSON del menú.

6) Probar la PWA en Android
   - Abrir la URL del servicio en Chrome → tocar los tres puntos → "Agregar a pantalla de inicio".

7) Consejos rápidos
   - Mantén la API key y .env fuera del repo.
   - Para migraciones o datos iniciales, incluye un script de seed o sube `data/menu.json` manualmente a la instancia o almacenamiento externo.

¡Listo! Si quieres, puedo crear un README de despliegue más detallado o un script de seed para inicializar `data/menu.json` en producción.

# Vaquita — un solo servicio: el backend sirve la API y el frontend construido.
#
# El Dockerfile vive en la **raiz** y no en backend/, porque la imagen necesita
# los dos paquetes: el frontend se construye dentro de `backend/public`, y
# `backend/public` tiene que existir en la imagen final. Un Dockerfile en
# backend/ no puede ver ../frontend.
#
# Multi-stage, en tres etapas, para que la imagen final no lleve ni el codigo
# fuente del frontend ni las dependencias de desarrollo de ninguno de los dos.

# ------------------------------------------------------------------
# 1. El frontend, que sale como HTML y JS estatico
# ------------------------------------------------------------------
FROM node:24-alpine AS frontend
WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./
# `vite build` escribe en `../backend/public` (vite.config.ts), asi que el
# resultado queda fuera de este WORKDIR: /app/backend/public.
RUN npm run build

# ------------------------------------------------------------------
# 2. El backend compilado
# ------------------------------------------------------------------
FROM node:24-alpine AS backend
WORKDIR /app/backend

COPY backend/package*.json ./
RUN npm ci

COPY backend/ ./
# `node ace build` deja en build/ el JavaScript y un package.json de
# produccion. No incluye public/: eso se copia aparte en la etapa final,
# desde la etapa del frontend.
RUN node ace build

# ------------------------------------------------------------------
# 3. Lo que corre de verdad
# ------------------------------------------------------------------
FROM node:24-alpine AS produccion
WORKDIR /app
ENV NODE_ENV=production

# El `--omit=dev` es lo que hace que esta imagen valga la pena: sin el, la
# imagen final lleva TypeScript, Vite, Vitest y el runner de tests.
COPY --from=backend /app/backend/build ./
RUN npm ci --omit=dev

COPY --from=frontend /app/backend/public ./public

# El contenedor escucha en todas las interfaces: `localhost` adentro de un
# contenedor es el contenedor, y la plataforma no llegaria nunca. El puerto lo
# inyecta la plataforma; 3333 es solo el default para correr la imagen a mano.
ENV HOST=0.0.0.0
ENV PORT=3333
EXPOSE 3333

# Las migraciones **no** van aca: van como release command, antes de arrancar.
# En el arranque, con mas de una instancia, dos procesos migran a la vez.
CMD ["node", "bin/server.js"]

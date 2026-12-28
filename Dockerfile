# Dockerfile
# Imagen del servidor para Docker.
FROM node:24-slim AS interfaz
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.ts ./
COPY web ./web
RUN npx vite build

FROM node:24-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=5580 DATOS=/app/data
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY servidor ./servidor
COPY --from=interfaz /app/dist ./dist
RUN mkdir data && chown node:node data
USER node
VOLUME /app/data
EXPOSE 5580
HEALTHCHECK --interval=15s --timeout=4s --start-period=10s CMD ["node", "-e", "fetch('http://127.0.0.1:5580/salud').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "servidor/index.ts"]

# 1. Paquet JS unique (site/app.js) : un seul fichier au lieu de 9 modules,
#    syntaxe compatible avec les anciens téléphones (iOS 12+, vieux Android)
FROM node:22-alpine AS build
WORKDIR /build
COPY package*.json ./
RUN npm install && npm cache clean --force
COPY site ./site
COPY build ./build
RUN npx esbuild build/entry.js --bundle --minify --format=iife \
      --target=es2017,safari12,chrome61,firefox60 --outfile=site/app.js \
 && cat node_modules/dialog-polyfill/dist/dialog-polyfill.css >> site/style.css

# 2. Image finale
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY server ./server
COPY --from=build /build/site ./site
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
CMD ["node", "server/index.js"]

FROM node:22-alpine
WORKDIR /app
COPY server/modelCatalogAdmin.mjs server/modelCatalogAdmin.mjs
COPY shared/imageModelCatalog.mjs shared/imageModelCatalog.mjs
COPY src/lib/imageModelCatalog.json src/lib/imageModelCatalog.json
ENV MODEL_CATALOG_DATA_DIR=/data
ENV MODEL_ADMIN_HOST=0.0.0.0
ENV MODEL_ADMIN_PORT=5190
ENV MODEL_ADMIN_ORIGIN=https://m.aittco.com
RUN mkdir -p /data && chown node:node /data
USER node
CMD ["node", "server/modelCatalogAdmin.mjs", "serve"]

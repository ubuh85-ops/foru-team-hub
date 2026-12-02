FROM node:24-alpine
WORKDIR /verify
COPY package*.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY . .
RUN npm run db:generate -w @foru/api
CMD ["npm","test"]

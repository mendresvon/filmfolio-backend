FROM node:24.23.0-alpine

WORKDIR /app

COPY package*.json ./

RUN npm ci --omit=dev

COPY . .

EXPOSE 8080

USER node

CMD ["node", "index.js"]

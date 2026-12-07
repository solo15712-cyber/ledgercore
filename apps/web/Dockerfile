FROM node:20-alpine AS builder
WORKDIR /app
ARG API_INTERNAL_URL=http://ledgercore-api:4020
ENV API_INTERNAL_URL=$API_INTERNAL_URL
COPY package*.json ./
RUN npm install
COPY . .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3020
ENV HOSTNAME=0.0.0.0
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
EXPOSE 3020
CMD ["node", "server.js"]

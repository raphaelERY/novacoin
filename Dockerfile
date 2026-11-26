FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY . .
RUN npm run build
ENV DB_PATH=/app/data/node.db
EXPOSE 4000 3000
CMD ["npm", "run", "start"]

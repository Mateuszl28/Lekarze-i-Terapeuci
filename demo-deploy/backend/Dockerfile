FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev || npm install --omit=dev
COPY . .
# Katalog na zyciorysy kandydatow - poza drzewem serwowanym statycznie.
RUN mkdir -p private-uploads/cvs
EXPOSE 4000
CMD ["node", "start-demo.js"]

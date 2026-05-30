FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY public ./public
ENV HOST=0.0.0.0
EXPOSE 5174
CMD ["npm", "start"]

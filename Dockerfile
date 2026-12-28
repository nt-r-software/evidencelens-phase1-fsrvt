FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY scripts ./scripts
COPY src ./src
COPY public ./public
RUN npm run build && npm prune --omit=dev && mkdir data && chown node data
USER node
ENV HOST=0.0.0.0
EXPOSE 3000
CMD ["npm", "start"]

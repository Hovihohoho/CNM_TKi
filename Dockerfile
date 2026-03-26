FROM node:18-alpine
WORKDIR /usr/src/app
COPY package*.json ./
RUN npm install
COPY . .
# Tạo thư mục chứa ảnh và cấp quyền
RUN mkdir -p public/uploads
EXPOSE 3000
CMD ["node", "app.js"]

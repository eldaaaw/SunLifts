# صورة التشغيل: Next.js + Chromium (لتصدير PDF بـ Puppeteer) + خطوط عربية احتياطية
# + cups-client (الأمر lp) لطباعة ستيكرات المصاعد عبر CUPS في السيرفر (المقبس مركّب في docker-compose)
FROM node:22-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-noto-core fonts-noto-ui-core ca-certificates cups-client \
 && rm -rf /var/lib/apt/lists/*

# نستخدم Chromium المثبّت في النظام بدل أن يحمّله Puppeteer
ENV PUPPETEER_SKIP_DOWNLOAD=true \
    PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium \
    NEXT_TELEMETRY_DISABLED=1

WORKDIR /app
COPY package*.json ./
RUN if [ -f package-lock.json ]; then npm ci --include=dev; else npm install --include=dev; fi
COPY . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000
CMD ["npm", "start"]

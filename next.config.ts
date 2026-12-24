import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // يسمح بفتح خادم التطوير من أجهزة المكتب عبر عنوان الشبكة (لا أثر له في الإنتاج)،
  // ومن 127.0.0.1: منه يفتح Puppeteer صفحة الطباعة (INTERNAL_BASE_URL)، وبدونه تُحجب سكربتات التطوير فلا تكتمل الصفحة ولا يُولَّد PDF
  allowedDevOrigins: ["192.168.3.*", "127.0.0.1"],
};

export default nextConfig;

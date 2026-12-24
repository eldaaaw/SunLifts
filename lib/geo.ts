/** خطأ تحديد الموقع برسالة عربية جاهزة للعرض. denied: رفض المستخدم أو المتصفح إذن الموقع */
export class GeoError extends Error {
  denied: boolean;
  constructor(message: string, denied = false) { super(message); this.denied = denied; }
}

/** موقع الجهاز الحالي (GPS) رابطاً لخرائط جوجل، مع دقته بالمتر. للمتصفح فقط */
export function locateMapUrl(): Promise<{ url: string; accuracy: number }> {
  return new Promise((resolve, reject) => {
    // المتصفحات تمنع تحديد الموقع خارج https (عدا localhost)
    if (!window.isSecureContext) return reject(new GeoError("تحديد الموقع يتطلب فتح النظام عبر رابط https"));
    if (!navigator.geolocation) return reject(new GeoError("المتصفح لا يدعم تحديد الموقع"));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => resolve({
        url: `https://maps.google.com/?q=${coords.latitude.toFixed(6)},${coords.longitude.toFixed(6)}`,
        accuracy: Math.round(coords.accuracy),
      }),
      (e) => reject(e.code === e.PERMISSION_DENIED
        ? new GeoError("لم يُسمح بالوصول إلى الموقع. فعّل إذن الموقع للمتصفح ثم أعد المحاولة.", true)
        : new GeoError(e.code === e.TIMEOUT ? "انتهت مهلة تحديد الموقع. حاول من مكان مكشوف." : "تعذّر تحديد الموقع")),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

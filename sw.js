const CACHE_NAME = 'akha-songbook-pro-v63';

// รายชื่อไฟล์ที่ 'ต้อง' แคชเพื่อให้แอนดรอยด์ยอมรับการติดตั้ง
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting(); // บังคับให้ SW ตัวใหม่ทำงานทันที
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // ดึงไฟล์สำคัญมาเก็บไว้ทันทีตอนติดตั้ง
      return cache.addAll(ASSETS_TO_CACHE);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.map(key => {
        // ล้าง Cache ตัวเก่าทิ้ง เพื่อกันบั๊ก
        if (key !== CACHE_NAME) return caches.delete(key);
      })
    )).then(() => self.clients.claim()) // บังคับคุมทุกหน้าต่างที่เปิดอยู่
  );
});

self.addEventListener('fetch', (event) => {
  // ไม่ยุ่งกับ API Request, Non-GET และ Range Request (เช่น การสตรีม/เลื่อนแถบเวลาไฟล์เสียง MP3)
  if (
    event.request.method !== 'GET' ||
    event.request.url.includes('workers.dev') ||
    event.request.headers.has('range')
  ) {
    return;
  }

  const reqUrl = new URL(event.request.url);
  // ปล่อยผ่านไฟล์ภายนอก (เช่น Font, CDN, R2 Audio/Image) ไม่ต้องจับลง Cache ของแอป
  if (reqUrl.origin !== self.location.origin) {
    return;
  }

  // Network First Strategy: ให้แอปดึงข้อมูลใหม่ล่าสุดเสมอ และสำรองด้วย Cache เมื่อออฟไลน์
  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, clone);
          });
        }
        return response;
      })
      .catch(() => {
        return caches.match(event.request, { ignoreSearch: true });
      })
  );
});

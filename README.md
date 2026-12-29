# ABBASI AI ACADEMY

سامانه مدیریت یادگیری آکادمی هوش مصنوعی عباسی، شامل سایت عمومی، پنل مدیر، پنل هنرجو و API.

## اجرای کامل با Docker Compose

پیش‌نیاز: Docker و Docker Compose v2.

1. فایل محیطی را بسازید:
   ```bash
   cp .env.example .env
   ```
2. همه مقدارهای `.env` را تغییر دهید؛ مخصوصاً `POSTGRES_PASSWORD`، `SESSION_SECRET` (حداقل ۳۲ کاراکتر)، `ADMIN_EMAIL` و `ADMIN_PASSWORD`.
3. سرویس‌ها را build و اجرا کنید:
   ```bash
   docker compose up -d --build
   ```
4. سایت را باز کنید: http://localhost:3000
   - API مستقیم: http://localhost:8080/api/health
   - پنل مدیر: http://localhost:3000/management-system/admin/
   - پنل هنرجو: http://localhost:3000/management-system/student/

برای دیدن لاگ‌ها:
```bash
docker compose logs -f api
```
برای توقف:
```bash
docker compose down
```
برای حذف داده PostgreSQL نیز `docker compose down -v` را اجرا کنید.

Nginx در سرویس frontend مسیر `/api/*` را به سرویس API داخلی proxy می‌کند. در اجرای Docker، فرانت‌اند از same-origin استفاده می‌کند و اطلاعات اتصال در کد hard-code نشده است.

## ساخت جداگانه

API:
```bash
docker build -t abbasi-ai-api ./management-system/server
```

فرانت‌اند:
```bash
docker build -f Dockerfile.frontend -t abbasi-ai-frontend .
```

## ساختار

- `index.html`: سایت عمومی RTL
- `management-system/admin/`: پنل مدیریت
- `management-system/student/`: پنل هنرجو
- `management-system/server/`: Express + Prisma API
- `docker-compose.yml`: PostgreSQL + API + frontend
- `Dockerfile.frontend`: Nginx برای فایل‌های استاتیک
- `docker/nginx.conf`: reverse proxy API

## English

This repository ships a complete Docker Compose stack:

```bash
cp .env.example .env
# Replace every placeholder and use real secrets.
docker compose up -d --build
```

Open http://localhost:3000. The API health endpoint is http://localhost:8080/api/health. PostgreSQL data is stored in the named `academy_db` volume. The API container runs Prisma schema synchronization before starting the server. Never commit `.env` or real credentials.

The frontend image uses Nginx and proxies `/api/*` to the internal `api:8080` service. Local frontend code automatically uses same-origin API URLs; GitHub Pages keeps using the hosted Render API.

<!-- Docker bundle workflow enabled -->

<!-- Docker smoke test workflow enabled -->

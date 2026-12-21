# راه‌اندازی بک‌اند سامانه آکادمی عباسی

این API با Node.js، Express و PostgreSQL ساخته شده است. نقش‌ها فقط `ADMIN` و `STUDENT` هستند.

## وضعیت فعلی
- رابط فارسی از حالت ذخیره اطلاعات هنرجو در مرورگر خارج شده و درخواست‌ها را با `credentials: include` به API می‌فرستد.
- API دارای ورود، خروج، کنترل نقش سمت سرور، هش رمز با bcrypt، کوکی نشست HttpOnly و ثبت رویدادهای مدیریتی است.
- مدیر اولیه و چهار دوره پیش‌فرض هنگام اولین شروع سرویس ساخته می‌شوند. نقش حساب موجود به‌صورت خودکار ارتقا داده نمی‌شود.
- پرداخت جدید با وضعیت `PENDING` ثبت می‌شود و فقط مدیر می‌تواند آن را تأیید یا رد کند.
- این کد هنوز روی میزبان خارجی و PostgreSQL عملیاتی مستقر و از نظر runtime آزمایش نشده است.

## استقرار آزمایشی روی Rimbra
مستندات رسمی:
- [ساخت برنامه از GitHub](https://rimbra.app/docs/github)
- [اتصال PostgreSQL](https://rimbra.app/docs/connections)
- [استقرار Express](https://rimbra.app/deploy/express)
- [پلن‌ها و محدودیت‌ها](https://rimbra.app/pricing)

مراحل:
1. در Rimbra وارد حساب شوید و در Hosting → Databases یک پایگاه داده PostgreSQL بسازید.
2. از New → Application، مخزن `pouya125/abbasi-ai-academy` و شاخه `main` را انتخاب کنید. اگر لازم بود برنامه GitHub Rimbra را فقط به همین مخزن دسترسی دهید.
3. در Settings → Build & runtime، مسیر ریشه برنامه را `management-system/server` تنظیم کنید تا Dockerfile و package.json همین پوشه استفاده شوند.
4. در پایگاه داده، بخش Used by را باز کنید و برنامه API را متصل کنید تا `DATABASE_URL` خودکار به برنامه تزریق شود.
5. این متغیرها را در Variables برنامه تنظیم کنید:
   - `ADMIN_NAME`: نام نمایشی مدیر
   - `ADMIN_EMAIL`: ایمیل ورود مدیر
   - `ADMIN_PASSWORD`: رمز یکتای حداقل ۱۴ نویسه
   - `SESSION_SECRET`: رشته تصادفی محرمانه حداقل ۳۲ نویسه
   - `FRONTEND_ORIGIN`: دقیقاً `https://pouya125.github.io`
   - `COOKIE_SECURE`: `true`
   - `COOKIE_SAMESITE`: `none`
6. Deploy را اجرا کنید. Dockerfile ابتدا ساختار دیتابیس را آماده می‌کند و سپس API بالا می‌آید؛ مدیر و دوره‌های پیش‌فرض در اولین اجرا ساخته می‌شوند.
7. نشانی HTTPS برنامه را باز کنید و `/api/health` را به انتهای آن اضافه کنید. پاسخ سالم باید شامل `"status":"ok"` باشد.
8. نشانی پایه API را در صفحه ورود سامانه وارد کنید و با ایمیل و رمز مدیر وارد شوید.

**نکته پلن رایگان:** سهمیه‌های Rimbra محدود و قابل تغییرند. برای شروع آزمایشی مناسب است، اما پیش از ورود اطلاعات واقعی، محدودیت منابع، سیاست نگهداری داده و امکان پشتیبان‌گیری را بررسی کنید. رمزها و `DATABASE_URL` را هرگز در GitHub یا پیام عمومی قرار ندهید.

## اجرای محلی با Docker
نیازمند Docker و Docker Compose است. فایل `.env.example` را به `.env` کپی کنید و مقادیر `POSTGRES_PASSWORD`، `SESSION_SECRET`، `ADMIN_NAME`، `ADMIN_EMAIL`، `ADMIN_PASSWORD` و `FRONTEND_ORIGIN` را با مقادیر امن تکمیل کنید. سپس:
```bash
docker compose up --build -d
```
مدیر اولیه به‌صورت خودکار هنگام شروع API ایجاد می‌شود.

## مسیرهای API
- `GET /api/health`
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET/POST /api/students`
- `GET/POST /api/courses`
- `GET/POST /api/classes`
- `POST /api/attendance`, `GET /api/attendance/me`
- `GET/POST /api/payments`, `PATCH /api/payments/:id/verify`
- `GET /api/dashboard`

## نکات امنیتی و عملیاتی
- مخزن عمومی است؛ اطلاعات واقعی هنرجویان، شماره تماس‌ها، رمزها و فایل `.env` را commit نکنید.
- `FRONTEND_ORIGIN` باید فقط origin باشد، بدون مسیر و اسلش انتهایی.
- برای کوکی cross-site، HTTPS و `COOKIE_SECURE=true` و `COOKIE_SAMESITE=none` لازم است. برخی تنظیمات مرورگر ممکن است کوکی‌های third-party را مسدود کنند.
- قبل از استفاده واقعی، آزمون ورود/خروج، ماندگاری داده پس از restart، دسترسی نقش‌ها، بکاپ/بازیابی و رفتار مرورگر موبایل لازم است.
- برای استقرار پایدار، migrationهای نسخه‌بندی‌شده و پشتیبان‌گیری منظم تنظیم کنید؛ `prisma db push` برای bootstrap اولیه است.

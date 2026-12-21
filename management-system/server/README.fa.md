# راه‌اندازی بک‌اند سامانه آکادمی عباسی

این سرویس API با Node.js، Express و PostgreSQL ساخته شده است. نقش‌ها در پایگاه داده فقط `ADMIN` و `STUDENT` هستند.

## امکانات API
- ورود/خروج با کوکی HttpOnly و نشست امضاشده
- محدودسازی تلاش ورود، هش رمز عبور با bcrypt
- کنترل دسترسی نقش در سمت سرور
- مدیریت هنرجویان و دوره‌ها
- کلاس‌ها و حضور و غیاب
- ثبت پرداخت با وضعیت پیش‌فرض `PENDING`؛ تأیید فقط توسط مدیر
- داشبورد و ثبت رویدادهای مدیریتی
- PostgreSQL و migration با Prisma

## اجرای محلی با Docker
نیازمند Docker و Docker Compose و Node.js 20+ برای اجرای seed است.

1. در همین پوشه فایل `.env` بسازید و مقادیر `.env.example` را با اطلاعات محرمانه خود جایگزین کنید.
2. مقدارهای امن و یکتا برای رمز پایگاه داده و `SESSION_SECRET` تنظیم کنید. `SESSION_SECRET` حداقل ۳۲ نویسه تصادفی باشد.
3. مقدار `FRONTEND_ORIGIN` را برابر دامنه واقعی رابط کاربری قرار دهید.
4. در ترمینال:
   ```bash
   export POSTGRES_PASSWORD='یک-رمز-قوی-و-منحصر-به-فرد'
   export SESSION_SECRET='یک-کلید-تصادفی-حداقل-۳۲-نویسه-و-منحصر-به-فرد'
   docker compose up --build -d
   ```
5. برای ساخت مدیر اولیه، روی محیطی که به همین پایگاه داده دسترسی دارد:
   ```bash
   npm install
   npx prisma generate
   npx prisma migrate dev --name init
   npm run db:seed
   ```
   متغیرهای `ADMIN_EMAIL` و `ADMIN_PASSWORD` و `DATABASE_URL` باید در محیط اجرای seed تنظیم باشند. رمز مدیر حداقل ۱۴ نویسه و یکتا باشد.

## مسیرهای اصلی
- `GET /api/health`
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET/POST /api/students`
- `GET/POST /api/courses`
- `GET/POST /api/classes`
- `POST /api/attendance`, `GET /api/attendance/me`
- `GET/POST /api/payments`, `PATCH /api/payments/:id/verify`
- `GET /api/dashboard`

تمام درخواست‌های محافظت‌شده باید کوکی نشست معتبر داشته باشند. رابط وب باید درخواست‌ها را با `credentials: 'include'` ارسال کند.

## نکات پیش از بهره‌برداری
این مخزن عمومی است؛ فایل واقعی `.env`، رمزها، شماره تماس و اطلاعات هنرجویان را commit نکنید. TLS/HTTPS، دامنه و CORS دقیق، پشتیبان‌گیری و بازیابی پایگاه داده، آزمون امنیتی و پایش خطا باید در میزبان واقعی تنظیم شوند. کوکی امن برای HTTPS طراحی شده است.

**توجه:** این commit بک‌اند را به رابط کاربری فعلی متصل یا روی اینترنت مستقر نمی‌کند. برای عملیاتی‌شدن، باید سرور Node.js و PostgreSQL واقعی تهیه و تنظیم شوند و رابط کاربری نیز به API متصل شود.

# راه‌اندازی بک‌اند سامانه آکادمی عباسی

این سرویس API با Node.js، Express و PostgreSQL ساخته شده است. نقش‌ها در پایگاه داده فقط `ADMIN` و `STUDENT` هستند.

## امکانات
- ورود/خروج با کوکی HttpOnly، امضای HMAC و انقضای ۱۲ ساعته نشست
- هش رمز عبور با bcrypt و محدودسازی تلاش ورود
- کنترل دسترسی نقش در سمت سرور
- مدیریت هنرجویان، دوره‌ها، کلاس‌ها و حضور و غیاب
- ثبت پرداخت با وضعیت پیش‌فرض `PENDING`؛ تأیید فقط توسط مدیر
- داشبورد و ثبت رویدادهای مدیریتی
- PostgreSQL

## اجرای محلی با Docker
نیازمند Docker و Docker Compose است.

1. فایل `.env.example` را به `.env` کپی کنید و مقادیر را با اطلاعات محرمانه خود جایگزین کنید.
2. مقدارهای امن و یکتا برای رمز پایگاه داده و `SESSION_SECRET` تنظیم کنید. کلید نشست حداقل ۳۲ نویسه تصادفی باشد.
3. `FRONTEND_ORIGIN` را برابر دامنه رابط کاربری قرار دهید.
4. در ترمینال این پوشه اجرا کنید:
   ```bash
   export POSTGRES_PASSWORD='یک-رمز-قوی-و-منحصر-به-فرد'
   export SESSION_SECRET='یک-کلید-تصادفی-حداقل-۳۲-نویسه'
   docker compose up --build -d
   ```
5. مدیر اولیه را یک بار با Node.js 20+ و متغیرهای محیطی واقعی ایجاد کنید:
   ```bash
   npm install
   npx prisma generate
   npm run db:seed
   ```
   برای اجرای seed، متغیرهای `DATABASE_URL`، `ADMIN_EMAIL` و `ADMIN_PASSWORD` باید تنظیم باشند. رمز مدیر حداقل ۱۴ نویسه و یکتا باشد.

## مسیرهای API
- `GET /api/health`
- `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`
- `GET/POST /api/students`
- `GET/POST /api/courses`
- `GET/POST /api/classes`
- `POST /api/attendance`, `GET /api/attendance/me`
- `GET/POST /api/payments`, `PATCH /api/payments/:id/verify`
- `GET /api/dashboard`

رابط وب باید درخواست‌ها را با `credentials: 'include'` ارسال کند. HTTPS برای کوکی امن الزامی است.

## نکات پیش از بهره‌برداری
مخزن عمومی است؛ فایل واقعی `.env`، رمزها، شماره تماس و اطلاعات هنرجویان را commit نکنید. این نسخه از `prisma db push` برای ایجاد/همگام‌سازی ساختار اولیه دیتابیس استفاده می‌کند؛ برای استقرار پایدار باید migrationهای نسخه‌بندی‌شده، TLS، پشتیبان‌گیری و بازیابی، پایش و آزمون امنیتی تنظیم شوند.

**وضعیت فعلی:** این commit بک‌اند را به رابط کاربری فعلی متصل یا روی اینترنت مستقر نمی‌کند. برای عملیاتی‌شدن، سرور Node.js و PostgreSQL واقعی باید تهیه و تنظیم شوند و رابط کاربری نیز به API متصل شود.

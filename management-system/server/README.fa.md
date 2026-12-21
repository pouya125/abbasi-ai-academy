# راه‌اندازی بک‌اند سامانه آکادمی عباسی

این API با Node.js، Express و PostgreSQL ساخته شده است. نقش‌ها فقط `ADMIN` و `STUDENT` هستند.

## وضعیت فعلی
- رابط فارسی درخواست‌ها را با `credentials: include` به API می‌فرستد.
- API دارای ورود، خروج، کنترل نقش سمت سرور، هش رمز با bcrypt، کوکی نشست HttpOnly و ثبت رویدادهای مدیریتی است.
- مدیر اولیه و چهار دوره پیش‌فرض هنگام اولین شروع سرویس ساخته می‌شوند. نقش حساب موجود به‌صورت خودکار ارتقا داده نمی‌شود.
- پرداخت جدید با وضعیت `PENDING` ثبت می‌شود و فقط مدیر می‌تواند آن را تأیید یا رد کند.
- این کد هنوز روی میزبان خارجی و PostgreSQL عملیاتی مستقر و از نظر runtime آزمایش نشده است.

## مسیر پیشنهادی جایگزین: HostKB Cloud
به‌دلیل در دسترس نبودن میزبان قبلی، مستندات HostKB را به‌عنوان گزینه جایگزین بررسی کرده‌ایم. طبق مستندات رسمی، HostKB از استقرار Node.js/Express و Docker از GitHub و همچنین PostgreSQL رایگان با سهمیه اعلام‌شده ۱ گیگابایت پشتیبانی می‌کند. پلن رایگان پایگاه داده پشتیبان‌گیری خودکار مدیریتی ندارد؛ بنابراین پیش از استفاده واقعی باید بکاپ مستقل تنظیم شود.

لینک‌ها:
- [وب‌سایت HostKB](https://hostkb.com/)
- [ثبت‌نام](https://hostkb.com/auth/signup)
- [راهنمای استقرار Node.js](https://hostkb.com/docs/deploy-nodejs)
- [راهنمای استقرار از GitHub](https://hostkb.com/docs/deploy-github)
- [راهنمای PostgreSQL](https://hostkb.com/docs/free-postgresql)

مراحل استقرار:
1. ابتدا فقط بررسی کنید که وب‌سایت HostKB برای شما باز می‌شود یا خیر. اگر باز نشد، ثبت‌نام نکنید و اطلاع دهید تا گزینه دیگری بررسی شود.
2. در صورت دسترسی، با حساب خود ثبت‌نام کنید و یک Project بسازید.
3. از بخش Managed Databases یک پایگاه داده PostgreSQL بسازید. پس از ایجاد، اتصال داخلی دیتابیس را برای برنامه‌ای که روی HostKB اجرا می‌شود انتخاب کنید.
4. یک Application از نوع Git Repository بسازید و حساب GitHub را فقط به مخزن `pouya125/abbasi-ai-academy` متصل کنید.
5. شاخه `main` و مسیر برنامه `management-system/server` را انتخاب کنید. روش ساخت را Dockerfile قرار دهید.
6. متغیرهای محیطی زیر را در تنظیمات برنامه وارد کنید؛ مقادیر محرمانه را فقط داخل پنل میزبان وارد کنید:
   - `ADMIN_NAME`: نام نمایشی مدیر
   - `ADMIN_EMAIL`: ایمیل ورود مدیر
   - `ADMIN_PASSWORD`: رمز یکتای حداقل ۱۴ نویسه
   - `SESSION_SECRET`: رشته تصادفی محرمانه حداقل ۳۲ نویسه
   - `DATABASE_URL`: رشته اتصال داخلی PostgreSQL که HostKB ارائه می‌کند
   - `FRONTEND_ORIGIN`: دقیقاً `https://pouya125.github.io`
   - `COOKIE_SECURE`: `true`
   - `COOKIE_SAMESITE`: `none`
7. Build and Deploy را اجرا کنید. Dockerfile ابتدا ساختار دیتابیس را آماده می‌کند و سپس API را اجرا می‌کند؛ مدیر و دوره‌های پیش‌فرض در اولین اجرا ساخته می‌شوند.
8. پس از استقرار، نشانی HTTPS برنامه را باز کنید و `/api/health` را به انتهای آن اضافه کنید. فقط اگر پاسخ سلامت، اتصال دیتابیس را نیز تأیید کرد، نشانی پایه API را در صفحه ورود سامانه وارد کنید.
9. ابتدا با داده آزمایشی ورود، ثبت هنرجو و ماندگاری اطلاعات پس از restart را بررسی کنید. تا پیش از موفقیت این آزمون‌ها اطلاعات واقعی هنرجویان را وارد نکنید.

**محدودیت مهم:** در پلن رایگان PostgreSQL در HostKB، طبق مستندات فعلی، بکاپ و بازیابی خودکارِ مدیریت‌شده ارائه نمی‌شود. اطلاعات واقعی آکادمی را تا زمان تنظیم و آزمون بکاپ مستقل وارد نکنید. دسترسی‌پذیری HostKB از شبکه شما هنوز تأیید نشده است و این مستندات به معنی استقرار موفق برنامه نیست.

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

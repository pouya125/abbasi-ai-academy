require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { rateLimit } = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { z } = require('zod');
const prisma = require('./db');
const { requireAuth, requireRole, setSessionCookie, audit } = require('./middleware');

const app = express();
app.set('trust proxy', 1);
app.set('json replacer', (_key, value) => typeof value === 'bigint' ? value.toString() : value);
const port = Number(process.env.PORT || 8080);
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
app.use(helmet());
const allowedOrigins = new Set([
  'https://pouya125.github.io',
  ...(process.env.FRONTEND_ORIGIN || '').split(',').map(x => x.trim().replace(/\/$/, '')).filter(Boolean)
]);
app.use(cors({
  origin: (origin, callback) => {
    const normalizedOrigin = (origin || '').replace(/\/$/, '');
    if (!origin || allowedOrigins.has(normalizedOrigin)) return callback(null, true);
    console.warn('Blocked CORS origin:', origin);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET','POST','PUT','PATCH','DELETE','OPTIONS'],
  allowedHeaders: ['Content-Type','Authorization'],
  optionsSuccessStatus: 204,
  maxAge: 86400
}));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false }));
const asyncRoute = fn => (req,res,next) => Promise.resolve(fn(req,res,next)).catch(next);
const fail = (res, error, status=400) => res.status(status).json({ error });
async function syncInstallments(studentId) {
  const finance=await prisma.studentFinance.findUnique({where:{studentId},include:{installments:{orderBy:{sequence:'asc'}}}});
  if(!finance)return;
  const aggregate=await prisma.payment.aggregate({where:{studentId,status:'VERIFIED'},_sum:{amount:true}});
  let remaining=aggregate._sum.amount||0n,blocked=false;
  for(const installment of finance.installments){
    const paid=!blocked&&remaining>=installment.amount;
    if(paid)remaining-=installment.amount;else blocked=true;
    if((installment.status==='PAID')!==paid){
      await prisma.installment.update({where:{id:installment.id},data:{status:paid?'PAID':'PENDING',paidAt:paid?new Date():null}});
    }
  }
}

const safeUser = u => ({ id:u.id, fullName:u.fullName, email:u.email, phone:u.phone, role:u.role, active:u.active });
const idParam = z.object({ id:z.string().min(1) });
const courseInput = z.object({ title:z.string().trim().min(2).max(120), description:z.string().max(2000).optional(), fee:z.coerce.number().int().min(0).max(100000000000).default(0) });
app.get('/api/health', asyncRoute(async (req,res)=>{ await prisma.$queryRaw`SELECT 1`; res.json({status:'ok',database:'connected',service:'abbasi-academy-api'}); }));

app.post('/api/auth/login', asyncRoute(async(req,res)=>{
  const body=z.object({email:z.string().email(),password:z.string().min(8).max(200)}).safeParse(req.body);
  if(!body.success) return fail(res,'ایمیل یا رمز عبور نامعتبر است.');
  const user=await prisma.user.findUnique({where:{email:body.data.email.toLowerCase()}});
  if(!user || !user.active || user.deletedAt || !(await bcrypt.compare(body.data.password,user.passwordHash))) return fail(res,'ایمیل یا رمز عبور صحیح نیست.',401);
  const sessionToken=setSessionCookie(res,user.id);
  await audit(user.id,'AUTH_LOGIN','User',null);
  res.json({user:safeUser(user),sessionToken});
}));
app.post('/api/auth/logout', (req,res)=>{res.clearCookie('academy_session',{httpOnly:true,secure:process.env.COOKIE_SECURE!=='false',sameSite:process.env.COOKIE_SAMESITE||'none',path:'/'});res.json({ok:true});});
app.get('/api/auth/me',requireAuth,(req,res)=>res.json({user:safeUser(req.user)}));
app.post('/api/auth/change-password',requireAuth,asyncRoute(async(req,res)=>{
  const p=z.object({currentPassword:z.string().min(8).max(200),newPassword:z.string().min(12).max(200)}).safeParse(req.body);
  if(!p.success)return fail(res,'رمز فعلی یا رمز جدید معتبر نیست؛ رمز جدید باید حداقل ۱۲ نویسه باشد.');
  const user=await prisma.user.findUnique({where:{id:req.user.id}});
  if(!user || !(await bcrypt.compare(p.data.currentPassword,user.passwordHash)))return fail(res,'رمز عبور فعلی صحیح نیست.',401);
  if(p.data.currentPassword===p.data.newPassword)return fail(res,'رمز جدید باید با رمز فعلی متفاوت باشد.');
  const passwordHash=await bcrypt.hash(p.data.newPassword,12);
  await prisma.user.update({where:{id:user.id},data:{passwordHash}});
  await audit(user.id,'AUTH_PASSWORD_CHANGE','User',null);
  res.clearCookie('academy_session',{httpOnly:true,secure:process.env.COOKIE_SECURE!=='false',sameSite:process.env.COOKIE_SAMESITE||'none',path:'/'});
  res.json({ok:true,message:'رمز عبور تغییر کرد؛ برای ادامه دوباره وارد شوید.'});
}));


app.post('/api/registration-requests',asyncRoute(async(req,res)=>{
  const p=z.object({fullName:z.string().trim().min(2).max(120),email:z.string().email(),phone:z.string().max(30).optional(),courseId:z.string().max(120).optional(),courseTitle:z.string().max(160).optional(),note:z.string().max(1000).optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات ثبت‌نام معتبر نیست.');
  const existing=await prisma.registrationRequest.findFirst({where:{email:p.data.email.toLowerCase(),status:'PENDING'}});
  if(existing)return res.status(409).json({error:'یک درخواست در انتظار بررسی برای این ایمیل وجود دارد.'});
  const request=await prisma.registrationRequest.create({data:{...p.data,email:p.data.email.toLowerCase()}});
  res.status(201).json({request:{id:request.id,status:request.status,createdAt:request.createdAt}});
}));

app.get('/api/registration-requests',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const status=String(req.query.status||'PENDING');
  const where=['PENDING','APPROVED','REJECTED'].includes(status)?{status}:{};
  const requests=await prisma.registrationRequest.findMany({where,orderBy:{createdAt:'desc'}});
  res.json({requests});
}));

app.patch('/api/registration-requests/:id/decision',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({decision:z.enum(['APPROVED','REJECTED']),courseId:z.string().optional(),courseTitle:z.string().optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'تصمیم ثبت‌نام معتبر نیست.');
  const request=await prisma.registrationRequest.findUnique({where:{id:req.params.id}});
  if(!request)return fail(res,'درخواست ثبت‌نام پیدا نشد.',404);
  if(request.status!=='PENDING')return fail(res,'این درخواست قبلاً بررسی شده است.',409);
  if(p.data.decision==='REJECTED'){
    const updated=await prisma.registrationRequest.update({where:{id:request.id},data:{status:'REJECTED',reviewedAt:new Date(),reviewerId:req.user.id}});
    await audit(req.user.id,'REGISTRATION_REJECT',updated.id,null);
    return res.json({request:updated});
  }
  const tempPassword=crypto.randomBytes(9).toString('base64url');
  const passwordHash=await bcrypt.hash(tempPassword,12);
  const email=request.email.toLowerCase();
  const already=await prisma.user.findUnique({where:{email}});
  if(already)return fail(res,'برای این ایمیل حساب کاربری وجود دارد.',409);
  const requestedCourseId=p.data.courseId||request.courseId;
  const requestedCourseTitle=p.data.courseTitle||request.courseTitle;
  const student=await prisma.$transaction(async tx=>{
    let resolvedCourseId=null;
    let resolvedCourseTitle=requestedCourseTitle||null;
    if(requestedCourseId){
      const byId=await tx.course.findUnique({where:{id:requestedCourseId},select:{id:true,title:true}});
      if(byId){resolvedCourseId=byId.id;resolvedCourseTitle=resolvedCourseTitle||byId.title}
    }
    if(!resolvedCourseId&&requestedCourseTitle){
      const byTitle=await tx.course.findFirst({where:{title:requestedCourseTitle},select:{id:true,title:true}});
      if(byTitle){resolvedCourseId=byTitle.id;resolvedCourseTitle=byTitle.title}
    }
    const created=await tx.user.create({data:{fullName:request.fullName,email,phone:request.phone,passwordHash,role:'STUDENT'}});
    if(resolvedCourseId)await tx.enrollment.create({data:{userId:created.id,courseId:resolvedCourseId}});
    await tx.registrationRequest.update({where:{id:request.id},data:{status:'APPROVED',reviewedAt:new Date(),reviewerId:req.user.id,courseId:resolvedCourseId,courseTitle:resolvedCourseTitle}});
    return created;
  });
  await audit(req.user.id,'REGISTRATION_APPROVE',request.id,{studentId:student.id});
  res.json({request:{id:request.id,status:'APPROVED'},student:safeUser(student),temporaryPassword:tempPassword});
}));

app.get('/api/students',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const includeDeleted=req.query.includeDeleted==='true';
  const rows=await prisma.user.findMany({where:{role:'STUDENT',deletedAt:includeDeleted?{not:null}:null},orderBy:{createdAt:'desc'},select:{id:true,fullName:true,email:true,phone:true,active:true,deletedAt:true,createdAt:true,enrollments:{include:{course:{select:{id:true,title:true,fee:true}}}}}});
  res.json({students:rows});
}));
app.post('/api/students',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({fullName:z.string().trim().min(2).max(120),email:z.string().email(),phone:z.string().max(30).optional(),password:z.string().min(10).max(200),courseId:z.string().optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات هنرجو معتبر نیست.');
  const passwordHash=await bcrypt.hash(p.data.password,12);
  const student=await prisma.user.create({data:{fullName:p.data.fullName,email:p.data.email.toLowerCase(),phone:p.data.phone,passwordHash,role:'STUDENT'}});
  if(p.data.courseId) await prisma.enrollment.create({data:{userId:student.id,courseId:p.data.courseId}});
  await audit(req.user.id,'STUDENT_CREATE',student.id,null);
  res.status(201).json({student:safeUser(student)});
}));
app.patch('/api/students/:id',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({fullName:z.string().trim().min(2).max(120),email:z.string().email(),phone:z.string().max(30).optional(),password:z.string().min(10).max(200).optional(),courseId:z.string().optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات هنرجو معتبر نیست.');
  const current=await prisma.user.findFirst({where:{id:req.params.id,role:'STUDENT',deletedAt:null}});
  if(!current)return fail(res,'هنرجو پیدا نشد.',404);
  const data={fullName:p.data.fullName,email:p.data.email.toLowerCase(),phone:p.data.phone};
  if(p.data.password)data.passwordHash=await bcrypt.hash(p.data.password,12);
  const student=await prisma.$transaction(async tx=>{
    const updated=await tx.user.update({where:{id:current.id},data});
    if(p.data.courseId)await tx.enrollment.upsert({where:{userId_courseId:{userId:updated.id,courseId:p.data.courseId}},create:{userId:updated.id,courseId:p.data.courseId},update:{}});
    return updated;
  });
  await audit(req.user.id,'STUDENT_UPDATE',student.id,null);
  res.json({student:safeUser(student)});
}));

app.delete('/api/students/:id',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const student=await prisma.user.findFirst({where:{id:req.params.id,role:'STUDENT',deletedAt:null}});
  if(!student)return fail(res,'هنرجوی فعال در فهرست پیدا نشد.',404);
  const archived=await prisma.user.update({where:{id:student.id},data:{active:false,deletedAt:new Date()}});
  await audit(req.user.id,'STUDENT_ARCHIVE',archived.id,{fullName:archived.fullName});
  res.json({ok:true,student:safeUser(archived)});
}));
app.patch('/api/students/:id/restore',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const student=await prisma.user.findFirst({where:{id:req.params.id,role:'STUDENT',deletedAt:{not:null}}});
  if(!student)return fail(res,'هنرجوی بایگانی‌شده پیدا نشد.',404);
  const restored=await prisma.user.update({where:{id:student.id},data:{deletedAt:null,active:false}});
  await audit(req.user.id,'STUDENT_RESTORE',restored.id,null);
  res.json({ok:true,student:safeUser(restored)});
}));
app.patch('/api/students/:id/status',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({active:z.boolean()}).safeParse(req.body);if(!p.success)return fail(res,'وضعیت نامعتبر است.');
  const current=await prisma.user.findFirst({where:{id:req.params.id,role:'STUDENT',deletedAt:null}});if(!current)return fail(res,'هنرجو پیدا نشد یا در بایگانی است.',404);
  const student=await prisma.user.update({where:{id:current.id},data:{active:p.data.active}});
  await audit(req.user.id,'STUDENT_STATUS',student.id,{active:p.data.active});res.json({student:safeUser(student)});
}));
app.get('/api/courses',requireAuth,asyncRoute(async(req,res)=>{
  const includeDeleted=req.user.role==='ADMIN'&&req.query.includeDeleted==='true';
  const courses=await prisma.course.findMany({where:req.user.role==='ADMIN'?{deletedAt:includeDeleted?{not:null}:null}:{active:true,deletedAt:null,enrollments:{some:{userId:req.user.id}}},orderBy:{createdAt:'desc'}});
  res.json({courses});
}));
app.post('/api/courses',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=courseInput.safeParse(req.body);if(!p.success)return fail(res,'اطلاعات دوره معتبر نیست.');
  const course=await prisma.course.create({data:{...p.data,fee:BigInt(p.data.fee)}});
  await audit(req.user.id,'COURSE_CREATE',course.id,null);res.status(201).json({course:{...course,fee:course.fee.toString()}});
}));
app.put('/api/courses/:id',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=courseInput.safeParse(req.body);if(!p.success)return fail(res,'اطلاعات دوره معتبر نیست.');
  const current=await prisma.course.findFirst({where:{id:req.params.id,deletedAt:null}});if(!current)return fail(res,'دوره پیدا نشد یا در بایگانی است.',404);
  const course=await prisma.course.update({where:{id:current.id},data:{...p.data,fee:BigInt(p.data.fee)}});
  await audit(req.user.id,'COURSE_UPDATE',course.id,{title:course.title,fee:String(course.fee)});
  res.json({course:{...course,fee:course.fee.toString()}});
}));
app.patch('/api/courses/:id/status',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({active:z.boolean()}).safeParse(req.body);if(!p.success)return fail(res,'وضعیت دوره معتبر نیست.');
  const current=await prisma.course.findFirst({where:{id:req.params.id,deletedAt:null}});if(!current)return fail(res,'دوره پیدا نشد یا در بایگانی است.',404);
  const course=await prisma.course.update({where:{id:current.id},data:{active:p.data.active}});
  await audit(req.user.id,'COURSE_STATUS',course.id,{active:course.active});
  res.json({course:{...course,fee:course.fee.toString()}});
}));

app.delete('/api/courses/:id',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const current=await prisma.course.findFirst({where:{id:req.params.id,deletedAt:null}});
  if(!current)return fail(res,'دوره در فهرست اصلی پیدا نشد.',404);
  const archived=await prisma.course.update({where:{id:current.id},data:{active:false,deletedAt:new Date()}});
  await audit(req.user.id,'COURSE_ARCHIVE',archived.id,{title:archived.title});
  res.json({ok:true,course:{...archived,fee:String(archived.fee)}});
}));
app.patch('/api/courses/:id/restore',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const current=await prisma.course.findFirst({where:{id:req.params.id,deletedAt:{not:null}}});
  if(!current)return fail(res,'دوره بایگانی‌شده پیدا نشد.',404);
  const restored=await prisma.course.update({where:{id:current.id},data:{deletedAt:null,active:false}});
  await audit(req.user.id,'COURSE_RESTORE',restored.id,null);
  res.json({course:{...restored,fee:String(restored.fee)}});
}));

app.get('/api/classes',requireAuth,asyncRoute(async(req,res)=>{
  const where=req.user.role==='ADMIN'?{}:{course:{enrollments:{some:{userId:req.user.id}}}};
  res.json({classes:await prisma.classSession.findMany({where,include:{course:{select:{title:true}}},orderBy:{createdAt:'desc'}})});
}));
app.post('/api/classes',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({title:z.string().min(2).max(120),weekday:z.string().min(2).max(20),startTime:z.string().min(4).max(20),endTime:z.string().max(20).optional(),courseId:z.string().optional(),meetingUrl:z.string().url().optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات کلاس معتبر نیست.');
  const item=await prisma.classSession.create({data:p.data});await audit(req.user.id,'CLASS_CREATE',item.id,null);res.status(201).json({class:item});
}));
app.post('/api/attendance',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({studentId:z.string(),classId:z.string(),date:z.coerce.date(),status:z.enum(['PRESENT','ABSENT','LATE']),note:z.string().max(500).optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات حضور و غیاب معتبر نیست.');
  const item=await prisma.attendance.upsert({where:{studentId_classId_date:{studentId:p.data.studentId,classId:p.data.classId,date:p.data.date}},create:p.data,update:{status:p.data.status,note:p.data.note}});
  await audit(req.user.id,'ATTENDANCE_SET',item.id,{status:item.status});res.status(201).json({attendance:item});
}));
app.get('/api/attendance/me',requireAuth,asyncRoute(async(req,res)=>{
  const where=req.user.role==='ADMIN'?{}:{studentId:req.user.id};
  res.json({attendance:await prisma.attendance.findMany({where,include:{class:{select:{title:true}}},orderBy:{date:'desc'}})});
}));
app.post('/api/payments',requireAuth,asyncRoute(async(req,res)=>{
  const p=z.object({studentId:z.string().optional(),amount:z.coerce.number().int().positive().max(100000000000),description:z.string().max(500).optional(),reference:z.string().max(120).optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات پرداخت معتبر نیست.');
  const studentId=req.user.role==='ADMIN'?p.data.studentId:req.user.id;
  if(!studentId)return fail(res,'هنرجو مشخص نشده است.');
  const payment=await prisma.payment.create({data:{studentId,amount:BigInt(p.data.amount),description:p.data.description,reference:p.data.reference,status:'PENDING'}});
  await audit(req.user.id,'PAYMENT_CREATE',payment.id,null);res.status(201).json({payment:{...payment,amount:payment.amount.toString()}});
}));
app.get('/api/payments',requireAuth,asyncRoute(async(req,res)=>{
  const rows=await prisma.payment.findMany({where:req.user.role==='ADMIN'?{}:{studentId:req.user.id},include:{student:{select:{fullName:true}}},orderBy:{createdAt:'desc'}});
  res.json({payments:rows.map(p=>({...p,amount:p.amount.toString()}))});
}));
app.patch('/api/payments/:id/verify',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({status:z.enum(['VERIFIED','REJECTED'])}).safeParse(req.body);if(!p.success)return fail(res,'وضعیت پرداخت نامعتبر است.');
  const payment=await prisma.payment.update({where:{id:req.params.id},data:{status:p.data.status,verifiedAt:p.data.status==='VERIFIED'?new Date():null}});
  await syncInstallments(payment.studentId);
  await audit(req.user.id,'PAYMENT_REVIEW',payment.id,{status:p.data.status});res.json({payment:{...payment,amount:payment.amount.toString()}});
}));

// Assignments: students can see only global or enrolled-course assignments.
app.get('/api/assignments',requireAuth,asyncRoute(async(req,res)=>{
  const where=req.user.role==='ADMIN'?{}:{OR:[{courseId:null},{course:{enrollments:{some:{userId:req.user.id}}}}]};
  const assignments=await prisma.assignment.findMany({where,include:{course:{select:{id:true,title:true}},submissions:req.user.role==='ADMIN'?{include:{student:{select:{id:true,fullName:true,email:true}}}}:{where:{studentId:req.user.id}}},orderBy:{createdAt:'desc'}});
  res.json({assignments});
}));
app.post('/api/assignments',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({title:z.string().trim().min(2).max(160),description:z.string().max(4000).optional(),dueAt:z.coerce.date().optional(),courseId:z.string().min(1).optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات تکلیف معتبر نیست.');
  const item=await prisma.assignment.create({data:p.data,include:{course:{select:{id:true,title:true}}}});
  await audit(req.user.id,'ASSIGNMENT_CREATE',item.id,null);res.status(201).json({assignment:item});
}));
app.post('/api/assignments/:id/submissions',requireAuth,requireRole('STUDENT'),asyncRoute(async(req,res)=>{
  const p=z.object({content:z.string().trim().min(1).max(10000),fileUrl:z.string().url().optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'متن یا پیوند ارسالی معتبر نیست.');
  const assignment=await prisma.assignment.findFirst({where:{id:req.params.id,OR:[{courseId:null},{course:{enrollments:{some:{userId:req.user.id}}}}]}});
  if(!assignment)return fail(res,'تکلیف پیدا نشد یا به دوره شما تعلق ندارد.',404);
  const submission=await prisma.submission.upsert({where:{assignmentId_studentId:{assignmentId:assignment.id,studentId:req.user.id}},create:{assignmentId:assignment.id,studentId:req.user.id,...p.data},update:{...p.data,submittedAt:new Date(),grade:null,feedback:null}});
  await audit(req.user.id,'ASSIGNMENT_SUBMIT',submission.id,null);res.status(201).json({submission});
}));
app.patch('/api/submissions/:id/grade',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({grade:z.coerce.number().min(0).max(100),feedback:z.string().max(2000).optional()}).safeParse(req.body);
  if(!p.success)return fail(res,'نمره باید بین صفر تا صد باشد.');
  const submission=await prisma.submission.update({where:{id:req.params.id},data:{grade:p.data.grade,feedback:p.data.feedback}});
  await audit(req.user.id,'SUBMISSION_GRADE',submission.id,{grade:p.data.grade});res.json({submission});
}));

// Professional certificates: controlled issuance, private student access and public authenticity check.
const certificateSelect={id:true,serial:true,courseTitle:true,credential:true,template:true,issuedAt:true,status:true,revokedAt:true,revokedNote:true,student:{select:{fullName:true}},course:{select:{title:true}}};
app.get('/api/certificates',requireAuth,asyncRoute(async(req,res)=>{
  const where=req.user.role==='ADMIN'?{}:{studentId:req.user.id};
  const certificates=await prisma.certificate.findMany({where,select:certificateSelect,orderBy:{issuedAt:'desc'}});
  res.json({certificates});
}));
app.post('/api/certificates',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({studentId:z.string().min(1),courseId:z.string().min(1),credential:z.string().trim().min(10).max(1200),template:z.enum(['AI_TOOLS','PROMPT_ENGINEERING','AI_AGENTS'])}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات گواهینامه کامل یا معتبر نیست.');
  const [student,course]=await Promise.all([
    prisma.user.findFirst({where:{id:p.data.studentId,role:'STUDENT'},select:{id:true,fullName:true}}),
    prisma.course.findUnique({where:{id:p.data.courseId},select:{id:true,title:true}})
  ]);
  if(!student||!course)return fail(res,'هنرجو یا دوره پیدا نشد.',404);
  const year=new Intl.DateTimeFormat('en',{timeZone:'Asia/Tehran',year:'numeric'}).format(new Date());
  let certificate;
  for(let attempt=0;attempt<3;attempt++){
    const serial='AIA-'+year+'-'+crypto.randomBytes(5).toString('hex').toUpperCase();
    try{certificate=await prisma.certificate.create({data:{serial,studentId:student.id,courseId:course.id,courseTitle:course.title,credential:p.data.credential,template:p.data.template,issuerId:req.user.id},select:certificateSelect});break;}
    catch(e){if(e.code!=='P2002'||attempt===2)throw e;}
  }
  await audit(req.user.id,'CERTIFICATE_ISSUE',certificate.id,{serial:certificate.serial,studentId:student.id,courseId:course.id,template:p.data.template});
  res.status(201).json({certificate});
}));
app.patch('/api/certificates/:id/revoke',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({note:z.string().trim().min(5).max(500)}).safeParse(req.body);
  if(!p.success)return fail(res,'دلیل ابطال باید حداقل ۵ نویسه باشد.');
  const current=await prisma.certificate.findUnique({where:{id:req.params.id}});
  if(!current)return fail(res,'گواهینامه پیدا نشد.',404);
  if(current.status==='REVOKED')return fail(res,'این گواهینامه قبلاً باطل شده است.',409);
  const certificate=await prisma.certificate.update({where:{id:current.id},data:{status:'REVOKED',revokedAt:new Date(),revokedNote:p.data.note},select:certificateSelect});
  await audit(req.user.id,'CERTIFICATE_REVOKE',certificate.id,{serial:certificate.serial,note:p.data.note});
  res.json({certificate});
}));
app.get('/api/certificates/qr',rateLimit({windowMs:15*60*1000,limit:60,standardHeaders:true,legacyHeaders:false}),asyncRoute(async(req,res)=>{
  const raw=String(req.query.data||'');
  let target;
  try{target=new URL(raw);}catch{return fail(res,'نشانی اعتبارسنجی نامعتبر است.');}
  const allowed=allowedOrigins.some(origin=>{try{return new URL(origin).origin===target.origin;}catch{return false;}});
  if(!allowed||!target.pathname.endsWith('/verify.html')||target.searchParams.get('serial')===null||target.searchParams.get('api')===null)return fail(res,'نشانی اعتبارسنجی مجاز نیست.',403);
  const png=await QRCode.toBuffer(target.toString(),{type:'png',width:420,margin:2,errorCorrectionLevel:'H'});
  res.set({'Content-Type':'image/png','Cache-Control':'public, max-age=3600','X-Content-Type-Options':'nosniff'});
  res.send(png);
}));
app.get('/api/certificates/verify/:serial',rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false}),asyncRoute(async(req,res)=>{
  const serial=String(req.params.serial||'').trim().toUpperCase();
  if(!/^AIA-\d{4}-[A-F0-9]{10}$/.test(serial))return fail(res,'شماره گواهینامه معتبر نیست.',400);
  const c=await prisma.certificate.findUnique({where:{serial},select:{serial:true,courseTitle:true,issuedAt:true,status:true,revokedAt:true,student:{select:{fullName:true}}}});
  if(!c)return res.status(404).json({valid:false,message:'گواهینامه‌ای با این شماره پیدا نشد.'});
  res.json({valid:c.status==='ACTIVE',serial:c.serial,studentName:c.student.fullName,courseTitle:c.courseTitle,issuedAt:c.issuedAt,status:c.status,revokedAt:c.revokedAt,message:c.status==='ACTIVE'?'گواهینامه معتبر و فعال است.':'این گواهینامه باطل شده است.'});
}));

// Announcements: admins publish academy-wide or course-specific notices.
app.get('/api/announcements',requireAuth,asyncRoute(async(req,res)=>{
  const where=req.user.role==='ADMIN'?{}:{published:true,OR:[{courseId:null},{course:{enrollments:{some:{userId:req.user.id}}}}]};
  const announcements=await prisma.announcement.findMany({where,include:{course:{select:{id:true,title:true}}},orderBy:{createdAt:'desc'}});
  res.json({announcements});
}));
app.post('/api/announcements',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({title:z.string().trim().min(2).max(160),body:z.string().trim().min(2).max(5000),courseId:z.string().min(1).optional(),published:z.boolean().default(true)}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات اطلاعیه معتبر نیست.');
  const item=await prisma.announcement.create({data:p.data,include:{course:{select:{id:true,title:true}}}});
  await audit(req.user.id,'ANNOUNCEMENT_CREATE',item.id,{published:item.published});
  res.status(201).json({announcement:item});
}));
app.patch('/api/announcements/:id/publish',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({published:z.boolean()}).safeParse(req.body);if(!p.success)return fail(res,'وضعیت انتشار معتبر نیست.');
  const item=await prisma.announcement.update({where:{id:req.params.id},data:{published:p.data.published}});
  await audit(req.user.id,'ANNOUNCEMENT_PUBLISH',item.id,{published:item.published});res.json({announcement:item});
}));

// Manager-only reporting API. Dates are inclusive calendar days in UTC.
app.get('/api/reports',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const query=z.object({from:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),to:z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()}).safeParse(req.query);
  if(!query.success)return fail(res,'بازه تاریخ نامعتبر است.');
  const today=new Date();const toText=query.data.to||today.toISOString().slice(0,10);
  const fromText=query.data.from||new Date(Date.now()-29*86400000).toISOString().slice(0,10);
  const from=new Date(fromText+'T00:00:00.000Z');const toStart=new Date(toText+'T00:00:00.000Z');
  if(Number.isNaN(from.getTime())||Number.isNaN(toStart.getTime())||from.toISOString().slice(0,10)!==fromText||toStart.toISOString().slice(0,10)!==toText||toStart<from)return fail(res,'تاریخ شروع و پایان را بررسی کنید.');
  if((toStart-from)/86400000>365)return fail(res,'حداکثر بازه گزارش ۳۶۶ روز است.');
  const to=new Date(toStart.getTime()+86400000);
  const [students,courses,attendance,payments,attendanceRows,paymentRows]=await Promise.all([
    prisma.user.findMany({where:{role:'STUDENT'},select:{id:true,fullName:true,email:true,phone:true,active:true,createdAt:true,enrollments:{include:{course:{select:{title:true}}}}},orderBy:{createdAt:'desc'}}),
    prisma.course.findMany({select:{id:true,title:true,active:true,fee:true},orderBy:{title:'asc'}}),
    prisma.attendance.groupBy({by:['status'],where:{date:{gte:from,lt:to}},_count:{_all:true}}),
    prisma.payment.groupBy({by:['status'],where:{createdAt:{gte:from,lt:to}},_count:{_all:true},_sum:{amount:true}}),
    prisma.attendance.findMany({where:{date:{gte:from,lt:to}},include:{student:{select:{fullName:true,email:true}},class:{select:{title:true}}},orderBy:{date:'desc'}}),
    prisma.payment.findMany({where:{createdAt:{gte:from,lt:to}},include:{student:{select:{fullName:true,email:true}}},orderBy:{createdAt:'desc'}})
  ]);
  const attendanceSummary={PRESENT:0,ABSENT:0,LATE:0};
  for(const row of attendance)attendanceSummary[row.status]=row._count._all;
  const paymentSummary={PENDING:{count:0,amount:'0'},VERIFIED:{count:0,amount:'0'},REJECTED:{count:0,amount:'0'}};
  for(const row of payments)paymentSummary[row.status]={count:row._count._all,amount:String(row._sum.amount||0)};
  res.json({period:{from:fromText,to:toText},totals:{students:students.length,activeStudents:students.filter(x=>x.active).length,inactiveStudents:students.filter(x=>!x.active).length,courses:courses.length,activeCourses:courses.filter(x=>x.active).length,attendance:attendanceSummary,payments:paymentSummary},students:students.map(x=>({...x,enrollments:x.enrollments.map(e=>e.course.title)})),courses:courses.map(x=>({...x,fee:String(x.fee)})),attendanceRows:attendanceRows.map(x=>({student:x.student.fullName,email:x.student.email,className:x.class.title,date:x.date,status:x.status,note:x.note||''})),paymentRows:paymentRows.map(x=>({student:x.student.fullName,email:x.student.email,amount:String(x.amount),description:x.description||'',reference:x.reference||'',status:x.status,createdAt:x.createdAt,verifiedAt:x.verifiedAt}))});
}));

 // Student-level academic and estimated financial statements (manager only).
// Manager-managed student finance terms and installment schedule.
app.put('/api/students/:id/finance',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({
    grossFee:z.coerce.number().int().min(0).max(100000000000),
    discountAmount:z.coerce.number().int().min(0).max(100000000000).default(0),
    installmentCount:z.coerce.number().int().min(1).max(24).default(1),
    firstDueDate:z.string().regex(/^\\d{4}-\\d{2}-\\d{2}$/),
    notes:z.string().max(1000).optional()
  }).safeParse(req.body);
  if(!p.success)return fail(res,'شرایط مالی یا تاریخ اولین قسط معتبر نیست.');
  if(p.data.discountAmount>p.data.grossFee)return fail(res,'تخفیف نمی‌تواند از مبلغ شهریه بیشتر باشد.');
  const student=await prisma.user.findFirst({where:{id:req.params.id,role:'STUDENT'},select:{id:true}});
  if(!student)return fail(res,'هنرجو پیدا نشد.',404);
  const due=new Date(p.data.firstDueDate+'T00:00:00.000Z');
  if(Number.isNaN(due.getTime())||due.toISOString().slice(0,10)!==p.data.firstDueDate)return fail(res,'تاریخ اولین قسط معتبر نیست.');
  const existing=await prisma.studentFinance.findUnique({where:{studentId:student.id},include:{installments:true}});
  if(existing?.installments.some(x=>x.status==='PAID'))return fail(res,'برای تغییر قرارداد، ابتدا وضعیت اقساط پرداخت‌شده باید توسط مدیر بررسی شود.');
  const finance=await prisma.$transaction(async tx=>{
    const item=await tx.studentFinance.upsert({
      where:{studentId:student.id},
      create:{studentId:student.id,grossFee:BigInt(p.data.grossFee),discountAmount:BigInt(p.data.discountAmount),installmentCount:p.data.installmentCount,notes:p.data.notes},
      update:{grossFee:BigInt(p.data.grossFee),discountAmount:BigInt(p.data.discountAmount),installmentCount:p.data.installmentCount,notes:p.data.notes}
    });
    await tx.installment.deleteMany({where:{financeId:item.id}});
    const net=BigInt(p.data.grossFee-p.data.discountAmount),count=BigInt(p.data.installmentCount);
    const base=net/count,remainder=net%count;
    const rows=Array.from({length:p.data.installmentCount},(_,i)=>({
      financeId:item.id,sequence:i+1,amount:base+(BigInt(i)<remainder?1n:0n),
      dueDate:new Date(due.getTime()+i*30*86400000)
    }));
    if(rows.length)await tx.installment.createMany({data:rows});
    return tx.studentFinance.findUnique({where:{id:item.id},include:{installments:{orderBy:{sequence:'asc'}}}});
  });
  await syncInstallments(student.id);
  await audit(req.user.id,'STUDENT_FINANCE_SET',student.id,{grossFee:String(finance.grossFee),discountAmount:String(finance.discountAmount),installmentCount:finance.installmentCount});
  res.json({finance:{...finance,grossFee:String(finance.grossFee),discountAmount:String(finance.discountAmount),installments:finance.installments.map(x=>({...x,amount:String(x.amount)}))}});
}));

app.get('/api/reports/students',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const rows=await prisma.user.findMany({
    where:{role:'STUDENT'},
    select:{
      id:true,fullName:true,email:true,active:true,
      enrollments:{include:{course:{select:{id:true,title:true,fee:true}}}},
      finance:{include:{installments:{orderBy:{sequence:'asc'}}}},
      attendance:{select:{status:true}},
      submissions:{select:{grade:true}}
    },
    orderBy:{fullName:'asc'}
  });
  const verified=await prisma.payment.groupBy({by:['studentId'],where:{status:'VERIFIED'},_sum:{amount:true}});
  const paidByStudent=new Map(verified.map(x=>[x.studentId,Number(x._sum.amount||0)]));
  const report=rows.map(student=>{
    const courseFee=student.enrollments.reduce((sum,e)=>sum+Number(e.course.fee||0),0);
    const finance=student.finance;
    const grossFee=finance?Number(finance.grossFee):courseFee;
    const discountAmount=finance?Number(finance.discountAmount):0;
    const netFee=Math.max(0,grossFee-discountAmount);
    const paid=paidByStudent.get(student.id)||0;
    const attendance={PRESENT:0,ABSENT:0,LATE:0};
    for(const item of student.attendance) attendance[item.status]=(attendance[item.status]||0)+1;
    const grades=student.submissions.map(x=>x.grade).filter(x=>x!==null&&x!==undefined);
    const avg=grades.length?Math.round((grades.reduce((a,b)=>a+b,0)/grades.length)*10)/10:null;
    return {
      id:student.id,fullName:student.fullName,email:student.email,active:student.active,
      courses:student.enrollments.map(e=>e.course.title),
      courseFee:String(grossFee),discountAmount:String(discountAmount),netFee:String(netFee),verifiedPaid:String(paid),
      estimatedBalance:String(Math.max(0,netFee-paid)),
      overpaid:String(Math.max(0,paid-netFee)),
      installmentCount:finance?.installmentCount||0,
      installments:finance?.installments.map(x=>({sequence:x.sequence,amount:String(x.amount),dueDate:x.dueDate,status:x.status,paidAt:x.paidAt}))||[],
      financeNotes:finance?.notes||'',
      attendance,submissionCount:student.submissions.length,gradedCount:grades.length,averageGrade:avg
    };
  });
  res.json({basis:'برای هنرجویان دارای قرارداد مالی، مبلغ توافق‌شده پس از کسر تخفیف منهای پرداخت‌های تأییدشده محاسبه شده است؛ برای سایر هنرجویان، مبنا مجموع شهریه فعلی دوره‌های ثبت‌نام‌شده است. پرداخت‌ها در سطح هنرجو محاسبه می‌شوند.',students:report});
}));

app.get('/api/dashboard',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const [students,courses,classes,pendingPayments]=await Promise.all([
    prisma.user.count({where:{role:'STUDENT',active:true}}),prisma.course.count({where:{active:true}}),
    prisma.classSession.count(),prisma.payment.count({where:{status:'PENDING'}})
  ]);
  res.json({students,courses,classes,pendingPayments});
}));
app.post('/api/event-registrations',asyncRoute(async(req,res)=>{
  const p=z.object({eventId:z.string().min(1).max(160),eventTitle:z.string().trim().min(2).max(200),eventType:z.string().trim().min(2).max(40),fullName:z.string().trim().min(2).max(120),phone:z.string().trim().min(5).max(30),email:z.string().email()}).safeParse(req.body);
  if(!p.success)return fail(res,'اطلاعات ثبت‌نام رویداد معتبر نیست.');
  const item=await prisma.eventRegistration.create({data:{...p.data,email:p.data.email.toLowerCase()}});
  res.status(201).json({registration:item});
}));
app.get('/api/event-registrations',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const eventId=String(req.query.eventId||'');
  const eventTitle=String(req.query.eventTitle||'');
  const where=eventId&&eventTitle?{OR:[{eventId},{eventTitle},{eventTitle:{contains:eventTitle,mode:'insensitive'}}]}:eventId?{eventId}:eventTitle?{eventTitle:{contains:eventTitle,mode:'insensitive'}}:{};
  const rows=await prisma.eventRegistration.findMany({where,orderBy:{createdAt:'desc'}});
  res.json({registrations:rows});
}));
app.patch('/api/event-registrations/:id/status',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  const p=z.object({status:z.enum(['PENDING','APPROVED','REJECTED'])}).safeParse(req.body);
  if(!p.success)return fail(res,'وضعیت ثبت‌نام رویداد معتبر نیست.');
  const item=await prisma.eventRegistration.update({where:{id:req.params.id},data:{status:p.data.status,reviewedAt:p.data.status==='PENDING'?null:new Date(),reviewerId:req.user.id}});
  await audit(req.user.id,'EVENT_REGISTRATION_STATUS',item.id,{status:item.status});
  res.json({registration:item});
}));
app.delete('/api/event-registrations/:id',requireAuth,requireRole('ADMIN'),asyncRoute(async(req,res)=>{
  await prisma.eventRegistration.delete({where:{id:req.params.id}});
  await audit(req.user.id,'EVENT_REGISTRATION_DELETE',req.params.id,null);
  res.json({ok:true});
}));

app.use((err,req,res,next)=>{if(err.code==='P2002')return fail(res,'این مقدار قبلاً ثبت شده است.',409);if(err.code==='P2025')return fail(res,'رکورد موردنظر پیدا نشد.',404);console.error(err);res.status(500).json({error:'خطای داخلی سرور.'});});
async function bootstrap() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const fullName = process.env.ADMIN_NAME || 'مدیر آکادمی';
  if (!email || password.length < 14) throw new Error('ADMIN_EMAIL and a unique ADMIN_PASSWORD of at least 14 characters are required.');
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    const passwordHash = await bcrypt.hash(password, 12);
    await prisma.user.create({ data: { fullName, email, passwordHash, role: 'ADMIN' } });
  } else if (existing.role !== 'ADMIN') {
    throw new Error('ADMIN_EMAIL already belongs to a non-admin account; refusing automatic role escalation.');
  } else if (process.env.ADMIN_PASSWORD_RESET === 'true') {
    // A reset is allowed once only. The database marker survives restarts and redeploys.
    await prisma.$transaction(async (tx) => {
      const markerId = 'admin-password-reset-v1';
      const marker = await tx.adminPasswordReset.findUnique({ where: { id: markerId } });
      if (!marker) {
        const passwordHash = await bcrypt.hash(password, 12);
        await tx.user.update({ where: { id: existing.id }, data: { passwordHash } });
        await tx.adminPasswordReset.create({ data: { id: markerId } });
        console.log('Administrator password reset applied once.');
      } else {
        console.log('Administrator password reset was already used; no password change made.');
      }
    });
  }
  const defaults = ['ابزارهای هوش مصنوعی','مهندسی پرامپت حرفه‌ای','مهندسی ایجنت هوش مصنوعی','هوش مصنوعی برای کسب‌وکارها'];
  for (const title of defaults) {
    const found = await prisma.course.findFirst({ where: { title } });
    if (!found) await prisma.course.create({ data: { title, fee: 0 } });
  }
}
bootstrap().then(() => app.listen(port, () => console.log('Academy API listening on ' + port)))
  .catch(error => { console.error('Startup bootstrap failed:', error); process.exit(1); });

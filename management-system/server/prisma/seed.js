require('dotenv').config();
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
(async()=>{
  const email=process.env.ADMIN_EMAIL;
  const password=process.env.ADMIN_PASSWORD;
  const fullName=process.env.ADMIN_NAME || 'مدیر آکادمی';
  if(!email || !password || password.length<14) throw new Error('Set ADMIN_EMAIL and a unique ADMIN_PASSWORD of at least 14 characters in the server environment.');
  const passwordHash=await bcrypt.hash(password,12);
  await prisma.user.upsert({where:{email:email.toLowerCase()},update:{fullName,passwordHash,role:'ADMIN',active:true},create:{fullName,email:email.toLowerCase(),passwordHash,role:'ADMIN'}});
  const defaults=['ابزارهای هوش مصنوعی','مهندسی پرامپت حرفه‌ای','مهندسی ایجنت هوش مصنوعی','هوش مصنوعی برای کسب‌وکارها'];
  for(const title of defaults) await prisma.course.upsert({where:{id:'seed-'+Buffer.from(title).toString('hex').slice(0,20)},update:{},create:{id:'seed-'+Buffer.from(title).toString('hex').slice(0,20),title,fee:0}});
  console.log('Initial admin and default courses are ready.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>prisma.$disconnect());

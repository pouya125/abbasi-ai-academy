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
  const desired=[{id:'seed-tools-ai',title:'ابزارهای هوش مصنوعی',fee:6500000},{id:'seed-prompt-pro',title:'مهندسی پرامپت‌نویسی فوق‌العاده حرفه‌ای',fee:11000000},{id:'seed-ai-agent',title:'ایجنت هوش مصنوعی',fee:14000000}];
  const desiredIds=desired.map(x=>x.id);
  await prisma.course.updateMany({where:{id:{notIn:desiredIds}},data:{active:false,deletedAt:new Date()}});
  for(const item of desired) await prisma.course.upsert({where:{id:item.id},update:{title:item.title,fee:item.fee,active:true,deletedAt:null},create:{id:item.id,title:item.title,fee:item.fee,active:true}});
  console.log('Initial admin and default courses are ready.');
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>prisma.$disconnect());

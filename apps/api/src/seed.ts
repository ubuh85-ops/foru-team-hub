import {seedTaskTeamDemo} from './task-team-seed.js';
import {seedStockRequestsDemo} from './stock-request-seed.js';
import {createDb} from './db.js';
import type {PrismaClient} from '@prisma/client';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {normalize} from './validation.js';
export async function seedDemo(db:PrismaClient){
 if(await db.appConfig.findUnique({where:{key:'demo-seed-v2'}})){await seedStockRequestsDemo(db);await seedTaskTeamDemo(db);return;}
 await db.$transaction(async tx=>{
  for(const [code,name] of [['huis','Huis'],['lrt','LRT'],['basecamp','Basecamp']] as const)await tx.outlet.upsert({where:{id:'demo-'+code},create:{id:'demo-'+code,workspace:'DEMO',code:'demo-'+code,name},update:{}});
  const users=[{id:'demo-owner',name:'Owner Demo',username:'owner-demo',role:'OWNER' as const,outlets:['huis','lrt','basecamp']},{id:'demo-ari',name:'Ari Demo',username:'ari-demo',role:'STAFF' as const,outlets:['huis','lrt']},{id:'demo-eka',name:'Eka Demo',username:'eka-demo',role:'STAFF' as const,outlets:['huis','lrt']},{id:'demo-siska',name:'Siska Demo',username:'siska-demo',role:'LEADER' as const,outlets:['basecamp']}];
  for(const u of users){await tx.user.upsert({where:{id:u.id},create:{id:u.id,workspace:'DEMO',name:u.name,username:u.username,role:u.role,state:'ACTIVE'},update:{}});for(const outlet of u.outlets)await tx.userOutlet.upsert({where:{userId_outletId:{userId:u.id,outletId:'demo-'+outlet}},create:{userId:u.id,outletId:'demo-'+outlet},update:{}});}
  const now=new Date(),later=(hours:number)=>new Date(now.getTime()+hours*3600000),rows=[
   {id:'demo-uht',title:'Susu UHT Full Cream',type:'STOCK_ALERT' as const,outletId:'demo-huis',picId:'demo-eka',priority:'URGENT' as const,dueAt:later(3),description:'CONTOH · Stok tersisa 2 pcs',stock:{currentStock:2,minimumStock:5,unit:'pcs',condition:'LOW' as const}},
   {id:'demo-cup',title:'Cup plastik 16 oz',type:'STOCK_ALERT' as const,outletId:'demo-lrt',picId:'demo-eka',priority:'HIGH' as const,dueAt:later(24),description:'CONTOH · Stok hampir habis',stock:{currentStock:10,minimumStock:30,unit:'pcs',condition:'LOW' as const}},
   {id:'demo-exhaust',title:'Bersihkan exhaust dapur',type:'TASK' as const,outletId:'demo-huis',picId:'demo-ari',priority:'NORMAL' as const,dueAt:later(20),description:'CONTOH · Pembersihan rutin mingguan'},
   {id:'demo-grinder',title:'Periksa mesin grinder',type:'TASK' as const,outletId:'demo-lrt',picId:'demo-eka',priority:'HIGH' as const,dueAt:later(-2),description:'CONTOH · Pengecekan kondisi mesin'},
   {id:'demo-rak',title:'Rak penyimpanan bahan',type:'PURCHASE_REQUEST' as const,outletId:'demo-basecamp',picId:'demo-siska',priority:'NORMAL' as const,dueAt:later(48),description:'CONTOH · Kebutuhan perlengkapan outlet',purchase:{quantity:1,unit:'unit',purpose:'CONTOH · Penyimpanan bahan',estimatedPrice:350000}}
  ];
  for(const a of rows){const {stock,purchase,...common}=a;await tx.activity.create({data:{...common,workspace:'DEMO',normalizedTitle:normalize(a.title),createdById:'demo-owner',status:a.id==='demo-grinder'?'DONE':a.id==='demo-exhaust'?'IN_PROGRESS':'OPEN',completedAt:a.id==='demo-grinder'?now:null,...(stock?{stock:{create:stock}}:{}),...(purchase?{purchase:{create:purchase}}:{}),logs:{create:{action:'DEMO_CREATED',actorId:'demo-owner',message:'Seed contoh demo; bukan data operasional.'}}}});}
  for(const [i,t] of [{title:'Persiapan Bazar Tari LRT',category:'event',outlets:['lrt'],steps:['Persiapan tahu','Bahan baku siap','Alat-alat masak siap','Alat media siap']},{title:'Pengecekan perlengkapan outlet',category:'equipment',outlets:['huis','lrt','basecamp'],steps:['Alat kerja lengkap dan bersih','Perlengkapan saji siap','Kemasan takeaway siap','Alat kebersihan siap']},{title:'Pengecekan bahan baku',category:'ingredients',outlets:['huis','lrt','basecamp'],steps:['Periksa bahan utama','Periksa susu dan minuman','Periksa topping','Periksa kedaluwarsa','Laporkan stok menipis/habis']}].entries())await tx.checklistTemplate.create({data:{id:'demo-template-'+i,workspace:'DEMO',title:t.title,category:t.category,creatorId:'demo-owner',steps:t.steps.map(label=>({label})),outlets:{create:t.outlets.map(o=>({outletId:'demo-'+o}))}}});
  await tx.appConfig.create({data:{key:'demo-seed-v2',value:{seededAt:now.toISOString(),demoOnly:true}}});
 });
 await seedStockRequestsDemo(db);await seedTaskTeamDemo(db);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{process.loadEnvFile(resolve('../../.env'));}catch{/* Container environment is already configured. */}const db=createDb();seedDemo(db).then(()=>console.log('Seed DEMO selesai; data PILOT tidak diubah.')).finally(()=>db.$disconnect());}

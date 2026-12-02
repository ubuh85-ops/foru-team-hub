import {PrismaClient} from '@prisma/client';
import {PrismaPg} from '@prisma/adapter-pg';
export function createDb(connectionString=process.env.DATABASE_URL){if(!connectionString)throw Error('DATABASE_URL required');return new PrismaClient({adapter:new PrismaPg({connectionString,max:5,connectionTimeoutMillis:8000,idleTimeoutMillis:30000})});}

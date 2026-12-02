import {defineConfig} from 'prisma/config';
import {resolve} from 'node:path';
try{process.loadEnvFile(resolve('../../.env'));}catch{/* Production uses environment configuration. */}
export default defineConfig({schema:'prisma/schema.prisma',migrations:{path:'prisma/migrations'},datasource:{url:process.env.DATABASE_URL}});

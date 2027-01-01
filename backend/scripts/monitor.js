import {statfs} from 'node:fs/promises';
import pg from 'pg';
import {operationalCounts, operationalReport} from '../src/monitoring.js';

async function counts(){
  const client=new pg.Client({
    database:process.env.PGDATABASE || 'unagi',
    host:process.env.PGHOST || '/var/run/postgresql',
    application_name:'unagi-monitor',
    options:'-c default_transaction_read_only=on',
    statement_timeout:5000,
    connectionTimeoutMillis:3000,
  });
  try {
    await client.connect();
    return await operationalCounts(client);
  } finally {await client.end();}
}

async function health() {
  const response=await fetch('http://127.0.0.1:4300/health',{
    signal:AbortSignal.timeout(6000),redirect:'error',
  });
  return response.ok && (await response.json()).status==='ok';
}

const [stats,httpOk,freeMiB]=await Promise.all([
  counts().catch(()=>null),
  health().catch(()=>false),
  statfs('.').then(d=>Math.floor(d.bavail*d.bsize/1048576)).catch(()=>null),
]);
const report=operationalReport(stats,httpOk,freeMiB);
console.log(JSON.stringify(report));
if(report.attention.length)process.exitCode=1;

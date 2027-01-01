import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';

// Only tracked deployment paths from one immutable commit are included.
const paths = ['backend/src','backend/public','backend/sql','backend/test',
  'backend/scripts','backend/fixtures','backend/package.json','backend/package-lock.json','shared/www'];
const git = (...args) => execFileSync('git', args, {encoding:'utf8'}).trim();
const commit = git('rev-parse','--verify','HEAD^{commit}');
if (git('status','--porcelain','--',...paths,'admin')) throw Error('Commit or set aside server changes first');
const files = git('ls-tree','-r',commit,'--',...paths).split('\n');
for (const file of files) {
  if (!/^100(644|755) blob [0-9a-f]+\t[\w./-]+$/.test(file) ||
      /(?:^|\/)\.|\.pem$|\.key$|\.p12$|\.env|\.jks$|credentials|google-services|service-account|\.log$/i.test(file)) {
    throw Error('Unexpected release entry: '+file);
  }
}
const folder = resolve('artifacts/server');
mkdirSync(folder,{recursive:true});
const archive=resolve(folder,'server.tar.gz');
execFileSync(process.execPath,['node_modules/typescript/bin/tsc','--noEmit'],{cwd:'admin',stdio:'inherit'});
execFileSync(process.execPath,['node_modules/vite/bin/vite.js','build'],{cwd:'admin',stdio:'inherit'});
git('archive','--format=tar.gz','-o',archive,'--prefix=backend/public/ui/',
  '--add-file=backend/public/ui/orders.js','--prefix=',commit,...paths);
const digest=createHash('sha256').update(readFileSync(archive)).digest('hex');
writeFileSync(resolve(folder,'server.sha256'),digest+'  server.tar.gz\n');
writeFileSync(resolve(folder,'commit.txt'),commit+'\n');
console.log(commit,files.length+1,'files',digest);

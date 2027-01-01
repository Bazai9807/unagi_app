import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';

const run=(bin,args)=>execFileSync(bin,args,{encoding:'utf8'}).trim();
const git=(...args)=>run('git',args);
const target=process.env.UNAGI_DEPLOY_HOST;
if (!/^[a-zA-Z0-9][a-zA-Z0-9.@_-]+$/.test(target||'')) throw Error('Set UNAGI_DEPLOY_HOST to the SSH host or alias');
const sshOptions=['-o','BatchMode=yes','-o','StrictHostKeyChecking=yes'];
const alias=process.env.UNAGI_HOST_KEY_ALIAS;
if (alias) sshOptions.push('-o','HostKeyAlias='+alias);
const ssh=cmd=>run('ssh',[...sshOptions,target,cmd]);
const allow=process.argv.slice(2);
if(allow.some(name=>!/^\d{3}-[\w-]+\.sql$/.test(name)))throw Error('Pass exact reviewed migration filenames');
if(git('status','--porcelain','--','scripts','backend','shared/www','admin'))throw Error('Uncommitted release changes');
const revision=git('rev-parse','HEAD');
const checkRemote=()=>{
  if(git('ls-remote','origin','refs/heads/main').split(/\s/)[0]!==revision)throw Error('Release must match origin/main');
};
checkRemote();
for(const args of [['test'],['test','--prefix','backend']]) {
  const npm=process.platform==='win32'?'npm.cmd':'npm';
  execFileSync(npm,args,{stdio:'inherit',shell:process.platform==='win32'});
}
await import('./package-server.mjs');
const folder='artifacts/server/';
const digest=readFileSync(folder+'server.sha256','utf8').slice(0,64);
const stage=ssh('mktemp -d /home/unagi-release-XXXXXXXX');
if(!/^\/home\/unagi-release-[A-Za-z0-9]{8}$/.test(stage))throw Error('Invalid release directory');
console.log('Stage:',stage);
run('scp',[...sshOptions,folder+'server.tar.gz','scripts/deploy-server.sh',target+':'+stage+'/']);
checkRemote();
console.log(ssh('cd '+stage+' && bash deploy-server.sh '+[digest,revision,...allow].join(' ')));

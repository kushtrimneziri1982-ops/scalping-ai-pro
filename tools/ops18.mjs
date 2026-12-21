// Run on a trusted computer, never inside the live Railway volume.
// Environment OPS18_BACKUP_KEY (64 hex) for verify/restore; keep it offline and private.
import {randomBytes} from 'node:crypto';
import {restoreBackup18} from '../engines/backup18.js';
import path from 'node:path';
const [command,file,dest]=process.argv.slice(2);
try{
 if(command==='keys'){console.log('OPS18_BACKUP_KEY='+randomBytes(32).toString('hex'));console.log('OPS18_BACKUP_TOKEN='+randomBytes(32).toString('hex'))}
 else if(command==='verify'&&file){const r=await restoreBackup18({file,key:process.env.OPS18_BACKUP_KEY});console.log(JSON.stringify({verified:r.verified,files:r.files.length,bytes:r.total,startedAt:r.startedAt,consistency:r.consistency},null,2))}
 else if(command==='restore'&&file&&dest){const r=await restoreBackup18({file,key:process.env.OPS18_BACKUP_KEY,destination:dest,activeDataDir:process.env.DATA_DIR||'/data'});console.log('Verified '+r.files.length+' files to '+path.resolve(dest)+'. NOT deployed. Do not connect a second instance to the live account.')}
 else throw Error('Usage: node tools/ops18.mjs keys | verify FILE | restore FILE NEW_DIRECTORY');
}catch(e){console.error('FAILED: '+e.message);process.exitCode=1}

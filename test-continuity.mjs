import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,copyFileSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=mkdtempSync(join(tmpdir(),'novel-check-'));
const script=join(dir,'novel.js');
try {
  copyFileSync(new URL('./tools/novel.js',import.meta.url),script);
  const run=(...args)=>execFileSync(process.execPath,[script,...args],{encoding:'utf8'});
  run('init','demo');
  run('seed','add','demo','note');
  run('seed','plant','demo','S001','5');
  const pay=n=>run('seed','pay','demo','S001',n);
  assert.match(pay('4'),/不能早于/);
  assert.match(pay('7a'),/正整数/);
  pay('7');
  assert.match(run('seed','plant','demo','S001','8'),/已回收/);
  assert.match(run('chapter','add','demo','3x','title','1'),/正整数/);
  run('chapter','add','demo','1000000000','title','1');
  assert.match(run('check','demo'),/1–999999999/);
  console.log('continuity checks passed');
} finally {rmSync(dir,{recursive:true,force:true});}

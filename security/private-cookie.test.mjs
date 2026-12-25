import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,chmodSync,symlinkSync,linkSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {readPrivateCookie} from '../src/utils/PrivateCookie.ts';
function fixture(fn){const dir=mkdtempSync(join(tmpdir(),'pah-'));try{const p=join(dir,'cookie');writeFileSync(p,'session_id=synthetic-only\n',{mode:0o600});fn(p,dir);}finally{rmSync(dir,{recursive:true,force:true});}}
test('private file accepted',()=>fixture(p=>assert.equal(readPrivateCookie(p),'session_id=synthetic-only')));
test('public file rejected',()=>fixture(p=>{chmodSync(p,0o644);assert.throws(()=>readPrivateCookie(p));}));
test('symlink rejected',()=>fixture((p,d)=>{const l=join(d,'link');symlinkSync(p,l);assert.throws(()=>readPrivateCookie(l));}));
test('hard link rejected',()=>fixture((p,d)=>{linkSync(p,join(d,'link'));assert.throws(()=>readPrivateCookie(p));}));
test('newline injection rejected',()=>fixture(p=>{writeFileSync(p,'x=y\r\nInjected: yes');assert.throws(()=>readPrivateCookie(p));}));
test('empty rejected',()=>fixture(p=>{writeFileSync(p,'');assert.throws(()=>readPrivateCookie(p));}));
test('oversize rejected',()=>fixture(p=>{writeFileSync(p,'x'.repeat(16385));assert.throws(()=>readPrivateCookie(p));}));
test('directory rejected',()=>fixture((p,d)=>assert.throws(()=>readPrivateCookie(d))));

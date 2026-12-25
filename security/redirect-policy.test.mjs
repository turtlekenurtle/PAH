import {test} from 'node:test';
import assert from 'node:assert/strict';
import {trustedPatreon,redirectTarget} from '../src/utils/RedirectPolicy.ts';
const base='https://www.patreon.com/posts/1';
test('relative authenticated redirect accepted',()=>assert.equal(redirectTarget(base,'/posts/2',true).href,'https://www.patreon.com/posts/2'));
for(const target of ['https://evil.example/','https://www.patreon.com.evil.example/','http://www.patreon.com/','https://patreon.com/','https://www.patreon.com:444/','https://user@www.patreon.com/','//evil.example/','file:///etc/passwd']){
 test('reject authenticated redirect '+target,()=>assert.throws(()=>redirectTarget(base,target,true)));
}
test('exact HTTPS hosts only',()=>{assert.ok(trustedPatreon(new URL(base)));assert.ok(trustedPatreon(new URL('https://patreon.com')));assert.ok(!trustedPatreon(new URL('https://patreon.com.evil.example')));});
test('unauthenticated HTTPS CDN redirect allowed',()=>assert.equal(redirectTarget(base,'https://cdn.example/file',false).hostname,'cdn.example'));
for(const target of ['http://cdn.example/','file:///etc/passwd','https://user@cdn.example/','https://cdn.example:8443/']) test('reject unsafe unauthenticated redirect '+target,()=>assert.throws(()=>redirectTarget(base,target,false)));

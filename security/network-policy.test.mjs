import {test} from 'node:test';
import assert from 'node:assert/strict';
import {redirectTarget} from '../src/utils/RedirectPolicy.ts';
const base='https://www.patreon.com/posts/1';
for(const host of ['127.0.0.1','2130706433','0x7f000001','192.168.50.70','100.102.207.93','169.254.169.254','[::1]','[::ffff:127.0.0.1]','localhost','foo.localhost.','server.local','host.home.arpa','server.internal','server.lan','peer.example.ts.net','8.8.8.8']) {
 test('reject literal or local host '+host,()=>assert.throws(()=>redirectTarget(base,'https://'+host+'/',false)));
}
test('public CDN hostname accepted',()=>assert.equal(redirectTarget(base,'https://cdn.example.com/a',false).hostname,'cdn.example.com'));

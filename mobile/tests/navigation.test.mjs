import {test} from 'node:test';import assert from 'node:assert/strict';
import {isRelayNavigation,externalHttpsOrigin} from '../navigation-policy.mjs';
test('only the exact HTTPS Relay origin can load inside the app',()=>{
 for(const url of ['https://relay-planner.netlify.app/','https://relay-planner.netlify.app/#tasks','https://relay-planner.netlify.app/?confirmation_token=synthetic'])assert.equal(isRelayNavigation(url),true);
 for(const url of ['http://relay-planner.netlify.app/','https://relay-planner.netlify.app.attacker.test/','https://attacker.test/?url=https://relay-planner.netlify.app','https://relay-planner.netlify.app@attacker.test/','https://user:password@relay-planner.netlify.app/','file:///private/key','javascript:alert(1)','data:text/html,hello','intent://anything','not a URL'])assert.equal(isRelayNavigation(url),false,url);
});
test('external prompts permit HTTPS only and display no query tokens',()=>{
 assert.equal(externalHttpsOrigin('https://example.test/path?token=synthetic#secret'),'https://example.test');
 for(const url of ['http://example.test','file:///key','javascript:alert(1)','intent://x','https://user:password@example.test'])assert.equal(externalHttpsOrigin(url),null);
});

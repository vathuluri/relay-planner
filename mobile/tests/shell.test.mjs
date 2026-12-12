import {test} from 'node:test';import assert from 'node:assert/strict';
import {build} from 'esbuild';import {mkdir} from 'node:fs/promises';import {fileURLToPath} from 'node:url';import {createRequire} from 'node:module';
import React from 'react';import {create,act} from 'react-test-renderer';
const root=fileURLToPath(new URL('../',import.meta.url)),stub=fileURLToPath(new URL('./native-stubs.mjs',import.meta.url));
await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
const bundle=fileURLToPath(new URL('../artifacts/shell-test.cjs',import.meta.url));
await build({stdin:{contents:"export {default as App} from './App.js';export {controls} from './tests/native-stubs.mjs';",resolveDir:root},outfile:bundle,bundle:true,platform:'node',format:'cjs',loader:{'.js':'jsx'},external:['react'],alias:{'react-native':stub,'react-native-safe-area-context':stub,'react-native-webview':stub,'expo-status-bar':stub}});
const {App,controls}=createRequire(import.meta.url)(bundle);globalThis.IS_REACT_ACT_ENVIRONMENT=true;

test('native shell enforces origin isolation, consent and no data bridge',async()=>{
 let tree;await act(()=>{tree=create(React.createElement(App));});try{
  const web=tree.root.findByType('WebView');assert.equal(web.props.source.uri,'https://relay-planner.netlify.app/');
  for(const name of ['onMessage','injectedJavaScript','injectedJavaScriptBeforeContentLoaded','injectedJavaScriptObject'])assert.equal(web.props[name],undefined);
  for(const name of ['allowFileAccess','allowFileAccessFromFileURLs','allowUniversalAccessFromFileURLs','thirdPartyCookiesEnabled','sharedCookiesEnabled','webviewDebuggingEnabled','cacheEnabled'])assert.equal(web.props[name],false,name);
  assert.equal(web.props.mixedContentMode,'never');assert.equal(web.props.onShouldStartLoadWithRequest({url:'https://relay-planner.netlify.app/#tasks'}),true);
  assert.equal(web.props.onShouldStartLoadWithRequest({url:'javascript:alert(1)'}),false);assert.equal(controls.alerts.length,0);
  assert.equal(web.props.onShouldStartLoadWithRequest({url:'https://example.test/path?secret=synthetic'}),false);assert.equal(controls.opens.length,0);assert.equal(controls.alerts[0][1],'https://example.test');
  await act(()=>controls.alerts[0][2][0].onPress());assert.equal(controls.opens.length,0);
 }finally{await act(()=>tree.unmount());}
});
test('connection failure, explicit retry, Android back and background cover',async()=>{
 let tree;await act(()=>{tree=create(React.createElement(App));});try{
  const web=()=>tree.root.findByType('WebView');await act(()=>web().props.onError());
  assert.ok(tree.root.findAllByType('Text').some(t=>t.props.children==='Couldn’t reach Relay'));
  const retry=tree.root.findAllByType('Pressable').find(p=>p.findAllByType('Text').some(t=>t.props.children==='Try again'));
  await act(()=>retry.props.onPress());assert.equal(controls.reloads,1);
  web().props.onNavigationStateChange({canGoBack:true});assert.equal(controls.backListener(),true);assert.equal(controls.backs,1);
  await act(()=>controls.stateListener('background'));assert.ok(tree.root.findAllByType('Text').some(t=>t.props.children==='Your workspace is hidden.'));
  await act(()=>controls.stateListener('active'));assert.ok(!tree.root.findAllByType('Text').some(t=>t.props.children==='Your workspace is hidden.'));
 }finally{await act(()=>tree.unmount());assert.equal(controls.stateListener,null);assert.equal(controls.backListener,null);}
});

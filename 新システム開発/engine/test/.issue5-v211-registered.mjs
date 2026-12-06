import assert from 'node:assert/strict';
import {existsSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {handleRpc as candidate} from '../src/mcp.js';
import {WIDGET_URI as oldUri,WIDGET_VERSION as oldVersion} from '../src/widget-v211.js';
import {WIDGET_URI as newUri,WIDGET_VERSION as newVersion} from '../src/widget-a-only-isolated.js';
const oldMcp=resolve(process.env.BASELINE_MCP ?? '');
assert.ok(existsSync(oldMcp)&&process.env.BASELINE_MCP, 'BASELINE_MCP must point to the exact v211 copy');
const {handleRpc:live}=await import(pathToFileURL(oldMcp));
const request=(handle,method,params={})=>handle({jsonrpc:'2.0',id:1,method,params},()=>{throw Error('Unexpected external call');},{widget:true,baseUrl:'https://qlp.test'});
const oldList=(await request(live,'resources/list')).result.resources;
const newList=(await request(candidate,'resources/list')).result.resources;
assert.equal(newList[0].uri,newUri); assert.equal(oldList[0].uri,oldUri);
assert.equal(new Set(newList.map(x=>x.uri)).size,newList.length);
assert.equal(newList.length,oldList.length+1);
for (const {uri} of oldList) {
  assert.deepEqual((await request(candidate,'resources/read',{uri})).result.contents[0],(await request(live,'resources/read',{uri})).result.contents[0],uri);
}
const newRead=(await request(candidate,'resources/read',{uri:newUri})).result.contents[0];
assert.equal(newRead.uri,newUri); assert.match(newRead.text,/function qlpPlaceAtView\(v\)/);
const list=(await request(candidate,'tools/list')).result.tools;
assert.equal(list.find(x=>x.name==='startSession')._meta.ui.resourceUri,newUri);
const versions=list.find(x=>x.name==='reportUiEvent').inputSchema.properties.version.enum;
assert.ok(versions.includes(oldVersion)&&versions.includes(newVersion));
assert.equal((await request(candidate,'resources/read',{uri:'ui://qlp/unknown.html'})).error.code,-32602);
if(process.env.WIDGET_HTML_OUT) writeFileSync(process.env.WIDGET_HTML_OUT,newRead.text);
console.log(JSON.stringify({priorResourcesUnchanged:oldList.length,total:newList.length,oldUri,newUri,versions:[oldVersion,newVersion],newStartSessionUri:newUri,network:0}));

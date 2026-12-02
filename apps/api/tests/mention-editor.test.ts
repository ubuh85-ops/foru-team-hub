import {test} from 'node:test';
import assert from 'node:assert/strict';
import {insertMention,mentionAt} from '../../web/src/mention-utils.js';
test('Mention token follows caret, opens on @ and ignores email addresses',()=>{
 assert.deepEqual(mentionAt('@',1),{start:0,end:1,query:''});
 assert.deepEqual(mentionAt('@go',3),{start:0,end:3,query:'go'});
 assert.deepEqual(mentionAt('Info\n@go besok',8),{start:5,end:8,query:'go'});
 assert.deepEqual(mentionAt('Info @gofur besok',8),{start:5,end:11,query:'go'});
 assert.equal(mentionAt('email@foru',10),null);
 assert.equal(mentionAt('@go selesai',11),null);
});
test('Choosing a mention replaces the active token and preserves surrounding text',()=>{
 const text='Info @gofur besok';
 assert.deepEqual(insertMention(text,mentionAt(text,8)!,'gofur'),{text:'Info @gofur besok',caret:12});
 assert.deepEqual(insertMention('@go',mentionAt('@go',3)!,'gofur'),{text:'@gofur ',caret:7});
 const multiline='Info\n@go\nSiapkan barang';
 assert.deepEqual(insertMention(multiline,mentionAt(multiline,8)!,'gofur'),{text:'Info\n@gofur \nSiapkan barang',caret:12});
});

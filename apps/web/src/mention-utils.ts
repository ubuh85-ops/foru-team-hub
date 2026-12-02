export interface MentionToken {start:number;end:number;query:string;}
export function mentionAt(text:string,caret:number):MentionToken|null {
 const position=Math.max(0,Math.min(text.length,caret)),match=text.slice(0,position).match(/(?:^|\s)@([a-z0-9._-]*)$/i);
 if(!match)return null;
 return {start:position-match[1].length-1,end:position+(text.slice(position).match(/^[a-z0-9._-]*/i)?.[0].length||0),query:match[1]};
}
export function insertMention(text:string,token:MentionToken,username:string){
 const prefix=text.slice(0,token.start)+'@'+username+' ';
 return {text:prefix+text.slice(token.end).replace(/^ /,''),caret:prefix.length};
}

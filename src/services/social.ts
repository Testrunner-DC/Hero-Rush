import {loadClient} from "../transport/supabase/access";

export type Intent={
 action:"request"|"approve"|"reject"|"block"|"unblock"|"invite"|"accept"|"decline"|"send"|"list"|"ping"|"read";
 game?:string;peer?:string;key?:string;body?:string;
};
export type Inbox={
 code?:string;count?:number;
 links:{id:string;avatar?:string;name:string;online:boolean;played:number;state:"friends"|"pending"|"blocked"|"outgoing"}[];
 messages:{avatar?:string;sender:string;recipient:string;body:string|null;key:string;seen:boolean;invite:"open"|"accepted"|"expired"|"declined"|null}[];
};
export async function social(actor:string,intent:Intent):Promise<Inbox>{
 const {data,error}=await (await loadClient()).rpc("social_v2",{p:{actor,...intent}});
 if(error||!data)throw Error("Social unavailable");
 return data;
}

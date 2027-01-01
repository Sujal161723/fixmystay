import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const origin=Deno.env.get("SITE_ORIGIN")??"https://fixmystay.in";
const cors={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
function reply(data:unknown,status=200){return new Response(JSON.stringify(data),{status,headers:{...cors,"Content-Type":"application/json"}});}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 if(req.method!=="POST") return reply({error:"Method not allowed"},405);
 const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!anon||!service) return reply({error:"Reconciliation endpoint is not configured."},503);
 const token=(req.headers.get("authorization")??"").replace(/^Bearer\s+/i,"");
 if(!token) return reply({error:"Sign in required."},401);
 let body:Record<string,unknown>;
 try{body=await req.json();}catch{return reply({error:"Invalid JSON."},400);}
 const eventId=String(body.event_id??"");
 if(!eventId||eventId.length>200) return reply({error:"Invalid event ID."},400);
 const userClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false},global:{headers:{Authorization:"Bearer "+token}}});
 const {data:auth,error:authError}=await userClient.auth.getUser(token);
 if(authError||!auth.user) return reply({error:"Invalid session."},401);
 const {data:role}=await userClient.from("user_roles").select("user_id").eq("user_id",auth.user.id).eq("role","super_admin").is("hotel_id",null).maybeSingle();
 if(!role) return reply({error:"Super Admin access required."},403);
 const {data:rows,error:fetchError}=await userClient.rpc("admin_get_razorpayx_webhook_for_retry",{p_event_id:eventId});
 if(fetchError) return reply({error:fetchError.message},400);
 const event=Array.isArray(rows)?rows[0]:rows;
 if(!event?.event_id||!event?.event_name||!event?.payload) return reply({error:"Only unmatched or rejected events can be retried."},409);
 const serviceClient=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error:resultError}=await serviceClient.rpc("razorpayx_process_payout_webhook",{
  p_event_id:event.event_id,p_event_name:event.event_name,p_payload:event.payload
 });
 if(resultError) return reply({error:resultError.message},500);
 const result=Array.isArray(data)?data[0]:data;
 return reply({success:true,result:result?.result??"processed",provider_status:result?.provider_status??null});
});
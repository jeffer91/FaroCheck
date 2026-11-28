// Deploy only to dedicated FaroCheck project after review and integration tests.
import {createClient} from 'npm:@supabase/supabase-js@2.49.4';
const allowed=(Deno.env.get('FAROCHECK_ALLOWED_ORIGINS')||'').split(',').map(x=>x.trim()).filter(Boolean);
const project=Deno.env.get('SUPABASE_URL')||'',anon=Deno.env.get('SUPABASE_ANON_KEY')||'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
Deno.serve(async req=>{
 const origin=req.headers.get('origin')||'';
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin',...(allowed.includes(origin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'}:{})};
 const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(!allowed.includes(origin))return json({error:'denied'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST'||!project||!anon||!service||Deno.env.get('FAROCHECK_REPORT_DOWNLOADS_ENABLED')!=='true')return json({error:'unavailable'},503);
 const bearer=req.headers.get('authorization')||'';
 if(!/^Bearer [A-Za-z0-9_.-]+$/.test(bearer))return json({error:'denied'},401);
 try{
 const body=await req.text();if(body.length>1000)return json({error:'invalid'},400);
 const {reviewId,format}=JSON.parse(body);
 if(typeof reviewId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(reviewId)||!['pdf','xlsx'].includes(format))return json({error:'invalid'},400);
 const userClient=createClient(project,anon,{global:{headers:{Authorization:bearer}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:user,error:authError}=await userClient.auth.getUser(bearer.slice(7));if(authError||!user.user?.email_confirmed_at)return json({error:'denied'},401);
 const {data:asset,error}=await userClient.rpc('fc_my_report_asset',{p_review:reviewId,p_format:format});if(error||!asset)return json({error:'denied'},403);
 const admin=createClient(project,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:file,error:assetError}=await admin.from('file_assets').select('id,account_id,review_id,bucket_id,object_key,lifecycle,expires_at,mime_type').eq('id',asset).eq('review_id',reviewId).single();
 const mime=format==='pdf'?'application/pdf':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
 if(assetError||!file||file.bucket_id!=='fc-review-reports'||file.lifecycle!=='available'||file.mime_type!==mime||!file.object_key.startsWith(file.account_id+'/')||(file.expires_at&&Date.parse(file.expires_at)<=Date.now()))return json({error:'denied'},403);
 // Repeat authorization immediately before creating a short-lived bearer URL.
 const {data:again,error:checkError}=await userClient.rpc('fc_my_report_asset',{p_review:reviewId,p_format:format});if(checkError||again!==asset)return json({error:'denied'},403);
 const ttl=file.expires_at?Math.min(30,Math.floor((Date.parse(file.expires_at)-Date.now())/1000)):30;if(ttl<1)return json({error:'denied'},403);
 const {data:signed,error:signError}=await admin.storage.from('fc-review-reports').createSignedUrl(file.object_key,ttl,{download:'FaroCheck-'+reviewId+'.'+format});
 if(signError||!signed?.signedUrl)return json({error:'unavailable'},503);
 return json({url:signed.signedUrl});
 }catch{return json({error:'unavailable'},503)}
});

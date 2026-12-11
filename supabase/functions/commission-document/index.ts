export {};
const env=(key:string)=>{const value=Deno.env.get(key);if(!value)throw Error("Configuração indisponível.");return value;};
const origin=env("ALLOWED_ORIGIN"),base=env("SUPABASE_URL"),anon=env("SUPABASE_ANON_KEY");
const limit=5*1024*1024;
Deno.serve(async(req:Request)=>{
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",Vary:"Origin"};
 const fail=(error:string,status:number)=>new Response(JSON.stringify({error}),{status,headers:{...headers,"Content-Type":"application/json"}});
 if(req.headers.get("origin")!==origin)return fail("Origem não autorizada.",403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return fail("Método inválido.",405);
 const authorization=req.headers.get("Authorization");
 if(!authorization||!/^Bearer [^ ]+$/.test(authorization))return fail("Entre na sua conta da comissão.",401);
 try {
  const authHeaders={apikey:anon,Authorization:authorization};
  const user=await fetch(base+"/auth/v1/user",{headers:authHeaders,signal:AbortSignal.timeout(10000)});
  if(!user.ok)return fail("Sessão inválida.",401);
  const reader=req.body?.getReader();if(!reader)return fail("Dados inválidos.",400);
  let size=0,raw="";const decoder=new TextDecoder();
  while(true){const p=await reader.read();if(p.done)break;size+=p.value.length;if(size>1024){await reader.cancel();return fail("Dados inválidos.",413);}raw+=decoder.decode(p.value,{stream:true});}
  raw+=decoder.decode();
  const data=JSON.parse(raw);
  if(typeof data.matricula!=="string"||!/^[0-9]{5,20}$/.test(data.matricula))return fail("Documento indisponível.",400);
  // Authorize using the caller's JWT, not a service-role substitution.
  const authorized=await fetch(base+"/rest/v1/rpc/caec_review_document",{method:"POST",headers:{...authHeaders,"Content-Type":"application/json"},body:JSON.stringify({p_matricula:data.matricula}),signal:AbortSignal.timeout(10000)});
  if(!authorized.ok)return fail("Acesso não autorizado ou documento indisponível.",403);
  const id=await authorized.json();
  if(typeof id!=="string"||!/^[a-zA-Z0-9_-]{1,200}$/.test(id))return fail("Documento indisponível.",404);
  const oauth=await fetch("https://oauth2.googleapis.com/token",{method:"POST",body:new URLSearchParams({client_id:env("GOOGLE_CLIENT_ID"),client_secret:env("GOOGLE_CLIENT_SECRET"),refresh_token:env("GOOGLE_REFRESH_TOKEN"),grant_type:"refresh_token"}),signal:AbortSignal.timeout(15000)});
  if(!oauth.ok)return fail("Drive indisponível.",502);
  const token=(await oauth.json()).access_token;
  if(typeof token!=="string")return fail("Drive indisponível.",502);
  const url="https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id);
  const opts={headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(20000)};
  const metadata=await fetch(url+"?fields=id,mimeType,trashed,parents,size,capabilities(canDownload)",opts);
  if(!metadata.ok)return fail("Comprovante não encontrado no Drive.",404);
  const file=await metadata.json();
  const bytes=Number(file.size);
  if(file.id!==id||file.trashed||file.mimeType!=="application/pdf"||!file.parents?.includes(env("DRIVE_FOLDER_ID"))||file.capabilities?.canDownload!==true||!Number.isSafeInteger(bytes)||bytes<15||bytes>limit)return fail("Comprovante indisponível ou fora da pasta eleitoral.",403);
  const media=await fetch(url+"?alt=media",{headers:opts.headers,signal:AbortSignal.timeout(30000)});
  if(!media.ok||!media.body)return fail("Não foi possível ler o PDF.",502);
  const stream=media.body.getReader();const chunks:Uint8Array[]=[];let total=0;
  while(true){const part=await stream.read();if(part.done)break;total+=part.value.length;if(total>limit){await stream.cancel();return fail("PDF excede o limite.",413);}chunks.push(part.value);}
  if(total!==bytes)return fail("PDF incompleto.",502);
  const pdf=new Uint8Array(total);let offset=0;for(const chunk of chunks){pdf.set(chunk,offset);offset+=chunk.length;}
  if(new TextDecoder().decode(pdf.slice(0,5))!=="%PDF-")return fail("PDF inválido.",502);
  return new Response(pdf,{headers:{...headers,"Content-Type":"application/pdf","Content-Disposition":"attachment; filename=comprovante.pdf","Content-Security-Policy":"default-src 'none'; sandbox"}});
 }catch{return fail("Não foi possível consultar o comprovante.",503);}
});

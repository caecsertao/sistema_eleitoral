export {};
// Passwords are never logged, returned, or stored outside Supabase Auth.
const base=Deno.env.get("SUPABASE_URL")!;
const anon=Deno.env.get("SUPABASE_ANON_KEY")!;
const service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const origin=Deno.env.get("ALLOWED_ORIGIN")!;
Deno.serve(async(req:Request)=>{
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info","Access-Control-Allow-Methods":"POST, OPTIONS","Cache-Control":"no-store","Content-Type":"application/json",Vary:"Origin"};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(req.headers.get("origin")!==origin)return reply({error:"Origem não permitida."},403);
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply({error:"Método inválido."},405);
 const auth=req.headers.get("Authorization");
 if(!auth||!/^Bearer [^ ]+$/.test(auth))return reply({error:"Entre com a conta do coordenador."},401);
 try{
  const user=await fetch(base+"/auth/v1/user",{headers:{apikey:anon,Authorization:auth},signal:AbortSignal.timeout(10000)});
  if(!user.ok)return reply({error:"Sessão inválida."},401);
  const actor=await user.json();
  if(typeof actor.id!=="string"||actor.is_anonymous===true||!actor.email_confirmed_at)return reply({error:"Acesso restrito."},403);
  if(Number(req.headers.get("content-length")||0)>4096)return reply({error:"Dados inválidos."},413);
  const reader=req.body?.getReader();
  if(!reader)return reply({error:"Dados inválidos."},400);
  let total=0;const decoder=new TextDecoder();let raw="";
  while(true){const part=await reader.read();if(part.done)break;total+=part.value.length;if(total>4096){await reader.cancel();return reply({error:"Dados inválidos."},413);}raw+=decoder.decode(part.value,{stream:true});}
  raw+=decoder.decode();
  const input=JSON.parse(raw);
  const email=typeof input.email==="string"?input.email.trim().toLowerCase():"";
  const password=input.password,role=input.role;
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof password!=="string"||password.length<12||new TextEncoder().encode(password).length>72||!["reviewer","tally"].includes(role))return reply({error:"Informe e-mail válido, função e senha de 12 a 72 bytes."},400);
  const privileged={apikey:service,Authorization:"Bearer "+service,"Content-Type":"application/json"};
  const provision=(id?:string)=>fetch(base+"/rest/v1/rpc/caec_provision_commission",{method:"POST",headers:privileged,body:JSON.stringify({p_actor:actor.id,p_email:email,p_role:role,p_new_user:id||null}),signal:AbortSignal.timeout(10000)});
  const check=await provision();
  if(!check.ok)return reply({error:"Somente o coordenador pode cadastrar membros ou o limite de tentativas foi atingido."},403);
  const permitted=await check.json();
  if(!permitted.ok)return reply({error:permitted.reason==="exists"?"Este e-mail já tem uma conta. Use outro e-mail ou regularize a conta existente; a senha não foi alterada.":"Limite de membros atingido."},409);
  const created=await fetch(base+"/auth/v1/admin/users",{method:"POST",headers:privileged,body:JSON.stringify({email,password,email_confirm:true}),signal:AbortSignal.timeout(15000)});
  if(!created.ok)return reply({error:"Não foi possível criar a conta. Confira se o e-mail já está em uso e se a senha atende às regras."},409);
  const result=await created.json(),id=result.id||result.user?.id;
  if(typeof id!=="string")return reply({error:"Conta possivelmente criada, mas sem autorização. Verifique no Supabase."},502);
  const bound=await provision(id);
  if(!bound.ok||!(await bound.json()).ok)return reply({error:"Conta criada, mas não autorizada. Verifique no Supabase; nenhum acesso foi concedido."},502);
  return reply({ok:true});
 }catch{return reply({error:"Não foi possível concluir o cadastro. Atualize a lista antes de tentar novamente."},503);}
});

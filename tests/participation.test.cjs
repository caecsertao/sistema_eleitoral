const {test}=require("node:test");const assert=require("node:assert/strict");
test("participation list contains only voter registration and counting status, with correct finalization",async()=>{
 const {participationRows}=await import("../src/services/participation.js");
 const input=[{matricula:"0020",voted:true,status:"approved",name:"Private",choice:"secret"},{matricula:"0001",voted:false,status:"approved"},{matricula:"0003",voted:true,status:"rejected"},{matricula:"0002",voted:true,status:"pending"}];
 const before=participationRows(input,{conditionalVoting:true,finalized:false});
 assert.equal(before.length,3);assert.equal(before.every(v=>v.status==="Não contabilizado"),true);
 const after=participationRows(input,{conditionalVoting:true,finalized:true});
 assert.deepEqual(after.map(v=>v.matricula),["0002","0003","0020"]);
 assert.deepEqual(after[2],{matricula:"0020",status:"Contabilizado",detail:""});
 assert.equal(after[1].detail,"Recusado");assert.equal(after[0].detail,"Aguardando validação");
});

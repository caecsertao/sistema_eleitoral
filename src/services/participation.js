// Participation only: never include name, e-mail, receipt, ciphertext or ballot choice.
export function participationRows(electors,config){
 const finalized=config.conditionalVoting?config.finalized===true:config.closed===true;
 return electors.filter(v=>v.voted===true).map(v=>{
  const counted=finalized&&v.status==="approved";
  return {matricula:String(v.matricula),status:counted?"Contabilizado":"Não contabilizado",detail:counted?"":v.status==="rejected"?"Recusado":v.status==="approved"?"Aprovado — aguarda apuração":"Aguardando validação"};
 }).sort((a,b)=>a.matricula.localeCompare(b.matricula,"pt-BR",{numeric:true}));
}

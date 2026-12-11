const choices = ['chapa','branco','nulo'];
function phase(config, now=Date.now()) {
 if (!config?.enabled || !config?.reviewed || config.closed) return 'fechada';
 if (!Number.isFinite(config.opensAt)||!Number.isFinite(config.closesAt)||config.opensAt>=config.closesAt) return 'fechada';
 if (now<config.opensAt) return 'aguardando';
 return now<config.closesAt?'aberta':'fechada';
}
function eligibility(v,uid){return !!v && v.uid===uid && v.status==='approved' && !v.voted;}
function validChoice(v,config){return choices.includes(v) && Array.isArray(config?.choices) && config.choices.includes(v);}
function matricula(s){return typeof s==='string' && /^\d{5,20}$/.test(s.trim())?s.trim():null;}
function normalizeEmail(s){return typeof s==='string'?s.trim().toLowerCase():'';}
module.exports={phase,eligibility,validChoice,matricula,normalizeEmail};

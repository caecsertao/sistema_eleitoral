const ROLES={coordinator:['list','import','configure','close'],reviewer:['list','review'],tally:['list','results']};
function allowed(token,operation,emulator=false){return !!token&&token.admin===true&&(emulator||token.firebase?.sign_in_second_factor==='totp')&&(ROLES[token.adminRole]||[]).includes(operation);}
module.exports={allowed,ROLES};

const test=require('node:test'), assert=require('node:assert/strict');
const {phase,eligibility,validChoice,matricula}=require('./policy.cjs');
const c={enabled:true,reviewed:true,opensAt:100,closesAt:200,choices:['chapa','branco']};
test('bloqueio por padrao e horarios',()=>{assert.equal(phase({},150),'fechada');assert.equal(phase(c,99),'aguardando');assert.equal(phase(c,100),'aberta');assert.equal(phase(c,200),'fechada');assert.equal(phase({...c,closed:true},150),'fechada');assert.equal(phase({...c,reviewed:false},150),'fechada');});
test('elegibilidade e voto unico',()=>{let v={uid:'a',status:'approved',voted:false};assert.ok(eligibility(v,'a'));assert.ok(!eligibility(v,'b'));assert.ok(!eligibility({...v,voted:true},'a'));assert.ok(!eligibility({...v,status:'pending'},'a'));});
test('opcoes do edital e matricula',()=>{assert.ok(validChoice('chapa',c));assert.ok(!validChoice('nulo',c));assert.equal(matricula('000123'),'000123');assert.equal(matricula('abc'),null);});

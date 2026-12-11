const {test}=require("node:test");
const assert=require("node:assert/strict");
const {generateKeyPairSync}=require("node:crypto");
const {seal,fingerprint}=require("../scripts/ballot-crypto.cjs");
test("local tally validates key and counts all configured choices",async()=>{
 const {localTally}=await import("../src/services/localTally.js");
 const pair=generateKeyPairSync("rsa",{modulusLength:3072,publicKeyEncoding:{type:"spki",format:"pem"},privateKeyEncoding:{type:"pkcs8",format:"pem"}});
 const data={choices:["chapa","branco","nulo"],ciphertexts:[seal("chapa",pair.publicKey),seal("branco",pair.publicKey)],total:2,keyFingerprint:fingerprint(pair.publicKey),summary:{received:3,approved:2,rejected:1,pending:0}};
 const result=await localTally(data,pair.privateKey);
 assert.deepEqual(result.counts,{chapa:1,branco:1,nulo:0});
 await assert.rejects(()=>localTally({...data,keyFingerprint:"a".repeat(64)},pair.privateKey),/Chave de outra eleição/);
 await assert.rejects(()=>localTally({...data,summary:{approved:1}},pair.privateKey),/diverge/);
});

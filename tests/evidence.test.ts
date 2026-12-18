import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import { verifyTransaction, SAMPLE_HASH, PROVIDERS, weiToEth, type Rpc } from "../src/evidence.ts"
const historical=JSON.parse(fs.readFileSync(new URL("./recorded-robinhood.json",import.meta.url),"utf8"))
const e=historical.observations[0].evidence
const hex=(n:number|string)=>"0x"+BigInt(n).toString(16)
const fixture:Rpc=async (_url,method)=>{
 switch(method){
  case "eth_chainId":return hex(4663)
  case "eth_getTransactionReceipt":return {transactionHash:SAMPLE_HASH,blockNumber:hex(e.block_number),blockHash:e.block_hash,status:"0x1",gasUsed:hex(e.gas_used),from:e.from,to:e.to}
  case "eth_getTransactionByHash":return {hash:SAMPLE_HASH,blockNumber:hex(e.block_number),blockHash:e.block_hash,from:e.from,to:e.to,value:hex(e.transaction_value_wei)}
  case "eth_getBlockByNumber":return {hash:e.block_hash,transactions:[SAMPLE_HASH]}
 }
}
test("matches historical Python engine report and digest",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,fixture)
 assert.deepEqual(report,historical)
 assert.equal(weiToEth(report.summary.transaction_value_wei!),"0.000049322582864")
})
test("exact large wei string",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,async(u,m,p)=>m==="eth_getTransactionByHash"?{...await fixture(u,m,p) as object,value:hex("10000000000000000000000001")}:fixture(u,m,p))
 assert.equal(report.summary.transaction_value_wei,"10000000000000000000000001")
 assert.equal(weiToEth(report.summary.transaction_value_wei),"10000000.000000000000000001")
})
test("conflicting provider values are never reported as agreed",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,async(u,m,p)=>u===PROVIDERS[1].url&&m==="eth_getTransactionByHash"?{...await fixture(u,m,p) as object,value:"0x2"}:fixture(u,m,p))
 assert.equal(report.verdict,"provider_disagreement")
 assert.equal(report.summary.transaction_value_wei,null)
 assert.equal(report.summary.receipt_status,null)
})
test("one unavailable provider produces single source only",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,async(u,m,p)=>{if(u===PROVIDERS[1].url)throw new Error("Timeout");return fixture(u,m,p)})
 assert.equal(report.verdict,"single_provider_only")
 assert.equal(report.summary.observed_receipts,1)
})
test("all unavailable returns insufficient evidence",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,async()=>{throw new Error("Timeout")})
 assert.equal(report.verdict,"insufficient_evidence")
 assert.equal(report.summary.receipt_status,null)
})
test("missing receipts do not mean failure",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,async(u,m,p)=>m==="eth_chainId"?fixture(u,m,p):null)
 assert.equal(report.verdict,"not_observed")
 assert.equal(report.summary.receipt_status,null)
})
test("pending receipt distinguished",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,async(u,m,p)=>m==="eth_getTransactionReceipt"?null:m==="eth_getTransactionByHash"?{hash:SAMPLE_HASH,blockHash:null}:fixture(u,m,p))
 assert.equal(report.verdict,"pending_observed")
})
test("wrong chain is rejected",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,async(u,m,p)=>m==="eth_chainId"?"0x1":fixture(u,m,p))
 assert.equal(report.verdict,"insufficient_evidence")
})
test("invalid hash rejected before RPC",async()=>{
 let called=false
 await assert.rejects(verifyTransaction("bad",async()=>{called=true;return null}))
 assert.equal(called,false)
})
test("block mismatch is unavailable",async()=>{
 const report=await verifyTransaction(SAMPLE_HASH,async(u,m,p)=>m==="eth_getBlockByNumber"?{hash:e.block_hash,transactions:[]}:fixture(u,m,p))
 assert.equal(report.verdict,"insufficient_evidence")
})

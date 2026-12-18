/**
 * Browser read-only implementation of the Veritas v0.9.1 observation contract.
 * Separate TypeScript transport; the native Hermes/MCP implementation remains in Veritas.
 */
export const SAMPLE_HASH = "0x5ecd1bf04295e885f9b18b8dbaf8050dfc7cad6a81f62d5a56d1b4cf6759dfa4"
export const CHAIN_ID = 4663
export const PROVIDERS = [
  { name: "robinhood", url: "https://rpc.mainnet.chain.robinhood.com" },
  { name: "publicnode", url: "https://robinhood-rpc.publicnode.com" },
] as const
const HASH = /^0x[0-9a-fA-F]{64}$/
const ADDRESS = /^0x[0-9a-fA-F]{40}$/
const QUANTITY = /^0x(?:0|[1-9a-fA-F][0-9a-fA-F]*)$/
export type Method = "eth_chainId" | "eth_getTransactionReceipt" | "eth_getTransactionByHash" | "eth_getBlockByNumber"
export type Rpc = (url: string, method: Method, params: unknown[]) => Promise<unknown>
type JsonRecord = Record<string, unknown>
export type Evidence = { chain_id:number; transaction_hash:string; block_number:number; block_hash:string; status:"success"|"failed"; gas_used:number; from:string; to:string|null; transaction_value_wei:string }
export type Observation = { provider:string; state:"observed"; evidence:Evidence } | {provider:string;state:"pending"|"not_observed"} | {provider:string;state:"unavailable";error:string}
export type Verdict = "provider_agreement"|"provider_disagreement"|"single_provider_only"|"pending_observed"|"not_observed"|"insufficient_evidence"
export type Report = {
  transaction_hash:string; chain:"robinhood"; chain_id:number; verdict:Verdict;
  observations:Observation[]; limitations:string[];
  summary:{verdict:Verdict;observed_receipts:number;total_providers:number;receipt_status:"success"|"failed"|null;transaction_value_wei:string|null;block_number:number|null;finality:"not_evaluated"}
  display_report:string; report_sha256:string
}
export const LIMITATIONS = [
  "RPC agreement is corroboration, not cryptographic proof.",
  "A failed receipt does not reveal the failure cause.",
  "A successful source transaction does not establish bridge delivery.",
  "Finality is not evaluated in this prototype.",
  "Transaction value is the requested native-asset value, not proof of token delivery.",
  "RPC providers may share underlying infrastructure.",
]
function quantity(v:unknown):bigint { if(typeof v!=="string"||!QUANTITY.test(v)) throw new Error("Invalid RPC quantity");return BigInt(v) }
function safeNumber(v:unknown):number { const n=quantity(v);if(n>BigInt(Number.MAX_SAFE_INTEGER))throw new Error("Quantity exceeds safe integer");return Number(n) }
function address(v:unknown):string { if(typeof v!=="string"||!ADDRESS.test(v))throw new Error("Invalid RPC address");return v.toLowerCase() }
function hash(v:unknown):string { if(typeof v!=="string"||!HASH.test(v))throw new Error("Invalid RPC hash");return v.toLowerCase() }
function record(v:unknown):JsonRecord { if(!v||typeof v!=="object"||Array.isArray(v))throw new Error("Invalid RPC object");return v as JsonRecord }
const METHODS = new Set<Method>(["eth_chainId","eth_getTransactionReceipt","eth_getTransactionByHash","eth_getBlockByNumber"])
export const rpc:Rpc = async (url,method,params)=>{
  if(!METHODS.has(method)||!PROVIDERS.some(p=>p.url===url))throw new Error("RPC endpoint or method not allowed")
  const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params}),credentials:"omit",signal:AbortSignal.timeout(12000)})
  if(!response.ok)throw new Error("RPC HTTP "+response.status)
  const declared=Number(response.headers.get("content-length"))
  if(declared>4_000_000)throw new Error("RPC response exceeds size limit")
  if(!response.body)throw new Error("RPC returned no response body")
  const reader=response.body.getReader()
  const decoder=new TextDecoder()
  let total=0, raw=""
  try {
    while(true){
      const {done,value}=await reader.read()
      if(done)break
      total+=value.byteLength
      if(total>4_000_000){await reader.cancel();throw new Error("RPC response exceeds size limit")}
      raw+=decoder.decode(value,{stream:true})
    }
    raw+=decoder.decode()
  } finally {reader.releaseLock()}
  const data=record(JSON.parse(raw))
  if(data.jsonrpc!=="2.0"||data.id!==1||"error" in data||!("result" in data))throw new Error("Invalid JSON-RPC response")
  return data.result
}
function nullableAddress(v:unknown):string|null {return v===null?null:address(v)}
function canon(v:unknown):unknown {
  if(Array.isArray(v))return v.map(canon)
  if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,val])=>[k,canon(val)]))
  return v
}
export function canonicalJson(v:unknown):string{return JSON.stringify(canon(v))}
async function observe(name:string,url:string,txHash:string,call:Rpc):Promise<Observation>{
  try{
    if(quantity(await call(url,"eth_chainId",[]))!==BigInt(CHAIN_ID))throw new Error("Unexpected chain ID")
    const result=await call(url,"eth_getTransactionReceipt",[txHash])
    if(result===null){
      const found=await call(url,"eth_getTransactionByHash",[txHash])
      if(found&&typeof found==="object"&&!Array.isArray(found)){
        const tx=record(found)
        if(hash(tx.hash)===txHash&&tx.blockHash===null)return {provider:name,state:"pending"}
      }
      return {provider:name,state:"not_observed"}
    }
    const receipt=record(result)
    if(hash(receipt.transactionHash)!==txHash)throw new Error("Receipt hash mismatch")
    const blockHash=hash(receipt.blockHash), blockNumber=safeNumber(receipt.blockNumber)
    const block=record(await call(url,"eth_getBlockByNumber",[receipt.blockNumber,false]))
    if(hash(block.hash)!==blockHash||!Array.isArray(block.transactions)||!block.transactions.some(tx=>typeof tx==="string"&&tx.toLowerCase()===txHash))throw new Error("Receipt not in reported canonical block")
    const tx=record(await call(url,"eth_getTransactionByHash",[txHash]))
    if(hash(tx.hash)!==txHash||hash(tx.blockHash)!==blockHash||safeNumber(tx.blockNumber)!==blockNumber)throw new Error("Transaction and receipt block mismatch")
    const from=address(tx.from),to=nullableAddress(tx.to)
    if(address(receipt.from)!==from||nullableAddress(receipt.to)!==to)throw new Error("Receipt and transaction address mismatch")
    const status=quantity(receipt.status)
    if(status!==0n&&status!==1n)throw new Error("Invalid receipt status")
    return {provider:name,state:"observed",evidence:{chain_id:CHAIN_ID,transaction_hash:txHash,block_number:blockNumber,block_hash:blockHash,status:status===1n?"success":"failed",gas_used:safeNumber(receipt.gasUsed),from,to,transaction_value_wei:quantity(tx.value).toString()}}
  }catch(e){return {provider:name,state:"unavailable",error:e instanceof Error?e.message:"RPC unavailable"}}
}
export async function verifyTransaction(input:string,call:Rpc=rpc):Promise<Report>{
  const txHash=input.trim().toLowerCase()
  if(!HASH.test(txHash))throw new Error("Enter a valid 0x-prefixed 32-byte transaction hash.")
  const observations=await Promise.all(PROVIDERS.map(p=>observe(p.name,p.url,txHash,call)))
  const valid=observations.flatMap(o=>o.state==="observed"?[o.evidence]:[])
  let verdict:Verdict
  if(valid.length===0) verdict=observations.some(o=>o.state==="pending")?"pending_observed":observations.every(o=>o.state==="not_observed")?"not_observed":"insufficient_evidence"
  else if(valid.some(e=>canonicalJson(e)!==canonicalJson(valid[0]))||observations.some(o=>o.state==="pending"))verdict="provider_disagreement"
  else verdict=valid.length>=2?"provider_agreement":"single_provider_only"
  const agreed=verdict==="provider_agreement"||verdict==="single_provider_only"?valid[0]:undefined
  const summary:Report["summary"]={verdict,observed_receipts:valid.length,total_providers:observations.length,receipt_status:agreed?.status??null,transaction_value_wei:agreed?.transaction_value_wei??null,block_number:agreed?.block_number??null,finality:"not_evaluated"}
  const report:Omit<Report,"report_sha256">={transaction_hash:txHash,chain:"robinhood",chain_id:CHAIN_ID,verdict,observations,limitations:[...LIMITATIONS],summary,display_report:`Receipt status: ${summary.receipt_status??"undetermined"} | Native transaction value: ${summary.transaction_value_wei??"undetermined"} wei | Provider verdict: ${verdict} | Receipts observed: ${valid.length}/${observations.length} | Finality: not evaluated.`}
  if(!globalThis.crypto?.subtle)throw new Error("Report digest requires HTTPS or localhost.")
  const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(canonicalJson(report)))
  return {...report,report_sha256:Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("")}
}
export function weiToEth(value:string):string {
  const padded=value.padStart(19,"0")
  const fraction=padded.slice(-18).replace(/0+$/,"")
  return padded.slice(0,-18)+(fraction?"."+fraction:"")
}
